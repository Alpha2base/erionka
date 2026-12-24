// People accept departments, administrators guard administrators, late work is refused, and links cannot mislead.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { makeD1 } from './d1-shim.mjs';
import { signSession, upsertPerson, safeNext } from '../src/auth.js';

const O = 'https://erionka.com';
const ago = (h) => new Date(Date.now() - h * 36e5).toISOString();

async function setup() {
  const env = { DB: makeD1(), MAIN_HOST: 'erionka.com', OWNER_EMAILS: 'owner@example.com', SESSION_SECRET: 'test-key' };
  let busy = 0;
  const as = async (email, name = email) => {
    const id = await upsertPerson(env, { email, name });
    const s = { id, cookie: 'erionka_session=' + await signSession(env, id) };
    s.req = async (p, f, headers = {}) => {
      if (!busy++) env.DB.queries = 0;
      const alone = busy === 1;
      const r = await worker.fetch(new Request(O + p, { method: f ? 'POST' : 'GET', headers: { origin: O, cookie: s.cookie, ...headers }, body: f ? new URLSearchParams(f) : undefined, redirect: 'manual' }), env);
      if (alone && busy === 1) assert.ok(env.DB.queries < 50, `${p} used ${env.DB.queries} queries`);
      busy--;
      const to = r.headers.get('location') || '';
      return { status: r.status, to, msg: decodeURIComponent((/[?&]msg=([^&]*)/.exec(to) || [])[1] || ''), text: await r.text() };
    };
    return s;
  };
  const one = (sql, ...a) => env.DB.prepare(sql).bind(...a).first(), run = (sql, ...a) => env.DB.prepare(sql).bind(...a).run();
  const open = async (who, name) => { await who.req('/new', { kind: 'department', name, institution: 'Uni One' }); const a = await one('SELECT * FROM accounts WHERE name = ?', name); return { ...a, at: `/a/${a.slug}` }; };
  return { env, as, one, run, open };
}

test('where to go after sign-in: never another site, however the address is disguised', () => {
  for (const n of ['/\t/evil.example', '/\n/evil.example', '/\r/evil.example', '//evil.example', '/\\evil.example', '/\\\t/evil.example', '\t//evil.example', 'https://evil.example', '/ /evil.example', '', null]) {
    assert.equal(new URL(safeNext(n), O).origin, O, JSON.stringify(n));
    assert.equal(safeNext(n), '/me', JSON.stringify(n));
  }
  for (const n of ['/a/x', '/join?as=hod', '/q/done', '/me/passkey?next=%2Fq%2Fdone', '/a/x?msg=Saved.%20Done#y']) assert.equal(safeNext(n), n);
});

test('messages in the address show only when the site made them, for that person', async () => {
  const t = await setup();
  const a = await t.as('a@example.com'), b = await t.as('b@example.com');
  assert.doesNotMatch((await a.req('/me?msg=Call+this+number+now')).text, /Call this number/);
  const made = await a.req('/me/phone', { phone: 'nonsense' });
  assert.match(made.msg, /enter a phone number/);
  assert.match((await a.req(made.to)).text, /enter a phone number/);
  assert.doesNotMatch((await b.req(made.to)).text, /enter a phone number/, 'not when sent to someone else');
});

test('a stranger’s department cannot see or touch someone who has not accepted', async () => {
  const t = await setup();
  const hod = await t.as('hod@example.com'), victim = await t.as('victim@example.com', 'Victim Real Name'), bad = await t.as('stranger@example.com');
  const good = await t.open(hod, 'Good Dept'), fake = await t.open(bad, 'Fake Dept');
  await victim.req('/me/settings', { phone: '+234 803 555 0000', notify_via: 'app' });
  await t.run("INSERT INTO passkeys (person_id, credential_id, public_key, rp_id, created_at, device_label) VALUES (?, 'c', 'k', 'erionka.com', 'x', 'Victim phone')", victim.id);
  await t.run("INSERT INTO devices (id, person_id, status, created_at) VALUES ('d1', ?, 'active', 'x'), ('d2', ?, 'pending', 'x')", victim.id, victim.id);
  const paste = 'Matric\tName\tEmail\tLevel\nX1\tV\tvictim@example.com\t300\nX2\tNew Person\tnew@example.com\t300';
  assert.match((await bad.req(`${fake.at}/people`, { action: 'role', role: 'lecturer', email: 'victim@example.com', phone: '+234 111 111 1111' })).msg, /must accept first/);
  assert.match((await bad.req(`${fake.at}/import`, { kind: 'students', action: 'import', paste })).text, /must accept on My page first/);
  const sees = async () => (await Promise.all(['/people', '/staff', '/phones', `/phones?student=${victim.id}`].map((p) => bad.req(fake.at + p)))).map((r) => r.text).join('');
  assert.doesNotMatch(await sees(), /Victim Real Name|555 0000|Victim phone/);
  assert.equal(await t.one('SELECT 1 FROM roles WHERE person_id = ? AND account_id = ?', victim.id, fake.id), null);
  assert.equal((await bad.req(`${fake.at}/phones`, { action: 'waive', person: victim.id, reason: 'because' })).status, 404);
  assert.equal((await bad.req(`${fake.at}/devices`, { person: victim.id, device: 'd2', decision: 'approve' })).status, 404);

  assert.equal((await t.one("SELECT COUNT(*) AS n FROM roles WHERE role = 'student' AND account_id = ?", fake.id)).n, 1, 'a new imported student gets the student role');

  // Added before they ever signed in: the department has what it typed, and nothing more.
  const fresh = await t.as('new@example.com', 'New Person');
  await fresh.req('/me/phone', { phone: '+234 803 777 0000' });
  await t.run("INSERT INTO passkeys (person_id, credential_id, public_key, rp_id, created_at, device_label) VALUES (?, 'c2', 'k', 'erionka.com', 'x', 'Fresh phone')", fresh.id);
  assert.match((await bad.req(`${fake.at}/phones?student=${fresh.id}`)).text, /has not accepted/);
  assert.doesNotMatch((await bad.req(`${fake.at}/phones`)).text, /Fresh phone/);
  assert.match((await bad.req(`${fake.at}/phones`, { action: 'waive', person: fresh.id, reason: 'because' })).msg, /has not accepted/);
  assert.equal((await bad.req(`${fake.at}/devices`, { person: fresh.id, device: 'x', decision: 'approve' })).status, 403);
  assert.match((await fresh.req('/me/passkey', { action: 'change', reason: 'New phone' })).msg, /accept your department/);
  assert.equal((await t.one("SELECT COUNT(*) AS n FROM passkeys WHERE status = 'active'")).n, 2);

  // Each person answers for themselves only.
  const page = (await victim.req('/me')).text;
  assert.match(page, /Waiting for your answer/);
  const ids = [...page.matchAll(/name="invite" value="(\d+)"/g)].map((m) => m[1]);
  assert.equal(ids.length, 2);
  assert.match((await fresh.req('/me/departments', { invite: ids[0], action: 'accept' })).msg, /no longer open/);
  assert.match((await victim.req('/me/departments', { invite: ids[0], action: 'refuse' })).msg, /Refused/);
  assert.match((await victim.req('/me/departments', { invite: ids[1], action: 'accept' })).msg, /You are now in Fake Dept/);
  assert.equal((await t.one('SELECT matric FROM students WHERE person_id = ?', victim.id)).matric, 'X1');
  assert.match((await bad.req(`${fake.at}/phones`)).text, /Victim phone/, 'after accepting, the department helps with the phone');
  assert.match((await fresh.req('/me/departments', { account: fake.id, action: 'refuse' })).msg, /removed from Fake Dept/);
  assert.equal(await t.one('SELECT 1 FROM roles WHERE person_id = ?', fresh.id), null);
  assert.ok(good);
});

test('only an administrator adds or removes administrators and heads; the last one stays; removals are recorded', async () => {
  const t = await setup();
  const admin = await t.as('admin@example.com'), hod = await t.as('h2@example.com');
  const d = await t.open(admin, 'Good Dept');
  await admin.req(`${d.at}/people`, { action: 'role', role: 'hod', email: 'h2@example.com' });
  const inv = await t.one('SELECT id FROM invites');
  await hod.req('/me/departments', { invite: inv.id, action: 'accept' });
  for (const [role, email] of [['admin', 'h2@example.com'], ['hod', 'x@example.com'], ['admin', 'y@example.com']]) assert.match((await hod.req(`${d.at}/people`, { action: 'role', role, email })).msg, /only an administrator/i);
  const role = (id, r) => t.one('SELECT id FROM roles WHERE person_id = ? AND role = ? AND account_id = ?', id, r, d.id);
  // The form's own words about whose role it is are not believed.
  assert.match((await hod.req(`${d.at}/people`, { action: 'remove', role_id: (await role(admin.id, 'admin')).id, role: 'lecturer', person_id: 'x' })).msg, /only an administrator/i);
  assert.match((await admin.req(`${d.at}/people`, { action: 'remove', role_id: (await role(admin.id, 'admin')).id, role: 'lecturer', person_id: 'x' })).msg, /your own/);
  const owner = await t.as('owner@example.com');
  assert.match((await owner.req(`${d.at}/people`, { action: 'remove', role_id: (await role(admin.id, 'admin')).id })).msg, /only administrator/);
  assert.match((await hod.req(`${d.at}/people`, { action: 'role', role: 'lecturer', email: 'l@example.com' })).msg, /added/);
  assert.match((await admin.req(`${d.at}/people`, { action: 'remove', role_id: (await role(hod.id, 'hod')).id })).msg, /removed/);
  assert.match((await t.one("SELECT detail FROM audit WHERE action = 'role.remove'")).detail, /hod h2@example.com/);
});

test('quizzes close at the due time; typed codes count only while check-in is open', async () => {
  const t = await setup();
  const hod = await t.as('hod@example.com'), stu = await t.as('stu@example.com');
  const d = await t.open(hod, 'Good Dept');
  await t.run("INSERT INTO students (account_id, person_id, matric, level) VALUES (?, ?, 'M1', 300)", d.id, stu.id);
  await t.run("INSERT INTO roles (person_id, account_id, role, scope, created_at) VALUES (?, ?, 'student', '', 'x')", stu.id, d.id);
  await t.run("INSERT INTO courses (id, account_id, code, title, level, lecturer_id) VALUES (1, ?, 'CSC 301', 'OS', 300, ?)", d.id, hod.id);
  await t.run('INSERT INTO registrations (course_id, person_id, account_id) VALUES (1, ?, ?)', stu.id, d.id);
  const quiz = async (id, due, limit, started) => {
    await t.run("INSERT INTO assessments (id, account_id, course_id, kind, title, mode, published, due_at, time_limit_min, created_by, created_at) VALUES (?, ?, 1, 'quiz', 'Q', 'online', 1, ?, ?, ?, 'x')", id, d.id, due, limit, hod.id);
    await t.run("INSERT INTO questions (id, account_id, assessment_id, position, type, prompt, answer, points, required) VALUES (?, ?, ?, 1, 'short', '2+2', '\"4\"', 1, 1)", id, d.id, id);
    await t.run("INSERT INTO submissions (account_id, assessment_id, person_id, status, started_at) VALUES (?, ?, ?, 'started', ?)", d.id, id, stu.id, started);
    return (await stu.req(`${d.at}/assessments/${id}`, { action: 'submit', [`q${id}`]: '4' })).msg;
  };
  assert.match(await quiz(1, ago(120), null, ago(130)), /closed at its due time/);
  assert.equal((await t.one('SELECT status FROM submissions WHERE assessment_id = 1')).status, 'started');
  assert.match(await quiz(2, ago(1 / 60), null, ago(1)), /Handed in/, 'a minute for a slow connection');
  assert.match(await quiz(3, ago(0.25), 30, ago(0.4)), /Handed in/, 'a timed attempt keeps its own limit');
  assert.match(await quiz(4, ago(-1), null, ago(1)), /Handed in/);

  const meeting = (id, code, from, to) => t.run("INSERT INTO meetings (id, account_id, course_id, code, opens_at, closes_at, created_by, created_at, mode, code_ok) VALUES (?, ?, 1, ?, ?, ?, ?, 'x', 'code', 1)", id, d.id, code, from, to, hod.id);
  await meeting(1, 'ABC234', ago(5), ago(4)); await meeting(2, 'ABC235', ago(1), ago(-1));
  assert.match((await stu.req('/checkin', { code: 'ABC234', at: ago(4.5) })).msg, /not open/);
  assert.match((await stu.req('/checkin', { code: 'ABC235', at: ago(0.9) })).msg, /Checked in/);
  const k = await t.one('SELECT * FROM checkins');
  assert.equal(k.meeting_id, 2); assert.ok(Date.now() - Date.parse(k.at) < 60e3, 'counted when it arrived');
});

test('limits: departments opened and join codes tried', async () => {
  const t = await setup();
  const s = await t.as('s@example.com'), owner = await t.as('owner@example.com');
  const many = (who, n, f) => Promise.all(Array.from({ length: n }, (_, i) => f(who, i)));
  const opened = await many(s, 6, (w, i) => w.req('/new', { kind: 'department', name: 'Dept ' + i, institution: 'Uni' }));
  assert.equal(opened.filter((r) => /Account opened/.test(r.msg)).length, 3);
  const mine = await many(owner, 5, (w, i) => w.req('/new', { kind: 'department', name: 'Own ' + i, institution: 'Uni' }));
  assert.equal(mine.filter((r) => /Account opened/.test(r.msg)).length, 5);
  const tried = await many(s, 14, (w, i) => w.req('/join', { code: 'WRONG' + i, role: 'lecturer' }));
  assert.equal(tried.filter((r) => /no account has/.test(r.msg)).length, 10);
  assert.equal(tried.filter((r) => /too many tries/.test(r.msg)).length, 4);
});

test('signing out ends a copied session too', async () => {
  const t = await setup();
  const s = await t.as('s@example.com');
  const copy = s.cookie;
  assert.equal((await s.req('/me')).status, 200);
  await new Promise((r) => setTimeout(r, 5));
  await s.req('/logout', {});
  assert.match((await s.req('/me', null, { cookie: copy })).to, /^\/login/);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal((await (await t.as('s@example.com')).req('/me')).status, 200, 'signing in again works');
  assert.equal(await t.one("SELECT 1 FROM settings WHERE key = 'session_secret'"), null, 'with SESSION_SECRET set, no key is kept in the database');
});
