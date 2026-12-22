// The Reports dashboard: whose figures are sent, that they add up, and the files the browser writes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import worker from '../src/index.js';
import { makeD1 } from './d1-shim.mjs';
import { picturesPdf } from '../public/files.js';

const O = 'https://erionka.example.workers.dev', S = '/a/demo-computer-science';
const env = { DB: makeD1(), DEMO_MODE: '1' };
async function as(who) {
  const r = await worker.fetch(new Request(`${O}/auth/demo`, { method: 'POST', headers: { origin: O }, body: new URLSearchParams({ as: who }), redirect: 'manual' }), env);
  const cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  return async (path) => { env.DB.queries = 0; const res = await worker.fetch(new Request(O + path, { headers: { cookie } }), env); assert.ok(env.DB.queries < 50); return res; };
}

test('dashboard figures: staff only, own courses only, and they agree with the lists', async () => {
  const hod = await as('hod'), lec = await as('lecturer');
  const res = await hod(`${S}/reports?data=1`);
  assert.match(res.headers.get('content-type'), /json/);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const d = await res.json();
  assert.ok(d.courses.length > 3 && d.classes.length && d.marks.length);
  for (const [c, s] of d.results) assert.ok(d.courses[c] && d.students[s]);
  const present = (await env.DB.prepare("SELECT COUNT(*) AS n FROM checkins WHERE account_id = 'demo-account'").first()).n;
  assert.equal(d.classes.reduce((n, m) => n + m.n, 0), present);
  assert.equal(d.checkins.reduce((n, k) => n + k.n, 0), present);
  const mine = await (await lec(`${S}/reports?data=1`)).json();
  assert.ok(mine.courses.length < d.courses.length, 'a lecturer gets fewer courses than the HOD');
  assert.ok(mine.classes.every((m) => mine.courses[m.c]) && mine.marks.every((a) => mine.courses[a.c]));
  const page = await (await hod(`${S}/reports`)).text();
  assert.match(page, /id="insights" data-src="\?data=1"/);
  assert.match(page, /id="plain"[\s\S]+Pass rate by course/, 'plain tables are there if the dashboard cannot run');
});

test('dashboard files: a picture PDF is well formed, and no script builds code from text', () => {
  const jpeg = new Uint8Array([255, 216, 1, 2, 3, 255, 217]);
  const pdf = Buffer.from(picturesPdf('A (test) – report', [{ jpeg, w: 1600, h: 1130 }, { jpeg, w: 1600, h: 1130 }])).toString('latin1');
  assert.match(pdf, /^%PDF-1\.4/); assert.match(pdf, /\/Count 2/); assert.match(pdf, /\\\(test\\\)/);
  const at = Number(/startxref\n(\d+)/.exec(pdf)[1]);
  assert.equal(pdf.slice(at, at + 4), 'xref');
  pdf.slice(at).match(/\d{10} 00000 n/g).forEach((l, i) => assert.ok(pdf.startsWith(`${i + 1} 0 obj`, Number(l.slice(0, 10)))));
  // CSP forbids it: the build must keep replacing the one place in claygl that relied on it.
  const dir = new URL('../public/vendor/charts/', import.meta.url);
  for (const f of readdirSync(dir)) assert.doesNotMatch(readFileSync(new URL(f, dir), 'utf8'), /new Function\("width"/, f);
});

test('a student dashboard holds their own figures and released marks only', async () => {
  const stu = await as('student'), me = 'demo-student-1';
  // An unreleased mark on a published assessment must not reach the student.
  const hidden = await env.DB.prepare(`SELECT a.id, a.course_id FROM assessments a JOIN registrations r ON r.course_id = a.course_id AND r.person_id = ? WHERE a.account_id = 'demo-account' AND a.published = 1 AND a.released = 0`).bind(me).first();
  await env.DB.prepare("INSERT INTO submissions (account_id, assessment_id, person_id, status, score) VALUES ('demo-account', ?, ?, 'marked', 1) ON CONFLICT (assessment_id, person_id) DO UPDATE SET status = 'marked', score = 1").bind(hidden.id, me).run();
  const draft = await env.DB.prepare(`INSERT INTO assessments (account_id, course_id, kind, title, created_by, created_at) VALUES ('demo-account', ?, 'quiz', 'Secret draft', 'demo-hod', '2026-01-01') RETURNING id`).bind(hidden.course_id).first();
  const res = await stu(`${S}/reports?data=1`);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const text = await res.text(), d = JSON.parse(text);
  assert.ok(d.mine && d.students.length === 1 && d.results.every((r) => r[1] === 0) && d.results.length === d.courses.length);
  const { results: others } = await env.DB.prepare("SELECT p.name, s.matric FROM students s JOIN people p ON p.id = s.person_id WHERE s.account_id = 'demo-account' AND s.person_id != ?").bind(me).all();
  const mine = await env.DB.prepare('SELECT matric FROM students WHERE person_id = ?').bind(me).first();
  assert.ok(others.length > 10 && others.every((o) => o.matric === mine.matric || !text.includes(o.matric)));
  const h = d.marks.find((a) => a.id === hidden.id);
  assert.deepEqual([h.mean, h.marked, h.waiting, h.state], [null, 0, 1, 'Handed in']);
  assert.ok(!d.marks.some((a) => a.id === draft.id) && !text.includes('Secret draft'));
  const came = (await env.DB.prepare("SELECT COUNT(*) AS n FROM checkins WHERE account_id = 'demo-account' AND person_id = ?").bind(me).first()).n;
  assert.equal(d.classes.reduce((n, m) => n + m.n, 0), came);
  // Asking for staff figures changes nothing, and the marks page keeps the feedback table.
  assert.equal((await (await stu(`${S}/reports?data=1&tab=students`)).json()).students.length, 1);
  assert.match(await (await stu(`${S}/reports`)).text(), /id="insights" data-src="\?data=1"/);
  const marks = await (await stu(`${S}/reports?tab=marks`)).text();
  assert.match(marks, /Released marks/); assert.doesNotMatch(marks, /id="insights"/);
});
