import { loadSwRoutes, type SwRoutes } from '@/test/swHarness'

const SCOPE = 'https://gmcycle7.github.io/LMS_PLL_CAL/'
const R = loadSwRoutes()
const route = (path: string, extra: Partial<Parameters<SwRoutes['routeFor']>[0]> = {}) => R.routeFor({ url: SCOPE + path, scope: SCOPE, ...extra })

describe('routeFor：哪些請求走哪一種快取策略', () => {
  it('index.html、scope 根目錄與導覽請求走 shell（network-first）', () => {
    expect(route('')).toBe('shell')
    expect(route('index.html')).toBe('shell')
    expect(route('?a=exp-x&p=1')).toBe('shell')
    expect(route('anything', { mode: 'navigate' })).toBe('shell')
  })
  it('assets/ 底下檔名帶 8 碼 hash 的檔案是 immutable（js、css、字型、圖）', () => {
    expect(route('assets/index-gDEA623g.js')).toBe('immutable')
    expect(route('assets/chapter-ch05-BzQ1x_-9.js')).toBe('immutable')
    expect(route('assets/index-DiNFtuKK.css')).toBe('immutable')
    expect(route('assets/KaTeX_Main-Regular-B22Nviop.woff2')).toBe('immutable')
    expect(route('assets/KaTeX_Math-Italic-t53AETM-.woff2')).toBe('immutable') // hash 結尾可以是 '-'
  })
  it('沒有 hash 的字型走 font，其他靜態檔走 swr', () => {
    expect(route('fonts/Custom.woff2')).toBe('font')
    expect(route('assets/plain.ttf')).toBe('font')
    expect(route('favicon.svg')).toBe('swr')
    expect(route('data/extra.json')).toBe('swr')
    expect(route('assets/no-hash-here.js')).toBe('swr') // 'here' 不是 8 碼 → 當一般靜態檔
  })
  it('不攔截：非 GET、Range、跨網域、scope 以外、sw.js 自己', () => {
    expect(route('assets/index-gDEA623g.js', { method: 'POST' })).toBeNull()
    expect(route('assets/index-gDEA623g.js', { hasRange: true })).toBeNull()
    expect(R.routeFor({ url: 'https://cdn.example.com/LMS_PLL_CAL/assets/index-gDEA623g.js', scope: SCOPE })).toBeNull()
    expect(R.routeFor({ url: 'https://gmcycle7.github.io/other-project/index.html', scope: SCOPE })).toBeNull()
    expect(R.routeFor({ url: 'https://gmcycle7.github.io/LMS_PLL_CALX/index.html', scope: SCOPE })).toBeNull() // 前綴相同但不是這個目錄
    expect(route('sw.js')).toBeNull()
    expect(route('sw-routes.js')).toBeNull()
    expect(route('sw.js', { mode: 'navigate' })).toBeNull()
  })
  it('scope 沒有結尾斜線也能用；method 預設 GET', () => {
    expect(R.routeFor({ url: SCOPE + 'assets/index-gDEA623g.js', scope: SCOPE.slice(0, -1) })).toBe('immutable')
    expect(R.withSlash('https://x.test/a')).toBe('https://x.test/a/')
  })
})

describe('isHashedAsset', () => {
  it('assets/ 之外、副檔名缺少、hash 長度不對都不算', () => {
    expect(R.isHashedAsset('assets/a-12345678.js')).toBe(true)
    expect(R.isHashedAsset('other/a-12345678.js')).toBe(false)
    expect(R.isHashedAsset('assets/a-1234567.js')).toBe(false)
    expect(R.isHashedAsset('assets/a-12345678')).toBe(false)
  })
})

describe('acceptCacheUrls（page → SW 的 CACHE_URLS 訊息）', () => {
  const known = ['assets/a-12345678.js', 'assets/b-abcdefgh.woff2']
  it('只收 scope 內、assets/ 底下、清單裡有的檔案，轉成絕對網址', () => {
    const out = R.acceptCacheUrls(
      [
        SCOPE + 'assets/a-12345678.js?v=1',
        SCOPE + 'assets/b-abcdefgh.woff2',
        SCOPE + 'assets/c-zzzzzzzz.js', // 不在清單
        'https://evil.example.com/LMS_PLL_CAL/assets/a-12345678.js', // 跨網域
        SCOPE + 'index.html', // 不是 assets
        42, // 非字串
      ],
      SCOPE,
      known,
    )
    expect(out).toEqual([SCOPE + 'assets/a-12345678.js', SCOPE + 'assets/b-abcdefgh.woff2'])
  })
  it('清單為空（dev 版）時只要求帶 hash；上限與非陣列', () => {
    expect(R.acceptCacheUrls([SCOPE + 'assets/z-zzzzzzzz.js'], SCOPE, [])).toHaveLength(1)
    expect(R.acceptCacheUrls(Array.from({ length: 10 }, (_, i) => `${SCOPE}assets/a-1234567${i}.js`), SCOPE, [], 3)).toHaveLength(3)
    expect(R.acceptCacheUrls('not-an-array', SCOPE, known)).toEqual([])
  })
})

describe('staleEntries（activate 時要刪的舊 hash）', () => {
  it('不在新清單裡的快取項目要刪，清單裡的保留', () => {
    const cached = [SCOPE + 'assets/old-11111111.js', SCOPE + 'assets/keep-22222222.js']
    expect(R.staleEntries(cached, SCOPE, ['assets/keep-22222222.js'])).toEqual([SCOPE + 'assets/old-11111111.js'])
  })
})
