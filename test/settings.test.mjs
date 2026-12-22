// Account time zone and settings, profile settings, notifications, registration rules, course types per
// programme, the transcript, bulk import and the review of students who joined by scanning a code.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { makeD1 } from './d1-shim.mjs';
import { exportResponse } from '../src/export.js';
import { parseDelimited, parseXlsx } from '../src/import.js';
import { zonedToUtc, local, fmtWhen } from '../src/util.js';

const ORIGIN = 'https://erionka.example.workers.dev';
const S = '/a/demo-computer-science';

function setup() {
  const env = { DB: makeD1(), DEMO_MODE: '1', OWNER_EMAILS: 'owner@example.com' };
  const jar = {};
  async function req(path, { method = 'GET', as, form, body } = {}) {
    const h = new Headers();
    if (as) h.set('cookie', `erionka_session=${jar[as]}`);
    if (method === 'POST') h.set('origin', ORIGIN);
    let b = body;
    if (form) { b = new URLSearchParams(); for (const [k, v] of Object.entries(form)) for (const x of [].concat(v)) b.append(k, x); }
    const res = await worker.fetch(new Request(ORIGIN + path, { method, headers: h, body: b, redirect: 'manual' }), env);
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
const day = (offset) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);

test('time zone helpers convert both ways, including across a daylight-saving change', () => {
  assert.equal(zonedToUtc('2026-12-19T14:00', 'Africa/Lagos').toISOString(), '2026-12-19T13:00:00.000Z');
  assert.equal(zonedToUtc('2026-12-19T14:00', 'Africa/Nairobi').toISOString(), '2026-12-19T11:00:00.000Z');
  assert.equal(zonedToUtc('2026-07-01T09:30', 'Europe/London').toISOString(), '2026-07-01T08:30:00.000Z');
  assert.equal(zonedToUtc('2026-01-01T09:30', 'Europe/London').toISOString(), '2026-01-01T09:30:00.000Z');
  assert.equal(local('2026-12-19T23:30:00.000Z', 'Africa/Lagos').date, '2026-12-20');
  assert.equal(local('2026-12-21T12:00:00.000Z', 'Africa/Lagos').weekday, 1);
  assert.equal(fmtWhen('2026-12-19T13:00:00.000Z', 'Africa/Lagos'), '19 Dec 2026 14:00 WAT');
  assert.equal(zonedToUtc('nonsense', 'Africa/Lagos'), null);
});

test('account settings: country sets the time zone, times follow it, privacy notice shows to members', async () => {
  const { env, req, login } = setup();
  await login('hod', 'student', 'lecturer');
  assert.equal((await req(`${S}/settings`, { as: 'lecturer' })).status, 403);
  const r = await req(`${S}/settings`, { method: 'POST', as: 'hod', form: { country: 'KE', timezone: 'auto', privacy_notice: 'We keep attendance for two years.\n\nAsk the HOD to see your data.' } });
  assert.match(msg(r), /Africa\/Nairobi \(EAT\)/);
  const acc = await env.DB.prepare("SELECT country, timezone FROM accounts WHERE slug = 'demo-computer-science'").first();
  assert.deepEqual([acc.country, acc.timezone], ['KE', 'Africa/Nairobi']);
  // An assessment due time typed in Nairobi time is stored in UTC and shown back in Nairobi time.
  await req(`${S}/assessments/9503`, { method: 'POST', as: 'lecturer', form: { action: 'settings', title: 'Assignment', kind: 'assignment', mode: 'upload', max_score: '30', weight: '10', due_at: '2027-01-15T17:00' } });
  assert.equal((await env.DB.prepare('SELECT due_at FROM assessments WHERE id = 9503').first()).due_at, '2027-01-15T14:00:00.000Z');
  assert.match((await req(`${S}/assessments/9503`, { as: 'lecturer' })).text, /Due \(EAT\)<input type="datetime-local" name="due_at" value="2027-01-15T17:00"/);
  const priv = await req(`${S}/privacy`, { as: 'student' });
  assert.match(priv.text, /We keep attendance for two years\./);
  assert.match(priv.text, /<p>Ask the HOD to see your data\.<\/p>/);
  // A script in the notice is shown as text, not run.
  await req(`${S}/settings`, { method: 'POST', as: 'hod', form: { country: 'NG', timezone: 'auto', privacy_notice: '<script>alert(1)</script>' } });
  assert.doesNotMatch((await req(`${S}/privacy`, { as: 'student' })).text, /<script>alert/);
});

test('profile settings: name, phone and a free notification channel', async () => {
  const { env, req, login } = setup();
  await login('lecturer');
  assert.match(msg(await req('/me/settings', { method: 'POST', as: 'lecturer', form: { name: 'Dr K', phone: '', notify_channel: 'whatsapp' } })), /add your WhatsApp number/);
  assert.match(msg(await req('/me/settings', { method: 'POST', as: 'lecturer', form: { name: 'Dr K', phone: '0803 123 4567', notify_channel: 'whatsapp' } })), /Profile saved/);
  const p = await env.DB.prepare("SELECT name, phone, notify_channel FROM people WHERE id = 'demo-lecturer'").first();
  assert.deepEqual([p.name, p.phone, p.notify_channel], ['Dr K', '0803 123 4567', 'whatsapp']);
  assert.match((await req('/me/settings', { as: 'lecturer' })).text, /value="whatsapp" checked/);
});

test('moderation request offers a free WhatsApp link to a moderator who chose WhatsApp, and notifies them', async () => {
  const { env, req, login } = setup();
  await login('lecturer', 'hod');
  await req('/me/settings', { method: 'POST', as: 'hod', form: { name: 'Dr Ada Okoro (HOD)', phone: '+234 803 000 0001', notify_channel: 'whatsapp' } });
  const sent = await req(`${S}/assessments/9503/moderation`, { method: 'POST', as: 'lecturer', form: { action: 'send' } });
  assert.match(sent.text, /href="https:\/\/wa\.me\/2348030000001\?text=/);
  const dash = await req(S, { as: 'hod' });
  assert.match(dash.text, /Notifications<\/span><b class="tv">[1-9]/);
  assert.match(dash.text, /To moderate<\/span><b class="tv">1/);
  const page = await req(`${S}/notifications`, { as: 'hod' });
  assert.match(page.text, /sent CSC 301 Assignment/);
  await req(`${S}/notifications`, { method: 'POST', as: 'hod', form: { action: 'all' } });
  assert.equal((await env.DB.prepare("SELECT COUNT(*) AS n FROM notifications WHERE person_id = 'demo-hod' AND read_at IS NULL").first()).n, 0);
});

test('registration rules: window, most units and a warning below the fewest', async () => {
  const { env, req, login } = setup();
  await login('hod', 'student');
  const sem = await env.DB.prepare('SELECT * FROM semesters WHERE id = 9001').first();
  const base = { id: '9001', session_label: sem.session_label, name: sem.name, lectures_start: sem.lectures_start, lectures_end: sem.lectures_end, exams_start: sem.exams_start, exams_end: sem.exams_end, results_due: sem.results_due };
  assert.match(msg(await req(`${S}/semester`, { method: 'POST', as: 'hod', form: { ...base, min_units: '15', max_units: '10' } })), /most units must be at least/);
  await req(`${S}/semester`, { method: 'POST', as: 'hod', form: { ...base, reg_opens: day(-5), reg_closes: day(5), min_units: '10', max_units: '12' } });
  const list = await req(`${S}/courses`, { as: 'student' });
  assert.match(list.text, /Course registration is open until/);
  assert.match(list.text, /you need at least 10 this semester/);
  // The student has 9 units; one 3-unit course reaches 12, the next is refused.
  assert.doesNotMatch(msg(await req(`${S}/courses`, { method: 'POST', as: 'student', form: { action: 'register', course_id: '9201' } })), /Error/);
  assert.match(msg(await req(`${S}/courses`, { method: 'POST', as: 'student', form: { action: 'register', course_id: '9202' } })), /the most allowed this semester is 12/);
  // After the window closes, nothing can be added or dropped.
  await req(`${S}/semester`, { method: 'POST', as: 'hod', form: { ...base, reg_opens: day(-9), reg_closes: day(-2) } });
  assert.match(msg(await req(`${S}/courses`, { method: 'POST', as: 'student', form: { action: 'drop', course_id: '9201' } })), /registration closed/);
});

test('course types per programme: compulsory for one programme, elective for another', async () => {
  const { env, req, login } = setup();
  await login('hod', 'student');
  // CSC 311 is elective by default; make it compulsory for the demo student's programme.
  await req(`${S}/courses`, { method: 'POST', as: 'hod', form: { action: 'type', course_id: '9205', programme: 'b.sc. computer science', category: 'C' } });
  const t = await env.DB.prepare('SELECT * FROM course_types WHERE course_id = 9205').first();
  assert.equal(t.category, 'C');
  assert.match(msg(await req(`${S}/courses`, { method: 'POST', as: 'student', form: { action: 'drop', course_id: '9205' } })), /compulsory for B\.Sc\. Computer Science/);
  await req(`${S}/courses`, { method: 'POST', as: 'hod', form: { action: 'type', course_id: '9205', programme: 'B.Sc. Computer Science', category: 'default' } });
  assert.doesNotMatch(msg(await req(`${S}/courses`, { method: 'POST', as: 'student', form: { action: 'drop', course_id: '9205' } })), /Error/);
});

test('transcript: semester GPA, CGPA, exports, and staff-only access to other students', async () => {
  const { req, login } = setup();
  await login('student', 'hod', 'lecturer');
  const mine = await req(`${S}/transcript`, { as: 'student' });
  assert.equal(mine.status, 200);
  assert.match(mine.text, /CGPA/);
  assert.match(mine.text, /2026\/2027 First semester/);
  assert.match(mine.text, /Provisional/);
  for (const f of ['xlsx', 'pdf', 'csv']) assert.equal((await req(`${S}/transcript?format=${f}`, { as: 'student' })).status, 200, f);
  assert.equal((await req(`${S}/transcript?student=demo-student-2`, { as: 'student' })).status, 403);
  assert.equal((await req(`${S}/transcript?student=demo-student-2`, { as: 'hod' })).status, 200);
});

test('import reads CSV with quotes, pasted tab rows and Excel workbooks', async () => {
  assert.deepEqual(parseDelimited('name,email\n"Eze, Ada",a@x.ng\n'), [['name', 'email'], ['Eze, Ada', 'a@x.ng']]);
  assert.deepEqual(parseDelimited('code\ttitle\nCSC 101\tIntro\n'), [['code', 'title'], ['CSC 101', 'Intro']]);
  const xlsx = await exportResponse('xlsx', { filename: 'x', title: 'x', sheets: [{ name: 'S', columns: ['Email', 'Name', 'Matric', 'Level'], rows: [['b@x.ng', 'Bola', 'CSC/9/1', 200]] }] }).arrayBuffer();
  const rows = await parseXlsx(xlsx);
  assert.deepEqual(rows.find((r) => r[0] === 'b@x.ng'), ['b@x.ng', 'Bola', 'CSC/9/1', '200']);
});

test('bulk import of students and courses: added, updated, and bad rows skipped with reasons', async () => {
  const { env, req, login } = setup();
  await login('hod', 'lecturer');
  assert.equal((await req(`${S}/import`, { as: 'lecturer' })).status, 403);
  const paste = 'Email,Full name,Matric No,Level,Programme\nnew1@uni.ng,New One,CSC/2026/901,100,B.Sc. Computer Science\nnew2@uni.ng,New Two,CSC/2026/902,150,\nbad,No Email,CSC/2026/903,100,\nstudent1@demo.erionka.app,Chioma,CSC/2024/001,400,';
  const r = await req(`${S}/import`, { method: 'POST', as: 'hod', form: { kind: 'students', paste } });
  assert.match(r.text, /Added<\/div><div class="v">1/);
  assert.match(r.text, /Level must be in hundreds/);
  assert.match(r.text, /Email address missing/);
  const s = await env.DB.prepare("SELECT s.level, s.programme FROM students s JOIN people p ON p.id = s.person_id WHERE p.email = 'new1@uni.ng'").first();
  assert.deepEqual([s.level, s.programme], [100, 'B.Sc. Computer Science']);
  const fd = new FormData();
  fd.append('kind', 'courses');
  fd.append('file', new Blob(['code,title,units,level,type\nCSC 499,Project,6,400,C\ncsc301,Operating Systems II,3,300,E\nXX,Bad,3,100,C\n'], { type: 'text/csv' }), 'courses.csv');
  const c = await req(`${S}/import`, { method: 'POST', as: 'hod', body: fd });
  assert.match(c.text, /Added<\/div><div class="v">1/);
  assert.match(c.text, /Updated<\/div><div class="v">1/);
  assert.match(c.text, /should look like CSC 301/);
  assert.equal((await env.DB.prepare("SELECT title FROM courses WHERE id = 9203").first()).title, 'Operating Systems II');
});

test('students who joined by scanning are reviewed by lecturers: keep or remove', async () => {
  const { env, req, login } = setup();
  await login('lecturer', 'newstudent');
  const p = await env.DB.prepare("SELECT id FROM people WHERE name = 'New Student (Demo)'").first();
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO students (account_id, person_id, matric, level) SELECT id, ?, 'CSC/2026/777', 100 FROM accounts WHERE slug = 'demo-computer-science'").bind(p.id),
    env.DB.prepare("INSERT INTO roles (person_id, account_id, role, scope, created_at) SELECT ?, id, 'student', '', ? FROM accounts WHERE slug = 'demo-computer-science'").bind(p.id, now),
    env.DB.prepare("INSERT INTO join_requests (account_id, person_id, role, matric, level, status, created_at, via, reviewed) SELECT id, ?, 'student', 'CSC/2026/777', 100, 'approved', ?, 'qr', 0 FROM accounts WHERE slug = 'demo-computer-science'").bind(p.id, now),
  ]);
  assert.match((await req(S, { as: 'lecturer' })).text, /Joined by scan<\/span><b class="tv">1/);
  const page = await req(`${S}/people`, { as: 'lecturer' });
  assert.match(page.text, /CSC\/2026\/777/);
  const jr = await env.DB.prepare("SELECT id FROM join_requests WHERE via = 'qr'").first();
  assert.match(msg(await req(`${S}/people`, { method: 'POST', as: 'lecturer', form: { action: 'unjoin', request_id: String(jr.id) } })), /Removed/);
  assert.equal(await env.DB.prepare("SELECT 1 FROM roles WHERE person_id = ? AND role = 'student'").bind(p.id).first(), null);
  assert.match(msg(await req(`${S}/people`, { method: 'POST', as: 'lecturer', form: { action: 'keep', request_id: String(jr.id) } })), /already reviewed/);
});
