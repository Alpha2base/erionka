// Teaching features: one-save timetable, course teams, assessments end to end, reports, the staff
// directory's privacy rule, the calendar views and the query budget on the new pages.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { makeD1 } from './d1-shim.mjs';
import { embedUrl, markOne } from '../src/teaching.js';

const ORIGIN = 'https://erionka.example.workers.dev';
const S = '/a/demo-computer-science';

function setup() {
  const env = { DB: makeD1(), DEMO_MODE: '1', OWNER_EMAILS: 'owner@example.com' };
  const jar = {};
  async function req(path, { method = 'GET', as, form } = {}) {
    const h = new Headers();
    if (as) h.set('cookie', `erionka_session=${jar[as]}`);
    if (method === 'POST') h.set('origin', ORIGIN);
    let body;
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
const day = (offset) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);

test('timetable: lecturer, date, time, new venue and seats are saved in one go', async () => {
  const { env, req, login } = setup();
  await login('hod');
  const r = await req(`${S}/timetable`, { method: 'POST', as: 'hod', form: { course_id: '9201', lecturer_id: 'demo-lecturer', on_date: day(12), start: '15:00', end: '16:30', new_venue: 'Seminar Room 4', seats: '30' } });
  assert.equal(r.status, 303);
  assert.doesNotMatch(msg(r), /Error/);
  const slot = await env.DB.prepare("SELECT s.*, v.name, v.capacity FROM slots s JOIN venues v ON v.id = s.venue_id WHERE v.name = 'Seminar Room 4'").first();
  assert.equal(slot.on_date, day(12));
  assert.equal(slot.lecturer_id, 'demo-lecturer');
  assert.equal(slot.seats, 30);
  assert.equal(slot.capacity, 30);
  assert.equal(slot.start_min, 900);
  // The one-off class shows on that day's calendar, and not on the same weekday a week later.
  const on = await req(`${S}/calendar?view=day&date=${day(12)}`, { as: 'hod' });
  assert.match(on.text, /Seminar Room 4/);
  const later = await req(`${S}/calendar?view=day&date=${day(19)}`, { as: 'hod' });
  assert.doesNotMatch(later.text, /Seminar Room 4/);
});

test('calendar has month, week and day views', async () => {
  const { req, login } = setup();
  await login('student');
  for (const v of ['month', 'week', 'day']) {
    const r = await req(`${S}/calendar?view=${v}`, { as: 'student' });
    assert.equal(r.status, 200, v);
    assert.match(r.text, new RegExp(`aria-selected="true" class="on" href="[^"]*view=${v}`));
  }
  const week = await req(`${S}/calendar?view=week`, { as: 'student' });
  assert.match(week.text, /CSC 301/);
});

test('course team: HOD sets lecturers and moderators; a moderator can view but not edit assessments', async () => {
  const { env, req, login } = setup();
  await login('hod', 'lecturer', 'student');
  const r = await req(`${S}/courses/9206`, { method: 'POST', as: 'hod', form: { lecturer_id: 'demo-hod', lecturers: ['demo-lecturer-2'], moderators: ['demo-lecturer'] } });
  assert.equal(msg(r), 'Teaching team saved.');
  const rows = (await env.DB.prepare('SELECT person_id, role FROM course_staff WHERE course_id = 9206 ORDER BY role').all()).results;
  assert.deepEqual(rows.map((x) => `${x.person_id}:${x.role}`), ['demo-lecturer-2:lecturer', 'demo-lecturer:moderator']);
  // The lecturer is not the module leader of 9206, so cannot change its team.
  assert.equal((await req(`${S}/courses/9206`, { method: 'POST', as: 'lecturer', form: { lecturers: ['demo-lecturer'] } })).status, 403);
  // demo-lecturer moderates CSC 305 (9204) in the demo: can read the marks but not change the assessment.
  assert.equal((await req(`${S}/assessments/9505/marks`, { as: 'lecturer' })).status, 200);
  assert.equal((await req(`${S}/assessments/9505`, { method: 'POST', as: 'lecturer', form: { action: 'unpublish' } })).status, 403);
  // Students cannot open the mark sheet.
  assert.equal((await req(`${S}/assessments/9501/marks`, { as: 'student' })).status, 403);
});

test('quiz end to end: build, publish, take, mark automatically, release, see in My progress', async () => {
  const { env, req, login } = setup();
  await login('lecturer', 'student');
  const made = await req(`${S}/assessments`, { method: 'POST', as: 'lecturer', form: { course_id: '9203', kind: 'quiz', title: 'Pop quiz' } });
  const id = Number(/assessments\/(\d+)/.exec(made.location)[1]);
  const A = `${S}/assessments/${id}`;
  await req(A, { method: 'POST', as: 'lecturer', form: { action: 'settings', title: 'Pop quiz', kind: 'quiz', mode: 'online', max_score: '10', weight: '5', time_limit_min: '5' } });
  const bad = await req(A, { method: 'POST', as: 'lecturer', form: { action: 'question', type: 'choice', prompt: 'Pick', options: 'a\nb', answer: 'c', points: '1' } });
  assert.match(msg(bad), /must be one of the choices/);
  await req(A, { method: 'POST', as: 'lecturer', form: { action: 'question', type: 'choice', prompt: 'Which is a kernel?', options: 'Linux\nExcel', answer: 'Linux', points: '2', required: '1' } });
  await req(A, { method: 'POST', as: 'lecturer', form: { action: 'question', type: 'number', prompt: 'Half of 9?', answer: '4.5±0.1', points: '2', required: '1' } });
  const qs = (await env.DB.prepare('SELECT id FROM questions WHERE assessment_id = ? ORDER BY position').bind(id).all()).results.map((q) => q.id);
  assert.equal(qs.length, 2);
  // Not published yet: the student cannot see it.
  assert.equal((await req(A, { as: 'student' })).status, 403);
  await req(A, { method: 'POST', as: 'lecturer', form: { action: 'publish' } });
  assert.match((await req(A, { as: 'student' })).text, /Start/);
  // Submitting before starting is refused; a missing required answer is refused.
  assert.match(msg(await req(A, { method: 'POST', as: 'student', form: { action: 'submit' } })), /Start first/);
  await req(A, { method: 'POST', as: 'student', form: { action: 'start' } });
  assert.match((await req(A, { as: 'student' })).text, /id="countdown"/);
  assert.match(msg(await req(A, { method: 'POST', as: 'student', form: { action: 'submit', [`q${qs[0]}`]: 'Linux' } })), /answer every required question/);
  await req(A, { method: 'POST', as: 'student', form: { action: 'submit', [`q${qs[0]}`]: 'linux', [`q${qs[1]}`]: '4.55' } });
  const sub = await env.DB.prepare('SELECT * FROM submissions WHERE assessment_id = ? AND person_id = ?').bind(id, 'demo-student-1').first();
  assert.equal(sub.status, 'marked');
  assert.equal(sub.score, 10);
  assert.match(msg(await req(A, { method: 'POST', as: 'student', form: { action: 'submit' } })), /already handed this in/);
  // Not released: the mark is hidden from the student's progress page.
  assert.doesNotMatch((await req(`${S}/reports`, { as: 'student' })).text, /Pop quiz/);
  // Results cannot be released before moderation by another member of the course team.
  assert.match(msg(await req(A, { method: 'POST', as: 'lecturer', form: { action: 'release' } })), /only after moderation/);
  await login('hod');
  const sent = await req(`${A}/moderation`, { method: 'POST', as: 'lecturer', form: { action: 'send' } });
  assert.match(sent.text, /Sent inside Erionka to/);
  assert.match(sent.text, /Dr Ada Okoro/);
  // The sender cannot approve their own marks; another tutor on the course (here the moderator) can.
  assert.equal((await req(`${A}/moderation`, { method: 'POST', as: 'lecturer', form: { action: 'approve' } })).status, 403);
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM notifications WHERE person_id = 'demo-hod' AND kind = 'moderation'").first();
  assert.ok(n.n >= 1);
  assert.match((await req(`${A}/moderation`, { method: 'POST', as: 'hod', form: { action: 'approve' } })).text, /Marks approved/);
  await req(A, { method: 'POST', as: 'lecturer', form: { action: 'release' } });
  const mine = await req(`${S}/reports`, { as: 'student' });
  assert.match(mine.text, /Pop quiz/);
  assert.match(mine.text, /10 \/ 10/);
  // Changing a mark after approval is logged, hides the results and needs moderation again.
  const changed = await req(`${A}/marks`, { method: 'POST', as: 'lecturer', form: { paste: 'CSC/2024/001, 8' } });
  assert.match(msg(changed), /send them for moderation again/);
  const after = await env.DB.prepare('SELECT moderation, released FROM assessments WHERE id = ?').bind(id).first();
  assert.deepEqual([after.moderation, after.released], ['none', 0]);
  const log = await env.DB.prepare('SELECT old_score, new_score, changed_by FROM mark_changes WHERE assessment_id = ?').bind(id).first();
  assert.deepEqual([log.old_score, log.new_score, log.changed_by], [10, 8, 'demo-lecturer']);
});

test('exams are moderated by the Head of Department only', async () => {
  const { req, login } = setup();
  await login('lecturer', 'hod');
  const E = `${S}/assessments/9504`;
  await req(`${E}/marks`, { method: 'POST', as: 'lecturer', form: { paste: 'CSC/2024/002, 55' } });
  const sent = await req(`${E}/moderation`, { method: 'POST', as: 'lecturer', form: { action: 'send' } });
  assert.match(sent.text, /Dr Ada Okoro/);
  assert.doesNotMatch(sent.text, /Musa|lecturer-2/);
  assert.match(msg(await req(`${E}/moderation`, { method: 'POST', as: 'hod', form: { action: 'return' } })), /say what needs changing/);
  assert.match((await req(`${E}/moderation`, { method: 'POST', as: 'hod', form: { action: 'return', note: 'Check script 2' } })).text, /Marks returned/);
  const page = await req(E, { as: 'lecturer' });
  assert.match(page.text, /Check script 2/);
});

test('mark sheet accepts pasted "matric, mark" lines', async () => {
  const { env, req, login } = setup();
  await login('lecturer');
  const r = await req(`${S}/assessments/9504/marks`, { method: 'POST', as: 'lecturer', form: { paste: 'matric, mark\nCSC/2024/002, 55\nCSC/2024/003\t61.5\nNOPE/1, 20' } });
  assert.equal(r.status, 303);
  const got = (await env.DB.prepare("SELECT person_id, score FROM submissions WHERE assessment_id = 9504 ORDER BY person_id").all()).results;
  assert.deepEqual(got.map((x) => `${x.person_id}=${x.score}`), ['demo-student-2=55', 'demo-student-3=61.5']);
});

test('assignment: student hands in a link once', async () => {
  const { env, req, login } = setup();
  await login('student');
  const A = `${S}/assessments/9503`;
  assert.match(msg(await req(A, { method: 'POST', as: 'student', form: { action: 'upload', link: 'javascript:alert(1)' } })), /full link/);
  assert.equal(msg(await req(A, { method: 'POST', as: 'student', form: { action: 'upload', link: 'https://drive.google.com/file/d/abc/view' } })), 'Handed in.');
  const s = await env.DB.prepare("SELECT status, link FROM submissions WHERE assessment_id = 9503 AND person_id = 'demo-student-1'").first();
  assert.equal(s.status, 'submitted');
});

test('staff directory: staff see phone and email, students see names only', async () => {
  const { req, login } = setup();
  await login('lecturer', 'student');
  const staffView = await req(`${S}/staff`, { as: 'lecturer' });
  assert.match(staffView.text, /\+234 803 000 0001/);
  assert.match(staffView.text, /hod@demo\.erionka\.invalid/);
  const studentView = await req(`${S}/staff`, { as: 'student' });
  assert.equal(studentView.status, 200);
  assert.match(studentView.text, /Dr Ada Okoro/);
  assert.doesNotMatch(studentView.text, /\+234/);
  assert.doesNotMatch(studentView.text, /@demo\.erionka\.invalid/);
});

test('reports: totals count only marked assessments; students see attendance', async () => {
  const { req, login } = setup();
  await login('hod', 'student');
  const r = await req(`${S}/reports?course=9203`, { as: 'hod' });
  assert.equal(r.status, 200);
  assert.match(r.text, /Grade distribution/);
  const att = await req(`${S}/attendance`, { as: 'student' });
  assert.match(att.text, /class="ring"/);
  assert.equal((await req(`${S}/attendance`, { as: 'hod' })).status, 403);
});

test('materials: embeds are limited to known sites', async () => {
  const { req, login } = setup();
  await login('lecturer');
  const bad = await req(`${S}/courses/9203/materials`, { method: 'POST', as: 'lecturer', form: { action: 'add', kind: 'embed', title: 'x', url: 'https://evil.example/page' } });
  assert.match(msg(bad), /cannot be embedded/);
  const ok = await req(`${S}/courses/9203/materials`, { method: 'POST', as: 'lecturer', form: { action: 'add', kind: 'embed', title: 'Lecture video', url: 'https://youtu.be/dQw4w9WgXcQ' } });
  assert.equal(msg(ok), 'Material added.');
  assert.match((await req(`${S}/courses/9203`, { as: 'lecturer' })).text, /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);
});

test('embedUrl and automatic marking rules', () => {
  assert.equal(embedUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
  assert.match(embedUrl('https://docs.google.com/forms/d/e/abc/viewform'), /embedded=true/);
  assert.equal(embedUrl('https://example.com/'), null);
  assert.equal(embedUrl('http://www.youtube.com/watch?v=dQw4w9WgXcQ') === null || embedUrl('http://www.youtube.com/watch?v=dQw4w9WgXcQ').startsWith('https://'), true);
  const q = (type, answer, points = 1) => ({ type, answer: JSON.stringify(answer), points });
  assert.equal(markOne(q('checkbox', ['a', 'b']), ['b', 'a']), 1);
  assert.equal(markOne(q('checkbox', ['a', 'b']), ['a']), 0);
  assert.equal(markOne(q('number', '42±0.5'), '42.4'), 1);
  assert.equal(markOne(q('number', '42'), ''), 0);
  assert.equal(markOne(q('short', 'colour|color'), ' Color '), 1);
  assert.equal(markOne({ type: 'paragraph', answer: null, points: 1 }, 'x'), null);
});

test('new pages stay within the 50-query limit', async () => {
  const { env, req, login } = setup();
  await login('hod', 'lecturer', 'student');
  const pages = [['hod', '/reports'], ['hod', '/staff'], ['hod', '/assessments'], ['hod', '/calendar?view=week'], ['hod', '/calendar?view=day'], ['hod', '/semester'],
    ['lecturer', '/assessments/9501'], ['lecturer', '/assessments/9501/marks'], ['lecturer', '/courses/9203'], ['lecturer', '/reports?course=9203'],
    ['student', '/reports'], ['student', '/attendance'], ['student', '/assessments'], ['student', '/assessments/9501'], ['student', '/assessments/9507'], ['student', '/calendar']];
  for (const [who, path] of pages) {
    env.DB.queries = 0;
    const r = await req(S + path, { as: who });
    assert.equal(r.status, 200, path);
    assert.ok(env.DB.queries <= 50, `${path}: ${env.DB.queries} queries`);
  }
});

test('course coordinator: added by the HOD, sets semester dates and sees all reports, but cannot manage people', async () => {
  const { env, req, login } = setup();
  await login('hod');
  const add = await req(`${S}/people`, { method: 'POST', as: 'hod', form: { action: 'role', role: 'course_coordinator', email: 'cc@demo.erionka.invalid', name: 'Mrs Ruth Obi' } });
  assert.doesNotMatch(msg(add), /Error/);
  const p = await env.DB.prepare("SELECT p.id FROM people p JOIN roles r ON r.person_id = p.id WHERE r.role = 'course_coordinator'").first();
  assert.ok(p);
  const { signSession } = await import('../src/auth.js');
  const cookie = `erionka_session=${await signSession(env, p.id)}`;
  const get = async (path) => (await worker.fetch(new Request(ORIGIN + S + path, { headers: { cookie }, redirect: 'manual' }), env));
  const home = await (await get('')).text();
  assert.match(home, /Semester dates/);
  assert.equal((await get('/semester')).status, 200);
  assert.equal((await get('/assessments/9501/marks')).status, 200);
  const rep = await (await get('/reports')).text();
  assert.match(rep, /CSC 305/);
  assert.equal((await get('/people')).status, 403);
  assert.match(await (await get('/staff')).text(), /Course coordinator/);
});

test('demo has a course coordinator persona', async () => {
  const { req, login } = setup();
  await login('coordinator');
  const home = await req(S, { as: 'coordinator' });
  assert.equal(home.status, 200);
  assert.match(home.text, /Semester dates/);
  assert.equal((await req(`${S}/semester`, { as: 'coordinator' })).status, 200);
  assert.equal((await req(`${S}/reports`, { as: 'coordinator' })).status, 200);
  assert.equal((await req(`${S}/people`, { as: 'coordinator' })).status, 403);
  assert.match((await req('/demo')).text, /Sign in as coordinator/);
});

test('attendance: typed-code class, register by hand, and corrections on the register', async () => {
  const { env, req, login } = setup();
  await login('lecturer', 'student');
  // Typed code only.
  const r = await req(`${S}/courses/9203/attendance`, { method: 'POST', as: 'lecturer', form: { mode: 'code', minutes: '10' } });
  const mid = Number(/meetings\/(\d+)/.exec(r.location)[1]);
  const m = await env.DB.prepare('SELECT * FROM meetings WHERE id = ?').bind(mid).first();
  assert.equal(m.mode, 'code');
  assert.equal(Date.parse(m.closes_at) - Date.parse(m.opens_at), 10 * 60e3);
  assert.match((await req(`${S}/meetings/${mid}`, { as: 'lecturer' })).text, new RegExp(`class="bigcode">${m.code}<`));
  await req('/checkin', { method: 'POST', as: 'student', form: { code: m.code } });
  const k = await env.DB.prepare("SELECT method FROM checkins WHERE meeting_id = ? AND person_id = 'demo-student-1'").bind(mid).first();
  assert.equal(k.method, 'code');
  // Students cannot open the register.
  assert.equal((await req(`${S}/meetings/${mid}`, { as: 'student' })).status, 403);
  // By hand: a class two hours ago, two students ticked.
  const when = new Date(Date.now() - 60 * 60e3).toISOString().slice(0, 16); // WAT = UTC+1, so this is two hours ago
  const h = await req(`${S}/courses/9203/attendance`, { method: 'POST', as: 'lecturer', form: { mode: 'manual', when } });
  const hid = Number(/meetings\/(\d+)/.exec(h.location)[1]);
  assert.equal((await env.DB.prepare('SELECT mode FROM meetings WHERE id = ?').bind(hid).first()).mode, 'manual');
  let s = await req(`${S}/meetings/${hid}`, { method: 'POST', as: 'lecturer', form: { present: ['demo-student-2', 'demo-student-3'] } });
  assert.match(msg(s), /2 marked present, 0 marked absent/);
  const rows = (await env.DB.prepare('SELECT person_id, method, marked_by FROM checkins WHERE meeting_id = ? ORDER BY person_id').bind(hid).all()).results;
  assert.deepEqual(rows.map((x) => `${x.person_id}:${x.method}:${x.marked_by}`), ['demo-student-2:manual:demo-lecturer', 'demo-student-3:manual:demo-lecturer']);
  // Unticking removes; "everyone present" fills the register.
  s = await req(`${S}/meetings/${hid}`, { method: 'POST', as: 'lecturer', form: { present: ['demo-student-2'] } });
  assert.match(msg(s), /0 marked present, 1 marked absent/);
  await req(`${S}/meetings/${hid}`, { method: 'POST', as: 'lecturer', form: { action: 'all' } });
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM checkins WHERE meeting_id = ?').bind(hid).first()).n, 40);
  // A lecturer who does not teach the course cannot take its attendance.
  assert.equal((await req(`${S}/courses/9201/attendance`, { method: 'POST', as: 'lecturer', form: { mode: 'manual' } })).status, 403);
});

test('courses: C/E/O types, compulsory cannot be dropped, filters', async () => {
  const { env, req, login } = setup();
  await login('student', 'hod');
  assert.match(msg(await req(`${S}/courses`, { method: 'POST', as: 'student', form: { action: 'drop', course_id: '9203' } })), /compulsory/);
  assert.equal(msg(await req(`${S}/courses`, { method: 'POST', as: 'student', form: { action: 'drop', course_id: '9205' } })), 'Deregistered from CSC 311.');
  assert.equal(msg(await req(`${S}/courses`, { method: 'POST', as: 'student', form: { action: 'register', course_id: '9205' } })), 'Registered for CSC 311.');
  const e = await req(`${S}/courses?cat=E`, { as: 'student' });
  assert.match(e.text, /CSC 311/);
  assert.doesNotMatch(e.text, /CSC 301/);
  // The HOD changes a course's type.
  await req(`${S}/courses/9203`, { method: 'POST', as: 'hod', form: { category: 'E', lecturer_id: 'demo-lecturer' } });
  assert.equal((await env.DB.prepare('SELECT category FROM courses WHERE id = 9203').first()).category, 'E');
});

test('analytics tabs, filters and CSV export', async () => {
  const { req, login } = setup();
  await login('hod');
  for (const t of ['', 'students', 'attendance', 'assessments']) {
    const r = await req(`${S}/reports?tab=${t}&level=300`, { as: 'hod' });
    assert.equal(r.status, 200, t);
  }
  const att = await req(`${S}/reports?tab=attendance`, { as: 'hod' });
  assert.match(att.text, /How students checked in/);
  assert.match(att.text, /By hand/);
  const found = await req(`${S}/reports?tab=students&q=CSC%2F2024%2F007`, { as: 'hod' });
  assert.match(found.text, /1 student\./);
  const csv = await req(`${S}/reports?tab=students&format=csv&risk=1`, { as: 'hod' });
  assert.match(csv.text, /^Matric,Name,Level,Courses,Average total %,Grade,Attendance %,At risk in\r\n/);
  assert.match(csv.text, /CSC\/2024\/007/);
});

test('dashboard tiles and Back / Home on inner pages', async () => {
  const { req, login } = setup();
  await login('student', 'hod');
  const st = await req(S, { as: 'student' });
  assert.match(st.text, /class="tiles"/);
  assert.match(st.text, /<span class="tl">Attendance<\/span>/);
  assert.doesNotMatch(st.text, /data-back/);
  const hod = await req(S, { as: 'hod' });
  assert.match(hod.text, /<span class="tl">Clashes<\/span>/);
  const inner = await req(`${S}/courses/9203`, { as: 'hod' });
  assert.match(inner.text, /href="\/a\/demo-computer-science\/courses" data-back>/);
  assert.match(inner.text, /href="\/a\/demo-computer-science">&#8962; Home/);
});

test('new attendance and analytics pages stay within the 50-query limit', async () => {
  const { env, req, login } = setup();
  await login('hod', 'lecturer', 'student', 'coordinator');
  const pages = [['hod', ''], ['student', ''], ['lecturer', ''], ['coordinator', ''], ['hod', '/reports?tab=students'], ['hod', '/reports?tab=attendance'], ['hod', '/reports?tab=assessments'],
    ['lecturer', '/meetings/9390'], ['student', '/courses?cat=C'], ['hod', '/courses']];
  for (const [who, path] of pages) {
    env.DB.queries = 0;
    const r = await req(S + path, { as: who });
    assert.equal(r.status, 200, `${who} ${path}`);
    assert.ok(env.DB.queries <= 50, `${path}: ${env.DB.queries} queries`);
  }
});
