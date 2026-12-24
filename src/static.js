// Installable-app files: manifest, service worker, and the small script that keeps check-ins on the phone
// when there is no connection and sends them when it returns.

export const MANIFEST = JSON.stringify({
  name: 'Erionka',
  short_name: 'Erionka',
  start_url: '/me',
  display: 'standalone',
  background_color: '#eef1f8',
  theme_color: '#3b5bfd',
  icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
});

export const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3b5bfd"/><stop offset="1" stop-color="#8b5cf6"/></linearGradient></defs><rect width="64" height="64" rx="14" fill="url(#g)"/><text x="32" y="44" font-family="system-ui,sans-serif" font-size="34" font-weight="700" text-anchor="middle" fill="#fff">E</text></svg>`;

// Network first. With no connection, or a very slow one while checking in, /checkin and scanned QR codes open
// /checkin/offline, which works without the network. Other pages fall back to their last copy (removed on sign-out).
export const SERVICE_WORKER = `
const CORE = 'erionka-core-v5', PAGES = 'erionka-pages';
const FILES = ['/checkin/offline', '/app.js', '/checkin.js', '/vendor/simplewebauthn.js'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CORE).then((c) => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CORE && k !== PAGES).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  const core = FILES.includes(u.pathname), checking = r.mode === 'navigate' && (u.pathname === '/checkin' || u.pathname.startsWith('/q/'));
  const net = fetch(r).then((res) => {
    if (res.ok && !res.redirected && (core || (r.mode === 'navigate' && !checking))) { const copy = res.clone(); caches.open(core ? CORE : PAGES).then((c) => c.put(r, copy)); }
    return res;
  });
  const offline = () => caches.match('/checkin/offline');
  if (checking) {
    const slow = new Promise((_, no) => setTimeout(() => no(new Error('slow')), 12000));
    e.respondWith(Promise.race([net, slow]).catch(() => offline().then((m) => m || net)));
  } else e.respondWith(net.catch((err) => caches.match(r).then((m) => m || (r.mode === 'navigate' ? offline() : null)).then((m) => { if (m) return m; throw err; })));
});`;

export const APP_JS = `
(function () {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(function () {});
  // Check-ins waiting for a connection. checkin.js adds to this queue; every page sends it.
  var KEY = 'erionka-checkin-queue', busy = false, again = false;
  function load() { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { return []; } }
  function save(q) { localStorage.setItem(KEY, JSON.stringify(q)); }
  function note(msg) { var n = document.getElementById('queue-note'); if (n) n.textContent = msg; }
  // Sends one check-in. Rejects when it did not get through (no network, timed out, server trouble).
  function send(item) {
    var stop = 'AbortController' in window ? new AbortController() : null;
    var t = setTimeout(function () { if (stop) stop.abort(); }, 15000);
    return fetch('/api/checkin', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(item), signal: stop ? stop.signal : undefined })
      .then(function (r) { if (r.status >= 500 || r.status === 429) throw new Error('server'); return r.json().then(function (b) { return { status: r.status, body: b }; }); })
      .then(function (x) { clearTimeout(t); return x; }, function (e) { clearTimeout(t); throw e; });
  }
  function flush() {
    if (busy) { again = true; return; }
    if (!load().length) return;
    busy = true; again = false;
    var todo = load();
    (function next() {
      var item = todo.shift();
      if (!item) { stop(); return; }
      send(item).then(function (res) {
        if (res.status === 401) { note(res.body.error || 'Sign in again to send your saved check-ins.'); return next(); }
        var gone = JSON.stringify(item), done = false;
        save(load().filter(function (x) { if (!done && JSON.stringify(x) === gone) { done = true; return false; } return true; }));
        note(res.body.ok ? 'Saved check-in sent: ' + res.body.course + '.' : 'A saved check-in was refused: ' + res.body.error);
        next();
      }).catch(stop);
    })();
    // Asked again while sending (the connection came back meanwhile): go once more.
    function stop() { busy = false; if (again) setTimeout(flush, 500); }
  }
  window.erionkaQueue = { send: send, flush: flush, note: note, count: function () { return load().length; }, add: function (item) { var q = load(); q.push(item); save(q); } };
  if (load().length) note(load().length + ' check-in(s) saved on this phone, waiting for a connection.');
  window.addEventListener('online', flush);
  setInterval(function () { if (!document.hidden && navigator.onLine) flush(); }, 10000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) flush(); });
  flush();
  // Signing out removes the saved copies of pages from this phone.
  document.querySelectorAll('form[action="/logout"]').forEach(function (f) { f.addEventListener('submit', function () { if (window.caches) caches.delete('erionka-pages'); }); });
  // Register: tick or untick everyone shown, with a count before saving.
  var boxes = document.querySelectorAll('.register input[name=present][type=checkbox]');
  if (boxes.length) {
    var count = function () { var n = 0; boxes.forEach(function (b) { if (b.checked) n++; }); var c = document.getElementById('tick-count'); if (c) c.textContent = n + ' of ' + boxes.length + ' ticked. Press Save register to keep it.'; };
    document.querySelectorAll('[data-tick]').forEach(function (b) { b.addEventListener('click', function () { boxes.forEach(function (x) { x.checked = b.dataset.tick === '1'; }); count(); }); });
    boxes.forEach(function (b) { b.addEventListener('change', count); });
  }
  // On a phone the menu is one sideways row: show the current page's item.
  var on = document.querySelector('nav.side a.on'), side = on && on.closest('nav');
  if (side && side.scrollWidth > side.clientWidth) side.scrollLeft = on.getBoundingClientRect().left - side.getBoundingClientRect().left - 40;
  // Wide tables scroll sideways on a phone: let the keyboard reach the ones with nothing to focus inside.
  document.querySelectorAll('main table').forEach(function (t) { if (t.scrollWidth > t.clientWidth + 1 && !t.querySelector('a,button,input,select')) t.tabIndex = 0; });
  // Back: return to the previous page when it was on this site; otherwise follow the link (up to the section).
  document.querySelectorAll('a[data-back]').forEach(function (a) {
    a.addEventListener('click', function (e) {
      try { if (document.referrer && new URL(document.referrer).origin === location.origin && history.length > 1) { e.preventDefault(); history.back(); } } catch (err) {}
    });
  });
  // A select marked data-autosubmit sends its form as soon as it changes (CSP forbids inline onchange).
  document.querySelectorAll('select[data-autosubmit], input[data-autosubmit]').forEach(function (s) {
    s.addEventListener('change', function () { if (s.form) s.form.submit(); });
  });
  // Timed assessments: count down and hand the answers in when time runs out.
  var cd = document.getElementById('countdown');
  if (cd) {
    var ends = Date.parse(cd.getAttribute('data-ends')), out = cd.querySelector('b'), sent = false;
    (function step() {
      var left = Math.max(0, Math.round((ends - Date.now()) / 1000));
      out.textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
      if (cd.hasAttribute('data-last-hour')) cd.style.display = left > 3600 ? 'none' : '';
      if (left <= 60) cd.classList.add('low');
      if (left > 0) { setTimeout(step, 1000); return; }
      var quiz = document.getElementById('quiz');
      if (!quiz || sent) return;
      sent = true; out.textContent = 'handing in';
      var h = document.createElement('input'); h.type = 'hidden'; h.name = 'auto'; h.value = '1';
      quiz.appendChild(h); quiz.noValidate = true; quiz.submit();
    })();
  }
})();
// Interface motion: 3D tilt on cards, the landing scene that turns when dragged, numbers that count up,
// sections that rise into view, and a ripple on buttons. All of it stops when the phone asks for reduced motion.
(function () {
  var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Cheap phones and data-saver mode get the light version: no moving background, no page-entry animation.
  var conn = navigator.connection || {};
  if (conn.saveData || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4) || (navigator.deviceMemory && navigator.deviceMemory <= 2)) document.documentElement.classList.add('lite');
  var fine = window.matchMedia && matchMedia('(pointer: fine)').matches;
  function each(sel, fn) { Array.prototype.forEach.call(document.querySelectorAll(sel), fn); }

  document.addEventListener('pointerdown', function (e) {
    var b = e.target.closest && e.target.closest('button, .btn');
    if (!b || still) return;
    var r = b.getBoundingClientRect(), s = Math.max(r.width, r.height), i = document.createElement('span');
    i.className = 'ripple'; i.style.width = i.style.height = s + 'px';
    i.style.left = (e.clientX - r.left - s / 2) + 'px'; i.style.top = (e.clientY - r.top - s / 2) + 'px';
    b.appendChild(i); setTimeout(function () { i.remove(); }, 650);
  });

  if (fine && !still) each('.card, [data-tilt]', function (el) {
    var max = el.hasAttribute('data-tilt') ? 10 : 6;
    el.addEventListener('pointermove', function (e) {
      var r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      el.style.setProperty('--ry', ((x - 0.5) * max * 2).toFixed(2) + 'deg');
      el.style.setProperty('--rx', ((0.5 - y) * max * 2).toFixed(2) + 'deg');
      el.style.setProperty('--mx', (x * 100).toFixed(1) + '%'); el.style.setProperty('--my', (y * 100).toFixed(1) + '%');
    });
    el.addEventListener('pointerleave', function () { el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg'); });
  });

  var seen = 'IntersectionObserver' in window ? new IntersectionObserver(function (list) {
    list.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('in'); seen.unobserve(en.target); } });
  }, { threshold: 0.15 }) : null;
  each('.reveal', function (el, i) { el.style.transitionDelay = (i % 4) * 70 + 'ms'; if (seen) seen.observe(el); else el.classList.add('in'); });

  each('.card .v', function (el) {
    if (still) return; var m = /^(\\d+)/.exec(el.textContent.trim()); if (!m || el.children.length) return;
    var end = Number(m[1]); if (!end) return;
    var t0 = null, rest = el.textContent.trim().slice(m[1].length);
    function step(t) { if (!t0) t0 = t; var k = Math.min(1, (t - t0) / 900), e = 1 - Math.pow(1 - k, 3);
      el.textContent = Math.round(end * e) + rest; if (k < 1) requestAnimationFrame(step); }
    requestAnimationFrame(step);
  });

  var scene = document.getElementById('scene'), world = document.getElementById('world');
  if (scene && world) {
    var panels = scene.querySelectorAll('.panel'), core = scene.querySelector('.core');
    var rx = -18, ry = -24, vx = 0, vy = 0.08, drag = null, tx = 0, ty = 0;
    // The rings turn in CSS 3D; the cards are placed by hand so they always face the viewer and never cut through each other.
    function place() {
      var R = Math.min(240, scene.clientWidth * 0.36), cx = Math.cos(rx * Math.PI / 180), sx = Math.sin(rx * Math.PI / 180);
      world.style.setProperty('--rx', rx.toFixed(2) + 'deg'); world.style.setProperty('--ry', (ry + ty).toFixed(2) + 'deg');
      Array.prototype.forEach.call(panels, function (el) {
        var a = (Number(el.getAttribute('data-a')) + ry + ty) * Math.PI / 180, x = Math.sin(a) * R, z0 = Math.cos(a) * R;
        var y = -z0 * sx * 1.8, z = z0 * cx;
        el.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,' + z.toFixed(1) + 'px)';
        el.style.zIndex = String(Math.round(z + 1000));
        el.style.opacity = (0.55 + 0.45 * (z / R + 1) / 2).toFixed(2);
      });
      if (core) core.style.zIndex = '1000';
    }
    place();
    if (still) return;
    scene.addEventListener('pointerdown', function (e) { drag = { x: e.clientX, y: e.clientY }; vy = 0; vx = 0; scene.setPointerCapture(e.pointerId); });
    scene.addEventListener('pointermove', function (e) {
      if (drag) { vy = (e.clientX - drag.x) * 0.35; vx = -(e.clientY - drag.y) * 0.2; drag = { x: e.clientX, y: e.clientY }; ry += vy; rx += vx; }
      else if (fine) { var r = scene.getBoundingClientRect(); tx = ((e.clientY - r.top) / r.height - 0.5) * -10; ty = ((e.clientX - r.left) / r.width - 0.5) * 14; }
    });
    function end() { drag = null; }
    scene.addEventListener('pointerup', end); scene.addEventListener('pointercancel', end);
    scene.addEventListener('pointerleave', function () { tx = ty = 0; });
    // Only animate while the scene is on screen and the tab is visible, to spare the battery.
    var onScreen = true;
    if ('IntersectionObserver' in window) new IntersectionObserver(function (l) { onScreen = l[0].isIntersecting; }).observe(scene);
    (function loop() {
      if (!onScreen || document.hidden) { requestAnimationFrame(loop); return; }
      if (!drag) { vy = vy * 0.95 + 0.12 * 0.05; ry += vy; rx += (-18 + tx - rx) * 0.04; }
      rx = Math.max(-40, Math.min(25, rx));
      place();
      requestAnimationFrame(loop);
    })();
  }
})();`;
