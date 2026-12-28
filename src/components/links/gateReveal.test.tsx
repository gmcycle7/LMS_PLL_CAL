import { act, fireEvent, render, screen } from '@testing-library/react'
import { HashRouter, MemoryRouter, Route, Routes } from 'react-router-dom'
import { SettingsProvider, ModeGate } from '@/app/settings'
import { TexBlock } from '@/components/Tex'
import { FormulaLink as FormulasPageLink } from '@/pages/formulas/common'
import { removeToast } from '@/pages/formulas/jump'
import { AnchorDeepLink, expandGates, markNavigation, resetGateExpansion } from './index'
import { collectDomIds } from './modeGate'

/**
 * 深連結指到 Beginner 收起的段落（ModeGate 佔位）：
 *   ?f=F-14.24 / ?a=<id> → 出現「這一條在 Engineer 模式才展開」的提示 → 按「展開這一段並跳過去」→ DOM 出現目標並捲過去，
 *   全站模式（localStorage）不變；「改成 Engineer 模式（全站）」才會改全站模式。
 * 預設學習模式是 Beginner；jsdom 沒有版面與 scrollIntoView，這裡驗證的是流程。
 */

function stubScroll() {
  const calls: string[] = []
  const proto = Element.prototype as unknown as { scrollIntoView?: (arg?: unknown) => void }
  const original = proto.scrollIntoView
  proto.scrollIntoView = function (this: Element) {
    calls.push(this.id)
  }
  return {
    calls,
    restore() {
      if (original) proto.scrollIntoView = original
      else delete proto.scrollIntoView
    },
  }
}

/** 像 ch14 §14.6b：一般內容 + 一個 Engineer 才展開的段落（裡面有公式 F-14.24，外加巢狀的 Research 段落） */
function Chapter14Like() {
  return (
    <div>
      <h2>14.6b 捕獲</h2>
      <p>Beginner 只看結論。</p>
      <ModeGate min="engineer" summary="推導 F-14.24：單調範圍與 slip 條件">
        <TexBlock id="F-14.24" label="SSPD 的倍頻捕獲">
          {'\\theta_{\\max}=T_\\text{vco}/4'}
        </TexBlock>
        <ModeGate min="research" summary="更細的條件">
          <div id="deep-research-note">研究細節</div>
        </ModeGate>
      </ModeGate>
      <ModeGate min="engineer" summary="另一段">
        <div id="other-gate-target">另一段的內容</div>
      </ModeGate>
    </div>
  )
}

/** 像章節的 <Hand id="HC-…">：渲染成 HandCalc 的 <section id="handcalc-HC-…"> */
function HandLike({ id }: { id: string }) {
  return <section id={`handcalc-${id}`} />
}

/** id 藏在元件函式裡面：ModeGate 掃描不到，只能走「展開這一頁收起的段落」 */
function HiddenInside() {
  return <div id="hidden-target">藏在元件裡</div>
}

function renderAt(route: string, body: React.ReactNode = <Chapter14Like />) {
  window.history.replaceState(null, '', `#${route.split('?')[0]}`)
  return render(
    <SettingsProvider>
      <MemoryRouter initialEntries={[route]}>
        {body}
        <AnchorDeepLink />
      </MemoryRouter>
    </SettingsProvider>,
  )
}

const tick = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms)
  })

beforeEach(() => {
  vi.useFakeTimers()
  markNavigation()
  resetGateExpansion()
  localStorage.clear()
})
afterEach(() => {
  removeToast()
  act(() => resetGateExpansion())
  vi.useRealTimers()
  window.history.replaceState(null, '', '#/')
  document.body.innerHTML = ''
  localStorage.clear()
})

describe('ModeGate：佔位帶出裡面有哪些 DOM id', () => {
  it('collectDomIds：原生元素的 id、元件的 id（F- 開頭另加 formula- 版本）、巢狀 ModeGate 的 ids', () => {
    const ids = collectDomIds(
      <>
        <div id="a">
          <span id="b" />
        </div>
        <TexBlock id="F-14.24">{'x'}</TexBlock>
        <HandLike id="HC-14.10" />
        <ModeGate min="research" ids={['c']}>
          <i id="d" />
        </ModeGate>
      </>,
    )
    expect(ids.sort()).toEqual(['F-14.24', 'HC-14.10', 'a', 'b', 'c', 'd', 'formula-F-14.24', 'handcalc-HC-14.10'].sort())
  })

  it('Beginner 的佔位有 data-mode-gate、data-min 與 data-gate-ids；沒有可掃描的 id 時不帶 data-gate-ids', () => {
    const { container } = renderAt('/ch/14', (
      <>
        <Chapter14Like />
        <ModeGate min="engineer">
          <HiddenInside />
        </ModeGate>
      </>
    ))
    const gates = Array.from(container.querySelectorAll<HTMLElement>('[data-mode-gate]'))
    expect(gates).toHaveLength(3)
    expect(gates[0].getAttribute('data-min')).toBe('engineer')
    expect((gates[0].getAttribute('data-gate-ids') ?? '').split(' ')).toEqual(expect.arrayContaining(['formula-F-14.24', 'deep-research-note']))
    expect(gates[1].getAttribute('data-gate-ids')).toBe('other-gate-target')
    expect(gates[2].hasAttribute('data-gate-ids')).toBe(false)
  })
})

describe('GateRevealHint：?f= / ?a= 指到 Beginner 收起的段落', () => {
  it('?f=F-14.24（Beginner）：出現「這一條在 Engineer 模式才展開」→ 按「展開這一段並跳過去」→ 公式出現並捲過去，全站模式不變，其他段落仍收著', () => {
    const scroll = stubScroll()
    try {
      const { container } = renderAt('/ch/14?f=F-14.24')
      tick(300)
      expect(document.getElementById('formula-F-14.24')).toBeNull()
      const hint = container.querySelector('.c-gatehint') ?? document.querySelector('.c-gatehint')
      expect(hint).toBeTruthy()
      expect(hint!.textContent).toContain('這一條在 Engineer 模式才展開')
      expect(hint!.textContent).toContain('公式 F-14.24')
      expect(hint!.getAttribute('role')).toBe('status')
      scroll.calls.length = 0
      fireEvent.click(screen.getByRole('button', { name: '展開這一段並跳過去' }))
      // 公式與同一段裡的內容出現了；提示關閉；捲到公式
      expect(document.getElementById('formula-F-14.24')).toBeTruthy()
      expect(scroll.calls).toContain('formula-F-14.24')
      expect(document.querySelector('.c-gatehint')).toBeNull()
      // 這一段裡面巢狀的 Research 段落沒有被問到（它的 id 不是目標）：仍是佔位；不相關的另一段也仍然收著；全站模式沒變
      expect(document.getElementById('deep-research-note')).toBeNull()
      expect(document.getElementById('other-gate-target')).toBeNull()
      expect(document.querySelectorAll('[data-mode-gate]')).toHaveLength(2)
      expect(localStorage.getItem('lmspll.mode')).toBeNull()
      expect(document.getElementById('formula-F-14.24')!.getAttribute('data-link-target')).toBe('true')
    } finally {
      scroll.restore()
    }
  })

  it('目標在巢狀的 Research 段落裡：外層（Engineer）與內層（Research）都含有這個 id，一次展開', () => {
    const scroll = stubScroll()
    try {
      renderAt('/ch/14?a=deep-research-note')
      tick(300)
      fireEvent.click(screen.getByRole('button', { name: '展開這一段並跳過去' }))
      expect(document.getElementById('deep-research-note')).toBeTruthy()
      expect(scroll.calls).toContain('deep-research-note')
      expect(localStorage.getItem('lmspll.mode')).toBeNull()
    } finally {
      scroll.restore()
    }
  })

  it('?a=<id> 同理；按「改成 Engineer 模式（全站）」會改全站模式（寫入 localStorage），所有 Engineer 段落都展開', () => {
    const scroll = stubScroll()
    try {
      renderAt('/ch/14?a=other-gate-target')
      tick(300)
      expect(document.querySelector('.c-gatehint')!.textContent).toContain('這一條在 Engineer 模式才展開')
      expect(document.querySelector('.c-gatehint')!.textContent).toContain('這個連結的目標')
      fireEvent.click(screen.getByRole('button', { name: /改成 Engineer 模式（全站）/ }))
      expect(localStorage.getItem('lmspll.mode')).toBe('engineer')
      expect(document.getElementById('other-gate-target')).toBeTruthy()
      expect(document.getElementById('formula-F-14.24')).toBeTruthy()
      expect(scroll.calls).toContain('other-gate-target')
      expect(document.querySelector('.c-gatehint')).toBeNull()
    } finally {
      scroll.restore()
    }
  })

  it('佔位掃描不到目標（id 藏在元件裡）：逾時後改成「展開這一頁收起的段落並跳過去」，展開全部之後跳過去', () => {
    const scroll = stubScroll()
    try {
      renderAt('/ch/14?a=hidden-target', (
        <ModeGate min="engineer" summary="藏在元件裡的內容">
          <HiddenInside />
        </ModeGate>
      ))
      tick(1000)
      expect(document.querySelector('.c-gatehint')).toBeNull() // 還在等（頁面可能還在載入）
      tick(6000)
      const hint = document.querySelector('.c-gatehint')!
      expect(hint.textContent).toContain('這一頁有 Beginner 模式收起的段落')
      fireEvent.click(screen.getByRole('button', { name: '展開這一頁收起的段落並跳過去' }))
      expect(document.getElementById('hidden-target')).toBeTruthy()
      expect(scroll.calls).toContain('hidden-target')
      expect(localStorage.getItem('lmspll.mode')).toBeNull()
    } finally {
      scroll.restore()
    }
  })

  it('目標根本不存在、頁面也沒有收起的段落：不顯示提示（和以前一樣安靜結束）', () => {
    renderAt('/ch/14?f=F-99.9', <p>沒有任何 ModeGate</p>)
    tick(8000)
    expect(document.querySelector('.c-gatehint')).toBeNull()
  })

  it('目標在 Engineer 模式下直接可見：不出現提示', () => {
    localStorage.setItem('lmspll.mode', 'engineer')
    const scroll = stubScroll()
    try {
      renderAt('/ch/14?f=F-14.24')
      tick(300)
      expect(document.querySelector('.c-gatehint')).toBeNull()
      expect(scroll.calls).toContain('formula-F-14.24')
    } finally {
      scroll.restore()
    }
  })

  it('局部展開只對這一頁有效：換成別的路徑就回到收起', () => {
    renderAt('/ch/14?f=F-14.24')
    tick(300)
    fireEvent.click(screen.getByRole('button', { name: '展開這一段並跳過去' }))
    expect(document.getElementById('formula-F-14.24')).toBeTruthy()
    // 換頁（模擬）：網址路徑變了，之後在別頁記下的展開（這裡用一個無關的 id）不會讓這一頁的段落留著展開
    window.history.replaceState(null, '', '#/ch/15')
    act(() => {
      expandGates({ ids: ['unrelated'] })
    })
    expect(document.getElementById('formula-F-14.24')).toBeNull()
  })
})

describe('/formulas 點公式 → 章節頁（Beginner）：整條流程', () => {
  it('在 /formulas 點 F-14.24 → 切到 /ch/14?f=F-14.24 → 出現提示 → 展開並跳過去', () => {
    const scroll = stubScroll()
    window.location.hash = '#/formulas'
    try {
      render(
        <SettingsProvider>
          <HashRouter>
            <Routes>
              <Route path="/formulas" element={<FormulasPageLink id="F-14.24" />} />
              <Route
                path="/ch/14"
                element={
                  <>
                    <Chapter14Like />
                    <AnchorDeepLink />
                  </>
                }
              />
            </Routes>
          </HashRouter>
        </SettingsProvider>,
      )
      fireEvent.click(screen.getByText('F-14.24'))
      tick(500)
      expect(window.location.hash).toContain('/ch/14')
      expect(document.querySelectorAll('.c-gatehint')).toHaveLength(1) // jump.ts 與 AnchorDeepLink 各通知一次，提示只有一個
      expect(document.getElementById('fr-jump-toast')).toBeNull() // 有收起的段落可以展開：不再顯示「找不到錨點」的提示
      fireEvent.click(screen.getByRole('button', { name: '展開這一段並跳過去' }))
      expect(document.getElementById('formula-F-14.24')).toBeTruthy()
      expect(scroll.calls).toContain('formula-F-14.24')
      expect(localStorage.getItem('lmspll.mode')).toBeNull()
    } finally {
      scroll.restore()
    }
  })
})
