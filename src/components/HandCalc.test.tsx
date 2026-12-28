import { fireEvent, render, screen } from '@testing-library/react'
import { expectNoTexErrors } from '@/test/katex'
import { HandCalc, checkAnswer, randomValues, texNum, texNumP } from '@/components'
import { checkSummary } from './HandCalc'
import { defaultValues } from './handcalcMath'
import { ALL_HANDCALCS, handcalcById } from '@/app/handcalcs'

describe('texNum', () => {
  it('一般數字去尾零、限制有效位數', () => {
    expect(texNum(1.8)).toBe('1.8')
    expect(texNum(2.2800000000000002)).toBe('2.28')
    expect(texNum(0)).toBe('0')
    expect(texNum(-0.4)).toBe('-0.4')
    expect(texNum(1 / 3, 4)).toBe('0.3333')
  })
  it('極大極小值用科學記號', () => {
    expect(texNum(4e9)).toBe('4\\times10^{9}')
    expect(texNum(4.08e-5, 3)).toBe('4.08\\times10^{-5}')
    expect(texNum(1e-6)).toBe('10^{-6}')
    expect(texNum(Number.NaN)).toBe('\\text{NaN}')
  })
  it('texNumP 幫負數加括號', () => {
    expect(texNumP(-3)).toBe('(-3)')
    expect(texNumP(3)).toBe('3')
  })
})

describe('checkAnswer', () => {
  it('預設容許相對 1%', () => {
    expect(checkAnswer(2.28, { value: 2.28 }).ok).toBe(true)
    expect(checkAnswer(2.3, { value: 2.28 }).ok).toBe(true)
    expect(checkAnswer(2.4, { value: 2.28 }).ok).toBe(false)
    expect(checkAnswer(0, { value: 0 }).ok).toBe(true)
    expect(checkAnswer(0.1, { value: 0 }).ok).toBe(false)
  })
})

describe('HandCalc', () => {
  const def = handcalcById('HC-00.1')!

  it('T01: 範例數字的帶入過程得到 w1 = 1.8、w2 = 2.28', () => {
    const sol = def.solve({ w0: 1, x: 2, y: 6, mu: 0.1 })
    expect(sol.results[0].value).toBeCloseTo(1.8, 12)
    expect(sol.results[1].value).toBeCloseTo(2.28, 12)
    const { container } = render(<HandCalc def={def} />)
    expect(container.querySelectorAll('.c-step').length).toBe(sol.steps.length)
    expectNoTexErrors(container)
    expect(container.textContent).toContain('2.28')
  })

  it('改數字會重新帶入；不合法輸入顯示原因', () => {
    const { container } = render(<HandCalc def={def} />)
    const mu = screen.getByLabelText(/學習率/) as HTMLInputElement
    fireEvent.change(mu, { target: { value: '0.2' } })
    expect(container.textContent).toContain('2.6') // w1 = 1 + 0.2·4·2
    fireEvent.change(mu, { target: { value: 'abc' } })
    expect(container.textContent).toContain('請輸入數字')
    expect(container.querySelectorAll('.c-step').length).toBe(0)
  })

  it('自己算算看：對答案與看詳解', () => {
    const { container } = render(<HandCalc def={def} initialMode="practice" />)
    expect(container.querySelectorAll('.c-step').length).toBe(0)
    const inputs = screen.getAllByPlaceholderText('你的答案')
    fireEvent.change(inputs[0], { target: { value: '1.8' } })
    fireEvent.change(inputs[1], { target: { value: '2.5' } })
    fireEvent.click(screen.getByText('對答案'))
    expect(container.querySelectorAll('.c-handcalc-verdict.ok').length).toBe(1)
    expect(container.querySelectorAll('.c-handcalc-verdict.bad').length).toBe(1)
    // 結果播報（sr-only live 區）與輸入框 → 結果的 aria-describedby
    const live = container.querySelector('.c-handcalc-practice .c-sr-only[aria-live="polite"]')!
    expect(live.textContent).toBe('2 題中 1 題正確')
    const verdictId = inputs[1].getAttribute('aria-describedby')!
    expect(document.getElementById(verdictId)?.textContent).toMatch(/還差一點/)
    fireEvent.click(screen.getByText('看詳解'))
    expect(container.querySelectorAll('.c-step').length).toBeGreaterThan(0)
  })

  it('checkSummary：單題／多題／未填數字的播報文字', () => {
    const results = [{ symbol: 'a', value: 1 }, { symbol: 'b', value: 2 }]
    expect(checkSummary(results.slice(0, 1), { 0: '1' })).toBe('✓ 正確')
    expect(checkSummary(results.slice(0, 1), { 0: '5' })).toBe('✗ 還差一點')
    expect(checkSummary(results.slice(0, 1), {})).toBe('請輸入數字')
    expect(checkSummary(results, { 0: '1', 1: '2' })).toBe('2 題全部正確')
    expect(checkSummary(results, { 0: '1' })).toBe('2 題中 1 題正確，1 題未填數字')
  })

  it('輸入不合法時錯誤訊息以 aria-describedby 接到輸入框', () => {
    render(<HandCalc def={def} />)
    const mu = screen.getByLabelText(/學習率/) as HTMLInputElement
    fireEvent.change(mu, { target: { value: 'abc' } })
    const errId = mu.getAttribute('aria-describedby')!
    expect(document.getElementById(errId)?.textContent).toBe('請輸入數字')
  })

  it('換一題：同 seed 可重現，且題目有有限解', () => {
    const a = randomValues(def, 7)
    expect(randomValues(def, 7)).toEqual(a)
    for (let s = 1; s <= 30; s++) {
      const v = randomValues(def, s)
      expect(def.solve(v).results.every((r) => Number.isFinite(r.value))).toBe(true)
    }
  })

  it('全站手算題：id 唯一、預設值可解、所有步驟的 TeX 可渲染', () => {
    const ids = ALL_HANDCALCS.map((h) => h.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const h of ALL_HANDCALCS) {
      const { container, unmount } = render(<HandCalc def={h} />)
      expectNoTexErrors(container, h.id)
      expect(container.querySelectorAll('.c-step').length, h.id).toBeGreaterThan(0)
      unmount()
    }
  }, 120_000)
})

describe('HandCalc：逐步結論標籤（HandCalcStep.claim，選填）', () => {
  const claims = (id: string) => handcalcById(id)!.solve(defaultValues(handcalcById(id)!)).steps.map((s) => s.claim)

  it('HC-LAB.1：特徵值與條件數（前 9 步）是精確的矩陣代數，從 K_q 起（後 3 步）是小訊號線性化／g≪1 的近似；題目層級維持近似', () => {
    const def = handcalcById('HC-LAB.1')!
    expect(def.claim).toBe('approx')
    expect(claims('HC-LAB.1')).toEqual([...Array(9).fill('exact'), ...Array(3).fill('approx')])
    // 第 9 步（index 8）是 κ，第 10 步（index 9）才是 K_q
    const steps = def.solve(defaultValues(def)).steps
    expect(steps[8].tex).toContain('\\kappa=')
    expect(steps[9].tex).toContain('K_q=')
  })

  it('HC-05.9：η 到 √F（前 11 步，F-05.22／F-05.23 的精確式）是精確，K_eff 與 N(h)/N(0)（後 2 步，F-05.26：CLT＋小訊號）是近似；題目層級維持近似', () => {
    const def = handcalcById('HC-05.9')!
    expect(def.claim).toBe('approx')
    const c = claims('HC-05.9')
    expect(c).toEqual([...Array(11).fill('exact'), ...Array(2).fill('approx')])
    const steps = def.solve(defaultValues(def)).steps
    expect(steps[11].tex).toContain('K_{\\mathrm{eff}}')
  })

  it('HandCalc 在有 claim 的步驟旁顯示 ClaimTag（精確／近似）；沒有 claim 的題目不多出任何標籤', () => {
    const lab = render(<HandCalc def={handcalcById('HC-LAB.1')!} />)
    const steps = Array.from(lab.container.querySelectorAll('.c-step'))
    expect(steps).toHaveLength(12)
    const kinds = steps.map((li) => li.querySelector('.c-step-claim')?.getAttribute('data-claim'))
    expect(kinds).toEqual([...Array(9).fill('exact'), ...Array(3).fill('approx')])
    // 標籤在說明文字（c-step-why）裡、是 ClaimTag（精確／近似的徽章文字）
    expect(steps[0].querySelector('.c-step-why .c-step-claim .c-claim-exact')).toBeTruthy()
    expect(steps[11].querySelector('.c-step-why .c-step-claim .c-claim-approx')).toBeTruthy()
    lab.unmount()
    const plain = render(<HandCalc def={handcalcById('HC-00.1')!} />)
    expect(plain.container.querySelectorAll('.c-step-claim')).toHaveLength(0)
  })
})

describe('HandCalc：輸入框與答案欄的 aria-label 是可念形式', () => {
  const rawNames = (root: HTMLElement) =>
    Array.from(root.querySelectorAll('[aria-label]'))
      .map((e) => e.getAttribute('aria-label')!)
      .filter((v) => /[\\$]/.test(v))

  it('HC-02.3：「要走的距離 $|a-w_0|$」念成「絕對值（a 減 w 0）」，答案欄也是', () => {
    const def = handcalcById('HC-02.3')!
    expect(def.inputs.some((i) => i.label.includes('$|a-w_0|$'))).toBe(true)
    const { container } = render(<HandCalc def={def} initialMode="practice" />)
    expect(screen.getByLabelText('要走的距離 絕對值（a 減 w 0）（D）')).toBeTruthy()
    expect(screen.getByLabelText('你的答案：第 n 步的步長')).toBeTruthy()
    expect(rawNames(container)).toEqual([])
    // 畫面上的標籤仍是 KaTeX
    expect(container.querySelector('.c-handcalc-input .c-handcalc-label .katex')).toBeTruthy()
  })

  it('答案欄沒有 label 時改念符號的可念形式（\\lvert1+L\\rvert^2 → 絕對值（1 加 L）平方）', () => {
    const def = handcalcById('HC-CS.5')!
    expect(def.solve(defaultValues(def)).results.some((r) => !r.label && r.symbol.includes('\\lvert'))).toBe(true)
    const { container } = render(<HandCalc def={def} initialMode="practice" />)
    expect(screen.getByLabelText('你的答案：絕對值（1 加 L）平方')).toBeTruthy()
    expect(rawNames(container)).toEqual([])
  })
})
