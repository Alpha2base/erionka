// Erionka live check-in: draws a circular, rotating QR code that changes every 10 seconds.
// The codes are computed here from the meeting secret, so the screen keeps working on a weak connection.
(function () {
  'use strict';
  var stage = document.getElementById('stage');
  if (!stage || typeof qrcode !== 'function') return;
  var D = stage.dataset;
  var WINDOW = 10000;
  var offset = Number(D.now) - Date.now(); // server clock minus this computer's clock
  var closes = Date.parse(D.closes);
  var canvas = document.getElementById('qr');
  var ctx = canvas.getContext('2d');
  var S = canvas.width, C = S / 2, R = S / 2 - 18;
  var timer = document.getElementById('timer');
  var TIMER_LEN = 2 * Math.PI * 268;
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var enc = new TextEncoder();
  var keyP = crypto.subtle.importKey('raw', enc.encode(D.secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  var now = function () { return Date.now() + offset; };

  function sig(w) {
    return keyP.then(function (k) { return crypto.subtle.sign('HMAC', k, enc.encode(D.mid + '.' + w)); })
      .then(function (b) { return Array.prototype.map.call(new Uint8Array(b), function (x) { return ('0' + x.toString(16)).slice(-2); }).join('').slice(0, 16); });
  }

  // A small seeded random, so the decorative dots stay still while the code changes.
  function rnd(i, j) { var h = (i * 374761393 + j * 668265263 + Number(D.mid) * 2654435761) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }

  var current = null; // { n, dark[][] }
  var anim = null;    // { from, start }

  function matrix(text) {
    var q = qrcode(0, 'M'); q.addData(text); q.make();
    var n = q.getModuleCount(), dark = [];
    for (var r = 0; r < n; r++) { dark.push([]); for (var c = 0; c < n; c++) dark[r].push(q.isDark(r, c)); }
    return { n: n, dark: dark };
  }

  function inFinder(n, r, c) { return (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7); }

  function roundRect(x, y, w, h, rad) {
    ctx.beginPath(); ctx.moveTo(x + rad, y); ctx.arcTo(x + w, y, x + w, y + h, rad); ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad); ctx.arcTo(x, y, x + w, y, rad); ctx.closePath();
  }

  function ease(t) { t = Math.max(0, Math.min(1, t)); return 1 - Math.pow(1 - t, 3) * (1 - 0.6 * Math.sin(t * Math.PI)); }

  function draw(t) {
    var M = current; if (!M) return;
    var n = M.n;
    var m = (R * 0.96) / (n / Math.SQRT2 + 3.2);      // module size: the square's corners stay inside the disk
    var half = (n * m) / 2, x0 = C - half, y0 = C - half;
    ctx.clearRect(0, 0, S, S);

    // Porcelain disk.
    var g = ctx.createRadialGradient(C - R * 0.3, C - R * 0.35, R * 0.1, C, C, R);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.75, '#f6f7ff'); g.addColorStop(1, '#e4e7fb');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(C, C, R, 0, Math.PI * 2); ctx.fill();

    var ink = ctx.createLinearGradient(x0, y0, x0 + n * m, y0 + n * m);
    ink.addColorStop(0, '#0b1030'); ink.addColorStop(0.55, '#1d1660'); ink.addColorStop(1, '#3a1458');

    // Decorative dots in the outer ring, outside a clear band around the code.
    ctx.fillStyle = '#dfe2f7';
    var span = Math.ceil(R / m) + 1, clear = half + 4 * m;   // a 4-module quiet zone, as the QR standard asks
    for (var i = -span; i <= span; i++) for (var j = -span; j <= span; j++) {
      var cx = C + i * m, cy = C + j * m;
      var dx = cx - C, dy = cy - C;
      if (Math.abs(dx) < clear && Math.abs(dy) < clear) continue;
      var d = Math.sqrt(dx * dx + dy * dy);
      if (d > R - m * 0.9) continue;
      if (rnd(i, j) < 0.38) { ctx.beginPath(); ctx.arc(cx, cy, m * 0.3, 0, Math.PI * 2); ctx.fill(); }
    }

    // Data dots; while changing, they pop in as a ripple from the centre.
    ctx.fillStyle = ink;
    var maxD = half * Math.SQRT2;
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) {
      if (!M.dark[r][c] || inFinder(n, r, c)) continue;
      var px = x0 + (c + 0.5) * m, py = y0 + (r + 0.5) * m;
      var k = 1;
      if (t !== undefined) {
        var dd = Math.sqrt((px - C) * (px - C) + (py - C) * (py - C)) / maxD;
        k = ease((t - dd * 0.45) / 0.55);
        if (k <= 0) continue;
      }
      var rr = m * 0.45 * k;
      ctx.beginPath(); ctx.arc(px, py, rr, 0, Math.PI * 2); ctx.fill();
      // Join to dark neighbours on the right and below: a smooth "liquid" look that also scans more reliably.
      if (k > 0.98) {
        if (c + 1 < n && M.dark[r][c + 1] && !inFinder(n, r, c + 1)) ctx.fillRect(px, py - rr, m, 2 * rr);
        if (r + 1 < n && M.dark[r + 1][c] && !inFinder(n, r + 1, c)) ctx.fillRect(px - rr, py, 2 * rr, m);
      }
    }

    // Finder patterns: soft rounded squares.
    [[0, 0], [0, n - 7], [n - 7, 0]].forEach(function (p) {
      var fx = x0 + p[1] * m, fy = y0 + p[0] * m;
      ctx.fillStyle = ink; roundRect(fx, fy, 7 * m, 7 * m, 2.2 * m); ctx.fill();
      ctx.fillStyle = '#ffffff'; roundRect(fx + m, fy + m, 5 * m, 5 * m, 1.5 * m); ctx.fill();
      ctx.fillStyle = ink; roundRect(fx + 2 * m, fy + 2 * m, 3 * m, 3 * m, 1.1 * m); ctx.fill();
    });
  }

  var lastW = -1, busy = false;
  function tick() {
    var t = now();
    var w = Math.floor(t / WINDOW);
    var frac = (t % WINDOW) / WINDOW;
    if (timer) timer.style.strokeDashoffset = String(TIMER_LEN * frac);
    var left = Math.max(0, closes - t);
    var leftEl = document.getElementById('left');
    if (leftEl) leftEl.textContent = left > 0 ? 'Closes in ' + Math.floor(left / 60000) + ':' + ('0' + Math.floor((left % 60000) / 1000)).slice(-2) : '';
    if (left <= 0) { closed(); return; }
    if (w !== lastW && !busy) {
      busy = true;
      sig(w).then(function (s) {
        current = matrix(D.origin + '/q/' + D.mid + '.' + w + '.' + s);
        lastW = w; busy = false;
        anim = reduce ? null : { start: performance.now() };
        if (!anim) draw();
      });
    }
    if (anim) {
      var p = (performance.now() - anim.start) / 650;
      if (p >= 1) { anim = null; draw(); } else draw(p);
    }
    requestAnimationFrame(tick);
  }

  // 3D tilt toward the pointer; a slow float when idle.
  var orb = document.getElementById('orb');
  var idle;
  document.addEventListener('pointermove', function (e) {
    if (reduce) return;
    var x = e.clientX / window.innerWidth - 0.5, y = e.clientY / window.innerHeight - 0.5;
    orb.classList.add('tracking');
    orb.style.setProperty('--rx', (-y * 16).toFixed(2) + 'deg');
    orb.style.setProperty('--ry', (x * 16).toFixed(2) + 'deg');
    clearTimeout(idle);
    idle = setTimeout(function () { orb.classList.remove('tracking'); }, 2500);
  });

  // Live attendance and phones waiting for approval.
  var presentEl = document.getElementById('present'), recentEl = document.getElementById('recent'), pendingEl = document.getElementById('pending');
  var shown = 0, seen = {};
  function countTo(target) {
    var from = shown; shown = target; var t0 = performance.now();
    (function step() { var p = Math.min(1, (performance.now() - t0) / 600); presentEl.textContent = Math.round(from + (target - from) * p); if (p < 1) requestAnimationFrame(step); })();
    presentEl.parentNode.classList.remove('bump'); void presentEl.offsetWidth; presentEl.parentNode.classList.add('bump');
  }
  function li(text, cls) { var e = document.createElement('li'); e.textContent = text; if (cls) e.className = cls; return e; }
  function poll() {
    fetch(D.status, { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (s) {
      if (s.present !== shown) countTo(s.present);
      recentEl.textContent = '';
      s.recent.forEach(function (p, i) {
        var e = document.createElement('li');
        var b = document.createElement('b'); b.textContent = p.i; e.appendChild(b); e.appendChild(document.createTextNode(' ' + p.name));
        var key = p.name + i; if (!seen[p.i + p.name]) { e.className = 'fresh'; seen[p.i + p.name] = 1; }
        recentEl.appendChild(e);
      });
      pendingEl.textContent = '';
      if (!s.pending.length) pendingEl.appendChild(li('None', 'muted'));
      s.pending.forEach(function (p) {
        var e = li(p.name + ' · ' + p.matric);
        ['approve', 'refuse'].forEach(function (d) {
          var b = document.createElement('button'); b.textContent = d === 'approve' ? 'Approve' : 'Refuse'; b.className = d;
          b.addEventListener('click', function () {
            b.disabled = true;
            fetch(D.devices, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/x-www-form-urlencoded' },
              body: new URLSearchParams({ person: p.person, device: p.device, decision: d }) }).then(poll);
          });
          e.appendChild(b);
        });
        pendingEl.appendChild(e);
      });
      if (!s.open) closed();
    }).catch(function () { /* keep showing the code; try again next time */ });
  }

  var isClosed = false;
  function closed() {
    if (isClosed) return; isClosed = true;
    stage.classList.add('closed');
    ctx.clearRect(0, 0, S, S);
    var h = document.querySelector('.hint'); if (h) h.textContent = 'Check-in is closed.';
    poll();
  }
  document.getElementById('closeNow').addEventListener('click', function () {
    if (!confirm('Close check-in now?')) return;
    fetch(D.close, { method: 'POST', credentials: 'same-origin' }).then(closed);
  });

  requestAnimationFrame(tick);
  poll();
  setInterval(function () { if (!isClosed) poll(); }, 3000);
})();
