// The Reports dashboard: the figures as JSON (?data=1) and the page they are drawn on. The browser does the filtering
// and drawing (public/insights.js), so one request serves every chart. Lecturers get
// their own courses only; students get their own record only.

import { html } from './util.js';
import { GRADES } from './data.js';
import { KINDS } from './teaching.js';
import { tzOf, localDate, localTime } from './tz.js';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const r1 = (n) => (n === null || n === undefined ? null : Math.round(n * 10) / 10);

const semName = (sem) => (sem ? `${sem.session_label} ${sem.name}` : '');
// The date, week of semester, weekday and hour of a class, in the account's time zone.
function whenOf(account, sem, ms) {
  const tz = tzOf(account), start = Date.parse(sem?.lectures_start || ms[0]?.opens_at || 0);
  return (m) => { const d = localDate(m.opens_at, tz); return { date: d, week: Math.max(1, Math.floor((Date.parse(m.opens_at) - start) / (7 * 864e5)) + 1), day: DAYS[new Date(`${d}T12:00:00Z`).getUTCDay()], hour: Number(localTime(m.opens_at, tz).slice(0, 2)) }; };
}

// rows: one per course, from staffAnalytics: { c: course, studs: [{ person_id, name, matric, level, total, att }] }
export async function insightData({ env, account }, { rows, sem, scope, limits }) {
  const at = new Map(rows.map((r, i) => [r.c.id, i]));
  const [meets, how, marks] = await env.DB.batch([
    env.DB.prepare('SELECT m.id, m.course_id, m.opens_at, m.mode, (SELECT COUNT(*) FROM checkins k WHERE k.meeting_id = m.id) AS present FROM meetings m WHERE m.account_id = ? ORDER BY m.opens_at').bind(account.id),
    env.DB.prepare(`SELECT m.course_id, COALESCE(k.method, CASE WHEN k.device IS NOT NULL THEN 'scan' ELSE 'code' END) AS method, k.offline, COUNT(*) AS n
      FROM meetings m CROSS JOIN checkins k ON k.meeting_id = m.id WHERE m.account_id = ? AND k.account_id = m.account_id GROUP BY m.course_id, 2, 3`).bind(account.id),
    env.DB.prepare(`SELECT a.id, a.course_id, a.title, a.kind, a.weight, a.published, a.released, COUNT(s.score) AS marked,
        SUM(CASE WHEN s.status IN ('submitted', 'marked') THEN 1 ELSE 0 END) AS handed, SUM(CASE WHEN s.status = 'submitted' THEN 1 ELSE 0 END) AS waiting,
        AVG(s.score * 100.0 / a.max_score) AS mean, SUM(CASE WHEN s.score * 100.0 / a.max_score >= ? THEN 1 ELSE 0 END) AS passed
      FROM assessments a LEFT JOIN submissions s ON s.assessment_id = a.id WHERE a.account_id = ? GROUP BY a.id ORDER BY a.course_id, a.id`).bind(limits.pass, account.id),
  ]);
  const students = [], where = new Map(), results = [];
  rows.forEach((r, c) => r.studs.forEach((s) => {
    if (!where.has(s.person_id)) { where.set(s.person_id, students.length); students.push([s.name, s.matric || '', s.level || null]); }
    results.push([c, where.get(s.person_id), r1(s.total), s.att]);
  }));
  const ms = meets.results.filter((m) => at.has(m.course_id)), when = whenOf(account, sem, ms);
  return {
    account: account.name, slug: account.slug, scope, semester: semName(sem), limits, grades: GRADES.map(([min, l]) => [min, l]), kinds: KINDS,
    courses: rows.map(({ c }) => ({ id: c.id, code: c.code, title: c.title, level: c.level, cat: c.category, leader: c.leader || '', size: c.students })),
    students, results,
    classes: ms.map((m) => ({ id: m.id, c: at.get(m.course_id), ...when(m), mode: m.mode || 'code', n: m.present })),
    checkins: how.results.filter((h) => at.has(h.course_id)).map((h) => ({ c: at.get(h.course_id), how: h.method, offline: h.offline ? 1 : 0, n: h.n })),
    marks: marks.results.filter((a) => at.has(a.course_id)).map((a) => ({ id: a.id, c: at.get(a.course_id), title: a.title, kind: a.kind, weight: a.weight, marked: a.marked, handed: a.handed || a.marked, waiting: a.waiting || 0, mean: r1(a.mean), passed: a.passed || 0, state: a.released ? 'Released' : a.published ? 'Published' : 'Draft' })),
  };
}

// A student's own figures, in the same shape: a class of one, so turnout is their attendance. Only released marks,
// and nothing about anyone else. rows: { c: course, t: total so far, held, came }
export async function studentData({ env, account, person }, { rows, sem, limits, record }) {
  const at = new Map(rows.map((r, i) => [r.c.id, i]));
  const [meets, marks, me] = await env.DB.batch([
    env.DB.prepare(`SELECT m.id, m.course_id, m.opens_at, m.mode, k.meeting_id AS came, k.offline, COALESCE(k.method, CASE WHEN k.device IS NOT NULL THEN 'scan' ELSE 'code' END) AS method
      FROM meetings m JOIN registrations r ON r.course_id = m.course_id AND r.person_id = ? LEFT JOIN checkins k ON k.meeting_id = m.id AND k.person_id = ? WHERE m.account_id = ? ORDER BY m.opens_at`).bind(person.id, person.id, account.id),
    env.DB.prepare(`SELECT a.id, a.course_id, a.title, a.kind, a.weight, a.max_score, a.released, CASE WHEN a.released = 1 THEN s.score END AS score, CASE WHEN s.status IN ('submitted', 'marked') THEN 1 ELSE 0 END AS handed
      FROM assessments a JOIN registrations r ON r.course_id = a.course_id AND r.person_id = ? LEFT JOIN submissions s ON s.assessment_id = a.id AND s.person_id = ?
      WHERE a.account_id = ? AND (a.published = 1 OR a.released = 1) ORDER BY a.course_id, a.id`).bind(person.id, person.id, account.id),
    env.DB.prepare('SELECT matric, level FROM students WHERE account_id = ? AND person_id = ?').bind(account.id, person.id),
  ]);
  const st = me.results[0], ms = meets.results.filter((m) => at.has(m.course_id)), when = whenOf(account, sem, ms);
  return {
    mine: true, cgpa: record.cgpa, terms: record.semesters.map((s) => ({ label: s.label, gpa: s.gpa })).filter((s) => s.gpa !== null),
    account: account.name, slug: account.slug, semester: semName(sem), limits, grades: GRADES, kinds: KINDS,
    courses: rows.map(({ c }) => ({ id: c.id, code: c.code, title: c.title, level: c.level, cat: c.category, leader: '', size: 1, units: c.units })),
    students: [[person.name, st?.matric || '', st?.level || null]],
    results: rows.map((r, i) => [i, 0, r1(r.t), r.held ? Math.round((r.came / r.held) * 100) : null]),
    classes: ms.map((m) => ({ id: m.id, c: at.get(m.course_id), ...when(m), mode: m.mode || 'code', n: m.came ? 1 : 0 })),
    checkins: ms.filter((m) => m.came).map((m) => ({ c: at.get(m.course_id), how: m.method, offline: m.offline ? 1 : 0, n: 1 })),
    marks: marks.results.filter((a) => at.has(a.course_id)).map((a) => { const got = a.score !== null; return { id: a.id, c: at.get(a.course_id), title: a.title, kind: a.kind, weight: a.weight, marked: got ? 1 : 0, handed: a.handed, waiting: a.handed && !a.released ? 1 : 0, mean: got ? r1((a.score / a.max_score) * 100) : null, passed: got && a.score / a.max_score * 100 >= limits.pass ? 1 : 0, state: got ? 'Result out' : a.handed ? 'Handed in' : 'No result yet' }; }),
  };
}

export const insightHead = html`<link rel="stylesheet" href="/insights.css">`;
export const insightScripts = html`<script type="module" src="/insights.js"></script>`;

// `plain` is the same report as ordinary tables. It shows until the dashboard is ready, and stays if it cannot run.
export const insightPage = (dataUrl, plain) => html`<div id="insights" data-src="${dataUrl}"><p class="ins-wait" role="status">Preparing the dashboard…</p></div><div id="plain">${plain}</div>`;
