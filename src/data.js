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

// ---------------------------------------------------------------- grades

// The usual Nigerian five-point scale.
export const GRADES = [[70, 'A', 5], [60, 'B', 4], [50, 'C', 3], [45, 'D', 2], [40, 'E', 1], [0, 'F', 0]];
export function grade(total) {
  if (total === null || total === undefined || Number.isNaN(total)) return { letter: '–', point: null };
  const [, letter, point] = GRADES.find(([min]) => total >= min);
  return { letter, point };
}
