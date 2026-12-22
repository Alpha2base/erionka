// Calendar: month, week and day views (and four more in calview.js) of events, semester dates and timetabled classes.
// Weekly classes are laid out on every matching day of the lecture period, except holidays and closures.

import { html, raw, form, redirect, nowIso, isIsoDate, fmtDate, fmtTime, HttpError, parseLevel, levelInput, LEVEL_ERROR } from './util.js';
import { page } from './layout.js';
import { tzOf, localNow } from './tz.js';
import { slotsFor, studentRecord, myCourseIds } from './data.js';
import { timetableView, agendaView, roomsView, semesterView } from './calview.js';

const need = (ok, msg = 'You do not have access to this page.') => { if (!ok) throw new HttpError(403, msg); };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const VIEWS = { month: 'Month', week: 'Week', day: 'Day', timetable: 'Timetable', agenda: 'Agenda', rooms: 'Rooms', semester: 'Semester' };
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const KEY_DATES = [['lectures_start', 'Lectures start'], ['lectures_end', 'Lectures end'], ['exams_start', 'Exams start'], ['exams_end', 'Exams end'], ['results_due', 'Results due']];

// Dates as YYYY-MM-DD strings, counted in UTC so they never shift with the server's time zone.
const toDate = (iso) => new Date(iso + 'T00:00:00Z');
const iso = (d) => d.toISOString().slice(0, 10);
export const addDays = (s, n) => iso(new Date(toDate(s).getTime() + n * 864e5));
export const weekday = (s) => ((toDate(s).getUTCDay() + 6) % 7) + 1;        // 1 = Monday
export const mondayOf = (s) => addDays(s, 1 - weekday(s));
const monthStart = (s) => s.slice(0, 8) + '01';
function addMonths(s, n) { const d = toDate(monthStart(s)); d.setUTCMonth(d.getUTCMonth() + n); return iso(d); }
const longDate = (s) => `${WEEKDAYS[weekday(s) - 1]} ${Number(s.slice(8))} ${MONTHS[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}`;

export async function visibleEvents(env, account, access, person, fromDate, toDateIso = '9999-12-31') {
  const { results } = await env.DB.prepare(`SELECT e.*, c.code AS course_code FROM events e LEFT JOIN courses c ON c.id = e.course_id
    WHERE e.account_id = ? AND e.end_date >= ? AND e.start_date <= ? ORDER BY e.start_date, e.id`).bind(account.id, fromDate, toDateIso).all();
  if (access.staff) return results;
  const me = person ? await studentRecord(env, account.id, person.id) : null;
  const { results: reg } = person ? await env.DB.prepare('SELECT course_id FROM registrations WHERE account_id = ? AND person_id = ?').bind(account.id, person.id).all() : { results: [] };
  const courses = new Set(reg.map((r) => r.course_id));
  return results.filter((e) => e.visibility === 'account' || (e.visibility === 'level' && me && e.level === me.level) || (e.visibility === 'course' && courses.has(e.course_id)));
}

// Everything on the calendar between two dates (inclusive): { allDay: [...], classes: [...] } keyed by date.
export async function calendarItems(ctx, from, to) {
  const { env, account, access, person } = ctx;
  const events = await visibleEvents(env, account, access, person, from, to);
  const { results: sems } = await env.DB.prepare('SELECT * FROM semesters WHERE account_id = ? AND lectures_start <= ? AND results_due >= ?').bind(account.id, to, from).all();
  const byDate = new Map();
  const at = (d) => { if (!byDate.has(d)) byDate.set(d, { allDay: [], classes: [] }); return byDate.get(d); };
  const closures = new Set();
  for (const e of events) {
    for (let d = e.start_date < from ? from : e.start_date; d <= e.end_date && d <= to; d = addDays(d, 1)) {
      at(d).allDay.push({ title: e.title, kind: e.is_closure ? 'closure' : e.visibility === 'course' ? 'course' : 'event', note: e.course_code || '' });
      if (e.is_closure) closures.add(d);
    }
  }
  for (const s of sems) for (const [k, label] of KEY_DATES) if (s[k] >= from && s[k] <= to) at(s[k]).allDay.push({ title: `${label} (${s.name})`, kind: 'key' });

  // Classes: students see their own courses; lecturers their teaching; managers everything (or one level).
  let slots = [];
  for (const s of sems) slots.push(...(await slotsFor(env, account.id, s.id)).map((x) => ({ ...x, sem: s })));
  if (!access.manage && !access.overseer && !access.owner) {
    const mine = new Set();
    if (access.student) {
      const { results } = await env.DB.prepare('SELECT course_id FROM registrations WHERE account_id = ? AND person_id = ?').bind(account.id, person.id).all();
      results.forEach((r) => mine.add(r.course_id));
    }
    if (access.staff) { const ids = await myCourseIds(env, account.id, person.id); ids.teach.forEach((i) => mine.add(i)); ids.moderate.forEach((i) => mine.add(i)); }
    slots = slots.filter((s) => mine.has(s.course_id) || s.lecturer_id === person.id);
  }
  const level = Number(ctx.url.searchParams.get('level')) || null;
  if (level) slots = slots.filter((s) => s.level === level);
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (closures.has(d)) continue;
    const wd = weekday(d);
    for (const s of slots) {
      if (s.on_date ? s.on_date !== d : (s.day !== wd || d < s.sem.lectures_start || d > s.sem.lectures_end)) continue;
      at(d).classes.push(s);
    }
  }
  for (const v of byDate.values()) v.classes.sort((a, b) => a.start_min - b.start_min);
  return byDate;
}

// Classes that overlap sit side by side: each gets a lane, and the number of lanes in its overlapping group.
export function lanes(classes) {
  const sorted = [...classes].sort((a, b) => a.start_min - b.start_min || a.end_min - b.end_min);
  const out = [];
  let group = [], ends = [], groupEnd = -1;
  const close = () => { const of = ends.length; group.forEach((g) => { g.of = of; }); group = []; ends = []; };
  for (const s of sorted) {
    if (s.start_min >= groupEnd) close();
    let lane = ends.findIndex((e) => e <= s.start_min);
    if (lane < 0) { lane = ends.length; ends.push(s.end_min); } else ends[lane] = s.end_min;
    const item = { s, lane, of: 1 };
    group.push(item); out.push(item);
    groupEnd = Math.max(groupEnd, s.end_min);
  }
  close();
  return out;
}

export async function calendar(ctx) {
  const { env, account, access, person, request, url } = ctx;
  need(access.member);
  if (request.method === 'POST') return addEvent(ctx);
  const today = localNow(tzOf(ctx.account)).date;
  const view = Object.hasOwn(VIEWS, url.searchParams.get('view') || '') ? url.searchParams.get('view') : 'month';
  const date = isIsoDate(url.searchParams.get('date')) ? url.searchParams.get('date') : today;
  const level = url.searchParams.get('level') || '';
  const base = `/a/${account.slug}/calendar`;
  const link = (v, d) => `${base}?view=${v}&date=${d}${level ? `&level=${level}` : ''}`;

  let from, to, title, prev, next, body, sem = null;
  if (view === 'month') {
    const first = monthStart(date);
    from = mondayOf(first); to = addDays(mondayOf(addDays(addMonths(first, 1), -1)), 6);
    title = `${MONTHS[Number(first.slice(5, 7)) - 1]} ${first.slice(0, 4)}`;
    prev = addMonths(first, -1); next = addMonths(first, 1);
  } else if (view === 'semester') {
    // The semester this date falls in, or the nearest one; the arrows move between semesters.
    const { results: sems } = await env.DB.prepare('SELECT * FROM semesters WHERE account_id = ? ORDER BY lectures_start').bind(account.id).all();
    const away = (s) => (date < s.lectures_start ? toDate(s.lectures_start) - toDate(date) : date > s.results_due ? toDate(date) - toDate(s.results_due) : 0);
    const i = sems.reduce((best, s, k) => (best < 0 || away(s) < away(sems[best]) ? k : best), -1);
    sem = sems[i] || null;
    from = mondayOf(sem ? sem.lectures_start : date);
    to = addDays(mondayOf(sem && sem.results_due < addDays(from, 300) ? sem.results_due : addDays(from, sem ? 300 : 0)), 6);   // a mistyped year must not draw years of weeks
    title = sem ? `${sem.session_label} ${sem.name}` : 'Semester';
    prev = sems[i - 1]?.lectures_start; next = sems[i + 1]?.lectures_start;
  } else if (view === 'agenda') {
    from = date; to = addDays(date, 13);
    title = `${fmtDate(from)} to ${fmtDate(to)}`;
    prev = addDays(date, -14); next = addDays(date, 14);
  } else if (['week', 'timetable', 'rooms'].includes(view)) {
    from = mondayOf(date); to = addDays(from, 6);
    title = view === 'timetable' ? html`${account.kind === 'department' ? 'Departmental timetable' : 'Timetable'} <small class="muted">week of ${fmtDate(from)}</small>` : view === 'rooms' ? `Rooms, week of ${fmtDate(from)}` : `Week of ${fmtDate(from)}`;
    prev = addDays(from, -7); next = addDays(from, 7);
  } else {
    from = to = date; title = longDate(date);
    prev = addDays(date, -1); next = addDays(date, 1);
  }
  const items = await calendarItems(ctx, from, to);
  const get = (d) => items.get(d) || { allDay: [], classes: [] };
  const chip = (e) => html`<span class="ev ev-${e.kind}" title="${e.title}">${e.title}${e.note ? html` <small>${e.note}</small>` : ''}</span>`;
  const cls = (s, full) => html`<a class="cl" href="/a/${account.slug}/courses/${s.course_id}" style="--h:${(s.level / 100) * 67 % 360}">
    <b>${fmtTime(s.start_min)}–${fmtTime(s.end_min)}</b> ${s.code}${full ? html`<span>${s.title}</span><span>${s.venue}${s.lecturer ? ` · ${s.lecturer}` : ''}</span>` : ''}</a>`;

  const shared = { get, from, to, today, link, chip, cls, sem, base: `/a/${account.slug}` };
  if (view === 'timetable') body = timetableView(shared);
  else if (view === 'agenda') body = agendaView(shared);
  else if (view === 'rooms') {
    // Every room for whoever sees every class; with a level picked, a room without its classes is not a free room.
    const all = (access.manage || access.overseer || access.owner) && !level;
    body = roomsView({ ...shared, venues: all ? (await env.DB.prepare('SELECT id, name, capacity FROM venues WHERE account_id = ? ORDER BY name').bind(account.id).all()).results : [] });
  } else if (view === 'semester') body = sem ? semesterView(shared) : html`<p class="muted">No semester dates have been set yet.</p>`;
  else if (view === 'month') {
    const month = date.slice(0, 7);
    const days = [];
    for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
    body = html`<div class="month">${WEEKDAYS.map((w) => html`<div class="wd">${w}</div>`)}
      ${days.map((d) => { const it = get(d); const out = d.slice(0, 7) !== month; return html`<a class="cell${out ? ' out' : ''}${d === today ? ' today' : ''}" ${d === today ? raw('aria-current="date"') : ''} href="${link('day', d)}">
        <span class="n">${Number(d.slice(8))}</span>${it.allDay.slice(0, 3).map(chip)}${it.allDay.length > 3 ? html`<span class="more">+${it.allDay.length - 3} more</span>` : ''}
        ${it.classes.length ? html`<span class="cnt">${it.classes.length} class${it.classes.length === 1 ? '' : 'es'}</span>` : ''}</a>`; })}</div>`;
  } else if (view === 'week') {
    const days = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(from, i));
    const START = 7 * 60, END = 20 * 60;
    const ad = Math.max(0, ...days.map((d) => get(d).allDay.length));
    body = html`<div class="week" style="--rows:${(END - START) / 30};--ad:${ad}">
      <div class="col hours-col" aria-hidden="true"><span class="head ph"><b>&nbsp;</b>&nbsp;</span><div class="alld"></div>
        <div class="track hours">${Array.from({ length: (END - START) / 60 }, (_, i) => html`<span style="--t:${(i * 60) / (END - START)}">${fmtTime(START + i * 60)}</span>`)}</div></div>
      ${days.map((d) => { const it = get(d); return html`<div class="col${d === today ? ' today' : ''}"><a class="head" href="${link('day', d)}">${WEEKDAYS[weekday(d) - 1]} <b>${Number(d.slice(8))}</b></a>
        <div class="alld">${it.allDay.map(chip)}</div>
        <div class="track">${lanes(it.classes).map(({ s, lane, of }) => html`<div class="slot" style="--t:${(Math.max(s.start_min, START) - START) / (END - START)};--l:${(Math.min(s.end_min, END) - Math.max(s.start_min, START)) / (END - START)};--lane:${lane};--of:${of}">${cls(s, true)}</div>`)}</div></div>`; })}</div>`;
  } else {
    const it = get(date);
    body = html`<div class="dayv">${it.allDay.length ? html`<div class="alld">${it.allDay.map(chip)}</div>` : ''}
      ${it.classes.length ? html`<ol class="agenda">${it.classes.map((s) => html`<li>${cls(s, true)}</li>`)}</ol>` : html`<p class="muted">No classes on this day.</p>`}</div>`;
  }

  const upcoming = await visibleEvents(env, account, access, person, today, addDays(today, 60));
  const who = (e) => (e.visibility === 'account' ? 'Everyone' : e.visibility === 'staff' ? 'Staff only' : e.visibility === 'level' ? `${e.level} level` : e.course_code || 'Course');
  const { results: courses } = await env.DB.prepare('SELECT id, code, level FROM courses WHERE account_id = ? AND (? OR lecturer_id = ? OR id IN (SELECT course_id FROM course_staff WHERE person_id = ? AND role = ?)) ORDER BY code')
    .bind(account.id, access.manage ? 1 : 0, person.id, person.id, 'lecturer').all();
  const canAdd = access.manage || courses.length > 0;
  return page({ wide: ['timetable', 'rooms', 'semester'].includes(view), title: 'Calendar', person, account, access, active: '/calendar', flash: url.searchParams.get('msg') || '', body: html`
    <div class="cal-bar"><h1>${title}</h1>
      <div class="seg" role="tablist">${Object.entries(VIEWS).map(([v, label]) => html`<a role="tab" aria-selected="${String(v === view)}" class="${v === view ? 'on' : ''}" href="${link(v, date)}">${label}</a>`)}</div>
      <div class="nav">${prev ? html`<a class="btn quiet" href="${link(view, prev)}" aria-label="Previous">‹</a>` : ''}<a class="btn quiet" href="${link(view, today)}">Today</a>${next ? html`<a class="btn quiet" href="${link(view, next)}" aria-label="Next">›</a>` : ''}</div></div>
    ${access.manage ? html`<p class="muted lv">Classes for level: <a href="?view=${view}&date=${date}" class="${level ? '' : 'on'}">all</a>${[...new Set(courses.map((c) => c.level))].sort((a, b) => a - b).map((l) => html` · <a href="?view=${view}&date=${date}&level=${l}" class="${String(l) === level ? 'on' : ''}">${l}</a>`)}</p>` : ''}
    ${body}
    ${upcoming.length ? html`<h2>Coming up</h2><ul class="upcoming">${upcoming.map((e) => html`<li><span class="when">${fmtDate(e.start_date)}${e.end_date !== e.start_date ? html` – ${fmtDate(e.end_date)}` : ''}</span> ${chip({ title: e.title, kind: e.is_closure ? 'closure' : e.visibility === 'course' ? 'course' : 'event', note: e.course_code || '' })} <span class="muted">${who(e)}</span></li>`)}</ul>` : ''}
    <p class="legend"><span class="ev ev-key">Semester dates</span> <span class="ev ev-event">Events</span> <span class="ev ev-course">Course events</span> <span class="ev ev-closure">Holidays and closures</span></p>
    ${canAdd ? html`<details class="addev"><summary class="btn quiet">Add an event</summary><form class="box" method="post">
      <label>Title<input name="title" required maxlength="120"></label>
      <div class="row"><label>Start<input type="date" name="start_date" value="${date}" required></label><label>End (optional)<input type="date" name="end_date"></label></div>
      <div class="row"><label>Who sees it<select name="visibility">${access.manage ? html`<option value="account">Everyone in the account</option><option value="staff">Staff only</option><option value="level">One level</option>` : ''}<option value="course">One course</option></select></label>
      <label>Level (for one level)${levelInput('level', '', { required: false })}</label>
      <label>Course (for one course)<select name="course_id"><option value="">–</option>${courses.map((c) => html`<option value="${c.id}">${c.code}</option>`)}</select></label></div>
      ${access.manage ? html`<label class="check"><input type="checkbox" name="is_closure" value="1"> Holiday or closure (pauses classes and attendance)</label>` : ''}
      <button>Add event</button></form></details>` : ''}` });
}

async function addEvent(ctx) {
  const { env, account, access, person, request } = ctx;
  const f = await form(request);
  const back = (msg) => redirect(`/a/${account.slug}/calendar?view=month&date=${isIsoDate(f.start_date) ? f.start_date : ''}&msg=${encodeURIComponent(msg)}`);
  const ids = await myCourseIds(env, account.id, person.id);
  need(access.manage || ids.teach.size > 0);
  if (!f.title) return back('Error: give the event a title.');
  if (!isIsoDate(f.start_date)) return back('Error: pick a start date.');
  const end = isIsoDate(f.end_date) ? f.end_date : f.start_date;
  if (end < f.start_date) return back('Error: the end date is before the start date.');
  const vis = ['account', 'staff', 'level', 'course'].includes(f.visibility) ? f.visibility : 'account';
  if (!access.manage && vis !== 'course') return back('Error: lecturers can add events for their own courses only.');
  let courseId = null;
  if (vis === 'course') {
    const c = await env.DB.prepare('SELECT id FROM courses WHERE id = ? AND account_id = ?').bind(Number(f.course_id), account.id).first();
    if (!c) return back('Error: choose a course.');
    if (!access.manage && !ids.teach.has(c.id)) return back('Error: that is not your course.');
    courseId = c.id;
  }
  const level = vis === 'level' ? parseLevel(f.level) : null;
  if (vis === 'level' && !level) return back(LEVEL_ERROR);
  await env.DB.prepare('INSERT INTO events (account_id, title, start_date, end_date, visibility, level, course_id, is_closure, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(account.id, f.title.slice(0, 120), f.start_date, end, vis, level, courseId, f.is_closure && access.manage ? 1 : 0, person.id, nowIso()).run();
  return back('Event added.');
}
