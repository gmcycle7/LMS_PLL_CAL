/**
 * Service worker 的測試環境（node）：在 vm 裡執行 public/sw-routes.js 與 public/sw.js，
 * 用記憶體版的 Cache API、可控的 fetch 與假的 clients／registration 驅動 install／activate／fetch／message。
 * 用法見 src/app/swRoutes.test.ts、src/app/swWorker.test.ts。
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
export const SW_ROUTES_SOURCE = read('../../public/sw-routes.js')
export const SW_SOURCE = read('../../public/sw.js')

export interface SwRoutes {
  routeFor(req: { url: string; method?: string; mode?: string; hasRange?: boolean; scope: string }): null | 'shell' | 'immutable' | 'font' | 'swr'
  isHashedAsset(path: string): boolean
  scopedPath(url: string, scope: string): string | null
  acceptCacheUrls(urls: unknown, scope: string, known: string[], limit?: number): string[]
  staleEntries(cachedUrls: string[], scope: string, known: string[]): string[]
  withSlash(s: string): string
}

/** public/sw-routes.js 是傳統 script：在 vm 裡執行，從 self.LmsSwRoutes 取出純函式 */
export function loadSwRoutes(): SwRoutes {
  const sandbox: Record<string, unknown> = { URL }
  sandbox.self = sandbox
  vm.runInNewContext(SW_ROUTES_SOURCE, sandbox)
  return sandbox.LmsSwRoutes as SwRoutes
}

/** 假的 Response：只有 sw.js 用到的成員 */
export interface FakeResponse {
  status: number
  ok: boolean
  type: string
  url: string
  body: string
  clone(): FakeResponse
}
export function fakeResponse(body: string, init: { status?: number; type?: string; url?: string } = {}): FakeResponse {
  const status = init.status ?? 200
  const res: FakeResponse = {
    status,
    ok: status >= 200 && status < 300,
    type: init.type ?? 'basic',
    url: init.url ?? '',
    body,
    clone: () => res,
  }
  return res
}

export type FetchImpl = (input: unknown, init?: unknown) => Promise<FakeResponse>

export interface SwEnv {
  scope: string
  /** 各個 cache 名稱 → (url → response)；測試直接讀寫 */
  store: Map<string, Map<string, FakeResponse>>
  fetchCalls: string[]
  setFetch(impl: FetchImpl): void
  /** 觸發 install／activate：回傳 waitUntil 的結果 */
  lifecycle(type: 'install' | 'activate'): Promise<void>
  /** 觸發 fetch 事件：回傳交給 respondWith 的 promise 結果；沒有呼叫 respondWith（不攔截）回傳 'passthrough' */
  request(url: string, init?: { method?: string; mode?: string; range?: boolean }): Promise<FakeResponse | 'passthrough'>
  message(data: unknown): Promise<void>
  skipWaitingCalls: number
  claimCalls: number
}

export function createSwEnv(opts: { build: unknown | null; scope?: string }): SwEnv {
  const scope = opts.scope ?? 'https://gmcycle7.github.io/LMS_PLL_CAL/'
  const store = new Map<string, Map<string, FakeResponse>>()
  const handlers: Record<string, Array<(e: unknown) => void>> = {}
  const fetchCalls: string[] = []
  let fetchImpl: FetchImpl = async () => {
    throw new TypeError('offline')
  }
  const keyOf = (r: unknown) => (typeof r === 'string' ? r : (r as { url: string }).url)

  const makeCache = (name: string) => {
    const m = store.get(name)!
    return {
      async match(req: unknown, o?: { ignoreSearch?: boolean }) {
        const k = keyOf(req)
        if (m.has(k)) return m.get(k)
        if (o?.ignoreSearch) {
          const bare = k.split('?')[0]
          for (const [kk, v] of m) if (kk.split('?')[0] === bare) return v
        }
        return undefined
      },
      async put(req: unknown, res: FakeResponse) {
        m.set(keyOf(req), res)
      },
      async delete(req: unknown) {
        return m.delete(keyOf(req))
      },
      async keys() {
        return [...m.keys()].map((url) => ({ url }))
      },
    }
  }
  const cachesApi = {
    async open(name: string) {
      if (!store.has(name)) store.set(name, new Map())
      return makeCache(name)
    },
    async keys() {
      return [...store.keys()]
    },
    async delete(name: string) {
      return store.delete(name)
    },
  }

  const env = { skipWaitingCalls: 0, claimCalls: 0 }
  const sandbox: Record<string, unknown> = {
    URL,
    Promise,
    Object,
    Array,
    Error,
    TypeError,
    Request: class {
      url: string
      cache?: string
      constructor(url: string, init?: { cache?: string }) {
        this.url = url
        this.cache = init?.cache
      }
    },
    caches: cachesApi,
    fetch: (input: unknown, init?: unknown) => {
      fetchCalls.push(keyOf(input))
      return fetchImpl(input, init)
    },
    // 用 globalThis 的 setTimeout，vi.useFakeTimers() 才攔得到
    setTimeout: (...a: Parameters<typeof setTimeout>) => globalThis.setTimeout(...a),
    registration: { scope },
    clients: {
      claim: async () => {
        env.claimCalls++
      },
    },
    skipWaiting: () => {
      env.skipWaitingCalls++
    },
    addEventListener: (type: string, fn: (e: unknown) => void) => {
      ;(handlers[type] ??= []).push(fn)
    },
  }
  sandbox.self = sandbox
  sandbox.importScripts = () => {
    vm.runInContext(SW_ROUTES_SOURCE, ctx)
  }
  const ctx = vm.createContext(sandbox)
  const src = opts.build === null ? SW_SOURCE : SW_SOURCE.replace('var BUILD = null /*__SW_BUILD__*/', `var BUILD = ${JSON.stringify(opts.build)}`)
  if (opts.build !== null && src === SW_SOURCE) throw new Error('sw.js 裡找不到 BUILD 佔位字串')
  vm.runInContext(src, ctx)

  const dispatch = async (type: string, event: Record<string, unknown>) => {
    const waits: Promise<unknown>[] = []
    let responded: Promise<unknown> | null = null
    const e = {
      ...event,
      waitUntil: (p: Promise<unknown>) => void waits.push(p),
      respondWith: (p: Promise<unknown>) => void (responded = p),
    }
    for (const fn of handlers[type] ?? []) fn(e)
    const result = responded ? await responded : 'passthrough'
    await Promise.all(waits)
    return result
  }

  return {
    scope,
    store,
    fetchCalls,
    setFetch: (impl) => {
      fetchImpl = impl
    },
    lifecycle: async (type) => void (await dispatch(type, {})),
    request: (url, init = {}) =>
      dispatch('fetch', {
        request: { url, method: init.method ?? 'GET', mode: init.mode ?? 'no-cors', headers: { has: (n: string) => n === 'range' && !!init.range } },
      }) as Promise<FakeResponse | 'passthrough'>,
    message: async (data) => void (await dispatch('message', { data })),
    get skipWaitingCalls() {
      return env.skipWaitingCalls
    },
    get claimCalls() {
      return env.claimCalls
    },
  }
}
