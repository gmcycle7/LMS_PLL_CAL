import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { mathText } from '@/components/Tex'
import { GATE_ATTR, GATE_IDS_ATTR } from '@/components/links/anchor'
import { gateExpansionVersion, gateIdsOf, isGateExpanded, subscribeGateExpansion } from '@/components/links/modeGate'
import { useNavigationInfo } from './navigation'

/** 三種學習模式共用同一計算核心，只改變呈現細節（規格 §18.2）。 */
export type LearningMode = 'beginner' | 'engineer' | 'research'
export type ThemeChoice = 'light' | 'dark' | 'system'

export const MODES: readonly LearningMode[] = ['beginner', 'engineer', 'research'] as const

export const MODE_LABEL: Record<LearningMode, string> = {
  beginner: 'Beginner 入門',
  engineer: 'Engineer 工程',
  research: 'Research 研究',
}

/** 窄螢幕（≤480px）頂列下拉選單用的短標籤，避免被截成「Engineer …」 */
export const MODE_SHORT: Record<LearningMode, string> = {
  beginner: 'Beginner',
  engineer: 'Engineer',
  research: 'Research',
}

/** 章節頁頂端的一行提示（PageFrame 顯示） */
export const MODE_HINT: Record<LearningMode, string> = {
  beginner: '目前是 Beginner 模式：推導與程式碼預設收合，右上角可切換。',
  engineer: '目前是 Engineer 模式：顯示假設、單位與硬體對應等工程細節，推導可一鍵展開，右上角可切換。',
  research: '目前是 Research 模式：推導預設展開，額外顯示嚴格條件、反例與 Monte Carlo 細節，右上角可切換。',
}

/** 第一次造訪（localStorage 還沒有 lmspll.mode）時的預設模式：只有微積分基礎的讀者先看 Beginner 版 */
export const DEFAULT_MODE: LearningMode = 'beginner'

export const MODE_STORAGE_KEY = 'lmspll.mode'
export const THEME_STORAGE_KEY = 'lmspll.theme'

const MODE_RANK: Record<LearningMode, number> = { beginner: 0, engineer: 1, research: 2 }

interface Settings {
  mode: LearningMode
  setMode: (m: LearningMode) => void
  /** localStorage 已有合法的 lmspll.mode（讀者選過，或這次工作階段剛選）；false 時 PageFrame 顯示一次性的模式選擇器 */
  modeChosen: boolean
  theme: ThemeChoice
  setTheme: (t: ThemeChoice) => void
  /** 目前實際套用的主題（system 解析後） */
  resolvedTheme: 'light' | 'dark'
  /** 目前模式是否至少為 min */
  atLeast: (min: LearningMode) => boolean
}

const SettingsContext = createContext<Settings | null>(null)

/** 讀 localStorage；沒有或不合法時回傳 null */
function readStored<T extends string>(key: string, allowed: readonly T[]): T | null {
  try {
    const v = localStorage.getItem(key)
    return v && (allowed as readonly string[]).includes(v) ? (v as T) : null
  } catch {
    return null
  }
}

function writeStored(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* storage unavailable — setting simply does not persist */
  }
}

function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [stored] = useState(() => ({
    mode: readStored(MODE_STORAGE_KEY, MODES),
    theme: readStored(THEME_STORAGE_KEY, ['light', 'dark', 'system'] as const),
  }))
  const [mode, setModeState] = useState<LearningMode>(stored.mode ?? DEFAULT_MODE)
  const [modeChosen, setModeChosen] = useState(stored.mode !== null)
  const [theme, setThemeState] = useState<ThemeChoice>(stored.theme ?? 'system')
  const [sysDark, setSysDark] = useState(systemPrefersDark)

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!mq) return
    const onChange = () => setSysDark(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const resolvedTheme: 'light' | 'dark' = theme === 'system' ? (sysDark ? 'dark' : 'light') : theme

  // index.html 的 inline script 已在第一次繪製前設好 data-theme；這裡是之後切換主題時的唯一真相來源
  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme
  }, [resolvedTheme])

  const setMode = useCallback((m: LearningMode) => {
    setModeState(m)
    setModeChosen(true)
    writeStored(MODE_STORAGE_KEY, m)
  }, [])
  const setTheme = useCallback((t: ThemeChoice) => {
    setThemeState(t)
    writeStored(THEME_STORAGE_KEY, t)
  }, [])
  const atLeast = useCallback((min: LearningMode) => MODE_RANK[mode] >= MODE_RANK[min], [mode])

  const value = useMemo(
    () => ({ mode, setMode, modeChosen, theme, setTheme, resolvedTheme, atLeast }),
    [mode, setMode, modeChosen, theme, setTheme, resolvedTheme, atLeast],
  )
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
}

export function useSettings(): Settings {
  const ctx = useContext(SettingsContext)
  if (!ctx) throw new Error('useSettings must be used inside <SettingsProvider>')
  return ctx
}

/** 在 <SettingsProvider> 之外回傳 null（不丟錯）：GateRevealHint 這類可能在單元測試裡單獨掛載的元件用 */
export function useSettingsOptional(): Settings | null {
  return useContext(SettingsContext)
}

/**
 * 只在模式 >= min 時顯示內容（例如 Research 才顯示的推導細節）。
 *
 * Beginner 模式下被藏起來的區塊不是無聲消失，而是留一行佔位：「（這一段在 Engineer 模式才展開：<摘要>）」
 * 加一個「切換到 Engineer」按鈕（setMode），讓初學者知道這裡有更多內容、也知道怎麼打開。
 * - `summary`：一句話說這段藏了什麼（可含 `$…$` 行內公式）；沒給就顯示通用句。
 * - Engineer 模式下 min="research" 的區塊維持原樣（不佔版面、不加佔位）：已經選了工程模式的讀者不需要每段都被提醒。
 * - 深連結（?f=F-14.24、?a=<id>）指到收起的段落時：佔位帶 `data-mode-gate`、`data-gate-ids`（裡面有哪些 DOM id），
 *   GateRevealHint 認得它，提供「展開這一段並跳過去」——只在這一頁、這一次瀏覽局部展開（links/modeGate.ts 的 expandGates），不改全站模式。
 * - `ids`（選填）：額外宣告這一段裡的 DOM id（例如 `formula-F-14.24`）。不給也沒關係：ModeGate 會掃描 children 的 JSX 自動收集
 *   原生元素的 id 與 TexBlock 的公式 id；只有 id 藏在別的元件函式裡面（`<S5Mismatch/>` 內部）才需要手動給。
 */
export function ModeGate({ min, children, summary, ids }: { min: LearningMode; children: ReactNode; summary?: ReactNode; ids?: readonly string[] }) {
  const { mode, atLeast, setMode } = useSettings()
  const { announce } = useNavigationInfo()
  // 局部展開（modeGate.ts）改變時重繪；不讀值，只是讓 isGateExpanded 的結果被重新評估
  useSyncExternalStore(subscribeGateExpansion, gateExpansionVersion, gateExpansionVersion)
  if (atLeast(min)) return <>{children}</>
  if (mode !== 'beginner') return null
  const gateIds = gateIdsOf(children, ids)
  if (isGateExpanded(gateIds)) return <>{children}</>
  const target = MODE_SHORT[min]
  return (
    <span className="c-modegate" {...{ [GATE_ATTR]: '', [GATE_IDS_ATTR]: gateIds.length > 0 ? gateIds.join(' ') : undefined }} data-min={min}>
      （這一段在 {target} 模式才展開{summary ? <>：{typeof summary === 'string' ? mathText(summary) : summary}</> : null}）
      <button
        type="button"
        className="btn c-modegate-btn"
        onClick={() => {
          setMode(min)
          announce(`已切換到 ${target} 模式`)
        }}
      >
        切換到 {target}
      </button>
    </span>
  )
}
