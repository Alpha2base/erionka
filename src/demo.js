// Pilot demo: a sample department with made-up people, so the app can be shown before Google sign-in is set up.
// DEMO_MODE = "owner": only the platform owner can open it (see demoAllowed in auth.js); "1": anyone can. Demo people use the reserved .invalid domain, so they can never be real accounts.

import { html, nowIso, randomId, redirect, HttpError } from './util.js';
import { page } from './layout.js';
import { icon } from './dashboard.js';
import { signSession, sessionCookie, safeNext, signValue, ownerBehind, demoCookie, clearCookie, isDemoPerson, DEMO_DOMAIN as DOMAIN, DEMO_COOKIE } from './auth.js';

export const DEMO_SLUG = 'demo-computer-science';
const DEMO_ACCOUNT = 'demo-account';

export const PERSONAS = {
  hod: { id: 'demo-hod', name: 'Dr Ada Okoro (HOD)', email: `hod@${DOMAIN}`, roles: ['hod', 'lecturer'] },
  admin: { id: 'demo-admin', name: 'Mr Tunde Bello (Administrator)', email: `admin@${DOMAIN}`, roles: ['admin'] },
  coordinator: { id: 'demo-coordinator', name: 'Mrs Ruth Obi (Course coordinator)', email: `coordinator@${DOMAIN}`, roles: ['course_coordinator'] },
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

// Teaching extras (course teams, materials, assessments with marks, a one-off class, staff phones).
// Seeded separately, so demo databases created before these features get them too. Marker: assessment 9501.
export function demoExtrasSql(now = nowIso()) {
  const A = DEMO_ACCOUNT;
  const at = (offset) => new Date(Date.now() + offset * 864e5).toISOString();
  const phones = [['demo-coordinator', '+234 803 000 0005'], ['demo-hod', '+234 803 000 0001'], ['demo-admin', '+234 803 000 0002'], ['demo-lecturer', '+234 803 000 0003'], ['demo-lecturer-2', '+234 803 000 0004']];
  const team = [[9203, 'demo-lecturer-2', A, 'lecturer'], [9203, 'demo-hod', A, 'moderator'], [9204, 'demo-lecturer', A, 'moderator'], [9205, 'demo-lecturer', A, 'lecturer'], [9205, 'demo-hod', A, 'moderator']];
  const oneOff = [[A, 9203, 9103, new Date(day(10) + 'T12:00:00Z').getUTCDay() || 7, 900, 1020, 'demo-lecturer-2', day(10), 40]];
  const materials = [
    [A, 9203, 'link', 'Reading: Operating system (overview)', 'https://en.wikipedia.org/wiki/Operating_system', 'Read before week 3.', 'demo-lecturer', now],
    [A, 9203, 'link', 'Reading: Process scheduling', 'https://en.wikipedia.org/wiki/Scheduling_(computing)', null, 'demo-lecturer', now],
    [A, 9204, 'link', 'Reading: Relational databases', 'https://en.wikipedia.org/wiki/Relational_database', null, 'demo-hod', now],
  ];
  // id, course, kind, title, instructions, mode, max, weight, opens, due, limit, published, released
  const asm = [
    [9501, 9203, 'quiz', 'Quiz 1: Processes and threads', 'Answer all four questions. 15 minutes.', 'online', 10, 10, at(-14), at(-10), 15, 1, 1],
    [9502, 9203, 'ca', 'CA test 1', 'Written test in class.', 'offline', 20, 20, null, at(-7), null, 1, 1],
    [9503, 9203, 'assignment', 'Assignment: scheduler simulation', 'Write a round-robin scheduler simulation and share the Google Drive link to your report.', 'upload', 30, 10, at(-3), at(9), null, 1, 0],
    [9504, 9203, 'exam', 'Examination', 'Written examination in the exam period.', 'offline', 70, 60, null, null, null, 1, 0],
    [9505, 9204, 'quiz', 'Quiz 1: SQL basics', 'Four short questions.', 'online', 10, 10, at(-12), at(-8), 10, 1, 1],
    [9506, 9204, 'ca', 'CA test 1', 'Written test in class.', 'offline', 20, 20, null, at(-5), null, 1, 1],
    [9507, 9205, 'quiz', 'Quiz 1: The OSI model', 'Open now. You have 10 minutes once you start.', 'online', 6, 10, at(-1), at(7), 10, 1, 0],
  ].map(([id, c, k, t, ins, mode, max, w, o, d, lim, pub, rel]) => [id, A, c, k, t, ins, mode, max, w, o, d, lim, 0, pub, rel, 'demo-lecturer', now]);
  const J = JSON.stringify;
  // id, assessment, position, type, prompt, options, answer, points
  const qs = [
    [9601, 9501, 1, 'choice', 'Which state is a process in while it waits for input/output?', J(['Running', 'Ready', 'Blocked', 'Terminated']), J('Blocked'), 2],
    [9602, 9501, 2, 'checkbox', 'Which of these do threads of one process share?', J(['Address space', 'Stack', 'Open files', 'Program counter']), J(['Address space', 'Open files']), 3],
    [9603, 9501, 3, 'short', 'What is the name for switching the CPU from one process to another?', null, J('context switch|context switching'), 2],
    [9604, 9501, 4, 'number', 'Three processes take 3, 6 and 9 ms and run first come, first served. What is the average waiting time in ms?', null, J('5'), 3],
    [9605, 9505, 1, 'choice', 'Which SQL statement removes rows from a table?', J(['DROP', 'DELETE', 'REMOVE', 'TRUNCATE COLUMN']), J('DELETE'), 3],
    [9606, 9505, 2, 'dropdown', 'Which key uniquely identifies a row?', J(['Foreign key', 'Primary key', 'Index']), J('Primary key'), 2],
    [9607, 9505, 3, 'short', 'Which clause filters groups after GROUP BY?', null, J('having'), 3],
    [9608, 9505, 4, 'scale', 'How confident are you writing joins? (not marked)', J(['1', '2', '3', '4', '5']), null, 2],
    [9609, 9507, 1, 'choice', 'How many layers does the OSI model have?', J(['4', '5', '7', '9']), J('7'), 2],
    [9610, 9507, 2, 'dropdown', 'Which layer does IP belong to?', J(['Data link', 'Network', 'Transport', 'Session']), J('Network'), 2],
    [9611, 9507, 3, 'paragraph', 'In two sentences, explain why layering helps.', null, null, 2],
  ].map(([id, a, pos, type, prompt, opts, ans, pts]) => [id, A, a, pos, type, prompt, opts, ans, pts, 1]);
  const subs = [];
  for (let i = 1; i <= 40; i++) {
    const id = i === 1 ? PERSONAS.student.id : `demo-student-${i}`;
    const weak = i % 7 === 0, f = ((i * 37) % 11) / 10;   // a spread of results; every seventh student struggles
    const mark = (max, lo, hi) => Math.round((weak ? 0.2 + f * 0.25 : lo + f * (hi - lo)) * max);
    const ca1 = mark(20, 0.45, 0.95), ca2 = mark(20, 0.4, 0.9);
    // Quiz answers: each student gets some questions right, and the mark follows from the answers.
    const ok = (k) => (weak ? (i + k) % 3 === 0 : (i + k) % 4 !== 0);
    const a1 = { 9601: ok(1) ? 'Blocked' : 'Ready', 9602: ok(2) ? ['Address space', 'Open files'] : ['Address space', 'Stack'], 9603: ok(3) ? 'context switch' : 'interrupt', 9604: ok(4) ? '5' : '6' };
    const quiz1 = (ok(1) ? 2 : 0) + (ok(2) ? 3 : 0) + (ok(3) ? 2 : 0) + (ok(4) ? 3 : 0);
    const a2 = { 9605: ok(2) ? 'DELETE' : 'DROP', 9606: ok(3) ? 'Primary key' : 'Index', 9607: ok(4) ? 'HAVING' : 'WHERE', 9608: String(1 + (i % 5)) };
    const quiz2 = (ok(2) ? 3 : 0) + (ok(3) ? 2 : 0) + (ok(4) ? 3 : 0) + 2;   // the confidence scale is marked by hand: 2 for answering
    subs.push([A, 9501, id, 'marked', J(a1), null, quiz1, quiz1, null, at(-12), at(-12), 'demo-lecturer', at(-10)]);
    subs.push([A, 9502, id, 'marked', null, null, null, ca1, ca1 < 8 ? 'See me about this.' : null, null, at(-7), 'demo-lecturer', at(-6)]);
    subs.push([A, 9505, id, 'marked', J(a2), null, quiz2 - 2, quiz2, null, at(-10), at(-10), 'demo-hod', at(-8)]);
    subs.push([A, 9506, id, 'marked', null, null, null, ca2, null, null, at(-5), 'demo-hod', at(-4)]);
    if (i % 2 === 0) subs.push([A, 9503, id, 'submitted', null, `https://drive.google.com/file/d/demo-report-${i}/view`, null, null, null, at(-1), at(-1), null, null]);
  }
  return [
    ...phones.map(([id, ph]) => `UPDATE people SET phone = ${lit(ph)} WHERE id = ${lit(id)} AND phone IS NULL`),
    ...inserts('course_staff', ['course_id', 'person_id', 'account_id', 'role'], team),
    ...inserts('slots', ['account_id', 'course_id', 'venue_id', 'day', 'start_min', 'end_min', 'lecturer_id', 'on_date', 'seats'], oneOff),
    ...inserts('materials', ['account_id', 'course_id', 'kind', 'title', 'url', 'note', 'created_by', 'created_at'], materials),
    ...inserts('assessments', ['id', 'account_id', 'course_id', 'kind', 'title', 'instructions', 'mode', 'max_score', 'weight', 'opens_at', 'due_at', 'time_limit_min', 'shuffle', 'published', 'released', 'created_by', 'created_at'], asm),
    ...inserts('questions', ['id', 'account_id', 'assessment_id', 'position', 'type', 'prompt', 'options', 'answer', 'points', 'required'], qs),
    ...inserts('submissions', ['account_id', 'assessment_id', 'person_id', 'status', 'answers', 'link', 'auto_score', 'score', 'feedback', 'started_at', 'submitted_at', 'marked_by', 'marked_at'], subs),
  ];
}

// Course types (C, E, O), how check-ins were made, and one class marked by hand. Marker: meeting 9390.
export function demoAttendanceSql(now = nowIso()) {
  const A = DEMO_ACCOUNT;
  const at = new Date(Date.now() - 2 * 864e5); at.setUTCHours(13, 0, 0, 0);
  const iso = at.toISOString();
  const present = [];
  for (let i = 1; i <= 40; i++) if (i % 6 !== 0) present.push([9390, i === 1 ? PERSONAS.student.id : `demo-student-${i}`, A, iso, iso, 0, 'manual', 'demo-lecturer']);
  return [
    `UPDATE courses SET category = 'E' WHERE account_id = ${lit(A)} AND id IN (9205, 9206)`,
    `UPDATE courses SET category = 'O' WHERE account_id = ${lit(A)} AND id = 9201`,
    `UPDATE checkins SET method = CASE WHEN offline = 1 THEN 'code' WHEN (meeting_id + length(person_id)) % 4 = 0 THEN 'code' ELSE 'scan' END WHERE account_id = ${lit(A)} AND method IS NULL`,
    `INSERT INTO meetings (id, account_id, course_id, code, opens_at, closes_at, created_by, created_at, mode) VALUES (9390, ${lit(A)}, 9204, '-', ${lit(iso)}, ${lit(iso)}, 'demo-lecturer', ${lit(now)}, 'manual')`,
    ...inserts('checkins', ['meeting_id', 'person_id', 'account_id', 'at', 'received_at', 'offline', 'method', 'marked_by'], present),
  ];
}

// Results across semesters (a past semester with released exam results, for CGPA and transcripts), course
// registration rules, programmes with their own course types, moderation and the review of new students.
// Seeded separately so older demo databases get it too. Marker: semester 9000.
export function demoRecordsSql(now = nowIso()) {
  const A = DEMO_ACCOUNT;
  const courses = [[9211, A, 9000, 'CSC 202', 'Data Structures', 3, 200, 'demo-lecturer', 'C'], [9212, A, 9000, 'CSC 204', 'Discrete Mathematics', 2, 200, 'demo-lecturer-2', 'C'],
    [9213, A, 9000, 'MTH 202', 'Linear Algebra', 3, 200, 'demo-hod', 'C'], [9214, A, 9000, 'CSC 206', 'Web Programming', 2, 200, 'demo-lecturer', 'E']];
  const asm = courses.map(([id, , , code]) => [id + 300, A, id, 'exam', `${code} Examination`, 'Written examination.', 'offline', 100, 100, null, null, null, 0, 1, 1, 'demo-lecturer', now, 'approved', 'demo-hod', now]);
  const regs = [], subs = [];
  for (let i = 1; i <= 40; i++) {
    const id = i === 1 ? PERSONAS.student.id : `demo-student-${i}`;
    for (const [cid] of courses) {
      if (cid === 9214 && i % 3 === 0) continue;
      regs.push([cid, id, A]);
      // Marks spread across the grades; every seventh student fails Discrete Mathematics (a carry-over).
      const base = 38 + ((i * 13 + cid * 7) % 50);
      const score = cid === 9212 && i % 7 === 0 ? 31 + (i % 8) : Math.min(95, base + (i === 1 ? 12 : 0));
      subs.push([A, cid + 300, id, 'marked', score, 'demo-hod', now]);
    }
  }
  const notes = [
    [A, 'demo-lecturer', 'moderation', 'Prof Bayo Ade asks you to moderate CSC 311 Quiz 1: The OSI model.', `/a/${DEMO_SLUG}/assessments/9507`, now],
    [A, 'demo-hod', 'moderation', 'Prof Bayo Ade asks you to moderate CSC 311 Quiz 1: The OSI model.', `/a/${DEMO_SLUG}/assessments/9507`, now],
    [A, 'demo-lecturer', 'joiner', 'Two students joined CSC 301 by scanning in class. Confirm them as students, keep them pending, or remove them.', `/a/${DEMO_SLUG}/joiners`, now],
  ];
  return [
    `INSERT INTO semesters (id, account_id, session_label, name, lectures_start, lectures_end, exams_start, exams_end, results_due, reg_opens, reg_closes, min_units, max_units, created_at) VALUES (9000, ${lit(A)}, '2025/2026', 'Second semester', ${lit(day(-250))}, ${lit(day(-160))}, ${lit(day(-150))}, ${lit(day(-140))}, ${lit(day(-110))}, ${lit(day(-260))}, ${lit(day(-236))}, 6, 24, ${lit(now)})`,
    `UPDATE semesters SET reg_opens = ${lit(day(-28))}, reg_closes = ${lit(day(14))}, min_units = 9, max_units = 24 WHERE id = 9001 AND account_id = ${lit(A)}`,
    ...inserts('courses', ['id', 'account_id', 'semester_id', 'code', 'title', 'units', 'level', 'lecturer_id', 'category'], courses),
    ...inserts('registrations', ['course_id', 'person_id', 'account_id'], regs),
    ...inserts('assessments', ['id', 'account_id', 'course_id', 'kind', 'title', 'instructions', 'mode', 'max_score', 'weight', 'opens_at', 'due_at', 'time_limit_min', 'shuffle', 'published', 'released', 'created_by', 'created_at', 'moderation', 'moderated_by', 'moderated_at'], asm),
    ...inserts('submissions', ['account_id', 'assessment_id', 'person_id', 'status', 'score', 'marked_by', 'marked_at'], subs),
    // Programmes: most students take Computer Science, every fifth Mathematics; two courses differ by programme.
    `UPDATE students SET programme = 'B.Sc. Mathematics' WHERE account_id = ${lit(A)} AND CAST(substr(matric, -3) AS INTEGER) % 5 = 0`,
    ...inserts('course_programmes', ['course_id', 'account_id', 'programme', 'category'], [[9205, A, 'B.Sc. Mathematics', 'C'], [9204, A, 'B.Sc. Mathematics', 'E']]),
    // Released results were moderated; the CSC 311 quiz waits for moderation by another tutor on its team.
    `UPDATE assessments SET moderation = 'approved', moderated_by = 'demo-hod', moderated_at = ${lit(now)} WHERE account_id = ${lit(A)} AND released = 1 AND moderation = 'none'`,
    `UPDATE assessments SET moderation = 'requested', moderation_by = 'demo-lecturer-2' WHERE account_id = ${lit(A)} AND id = 9507`,
    ...inserts('notifications', ['account_id', 'person_id', 'kind', 'body', 'link', 'created_at'], notes),
    // Two students joined CSC 301 by scanning in class and wait for the lecturer's review.
    `UPDATE registrations SET review = 'new', joined_at = ${lit(now)} WHERE account_id = ${lit(A)} AND course_id = 9203 AND person_id IN (SELECT person_id FROM registrations WHERE account_id = ${lit(A)} AND course_id = 9203 AND person_id <> 'demo-student-1' ORDER BY person_id DESC LIMIT 2)`,
  ];
}

async function ensureDemoRecords(env) {
  if (await env.DB.prepare('SELECT 1 FROM semesters WHERE id = 9000').first()) return;
  try { await env.DB.batch(demoRecordsSql().map((sql) => env.DB.prepare(sql))); }
  catch (e) { if (!(await env.DB.prepare('SELECT 1 FROM semesters WHERE id = 9000').first())) throw e; }
}

async function ensureDemoAttendance(env) {
  if (await env.DB.prepare('SELECT 1 FROM meetings WHERE id = 9390').first()) return;
  try { await env.DB.batch(demoAttendanceSql().map((sql) => env.DB.prepare(sql))); }
  catch (e) { if (!(await env.DB.prepare('SELECT 1 FROM meetings WHERE id = 9390').first())) throw e; }
}

// The course coordinator came after the first demo databases were seeded: add them where missing.
async function ensureCoordinator(env) {
  const c = PERSONAS.coordinator;
  if (await env.DB.prepare('SELECT 1 FROM people WHERE id = ?').bind(c.id).first()) return;
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO people (id, email, name, phone, created_at) VALUES (?, ?, ?, ?, ?)').bind(c.id, c.email, c.name, '+234 803 000 0005', now),
    env.DB.prepare("INSERT OR IGNORE INTO roles (person_id, account_id, role, scope, created_at) VALUES (?, ?, 'course_coordinator', '', ?)").bind(c.id, DEMO_ACCOUNT, now),
  ]);
}

export async function ensureDemoExtras(env) {
  if (await env.DB.prepare('SELECT 1 FROM assessments WHERE id = 9501').first()) return;
  try {
    await env.DB.batch(demoExtrasSql().map((sql) => env.DB.prepare(sql)));
  } catch (e) {
    if (!(await env.DB.prepare('SELECT 1 FROM assessments WHERE id = 9501').first())) throw e;
  }
}

// What each demo person is there to show, with the icon used on their tile.
const PERSONA_TILES = {
  hod: { ic: 'flag', tone: '', what: 'Whole department: dashboard tiles, analytics with filters, clashes, semester dates, course types.' },
  admin: { ic: 'people', tone: '', what: 'Students, join requests, staff directory, timetable and course set-up.' },
  coordinator: { ic: 'chart', tone: '', what: 'Oversight of every course: reports, registers and assessment progress.' },
  lecturer: { ic: 'finger', tone: 'warn', what: 'Take attendance by QR, typed code or by hand; student lists; marking.' },
  student: { ic: 'user', tone: '', what: 'Register or drop courses (C, E, O), check in, assessments, my progress.' },
  newstudent: { ic: 'check', tone: '', what: 'A brand-new account with no department, to try first-scan registration.' },
};

export function demoPage(ctx) {
  if (!ctx.demo) throw new HttpError(404, 'Page not found.');
  return page({ title: 'Demo', person: ctx.person, body: html`<div class="dash"><h1>Try the pilot demo</h1>${demoPeople(ctx)}</div>` });
}

// Who to be in the demo. Also the Demo tab of the owner console.
export function demoPeople(ctx) {
  const own = ctx.env.DEMO_MODE === 'owner';
  const people = [...Object.entries(PERSONAS).map(([k, p]) => [k, p.name]), ['newstudent', 'New student (no department yet)']];
  return html`<p>A sample Computer Science department with 40 students at 300 level, six courses, a timetable (with one clash on purpose), attendance, quizzes and marks. Everything is made up. Pick who to be:</p>
    <div class="tiles demo-tiles">${people.map(([k, name]) => {
      const t = PERSONA_TILES[k];
      return html`<form class="tile ${t.tone ? `t-${t.tone}` : ''}" method="post" action="/auth/demo" data-tilt>
        <input type="hidden" name="as" value="${k}">
        <span class="ti">${icon(t.ic)}</span><b class="tl">${name}</b><small>${t.what}</small>
        <button>Sign in as ${k}</button></form>`;
    })}</div>
    <p class="muted">New in the demo: a dashboard of tiles, Back and Home on every page, three ways to take attendance, compulsory, elective and optional courses, and analytics you can filter and export.</p>
    <p class="muted">${own ? 'Only you, the site owner, can open the demo. Sign out ends it.' : 'Changes you make in the demo are visible to other visitors.'}</p>
    ${own && isDemoPerson(ctx.person) ? html`<form method="post" action="/auth/demo"><button class="quiet" name="as" value="me">Back to my own account</button></form>` : ''}`;
}

export async function demoSignIn(ctx) {
  const { env, request } = ctx;
  if (!ctx.demo) throw new HttpError(404, 'Page not found.');
  const f = await request.formData();
  const as = f.get('as');
  const owner = env.DEMO_MODE === 'owner' ? await ownerBehind(env, request, ctx.person) : null;
  if (as === 'me') {
    if (!owner) throw new HttpError(400, 'Unknown demo person.');
    const back = redirect('/me', 303, { 'set-cookie': sessionCookie(request, await signSession(env, owner.id)) });
    back.headers.append('set-cookie', clearCookie(request, DEMO_COOKIE));
    return back;
  }
  const next = f.get('next') ? safeNext(f.get('next')) : `/a/${DEMO_SLUG}`;
  await ensureDemo(env);
  await ensureDemoExtras(env);
  await ensureCoordinator(env);
  await ensureDemoAttendance(env);
  await ensureDemoRecords(env);
  await env.DB.prepare('INSERT OR IGNORE INTO consents (account_id, person_id, at) SELECT DISTINCT account_id, person_id, ? FROM roles WHERE account_id = ?').bind(nowIso(), DEMO_ACCOUNT).run();
  let id;
  if (as === 'newstudent') {
    // A fresh demo person with no department yet, to try first-scan registration.
    id = 'demo-new-' + randomId(6);
    await env.DB.prepare('INSERT INTO people (id, email, name, created_at) VALUES (?, ?, ?, ?)').bind(id, `${id}@${DOMAIN}`, 'New Student (Demo)', nowIso()).run();
  } else {
    const p = PERSONAS[as];
    if (!p) throw new HttpError(400, 'Unknown demo person.');
    id = p.id;
    // Demo people are shared: forget a phone an earlier visitor secured, so the next one can try it too.
    const old = new Date(Date.now() - 30 * 60e3).toISOString();
    await env.DB.batch([
      env.DB.prepare("UPDATE passkeys SET status = 'revoked', revoked_at = ?, revoke_reason = 'Demo reset' WHERE person_id = ? AND status = 'active' AND created_at < ?").bind(nowIso(), id, old),
      env.DB.prepare("UPDATE devices SET status = 'revoked' WHERE person_id = ? AND status = 'active' AND created_at < ?").bind(id, old),
      env.DB.prepare("DELETE FROM phone_requests WHERE person_id = ? AND requested_at < ?").bind(id, old),
    ]);
  }
  const res = redirect(next, 303, { 'set-cookie': sessionCookie(request, await signSession(env, id)) });
  if (owner) res.headers.append('set-cookie', demoCookie(request, await signValue(env, { owner: owner.id }, 14 * 864e5)));
  return res;
}
