import { Children, isValidElement, type ReactNode } from 'react'
import { currentRoutePath } from './anchor'

export { GATE_ATTR, GATE_IDS_ATTR } from './anchor'

/**
 * ModeGate 的「局部展開」：Beginner 模式下被收成一行佔位的段落，只在這一次瀏覽把它打開（不改全站模式）。
 *
 * 為什麼需要：深連結（`/ch/14?f=F-14.24`、`?a=<id>`）的目標如果在 ModeGate 裡，Beginner 的 DOM 沒有那個 id，跳轉就失敗。
 * 解法分三層：
 *   1. ModeGate 的佔位帶 `data-mode-gate` 與 `data-gate-ids`（這一段裡面有哪些 DOM id，空白分隔；來源 = `ids` prop + 自動掃描 children 的 JSX），
 *      anchor.ts 的 `waitAndReveal` 因此能「立刻」知道目標在哪一個佔位裡，而不是等逾時。
 *   2. 本檔的小型 store（`expandGates`）記住「這一頁要展開哪些 id（或全部）」；ModeGate 訂閱它，命中就把 children 渲染出來。
 *   3. GateRevealHint（links/GateRevealHint.tsx）顯示提示與按鈕，按下去呼叫 `expandGates` 再 `revealAnchor`。
 * 展開只對「記下它的那一頁」有效（路由路徑不同就視為沒展開）：換頁後回到收合；全站模式（localStorage）完全沒動。
 */

interface Expansion {
  /** 展開時所在的路由路徑（'/ch/14'）；路徑不同就不算展開 */
  path: string
  ids: Set<string>
  all: boolean
}

let expansion: Expansion | null = null
let version = 0
const subscribers = new Set<() => void>()

function emit() {
  version++
  for (const fn of subscribers) fn()
}

/** useSyncExternalStore 的 subscribe */
export function subscribeGateExpansion(fn: () => void): () => void {
  subscribers.add(fn)
  return () => {
    subscribers.delete(fn)
  }
}

/** useSyncExternalStore 的 getSnapshot（每次展開／重設加一） */
export function gateExpansionVersion(): number {
  return version
}

/** 這一段（含有 ids 這些 DOM id）在目前這一頁是否已被局部展開 */
export function isGateExpanded(ids: readonly string[]): boolean {
  if (!expansion || expansion.path !== currentRoutePath()) return false
  if (expansion.all) return true
  return ids.some((id) => expansion!.ids.has(id))
}

/**
 * 在目前這一頁局部展開：`ids` = 只展開含有這些 DOM id 的段落（巢狀的 ModeGate 會一起展開）；`all` = 這一頁所有收起的段落。
 * 換了頁再展開會先清掉舊頁的紀錄。
 */
export function expandGates(target: { ids?: readonly string[]; all?: boolean }): void {
  const path = currentRoutePath()
  if (!expansion || expansion.path !== path) expansion = { path, ids: new Set(), all: false }
  for (const id of target.ids ?? []) expansion.ids.add(id)
  if (target.all) expansion.all = true
  emit()
}

/** 清掉所有局部展開（測試用；也可在需要「回到預設收合」時呼叫） */
export function resetGateExpansion(): void {
  if (!expansion) return
  expansion = null
  emit()
}

/* ───────────── 掃描 children 裡的 DOM id ───────────── */

const SCAN_DEPTH = 40
const FORMULA_ID = /^F-/
const HANDCALC_ID = /^HC-/

/**
 * 掃描一段 JSX（不渲染）收集裡面會成為 DOM id 的字串：
 *   - 原生元素（'div'、'figure'）的 `id`；
 *   - 元件的 `id`（TexBlock 的 `id="F-14.24"` 會變成 `formula-F-14.24`，所以 F- 開頭的另外加上 `formula-` 版本；
 *     章節的 `<Hand id="HC-14.10">` 會變成 `handcalc-HC-14.10`，HC- 開頭的另外加上 `handcalc-` 版本；其他元件的 id 原樣收進來）；
 *   - 巢狀 ModeGate 的 `ids`。
 * 看不到的：包在別的元件函式裡才渲染的 id（例如 `<S5Mismatch/>` 內部的公式）——這種情況改走「展開這一頁所有收起的段落」。
 * 多收了不會壞事（只是讓提示認得更多目標）。
 */
export function collectDomIds(children: ReactNode): string[] {
  const out = new Set<string>()
  const walk = (node: ReactNode, depth: number) => {
    if (depth > SCAN_DEPTH || node === null || node === undefined || typeof node === 'boolean') return
    if (Array.isArray(node)) {
      for (const n of node) walk(n as ReactNode, depth + 1)
      return
    }
    if (!isValidElement(node)) return
    const props = node.props as { id?: unknown; ids?: unknown; children?: ReactNode }
    if (typeof props.id === 'string' && props.id) {
      out.add(props.id)
      if (typeof node.type !== 'string' && FORMULA_ID.test(props.id)) out.add(`formula-${props.id}`)
      // 章節的 <Hand id="HC-14.10"> 會渲染 HandCalc 的 <section id="handcalc-HC-14.10">
      if (typeof node.type !== 'string' && HANDCALC_ID.test(props.id)) out.add(`handcalc-${props.id}`)
    }
    if (Array.isArray(props.ids)) for (const id of props.ids) if (typeof id === 'string' && id) out.add(id)
    if (props.children !== undefined) {
      Children.forEach(props.children, (c) => walk(c, depth + 1))
    }
  }
  walk(children, 0)
  return [...out]
}

const idCache = new WeakMap<object, string[]>()

/** collectDomIds 的快取版（children 是同一個物件就不重掃）；字串、null 等原始值直接掃 */
export function gateIdsOf(children: ReactNode, extra?: readonly string[]): string[] {
  let scanned: string[]
  if (children !== null && typeof children === 'object') {
    const hit = idCache.get(children)
    if (hit) scanned = hit
    else {
      scanned = collectDomIds(children)
      idCache.set(children, scanned)
    }
  } else {
    scanned = collectDomIds(children)
  }
  if (!extra || extra.length === 0) return scanned
  return [...new Set([...scanned, ...extra])]
}
