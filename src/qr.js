// Rotating QR check-in.
//
// The lecturer's screen shows a circular QR code that changes every 10 seconds. Each code is
//   /q/<meeting id>.<window>.<signature>   where window = floor(time / 10 s)
// and signature = HMAC-SHA256(meeting secret, "<meeting id>.<window>"), cut to 16 hex characters.
// The projector page computes the codes itself (it is given the secret), so the screen needs no
// network after it loads. A photo of the code sent to a friend stops working within 30 seconds.
//
// A lecturer may choose a fixed code instead (meetings.qr_static): window 0, valid until check-in closes.
//
// Phones: the first phone a student checks in with is remembered (a random id in a long-lived
// cookie; the database keeps only its hash). Later scans from that phone sign the student in
// automatically. A different phone is held as "pending" until the lecturer approves it ("see the
// lecturer"). One phone cannot check in two students for the same class.
//
// Passkeys (passkey.js): a student who secured their phone unlocks it and the check-in is signed. Scanned with
// no connection, the signed check-in waits on the phone and arrives later at /api/checkin (scanLater).

import { consentStmt, hasConsent } from './consent.js';
import { html, raw, nowIso, randomId, shortCode, form, json, redirect, HttpError, parseLevel, levelInput } from './util.js';
import { page } from './layout.js';
import { tzOf, tzShort, localTime } from './tz.js';
import { notifyMany } from './notify.js';
import {
  hmacHex, signValue, readValue, getCookie, deviceOf, newDevice, deviceCookie, googleConfigured,
} from './auth.js';
import { spotBlock } from './spot.js';
import { studentCount, audit } from './data.js';
import { PERSONAS } from './demo.js';
import { phoneState, verifySigned, nonceState, nonceStmt, activateDevice, passkeyForPage, passkeyScripts, deviceLabel } from './passkey.js';

export const WINDOW_MS = 10_000;
const PENDING = 'erionka_pending';
const PENDING_MS = 10 * 60e3;
const OFFLINE_MS = 60e3;

export const windowOf = (ms) => Math.floor(ms / WINDOW_MS);
export const qrSig = async (secret, mid, w) => (await hmacHex(secret, `${mid}.${w}`)).slice(0, 16);

// Accepts the current window, the two before it (time to scan and load) and one ahead (clock drift).
export async function checkToken(env, token, now = Date.now()) {
  const t = /^(\d{1,12})\.(\d{1,15})\.([a-f0-9]{16})$/.exec(String(token || ''));
  if (!t) return { error: 'This is not a check-in code.' };
  const mid = Number(t[1]), w = Number(t[2]);
  const cur = windowOf(now);
  const expired = { error: 'This code has expired. Scan the code on the screen again.' };
  if (w !== 0 && (w < cur - 2 || w > cur + 1)) return expired;
  const m = await env.DB.prepare("SELECT m.*, c.code AS course_code, c.title AS course_title, a.slug, a.name AS account_name, a.student_cap, a.passkey_mode FROM meetings m JOIN courses c ON c.id = m.course_id JOIN accounts a ON a.id = m.account_id WHERE m.id = ? AND m.mode = 'qr'").bind(mid).first();
  if (!m || !m.secret) return { error: 'This check-in was not found.' };
  if ((w === 0) !== Boolean(m.qr_static)) return expired;
  if ((await qrSig(m.secret, mid, w)) !== t[3]) return { error: 'This code is not valid. Scan the code on the screen again.' };
  const iso = new Date(now).toISOString();
  if (iso < m.opens_at || iso >= m.closes_at) return { error: `Check-in for ${m.course_code} is closed.` };
  return { meeting: m, w };
}

const pendingCookie = (request, value, maxAge = PENDING_MS / 1000) =>
  `${PENDING}=${value}; Path=/q; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${new URL(request.url).protocol === 'https:' ? '; Secure' : ''}`;

// ---------------------------------------------------------------- core: one check-in with a phone

// Decides whether this phone may check this student in, then records it. Returns
// { ok, already, course } or { ok:false, reason: 'new_phone'|'shared_phone'|'not_student'|'closed', error }.
// `signed` is what verifySigned returned: a valid phone unlock stands in for the lecturer approving a new phone.
export async function checkinWithDevice(env, person, meeting, device, atIso, now = new Date(), signed = null) {
  const at = atIso || now.toISOString();
  if (at < meeting.opens_at || at >= meeting.closes_at) return { ok: false, reason: 'closed', error: `Check-in for ${meeting.course_code} is closed.` };
  const student = await env.DB.prepare("SELECT 1 FROM roles WHERE account_id = ? AND person_id = ? AND role = 'student'").bind(meeting.account_id, person.id).first();
  if (!student) return { ok: false, reason: 'not_student' };

  const block = await spotBlock(env, meeting.id, person.id);
  if (block) return { ok: false, reason: 'spot', error: block };

  const [mine, other, sameRoom] = await env.DB.batch([
    env.DB.prepare('SELECT id, status FROM devices WHERE person_id = ?').bind(person.id),
    env.DB.prepare("SELECT 1 FROM devices WHERE id = ? AND person_id <> ? AND status = 'active' LIMIT 1").bind(device.hash, person.id),
    env.DB.prepare('SELECT 1 FROM checkins WHERE meeting_id = ? AND device = ? AND person_id <> ? LIMIT 1').bind(meeting.id, device.hash, person.id),
  ]);
  if (other.results.length || sameRoom.results.length) {
    return { ok: false, reason: 'shared_phone', error: 'This phone is already used by another student. Each student checks in on their own phone. See your lecturer.' };
  }
  if (signed) {
    const used = await nonceState(env, signed.nonce, person.id, meeting.id);
    if (used === 'done') return { ok: true, already: true, course: meeting.course_code };
    if (used === 'used') return { ok: false, reason: 'replay', error: 'This check-in was already used. Scan the code on the screen again.' };
    await env.DB.batch(activateDevice(env, person.id, device, device.label, nowIso()));
  }
  const rows = signed ? [] : mine.results;
  const thisOne = rows.find((r) => r.id === device.hash);
  const hasActive = rows.some((r) => r.status === 'active');
  if (signed) { /* remembered above */ } else if (!hasActive) {
    // First phone (or the old one was removed): remember it.
    await env.DB.prepare("INSERT INTO devices (id, person_id, status, label, created_at) VALUES (?, ?, 'active', ?, ?) ON CONFLICT (id, person_id) DO UPDATE SET status = 'active'")
      .bind(device.hash, person.id, device.label || null, nowIso()).run();
  } else if (!thisOne || thisOne.status !== 'active') {
    if (!thisOne) {
      await env.DB.prepare("INSERT INTO devices (id, person_id, status, label, created_at) VALUES (?, ?, 'pending', ?, ?)").bind(device.hash, person.id, device.label || null, nowIso()).run();
    } else if (thisOne.status === 'revoked') {
      return { ok: false, reason: 'new_phone', error: 'Your lecturer did not approve this phone. Use your usual phone or see your lecturer.' };
    }
    return { ok: false, reason: 'new_phone', error: 'This is a new phone for your account. See your lecturer: they approve it on their screen, then scan again.' };
  }

  // Registered for the course? A student who scans in class is still added to it, marked 'new' so the
  // course's lecturers see them on their dashboard and confirm, keep pending, or remove them.
  const joined = await env.DB.prepare("INSERT OR IGNORE INTO registrations (course_id, person_id, account_id, review, joined_at) VALUES (?, ?, ?, 'new', ?)").bind(meeting.course_id, person.id, meeting.account_id, now.toISOString()).run();
  if (joined.meta.changes) await tellTeachers(env, meeting, `${person.name} joined ${meeting.course_code} by scanning in class. Confirm them as a student, keep them pending, or remove them.`, 'joiner');
  const results = await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO checkins (meeting_id, person_id, account_id, at, received_at, offline, device, method, passkey_id) VALUES (?, ?, ?, ?, ?, ?, ?, 'scan', ?)")
      .bind(meeting.id, person.id, meeting.account_id, at, now.toISOString(), now - new Date(at) > OFFLINE_MS && signed?.later ? 1 : 0, device.hash, signed?.passkey.id ?? null),
    ...(signed ? [nonceStmt(env, signed.nonce, person.id, meeting.id, now.toISOString())] : []),
  ]);
  const r = results[0];
  return { ok: true, already: r.meta.changes === 0, course: meeting.course_code };
}

// A QR code scanned with no connection, signed on the phone and sent later. The code must have been on the screen
// at the time the phone says it was scanned, and it must arrive within a day of the class.
export async function scanLater(ctx, item, device, now = new Date()) {
  const { env, person } = ctx;
  const at = new Date(item.at);
  if (Number.isNaN(at.getTime())) return { ok: false, error: 'This check-in is not complete. Scan the code again.' };
  if (at > new Date(now.getTime() + 2 * 60e3)) return { ok: false, error: 'Your phone clock is ahead. Check the time and try again.' };
  const t = await checkToken(env, item.value, at.getTime());
  if (t.error) return { ok: false, error: t.error };
  if (now - new Date(t.meeting.closes_at) > 864e5) return { ok: false, error: 'This check-in arrived more than a day late.' };
  const v = await verifySigned(ctx, { ...item, person: person.id }, t.meeting.account_id);
  if (v.error) return { ok: false, error: v.error };
  const r = await checkinWithDevice(env, person, t.meeting, device, at.toISOString(), now, { ...v, later: true });
  return r.reason === 'not_student' ? { ok: false, error: `Join ${t.meeting.account_name} first: scan once in class with a connection.` } : r;
}

// Tells a course's module leader and lecturers (in their inbox).
export async function tellTeachers(env, meeting, body, kind) {
  const { results } = await env.DB.prepare(`SELECT lecturer_id AS id FROM courses WHERE id = ? AND account_id = ? AND lecturer_id IS NOT NULL
    UNION SELECT person_id FROM course_staff WHERE course_id = ? AND account_id = ? AND role = 'lecturer'`).bind(meeting.course_id, meeting.account_id, meeting.course_id, meeting.account_id).all();
  const slug = meeting.slug || (await env.DB.prepare('SELECT slug FROM accounts WHERE id = ?').bind(meeting.account_id).first())?.slug;
  await notifyMany(env, meeting.account_id, results.map((r) => r.id), kind, body, `/a/${slug}/joiners`);
}

// ---------------------------------------------------------------- lecturer side

export async function openQr(ctx, course, minutes = 15, codeOk = false, fixed = false) {
  const { env, account, person } = ctx;
  const now = new Date();
  const closes = new Date(now.getTime() + minutes * 60e3);
  // A short code is always made, but it works only when the lecturer allows typed codes (code_ok).
  let code = shortCode();
  for (let i = 0; i < 5 && (await env.DB.prepare('SELECT 1 FROM meetings WHERE code = ? AND closes_at > ?').bind(code, now.toISOString()).first()); i++) code = shortCode();
  const r = await env.DB.prepare("INSERT INTO meetings (account_id, course_id, code, opens_at, closes_at, created_by, created_at, mode, secret, code_ok, qr_static) VALUES (?, ?, ?, ?, ?, ?, ?, 'qr', ?, ?, ?)")
    .bind(account.id, course.id, code, now.toISOString(), closes.toISOString(), person.id, now.toISOString(), randomId(32), codeOk ? 1 : 0, fixed ? 1 : 0).run();
  return redirect(`/a/${account.slug}/meetings/${r.meta.last_row_id}/live`, 303);
}

async function staffMeeting(ctx, mid) {
  const { env, account, access, person } = ctx;
  const m = await env.DB.prepare('SELECT m.*, c.code AS course_code, c.title AS course_title, c.lecturer_id FROM meetings m JOIN courses c ON c.id = m.course_id WHERE m.id = ? AND m.account_id = ?').bind(mid, account.id).first();
  if (!m) throw new HttpError(404, 'Check-in not found.');
  if (!(access.manage || m.lecturer_id === person.id || m.created_by === person.id)) throw new HttpError(403, 'Only the course lecturer can see this.');
  return m;
}

// The projector page. Everything moving on it is drawn by /live.js from the data attributes.
export async function livePage(ctx, mid) {
  const { request, account } = ctx;
  const m = await staffMeeting(ctx, mid);
  const origin = new URL(request.url).origin;
  const body = html`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${m.course_code} check-in</title><link rel="icon" href="/icon.svg"><link rel="stylesheet" href="/live.css"></head>
<body class="live">
<div class="stars" aria-hidden="true"></div>
<main id="stage" data-mid="${m.id}" data-secret="${m.secret}" data-origin="${origin}" data-now="${Date.now()}" data-opens="${m.opens_at}" data-closes="${m.closes_at}"
  data-status="/a/${account.slug}/meetings/${m.id}/status" data-devices="/a/${account.slug}/devices" data-close="/a/${account.slug}/meetings/${m.id}/close" data-code="${m.code_ok ? m.code : ''}" data-fixed="${m.qr_static ? '1' : ''}">
  <header class="top"><div><span class="pill">Live check-in</span><h1>${m.course_code}</h1><p>${m.course_title}</p></div>
    <div class="count"><span id="present">0</span><small>present</small></div></header>
  <section class="orb-wrap">
    <div class="orb" id="orb">
      <svg class="rings" viewBox="0 0 600 600" aria-hidden="true">
        <defs><linearGradient id="g1" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#7cf3ff"/><stop offset=".5" stop-color="#8b7bff"/><stop offset="1" stop-color="#ff7ad9"/></linearGradient></defs>
        <circle class="ring r1" cx="300" cy="300" r="292" />
        <circle class="ring r2" cx="300" cy="300" r="280" />
        <circle class="timer-bg" cx="300" cy="300" r="268" />
        <circle class="timer" id="timer" cx="300" cy="300" r="268" />
      </svg>
      <canvas id="qr" width="1040" height="1040" role="img" aria-label="Check-in QR code.${m.qr_static ? '' : ' It changes every 10 seconds.'}"></canvas>
    </div>
    <p class="hint">Scan with your phone camera. ${m.qr_static ? '' : html`The code changes every <strong>10 s</strong>. `}<span id="left"></span></p>
  </section>
  <aside class="side">
    <h2>Just arrived</h2><ul id="recent" class="recent"></ul>
    <h2>Phones to approve</h2><ul id="pending" class="pending"><li class="muted">None</li></ul>
    ${m.code_ok ? html`<p class="fallback">No camera? Go to <strong>${new URL(origin).host}/checkin</strong> and type <strong class="mono">${m.code}</strong></p>` : ''}
    <p class="actions"><button id="closeNow" class="ghost">Close check-in</button> <a class="ghost" href="/a/${account.slug}/courses/${m.course_id}?tab=attendance">Attendance</a> <a class="ghost" href="/a/${account.slug}/meetings/${m.id}">Mark by hand</a> <a class="ghost" href="/a/${account.slug}/meetings/${m.id}/spot" target="_blank" rel="noopener">Spot check</a></p>
  </aside>
</main>
<script src="/vendor/qrcode.js"></script><script src="/live.js"></script>
</body></html>`;
  return new Response(String(body), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}

const initials = (name) => String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((s) => s[0].toUpperCase()).join('');

export async function liveStatus(ctx, mid) {
  const { env, account } = ctx;
  const m = await staffMeeting(ctx, mid);
  const [count, recent, pending] = await env.DB.batch([
    env.DB.prepare('SELECT COUNT(*) AS n FROM checkins WHERE meeting_id = ?').bind(m.id),
    env.DB.prepare('SELECT p.name FROM checkins k JOIN people p ON p.id = k.person_id WHERE k.meeting_id = ? ORDER BY k.received_at DESC LIMIT 8').bind(m.id),
    env.DB.prepare(`SELECT d.id, d.person_id, d.created_at, p.name, s.matric FROM devices d JOIN people p ON p.id = d.person_id
      JOIN students s ON s.person_id = d.person_id AND s.account_id = ? JOIN consents k ON k.account_id = s.account_id AND k.person_id = s.person_id WHERE d.status = 'pending' ORDER BY d.created_at DESC LIMIT 20`).bind(account.id),
  ]);
  return json({
    present: count.results[0].n,
    open: new Date().toISOString() < m.closes_at,
    closes: m.closes_at,
    recent: recent.results.map((r) => ({ i: initials(r.name), name: r.name.split(' ')[0] })),
    pending: pending.results.map((r) => ({ device: r.id, person: r.person_id, name: r.name, matric: r.matric, at: r.created_at })),
  }, 200);
}

export async function closeMeeting(ctx, mid) {
  const m = await staffMeeting(ctx, mid);
  await ctx.env.DB.prepare('UPDATE meetings SET closes_at = ? WHERE id = ? AND closes_at > ?').bind(nowIso(), m.id, nowIso()).run();
  return json({ ok: true });
}

// Approve or refuse a new phone. Approving makes it the student's only active phone.
export async function decideDevice(ctx) {
  const { env, account, access, person } = ctx;
  if (!(access.manage || access.lecturer)) throw new HttpError(403, 'Only staff can approve phones.');
  const f = await form(ctx.request);
  const student = await env.DB.prepare('SELECT s.person_id FROM students s WHERE s.account_id = ? AND s.person_id = ?').bind(account.id, String(f.person || '')).first();
  if (!student) throw new HttpError(404, 'Student not found in this account.');
  if (!(await hasConsent(env, account.id, student.person_id))) return json({ ok: false, error: 'This student has not accepted the department yet. Ask them to open My page.' }, 403);
  const dev = await env.DB.prepare("SELECT id FROM devices WHERE id = ? AND person_id = ? AND status = 'pending'").bind(String(f.device || ''), student.person_id).first();
  if (!dev) return json({ ok: false, error: 'Already decided.' });
  const at = nowIso();
  if (f.decision === 'approve') {
    await env.DB.batch([
      env.DB.prepare("UPDATE devices SET status = 'revoked', decided_by = ?, decided_at = ? WHERE person_id = ? AND status = 'active'").bind(person.id, at, student.person_id),
      env.DB.prepare("UPDATE devices SET status = 'active', decided_by = ?, decided_at = ? WHERE id = ? AND person_id = ?").bind(person.id, at, dev.id, student.person_id),
    ]);
  } else {
    await env.DB.prepare("UPDATE devices SET status = 'revoked', decided_by = ?, decided_at = ? WHERE id = ? AND person_id = ?").bind(person.id, at, dev.id, student.person_id).run();
  }
  await audit(env, account.id, person.id, f.decision === 'approve' ? 'phone approved' : 'phone refused', student.person_id);
  return json({ ok: true });
}

// ---------------------------------------------------------------- student side

// GET /q/<token>: the QR was scanned.
export async function scan(ctx, token) {
  const { env, request } = ctx;
  const t = await checkToken(env, token);
  if (t.error) return result(ctx, { ok: false, title: 'Scan again', error: t.error });
  const pending = await signValue(env, { mid: t.meeting.id, at: new Date().toISOString(), token }, PENDING_MS);
  return redirect('/q/done', 303, { 'set-cookie': pendingCookie(request, pending) });
}

// /q/done: sign in (Google, or the remembered phone), register on first use, then check in.
export async function done(ctx) {
  const { env, request } = ctx;
  const p = await readValue(env, getCookie(request, PENDING));
  if (!p) return result(ctx, { ok: false, title: 'Scan again', error: 'Scan the code on the screen to check in.' });
  const m = await env.DB.prepare("SELECT m.*, c.code AS course_code, c.title AS course_title, a.slug, a.name AS account_name, a.student_cap, a.timezone, a.passkey_mode, a.demo FROM meetings m JOIN courses c ON c.id = m.course_id JOIN accounts a ON a.id = m.account_id WHERE m.id = ?").bind(p.mid).first();
  if (!m) return result(ctx, { ok: false, title: 'Scan again', error: 'This check-in was not found.' });

  const cookies = [];
  // ctx.person is also set by a remembered phone (see index.js), on check-in pages only.
  const person = ctx.person;
  if (!person) return signInPage(ctx, m);
  if (m.demo && !ctx.demo) return result(ctx, { ok: false, title: 'Demo class', error: 'This class belongs to the demo, which only the site owner can use.' });

  const f = request.method === 'POST' ? await form(request) : {};
  // First time in this department: matric number and level.
  let student = await env.DB.prepare("SELECT 1 FROM roles WHERE account_id = ? AND person_id = ? AND role = 'student'").bind(m.account_id, person.id).first();
  if (!student) {
    if (request.method !== 'POST') return registerPage(ctx, person, m);
    const matric = String(f.matric || '').toUpperCase().trim().slice(0, 30);
    const level = parseLevel(f.level);
    if (!matric || !level) return registerPage(ctx, person, m, 'Enter your matric number and type your level in hundreds (100 to 1000).');
    const taken = await env.DB.prepare('SELECT person_id FROM students WHERE account_id = ? AND matric = ?').bind(m.account_id, matric).first();
    if (taken && taken.person_id !== person.id) return registerPage(ctx, person, m, 'That matric number is already registered to another student. See your lecturer.');
    if ((await studentCount(env, m.account_id)) >= m.student_cap) {
      const jr = await env.DB.prepare("INSERT OR IGNORE INTO join_requests (account_id, person_id, role, matric, level, status, created_at) VALUES (?, ?, 'student', ?, ?, 'pending', ?)").bind(m.account_id, person.id, matric, level, nowIso()).run();
      if (jr.meta.changes) await tellTeachers(env, m, `${person.name} (${matric}) tried to join ${m.course_code} in class, but the department is at its student limit. Their request is waiting on Join requests.`, 'join_request');
      return result(ctx, { ok: false, title: 'Waiting for approval', error: `${m.account_name} has reached its student limit, so your request was sent to the department. See your lecturer.` }, cookies);
    }
    await env.DB.batch([
      env.DB.prepare('INSERT INTO students (account_id, person_id, matric, level) VALUES (?, ?, ?, ?) ON CONFLICT (account_id, person_id) DO UPDATE SET matric = excluded.matric, level = excluded.level').bind(m.account_id, person.id, matric, level),
      env.DB.prepare("INSERT OR IGNORE INTO roles (person_id, account_id, role, scope, created_at) VALUES (?, ?, 'student', '', ?)").bind(person.id, m.account_id, nowIso()),
      consentStmt(env, m.account_id, person.id),   // they chose to register
      env.DB.prepare("DELETE FROM invites WHERE account_id = ? AND person_id = ? AND role = 'student'").bind(m.account_id, person.id),
    ]);
    await audit(env, m.account_id, person.id, 'student registered by QR', matric);
  }

  // A secured phone is unlocked before the check-in counts.
  if (m.passkey_mode !== 'off') {
    const had = await env.DB.prepare('SELECT passkey_id, received_at FROM checkins WHERE meeting_id = ? AND person_id = ?').bind(m.id, person.id).first();
    if (had) return success(ctx, m, person, !had.passkey_id || Date.now() - Date.parse(had.received_at) > 2 * 60e3, [pendingCookie(request, '', 0)], had.passkey_id);
    const st = await phoneState(env, person.id);
    const required = m.passkey_mode === 'required';
    if (st.waiting && required) return result(ctx, { ok: false, title: 'Phone change waiting', error: 'Your new phone is not ready yet. Ask your lecturer to mark you by hand.' }, cookies);
    if (st.passkey && !st.waiting && (required || f.skip !== '1')) return unlockPage(ctx, m, p, st.passkey, required);
    if (!st.passkey && required) return secureFirstPage(ctx, m);
  }

  let device = await deviceOf(request);
  if (!device) { device = await newDevice(); cookies.push(deviceCookie(request, device.raw)); }
  device.label = deviceLabel(request.headers.get('user-agent'));
  const r = await checkinWithDevice(env, person, m, device, p.at);
  if (r.ok) cookies.push(pendingCookie(request, '', 0));
  if (r.ok) return success(ctx, m, person, r.already, cookies, false);
  if (r.reason === 'new_phone' && !(await hasConsent(env, m.account_id, person.id))) return result(ctx, { ok: false, title: 'Accept your department first', error: `Open My page and accept ${m.account_name}. Then scan again and show your lecturer.` }, cookies);
  return result(ctx, { ok: false, title: r.reason === 'new_phone' ? 'See your lecturer' : r.reason === 'shared_phone' ? 'Use your own phone' : 'Not checked in', error: r.error, phone: r.reason === 'new_phone' }, cookies);
}

// The green tick. Students who have not secured a phone are invited to.
async function success(ctx, m, person, already, cookies, verified) {
  const offer = m.passkey_mode !== 'off' && !verified && !(await phoneState(ctx.env, person.id)).passkey;
  return result(ctx, { ok: true, title: already ? 'Already checked in' : 'You are checked in', tz: tzOf(m), course: m.course_code, courseTitle: m.course_title, name: person.name, offer, verified }, cookies);
}

function unlockPage(ctx, m, p, pk, required) {
  return page({ title: 'Unlock to check in', person: ctx.person, scripts: passkeyScripts, body: html`<section class="qr-card">
    <p class="pill">${m.course_code}</p><h1>Unlock to check in</h1><p class="muted">Use your fingerprint, face or PIN, as you unlock your phone.</p>
    <div id="pk" data-pk="${passkeyForPage(pk)}" hidden></div>
    <button class="big" id="qr-unlock" data-token="${p.token}" data-at="${p.at}">Unlock and check in</button>
    <p class="muted" id="pk-note" role="status"></p>
    ${required ? html`<p class="muted small">Not working? Ask your lecturer to mark you by hand.</p>` : html`<form method="post" action="/q/done"><input type="hidden" name="skip" value="1"><button class="quiet">Check in without unlocking</button></form>`}</section>` });
}

function secureFirstPage(ctx, m) {
  return page({ title: 'Secure your phone', person: ctx.person, body: html`<section class="qr-card">
    <p class="pill">${m.course_code}</p><h1>Secure your phone first</h1><p>${m.account_name} asks students to unlock their phone to check in. It takes a few seconds and you do it once.</p>
    <p><a class="btn big" href="/me/passkey?next=${encodeURIComponent('/q/done')}">Secure this phone</a></p>
    <p class="muted small">If your phone cannot do this, ask your lecturer to mark you by hand.</p></section>` });
}

// POST /q/verify: the signed check-in for the QR code just scanned. The scan time is the server's (pending cookie).
export async function verifyScan(ctx) {
  const { env, request, person } = ctx;
  const p = await readValue(env, getCookie(request, PENDING));
  if (!p) return json({ ok: false, error: 'Scan the code on the screen again.' }, 400);
  if (!person) return json({ ok: false, error: 'Sign in again.' }, 401);
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: 'Bad request' }, 400); }
  if (body?.kind !== 'qr' || body.value !== p.token || body.at !== p.at) return json({ ok: false, error: 'Scan the code on the screen again.' }, 400);
  const m = await env.DB.prepare('SELECT m.*, c.code AS course_code, a.slug FROM meetings m JOIN courses c ON c.id = m.course_id JOIN accounts a ON a.id = m.account_id WHERE m.id = ?').bind(p.mid).first();
  if (!m) return json({ ok: false, error: 'This check-in was not found.' }, 404);
  const v = await verifySigned(ctx, body, m.account_id);
  if (v.error) return json({ ok: false, error: v.error });
  let device = await deviceOf(request);
  const fresh = !device;
  if (fresh) device = await newDevice();
  device.label = deviceLabel(request.headers.get('user-agent'));
  const r = await checkinWithDevice(env, person, m, device, p.at, new Date(), v);
  const res = json(r.ok ? r : { ok: false, error: r.error || 'You are not a student of this department yet. Scan the code again.' });
  if (fresh && r.ok) res.headers.append('set-cookie', deviceCookie(request, device.raw));
  return res;
}

function signInPage(ctx, m) {
  const demo = ctx.demo;
  const students = Object.entries(PERSONAS).filter(([, p]) => p.roles.includes('student'));
  return page({ title: 'Check in', body: html`<section class="qr-card">
    <p class="pill">${m.course_code}</p><h1>Sign in to check in</h1>
    <p class="muted">First time? Sign in with your Gmail (Google) account. This phone is then remembered, so next time a scan is all it takes.</p>
    ${googleConfigured(ctx.env) ? html`<p><a class="btn big" href="/auth/google?next=${encodeURIComponent('/q/done')}">Continue with Google</a></p>` : html`<p class="muted">Google sign-in is not set up on this pilot yet.</p>`}
    ${demo ? html`<form method="post" action="/auth/demo"><input type="hidden" name="next" value="/q/done">
      ${students.map(([k, p]) => html`<button class="quiet" name="as" value="${k}">Demo: sign in as ${p.name}</button> `)}
      <button class="quiet" name="as" value="newstudent">Demo: a new student</button></form>` : ''}
  </section>` });
}

function registerPage(ctx, person, m, error) {
  return page({ title: 'Register', person, flash: error ? 'Error: ' + error : '', body: html`<section class="qr-card">
    <p class="pill">${m.account_name}</p><h1>Welcome, ${String(person.name || '').split(' ')[0]}</h1>
    <p class="muted">This is your first check-in with ${m.account_name}. Tell us who you are once; this phone will remember you.</p>
    <form method="post" action="/q/done" class="box">
      <label>Matric number<input name="matric" required autocapitalize="characters" autocomplete="off"></label>
      <label>Level (type it, e.g. 400 or 700)${levelInput()}</label>
      <button class="big">Register and check in to ${m.course_code}</button>
    </form></section>` });
}

// The result screen: an animated 3D tick or a clear message.
function result(ctx, r, cookies = []) {
  const body = r.ok
    ? html`<section class="success" aria-live="polite">
        <div class="coin" aria-hidden="true"><div class="face front"><svg viewBox="0 0 52 52"><circle class="c" cx="26" cy="26" r="24"/><path class="t" d="M14 27l8 8 16-17"/></svg></div><div class="face back"></div></div>
        <div class="burst" aria-hidden="true">${raw(Array.from({ length: 14 }, (_, i) => `<i style="--a:${i * (360 / 14)}deg;--d:${(i % 4) * 40}ms"></i>`).join(''))}</div>
        <h1>${r.title}</h1><p class="big-course">${r.course}</p><p class="muted">${r.courseTitle}</p>
        <p class="stamp">${r.name} &middot; ${localTime(new Date().toISOString(), r.tz || tzOf(null))} ${tzShort(r.tz || tzOf(null))}${r.verified ? ' · phone unlocked' : ''}</p>
        ${r.offer ? html`<p><a class="btn quiet" href="/me/passkey">Secure this phone</a></p><p class="muted small">So nobody else can check in as you.</p>` : ''}</section>`
    : html`<section class="qr-card warn"><div class="warn-icon" aria-hidden="true">${r.phone ? raw('&#128241;') : '!'}</div><h1>${r.title}</h1><p>${r.error}</p>
        ${r.phone ? html`<p class="muted">Show this screen to your lecturer. Once they approve the phone, scan the code again.</p>` : ''}</section>`;
  const res = page({ title: r.title, person: ctx.person, body });
  const out = new Response(res.body, { status: 200, headers: res.headers });
  for (const c of cookies) out.headers.append('set-cookie', c);
  return out;
}

