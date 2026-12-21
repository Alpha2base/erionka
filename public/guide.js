// Erionka handbook (/guide): the 3D chapter carousel, contents with scroll-spy and search,
// "only my chapters", chapters marked as read (kept on this device), glossary cards that turn, reading progress.
(function () {
  'use strict';
  var root = document.querySelector('.hb');
  if (!root) return;
  document.documentElement.classList.add('js');
  var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var role = root.getAttribute('data-role') || 'student';
  function $$(sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); }
  var chapters = $$('.chapter');
  var tocLinks = $$('.toc a[data-toc]');

  // ---------- 3D carousel
  var wheel = document.getElementById('wheel'), cards = $$('.wcard', wheel);
  if (wheel && cards.length) {
    wheel.classList.add('live');
    var n = cards.length, pos = 0, target = 0, drag = null, moved = 0, idle = 0;
    // Start on the first chapter for this role.
    for (var s = 0; s < n; s++) if ((' ' + cards[s].getAttribute('data-roles') + ' ').indexOf(' ' + role + ' ') >= 0) { pos = target = s; break; }
    var nav = document.createElement('div'); nav.className = 'wheel-nav';
    nav.innerHTML = '<button type="button" class="quiet" aria-label="Previous chapter">&larr;</button><button type="button" class="quiet" aria-label="Next chapter">&rarr;</button>';
    wheel.appendChild(nav);
    nav.children[0].addEventListener('click', function () { target = Math.round(target) - 1; idle = 0; });
    nav.children[1].addEventListener('click', function () { target = Math.round(target) + 1; idle = 0; });
    function wrap(d) { d = ((d % n) + n) % n; return d > n / 2 ? d - n : d; }
    function place() {
      var w = wheel.clientWidth, step = Math.min(150, w * 0.24);
      cards.forEach(function (c, i) {
        var d = wrap(i - pos), a = Math.abs(d);
        var x = d * step * (a < 1 ? 1 : 0.85 + 0.15 / a), z = -a * 150, ry = Math.max(-58, Math.min(58, -d * 42));
        c.style.transform = 'translate3d(' + x.toFixed(1) + 'px,0,' + z.toFixed(1) + 'px) rotateY(' + ry.toFixed(1) + 'deg)';
        c.style.opacity = a > 3.2 ? '0' : String(Math.max(0.15, 1 - a * 0.22).toFixed(2));
        c.style.zIndex = String(1000 - Math.round(a * 10));
        c.style.pointerEvents = a > 3.2 ? 'none' : '';
        c.classList.toggle('front', a < 0.5);
        c.tabIndex = a < 0.5 ? 0 : -1;
      });
    }
    place();
    wheel.addEventListener('pointerdown', function (e) {
      if (e.target.closest('.wheel-nav')) return;
      drag = { x: e.clientX, p: pos }; moved = 0; idle = 0;
    });
    window.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var dx = e.clientX - drag.x; moved = Math.max(moved, Math.abs(dx));
      pos = target = drag.p - dx / Math.min(150, wheel.clientWidth * 0.24);
      place();
    });
    window.addEventListener('pointerup', function () { if (drag) { target = Math.round(pos); drag = null; } });
    // A tap on a side card brings it to the front; a tap on the front card opens its chapter.
    cards.forEach(function (c, i) {
      c.addEventListener('click', function (e) {
        if (moved > 6) { e.preventDefault(); return; }
        if (Math.abs(wrap(i - pos)) > 0.5) { e.preventDefault(); target = pos + wrap(i - pos); idle = 0; }
      });
    });
    wheel.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') { target = Math.round(target) + 1; e.preventDefault(); }
      else if (e.key === 'ArrowLeft') { target = Math.round(target) - 1; e.preventDefault(); }
      else if (e.key === 'Enter') { var f = cards[((Math.round(pos) % n) + n) % n]; if (f) location.hash = f.getAttribute('href'); }
      idle = 0;
    });
    var visible = true;
    if ('IntersectionObserver' in window) new IntersectionObserver(function (l) { visible = l[0].isIntersecting; }).observe(wheel);
    (function loop() {
      if (visible && !document.hidden && !drag) {
        idle++;
        if (!still && idle > 260) { target = Math.round(target) + 1; idle = 0; } // turn by itself every ~4 s when left alone
        var d = target - pos;
        if (Math.abs(d) > 0.001) { pos += d * (still ? 1 : 0.12); place(); }
      }
      requestAnimationFrame(loop);
    })();
    wheel.addEventListener('pointerenter', function () { idle = -100000; });
    wheel.addEventListener('pointerleave', function () { idle = 0; });
  }

  // ---------- chapters rise into view
  var seen = 'IntersectionObserver' in window ? new IntersectionObserver(function (list) {
    list.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('in'); seen.unobserve(en.target); } });
  }, { threshold: 0.06 }) : null;
  $$('.reveal3d').forEach(function (el) { if (seen && !still) seen.observe(el); else el.classList.add('in'); });

  // ---------- scroll-spy, reading progress, back-to-top
  var bar = document.querySelector('.hb-progress'), top = document.querySelector('.to-top');
  function onScroll() {
    var h = document.documentElement, p = h.scrollTop / Math.max(1, h.scrollHeight - h.clientHeight);
    if (bar) bar.style.setProperty('--p', (p * 100).toFixed(1) + '%');
    if (top) top.classList.toggle('show', h.scrollTop > 700);
    var current = null;
    for (var i = 0; i < chapters.length; i++) {
      if (chapters[i].classList.contains('hide')) continue;
      if (chapters[i].getBoundingClientRect().top < 140) current = chapters[i].id; else break;
    }
    tocLinks.forEach(function (a) { a.classList.toggle('on', a.getAttribute('data-toc') === current); });
  }
  window.addEventListener('scroll', onScroll, { passive: true }); onScroll();

  // ---------- chapters marked as read (this device only)
  var KEY = 'erionka-guide-read';
  function load() { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } }
  function showRead() {
    var r = load(), count = 0;
    tocLinks.forEach(function (a) { var on = !!r[a.getAttribute('data-toc')]; a.parentNode.classList.toggle('read', on); if (on) count++; });
    $$('.done-btn').forEach(function (b) { var on = !!r[b.getAttribute('data-done')]; b.classList.toggle('on', on); b.textContent = on ? '✓ Read' : 'Mark as read'; });
    var nEl = document.getElementById('read-n'), bEl = document.getElementById('read-bar');
    if (nEl) nEl.textContent = count;
    if (bEl) bEl.style.width = (count / Math.max(1, tocLinks.length) * 100).toFixed(0) + '%';
  }
  $$('.done-btn').forEach(function (b) {
    b.addEventListener('click', function () {
      var r = load(), id = b.getAttribute('data-done');
      if (r[id]) delete r[id]; else r[id] = 1;
      try { localStorage.setItem(KEY, JSON.stringify(r)); } catch (e) {}
      showRead();
    });
  });
  showRead();

  // ---------- search and "only my chapters"
  var search = document.getElementById('toc-search'), mine = document.getElementById('only-mine'), none = document.querySelector('.no-hits');
  function forMe(el) { return (' ' + el.getAttribute('data-roles') + ' ').indexOf(' ' + role + ' ') >= 0; }
  function filter() {
    var q = (search && search.value || '').trim().toLowerCase(), only = mine && mine.checked, shown = 0;
    chapters.forEach(function (c) {
      var ok = (!only || forMe(c)) && (!q || c.textContent.toLowerCase().indexOf(q) >= 0);
      c.classList.toggle('hide', !ok); if (ok) { shown++; c.classList.add('in'); }
      c.classList.toggle('not-mine', !only && !forMe(c) && !q);
    });
    tocLinks.forEach(function (a) {
      var c = document.getElementById(a.getAttribute('data-toc'));
      a.parentNode.classList.toggle('hide', !!c && c.classList.contains('hide'));
    });
    cards.forEach(function (c) { c.classList.toggle('dim', !forMe(c)); });
    if (none) none.hidden = shown > 0;
    onScroll();
  }
  if (search) search.addEventListener('input', filter);
  if (mine) mine.addEventListener('change', filter);
  filter();

  // ---------- glossary cards turn over
  $$('.flip').forEach(function (b) { b.addEventListener('click', function () { b.classList.toggle('on'); }); });

  // ---------- opening a chapter from a link: make sure it is visible and briefly lit
  function lightHash() {
    var id = decodeURIComponent(location.hash.slice(1)), el = id && document.getElementById(id);
    if (!el || !el.classList.contains('chapter')) return;
    if (el.classList.contains('hide')) { if (search) search.value = ''; if (mine) mine.checked = false; filter(); }
    el.classList.add('in');
    if (!still && el.animate) el.animate([{ boxShadow: '0 0 0 4px var(--accent)' }, { boxShadow: '0 0 0 0 transparent' }], { duration: 1600, easing: 'ease-out' });
  }
  window.addEventListener('hashchange', lightHash); lightHash();
})();
