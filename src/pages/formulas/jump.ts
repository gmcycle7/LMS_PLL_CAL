/**
 * 從公式速查頁「跳到另一頁的公式錨點」。
 *
 * 為什麼需要它：網站用 HashRouter，'#formula-F-12.9' 這種 hash 會被當成路由（找不到頁面），
 * 所以必須先 navigate('/ch/12')，等該頁（lazy chunk）渲染出 <figure id="formula-F-12.9"> 後再自己捲動。
 * 本模組在**模組層級**執行輪詢：公式頁 unmount 之後仍會繼續，直到找到錨點或逾時。
 *
 * 實際的「等錨點、展開祖先 <details>、捲動、聚焦與標示、之後的位置校正」全部交給共用的 links/anchor.ts（waitAndReveal／scrollToElement），
 * 這裡只留這一頁才有的兩件事：
 *   - 同一時間只有一個跳轉工作（新的取消舊的）；
 *   - 找不到時的處理：目標在 Beginner 收起的段落（ModeGate 佔位）→ 通知 GateRevealHint 顯示「這一條在 Engineer 模式才展開」＋
 *     「展開這一段並跳過去」（links/GateRevealHint.tsx）；沒有人接手才顯示小提示（可能只在 Research 模式顯示，或該章節尚未完成），
 *     可一鍵切到 Research 並重試。
 * 提示不依賴任何 CSS 檔案（樣式用 inline），因為目標頁面不一定載入本頁的 CSS。
 */

import { formulaDomId, notifyRevealMiss, openAncestors, waitAndReveal } from '@/components/links/anchor'

/** 展開 el 的所有祖先 <details>（共用實作在 links/anchor.ts；這裡保留舊的匯出名稱） */
export { openAncestors }

export interface JumpOptions {
  /** 最長等待時間（ms） */
  timeoutMs?: number
  /** 輪詢間隔（ms） */
  intervalMs?: number
  /** 找不到時可切換學習模式並重試（呼叫後會再等一次） */
  onSwitchMode?: () => void
  /** 目前是否已經是 Research 模式（是的話不顯示「切換」按鈕） */
  isResearch?: boolean
}

/** 公式 ID → 章節頁裡的錨點 id（= links/anchor.ts 的 formulaDomId） */
export const anchorIdOf = formulaDomId

let cancelActive: (() => void) | null = null

const TOAST_ID = 'fr-jump-toast'

export function removeToast() {
  document.getElementById(TOAST_ID)?.remove()
}

/** 小提示（不依賴 React）。buttons 由呼叫者提供文字與動作。 */
export function showToast(message: string, buttons: { label: string; onClick: () => void }[] = [], ttlMs = 9000) {
  removeToast()
  const box = document.createElement('div')
  box.id = TOAST_ID
  box.setAttribute('role', 'status')
  box.className = 'fr-toast'
  Object.assign(box.style, {
    position: 'fixed',
    left: '50%',
    bottom: '20px',
    transform: 'translateX(-50%)',
    maxWidth: 'min(92vw, 560px)',
    background: 'var(--surface, #fff)',
    color: 'var(--text, #1b2430)',
    border: '1px solid var(--border-strong, #b9c1cd)',
    borderLeft: '4px solid var(--warn, #9a6200)',
    borderRadius: '8px',
    boxShadow: '0 6px 24px rgba(0,0,0,0.18)',
    padding: '10px 14px',
    zIndex: '60',
    fontSize: '0.9rem',
    lineHeight: '1.5',
  } satisfies Partial<CSSStyleDeclaration>)
  const p = document.createElement('div')
  p.textContent = message
  box.appendChild(p)
  const row = document.createElement('div')
  Object.assign(row.style, { display: 'flex', gap: '8px', marginTop: '8px', flexWrap: 'wrap', justifyContent: 'flex-end' })
  const all = [...buttons, { label: '關閉', onClick: () => undefined }]
  for (const b of all) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'btn'
    btn.textContent = b.label
    btn.addEventListener('click', () => {
      removeToast()
      b.onClick()
    })
    row.appendChild(btn)
  }
  box.appendChild(row)
  document.body.appendChild(box)
  window.setTimeout(() => {
    if (document.getElementById(TOAST_ID) === box) box.remove()
  }, ttlMs)
}

/**
 * 等待 id 為 anchorId 的元素出現後捲過去（links/anchor.ts 的 waitAndReveal）。回傳取消函式。
 * 同一時間只有一個跳轉工作；新的工作會取消舊的。
 * label 是顯示在「找不到」提示裡的名稱（公式 ID）；anchorId 正好是 formula-<label> 時，通知 GateRevealHint 的定位參數是 ?f=<label>。
 */
export function waitForAnchor(anchorId: string, label: string, opts: JumpOptions = {}): () => void {
  cancelActive?.()
  const isFormula = anchorId === formulaDomId(label)
  const cancelWait = waitAndReveal(anchorId, {
    timeoutMs: opts.timeoutMs ?? 5000,
    intervalMs: opts.intervalMs,
    onMiss: (reason) => {
      const handled = notifyRevealMiss({ domId: anchorId, reason, param: isFormula ? 'f' : undefined, value: isFormula ? label : undefined })
      if (reason === 'gated' || handled) return handled
      // 逾時，而且沒有收起的段落可以展開：說明原因，非 Research 模式可一鍵切換並重試
      cancelActive = null
      const buttons =
        opts.onSwitchMode && !opts.isResearch
          ? [
              {
                label: '切換到 Research 模式並重試',
                onClick: () => {
                  opts.onSwitchMode?.()
                  waitForAnchor(anchorId, label, { ...opts, isResearch: true })
                },
              },
            ]
          : []
      showToast(
        `在這一頁找不到公式 ${label} 的錨點：它可能只在 Research 模式顯示、位於尚未展開的區塊，或該章節尚未完成。`,
        buttons,
      )
    },
  })
  const cancel = () => {
    cancelWait()
    if (cancelActive === cancel) cancelActive = null
  }
  cancelActive = cancel
  return cancel
}

/** 公式 ID → 等待並捲到 #formula-<id> */
export function jumpToFormula(formulaId: string, opts: JumpOptions = {}): () => void {
  return waitForAnchor(anchorIdOf(formulaId), formulaId, opts)
}
