// Exports: every report, mark sheet, register and class list as Excel, PDF and CSV; the guide and its PDF manual.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { makeD1 } from './d1-shim.mjs';
import { csvCell } from '../src/export.js';

const ORIGIN = 'https://erionka.example.workers.dev';
const S = '/a/demo-computer-science';

async function setup() {
  const env = { DB: makeD1(), DEMO_MODE: '1' };
  const jar = {};
  for (const w of ['hod', 'lecturer', 'student']) {
    const r = await worker.fetch(new Request(ORIGIN + '/auth/demo', { method: 'POST', headers: { origin: ORIGIN }, body: new URLSearchParams({ as: w }), redirect: 'manual' }), env);
    jar[w] = /erionka_session=([^;]+)/.exec(r.headers.get('set-cookie'))[1];
  }
  const get = async (path, as) => {
    const res = await worker.fetch(new Request(ORIGIN + path, { headers: as ? { cookie: `erionka_session=${jar[as]}` } : {} }), env);
    return { status: res.status, type: res.headers.get('content-type'), disp: res.headers.get('content-disposition'), bytes: new Uint8Array(await res.arrayBuffer()) };
  };
  return { get };
}
const text = (b) => new TextDecoder('latin1').decode(b);

const PAGES = [
  ['hod', `${S}/reports`], ['hod', `${S}/reports?tab=students`], ['hod', `${S}/reports?tab=attendance`], ['hod', `${S}/reports?tab=assessments`],
  ['lecturer', `${S}/assessments`], ['lecturer', `${S}/courses/9204`], ['lecturer', `${S}/meetings/9390`], ['hod', `${S}/assessments/9501/marks`],
  ['student', `${S}/reports`], ['student', `${S}/attendance`], ['student', `${S}/assessments`],
];

test('every report offers Excel, PDF and CSV, and each file is well formed', async () => {
  const { get } = await setup();
  for (const [as, path] of PAGES) {
    const page = text((await get(path, as)).bytes);
    assert.match(page, /class="export-bar"/, path);
    for (const f of ['xlsx', 'pdf', 'csv']) assert.match(page, new RegExp(`format=${f}`), `${path} ${f}`);
    const sep = path.includes('?') ? '&' : '?';
    const x = await get(`${path}${sep}format=xlsx`, as);
    assert.equal(x.status, 200, path);
    assert.match(x.disp, /attachment; filename=".+\.xlsx"/);
    assert.deepEqual([...x.bytes.slice(0, 4)], [0x50, 0x4b, 0x03, 0x04], `${path} is a zip`);
    assert.match(text(x.bytes), /xl\/worksheets\/sheet1\.xml/);
    const p = await get(`${path}${sep}format=pdf`, as);
    assert.equal(p.type, 'application/pdf');
    const pdf = text(p.bytes);
    assert.match(pdf, /^%PDF-1\.4/);
    assert.match(pdf, /%%EOF\n$/);
    // The cross-reference table points at each object.
    const xref = Number(/startxref\n(\d+)/.exec(pdf)[1]);
    assert.equal(pdf.slice(xref, xref + 4), 'xref');
    for (const [i, off] of [...pdf.slice(xref).matchAll(/(\d{10}) 00000 n/g)].map((m, i) => [i + 1, Number(m[1])])) assert.equal(pdf.slice(off, off + `${i} 0 obj`.length), `${i} 0 obj`);
    const c = await get(`${path}${sep}format=csv`, as);
    assert.match(c.type, /text\/csv/);
  }
});

test('students download only their own records', async () => {
  const { get } = await setup();
  const mine = text((await get(`${S}/reports?format=csv`, 'student')).bytes);
  assert.match(mine, /Chioma Adeyemi|CSC 301/);
  assert.doesNotMatch(mine, /CSC\/2024\/002/);
  const grid = text((await get(`${S}/attendance?format=csv`, 'student')).bytes);
  assert.match(grid, /Present|Absent/);
  assert.equal((await get(`${S}/meetings/9390?format=csv`, 'student')).status, 403);
  assert.equal((await get(`${S}/assessments/9501/marks?format=xlsx`, 'student')).status, 403);
});

test('CSV cells that look like formulas are neutralised; numbers are not', () => {
  assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  assert.equal(csvCell(-5), '-5');
  assert.equal(csvCell('a,b'), '"a,b"');
});

test('the guide: a first dashboard tile, steps by role, and a PDF manual', async () => {
  const { get } = await setup();
  const dash = text((await get(S, 'lecturer')).bytes);
  assert.match(dash, /<div class="tiles"><a class="tile [^"]*" href="\/guide\?role=lecturer"/);
  const g = text((await get('/guide?role=admin')).bytes);
  assert.match(g, /Share the join code/);
  const m = await get('/guide?all=1&format=pdf');
  assert.equal(m.type, 'application/pdf');
  assert.match(text(m.bytes), /How to use Erionka/);
});

test('the handbook: 3D chapter wheel, contents, chapters with links, demo buttons, and the full PDF', async () => {
  const { get } = await setup();
  const g = text((await get('/guide?role=student')).bytes);
  assert.match(g, /<script src="\/guide\.js" defer><\/script>/);
  assert.match(g, /<link rel="stylesheet" href="\/guide\.css">/);
  assert.match(g, /id="wheel"/);
  assert.match(g, /<aside class="toc" id="contents"/);
  for (const id of ['welcome', 'join', 'timetable', 'attendance', 'checkin', 'assessments', 'marking', 'transcript', 'notifications', 'themes', 'reports', 'exports', 'faq', 'glossary']) {
    assert.match(g, new RegExp(`<section class="chapter[^"]*" id="${id}"`), id);
    assert.match(g, new RegExp(`href="#${id}"`), `contents link to ${id}`);
  }
  assert.match(g, /href="\/join"/);
  assert.match(g, /action="\/auth\/demo"[^>]*>.*name="next" value="\/a\/demo-computer-science\/attendance"/s);
  assert.doesNotMatch(g, /<script>(?!<\/script>)/, 'no inline scripts (CSP)');
  const m = await get('/guide?all=1&format=pdf');
  assert.equal(m.type, 'application/pdf');
  assert.match(text(m.bytes), /Troubleshooting/);
});

test('the handbook covers moderation, registration rules, transcripts, import, notifications and settings', async () => {
  const { get } = await setup();
  const staff = text((await get('/guide?role=admin')).bytes);
  for (const id of ['moderation', 'joiners', 'transcript', 'import', 'notifications', 'settings']) assert.match(staff, new RegExp(`<section class="chapter[^"]*" id="${id}"`), id);
  assert.match(staff, /Registration rules/);
  assert.match(staff, /Different types for different programmes/);
  const pdf = text((await get('/guide?all=1&format=pdf')).bytes);
  assert.match(pdf, /CGPA and transcripts/);
});
