// AGM Crew phone test - keeps the page on the phone so it opens with no signal.
const CACHE = 'agm-test-v1';
const SHELL = ['./', 'index.html', 'app.js', 'manifest.json', 'icon-180.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Only the page's own files; calls to Google are never touched here.
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith(
    caches.open(CACHE).then(c =>
      c.match(req, { ignoreSearch: true }).then(hit => {
        const fresh = fetch(req).then(r => {
          if (r && r.ok) c.put(req.mode === 'navigate' ? 'index.html' : req, r.clone());
          return r;
        }).catch(() => hit);
        return hit || fresh;
      })
    )
  );
});
