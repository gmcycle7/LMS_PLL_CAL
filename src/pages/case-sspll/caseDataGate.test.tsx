/**
 * 案例頁整份延後載入的資料（./lazyData 的 CaseDeferredData：pred_vs_sim、ditherNumbers、sim_dither_extract；wave 6）與 CaseDataGate：
 *   - data.ts 的 PRED／DITHER_NUM／DITHER 是替身：還沒載入就讀欄位 → 說明該怎麼做的錯誤；載入後和 JSON 本身一樣；
 *   - CaseDataGate：資料到齊前留同 id、同標題的佔位，到齊才渲染 children；有 IntersectionObserver 時接近視窗才載入；
 *     網址帶深連結時立刻載入全部；點了指向還沒出現的錨點的 JumpTo 時先載入、再捲過去；
 *   - 整頁：第一次渲染只有 §0–§6 等不讀這三個檔案的區塊是完整的，其餘是佔位；資料到了之後全部長出來。
 * 載入快取是模組層級的，所以每個測試用 vi.resetModules() 拿一份全新的 lazyData（與 CaseDataGate、data.ts）。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expectNoTexErrors } from '@/test/katex'

vi.mock('plotly.js-cartesian-dist-min', async () => (await import('@/test/mocks/plotly')).plotlyModule())
vi.mock('mermaid', async () => (await import('@/test/mocks/mermaid')).mermaidModule())

const raw = (rel: string) => JSON.parse(readFileSync(join(process.cwd(), rel), 'utf8')) as Record<string, unknown>

/** 全新的模組實例（快取是空的） */
async function fresh() {
  vi.resetModules()
  const L = await import('./lazyData')
  const G = await import('./CaseDataGate')
  const D = await import('./data')
  return { L, G, D }
}

interface FakeIOState {
  cbs: ((entries: { isIntersecting: boolean }[]) => void)[]
  observed: Element[]
}
function stubIO(): FakeIOState {
  const st: FakeIOState = { cbs: [], observed: [] }
  class FakeIO {
    constructor(cb: (entries: { isIntersecting: boolean }[]) => void) {
      st.cbs.push(cb)
    }
    observe(el: Element) {
      st.observed.push(el)
    }
    disconnect() {}
    unobserve() {}
    takeRecords() {
      return []
    }
  }
  vi.stubGlobal('IntersectionObserver', FakeIO)
  return st
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.location.hash = ''
  localStorage.clear()
})

describe('PRED／DITHER_NUM／DITHER 的替身（deferredCaseData）', () => {
  it('還沒載入就讀欄位：丟出說明該怎麼做的錯誤；載入後每個欄位、keys、in、JSON 序列化都和檔案本身相同', async () => {
    const { L, D } = await fresh()
    expect(L.peekCaseData('pred')).toBeNull()
    expect(() => D.PRED.lms).toThrow(L.caseDataNotLoaded('pred'))
    expect(L.caseDataNotLoaded('pred')).toMatch(/pred_vs_sim\.json 還沒載入.*CaseDataGate.*loadAllCaseData/)
    expect(() => D.DITHER_NUM.headline).toThrow(/ditherNumbers\.json 還沒載入/)
    expect(() => D.DITHER.dither).toThrow(/sim_dither_extract\.json 還沒載入/)

    const all = await L.loadAllCaseData()
    const files = {
      pred: raw('src/data/sspll/pred_vs_sim.json'),
      ditherNum: raw('src/pages/case-sspll/ditherNumbers.json'),
      dither: raw('analysis/sspll/golden/results/sim_dither_extract.json'),
    }
    expect(all.pred.fine.alpha).toHaveLength(500)
    expect(D.PRED.lms).toBe(all.pred.lms) // 只有最上層經過 Proxy：拿到的是 JSON 裡的物件本身
    expect(D.PRED.lms).toEqual(files.pred.lms)
    expect(Object.keys(D.PRED)).toEqual(Object.keys(files.pred))
    expect('fine' in D.PRED).toBe(true)
    expect(JSON.parse(JSON.stringify(D.PRED))).toEqual(files.pred)
    expect(JSON.parse(JSON.stringify(D.DITHER_NUM))).toEqual(files.ditherNum)
    expect(JSON.parse(JSON.stringify(D.DITHER))).toEqual(files.dither)
    // 同一個檔案只載一次
    expect(await L.loadCaseData('pred')).toBe(all.pred)
    // 實驗 D 的 dead-zone 門檻寫成常數（模組載入時 ditherNumbers.json 還沒到）：必須等於 golden 的 tau_dead
    const { CODE_TAU } = await import('./experiments/CodeSourceLab')
    expect(CODE_TAU).toBe(all.ditherNum._meta.tau_dead)
  })
})

describe('CaseDataGate', () => {
  it('沒有 IntersectionObserver（jsdom）：第一次渲染是同 id、同標題的佔位（aria-busy、載入中），資料到齊後換成 children', async () => {
    const { L, G, D } = await fresh()
    function Body() {
      return (
        <section id="g-1">
          <h2>真正的內容</h2>
          <p data-testid="val">{D.PRED.lms['L2|0.02|1diff'].final_phos_rms_fs.toFixed(1)}</p>
        </section>
      )
    }
    const { container } = render(
      <G.CaseDataGate needs={['pred']} anchors={[{ id: 'g-1', title: '1. 標題 $x$' }, { id: 'g-2', title: '2. 第二節' }]}>
        <Body />
      </G.CaseDataGate>,
    )
    const ph = container.querySelector('section#g-1.cs-deferred') as HTMLElement
    expect(ph).not.toBeNull()
    expect(ph.getAttribute('aria-busy')).toBe('true')
    expect(ph.querySelector('h2')?.textContent).toContain('1. 標題')
    expect(ph.querySelector('h2 .katex')).not.toBeNull() // 標題的 $…$ 照樣排版
    expect(container.querySelector('section#g-2.cs-deferred')).not.toBeNull()
    expect(ph.textContent).toContain('本節的資料載入中…')
    expect(screen.queryByTestId('val')).toBeNull()
    await waitFor(() => expect(screen.getByTestId('val').textContent).toBe('6.2'))
    expect(container.querySelector('.cs-deferred')).toBeNull()
    expect(L.peekCaseData('ditherNum')).toBeNull() // 只載這一節要的
  })

  it('有 IntersectionObserver：佔位離視窗還遠就不載入（idle）；進入 900 px 範圍才載入；資料已在快取時第一次渲染就是內容', async () => {
    const io = stubIO()
    const { L, G } = await fresh()
    const ui = (
      <G.CaseDataGate needs={['dither']} anchors={[{ id: 'g-far', title: '遠處的一節' }]}>
        <p data-testid="far">內容</p>
      </G.CaseDataGate>
    )
    const r1 = render(ui)
    expect(io.observed).toEqual([document.getElementById('g-far')])
    await act(async () => io.cbs[0]([{ isIntersecting: false }]))
    expect(L.peekCaseData('dither')).toBeNull()
    expect(screen.queryByTestId('far')).toBeNull()
    await act(async () => io.cbs[0]([{ isIntersecting: true }]))
    await waitFor(() => expect(screen.getByTestId('far')).toBeTruthy())
    r1.unmount()
    // 已快取：不需要 IntersectionObserver，第一次渲染就是內容
    render(ui)
    expect(screen.getByTestId('far')).toBeTruthy()
  })

  it('都沒捲到時，首屏完成後在閒置時補載（Ctrl+F 才找得到後面的文字）；開了「節省數據」就不補載；卸載後取消', async () => {
    stubIO()
    const { L, G } = await fresh()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const ui = (
        <G.CaseDataGate needs={['dither']} anchors={[{ id: 'g-idle', title: '遠處的一節' }]}>
          <p data-testid="idle">內容</p>
        </G.CaseDataGate>
      )
      const saver = vi.fn()
      vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { connection: { saveData: true } }))
      L.afterFirstScreen(saver)
      vi.advanceTimersByTime(L.IDLE_LOAD_DELAY_MS * 4)
      expect(saver).not.toHaveBeenCalled()
      vi.stubGlobal('navigator', Object.getPrototypeOf(navigator))

      const cancelled = vi.fn()
      L.afterFirstScreen(cancelled)()
      vi.advanceTimersByTime(L.IDLE_LOAD_DELAY_MS * 4)
      expect(cancelled).not.toHaveBeenCalled()

      render(ui)
      await act(async () => vi.advanceTimersByTime(L.IDLE_LOAD_DELAY_MS - 100))
      expect(screen.queryByTestId('idle')).toBeNull()
      expect(L.peekCaseData('dither')).toBeNull()
      await act(async () => vi.advanceTimersByTime(200))
    } finally {
      vi.useRealTimers()
    }
    await waitFor(() => expect(screen.getByTestId('idle')).toBeTruthy())
  })

  it('網址帶深連結（?a=／?f=）：不等接近視窗，立刻把三個檔案全部載入（目標可能在任何一個區塊）', async () => {
    stubIO()
    window.location.hash = '#/case/sspll?a=cs-11'
    const { L, G } = await fresh()
    render(
      <G.CaseDataGate needs={['ditherNum']} anchors={[{ id: 'g-deep', title: '深連結' }]}>
        <p data-testid="deep">內容</p>
      </G.CaseDataGate>,
    )
    await waitFor(() => expect(screen.getByTestId('deep')).toBeTruthy())
    await waitFor(() => expect(L.peekCaseData('pred')).not.toBeNull())
    expect(L.peekCaseData('dither')).not.toBeNull()
    expect(L.hasDeepLink()).toBe(true)
  })

  it('點了指向「還沒渲染的區塊裡的錨點」的 JumpTo：先載入資料，區塊長出來之後捲過去（目標被標示 data-link-target）', async () => {
    stubIO()
    const { L, G } = await fresh()
    const { JumpTo } = await import('@/components')
    render(
      <>
        <JumpTo target="fig-inside">看圖</JumpTo>
        <G.CaseDataGate needs={['pred']} anchors={[{ id: 'g-jump', title: '有圖的一節' }]}>
          <figure id="fig-inside">圖</figure>
        </G.CaseDataGate>
      </>,
    )
    expect(document.getElementById('fig-inside')).toBeNull()
    expect(L.peekCaseData('pred')).toBeNull()
    fireEvent.click(screen.getByText('看圖'))
    await waitFor(() => expect(document.getElementById('fig-inside')).not.toBeNull())
    await waitFor(() => expect(document.getElementById('fig-inside')?.getAttribute('data-link-target')).toBe('true'))
  })
})

describe('CaseDataGate：捲到佔位之後換成真正的區塊', () => {
  it('目錄跳到佔位（同 id）→ 佔位進入視窗才載入 → 換成真正的區塊後，對新的同 id 元素再捲一次（scrollToElement 標示 data-link-target）', async () => {
    const io = stubIO()
    const { G } = await fresh()
    const { JumpTo } = await import('@/components')
    render(
      <>
        <JumpTo target="g-toc">跳到這一節</JumpTo>
        <G.CaseDataGate needs={['ditherNum']} anchors={[{ id: 'g-toc', title: '目錄上的一節' }]}>
          <section id="g-toc" data-testid="real">
            <h2>真正的一節</h2>
          </section>
        </G.CaseDataGate>
      </>,
    )
    const ph = document.getElementById('g-toc') as HTMLElement
    expect(ph.classList.contains('cs-deferred')).toBe(true)
    fireEvent.click(screen.getByText('跳到這一節'))
    expect(document.activeElement).toBe(ph) // scrollToElement 聚焦了佔位
    await act(async () => io.cbs[0]([{ isIntersecting: true }]))
    await waitFor(() => expect(screen.getByTestId('real')).toBeTruthy())
    const real = document.getElementById('g-toc') as HTMLElement
    expect(real).not.toBe(ph)
    await waitFor(() => expect(real.getAttribute('data-link-target')).toBe('true'))
    expect(document.activeElement).toBe(real)
  })
})

describe('整頁：只有讀延後資料的區塊等資料，其餘第一次渲染就完整', () => {
  it('第一次渲染：§7、§8、§10、§10b、§11、§13、§14、§15.4、§16、§17–20 是佔位（同 id），§0 的那一格「載入中」；資料到了全部長出來、沒有 TeX 錯誤', async () => {
    const { L } = await fresh()
    const { default: CaseSspllPage } = await import('./index')
    // renderPage 的 SettingsProvider 要和頁面用同一份（resetModules 之後）模組，所以也在這裡才 import
    const { renderPage } = await import('@/test/renderPage')
    const { container } = renderPage(<CaseSspllPage />, { url: '/case/sspll', mode: 'engineer' })
    const deferred = Array.from(container.querySelectorAll('.cs-deferred')).map((e) => (e.tagName === 'SECTION' ? e.id : e.querySelector('h3')?.id))
    expect(deferred).toEqual(['cs-7', 'cs-8', 'cs-10', 'cs-10b', 'cs-11', 'cs-13', 'cs-14', 'cs-15-4', 'cs-16', 'cs-17', 'cs-18', 'cs-19', 'cs-20'])
    // 不讀這三個檔案的區塊第一次渲染就是完整的
    for (const id of ['cs-0', 'cs-1', 'cs-2', 'cs-3', 'cs-4', 'cs-5', 'cs-6', 'cs-7b', 'cs-9', 'cs-12', 'cs-15', 'symbols']) {
      const el = container.querySelector(`#${id}`)
      expect(el, id).not.toBeNull()
      expect(el!.classList.contains('cs-deferred'), id).toBe(false)
    }
    // §0 結論表「大訊號反向 α 數」那一列的三格；只比對表格的格子，因為方塊圖自己也有「圖表載入中…」
    const pendingCells = () => Array.from(container.querySelectorAll('#cs-0 td')).filter((td) => td.textContent === '載入中…').length
    expect(pendingCells()).toBe(3)
    await waitFor(() => expect(container.querySelector('.cs-deferred')).toBeNull(), { timeout: 60_000 })
    expect(L.peekCaseData('pred')).not.toBeNull()
    expect(pendingCells()).toBe(0)
    expect(Array.from(container.querySelectorAll('#cs-0 td')).some((td) => td.textContent?.startsWith(`${L.peekCaseData('pred')!.large_signal_counts.L1.raw['A=inf'].periodic}（全部是 GOS`))).toBe(true)
    expect(container.querySelector('#cs-11 h2')!.textContent).toContain('對策：每一種都有代價')
    expect(container.querySelector('#cs-15-4')).not.toBeNull()
    expect(container.textContent).not.toMatch(/還沒載入/)
    expectNoTexErrors(container)
  }, 120_000)
})
