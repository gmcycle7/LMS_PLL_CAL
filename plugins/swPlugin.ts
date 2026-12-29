import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'
import { buildSwManifest, dashboardPrecache, injectSwBuild, type ChunkLike } from './swManifest'

/**
 * build 結束後把「這次建置的資產清單與版本」寫進 dist/sw.js（public/sw.js 是原始檔，裡面的 `var BUILD = null` 是佔位）。
 * 版本 = 清單（檔名已含內容雜湊）與 index.html 的 SHA-256 前 10 碼：內容沒變就不會產生新版本、也就不會跳出更新提示。
 * 只在 `vite build` 作用；dev server 直接提供 public/sw.js（但 src/app/swRegister.ts 在 dev 不註冊它）。
 */
export function swManifestPlugin(): Plugin {
  let outDir = ''
  let base = './'
  let html = ''
  let names: string[] = []
  let dashboard: string[] = []
  return {
    name: 'lmspll-sw-manifest',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir)
      base = config.base
    },
    generateBundle(_options, bundle) {
      names = Object.keys(bundle)
      dashboard = dashboardPrecache(
        Object.values(bundle).flatMap((o) => (o.type === 'chunk' ? [o as unknown as ChunkLike] : [])),
      )
      const entry = bundle['index.html']
      html = entry && entry.type === 'asset' ? String(entry.source) : ''
    },
    closeBundle: {
      order: 'post',
      handler() {
        const file = path.join(outDir, 'sw.js')
        if (!existsSync(file) || !html) return
        const version = createHash('sha256').update(html).update(names.slice().sort().join('\n')).digest('hex').slice(0, 10)
        writeFileSync(file, injectSwBuild(readFileSync(file, 'utf8'), buildSwManifest(html, names, base, version, dashboard)))
      },
    },
  }
}
