const CACHE = 'borne-v60';
const FONTS = ['figtree-latin-400-normal','figtree-latin-500-normal','figtree-latin-600-normal','figtree-latin-700-normal','bricolage-grotesque-latin-500-normal','bricolage-grotesque-latin-700-normal','bricolage-grotesque-latin-800-normal'].map(f => './fonts/' + f + '.woff2');
const ASSETS = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/logo-mark.png', './bornes.js', './vendor/leaflet/leaflet.js', './vendor/leaflet/leaflet.css', ...FONTS];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== 'voltia-tuiles').map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url);
  // Polices et icônes : cache d'abord (elles ne changent pas).
  if (u.origin === location.origin && /\/(fonts|icons)\//.test(u.pathname)) {
    e.respondWith(caches.match(e.request).then(m => m || fetch(e.request).then(r => { const c = r.clone(); if (r.ok) caches.open(CACHE).then(x => x.put(e.request, c)); return r; })));
    return;
  }
  // Fond de carte IGN : cache d'abord, gardé à part.
  if (u.hostname === 'data.geopf.fr' && u.pathname.startsWith('/wmts')) {
    e.respondWith(caches.open('voltia-tuiles').then(c => c.match(e.request).then(m => m || fetch(e.request).then(r => { if (r.ok) { c.put(e.request, r.clone()); c.keys().then(k => { if (k.length > 1500) k.slice(0, 300).forEach(x => c.delete(x)); }); } return r; }))));
    return;
  }
  // Données publiques (bornes, adresses, trajets) : réseau direct, jamais mises en cache.
  if (u.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-store' }).then(r => {
      const copy = r.clone();
      if (r.ok && new URL(e.request.url).origin === location.origin) caches.open(CACHE).then(c => c.put(e.request, copy));
      return r;
    }).catch(() => caches.match(e.request).then(m => m || caches.match('./index.html')))
  );
});

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Voltia', {
    body: d.body || '',
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    tag: 'voltia-charge',
    renotify: true,
    vibrate: [300, 150, 300],
    data: { url: typeof d.url === 'string' && d.url.startsWith('./') ? d.url : './' }
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || './';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    for (const c of cs) { if ('navigate' in c && url !== './') return c.navigate(url).then(x => x && x.focus()); if ('focus' in c) return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
