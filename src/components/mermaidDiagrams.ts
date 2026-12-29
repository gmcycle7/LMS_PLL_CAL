/**
 * 本站打包的 Mermaid 圖型（白名單）與 Mermaid 11 的圖型對照表。純資料與純函式，沒有任何 import：
 * vite.config.ts 的 build plugin（plugins/mermaidWhitelist.ts）、`Mermaid` 元件與測試工具（mermaidTestUtils.ts）都讀這一份。
 *
 * 為什麼：Mermaid 把每一種圖型放在自己的模組裡，在 `node_modules/mermaid/dist/mermaid.core.mjs` 以
 * `import("./chunks/mermaid.core/<模組>-<hash>.mjs")` 動態載入；Rollup 看到動態 import 就把每一種都打包成一個 chunk，
 * 連本站從來不畫的 gantt、gitGraph、mindmap、architecture（後兩者還帶著 444 KB 的 cytoscape）都在 dist 裡。
 * build 時 plugin 把**不在白名單**的圖型模組換成一個 stub：stub 被載入時丟出 {@link unbundledMermaidMessage} 的錯誤，
 * 它們獨占的依賴（cytoscape、layout-base、d3-sankey…）也就不會被打包。
 *
 * 新增一種圖型：把它的 id 加進 {@link MERMAID_BUNDLED}（id 見 {@link MERMAID_DIAGRAM_TYPES}），重新 `npx vite build`，
 * 再用 `node scripts/check-bundle-size.mjs dist` 看大小（可能要調 BUDGETS）。沒加就用的話：
 *   - dev server 與測試：`Mermaid` 元件與 `renderMermaidForTest` 在呼叫 Mermaid 之前就丟出同一個錯誤（圖的位置顯示「Mermaid 圖解析失敗」）；
 *   - build 出來的網站：Mermaid 載入 stub 時丟出同一個錯誤。
 *   - `src/components/mermaidDiagrams.test.ts` 掃描 src 裡所有的圖，用到白名單外的圖型就失敗。
 * 升級 mermaid：對照表要涵蓋 mermaid.core.mjs 的每一個動態 import（同一個測試會檢查），白名單裡的模組一定要在
 * （plugin 在 build 結束時檢查，找不到就讓 build 失敗——否則所有圖都會變成 stub）。
 */

/** Mermaid 11.4 的一種圖型：Mermaid 內部的名字、原始碼開頭的關鍵字、載入它的模組（去掉 `-<hash>.mjs`） */
export interface MermaidDiagramType {
  /** 本站用的名字（錯誤訊息與白名單用這個） */
  id: string
  /** 原始碼第一個字（Mermaid 依它判斷圖型）；第一個是正式寫法 */
  keywords: readonly string[]
  /** `node_modules/mermaid/dist/chunks/mermaid.core/` 裡實作這種圖型的模組 */
  modules: readonly string[]
}

/**
 * Mermaid 11.4.1 的全部圖型（mermaid.core.mjs 的 `registerLazyLoadedDiagrams` 註冊的 25 個 detector，合併共用模組的之後是這 21 種）。
 * 升級 mermaid 後若多了新的動態 import，`mermaidDiagrams.test.ts` 會列出不在表裡的模組。
 */
export const MERMAID_DIAGRAM_TYPES: readonly MermaidDiagramType[] = [
  { id: 'flowchart', keywords: ['flowchart', 'graph', 'flowchart-elk'], modules: ['flowDiagram'] },
  { id: 'sequence', keywords: ['sequenceDiagram'], modules: ['sequenceDiagram'] },
  // stateDiagram-v2 的模組只是轉接，實作在 stateDiagram 與共用 chunk；`stateDiagram`（沒有 -v2）走舊的 detector
  { id: 'state', keywords: ['stateDiagram-v2', 'stateDiagram'], modules: ['stateDiagram-v2', 'stateDiagram'] },
  { id: 'pie', keywords: ['pie'], modules: ['pieDiagram'] },
  { id: 'class', keywords: ['classDiagram', 'classDiagram-v2'], modules: ['classDiagram', 'classDiagram-v2'] },
  { id: 'er', keywords: ['erDiagram'], modules: ['erDiagram'] },
  { id: 'gantt', keywords: ['gantt'], modules: ['ganttDiagram'] },
  { id: 'gitGraph', keywords: ['gitGraph'], modules: ['gitGraphDiagram'] },
  { id: 'c4', keywords: ['C4Context', 'C4Container', 'C4Component', 'C4Dynamic', 'C4Deployment'], modules: ['c4Diagram'] },
  { id: 'info', keywords: ['info'], modules: ['infoDiagram'] },
  { id: 'quadrantChart', keywords: ['quadrantChart'], modules: ['quadrantDiagram'] },
  { id: 'xychart', keywords: ['xychart-beta'], modules: ['xychartDiagram'] },
  { id: 'requirement', keywords: ['requirementDiagram', 'requirement'], modules: ['requirementDiagram'] },
  { id: 'journey', keywords: ['journey'], modules: ['journeyDiagram'] },
  { id: 'timeline', keywords: ['timeline'], modules: ['timeline-definition'] },
  { id: 'mindmap', keywords: ['mindmap'], modules: ['mindmap-definition'] },
  { id: 'kanban', keywords: ['kanban'], modules: ['kanban-definition'] },
  { id: 'sankey', keywords: ['sankey-beta'], modules: ['sankeyDiagram'] },
  // Mermaid 11.4.1 的 packet 模組檔名就叫 diagram-<hash>.mjs
  { id: 'packet', keywords: ['packet-beta'], modules: ['diagram'] },
  { id: 'block', keywords: ['block-beta'], modules: ['blockDiagram'] },
  { id: 'architecture', keywords: ['architecture-beta'], modules: ['architectureDiagram'] },
]

/**
 * **白名單**：本站打包的圖型（{@link MERMAID_DIAGRAM_TYPES} 的 id）。站上的圖只用 flowchart（含 graph）、stateDiagram-v2 與 sequenceDiagram
 * （各幾張由 mermaidDiagrams.test.ts 的站內掃描重算）；pie 依 wave 6 的規格保留——目前沒有任何一張 pie 會被畫出來
 * （唯一的 pie 原始碼在 diagramText.test.ts，是文字版解析器的測試資料，不經過 Mermaid），而 pie 是唯一需要
 * `@mermaid-js/parser`（langium，約 350 KB）的白名單圖型：把它拿掉，dist 的 JS 總和再少約 353 KB（2026-10-20 實測）。
 */
export const MERMAID_BUNDLED: readonly string[] = ['flowchart', 'sequence', 'state', 'pie']

const BUNDLED_IDS = new Set(MERMAID_BUNDLED)

/** 白名單圖型的所有模組（plugin 在 build 結束時確認它們都真的出現過） */
export const MERMAID_BUNDLED_MODULES: readonly string[] = MERMAID_DIAGRAM_TYPES.filter((t) => BUNDLED_IDS.has(t.id)).flatMap((t) => t.modules)

/** 依模組名稱（去掉 hash）找圖型；不在表裡的回 undefined */
export function mermaidTypeOfModule(module: string): MermaidDiagramType | undefined {
  return MERMAID_DIAGRAM_TYPES.find((t) => t.modules.includes(module))
}

/** 這個模組要不要打包（只看白名單；不在對照表裡的新模組一律不打包） */
export function isBundledMermaidModule(module: string): boolean {
  return MERMAID_BUNDLED_MODULES.includes(module)
}

/**
 * mermaid.core.mjs 裡動態 import 的路徑 → 模組名稱：`./chunks/mermaid.core/ganttDiagram-NTVNEXSI.mjs` → `ganttDiagram`、
 * `./chunks/mermaid.core/stateDiagram-v2-4JROLMXI.mjs` → `stateDiagram-v2`。不是這種形式的、以及共用的 `chunk-<hash>.mjs` 回 null。
 */
export function mermaidLoaderModule(specifier: string): string | null {
  const m = /^\.\/chunks\/mermaid\.core\/(.+)-[A-Z0-9]{8}\.mjs$/.exec(specifier)
  return m && m[1] !== 'chunk' ? m[1] : null
}

/** 原始碼開頭的關鍵字（跳過 YAML front matter、`%%{init: …}%%` 指令與 `%%` 註解）；沒有就回 null */
export function mermaidDiagramKeyword(source: string): string | null {
  let s = source.replace(/^\uFEFF/, '').replace(/^\s*---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, '')
  for (;;) {
    s = s.replace(/^\s+/, '')
    if (s.startsWith('%%{')) {
      const end = s.indexOf('}%%')
      if (end < 0) return null
      s = s.slice(end + 3)
    } else if (s.startsWith('%%')) {
      const nl = s.indexOf('\n')
      s = nl < 0 ? '' : s.slice(nl + 1)
    } else break
  }
  const m = /^[A-Za-z][\w-]*/.exec(s)
  return m ? m[0] : null
}

/** 依關鍵字找圖型（`flowchart` → flowchart、`stateDiagram-v2` → state）；不是 Mermaid 的關鍵字回 undefined */
export function mermaidTypeOfKeyword(keyword: string): MermaidDiagramType | undefined {
  return MERMAID_DIAGRAM_TYPES.find((t) => t.keywords.includes(keyword))
}

/**
 * 原始碼用的是 Mermaid 認得、但**沒有打包**的圖型時回傳該圖型；其餘（白名單內、或根本不是 Mermaid 關鍵字——那是語法錯誤，交給 Mermaid 報）回 null。
 */
export function unbundledMermaidDiagram(source: string): MermaidDiagramType | null {
  const kw = mermaidDiagramKeyword(source)
  const t = kw === null ? undefined : mermaidTypeOfKeyword(kw)
  return t && !BUNDLED_IDS.has(t.id) ? t : null
}

/** 用到沒打包的圖型時的錯誤訊息（dev 的檢查與 build 的 stub 用同一句）；`name` 是圖型 id，或不在對照表裡的模組名稱 */
export function unbundledMermaidMessage(name: string): string {
  return `這個圖型沒有打包進本站：${name}。要用它請把 '${name}' 加進 src/components/mermaidDiagrams.ts 的 MERMAID_BUNDLED（白名單），再重新建置。`
}

/** stub 模組的 id 前綴（Rollup 的慣例：`\0` 開頭的 id 是虛擬模組，其他 plugin 不會去讀檔） */
export const MERMAID_STUB_PREFIX = '\0mermaid-unbundled:'

/**
 * 不打包的圖型模組換成的 stub：先匯出 `diagram`（mermaid.core.mjs 解構的名字），模組一執行就丟錯，
 * 所以 `await import(...)` 被拒絕、Mermaid 的 render 失敗，`Mermaid` 元件顯示這句訊息。
 */
export function mermaidStubSource(module: string): string {
  const name = mermaidTypeOfModule(module)?.id ?? module
  return `export const diagram = null;\nthrow new Error(${JSON.stringify(unbundledMermaidMessage(name))});\n`
}
