/**
 * Service worker 的資產清單（純函式，不碰檔案系統；plugins/swPlugin.ts 負責讀寫檔案，src/app/swManifest.test.ts 測這裡）。
 *
 * - `precache`：index.html 以及它「直接」引用的檔案（entry script、modulepreload、樣式表、預載的 KaTeX 字型、favicon）。
 *   SW install 時整批抓下來；lazy 載入的路由 chunk 不在裡面（兩百多個、近 20 MB），它們在第一次被用到時由 SW 的 cache-first 路由存起來。
 * - `assets`：這次建置輸出的全部檔案（相對於 base 的路徑）。SW 啟動時用它判斷 assets 快取裡哪些是舊 hash、可以刪；
 *   page 送來的 CACHE_URLS 也只接受清單裡有的檔案。
 * - `version`：由呼叫端算（內容雜湊），用在 shell 快取的名字。
 */
export interface SwBuild {
  version: string
  precache: string[]
  assets: string[]
}

/** 不放進清單的輸出檔：SW 自己（由瀏覽器管）、source map */
const EXCLUDED = /(^|\/)(sw\.js|sw-routes\.js|index\.html)$|\.map$/

/** 把 HTML 裡的 href／src 轉成相對於 base 的路徑；外部網址與 data: 回 null */
export function normalizeAssetPath(href: string, base: string): string | null {
  if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) return null
  let p = href.replace(/[?#].*$/, '')
  if (base !== './' && base !== '' && p.startsWith(base)) p = p.slice(base.length)
  p = p.replace(/^(\.\/)+/, '').replace(/^\/+/, '')
  return p === '' ? null : p
}

const TAG_RE = /<(script|link)\b[^>]*>/gi

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tag)
  return m ? (m[2] ?? m[3] ?? '') : null
}

const PRECACHE_RELS = new Set(['stylesheet', 'modulepreload', 'preload', 'icon', 'shortcut icon'])

/** index.html 直接引用、值得在 install 時抓下來的檔案（含 'index.html' 自己，排第一個） */
export function extractPrecache(html: string, base: string): string[] {
  const out: string[] = ['index.html']
  const add = (href: string | null) => {
    if (href === null) return
    const p = normalizeAssetPath(href, base)
    if (p !== null && !out.includes(p)) out.push(p)
  }
  for (const m of html.matchAll(TAG_RE)) {
    const tag = m[0]
    if (m[1].toLowerCase() === 'script') {
      add(attr(tag, 'src'))
    } else {
      const rel = (attr(tag, 'rel') ?? '').toLowerCase()
      if (PRECACHE_RELS.has(rel)) add(attr(tag, 'href'))
    }
  }
  return out
}

/** Rollup bundle 裡一個 chunk 的相關欄位（`OutputChunk` 的子集，方便測試時直接給物件） */
export interface ChunkLike {
  fileName: string
  facadeModuleId?: string | null
  imports?: readonly string[]
  viteMetadata?: { importedCss?: ReadonlySet<string> | readonly string[] }
}

/**
 * 首頁（`src/pages/dashboard/index.tsx` 的路由 chunk）以及它遞移的「靜態」相依（`imports`）與樣式表（`importedCss`）。
 * 首頁是 `lazyWithRetry(import(...))`，不在 index.html 的直接引用裡；從分享的章節連結進站的讀者若離線，沒有這份就回不了首頁。
 * `dynamicImports` 不展開（Mermaid、Plotly 等延後載入的大檔不在首屏）。找不到首頁 chunk 回傳 []。
 */
export function dashboardPrecache(chunks: readonly ChunkLike[]): string[] {
  const byName = new Map(chunks.map((c) => [c.fileName, c]))
  const root = chunks.find((c) => (c.facadeModuleId ?? '').replace(/\\/g, '/').endsWith('/src/pages/dashboard/index.tsx'))
  if (!root) return []
  const out: string[] = []
  const seen = new Set<string>()
  const visit = (name: string) => {
    if (seen.has(name)) return
    seen.add(name)
    out.push(name)
    const c = byName.get(name)
    if (!c) return
    for (const css of c.viteMetadata?.importedCss ?? []) if (!seen.has(css)) { seen.add(css); out.push(css) }
    for (const dep of c.imports ?? []) visit(dep)
  }
  visit(root.fileName)
  return out
}

/**
 * @param fileNames bundle 的輸出檔名（相對於 outDir，例如 `assets/index-gDEA623g.js`）
 * @param extraPrecache 除了 index.html 直接引用的檔案之外要預快取的檔案（例如 `dashboardPrecache` 的結果）；不在 fileNames 裡的會被丟掉，已在 precache 裡的不重複
 */
export function buildSwManifest(
  html: string,
  fileNames: readonly string[],
  base: string,
  version: string,
  extraPrecache: readonly string[] = [],
): SwBuild {
  const assets = fileNames.filter((n) => !EXCLUDED.test(n)).sort()
  const precache = extractPrecache(html, base)
  const known = new Set(assets)
  for (const p of extraPrecache) if (known.has(p) && !precache.includes(p)) precache.push(p)
  return { version, precache, assets }
}

export const SW_BUILD_PLACEHOLDER = 'var BUILD = null /*__SW_BUILD__*/'

/** 把清單寫進 sw.js 原始碼；找不到佔位字串就丟錯（不要悄悄產出沒有清單的 SW） */
export function injectSwBuild(source: string, build: SwBuild): string {
  if (!source.includes(SW_BUILD_PLACEHOLDER)) throw new Error('sw.js 裡找不到 ' + SW_BUILD_PLACEHOLDER)
  return source.replace(SW_BUILD_PLACEHOLDER, () => `var BUILD = ${JSON.stringify(build)}`)
}
