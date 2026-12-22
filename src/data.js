// Queries shared by several pages. Every query that touches academic records filters on account_id.

export const getAccountBySlug = (env, slug) => env.DB.prepare('SELECT * FROM accounts WHERE slug = ?').bind(slug).first();

export async function currentSemester(env, accountId, today = new Date().toISOString().slice(0, 10)) {
  // The semester running today, else the next one, else the latest.
  return (await env.DB.prepare('SELECT * FROM semesters WHERE account_id = ? AND lectures_start <= ? AND results_due >= ? ORDER BY lectures_start DESC LIMIT 1').bind(accountId, today, today).first())
    || (await env.DB.prepare('SELECT * FROM semesters WHERE account_id = ? AND lectures_start > ? ORDER BY lectures_start LIMIT 1').bind(accountId, today).first())
    || env.DB.prepare('SELECT * FROM semesters WHERE account_id = ? ORDER BY lectures_start DESC LIMIT 1').bind(accountId).first();
}

export async function studentCount(env, accountId) {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM roles WHERE account_id = ? AND role = 'student'").bind(accountId).first();
  return r.n;
}

export async function slotsFor(env, accountId, semesterId) {
  // A class's own lecturer wins over the module leader.
  const { results } = await env.DB.prepare(`SELECT s.id, s.day, s.start_min, s.end_min, s.venue_id, s.on_date, s.seats, v.name AS venue, v.capacity,
      c.id AS course_id, c.code, c.title, c.level, COALESCE(s.lecturer_id, c.lecturer_id) AS lecturer_id, p.name AS lecturer
    FROM slots s JOIN courses c ON c.id = s.course_id AND c.account_id = s.account_id
    JOIN venues v ON v.id = s.venue_id AND v.account_id = s.account_id
    LEFT JOIN people p ON p.id = COALESCE(s.lecturer_id, c.lecturer_id)
    WHERE s.account_id = ? AND (? IS NULL OR c.semester_id = ?)
    ORDER BY s.day, s.start_min, c.code`).bind(accountId, semesterId ?? null, semesterId ?? null).all();
  return results;
}

export async function studentRecord(env, accountId, personId) {
  return env.DB.prepare('SELECT * FROM students WHERE account_id = ? AND person_id = ?').bind(accountId, personId).first();
}

export async function audit(env, accountId, personId, action, detail = '') {
  await env.DB.prepare('INSERT INTO audit (account_id, person_id, action, detail, at) VALUES (?, ?, ?, ?, ?)')
    .bind(accountId, personId, action, String(detail).slice(0, 500), new Date().toISOString()).run();
}

// ---------------------------------------------------------------- course teams

// The module leader (courses.lecturer_id), the other lecturers and the moderators of one course.
export async function courseTeam(env, accountId, courseId) {
  const { results } = await env.DB.prepare(`SELECT cs.role, p.id, p.name FROM course_staff cs JOIN people p ON p.id = cs.person_id
    WHERE cs.account_id = ? AND cs.course_id = ? ORDER BY p.name`).bind(accountId, courseId).all();
  return { lecturers: results.filter((r) => r.role === 'lecturer'), moderators: results.filter((r) => r.role === 'moderator') };
}

// Course ids this person teaches (leader or lecturer) and moderates, in one account.
export async function myCourseIds(env, accountId, personId) {
  const { results } = await env.DB.prepare(`SELECT id AS course_id, 'leader' AS role FROM courses WHERE account_id = ? AND lecturer_id = ?
    UNION SELECT course_id, role FROM course_staff WHERE account_id = ? AND person_id = ?`).bind(accountId, personId, accountId, personId).all();
  return {
    teach: new Set(results.filter((r) => r.role !== 'moderator').map((r) => r.course_id)),
    moderate: new Set(results.filter((r) => r.role === 'moderator').map((r) => r.course_id)),
  };
}

// SQL condition: student `s` (a row of students) is on a course that a person teaches this semester (or a later one).
// Binds: today's date, the person, the person.
export const TAUGHT_BY = `EXISTS (SELECT 1 FROM registrations rg JOIN courses co ON co.id = rg.course_id LEFT JOIN semesters se ON se.id = co.semester_id
  WHERE rg.account_id = s.account_id AND rg.person_id = s.person_id AND (se.id IS NULL OR se.results_due >= ?)
    AND (co.lecturer_id = ? OR EXISTS (SELECT 1 FROM course_staff cs WHERE cs.course_id = co.id AND cs.person_id = ? AND cs.role = 'lecturer')))`;

// ---------------------------------------------------------------- grades

// The usual Nigerian five-point scale.
export const GRADES = [[70, 'A', 5], [60, 'B', 4], [50, 'C', 3], [45, 'D', 2], [40, 'E', 1], [0, 'F', 0]];
export function grade(total) {
  if (total === null || total === undefined || Number.isNaN(total)) return { letter: '–', point: null };
  const [, letter, point] = GRADES.find(([min]) => total >= min);
  return { letter, point };
}

// ---------------------------------------------------------------- programmes

// A course is C, E or O by default; a programme can differ (course_programmes). Programme names match
// without regard to case or spacing.
export const programmeKey = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export const cleanProgramme = (s) => String(s || '').trim().replace(/\s+/g, ' ').slice(0, 80);

export async function programmeTypes(env, accountId) {
  const { results } = await env.DB.prepare('SELECT course_id, programme, category FROM course_programmes WHERE account_id = ?').bind(accountId).all();
  const out = new Map();
  for (const r of results) {
    if (!out.has(r.course_id)) out.set(r.course_id, []);
    out.get(r.course_id).push(r);
  }
  return out;
}
export function categoryFor(course, programme, types) {
  const k = programmeKey(programme);
  return (k && types.get(course.id)?.find((r) => programmeKey(r.programme) === k)?.category) || course.category;
}

// "B.Sc. Computer Science: C; B.Sc. Mathematics: E" (or one per line) -> [{ programme, category }], or an error.
export function parseProgrammeTypes(text) {
  const out = [];
  for (const part of String(text || '').split(/[;\n]/).map((s) => s.trim()).filter(Boolean)) {
    const m = /^(.+?)\s*[:=]\s*([CEO])$/i.exec(part);
    if (!m) return { error: `“${part}” should look like “B.Sc. Mathematics: E”.` };
    const programme = cleanProgramme(m[1]);
    if (!out.some((x) => programmeKey(x.programme) === programmeKey(programme))) out.push({ programme, category: m[2].toUpperCase() });
  }
  return { list: out };
}
export const formatProgrammeTypes = (rows = []) => rows.map((r) => `${r.programme}: ${r.category}`).join('\n');
