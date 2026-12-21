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
  const { results } = await env.DB.prepare(`SELECT s.id, s.day, s.start_min, s.end_min, s.venue_id, v.name AS venue,
      c.id AS course_id, c.code, c.title, c.level, c.lecturer_id, p.name AS lecturer
    FROM slots s JOIN courses c ON c.id = s.course_id AND c.account_id = s.account_id
    JOIN venues v ON v.id = s.venue_id AND v.account_id = s.account_id
    LEFT JOIN people p ON p.id = c.lecturer_id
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
