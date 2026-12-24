// Pages inside one account: overview, semester dates, courses and their teams, timetable, people, check-in codes.
// The calendar is in calendar.js; assessments and materials in teaching.js; reports in reports.js.

import { alreadyHere, consentStmt } from './consent.js';
import { openQr } from './qr.js';
import { html, raw, form, redirect, nowIso, isIsoDate, fmtDate, parseTime, fmtTime, DAYS, shortCode, HttpError, randomId, parseLevel, levelInput, LEVEL_ERROR } from './util.js';
import { page } from './layout.js';
import { ROLE_LABELS } from './roles.js';
import { currentSemester, studentCount, slotsFor, studentRecord, audit, courseTeam, myCourseIds, cleanProgramme, programmeTypes, categoryFor, parseProgrammeTypes, formatProgrammeTypes } from './data.js';
import { materialsSection, courseRights } from './teaching.js';
import { takeForm, modeLabel, codeAllowed } from './attendance.js';
import { dashboard } from './dashboard.js';
import { wantExport, exportBar, exportResponse } from './export.js';
import { tzOf, localNow, localStamp } from './tz.js';

// Registration rules: null when a student may register or drop today, else the reason they cannot.
export function registrationClosed(sem, today) {
  if (!sem) return null;
  if (sem.reg_opens && today < sem.reg_opens) return `Course registration opens on ${fmtDate(sem.reg_opens)}.`;
  if (sem.reg_closes && today > sem.reg_closes) return `Course registration closed on ${fmtDate(sem.reg_closes)}. Ask your level adviser to change your courses.`;
  return null;
}

async function saveProgrammeTypes(env, accountId, courseId, list) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM course_programmes WHERE course_id = ? AND account_id = ?').bind(courseId, accountId),
    ...list.map((r) => env.DB.prepare('INSERT INTO course_programmes (course_id, account_id, programme, category) VALUES (?, ?, ?, ?)').bind(courseId, accountId, r.programme, r.category)),
  ]);
}
import { findClashes, clashesFor, describeClash } from './timetable.js';

export const CATEGORIES = { C: 'Compulsory', E: 'Elective', O: 'Optional' };
const need = (ok, msg = 'You do not have access to this page.') => { if (!ok) throw new HttpError(403, msg); };
const back = (ctx, path, msg) => redirect(`/a/${ctx.account.slug}${path}${msg ? `${path.includes("?") ? "&" : "?"}msg=${encodeURIComponent(msg)}` : ""}`);
const view = (ctx, title, active, body) => page({ title, person: ctx.person, account: ctx.account, access: ctx.access, active, body, flash: ctx.url.searchParams.get('msg') || '' });

// ---------------------------------------------------------------- overview

export async function overview(ctx) {
  const { env, account, access, person } = ctx;
  need(access.member, 'You are not a member of this account. Ask its administrator for the join code.');
  const sem = await currentSemester(env, account.id);
  const parts = [await dashboard(ctx, sem)];
  if (sem) parts.push(html`<p class="muted small">Lectures ${fmtDate(sem.lectures_start)} to ${fmtDate(sem.lectures_end)}, exams from ${fmtDate(sem.exams_start)}, results due ${fmtDate(sem.results_due)}.</p>`);
  else if (access.manage) parts.push(html`<div class="note">No semester yet. <a href="/a/${account.slug}/semester">Set the semester dates</a> first; the calendar and timetable hang off them.</div>`);

  if (access.manage || access.overseer || access.owner) {
    if (access.manage) parts.push(html`<p>Join code for staff and students: <strong>${account.join_code}</strong> · they enter it at <a href="/join">/join</a>.</p>`);
    if (!account.verified) parts.push(html`<div class="note">This account is unverified, so it is limited to ${account.student_cap} students. To verify it, email the platform owner from your official university address or send a signed letter from the HOD or registrar.</div>`);
  }

  if (access.lecturer) {
    const { results: mine } = await env.DB.prepare(`SELECT c.*, (SELECT COUNT(*) FROM registrations r WHERE r.course_id = c.id) AS registered FROM courses c
      WHERE c.account_id = ? AND (c.lecturer_id = ? OR c.id IN (SELECT course_id FROM course_staff WHERE person_id = ? AND role = 'lecturer')) AND (? IS NULL OR c.semester_id = ?) ORDER BY c.code`)
      .bind(account.id, person.id, person.id, sem?.id ?? null, sem?.id ?? null).all();
    parts.push(html`<h2>My courses</h2>${mine.length ? html`<table><tr><th>Course</th><th>Students</th><th><span class="vh">Actions</span></th></tr>${mine.map((c) => html`<tr><td>${c.code} · ${c.title}</td><td>${c.registered}</td>
      <td><a class="btn small" href="/a/${account.slug}/courses/${c.id}?tab=attendance#take">Take attendance</a> <a class="btn quiet small" href="/a/${account.slug}/courses/${c.id}">Course page</a></td></tr>`)}</table>` : html`<p class="muted">No courses assigned to you yet.</p>`}`);
  }

  if (access.student) {
    const me = await studentRecord(env, account.id, person.id);
    const today = localNow(tzOf(account)).weekday;
    const slots = (await slotsFor(env, account.id, sem?.id)).filter((s) => s.day === today);
    const { results: reg } = await env.DB.prepare('SELECT course_id FROM registrations WHERE account_id = ? AND person_id = ?').bind(account.id, person.id).all();
    const mineIds = new Set(reg.map((r) => r.course_id));
    const todays = slots.filter((s) => mineIds.has(s.course_id));
    parts.push(html`<h2>Today’s classes</h2>${me ? html`<p class="muted">${me.matric} · ${me.level} level</p>` : ''}
      ${todays.length ? html`<table>${todays.map((s) => html`<tr><td>${fmtTime(s.start_min)}–${fmtTime(s.end_min)}</td><td>${s.code} · ${s.title}</td><td>${s.venue}</td></tr>`)}</table>` : html`<p class="muted">No classes today.</p>`}
`);
  }

  return view(ctx, account.name, '', html`${parts}`);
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
  for (const [k, label] of [['reg_opens', 'Registration opens'], ['reg_closes', 'Registration closes']]) if (f[k] && !isIsoDate(f[k])) return `${label}: pick a date or leave it empty.`;
  if (f.reg_opens && f.reg_closes && f.reg_closes < f.reg_opens) return 'Registration cannot close before it opens.';
  if (f.reg_closes && f.reg_closes > f.lectures_end) return 'Registration should close before lectures end.';
  const min = f.min_units === undefined || f.min_units === '' ? 15 : Number(f.min_units), max = f.max_units === undefined || f.max_units === '' ? 24 : Number(f.max_units);
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max < 1 || max > 60) return 'Units: whole numbers, at most 60.';
  if (min > max) return 'The fewest units cannot be more than the most units.';
  return null;
}
const unitsOf = (f) => [f.min_units === undefined || f.min_units === '' ? 15 : Number(f.min_units), f.max_units === undefined || f.max_units === '' ? 24 : Number(f.max_units)];

// Administrators, HODs and exam officers set the semester dates.
export const canSetDates = (access) => access.setsDates;

export async function semesters(ctx) {
  const { env, account, access, request, url } = ctx;
  need(canSetDates(access), 'Only administrators, HODs and exam officers set semester dates.');
  if (request.method === 'POST') {
    const f = await form(request);
    if (f.action === 'delete') {
      const used = await env.DB.prepare('SELECT 1 FROM courses WHERE semester_id = ? AND account_id = ? LIMIT 1').bind(Number(f.id), account.id).first();
      if (used) return back(ctx, '/semester', 'Error: this semester has courses, so it cannot be deleted. Change its dates instead.');
      await env.DB.prepare('DELETE FROM semesters WHERE id = ? AND account_id = ?').bind(Number(f.id), account.id).run();
      await audit(env, account.id, ctx.person?.id, 'semester.delete', f.id);
      return back(ctx, '/semester', 'Semester deleted.');
    }
    const err = checkSemester(f);
    if (err) return back(ctx, `/semester${f.id ? `?edit=${Number(f.id)}` : ''}`, `Error: ${err}`);
    const vals = [f.session_label, f.name.slice(0, 60), f.lectures_start, f.lectures_end, f.exams_start, f.exams_end, f.results_due, f.reg_opens || null, f.reg_closes || null, ...unitsOf(f)];
    if (f.id) {
      await env.DB.prepare('UPDATE semesters SET session_label = ?, name = ?, lectures_start = ?, lectures_end = ?, exams_start = ?, exams_end = ?, results_due = ?, reg_opens = ?, reg_closes = ?, min_units = ?, max_units = ? WHERE id = ? AND account_id = ?')
        .bind(...vals, Number(f.id), account.id).run();
      await audit(env, account.id, ctx.person?.id, 'semester.update', `${f.session_label} ${f.name}`);
      return back(ctx, '/semester', 'Semester dates updated. Everyone’s calendar now shows the new dates.');
    }
    await env.DB.prepare(`INSERT INTO semesters (account_id, session_label, name, lectures_start, lectures_end, exams_start, exams_end, results_due, reg_opens, reg_closes, min_units, max_units, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(account.id, ...vals, nowIso()).run();
    await audit(env, account.id, ctx.person?.id, 'semester.create', `${f.session_label} ${f.name}`);
    return back(ctx, '/semester', 'Semester saved. Its dates now appear on everyone’s calendar.');
  }
  const { results } = await env.DB.prepare('SELECT * FROM semesters WHERE account_id = ? ORDER BY lectures_start DESC').bind(account.id).all();
  const edit = results.find((x) => x.id === Number(url.searchParams.get('edit')));
  return view(ctx, 'Semester dates', '/semester', html`<h1>Semester dates</h1>
    ${results.length ? html`<table><tr><th>Semester</th>${DATE_FIELDS.map(([, l]) => html`<th>${l}</th>`)}<th>Registration</th><th>Units</th><th><span class="vh">Actions</span></th></tr>${results.map((s) => html`<tr><td>${s.session_label} · ${s.name}</td>${DATE_FIELDS.map(([k]) => html`<td>${fmtDate(s[k])}</td>`)}
      <td class="small">${s.reg_opens || s.reg_closes ? `${s.reg_opens ? fmtDate(s.reg_opens) : 'now'} – ${s.reg_closes ? fmtDate(s.reg_closes) : 'any time'}` : 'Any time'}</td><td>${s.min_units}–${s.max_units}</td>
      <td><a class="btn quiet small" href="?edit=${s.id}">Edit</a> <form class="inline" method="post"><input type="hidden" name="action" value="delete"><input type="hidden" name="id" value="${s.id}"><button class="quiet small">Delete</button></form></td></tr>`)}</table>` : html`<p class="muted">No semesters yet.</p>`}
    <h2>${edit ? `Edit ${edit.session_label} ${edit.name}` : 'Add a semester'}</h2>
    <form class="box" method="post">${edit ? html`<input type="hidden" name="id" value="${edit.id}">` : ''}<div class="row"><label>Session<input name="session_label" placeholder="2026/2027" value="${edit?.session_label || ''}" required></label><label>Semester<input name="name" placeholder="First semester" value="${edit?.name || ''}" required></label></div>
    <div class="row">${DATE_FIELDS.map(([k, l]) => html`<label>${l}<input type="date" name="${k}" value="${edit?.[k] || ''}" required></label>`)}</div>
    <fieldset class="team"><legend>Course registration</legend><div class="row">
      <label>Opens (optional)<input type="date" name="reg_opens" value="${edit?.reg_opens || ''}"></label><label>Closes (optional)<input type="date" name="reg_closes" value="${edit?.reg_closes || ''}"></label>
      <label>Fewest units<input type="number" name="min_units" min="0" max="60" value="${edit?.min_units ?? 15}"></label><label>Most units<input type="number" name="max_units" min="1" max="60" value="${edit?.max_units ?? 24}"></label></div>
      <p class="muted small">Students can register and drop courses only between these dates, and never above the most units. Below the fewest they are warned until they add more. After it closes, a level adviser changes courses for them.</p></fieldset>
    <p class="muted">Add holidays and closures on the calendar; they pause classes and attendance counting.</p><button>${edit ? 'Save changes' : 'Save semester'}</button>${edit ? html` <a class="btn quiet" href="?">Cancel</a>` : ''}</form>`);
}

// ---------------------------------------------------------------- courses

const lecturersOf = async (env, accountId) => (await env.DB.prepare("SELECT DISTINCT p.id, p.name FROM roles r JOIN people p ON p.id = r.person_id WHERE r.account_id = ? AND r.role IN ('lecturer', 'hod') ORDER BY p.name").bind(accountId).all()).results;
const staffOf = async (env, accountId) => (await env.DB.prepare("SELECT DISTINCT p.id, p.name FROM roles r JOIN people p ON p.id = r.person_id WHERE r.account_id = ? AND r.role != 'student' ORDER BY p.name").bind(accountId).all()).results;

// Saves a course's lecturers and moderators from a form's ticked boxes (lecturers[], moderators[]).
async function saveTeam(env, accountId, courseId, fd, allowed) {
  const ok = new Set(allowed.map((p) => p.id));
  const lect = fd.getAll('lecturers').map(String).filter((x) => ok.has(x));
  const mods = fd.getAll('moderators').map(String).filter((x) => ok.has(x));
  await env.DB.batch([
    env.DB.prepare('DELETE FROM course_staff WHERE course_id = ? AND account_id = ?').bind(courseId, accountId),
    ...lect.map((pid) => env.DB.prepare("INSERT OR IGNORE INTO course_staff (course_id, person_id, account_id, role) VALUES (?, ?, ?, 'lecturer')").bind(courseId, pid, accountId)),
    ...mods.map((pid) => env.DB.prepare("INSERT OR IGNORE INTO course_staff (course_id, person_id, account_id, role) VALUES (?, ?, ?, 'moderator')").bind(courseId, pid, accountId)),
  ]);
}
const ticks = (name, people, chosen = new Set()) => html`<div class="ticks">${people.map((p) => html`<label class="tick"><input type="checkbox" name="${name}" value="${p.id}" ${chosen.has(p.id) ? 'checked' : ''}> ${p.name}</label>`)}</div>`;

export async function courses(ctx) {
  const { env, account, access, person, request, url } = ctx;
  need(access.member);
  const sem = await currentSemester(env, account.id);
  if (request.method === 'POST') {
    const fd = await request.formData();
    const f = Object.fromEntries([...fd.entries()].map(([k, v]) => [k, String(v).trim()]));
    if (f.action === 'register' || f.action === 'drop') {
      need(access.student, 'Only students register for courses.');
      const c = await env.DB.prepare('SELECT id, code, category, units, semester_id FROM courses WHERE id = ? AND account_id = ?').bind(Number(f.course_id), account.id).first();
      if (!c) return back(ctx, '/courses', 'Error: course not found.');
      // Registration rules: the semester's window, and the most units allowed.
      const rules = sem && c.semester_id === sem.id ? sem : await env.DB.prepare('SELECT * FROM semesters WHERE id = ? AND account_id = ?').bind(c.semester_id, account.id).first();
      const closed = registrationClosed(rules, localNow(tzOf(account)).date);
      if (closed) return back(ctx, '/courses', `Error: ${closed}`);
      const me = await studentRecord(env, account.id, person.id);
      if (f.action === 'drop' && categoryFor(c, me?.programme, await programmeTypes(env, account.id)) === 'C') return back(ctx, '/courses', `Error: ${c.code} is compulsory${me?.programme ? ` for ${me.programme}` : ''}, so it cannot be dropped. Ask your level adviser.`);
      if (f.action === 'register' && rules) {
        const have = (await env.DB.prepare('SELECT COALESCE(SUM(c.units), 0) AS u FROM registrations r JOIN courses c ON c.id = r.course_id WHERE r.account_id = ? AND r.person_id = ? AND c.semester_id = ? AND c.id != ?').bind(account.id, person.id, rules.id, c.id).first()).u;
        if (have + c.units > rules.max_units) return back(ctx, '/courses', `Error: ${c.code} (${c.units} units) would take you to ${have + c.units} units; the most allowed this semester is ${rules.max_units}. Drop a course first or ask your level adviser.`);
      }
      if (f.action === 'register') await env.DB.prepare('INSERT OR IGNORE INTO registrations (course_id, person_id, account_id) VALUES (?, ?, ?)').bind(c.id, person.id, account.id).run();
      else await env.DB.prepare('DELETE FROM registrations WHERE course_id = ? AND person_id = ? AND account_id = ?').bind(c.id, person.id, account.id).run();
      return back(ctx, '/courses', f.action === 'register' ? `Registered for ${c.code}.` : `Deregistered from ${c.code}.`);
    }
    need(access.manage);
    if (!sem) return back(ctx, '/courses', 'Error: set the semester dates first.');
    const code = String(f.code || '').toUpperCase().replace(/\s+/g, ' ').slice(0, 12);
    if (!/^[A-Z]{2,4} ?\d{3}[A-Z]?$/.test(code)) return back(ctx, '/courses', 'Error: course code should look like CSC 301.');
    const level = parseLevel(f.level);
    if (!level) return back(ctx, '/courses', LEVEL_ERROR);
    const staff = await staffOf(env, account.id);
    let leader = null;
    if (f.lecturer_id) {
      if (!staff.some((p) => p.id === f.lecturer_id)) return back(ctx, '/courses', 'Error: the module leader must be on the staff of this account.');
      leader = f.lecturer_id;
    }
    let id;
    try {
      const r = await env.DB.prepare('INSERT INTO courses (account_id, semester_id, code, title, units, level, lecturer_id, category) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(account.id, sem.id, code, String(f.title || code).slice(0, 120), Math.min(Math.max(Number(f.units) || 3, 1), 12), level, leader, CATEGORIES[f.category] ? f.category : 'C').run();
      id = r.meta.last_row_id;
    } catch { return back(ctx, '/courses', `Error: ${code} already exists this semester.`); }
    await saveTeam(env, account.id, id, fd, staff);
    const pt = parseProgrammeTypes(f.programmes);
    if (pt.error) return back(ctx, '/courses', `${code} added, but its programme types were not saved: ${pt.error}`);
    await saveProgrammeTypes(env, account.id, id, pt.list);
    return back(ctx, '/courses', `${code} added.`);
  }
  const { results: list } = await env.DB.prepare(`SELECT c.*, p.name AS lecturer, (SELECT COUNT(*) FROM registrations r WHERE r.course_id = c.id) AS registered,
      (SELECT GROUP_CONCAT(pp.name, ', ') FROM course_staff cs JOIN people pp ON pp.id = cs.person_id WHERE cs.course_id = c.id AND cs.role = 'lecturer') AS team
    FROM courses c LEFT JOIN people p ON p.id = c.lecturer_id WHERE c.account_id = ? AND (? IS NULL OR c.semester_id = ?) ORDER BY c.level, c.code`).bind(account.id, sem?.id ?? null, sem?.id ?? null).all();
  let mine = new Set(), myLevel = null, myProgramme = null;
  if (access.student) {
    const { results: reg } = await env.DB.prepare('SELECT course_id FROM registrations WHERE account_id = ? AND person_id = ?').bind(account.id, person.id).all();
    mine = new Set(reg.map((r) => r.course_id));
    const me = await studentRecord(env, account.id, person.id);
    myLevel = me?.level; myProgramme = me?.programme || null;
  }
  // Each course's type for this student's programme (staff see the default and the differences).
  const types = await programmeTypes(env, account.id);
  for (const c of list) { c.default_category = c.category; c.category = access.student ? categoryFor(c, myProgramme, types) : c.category; c.byProgramme = types.get(c.id) || []; }
  const staff = access.manage ? await staffOf(env, account.id) : [];
  // Filters: category (C, E, O), level, and for students "registered" or "can register".
  const cat = CATEGORIES[url.searchParams.get('cat')] ? url.searchParams.get('cat') : '';
  const lvl = Number(url.searchParams.get('level')) || null;
  const show = url.searchParams.get('show') || '';
  const canReg = (c) => c.level <= (myLevel || 0);
  const teachIds = show === 'teach' && access.staff ? (await myCourseIds(env, account.id, person.id)).teach : null;
  const shown = list.filter((c) => (!cat || c.category === cat) && (!lvl || c.level === lvl) && (!teachIds || teachIds.has(c.id))
    && (show !== 'mine' || mine.has(c.id)) && (show !== 'open' || (!mine.has(c.id) && canReg(c))));
  const qs = (k, v) => { const u = new URLSearchParams(url.searchParams); if (v) u.set(k, v); else u.delete(k); u.delete('msg'); const t = u.toString(); return t ? `?${t}` : '?'; };
  const levels = [...new Set(list.map((c) => c.level))];
  let summary = '';
  if (access.student) {
    const reg = list.filter((c) => mine.has(c.id));
    const missing = list.filter((c) => c.category === 'C' && c.level === myLevel && !mine.has(c.id));
    const units = (k) => reg.filter((c) => !k || c.category === k).reduce((n, c) => n + c.units, 0);
    const today = localNow(tzOf(account)).date;
    const closed = registrationClosed(sem, today);
    const total = units();
    const low = sem && total < sem.min_units, high = sem && total > sem.max_units;
    summary = html`${sem ? html`<div class="note ${closed ? 'err' : 'ok'}">${closed || html`Course registration is open${sem.reg_closes ? ` until ${fmtDate(sem.reg_closes)}` : ''}.`} Register between ${sem.min_units} and ${sem.max_units} units this semester.${myProgramme ? html` Course types shown are for <b>${myProgramme}</b>.` : ''}</div>` : ''}
      <div class="cards"><div class="card"><div class="k">Registered</div><div class="v ${low || high ? 'bad' : ''}">${reg.length}</div><div class="k">${total} units${sem ? ` (${sem.min_units}–${sem.max_units})` : ''}</div></div>
      ${Object.entries(CATEGORIES).map(([k, label]) => html`<div class="card"><div class="k"><span class="cat cat-${k}">${k}</span> ${label}</div><div class="v">${reg.filter((c) => c.category === k).length}</div><div class="k">${units(k)} units</div></div>`)}</div>
      ${low ? html`<div class="note err">You have ${total} units; the least allowed this semester is ${sem.min_units}. Register ${sem.min_units - total} more unit${sem.min_units - total === 1 ? '' : 's'}${closed ? ' with your level adviser' : ''}.</div>` : ''}
      ${missing.length ? html`<div class="note err">You have not registered ${missing.length} compulsory course${missing.length === 1 ? '' : 's'} for ${myLevel} level: ${missing.map((c) => c.code).join(', ')}.</div>` : ''}`;
  }
  return view(ctx, 'Courses', '/courses', html`<h1>Courses${sem ? html` <span class="muted" style="font-size:15px">· ${sem.session_label} ${sem.name}</span>` : ''}</h1>
    ${summary}
    <div class="filters">
      <div class="seg" role="tablist" aria-label="Category">${[['', 'All'], ...Object.entries(CATEGORIES).map(([k, l]) => [k, `${k} · ${l}`])].map(([k, l]) => html`<a role="tab" aria-selected="${String(cat === k)}" class="${cat === k ? 'on' : ''}" href="${qs('cat', k)}">${l}</a>`)}</div>
      <div class="seg" role="tablist" aria-label="Level">${[['', 'All levels'], ...levels.map((l) => [String(l), String(l)])].map(([k, l]) => html`<a role="tab" aria-selected="${String(String(lvl || '') === k)}" class="${String(lvl || '') === k ? 'on' : ''}" href="${qs('level', k)}">${l}</a>`)}</div>
      ${access.student ? html`<div class="seg" role="tablist" aria-label="Show">${[['', 'All courses'], ['mine', 'My courses'], ['open', 'Can register']].map(([k, l]) => html`<a role="tab" aria-selected="${String(show === k)}" class="${show === k ? 'on' : ''}" href="${qs('show', k)}">${l}</a>`)}</div>` : ''}
    </div>
    ${shown.length ? html`<table><tr><th>Code</th><th>Title</th><th>Type</th><th>Level</th><th>Units</th><th>Module leader</th><th>Lecturers</th><th>Registered</th>${access.student ? html`<th><span class="vh">Actions</span></th>` : ''}</tr>
    ${shown.map((c) => html`<tr><td>${access.staff || mine.has(c.id) ? html`<a href="/a/${account.slug}/courses/${c.id}">${c.code}</a>` : c.code}</td><td>${c.title}</td><td><span class="cat cat-${c.category}" title="${CATEGORIES[c.category]}">${c.category}</span>${!access.student && c.byProgramme.length ? html`<div class="muted small">${c.byProgramme.map((r) => `${r.programme}: ${r.category}`).join('; ')}</div>` : ''}</td><td>${c.level}</td><td>${c.units}</td><td>${c.lecturer || html`<span class="muted">not assigned</span>`}</td><td class="small">${c.team || ''}</td><td>${c.registered}</td>
      ${access.student ? html`<td>${mine.has(c.id) ? (c.category === 'C' ? html`<span class="tag ok-tag" title="Compulsory courses cannot be dropped">Registered</span>` : html`<form class="inline" method="post"><input type="hidden" name="course_id" value="${c.id}"><button class="quiet small" name="action" value="drop">Deregister</button></form>`) : canReg(c) ? html`<form class="inline" method="post"><input type="hidden" name="course_id" value="${c.id}"><button class="small" name="action" value="register">Register</button></form>` : ''}</td>` : ''}</tr>`)}</table>
    <p class="muted small">C: compulsory (cannot be dropped) · E: elective (choose from a list) · O: optional. A course can have a different type for a programme.</p>` : html`<p class="muted">${list.length ? 'No courses match these filters.' : 'No courses yet.'}</p>`}
    ${access.manage ? html`<h2>Add a course</h2><form class="box wide" method="post"><input type="hidden" name="action" value="add">
      <div class="row"><label>Code<input name="code" placeholder="CSC 301" required></label><label>Units<input type="number" name="units" value="3" min="1" max="12"></label><label>Level (type it)${levelInput()}</label></div>
      <label>Title<input name="title" required maxlength="120"></label>
      <label>Type<select name="category">${Object.entries(CATEGORIES).map(([k, l]) => html`<option value="${k}">${k} · ${l}</option>`)}</select></label>
      <label>Different type for some programmes (optional, one per line)<textarea name="programmes" rows="2" placeholder="B.Sc. Mathematics: E"></textarea></label>
      <label>Module leader<select name="lecturer_id"><option value="">Assign later</option>${staff.map((l) => html`<option value="${l.id}">${l.name}</option>`)}</select></label>
      <fieldset class="team"><legend>Other lecturers</legend>${ticks('lecturers', staff)}</fieldset>
      <fieldset class="team"><legend>Moderators</legend>${ticks('moderators', staff)}</fieldset>
      <button>Add course</button></form>` : ''}`);
}

// A long course page is split into tabs; students see only Assessments and Materials.
const COURSE_TABS = [['attendance', 'Attendance'], ['assessments', 'Assessments'], ['materials', 'Materials'], ['students', 'Students']];

// One course: details, team, materials and assessments for everyone in it; attendance for staff.
export async function courseDetail(ctx, courseId) {
  const { env, account, access, person, request, url } = ctx;
  const c = await env.DB.prepare('SELECT c.*, p.name AS lecturer FROM courses c LEFT JOIN people p ON p.id = c.lecturer_id WHERE c.id = ? AND c.account_id = ?').bind(courseId, account.id).first();
  if (!c) throw new HttpError(404, 'Course not found.');
  const rights = await courseRights(ctx, c);
  const isRegistered = access.student && !!(await env.DB.prepare('SELECT 1 FROM registrations WHERE course_id = ? AND person_id = ?').bind(c.id, person.id).first());
  need(access.staff || isRegistered, 'Register for this course to see its page.');
  const team = await courseTeam(env, account.id, c.id);
  const canTeam = access.manage || c.lecturer_id === person.id;
  // Late changes to a student's courses: HOD, administrator, course coordinator, or the level adviser for that level.
  const canEnrol = access.manage || access.has('course_coordinator') || access.levels.length > 0;
  if (request.method === 'POST' && ['enrol', 'unenrol'].includes(String((await request.clone().formData()).get('action')))) {
    need(canEnrol, 'Only a level adviser, the course coordinator, the HOD or an administrator can change a student’s courses.');
    const fd = await request.formData();
    const st = await env.DB.prepare('SELECT s.person_id, s.matric, s.level, p.name FROM students s JOIN people p ON p.id = s.person_id WHERE s.account_id = ? AND (s.matric = ? OR s.person_id = ?)')
      .bind(account.id, String(fd.get('matric') || '').trim().toUpperCase(), String(fd.get('person_id') || '')).first();
    if (!st) return back(ctx, `/courses/${c.id}?tab=students`, 'Error: no student with that matric number in this account.');
    if (!access.manage && !access.has('course_coordinator') && !access.levels.includes(st.level)) return back(ctx, `/courses/${c.id}?tab=students`, `Error: you advise ${access.levels.join(', ')} level; ${st.name} is at ${st.level} level.`);
    if (fd.get('action') === 'unenrol') {
      await env.DB.prepare('DELETE FROM registrations WHERE course_id = ? AND person_id = ? AND account_id = ?').bind(c.id, st.person_id, account.id).run();
      await audit(env, account.id, person.id, 'registration.remove', `${c.code} ${st.matric}`);
      return back(ctx, `/courses/${c.id}?tab=students`, `${st.name} removed from ${c.code}.`);
    }
    await env.DB.prepare('INSERT OR IGNORE INTO registrations (course_id, person_id, account_id) VALUES (?, ?, ?)').bind(c.id, st.person_id, account.id).run();
    await audit(env, account.id, person.id, 'registration.add', `${c.code} ${st.matric}`);
    const sem = c.semester_id ? await env.DB.prepare('SELECT max_units FROM semesters WHERE id = ?').bind(c.semester_id).first() : null;
    const u = sem ? (await env.DB.prepare('SELECT COALESCE(SUM(c.units), 0) AS u FROM registrations r JOIN courses c ON c.id = r.course_id WHERE r.account_id = ? AND r.person_id = ? AND c.semester_id = ?').bind(account.id, st.person_id, c.semester_id).first()).u : 0;
    return back(ctx, `/courses/${c.id}?tab=students`, `${st.name} registered for ${c.code}.${sem && u > sem.max_units ? ` Note: they now have ${u} units, above the usual ${sem.max_units}.` : ''}`);
  }
  if (request.method === 'POST') {
    need(canTeam, 'Only the HOD, an administrator or the module leader can change the teaching team.');
    const fd = await request.formData();
    const staff = await staffOf(env, account.id);
    if (access.manage && CATEGORIES[fd.get('category')]) await env.DB.prepare('UPDATE courses SET category = ? WHERE id = ? AND account_id = ?').bind(String(fd.get('category')), c.id, account.id).run();
    if (access.manage && fd.get('programmes') !== null) {
      const pt = parseProgrammeTypes(fd.get('programmes'));
      if (pt.error) return back(ctx, `/courses/${c.id}`, `Error: ${pt.error}`);
      await saveProgrammeTypes(env, account.id, c.id, pt.list);
    }
    if (access.manage && fd.get('lecturer_id') !== null) {
      const lid = String(fd.get('lecturer_id'));
      await env.DB.prepare('UPDATE courses SET lecturer_id = ? WHERE id = ? AND account_id = ?').bind(staff.some((p) => p.id === lid) ? lid : null, c.id, account.id).run();
    }
    await saveTeam(env, account.id, c.id, fd, staff);
    return back(ctx, `/courses/${c.id}`, 'Teaching team saved.');
  }
  const tabs = access.staff ? COURSE_TABS : COURSE_TABS.filter(([k]) => k === 'materials' || k === 'assessments');
  const tab = tabs.some(([k]) => k === url.searchParams.get('tab')) ? url.searchParams.get('tab') : tabs[0][0];
  const base = `/a/${account.slug}/courses/${c.id}`;
  const fx = access.staff ? wantExport(url) : null;
  const listStudents = async () => (await env.DB.prepare(`SELECT p.id, p.name, p.email, s.matric, s.level, (SELECT COUNT(*) FROM checkins k JOIN meetings m ON m.id = k.meeting_id WHERE m.course_id = ? AND k.person_id = p.id) AS attended,
      (SELECT COUNT(*) FROM spot_checks x JOIN meetings m ON m.id = x.meeting_id WHERE m.course_id = r.course_id AND x.person_id = p.id AND x.result = 'missing') AS missed
    FROM registrations r JOIN people p ON p.id = r.person_id LEFT JOIN students s ON s.person_id = p.id AND s.account_id = r.account_id
    WHERE r.course_id = ? AND +r.account_id = ? ORDER BY s.matric`).bind(c.id, c.id, account.id).all()).results;
  const listMeetings = async () => (await env.DB.prepare('SELECT m.*, (SELECT COUNT(*) FROM checkins k WHERE k.meeting_id = m.id) AS present FROM meetings m WHERE m.course_id = ? AND m.account_id = ? ORDER BY m.opens_at DESC').bind(c.id, account.id).all()).results;
  const rate = (n, total) => (total ? Math.round((n / total) * 100) : 0);
  if (fx) {
    // Class list, plus a grid of who came to which class.
    const [students, meetings] = [await listStudents(), await listMeetings()];
    const total = meetings.length;
    const { results: ks } = await env.DB.prepare('SELECT k.meeting_id, k.person_id FROM checkins k JOIN meetings m ON m.id = k.meeting_id WHERE m.course_id = ? AND m.account_id = ?').bind(c.id, account.id).all();
    const came = new Set(ks.map((k) => `${k.meeting_id}:${k.person_id}`));
    const order = meetings.slice().reverse();
    return exportResponse(fx, { filename: `${c.code}-class-list`, title: `${c.code} ${c.title}: class list and attendance`,
      subtitle: `${account.name} · ${c.level} level · ${CATEGORIES[c.category] || ''} · ${students.length} students · ${total} classes`,
      sheets: [
        { name: 'Class list', columns: ['Matric', 'Name', 'Level', 'Email', 'Classes attended', 'Classes held', 'Attendance %'], rows: students.map((x) => [x.matric || '', x.name, x.level ?? null, x.email, x.attended, total, total ? rate(x.attended, total) : null]) },
        fx === 'pdf' && order.length > 14 ? null : { name: 'Attendance grid', columns: ['Matric', 'Name', ...order.map((m) => m.opens_at.slice(5, 16).replace('T', ' '))],
          rows: students.map((x) => [x.matric || '', x.name, ...order.map((m) => (came.has(`${m.id}:${x.id}`) ? 'P' : 'A'))]) },
      ] });
  }

  const byProg = (await programmeTypes(env, account.id)).get(c.id) || [];
  const names = (list) => list.map((p) => p.name).join(', ');
  const head = html`<p class="muted"><span class="cat cat-${c.category}">${c.category}</span> ${CATEGORIES[c.category]} · ${c.level} level · ${c.units} units${byProg.length ? html` · ${byProg.map((r) => `${r.programme}: ${r.category}`).join('; ')}` : ''}</p>
    <dl class="team-line"><div><dt>Module leader</dt><dd>${c.lecturer || 'Not assigned'}</dd></div><div><dt>Lecturers</dt><dd>${names(team.lecturers) || '–'}</dd></div><div><dt>Moderators</dt><dd>${names(team.moderators) || '–'}</dd></div></dl>`;
  let teamForm = '';
  if (canTeam) {
    const staff = await staffOf(env, account.id);
    teamForm = html`<details class="addev"><summary class="btn quiet small">${access.manage ? 'Change the course type and teaching team' : 'Change the teaching team'}</summary><form class="box wide" method="post">
      ${access.manage ? html`<label>Type<select name="category">${Object.entries(CATEGORIES).map(([k, l]) => html`<option value="${k}" ${k === c.category ? 'selected' : ''}>${k} · ${l}</option>`)}</select></label>
        <label>Different type for some programmes (one per line, e.g. “B.Sc. Mathematics: E”)<textarea name="programmes" rows="3">${formatProgrammeTypes(byProg)}</textarea></label>` : ''}
      ${access.manage ? html`<label>Module leader<select name="lecturer_id"><option value="">Not assigned</option>${staff.map((l) => html`<option value="${l.id}" ${l.id === c.lecturer_id ? 'selected' : ''}>${l.name}</option>`)}</select></label>` : ''}
      <fieldset class="team"><legend>Lecturers</legend>${ticks('lecturers', staff, new Set(team.lecturers.map((p) => p.id)))}</fieldset>
      <fieldset class="team"><legend>Moderators</legend>${ticks('moderators', staff, new Set(team.moderators.map((p) => p.id)))}</fieldset><button>Save team</button></form></details>`;
  }

  let content;
  if (tab === 'materials') content = await materialsSection(ctx, c, rights);
  else if (tab === 'assessments') {
    const { results: asmts } = await env.DB.prepare(`SELECT id, kind, title, weight, due_at, published, released FROM assessments WHERE course_id = ? AND account_id = ? ${rights.view ? '' : 'AND published = 1'} ORDER BY COALESCE(due_at, '9999'), id`).bind(c.id, account.id).all();
    const KIND = { quiz: 'Quiz', ca: 'CA', assignment: 'Assignment', exam: 'Exam' };
    content = html`${asmts.length ? html`<div class="alist">${asmts.map((a) => html`<a class="card arow" href="/a/${account.slug}/assessments/${a.id}"><span class="kind k-${a.kind}">${KIND[a.kind]}</span>
    <span class="t"><b>${a.title}</b><small>${a.weight}% of the course${a.due_at ? ` · due ${fmtDate(a.due_at.slice(0, 10))}` : ''}</small></span>${rights.view ? html`<span class="tag">${a.released ? 'Released' : a.published ? 'Published' : 'Draft'}</span>` : ''}</a>`)}</div>` : html`<p class="muted">None yet.</p>`}
    ${rights.teach ? html`<p><a class="btn quiet" href="/a/${account.slug}/assessments">New assessment</a></p>` : ''}`;
  } else if (tab === 'students') {
    const students = await listStudents();
    const total = (await env.DB.prepare('SELECT COUNT(*) AS n FROM meetings WHERE course_id = ? AND account_id = ?').bind(c.id, account.id).first()).n;
    // The course's lecturers and the department's managers may change a student's phone; lecturers only while the semester runs.
    const phones = access.manage || (rights.teach && !(await env.DB.prepare('SELECT 1 FROM semesters WHERE id = ? AND account_id = ? AND results_due < ?').bind(c.semester_id ?? null, account.id, new Date().toISOString().slice(0, 10)).first()));
    content = html`<p class="muted">${students.length} student${students.length === 1 ? '' : 's'} · ${total} class${total === 1 ? '' : 'es'} so far</p>
    ${students.length ? exportBar(url, 'Download class list') : ''}
    ${canEnrol ? html`<details class="addev"><summary class="btn quiet">Add or remove a student (late registration)</summary><form class="box" method="post">
      <label>Matric number<input name="matric" required autocapitalize="characters" placeholder="CSC/2024/001"></label>
      <p class="muted small">For changes after registration closes, or above the unit limit. Every change is recorded.</p>
      <div class="row"><button name="action" value="enrol">Register for ${c.code}</button><button class="quiet" name="action" value="unenrol">Remove from ${c.code}</button></div></form></details>` : ''}
    ${students.length ? html`<table><tr><th>Matric</th><th>Name</th><th>Attended</th><th>Rate</th>${phones ? html`<th>Phone</th>` : ''}</tr>${students.map((s) => html`<tr><td>${s.matric || ''}</td><td>${s.name}${s.missed ? html` <span class="tag bad-tag">missed ${s.missed} spot check${s.missed === 1 ? '' : 's'}</span>` : ''}</td><td>${s.attended} of ${total}</td><td class="${total && rate(s.attended, total) < 75 ? 'bad' : ''}">${rate(s.attended, total)}%</td>${phones ? html`<td>${s.matric ? html`<a href="/a/${account.slug}/phones?student=${s.id}" aria-label="View the check-in phone of ${s.name}">View</a>` : ''}</td>` : ''}</tr>`)}</table>
      <p class="muted">Red: below the 75% usually needed to sit the exam.</p>` : html`<p class="muted">No students registered.</p>`}`;
  } else {
    const meetings = await listMeetings();
    const n = (await env.DB.prepare('SELECT COUNT(*) AS n FROM registrations WHERE course_id = ? AND +account_id = ?').bind(c.id, account.id).first()).n;
    content = html`${rights.teach ? html`<h2 id="take">Take attendance</h2>${takeForm(account, c, n)}` : ''}
    <h2>Classes so far (${meetings.length})</h2>${n ? exportBar(url, 'Download class list and attendance') : ''}${meetings.length ? html`<table><tr><th>Date</th><th>How</th><th>Code</th><th>Present</th><th>Register</th></tr>${meetings.map((m) => html`<tr><td>${localStamp(m.opens_at, tzOf(account))}</td><td>${modeLabel(m)}</td><td>${m.mode === 'manual' || !m.code_ok ? '–' : m.code}</td><td>${m.present} of ${n}</td>
      <td><a class="btn quiet small" href="/a/${account.slug}/meetings/${m.id}" aria-label="Open the register for ${localStamp(m.opens_at, tzOf(account))}">Open</a></td></tr>`)}</table>` : html`<p class="muted">None yet.</p>`}`;
  }
  return view(ctx, c.code, '/courses', html`<p class="crumbs"><a href="/a/${account.slug}/courses">Courses</a></p><h1>${c.code} · ${c.title}</h1>${head}${teamForm}
    <nav class="seg tabs" aria-label="Course sections">${tabs.map(([k, label]) => html`<a href="${base}?tab=${k}" class="${k === tab ? 'on' : ''}" ${k === tab ? raw('aria-current="page"') : ''}>${label}</a>`)}</nav>
    <section aria-label="${tabs.find(([k]) => k === tab)[1]}">${content}</section>`);
}

// A lecturer of the course opens a check-in window for one class.
export async function openCheckin(ctx, courseId) {
  const { env, account } = ctx;
  const c = await env.DB.prepare('SELECT * FROM courses WHERE id = ? AND account_id = ?').bind(courseId, account.id).first();
  if (!c) throw new HttpError(404, 'Course not found.');
  need((await courseRights(ctx, c)).teach, 'Only the course’s lecturers can open check-in.');
  return openQr(ctx, c, 15, await codeAllowed(env, c));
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
    // One save: course, lecturer, day or date, times, and the venue (picked, or typed in new with its seats).
    const course = await env.DB.prepare('SELECT * FROM courses WHERE id = ? AND account_id = ?').bind(Number(f.course_id), account.id).first();
    if (!course) return back(ctx, '/timetable', 'Error: choose a course.');
    let lecturer = course.lecturer_id;
    if (f.lecturer_id) {
      const ok = await env.DB.prepare("SELECT 1 FROM roles WHERE account_id = ? AND person_id = ? AND role != 'student'").bind(account.id, f.lecturer_id).first();
      if (!ok) return back(ctx, '/timetable', 'Error: that lecturer is not on the staff of this account.');
      lecturer = f.lecturer_id;
    }
    const onDate = isIsoDate(f.on_date) ? f.on_date : null;
    const day = onDate ? ((new Date(onDate + 'T00:00:00Z').getUTCDay() + 6) % 7) + 1 : Number(f.day);
    const start = parseTime(f.start), end = parseTime(f.end);
    if (!(day >= 1 && day <= 7) || start === null || end === null || end <= start) return back(ctx, '/timetable', 'Error: check the day and times.');
    const seats = Number(f.seats) > 0 ? Math.round(Number(f.seats)) : null;
    let venue;
    if (f.new_venue) {
      const name = f.new_venue.slice(0, 60);
      venue = await env.DB.prepare('SELECT * FROM venues WHERE account_id = ? AND name = ?').bind(account.id, name).first();
      if (!venue) {
        const r = await env.DB.prepare('INSERT INTO venues (account_id, name, capacity) VALUES (?, ?, ?)').bind(account.id, name, seats).run();
        venue = { id: r.meta.last_row_id, name, capacity: seats };
      }
    } else venue = await env.DB.prepare('SELECT * FROM venues WHERE id = ? AND account_id = ?').bind(Number(f.venue_id), account.id).first();
    if (!venue) return back(ctx, '/timetable', 'Error: choose a venue or type a new one.');
    const proposed = { id: 0, day, on_date: onDate, start_min: start, end_min: end, venue_id: venue.id, venue: venue.name, lecturer_id: lecturer, level: course.level, code: course.code };
    const clashes = clashesFor(proposed, await slotsFor(env, account.id, sem?.id));
    if (clashes.length && f.allow_clash !== '1') return back(ctx, '/timetable', `Error: not saved. ${clashes.map(describeClash).join(' · ')}. Tick "save anyway" to keep it.`);
    await env.DB.prepare('INSERT INTO slots (account_id, course_id, venue_id, day, start_min, end_min, lecturer_id, on_date, seats) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(account.id, course.id, venue.id, day, start, end, lecturer !== course.lecturer_id ? lecturer : null, onDate, seats).run();
    const tight = seats && venue.capacity && seats > venue.capacity ? ` Note: ${venue.name} seats ${venue.capacity}, fewer than the ${seats} needed.` : '';
    return back(ctx, '/timetable', (clashes.length ? 'Saved with a clash. It is listed at the top of the timetable.' : 'Class added to the timetable.') + tight);
  }
  const level = Number(url.searchParams.get('level')) || null;
  const all = await slotsFor(env, account.id, sem?.id);
  const shown = level ? all.filter((s) => s.level === level) : all;
  const clashes = findClashes(all);
  const { results: courseList } = access.manage ? await env.DB.prepare('SELECT c.id, c.code, c.level, p.name AS leader FROM courses c LEFT JOIN people p ON p.id = c.lecturer_id WHERE c.account_id = ? AND (? IS NULL OR c.semester_id = ?) ORDER BY c.code').bind(account.id, sem?.id ?? null, sem?.id ?? null).all() : { results: [] };
  const { results: venues } = access.manage ? await env.DB.prepare('SELECT id, name, capacity FROM venues WHERE account_id = ? ORDER BY name').bind(account.id).all() : { results: [] };
  const lecturers = access.manage ? await staffOf(env, account.id) : [];
  const byDay = [1, 2, 3, 4, 5, 6, 7].map((d) => [d, shown.filter((s) => s.day === d)]).filter(([, s]) => s.length);
  return view(ctx, 'Timetable', '/timetable', html`<h1>Timetable${sem ? html` <span class="muted" style="font-size:15px">· ${sem.name}</span>` : ''}</h1>
    ${clashes.length ? html`<div class="note err"><strong>${clashes.length} clash${clashes.length === 1 ? '' : 'es'} found:</strong> ${clashes.map((c) => html`<div>${DAYS[c.a.day]} ${fmtTime(Math.max(c.a.start_min, c.b.start_min))}: ${describeClash(c)}</div>`)}</div>` : html`<p class="good">No clashes.</p>`}
    <p>Level: <a href="?">all</a> ${[...new Set(all.map((s) => s.level))].sort((a, b) => a - b).map((l) => html` · <a href="?level=${l}" ${level === l ? 'style="font-weight:700"' : ''}>${l}</a>`)} · <a href="/a/${account.slug}/calendar?view=week">See it as a week on the calendar</a></p>
    ${byDay.length ? byDay.map(([d, s]) => html`<h2>${DAYS[d]}</h2><table><tr><th>Time</th><th>Course</th><th>Level</th><th>Venue</th><th>Seats</th><th>Lecturer</th>${access.manage ? html`<th><span class="vh">Actions</span></th>` : ''}</tr>
      ${s.map((x) => html`<tr><td>${fmtTime(x.start_min)}–${fmtTime(x.end_min)}${x.on_date ? html`<br><span class="tag">${fmtDate(x.on_date)} only</span>` : ''}</td><td>${x.code} · ${x.title}</td><td>${x.level}</td><td>${x.venue}</td>
      <td class="${x.seats && x.capacity && x.seats > x.capacity ? 'bad' : ''}">${x.seats ? `${x.seats} needed` : ''}${x.capacity ? html`<span class="muted small">${x.seats ? ' · ' : ''}${x.capacity} in room</span>` : ''}</td><td>${x.lecturer || ''}</td>
      ${access.manage ? html`<td><form class="inline" method="post"><input type="hidden" name="action" value="delete"><input type="hidden" name="slot_id" value="${x.id}"><button class="quiet">Remove</button></form></td>` : ''}</tr>`)}</table>`) : html`<p class="muted">No classes on the timetable yet.</p>`}
    ${access.manage ? html`<h2>Add a class</h2><form class="box wide" method="post"><input type="hidden" name="action" value="slot">
      <div class="row"><label>Course<select name="course_id" required>${courseList.map((c) => html`<option value="${c.id}">${c.code} (${c.level})${c.leader ? ` · ${c.leader}` : ''}</option>`)}</select></label>
      <label>Lecturer<select name="lecturer_id"><option value="">The module leader</option>${lecturers.map((l) => html`<option value="${l.id}">${l.name}</option>`)}</select></label></div>
      <div class="row"><label>Day (every week)<select name="day">${[1, 2, 3, 4, 5, 6].map((d) => html`<option value="${d}">${DAYS[d]}</option>`)}</select></label>
      <label>Or one date only<input type="date" name="on_date"></label>
      <label>Start<input type="time" name="start" value="08:00" required></label><label>End<input type="time" name="end" value="10:00" required></label></div>
      <div class="row"><label>Venue<select name="venue_id">${venues.map((v) => html`<option value="${v.id}">${v.name}${v.capacity ? ` (${v.capacity} seats)` : ''}</option>`)}</select></label>
      <label>Or a new venue<input name="new_venue" placeholder="Lecture Theatre 3" maxlength="60"></label>
      <label>Seats needed (optional)<input type="number" name="seats" min="1" max="5000"></label></div>
      <label class="check"><input type="checkbox" name="allow_clash" value="1"> Save anyway if it clashes</label><button>Add class</button></form>
      <h2>Add a venue</h2><form class="box" method="post"><input type="hidden" name="action" value="venue"><div class="row"><label>Name<input name="venue_name" placeholder="Lecture Theatre 1" required></label><label>Seats<input type="number" name="capacity" min="1"></label></div><button>Add venue</button></form>` : ''}`);
}

// ---------------------------------------------------------------- people and join requests

// Who may approve a join request for a given role.
export const canApprove = (access, role) => role === 'student' ? access.manage || access.lecturer
  : role === 'lecturer' ? access.manage : access.owner || access.has('admin');

// Administrators and Heads of Department run the account, so only an administrator adds or removes them.
const RUNS_IT = ['admin', 'hod'];

export async function people(ctx) {
  const { env, account, access, request, person } = ctx;
  need(access.manage || access.lecturer, 'Only lecturers, HODs and administrators handle join requests.');
  if (request.method === 'POST') {
    const f = await form(request);
    if (f.action === 'programme') {
      need(access.manage, 'Only the HOD or an administrator sets students’ programmes.');
      const matrics = String(f.matrics || '').toUpperCase().split(/[\s,;]+/).filter(Boolean).slice(0, 2000);
      const prog = cleanProgramme(f.programme);
      if (!matrics.length || !prog) return back(ctx, '/people', 'Error: give the matric numbers and the programme.');
      const r = await env.DB.prepare('UPDATE students SET programme = ? WHERE account_id = ? AND matric IN (SELECT value FROM json_each(?))').bind(prog, account.id, JSON.stringify(matrics)).run();
      await audit(env, account.id, person.id, 'students.programme', `${prog}: ${r.meta.changes}`);
      return back(ctx, '/people', `${r.meta.changes} of ${matrics.length} student${matrics.length === 1 ? '' : 's'} set to ${prog}.${r.meta.changes < matrics.length ? ' Some matric numbers were not found.' : ''}`);
    }
    if (f.action === 'approve' || f.action === 'reject') {
      const jr = await env.DB.prepare("SELECT * FROM join_requests WHERE id = ? AND account_id = ? AND status = 'pending'").bind(Number(f.request_id), account.id).first();
      if (!jr) return back(ctx, '/people', 'Error: that request was already handled.');
      if (!canApprove(access, jr.role)) return back(ctx, '/people', jr.role === 'lecturer' ? 'Error: the HOD or an administrator approves new lecturers.' : 'Error: only an administrator approves a new HOD or administrator.');
      if (f.action === 'reject') {
        await env.DB.prepare("UPDATE join_requests SET status = 'rejected', approved_by = ? WHERE id = ?").bind(person.id, jr.id).run();
        return back(ctx, '/people', 'Request rejected.');
      }
      if (jr.role === 'student') {
        if ((await studentCount(env, account.id)) >= account.student_cap) return back(ctx, '/people', `Error: this account has reached its limit of ${account.student_cap} students. Verify the account to remove the limit.`);
        try {
          await env.DB.prepare('INSERT INTO students (account_id, person_id, matric, level) VALUES (?, ?, ?, ?)').bind(account.id, jr.person_id, jr.matric, jr.level).run();
        } catch { return back(ctx, '/people', `Error: matric number ${jr.matric} is already used in this account.`); }
      }
      await env.DB.batch([
        env.DB.prepare('INSERT OR IGNORE INTO roles (person_id, account_id, role, scope, created_at) VALUES (?, ?, ?, ?, ?)').bind(jr.person_id, account.id, jr.role, '', nowIso()),
        consentStmt(env, account.id, jr.person_id),   // they asked to join
        env.DB.prepare('DELETE FROM invites WHERE account_id = ? AND person_id = ? AND role = ?').bind(account.id, jr.person_id, jr.role),
      ]);
      await env.DB.prepare("UPDATE join_requests SET status = 'approved', approved_by = ? WHERE id = ?").bind(person.id, jr.id).run();
      await audit(env, account.id, person.id, 'join.approve', `${jr.role} ${jr.person_id}`);
      return back(ctx, '/people', 'Approved.');
    }
    need(access.manage);
    if (f.action === 'role') {
      const role = f.role;
      if (!['admin', 'hod', 'exam_officer', 'course_coordinator', 'level_adviser', 'lecturer'].includes(role)) return back(ctx, '/people', 'Error: choose a role.');
      if (RUNS_IT.includes(role) && !canApprove(access, role)) return back(ctx, '/people', 'Error: only an administrator adds a Head of Department or an administrator.');
      const email = String(f.email || '').toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return back(ctx, '/people', 'Error: enter an email address.');
      if (role === 'level_adviser' && !parseLevel(f.level)) return back(ctx, '/people', LEVEL_ERROR);
      const scope = role === 'level_adviser' ? String(parseLevel(f.level)) : '';
      const phone = /^\+?[\d\s()-]{7,20}$/.test(f.phone || '') ? f.phone : null;
      let p = await env.DB.prepare('SELECT id FROM people WHERE email = ?').bind(email).first();
      if (!p) {
        p = { id: randomId() };
        await env.DB.prepare('INSERT INTO people (id, email, name, phone, created_at) VALUES (?, ?, ?, ?, ?)').bind(p.id, email, f.name || email, phone, nowIso()).run();
      } else if (p.id !== person.id && !(await alreadyHere(env, account.id, [p.id])).has(p.id)) {
        // Someone who already uses Erionka decides for themselves (src/consent.js).
        await env.DB.prepare('INSERT OR IGNORE INTO invites (account_id, person_id, role, scope, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(account.id, p.id, role, scope, person.id, nowIso()).run();
        await audit(env, account.id, person.id, 'role.invite', `${role} ${email}`);
        return back(ctx, '/people', `${email} already uses Erionka, so they must accept first. They will see it on My page.`);
      } else if (phone) await env.DB.prepare('UPDATE people SET phone = ? WHERE id = ? AND phone IS NULL').bind(phone, p.id).run();
      await env.DB.prepare('INSERT OR IGNORE INTO roles (person_id, account_id, role, scope, created_at) VALUES (?, ?, ?, ?, ?)').bind(p.id, account.id, role, scope, nowIso()).run();
      await audit(env, account.id, person.id, 'role.add', `${role} ${email}`);
      return back(ctx, '/people', `${ROLE_LABELS[role]} added. They sign in with Google using ${email}.`);
    }
    if (f.action === 'remove') {
      const r = await env.DB.prepare("SELECT r.id, r.person_id, r.role, p.email FROM roles r JOIN people p ON p.id = r.person_id WHERE r.id = ? AND r.account_id = ? AND r.role != 'student'").bind(Number(f.role_id), account.id).first();
      if (!r) return back(ctx, '/people', 'Error: that role was already removed.');
      if (RUNS_IT.includes(r.role)) {
        if (!canApprove(access, r.role)) return back(ctx, '/people', 'Error: only an administrator removes a Head of Department or an administrator.');
        if (r.person_id === person.id) return back(ctx, '/people', 'Error: you cannot remove your own management role.');
      }
      // The last administrator stays: checked in the same statement, so two removals at once cannot leave none.
      const gone = await env.DB.prepare("DELETE FROM roles WHERE id = ?1 AND account_id = ?2 AND (role != 'admin' OR (SELECT COUNT(*) FROM roles WHERE account_id = ?2 AND role = 'admin') > 1)").bind(r.id, account.id).run();
      if (!gone.meta.changes) return back(ctx, '/people', 'Error: this is the only administrator. Add another one first.');
      await audit(env, account.id, person.id, 'role.remove', `${r.role} ${r.email}`);
      return back(ctx, '/people', 'Role removed.');
    }
    if (f.action === 'uninvite') {
      const i = await env.DB.prepare('DELETE FROM invites WHERE id = ? AND account_id = ?').bind(Number(f.invite_id), account.id).run();
      if (i.meta.changes) await audit(env, account.id, person.id, 'role.uninvite', String(Number(f.invite_id)));
      return back(ctx, '/people', 'Invitation cancelled.');
    }
    return back(ctx, '/people');
  }
  const { results: allPending } = await env.DB.prepare("SELECT j.*, p.name, p.email FROM join_requests j JOIN people p ON p.id = j.person_id WHERE j.account_id = ? AND j.status = 'pending' ORDER BY j.created_at").bind(account.id).all();
  const pending = allPending.filter((j) => access.manage || j.role === 'student');
  const { results: staff } = access.manage ? await env.DB.prepare("SELECT r.id, r.role, r.scope, p.id AS person_id, p.name, p.email, CASE WHEN k.at IS NULL THEN NULL ELSE p.phone END AS phone, k.at AS accepted FROM roles r JOIN people p ON p.id = r.person_id LEFT JOIN consents k ON k.account_id = r.account_id AND k.person_id = p.id WHERE r.account_id = ? AND r.role != 'student' ORDER BY r.role, p.name").bind(account.id).all() : { results: [] };
  const { results: students } = await env.DB.prepare("SELECT s.matric, s.level, s.programme, p.name, p.email FROM students s JOIN people p ON p.id = s.person_id WHERE s.account_id = ? ORDER BY s.level, s.matric LIMIT 500").bind(account.id).all();
  const { results: invited } = access.manage ? await env.DB.prepare('SELECT i.id, i.role, i.scope, i.matric, p.email FROM invites i JOIN people p ON p.id = i.person_id WHERE i.account_id = ? ORDER BY i.id LIMIT 500').bind(account.id).all() : { results: [] };
  const domainMatch = (email) => account.email_domain && email.toLowerCase().endsWith('@' + account.email_domain.toLowerCase());
  const asLabel = { student: 'Student', lecturer: 'Teacher (lecturer)', hod: 'Head of Department', admin: 'Administrator' };
  return view(ctx, 'People', '/people', html`<h1>People</h1><p>Join code: <strong>${account.join_code}</strong> · people enter it at <a href="/join">/join</a> and choose student, teacher, HOD or administrator.</p>
    <h2>Waiting for approval</h2>
    <p class="muted">${access.manage ? 'Lecturers approve students; the HOD or an administrator approves lecturers; only an administrator approves a new HOD or administrator.' : 'As a lecturer you approve students who ask to join.'}</p>
    ${pending.length ? html`<table><tr><th>Name</th><th>Email</th><th>As</th><th>Matric · level</th><th><span class="vh">Actions</span></th></tr>${pending.map((j) => html`<tr><td>${j.name}</td><td>${j.email}${domainMatch(j.email) ? html` <span class="tag">domain matches</span>` : ''}</td><td>${asLabel[j.role] || j.role}</td><td>${j.matric ? `${j.matric} · ${j.level}` : ''}</td>
      <td>${canApprove(access, j.role) ? html`<form class="inline" method="post"><input type="hidden" name="request_id" value="${j.id}"><button name="action" value="approve">Approve</button> <button class="quiet" name="action" value="reject">Reject</button></form>` : html`<span class="muted">An administrator approves this</span>`}</td></tr>`)}</table>` : html`<p class="muted">No requests waiting.</p>`}
    ${access.manage ? html`<h2>Staff and roles</h2><table><tr><th>Name</th><th>Email</th><th>Phone</th><th>Role</th><th><span class="vh">Actions</span></th></tr>${staff.map((s) => html`<tr><td>${s.name}</td><td>${s.email}</td><td>${s.accepted ? s.phone || '' : html`<span class="muted small">Not accepted yet</span>`}</td><td>${ROLE_LABELS[s.role]}${s.scope ? ` (${s.scope} level)` : ''}</td>
      <td>${RUNS_IT.includes(s.role) && (!canApprove(access, s.role) || s.person_id === person.id) ? '' : html`<form class="inline" method="post"><input type="hidden" name="role_id" value="${s.id}"><button class="quiet" name="action" value="remove">Remove</button></form>`}</td></tr>`)}</table>
    ${invited.length ? html`<h2>Waiting for them to accept</h2><p class="muted">These people already use Erionka. They see your invitation on My page.</p><table><tr><th>Email</th><th>As</th><th><span class="vh">Actions</span></th></tr>${invited.map((i) => html`<tr><td>${i.email}</td><td>${ROLE_LABELS[i.role]}${i.scope ? ` (${i.scope} level)` : ''}${i.matric ? ` · ${i.matric}` : ''}</td><td><form class="inline" method="post"><input type="hidden" name="invite_id" value="${i.id}"><button class="quiet" name="action" value="uninvite">Cancel</button></form></td></tr>`)}</table>` : ''}
    <h2>Add staff</h2><form class="box" method="post"><input type="hidden" name="action" value="role">
      <div class="row"><label>Email (their Google account)<input type="email" name="email" required></label><label>Name<input name="name"></label><label>Phone (optional)<input type="tel" name="phone" placeholder="+234 803 123 4567"></label></div>
      <div class="row"><label>Role<select name="role"><option value="lecturer">Lecturer</option><option value="level_adviser">Level adviser</option><option value="exam_officer">Exam officer</option><option value="course_coordinator">Course coordinator</option>${canApprove(access, 'admin') ? html`<option value="hod">Head of Department</option><option value="admin">Account administrator</option>` : ''}</select></label>
      <label>Level (advisers only)${levelInput('level', '', { required: false })}</label></div><button>Add</button></form>` : ''}
    <h2>Students (${students.length})</h2>${access.manage ? html`<p class="muted small">To add many at once, <a href="/a/${account.slug}/import">import from Excel or CSV</a>.</p>` : ''}${students.length ? html`<table><tr><th>Matric</th><th>Name</th><th>Level</th><th>Programme</th><th>Email</th></tr>${students.map((s) => html`<tr><td>${s.matric}</td><td>${s.name}</td><td>${s.level}</td><td class="small">${s.programme || html`<span class="muted">not set</span>`}</td><td class="muted">${s.email}</td></tr>`)}</table>` : html`<p class="muted">No students yet. Share the join code.</p>`}
    ${access.manage && students.length ? html`<h2>Set students’ programme</h2><form class="box" method="post"><input type="hidden" name="action" value="programme">
      <label>Programme<input name="programme" required maxlength="80" list="programme-hints" placeholder="B.Sc. Computer Science"></label>
      <datalist id="programme-hints">${[...new Set(students.map((s) => s.programme).filter(Boolean))].map((p) => html`<option value="${p}">`)}</datalist>
      <label>Matric numbers (separated by spaces, commas or new lines)<textarea name="matrics" rows="3" required></textarea></label>
      <p class="muted small">The programme decides which courses are compulsory, elective or optional for each student.</p><button>Set programme</button></form>` : ''}`);
}
