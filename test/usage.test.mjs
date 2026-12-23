// Staying inside the free plan, departments' own backups, and clearing old registers.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { makeD1 } from './d1-shim.mjs';
import { signSession, upsertPerson } from '../src/auth.js';
import { hourly, refusal, LIMITS } from '../src/usage.js';
import { DEPT_TABLES } from '../src/deptbackup.js';
import { saveSite, restoreSite, readZip } from '../public/backup.js';

const O = 'https://x.example', quiet = () => {};
// The test database, answering with the costs Cloudflare would report.
function metered(cost) {
  const db = makeD1(), meta = (r) => ({ ...r, meta: { ...r.meta, rows_read: cost.reads, rows_written: r.meta ? cost.writes : 0, size_after: cost.bytes } });
  const wrap = (st) => ({ st, bind: (...a) => wrap(st.bind(...a)), all: async () => meta(await st.all()), run: async () => meta(await st.run()), first: (c) => st.first(c) });
  return { raw: db.raw, prepare: (s) => wrap(db.prepare(s)), batch: async (l) => (await db.batch(l.map((x) => x.st))).map(meta) };
}
async function site() {
  const cost = { reads: 1, writes: 1, bytes: 1e6 };
  const env = { DB: metered(cost), DEMO_MODE: '0', FREE_PLAN: '1', USAGE_STATE: {}, OWNER_EMAILS: 'owner@example.com' }, raw = env.DB.raw;
  const id = {}, cookie = {};
  for (const w of ['owner', 'hod', 'admin', 'lect', 'stud', 'other']) { id[w] = await upsertPerson(env, { email: `${w}@example.com`, name: `Person ${w}` }); cookie[w] = `erionka_session=${await signSession(env, id[w])}`; }
  const at = '2026-01-01T09:00:00.000Z';
  raw.exec(['a', 'b'].map((a, i) => `INSERT INTO accounts (id, slug, name, kind, join_code, created_at) VALUES ('${a}', 'dept-${a}', 'Department ${a}', 'department', 'J${a}', '${at}');
    INSERT INTO semesters (id, account_id, session_label, name, lectures_start, lectures_end, exams_start, exams_end, results_due, created_at) VALUES (${i * 2 + 1}, '${a}', '2025', 'Old', '2025-01-01', '2025-04-01', '2025-04-02', '2025-05-01', '2025-06-01', 'x'), (${i * 2 + 2}, '${a}', '2099', 'New', '2025-09-01', '2099-04-01', '2099-04-02', '2099-05-01', '2099-06-01', 'x');
    INSERT INTO courses (id, account_id, semester_id, code, title, level) VALUES (${i * 2 + 1}, '${a}', ${i * 2 + 1}, 'OLD 101', 'Old', 100), (${i * 2 + 2}, '${a}', ${i * 2 + 2}, 'NEW 101', 'New', 100);`).join('\n'));
  const role = (w, a, r) => raw.exec(`INSERT INTO roles (person_id, account_id, role, created_at) VALUES ('${id[w]}', '${a}', '${r}', '${at}')`);
  role('hod', 'a', 'hod'); role('admin', 'a', 'admin'); role('lect', 'a', 'lecturer'); role('stud', 'a', 'student'); role('other', 'b', 'hod');
  raw.exec(`INSERT INTO students (account_id, person_id, matric, level) VALUES ('a', '${id.stud}', '=1+1', 100); INSERT INTO registrations (course_id, person_id, account_id) VALUES (1, '${id.stud}', 'a'), (2, '${id.stud}', 'a')`);
  for (let i = 0; i < 25; i++) for (const [c, a] of [[1, 'a'], [2, 'a'], [3, 'b']]) {
    const m = raw.prepare(`INSERT INTO meetings (account_id, course_id, code, opens_at, closes_at, created_by, created_at) VALUES (?, ?, 'ABC234', '2025-02-01T09:00:00.000Z', '2025-02-01T10:00:00.000Z', ?, ?)`).run(a, c, id.lect, at);
    raw.prepare("INSERT INTO checkins (meeting_id, person_id, account_id, at, received_at) VALUES (?, ?, ?, '2025-02-01T09:05:00.000Z', '2025-02-01T09:05:00.000Z')").run(m.lastInsertRowid, id.stud, a);
  }
  const call = (as, path, body, isForm) => worker.fetch(new Request(O + path, { method: body ? 'POST' : 'GET', headers: { origin: O, cookie: cookie[as] }, body: body && (isForm ? new URLSearchParams(body) : JSON.stringify(body)) }), env);
  const apiFor = (as, base) => async (q, body) => { const r = await call(as, base + (q || ''), body); if (!(r.headers.get('content-type') || '').includes('json')) throw new Error(`${r.status}`); return r.json(); };
  const use = (o) => { env.USAGE_STATE = {}; raw.exec("DELETE FROM usage_days"); raw.prepare('INSERT INTO usage_days (day, reads, writes, requests) VALUES (?, ?, ?, ?)').run(new Date().toISOString().slice(0, 10), o.reads || 0, o.writes || 0, o.requests || 0); };
  return { env, raw, id, cost, call, use, api: apiFor('hod', '/a/dept-a/backup/data'), ownerApi: apiFor('owner', '/owner/backup'), n: (sql) => raw.prepare(`SELECT COUNT(*) AS n FROM ${sql}`).get().n };
}

test('use is counted and shared, and the owner is told once at each step', async () => {
  const s = await site();
  s.cost.reads = 1000;
  await s.call('hod', '/a/dept-a');
  const row = () => s.raw.prepare('SELECT * FROM usage_days').get();
  assert.ok(row().reads > 1000 && row().requests >= 1, JSON.stringify(row()));
  s.use({ reads: 3.6e6 });
  await s.call('hod', '/a/dept-a'); s.env.USAGE_STATE = {}; await s.call('hod', '/a/dept-a');
  assert.equal(s.n('owner_notices'), 1);
  assert.match(await (await s.call('owner', '/me')).text(), /70% used/);
  const page = await (await s.call('owner', '/owner?tab=usage')).text();
  assert.match(page, /Records read today[\s\S]+Department a[\s\S]+Not saved yet/);
  assert.equal((await s.call('hod', '/owner?tab=usage')).status, 403);
});

test('near a daily limit: heavy pages rest first, class check-ins go on longest, then all rests with no database use', async () => {
  const s = await site();
  s.use({ writes: 0.81 * LIMITS.writes });
  assert.equal((await s.call('hod', '/a/dept-a/reports')).status, 503);
  assert.equal((await s.call('hod', '/a/dept-a')).status, 200);
  s.use({ writes: 0.91 * LIMITS.writes });
  assert.equal((await s.call('hod', '/a/dept-a')).status, 503);
  assert.notEqual((await s.call('stud', '/checkin')).status, 503);
  assert.notEqual((await s.call('lect', '/a/dept-a/meetings/1')).status, 503);
  assert.equal((await s.call('owner', '/owner?tab=usage')).status, 200);
  s.use({ requests: 0.99 * LIMITS.requests });
  await s.call('stud', '/checkin');
  const before = s.env.USAGE_STATE.more.reads, r = await s.call('stud', '/api/checkin', { code: 'ABC234' });
  assert.equal(r.status, 503); assert.ok(Number(r.headers.get('retry-after')) > 0); assert.equal((await r.json()).ok, false);
  assert.equal(s.env.USAGE_STATE.more.reads, before);
  s.env.FREE_PLAN = '0';
  assert.equal((await s.call('hod', '/a/dept-a')).status, 200);
});

test('if Cloudflare refuses first, people see the resting page, not an error', async () => {
  const s = await site(), real = s.env.DB;
  s.env.DB = { prepare: () => { const f = async () => { throw new Error("D1_ERROR: Your account has exceeded D1's free tier daily row read limit."); }; const st = { bind: () => st, all: f, run: f, first: f }; return st; }, batch: real.batch };
  assert.equal((await s.call('hod', '/a/dept-a')).status, 503);
});

test('storage filling up asks every department for a backup; heads must save it before other pages open', async () => {
  const s = await site();
  assert.equal((await s.call('hod', '/a/dept-a')).status, 200);
  s.env.USAGE_STATE = {}; s.cost.bytes = 0.71 * LIMITS.bytes;
  await s.call('stud', '/a/dept-a');
  assert.deepEqual([s.n("notifications WHERE account_id = 'a'"), s.n("notifications WHERE account_id = 'b'"), s.n('owner_notices')], [2, 1, 1]);
  for (const w of ['hod', 'admin']) assert.equal((await s.call(w, '/a/dept-a/people')).headers.get('location'), '/a/dept-a/backup', w);
  assert.equal((await s.call('hod', '/a/dept-a/meetings/1')).status, 200, 'running a class still works');
  for (const w of ['lect', 'stud', 'owner']) assert.equal((await s.call(w, '/a/dept-a')).status, 200, w);
  assert.match(await (await s.call('hod', '/a/dept-a/backup')).text(), /to carry on/);
  const { at } = await saveSite(s.api, quiet);
  await s.api(null, { saved: at, records: 1 });
  s.raw.exec("UPDATE accounts SET exported_at = '2098-01-01' WHERE id = 'a'");
  assert.equal((await s.call('admin', '/a/dept-a/people')).status, 200);
  s.env.USAGE_STATE = {}; await s.call('stud', '/a/dept-a');
  assert.equal(s.n('owner_notices'), 1, 'asked once');
  assert.ok(refusal(new Request(O + '/new', { method: 'POST' }), { bytes: 0.91 * LIMITS.bytes }));
  assert.equal(refusal(new Request(O + '/api/checkin', { method: 'POST' }), { bytes: 0.91 * LIMITS.bytes }), null);
});

test('a department backup holds that department only; others cannot take it', async () => {
  const s = await site();
  for (const [w, d] of [['lect', 'a'], ['stud', 'a'], ['hod', 'b'], ['other', 'a']]) for (const p of ['/backup', '/backup/data', '/backup/data?table=people']) assert.equal((await s.call(w, `/a/dept-${d}${p}`)).status, 403, w + p);
  for (const t of ['settings', 'passkeys', 'audit', 'notifications', 'sqlite_master']) assert.equal((await s.call('hod', `/a/dept-a/backup/data?table=${t}`)).status, 400, t);
  const { blob, counts } = await saveSite(s.api, quiet), files = await readZip(blob), text = {};
  for (const [name, lines] of files) { text[name] = ''; for await (const l of lines()) text[name] += l + '\n'; }
  assert.deepEqual([counts.accounts, counts.meetings, counts.checkins, counts.people], [1, 50, 50, 4]);
  assert.doesNotMatch(Object.values(text).join(''), /dept-b|Department b|other@example/);
  assert.match(text['students.csv'], /'=1\+1,Person stud/, 'a formula in a name does not run in Excel');
  assert.equal(text['attendance.csv'].trim().split('\n').length, 51);
});

test('paging through more than one page misses and repeats nothing', async () => {
  const s = await site();
  s.raw.exec("INSERT INTO people (id, email, name, created_at) WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 700) SELECT 'p' || i, 'p' || i || '@example.com', 'P', '2026' FROM n");
  s.raw.exec("INSERT INTO registrations (course_id, person_id, account_id) SELECT c.id, p.id, 'a' FROM courses c, people p WHERE c.account_id = 'a' AND p.id LIKE 'p%' AND length(p.id) < 5; INSERT INTO checkins (meeting_id, person_id, account_id, at, received_at) SELECT m.id, p.id, 'a', 'x', 'x' FROM meetings m, people p WHERE m.account_id = 'a' AND m.id < 20 AND p.id LIKE 'p%' AND length(p.id) < 5");
  const { counts } = await saveSite(s.api, quiet);
  assert.deepEqual([counts.registrations, counts.checkins, counts.people], [s.n("registrations WHERE account_id = 'a'"), s.n("checkins WHERE account_id = 'a'"), 704]);
  assert.ok(counts.checkins > 5000);
});

test('clearing: only after a backup, only finished semesters, only that department; the owner can put it back', async () => {
  const s = await site();
  assert.equal((await s.call('hod', '/a/dept-a/backup/data', { clear: 'CLEAR' })).status, 409);
  const { blob, at } = await saveSite(s.api, quiet);
  assert.ok((await s.api(null, { saved: at })).ok);
  assert.equal((await s.call('lect', '/a/dept-a/backup/data', { clear: 'CLEAR' })).status, 403);
  assert.equal((await s.call('hod', '/a/dept-a/backup/data', { clear: 'yes' })).status, 400);
  assert.ok((await s.api(null, { clear: 'CLEAR' })).ok);
  assert.match(await (await s.call('hod', '/a/dept-a/backup')).text(), /25 classes are left/);
  s.use({ writes: 0.85 * LIMITS.writes });
  await hourly(s.env);
  assert.equal(s.n('meetings'), 75, 'waits when the day is nearly used up');
  s.use({});
  await hourly(s.env); await hourly(s.env);
  assert.deepEqual([1, 2, 3].map((c) => s.n(`meetings WHERE course_id = ${c}`)), [0, 25, 25]);
  assert.deepEqual([s.n('checkins'), s.n('registrations'), s.n('accounts WHERE clear_before IS NOT NULL')], [50, 2, 0]);
  await restoreSite(blob, 'add', s.ownerApi, quiet);
  assert.deepEqual([s.n('meetings'), s.n('checkins')], [75, 75]);
  await hourly(s.env);
  assert.equal(s.n('meetings'), 75, 'what was put back stays');
});

test('a changed department file cannot reach other departments or other people’s details', async () => {
  const s = await site(), { site: id } = await s.ownerApi('');
  const send = (o) => s.ownerApi(null, { site: id, mode: 'replace', account: 'a', ...o });
  await send({ table: 'roles', columns: ['person_id', 'account_id', 'role', 'created_at'], rows: [[s.id.stud, 'b', 'hod', 'x']] });
  await send({ table: 'accounts', columns: ['id', 'slug', 'name', 'kind', 'join_code', 'created_at'], rows: [['b', 'dept-b', 'Taken', 'department', 'X', 'x']] });
  await send({ table: 'people', columns: ['id', 'email', 'name', 'created_at'], rows: [[s.id.owner, 'thief@example.com', 'T', 'x']] });
  assert.equal(s.n("roles WHERE account_id = 'b'"), 1);
  assert.equal(s.n("accounts WHERE name = 'Taken'"), 0);
  assert.equal(s.n("people WHERE email = 'thief@example.com'"), 0);
});

test('the owner can ask every department; nothing is asked while the cap is off', async () => {
  const s = await site();
  assert.equal((await s.call('owner', '/owner', { action: 'ask' }, true)).status, 303);
  assert.equal((await s.call('other', '/a/dept-b')).headers.get('location'), '/a/dept-b/backup');
  assert.match(await (await s.call('owner', '/owner?tab=usage')).text(), /Must save a backup[\s\S]+mailto:/);
  assert.ok(DEPT_TABLES.length > 10);
});

test('notices are emailed to the owners; an address that is refused stops nothing', async () => {
  const s = await site(), sent = [];
  Object.assign(s.env, { MAIN_HOST: 'x.example', OWNER_EMAILS: 'owner@example.com, second@example.com', EMAIL: { send: async (m) => { if (m.to.startsWith('second')) throw Object.assign(new Error('no'), { code: 'E_RECIPIENT_PLAN_RESTRICTED' }); sent.push(m); } } });
  s.use({ reads: 3.6e6 });
  await s.call('hod', '/a/dept-a'); await s.call('hod', '/a/dept-a');
  assert.deepEqual([sent.length, sent[0].to, sent[0].from.email], [1, 'owner@example.com', 'notices@x.example']);
  assert.match(sent[0].text, /70% used[\s\S]+https:\/\/x\.example\/owner\?tab=usage/);
  await s.call('owner', '/owner', { action: 'ask' }, true);
  assert.deepEqual([sent.length, s.n('owner_notices')], [2, 2]);
  assert.match(decodeURIComponent((await s.call('owner', '/owner', { action: 'test-email' }, true)).headers.get('location')), /sent to 1 owner address/);
  assert.equal((await s.call('hod', '/owner', { action: 'test-email' }, true)).status, 403);
  assert.equal(sent.length, 3);
});
