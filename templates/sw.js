// Private pages and data always use the network. Generic static assets may use the browser HTTP cache.
const CACHE = 'travel-routes-v35';
const STATIC_ASSETS=new Set(["/assets/admin-ai.css", "/assets/admin-ai.js", "/assets/admin-budget.js", "/assets/admin.css", "/assets/admin.js", "/assets/apple-touch-icon.png", "/assets/motion-tokens.css", "/assets/motion-core.js", "/assets/base.css", "/assets/brussels-grand-place.jpg", "/assets/catalog-data.js", "/assets/cloud-bootstrap.js", "/assets/cloud.css", "/assets/cloud.js", "/assets/crystal-compass-v2.png", "/assets/date-picker.css", "/assets/date-picker.js", "/assets/discovery.css", "/assets/expenses-core.js", "/assets/expenses-demo.js", "/assets/expenses.css", "/assets/expenses.js", "/assets/faroe-guide.css", "/assets/faroe/bond.jpg", "/assets/faroe/bour.jpg", "/assets/faroe/eidi.jpg", "/assets/faroe/garden.jpg", "/assets/faroe/gjogv.jpg", "/assets/faroe/kallur.jpg", "/assets/faroe/kirkjubour.jpg", "/assets/faroe/kongens.jpg", "/assets/faroe/mikladalur.jpg", "/assets/faroe/mulafossur.jpg", "/assets/faroe/mykines.jpg", "/assets/faroe/nyhavn.jpg", "/assets/faroe/saksun.jpg", "/assets/faroe/stroget.jpg", "/assets/faroe/tinganes.jpg", "/assets/faroe/tjornuvik.jpg", "/assets/faroe/torvehallerne.jpg", "/assets/faroe/tralani.jpg", "/assets/favicon.png", "/assets/fx-assist.js", "/assets/home.css", "/assets/iceland-landscape.jpg", "/assets/icon-512.png", "/assets/jokulsarlon.jpg", "/assets/journey-experience.css", "/assets/journey-experience.js", "/assets/journey-nav.css", "/assets/journey-nav.js", "/assets/journey-studio.css", "/assets/journey-studio.js", "/assets/journey-theme.css", "/assets/kit-core.js", "/assets/kit-sync.js", "/assets/kit.css", "/assets/kit.js", "/assets/ledger-merge.js", "/assets/login.css", "/assets/login.js", "/assets/map-tiles.js", "/assets/memos-core.js", "/assets/memos-store.js", "/assets/memos.css", "/assets/memos.js", "/assets/og-home.png", "/assets/og-iceland.png", "/assets/paris-seine.jpg", "/assets/porcelain-ui.css", "/assets/public-journeys.js", "/assets/receipts.js", "/assets/route-catalog.css", "/assets/route-catalog.js", "/assets/route-data.js", "/assets/route-editor.css", "/assets/route-editor.js", "/assets/route-visibility.css", "/assets/route-visibility.js", "/assets/session-gate.css", "/assets/session-gate.js", "/assets/shared-ledgers.js", "/assets/site.js", "/assets/skogafoss.jpg", "/assets/soft-ui.css", "/assets/sync-merge.js", "/assets/travel-ai.css", "/assets/travel-ai.js", "/assets/travel-navigation.css", "/assets/travel-navigation.js", "/assets/trip-live.css", "/assets/trip-live.js", "/assets/trip-time.js", "/assets/trip.css", "/assets/trip.js", "/assets/ui-polish.css", "/assets/vendor/leaflet-1.9.4/images/layers-2x.png", "/assets/vendor/leaflet-1.9.4/images/layers.png", "/assets/vendor/leaflet-1.9.4/images/marker-icon-2x.png", "/assets/vendor/leaflet-1.9.4/images/marker-icon.png", "/assets/vendor/leaflet-1.9.4/images/marker-shadow.png", "/assets/vendor/leaflet-1.9.4/leaflet.css", "/assets/vendor/leaflet-1.9.4/leaflet.js", "/assets/weather.css", "/assets/weather.js"]);
const offline = () => new Response('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>旅行站 · 需要连接</title><meta name="color-scheme" content="light dark"><style>:root{color-scheme:light dark}body{background:Canvas!important;color:CanvasText!important}</style><link rel="stylesheet" href="/assets/motion-tokens.css"><body style="font:16px/1.8 system-ui;padding:10vh 8vw;background:#f2f3f8;color:#262940"><h1>请联网后登录旅行站</h1><p>暂时无法验证登录。本机尚未同步的记录仍保留。</p><a href="/login/">重新连接</a></body></html>', {status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    try { await Promise.all((await caches.keys()).filter(key => key.startsWith('travel-routes-')).map(key => caches.delete(key))); } catch {}
    await self.clients.claim();
    const clients = await self.clients.matchAll({type:'window'});
    await Promise.all(clients.map(client => {
      const url = new URL(client.url);
      if (url.origin !== self.location.origin || /^\/login(?:\/|$)/.test(url.pathname)) return;
      return client.navigate('/login/?next=' + encodeURIComponent(url.pathname + url.search + url.hash)).catch(() => {});
    }));
  })());
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith(fetch(event.request, {cache:STATIC_ASSETS.has(url.pathname)?'default':'no-store', signal:AbortSignal.timeout(15000)}).catch(() =>
    event.request.mode === 'navigate' ? offline() : new Response('', {status:503,headers:{'Cache-Control':'no-store'}})));
});
self.addEventListener('message', event => {
  if (['CACHE_PAGE','CACHE_ROUTE','CHECK_ROUTE'].includes(event.data?.type)) event.ports?.[0]?.postMessage({done:true,ok:false,reason:'旅行站需要联网验证登录，不再保存离线页面。'});
});
