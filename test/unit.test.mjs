import test from 'node:test';
import assert from 'node:assert/strict';
import { findClashes, clashesFor } from '../src/timetable.js';
import { checkSemester } from '../src/account.js';
import { slugify, parseTime, fmtTime, html, esc } from '../src/util.js';
import { signSession, readSession, safeNext } from '../src/auth.js';
import { demoSql } from '../src/demo.js';
import { makeD1 } from './d1-shim.mjs';

const slot = (o) => ({ id: 1, day: 1, start_min: 480, end_min: 600, venue_id: 1, venue: 'LT1', lecturer_id: 'L1', level: 300, code: 'CSC 301', ...o });

test('timetable clashes: venue, lecturer and level, only when times overlap', () => {
  const a = slot({ id: 1 });
  assert.deepEqual(findClashes([a, slot({ id: 2, venue_id: 2, lecturer_id: 'L2', level: 200, code: 'X' })]), []);
  assert.deepEqual(findClashes([a, slot({ id: 2, start_min: 600, end_min: 660 })]), [], 'back-to-back is not a clash');
  assert.deepEqual(findClashes([a, slot({ id: 2, day: 2 })]), [], 'different day');
  const [c] = findClashes([a, slot({ id: 2, start_min: 540, end_min: 660, code: 'CSC 305' })]);
  assert.deepEqual(c.reasons, ['venue', 'lecturer', 'level']);
  const only = clashesFor(slot({ id: 0, venue_id: 9, lecturer_id: null, level: 100 }), [a, slot({ id: 3, level: 100, venue_id: 7, lecturer_id: 'L7', start_min: 500 })]);
  assert.equal(only.length, 1);
  assert.deepEqual(only[0].reasons, ['level']);
});

test('semester dates must run in order', () => {
  const good = { session_label: '2026/2027', name: 'First', lectures_start: '2027-01-11', lectures_end: '2027-04-09', exams_start: '2027-04-19', exams_end: '2027-04-30', results_due: '2027-05-14' };
  assert.equal(checkSemester(good), null);
  assert.match(checkSemester({ ...good, session_label: '2026' }), /2026\/2027/);
  assert.match(checkSemester({ ...good, exams_start: '2027-04-01' }), /Exams start cannot be before lectures end/);
  assert.match(checkSemester({ ...good, results_due: 'soon' }), /Results due/);
});

test('helpers', () => {
  assert.equal(slugify('Department of Computer Science University of Lagos'), 'department-of-computer-science-university-of-lagos');
  assert.equal(slugify('Department of Electrical and Electronics Engineering Ahmadu Bello University Zaria'), 'department-of-electrical-and-electronics-engineering-ahmadu');
  assert.equal(parseTime('08:30'), 510);
  assert.equal(parseTime('24:00'), null);
  assert.equal(fmtTime(510), '08:30');
  assert.equal(html`<b>${'<x>'}</b>`.toString(), '<b>&lt;x&gt;</b>');
  assert.equal(esc(`"'&`), '&quot;&#39;&amp;');
  assert.equal(safeNext('//evil.example'), '/me');
  assert.equal(safeNext('https://evil.example'), '/me');
  assert.equal(safeNext('/a/x'), '/a/x');
});

test('sessions: signed, tamper-proof, expire', async () => {
  const env = { DB: makeD1() };
  const t = await signSession(env, 'p1', 1000);
  assert.equal(await readSession(env, t, 2000), 'p1');
  assert.equal(await readSession(env, t, 1000 + 15 * 864e5), null, 'expired after 14 days');
  const [body, sig] = t.split('.');
  const forged = Buffer.from(JSON.stringify({ pid: 'someone-else', exp: 9e15 })).toString('base64url');
  assert.equal(await readSession(env, `${forged}.${sig}`, 2000), null);
  assert.equal(await readSession(env, `${body}.${sig[0] === "x" ? "y" : "x"}${sig.slice(1)}`, 2000), null);
  const env2 = { DB: makeD1() };
  assert.equal(await readSession(env2, t, 2000), null, 'another database has another secret');
});

test('demo seed fits the free plan: few statements, each under 100 KB, and it loads', async () => {
  const sqls = demoSql();
  assert.ok(sqls.length <= 20, `${sqls.length} statements`);
  for (const s of sqls) assert.ok(s.length < 100_000, `statement of ${s.length} bytes`);
  const db = makeD1();
  await db.batch(sqls.map((s) => db.prepare(s)));
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM students WHERE account_id = 'demo-account'").first()).n, 40);
});
