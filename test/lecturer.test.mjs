// Lecturers changing phones on their own courses, fixed QR codes, course tabs, the grouped menu, and the owner-only demo.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { makeD1 } from './d1-shim.mjs';
import { signSession, upsertPerson } from '../src/auth.js';
import { ensureDemo } from '../src/demo.js';
import { checkToken, qrSig, windowOf } from '../src/qr.js';

const ORIGIN = 'https://erionka.example.workers.dev';
const S = '/a/demo-computer-science';

function setup(extra = {}) {
  const env = { DB: makeD1(), DEMO_MODE: '1', OWNER_EMAILS: 'owner@example.com', ...extra };
  const browser = () => {
    const jar = new Map();
    const req = async (path, { form } = {}) => {
      const h = new Headers({ origin: ORIGIN });
      if (jar.size) h.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
      env.DB.queries = 0;
      const res = await worker.fetch(new Request(ORIGIN + path, { method: form ? 'POST' : 'GET', headers: h, body: form ? new URLSearchParams(form) : undefined, redirect: 'manual' }), env);
      if (path !== '/auth/demo') assert.ok(env.DB.queries < 50, `${path} used ${env.DB.queries} queries`);
      for (const c of res.headers.getSetCookie()) {
        const kv = c.split(';')[0], i = kv.indexOf('=');
        if (/max-age=0\b/i.test(c)) jar.delete(kv.slice(0, i)); else jar.set(kv.slice(0, i), kv.slice(i + 1));
      }
      return { status: res.status, text: await res.text(), location: res.headers.get('location') };
    };
    const google = async (email) => { jar.clear(); jar.set('erionka_session', await signSession(env, await upsertPerson(env, { email, name: email }))); };
    return { jar, req, google, demo: (as) => req('/auth/demo', { form: { as } }) };
  };
  const row = (sql, ...a) => env.DB.prepare(sql).bind(...a).first();
  const run = (sql, ...a) => env.DB.prepare(sql).bind(...a).run();
  return { env, browser, row, run };
}
const msg = (r) => decodeURIComponent((/[?&]msg=([^&]*)/.exec(r.location || '') || [])[1] || '');

test('a lecturer changes phones for students on their own courses only', async () => {
  const t = setup();
  const lec = t.browser(), stu = t.browser();
  await lec.demo('lecturer'); await stu.demo('student');
  const secure = (id) => t.run("INSERT INTO passkeys (person_id, credential_id, public_key, rp_id, created_at) VALUES (?, ?, 'k', 'x', ?)", id, 'c-' + id, new Date().toISOString());
  await secure('demo-student-1');
  await stu.req('/me/passkey', { form: { action: 'change', reason: 'Bought a new phone' } });
  assert.ok(await t.row("SELECT 1 FROM notifications WHERE person_id = 'demo-lecturer' AND kind = 'phone'"), 'the course lecturer is told');
  assert.ok(await t.row("SELECT 1 FROM notifications WHERE person_id = 'demo-hod' AND kind = 'phone'"));
  assert.match((await lec.req(`${S}/phones`)).text, /Bought a new phone/);
  assert.match(msg(await lec.req(`${S}/phones`, { form: { action: 'approve', person: 'demo-student-1' } })), /Approved/);
  assert.match(msg(await lec.req(`${S}/phones`, { form: { action: 'waive', person: 'demo-student-1', reason: '' } })), /write why/);
  assert.match(msg(await lec.req(`${S}/phones`, { form: { action: 'waive', person: 'demo-student-1', reason: 'Phone stolen' } })), /can secure a new phone now/);
  assert.equal((await t.row('SELECT revoked_by FROM passkeys')).revoked_by, 'demo-lecturer');
  // A student who is on none of this lecturer's courses.
  await secure('demo-student-2');
  await t.run("INSERT INTO phone_requests (account_id, person_id, reason, requested_at) VALUES ('demo-account', 'demo-student-2', 'Other course', 'x')");
  await t.run("DELETE FROM registrations WHERE person_id = 'demo-student-2' AND course_id NOT IN (SELECT id FROM courses WHERE lecturer_id = 'demo-hod')");
  await t.run("DELETE FROM course_staff WHERE person_id = 'demo-lecturer'");
  assert.doesNotMatch((await lec.req(`${S}/phones`)).text, /Other course|CSC\/2024\/002/);
  assert.equal((await lec.req(`${S}/phones?student=demo-student-2`)).status, 404);
  for (const action of ['approve', 'waive']) assert.equal((await lec.req(`${S}/phones`, { form: { action, person: 'demo-student-2', reason: 'Trying it on' } })).status, 404);
  assert.equal((await t.row("SELECT status FROM passkeys WHERE person_id = 'demo-student-2'")).status, 'active');
  // Teaching it as an added lecturer is enough; a past semester is not.
  await t.run("INSERT INTO course_staff (course_id, person_id, account_id, role) SELECT course_id, 'demo-lecturer', 'demo-account', 'lecturer' FROM registrations WHERE person_id = 'demo-student-2' LIMIT 1");
  assert.equal((await lec.req(`${S}/phones?student=demo-student-2`)).status, 200);
  await t.run("UPDATE semesters SET results_due = '2020-01-01'");
  assert.doesNotMatch((await lec.req(`${S}/courses/9203?tab=students`)).text, /phones\?student=/);
  assert.equal((await lec.req(`${S}/phones?student=demo-student-2`)).status, 404);
});

test('QR code: changing by default; a fixed one works until check-in closes, and neither passes as the other', async () => {
  const t = setup();
  const lec = t.browser(); await lec.demo('lecturer');
  const open = async (mode) => {
    const r = await lec.req(`${S}/courses/9203/attendance`, { form: { mode, minutes: '30' } });
    return t.row('SELECT * FROM meetings WHERE id = ?', Number(/meetings\/(\d+)/.exec(r.location)[1]));
  };
  const token = async (m, w) => `${m.id}.${w}.${await qrSig(m.secret, m.id, w)}`;
  const moving = await open('qr'), fixed = await open('fixed');
  const now = Date.now(), later = now + 25 * 60e3;
  assert.deepEqual([moving.qr_static, fixed.qr_static], [0, 1]);
  assert.ok((await checkToken(t.env, await token(moving, windowOf(now)), now)).meeting);
  assert.match((await checkToken(t.env, await token(moving, windowOf(now)), later)).error, /expired/);
  assert.match((await checkToken(t.env, await token(moving, 0), now)).error, /expired/);
  assert.ok((await checkToken(t.env, await token(fixed, 0), later)).meeting);
  assert.match((await checkToken(t.env, await token(fixed, windowOf(now)), now)).error, /expired/);
  assert.match((await checkToken(t.env, await token(fixed, 0), now + 31 * 60e3)).error, /closed/);
  assert.match((await checkToken(t.env, `${fixed.id}.0.${'0'.repeat(16)}`, now)).error, /not valid/);
  assert.match((await lec.req(`${S}/meetings/${fixed.id}/live`)).text, /data-fixed="1"/);
  assert.match((await lec.req(`${S}/courses/9203`)).text, /Fixed QR code<\/td>/);
});

test('course page tabs: one section at a time; students see only theirs', async () => {
  const t = setup();
  const lec = t.browser(), stu = t.browser();
  await lec.demo('lecturer'); await stu.demo('student');
  const c = `${S}/courses/9203`;
  const seen = async (b, q) => { const h = (await b.req(c + q)).text; return { attendance: /Take attendance/.test(h), materials: /Reading: Process scheduling/.test(h), assessments: /CA test 1/.test(h), students: /CSC\/2024\/040/.test(h) }; };
  const only = (k) => ({ attendance: false, materials: false, assessments: false, students: false, [k]: true });
  assert.deepEqual(await seen(lec, ''), only('attendance'));
  for (const k of ['attendance', 'materials', 'assessments', 'students']) assert.deepEqual(await seen(lec, '?tab=' + k), only(k), k);
  assert.deepEqual(await seen(stu, '?tab=students'), only('assessments'));
  assert.match((await lec.req(`${c}/materials`, { form: { action: 'add', title: 'x', url: 'nope' } })).location, /tab=materials&msg=/);
  assert.match((await lec.req(`${c}/codes`, { form: { days: '1', small: '0' } })).location, /tab=attendance&msg=/);
});

test('menu: tabs that open, with the current page marked; skip link and previews', async () => {
  const t = setup();
  const lec = t.browser(), stu = t.browser();
  await lec.demo('lecturer'); await stu.demo('student');
  const l = (await lec.req(`${S}/courses`)).text, s = (await stu.req(`${S}/courses`)).text;
  for (const g of ['Teaching', 'Students', 'Records', 'Department']) assert.match(l, new RegExp(`</svg>${g}</summary>`));
  assert.match(l, /href="\/a\/demo-computer-science\/phones"/);
  assert.match(l, /courses" class="on" aria-current="page"/);
  assert.match(l, /<details name="menu" class="here" open><summary>.{0,300}Teaching<\/summary>/, 'the tab of the current page is open');
  assert.equal(l.match(/<details name="menu"[^>]* open>/g).length, 1);
  assert.match(s, /My record<\/summary>/);
  assert.doesNotMatch(s, /Department<\/summary>|\/phones"/);
  for (const p of ['/', '/guide', '/login', '/privacy']) {
    const h = (await t.browser().req(p)).text;
    assert.match(h, /<meta name="description" content="[^"]{50,}"/, p);
    assert.ok(h.includes(`property="og:image" content="${ORIGIN}/og.jpg"`), p);
    assert.match(h, /<body>\s*<a class="skip" href="#main">[\s\S]*<main id="main"/);
  }
  assert.doesNotMatch(l, /og:title/);
});

test('demo for the owner only: strangers cannot open, join, scan or keep using it', async () => {
  const t = setup({ DEMO_MODE: 'owner' });
  await ensureDemo(t.env);
  const out = t.browser(), stranger = t.browser(), old = t.browser();
  await stranger.google('someone@example.com');
  old.jar.set('erionka_session', await signSession(t.env, 'demo-hod'));   // signed in before the demo was closed
  for (const b of [out, stranger, old]) {
    assert.equal((await b.req('/demo')).status, 404);
    assert.equal((await b.demo('hod')).status, 404);
    assert.notEqual((await b.req(S)).status, 200);
    assert.doesNotMatch((await b.req('/')).text, /href="\/demo"/);
    assert.doesNotMatch((await b.req('/guide')).text, /Try it in the demo|Practising in the demo/);
  }
  assert.match(msg(await stranger.req('/join', { form: { code: 'DEMOJOIN', role: 'student', matric: 'X1', level: '300' } })), /no account has that join code/);
  // A forged or borrowed cookie does not open it.
  stranger.jar.set('erionka_demo', 'abc.def');
  assert.equal((await stranger.req('/demo')).status, 404);
  // The owner opens it, moves between people, and comes back.
  const owner = t.browser(); await owner.google('owner@example.com');
  assert.match((await owner.req('/')).text, /href="\/demo"/);
  assert.match((await owner.req('/owner')).text, /href="\/owner\?tab=demo"/);
  assert.match((await owner.req('/owner?tab=demo')).text, /Sign in as hod/);
  assert.match((await owner.req(S)).text, /<a href="\/demo">[^<]*<svg/);
  assert.notEqual((await stranger.req('/owner?tab=demo')).status, 200);
  assert.equal((await owner.demo('lecturer')).status, 303);
  const open = await owner.req(`${S}/courses/9203/attendance`, { form: { mode: 'fixed' } });
  const m = await t.row('SELECT * FROM meetings WHERE id = ?', Number(/meetings\/(\d+)/.exec(open.location)[1]));
  assert.equal((await owner.req(S)).status, 200);
  assert.equal((await owner.demo('student')).status, 303);
  assert.match((await owner.req('/demo')).text, /Back to my own account/);
  await stranger.req(`/q/${m.id}.0.${await qrSig(m.secret, m.id, 0)}`);
  assert.match((await stranger.req('/q/done')).text, /belongs to the demo/);
  await owner.demo('me');
  assert.equal((await owner.req('/owner')).status, 200);
  assert.equal(owner.jar.has('erionka_demo'), false);
  await owner.demo('hod'); await owner.req('/logout', { form: {} });
  assert.equal((await owner.req('/demo')).status, 404);
  // Someone who stops being an owner loses it, even with the cookie.
  await owner.google('owner@example.com'); await owner.demo('hod');
  t.env.OWNER_EMAILS = 'new@example.com';
  assert.equal((await owner.req('/demo')).status, 404);
});
