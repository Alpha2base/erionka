// Fills a local SQLite file with made-up departments, students and a semester of attendance and marks, for tools/load-test.mjs.
// node --no-warnings tools/load-seed.mjs <file> <departments> <students per department> [migrations to apply, default all]
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync, rmSync } from 'node:fs';

const [file, D = 50, S = 500, upTo = '9999'] = process.argv.slice(2);
rmSync(file, { force: true });
const db = new DatabaseSync(file);
db.exec('PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF; PRAGMA foreign_keys = OFF; PRAGMA cache_size = -500000');
const dir = new URL('../migrations/', import.meta.url);
for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql') && f.slice(0, 4) <= upTo).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));

const MEETINGS = 24, PER_LEVEL = 8, LEVELS = [100, 200, 300, 400];
const now = Date.now(), iso = (days, min = 0) => new Date(now + days * 864e5 + min * 6e4).toISOString(), day = (n) => iso(n).slice(0, 10);
const into = (t, cols) => { const s = db.prepare(`INSERT INTO ${t} (${cols}) VALUES (${cols.split(',').map(() => '?').join(',')})`); return (...a) => s.run(...a); };
const account = into('accounts', 'id,slug,name,kind,institution,join_code,verified,student_cap,created_at');
const person = into('people', 'id,email,name,created_at'), role = into('roles', 'person_id,account_id,role,created_at');
const student = into('students', 'account_id,person_id,matric,level,programme');
const semester = into('semesters', 'id,account_id,session_label,name,lectures_start,lectures_end,exams_start,exams_end,results_due,created_at');
const venue = into('venues', 'id,account_id,name,capacity'), course = into('courses', 'id,account_id,semester_id,code,title,units,level,lecturer_id');
const slot = into('slots', 'account_id,course_id,venue_id,day,start_min,end_min'), reg = into('registrations', 'course_id,person_id,account_id');
const meeting = into('meetings', 'id,account_id,course_id,code,opens_at,closes_at,created_by,created_at,mode,secret');
const checkin = into('checkins', 'meeting_id,person_id,account_id,at,received_at,device,method');
const assessment = into('assessments', 'id,account_id,course_id,kind,title,max_score,weight,due_at,published,released,created_by,created_at');
const submission = into('submissions', 'account_id,assessment_id,person_id,status,score,submitted_at');
const device = into('devices', 'id,person_id,status,created_at'), note = into('notifications', 'account_id,person_id,kind,body,created_at');

let mid = 0, aid = 0;
for (let d = 1; d <= D; d++) {
  db.exec('BEGIN');
  const A = `dept-${d}`;
  account(A, A, `Department ${d}`, 'department', 'Load Test University', `J${d}`, 1, 100000, iso(-60));
  for (const [r, n] of [['hod', 1], ['admin', 1], ['lecturer', 8]]) for (let i = 1; i <= n; i++) { person(`${A}-${r}-${i}`, `${r}${i}@${A}.example`, `Staff ${r} ${i}`, iso(-60)); role(`${A}-${r}-${i}`, A, r, iso(-60)); }
  semester(d, A, '2026/2027', 'First semester', day(-60), day(30), day(35), day(50), day(60), iso(-60));
  venue(d, A, 'Hall', 500);
  const courses = LEVELS.map((l, li) => Array.from({ length: PER_LEVEL }, (_, k) => {
    const id = (d - 1) * 32 + li * PER_LEVEL + k + 1, lect = `${A}-lecturer-${k + 1}`;
    course(id, A, d, `CRS ${l + k + 1}`, `Course ${l + k + 1}`, 3, l, lect);
    slot(A, id, d, (k % 5) + 1, 480 + li * 120, 600 + li * 120);
    const ms = Array.from({ length: MEETINGS }, (_, m) => { const open = m === MEETINGS - 1 && k === 0; const id2 = ++mid; meeting(id2, A, id, `C${id2.toString(36).toUpperCase().padStart(5, '0')}`, open ? iso(0, -5) : iso(-58 + m * 2.3), open ? iso(1) : iso(-58 + m * 2.3, 15), lect, iso(-58), 'qr', 's'.repeat(43)); return id2; });
    const as = [['ca', 20, 1], ['quiz', 10, 1], ['exam', 70, 0]].map(([kind, w, rel]) => { assessment(++aid, A, id, kind, `${kind} ${l + k + 1}`, 100, w, iso(10), 1, rel, lect, iso(-40)); return [aid, rel]; });
    return { id, ms, as };
  }));
  for (let i = 1; i <= S; i++) {
    const p = `${A}-s-${i}`, li = i % 4, dev = `${p}-device`.padEnd(64, '0');
    person(p, `s${i}@${A}.example`, `Student Number ${i}`, iso(-55)); role(p, A, 'student', iso(-55)); student(A, p, `M/${d}/${i}`, LEVELS[li], 'B.Sc. Test'); device(dev, p, 'active', iso(-55));
    for (const c of courses[li]) {
      reg(c.id, p, A);
      c.ms.forEach((m, k) => { if ((i + k) % 5 && k < MEETINGS - 1) checkin(m, p, A, iso(-58 + k * 2.3, 3), iso(-58 + k * 2.3, 3), dev, 'scan'); });
      for (const [a, rel] of c.as) if (rel) submission(A, a, p, 'marked', 40 + ((i * 7 + a) % 60), iso(-10));
    }
    for (let k = 0; k < 5; k++) note(A, p, 'joiner', 'A made-up notification for the load test', iso(-k));
  }
  db.exec('COMMIT');
}
const n = (t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n, size = db.prepare('SELECT page_count * page_size AS b FROM pragma_page_count, pragma_page_size').get().b;
console.log(JSON.stringify({ students: n('students'), checkins: n('checkins'), submissions: n('submissions'), megabytes: Math.round(size / 1e6), kbPerStudent: +(size / 1e3 / n('students')).toFixed(1) }));
