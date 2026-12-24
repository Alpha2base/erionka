// Passkeys: a student's check-in is signed by their phone after they unlock it (fingerprint, face or PIN).
//
// The phone signs SHA-256 of the check-in itself (see challengeFor), so it can sign with no connection and the
// server can rebuild and check the same value later. Erionka receives a public key and signatures, never
// a fingerprint or a face. The passkey belongs to the person; each account chooses off, optional or required.

import { generateRegistrationOptions, verifyRegistrationResponse, verifyAuthenticationResponse } from '@simplewebauthn/server';
import { html, form, json, redirect, nowIso, fmtDate, HttpError } from './util.js';
import { page } from './layout.js';
import { audit, TAUGHT_BY } from './data.js';
import { hasConsent } from './consent.js';
import { notify, notifyMany } from './notify.js';
import { signValue, readValue, getCookie, deviceOf, newDevice, deviceCookie, safeNext } from './auth.js';
import { tzOf, localDate } from './tz.js';

export const PASSKEY_MODES = {
  off: ['Off', 'Phones are remembered, but no unlock is asked for.'],
  optional: ['Optional', 'Students who secured their phone unlock it and are marked verified. Others can still check in.'],
  required: ['Required', 'Only a phone unlock counts. Anyone else is marked by hand by the lecturer.'],
};
export const WAIT_DAYS = 7;
const REG_COOKIE = 'erionka_passkey';
const REG_MS = 5 * 60e3;
const enc = new TextEncoder();
const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const need = (ok, msg) => { if (!ok) throw new HttpError(403, msg); };

// The hostname passkeys are made for. PASSKEY_RP_ID may name a parent domain; otherwise it is the address in use.
export const rpIdOf = (env, request) => env.PASSKEY_RP_ID || new URL(request.url).hostname;

// What the phone signs. public/checkin.js builds the same text: change both together.
export async function challengeFor({ kind, value, person, at, nonce }) {
  return b64u(await crypto.subtle.digest('SHA-256', enc.encode('erionka-checkin-v1\n' + JSON.stringify([kind, value, person, at, nonce]))));
}

// "Mozilla/5.0 (Linux; Android 14; TECNO KJ5) … Chrome/…" -> "TECNO KJ5 · Chrome"
export function deviceLabel(ua) {
  const s = String(ua || '');
  const model = /Android [\d.]+; ([^;)]+?)(?: Build\/[^;)]*)?[;)]/.exec(s)?.[1];
  const phone = /iPhone/.test(s) ? 'iPhone' : /iPad/.test(s) ? 'iPad' : model && model !== 'K' ? model : /Android/.test(s) ? 'Android phone' : /Windows/.test(s) ? 'Windows computer' : /Mac OS/.test(s) ? 'Mac' : 'Phone';
  const browser = /SamsungBrowser/.test(s) ? 'Samsung Internet' : /OPR\//.test(s) ? 'Opera' : /Edg/.test(s) ? 'Edge' : /Firefox|FxiOS/.test(s) ? 'Firefox' : /Chrome|CriOS/.test(s) ? 'Chrome' : /Safari/.test(s) ? 'Safari' : 'browser';
  return `${phone} · ${browser}`.slice(0, 60);
}

// ---------------------------------------------------------------- state

// The person's active passkey and any phone change in progress. An approved change whose wait is over is
// completed here: the old passkey is revoked the first time anyone looks.
export async function phoneState(env, personId, now = nowIso()) {
  const [pk, rq] = await env.DB.batch([
    env.DB.prepare("SELECT * FROM passkeys WHERE person_id = ? AND status = 'active'").bind(personId),
    env.DB.prepare("SELECT * FROM phone_requests WHERE person_id = ? AND (decision IS NULL OR (decision = 'approved' AND completed_at IS NULL))").bind(personId),
  ]);
  let passkey = pk.results[0] || null, request = rq.results[0] || null;
  if (request?.decision === 'approved' && request.effective_at <= now) {
    await completeChange(env, request, now);
    passkey = null; request = null;
  }
  return { passkey, request, waiting: request?.decision === 'approved' ? request.effective_at : null };
}

async function completeChange(env, rq, now) {
  await env.DB.batch([
    env.DB.prepare("UPDATE passkeys SET status = 'revoked', revoked_at = ?, revoked_by = ?, revoke_reason = ? WHERE person_id = ? AND status = 'active'").bind(now, rq.decided_by, rq.override_reason || 'Phone change approved', rq.person_id),
    env.DB.prepare('UPDATE phone_requests SET completed_at = ? WHERE id = ?').bind(now, rq.id),
  ]);
  await audit(env, rq.account_id, rq.decided_by, 'passkey.revoke', `${rq.person_id}: ${rq.override_reason || 'phone change approved'}`);
}

export const passkeyForPage = (pk) => (pk ? JSON.stringify({ person: pk.person_id, id: pk.credential_id, transports: JSON.parse(pk.transports || '[]'), rpId: pk.rp_id }) : '');
export const passkeyScripts = html`<script src="/vendor/simplewebauthn.js" defer></script><script src="/checkin.js" defer></script>`;

// ---------------------------------------------------------------- checking a signed check-in

// Returns { passkey, nonce } or { error }. The code or QR token itself is checked by the caller.
export async function verifySigned(ctx, signed, accountId = null) {
  const { env, person, request } = ctx;
  const refuse = async (error, why) => { await audit(env, accountId, person.id, 'passkey.fail', why); return { error }; };
  const { kind, value, at, nonce, response } = signed || {};
  if (![kind, value, at, nonce].every((v) => typeof v === 'string' && v.length < 200) || !/^[a-f0-9]{32}$/.test(nonce) || typeof response?.id !== 'string') return { error: 'This check-in is not complete. Try again.' };
  const st = await phoneState(env, person.id);
  if (st.waiting) return refuse(`Your phone change is waiting until ${fmtDate(st.waiting.slice(0, 10))}. Ask your lecturer to mark you by hand.`, 'phone change waiting');
  const pk = await env.DB.prepare('SELECT * FROM passkeys WHERE credential_id = ? AND person_id = ?').bind(response.id, person.id).first();
  if (!pk) return refuse('This phone is not the one registered to you.', 'unknown passkey');
  if (pk.status !== 'active') return refuse('This phone is no longer registered to you. Secure your new phone on My page.', 'revoked passkey');
  try {
    const r = await verifyAuthenticationResponse({
      response, expectedChallenge: await challengeFor({ kind, value, person: person.id, at, nonce }), expectedOrigin: new URL(request.url).origin, expectedRPID: pk.rp_id, requireUserVerification: true,
      // The counter is not relied on: synced passkeys report 0, and saved check-ins can arrive out of order.
      credential: { id: pk.credential_id, publicKey: unb64u(pk.public_key), counter: 0, transports: JSON.parse(pk.transports || '[]') },
    });
    if (!r.verified) return refuse('Your phone unlock could not be checked. Try again.', 'signature not valid');
    await env.DB.prepare('UPDATE passkeys SET last_used_at = ?, counter = ?, backed_up = ? WHERE id = ?').bind(nowIso(), r.authenticationInfo.newCounter, r.authenticationInfo.credentialBackedUp ? 1 : 0, pk.id).run();
    return { passkey: pk, nonce };
  } catch (e) {
    return refuse('Your phone unlock could not be checked. Try again.', String(e?.message || e).slice(0, 200));
  }
}

// Has this signed check-in been used before? 'new', 'done' (it is on the register) or 'used' (it was removed since).
export async function nonceState(env, nonce, personId, meetingId) {
  const seen = await env.DB.prepare('SELECT person_id, meeting_id FROM checkin_nonces WHERE nonce = ?').bind(nonce).first();
  if (!seen) return 'new';
  if (seen.person_id !== personId || seen.meeting_id !== meetingId) return 'used';
  return (await env.DB.prepare('SELECT 1 FROM checkins WHERE meeting_id = ? AND person_id = ?').bind(meetingId, personId).first()) ? 'done' : 'used';
}
export const nonceStmt = (env, nonce, personId, meetingId, at) => env.DB.prepare('INSERT OR IGNORE INTO checkin_nonces (nonce, person_id, meeting_id, at) VALUES (?, ?, ?, ?)').bind(nonce, personId, meetingId, at);

// ---------------------------------------------------------------- the student's page: /me/passkey

const studentAccounts = async (env, personId) => (await env.DB.prepare("SELECT DISTINCT a.id, a.name, a.slug, a.passkey_mode, a.timezone, EXISTS (SELECT 1 FROM consents k WHERE k.account_id = a.id AND k.person_id = r.person_id) AS accepted FROM roles r JOIN accounts a ON a.id = r.account_id WHERE r.person_id = ? AND r.role = 'student' ORDER BY a.name").bind(personId).all()).results;

export async function phonePage(ctx) {
  const { env, person, request, url } = ctx;
  const next = url.searchParams.get('next') ? safeNext(url.searchParams.get('next')) : '';
  if (!person) return redirect('/login?next=' + encodeURIComponent('/me/passkey' + (next ? `?next=${encodeURIComponent(next)}` : '')));
  const accounts = await studentAccounts(env, person.id);
  const back = (m) => redirect('/me/passkey?msg=' + encodeURIComponent(m));
  if (request.method === 'POST') {
    const f = await form(request);
    if (!accounts.length) return back('Error: join your department as a student first.');
    if (f.action === 'label') {
      await env.DB.prepare("UPDATE passkeys SET device_label = ? WHERE person_id = ? AND status = 'active'").bind(String(f.label || '').slice(0, 60) || 'Phone', person.id).run();
      return back('Name saved.');
    }
    if (f.action === 'unsupported') {
      await env.DB.prepare('UPDATE people SET passkey_unsupported = 1 WHERE id = ?').bind(person.id).run();
      for (const a of accounts) await audit(env, a.id, person.id, 'passkey.unsupported');
      return back('Saved. Your lecturers can see that your phone cannot do this and can mark you by hand.');
    }
    if (f.action === 'change') {
      const reason = String(f.reason || '').slice(0, 300);
      const mine = accounts.filter((a) => a.accepted);   // only a department the student accepted may decide
      const acc = mine.find((a) => a.id === f.account) || mine[0];
      if (!acc) return back('Error: accept your department on My page first.');
      const st = await phoneState(env, person.id);
      if (!st.passkey) return back('Error: no phone is secured yet, so there is nothing to change.');
      if (st.request) return back('Error: you already asked. Your department has your request.');
      if (reason.length < 5) return back('Error: say why you are changing phone.');
      const r = await env.DB.prepare('INSERT OR IGNORE INTO phone_requests (account_id, person_id, reason, requested_at) VALUES (?, ?, ?, ?)').bind(acc.id, person.id, reason, nowIso()).run();
      if (!r.meta.changes) return back('Error: you already asked. Your department has your request.');
      await audit(env, acc.id, person.id, 'phone.request', reason);
      // Whoever may decide: the lecturers of this student's courses, and the department's HOD and administrators.
      const { results: deciders } = await env.DB.prepare(`SELECT person_id FROM roles WHERE account_id = ?1 AND role IN ('hod', 'admin')
        UNION SELECT c.lecturer_id FROM registrations r JOIN courses c ON c.id = r.course_id LEFT JOIN semesters se ON se.id = c.semester_id WHERE r.account_id = ?1 AND r.person_id = ?2 AND c.lecturer_id IS NOT NULL AND (se.id IS NULL OR se.results_due >= ?3)
        UNION SELECT cs.person_id FROM registrations r JOIN courses c ON c.id = r.course_id JOIN course_staff cs ON cs.course_id = c.id AND cs.role = 'lecturer' LEFT JOIN semesters se ON se.id = c.semester_id WHERE r.account_id = ?1 AND r.person_id = ?2 AND (se.id IS NULL OR se.results_due >= ?3)`)
        .bind(acc.id, person.id, nowIso().slice(0, 10)).all();
      await notifyMany(env, acc.id, deciders.map((x) => x.person_id), 'phone', `${person.name} asked to change the phone they check in with.`, `/a/${acc.slug}/phones`);
      return back('Request sent to your lecturers and department.');
    }
    return back('');
  }
  const st = await phoneState(env, person.id);
  const pk = st.passkey;
  const tz = tzOf(accounts[0]);
  const body = !accounts.length ? html`<h1>Your check-in phone</h1><p>This is for students. <a href="/join">Join your department</a> first.</p>`
    : html`<h1>Your check-in phone</h1><div id="pk" data-pk="${passkeyForPage(pk)}" hidden></div>
    ${pk ? html`<div class="card"><h3>${pk.device_label}</h3><p class="good">Secured on ${fmtDate(localDate(pk.created_at, tz))}</p>
        <p class="muted small">${pk.last_used_at ? `Last used ${fmtDate(localDate(pk.last_used_at, tz))}. ` : ''}${pk.backed_up ? 'Synced by your Google or Apple account.' : 'Kept on this phone only.'}</p>
        <form method="post" class="row"><input type="hidden" name="action" value="label"><label>Name<input name="label" value="${pk.device_label}" maxlength="60"></label><button class="quiet">Save name</button></form></div>
      ${st.waiting ? html`<div class="note">Your phone change was approved. You can secure your new phone from ${fmtDate(localDate(st.waiting, tz))}. Until then, ask your lecturers to mark you by hand.</div>`
        : st.request ? html`<div class="note">Your request to change phone is with your lecturers and department. Keep using this phone until one of them decides.</div>`
        : html`<details class="addev"><summary class="btn quiet">I have a new phone</summary><form class="box" method="post"><input type="hidden" name="action" value="change">
          ${accounts.filter((a) => a.accepted).length > 1 ? html`<label>Department<select name="account">${accounts.filter((a) => a.accepted).map((a) => html`<option value="${a.id}">${a.name}</option>`)}</select></label>` : ''}
          <label>Why are you changing phone?<textarea name="reason" rows="3" required minlength="5" maxlength="300"></textarea></label>
          <p class="muted small">A lecturer of one of your courses, or your department, decides. After approval there is a ${WAIT_DAYS}-day wait before you can secure the new phone. For a lost or stolen phone, see one of them: they can waive the wait.</p>
          <button>Ask to change phone</button></form></details>`}`
    : html`<p>Check in by scanning, then unlocking your phone the way you always do: fingerprint, face or PIN. Nobody else can check in as you.</p>
      <div class="card"><button class="big" id="enrol" data-next="${next || '/me/passkey?done=1'}">Secure this phone</button>
        <p id="pk-note" class="muted" role="status">Do this on your own phone. You can secure one phone only.</p>
        <div id="pk-help" hidden><h3>Set a screen lock first</h3><p>Your phone needs a fingerprint, face or PIN lock. Then come back here and try again.</p>
          <ul><li><b>Android:</b> Settings › Security › Screen lock. Choose PIN, then add a fingerprint if you like.</li><li><b>iPhone:</b> Settings › Face ID (or Touch ID) &amp; Passcode › Turn Passcode On.</li></ul>
          <form method="post"><input type="hidden" name="action" value="unsupported"><button class="quiet">My phone still cannot do this</button></form></div></div>`}
    <p class="muted small">Your fingerprint and face never leave your phone and are never sent to Erionka. We keep a public key, a name for the phone and dates. <a href="/privacy">Privacy</a></p>`;
  return page({ title: 'Your check-in phone', person, body, flash: url.searchParams.get('msg') || (url.searchParams.get('done') && pk ? 'This phone is secured.' : ''), scripts: passkeyScripts });
}

const regCookie = (request, value, age = REG_MS / 1000) => `${REG_COOKIE}=${value}; Path=/me/passkey; HttpOnly; SameSite=Lax; Max-Age=${age}${new URL(request.url).protocol === 'https:' ? '; Secure' : ''}`;

// Why this person may not secure this phone now, or null.
async function enrolBlock(ctx, device) {
  const { env, person } = ctx;
  if (!person) return 'Sign in with Google first.';
  if (!(await studentAccounts(env, person.id)).length) return 'Join your department as a student first.';
  const st = await phoneState(env, person.id);
  if (st.waiting) return `You can secure your new phone from ${fmtDate(st.waiting.slice(0, 10))}.`;
  if (st.passkey) return 'You already secured a phone. Use “I have a new phone” to change it.';
  if (device && (await env.DB.prepare("SELECT 1 FROM devices WHERE id = ? AND person_id <> ? AND status = 'active' LIMIT 1").bind(device.hash, person.id).first())) return 'This phone is already used by another student. Use your own phone.';
  return null;
}

export async function enrolOptions(ctx) {
  const { env, request, person } = ctx;
  const block = await enrolBlock(ctx, await deviceOf(request));
  if (block) return json({ ok: false, error: block }, 409);
  const options = await generateRegistrationOptions({
    rpName: 'Erionka', rpID: rpIdOf(env, request), userID: enc.encode(person.id), userName: person.email, userDisplayName: person.name, attestationType: 'none',
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' }, supportedAlgorithmIDs: [-7, -257],
  });
  const res = json({ ok: true, options });
  res.headers.append('set-cookie', regCookie(request, await signValue(env, { reg: options.challenge, pid: person.id }, REG_MS)));
  return res;
}

export async function enrolFinish(ctx) {
  const { env, request, person } = ctx;
  let device = await deviceOf(request);
  const block = await enrolBlock(ctx, device);
  if (block) return json({ ok: false, error: block }, 409);
  const saved = await readValue(env, getCookie(request, REG_COOKIE));
  if (!saved?.reg || saved.pid !== person.id) return json({ ok: false, error: 'That took too long. Try again.' }, 400);
  let body, info;
  try { body = await request.json(); } catch { return json({ ok: false, error: 'Bad request' }, 400); }
  const rpID = rpIdOf(env, request);
  try {
    const r = await verifyRegistrationResponse({ response: body, expectedChallenge: saved.reg, expectedOrigin: new URL(request.url).origin, expectedRPID: rpID, requireUserVerification: true });
    if (!r.verified) throw new Error('not verified');
    info = r.registrationInfo;
  } catch (e) {
    await audit(env, null, person.id, 'passkey.fail', `registration: ${e.message}`);
    return json({ ok: false, error: 'Your phone could not be secured. Try again.' }, 400);
  }
  const at = nowIso();
  const label = deviceLabel(request.headers.get('user-agent'));
  const transports = (Array.isArray(body.response?.transports) ? body.response.transports : []).filter((t) => typeof t === 'string' && t.length < 20).slice(0, 6);
  const fresh = !device;
  if (fresh) device = await newDevice();
  // The unique indexes are the real guard: one active passkey per person, and each credential once.
  const ins = await env.DB.prepare('INSERT OR IGNORE INTO passkeys (person_id, credential_id, public_key, counter, transports, backed_up, device_label, rp_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(person.id, info.credential.id, b64u(info.credential.publicKey), info.credential.counter, JSON.stringify(transports), info.credentialBackedUp ? 1 : 0, label, rpID, at).run();
  if (!ins.meta.changes) return json({ ok: false, error: 'You already secured a phone.' }, 409);
  await env.DB.batch([...activateDevice(env, person.id, device, label, at), env.DB.prepare('UPDATE people SET passkey_unsupported = 0 WHERE id = ?').bind(person.id)]);
  for (const a of await studentAccounts(env, person.id)) await audit(env, a.id, person.id, 'passkey.register', label);
  const res = json({ ok: true });
  res.headers.append('set-cookie', regCookie(request, '', 0));
  if (fresh) res.headers.append('set-cookie', deviceCookie(request, device.raw));
  return res;
}

// Makes this browser the person's one remembered phone.
export const activateDevice = (env, personId, device, label, at) => [
  env.DB.prepare("UPDATE devices SET status = 'revoked', decided_at = ? WHERE person_id = ? AND status = 'active' AND id <> ?").bind(at, personId, device.hash),
  env.DB.prepare("INSERT INTO devices (id, person_id, status, label, created_at) VALUES (?, ?, 'active', ?, ?) ON CONFLICT (id, person_id) DO UPDATE SET status = 'active'").bind(device.hash, personId, label || null, at),
];

// ---------------------------------------------------------------- the department's page: /a/<slug>/phones

const notAccepted = (name) => `${name} has not accepted this department yet, so you cannot see or change their phone. Ask them to open My page and press Accept.`;

export async function phonesPage(ctx) {
  const { env, account, access, person, request, url } = ctx;
  need(access.manage || access.lecturer, 'Only lecturers, an administrator or the Head of Department can manage phones.');
  // Lecturers see and decide only for students on the courses they teach.
  const scope = access.manage ? '1' : TAUGHT_BY;
  const scopeArgs = access.manage ? [] : [nowIso().slice(0, 10), person.id, person.id];
  const back = (m, student) => redirect(`/a/${account.slug}/phones?msg=${encodeURIComponent(m)}${student ? `&student=${encodeURIComponent(student)}` : ''}`);
  const now = nowIso();
  if (request.method === 'POST') {
    const f = await form(request);
    const st = await env.DB.prepare('SELECT p.id, p.name FROM students s JOIN people p ON p.id = s.person_id WHERE s.account_id = ? AND s.person_id = ? AND ' + scope).bind(account.id, String(f.person || ''), ...scopeArgs).first();
    if (!st) throw new HttpError(404, access.manage ? 'Student not found in this account.' : 'This student is not on a course you teach.');
    if (!(await hasConsent(env, account.id, st.id))) return back('Error: ' + notAccepted(st.name));
    const { passkey, request: rq } = await phoneState(env, st.id);
    // A student of two departments is decided by the one they asked, unless the wait is waived.
    const mine = rq && rq.account_id === account.id;
    const tell = (body) => notify(env, account.id, st.id, 'phone', body);
    if (f.action === 'approve' || f.action === 'reject') {
      if (!mine || rq.decision) return back('Error: that request was already decided.');
      const ok = f.action === 'approve';
      const effective = ok ? new Date(Date.now() + WAIT_DAYS * 864e5).toISOString() : null;
      await env.DB.prepare('UPDATE phone_requests SET decision = ?, decided_by = ?, decided_at = ?, effective_at = ? WHERE id = ? AND decision IS NULL').bind(ok ? 'approved' : 'rejected', person.id, now, effective, rq.id).run();
      await audit(env, account.id, person.id, ok ? 'phone.approve' : 'phone.reject', st.id);
      await tell(ok ? `Your phone change was approved. You can secure your new phone from ${fmtDate(effective.slice(0, 10))}.` : 'Your phone change was not approved. Keep using your usual phone, or see your department.');
      return back(ok ? `Approved. ${st.name} can secure a new phone from ${fmtDate(effective.slice(0, 10))}.` : 'Rejected.');
    }
    if (f.action === 'waive') {
      const reason = String(f.reason || '').slice(0, 300);
      if (reason.length < 5) return back('Error: write why the wait is waived.', st.id);
      if (!passkey) return back('Error: this student has no secured phone.', st.id);
      if (rq && !mine) return back('Error: this student’s request is with another department.', st.id);
      let row = rq;
      if (!row) {
        const r = await env.DB.prepare('INSERT INTO phone_requests (account_id, person_id, reason, requested_at) VALUES (?, ?, ?, ?)').bind(account.id, st.id, 'Reset by the department', now).run();
        row = { id: r.meta.last_row_id, account_id: account.id, person_id: st.id };
      }
      await env.DB.prepare("UPDATE phone_requests SET decision = 'approved', decided_by = ?, decided_at = ?, effective_at = ?, override_reason = ? WHERE id = ?").bind(person.id, now, now, reason, row.id).run();
      await completeChange(env, { ...row, decided_by: person.id, override_reason: reason }, now);
      await audit(env, account.id, person.id, 'phone.waive', `${st.id}: ${reason}`);
      await tell('Your old phone was removed. You can secure your new phone now, on My page.');
      return back(`Done. ${st.name} can secure a new phone now.`, st.id);
    }
    return back('');
  }
  const tz = tzOf(account);
  const d = (iso) => (iso ? fmtDate(localDate(iso, tz)) : '–');
  const waive = (id) => html`<details><summary class="btn quiet small">Waive the wait</summary><form method="post"><input type="hidden" name="person" value="${id}"><label>Reason (recorded)<input name="reason" required minlength="5" maxlength="300" placeholder="e.g. phone stolen during exams"></label><button name="action" value="waive">Remove old phone now</button></form></details>`;
  const student = url.searchParams.get('student');
  if (student) {
    const s = await env.DB.prepare('SELECT p.id, p.name, p.passkey_unsupported, s.matric FROM students s JOIN people p ON p.id = s.person_id WHERE s.account_id = ? AND s.person_id = ? AND ' + scope).bind(account.id, student, ...scopeArgs).first();
    if (!s) throw new HttpError(404, access.manage ? 'Student not found in this account.' : 'This student is not on a course you teach.');
    if (!(await hasConsent(env, account.id, s.id))) return page({ title: 'Phones', person, account, access, active: '/phones', body: html`<p class="crumbs"><a href="/a/${account.slug}/phones">Phones</a></p><h1>${s.name}</h1><div class="note">${notAccepted(s.name)}</div>` });
    const st = await phoneState(env, s.id);
    const [keys, reqs] = await env.DB.batch([
      env.DB.prepare('SELECT k.*, r.name AS by_name FROM passkeys k LEFT JOIN people r ON r.id = k.revoked_by WHERE k.person_id = ? ORDER BY k.id DESC LIMIT 20').bind(s.id),
      env.DB.prepare('SELECT q.*, r.name AS by_name FROM phone_requests q LEFT JOIN people r ON r.id = q.decided_by WHERE q.person_id = ? AND q.account_id = ? ORDER BY q.id DESC LIMIT 20').bind(s.id, account.id),
    ]);
    return page({ title: 'Phones', person, account, access, active: '/phones', flash: url.searchParams.get('msg') || '', body: html`<p class="crumbs"><a href="/a/${account.slug}/phones">Phones</a></p><h1>${s.name}</h1><p class="muted">${s.matric}${s.passkey_unsupported ? ' · said their phone cannot be secured' : ''}</p>
      <h2>Phones</h2>${keys.results.length ? html`<table><tr><th>Phone</th><th>Status</th><th>Secured</th><th>Last used</th><th>Synced</th></tr>${keys.results.map((k) => html`<tr><td>${k.device_label}</td><td>${k.status === 'active' ? html`<span class="good">Active</span>` : html`Removed ${d(k.revoked_at)}${k.by_name ? ` by ${k.by_name}` : ''}<br><small class="muted">${k.revoke_reason || ''}</small>`}</td><td>${d(k.created_at)}</td><td>${d(k.last_used_at)}</td><td>${k.backed_up ? 'Yes' : 'No'}</td></tr>`)}</table>` : html`<p class="muted">No phone secured yet.</p>`}
      ${st.passkey ? waive(s.id) : ''}
      <h2>Requests</h2>${reqs.results.length ? html`<table><tr><th>Asked</th><th>Reason</th><th>Decision</th></tr>${reqs.results.map((q) => html`<tr><td>${d(q.requested_at)}</td><td>${q.reason}</td><td>${q.decision ? html`${q.decision === 'approved' ? 'Approved' : 'Rejected'} ${d(q.decided_at)}${q.by_name ? ` by ${q.by_name}` : ''}${q.override_reason ? html`<br><small>Wait waived: ${q.override_reason}</small>` : ''}` : 'Waiting for a decision'}</td></tr>`)}</table>` : html`<p class="muted">None.</p>`}` });
  }
  const q = (url.searchParams.get('q') || '').trim().slice(0, 60);
  const like = `%${q.replace(/[%_\\]/g, (c) => '\\' + c)}%`;
  const [open, list, counts] = await env.DB.batch([
    env.DB.prepare(`SELECT q.*, p.name, s.matric, k.device_label FROM phone_requests q JOIN people p ON p.id = q.person_id ${access.manage ? 'LEFT ' : ''}JOIN students s ON s.person_id = q.person_id AND s.account_id = q.account_id LEFT JOIN passkeys k ON k.person_id = q.person_id AND k.status = 'active' WHERE q.account_id = ? AND (q.decision IS NULL OR (q.decision = 'approved' AND q.effective_at > ?)) AND ${scope} ORDER BY q.requested_at`).bind(account.id, now, ...scopeArgs),
    env.DB.prepare("SELECT p.id, p.name, p.passkey_unsupported, s.matric, EXISTS (SELECT 1 FROM consents co WHERE co.account_id = s.account_id AND co.person_id = s.person_id) AS accepted, k.device_label, k.last_used_at, k.backed_up FROM students s JOIN people p ON p.id = s.person_id LEFT JOIN passkeys k ON k.person_id = p.id AND k.status = 'active' AND EXISTS (SELECT 1 FROM consents co WHERE co.account_id = s.account_id AND co.person_id = s.person_id) WHERE s.account_id = ? AND (p.name LIKE ? ESCAPE '\\' OR s.matric LIKE ? ESCAPE '\\') AND " + scope + ' ORDER BY s.matric LIMIT 100').bind(account.id, like, like, ...scopeArgs),
    env.DB.prepare("SELECT COUNT(*) AS n, COUNT(k.id) AS secured FROM students s LEFT JOIN passkeys k ON k.person_id = s.person_id AND k.status = 'active' AND EXISTS (SELECT 1 FROM consents co WHERE co.account_id = s.account_id AND co.person_id = s.person_id) WHERE s.account_id = ? AND " + scope).bind(account.id, ...scopeArgs),
  ]);
  const c = counts.results[0];
  return page({ title: 'Phones', person, account, access, active: '/phones', flash: url.searchParams.get('msg') || '', body: html`<h1>Phones</h1>
    <div class="cards"><div class="card"><div class="k">Phones secured</div><div class="v">${c.secured}</div><div class="k">of ${c.n} students</div></div><div class="card"><div class="k">Phone unlock at check-in</div><div class="v">${PASSKEY_MODES[account.passkey_mode][0]}</div>${access.manage ? html`<div class="k"><a href="/a/${account.slug}/settings#checkin">Change</a></div>` : ''}</div></div>
    ${access.manage ? '' : html`<p class="muted">Students on the courses you teach. Every decision records your name.</p>`}
    <h2>Phone changes</h2>${open.results.length ? html`<table><tr><th>Student</th><th>Reason</th><th><span class="vh">Actions</span></th></tr>${open.results.map((r) => html`<tr><td><a href="?student=${r.person_id}">${r.name}</a><br><small class="muted">${r.matric || ''} · ${r.device_label || ''}</small></td><td>${r.reason}</td>
      <td>${r.decision ? html`<p>New phone from ${d(r.effective_at)}</p>` : html`<form method="post"><input type="hidden" name="person" value="${r.person_id}"><button name="action" value="approve">Approve (${WAIT_DAYS}-day wait)</button> <button class="quiet" name="action" value="reject">Reject</button></form>`}${waive(r.person_id)}</td></tr>`)}</table>` : html`<p class="muted">None waiting.</p>`}
    <h2>Students</h2><form class="filter" method="get"><label>Find a student <input name="q" value="${q}" placeholder="Name or matric"></label> <button class="quiet">Find</button></form>
    <table><tr><th>Matric</th><th>Name</th><th>Phone</th><th>Last used</th></tr>${list.results.map((s) => html`<tr><td>${s.matric}</td><td><a href="?student=${s.id}">${s.name}</a></td><td>${s.device_label ? html`${s.device_label}${s.backed_up ? html` <span class="tag">synced</span>` : ''}` : html`<span class="muted">${!s.accepted ? 'Not accepted yet' : s.passkey_unsupported ? 'Cannot be secured' : 'Not secured'}</span>`}</td><td>${d(s.last_used_at)}</td></tr>`)}</table>
    ${list.results.length === 100 ? html`<p class="muted">Showing the first 100. Search to find others.</p>` : ''}` });
}
