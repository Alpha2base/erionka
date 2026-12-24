// The whole site as a zip and back again, with the same code the owner's browser runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import worker from '../src/index.js';
import { makeD1 } from './d1-shim.mjs';
import { signSession, upsertPerson } from '../src/auth.js';
import { ensureDemo, ensureDemoExtras } from '../src/demo.js';
import { TABLES } from '../src/backup.js';
import { saveSite, restoreSite, zipWriter } from '../public/backup.js';

const O = 'https://x.example';
async function site({ demo = false } = {}) {
  const env = { DB: makeD1(), DEMO_MODE: 'owner', OWNER_EMAILS: 'owner@example.com' };
  if (demo) { await ensureDemo(env); await ensureDemoExtras?.(env); }
  const cookie = {};
  for (const w of ['owner', 'x']) cookie[w] = `erionka_session=${await signSession(env, await upsertPerson(env, { email: `${w}@example.com`, name: w }))}`;
  const call = (as, path, body) => worker.fetch(new Request(O + path, { method: body ? 'POST' : 'GET', headers: { origin: O, ...(as ? { cookie: cookie[as] } : {}) }, body: body && JSON.stringify(body) }), env);
  const api = async (q, body) => { const r = await call('owner', '/owner/backup' + (q || ''), body); if (!(r.headers.get('content-type') || '').includes('json')) throw new Error((await r.text()).match(/<p>([^<]+)/)[1]); return r.json(); };
  const rows = (t) => env.DB.raw.prepare(`SELECT * FROM ${t}`).all().map((r) => ({ ...r }));
  return { env, call, api, rows };
}
const quiet = () => {};
// A real department beside the demo one, with awkward text in it.
async function filled() {
  const s = await site({ demo: true });
  const at = '2026-10-01T09:00:00.000Z', own = s.rows('people').find((p) => p.email === 'owner@example.com').id;
  s.env.DB.raw.exec(`INSERT INTO accounts (id, slug, name, kind, join_code, created_at) VALUES ('real', 'real', 'Ẹ̀kọ́ "quotes", commas
and a new line', 'department', 'J', '${at}'); INSERT INTO people (id, email, name, created_at) VALUES ('s1', 's1@example.com', 'Student One', '${at}');
    INSERT INTO roles (person_id, account_id, role, created_at) VALUES ('${own}', 'real', 'hod', '${at}'), ('s1', 'real', 'student', '${at}'); INSERT INTO students (account_id, person_id, matric, level) VALUES ('real', 's1', 'M/1', 100);
    INSERT INTO courses (account_id, code, title, level, lecturer_id) VALUES ('real', 'ABC 101', 'First', 100, '${own}')`);
  return s;
}

test('every table is in the backup, except the ones named as left out', async () => {
  const { env } = await site();
  const all = env.DB.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((r) => r.name);
  assert.deepEqual(all.filter((t) => !TABLES.includes(t)), ['checkin_nonces', 'usage_days', 'owner_notices', 'tries']);
});

test('only the owner can download or upload; a department head or stranger cannot', async () => {
  const { call } = await filled();
  for (const who of [null, 'x']) {
    assert.equal((await call(who, '/owner/backup')).status, 403);
    assert.equal((await call(who, '/owner/backup?table=people')).status, 403);
    assert.equal((await call(who, '/owner/backup', { start: true })).status, 403);
  }
  assert.match(await (await call('owner', '/owner?tab=backup')).text(), /Download the whole site[\s\S]+src="\/backup\.js"/);
  assert.equal((await call('owner', '/owner/backup?table=sqlite_master')).status, 400);
});

test('a backup restores a new site exactly, and never carries the sign-in key', async () => {
  const from = await filled();
  const key = from.rows('settings').find((s) => s.key === 'session_secret').value;
  const { blob } = await saveSite(from.api, quiet);
  const dir = mkdtempSync(join(tmpdir(), 'bk-'));
  try {
    const f = join(dir, 'b.zip'); writeFileSync(f, Buffer.from(await blob.arrayBuffer()));
    assert.match(execFileSync('python3', ['-I', '-c', 'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); print(z.testzip(), len(z.namelist()))', f], { encoding: 'utf8' }), new RegExp(`None ${TABLES.length + 1}`), 'an ordinary zip program opens it');
    assert.doesNotMatch(execFileSync('python3', ['-I', '-c', 'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); print(z.read("data/settings.jsonl").decode())', f], { encoding: 'utf8' }), new RegExp(key));
  } finally { rmSync(dir, { recursive: true }); }

  const to = await site({ demo: true });   // its owner already signed in, so has another id there, and the demo is there too
  const toKey = to.rows('settings').find((s) => s.key === 'session_secret').value;
  const r = await restoreSite(blob, 'add', to.api, quiet);
  assert.deepEqual(r.skipped, []);
  const idOf = (s) => s.rows('people').find((p) => p.email === 'owner@example.com').id;
  for (const t of TABLES.filter((t) => !['settings', 'audit', 'meetings', 'people'].includes(t))) {
    const same = JSON.stringify(from.rows(t)).replaceAll(idOf(from), idOf(to));
    assert.equal(JSON.stringify(to.rows(t)), same, t);
  }
  assert.equal(to.rows('people').length, from.rows('people').length);
  assert.equal(to.rows('settings').find((s) => s.key === 'session_secret').value, toKey);
  assert.equal(to.env.DB.raw.prepare('PRAGMA foreign_key_check').all().length, 0);
  assert.equal((await restoreSite(blob, 'add', to.api, quiet)).skipped.length, 0, 'the same file can be sent again');
});

test('on the same site: missing records come back; edits are kept unless the owner asks for the old ones', async () => {
  const s = await filled(), raw = s.env.DB.raw;
  raw.exec("UPDATE meetings SET secret = 'qr-' || id");
  const { blob } = await saveSite(s.api, quiet), secrets = () => JSON.stringify(raw.prepare('SELECT id, secret FROM meetings').all());
  const qr = secrets();
  assert.match(qr, /qr-/);
  raw.exec("DELETE FROM courses WHERE account_id = 'real'; UPDATE students SET level = 200 WHERE person_id = 's1'; INSERT INTO venues (account_id, name) VALUES ('real', 'New hall')");
  const level = () => raw.prepare("SELECT level FROM students WHERE person_id = 's1'").get().level;
  await restoreSite(blob, 'add', s.api, quiet);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM courses WHERE account_id = 'real'").get().n, 1);
  assert.equal(level(), 200);
  await restoreSite(blob, 'replace', s.api, quiet);
  assert.equal(level(), 100);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM venues WHERE name = 'New hall'").get().n, 1, 'nothing newer is deleted');
  assert.equal(secrets(), qr, 'QR codes of classes already here keep working');
});

test('a backup from another site, a damaged file and any other zip are refused, and change nothing', async () => {
  const a = await filled(), b = await filled(), { blob } = await saveSite(a.api, quiet);
  const before = JSON.stringify(TABLES.filter((t) => t !== 'settings').map(b.rows));
  await assert.rejects(restoreSite(blob, 'replace', b.api, quiet), /another site/);
  const z = zipWriter(), e = z.entry('manifest.json'); await e.write('{"app":"other"}'); await e.close();
  await assert.rejects(restoreSite(z.finish(), 'add', b.api, quiet), /not an Erionka backup/);
  await assert.rejects(restoreSite(new Blob(['hello']), 'add', b.api, quiet), /not a zip/);
  assert.equal(JSON.stringify(TABLES.filter((t) => t !== 'settings').map(b.rows)), before);
  const { site: id } = await b.api('');
  const send = (o) => b.call('owner', '/owner/backup', { site: id, mode: 'add', ...o });
  assert.equal((await send({ table: 'people', columns: ['id) SELECT 1; --'], rows: [[1]] })).status, 400);
  await send({ table: 'settings', columns: ['key', 'value'], rows: [['session_secret', 'mine']], mode: 'replace' });
  assert.notEqual(b.rows('settings').find((s) => s.key === 'session_secret').value, 'mine');
  const orphan = await (await send({ table: 'checkins', columns: ['meeting_id', 'person_id', 'account_id', 'at', 'received_at'], rows: [[999999, 's1', 'real', 'x', 'x']] })).json();
  assert.deepEqual([orphan.ok, /not on this site/.test(orphan.error)], [false, true]);
});

test('the busiest queries go straight to one student’s or one department’s rows', async () => {
  const { env } = await site();
  const plan = (sql) => env.DB.raw.prepare('EXPLAIN QUERY PLAN ' + sql).all().map((r) => r.detail).join('; ');
  for (const sql of ['SELECT course_id FROM registrations WHERE account_id = ? AND person_id = ?', 'SELECT COUNT(*) FROM checkins WHERE person_id = ? AND account_id = ?', 'SELECT course_id, COUNT(*) FROM meetings WHERE account_id = ? GROUP BY course_id',
    'SELECT COUNT(*) FROM registrations WHERE course_id = ? AND +account_id = ?', 'SELECT m.course_id, COUNT(*) FROM meetings m CROSS JOIN checkins k ON k.meeting_id = m.id WHERE m.account_id = ? GROUP BY 1']) assert.doesNotMatch(plan(sql), /SCAN/, sql);
  assert.match(plan('SELECT COUNT(*) FROM registrations WHERE course_id = ? AND +account_id = ?'), /course_id=\?/);
});
