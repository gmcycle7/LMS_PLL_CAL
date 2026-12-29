import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useLocation } from 'react-router-dom'
import { MODE_SHORT, useSettingsOptional, type LearningMode } from '@/app/settings'
import { allGatePlaceholders, gatePlaceholderFor, onRevealMiss, replaceRouteParam, revealAnchor, scrollToElement, waitAndReveal, type RevealMiss } from './anchor'
import { expandGates } from './modeGate'

/**
 * 深連結指到 Beginner 收起的段落（ModeGate 佔位）時的提示。
 *
 * 流程：?f=F-14.24 或 ?a=<id> 載入 → anchor.ts 的 waitAndReveal 發現目標在某個佔位的 data-gate-ids 裡（或等到逾時、
 * 頁面上有佔位）→ notifyRevealMiss → 這個元件顯示一條固定在畫面下方的提示：
 *   「這一條在 Engineer 模式才展開」＋［展開這一段並跳過去］（只在這一頁、這一次瀏覽展開，全站模式不變）＋［改成 Engineer 模式（全站）］。
 * 按下去後立刻（flushSync）重繪，再 revealAnchor；目標若是晚一點才畫的（lazy 圖表）就改成 waitAndReveal。
 * 提示由 AnchorDeepLink 掛載（PageFrame 每頁都有）；換頁就關掉。
 */

interface ShownMiss extends RevealMiss {
  /** 目標所在的佔位（precise）；null = 只知道這一頁有收起的段落（逾時才通知的情形） */
  gate: HTMLElement | null
  /** 要全站切到哪個模式才保證展開：精確時是那一段的 min，不確定時是這一頁所有佔位裡最高的 */
  min: LearningMode
  status: 'ask' | 'failed'
}

const RANK: Record<LearningMode, number> = { beginner: 0, engineer: 1, research: 2 }
const asMode = (v: string | null): LearningMode => (v === 'research' ? 'research' : 'engineer')

/** 提示上的目標名稱：公式 ?f=F-14.24 → 「公式 F-14.24」（英數字後面補一個空格再接中文），其他錨點 → 「這個連結的目標」 */
function targetLabel(m: RevealMiss): string {
  return m.param === 'f' && m.value ? `公式 ${m.value} ` : '這個連結的目標'
}

export function GateRevealHint() {
  const { pathname } = useLocation()
  const settings = useSettingsOptional()
  const [miss, setMiss] = useState<ShownMiss | null>(null)
  const cancelRetry = useRef<(() => void) | null>(null)

  // 換頁：提示與進行中的重試都作廢
  useEffect(() => {
    setMiss(null)
    return () => {
      cancelRetry.current?.()
      cancelRetry.current = null
    }
  }, [pathname])

  useEffect(
    () =>
      onRevealMiss((m) => {
        const gate = gatePlaceholderFor(m.domId)
        const all = allGatePlaceholders()
        if (!gate && all.length === 0) return false // 沒有收起的段落：不是這個元件的事（呼叫端自己處理「找不到」）
        const min = gate ? asMode(gate.getAttribute('data-min')) : all.map((el) => asMode(el.getAttribute('data-min'))).reduce((a, b) => (RANK[b] > RANK[a] ? b : a), 'engineer' as LearningMode)
        setMiss({ ...m, gate, min, status: 'ask' })
        // 讓讀者看到「它會在這裡展開」：捲到那個佔位（只在知道是哪一個的時候）
        if (gate) scrollToElement(gate)
        return true
      }),
    [],
  )

  if (!miss) return null

  /** 展開之後跳過去；目標沒有立刻出現（lazy 內容）就等最多 3 秒，仍然沒有就改顯示「還是找不到」 */
  const jump = (m: ShownMiss) => {
    if (revealAnchor(m.domId, { param: m.param, value: m.value })) {
      setMiss(null)
      return
    }
    setMiss({ ...m, status: 'ask' })
    cancelRetry.current?.()
    cancelRetry.current = waitAndReveal(m.domId, {
      timeoutMs: 3000,
      onReveal: () => {
        if (m.param && m.value) replaceRouteParam(m.param, m.value)
        setMiss(null)
      },
      onMiss: (reason) => {
        if (reason === 'timeout') setMiss({ ...m, status: 'failed' })
      },
    })
  }

  const expandHere = () => {
    const m = miss
    flushSync(() => expandGates(m.gate ? { ids: [m.domId] } : { all: true }))
    jump(m)
  }
  const switchMode = () => {
    const m = miss
    if (!settings) return
    flushSync(() => settings.setMode(m.min))
    jump(m)
  }

  const target = targetLabel(miss)
  const modeName = MODE_SHORT[miss.min]
  return (
    <div className="c-gatehint" role="status" data-gate-hint={miss.domId} data-gate-hint-status={miss.status}>
      {miss.status === 'failed' ? (
        <p className="c-gatehint-text">展開之後還是找不到{target}：它可能在尚未完成的區塊，或已經被改名。</p>
      ) : miss.gate ? (
        <p className="c-gatehint-text">
          <strong>這一條在 {modeName} 模式才展開</strong>：{target}在目前收起的段落裡（你現在是 Beginner 模式）。
        </p>
      ) : (
        <p className="c-gatehint-text">
          <strong>這一頁有 Beginner 模式收起的段落</strong>：{target}可能就在其中（它們在 {modeName} 模式才展開）。
        </p>
      )}
      <div className="c-gatehint-actions">
        {miss.status === 'ask' && (
          <>
            <button type="button" className="btn btn-primary" onClick={expandHere}>
              {miss.gate ? '展開這一段並跳過去' : '展開這一頁收起的段落並跳過去'}
            </button>
            {settings && (
              <button type="button" className="btn" onClick={switchMode} title={`把全站學習模式改成 ${modeName}（會記住）`}>
                改成 {modeName} 模式（全站）
              </button>
            )}
          </>
        )}
        <button type="button" className="btn" onClick={() => setMiss(null)}>
          關閉
        </button>
      </div>
    </div>
  )
}
