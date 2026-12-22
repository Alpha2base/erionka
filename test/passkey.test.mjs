// Passkeys: securing a phone, signed check-ins online and offline, replay, revocation, phone changes, typed-code rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { makeD1 } from './d1-shim.mjs';
import { makePhone } from './authenticator.mjs';
import { qrSig, windowOf } from '../src/qr.js';
import { deviceLabel } from '../src/passkey.js';

const ORIGIN = 'https://erionka.example.workers.dev';
const S = '/a/demo-computer-science';
const ME = 'demo-student-1';
const msg = (r) => decodeURIComponent((/[?&]msg=([^&]*)/.exec(r.location || '') || [])[1] || '');

async function setup(mode = 'optional') {
  const env = { DB: makeD1(), DEMO_MODE: '1' };
  function browser() {
    const jar = new Map();
    async function req(path, { method = 'GET', form, body } = {}) {
      const h = new Headers();
      if (jar.size) h.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
      if (method === 'POST') h.set('origin', ORIGIN);
      let payload;
      if (form) { payload = new URLSearchParams(); for (const [k, v] of Object.entries(form)) for (const x of [v].flat()) payload.append(k, x); }
      if (body) payload = JSON.stringify(body);
      env.DB.queries = 0;
      const res = await worker.fetch(new Request(ORIGIN + path, { method, headers: h, body: payload, redirect: 'manual' }), env);
      if (path !== '/auth/demo') assert.ok(env.DB.queries < 50, `${path} used ${env.DB.queries} queries`);
      for (const c of res.headers.getSetCookie()) {
        const kv = c.split(';')[0], i = kv.indexOf('='), k = kv.slice(0, i), v = kv.slice(i + 1);
        if (/max-age=0\b/i.test(c) || !v) jar.delete(k); else jar.set(k, v);
      }
      const text = await res.text();
      return { status: res.status, text, location: res.headers.get('location'), json: () => JSON.parse(text) };
    }
    const go = async (p, o) => { let r = await req(p, o); for (let i = 0; i < 5 && r.location; i++) r = await req(r.location); return r; };
    return { req, go, jar, login: (as) => req('/auth/demo', { method: 'POST', form: { as } }) };
  }
  const lecturer = browser(), student = browser(), hod = browser();
  await lecturer.login('lecturer'); await student.login('student'); await hod.login('hod');
  await env.DB.prepare('UPDATE accounts SET passkey_mode = ?').bind(mode).run();
  const row = (sql, ...a) => env.DB.prepare(sql).bind(...a).first();
  async function openClass(form = { mode: 'qr' }) {
    const r = await lecturer.req(`${S}/courses/9203/attendance`, { method: 'POST', form });
    const m = await row('SELECT * FROM meetings WHERE id = ?', Number(/meetings\/(\d+)/.exec(r.location)[1]));
    m.token = async (at = Date.now()) => { const w = windowOf(at); return `${m.id}.${w}.${await qrSig(m.secret, m.id, w)}`; };
    return m;
  }
  const enrol = async (b, phone) => {
    const o = (await b.req('/me/passkey/options', { method: 'POST' })).json();
    if (!o.ok) return o;
    return (await b.req('/me/passkey/register', { method: 'POST', body: phone.register(o.options.challenge) })).json();
  };
  const send = async (b, item) => (await b.req('/api/checkin', { method: 'POST', body: item })).json();
  return { env, browser, lecturer, student, hod, openClass, enrol, send, row, phone: makePhone(ORIGIN) };
}
const ago = (min) => new Date(Date.now() - min * 60e3).toISOString();

test('a student secures one phone; a second is refused, by the page and by the database', async () => {
  const t = await setup();
  assert.deepEqual(await t.enrol(t.student, t.phone), { ok: true });
  const pk = await t.row('SELECT * FROM passkeys');
  assert.equal(pk.person_id, ME); assert.equal(pk.status, 'active');
  assert.match((await t.enrol(t.student, makePhone(ORIGIN))).error, /already secured/);
  assert.throws(() => t.env.DB.raw.exec("INSERT INTO passkeys (person_id, credential_id, public_key, rp_id, created_at) VALUES ('demo-student-1', 'x', 'x', 'x', 'x')"), /UNIQUE/);
  assert.ok(await t.row("SELECT 1 FROM audit WHERE action = 'passkey.register' AND person_id = ?", ME));
  assert.match((await t.student.req('/me/passkey')).text, /Secured on/);
  // A friend cannot secure the same phone, and a registration without an unlock is refused.
  t.student.jar.delete('erionka_session');
  await t.student.go('/auth/demo', { method: 'POST', form: { as: 'newstudent' } });
  const id = (await t.row("SELECT id FROM people WHERE id LIKE 'demo-new-%'")).id;
  await t.env.DB.prepare("INSERT INTO roles (person_id, account_id, role, scope, created_at) SELECT ?, id, 'student', '', 'x' FROM accounts").bind(id).run();
  assert.match((await t.enrol(t.student, makePhone(ORIGIN))).error, /another student/);
});

test('online QR: unlock is asked for, signed, checked and stored; altered or not-unlocked ones are refused', async () => {
  const t = await setup('required');
  const m = await t.openClass();
  assert.match((await t.student.go('/q/' + (await m.token()))).text, /Secure your phone first/);
  await t.enrol(t.student, t.phone);
  const page = await t.student.go('/q/done');
  const [, token, at] = /data-token="([^"]+)" data-at="([^"]+)"/.exec(page.text);
  assert.ok(!page.text.includes('Check in without unlocking'));
  const verify = async (item) => (await t.student.req('/q/verify', { method: 'POST', body: item })).json();
  assert.match((await verify(t.phone.checkin({ kind: 'qr', value: token, at, person: ME }, 0x01))).error, /could not be checked/);
  assert.match((await verify({ ...t.phone.checkin({ kind: 'qr', value: token, at, person: ME }), nonce: '0'.repeat(32) })).error, /could not be checked/);
  assert.match((await verify(makePhone(ORIGIN).checkin({ kind: 'qr', value: token, at, person: ME }))).error, /not the one registered/);
  assert.match((await verify(t.phone.checkin({ kind: 'qr', value: token, at: ago(1), person: ME }))).error, /Scan the code/);
  assert.equal(await t.row('SELECT 1 FROM checkins WHERE meeting_id = ?', m.id), null);
  assert.equal((await t.row("SELECT COUNT(*) AS n FROM audit WHERE action = 'passkey.fail'")).n, 3);
  assert.equal((await verify(t.phone.checkin({ kind: 'qr', value: token, at, person: ME }))).ok, true);
  const k = await t.row('SELECT * FROM checkins WHERE meeting_id = ?', m.id);
  assert.equal(k.passkey_id, 1); assert.equal(k.method, 'scan'); assert.equal(k.offline, 0);
  assert.match((await t.student.go('/q/done')).text, /You are checked in[\s\S]*phone unlocked/);
  assert.match((await t.lecturer.req(`${S}/meetings/${m.id}`)).text, /verified/);
});

test('offline QR and typed code: signed on the phone, sent later, checked by the server', async () => {
  const t = await setup('required');
  await t.enrol(t.student, t.phone);
  const m = await t.openClass({ mode: 'qr', code_too: '1' });
  await t.env.DB.prepare('UPDATE meetings SET opens_at = ?, closes_at = ? WHERE id = ?').bind(ago(120), ago(105), m.id).run();
  const at = ago(110);
  // The code must have been on the screen when it was scanned, and the class open.
  assert.match((await t.send(t.student, t.phone.checkin({ kind: 'qr', value: await m.token(Date.now() - 115 * 60e3), at, person: ME }))).error, /expired/);
  const closed = ago(100);
  assert.match((await t.send(t.student, t.phone.checkin({ kind: 'qr', value: await m.token(Date.parse(closed)), at: closed, person: ME }))).error, /closed/);
  assert.match((await t.send(t.student, t.phone.checkin({ kind: 'code', value: m.code, at: closed, person: ME }))).error, /not open/);
  // An unsigned scan is never accepted later.
  assert.equal((await t.send(t.student, { kind: 'qr', value: await m.token(Date.parse(at)), at })).ok, false);
  const item = t.phone.checkin({ kind: 'qr', value: await m.token(Date.parse(at)), at, person: ME });
  assert.deepEqual([(await t.send(t.student, item)).ok, (await t.row('SELECT offline FROM checkins WHERE meeting_id = ?', m.id)).offline], [true, 1]);
  // Sent twice (the reply was lost): still one record.
  assert.equal((await t.send(t.student, item)).already, true);
  assert.equal((await t.row('SELECT COUNT(*) AS n FROM checkins WHERE meeting_id = ?', m.id)).n, 1);
  // The lecturer removes it: the same signed check-in cannot bring it back.
  await t.lecturer.req(`${S}/meetings/${m.id}`, { method: 'POST', form: { was: ME } });
  assert.match((await t.send(t.student, item)).error, /already used/);
  const code = t.phone.checkin({ kind: 'code', value: m.code, at, person: ME });
  assert.equal((await t.send(t.student, code)).ok, true);
  const k = await t.row('SELECT * FROM checkins WHERE meeting_id = ?', m.id);
  assert.equal(k.method, 'code'); assert.equal(k.passkey_id, 1); assert.equal(k.at, at);
  // More than a day late.
  await t.env.DB.prepare('UPDATE meetings SET opens_at = ?, closes_at = ? WHERE id = ?').bind(ago(1520), ago(1500), m.id).run();
  assert.match((await t.send(t.student, t.phone.checkin({ kind: 'code', value: m.code, at: ago(1510), person: ME }))).error, /day late/);
});

test('a saved check-in is not sent as someone else who signs in on the phone', async () => {
  const t = await setup();
  const r = await t.hod.req('/api/checkin', { method: 'POST', body: { person: ME, kind: 'code', value: 'ABC234', at: ago(1) } });
  assert.equal(r.status, 401);
});

test('off, optional and required', async () => {
  const t = await setup('optional');
  const m = await t.openClass({ mode: 'qr', code_too: '1' });
  assert.match((await t.student.go('/q/' + (await m.token()))).text, /You are checked in[\s\S]*Secure this phone/);
  assert.equal((await t.row('SELECT passkey_id FROM checkins WHERE meeting_id = ?', m.id)).passkey_id, null);
  await t.enrol(t.student, t.phone);
  await t.env.DB.prepare('DELETE FROM checkins WHERE meeting_id = ?').bind(m.id).run();
  assert.match((await t.student.go('/q/' + (await m.token()))).text, /Unlock to check in[\s\S]*Check in without unlocking/);
  assert.match((await t.student.go('/q/done', { method: 'POST', form: { skip: '1' } })).text, /You are checked in/);
  await t.env.DB.prepare('DELETE FROM checkins WHERE meeting_id = ?').bind(m.id).run();
  // Only the HOD or an administrator changes the setting.
  assert.equal((await t.lecturer.req(`${S}/settings`, { method: 'POST', form: { action: 'checkin', passkey_mode: 'off' } })).status, 403);
  await t.hod.req(`${S}/settings`, { method: 'POST', form: { action: 'checkin', passkey_mode: 'required' } });
  await t.student.go('/q/' + (await m.token()));
  assert.match((await t.student.req('/q/done', { method: 'POST', form: { skip: '1' } })).text, /Unlock to check in/);
  assert.match((await t.send(t.student, { code: m.code })).error, /needs a phone unlock/);
  await t.hod.req(`${S}/settings`, { method: 'POST', form: { action: 'checkin', passkey_mode: 'off' } });
  assert.match((await t.student.go('/q/' + (await m.token()))).text, /You are checked in/);
});

test('phone change: ask, approve, wait 7 days, then the old phone stops and a new one is secured', async () => {
  const t = await setup('required');
  await t.enrol(t.student, t.phone);
  const ask = () => t.student.req('/me/passkey', { method: 'POST', form: { action: 'change', reason: 'Bought a new phone' } });
  assert.match(msg(await ask()), /Request sent/);
  assert.match(msg(await ask()), /already asked/);
  const m = await t.openClass({ mode: 'code' });
  const sign = () => t.phone.checkin({ kind: 'code', value: m.code, person: ME });
  assert.equal((await t.send(t.student, sign())).ok, true, 'the old phone works until a decision');
  await t.env.DB.prepare('DELETE FROM checkins WHERE meeting_id = ?').bind(m.id).run();
  assert.equal((await t.lecturer.req(`${S}/phones`)).status, 403);
  assert.match((await t.hod.req(`${S}/phones`)).text, /Phones secured<\/div><div class="v">1<[\s\S]*Bought a new phone/);
  assert.match(msg(await t.hod.req(`${S}/phones`, { method: 'POST', form: { action: 'approve', person: ME } })), /Approved/);
  assert.match((await t.send(t.student, sign())).error, /waiting until/);
  assert.match((await t.enrol(t.student, makePhone(ORIGIN))).error, /from/);
  assert.match((await t.lecturer.req(`${S}/meetings/${m.id}`)).text, /phone change pending/);
  // Seven days later.
  await t.env.DB.prepare('UPDATE phone_requests SET effective_at = ?').bind(ago(1)).run();
  assert.match((await t.send(t.student, sign())).error, /no longer registered/);
  const next = makePhone(ORIGIN);
  assert.equal((await t.enrol(t.student, next)).ok, true);
  assert.equal((await t.send(t.student, next.checkin({ kind: 'code', value: m.code, person: ME }))).ok, true);
  for (const a of ['phone.request', 'phone.approve', 'passkey.revoke']) assert.ok(await t.row('SELECT 1 FROM audit WHERE action = ?', a), a);
});

test('waiving the wait needs a reason and is recorded; rejecting keeps the old phone', async () => {
  const t = await setup();
  await t.enrol(t.student, t.phone);
  await t.student.req('/me/passkey', { method: 'POST', form: { action: 'change', reason: 'Cracked screen' } });
  await t.hod.req(`${S}/phones`, { method: 'POST', form: { action: 'reject', person: ME } });
  assert.equal((await t.row('SELECT status FROM passkeys')).status, 'active');
  assert.match(msg(await t.hod.req(`${S}/phones`, { method: 'POST', form: { action: 'waive', person: ME, reason: '' } })), /write why/);
  assert.match(msg(await t.hod.req(`${S}/phones`, { method: 'POST', form: { action: 'waive', person: ME, reason: 'Stolen during exams' } })), /can secure a new phone now/);
  const pk = await t.row('SELECT * FROM passkeys');
  assert.equal(pk.status, 'revoked'); assert.equal(pk.revoke_reason, 'Stolen during exams'); assert.equal(pk.revoked_by, 'demo-hod');
  assert.match((await t.hod.req(`${S}/phones?student=${ME}`)).text, /Stolen during exams/);
  assert.equal((await t.enrol(t.student, makePhone(ORIGIN))).ok, true);
});

test('typed codes are off beside the QR unless the lecturer allows them: this class, some days, or a small class', async () => {
  const t = await setup();
  const m = await t.openClass();
  assert.match((await t.send(t.student, { code: m.code })).error, /Typed codes are off/);
  assert.ok(!(await t.lecturer.req(`${S}/meetings/${m.id}/live`)).text.includes(m.code));
  assert.equal((await t.student.req(`${S}/meetings/${m.id}/code`, { method: 'POST', form: { on: '1' } })).status, 403);
  await t.lecturer.req(`${S}/meetings/${m.id}/code`, { method: 'POST', form: { on: '1' } });
  assert.equal((await t.send(t.student, { code: m.code })).ok, true);
  const quick = async () => { const r = await t.lecturer.req(`${S}/courses/9203/checkin`, { method: 'POST' }); return (await t.row('SELECT code_ok FROM meetings WHERE id = ?', Number(/meetings\/(\d+)/.exec(r.location)[1]))).code_ok; };
  const set = (form) => t.lecturer.req(`${S}/courses/9203/codes`, { method: 'POST', form });
  assert.equal(await quick(), 0);
  assert.match(msg(await set({ days: '7', small: '0' })), /on for CSC 301 until/);
  assert.equal(await quick(), 1);
  await set({ days: '0', small: '39' });
  assert.equal(await quick(), 0, '40 students is not a class of 39');
  await set({ days: '0', small: '40' });
  assert.equal(await quick(), 1);
  assert.match(msg(await set({ days: '5', small: '0' })), /Error/);
  assert.equal((await t.student.req(`${S}/courses/9203/codes`, { method: 'POST', form: { days: '7' } })).status, 403);
});

test('register: everyone or chosen names, any class size; a scan made meanwhile is kept; names are recorded', async () => {
  const t = await setup();
  const m = await t.openClass();
  await t.student.go('/q/' + (await m.token()));          // scanned after the lecturer opened the register page
  await t.lecturer.req(`${S}/meetings/${m.id}`, { method: 'POST', form: { present: ['demo-student-2'] } });
  assert.equal((await t.row('SELECT COUNT(*) AS n FROM checkins WHERE meeting_id = ?', m.id)).n, 2);
  assert.match((await t.row("SELECT detail FROM audit WHERE action = 'register.edit' ORDER BY id DESC")).detail, /present: CSC\//);
  // 40 students marked at once stays under the 50-query limit (checked on every request above).
  await t.lecturer.req(`${S}/meetings/${m.id}`, { method: 'POST', form: { action: 'all' } });
  assert.equal((await t.row('SELECT COUNT(*) AS n FROM checkins WHERE meeting_id = ?', m.id)).n, 40);
});

test('phone names, the offline page and no biometric fields in the database', async () => {
  assert.equal(deviceLabel('Mozilla/5.0 (Linux; Android 14; TECNO KJ5 Build/UP1A) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36'), 'TECNO KJ5 · Chrome');
  assert.equal(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605 Version/18.1 Mobile Safari/604.1'), 'iPhone · Safari');
  const t = await setup();
  const off = await t.browser().req('/checkin/offline');
  assert.equal(off.status, 200); assert.match(off.text, /offline-unlock/);
  const schema = t.env.DB.raw.prepare('SELECT group_concat(sql) AS s FROM sqlite_master').get().s.replace(/--.*/g, '');
  assert.ok(!/fingerprint|biometric|face/i.test(schema));
});
