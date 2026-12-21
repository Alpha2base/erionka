// Registration rules, C/E/O by programme, CGPA and transcripts, and import from Excel/CSV.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { makeD1 } from './d1-shim.mjs';
import { parseProgrammeTypes, categoryFor } from '../src/data.js';
import { parseCsv, parseXlsx, mapColumns } from '../src/sheets.js';
import { exportResponse } from '../src/export.js';
import { classOf } from '../src/transcript.js';

const ORIGIN = 'https://erionka.example.workers.dev';
const S = '/a/demo-computer-science';

function setup() {
  const env = { DB: makeD1(), DEMO_MODE: '1', OWNER_EMAILS: 'owner@example.com' };
  const jar = {};
  async function req(path, { method = 'GET', as, form, data } = {}) {
    const h = new Headers();
    if (as) h.set('cookie', `erionka_session=${jar[as]}`);
    if (method === 'POST') h.set('origin', ORIGIN);
    let body = data;
    if (form) { body = new URLSearchParams(); for (const [k, v] of Object.entries(form)) for (const x of [].concat(v)) body.append(k, x); }
    const res = await worker.fetch(new Request(ORIGIN + path, { method, headers: h, body, redirect: 'manual' }), env);
    return { status: res.status, text: await res.text(), location: res.headers.get('location') };
  }
  async function login(...who) {
    for (const w of who) {
      const res = await worker.fetch(new Request(ORIGIN + '/auth/demo', { method: 'POST', headers: { origin: ORIGIN }, body: new URLSearchParams({ as: w }), redirect: 'manual' }), env);
      jar[w] = /erionka_session=([^;]+)/.exec(res.headers.get('set-cookie'))[1];
    }
  }
  return { env, req, login };
}
const msg = (r) => decodeURIComponent(new URL(r.location, ORIGIN).searchParams.get('msg') || '');
const upload = (fields, file, name) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  if (file) fd.append('file', new File([file], name));
  return fd;
};

test('programme types: parsing and which type applies', () => {
  assert.deepEqual(parseProgrammeTypes('B.Sc. Mathematics: C; B.Sc. Physics: e').list, [{ programme: 'B.Sc. Mathematics', category: 'C' }, { programme: 'B.Sc. Physics', category: 'E' }]);
  assert.ok(parseProgrammeTypes('Mathematics: X').error);
  const types = new Map([[5, [{ course_id: 5, programme: 'B.Sc. Mathematics', category: 'C' }]]]);
  assert.equal(categoryFor({ id: 5, category: 'E' }, 'B.Sc. Mathematics', types), 'C');
  assert.equal(categoryFor({ id: 5, category: 'E' }, 'b.sc.  mathematics', types), 'C');
  assert.equal(categoryFor({ id: 5, category: 'E' }, 'B.Sc. Computer Science', types), 'E');
  assert.equal(categoryFor({ id: 5, category: 'E' }, null, types), 'E');
});

test('registration rules: window, most units, and compulsory by programme', async () => {
  const { env, req, login } = setup();
  await login('student', 'hod', 'lecturer');
  const page = await req(`${S}/courses`, { as: 'student' });
  assert.match(page.text, /Registration is open/i);
  // A course that is compulsory for Mathematics cannot be dropped by a Mathematics student.
  await env.DB.prepare("UPDATE students SET programme = 'B.Sc. Mathematics' WHERE person_id = 'demo-student-1'").run();
  assert.match(msg(await req(`${S}/courses`, { method: 'POST', as: 'student', form: { action: 'drop', course_id: '9205' } })), /compulsory for B\.Sc\. Mathematics/);
  // CSC 305 is elective for Mathematics, though compulsory by default.
  assert.equal(msg(await req(`${S}/courses`, { method: 'POST', as: 'student', form: { action: 'drop', course_id: '9204' } })), 'Deregistered from CSC 305.');
  // Most units: with a 6-unit limit, a third 3-unit course is refused.
  await env.DB.prepare('UPDATE semesters SET max_units = 6 WHERE id = 9001').run();
  assert.match(msg(await req(`${S}/courses`, { method: 'POST', as: 'student', form: { action: 'register', course_id: '9204' } })), /most allowed this semester is 6/);
  // Too few units shows a warning on the page.
  await env.DB.prepare('UPDATE semesters SET max_units = 24, min_units = 15 WHERE id = 9001').run();
  assert.match((await req(`${S}/courses`, { as: 'student' })).text, /least allowed this semester is 15/);
  // Closed window.
  await env.DB.prepare("UPDATE semesters SET reg_closes = '2020-01-01', reg_opens = '2019-12-01' WHERE id = 9001").run();
  assert.match(msg(await req(`${S}/courses`, { method: 'POST', as: 'student', form: { action: 'register', course_id: '9204' } })), /closed/i);
  // The level adviser for 300 level registers the student late, past the window.
  assert.match(msg(await req(`${S}/courses/9204`, { method: 'POST', as: 'lecturer', form: { action: 'enrol', matric: 'csc/2024/001' } })), /registered for CSC 305/);
  assert.ok(await env.DB.prepare("SELECT 1 FROM registrations WHERE course_id = 9204 AND person_id = 'demo-student-1'").first());
  // A 400 level course's student is outside a 300 level adviser's levels; students cannot do it at all.
  assert.equal((await req(`${S}/courses/9204`, { method: 'POST', as: 'student', form: { action: 'enrol', matric: 'CSC/2024/002' } })).status, 403);
});

test('semester form: registration dates and unit limits are checked', async () => {
  const { env, req, login } = setup();
  await login('hod');
  const s = await env.DB.prepare('SELECT * FROM semesters WHERE id = 9001').first();
  const base = { id: '9001', session_label: s.session_label, name: s.name, lectures_start: s.lectures_start, lectures_end: s.lectures_end, exams_start: s.exams_start, exams_end: s.exams_end, results_due: s.results_due };
  assert.match(msg(await req(`${S}/semester`, { method: 'POST', as: 'hod', form: { ...base, reg_opens: '2027-02-10', reg_closes: '2027-02-01' } })), /cannot close before it opens/);
  assert.match(msg(await req(`${S}/semester`, { method: 'POST', as: 'hod', form: { ...base, min_units: '30', max_units: '20' } })), /Error/);
  assert.doesNotMatch(msg(await req(`${S}/semester`, { method: 'POST', as: 'hod', form: { ...base, reg_opens: s.lectures_start, reg_closes: s.lectures_start, min_units: '12', max_units: '27' } })), /Error/);
  const after = await env.DB.prepare('SELECT min_units, max_units, reg_opens FROM semesters WHERE id = 9001').first();
  assert.deepEqual({ ...after }, { min_units: 12, max_units: 27, reg_opens: s.lectures_start });
});

test('transcript: CGPA across semesters, class of degree and carry-overs', async () => {
  const { env, req, login } = setup();
  await login('student', 'hod');
  assert.equal(classOf(4.5), 'First Class');
  assert.equal(classOf(3.49), 'Second Class Lower');
  const t = await req(`${S}/transcript`, { as: 'student' });
  assert.equal(t.status, 200);
  assert.match(t.text, /2025\/2026 · Second semester/);
  assert.match(t.text, /CSC 202/);
  assert.match(t.text, /CGPA/);
  assert.match(t.text, /Unofficial/i);
  // The HOD sees everyone; student 7 failed Discrete Mathematics and carries it over.
  const list = await req(`${S}/transcript`, { as: 'hod' });
  assert.match(list.text, /CSC\/2024\/007/);
  const seven = await req(`${S}/transcript?student=demo-student-7`, { as: 'hod' });
  assert.match(seven.text, /[Cc]arry/);
  assert.match(seven.text, /CSC 204/);
  // A student cannot open another student's transcript.
  const other = await req(`${S}/transcript?student=demo-student-7`, { as: 'student' });
  assert.doesNotMatch(other.text, /CSC\/2024\/007/);
  // The progress page now shows this semester's GPA and the CGPA.
  const prog = await req(`${S}/reports`, { as: 'student' });
  assert.match(prog.text, /GPA this semester/);
  assert.match(prog.text, /CGPA/);
  const x = await req(`${S}/transcript?format=csv`, { as: 'student' });
  assert.match(x.text, /CSC 202/);
});

test('sheets: CSV and Excel files read back into rows', async () => {
  assert.deepEqual(parseCsv('a;b\n"x;1";2\n'), [['a', 'b'], ['x;1', '2']]);
  assert.deepEqual(parseCsv('Matric,Name\r\n"CSC/1","Ade, ""Tobi"""\r\n'), [['Matric', 'Name'], ['CSC/1', 'Ade, "Tobi"']]);
  const res = exportResponse('xlsx', { filename: 't', title: 'Students', sheets: [{ name: 'Students', columns: ['Matric', 'Name', 'Level'], rows: [['CSC/9/1', 'Ada Obi', 300], ['CSC/9/2', 'Bola Ade', 200]] }] });
  const rows = await parseXlsx(await res.arrayBuffer());
  const { records, missing } = mapColumns(rows, { matric: ['matric number'], name: [], level: [] }, ['matric', 'name', 'level']);
  assert.deepEqual(missing, []);
  assert.deepEqual(records.map((r) => [r.matric, r.name, String(r.level)]), [['CSC/9/1', 'Ada Obi', '300'], ['CSC/9/2', 'Bola Ade', '200']]);
});

test('import: students and courses from a file, check first, then save', async () => {
  const { env, req, login } = setup();
  await login('hod', 'lecturer');
  assert.equal((await req(`${S}/import`, { as: 'lecturer' })).status, 403);
  assert.match((await req(`${S}/import?template=students&format=csv`, { as: 'hod' })).text, /Matric/);
  const csv = 'Matric number,Full name,Email,Level,Programme\nCSC/2026/901,Test One,t1@example.com,100,B.Sc. Computer Science\nCSC/2026/902,Test Two,not-an-email,100,\nCSC/2024/001,Clash,clash@example.com,100,\n';
  const check = await req(`${S}/import`, { method: 'POST', as: 'hod', data: upload({ kind: 'students', action: 'check' }, csv, 'students.csv') });
  assert.equal(check.status, 200);
  assert.match(check.text, /Ready to save: 1 row/);
  assert.match(check.text, /Email is not a valid address/);
  assert.match(check.text, /already belongs to another student/);
  assert.equal((await env.DB.prepare("SELECT COUNT(*) AS n FROM students WHERE matric = 'CSC/2026/901'").first()).n, 0);
  // The demo is at its student cap of 50 with 40 students, so room for these.
  const done = await req(`${S}/import`, { method: 'POST', as: 'hod', data: upload({ kind: 'students', action: 'import' }, csv, 'students.csv') });
  assert.match(done.text, /Saved: 1 row/);
  const st = await env.DB.prepare("SELECT s.level, s.programme, p.email FROM students s JOIN people p ON p.id = s.person_id WHERE s.matric = 'CSC/2026/901'").first();
  assert.deepEqual({ ...st }, { level: 100, programme: 'B.Sc. Computer Science', email: 't1@example.com' });
  // Courses, pasted, with programme types.
  const paste = 'Code\tTitle\tUnits\tLevel\tType\tLeader\tProgrammes\nCSC 499\tProject\t6\t400\tC\tlecturer@demo.erionka.app\tB.Sc. Mathematics: E\n';
  const lead = (await env.DB.prepare("SELECT email FROM people WHERE id = 'demo-lecturer'").first()).email;
  const c = await req(`${S}/import`, { method: 'POST', as: 'hod', data: upload({ kind: 'courses', action: 'import', paste: paste.replace('lecturer@demo.erionka.app', lead) }) });
  assert.equal(c.status, 200);
  const course = await env.DB.prepare("SELECT id, units, level, category, lecturer_id FROM courses WHERE code = 'CSC 499'").first();
  assert.deepEqual({ units: course.units, level: course.level, category: course.category, lecturer_id: course.lecturer_id }, { units: 6, level: 400, category: 'C', lecturer_id: 'demo-lecturer' });
  assert.equal((await env.DB.prepare('SELECT category FROM course_programmes WHERE course_id = ?').bind(course.id).first()).category, 'E');
});

test('people: the HOD sets the programme for several students at once', async () => {
  const { env, req, login } = setup();
  await login('hod');
  await req(`${S}/people`, { method: 'POST', as: 'hod', form: { action: 'programme', programme: 'B.Sc. Software Engineering', matrics: 'CSC/2024/002, CSC/2024/003' } });
  const n = (await env.DB.prepare("SELECT COUNT(*) AS n FROM students WHERE programme = 'B.Sc. Software Engineering'").first()).n;
  assert.equal(n, 2);
});

test('marks: a lecturer uploads an Excel file of marks', async () => {
  const { env, req, login } = setup();
  await login('lecturer');
  const res = exportResponse('xlsx', { filename: 'm', title: 'Marks', sheets: [{ name: 'Marks', columns: ['Matric number', 'Name', 'Mark'], rows: [['CSC/2024/002', 'Someone', 44], ['CSC/2024/003', 'Someone else', 51]] }] });
  const r = await req(`${S}/assessments/9504/marks`, { method: 'POST', as: 'lecturer', data: upload({}, new Uint8Array(await res.arrayBuffer()), 'marks.xlsx') });
  assert.equal(r.status, 303);
  const got = await env.DB.prepare("SELECT person_id, score FROM submissions WHERE assessment_id = 9504 AND person_id IN ('demo-student-2', 'demo-student-3') ORDER BY person_id").all();
  assert.deepEqual(got.results.map((x) => x.score), [44, 51]);
});
