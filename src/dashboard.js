// The account home page: a greeting, how far into the semester we are, and small tiles for each part
// of the app with a live number on each. Tiles depend on the person's roles.

import { html, raw, fmtTime } from './util.js';
import { slotsFor, myCourseIds } from './data.js';
import { findClashes } from './timetable.js';
import { GUIDE, guideRoleFor } from './guide.js';
import { tzOf, localNow } from './tz.js';
import { unreadCount } from './notify.js';

// Small line icons (24x24, stroke), drawn inline so there is nothing extra to download.
const ICONS = {
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5"/>',
  check: '<path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9"/>',
  finger: '<path d="M12 11v4M8.5 8.5a5 5 0 0 1 8.5 3.5v2M7 13v-1a5 5 0 0 1 .4-2M12 21c-2-2-3-4.5-3-7v-2a3 3 0 0 1 6 0v2.5M17 19c.6-1.2 1-2.6 1-4"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17.5" cy="9" r="2.5"/><path d="M16 14.5a5 5 0 0 1 5.5 5"/>',
  pen: '<path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 6l3 3"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
};
export const icon = (name) => raw(`<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`);

const tile = ({ href, ic, label, value, sub = '', tone = '' }) => html`<a class="tile ${tone ? `t-${tone}` : ''}" href="${href}" data-tilt>
  <span class="ti">${icon(ic)}</span><span class="tl">${label}</span><b class="tv">${value}</b><small>${sub}</small></a>`;

function greeting(name, h) {
  const part = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  return `${part}, ${String(name || '').replace(/\s*\(.*\)$/, '').split(/\s+/).filter((w) => !/^(dr|prof|mr|mrs|ms|miss)\.?$/i.test(w))[0] || 'there'}`;
}

export async function dashboard(ctx, sem) {
  const { env, account, access, person } = ctx;
  const base = `/a/${account.slug}`;
  const now = new Date();
  const local = localNow(tzOf(account), now);   // the account's own time zone (set from its country)
  const today = local.date;
  const in7 = new Date(now.getTime() + 7 * 864e5).toISOString();
  const weekday = local.weekday;

  // Semester progress.
  let progress = '';
  if (sem) {
    const s = Date.parse(sem.lectures_start), e = Date.parse(sem.lectures_end);
    const p = Math.max(0, Math.min(100, Math.round(((now - s) / (e - s)) * 100)));
    const week = Math.max(1, Math.ceil((now - s) / (7 * 864e5)));
    const weeks = Math.ceil((e - s) / (7 * 864e5));
    progress = html`<div class="sem-progress"><span>${sem.session_label} · ${sem.name}</span><span class="track"><i style="--v:${p}%"></i></span>
      <span>${now < s ? 'Lectures not started' : now > e ? 'Lectures over' : `Week ${week} of ${weeks}`}</span></div>`;
  }

  const ids = access.staff ? await myCourseIds(env, account.id, person.id) : { teach: new Set(), moderate: new Set() };
  let myCourses = new Set();
  if (access.student) {
    const { results } = await env.DB.prepare('SELECT course_id FROM registrations WHERE account_id = ? AND person_id = ?').bind(account.id, person.id).all();
    myCourses = new Set(results.map((r) => r.course_id));
  }
  const teachAll = access.manage || access.oversight;
  const mineOrAll = (cid) => (access.student ? myCourses.has(cid) : teachAll || ids.teach.has(cid) || ids.moderate.has(cid));
  const allSlots = await slotsFor(env, account.id, sem?.id);
  const slots = allSlots.filter((s) => mineOrAll(s.course_id) && (s.on_date ? s.on_date === today : s.day === weekday));
  slots.sort((a, b) => a.start_min - b.start_min);
  const nowMin = local.min;
  const next = slots.find((s) => s.end_min > nowMin);
  const events = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM events WHERE account_id = ? AND end_date >= ? AND start_date <= ? ${access.staff ? '' : "AND visibility != 'staff'"}`)
    .bind(account.id, today, in7.slice(0, 10)).first()).n;

  const role = guideRoleFor(access);
  const unread = await unreadCount(env, account.id, person.id);
  const tiles = [
    { href: `/guide?role=${role}`, ic: 'book', label: 'How to use', value: `${GUIDE[role].steps.length} steps`, sub: 'guide and PDF manual' },
    { href: `${base}/notifications`, ic: 'bell', label: 'Notifications', value: unread, sub: unread ? 'unread' : 'all read', tone: unread ? 'warn' : '' },
    { href: `${base}/timetable`, ic: 'clock', label: 'Today', value: slots.length, sub: next ? `Next: ${next.code} ${fmtTime(next.start_min)}` : slots.length ? 'Done for the day' : 'No classes' },
    { href: `${base}/calendar`, ic: 'calendar', label: 'Calendar', value: events, sub: 'events in 7 days' },
  ];

  if (access.student) {
    const att = await env.DB.prepare(`SELECT (SELECT COUNT(*) FROM meetings m JOIN registrations r ON r.course_id = m.course_id AND r.person_id = ? WHERE m.account_id = ? AND m.opens_at <= ?) AS held,
      (SELECT COUNT(*) FROM checkins WHERE person_id = ? AND account_id = ?) AS came,
      (SELECT COUNT(*) FROM meetings m JOIN registrations r ON r.course_id = m.course_id AND r.person_id = ? WHERE m.account_id = ? AND m.mode != 'manual' AND m.opens_at <= ? AND m.closes_at > ?
        AND NOT EXISTS (SELECT 1 FROM checkins k WHERE k.meeting_id = m.id AND k.person_id = ?)) AS open`)
      .bind(person.id, account.id, now.toISOString(), person.id, account.id, person.id, account.id, now.toISOString(), now.toISOString(), person.id).first();
    const rate = att.held ? Math.round((att.came / att.held) * 100) : null;
    const due = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM assessments a JOIN registrations r ON r.course_id = a.course_id AND r.person_id = ?
      WHERE a.account_id = ? AND a.published = 1 AND a.due_at IS NOT NULL AND a.due_at >= ? AND a.due_at <= ?
      AND NOT EXISTS (SELECT 1 FROM submissions s WHERE s.assessment_id = a.id AND s.person_id = ? AND s.status != 'started')`).bind(person.id, account.id, now.toISOString(), in7, person.id).first()).n;
    const results = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM submissions s JOIN assessments a ON a.id = s.assessment_id WHERE s.person_id = ? AND s.account_id = ? AND a.released = 1 AND s.score IS NOT NULL`).bind(person.id, account.id).first()).n;
    tiles.push(
      { href: `${base}/attendance`, ic: 'finger', label: 'Attendance', value: rate === null ? '–' : `${rate}%`, sub: att.open ? `${att.open} check-in open now` : `${att.came} of ${att.held} classes`, tone: att.open ? 'go' : rate !== null && rate < 75 ? 'bad' : '' },
      { href: `${base}/assessments`, ic: 'pen', label: 'Assessments', value: due, sub: 'due in 7 days', tone: due ? 'warn' : '' },
      { href: `${base}/reports`, ic: 'chart', label: 'My progress', value: results, sub: 'results released' },
      { href: `${base}/courses`, ic: 'book', label: 'My courses', value: myCourses.size, sub: 'registered' },
    );
  }

  if (access.staff) {
    const scope = teachAll ? null : [...ids.teach, ...ids.moderate];
    const inScope = scope ? `AND a.course_id IN (${scope.map(() => '?').join(',') || 'NULL'})` : '';
    const toMark = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM submissions s JOIN assessments a ON a.id = s.assessment_id WHERE s.account_id = ? AND s.status = 'submitted' ${inScope}`)
      .bind(account.id, ...(scope || [])).first()).n;
    tiles.push(
      { href: `${base}/courses`, ic: 'book', label: teachAll ? 'Courses' : 'My courses', value: teachAll ? (await env.DB.prepare('SELECT COUNT(*) AS n FROM courses WHERE account_id = ? AND (? IS NULL OR semester_id = ?)').bind(account.id, sem?.id ?? null, sem?.id ?? null).first()).n : ids.teach.size + ids.moderate.size, sub: teachAll ? 'this semester' : `${ids.teach.size} teaching · ${ids.moderate.size} moderating` },
      { href: `${base}/assessments`, ic: 'pen', label: 'To mark', value: toMark, sub: 'handed in, not marked', tone: toMark ? 'warn' : '' },
      { href: `${base}/reports`, ic: 'chart', label: 'Analytics', value: raw('&rarr;'), sub: 'grades, attendance, at risk' },
    );
    if (ids.teach.size) tiles.push({ href: `${base}/courses?show=teach`, ic: 'finger', label: 'Take attendance', value: raw('&rarr;'), sub: 'QR, typed code or by hand', tone: 'go' });
    // Moderation waiting for this person: exams for the HOD (or an admin where there is no HOD), other
    // assessments for anyone else on the course's teaching team.
    const [{ results: waiting }, heads, review] = await env.DB.batch([
      env.DB.prepare("SELECT id, course_id, kind, moderation_by FROM assessments WHERE account_id = ? AND moderation = 'requested'").bind(account.id),
      env.DB.prepare("SELECT SUM(role = 'hod') AS hods FROM roles WHERE account_id = ?").bind(account.id),
      env.DB.prepare("SELECT course_id, review FROM registrations WHERE account_id = ? AND review IS NOT NULL").bind(account.id),
    ]);
    const isHead = access.has('hod') || (access.has('admin') && !heads.results[0]?.hods);
    const toModerate = waiting.filter((a) => a.moderation_by !== person.id && (a.kind === 'exam' ? isHead : ids.teach.has(a.course_id) || ids.moderate.has(a.course_id) || isHead)).length;
    tiles.push({ href: `${base}/assessments`, ic: 'shield', label: 'To moderate', value: toModerate, sub: toModerate ? 'waiting for you' : 'nothing waiting', tone: toModerate ? 'warn' : '' });
    const fresh = review.results.filter((r) => r.review === 'new' && (teachAll || ids.teach.has(r.course_id))).length;
    if (fresh || ids.teach.size || teachAll) tiles.push({ href: `${base}/joiners`, ic: 'user', label: 'New in class', value: fresh, sub: fresh ? 'joined by scanning: review them' : 'no one new', tone: fresh ? 'warn' : '' });
  }
  if (access.lecturer && !access.manage) {
    const n = (await env.DB.prepare("SELECT COUNT(*) AS n FROM join_requests WHERE account_id = ? AND status = 'pending' AND role = 'student'").bind(account.id).first()).n;
    tiles.push({ href: `${base}/people`, ic: 'user', label: 'Student requests', value: n, sub: 'waiting for you to approve', tone: n ? 'warn' : '' });
  }

  if (access.manage || access.overseer || access.owner) {
    const m = await env.DB.prepare(`SELECT (SELECT COUNT(*) FROM students WHERE account_id = ?) AS students,
      (SELECT COUNT(*) FROM join_requests WHERE account_id = ? AND status = 'pending') AS pending`).bind(account.id, account.id).first();
    tiles.push(
      { href: `${base}/people`, ic: 'people', label: 'Students', value: m.students, sub: account.verified ? 'enrolled' : `of ${account.student_cap} allowed` },
      { href: `${base}/timetable`, ic: 'alert', label: 'Clashes', value: findClashes(allSlots).length, sub: 'in the timetable', tone: findClashes(allSlots).length ? 'bad' : '' },
      { href: `${base}/people`, ic: 'user', label: 'Join requests', value: m.pending, sub: 'waiting for approval', tone: m.pending ? 'warn' : '' },
    );
  }
  if (access.manage) tiles.push({ href: `${base}/settings`, ic: 'gear', label: 'Settings', value: raw('&rarr;'), sub: 'country, time zone, privacy notice' });
  if (access.setsDates) tiles.push({ href: `${base}/semester`, ic: 'flag', label: 'Semester dates', value: sem ? raw('&check;') : '!', sub: sem ? 'set' : 'not set yet', tone: sem ? '' : 'bad' });
  tiles.push({ href: `${base}/staff`, ic: 'people', label: 'Staff', value: raw('&rarr;'), sub: 'directory' });

  return html`<section class="dash"><div class="hello"><h1>${greeting(person.name, local.hour)}</h1><p class="muted">${account.name}</p></div>${progress}
    <div class="tiles">${tiles.map(tile)}</div></section>`;
}
