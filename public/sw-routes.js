/*
 * Service worker 的「路由判斷」：只有純函式，不碰 caches／fetch，所以能在 node 裡測（src/app/swRoutes.test.ts 用 vm 載入本檔）。
 * 由 public/sw.js 以 importScripts('sw-routes.js') 載入；結果掛在 self.LmsSwRoutes。
 *
 * 路由種類（routeFor 的回傳值）：
 *   null         不攔截（跨網域、非 GET、Range 請求、sw.js 本身、scope 以外）
 *   'shell'      index.html 與導覽請求：network-first（離線或逾時用 install 時預快取的那份）
 *   'immutable'  assets/ 底下檔名帶 hash 的檔案（js、css、字型、圖）：cache-first，內容不會變所以永久
 *   'font'       沒有 hash 的字型檔：cache-first
 *   'swr'        其他 scope 內的靜態檔（favicon、之後加的 json 等）：stale-while-revalidate
 */
;(function (root) {
  'use strict'

  /** Vite 的雜湊：檔名結尾 `-<8 個 base64url 字元>.<副檔名>`（例如 index-gDEA623g.js、KaTeX_Main-Regular-B22Nviop.woff2） */
  var HASHED_RE = /-[A-Za-z0-9_-]{8}\.[A-Za-z0-9]+$/
  var FONT_RE = /\.(woff2?|ttf|otf)$/i
  /** 瀏覽器自己管、絕不能被 SW 快取的檔案（改了 SW 才會更新） */
  var NEVER_CACHE = ['sw.js', 'sw-routes.js']

  /** scope 一律以 / 結尾（registration.scope 本來就是） */
  function withSlash(s) {
    return s.charAt(s.length - 1) === '/' ? s : s + '/'
  }

  /** 把 url 相對於 scope 的路徑取出（'assets/x.js'）；不在 scope 內或跨網域回 null */
  function scopedPath(url, scope) {
    var u, s
    try {
      u = new URL(url)
      s = new URL(withSlash(scope))
    } catch (e) {
      return null
    }
    if (u.origin !== s.origin) return null
    if (u.pathname.indexOf(s.pathname) !== 0) return null
    return u.pathname.slice(s.pathname.length)
  }

  function isHashedAsset(path) {
    return path.indexOf('assets/') === 0 && HASHED_RE.test(path)
  }

  /**
   * @param {{ url: string, method?: string, mode?: string, hasRange?: boolean, scope: string }} req
   * @returns {null | 'shell' | 'immutable' | 'font' | 'swr'}
   */
  function routeFor(req) {
    if ((req.method || 'GET').toUpperCase() !== 'GET') return null
    if (req.hasRange) return null
    var path = scopedPath(req.url, req.scope)
    if (path === null) return null
    if (NEVER_CACHE.indexOf(path) !== -1) return null
    if (req.mode === 'navigate' || path === '' || path === 'index.html') return 'shell'
    if (isHashedAsset(path)) return 'immutable'
    if (FONT_RE.test(path)) return 'font'
    return 'swr'
  }

  /** page → SW 的 CACHE_URLS 訊息：只收 scope 內、assets/ 底下、清單裡有的檔案（清單為空時只要求 assets/ 且帶 hash），最多 limit 個 */
  function acceptCacheUrls(urls, scope, known, limit) {
    var out = []
    if (!Array.isArray(urls)) return out
    var set = known && known.length ? Object.create(null) : null
    if (set) for (var i = 0; i < known.length; i++) set[known[i]] = true
    for (var j = 0; j < urls.length && out.length < (limit || 400); j++) {
      var p = typeof urls[j] === 'string' ? scopedPath(urls[j], scope) : null
      if (p === null || !isHashedAsset(p)) continue
      if (set && !set[p]) continue
      out.push(new URL(p, withSlash(scope)).href)
    }
    return out
  }

  /** 啟動時要留下的 assets/ 檔案：不在新版清單裡的（舊 hash）就是可以刪的 */
  function staleEntries(cachedUrls, scope, known) {
    var set = Object.create(null)
    for (var i = 0; i < known.length; i++) set[known[i]] = true
    var out = []
    for (var j = 0; j < cachedUrls.length; j++) {
      var p = scopedPath(cachedUrls[j], scope)
      if (p === null || !set[p]) out.push(cachedUrls[j])
    }
    return out
  }

  root.LmsSwRoutes = {
    routeFor: routeFor,
    isHashedAsset: isHashedAsset,
    scopedPath: scopedPath,
    acceptCacheUrls: acceptCacheUrls,
    staleEntries: staleEntries,
    withSlash: withSlash,
  }
})(typeof self !== 'undefined' ? self : globalThis)
