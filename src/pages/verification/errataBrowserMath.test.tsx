/**
 * 勘誤瀏覽器與章節的「官方修正文字」把 errata.json 的 `$…$` 排成 KaTeX（src/data/errataText.test.ts 守資料本身）：
 *   - ErrataBrowserBody：位置／問題／修正／數值證據四欄都過 mathText；沒有 KaTeX 錯誤、畫面上看不到 `$` 或反斜線的 TeX 原始碼；
 *   - 搜尋框：σ_v、\sigma_v、sigma v 找到同一批勘誤（errata.json 裡寫的是 `$\sigma_v$`）。
 * ChapterErratumNote 的展開文字另在 src/components/chapter/ChapterErratumMath.test.tsx。
 */
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { expectNoTexErrors } from '@/test/katex'
import { renderPage } from '@/test/renderPage'
import { AcceptanceProvider } from './common'
import { ErrataBrowserBody } from './sections/ErrataBrowserBody'

vi.mock('plotly.js-cartesian-dist-min', async () => (await import('@/test/mocks/plotly')).plotlyModule())
vi.mock('mermaid', async () => (await import('@/test/mocks/mermaid')).mermaidModule())

afterEach(() => localStorage.clear())

const count = () => Number(/(\d+) \/ 49/.exec(screen.getByTestId('errata-count').textContent ?? '')?.[1] ?? NaN)
const type = (box: HTMLElement, value: string) => act(async () => void fireEvent.change(box, { target: { value } }))

describe('勘誤瀏覽器：文字欄位的數學是 KaTeX', () => {
  it('E01 的四個欄位都有 KaTeX、沒有錯誤、沒有露出 $ 或 \\sigma 之類的原始碼；搜尋 σ_v／\\sigma_v／sigma 找得到', async () => {
    const { container } = renderPage(<AcceptanceProvider><ErrataBrowserBody focusEid="E01" /></AcceptanceProvider>, { url: '/verification?e=E01', mode: 'research' })
    const card = await screen.findByTestId('erratum-E01', undefined, { timeout: 30000 })
    const dl = card.querySelector('dl')!
    // 位置、問題、修正三欄各有 KaTeX
    const dds = Array.from(dl.querySelectorAll('dd'))
    expect(dds).toHaveLength(3)
    for (const dd of dds) expect(dd.querySelectorAll('.katex').length, dd.textContent ?? '').toBeGreaterThan(0)
    // 數值證據（原本是 {e.evidence} 純文字）
    const evidence = Array.from(card.querySelectorAll('details')).at(-1)!.querySelector('p')!
    expect(evidence.querySelectorAll('.katex').length).toBeGreaterThan(5)
    // 原始碼不外露
    for (const el of [...dds, evidence]) {
      const visible = el.cloneNode(true) as HTMLElement
      visible.querySelectorAll('.katex-mathml, annotation').forEach((n) => n.remove())
      expect(visible.textContent ?? '').not.toMatch(/[$\\]|\\sigma|\\varepsilon|\\frac/)
    }
    expectNoTexErrors(card)

    // 搜尋：寫法互通
    const box = screen.getByRole('searchbox') as HTMLInputElement
    await type(box, 'σ_v')
    const n1 = count()
    expect(n1).toBeGreaterThan(5)
    expect(screen.queryByTestId('erratum-E01')).toBeTruthy()
    for (const q of [String.raw`\sigma_v`, 'SIGMA_V']) {
      await type(box, q)
      expect(count(), q).toBe(n1)
    }
    // 空白切成兩個 token（AND）：sigma 與 v 各自出現即可，所以不比 σ_v 少
    await type(box, 'sigma v')
    expect(count()).toBeGreaterThanOrEqual(n1)
    await type(box, '1.34 sigma')
    expect(count()).toBeGreaterThan(0)
    expect(count()).toBeLessThanOrEqual(n1)
    await type(box, 'zzzz-not-there')
    expect(count()).toBe(0)
    await type(box, '')
    expect(count()).toBe(49)
    expectNoTexErrors(container)
  }, 90000)

  it('全部 49 張卡片（工程師模式下的展開內容）沒有 KaTeX 錯誤', async () => {
    const { container } = renderPage(<AcceptanceProvider><ErrataBrowserBody focusEid={null} /></AcceptanceProvider>, { url: '/verification', mode: 'research' })
    await waitFor(() => expect(screen.getByTestId('errata-count').textContent).toMatch(/49 \/ 49/), { timeout: 30000 })
    expect(container.querySelectorAll('.ver-erratum')).toHaveLength(49)
    expect(container.querySelectorAll('.ver-erratum dl .katex').length).toBeGreaterThan(500)
    expectNoTexErrors(container)
  }, 90000)
})
