import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { SwUpdatePrompt } from './swUpdate'

/**
 * Service worker 的註冊（只在 production build 由 src/main.tsx 動態載入，dev server 與測試不會跑到這裡）。
 * public/sw.js 的策略與停用方式見 docs/dev/infra-api.md「Service worker」。
 */

/** localStorage 的開關：設成 'off' 就不註冊，而且下一次載入時會把已註冊的 SW 與快取清掉 */
export const SW_OPT_OUT_KEY = 'lmspll.sw'
export const SW_CACHE_PREFIX = 'lmspll-'
/** 兩次主動檢查更新之間的間隔（長時間開著的分頁） */
export const SW_UPDATE_CHECK_MS = 60 * 60 * 1000

/** sw.js 的網址：相對於 Vite 的 base（'./'、'/LMS_PLL_CAL/'），scope 取同一個目錄 */
export function swScriptUrl(base: string): string {
  return `${base.endsWith('/') ? base : base + '/'}sw.js`
}

export function swOptedOut(storage: Pick<Storage, 'getItem'> | null): boolean {
  try {
    return storage?.getItem(SW_OPT_OUT_KEY) === 'off'
  } catch {
    return false
  }
}

/** 取消註冊所有 service worker 並刪掉 lmspll- 開頭的快取（也可在 DevTools console 貼上這個函式的內容） */
export async function disableServiceWorker(): Promise<void> {
  const regs = (await navigator.serviceWorker?.getRegistrations?.()) ?? []
  await Promise.all(regs.map((r) => r.unregister()))
  if (typeof caches !== 'undefined') {
    const names = await caches.keys()
    await Promise.all(names.filter((n) => n.startsWith(SW_CACHE_PREFIX)).map((n) => caches.delete(n)))
  }
}

/**
 * 頁面第一次載入、SW 還沒接管時就下載好的檔案（首屏的路由 chunk、字型）不會經過 SW 的 fetch handler；
 * 這裡把它們的網址交給 SW，由它從瀏覽器的 HTTP 快取補進 assets 快取，離線時才開得起來。SW 端只收清單內且帶 hash 的檔案。
 */
export function loadedResourceUrls(): string[] {
  return performance
    .getEntriesByType('resource')
    .map((e) => e.name)
    .filter((u) => u.includes('/assets/'))
}

export async function startServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null
  let storage: Storage | null = null
  try {
    storage = localStorage
  } catch {
    storage = null
  }
  if (swOptedOut(storage)) {
    await disableServiceWorker().catch(() => {})
    return null
  }

  const wasControlled = !!navigator.serviceWorker.controller
  let reg: ServiceWorkerRegistration
  try {
    reg = await navigator.serviceWorker.register(swScriptUrl(import.meta.env.BASE_URL), {
      scope: import.meta.env.BASE_URL,
      updateViaCache: 'none',
    })
  } catch (err) {
    console.warn('[sw] 註冊失敗，網站照常運作（只是沒有離線快取）：', err)
    return null
  }

  const host = document.createElement('div')
  host.id = 'sw-update-root'
  document.body.appendChild(host)
  createRoot(host).render(createElement(SwUpdatePrompt, { registration: reg }))

  if (!wasControlled) {
    navigator.serviceWorker.ready
      .then((r) => r.active?.postMessage({ type: 'CACHE_URLS', urls: loadedResourceUrls() }))
      .catch(() => {})
  }
  const check = () => void reg.update().catch(() => {})
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check()
  })
  setInterval(check, SW_UPDATE_CHECK_MS)
  return reg
}
