// Check-in on the phone: securing it once (passkey), unlocking to sign a check-in, and keeping check-ins that
// cannot be sent yet. The unlock itself is done by the phone: this page only ever sees a signature.
(function () {
  var W = window.SimpleWebAuthnBrowser, Q = window.erionkaQueue, PK = 'erionka-passkey';
  var $ = function (id) { return document.getElementById(id); };
  function say(msg) { var n = $('pk-note') || $('queue-note'); if (n) n.textContent = msg; }

  // Which passkey belongs to the student. Signed-in pages say so; it is kept for use with no connection.
  var tag = $('pk'), pk = null;
  if (tag) { if (tag.dataset.pk) localStorage.setItem(PK, tag.dataset.pk); else localStorage.removeItem(PK); }
  try { pk = JSON.parse(localStorage.getItem(PK) || 'null'); } catch (e) { pk = null; }
  var canSign = Boolean(W && W.browserSupportsWebAuthn() && window.crypto && crypto.subtle);

  // Unlocks the phone and signs exactly this check-in. src/passkey.js (challengeFor) builds the same text.
  function sign(kind, value, at) {
    var nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), function (b) { return b.toString(16).padStart(2, '0'); }).join('');
    var text = 'erionka-checkin-v1\n' + JSON.stringify([kind, value, pk.person, at, nonce]);
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (h) {
      return W.startAuthentication({ optionsJSON: { challenge: W.bufferToBase64URLString(h), rpId: pk.rpId, allowCredentials: [{ id: pk.id, type: 'public-key', transports: pk.transports }], userVerification: 'required', timeout: 60000 } });
    }).then(function (response) { return { person: pk.person, kind: kind, value: value, at: at, nonce: nonce, response: response }; });
  }
  var LOCKED = 'Your phone was not unlocked, so you are not checked in yet. Try again.';
  var SAVED = 'No connection: check-in saved on this phone. It will be sent automatically when you are back online today.';

  var UNSIGNED = 'No connection. Your phone keeps trying, but this counts only if it arrives before check-in closes. If it does not, ask your lecturer to mark you by hand.';

  // ---- Typed code
  var f = $('checkin-form');
  if (f && Q) {
    var skip = $('no-unlock');
    if (pk && canSign && skip) skip.hidden = false;
    var deliver = function (item) {
      Q.note('Sending…');
      return Q.send(item).then(function (res) {
        if (res.body.ok) f.reset();
        Q.note(res.body.ok ? (res.body.already ? 'Already checked in to ' : 'You are checked in to ') + res.body.course + '.' : res.body.error);
      }, function () { Q.add(item); f.reset(); Q.note(item.response ? SAVED : UNSIGNED); });
    };
    var submit = function (unlock) {
      var code = f.elements.code.value.trim().toUpperCase(), at = new Date().toISOString();
      if (!/^[A-Z0-9]{6}$/.test(code)) { Q.note('Enter the 6-character code shown in class.'); return; }
      if (unlock) sign('code', code, at).then(deliver, function () { Q.note(LOCKED); });
      else deliver({ person: pk ? pk.person : undefined, kind: 'code', value: code, at: at });
    };
    f.addEventListener('submit', function (e) { e.preventDefault(); submit(Boolean(pk && canSign)); });
    if (skip) skip.addEventListener('click', function () { submit(false); });
  }

  // ---- QR scanned with a connection: unlock, then the server checks it
  var u = $('qr-unlock');
  if (u) u.addEventListener('click', function () {
    if (!pk || !canSign) { say('This browser cannot unlock your phone here. Open the link in Chrome or Safari.'); return; }
    u.disabled = true;
    sign('qr', u.dataset.token, u.dataset.at).then(function (item) {
      say('Checking…');
      return fetch('/q/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(item) })
        .then(function (r) { if (r.status >= 500) throw new Error('server'); return r.json(); })
        .then(function (b) { if (b.ok) location.replace('/q/done'); else { say(b.error); u.disabled = false; } }, function () { Q.add(item); say(SAVED); });
    }, function () { say(LOCKED); u.disabled = false; });
  });

  // ---- QR scanned with no connection (the service worker showed /checkin/offline at the scanned address)
  var t = /^\/q\/(\d+\.\d+\.[a-f0-9]{16})$/.exec(location.pathname), box = $('offline-qr'), retry = $('retry');
  if (retry) retry.href = location.pathname === '/checkin/offline' ? '/checkin' : location.pathname;
  if (box && t) {
    var at = new Date().toISOString(), b = $('offline-unlock');
    box.hidden = false;
    if (!pk || !canSign) { b.hidden = true; say('This phone is not secured yet, so it cannot save a scan. Try again when you have a connection, or see your lecturer.'); }
    b.addEventListener('click', function () {
      b.disabled = true;
      sign('qr', t[1], at).then(function (item) { Q.add(item); say(SAVED); b.hidden = true; Q.flush(); }, function () { say(LOCKED); b.disabled = false; });
    });
  }

  // ---- Securing the phone, once
  var en = $('enrol');
  if (en) {
    var help = function (msg) { $('pk-help').hidden = false; say(msg); en.disabled = false; };
    en.addEventListener('click', function () {
      en.disabled = true;
      if (!canSign) { help('This browser cannot secure your phone. Open this page in Chrome (Android) or Safari (iPhone).'); return; }
      W.platformAuthenticatorIsAvailable().then(function (ok) {
        if (!ok) { help('Your phone has no screen lock yet.'); return; }
        var post = function (path, body) { return fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(body || {}) }).then(function (r) { return r.json(); }); };
        return post('/me/passkey/options').then(function (o) {
          if (!o.ok) { say(o.error); en.disabled = false; return; }
          return W.startRegistration({ optionsJSON: o.options }).then(function (r) { return post('/me/passkey/register', r); }).then(function (r) {
            if (r.ok) location.href = en.dataset.next; else { say(r.error); en.disabled = false; }
          }, function (e) {
            if (e && e.code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED') { say('This phone is already secured.'); en.disabled = false; } else help('Your phone was not unlocked, or it has no screen lock. Try again.');
          });
        });
      }).catch(function () { say('No connection. Try again when you are online.'); en.disabled = false; });
    });
  }
})();
