import { useEffect, useState } from 'react'
import './swUpdate.css'

/**
 * Service worker 更新提示（public/sw.js 不會自動 skipWaiting）。
 *
 * 流程：新版 sw.js 下載、install 完成 → 停在 `registration.waiting` → 這裡顯示「網站已更新：重新整理」
 * → 使用者按下才對 waiting worker 送 `{ type: 'SKIP_WAITING' }` → 新 worker 接管（controllerchange）→ reload。
 * 第一次安裝（頁面還沒有 controller）不是「更新」，不顯示。只有按按鈕的那個分頁會 reload，其他分頁不被打斷。
 */

/** 這個元件與 helper 只用到 registration 的這幾個成員（測試可以用 EventTarget 假造） */
export type WatchedRegistration = Pick<ServiceWorkerRegistration, 'waiting' | 'installing' | 'addEventListener' | 'removeEventListener'>

export interface WatchOptions {
  /** 頁面目前是否已被某個 service worker 控制（預設讀 navigator.serviceWorker.controller）；沒有 controller 的第一次安裝不算更新 */
  hasController?: () => boolean
}

function defaultHasController(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.serviceWorker?.controller
}

/**
 * 監看 registration，有 waiting worker 時呼叫 `onWaiting(worker)`，它被別的分頁啟用或失效時呼叫 `onWaiting(null)`。
 * 回傳取消監看的函式。
 */
export function watchWaitingWorker(
  reg: WatchedRegistration,
  onWaiting: (worker: ServiceWorker | null) => void,
  opts: WatchOptions = {},
): () => void {
  const hasController = opts.hasController ?? defaultHasController
  const cleanups: Array<() => void> = []
  let disposed = false

  const follow = (worker: ServiceWorker) => {
    const onState = () => {
      if (disposed) return
      if (worker.state === 'installed' && hasController()) onWaiting(worker)
      else if (worker.state === 'activated' || worker.state === 'redundant') onWaiting(null)
    }
    worker.addEventListener('statechange', onState)
    cleanups.push(() => worker.removeEventListener('statechange', onState))
    onState()
  }

  if (reg.waiting && hasController()) follow(reg.waiting)
  if (reg.installing) follow(reg.installing)
  const onUpdateFound = () => {
    if (reg.installing) follow(reg.installing)
  }
  reg.addEventListener('updatefound', onUpdateFound)
  return () => {
    disposed = true
    reg.removeEventListener('updatefound', onUpdateFound)
    cleanups.forEach((fn) => fn())
  }
}

export interface ActivateOptions {
  /** 預設 window.location.reload() */
  reload?: () => void
  /** controllerchange 的來源（預設 navigator.serviceWorker）；沒有就直接 reload */
  container?: Pick<ServiceWorkerContainer, 'addEventListener' | 'removeEventListener'> | null
  /** 送了 SKIP_WAITING 卻沒等到 controllerchange 時，多久之後仍然 reload（預設 4000 ms） */
  fallbackMs?: number
}

/** 使用者按下「重新整理」：叫 waiting worker 接手，接手後 reload（只 reload 一次） */
export function activateWaitingWorker(worker: ServiceWorker, opts: ActivateOptions = {}): void {
  const reload = opts.reload ?? (() => window.location.reload())
  const container = opts.container === undefined ? (typeof navigator !== 'undefined' ? (navigator.serviceWorker ?? null) : null) : opts.container
  let done = false
  const finish = () => {
    if (done) return
    done = true
    container?.removeEventListener('controllerchange', finish)
    reload()
  }
  if (!container) {
    reload()
    return
  }
  container.addEventListener('controllerchange', finish)
  setTimeout(finish, opts.fallbackMs ?? 4000)
  worker.postMessage({ type: 'SKIP_WAITING' })
}

export interface SwUpdatePromptProps extends WatchOptions, ActivateOptions {
  registration: WatchedRegistration | null
}

/** 浮在視窗底部的更新提示；沒有 waiting worker、或使用者按了「稍後」就不渲染 */
export function SwUpdatePrompt({ registration, hasController, ...activate }: SwUpdatePromptProps) {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    if (!registration) return
    return watchWaitingWorker(registration, setWaiting, { hasController })
    // hasController 通常是穩定的函式或未提供
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registration])

  if (!waiting || dismissed) return null
  return (
    <div className="c-sw-update" role="status" aria-live="polite" data-testid="sw-update">
      <span>網站已更新：重新整理以啟用新版與其離線快取。</span>
      <button type="button" className="btn btn-primary" onClick={() => activateWaitingWorker(waiting, activate)}>
        重新整理
      </button>
      <button type="button" className="btn" onClick={() => setDismissed(true)}>
        稍後
      </button>
    </div>
  )
}
