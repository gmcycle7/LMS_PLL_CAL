/**
 * 案例頁的大型資料檔（按需載入）。
 *
 * `src/data/sspll/` 裡最大的兩組檔案——sign map（signmap_L*.json，各約 260–300 KB）與 H_PD 網格（hpd_L*.json，各約 140–155 KB）——
 * 只有三個地方用到：實驗 A（HpdExplorer）、實驗 B（SignMapExplorer）與 §15 的 near-grid 區間。原本 data.ts 靜態 import 它們，
 * 整個案例頁的 chunk 因此多了約 1.3 MB（原始大小）。現在改成 `import()`：每個檔案各自成為一個 chunk，
 * 該迴路的資料要用到時才載入（而且只在對應的區塊接近視窗時才開始載入）。
 *
 * 用法：元件呼叫 `useSspllData('hpd' | 'signmap', loop, watchId)`，資料還沒到時回傳 `data: null`，到了之後自動重新渲染；
 * 測試用 `loadAllSspllData()` 先把全部載進快取，之後第一次渲染就拿得到資料。
 * 顯示的數字與靜態 import 時完全相同（同一份 JSON，沒有縮減精度）。
 *
 * 第二組（wave 6，檔尾「整份延後載入的案例資料」）：pred_vs_sim.json（163 KB）、ditherNumbers.json（140 KB）、
 * sim_dither_extract.json（22 KB）也改成 `import()`。它們被頁面上十幾個區塊讀，所以 data.ts 保留 `PRED`、`DITHER_NUM`、`DITHER`
 * 這三個名字（{@link deferredCaseData} 的替身），讀它們的區塊包在 `CaseDataGate`（./CaseDataGate.tsx）裡：
 * 區塊接近視窗、網址帶深連結（`?a=`／`?f=`）、列印、或點了指向還沒出現的錨點的 JumpTo 時才載入。
 * 只剩 params.json、worked_examples、gos_dense_scan、docNumbers（合計約 40 KB，第一屏就要用）仍由 data.ts 同步 import。
 */
import { useEffect, useReducer, useState, useSyncExternalStore } from 'react'
import { loadWebJson } from '@/data/golden/schemas'
import { waitAndReveal } from '@/components/links/anchor'
import type { DitherJson, DitherNumbersJson, HpdJson, LoopKey, PredJson, SignMapJson } from './data'

/** 可按需載入的資料種類與它的型別 */
export interface SspllBigData {
  /** hpd_L*.json：H_PD 的 golden 網格（1500 點）與各對策的 Re Γ */
  hpd: HpdJson
  /** signmap_L*.json：α sign map（2000 點）：GOS、PHOS 各模態、大訊號、各對策 */
  signmap: SignMapJson
}
export type SspllDataKind = keyof SspllBigData

type Importer = () => Promise<{ default: unknown }>

/** 每個檔案各一個 `import()`（路徑必須是字面字串，Vite 才能把它切成獨立的 chunk） */
const IMPORTERS: { [K in SspllDataKind]: Record<LoopKey, Importer> } = {
  hpd: {
    L1: () => import('@/data/sspll/hpd_L1.json'),
    L2: () => import('@/data/sspll/hpd_L2.json'),
    L3: () => import('@/data/sspll/hpd_L3.json'),
  },
  signmap: {
    L1: () => import('@/data/sspll/signmap_L1.json'),
    L2: () => import('@/data/sspll/signmap_L2.json'),
    L3: () => import('@/data/sspll/signmap_L3.json'),
  },
}

const loaded = new Map<string, unknown>()
const pending = new Map<string, Promise<unknown>>()
const keyOf = (kind: SspllDataKind, loop: LoopKey) => `${kind}:${loop}`

/** 已載入的資料（同步）；還沒載入時為 null */
export function peekSspllData<K extends SspllDataKind>(kind: K, loop: LoopKey): SspllBigData[K] | null {
  return (loaded.get(keyOf(kind, loop)) as SspllBigData[K] | undefined) ?? null
}

/** 載入一個檔案（同一個檔案只會載一次；失敗時不留下半成品，下次呼叫會重試） */
export function loadSspllData<K extends SspllDataKind>(kind: K, loop: LoopKey): Promise<SspllBigData[K]> {
  const key = keyOf(kind, loop)
  const hit = loaded.get(key)
  if (hit !== undefined) return Promise.resolve(hit as SspllBigData[K])
  let p = pending.get(key)
  if (!p) {
    p = IMPORTERS[kind][loop]().then(
      (m) => {
        // 載入時過一次結構驗證（schema 與 Python 的 --check-web 共用）；格式不符就丟出帶路徑的錯誤，不留下半成品
        const name = `${kind === 'hpd' ? 'hpd' : 'signmap'}_${loop}.json`
        const data = loadWebJson<SspllBigData[K]>(kind === 'hpd' ? 'sspll/hpd' : 'sspll/signmap', m.default, name)
        if (data.loop !== loop) throw new Error(`${name} 的 loop 欄位是 ${data.loop}，應為 ${loop}（檔案放錯迴路？）`)
        loaded.set(key, data)
        pending.delete(key)
        return data
      },
      (e: unknown) => {
        pending.delete(key)
        throw e
      },
    )
    pending.set(key, p)
  }
  return p as Promise<SspllBigData[K]>
}

/** 全部載入（測試與離線檢查用；頁面本身不呼叫它） */
export async function loadAllSspllData(): Promise<{ HPD: Record<LoopKey, HpdJson>; SIGNMAP: Record<LoopKey, SignMapJson> }> {
  const L: LoopKey[] = ['L1', 'L2', 'L3']
  const [h, s] = await Promise.all([Promise.all(L.map((l) => loadSspllData('hpd', l))), Promise.all(L.map((l) => loadSspllData('signmap', l)))])
  return { HPD: { L1: h[0], L2: h[1], L3: h[2] }, SIGNMAP: { L1: s[0], L2: s[1], L3: s[2] } }
}

/** 區塊進入視窗下緣之前這麼多 px 就開始載入（讀者捲到之前資料多半已經到了） */
export const APPROACH_MARGIN_PX = 900

export interface SspllDataState<K extends SspllDataKind> {
  /** 資料；還沒載入（或載入失敗）時為 null */
  data: SspllBigData[K] | null
  /** idle：區塊還離得很遠，沒有開始載入；loading：載入中；ready：資料已就緒；error：載入失敗（網路中斷等） */
  status: 'idle' | 'loading' | 'ready' | 'error'
}

/**
 * 按需載入 `kind` 在迴路 `loop` 的資料。
 * `watchId` 是會用到這份資料的區塊的 DOM id：給了而且瀏覽器支援 IntersectionObserver 時，等該區塊離視窗不到 {@link APPROACH_MARGIN_PX} px 才開始載入；
 * 沒給（或沒有 IntersectionObserver，例如 jsdom）就在第一次渲染後立刻載入。已經在快取裡的資料第一次渲染就同步回傳。
 */
export function useSspllData<K extends SspllDataKind>(kind: K, loop: LoopKey, watchId?: string): SspllDataState<K> {
  const [, bump] = useReducer((n: number) => n + 1, 0)
  const [failed, setFailed] = useState<string | null>(null)
  const key = keyOf(kind, loop)
  const data = peekSspllData(kind, loop)
  const [near, setNear] = useState(() => data !== null || !watchId || typeof IntersectionObserver === 'undefined')

  useEffect(() => {
    if (near) return
    const el = watchId ? document.getElementById(watchId) : null
    if (!el) {
      setNear(true)
      return
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setNear(true)
      },
      { rootMargin: `${APPROACH_MARGIN_PX}px 0px` },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [near, watchId])

  useEffect(() => {
    if (!near || data !== null) return
    let alive = true
    loadSspllData(kind, loop).then(
      () => {
        if (alive) bump()
      },
      () => {
        if (alive) setFailed(key)
      },
    )
    return () => {
      alive = false
    }
  }, [near, data, kind, loop, key])

  if (data !== null) return { data, status: 'ready' }
  return { data: null, status: failed === key ? 'error' : near ? 'loading' : 'idle' }
}

/* ───────────── 整份延後載入的案例資料（pred_vs_sim、ditherNumbers、sim_dither_extract；wave 6） ───────────── */

/** 整份延後載入的檔案：種類 → 型別 */
export interface CaseDeferredData {
  /** src/data/sspll/pred_vs_sim.json（163 KB）：選點、fine 掃描（500 點 × 3 迴路）、反號計數、golden 閉迴路 LMS、offset */
  pred: PredJson
  /** ./ditherNumbers.json（140 KB）：§10b、§11.4、§17、實驗 D 的 dither／MASH／PMUX 旋轉數字 */
  ditherNum: DitherNumbersJson
  /** analysis/sspll/golden/results/sim_dither_extract.json（22 KB）：時域 sim 的 dither 與閉迴路 LMS 結果（§10b、§11.4） */
  dither: DitherJson
}
export type CaseDataKind = keyof CaseDeferredData
export const CASE_DATA_KINDS: readonly CaseDataKind[] = ['pred', 'ditherNum', 'dither']

/** 每個檔案一個 `import()`（字面路徑，Vite 才會切成獨立的 chunk）與它的 schema id、錯誤訊息裡的檔名 */
const CASE_SOURCES: { [K in CaseDataKind]: { load: Importer; schema: string; file: string } } = {
  pred: { load: () => import('@/data/sspll/pred_vs_sim.json'), schema: 'sspll/pred_vs_sim', file: 'pred_vs_sim.json' },
  ditherNum: { load: () => import('./ditherNumbers.json'), schema: 'sspll/dither_numbers', file: 'ditherNumbers.json' },
  dither: { load: () => import('../../../analysis/sspll/golden/results/sim_dither_extract.json'), schema: 'sspll/sim_dither_extract', file: 'sim_dither_extract.json' },
}

const caseKey = (kind: CaseDataKind) => `case:${kind}`

/* 載入完成時通知所有在等的區塊（useSyncExternalStore），不管是誰觸發的載入 */
let caseVersion = 0
const caseListeners = new Set<() => void>()
function subscribeCaseData(listener: () => void): () => void {
  caseListeners.add(listener)
  return () => {
    caseListeners.delete(listener)
  }
}
const caseSnapshot = () => caseVersion

/** 已載入的資料（同步）；還沒載入時為 null */
export function peekCaseData<K extends CaseDataKind>(kind: K): CaseDeferredData[K] | null {
  return (loaded.get(caseKey(kind)) as CaseDeferredData[K] | undefined) ?? null
}

/** 載入一個檔案（只載一次；過 loadWebJson 的結構驗證；失敗時不留下半成品，下次呼叫會重試） */
export function loadCaseData<K extends CaseDataKind>(kind: K): Promise<CaseDeferredData[K]> {
  const key = caseKey(kind)
  const hit = loaded.get(key)
  if (hit !== undefined) return Promise.resolve(hit as CaseDeferredData[K])
  let p = pending.get(key)
  if (!p) {
    const src = CASE_SOURCES[kind]
    p = src.load().then(
      (m) => {
        const data = loadWebJson<CaseDeferredData[K]>(src.schema, m.default, src.file)
        loaded.set(key, data)
        pending.delete(key)
        caseVersion++
        for (const l of caseListeners) l()
        return data
      },
      (e: unknown) => {
        pending.delete(key)
        throw e
      },
    )
    pending.set(key, p)
  }
  return p as Promise<CaseDeferredData[K]>
}

/** 全部載入（測試、深連結與列印用） */
export async function loadAllCaseData(): Promise<CaseDeferredData> {
  const [pred, ditherNum, dither] = await Promise.all([loadCaseData('pred'), loadCaseData('ditherNum'), loadCaseData('dither')])
  return { pred, ditherNum, dither }
}

/** 還沒載入就讀欄位時的錯誤訊息（說明該怎麼做，而不是 "Cannot read properties of undefined"） */
export function caseDataNotLoaded(kind: CaseDataKind): string {
  return (
    `案例頁的 ${CASE_SOURCES[kind].file} 還沒載入（延後載入，見 src/pages/case-sspll/lazyData.ts）：` +
    `讀它的元件要放在 <CaseDataGate needs={['${kind}', …]}> 裡，測試要先 await loadAllCaseData()。`
  )
}

/**
 * data.ts 的 `PRED`／`DITHER_NUM`／`DITHER` 用的替身：載入後每個欄位都轉給真正的物件（`PRED.lms[...]`、`Object.keys(PRED)` 照常用），
 * 還沒載入就讀欄位 → 丟出 {@link caseDataNotLoaded}。只有最上層的讀取經過 Proxy，`PRED.lms` 拿到的就是 JSON 裡的物件本身。
 */
export function deferredCaseData<K extends CaseDataKind>(kind: K): CaseDeferredData[K] {
  const real = (): object => {
    const d = peekCaseData(kind)
    if (d === null) throw new Error(caseDataNotLoaded(kind))
    return d as object
  }
  return new Proxy(
    {},
    {
      get: (_t, prop) => Reflect.get(real(), prop),
      has: (_t, prop) => Reflect.has(real(), prop),
      ownKeys: () => Reflect.ownKeys(real()),
      getOwnPropertyDescriptor: (_t, prop) => {
        const d = Reflect.getOwnPropertyDescriptor(real(), prop)
        // Proxy 的規則：target（空物件）沒有的屬性不能回報成 non-configurable
        return d ? { ...d, configurable: true } : undefined
      },
    },
  ) as CaseDeferredData[K]
}

/** 網址帶深連結（`?a=…`、`?f=…`）嗎：HashRouter 的查詢字串在 hash 裡 */
export function hasDeepLink(): boolean {
  if (typeof window === 'undefined') return false
  return /[?&](?:a|f)=/.test(`${window.location.hash}${window.location.search}`)
}

/*
 * 點了指向「還沒出現的錨點」的 JumpTo（例如 §0 的「§11 的圖 G」，§11 還是佔位）：JumpTo 自己找不到目標就什麼都不做，
 * 所以在 capture 階段先記下目標、把還沒載入的資料全部載入，等區塊渲染出來再捲過去（waitAndReveal 最多等 6 s）。
 * 只在有區塊還在等資料時掛著（計數），全部載完就不再攔。
 */
let jumpUsers = 0
function onJumpClick(e: MouseEvent): void {
  const btn = (e.target as Element | null)?.closest?.('[data-jump]')
  const target = btn?.getAttribute('data-jump')
  if (!target || document.getElementById(target)) return
  const missing = CASE_DATA_KINDS.filter((k) => peekCaseData(k) === null)
  if (missing.length === 0) return
  Promise.all(missing.map((k) => loadCaseData(k))).then(
    () => {
      waitAndReveal(target)
    },
    () => undefined,
  )
}
function useJumpFallback(active: boolean): void {
  useEffect(() => {
    if (!active || typeof document === 'undefined') return
    if (jumpUsers++ === 0) document.addEventListener('click', onJumpClick, true)
    return () => {
      if (--jumpUsers === 0) document.removeEventListener('click', onJumpClick, true)
    }
  }, [active])
}

export interface CaseDataState {
  /** idle：區塊還離得很遠、沒有深連結，沒有開始載入；loading：載入中；ready：全部到齊；error：載入失敗 */
  status: 'idle' | 'loading' | 'ready' | 'error'
}

/** 進頁面多久之後才考慮在背景補載（ms）：讓首屏的公式、系統地圖與 Plotly 預取先做完 */
export const IDLE_LOAD_DELAY_MS = 2500

/**
 * 首屏完成後、主執行緒閒置時呼叫 `fn` 一次；回傳取消函式。讀者開了「節省數據」就不在背景下載。
 */
export function afterFirstScreen(fn: () => void): () => void {
  if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return () => undefined
  let idle: number | undefined
  const hasIdle = typeof window.requestIdleCallback === 'function' // Safari 沒有
  const timer = window.setTimeout(() => {
    if (hasIdle) idle = window.requestIdleCallback(fn, { timeout: 4000 })
    else fn()
  }, IDLE_LOAD_DELAY_MS)
  return () => {
    window.clearTimeout(timer)
    if (idle !== undefined) window.cancelIdleCallback(idle)
  }
}

/**
 * 等 `needs` 列出的檔案都到齊。和 {@link useSspllData} 一樣：`watchId` 的元素離視窗不到 {@link APPROACH_MARGIN_PX} px 才開始載入
 * （沒給 watchId、或沒有 IntersectionObserver——jsdom——就立刻載入）；另外網址帶深連結、列印前（beforeprint）也立刻載入全部，
 * 因為深連結的目標可能在任何一個還沒渲染的區塊裡。都沒發生的話，首屏完成、主執行緒閒下來之後也會載入（{@link afterFirstScreen}），
 * 這樣瀏覽器的頁內搜尋（Ctrl+F）找得到後面各節的文字。已經在快取裡的資料第一次渲染就是 ready。
 */
export function useCaseData(needs: readonly CaseDataKind[], watchId?: string): CaseDataState {
  useSyncExternalStore(subscribeCaseData, caseSnapshot, caseSnapshot)
  const needKey = needs.join(',')
  const ready = needs.every((k) => peekCaseData(k) !== null)
  const [failed, setFailed] = useState<string | null>(null)
  const [near, setNear] = useState(() => ready || !watchId || typeof IntersectionObserver === 'undefined' || hasDeepLink())
  useJumpFallback(!ready)

  useEffect(() => {
    if (near || ready) return
    const go = () => setNear(true)
    const onHash = () => {
      if (hasDeepLink()) go()
    }
    window.addEventListener('hashchange', onHash)
    window.addEventListener('beforeprint', go)
    const cancelIdle = afterFirstScreen(go)
    const el = watchId ? document.getElementById(watchId) : null
    let io: IntersectionObserver | null = null
    if (!el) go()
    else {
      io = new IntersectionObserver(
        (entries) => {
          if (entries.some((x) => x.isIntersecting)) go()
        },
        { rootMargin: `${APPROACH_MARGIN_PX}px 0px` },
      )
      io.observe(el)
    }
    return () => {
      window.removeEventListener('hashchange', onHash)
      window.removeEventListener('beforeprint', go)
      cancelIdle()
      io?.disconnect()
    }
  }, [near, ready, watchId])

  useEffect(() => {
    if (!near || ready) return
    let alive = true
    // 深連結：目標可能在任何一個區塊，把全部載入；否則只載這個區塊要的
    const kinds = hasDeepLink() ? CASE_DATA_KINDS : (needKey.split(',') as CaseDataKind[])
    Promise.all(kinds.map((k) => loadCaseData(k))).catch(() => {
      if (alive) setFailed(needKey)
    })
    return () => {
      alive = false
    }
  }, [near, ready, needKey])

  if (ready) return { status: 'ready' }
  return { status: failed === needKey ? 'error' : near ? 'loading' : 'idle' }
}
