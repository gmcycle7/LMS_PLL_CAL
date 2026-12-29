#!/usr/bin/env node
/**
 * 量每一頁每張方塊圖的實際尺寸，找出「比版面寬、要橫向捲動」或「縮得太小」的圖。
 *   node scripts/diagram-audit.mjs --base http://localhost:5173 --routes /ch/05,/ch/06 [--viewport desktop|mobile]
 *        [--mode beginner|engineer|research] [--json out.json]
 * 預設用 Research 模式（內容最多），並把收合的 <details> 全部展開，才量得到藏在裡面的圖。
 * 每張圖輸出：序號、圖說開頭、自然寬×高（px）、顯示倍率、超出版面的寬度（px，0 表示放得下）。
 */
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import puppeteer from 'puppeteer-core'

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, arr) => (a.startsWith('--') ? [...acc, [a.slice(2), arr[i + 1] ?? '']] : acc), []),
)
const base = (args.base ?? 'http://localhost:5173').replace(/\/$/, '')
const routes = (args.routes ?? '/').split(',')
const vp = args.viewport === 'mobile' ? { width: 375, height: 812, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { width: 1280, height: 900 }
const mode = args.mode ?? 'research'
const chrome = args.chrome ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

/**
 * 開發伺服器在別人改檔時會讓頁面整頁重新載入，量到一半的 evaluate 會丟出
 * 「Execution context was destroyed」。遇到這類暫時性錯誤就整頁重來。
 */
async function withRetry(label, fn, tries = 5) {
  for (let i = 1; ; i++) {
    try {
      return await fn()
    } catch (e) {
      const transient = /Execution context was destroyed|detached Frame|Target closed|Cannot find context|Session closed|Navigating frame was detached|Navigation timeout|TimeoutError|Waiting for selector/i.test(String(e))
      if (!transient || i >= tries) throw e
      console.error(`（${label}：頁面在途中被重新載入，重試第 ${i} 次）`)
      await new Promise((r) => setTimeout(r, 2000))
    }
  }
}

const profileDir = join(tmpdir(), `lmspll-audit-${process.pid}`)
const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: true,
  // 圖很多的頁（案例頁 40 張以上）一次 evaluate 會超過 puppeteer 預設的 180 s
  protocolTimeout: 900000,
  userDataDir: profileDir,
  args: ['--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
})
const all = []
try {
  for (const route of routes) {
    // 每一頁開新分頁：HashRouter 換 hash 不會重新載入，舊頁的圖會被誤算進來
    const rows = await withRetry(route, async () => {
      const page = await browser.newPage()
      await page.setViewport(vp)
      await page.evaluateOnNewDocument((m) => localStorage.setItem('lmspll.mode', m), mode)
      await page.goto(`${base}/#${route}`, { waitUntil: 'domcontentloaded', timeout: 120000 })
      await page.waitForSelector('article.page', { timeout: 60000 })
      try {
        return await page.evaluate(async () => {
          const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
          // 延後渲染的節（[data-deferred]，案例頁）聽 beforeprint 就載入；緊接著送 afterprint，讓列印用的展開還原
          window.dispatchEvent(new Event('beforeprint'))
          window.dispatchEvent(new Event('afterprint'))
          for (let t = 0; t < 300 && document.querySelector('[data-deferred]'); t++) await sleep(100)
          document.querySelectorAll('details').forEach((d) => (d.open = true))
          await sleep(300)
          const figs = [...document.querySelectorAll('figure.c-mermaid')]
          const out = []
          for (let i = 0; i < figs.length; i++) {
            const f = figs[i]
            f.scrollIntoView({ block: 'center' })
            for (let t = 0; t < 120 && !f.querySelector('.c-mermaid-svg svg') && !f.querySelector('.c-mermaid-error'); t++) await sleep(100)
            await sleep(60)
            const svg = f.querySelector('.c-mermaid-svg svg')
            const box = f.querySelector('.c-mermaid-svg')
            const cap = f.querySelector('figcaption')?.cloneNode(true)
            cap?.querySelectorAll('.katex-mathml').forEach((n) => n.remove())
            const caption = (cap?.textContent ?? '').slice(0, 40)
            if (!svg || !box) {
              out.push({ i: i + 1, caption, error: (f.querySelector('.c-mermaid-error')?.textContent ?? 'not rendered').slice(0, 120) })
              continue
            }
            const vb = svg.viewBox.baseVal
            const shown = svg.getBoundingClientRect().width
            out.push({
              i: i + 1,
              caption,
              natural: `${Math.round(vb.width)}x${Math.round(vb.height)}`,
              scale: Number((shown / vb.width).toFixed(3)),
              overflow: Math.max(0, Math.round(box.scrollWidth - box.clientWidth)),
              unsupported: /Unsupported markdown/.test(svg.textContent ?? ''),
            })
          }
          return out
        })
      } finally {
        await page.close().catch(() => undefined)
      }
    })
    for (const r of rows) all.push({ route, ...r })
    console.log(`\n${route}（${rows.length} 張）`)
    for (const r of rows) {
      const flag = r.error ? `ERROR ${r.error}` : `${r.natural}  ×${r.scale}${r.overflow ? (args.viewport === 'mobile' ? `  框內橫向捲動 ${r.overflow}px（手機上是預期行為）` : `  超出 ${r.overflow}px`) : ''}${r.unsupported ? '  UNSUPPORTED-MARKDOWN' : ''}`
      console.log(`  ${String(r.i).padStart(2)}  ${flag}  ${r.caption}`)
    }
  }
} finally {
  await browser.close()
  rmSync(profileDir, { recursive: true, force: true })
}
if (args.json) writeFileSync(args.json, JSON.stringify(all, null, 1))
if (args.strict !== undefined) {
  // CI（layout-audit.yml）：桌機上不該有超出、畫不出來、太高或縮到看不清楚的圖
  const maxHeight = Number(args['max-height'] ?? 900)
  const minScale = Number(args['min-scale'] ?? 0.8)
  const bad = all.flatMap((r) => {
    const h = Math.round(Number(String(r.natural ?? '').split('x')[1]) * (r.scale ?? 1))
    const why = [r.error && `ERROR ${r.error}`, r.unsupported && 'UNSUPPORTED-MARKDOWN', args.viewport !== 'mobile' && r.overflow > 0 && `超出 ${r.overflow}px`, h > maxHeight + 1 && `高 ${h}px > ${maxHeight}`, args.viewport !== 'mobile' && r.scale < minScale && `縮放 ×${r.scale} < ${minScale}`].filter(Boolean)
    return why.length > 0 ? [`${r.route} 第 ${r.i} 張：${why.join('、')}　${r.caption}`] : []
  })
  if (all.length === 0) bad.push('一張圖都沒有量到（頁面沒開成功？）')
  console.log(`\n--strict：${all.length} 張，${bad.length} 張有問題`)
  for (const b of bad) console.log(`  ✗ ${b}`)
  if (bad.length > 0) process.exitCode = 1
}
