import type { Plugin } from 'vite'
import { MERMAID_BUNDLED_MODULES, MERMAID_STUB_PREFIX, isBundledMermaidModule, mermaidLoaderModule, mermaidStubSource } from '../src/components/mermaidDiagrams'

/**
 * build 時只打包白名單裡的 Mermaid 圖型（白名單與對照表在 src/components/mermaidDiagrams.ts）。
 *
 * Mermaid 的每一種圖型都在 mermaid.core.mjs 以 `import("./chunks/mermaid.core/<模組>-<hash>.mjs")` 動態載入。
 * 這個 plugin 在 Rollup 解析這些**動態** import 時（`resolveDynamicImport`，只有動態 import 會經過它，
 * 所以 mermaid.core.mjs 對 `chunk-*.mjs` 的靜態 import 不受影響），把不在白名單的模組換成虛擬的 stub 模組（`load`）：
 * stub 一執行就丟出「這個圖型沒有打包進本站：<名稱>」。原本的模組沒有人 import，它獨占的依賴（cytoscape 等）也就不會進 dist。
 *
 * 只在 `vite build` 作用（`apply: 'build'`）：dev server 由 esbuild 預先打包 mermaid，不經過 Rollup 的 resolve；
 * dev 與測試裡同樣的錯誤由 `Mermaid` 元件與 `renderMermaidForTest` 在呼叫 Mermaid 之前丟出。
 * build 結束時檢查白名單的每個模組都真的出現過；mermaid 升級後檔名或結構變了就讓 build 失敗（否則所有圖都會被換成 stub）。
 */

/** mermaid 的進入點（Vite 依 package.json 的 exports 解析到這個檔案） */
const MERMAID_ENTRY = /[\\/]node_modules[\\/]mermaid[\\/]dist[\\/]mermaid\.core\.mjs$/

/**
 * 一個動態 import 要換成 stub 嗎：是 mermaid.core.mjs 載入圖型模組、而且模組不在白名單 → 回傳 stub 的 id；否則 null（照常解析）。
 * `seen` 收集看過的圖型模組（含白名單內的）。
 */
export function resolveMermaidDiagramImport(specifier: unknown, importer: string | undefined, seen?: Set<string>): string | null {
  if (typeof specifier !== 'string' || !importer || !MERMAID_ENTRY.test(importer)) return null
  const module = mermaidLoaderModule(specifier)
  if (module === null) return null
  seen?.add(module)
  return isBundledMermaidModule(module) ? null : MERMAID_STUB_PREFIX + module
}

/** stub 的原始碼；不是 stub 的 id 回 null */
export function loadMermaidStub(id: string): string | null {
  return id.startsWith(MERMAID_STUB_PREFIX) ? mermaidStubSource(id.slice(MERMAID_STUB_PREFIX.length)) : null
}

/** build 結束時：看到了 mermaid 的進入點（seen 非空）卻缺了白名單的模組 → 回傳錯誤訊息；沒問題回 null */
export function missingBundledMermaidModules(seen: ReadonlySet<string>): string | null {
  if (seen.size === 0) return null
  const missing = MERMAID_BUNDLED_MODULES.filter((m) => !seen.has(m))
  if (missing.length === 0) return null
  return (
    `mermaid.core.mjs 裡找不到白名單圖型的模組：${missing.join('、')}（看到的：${[...seen].sort().join('、')}）。` +
    'mermaid 升級後模組改名了？請更新 src/components/mermaidDiagrams.ts 的 MERMAID_DIAGRAM_TYPES。'
  )
}

export function mermaidDiagramWhitelist(): Plugin {
  const seen = new Set<string>()
  return {
    name: 'lmspll-mermaid-diagram-whitelist',
    apply: 'build',
    enforce: 'pre',
    buildStart() {
      seen.clear()
    },
    resolveDynamicImport(specifier, importer) {
      return resolveMermaidDiagramImport(specifier, importer, seen)
    },
    load(id) {
      return loadMermaidStub(id)
    },
    buildEnd(error) {
      if (error) return
      const msg = missingBundledMermaidModules(seen)
      if (msg) this.error(msg)
    },
  }
}
