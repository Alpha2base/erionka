// Pages inside one account: overview, semester dates, calendar, courses, timetable, people, check-in codes.

import { html, form, redirect, nowIso, isIsoDate, fmtDate, parseTime, fmtTime, DAYS, shortCode, HttpError, randomId } from './util.js';
import { page } from './layout.js';
import { ROLE_LABELS } from './roles.js';
import { currentSemester, studentCount, slotsFor, studentRecord, audit } from './data.js';
import { findClashes, clashesFor, describeClash } from './timetable.js';

const need = (ok, msg = 'You do not have access to this page.') => { if (!ok) throw new HttpError(403, msg); };
const back = (ctx, path, msg) => redirect(`/a/${ctx.account.slug}${path}${msg ? `?msg=${encodeURIComponent(msg)}` : ''}`);
const view = (ctx, title, active, body) => page({ title, person: ctx.person, account: ctx.account, access: ctx.access, active, body, flash: ctx.url.searchParams.get('msg') || '' });

// ---------------------------------------------------------------- overview

export async function overview(ctx) {
  const { env, account, access, person } = ctx;
  need(access.member, 'You are not a member of this account. Ask its administrator for the join code.');
  const sem = await currentSemester(env, account.id);
  const parts = [];
  if (sem) parts.push(html`<p class="muted">${sem.session_label} · ${sem.name}: lectures ${fmtDate(sem.lectures_start)} to ${fmtDate(sem.lectures_end)}, exams from ${fmtDate(sem.exams_start)}, results due ${fmtDate(sem.results_due)}.</p>`);
  else if (access.manage) parts.push(html`<div class="note">No semester yet. <a href="/a/${account.slug}/semester">Set the semester dates</a> first; the calendar and timetable hang off them.</div>`);

  if (access.manage || access.overseer || access.owner) {
    const students = await studentCount(env, account.id);
    const courses = (await env.DB.prepare('SELECT COUNT(*) AS n FROM courses WHERE account_id = ? AND (? IS NULL OR semester_id = ?)').bind(account.id, sem?.id ?? null, sem?.id ?? null).first()).n;
    const clashes = findClashes(await slotsFor(env, account.id, sem?.id)).length;
    const pending = (await env.DB.prepare("SELECT COUNT(*) AS n FROM join_requests WHERE account_id = ? AND status = 'pending'").bind(account.id).first()).n;
    parts.push(html`<div class="cards">
      <div class="card"><div class="k">Students</div><div class="v">${students}${account.verified ? '' : html` <span class="muted" style="font-size:14px">of ${account.student_cap}</span>`}</div></div>
      <div class="card"><div class="k">Courses this semester</div><div class="v">${courses}</div></div>
      <div class="card"><div class="k">Timetable clashes</div><div class="v ${clashes ? 'bad' : ''}">${clashes}</div></div>
      <div class="card"><div class="k">Join requests waiting</div><div class="v">${pending}</div></div></div>`);
    if (access.manage) parts.push(html`<p>Join code for staff and students: <strong>${account.join_code}</strong> · they enter it at <a href="/join">/join</a>.</p>`);
    if (!account.verified) parts.push(html`<div class="note">This account is unverified, so it is limited to ${account.student_cap} students. To verify it, email the platform owner from your official university address or send a signed letter from the HOD or registrar.</div>`);
  }

  if (access.lecturer) {
    const { results: mine } = await env.DB.prepare('SELECT c.*, (SELECT COUNT(*) FROM registrations r WHERE r.course_id = c.id) AS registered FROM courses c WHERE c.account_id = ? AND c.lecturer_id = ? AND (? IS NULL OR c.semester_id = ?) ORDER BY c.code')
      .bind(account.id, person.id, sem?.id ?? null, sem?.id ?? null).all();
    parts.push(html`<h2>My courses</h2>${mine.length ? html`<table><tr><th>Course</th><th>Students</th><th></th></tr>${mine.map((c) => html`<tr><td>${c.code} · ${c.title}</td><td>${c.registered}</td>
      <td><form class="inline" method="post" action="/a/${account.slug}/courses/${c.id}/checkin"><button>Open check-in</button></form>
      <a class="btn quiet" href="/a/${account.slug}/courses/${c.id}">Attendance</a></td></tr>`)}</table>` : html`<p class="muted">No courses assigned to you yet.</p>`}`);
  }

  if (access.student) {
    const me = await studentRecord(env, account.id, person.id);
    const today = ((new Date().getUTCDay() + 6) % 7) + 1;
    const slots = (await slotsFor(env, account.id, sem?.id)).filter((s) => s.day === today);
    const { results: reg } = await env.DB.prepare('SELECT course_id FROM registrations WHERE account_id = ? AND person_id = ?').bind(account.id, person.id).all();
    const mineIds = new Set(reg.map((r) => r.course_id));
    const todays = slots.filter((s) => mineIds.has(s.course_id));
    parts.push(html`<h2>Today</h2>${me ? html`<p class="muted">${me.matric} · ${me.level} level</p>` : ''}
      ${todays.length ? html`<table>${todays.map((s) => html`<tr><td>${fmtTime(s.start_min)}–${fmtTime(s.end_min)}</td><td>${s.code} · ${s.title}</td><td>${s.venue}</td></tr>`)}</table>` : html`<p class="muted">No classes today.</p>`}
      <p><a class="btn" href="/checkin">Check in to a class</a> <a class="btn quiet" href="/a/${account.slug}/courses">Register courses</a></p>`);
  }

  return view(ctx, account.name, '', html`<h1>${account.name}</h1>${parts}`);
}

// ---------------------------------------------------------------- semester dates

const DATE_FIELDS = [['lectures_start', 'Lectures start'], ['lectures_end', 'Lectures end'], ['exams_start', 'Exams start'], ['exams_end', 'Exams end'], ['results_due', 'Results due']];

export function checkSemester(f) {
  if (!f.session_label || !/^\d{4}\/\d{4}$/.test(f.session_label)) return 'Session must look like 2026/2027.';
  if (!f.name) return 'Give the semester a name, such as First semester.';
  for (const [k, label] of DATE_FIELDS) if (!isIsoDate(f[k])) return `${label}: pick a date.`;
  for (let i = 1; i < DATE_FIELDS.length; i++) {
    const [k0, l0] = DATE_FIELDS[i - 1], [k1, l1] = DATE_FIELDS[i];
    if (f[k1] < f[k0]) return `${l1} cannot be before ${l0.toLowerCase()}.`;
  }
  return null;
}

export async function semesters(ctx) {
  const { env, account, access, request } = ctx;
  need(access.manage);
  if (request.method === 'POST') {
    const f = await form(request);
    const err = checkSemester(f);
    if (err) return back(ctx, '/semester', `Error: ${err}`);
    await env.DB.prepare(`INSERT INTO semesters (account_id, session_label, name, lectures_start, lectures_end, exams_start, exams_end, results_due, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(account.id, f.session_label, f.name.slice(0, 60), f.lectures_start, f.lectures_end, f.exams_start, f.exams_end, f.results_due, nowIso()).run();
    await audit(env, account.id, ctx.person?.id, 'semester.create', `${f.session_label} ${f.name}`);
    return back(ctx, '/semester', 'Semester saved. Its dates now appear on everyone’s calendar.');
  }
  const { results } = await env.DB.prepare('SELECT * FROM semesters WHERE account_id = ? ORDER BY lectures_start DESC').bind(account.id).all();
  return view(ctx, 'Semester dates', '/semester', html`<h1>Semester dates</h1>
    ${results.length ? html`<table><tr><th>Semester</th>${DATE_FIELDS.map(([, l]) => html`<th>${l}</th>`)}</tr>${results.map((s) => html`<tr><td>${s.session_label} · ${s.name}</td>${DATE_FIELDS.map(([k]) => html`<td>${fmtDate(s[k])}</td>`)}</tr>`)}</table>` : html`<p class="muted">No semesters yet.</p>`}
    <h2>Add a semester</h2>
    <form class="box" method="post"><div class="row"><label>Session<input name="session_label" placeholder="2026/2027" required></label><label>Semester<input name="name" placeholder="First semester" required></label></div>
    <div class="row">${DATE_FIELDS.map(([k, l]) => html`<label>${l}<input type="date" name="${k}" required></label>`)}</div>
    <p class="muted">Add holidays and closures on the calendar; they pause attendance counting.</p><button>Save semester</button></form>`);
}

// ---------------------------------------------------------------- calendar

export async function visibleEvents(env, account, access, person, fromDate) {
  const { results } = await env.DB.prepare(`SELECT e.*, c.code AS course_code FROM events e LEFT JOIN courses c ON c.id = e.course_id
    WHERE e.account_id = ? AND e.end_date >= ? ORDER BY e.start_date, e.id`).bind(account.id, fromDate).all();
  if (access.staff) return results;
  const me = person ? await studentRecord(env, account.id, person.id) : null;
  const { results: reg } = person ? await env.DB.prepare('SELECT course_id FROM registrations WHERE account_id = ? AND person_id = ?').bind(account.id, person.id).all() : { results: [] };
  const courses = new Set(reg.map((r) => r.course_id));
  return results.filter((e) => e.visibility === 'account' || (e.visibility === 'level' && me && e.level === me.level) || (e.visibility === 'course' && courses.has(e.course_id)));
}

export async function calendar(ctx) {
  const { env, account, access, person, request } = ctx;
  need(access.member);
  if (request.method === 'POST') {
    need(access.manage || access.lecturer);
    const f = await form(request);
    if (!f.title) return back(ctx, '/calendar', 'Error: give the event a title.');
    if (!isIsoDate(f.start_date)) return back(ctx, '/calendar', 'Error: pick a start date.');
    const end = isIsoDate(f.end_date) ? f.end_date : f.start_date;
    if (end < f.start_date) return back(ctx, '/calendar', 'Error: the end date is before the start date.');
    const vis = ['account', 'staff', 'level', 'course'].includes(f.visibility) ? f.visibility : 'account';
    if (!access.manage && vis !== 'course') return back(ctx, '/calendar', 'Error: lecturers can add events for their own courses only.');
    let courseId = null;
    if (vis === 'course') {
      const c = await env.DB.prepare('SELECT id, lecturer_id FROM courses WHERE id = ? AND account_id = ?').bind(Number(f.course_id), account.id).first();
      if (!c) return back(ctx, '/calendar', 'Error: choose a course.');
      if (!access.manage && c.lecturer_id !== person.id) return back(ctx, '/calendar', 'Error: that is not your course.');
      courseId = c.id;
    }
    const level = vis === 'level' ? Number(f.level) || null : null;
    await env.DB.prepare('INSERT INTO events (account_id, title, start_date, end_date, visibility, level, course_id, is_closure, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(account.id, f.title.slice(0, 120), f.start_date, end, vis, level, courseId, f.is_closure && access.manage ? 1 : 0, person.id, nowIso()).run();
    return back(ctx, '/calendar', 'Event added.');
  }
  const today = new Date().toISOString().slice(0, 10);
  const events = await visibleEvents(env, account, access, person, today);
  const sem = await currentSemester(env, account.id, today);
  const key = sem ? DATE_FIELDS.map(([k, l]) => ({ title: `${l} (${sem.name})`, start_date: sem[k], end_date: sem[k], visibility: 'account', semester: true })).filter((e) => e.start_date >= today) : [];
  const all = [...key, ...events].sort((a, b) => a.start_date.localeCompare(b.start_date));
  const { results: courses } = await env.DB.prepare('SELECT id, code FROM courses WHERE account_id = ? AND (? OR lecturer_id = ?) ORDER BY code').bind(account.id, access.manage ? 1 : 0, person.id).all();
  const who = (e) => (e.semester ? 'Everyone' : e.visibility === 'account' ? 'Everyone' : e.visibility === 'staff' ? 'Staff only' : e.visibility === 'level' ? `${e.level} level` : e.course_code || 'Course');
  return view(ctx, 'Calendar', '/calendar', html`<h1>Calendar</h1>
    ${all.length ? html`<table><tr><th>Date</th><th>Event</th><th>Who sees it</th></tr>${all.map((e) => html`<tr><td>${fmtDate(e.start_date)}${e.end_date !== e.start_date ? html` – ${fmtDate(e.end_date)}` : ''}</td><td>${e.title}${e.is_closure ? html` <span class="tag">closure</span>` : ''}</td><td class="muted">${who(e)}</td></tr>`)}</table>` : html`<p class="muted">Nothing coming up.</p>`}
    ${access.manage || access.lecturer ? html`<h2>Add an event</h2><form class="box" method="post">
      <label>Title<input name="title" required maxlength="120"></label>
      <div class="row"><label>Start<input type="date" name="start_date" required></label><label>End (optional)<input type="date" name="end_date"></label></div>
      <div class="row"><label>Who sees it<select name="visibility">${access.manage ? html`<option value="account">Everyone in the account</option><option value="staff">Staff only</option><option value="level">One level</option>` : ''}<option value="course">One course</option></select></label>
      <label>Level (for one level)<select name="level"><option value="">–</option>${[100, 200, 300, 400, 500].map((l) => html`<option>${l}</option>`)}</select></label>
      <label>Course (for one course)<select name="course_id"><option value="">–</option>${courses.map((c) => html`<option value="${c.id}">${c.code}</option>`)}</select></label></div>
      ${access.manage ? html`<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="is_closure" value="1"> Holiday or closure (pauses attendance)</label>` : ''}
      <button>Add event</button></form>` : ''}`);
}

// ---------------------------------------------------------------- courses

export async function courses(ctx) {
  const { env, account, access, person, request } = ctx;
  need(access.member);
  const sem = await currentSemester(env, account.id);
  if (request.method === 'POST') {
    const f = await form(request);
    if (f.action === 'register' || f.action === 'drop') {
      need(access.student, 'Only students register for courses.');
      const c = await env.DB.prepare('SELECT id FROM courses WHERE id = ? AND account_id = ?').bind(Number(f.course_id), account.id).first();
      if (!c) return back(ctx, '/courses', 'Error: course not found.');
      if (f.action === 'register') await env.DB.prepare('INSERT OR IGNORE INTO registrations (course_id, person_id, account_id) VALUES (?, ?, ?)').bind(c.id, person.id, account.id).run();
      else await env.DB.prepare('DELETE FROM registrations WHERE course_id = ? AND person_id = ? AND account_id = ?').bind(c.id, person.id, account.id).run();
      return back(ctx, '/courses', f.action === 'register' ? 'Registered.' : 'Dropped.');
    }
    need(access.manage);
    if (!sem) return back(ctx, '/courses', 'Error: set the semester dates first.');
    const code = String(f.code || '').toUpperCase().replace(/\s+/g, ' ').slice(0, 12);
    if (!/^[A-Z]{2,4} ?\d{3}[A-Z]?$/.test(code)) return back(ctx, '/courses', 'Error: course code should look like CSC 301.');
    const level = Number(f.level);
    if (![100, 200, 300, 400, 500, 600].includes(level)) return back(ctx, '/courses', 'Error: choose a level.');
    let lecturer = null;
    if (f.lecturer_id) {
      const l = await env.DB.prepare("SELECT person_id FROM roles WHERE account_id = ? AND person_id = ? AND role = 'lecturer'").bind(account.id, f.lecturer_id).first();
      if (!l) return back(ctx, '/courses', 'Error: that lecturer is not in this account.');
      lecturer = l.person_id;
    }
    try {
      await env.DB.prepare('INSERT INTO courses (account_id, semester_id, code, title, units, level, lecturer_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(account.id, sem.id, code, String(f.title || code).slice(0, 120), Math.min(Math.max(Number(f.units) || 3, 1), 12), level, lecturer).run();
    } catch { return back(ctx, '/courses', `Error: ${code} already exists this semester.`); }
    return back(ctx, '/courses', `${code} added.`);
  }
  const { results: list } = await env.DB.prepare(`SELECT c.*, p.name AS lecturer, (SELECT COUNT(*) FROM registrations r WHERE r.course_id = c.id) AS registered
    FROM courses c LEFT JOIN people p ON p.id = c.lecturer_id WHERE c.account_id = ? AND (? IS NULL OR c.semester_id = ?) ORDER BY c.level, c.code`).bind(account.id, sem?.id ?? null, sem?.id ?? null).all();
  let mine = new Set(), myLevel = null;
  if (access.student) {
    const { results: reg } = await env.DB.prepare('SELECT course_id FROM registrations WHERE account_id = ? AND person_id = ?').bind(account.id, person.id).all();
    mine = new Set(reg.map((r) => r.course_id));
    myLevel = (await studentRecord(env, account.id, person.id))?.level;
  }
  const { results: lecturers } = access.manage ? await env.DB.prepare("SELECT p.id, p.name FROM roles r JOIN people p ON p.id = r.person_id WHERE r.account_id = ? AND r.role = 'lecturer' ORDER BY p.name").bind(account.id).all() : { results: [] };
  return view(ctx, 'Courses', '/courses', html`<h1>Courses${sem ? html` <span class="muted" style="font-size:15px">· ${sem.session_label} ${sem.name}</span>` : ''}</h1>
    ${list.length ? html`<table><tr><th>Code</th><th>Title</th><th>Level</th><th>Units</th><th>Lecturer</th><th>Registered</th>${access.student ? html`<th></th>` : ''}</tr>
    ${list.map((c) => html`<tr><td>${access.staff ? html`<a href="/a/${account.slug}/courses/${c.id}">${c.code}</a>` : c.code}</td><td>${c.title}</td><td>${c.level}</td><td>${c.units}</td><td>${c.lecturer || html`<span class="muted">not assigned</span>`}</td><td>${c.registered}</td>
      ${access.student ? html`<td>${mine.has(c.id) ? html`<form class="inline" method="post"><input type="hidden" name="course_id" value="${c.id}"><button class="quiet" name="action" value="drop">Drop</button></form>` : c.level <= (myLevel || 0) ? html`<form class="inline" method="post"><input type="hidden" name="course_id" value="${c.id}"><button name="action" value="register">Register</button></form>` : ''}</td>` : ''}</tr>`)}</table>` : html`<p class="muted">No courses yet.</p>`}
    ${access.manage ? html`<h2>Add a course</h2><form class="box" method="post"><input type="hidden" name="action" value="add">
      <div class="row"><label>Code<input name="code" placeholder="CSC 301" required></label><label>Units<input type="number" name="units" value="3" min="1" max="12"></label><label>Level<select name="level">${[100, 200, 300, 400, 500].map((l) => html`<option>${l}</option>`)}</select></label></div>
      <label>Title<input name="title" required maxlength="120"></label>
      <label>Lecturer<select name="lecturer_id"><option value="">Assign later</option>${lecturers.map((l) => html`<option value="${l.id}">${l.name}</option>`)}</select></label>
      <button>Add course</button></form>` : ''}`);
}

// One course: attendance summary and check-in sessions (staff).
export async function courseDetail(ctx, courseId) {
  const { env, account, access, person } = ctx;
  need(access.staff);
  const c = await env.DB.prepare('SELECT c.*, p.name AS lecturer FROM courses c LEFT JOIN people p ON p.id = c.lecturer_id WHERE c.id = ? AND c.account_id = ?').bind(courseId, account.id).first();
  if (!c) throw new HttpError(404, 'Course not found.');
  const { results: meetings } = await env.DB.prepare('SELECT m.*, (SELECT COUNT(*) FROM checkins k WHERE k.meeting_id = m.id) AS present FROM meetings m WHERE m.course_id = ? AND m.account_id = ? ORDER BY m.opens_at DESC').bind(c.id, account.id).all();
  const { results: students } = await env.DB.prepare(`SELECT p.name, s.matric, (SELECT COUNT(*) FROM checkins k JOIN meetings m ON m.id = k.meeting_id WHERE m.course_id = ? AND k.person_id = p.id) AS attended
    FROM registrations r JOIN people p ON p.id = r.person_id LEFT JOIN students s ON s.person_id = p.id AND s.account_id = r.account_id
    WHERE r.course_id = ? AND r.account_id = ? ORDER BY s.matric`).bind(c.id, c.id, account.id).all();
  const total = meetings.length;
  const pct = (n) => (total ? Math.round((n / total) * 100) : 0);
  const canOpen = access.manage || c.lecturer_id === person.id;
  return view(ctx, c.code, '/courses', html`<h1>${c.code} · ${c.title}</h1><p class="muted">${c.level} level · ${c.units} units · ${c.lecturer || 'no lecturer assigned'}</p>
    ${canOpen ? html`<form method="post" action="/a/${account.slug}/courses/${c.id}/checkin"><button>Open check-in for a class now</button></form>` : ''}
    <h2>Attendance (${total} class${total === 1 ? '' : 'es'})</h2>
    ${students.length ? html`<table><tr><th>Matric</th><th>Name</th><th>Attended</th><th>Rate</th></tr>${students.map((s) => html`<tr><td>${s.matric || ''}</td><td>${s.name}</td><td>${s.attended} of ${total}</td><td class="${total && pct(s.attended) < 75 ? 'bad' : ''}">${pct(s.attended)}%</td></tr>`)}</table>
      <p class="muted">Red: below the 75% usually needed to sit the exam.</p>` : html`<p class="muted">No students registered.</p>`}
    <h2>Check-in sessions</h2>${meetings.length ? html`<table><tr><th>Opened</th><th>Code</th><th>Present</th></tr>${meetings.map((m) => html`<tr><td>${m.opens_at.slice(0, 16).replace('T', ' ')} UTC</td><td>${m.code}</td><td>${m.present}</td></tr>`)}</table>` : html`<p class="muted">None yet.</p>`}`);
}

// Lecturer opens a check-in window for one class; students type the code shown in the room.
export async function openCheckin(ctx, courseId) {
  const { env, account, access, person } = ctx;
  const c = await env.DB.prepare('SELECT * FROM courses WHERE id = ? AND account_id = ?').bind(courseId, account.id).first();
  if (!c) throw new HttpError(404, 'Course not found.');
  need(access.manage || c.lecturer_id === person.id, 'Only the course lecturer can open check-in.');
  const now = new Date();
  const closes = new Date(now.getTime() + 15 * 60e3);
  let code = shortCode();
  for (let i = 0; i < 5 && (await env.DB.prepare('SELECT 1 FROM meetings WHERE code = ? AND closes_at > ?').bind(code, now.toISOString()).first()); i++) code = shortCode();
  await env.DB.prepare('INSERT INTO meetings (account_id, course_id, code, opens_at, closes_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(account.id, c.id, code, now.toISOString(), closes.toISOString(), person.id, now.toISOString()).run();
  return view(ctx, `Check-in ${c.code}`, '/courses', html`<h1>${c.code} check-in is open</h1>
    <p>Show this code in the room. Students go to <strong>${new URL(ctx.request.url).host}/checkin</strong> and type it.</p>
    <p class="code">${code}</p><p class="muted">Open for 15 minutes, until ${closes.toISOString().slice(11, 16)} UTC. Phones without data can save the check-in and send it later today.</p>
    <p><a class="btn quiet" href="/a/${account.slug}/courses/${c.id}">See attendance</a></p>`);
}

// ---------------------------------------------------------------- timetable

export async function timetable(ctx) {
  const { env, account, access, request, url } = ctx;
  need(access.member);
  const sem = await currentSemester(env, account.id);
  if (request.method === 'POST') {
    need(access.manage);
    const f = await form(request);
    if (f.action === 'venue') {
      if (!f.venue_name) return back(ctx, '/timetable', 'Error: give the venue a name.');
      await env.DB.prepare('INSERT OR IGNORE INTO venues (account_id, name, capacity) VALUES (?, ?, ?)').bind(account.id, f.venue_name.slice(0, 60), Number(f.capacity) || null).run();
      return back(ctx, '/timetable', 'Venue added.');
    }
    if (f.action === 'delete') {
      await env.DB.prepare('DELETE FROM slots WHERE id = ? AND account_id = ?').bind(Number(f.slot_id), account.id).run();
      return back(ctx, '/timetable', 'Class removed from the timetable.');
    }
    const course = await env.DB.prepare('SELECT * FROM courses WHERE id = ? AND account_id = ?').bind(Number(f.course_id), account.id).first();
    const venue = await env.DB.prepare('SELECT * FROM venues WHERE id = ? AND account_id = ?').bind(Number(f.venue_id), account.id).first();
    const day = Number(f.day), start = parseTime(f.start), end = parseTime(f.end);
    if (!course || !venue) return back(ctx, '/timetable', 'Error: choose a course and a venue.');
    if (!(day >= 1 && day <= 7) || start === null || end === null || end <= start) return back(ctx, '/timetable', 'Error: check the day and times.');
    const proposed = { id: 0, day, start_min: start, end_min: end, venue_id: venue.id, venue: venue.name, lecturer_id: course.lecturer_id, level: course.level, code: course.code };
    const clashes = clashesFor(proposed, await slotsFor(env, account.id, sem?.id));
    if (clashes.length && f.allow_clash !== '1') return back(ctx, '/timetable', `Error: not saved. ${clashes.map(describeClash).join(' · ')}. Tick "save anyway" to keep it.`);
    await env.DB.prepare('INSERT INTO slots (account_id, course_id, venue_id, day, start_min, end_min) VALUES (?, ?, ?, ?, ?, ?)').bind(account.id, course.id, venue.id, day, start, end).run();
    return back(ctx, '/timetable', clashes.length ? 'Saved with a clash. It is listed at the top of the timetable.' : 'Class added to the timetable.');
  }
  const level = Number(url.searchParams.get('level')) || null;
  const all = await slotsFor(env, account.id, sem?.id);
  const shown = level ? all.filter((s) => s.level === level) : all;
  const clashes = findClashes(all);
  const { results: courseList } = access.manage ? await env.DB.prepare('SELECT id, code, level FROM courses WHERE account_id = ? AND (? IS NULL OR semester_id = ?) ORDER BY code').bind(account.id, sem?.id ?? null, sem?.id ?? null).all() : { results: [] };
  const { results: venues } = access.manage ? await env.DB.prepare('SELECT id, name FROM venues WHERE account_id = ? ORDER BY name').bind(account.id).all() : { results: [] };
  const byDay = [1, 2, 3, 4, 5, 6, 7].map((d) => [d, shown.filter((s) => s.day === d)]).filter(([, s]) => s.length);
  return view(ctx, 'Timetable', '/timetable', html`<h1>Timetable${sem ? html` <span class="muted" style="font-size:15px">· ${sem.name}</span>` : ''}</h1>
    ${clashes.length ? html`<div class="note err"><strong>${clashes.length} clash${clashes.length === 1 ? '' : 'es'} found:</strong> ${clashes.map((c) => html`<div>${DAYS[c.a.day]} ${fmtTime(Math.max(c.a.start_min, c.b.start_min))}: ${describeClash(c)}</div>`)}</div>` : html`<p class="good">No clashes.</p>`}
    <p>Level: <a href="?">all</a> ${[100, 200, 300, 400, 500].map((l) => html` · <a href="?level=${l}" ${level === l ? 'style="font-weight:700"' : ''}>${l}</a>`)}</p>
    ${byDay.length ? byDay.map(([d, s]) => html`<h2>${DAYS[d]}</h2><table><tr><th>Time</th><th>Course</th><th>Level</th><th>Venue</th><th>Lecturer</th>${access.manage ? html`<th></th>` : ''}</tr>
      ${s.map((x) => html`<tr><td>${fmtTime(x.start_min)}–${fmtTime(x.end_min)}</td><td>${x.code} · ${x.title}</td><td>${x.level}</td><td>${x.venue}</td><td>${x.lecturer || ''}</td>
      ${access.manage ? html`<td><form class="inline" method="post"><input type="hidden" name="action" value="delete"><input type="hidden" name="slot_id" value="${x.id}"><button class="quiet">Remove</button></form></td>` : ''}</tr>`)}</table>`) : html`<p class="muted">No classes on the timetable yet.</p>`}
    ${access.manage ? html`<h2>Add a class</h2><form class="box" method="post"><input type="hidden" name="action" value="slot">
      <div class="row"><label>Course<select name="course_id" required>${courseList.map((c) => html`<option value="${c.id}">${c.code} (${c.level})</option>`)}</select></label>
      <label>Venue<select name="venue_id" required>${venues.map((v) => html`<option value="${v.id}">${v.name}</option>`)}</select></label></div>
      <div class="row"><label>Day<select name="day">${[1, 2, 3, 4, 5, 6].map((d) => html`<option value="${d}">${DAYS[d]}</option>`)}</select></label>
      <label>Start<input type="time" name="start" value="08:00" required></label><label>End<input type="time" name="end" value="10:00" required></label></div>
      <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="allow_clash" value="1"> Save anyway if it clashes</label><button>Add class</button></form>
      <h2>Add a venue</h2><form class="box" method="post"><input type="hidden" name="action" value="venue"><div class="row"><label>Name<input name="venue_name" placeholder="Lecture Theatre 1" required></label><label>Seats<input type="number" name="capacity" min="1"></label></div><button>Add venue</button></form>` : ''}`);
}

// ---------------------------------------------------------------- people and join requests

export async function people(ctx) {
  const { env, account, access, request, person } = ctx;
  need(access.manage);
  if (request.method === 'POST') {
    const f = await form(request);
    if (f.action === 'approve' || f.action === 'reject') {
      const jr = await env.DB.prepare("SELECT * FROM join_requests WHERE id = ? AND account_id = ? AND status = 'pending'").bind(Number(f.request_id), account.id).first();
      if (!jr) return back(ctx, '/people', 'Error: that request was already handled.');
      if (f.action === 'reject') {
        await env.DB.prepare("UPDATE join_requests SET status = 'rejected' WHERE id = ?").bind(jr.id).run();
        return back(ctx, '/people', 'Request rejected.');
      }
      if (jr.role === 'student') {
        if ((await studentCount(env, account.id)) >= account.student_cap) return back(ctx, '/people', `Error: this account has reached its limit of ${account.student_cap} students. Verify the account to remove the limit.`);
        try {
          await env.DB.prepare('INSERT INTO students (account_id, person_id, matric, level) VALUES (?, ?, ?, ?)').bind(account.id, jr.person_id, jr.matric, jr.level).run();
        } catch { return back(ctx, '/people', `Error: matric number ${jr.matric} is already used in this account.`); }
      }
      await env.DB.prepare('INSERT OR IGNORE INTO roles (person_id, account_id, role, scope, created_at) VALUES (?, ?, ?, ?, ?)').bind(jr.person_id, account.id, jr.role, '', nowIso()).run();
      await env.DB.prepare("UPDATE join_requests SET status = 'approved' WHERE id = ?").bind(jr.id).run();
      await audit(env, account.id, person.id, 'join.approve', `${jr.role} ${jr.person_id}`);
      return back(ctx, '/people', 'Approved.');
    }
    if (f.action === 'role') {
      const role = f.role;
      if (!['admin', 'hod', 'exam_officer', 'level_adviser', 'lecturer'].includes(role)) return back(ctx, '/people', 'Error: choose a role.');
      const email = String(f.email || '').toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return back(ctx, '/people', 'Error: enter an email address.');
      let p = await env.DB.prepare('SELECT id FROM people WHERE email = ?').bind(email).first();
      if (!p) {
        p = { id: randomId() };
        await env.DB.prepare('INSERT INTO people (id, email, name, created_at) VALUES (?, ?, ?, ?)').bind(p.id, email, f.name || email, nowIso()).run();
      }
      const scope = role === 'level_adviser' ? String(Number(f.level) || 100) : '';
      await env.DB.prepare('INSERT OR IGNORE INTO roles (person_id, account_id, role, scope, created_at) VALUES (?, ?, ?, ?, ?)').bind(p.id, account.id, role, scope, nowIso()).run();
      await audit(env, account.id, person.id, 'role.add', `${role} ${email}`);
      return back(ctx, '/people', `${ROLE_LABELS[role]} added. They sign in with Google using ${email}.`);
    }
    if (f.action === 'remove') {
      if (f.person_id === person.id && ['admin', 'hod'].includes(f.role)) return back(ctx, '/people', 'Error: you cannot remove your own management role.');
      await env.DB.prepare('DELETE FROM roles WHERE id = ? AND account_id = ?').bind(Number(f.role_id), account.id).run();
      return back(ctx, '/people', 'Role removed.');
    }
    return back(ctx, '/people');
  }
  const { results: pending } = await env.DB.prepare("SELECT j.*, p.name, p.email FROM join_requests j JOIN people p ON p.id = j.person_id WHERE j.account_id = ? AND j.status = 'pending' ORDER BY j.created_at").bind(account.id).all();
  const { results: staff } = await env.DB.prepare("SELECT r.id, r.role, r.scope, p.id AS person_id, p.name, p.email FROM roles r JOIN people p ON p.id = r.person_id WHERE r.account_id = ? AND r.role != 'student' ORDER BY r.role, p.name").bind(account.id).all();
  const { results: students } = await env.DB.prepare("SELECT s.matric, s.level, p.name, p.email FROM students s JOIN people p ON p.id = s.person_id WHERE s.account_id = ? ORDER BY s.level, s.matric LIMIT 500").bind(account.id).all();
  const domainMatch = (email) => account.email_domain && email.toLowerCase().endsWith('@' + account.email_domain.toLowerCase());
  return view(ctx, 'People', '/people', html`<h1>People</h1><p>Join code: <strong>${account.join_code}</strong></p>
    <h2>Waiting for approval</h2>${pending.length ? html`<table><tr><th>Name</th><th>Email</th><th>As</th><th>Matric · level</th><th></th></tr>${pending.map((j) => html`<tr><td>${j.name}</td><td>${j.email}${domainMatch(j.email) ? html` <span class="tag">domain matches</span>` : ''}</td><td>${j.role}</td><td>${j.matric ? `${j.matric} · ${j.level}` : ''}</td>
      <td><form class="inline" method="post"><input type="hidden" name="request_id" value="${j.id}"><button name="action" value="approve">Approve</button> <button class="quiet" name="action" value="reject">Reject</button></form></td></tr>`)}</table>` : html`<p class="muted">No requests waiting.</p>`}
    <h2>Staff and roles</h2><table><tr><th>Name</th><th>Email</th><th>Role</th><th></th></tr>${staff.map((s) => html`<tr><td>${s.name}</td><td>${s.email}</td><td>${ROLE_LABELS[s.role]}${s.scope ? ` (${s.scope} level)` : ''}</td>
      <td><form class="inline" method="post"><input type="hidden" name="role_id" value="${s.id}"><input type="hidden" name="person_id" value="${s.person_id}"><input type="hidden" name="role" value="${s.role}"><button class="quiet" name="action" value="remove">Remove</button></form></td></tr>`)}</table>
    <h2>Add staff</h2><form class="box" method="post"><input type="hidden" name="action" value="role">
      <div class="row"><label>Email (their Google account)<input type="email" name="email" required></label><label>Name<input name="name"></label></div>
      <div class="row"><label>Role<select name="role"><option value="lecturer">Lecturer</option><option value="level_adviser">Level adviser</option><option value="exam_officer">Exam officer</option><option value="hod">Head of Department</option><option value="admin">Account administrator</option></select></label>
      <label>Level (advisers)<select name="level">${[100, 200, 300, 400, 500].map((l) => html`<option>${l}</option>`)}</select></label></div><button>Add</button></form>
    <h2>Students (${students.length})</h2>${students.length ? html`<table><tr><th>Matric</th><th>Name</th><th>Level</th><th>Email</th></tr>${students.map((s) => html`<tr><td>${s.matric}</td><td>${s.name}</td><td>${s.level}</td><td class="muted">${s.email}</td></tr>`)}</table>` : html`<p class="muted">No students yet. Share the join code.</p>`}`);
}
