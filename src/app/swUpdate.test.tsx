import { act, fireEvent, render, screen } from '@testing-library/react'
import { SwUpdatePrompt, activateWaitingWorker, watchWaitingWorker, type WatchedRegistration } from './swUpdate'

/** 假的 ServiceWorker：state 可改、改了就發 statechange */
class FakeWorker extends EventTarget {
  state: ServiceWorkerState
  postMessage = vi.fn()
  constructor(state: ServiceWorkerState = 'installing') {
    super()
    this.state = state
  }
  setState(s: ServiceWorkerState) {
    this.state = s
    this.dispatchEvent(new Event('statechange'))
  }
}
class FakeRegistration extends EventTarget {
  waiting: FakeWorker | null = null
  installing: FakeWorker | null = null
  startUpdate(w: FakeWorker) {
    this.installing = w
    this.dispatchEvent(new Event('updatefound'))
  }
}
const asReg = (r: FakeRegistration) => r as unknown as WatchedRegistration & FakeRegistration
const asWorker = (w: FakeWorker) => w as unknown as ServiceWorker

class FakeContainer extends EventTarget {}

describe('SwUpdatePrompt：有 waiting worker 才出現', () => {
  it('沒有 waiting worker：什麼都不渲染', () => {
    const reg = new FakeRegistration()
    const { container } = render(<SwUpdatePrompt registration={asReg(reg)} hasController={() => true} />)
    expect(container.firstChild).toBeNull()
  })

  it('registration 一開始就有 waiting：顯示提示與兩個按鈕（role=status）', () => {
    const reg = new FakeRegistration()
    reg.waiting = new FakeWorker('installed')
    render(<SwUpdatePrompt registration={asReg(reg)} hasController={() => true} />)
    expect(screen.getByRole('status').textContent).toContain('網站已更新')
    expect(screen.getByRole('button', { name: '重新整理' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '稍後' })).toBeTruthy()
  })

  it('新版下載中 → installed 時才出現（updatefound → statechange）', () => {
    const reg = new FakeRegistration()
    render(<SwUpdatePrompt registration={asReg(reg)} hasController={() => true} />)
    expect(screen.queryByTestId('sw-update')).toBeNull()
    const w = new FakeWorker('installing')
    act(() => reg.startUpdate(w))
    expect(screen.queryByTestId('sw-update')).toBeNull() // 還在 installing
    act(() => w.setState('installed'))
    expect(screen.getByTestId('sw-update')).toBeTruthy()
  })

  it('第一次安裝（頁面沒有 controller）不是更新，不顯示', () => {
    const reg = new FakeRegistration()
    render(<SwUpdatePrompt registration={asReg(reg)} hasController={() => false} />)
    const w = new FakeWorker('installing')
    act(() => reg.startUpdate(w))
    act(() => w.setState('installed'))
    act(() => w.setState('activated'))
    expect(screen.queryByTestId('sw-update')).toBeNull()
  })

  it('別的分頁已經啟用新版（waiting → activated／redundant）：提示消失', () => {
    const reg = new FakeRegistration()
    const w = new FakeWorker('installed')
    reg.waiting = w
    render(<SwUpdatePrompt registration={asReg(reg)} hasController={() => true} />)
    expect(screen.getByTestId('sw-update')).toBeTruthy()
    act(() => w.setState('activated'))
    expect(screen.queryByTestId('sw-update')).toBeNull()
  })

  it('「稍後」關掉提示（這次載入內不再出現）', () => {
    const reg = new FakeRegistration()
    reg.waiting = new FakeWorker('installed')
    render(<SwUpdatePrompt registration={asReg(reg)} hasController={() => true} />)
    fireEvent.click(screen.getByRole('button', { name: '稍後' }))
    expect(screen.queryByTestId('sw-update')).toBeNull()
  })

  it('「重新整理」：對 waiting worker 送 SKIP_WAITING，controllerchange 之後才 reload（只一次）', () => {
    const reg = new FakeRegistration()
    const w = new FakeWorker('installed')
    reg.waiting = w
    const container = new FakeContainer()
    const reload = vi.fn()
    render(
      <SwUpdatePrompt
        registration={asReg(reg)}
        hasController={() => true}
        reload={reload}
        container={container as unknown as ServiceWorkerContainer}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: '重新整理' }))
    expect(w.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
    expect(reload).not.toHaveBeenCalled()
    container.dispatchEvent(new Event('controllerchange'))
    container.dispatchEvent(new Event('controllerchange'))
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('卸載後不再監看（statechange 不會更新已卸載的元件）', () => {
    const reg = new FakeRegistration()
    const { unmount } = render(<SwUpdatePrompt registration={asReg(reg)} hasController={() => true} />)
    unmount()
    const w = new FakeWorker('installing')
    expect(() => {
      reg.startUpdate(w)
      w.setState('installed')
    }).not.toThrow()
  })
})

describe('watchWaitingWorker', () => {
  it('取消監看之後 updatefound 不再回呼', () => {
    const reg = new FakeRegistration()
    const cb = vi.fn()
    const stop = watchWaitingWorker(asReg(reg), cb, { hasController: () => true })
    stop()
    const w = new FakeWorker('installing')
    reg.startUpdate(w)
    w.setState('installed')
    expect(cb).not.toHaveBeenCalled()
  })
})

describe('activateWaitingWorker', () => {
  afterEach(() => vi.useRealTimers())

  it('沒有 controllerchange 時，fallbackMs 之後仍然 reload（只一次）', () => {
    vi.useFakeTimers()
    const w = new FakeWorker('installed')
    const container = new FakeContainer()
    const reload = vi.fn()
    activateWaitingWorker(asWorker(w), { reload, container: container as unknown as ServiceWorkerContainer, fallbackMs: 1000 })
    vi.advanceTimersByTime(999)
    expect(reload).not.toHaveBeenCalled()
    vi.advanceTimersByTime(2)
    expect(reload).toHaveBeenCalledTimes(1)
    container.dispatchEvent(new Event('controllerchange')) // 之後再來也不會重複
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('沒有 ServiceWorkerContainer 時直接 reload', () => {
    const reload = vi.fn()
    activateWaitingWorker(asWorker(new FakeWorker('installed')), { reload, container: null })
    expect(reload).toHaveBeenCalledTimes(1)
  })
})
