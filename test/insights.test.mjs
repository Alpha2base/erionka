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
  const hod = await as('hod'), lec = await as('lecturer'), stu = await as('student');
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
  // A student gets their own progress page, never the figures.
  const s = await stu(`${S}/reports?data=1`);
  assert.match(s.headers.get('content-type'), /html/);
  assert.doesNotMatch(await s.text(), /insights/);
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
