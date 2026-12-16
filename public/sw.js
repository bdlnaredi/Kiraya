/* Kiraya offline support.
 * - App screens (HTML/JS/CSS/icons): network first, saved copy when the server can't be reached.
 * - Data (GET /api/…): every successful answer is saved; when the server is down (no network, or a 5xx from
 *   the tunnel/proxy) the last saved answer is returned with an "x-kiraya-offline" header holding its time.
 * - Photos (/uploads/…): saved when seen, shown from the saved copy when offline.
 * Changes (POST/PUT/DELETE) always go to the server; the page tells the person they're offline. */
const SHELL = 'kiraya-shell-v5';
const DATA = 'kiraya-data-v1';
const FILES = 'kiraya-files-v1';
const SHELL_FILES = ['/', '/app.js', '/i18n.js', '/styles.css', '/icon.svg', '/manifest.json', '/icon-192.png'];
// Never kept: files, exports, backups, PDFs and live-only answers
const NO_STORE = [/^\/api\/(backup|export\/)/, /\/pdf$/, /\.pdf$/, /^\/api\/upi-qr/, /^\/api\/gdrive/, /^\/api\/push/];

self.addEventListener('install', (e) => { e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => ![SHELL, DATA, FILES].includes(k)).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('message', (e) => {
  // Log in / log out: forget the previous person's saved data
  if (e.data === 'clear-data') e.waitUntil(Promise.all([caches.delete(DATA), caches.delete(FILES)]));
});

const down = (r) => !r || r.status >= 500; // tunnel/proxy errors count as "server down"

function offlineCopy(saved) {
  const h = new Headers(saved.headers);
  h.set('x-kiraya-offline', saved.headers.get('date') || 'saved');
  return new Response(saved.body, { status: saved.status, headers: h });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin !== location.origin) return;

  if (u.pathname.startsWith('/api/')) {
    if (NO_STORE.some((re) => re.test(u.pathname))) return;
    e.respondWith((async () => {
      try {
        const r = await fetch(req);
        if (down(r)) throw new Error('server down');
        if (r.ok && (r.headers.get('content-type') || '').includes('json')) { const c = await caches.open(DATA); c.put(req, r.clone()).catch(() => {}); }
        return r;
      } catch {
        const saved = await (await caches.open(DATA)).match(req);
        if (saved) return offlineCopy(saved);
        return new Response(JSON.stringify({ error: "You're offline and this screen hasn't been opened before." }), { status: 503, headers: { 'Content-Type': 'application/json', 'x-kiraya-offline': 'none' } });
      }
    })());
    return;
  }

  if (u.pathname.startsWith('/uploads/')) {
    e.respondWith((async () => {
      const c = await caches.open(FILES);
      try {
        const r = await fetch(req);
        if (down(r)) throw new Error('server down');
        if (r.ok) c.put(req, r.clone()).catch(() => {});
        return r;
      } catch { return (await c.match(req)) || new Response('', { status: 504 }); }
    })());
    return;
  }

  // App screens
  e.respondWith((async () => {
    const c = await caches.open(SHELL);
    try {
      const r = await fetch(req);
      if (down(r)) throw new Error('server down');
      if (r.ok) c.put(req.mode === 'navigate' ? '/' : req, r.clone()).catch(() => {});
      return r;
    } catch {
      return (await c.match(req.mode === 'navigate' ? '/' : req, { ignoreSearch: true })) || (await c.match('/')) || new Response('Offline', { status: 503 });
    }
  })());
});
