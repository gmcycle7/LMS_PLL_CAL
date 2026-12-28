/**
 * ChapterErratumNote 展開的「官方修正文字」：errata.json 的 `correction` 裡的 `$…$` 用 mathText 排成 KaTeX
 * （原本直接輸出純文字，現在整個資料檔的數學都是 LaTeX；資料本身的檢查在 src/data/errataText.test.ts）。
 */
import { screen } from '@testing-library/react'
import { expectNoTexErrors } from '@/test/katex'
import { renderPage } from '@/test/renderPage'
import { ChapterErratumNote } from './ChapterErratum'
import { resetErratumCorrections } from './ChapterErratum'

beforeEach(() => resetErratumCorrections())

describe('ChapterErratumNote：官方修正文字的數學', () => {
  it.each([
    ['E01', '/ch/11'],
    ['E14', '/ch/03'],
    ['E16', '/ch/14'],
  ])('%s（%s）：載入後的 details 裡有 KaTeX，沒有錯誤，也看不到 $ 或 TeX 指令', async (id, url) => {
    const { container } = renderPage(<ChapterErratumNote id={id}>本章採用修正後的版本。</ChapterErratumNote>, { url })
    await screen.findByText('官方修正文字')
    const p = container.querySelector('.c-erratum-block-details p')!
    expect(p.querySelectorAll('.katex').length).toBeGreaterThan(3)
    const visible = p.cloneNode(true) as HTMLElement
    visible.querySelectorAll('annotation, .katex-mathml').forEach((n) => n.remove())
    expect(visible.textContent ?? '').not.toMatch(/[$\\]/)
    expectNoTexErrors(container)
  })
})
