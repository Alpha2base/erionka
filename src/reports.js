// Reports: a student's results and attendance; course and department analytics for lecturers, HODs and administrators.
// Also the student attendance page and the staff directory.

import { html, form, redirect, fmtDate, HttpError } from './util.js';
import { page } from './layout.js';
import { myCourseIds, currentSemester, grade, GRADES } from './data.js';
import { KINDS } from './teaching.js';

const need = (ok, msg = 'You do not have access to this page.') => { if (!ok) throw new HttpError(403, msg); };
const view = (ctx, title, active, body) => page({ title, person: ctx.person, account: ctx.account, access: ctx.access, active, body, flash: ctx.url.searchParams.get('msg') || '' });
const fmt = (n, d = 1) => (n === null || n === undefined || Number.isNaN(n) ? '–' : Number.isInteger(n) ? String(n) : n.toFixed(d));
const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
const AT_RISK_ATTENDANCE = 75; // percent usually needed to sit the exam
const PASS = 40;

// Course totals per student: sum of (score / max) x weight over the assessments given, scaled to 100.
// onlyReleased: what a student may see.
async function courseTotals(env, accountId, { courseIds = null, personId = null, onlyReleased = false } = {}) {
  const { results } = await env.DB.prepare(`SELECT a.course_id, s.person_id, a.id AS aid, a.kind, a.weight, a.max_score, s.score
    FROM assessments a JOIN submissions s ON s.assessment_id = a.id
    WHERE a.account_id = ? AND s.score IS NOT NULL AND (? = 0 OR a.released = 1) AND (? IS NULL OR s.person_id = ?)`)
    .bind(accountId, onlyReleased ? 1 : 0, personId, personId).all();
  const { results: weights } = await env.DB.prepare(`SELECT course_id, SUM(weight) AS w, COUNT(*) AS n, SUM(released) AS rel FROM assessments WHERE account_id = ? AND (? = 0 OR released = 1) GROUP BY course_id`)
    .bind(accountId, onlyReleased ? 1 : 0).all();
  const wOf = new Map(weights.map((r) => [r.course_id, r]));
  const out = new Map(); // course -> person -> { got, possible }
  for (const r of results) {
    if (courseIds && !courseIds.has(r.course_id)) continue;
    if (!out.has(r.course_id)) out.set(r.course_id, new Map());
    const m = out.get(r.course_id);
    if (!m.has(r.person_id)) m.set(r.person_id, { got: 0, possible: 0 });
    const t = m.get(r.person_id);
    t.got += (r.score / r.max_score) * r.weight; t.possible += r.weight;
  }
  // Totals are "so far": out of the weight of assessments marked for anyone in the course, so an exam that
  // has not been sat yet does not count as zero. A student who missed a marked assessment still scores 0 on it.
  const { results: marked } = await env.DB.prepare(`SELECT course_id, SUM(weight) AS w FROM assessments a WHERE account_id = ? AND (? = 0 OR released = 1)
    AND EXISTS (SELECT 1 FROM submissions s WHERE s.assessment_id = a.id AND s.score IS NOT NULL) GROUP BY course_id`).bind(accountId, onlyReleased ? 1 : 0).all();
  const markedWeight = new Map(marked.map((r) => [r.course_id, r.w]));
  for (const [cid, m] of out) for (const t of m.values()) { const w = markedWeight.get(cid) || t.possible; t.total = w ? (t.got / w) * 100 : null; t.weights = w; }
  return { totals: out, weights: wOf };
}

// Attendance per course and student: classes held and classes attended.
async function attendance(env, accountId, personId = null) {
  const { results: held } = await env.DB.prepare('SELECT course_id, COUNT(*) AS n FROM meetings WHERE account_id = ? GROUP BY course_id').bind(accountId).all();
  const { results: came } = await env.DB.prepare(`SELECT m.course_id, k.person_id, COUNT(*) AS n FROM checkins k JOIN meetings m ON m.id = k.meeting_id
    WHERE k.account_id = ? AND (? IS NULL OR k.person_id = ?) GROUP BY m.course_id, k.person_id`).bind(accountId, personId, personId).all();
  const heldBy = new Map(held.map((r) => [r.course_id, r.n]));
  const cameBy = new Map(came.map((r) => [`${r.course_id}|${r.person_id}`, r.n]));
  return { held: (c) => heldBy.get(c) || 0, came: (c, p) => cameBy.get(`${c}|${p}`) || 0 };
}

// A bar chart in plain HTML and CSS (no chart library to download).
function bars(rows, { max = null, suffix = '', label = 'Value' } = {}) {
  const top = max ?? Math.max(1, ...rows.map((r) => r.value || 0));
  return html`<div class="bars" role="table" aria-label="${label}">${rows.map((r) => html`<div class="bar-row" role="row"><span class="bl" role="rowheader">${r.label}</span>
    <span class="bt" role="cell"><i style="--w:${Math.max(0, Math.min(100, ((r.value || 0) / top) * 100))}%;--c:${r.color || 'var(--accent)'}"></i></span><span class="bv" role="cell">${r.value === null ? '–' : `${fmt(r.value)}${suffix}`}</span></div>`)}</div>`;
}
const GRADE_COLORS = { A: '#10b981', B: '#22c55e', C: '#84cc16', D: '#f59e0b', E: '#f97316', F: '#ef4444' };
function distribution(totals) {
  const counts = Object.fromEntries(GRADES.map(([, l]) => [l, 0]));
  for (const t of totals) if (t !== null) counts[grade(t).letter]++;
  return bars(GRADES.map(([min, l]) => ({ label: `${l} (${min}+)`, value: counts[l], color: GRADE_COLORS[l] })), { label: 'Grade distribution' });
}
const stats = (xs) => {
  const v = xs.filter((x) => x !== null && x !== undefined).sort((a, b) => a - b);
  if (!v.length) return { n: 0, mean: null, median: null, min: null, max: null, pass: null };
  const mean = v.reduce((s, x) => s + x, 0) / v.length;
  return { n: v.length, mean, median: v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2, min: v[0], max: v[v.length - 1], pass: pct(v.filter((x) => x >= PASS).length, v.length) };
};

export async function reports(ctx) {
  const { env, account, access, person, url } = ctx;
  need(access.member);
  const sem = await currentSemester(env, account.id);
  const parts = [];

  if (access.student) {
    const { results: mine } = await env.DB.prepare(`SELECT c.id, c.code, c.title, c.units FROM registrations r JOIN courses c ON c.id = r.course_id WHERE r.account_id = ? AND r.person_id = ? ORDER BY c.code`).bind(account.id, person.id).all();
    const { totals } = await courseTotals(env, account.id, { personId: person.id, onlyReleased: true });
    const att = await attendance(env, account.id, person.id);
    const { results: items } = await env.DB.prepare(`SELECT a.id, a.course_id, a.kind, a.title, a.max_score, a.weight, s.score, s.feedback FROM assessments a
      JOIN registrations r ON r.course_id = a.course_id AND r.person_id = ? LEFT JOIN submissions s ON s.assessment_id = a.id AND s.person_id = ?
      WHERE a.account_id = ? AND a.released = 1 ORDER BY a.course_id, a.id`).bind(person.id, person.id, account.id).all();
    let units = 0, points = 0;
    const rows = mine.map((c) => {
      const t = totals.get(c.id)?.get(person.id);
      const g = t ? grade(t.total) : grade(null);
      if (g.point !== null) { units += c.units; points += g.point * c.units; }
      return { c, t, g, held: att.held(c.id), came: att.came(c.id, person.id) };
    });
    const gpa = units ? points / units : null;
    const attAll = rows.reduce((s, r) => [s[0] + r.came, s[1] + r.held], [0, 0]);
    parts.push(html`<h2>My progress${sem ? html` <span class="muted" style="font-size:14px">· ${sem.session_label} ${sem.name}</span>` : ''}</h2>
      <div class="cards"><div class="card"><div class="k">GPA (released results)</div><div class="v">${gpa === null ? '–' : gpa.toFixed(2)}</div><div class="k">out of 5.00</div></div>
        <div class="card"><div class="k">Attendance</div><div class="v ${attAll[1] && pct(...attAll) < AT_RISK_ATTENDANCE ? 'bad' : ''}">${attAll[1] ? `${pct(...attAll)}%` : '–'}</div><div class="k">${attAll[0]} of ${attAll[1]} classes</div></div>
        <div class="card"><div class="k">Courses</div><div class="v">${mine.length}</div><div class="k">${units} units graded</div></div></div>
      ${rows.length ? html`<table><tr><th>Course</th><th>Units</th><th>Total so far</th><th>Grade</th><th>Attendance</th></tr>${rows.map((r) => html`<tr><td>${r.c.code} · ${r.c.title}</td><td>${r.c.units}</td>
        <td>${r.t ? html`<span class="meter" style="--v:${Math.round(r.t.total)}%"></span> ${fmt(r.t.total)}%` : html`<span class="muted">No results yet</span>`}</td><td><b class="grade g-${r.g.letter}">${r.g.letter}</b></td>
        <td class="${r.held && pct(r.came, r.held) < AT_RISK_ATTENDANCE ? 'bad' : ''}">${r.held ? `${pct(r.came, r.held)}% (${r.came}/${r.held})` : '–'}</td></tr>`)}</table>` : html`<p class="muted">Register for courses to see your progress.</p>`}
      ${items.length ? html`<h2>Released marks</h2><table><tr><th>Course</th><th>Assessment</th><th>Mark</th><th>Weight</th><th>Feedback</th></tr>${items.map((i) => html`<tr><td>${mine.find((c) => c.id === i.course_id)?.code || ''}</td>
        <td><a href="/a/${account.slug}/assessments/${i.id}">${i.title}</a> <span class="muted small">${KINDS[i.kind]}</span></td><td>${i.score === null ? html`<span class="muted">not marked</span>` : `${fmt(i.score)} / ${fmt(i.max_score)}`}</td><td>${fmt(i.weight)}%</td><td class="small">${i.feedback || ''}</td></tr>`)}</table>` : ''}
      <p class="muted small">Totals use released results only, so they can change until all results are out. Grades: A 70+, B 60+, C 50+, D 45+, E 40+, F below 40.</p>`);
  }

  if (access.staff) {
    const ids = await myCourseIds(env, account.id, person.id);
    const all = access.manage || access.owner || access.overseer || access.has('exam_officer');
    const { results: list } = await env.DB.prepare(`SELECT c.id, c.code, c.title, c.level, c.units, p.name AS leader, (SELECT COUNT(*) FROM registrations r WHERE r.course_id = c.id) AS students
      FROM courses c LEFT JOIN people p ON p.id = c.lecturer_id WHERE c.account_id = ? AND (? IS NULL OR c.semester_id = ?) ORDER BY c.level, c.code`).bind(account.id, sem?.id ?? null, sem?.id ?? null).all();
    const courses = list.filter((c) => all || ids.teach.has(c.id) || ids.moderate.has(c.id));
    const pick = Number(url.searchParams.get('course')) || null;
    const shown = pick ? courses.filter((c) => c.id === pick) : courses;
    const { totals } = await courseTotals(env, account.id, { courseIds: new Set(shown.map((c) => c.id)) });
    const att = await attendance(env, account.id);
    const { results: regs } = await env.DB.prepare(`SELECT r.course_id, r.person_id, p.name, st.matric FROM registrations r JOIN people p ON p.id = r.person_id
      LEFT JOIN students st ON st.person_id = r.person_id AND st.account_id = r.account_id WHERE r.account_id = ?`).bind(account.id).all();
    const rows = shown.map((c) => {
      const studs = regs.filter((r) => r.course_id === c.id);
      const ts = studs.map((s) => totals.get(c.id)?.get(s.person_id)?.total ?? null);
      const rates = studs.map((s) => (att.held(c.id) ? pct(att.came(c.id, s.person_id), att.held(c.id)) : null));
      const risk = studs.map((s, i) => ({ ...s, rate: rates[i], total: ts[i] }))
        .filter((s) => (s.rate !== null && s.rate < AT_RISK_ATTENDANCE) || (s.total !== null && s.total < PASS));
      const rs = rates.filter((x) => x !== null);
      return { c, studs, ts, s: stats(ts), att: rs.length ? Math.round(rs.reduce((a, b) => a + b, 0) / rs.length) : null, risk };
    });
    const everyTotal = rows.flatMap((r) => r.ts);
    const overall = stats(everyTotal);
    const atRisk = new Map();
    rows.forEach((r) => r.risk.forEach((s) => atRisk.set(s.person_id, { ...s, courses: [...(atRisk.get(s.person_id)?.courses || []), r.c.code] })));
    // Per-assessment analytics for the course(s) shown.
    const { results: perA } = await env.DB.prepare(`SELECT a.id, a.course_id, a.title, a.kind, a.max_score, a.released, COUNT(s.score) AS marked,
        AVG(s.score * 100.0 / a.max_score) AS mean, MIN(s.score * 100.0 / a.max_score) AS lo, MAX(s.score * 100.0 / a.max_score) AS hi,
        SUM(CASE WHEN s.score * 100.0 / a.max_score >= ? THEN 1 ELSE 0 END) AS passed
      FROM assessments a LEFT JOIN submissions s ON s.assessment_id = a.id AND s.score IS NOT NULL WHERE a.account_id = ? GROUP BY a.id ORDER BY a.course_id, a.id`).bind(PASS, account.id).all();
    const showA = perA.filter((a) => shown.some((c) => c.id === a.course_id));
    const scope = all ? (account.kind === 'department' ? 'Department' : account.kind === 'faculty' ? 'Faculty' : 'University') : 'My courses';
    parts.push(html`<h2>${pick ? shown[0]?.code || 'Course' : scope} analytics</h2>
      <form class="filter" method="get"><label>Course <select name="course" data-autosubmit><option value="">All ${all ? 'courses' : 'my courses'}</option>${courses.map((c) => html`<option value="${c.id}" ${c.id === pick ? 'selected' : ''}>${c.code} · ${c.title}</option>`)}</select></label> <noscript><button class="quiet">Show</button></noscript></form>
      <div class="cards"><div class="card"><div class="k">Course results</div><div class="v">${overall.n}</div></div>
        <div class="card"><div class="k">Average total</div><div class="v">${overall.mean === null ? '–' : `${fmt(overall.mean)}%`}</div></div>
        <div class="card"><div class="k">Pass rate (${PASS}%+)</div><div class="v">${overall.pass === null ? '–' : `${overall.pass}%`}</div></div>
        <div class="card"><div class="k">Students at risk</div><div class="v ${atRisk.size ? 'bad' : ''}">${atRisk.size}</div></div></div>
      <div class="grid2"><div class="card"><h3>Grade distribution</h3>${distribution(everyTotal)}</div>
        <div class="card"><h3>Average attendance by course</h3>${bars(rows.map((r) => ({ label: r.c.code, value: r.att, color: r.att !== null && r.att < AT_RISK_ATTENDANCE ? '#ef4444' : 'var(--accent)' })), { max: 100, suffix: '%', label: 'Attendance' })}</div></div>
      <h3>By course</h3><table><tr><th>Course</th><th>Leader</th><th>Students</th><th>Marked</th><th>Average</th><th>Median</th><th>Range</th><th>Pass rate</th><th>Attendance</th><th>At risk</th></tr>
      ${rows.map((r) => html`<tr><td><a href="?course=${r.c.id}">${r.c.code}</a></td><td>${r.c.leader || ''}</td><td>${r.c.students}</td><td>${r.s.n}</td><td>${r.s.mean === null ? '–' : `${fmt(r.s.mean)}%`}</td><td>${fmt(r.s.median)}</td>
        <td>${r.s.n ? `${fmt(r.s.min)}–${fmt(r.s.max)}` : '–'}</td><td>${r.s.pass === null ? '–' : `${r.s.pass}%`}</td><td class="${r.att !== null && r.att < AT_RISK_ATTENDANCE ? 'bad' : ''}">${r.att === null ? '–' : `${r.att}%`}</td><td class="${r.risk.length ? 'bad' : ''}">${r.risk.length}</td></tr>`)}</table>
      ${showA.length ? html`<h3>By assessment</h3><table><tr><th>Course</th><th>Assessment</th><th>Marked</th><th>Average</th><th>Lowest</th><th>Highest</th><th>Passed</th><th>Released</th></tr>
        ${showA.map((a) => html`<tr><td>${shown.find((c) => c.id === a.course_id)?.code}</td><td><a href="/a/${account.slug}/assessments/${a.id}/marks">${a.title}</a> <span class="muted small">${KINDS[a.kind]}</span></td><td>${a.marked}</td>
        <td>${a.marked ? html`<span class="meter" style="--v:${Math.round(a.mean)}%"></span> ${fmt(a.mean)}%` : '–'}</td><td>${a.marked ? `${fmt(a.lo)}%` : '–'}</td><td>${a.marked ? `${fmt(a.hi)}%` : '–'}</td><td>${a.marked ? `${pct(a.passed, a.marked)}%` : '–'}</td><td>${a.released ? 'Yes' : html`<span class="muted">No</span>`}</td></tr>`)}</table>` : ''}
      <h3>Students at risk</h3>${atRisk.size ? html`<table><tr><th>Matric</th><th>Name</th><th>Courses</th><th>Why</th></tr>${[...atRisk.values()].slice(0, 200).map((s) => html`<tr><td>${s.matric || ''}</td><td>${s.name}</td><td>${s.courses.join(', ')}</td>
        <td class="small">${[s.rate !== null && s.rate < AT_RISK_ATTENDANCE ? `attendance ${s.rate}%` : '', s.total !== null && s.total < PASS ? `total ${fmt(s.total)}%` : ''].filter(Boolean).join(' · ')}</td></tr>`)}</table>` : html`<p class="muted">Nobody is below ${AT_RISK_ATTENDANCE}% attendance or ${PASS}% total.</p>`}
      <p class="muted small">At risk: attendance below ${AT_RISK_ATTENDANCE}% or a course total below ${PASS}%. Totals are so far: out of the assessments marked to date, and include unreleased marks.</p>`);
  }
  return view(ctx, 'Reports', '/reports', html`<h1>Reports</h1>${parts}`);
}

// ---------------------------------------------------------------- student attendance

export async function attendancePage(ctx) {
  const { env, account, access, person } = ctx;
  need(access.student, 'This page is for students. Staff see attendance on each course page.');
  const { results: courses } = await env.DB.prepare('SELECT c.id, c.code, c.title FROM registrations r JOIN courses c ON c.id = r.course_id WHERE r.account_id = ? AND r.person_id = ? ORDER BY c.code').bind(account.id, person.id).all();
  const { results: sessions } = await env.DB.prepare(`SELECT m.id, m.course_id, m.opens_at, m.closes_at, k.at, k.offline FROM meetings m
    JOIN registrations r ON r.course_id = m.course_id AND r.person_id = ? LEFT JOIN checkins k ON k.meeting_id = m.id AND k.person_id = ?
    WHERE m.account_id = ? ORDER BY m.opens_at DESC LIMIT 300`).bind(person.id, person.id, account.id).all();
  const now = new Date().toISOString();
  const openNow = sessions.filter((s) => s.opens_at <= now && s.closes_at > now && !s.at);
  const per = courses.map((c) => { const ss = sessions.filter((s) => s.course_id === c.id && (s.closes_at <= now || s.at)); const came = ss.filter((s) => s.at).length; return { c, held: ss.length, came, rate: pct(came, ss.length) }; });
  const total = per.reduce((s, r) => [s[0] + r.came, s[1] + r.held], [0, 0]);
  const rate = pct(...total);
  return view(ctx, 'Attendance', '/attendance', html`<h1>Attendance</h1>
    <div class="att-hero card"><div class="ring" style="--v:${rate ?? 0}"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="bg" cx="60" cy="60" r="52"/><circle class="fg ${rate !== null && rate < AT_RISK_ATTENDANCE ? 'low' : ''}" cx="60" cy="60" r="52" pathLength="100"/></svg>
      <div class="ring-v"><b>${rate === null ? '–' : `${rate}%`}</b><small>${total[0]} of ${total[1]} classes</small></div></div>
      <div><h2 style="margin-top:0">Check in to a class</h2><p class="muted">Scan the moving code on the lecture screen with your phone camera. No camera or no data? Type the code instead: your phone keeps it and sends it when you are back online.</p>
      ${openNow.length ? html`<div class="note ok"><b>Open now:</b> ${openNow.map((s) => courses.find((c) => c.id === s.course_id)?.code).join(', ')}</div>` : ''}
      <p><a class="btn" href="/checkin">Type a code</a></p></div></div>
    ${rate !== null && rate < AT_RISK_ATTENDANCE ? html`<div class="note err">Your attendance is below ${AT_RISK_ATTENDANCE}%, the level usually needed to sit the exam.</div>` : ''}
    <h2>By course</h2>${per.length ? html`<table><tr><th>Course</th><th>Attended</th><th>Rate</th></tr>${per.map((r) => html`<tr><td>${r.c.code} · ${r.c.title}</td><td>${r.came} of ${r.held}</td>
      <td class="${r.rate !== null && r.rate < AT_RISK_ATTENDANCE ? 'bad' : ''}">${r.rate === null ? '–' : html`<span class="meter" style="--v:${r.rate}%"></span> ${r.rate}%`}</td></tr>`)}</table>` : html`<p class="muted">You are not registered for any course.</p>`}
    <h2>Recent classes</h2>${sessions.length ? html`<table><tr><th>Date</th><th>Course</th><th>You</th></tr>${sessions.slice(0, 30).map((s) => html`<tr><td>${fmtDate(s.opens_at.slice(0, 10))} ${s.opens_at.slice(11, 16)}</td><td>${courses.find((c) => c.id === s.course_id)?.code}</td>
      <td>${s.at ? html`<span class="good">Present</span>${s.offline ? html` <span class="tag">sent later</span>` : ''}` : s.closes_at > now ? html`<span class="tag warn-tag">Open now</span>` : html`<span class="bad">Absent</span>`}</td></tr>`)}</table>` : html`<p class="muted">No classes yet.</p>`}`);
}

// ---------------------------------------------------------------- staff directory

export async function directory(ctx) {
  const { env, account, access } = ctx;
  need(access.member);
  // Staff see names, roles, phone numbers and emails; students see names and roles only.
  const full = access.staff;
  const { results } = await env.DB.prepare(`SELECT p.id, p.name, p.email, p.phone, GROUP_CONCAT(r.role, ',') AS roles FROM roles r JOIN people p ON p.id = r.person_id
    WHERE r.account_id = ? AND r.role != 'student' GROUP BY p.id ORDER BY p.name`).bind(account.id).all();
  const { results: teach } = await env.DB.prepare(`SELECT c.lecturer_id AS pid, c.code FROM courses c WHERE c.account_id = ? AND c.lecturer_id IS NOT NULL
    UNION SELECT cs.person_id, c.code FROM course_staff cs JOIN courses c ON c.id = cs.course_id WHERE cs.account_id = ?`).bind(account.id, account.id).all();
  const LABEL = { admin: 'Administrator', hod: 'HOD', exam_officer: 'Exam officer', level_adviser: 'Level adviser', lecturer: 'Lecturer', dean: 'Dean' };
  const initials = (n) => n.replace(/\(.*?\)/g, '').split(/\s+/).filter((w) => /^[A-Z]/.test(w) && !/^(Dr|Prof|Mr|Mrs|Ms)$/.test(w)).slice(0, 2).map((w) => w[0]).join('');
  return view(ctx, 'Staff', '/staff', html`<h1>Staff</h1>${full ? '' : html`<p class="muted">Contact details are visible to staff only.</p>`}
    <div class="people">${results.map((p) => html`<div class="card person" data-tilt><span class="av">${initials(p.name) || '?'}</span><div><b>${p.name}</b>
      <div class="muted small">${[...new Set(p.roles.split(','))].map((r) => LABEL[r]).join(' · ')}</div>
      ${teach.some((t) => t.pid === p.id) ? html`<div class="small">${[...new Set(teach.filter((t) => t.pid === p.id).map((t) => t.code))].join(', ')}</div>` : ''}
      ${full ? html`<div class="contact small"><a href="mailto:${p.email}">${p.email}</a>${p.phone ? html` · <a href="tel:${p.phone.replace(/[^\d+]/g, '')}">${p.phone}</a>` : html` · <span class="muted">no phone given</span>`}</div>` : ''}</div></div>`)}</div>
    ${full ? html`<p class="muted small">Add or change your own phone number on <a href="/me">My page</a>.</p>` : ''}`);
}

// Phone number on My page (people add their own).
export async function savePhone(ctx) {
  const { env, person, request } = ctx;
  if (!person) return redirect('/login?next=/me');
  const f = await form(request);
  const phone = String(f.phone || '').trim();
  if (phone && !/^\+?[\d\s()-]{7,20}$/.test(phone)) return redirect('/me?msg=' + encodeURIComponent('Error: enter a phone number such as +234 803 123 4567.'));
  await env.DB.prepare('UPDATE people SET phone = ? WHERE id = ?').bind(phone || null, person.id).run();
  return redirect('/me?msg=' + encodeURIComponent(phone ? 'Phone number saved. Staff in your accounts can see it.' : 'Phone number removed.'));
}
