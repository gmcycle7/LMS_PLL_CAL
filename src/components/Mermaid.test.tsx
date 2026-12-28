import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SettingsProvider } from '@/app/settings'
import { Mermaid } from './Mermaid'

const mermaidMock = vi.hoisted(() => ({
  initialize: vi.fn(),
  render: vi.fn(async (id: string, text: string) => {
    if (text.includes('INVALID')) throw new Error('Parse error on line 1: INVALID')
    return { svg: `<svg id="${id}" data-text="${text.length}"><g></g></svg>`, diagramType: 'flowchart-v2' }
  }),
}))

vi.mock('mermaid', () => ({ default: mermaidMock }))

afterEach(() => {
  localStorage.clear()
  mermaidMock.initialize.mockClear()
  mermaidMock.render.mockClear()
})

describe('Mermaid', () => {
  it('以 strict securityLevel 渲染，並帶唯一 id 與 caption', async () => {
    const { container } = render(
      <>
        <Mermaid chart={'flowchart LR\n  DSM --> DTC'} caption="訊號流" />
        <Mermaid chart={'flowchart LR\n  PD --> GMAC'} />
      </>,
    )
    await waitFor(() => expect(container.querySelectorAll('.c-mermaid-svg svg')).toHaveLength(2))
    const ids = mermaidMock.render.mock.calls.map((c) => c[0])
    expect(new Set(ids).size).toBe(2)
    expect(mermaidMock.initialize).toHaveBeenCalledWith(expect.objectContaining({ securityLevel: 'strict', startOnLoad: false }))
    expect(screen.getByText('訊號流')).toBeTruthy()
  })

  it('深色主題：用同一套 base 主題，配色換成深色（darkMode）', async () => {
    localStorage.setItem('lmspll.theme', 'dark')
    const { container } = render(
      <SettingsProvider>
        <Mermaid chart="flowchart LR; A-->B" />
      </SettingsProvider>,
    )
    await waitFor(() => expect(container.querySelector('.c-mermaid-svg svg')).toBeTruthy())
    expect(mermaidMock.initialize).toHaveBeenLastCalledWith(
      expect.objectContaining({ theme: 'base', themeVariables: expect.objectContaining({ darkMode: true, primaryTextColor: '#e6ebf1' }) }),
    )
  })

  it('每張圖都有收合的「文字版」（DiagramFrame 的 chart）：figure 的 aria-describedby 指到它，展開才解析節點與連線', async () => {
    const { container } = render(<Mermaid chart={'flowchart LR\n  DSM[累加器] --> DTC[延遲線]'} caption="訊號流" />)
    await waitFor(() => expect(container.querySelector('.c-mermaid-svg svg')).toBeTruthy())
    const fig = container.querySelector('figure.c-mermaid') as HTMLElement
    const alt = container.querySelector('details.c-figalt') as HTMLDetailsElement
    expect(alt).toBeTruthy()
    expect(fig.getAttribute('aria-describedby')).toBe(alt.id)
    expect(alt.querySelector('.c-figalt-body')).toBeNull() // 沒展開不渲染
    alt.open = true
    fireEvent(alt, new Event('toggle'))
    await waitFor(() => expect(alt.querySelector('.c-figalt-body')).toBeTruthy())
    expect(alt.textContent).toContain('累加器')
    expect(alt.textContent).toContain('延遲線')
  })

  it('語法錯誤時以 callout 顯示錯誤訊息', async () => {
    render(<Mermaid chart="INVALID diagram" />)
    await waitFor(() => expect(screen.getByText('Mermaid 圖解析失敗')).toBeTruthy())
    expect(screen.getByText(/Parse error on line 1/)).toBeTruthy()
    expect(screen.getByRole('alert')).toBeTruthy()
  })

  it('白名單外的圖型（mermaidDiagrams.ts 的 MERMAID_BUNDLED）：不呼叫 Mermaid，直接顯示「沒有打包進本站」——和 build 出來的 stub 同一句', async () => {
    const { unbundledMermaidMessage } = await import('./mermaidDiagrams')
    render(<Mermaid chart={'%%{init: {"theme": "base"}}%%\ngantt\n  title 排程\n  A : a1, 2026-01-01, 3d'} />)
    await waitFor(() => expect(screen.getByText('Mermaid 圖解析失敗')).toBeTruthy())
    expect(screen.getByText(unbundledMermaidMessage('gantt'))).toBeTruthy()
    expect(mermaidMock.render).not.toHaveBeenCalled()
  })

  it('白名單內的圖型（flowchart／graph／sequenceDiagram／stateDiagram-v2／pie）照常交給 Mermaid', async () => {
    const charts = ['graph TD\n  A --> B', 'sequenceDiagram\n  A->>B: hi', 'stateDiagram-v2\n  [*] --> S', 'pie title 示意\n  "甲" : 1']
    const { container } = render(
      <>
        {charts.map((c) => (
          <Mermaid key={c} chart={c} />
        ))}
      </>,
    )
    await waitFor(() => expect(container.querySelectorAll('.c-mermaid-svg svg')).toHaveLength(charts.length))
    expect(mermaidMock.render.mock.calls.map((c) => c[1])).toEqual(charts)
  })
})

describe('Mermaid：延後渲染（IntersectionObserver）', () => {
  it('圖不在可視範圍時先不畫；進入範圍或列印前才畫', async () => {
    const { act, render } = await import('@testing-library/react')
    const { Mermaid } = await import('./Mermaid')
    let trigger: (() => void) | null = null
    class FakeIO {
      constructor(cb: (entries: { isIntersecting: boolean }[]) => void) {
        trigger = () => cb([{ isIntersecting: true }])
      }
      observe() {}
      disconnect() {}
    }
    const g = globalThis as unknown as { IntersectionObserver?: unknown }
    const original = g.IntersectionObserver
    g.IntersectionObserver = FakeIO
    try {
      const a = render(<Mermaid chart={'flowchart LR\n  A --> B'} caption="lazy A" />)
      expect(a.container.querySelector('.c-mermaid-loading')).toBeTruthy()
      expect(a.container.querySelector('.c-mermaid-svg')).toBeNull()
      await act(async () => {
        trigger?.()
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(a.container.querySelector('.c-mermaid-loading')).toBeNull()
      a.unmount()

      const b = render(<Mermaid chart={'flowchart LR\n  C --> D'} caption="lazy B" />)
      expect(b.container.querySelector('.c-mermaid-loading')).toBeTruthy()
      await act(async () => {
        window.dispatchEvent(new Event('beforeprint'))
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(b.container.querySelector('.c-mermaid-loading')).toBeNull()
      b.unmount()
    } finally {
      g.IntersectionObserver = original
    }
  })
})

describe('renderMermaid：取消排隊中的圖', () => {
  it('輪到時若已取消就跳過，不影響後面的圖', async () => {
    const { renderMermaid, MermaidCancelled } = await import('./Mermaid')
    const skipped = renderMermaid('flowchart LR\n  A --> B', 'light', () => true)
    const kept = renderMermaid('flowchart LR\n  C --> D', 'light', () => false)
    await expect(skipped).rejects.toBeInstanceOf(MermaidCancelled)
    await expect(kept).resolves.toEqual(expect.any(String))
  })
})
