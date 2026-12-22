// Reports: a student's results and attendance; course and department analytics for lecturers, HODs and administrators.
// Also the student attendance page and the staff directory.

import { html, form, redirect, fmtDate, HttpError, tzOf, tzLabel, local, fmtWhen } from './util.js';
import { page } from './layout.js';
import { myCourseIds, currentSemester, grade, GRADES } from './data.js';
import { KINDS } from './teaching.js';
import { wantExport, exportBar, exportResponse } from './export.js';

const r1 = (n) => (n === null || n === undefined || Number.isNaN(n) ? null : Math.round(n * 10) / 10);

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
    const fx = wantExport(url);
    if (fx && (!access.staff || url.searchParams.get('mine') === '1')) {
      const me = await env.DB.prepare('SELECT matric, level FROM students WHERE account_id = ? AND person_id = ?').bind(account.id, person.id).first();
      return exportResponse(fx, { filename: `${account.slug}-my-progress`, title: `${person.name}: progress report`,
        subtitle: `${account.name}${me ? ` · ${me.matric} · ${me.level} level` : ''}${sem ? ` · ${sem.session_label} ${sem.name}` : ''} · GPA ${gpa === null ? '-' : gpa.toFixed(2)} · attendance ${attAll[1] ? `${pct(...attAll)}%` : '-'}`,
        sheets: [
          { name: 'Courses', columns: ['Code', 'Title', 'Units', 'Total so far %', 'Grade', 'Classes attended', 'Classes held', 'Attendance %'],
            rows: rows.map((r) => [r.c.code, r.c.title, r.c.units, r1(r.t?.total ?? null), r.t ? r.g.letter : '', r.came, r.held, pct(r.came, r.held)]) },
          { name: 'Released marks', columns: ['Course', 'Assessment', 'Kind', 'Mark', 'Out of', 'Weight %', 'Feedback'],
            rows: items.map((i) => [mine.find((c) => c.id === i.course_id)?.code || '', i.title, KINDS[i.kind], i.score, i.max_score, i.weight, i.feedback || '']) },
        ] });
    }
    parts.push(html`<h2>My progress${sem ? html` <span class="muted" style="font-size:14px">· ${sem.session_label} ${sem.name}</span>` : ''}</h2>
      <div class="cards"><div class="card"><div class="k">GPA (released results)</div><div class="v">${gpa === null ? '–' : gpa.toFixed(2)}</div><div class="k">out of 5.00</div></div>
        <div class="card"><div class="k">Attendance</div><div class="v ${attAll[1] && pct(...attAll) < AT_RISK_ATTENDANCE ? 'bad' : ''}">${attAll[1] ? `${pct(...attAll)}%` : '–'}</div><div class="k">${attAll[0]} of ${attAll[1]} classes</div></div>
        <div class="card"><div class="k">Courses</div><div class="v">${mine.length}</div><div class="k">${units} units graded</div></div>
        <a class="card tile-link" href="/a/${account.slug}/transcript"><div class="k">Transcript</div><div class="v">CGPA →</div><div class="k">every semester</div></a></div>
      ${rows.length ? html`<table><tr><th>Course</th><th>Units</th><th>Total so far</th><th>Grade</th><th>Attendance</th></tr>${rows.map((r) => html`<tr><td>${r.c.code} · ${r.c.title}</td><td>${r.c.units}</td>
        <td>${r.t ? html`<span class="meter" style="--v:${Math.round(r.t.total)}%"></span> ${fmt(r.t.total)}%` : html`<span class="muted">No results yet</span>`}</td><td><b class="grade g-${r.g.letter}">${r.g.letter}</b></td>
        <td class="${r.held && pct(r.came, r.held) < AT_RISK_ATTENDANCE ? 'bad' : ''}">${r.held ? `${pct(r.came, r.held)}% (${r.came}/${r.held})` : '–'}</td></tr>`)}</table>` : html`<p class="muted">Register for courses to see your progress.</p>`}
      ${items.length ? html`<h2>Released marks</h2><table><tr><th>Course</th><th>Assessment</th><th>Mark</th><th>Weight</th><th>Feedback</th></tr>${items.map((i) => html`<tr><td>${mine.find((c) => c.id === i.course_id)?.code || ''}</td>
        <td><a href="/a/${account.slug}/assessments/${i.id}">${i.title}</a> <span class="muted small">${KINDS[i.kind]}</span></td><td>${i.score === null ? html`<span class="muted">not marked</span>` : `${fmt(i.score)} / ${fmt(i.max_score)}`}</td><td>${fmt(i.weight)}%</td><td class="small">${i.feedback || ''}</td></tr>`)}</table>` : ''}
      ${exportBar(new URL(access.staff ? '?mine=1' : '?', url), 'Download my report')}
      <p class="muted small">Totals use released results only, so they can change until all results are out. Grades: A 70+, B 60+, C 50+, D 45+, E 40+, F below 40.</p>`);
  }

  if (access.staff) {
    const res = await staffAnalytics(ctx, sem, parts);
    if (res) return res;
  }
  return view(ctx, 'Reports', '/reports', html`<h1>Reports</h1>${parts}`);
}

// ---------------------------------------------------------------- staff analytics

const TABS = [['', 'Overview'], ['students', 'Students'], ['attendance', 'Attendance'], ['assessments', 'Assessments']];
const avg = (xs) => { const v = xs.filter((x) => x !== null && x !== undefined); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };

// Attendance (x) against course total (y), one dot per student and course, with the 75% and 40% lines.
function scatter(points) {
  const W = 320, H = 220, P = 30;
  const X = (v) => P + (v / 100) * (W - P - 8), Y = (v) => H - P - (Math.min(v, 100) / 100) * (H - P - 8);
  return html`<svg class="scatter" viewBox="0 0 ${W} ${H}" role="img" aria-label="Attendance against course total">
    ${[0, 25, 50, 75, 100].map((v) => html`<line class="grid" x1="${X(0)}" x2="${X(100)}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${P - 4}" y="${Y(v) + 3}" text-anchor="end">${v}</text><text x="${X(v)}" y="${H - P + 14}" text-anchor="middle">${v}</text>`)}
    <line class="cut" x1="${X(AT_RISK_ATTENDANCE)}" x2="${X(AT_RISK_ATTENDANCE)}" y1="${Y(0)}" y2="${Y(100)}"/><line class="cut" x1="${X(0)}" x2="${X(100)}" y1="${Y(PASS)}" y2="${Y(PASS)}"/>
    ${points.map((p) => html`<circle class="${p.att < AT_RISK_ATTENDANCE || p.total < PASS ? 'risk' : ''}" cx="${X(p.att).toFixed(1)}" cy="${Y(p.total).toFixed(1)}" r="4"><title>${p.name} · ${p.code}: attendance ${p.att}%, total ${fmt(p.total)}%</title></circle>`)}
    <text x="${W / 2}" y="${H - 2}" text-anchor="middle" class="ax">Attendance %</text><text x="10" y="${H / 2}" text-anchor="middle" class="ax" transform="rotate(-90 10 ${H / 2})">Total %</text></svg>`;
}

async function staffAnalytics(ctx, sem, parts) {
  const { env, account, access, person, url } = ctx;
  const P = url.searchParams;
  const ids = await myCourseIds(env, account.id, person.id);
  const all = access.oversight;
  const { results: list } = await env.DB.prepare(`SELECT c.id, c.code, c.title, c.level, c.units, c.category, p.name AS leader, (SELECT COUNT(*) FROM registrations r WHERE r.course_id = c.id) AS students
    FROM courses c LEFT JOIN people p ON p.id = c.lecturer_id WHERE c.account_id = ? AND (? IS NULL OR c.semester_id = ?) ORDER BY c.level, c.code`).bind(account.id, sem?.id ?? null, sem?.id ?? null).all();
  const courses = list.filter((c) => all || ids.teach.has(c.id) || ids.moderate.has(c.id));

  // Filters, kept across tabs.
  const tab = TABS.some(([k]) => k === P.get('tab')) ? P.get('tab') : '';
  const pick = Number(P.get('course')) || null;
  const lvl = Number(P.get('level')) || null;
  const cat = ['C', 'E', 'O'].includes(P.get('cat')) ? P.get('cat') : '';
  const kind = KINDS[P.get('kind')] ? P.get('kind') : '';
  const q = (P.get('q') || '').trim().toLowerCase();
  const riskOnly = P.get('risk') === '1';
  const sort = ['name', 'matric', 'total', 'att'].includes(P.get('sort')) ? P.get('sort') : 'matric';
  const shown = courses.filter((c) => (!pick || c.id === pick) && (!lvl || c.level === lvl) && (!cat || c.category === cat));
  const shownIds = new Set(shown.map((c) => c.id));
  const link = (changes) => { const u = new URLSearchParams(P); u.delete('msg'); u.delete('format'); for (const [k, v] of Object.entries(changes)) { if (v === '' || v === null) u.delete(k); else u.set(k, v); } const s = u.toString(); return s ? `?${s}` : '?'; };

  const { totals } = await courseTotals(env, account.id, { courseIds: shownIds });
  const att = await attendance(env, account.id);
  const { results: regs } = await env.DB.prepare(`SELECT r.course_id, r.person_id, p.name, st.matric, st.level FROM registrations r JOIN people p ON p.id = r.person_id
    LEFT JOIN students st ON st.person_id = r.person_id AND st.account_id = r.account_id WHERE r.account_id = ?`).bind(account.id).all();
  const rows = shown.map((c) => {
    const studs = regs.filter((r) => r.course_id === c.id).map((s) => ({ ...s, total: totals.get(c.id)?.get(s.person_id)?.total ?? null, att: att.held(c.id) ? pct(att.came(c.id, s.person_id), att.held(c.id)) : null }));
    const risk = studs.filter((s) => (s.att !== null && s.att < AT_RISK_ATTENDANCE) || (s.total !== null && s.total < PASS));
    const rs = studs.map((s) => s.att).filter((x) => x !== null);
    return { c, studs, ts: studs.map((s) => s.total), s: stats(studs.map((s) => s.total)), att: rs.length ? Math.round(avg(rs)) : null, risk };
  });
  // One row per student across the courses shown.
  const people = new Map();
  for (const r of rows) for (const s of r.studs) {
    const p = people.get(s.person_id) || { id: s.person_id, name: s.name, matric: s.matric, level: s.level, courses: [], totals: [], atts: [], risky: [] };
    p.courses.push(r.c.code); p.totals.push(s.total); p.atts.push(s.att);
    if ((s.att !== null && s.att < AT_RISK_ATTENDANCE) || (s.total !== null && s.total < PASS)) p.risky.push(r.c.code);
    people.set(s.person_id, p);
  }
  const students = [...people.values()].map((p) => ({ ...p, total: avg(p.totals), att: avg(p.atts) === null ? null : Math.round(avg(p.atts)) }));
  const everyTotal = rows.flatMap((r) => r.ts);
  const overall = stats(everyTotal);
  const atRisk = students.filter((p) => p.risky.length);
  const avgAtt = avg(rows.map((r) => r.att));

  // Students tab (also the CSV download).
  let list2 = students.filter((p) => (!q || `${p.name} ${p.matric || ''}`.toLowerCase().includes(q)) && (!riskOnly || p.risky.length));
  const cmp = { name: (a, b) => a.name.localeCompare(b.name), matric: (a, b) => String(a.matric || '').localeCompare(String(b.matric || '')),
    total: (a, b) => (a.total ?? 999) - (b.total ?? 999), att: (a, b) => (a.att ?? 999) - (b.att ?? 999) }[sort];
  list2 = list2.sort(cmp);
  const fx = wantExport(url);
  let sheets = [];
  const scope = all ? (account.kind === 'department' ? 'Department' : account.kind === 'faculty' ? 'Faculty' : 'University') : 'My courses';
  const levels = [...new Set(courses.map((c) => c.level))];
  const filterBar = html`<form class="filter-bar" method="get">${tab ? html`<input type="hidden" name="tab" value="${tab}">` : ''}
    <label>Course<select name="course" data-autosubmit><option value="">All ${all ? 'courses' : 'my courses'}</option>${courses.map((c) => html`<option value="${c.id}" ${c.id === pick ? 'selected' : ''}>${c.code} · ${c.title}</option>`)}</select></label>
    <label>Level<select name="level" data-autosubmit><option value="">All</option>${levels.map((l) => html`<option value="${l}" ${l === lvl ? 'selected' : ''}>${l}</option>`)}</select></label>
    <label>Type<select name="cat" data-autosubmit><option value="">All</option>${[['C', 'Compulsory'], ['E', 'Elective'], ['O', 'Optional']].map(([k, l]) => html`<option value="${k}" ${k === cat ? 'selected' : ''}>${k} · ${l}</option>`)}</select></label>
    ${tab === 'assessments' ? html`<label>Kind<select name="kind" data-autosubmit><option value="">All</option>${Object.entries(KINDS).map(([k, l]) => html`<option value="${k}" ${k === kind ? 'selected' : ''}>${l}</option>`)}</select></label>` : ''}
    ${tab === 'students' ? html`<label>Search<input name="q" value="${q}" placeholder="Name or matric"></label><label class="check"><input type="checkbox" name="risk" value="1" ${riskOnly ? 'checked' : ''} data-autosubmit> At risk only</label>` : ''}
    <button class="quiet small">Apply</button>${pick || lvl || cat || kind || q || riskOnly ? html` <a class="btn quiet small" href="${link({ course: '', level: '', cat: '', kind: '', q: '', risk: '' })}">Clear filters</a>` : ''}</form>`;
  const tabs = html`<div class="seg tabs" role="tablist">${TABS.map(([k, l]) => html`<a role="tab" aria-selected="${String(tab === k)}" class="${tab === k ? 'on' : ''}" href="${link({ tab: k })}">${l}</a>`)}</div>`;
  const kpis = html`<div class="cards kpis"><div class="card"><div class="k">Courses</div><div class="v">${shown.length}</div></div>
    <div class="card"><div class="k">Students</div><div class="v">${students.length}</div></div>
    <div class="card"><div class="k">Average total</div><div class="v">${overall.mean === null ? '–' : `${fmt(overall.mean)}%`}</div></div>
    <div class="card"><div class="k">Pass rate (${PASS}%+)</div><div class="v">${overall.pass === null ? '–' : `${overall.pass}%`}</div></div>
    <div class="card"><div class="k">Attendance</div><div class="v ${avgAtt !== null && avgAtt < AT_RISK_ATTENDANCE ? 'bad' : ''}">${avgAtt === null ? '–' : `${Math.round(avgAtt)}%`}</div></div>
    <div class="card"><div class="k">At risk</div><div class="v ${atRisk.length ? 'bad' : ''}"><a href="${link({ tab: 'students', risk: '1' })}">${atRisk.length}</a></div></div></div>`;
  let body;

  if (tab === 'students') {
    const th = (k, l) => html`<th><a href="${link({ sort: k })}" class="${sort === k ? 'on' : ''}">${l}${sort === k ? ' ↑' : ''}</a></th>`;
    sheets = [{ name: 'Students', columns: ['Matric', 'Name', 'Level', 'Courses', 'Average total %', 'Grade', 'Attendance %', 'At risk in'],
      rows: list2.map((p) => [p.matric || '', p.name, p.level || null, p.courses.join(' '), r1(p.total), p.total === null ? '' : grade(p.total).letter, p.att, p.risky.join(' ')]) }];
    body = html`<p class="muted small">${list2.length} student${list2.length === 1 ? '' : 's'}.</p>
      ${list2.length ? html`<table><tr>${th('matric', 'Matric')}${th('name', 'Name')}<th>Level</th><th>Courses</th>${th('total', 'Average total')}<th>Grade</th>${th('att', 'Attendance')}<th>At risk in</th></tr>
      ${list2.slice(0, 500).map((p) => { const g = p.total === null ? null : grade(p.total); return html`<tr><td>${p.matric || ''}</td><td>${access.manage || access.oversight || access.has('level_adviser') || access.has('exam_officer') ? html`<a href="/a/${account.slug}/transcript?student=${p.id}">${p.name}</a>` : p.name}</td><td>${p.level || ''}</td><td class="small">${p.courses.join(', ')}</td>
        <td>${p.total === null ? '–' : html`<span class="meter" style="--v:${Math.round(p.total)}%"></span> ${fmt(p.total)}%`}</td><td>${g ? html`<span class="grade g-${g.letter}">${g.letter}</span>` : '–'}</td>
        <td class="${p.att !== null && p.att < AT_RISK_ATTENDANCE ? 'bad' : ''}">${p.att === null ? '–' : `${p.att}%`}</td><td class="small ${p.risky.length ? 'bad' : ''}">${p.risky.join(', ')}</td></tr>`; })}</table>` : html`<p class="muted">No students match.</p>`}`;
  } else if (tab === 'attendance') {
    const { results: meets } = await env.DB.prepare('SELECT m.id, m.course_id, m.opens_at, m.mode, (SELECT COUNT(*) FROM checkins k WHERE k.meeting_id = m.id) AS present FROM meetings m WHERE m.account_id = ? ORDER BY m.opens_at').bind(account.id).all();
    const { results: how } = await env.DB.prepare(`SELECT m.course_id, COALESCE(k.method, CASE WHEN k.device IS NOT NULL THEN 'scan' ELSE 'code' END) AS method, SUM(k.offline) AS offline, COUNT(*) AS n
      FROM checkins k JOIN meetings m ON m.id = k.meeting_id WHERE k.account_id = ? GROUP BY m.course_id, 2`).bind(account.id).all();
    const ms = meets.filter((m) => shownIds.has(m.course_id));
    const size = new Map(shown.map((c) => [c.id, c.students]));
    // Weekly trend: average share of the class present, per week of the semester.
    const start = sem ? Date.parse(sem.lectures_start) : (ms[0] ? Date.parse(ms[0].opens_at) : Date.now());
    const weeks = new Map();
    for (const m of ms) { const w = Math.max(1, Math.floor((Date.parse(m.opens_at) - start) / (7 * 864e5)) + 1); const n = size.get(m.course_id) || 0; if (!n) continue; const e = weeks.get(w) || []; e.push((m.present / n) * 100); weeks.set(w, e); }
    const trend = [...weeks.entries()].sort((a, b) => a[0] - b[0]).map(([w, v]) => ({ label: `Week ${w}`, value: Math.round(avg(v)), color: avg(v) < AT_RISK_ATTENDANCE ? '#ef4444' : 'var(--accent)' }));
    const byDay = new Map();
    for (const m of ms) { const n = size.get(m.course_id); if (!n) continue; const d = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][local(m.opens_at, tzOf(account)).weekday]; const e = byDay.get(d) || []; e.push((m.present / n) * 100); byDay.set(d, e); }
    const methods = { scan: 0, code: 0, manual: 0 }; let offline = 0;
    for (const h of how) if (shownIds.has(h.course_id)) { methods[h.method] = (methods[h.method] || 0) + h.n; offline += h.offline || 0; }
    const lowest = students.filter((p) => p.att !== null).sort((a, b) => a.att - b.att).slice(0, 10);
    const modeName = { qr: 'QR code', code: 'Typed code', manual: 'By hand' };
    sheets = [
      { name: 'By course', columns: ['Course', 'Title', 'Students', 'Classes held', 'Average attendance %', 'Students below 75%'],
        rows: rows.map((r) => [r.c.code, r.c.title, r.c.students, ms.filter((m) => m.course_id === r.c.id).length, r.att, r.studs.filter((x) => x.att !== null && x.att < AT_RISK_ATTENDANCE).length]) },
      { name: 'Students', columns: ['Matric', 'Name', 'Level', 'Courses', 'Attendance %'],
        rows: students.filter((p) => p.att !== null).sort((a, b) => a.att - b.att).map((p) => [p.matric || '', p.name, p.level || null, p.courses.join(' '), p.att]) },
      { name: 'Classes', columns: [`Date (${tzLabel(tzOf(account))})`, 'Course', 'How', 'Present', 'Class size', 'Attendance %'],
        rows: ms.slice().reverse().map((m) => [local(m.opens_at, tzOf(account)).input.replace('T', ' '), shown.find((c) => c.id === m.course_id)?.code || '', modeName[m.mode] || 'Typed code', m.present, size.get(m.course_id) || 0, pct(m.present, size.get(m.course_id) || 0)]) },
    ];
    body = html`<div class="grid2"><div class="card"><h3>Attendance by week</h3>${trend.length ? bars(trend, { max: 100, suffix: '%', label: 'Weekly attendance' }) : html`<p class="muted">No classes yet.</p>`}</div>
      <div class="card"><h3>How students checked in</h3>${bars([{ label: 'Scanned QR', value: methods.scan, color: '#3b5bfd' }, { label: 'Typed code', value: methods.code, color: '#8b5cf6' }, { label: 'By hand', value: methods.manual, color: '#0ea5e9' }, { label: 'Sent offline', value: offline, color: '#f59e0b' }], { label: 'Check-in method' })}</div></div>
      <div class="grid2"><div class="card"><h3>By course</h3>${bars(rows.map((r) => ({ label: r.c.code, value: r.att, color: r.att !== null && r.att < AT_RISK_ATTENDANCE ? '#ef4444' : 'var(--accent)' })), { max: 100, suffix: '%', label: 'Attendance by course' })}</div>
      <div class="card"><h3>By day of the week</h3>${byDay.size ? bars(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].filter((d) => byDay.has(d)).map((d) => ({ label: d, value: Math.round(avg(byDay.get(d))) })), { max: 100, suffix: '%', label: 'Attendance by weekday' }) : html`<p class="muted">No classes yet.</p>`}</div></div>
      <h3>Lowest attendance</h3>${lowest.length ? html`<table><tr><th>Matric</th><th>Name</th><th>Courses</th><th>Attendance</th></tr>${lowest.map((p) => html`<tr><td>${p.matric || ''}</td><td>${p.name}</td><td class="small">${p.courses.join(', ')}</td><td class="${p.att < AT_RISK_ATTENDANCE ? 'bad' : ''}">${p.att}%</td></tr>`)}</table>` : html`<p class="muted">No attendance yet.</p>`}
      <h3>Recent classes</h3>${ms.length ? html`<table><tr><th>Date</th><th>Course</th><th>How</th><th>Present</th><th></th></tr>${ms.slice(-15).reverse().map((m) => html`<tr><td>${fmtWhen(m.opens_at, tzOf(account))}</td><td>${shown.find((c) => c.id === m.course_id)?.code}</td>
        <td>${{ qr: 'QR code', code: 'Typed code', manual: 'By hand' }[m.mode] || 'Typed code'}</td><td>${m.present} of ${size.get(m.course_id) || 0}</td><td><a class="btn quiet small" href="/a/${account.slug}/meetings/${m.id}">Register</a></td></tr>`)}</table>` : html`<p class="muted">None yet.</p>`}`;
  } else if (tab === 'assessments') {
    const { results: perA } = await env.DB.prepare(`SELECT a.id, a.course_id, a.title, a.kind, a.max_score, a.weight, a.due_at, a.published, a.released, COUNT(s.score) AS marked,
        SUM(CASE WHEN s.status IN ('submitted', 'marked') THEN 1 ELSE 0 END) AS handed, SUM(CASE WHEN s.status = 'submitted' THEN 1 ELSE 0 END) AS waiting,
        AVG(s.score * 100.0 / a.max_score) AS mean, MIN(s.score * 100.0 / a.max_score) AS lo, MAX(s.score * 100.0 / a.max_score) AS hi,
        SUM(CASE WHEN s.score * 100.0 / a.max_score >= ? THEN 1 ELSE 0 END) AS passed
      FROM assessments a LEFT JOIN submissions s ON s.assessment_id = a.id WHERE a.account_id = ? GROUP BY a.id ORDER BY a.course_id, a.id`).bind(PASS, account.id).all();
    const showA = perA.filter((a) => shownIds.has(a.course_id) && (!kind || a.kind === kind));
    const byKind = Object.entries(KINDS).map(([k, l]) => { const xs = showA.filter((a) => a.kind === k && a.marked); return { label: l, value: xs.length ? Math.round(avg(xs.map((a) => a.mean))) : null }; });
    const size = new Map(shown.map((c) => [c.id, c.students]));
    sheets = [{ name: 'Assessments', columns: ['Course', 'Assessment', 'Kind', 'Weight %', 'Out of', 'Due', 'Handed in', 'Class size', 'To mark', 'Marked', 'Average %', 'Lowest %', 'Highest %', 'Passed %', 'Released'],
      rows: showA.map((a) => [shown.find((c) => c.id === a.course_id)?.code || '', a.title, KINDS[a.kind], a.weight, a.max_score, a.due_at ? a.due_at.slice(0, 16).replace('T', ' ') : '', a.handed || a.marked, size.get(a.course_id) || 0, a.waiting || 0, a.marked, a.marked ? r1(a.mean) : null, a.marked ? r1(a.lo) : null, a.marked ? r1(a.hi) : null, a.marked ? pct(a.passed, a.marked) : null, a.released ? 'Yes' : 'No']) }];
    body = html`<div class="grid2"><div class="card"><h3>Average mark by kind</h3>${bars(byKind, { max: 100, suffix: '%', label: 'Average by kind' })}</div>
      <div class="card"><h3>Workload</h3>${bars([{ label: 'Drafts', value: showA.filter((a) => !a.published).length, color: '#94a3b8' }, { label: 'Published', value: showA.filter((a) => a.published && !a.released).length }, { label: 'Released', value: showA.filter((a) => a.released).length, color: '#10b981' }, { label: 'Awaiting marks', value: showA.reduce((n, a) => n + (a.waiting || 0), 0), color: '#f59e0b' }], { label: 'Assessment status' })}</div></div>
      ${showA.length ? html`<table><tr><th>Course</th><th>Assessment</th><th>Due</th><th>Handed in</th><th>To mark</th><th>Average</th><th>Range</th><th>Passed</th><th>Released</th></tr>
        ${showA.map((a) => html`<tr><td>${shown.find((c) => c.id === a.course_id)?.code}</td><td><a href="/a/${account.slug}/assessments/${a.id}/marks">${a.title}</a> <span class="muted small">${KINDS[a.kind]} · ${a.weight}%</span></td>
        <td class="small">${a.due_at ? fmtDate(a.due_at.slice(0, 10)) : '–'}</td><td>${a.handed || a.marked} of ${size.get(a.course_id) || 0}</td><td class="${a.waiting ? 'warn' : ''}">${a.waiting || 0}</td>
        <td>${a.marked ? html`<span class="meter" style="--v:${Math.round(a.mean)}%"></span> ${fmt(a.mean)}%` : '–'}</td><td>${a.marked ? `${fmt(a.lo)}–${fmt(a.hi)}%` : '–'}</td><td>${a.marked ? `${pct(a.passed, a.marked)}%` : '–'}</td><td>${a.released ? 'Yes' : html`<span class="muted">No</span>`}</td></tr>`)}</table>` : html`<p class="muted">No assessments match.</p>`}`;
  } else {
    const points = rows.flatMap((r) => r.studs.filter((s) => s.att !== null && s.total !== null).map((s) => ({ ...s, code: r.c.code })));
    const top = students.filter((p) => p.total !== null).sort((a, b) => b.total - a.total).slice(0, 5);
    const counts = Object.fromEntries(GRADES.map(([, l]) => [l, 0]));
    for (const t of everyTotal) if (t !== null) counts[grade(t).letter]++;
    sheets = [
      { name: 'By course', columns: ['Course', 'Title', 'Type', 'Level', 'Leader', 'Students', 'Marked', 'Average %', 'Median %', 'Lowest %', 'Highest %', 'Pass rate %', 'Attendance %', 'At risk'],
        rows: rows.map((r) => [r.c.code, r.c.title, r.c.category, r.c.level, r.c.leader || '', r.c.students, r.s.n, r1(r.s.mean), r1(r.s.median), r1(r.s.min), r1(r.s.max), r.s.pass, r.att, r.risk.length]) },
      { name: 'Grade distribution', columns: ['Grade', 'From %', 'Students'], rows: GRADES.map(([min, l]) => [l, min, counts[l]]) },
      { name: 'Students', columns: ['Matric', 'Name', 'Level', 'Courses', 'Average total %', 'Grade', 'Attendance %', 'At risk in'],
        rows: students.sort((a, b) => String(a.matric || '').localeCompare(String(b.matric || ''))).map((p) => [p.matric || '', p.name, p.level || null, p.courses.join(' '), r1(p.total), p.total === null ? '' : grade(p.total).letter, p.att, p.risky.join(' ')]) },
    ];
    body = html`<div class="grid2"><div class="card"><h3>Grade distribution</h3>${distribution(everyTotal)}</div>
        <div class="card"><h3>Attendance and results</h3>${points.length ? scatter(points) : html`<p class="muted">Needs attendance and marks.</p>`}<p class="muted small">Each dot is a student in a course. Red dots are below ${AT_RISK_ATTENDANCE}% attendance or ${PASS}% total.</p></div></div>
      <div class="grid2"><div class="card"><h3>Pass rate by course</h3>${bars(rows.map((r) => ({ label: r.c.code, value: r.s.pass, color: r.s.pass !== null && r.s.pass < 50 ? '#ef4444' : '#10b981' })), { max: 100, suffix: '%', label: 'Pass rate' })}</div>
        <div class="card"><h3>Top students</h3>${top.length ? html`<ol class="top">${top.map((p) => html`<li><b>${p.name}</b> <span class="muted small">${p.matric || ''}</span><span class="grade g-${grade(p.total).letter}">${fmt(p.total)}%</span></li>`)}</ol>` : html`<p class="muted">No marks yet.</p>`}</div></div>
      <h3>By course</h3><table><tr><th>Course</th><th>Type</th><th>Leader</th><th>Students</th><th>Marked</th><th>Average</th><th>Median</th><th>Range</th><th>Pass rate</th><th>Attendance</th><th>At risk</th></tr>
      ${rows.map((r) => html`<tr><td><a href="${link({ course: r.c.id })}">${r.c.code}</a></td><td><span class="cat cat-${r.c.category}">${r.c.category}</span></td><td>${r.c.leader || ''}</td><td>${r.c.students}</td><td>${r.s.n}</td><td>${r.s.mean === null ? '–' : `${fmt(r.s.mean)}%`}</td><td>${fmt(r.s.median)}</td>
        <td>${r.s.n ? `${fmt(r.s.min)}–${fmt(r.s.max)}` : '–'}</td><td>${r.s.pass === null ? '–' : `${r.s.pass}%`}</td><td class="${r.att !== null && r.att < AT_RISK_ATTENDANCE ? 'bad' : ''}">${r.att === null ? '–' : `${r.att}%`}</td><td class="${r.risk.length ? 'bad' : ''}">${r.risk.length ? html`<a href="${link({ tab: 'students', risk: '1', course: r.c.id })}">${r.risk.length}</a>` : 0}</td></tr>`)}</table>`;
  }
  const heading = `${pick ? shown[0]?.code || 'Course' : scope} analytics`;
  if (fx) {
    const filt = [pick && shown[0]?.code, lvl && `${lvl} level`, cat && { C: 'compulsory', E: 'elective', O: 'optional' }[cat], kind && KINDS[kind], q && `"${q}"`, riskOnly && 'at risk only'].filter(Boolean);
    return exportResponse(fx, { filename: `${account.slug}-${tab || 'overview'}${pick ? `-${shown[0]?.code || ''}` : ''}`, title: `${heading}: ${TABS.find(([k]) => k === tab)[1]}`,
      subtitle: `${account.name}${sem ? ` · ${sem.session_label} ${sem.name}` : ''}${filt.length ? ` · filtered: ${filt.join(', ')}` : ''} · ${students.length} students, average ${overall.mean === null ? '-' : `${fmt(overall.mean)}%`}, pass rate ${overall.pass === null ? '-' : `${overall.pass}%`}`, sheets });
  }
  parts.push(html`<h2>${heading}</h2>${tabs}${filterBar}${kpis}${exportBar(url, 'Export this tab')}${body}
    <p class="muted small">At risk: attendance below ${AT_RISK_ATTENDANCE}% or a course total below ${PASS}%. Totals are so far: out of the assessments marked to date, and include unreleased marks.</p>`);
  return null;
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
  const fx = wantExport(ctx.url);
  if (fx) return exportResponse(fx, { filename: `${account.slug}-my-attendance`, title: `${person.name}: attendance`, subtitle: `${account.name} · ${rate === null ? 'no classes yet' : `${rate}% overall, ${total[0]} of ${total[1]} classes`}`,
    sheets: [{ name: 'By course', columns: ['Code', 'Title', 'Attended', 'Held', 'Attendance %'], rows: per.map((r) => [r.c.code, r.c.title, r.came, r.held, r.rate]) },
      { name: 'Classes', columns: ['Date', `Time (${tzLabel(tzOf(account))})`, 'Course', 'You'], rows: sessions.map((x) => [local(x.opens_at, tzOf(account)).date, local(x.opens_at, tzOf(account)).time, courses.find((c) => c.id === x.course_id)?.code || '', x.at ? (x.offline ? 'Present (sent later)' : 'Present') : x.closes_at > now ? 'Open now' : 'Absent']) }] });
  return view(ctx, 'Attendance', '/attendance', html`<h1>Attendance</h1>
    <div class="att-hero card"><div class="ring" style="--v:${rate ?? 0}"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="bg" cx="60" cy="60" r="52"/><circle class="fg ${rate !== null && rate < AT_RISK_ATTENDANCE ? 'low' : ''}" cx="60" cy="60" r="52" pathLength="100"/></svg>
      <div class="ring-v"><b>${rate === null ? '–' : `${rate}%`}</b><small>${total[0]} of ${total[1]} classes</small></div></div>
      <div><h2 style="margin-top:0">Check in to a class</h2><p class="muted">Scan the moving code on the lecture screen with your phone camera. No camera or no data? Type the code instead: your phone keeps it and sends it when you are back online.</p>
      ${openNow.length ? html`<div class="note ok"><b>Open now:</b> ${openNow.map((s) => courses.find((c) => c.id === s.course_id)?.code).join(', ')}</div>` : ''}
      <p><a class="btn" href="/checkin">Type a code</a></p></div></div>
    ${rate !== null && rate < AT_RISK_ATTENDANCE ? html`<div class="note err">Your attendance is below ${AT_RISK_ATTENDANCE}%, the level usually needed to sit the exam.</div>` : ''}
    <h2>By course</h2>${per.length ? exportBar(ctx.url, 'Download my attendance') : ''}${per.length ? html`<table><tr><th>Course</th><th>Attended</th><th>Rate</th></tr>${per.map((r) => html`<tr><td>${r.c.code} · ${r.c.title}</td><td>${r.came} of ${r.held}</td>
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
  const LABEL = { admin: 'Administrator', hod: 'HOD', exam_officer: 'Exam officer', course_coordinator: 'Course coordinator', level_adviser: 'Level adviser', lecturer: 'Lecturer', dean: 'Dean' };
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

// ---------------------------------------------------------------- transcript

// Every semester's courses with released results, a GPA for each semester and a cumulative GPA (CGPA).
// A course counts as final once its exam (or, with no exam, every assessment) is released; until then it
// is shown as provisional and left out of the CGPA.
export async function transcript(ctx) {
  const { env, account, access, person, url } = ctx;
  need(access.member);
  let who = person.id;
  const asked = url.searchParams.get('student');
  if (asked && asked !== person.id) { need(access.manage || access.oversight || access.has?.('level_adviser') || access.has?.('exam_officer'), 'Only staff who oversee results can see another student’s transcript.'); who = asked; }
  else need(access.student, 'Choose a student from the Students report to see a transcript.');
  const p = await env.DB.prepare('SELECT p.name, s.matric, s.level, s.programme FROM people p JOIN students s ON s.person_id = p.id AND s.account_id = ? WHERE p.id = ?').bind(account.id, who).first();
  if (!p) throw new HttpError(404, 'Student not found.');
  const { results: regs } = await env.DB.prepare(`SELECT c.id, c.code, c.title, c.units, c.semester_id, se.session_label, se.name AS sem_name, se.lectures_start,
      (SELECT COUNT(*) FROM assessments a WHERE a.course_id = c.id AND a.released = 0 AND (a.kind = 'exam' OR NOT EXISTS (SELECT 1 FROM assessments e WHERE e.course_id = c.id AND e.kind = 'exam'))) AS pending
    FROM registrations r JOIN courses c ON c.id = r.course_id LEFT JOIN semesters se ON se.id = c.semester_id
    WHERE r.account_id = ? AND r.person_id = ? ORDER BY se.lectures_start, c.code`).bind(account.id, who).all();
  const { totals } = await courseTotals(env, account.id, { personId: who, onlyReleased: true });
  const sems = [];
  let cu = 0, cp = 0;
  for (const c of regs) {
    let s = sems.find((x) => x.id === c.semester_id);
    if (!s) { s = { id: c.semester_id, label: c.session_label ? `${c.session_label} ${c.sem_name}` : 'No semester', rows: [], units: 0, points: 0 }; sems.push(s); }
    const t = totals.get(c.id)?.get(who);
    const g = t ? grade(t.total) : grade(null);
    const final = !!t && !c.pending;
    if (final) { s.units += c.units; s.points += g.point * c.units; cu += c.units; cp += g.point * c.units; }
    s.rows.push({ c, t, g, final });
  }
  for (const s of sems) { s.gpa = s.units ? s.points / s.units : null; }
  const cgpa = cu ? cp / cu : null;
  const cls = cgpa === null ? '' : cgpa >= 4.5 ? 'First class' : cgpa >= 3.5 ? 'Second class upper' : cgpa >= 2.4 ? 'Second class lower' : cgpa >= 1.5 ? 'Third class' : cgpa >= 1 ? 'Pass' : 'Fail';
  const status = (r) => (r.final ? 'Final' : r.t ? 'Provisional' : 'No results yet');
  const fx = wantExport(url);
  if (fx) return exportResponse(fx, { filename: `${account.slug}-transcript-${(p.matric || 'student').replace(/[^\w-]+/g, '-')}`, title: `Transcript: ${p.name}`,
    subtitle: `${account.name} · ${p.matric} · ${p.programme || ''} ${p.level} level · CGPA ${cgpa === null ? '-' : cgpa.toFixed(2)}${cls ? ` (${cls})` : ''} · ${cu} units · unofficial copy`,
    sheets: [{ name: 'Transcript', columns: ['Semester', 'Code', 'Title', 'Units', 'Total %', 'Grade', 'Points', 'Status'],
      rows: sems.flatMap((s) => [...s.rows.map((r) => [s.label, r.c.code, r.c.title, r.c.units, r1(r.t?.total ?? null), r.t ? r.g.letter : '', r.final ? r.g.point : null, status(r)]),
        [s.label, '', 'Semester GPA', s.units, null, '', s.gpa === null ? null : Math.round(s.gpa * 100) / 100, '']]) }] });
  const qs = asked ? `?student=${encodeURIComponent(who)}` : '?';
  return view(ctx, 'Transcript', '/reports', html`<h1>Transcript</h1><p class="muted">${p.name} · ${p.matric} · ${p.programme ? `${p.programme} · ` : ''}${p.level} level</p>
    <div class="cards"><div class="card"><div class="k">CGPA</div><div class="v">${cgpa === null ? '–' : cgpa.toFixed(2)}</div><div class="k">out of 5.00${cls ? ` · ${cls}` : ''}</div></div>
      <div class="card"><div class="k">Units with final results</div><div class="v">${cu}</div></div><div class="card"><div class="k">Semesters</div><div class="v">${sems.length}</div></div></div>
    ${exportBar(new URL(qs, url), 'Download transcript')}
    ${sems.length ? sems.map((s) => html`<h2>${s.label} <span class="muted" style="font-size:14px">· GPA ${s.gpa === null ? '–' : s.gpa.toFixed(2)}</span></h2>
      <table><tr><th>Code</th><th>Title</th><th>Units</th><th>Total</th><th>Grade</th><th>Status</th></tr>${s.rows.map((r) => html`<tr><td>${r.c.code}</td><td>${r.c.title}</td><td>${r.c.units}</td>
        <td>${r.t ? `${fmt(r.t.total)}%` : '–'}</td><td><b class="grade g-${r.g.letter}">${r.g.letter}</b></td><td class="small ${r.final ? '' : 'muted'}">${status(r)}</td></tr>`)}</table>`)
      : html`<p class="muted">No courses registered yet.</p>`}
    <p class="muted small">Unofficial: built from results released in Erionka. Provisional courses (exam not yet released) are left out of the GPA. Degree class bands: 4.50 first, 3.50 second upper, 2.40 second lower, 1.50 third, 1.00 pass.</p>`);
}
