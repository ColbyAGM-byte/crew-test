// AGM Crew App - keeps the page on the phone so it opens with no signal.
const CACHE = 'agm-crew-v10';
const SHELL = ['./', 'index.html', 'app.js', 'job.js', 'manifest.json', 'icon-180.png', 'icon-512.png'];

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
  // Newest copy when there is signal (gives up after 3 s); the saved copy when there is none.
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(req, { ignoreSearch: true });
    const fresh = fetch(req, { cache: 'no-cache' }).then(r => {   // always ask GitHub for the newest copy (it caches 10 min otherwise)
      if (r && r.ok) c.put(req.mode === 'navigate' ? 'index.html' : req, r.clone());
      return r;
    });
    if (!hit) return fresh;
    const timeout = new Promise(res => setTimeout(() => res(hit), 3000));
    return Promise.race([fresh.catch(() => hit), timeout]);
  }));
});
