import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { SW_BUILD_PLACEHOLDER, buildSwManifest, dashboardPrecache, extractPrecache, injectSwBuild, normalizeAssetPath } from '../../plugins/swManifest'

const HTML = `<!doctype html><html><head>
<link rel="icon" type="image/svg+xml" href="./favicon.svg" />
<link rel="preload" as="font" type="font/woff2" crossorigin href="./assets/KaTeX_Main-Regular-B22Nviop.woff2" />
<script>/* inline, 沒有 src */</script>
<script type="module" crossorigin src="./assets/index-gDEA623g.js"></script>
<link rel="modulepreload" crossorigin href="./assets/vendor-AAAAAAAA.js">
<link rel="stylesheet" crossorigin href="./assets/index-DiNFtuKK.css">
<link rel="preconnect" href="https://fonts.example.com">
<link rel="stylesheet" href="https://cdn.example.com/x.css">
</head><body></body></html>`

describe('normalizeAssetPath', () => {
  it('去掉 ./、base 前綴、query；外部網址回 null', () => {
    expect(normalizeAssetPath('./assets/a-12345678.js', './')).toBe('assets/a-12345678.js')
    expect(normalizeAssetPath('/LMS_PLL_CAL/assets/a-12345678.js?x=1#h', '/LMS_PLL_CAL/')).toBe('assets/a-12345678.js')
    expect(normalizeAssetPath('https://cdn.example.com/x.css', './')).toBeNull()
    expect(normalizeAssetPath('//cdn.example.com/x.css', './')).toBeNull()
    expect(normalizeAssetPath('data:image/png;base64,AAAA', './')).toBeNull()
  })
})

describe('extractPrecache（index.html 直接引用的檔案）', () => {
  it('index.html 排第一，其後是 favicon、預載字型、entry script、modulepreload、樣式表；不含內嵌 script、preconnect、外部樣式表', () => {
    expect(extractPrecache(HTML, './')).toEqual([
      'index.html',
      'favicon.svg',
      'assets/KaTeX_Main-Regular-B22Nviop.woff2',
      'assets/index-gDEA623g.js',
      'assets/vendor-AAAAAAAA.js',
      'assets/index-DiNFtuKK.css',
    ])
  })
  it('base 是 /LMS_PLL_CAL/ 時，絕對路徑也能轉成相對於 base 的路徑', () => {
    const html = '<script type="module" src="/LMS_PLL_CAL/assets/index-gDEA623g.js"></script><link rel="icon" href="/LMS_PLL_CAL/favicon.svg">'
    expect(extractPrecache(html, '/LMS_PLL_CAL/')).toEqual(['index.html', 'assets/index-gDEA623g.js', 'favicon.svg'])
  })
})

describe('buildSwManifest', () => {
  const names = ['index.html', 'assets/b-22222222.js', 'assets/a-11111111.js', 'assets/a-11111111.js.map', 'sw.js', 'favicon.svg']
  it('assets 排序，不含 index.html、sw.js、source map', () => {
    const m = buildSwManifest(HTML, names, './', 'v1')
    expect(m.assets).toEqual(['assets/a-11111111.js', 'assets/b-22222222.js', 'favicon.svg'])
    expect(m.version).toBe('v1')
    expect(m.precache[0]).toBe('index.html')
  })
})

describe('dashboardPrecache（首頁路由 chunk 與它的靜態相依）', () => {
  const chunks = [
    { fileName: 'assets/index-MAIN0000.js', facadeModuleId: '/p/src/main.tsx', imports: [] },
    {
      fileName: 'assets/page-dashboard-DASH0000.js',
      facadeModuleId: '/p/src/pages/dashboard/index.tsx',
      imports: ['assets/vendor-AAAAAAAA.js', 'assets/shared-BBBBBBBB.js'],
      viteMetadata: { importedCss: new Set(['assets/page-dashboard-CSS00000.css']) },
    },
    { fileName: 'assets/shared-BBBBBBBB.js', imports: ['assets/vendor-AAAAAAAA.js', 'assets/deep-CCCCCCCC.js'], viteMetadata: { importedCss: new Set(['assets/shared-CSS11111.css']) } },
    { fileName: 'assets/vendor-AAAAAAAA.js', imports: [] },
    { fileName: 'assets/deep-CCCCCCCC.js', imports: [] },
    { fileName: 'assets/plotly-DDDDDDDD.js', imports: [] },
  ]
  it('首頁 chunk 排第一，遞移的靜態 imports 與 importedCss 都在、不重複；不含無關 chunk', () => {
    const out = dashboardPrecache(chunks)
    expect(out[0]).toBe('assets/page-dashboard-DASH0000.js')
    expect(new Set(out)).toEqual(
      new Set([
        'assets/page-dashboard-DASH0000.js',
        'assets/page-dashboard-CSS00000.css',
        'assets/vendor-AAAAAAAA.js',
        'assets/shared-BBBBBBBB.js',
        'assets/shared-CSS11111.css',
        'assets/deep-CCCCCCCC.js',
      ]),
    )
    expect(out).toHaveLength(new Set(out).size)
    expect(out).not.toContain('assets/plotly-DDDDDDDD.js')
  })
  it('Windows 路徑分隔符也認得；找不到首頁 chunk 回傳空陣列', () => {
    expect(dashboardPrecache([{ fileName: 'assets/x-12345678.js', facadeModuleId: 'C:\\p\\src\\pages\\dashboard\\index.tsx' }])).toEqual(['assets/x-12345678.js'])
    expect(dashboardPrecache([chunks[0]])).toEqual([])
  })
  it('buildSwManifest：額外檔案接在 index.html 的直接引用之後；不在 bundle 的丟掉、已有的不重複', () => {
    const names = ['index.html', 'assets/index-gDEA623g.js', 'assets/page-dashboard-DASH0000.js', 'assets/vendor-AAAAAAAA.js']
    const m = buildSwManifest(HTML, names, './', 'v1', ['assets/page-dashboard-DASH0000.js', 'assets/index-gDEA623g.js', 'assets/ghost-ZZZZZZZZ.js'])
    expect(m.precache).toContain('assets/page-dashboard-DASH0000.js')
    expect(m.precache).not.toContain('assets/ghost-ZZZZZZZZ.js')
    expect(m.precache.filter((p) => p === 'assets/index-gDEA623g.js')).toHaveLength(1)
    expect(m.precache.indexOf('assets/page-dashboard-DASH0000.js')).toBeGreaterThan(m.precache.indexOf('assets/index-gDEA623g.js'))
  })
})

describe('injectSwBuild × public/sw.js', () => {
  const source = readFileSync(fileURLToPath(new URL('../../public/sw.js', import.meta.url)), 'utf8')
  it('佔位字串在 sw.js 裡剛好出現一次', () => {
    expect(source.split(SW_BUILD_PLACEHOLDER)).toHaveLength(2)
  })
  it('取代後仍是合法的 JavaScript，BUILD 的內容照原樣帶進去', () => {
    const build = buildSwManifest(HTML, ['assets/a-11111111.js'], './', 'abc')
    const out = injectSwBuild(source, build)
    expect(out).not.toContain('__SW_BUILD__')
    expect(() => new vm.Script(out)).not.toThrow()
    expect(out).toContain(`var BUILD = ${JSON.stringify(build)}`)
  })
  it('找不到佔位字串就丟錯（不產出沒有清單的 SW）', () => {
    expect(() => injectSwBuild('var BUILD = {}', { version: 'x', precache: [], assets: [] })).toThrow(/找不到/)
  })
})
