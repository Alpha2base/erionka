// Installable-app files: manifest, service worker, and the small script that keeps check-ins on the phone
// when there is no connection and sends them when it returns.

export const MANIFEST = JSON.stringify({
  name: 'Erionka',
  short_name: 'Erionka',
  start_url: '/me',
  display: 'standalone',
  background_color: '#f6f7f8',
  theme_color: '#1f6feb',
  icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
});

export const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#1f6feb"/><text x="32" y="44" font-family="system-ui,sans-serif" font-size="34" font-weight="700" text-anchor="middle" fill="#fff">E</text></svg>`;

// Network first; when offline, fall back to the last copy of the page (so /checkin opens without data).
export const SERVICE_WORKER = `
const CACHE = 'erionka-v1';
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/checkin', '/app.js']).catch(() => {}))); self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith(fetch(r).then((res) => {
    if (res.ok && (r.mode === 'navigate' || r.url.endsWith('/app.js'))) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(r, copy)); }
    return res;
  }).catch(() => caches.match(r).then((m) => m || caches.match('/checkin'))));
});`;

export const APP_JS = `
(function () {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(function () {});
  var KEY = 'erionka-checkin-queue';
  function load() { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { return []; } }
  function save(q) { localStorage.setItem(KEY, JSON.stringify(q)); }
  function note(msg) { var n = document.getElementById('queue-note'); if (n) n.textContent = msg; }
  function flush() {
    var q = load(); if (!q.length || !navigator.onLine) return;
    var item = q[0];
    fetch('/api/checkin', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(item) })
      .then(function (r) { return r.json().then(function (b) { return { status: r.status, body: b }; }); })
      .then(function (res) {
        if (res.status === 401) { note('Sign in again to send your saved check-ins.'); return; }
        q.shift(); save(q);
        note(res.body.ok ? 'Saved check-in sent: ' + res.body.course + '.' : 'A saved check-in was refused: ' + res.body.error);
        flush();
      }).catch(function () {});
  }
  var f = document.getElementById('checkin-form');
  if (f) {
    var pending = load().length;
    if (pending) note(pending + ' check-in(s) saved on this phone, waiting for a connection.');
    f.addEventListener('submit', function (ev) {
      f.elements.at.value = new Date().toISOString();
      if (navigator.onLine) return;
      ev.preventDefault();
      var q = load(); q.push({ code: f.elements.code.value.trim().toUpperCase(), at: f.elements.at.value }); save(q);
      f.reset(); note('No connection: check-in saved on this phone. It will be sent automatically when you are back online.');
    });
  }
  window.addEventListener('online', flush);
  flush();
})();`;
