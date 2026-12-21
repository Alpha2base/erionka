// Pilot demo: a sample department with made-up people, so the app can be shown before Google sign-in is set up.
// Only active when DEMO_MODE = "1". Demo people use the reserved .invalid domain, so they can never be real accounts.

import { html, nowIso, randomId, redirect, HttpError } from './util.js';
import { page } from './layout.js';
import { signSession, sessionCookie, safeNext } from './auth.js';

export const DEMO_SLUG = 'demo-computer-science';
const DEMO_ACCOUNT = 'demo-account';
const DOMAIN = 'demo.erionka.invalid';

export const PERSONAS = {
  hod: { id: 'demo-hod', name: 'Dr Ada Okoro (HOD)', email: `hod@${DOMAIN}`, roles: ['hod', 'lecturer'] },
  admin: { id: 'demo-admin', name: 'Mr Tunde Bello (Administrator)', email: `admin@${DOMAIN}`, roles: ['admin'] },
  lecturer: { id: 'demo-lecturer', name: 'Dr Ngozi Eze (Lecturer)', email: `lecturer@${DOMAIN}`, roles: ['lecturer'] },
  student: { id: 'demo-student-1', name: 'Chioma Adeyemi (Student)', email: `student1@${DOMAIN}`, roles: ['student'] },
};

const FIRST = ['Chioma', 'Emeka', 'Aisha', 'Tobi', 'Ifeoma', 'Musa', 'Kemi', 'Obinna', 'Zainab', 'Segun', 'Amaka', 'Ibrahim', 'Funmi', 'Chidi', 'Hauwa', 'Dayo', 'Nneka', 'Yusuf', 'Bisi', 'Uche'];
const LAST = ['Adeyemi', 'Okafor', 'Bello', 'Eze', 'Ibrahim', 'Okeke', 'Adebayo', 'Nwosu', 'Abubakar', 'Ogunleye'];

// Dates relative to today, so the demo always has a running semester.
const day = (offset) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);

// SQL literal for internal constants only (never user input).
const lit = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);

// Builds a few multi-row INSERTs, so seeding uses about a dozen queries (the free plan allows 50 per request).
function inserts(table, cols, rows, chunk = 150) {
  const out = [];
  for (let i = 0; i < rows.length; i += chunk) {
    out.push(`INSERT INTO ${table} (${cols.join(', ')}) VALUES ${rows.slice(i, i + chunk).map((r) => `(${r.map(lit).join(', ')})`).join(', ')}`);
  }
  return out;
}

export function demoSql(now = nowIso()) {
  const A = DEMO_ACCOUNT;
  const accounts = [[A, DEMO_SLUG, 'Department of Computer Science', 'department', 'Sample University (demo)', DOMAIN, 'DEMOJOIN', 1, 1000, 'demo', 1, now]];
  const people = [], roles = [], students = [], regs = [], checkins = [], meetings = [];
  for (const p of Object.values(PERSONAS)) {
    people.push([p.id, p.email, p.name, now]);
    for (const r of p.roles) roles.push([p.id, A, r, '', now]);
  }
  people.push(['demo-lecturer-2', `lecturer2@${DOMAIN}`, 'Prof Bayo Ade', now]);
  roles.push(['demo-lecturer-2', A, 'lecturer', '', now], ['demo-lecturer', A, 'level_adviser', '300', now]);

  const semesters = [[9001, A, '2026/2027', 'First semester', day(-21), day(63), day(70), day(84), day(105), now]];
  const events = [
    [A, 'Mid-semester break', day(28), day(32), 'account', null, 1, now],
    [A, 'Departmental staff meeting', day(3), day(3), 'staff', null, 0, now],
    [A, '300 level course registration closes', day(5), day(5), 'level', 300, 0, now],
  ];
  const venues = [[9101, A, 'Lecture Theatre 1', 250], [9102, A, 'Lecture Theatre 2', 150], [9103, A, 'Computer Lab 2', 60]];
  const courses = [
    [9201, A, 9001, 'CSC 101', 'Introduction to Computing', 3, 100, 'demo-lecturer-2'], [9202, A, 9001, 'CSC 201', 'Programming in Python', 3, 200, 'demo-lecturer'],
    [9203, A, 9001, 'CSC 301', 'Operating Systems', 3, 300, 'demo-lecturer'], [9204, A, 9001, 'CSC 305', 'Databases', 3, 300, 'demo-hod'],
    [9205, A, 9001, 'CSC 311', 'Computer Networks', 3, 300, 'demo-lecturer-2'], [9206, A, 9001, 'CSC 401', 'Software Engineering', 3, 400, 'demo-hod'],
  ];
  // Monday to Friday. One deliberate clash: CSC 305 and CSC 311 overlap in Lecture Theatre 2 on Tuesday.
  const slots = [
    [9201, 9101, 1, 480, 600], [9202, 9103, 1, 600, 720], [9203, 9102, 1, 720, 840], [9204, 9102, 2, 600, 720],
    [9205, 9102, 2, 660, 780], [9206, 9101, 3, 480, 600], [9203, 9101, 3, 600, 720], [9202, 9103, 4, 480, 600],
    [9204, 9101, 4, 720, 840], [9205, 9103, 5, 480, 600], [9201, 9101, 5, 600, 720],
  ].map((r) => [A, ...r]);
  for (const [course, n] of [[9203, 6], [9204, 6], [9205, 5]]) {
    for (let k = 0; k < n; k++) {
      const id = 9300 + meetings.length;
      const opens = new Date(Date.now() - (20 - k * 3) * 864e5);
      meetings.push([id, A, course, `DM${String(id).slice(-4)}`, opens.toISOString(), new Date(opens.getTime() + 15 * 60e3).toISOString(), 'demo-lecturer', now]);
    }
  }
  // 40 students at 300 level (the student persona is the first), registered for the three 300 level courses.
  for (let i = 1; i <= 40; i++) {
    const id = i === 1 ? PERSONAS.student.id : `demo-student-${i}`;
    if (i > 1) {
      people.push([id, `student${i}@${DOMAIN}`, `${FIRST[i % FIRST.length]} ${LAST[(i * 3 + Math.floor(i / FIRST.length)) % LAST.length]}`, now]);
      roles.push([id, A, 'student', '', now]);
    }
    students.push([A, id, `CSC/2024/${String(i).padStart(3, '0')}`, 300, 'B.Sc. Computer Science']);
    for (const course of [9203, 9204, 9205]) {
      regs.push([course, id, A]);
      // Most students attend most classes; every seventh attends about half, so the at-risk view has examples.
      meetings.filter((m) => m[2] === course).forEach((m, k) => {
        if (i % 7 === 0 ? k % 2 === 0 : (i + k) % 9 !== 0) checkins.push([m[0], id, A, m[4], m[4], i % 5 === 0 ? 1 : 0]);
      });
    }
  }
  return [
    ...inserts('accounts', ['id', 'slug', 'name', 'kind', 'institution', 'email_domain', 'join_code', 'verified', 'student_cap', 'plan', 'demo', 'created_at'], accounts),
    ...inserts('people', ['id', 'email', 'name', 'created_at'], people),
    ...inserts('roles', ['person_id', 'account_id', 'role', 'scope', 'created_at'], roles),
    ...inserts('semesters', ['id', 'account_id', 'session_label', 'name', 'lectures_start', 'lectures_end', 'exams_start', 'exams_end', 'results_due', 'created_at'], semesters),
    ...inserts('events', ['account_id', 'title', 'start_date', 'end_date', 'visibility', 'level', 'is_closure', 'created_at'], events),
    ...inserts('venues', ['id', 'account_id', 'name', 'capacity'], venues),
    ...inserts('courses', ['id', 'account_id', 'semester_id', 'code', 'title', 'units', 'level', 'lecturer_id'], courses),
    ...inserts('slots', ['account_id', 'course_id', 'venue_id', 'day', 'start_min', 'end_min'], slots),
    ...inserts('meetings', ['id', 'account_id', 'course_id', 'code', 'opens_at', 'closes_at', 'created_by', 'created_at'], meetings),
    ...inserts('students', ['account_id', 'person_id', 'matric', 'level', 'programme'], students),
    ...inserts('registrations', ['course_id', 'person_id', 'account_id'], regs),
    ...inserts('checkins', ['meeting_id', 'person_id', 'account_id', 'at', 'received_at', 'offline'], checkins),
  ];
}

export async function ensureDemo(env) {
  if (await env.DB.prepare('SELECT 1 FROM accounts WHERE id = ?').bind(DEMO_ACCOUNT).first()) return;
  try {
    await env.DB.batch(demoSql().map((sql) => env.DB.prepare(sql)));
  } catch (e) {
    // Two first visitors at once: the other request seeded it. Anything else is a real error.
    if (!(await env.DB.prepare('SELECT 1 FROM accounts WHERE id = ?').bind(DEMO_ACCOUNT).first())) throw e;
  }
}

export function demoPage(ctx) {
  if (ctx.env.DEMO_MODE !== '1') throw new HttpError(404, 'Not found');
  return page({ title: 'Demo', person: ctx.person, body: html`<h1>Try the pilot demo</h1>
    <p>A sample Computer Science department with 40 students at 300 level, six courses, a timetable (with one clash on purpose) and some attendance. Everything is made up. Pick who to be:</p>
    <table>${Object.entries(PERSONAS).map(([k, p]) => html`<tr><td>${p.name}</td><td><form class="inline" method="post" action="/auth/demo"><input type="hidden" name="as" value="${k}"><button>Sign in as ${k}</button></form></td></tr>`)}</table>
    <p class="muted">Changes you make in the demo are visible to other visitors.</p>` });
}

export async function demoSignIn(ctx) {
  const { env, request } = ctx;
  if (env.DEMO_MODE !== '1') throw new HttpError(404, 'Not found');
  const f = await request.formData();
  const as = f.get('as');
  const next = f.get('next') ? safeNext(f.get('next')) : `/a/${DEMO_SLUG}`;
  await ensureDemo(env);
  let id;
  if (as === 'newstudent') {
    // A fresh demo person with no department yet, to try first-scan registration.
    id = 'demo-new-' + randomId(6);
    await env.DB.prepare('INSERT INTO people (id, email, name, created_at) VALUES (?, ?, ?, ?)').bind(id, `${id}@${DOMAIN}`, 'New Student (Demo)', nowIso()).run();
  } else {
    const p = PERSONAS[as];
    if (!p) throw new HttpError(400, 'Unknown demo person.');
    id = p.id;
  }
  return redirect(next, 303, { 'set-cookie': sessionCookie(request, await signSession(env, id)) });
}
