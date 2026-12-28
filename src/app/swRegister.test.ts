import { SW_OPT_OUT_KEY, swOptedOut, swScriptUrl } from './swRegister'

describe('swScriptUrl：sw.js 跟著 Vite 的 base', () => {
  it('相對 base、絕對 base、沒有結尾斜線', () => {
    expect(swScriptUrl('./')).toBe('./sw.js')
    expect(swScriptUrl('/LMS_PLL_CAL/')).toBe('/LMS_PLL_CAL/sw.js')
    expect(swScriptUrl('/LMS_PLL_CAL')).toBe('/LMS_PLL_CAL/sw.js')
  })
})

describe('swOptedOut：localStorage 的停用開關', () => {
  it("只有 'off' 才停用；沒設定、其他值、storage 丟例外或沒有 storage 都照常註冊", () => {
    const store = (v: string | null) => ({ getItem: (k: string) => (k === SW_OPT_OUT_KEY ? v : null) })
    expect(swOptedOut(store('off'))).toBe(true)
    expect(swOptedOut(store(null))).toBe(false)
    expect(swOptedOut(store('on'))).toBe(false)
    expect(
      swOptedOut({
        getItem: () => {
          throw new Error('blocked')
        },
      }),
    ).toBe(false)
    expect(swOptedOut(null)).toBe(false)
  })
})
