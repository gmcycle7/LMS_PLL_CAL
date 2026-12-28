import { useLayoutEffect, type ReactNode } from 'react'
import { mathText, scrollToElement } from '@/components'
import { useCaseData, type CaseDataKind } from './lazyData'

/** 佔位要保留的錨點：區塊的 id 與標題（目錄、PageOutline、JumpTo 在資料到之前就找得到它） */
export interface DeferredAnchor {
  id: string
  /** 標題（可含 `$…$`）；和真正的區塊標題一樣或是它的簡稱 */
  title: string
  /** 2 = 一節（`<section>` + h2，預設）；3 = 小節（h3） */
  level?: 2 | 3
}

/*
 * 捲到佔位之後，佔位被真正的區塊換掉（不同的 DOM 元素），scrollToElement 的位置校正追的是舊元素、會停掉，
 * 上面的區塊之後才長出來就會把目標推走。所以：佔位被捲到時（scrollToElement 會聚焦目標）記下它的 id，
 * 區塊渲染出來之後對同 id 的新元素再 scrollToElement 一次。使用者自己捲動、或超過 6 s 就作廢。
 */
const RETARGET_MS = 6000
const USER_EVENTS = ['wheel', 'touchstart', 'keydown', 'mousedown', 'pointerdown'] as const
let retarget: { id: string; at: number } | null = null
function cancelRetarget(): void {
  retarget = null
  for (const ev of USER_EVENTS) window.removeEventListener(ev, cancelRetarget)
}
function rememberRetarget(id: string): void {
  cancelRetarget()
  retarget = { id, at: Date.now() }
  for (const ev of USER_EVENTS) window.addEventListener(ev, cancelRetarget, { passive: true })
}

/** 佔位裡的一句話：idle／loading 一樣（讀者看到的是「快到了」），失敗時請他重新整理 */
function pendingText(status: 'idle' | 'loading' | 'error'): string {
  return status === 'error' ? '本節的資料載入失敗，請檢查網路連線後重新整理頁面。' : '本節的資料載入中…'
}

/**
 * 讀延後載入資料（`PRED`、`DITHER_NUM`、`DITHER`；./lazyData 的 CaseDeferredData）的區塊外框：資料到齊才渲染 children，
 * 之前在原位放佔位——每個 `anchors` 一個同 id、同標題的 `<section>`（或 h3），所以目錄、深連結、PageOutline 先找得到位置。
 * 載入時機見 `useCaseData`：第一個佔位接近視窗（900 px）、網址帶 `?a=`／`?f=`、列印前、點了指向本區塊內錨點的 JumpTo，
 * 或首屏完成後閒下來時。
 * children 用元素（`<S10Sim />`）即可：還沒到齊時元件根本不會被呼叫，不會讀到還沒載入的資料。
 */
export function CaseDataGate({ needs, anchors, children }: { needs: readonly CaseDataKind[]; anchors: readonly DeferredAnchor[]; children: ReactNode }) {
  const { status } = useCaseData(needs, anchors[0]?.id)
  const ids = anchors.map((a) => a.id).join(' ')
  useLayoutEffect(() => {
    if (status !== 'ready' || !retarget || !ids.split(' ').includes(retarget.id)) return
    const { id, at } = retarget
    cancelRetarget()
    const el = Date.now() - at <= RETARGET_MS ? document.getElementById(id) : null
    if (el) scrollToElement(el)
  }, [status, ids])
  if (status === 'ready') return <>{children}</>
  const text = pendingText(status)
  return (
    <>
      {anchors.map((a) =>
        (a.level ?? 2) === 2 ? (
          <section key={a.id} id={a.id} className="c-section cs-deferred" data-deferred={needs.join(' ')} aria-busy="true" onFocus={() => rememberRetarget(a.id)}>
            <h2 className="c-section-title">{mathText(a.title)}</h2>
            <div className="cs-data-pending" style={{ minHeight: 160 }} role="status">
              {text}
            </div>
          </section>
        ) : (
          <div key={a.id} className="cs-deferred" data-deferred={needs.join(' ')} aria-busy="true">
            <h3 id={a.id} onFocus={() => rememberRetarget(a.id)}>
              {mathText(a.title)}
            </h3>
            <div className="cs-data-pending" style={{ minHeight: 160 }} role="status">
              {text}
            </div>
          </div>
        ),
      )}
    </>
  )
}
