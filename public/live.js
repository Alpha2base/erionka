// Erionka live check-in: draws a circular, rotating QR code that changes every 10 seconds,
// (or one that stays the same, if the lecturer chose that), set inside a moving fingerprint: ridges flow round the code but never cross its quiet zone, so it still scans.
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

  // A small seeded random, so the fingerprint's ridge breaks stay put while the code changes.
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

  function roundRect(x, y, w, h, rad, keep) {
    if (!keep) ctx.beginPath();
    ctx.moveTo(x + rad, y); ctx.arcTo(x + w, y, x + w, y + h, rad); ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad); ctx.arcTo(x, y, x + w, y, rad); ctx.closePath();
  }

  function ease(t) { t = Math.max(0, Math.min(1, t)); return 1 - Math.pow(1 - t, 3) * (1 - 0.6 * Math.sin(t * Math.PI)); }

  // Fingerprint ridges: a whorl of wavy loops with small breaks, drifting outward. Behind the code they are
  // drawn very pale (a scanner reads them as white); outside the code and its 4-module quiet zone they are stronger.
  function ridges(m, clear, time) {
    var ox = C + R * 0.06, oy = C - R * 0.05;           // the whorl's core sits a little off centre, like a real print
    var gap = m * 1.15, steps = 120, seed = Number(D.mid) || 1;
    var flow = (time * 0.3) % 1;                        // ridges drift outward one gap at a time
    var path = new Path2D();
    var count = Math.ceil((R * 1.3) / gap);
    for (var k = 0; k <= count; k++) {
      var base = (k + flow) * gap;
      if (base < m * 0.8) continue;
      var pen = false;
      for (var i = 0; i <= steps; i++) {
        var a = (i / steps) * Math.PI * 2;
        if (rnd(k * 7 + seed, Math.floor(i / 8)) < 0.07) { pen = false; continue; }   // ridge breaks (minutiae)
        var wob = Math.sin(a * 3 + k * 0.35 + time * 0.6) * m * 0.7 + Math.sin(a * 5 - k * 0.2 - time * 0.4) * m * 0.35;
        var rr = base * (1 + 0.16 * Math.cos(2 * a - 0.6)) + wob * Math.min(1, base / (m * 6));
        var x = ox + Math.cos(a) * rr, y = oy + Math.sin(a) * rr * 1.08;
        if (pen) path.lineTo(x, y); else { path.moveTo(x, y); pen = true; }
      }
    }
    ctx.save();
    ctx.lineCap = 'round';
    // Pale, everywhere on the disk.
    ctx.beginPath(); ctx.arc(C, C, R - m * 0.4, 0, Math.PI * 2); ctx.clip();
    ctx.lineWidth = m * 0.38; ctx.strokeStyle = 'rgba(150,140,255,.12)'; ctx.stroke(path);
    // Stronger, only outside the quiet zone.
    ctx.beginPath(); ctx.rect(0, 0, S, S); roundRect(C - clear, C - clear, 2 * clear, 2 * clear, 3 * m, true); ctx.clip('evenodd');
    var grad = ctx.createLinearGradient(C - R, C - R, C + R, C + R);
    grad.addColorStop(0, '#d8dbfa'); grad.addColorStop(0.5, '#e0d8fb'); grad.addColorStop(1, '#f5dcef');
    ctx.lineWidth = m * 0.42; ctx.strokeStyle = grad; ctx.stroke(path);
    ctx.restore();
  }

  // The code itself is drawn once per change into its own layer, so the moving fingerprint costs little per frame.
  var layer = document.createElement('canvas'); layer.width = S; layer.height = S;
  var layerFor = null;

  function geometry(M) {
    var n = M.n, m = (R * 0.96) / (n / Math.SQRT2 + 3.2);   // module size: the square's corners stay inside the disk
    var half = (n * m) / 2;
    return { n: n, m: m, half: half, x0: C - half, y0: C - half };
  }

  function drawCode(target, M, t) {
    var saved = ctx; ctx = target;
    var G = geometry(M), n = G.n, m = G.m, half = G.half, x0 = G.x0, y0 = G.y0;
    var ink = ctx.createLinearGradient(x0, y0, x0 + n * m, y0 + n * m);
    ink.addColorStop(0, '#0b1030'); ink.addColorStop(0.55, '#1d1660'); ink.addColorStop(1, '#3a1458');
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
    ctx = saved;
  }

  function draw(t) {
    var M = current; if (!M) return;
    var G = geometry(M);
    ctx.clearRect(0, 0, S, S);
    // Porcelain disk.
    var g = ctx.createRadialGradient(C - R * 0.3, C - R * 0.35, R * 0.1, C, C, R);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.75, '#f6f7ff'); g.addColorStop(1, '#e4e7fb');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(C, C, R, 0, Math.PI * 2); ctx.fill();
    ridges(G.m, G.half + 4 * G.m, reduce ? 0 : performance.now() / 1000);
    if (t !== undefined) { drawCode(ctx, M, t); return; }
    if (layerFor !== M) { layer.getContext('2d').clearRect(0, 0, S, S); drawCode(layer.getContext('2d'), M); layerFor = M; }
    ctx.drawImage(layer, 0, 0);
  }

  var lastW = -1, busy = false;
  function tick() {
    var t = now();
    var w = D.fixed ? 0 : Math.floor(t / WINDOW);
    var frac = (t % WINDOW) / WINDOW;
    if (timer) timer.style.strokeDashoffset = D.fixed ? '0' : String(TIMER_LEN * frac);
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
    } else if (!reduce && current) {
      draw();   // keep the fingerprint moving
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
