import { createSwEnv, fakeResponse, type FakeResponse, type SwEnv } from '@/test/swHarness'

const SCOPE = 'https://gmcycle7.github.io/LMS_PLL_CAL/'
const u = (p: string) => SCOPE + p

const BUILD_V1 = {
  version: 'v1',
  precache: ['index.html', 'favicon.svg', 'assets/index-AAAAAAAA.js', 'assets/index-BBBBBBBB.css'],
  assets: ['assets/index-AAAAAAAA.js', 'assets/index-BBBBBBBB.css', 'assets/chapter-ch01-CCCCCCCC.js', 'assets/chapter-ch02-DDDDDDDD.js', 'favicon.svg'],
}
const BUILD_V2 = {
  version: 'v2',
  precache: ['index.html', 'favicon.svg', 'assets/index-EEEEEEEE.js', 'assets/index-BBBBBBBB.css'],
  assets: ['assets/index-EEEEEEEE.js', 'assets/index-BBBBBBBB.css', 'assets/chapter-ch01-CCCCCCCC.js', 'favicon.svg'], // ch02 被刪、ch01 沒變
}

/** 假的伺服器：網址 → 內容；不在表裡 → 404；offline 時丟 TypeError */
function server(env: SwEnv, files: Record<string, string>) {
  let offline = false
  env.setFetch(async (input) => {
    if (offline) throw new TypeError('Failed to fetch')
    const url = typeof input === 'string' ? input : (input as { url: string }).url
    const rel = url.replace(SCOPE, '').split('?')[0]
    const body = files[rel === '' ? 'index.html' : rel]
    return body === undefined ? fakeResponse('not found', { status: 404, url }) : fakeResponse(body, { url })
  })
  return {
    goOffline: () => {
      offline = true
    },
    goOnline: () => {
      offline = false
    },
  }
}

const FILES_V1: Record<string, string> = {
  'index.html': '<html>v1</html>',
  'favicon.svg': '<svg/>',
  'assets/index-AAAAAAAA.js': 'entry v1',
  'assets/index-BBBBBBBB.css': 'css',
  'assets/chapter-ch01-CCCCCCCC.js': 'ch01',
  'assets/chapter-ch02-DDDDDDDD.js': 'ch02',
  'data/extra.json': '{"n":1}',
}

describe('install：預快取', () => {
  it('index.html 進 shell 快取（跳過 HTTP 快取），hash 檔進 assets 快取，favicon 進 swr 快取；不呼叫 skipWaiting', async () => {
    const env = createSwEnv({ build: BUILD_V1 })
    server(env, FILES_V1)
    await env.lifecycle('install')
    expect([...env.store.get('lmspll-shell-v1')!.keys()]).toEqual([u('index.html')])
    expect([...env.store.get('lmspll-assets-v1')!.keys()].sort()).toEqual([u('assets/index-AAAAAAAA.js'), u('assets/index-BBBBBBBB.css')])
    expect([...env.store.get('lmspll-swr-v1')!.keys()]).toEqual([u('favicon.svg')])
    expect(env.skipWaitingCalls).toBe(0)
  })
  it('任何一個檔案抓不到（404）→ install 失敗，這一版不啟用', async () => {
    const env = createSwEnv({ build: BUILD_V1 })
    const files = { ...FILES_V1 }
    delete files['assets/index-BBBBBBBB.css']
    server(env, files)
    await expect(env.lifecycle('install')).rejects.toThrow(/404/)
  })
  it('dev 版（BUILD = null）什麼都不預快取', async () => {
    const env = createSwEnv({ build: null })
    server(env, FILES_V1)
    await env.lifecycle('install')
    expect(env.store.size).toBe(0)
  })
})

describe('activate：清掉舊 cache，assets 只留新清單裡的 hash', () => {
  it('舊 shell 快取刪除、舊 hash 刪除、沒變的 hash 保留、別人的快取不碰、claim 一次', async () => {
    const env = createSwEnv({ build: BUILD_V2 })
    env.store.set('lmspll-shell-v1', new Map([[u('index.html'), fakeResponse('old')]]))
    env.store.set(
      'lmspll-assets-v1',
      new Map([
        [u('assets/index-AAAAAAAA.js'), fakeResponse('old entry')],
        [u('assets/chapter-ch01-CCCCCCCC.js'), fakeResponse('ch01')],
        [u('assets/chapter-ch02-DDDDDDDD.js'), fakeResponse('ch02')],
      ]),
    )
    env.store.set('other-app-cache', new Map([['x', fakeResponse('keep me')]]))
    await env.lifecycle('activate')
    expect([...env.store.keys()].sort()).toEqual(['lmspll-assets-v1', 'other-app-cache'])
    expect([...env.store.get('lmspll-assets-v1')!.keys()]).toEqual([u('assets/chapter-ch01-CCCCCCCC.js')])
    expect(env.claimCalls).toBe(1)
  })
  it('dev 版（清單為空）不刪 assets', async () => {
    const env = createSwEnv({ build: null })
    env.store.set('lmspll-assets-v1', new Map([[u('assets/x-12345678.js'), fakeResponse('x')]]))
    await env.lifecycle('activate')
    expect(env.store.get('lmspll-assets-v1')!.size).toBe(1)
  })
})

describe('fetch：各路由的行為', () => {
  async function installed() {
    const env = createSwEnv({ build: BUILD_V1 })
    const srv = server(env, FILES_V1)
    await env.lifecycle('install')
    await env.lifecycle('activate')
    env.fetchCalls.length = 0
    return { env, srv }
  }

  it('immutable：預快取的檔案離線也有；沒快取過的第一次走網路並存起來，第二次不再碰網路', async () => {
    const { env, srv } = await installed()
    srv.goOffline()
    expect(((await env.request(u('assets/index-AAAAAAAA.js'))) as FakeResponse).body).toBe('entry v1')
    srv.goOnline()
    expect(((await env.request(u('assets/chapter-ch01-CCCCCCCC.js'))) as FakeResponse).body).toBe('ch01')
    expect(env.fetchCalls).toEqual([u('assets/chapter-ch01-CCCCCCCC.js')])
    srv.goOffline()
    expect(((await env.request(u('assets/chapter-ch01-CCCCCCCC.js'))) as FakeResponse).body).toBe('ch01')
    expect(env.fetchCalls).toHaveLength(1)
  })
  it('immutable：404 的回應不存（lazyRetry 重試才有機會拿到新檔）', async () => {
    const { env } = await installed()
    const res = (await env.request(u('assets/chapter-ch99-ZZZZZZZZ.js'))) as FakeResponse
    expect(res.status).toBe(404)
    expect(env.store.get('lmspll-assets-v1')!.has(u('assets/chapter-ch99-ZZZZZZZZ.js'))).toBe(false)
  })
  it('shell：線上用網路的 index.html（不寫進快取），離線用 install 時預快取的那份', async () => {
    const { env } = await installed()
    const files = { ...FILES_V1, 'index.html': '<html>v2 on server</html>' }
    const srv = server(env, files)
    expect(((await env.request(u(''), { mode: 'navigate' })) as FakeResponse).body).toBe('<html>v2 on server</html>')
    expect(env.store.get('lmspll-shell-v1')!.get(u('index.html'))!.body).toBe('<html>v1</html>') // 快取沒被覆蓋
    srv.goOffline()
    expect(((await env.request(u('?a=exp-x'), { mode: 'navigate' })) as FakeResponse).body).toBe('<html>v1</html>')
  })
  it('shell：伺服器 5xx 也退回快取；快取不存在時把網路錯誤原樣交出去', async () => {
    const { env } = await installed()
    env.setFetch(async () => fakeResponse('oops', { status: 503 }))
    expect(((await env.request(u('index.html'), { mode: 'navigate' })) as FakeResponse).body).toBe('<html>v1</html>')
    const empty = createSwEnv({ build: BUILD_V1 })
    await expect(empty.request(u(''), { mode: 'navigate' })).rejects.toThrow('offline')
  })
  it('shell：網路卡住超過 4 秒就改用快取', async () => {
    vi.useFakeTimers()
    try {
      const { env } = await installed()
      env.setFetch(() => new Promise(() => {})) // 永遠不回
      const p = env.request(u(''), { mode: 'navigate' })
      await vi.advanceTimersByTimeAsync(4001)
      expect(((await p) as FakeResponse).body).toBe('<html>v1</html>')
    } finally {
      vi.useRealTimers()
    }
  })
  it('swr：有快取先回快取，同時在背景更新；沒快取就等網路', async () => {
    const { env } = await installed()
    expect(((await env.request(u('data/extra.json'))) as FakeResponse).body).toBe('{"n":1}') // 第一次：網路
    server(env, { ...FILES_V1, 'data/extra.json': '{"n":2}' })
    expect(((await env.request(u('data/extra.json'))) as FakeResponse).body).toBe('{"n":1}') // 第二次：舊的立刻回
    expect(env.store.get('lmspll-swr-v1')!.get(u('data/extra.json'))!.body).toBe('{"n":2}') // 背景更新已寫入
    expect(((await env.request(u('data/extra.json'))) as FakeResponse).body).toBe('{"n":2}')
  })
  it('不攔截：POST、Range、跨網域、sw.js 本身', async () => {
    const { env } = await installed()
    expect(await env.request(u('assets/index-AAAAAAAA.js'), { method: 'POST' })).toBe('passthrough')
    expect(await env.request(u('assets/index-AAAAAAAA.js'), { range: true })).toBe('passthrough')
    expect(await env.request('https://cdn.example.com/a.js')).toBe('passthrough')
    expect(await env.request(u('sw.js'))).toBe('passthrough')
  })
})

describe('message', () => {
  it('SKIP_WAITING 才呼叫 skipWaiting', async () => {
    const env = createSwEnv({ build: BUILD_V1 })
    await env.message({ type: 'noop' })
    expect(env.skipWaitingCalls).toBe(0)
    await env.message({ type: 'SKIP_WAITING' })
    expect(env.skipWaitingCalls).toBe(1)
  })
  it('CACHE_URLS：只補清單裡有的 hash 檔、已有的不重抓、單一失敗不影響其他', async () => {
    const env = createSwEnv({ build: BUILD_V1 })
    server(env, FILES_V1)
    env.store.set('lmspll-assets-v1', new Map([[u('assets/chapter-ch01-CCCCCCCC.js'), fakeResponse('ch01')]]))
    await env.message({
      type: 'CACHE_URLS',
      urls: [
        u('assets/chapter-ch01-CCCCCCCC.js'), // 已有
        u('assets/chapter-ch02-DDDDDDDD.js'), // 補
        u('assets/chapter-ch77-FFFFFFFF.js'), // 不在清單 → 忽略
        'https://evil.example.com/LMS_PLL_CAL/assets/chapter-ch02-DDDDDDDD.js',
      ],
    })
    expect(env.fetchCalls).toEqual([u('assets/chapter-ch02-DDDDDDDD.js')])
    expect([...env.store.get('lmspll-assets-v1')!.keys()].sort()).toEqual([u('assets/chapter-ch01-CCCCCCCC.js'), u('assets/chapter-ch02-DDDDDDDD.js')])
  })
})
