import { useId, useMemo, useState } from 'react'
import type { HandCalcDef, HandCalcSolution } from '@/data/types'
import { checkAnswer, defaultValues, inputError, randomValues, texNum } from './handcalcMath'
import { formatInput, parseNumberInput } from './paramMath'
import { badgeClass, ClaimTag } from './Tags'
import { Tex, TexBlock, accessibleText, mathText, texToSpeech } from './Tex'
import { useRovingTabs } from './useRovingTabs'
import './code.css'

const LEVEL_LABEL: Record<HandCalcDef['level'], string> = {
  beginner: '只需四則運算',
  engineer: '需要計算機',
  research: '需要查表或複數運算',
}

export interface HandCalcProps {
  def: HandCalcDef
  /** 初始模式：steps = 直接看帶入過程；practice = 先自己算（預設 steps） */
  initialMode?: 'steps' | 'practice'
  /** 精簡顯示（練習簿列表用）：不顯示通式上方的說明 */
  compact?: boolean
}

type Solved = { ok: true; sol: HandCalcSolution } | { ok: false; error: string }

/** 「對答案」給螢幕閱讀器的一句結果，例如「2 題中 1 題正確，1 題未填數字」 */
export function checkSummary(results: HandCalcSolution['results'], answers: Record<number, string>): string {
  let ok = 0
  let missing = 0
  results.forEach((r, idx) => {
    const user = parseNumberInput(answers[idx] ?? '')
    if (user === null) missing++
    else if (checkAnswer(user, r).ok) ok++
  })
  const n = results.length
  if (n === 1) return missing ? '請輸入數字' : ok ? '✓ 正確' : '✗ 還差一點'
  if (ok === n) return `${n} 題全部正確`
  return `${n} 題中 ${ok} 題正確${missing ? `，${missing} 題未填數字` : ''}`
}

/**
 * 「帶入手算」：使用者輸入自己的數字，逐步看到數字代進公式的每一步；
 * 或切到「自己算算看」，先用紙筆／計算機算，再輸入答案檢查。
 * 詳解的數值由 def.solve() 即時計算（內部呼叫 src/simulation 的實際函式）。
 */
const MODE_ORDER = ['steps', 'practice'] as const

export function HandCalc({ def, initialMode = 'steps', compact }: HandCalcProps) {
  const [text, setText] = useState<Record<string, string>>(() => Object.fromEntries(def.inputs.map((i) => [i.key, formatInput(i.default, 10)])))
  const [mode, setMode] = useState<'steps' | 'practice'>(initialMode)
  const [answers, setAnswers] = useState<Record<number, string>>({})
  const [checked, setChecked] = useState(false)
  const [revealed, setRevealed] = useState(false)
  const [seed, setSeed] = useState(1)
  // 每按一次「對答案」播報一次（key 換掉，同樣的結果也會再唸）
  const [checkSeq, setCheckSeq] = useState(0)
  const baseId = useId()

  const parsed = useMemo(() => {
    const values: Record<string, number> = {}
    const errors: Record<string, string> = {}
    for (const i of def.inputs) {
      const v = parseNumberInput(text[i.key] ?? '')
      const err = v === null ? '請輸入數字' : inputError(i, v)
      if (err) errors[i.key] = err
      values[i.key] = v ?? Number.NaN
    }
    return { values, errors }
  }, [def, text])

  const solved: Solved = useMemo(() => {
    if (Object.keys(parsed.errors).length) return { ok: false, error: '請先修正輸入值。' }
    const msg = def.validate?.(parsed.values)
    if (msg) return { ok: false, error: msg }
    try {
      return { ok: true, sol: def.solve(parsed.values) }
    } catch (e) {
      return { ok: false, error: `無法計算：${(e as Error).message}` }
    }
  }, [def, parsed])

  const resetAttempt = () => {
    setAnswers({})
    setChecked(false)
    setRevealed(false)
  }
  const selectMode = (m: (typeof MODE_ORDER)[number]) => {
    setMode(m)
    if (m === 'practice') resetAttempt()
  }
  // 兩個模式分頁共用同一個 tabpanel（練習／詳解都在它裡面）；WAI-ARIA Tabs：roving tabindex、←→／Home／End
  const modeTabs = useRovingTabs(MODE_ORDER.length, MODE_ORDER.indexOf(mode), (i) => selectMode(MODE_ORDER[i]))
  const modePanelId = `${baseId}-mode-panel`
  const setValues = (v: Record<string, number>) => {
    setText(Object.fromEntries(def.inputs.map((i) => [i.key, formatInput(v[i.key], 10)])))
    resetAttempt()
  }
  const onInput = (key: string, raw: string) => {
    setText((t) => ({ ...t, [key]: raw }))
    resetAttempt()
  }
  const newProblem = () => {
    const next = seed + 1
    setSeed(next)
    setValues(randomValues(def, next))
    setMode('practice')
  }

  const showSteps = mode === 'steps' || revealed
  const canRandom = def.inputs.some((i) => i.practice)

  return (
    <section className="c-handcalc" id={`handcalc-${def.id}`} aria-label={`帶入手算 ${def.id}`}>
      <header className="c-handcalc-head">
        <span className={badgeClass('neutral', 'c-handcalc-badge')}>帶入手算</span>
        <span className="c-handcalc-title">{mathText(def.title)}</span>
        <span className="c-handcalc-meta">
          <ClaimTag kind={def.claim} />
          <span className="c-handcalc-level">{LEVEL_LABEL[def.level]}</span>
          <span className="c-handcalc-id">{def.id}</span>
        </span>
      </header>

      {!compact && <p className="c-handcalc-intro small muted">把下面的數字換成你自己的，網站會把它們一步一步代進公式；也可以切到「自己算算看」先用紙筆算，再對答案。</p>}

      <TexBlock label={def.formulaId ? `通式（${def.formulaId}）` : '通式'}>
        {def.formulaTex}
      </TexBlock>

      <div className="c-handcalc-inputs">
        {def.inputs.map((i) => (
          <label key={i.key} className={`c-handcalc-input${parsed.errors[i.key] ? ' bad' : ''}`}>
            <span className="c-handcalc-sym">
              <Tex>{i.symbol}</Tex>
            </span>
            <span className="c-handcalc-label">{mathText(i.label)}</span>
            <input
              type="text"
              inputMode="decimal"
              value={text[i.key] ?? ''}
              onChange={(e) => onInput(i.key, e.target.value)}
              aria-label={`${accessibleText(i.label)}（${i.key}）`}
              aria-invalid={!!parsed.errors[i.key]}
              aria-describedby={parsed.errors[i.key] ? `${baseId}-err-${i.key}` : undefined}
            />
            {i.unit && (
              <span className="c-handcalc-unit">
                <Tex>{i.unit}</Tex>
              </span>
            )}
            {parsed.errors[i.key] && (
              <span className="c-handcalc-err" id={`${baseId}-err-${i.key}`}>
                {parsed.errors[i.key]}
              </span>
            )}
          </label>
        ))}
      </div>

      <div className="c-handcalc-actions">
        <div className="c-handcalc-modes" role="tablist" aria-label="手算模式" onKeyDown={modeTabs.onKeyDown}>
          <button
            type="button"
            role="tab"
            {...modeTabs.tabProps(0)}
            aria-controls={modePanelId}
            className={`c-code-tab${mode === 'steps' ? ' active' : ''}`}
            onClick={() => selectMode('steps')}
          >
            看帶入過程
          </button>
          <button
            type="button"
            role="tab"
            {...modeTabs.tabProps(1)}
            aria-controls={modePanelId}
            className={`c-code-tab${mode === 'practice' ? ' active' : ''}`}
            onClick={() => selectMode('practice')}
          >
            自己算算看
          </button>
        </div>
        {canRandom && (
          <button type="button" className="btn" onClick={newProblem}>
            換一題（隨機數字）
          </button>
        )}
        <button type="button" className="btn" onClick={() => setValues(defaultValues(def))}>
          還原範例數字
        </button>
      </div>

      {!solved.ok && (
        <div className="callout callout-warn" role="note">
          {mathText(solved.error)}
        </div>
      )}

      <div role="tabpanel" id={modePanelId} aria-labelledby={modeTabs.panelProps(MODE_ORDER.indexOf(mode))['aria-labelledby']}>
        {solved.ok && mode === 'practice' && (
          <div className="c-handcalc-practice">
            <p className="small">用紙筆和計算機算出下面的量，填入後按「對答案」。容許一般手算的四捨五入誤差。</p>
            <div className="c-sr-only" aria-live="polite">
              {checked && <span key={checkSeq}>{checkSummary(solved.sol.results, answers)}</span>}
            </div>
            {solved.sol.results.map((r, idx) => {
              const raw = answers[idx] ?? ''
              const user = parseNumberInput(raw)
              const verdict = checked && user !== null ? checkAnswer(user, r) : null
              const verdictId = `${baseId}-verdict-${idx}`
              return (
                <div key={idx} className="c-handcalc-answer">
                  <label>
                    <span className="c-handcalc-sym">
                      <Tex>{`${r.symbol} =`}</Tex>
                    </span>
                    {r.label && <span className="c-handcalc-label">{mathText(r.label)}</span>}
                    <input
                      type="text"
                      inputMode="decimal"
                      value={raw}
                      placeholder="你的答案"
                      onChange={(e) => {
                        setAnswers((a) => ({ ...a, [idx]: e.target.value }))
                        setChecked(false)
                      }}
                      aria-label={`你的答案：${r.label ? accessibleText(r.label) : texToSpeech(r.symbol)}`}
                      aria-describedby={checked ? verdictId : undefined}
                    />
                    {r.unit && (
                      <span className="c-handcalc-unit">
                        <Tex>{r.unit}</Tex>
                      </span>
                    )}
                  </label>
                  {checked && user === null && (
                    <span className="c-handcalc-verdict bad" id={verdictId}>
                      請輸入數字
                    </span>
                  )}
                  {verdict && (
                    <span className={`c-handcalc-verdict ${verdict.ok ? 'ok' : 'bad'}`} id={verdictId}>
                      {verdict.ok ? '✓ 正確' : `✗ 還差一點（相對誤差 ${Number.isFinite(verdict.relError) ? (verdict.relError * 100).toPrecision(3) + '%' : '很大'}）`}
                    </span>
                  )}
                </div>
              )
            })}
            <div className="c-handcalc-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setChecked(true)
                  setCheckSeq((n) => n + 1)
                }}
              >
                對答案
              </button>
              <button type="button" className="btn" onClick={() => setRevealed((v) => !v)} aria-expanded={revealed}>
                {revealed ? '收起詳解' : '看詳解'}
              </button>
            </div>
          </div>
        )}

        {solved.ok && showSteps && (
          <div className="c-handcalc-solution">
            <ol className="c-steps-list">
              {solved.sol.steps.map((s, idx) => (
                <li key={idx} className="c-step">
                  <div className="c-step-tex">
                    <TexBlock>{s.tex}</TexBlock>
                  </div>
                  <div className="c-step-why">
                    {s.claim && (
                      <span className="c-step-claim" data-claim={s.claim}>
                        <ClaimTag kind={s.claim} />
                      </span>
                    )}
                    {mathText(s.why)}
                  </div>
                </li>
              ))}
            </ol>
            <div className="c-handcalc-results">
              {solved.sol.results.map((r, idx) => (
                <TexBlock key={idx} label={r.label ? mathText(r.label) : undefined}>
                  {`\\boxed{${r.symbol} = ${Number.isInteger(r.value) && Math.abs(r.value) < 1e15 ? String(r.value) : texNum(r.value, r.digits ?? 5)}${r.unit ? `\\ ${r.unit}` : ''}}`}
                </TexBlock>
              ))}
            </div>
            {solved.sol.notes && solved.sol.notes.length > 0 && (
              <ul className="c-handcalc-notes">
                {solved.sol.notes.map((n, idx) => (
                  <li key={idx}>{mathText(n)}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {def.tips && def.tips.length > 0 && (
        <details className="c-handcalc-tips">
          <summary>手算提示</summary>
          <ul>
            {def.tips.map((t, idx) => (
              <li key={idx}>{mathText(t)}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
