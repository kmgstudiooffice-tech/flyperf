/* Service worker core, loaded by each module's sw.js via importScripts.
   Offline-first: precache on install, stale-while-revalidate afterwards. */
/* eslint-disable no-restricted-globals */
self.FLYPERF_SHARED = [
  'shared/css/efb.css',
  'shared/js/ui.js', 'shared/js/shell.js', 'shared/js/atmos.js', 'shared/js/aircraft.js',
  'shared/js/rwycond.js', 'shared/js/airports.js', 'shared/js/metar.js', 'shared/js/simbrief.js',
  'shared/js/perf-takeoff.js', 'shared/js/perf-landing.js', 'shared/js/wb.js', 'shared/js/svg.js',
  'shared/js/perf-inflight.js', 'shared/js/loadsheet.js', 'shared/js/flight.js', 'shared/js/launcher.js',
  'shared/data/airports.json',
];
self.FLYPERF_MODULES = ['takeoff', 'landing', 'wb', 'loadsheet', 'inflight'];
self.FLYPERF_MODULE_FILES = ['', 'index.html', 'app.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];

// base: path from this service worker to the site root ('../' for modules, './' for the suite)
self.flyperfSW = function (app, version, ownAssets, base = '../') {
  const prefix = `flyperf-${app}-`;
  const cacheName = prefix + version;
  const assets = [...ownAssets, ...self.FLYPERF_SHARED.map(a => base + a)];

  self.addEventListener('install', e => {
    e.waitUntil(caches.open(cacheName).then(c => c.addAll(assets.map(a => new Request(a, { cache: 'reload' })))).then(() => self.skipWaiting()));
  });

  self.addEventListener('activate', e => {
    e.waitUntil(caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith(prefix) && k !== cacheName).map(k => caches.delete(k))))
      .then(() => self.clients.claim()));
  });

  self.addEventListener('fetch', e => {
    const req = e.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);
    if (url.origin !== location.origin) return; // SimBrief / METAR: network only
    e.respondWith((async () => {
      const cache = await caches.open(cacheName);
      let key = req;
      if (req.mode === 'navigate') { const u = new URL(req.url); u.search = ''; u.hash = ''; if (u.pathname.endsWith('/index.html')) u.pathname = u.pathname.slice(0, -10); key = u.href; }
      const hit = await cache.match(key, { ignoreSearch: true });
      const net = fetch(req).then(res => {
        if (res && res.ok && res.type === 'basic') cache.put(key, res.clone());
        return res;
      }).catch(() => null);
      if (hit) { e.waitUntil(net); return hit; }
      const res = await net;
      return res || new Response('Offline', { status: 503, statusText: 'Offline' });
    })());
  });
};
