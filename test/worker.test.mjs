// End-to-end checks through the Worker's fetch handler, with an in-memory database.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { makeD1 } from './d1-shim.mjs';
import { signSession, upsertPerson } from '../src/auth.js';

const ORIGIN = 'https://erionka.example.workers.dev';

function setup(extra = {}) {
  const env = { DB: makeD1(), DEMO_MODE: '1', OWNER_EMAILS: 'owner@example.com', ...extra };
  const jar = {};
  async function req(path, { method = 'GET', as, form, body, origin = ORIGIN, headers = {} } = {}) {
    const h = new Headers(headers);
    if (as) h.set('cookie', `erionka_session=${jar[as]}`);
    if (method === 'POST' && origin) h.set('origin', origin);
    let payload;
    if (form) payload = new URLSearchParams(form);
    if (body) { payload = JSON.stringify(body); h.set('content-type', 'application/json'); }
    const res = await worker.fetch(new Request(ORIGIN + path, { method, headers: h, body: payload, redirect: 'manual' }), env);
    const text = await res.text();
    return { status: res.status, text, location: res.headers.get('location'), headers: res.headers };
  }
  async function demoLogin(who) {
    const r = await req('/auth/demo', { method: 'POST', form: { as: who } });
    assert.equal(r.status, 303);
    jar[who] = /erionka_session=([^;]+)/.exec(r.headers.get('set-cookie'))[1];
    return r;
  }
  async function realLogin(key, email, name = email) {
    const pid = await upsertPerson(env, { email, name });
    jar[key] = await signSession(env, pid);
    return pid;
  }
  return { env, req, demoLogin, realLogin, jar };
}
const msg = (r) => decodeURIComponent(new URL(r.location, ORIGIN).searchParams.get('msg') || '');

test('landing and demo pages render; security headers are set', async () => {
  const { req } = setup();
  const home = await req('/');
  assert.equal(home.status, 200);
  assert.match(home.text, /Open an account/);
  assert.match(home.text, /try the sample Computer Science department/);
  assert.match(home.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal((await req('/demo')).status, 200);
});

test('demo is off unless DEMO_MODE is 1', async () => {
  const { req } = setup({ DEMO_MODE: '0' });
  assert.equal((await req('/demo')).status, 404);
  assert.equal((await req('/auth/demo', { method: 'POST', form: { as: 'hod' } })).status, 404);
});

test('HOD sees the overview with the deliberate timetable clash', async () => {
  const { req, demoLogin } = setup();
  const r = await demoLogin('hod');
  assert.equal(r.location, '/a/demo-computer-science');
  const o = await req('/a/demo-computer-science', { as: 'hod' });
  assert.equal(o.status, 200);
  assert.match(o.text, /class="tile t-bad" href="\/a\/demo-computer-science\/timetable"[^]*?<span class="tl">Clashes<\/span><b class="tv">1<\/b>/);
  const t = await req('/a/demo-computer-science/timetable', { as: 'hod' });
  assert.match(t.text, /1 clash found/);
  assert.match(t.text, /CSC 305 and CSC 311: Lecture Theatre 2 is booked twice/);
});

test('adding a clashing class is refused unless "save anyway" is ticked', async () => {
  const { req, demoLogin } = setup();
  await demoLogin('admin');
  const page = await req('/a/demo-computer-science/timetable', { as: 'admin' });
  assert.match(page.text, /Add a class/);
  const clash = { action: 'slot', course_id: '9203', venue_id: '9101', day: '1', start: '08:30', end: '09:30' }; // CSC 101 is in LT1 08:00-10:00 Monday
  const r1 = await req('/a/demo-computer-science/timetable', { method: 'POST', as: 'admin', form: clash });
  assert.match(msg(r1), /^Error: not saved\. CSC 301 and CSC 101/);
  const r2 = await req('/a/demo-computer-science/timetable', { method: 'POST', as: 'admin', form: { ...clash, allow_clash: '1' } });
  assert.match(msg(r2), /Saved with a clash/);
  const ok = await req('/a/demo-computer-science/timetable', { method: 'POST', as: 'admin', form: { ...clash, day: '6' } });
  assert.match(msg(ok), /Class added/);
});

test('lecturer opens check-in; registered student checks in once; others are refused', async () => {
  const { env, req, demoLogin, realLogin } = setup();
  await demoLogin('lecturer');
  await demoLogin('student');
  const open = await req('/a/demo-computer-science/courses/9203/attendance', { method: 'POST', as: 'lecturer', form: { mode: 'qr', code_too: '1' } });
  assert.equal(open.status, 303);
  assert.match(open.location, /^\/a\/demo-computer-science\/meetings\/\d+\/live$/);
  const live = await req(open.location, { as: 'lecturer' });
  assert.equal(live.status, 200);
  // The lecturer allowed a typed code beside the QR, for phones that cannot scan.
  const code = /data-code="([A-Z0-9]{6})"/.exec(live.text)[1];
  const c1 = await req('/checkin', { method: 'POST', as: 'student', form: { code } });
  assert.equal(msg(c1), 'Checked in to CSC 301.');
  const c2 = await req('/checkin', { method: 'POST', as: 'student', form: { code } });
  assert.equal(msg(c2), 'Already checked in to CSC 301.');
  await realLogin('stranger', 'stranger@example.com');
  const c3 = await req('/checkin', { method: 'POST', as: 'stranger', form: { code } });
  assert.match(msg(c3), /not registered for CSC 301/);
  // A lecturer may not open check-in for someone else's course (CSC 305 is the HOD's).
  const notMine = await req('/a/demo-computer-science/courses/9204/checkin', { method: 'POST', as: 'lecturer' });
  assert.equal(notMine.status, 403);
  // Wrong code.
  assert.match(msg(await req('/checkin', { method: 'POST', as: 'student', form: { code: 'ZZZZZZ' } })), /not open/);
  const row = await env.DB.prepare("SELECT offline FROM checkins WHERE person_id = 'demo-student-1' AND meeting_id = (SELECT MAX(id) FROM meetings)").first();
  assert.equal(row.offline, 0);
});

test('offline check-in: accepted later the same day if made while the code was open', async () => {
  const { env, req, demoLogin } = setup();
  await demoLogin('student');
  const opened = new Date(Date.now() - 3 * 3600e3);
  await env.DB.prepare("INSERT INTO meetings (id, account_id, course_id, code, opens_at, closes_at, created_by, created_at) VALUES (8000, 'demo-account', 9203, 'OFF123', ?, ?, 'demo-lecturer', ?)")
    .bind(opened.toISOString(), new Date(opened.getTime() + 15 * 60e3).toISOString(), opened.toISOString()).run();
  const late = await req('/api/checkin', { method: 'POST', as: 'student', body: { code: 'OFF123', at: new Date(opened.getTime() + 5 * 60e3).toISOString() } });
  assert.deepEqual(JSON.parse(late.text), { ok: true, course: 'CSC 301', already: false });
  const row = await env.DB.prepare("SELECT offline FROM checkins WHERE meeting_id = 8000").first();
  assert.equal(row.offline, 1);
  const tooLate = await req('/api/checkin', { method: 'POST', as: 'student', body: { code: 'OFF123', at: new Date(opened.getTime() + 60 * 60e3).toISOString() } });
  assert.equal(JSON.parse(tooLate.text).ok, false, 'made after the code closed');
  const future = await req('/api/checkin', { method: 'POST', as: 'student', body: { code: 'OFF123', at: new Date(Date.now() + 3600e3).toISOString() } });
  assert.match(JSON.parse(future.text).error, /clock is ahead/);
  assert.equal((await req('/api/checkin', { method: 'POST', body: { code: 'OFF123' } })).status, 401);
});

test('open an account, join with the code, approve, and the 50-student cap', async () => {
  const { env, req, realLogin } = setup();
  await realLogin('hod', 'hod@unilag.edu.ng', 'Dr Real HOD');
  const r = await req('/new', { method: 'POST', as: 'hod', form: { kind: 'department', name: 'Department of Physics', institution: 'University of Lagos', email_domain: 'unilag.edu.ng', i_am_hod: '1' } });
  assert.equal(r.status, 303);
  assert.match(r.location, /^\/a\/department-of-physics-university-of-lagos\?/);
  const acc = await env.DB.prepare("SELECT * FROM accounts WHERE slug = 'department-of-physics-university-of-lagos'").first();
  assert.equal(acc.verified, 0);
  assert.equal(acc.student_cap, 50);
  const roles = await env.DB.prepare('SELECT role FROM roles WHERE account_id = ? ORDER BY role').bind(acc.id).all();
  assert.deepEqual(roles.results.map((x) => x.role), ['admin', 'hod']);

  await realLogin('stu', 'ade@student.unilag.edu.ng', 'Ade Student');
  const j = await req('/join', { method: 'POST', as: 'stu', form: { code: acc.join_code, role: 'student', matric: 'PHY/2025/001', level: '100' } });
  assert.match(msg(j), /Request sent to Department of Physics/);
  const peoplePage = await req(`/a/${acc.slug}/people`, { as: 'hod' });
  assert.match(peoplePage.text, /Ade Student/);
  const jr = await env.DB.prepare("SELECT id FROM join_requests WHERE account_id = ?").bind(acc.id).first();
  // Fill the account to its cap, then approval must be refused.
  await env.DB.prepare('UPDATE accounts SET student_cap = 0 WHERE id = ?').bind(acc.id).run();
  const refused = await req(`/a/${acc.slug}/people`, { method: 'POST', as: 'hod', form: { action: 'approve', request_id: String(jr.id) } });
  assert.match(msg(refused), /limit of 0 students/);
  await env.DB.prepare('UPDATE accounts SET student_cap = 50 WHERE id = ?').bind(acc.id).run();
  const ok = await req(`/a/${acc.slug}/people`, { method: 'POST', as: 'hod', form: { action: 'approve', request_id: String(jr.id) } });
  assert.equal(msg(ok), 'Approved.');
  const stuView = await req(`/a/${acc.slug}`, { as: 'stu' });
  assert.match(stuView.text, /PHY\/2025\/001 · 100 level/);
  // A student cannot manage people.
  assert.equal((await req(`/a/${acc.slug}/people`, { as: 'stu' })).status, 403);
});

test('accounts are separate: a member of one cannot open another', async () => {
  const { req, demoLogin, realLogin } = setup();
  await demoLogin('hod');
  await realLogin('other', 'other@example.com');
  await req('/new', { method: 'POST', as: 'other', form: { kind: 'university', name: 'Sample State University' } });
  assert.equal((await req('/a/sample-state-university', { as: 'hod' })).status, 403);
  assert.equal((await req('/a/demo-computer-science/semester', { as: 'other' })).status, 403);
  assert.equal((await req('/a/demo-computer-science/courses/9203', { as: 'other' })).status, 403);
});

test('forms from another site are refused', async () => {
  const { req, demoLogin } = setup();
  await demoLogin('admin');
  const r = await req('/a/demo-computer-science/semester', { method: 'POST', as: 'admin', origin: 'https://evil.example', form: { session_label: '2027/2028' } });
  assert.equal(r.status, 403);
  const none = await req('/a/demo-computer-science/semester', { method: 'POST', as: 'admin', origin: null, form: { session_label: '2027/2028' } });
  assert.equal(none.status, 403);
});

test('semester dates are validated and saved; calendar shows them by audience', async () => {
  const { req, demoLogin } = setup();
  await demoLogin('admin');
  await demoLogin('student');
  const bad = await req('/a/demo-computer-science/semester', { method: 'POST', as: 'admin', form: { session_label: '2026/2027', name: 'Second semester', lectures_start: '2027-03-01', lectures_end: '2027-02-01', exams_start: '2027-06-01', exams_end: '2027-06-10', results_due: '2027-07-01' } });
  assert.match(msg(bad), /Lectures end cannot be before lectures start/);
  const ok = await req('/a/demo-computer-science/semester', { method: 'POST', as: 'admin', form: { session_label: '2026/2027', name: 'Second semester', lectures_start: '2027-03-01', lectures_end: '2027-06-01', exams_start: '2027-06-07', exams_end: '2027-06-18', results_due: '2027-07-02' } });
  assert.match(msg(ok), /Semester saved/);
  const staffCal = await req('/a/demo-computer-science/calendar', { as: 'admin' });
  assert.match(staffCal.text, /Departmental staff meeting/);
  const stuCal = await req('/a/demo-computer-science/calendar', { as: 'student' });
  assert.doesNotMatch(stuCal.text, /Departmental staff meeting/, 'staff-only event hidden from students');
  assert.match(stuCal.text, /300 level course registration closes/);
  assert.match(stuCal.text, /Mid-semester break/);
  assert.equal((await req('/a/demo-computer-science/semester', { as: 'student' })).status, 403);
});

test('owner console: only the owner; verify lifts the cap', async () => {
  const { env, req, realLogin, demoLogin } = setup();
  await realLogin('owner', 'owner@example.com');
  await realLogin('x', 'x@example.com');
  await demoLogin('hod');
  assert.equal((await req('/owner', { as: 'x' })).status, 403);
  await req('/new', { method: 'POST', as: 'x', form: { kind: 'department', name: 'Department of Law', institution: 'Sample University' } });
  const acc = await env.DB.prepare("SELECT id FROM accounts WHERE slug = 'department-of-law-sample-university'").first();
  const page = await req('/owner', { as: 'owner' });
  assert.match(page.text, /Department of Law/);
  const v = await req('/owner', { method: 'POST', as: 'owner', form: { action: 'verify', account_id: acc.id, cap: '1200' } });
  assert.match(msg(v), /verified, limit 1200/);
  const after = await env.DB.prepare('SELECT verified, student_cap FROM accounts WHERE id = ?').bind(acc.id).first();
  assert.deepEqual({ ...after }, { verified: 1, student_cap: 1200 });
});

test('every demo page stays within the free plan limit of 50 database queries', async () => {
  const { env, req, demoLogin } = setup();
  for (const who of ['hod', 'admin', 'lecturer', 'student']) await demoLogin(who);
  const pages = [['hod', '/a/demo-computer-science'], ['hod', '/a/demo-computer-science/people'], ['admin', '/a/demo-computer-science/timetable'], ['admin', '/a/demo-computer-science/courses'],
    ['lecturer', '/a/demo-computer-science'], ['lecturer', '/a/demo-computer-science/courses/9203'], ['student', '/a/demo-computer-science'], ['student', '/a/demo-computer-science/calendar'], ['student', '/me'],
    ['hod', '/a/demo-computer-science/settings'], ['lecturer', '/a/demo-computer-science/joiners'], ['lecturer', '/a/demo-computer-science/notifications'], ['hod', '/a/demo-computer-science/assessments/9507'], ['hod', '/me'], ['student', '/a/demo-computer-science/transcript'], ['hod', '/a/demo-computer-science/transcript'], ['hod', '/a/demo-computer-science/transcript?student=demo-student-7'], ['hod', '/a/demo-computer-science/import'], ['student', '/a/demo-computer-science/courses'], ['hod', '/a/demo-computer-science/semester'], ['hod', '/a/demo-computer-science/courses/9205']];
  for (const [who, path] of pages) {
    env.DB.queries = 0;
    const r = await req(path, { as: who });
    assert.equal(r.status, 200, path);
    assert.ok(env.DB.queries <= 50, `${path}: ${env.DB.queries} queries`);
  }
});
