/*
 * Service worker：回訪加速與離線閱讀（說明與停用方式見 docs/dev/infra-api.md「Service worker」）。
 *
 * 策略（路由判斷在 sw-routes.js，那邊是純函式、有 node 測試）：
 *   shell      index.html／導覽請求  network-first（4 秒逾時或離線時改用 install 時預快取的那份）；
 *                                    成功的網路回應「不」寫進快取：快取裡的 index.html 永遠和預快取的 JS／CSS 同一版，離線才不會拼錯版本
 *   immutable  assets/*-<hash>.*     cache-first，永久（檔名帶內容雜湊）；存在 lmspll-assets-v1，跨版本共用，新版啟動時只清掉不在新清單裡的舊檔
 *   font       其他字型檔            cache-first
 *   swr        其他 scope 內的靜態檔 stale-while-revalidate（lmspll-swr-v1）
 * 版本：build 時 plugins/swPlugin.ts 把 index.html 與 assets 清單（含 hash）取代進下面的 BUILD；沒取代（dev）時 BUILD 為 null，只做 runtime 快取。
 * 更新：不自動 skipWaiting。新版 install 完成後停在 waiting，頁面（src/app/swUpdate.tsx）顯示「網站已更新：重新整理」，
 *       使用者按下去才送 SKIP_WAITING，controllerchange 後 reload。
 */
importScripts('sw-routes.js')

var R = self.LmsSwRoutes
var BUILD = null /*__SW_BUILD__*/
var VERSION = BUILD ? BUILD.version : 'dev'
var PRECACHE = BUILD ? BUILD.precache : []
var ALL_ASSETS = BUILD ? BUILD.assets : []
var PREFIX = 'lmspll-'
var SHELL_CACHE = PREFIX + 'shell-' + VERSION
var ASSET_CACHE = PREFIX + 'assets-v1'
var SWR_CACHE = PREFIX + 'swr-v1'
var NETWORK_TIMEOUT_MS = 4000

function scopeUrl(path) {
  return new URL(path, R.withSlash(self.registration.scope)).href
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    (async function () {
      if (!PRECACHE.length) return
      var shell = await caches.open(SHELL_CACHE)
      var assets = await caches.open(ASSET_CACHE)
      var statics = await caches.open(SWR_CACHE)
      // index.html 要跳過瀏覽器的 HTTP 快取（GitHub Pages 的 max-age=600 會給我們舊版）；其餘檔名帶 hash，用預設即可
      var indexUrl = scopeUrl('index.html')
      await shell.put(indexUrl, await fetchOk(new Request(indexUrl, { cache: 'reload' })))
      await Promise.all(
        PRECACHE.filter(function (p) {
          return p !== 'index.html'
        }).map(async function (p) {
          var url = scopeUrl(p)
          // 有 hash 的進永久的 assets 快取（已經有就不重抓）；favicon 這類沒有 hash 的進 swr 快取，和 fetch 的路由一致
          var target = R.isHashedAsset(p) ? assets : statics
          if (R.isHashedAsset(p) && (await target.match(url, { ignoreVary: true }))) return
          await target.put(url, await fetchOk(new Request(url)))
        }),
      )
    })(),
  )
})

self.addEventListener('activate', function (event) {
  event.waitUntil(
    (async function () {
      var names = await caches.keys()
      // 只動自己的快取（同一個 origin 的其他專案也可能有 SW）：舊版 shell 整個刪掉
      await Promise.all(
        names
          .filter(function (n) {
            return n.indexOf(PREFIX) === 0 && n.indexOf(PREFIX + 'shell-') === 0 && n !== SHELL_CACHE
          })
          .map(function (n) {
            return caches.delete(n)
          }),
      )
      // assets 快取跨版本共用：刪掉新版清單裡沒有的 hash（清單為空代表 dev 版，不刪）
      if (ALL_ASSETS.length) {
        var assets = await caches.open(ASSET_CACHE)
        var keys = await assets.keys()
        var stale = R.staleEntries(
          keys.map(function (k) {
            return k.url
          }),
          self.registration.scope,
          ALL_ASSETS,
        )
        await Promise.all(
          stale.map(function (u) {
            return assets.delete(u, { ignoreVary: true })
          }),
        )
      }
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('message', function (event) {
  var data = event.data || {}
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting()
  } else if (data.type === 'CACHE_URLS') {
    // 頁面剛載入完、SW 還沒接管時已經下載的檔案（首屏的路由 chunk、字型）：從瀏覽器 HTTP 快取補進 assets 快取，離線才開得起來
    var urls = R.acceptCacheUrls(data.urls, self.registration.scope, ALL_ASSETS, 400)
    event.waitUntil(
      (async function () {
        var cache = await caches.open(ASSET_CACHE)
        await Promise.all(
          urls.map(async function (u) {
            try {
              if (await cache.match(u, { ignoreVary: true })) return
              await cache.put(u, await fetchOk(new Request(u)))
            } catch (e) {
              /* 單一檔案失敗不影響其他 */
            }
          }),
        )
      })(),
    )
  }
})

self.addEventListener('fetch', function (event) {
  var req = event.request
  var kind = R.routeFor({
    url: req.url,
    method: req.method,
    mode: req.mode,
    hasRange: req.headers.has('range'),
    scope: self.registration.scope,
  })
  if (!kind) return
  if (kind === 'shell') event.respondWith(shellResponse(event))
  else if (kind === 'swr') event.respondWith(staleWhileRevalidate(event, SWR_CACHE))
  else event.respondWith(cacheFirst(event, ASSET_CACHE))
})

/** fetch 並要求 2xx：預快取與補快取寫進去的一定是完整正確的回應 */
async function fetchOk(request) {
  var res = await fetch(request)
  if (!res.ok) throw new Error('fetch ' + res.status + ' ' + (request.url || request))
  return res
}

function cacheable(res) {
  return res && res.status === 200 && res.type === 'basic'
}

async function cacheFirst(event, cacheName) {
  var cache = await caches.open(cacheName)
  var hit = await cache.match(event.request.url, { ignoreVary: true })
  if (hit) return hit
  var res = await fetch(event.request)
  if (cacheable(res)) event.waitUntil(cache.put(event.request.url, res.clone()))
  return res
}

async function staleWhileRevalidate(event, cacheName) {
  var cache = await caches.open(cacheName)
  var hit = await cache.match(event.request.url, { ignoreVary: true })
  var network = fetch(event.request).then(function (res) {
    if (cacheable(res)) event.waitUntil(cache.put(event.request.url, res.clone()))
    return res
  })
  if (hit) {
    event.waitUntil(network.catch(function () {}))
    return hit
  }
  return network
}

async function shellResponse(event) {
  var cached = await caches.open(SHELL_CACHE).then(function (c) {
    return c.match(scopeUrl('index.html'), { ignoreSearch: true })
  })
  // no-cache：永遠向伺服器驗證（ETag → 304），不吃 GitHub Pages 的 max-age=600
  // redirect: 'manual'：導覽請求的回應不能是「redirected」旗標為真的 Response，opaqueredirect 則可以直接交回瀏覽器
  var network = fetch(event.request.url, { cache: 'no-cache', credentials: 'same-origin', redirect: 'manual' })
  if (!cached) return network
  var timeout = new Promise(function (resolve) {
    setTimeout(resolve, NETWORK_TIMEOUT_MS, cached)
  })
  var settled = network.then(
    function (res) {
      return res.status >= 500 ? cached : res
    },
    function () {
      return cached
    },
  )
  return Promise.race([settled, timeout])
}
