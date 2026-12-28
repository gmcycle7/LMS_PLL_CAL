import { render } from '@testing-library/react'
import { ERRATA_INDEX } from '@/data/errataIndex'
import { ErratumTag } from '@/pages/formulas/common'
import { ErratumNote } from '@/pages/papers/common'
import { ErratumLink } from './ErratumLink'

/**
 * 勘誤嚴重度顏色的「渲染面」：三個地方的行內徽章都要帶 `c-erratum-link` 與正確的 data-severity，
 * 顏色才會由 links/erratumLink.css 統一決定（CSS 與色表的比對在 erratumSeverity.test.ts）。
 */
const pick = (sev: 'high' | 'medium' | 'low') => Object.keys(ERRATA_INDEX).find((k) => ERRATA_INDEX[k].severity === sev)!

describe('勘誤徽章：/formulas、papers 與 ErratumLink 的 data-severity 一致', () => {
  for (const sev of ['high', 'medium', 'low'] as const) {
    it(`${sev}：ErratumTag（/formulas）、ErratumNote（papers）、ErratumLink 都是 c-erratum-link[data-severity="${sev}"]`, () => {
      const id = pick(sev)
      const { container } = render(
        <div>
          <ErratumTag eid={id} />
          <ErratumNote id={id} />
          <ErratumLink id={id} />
        </div>,
      )
      const tags = Array.from(container.querySelectorAll<HTMLAnchorElement>('a[data-erratum]'))
      expect(tags.length).toBe(3)
      for (const a of tags) {
        expect(a.classList.contains('c-erratum-link'), a.className).toBe(true)
        expect(a.classList.contains('c-badge--erratum'), a.className).toBe(true)
        expect(a.getAttribute('data-severity')).toBe(sev)
        expect(a.hasAttribute('data-missing')).toBe(false)
      }
    })
  }

  it('找不到的編號：沒有 data-severity（落到琥珀基底）並標上 data-missing', () => {
    const { container } = render(
      <div>
        <ErratumTag eid="E99" />
        <ErratumNote id="E99" />
      </div>,
    )
    for (const a of Array.from(container.querySelectorAll('a[data-erratum]'))) {
      expect(a.hasAttribute('data-severity')).toBe(false)
      expect(a.getAttribute('data-missing')).toBe('true')
    }
  })
})
