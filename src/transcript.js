// Academic record: results by semester, GPA for each semester and the cumulative CGPA, on the five-point scale.
// Best practice followed here:
//   - GPA = sum(grade point x course units) / sum(units), over courses with final results only;
//   - a course's result is final once its exam results are released (after moderation); until then it shows
//     as "in progress" and does not count towards the GPA or CGPA;
//   - a failed course (F) stays an outstanding carry-over until the same course code is passed later;
//   - this is an unofficial transcript: results are final only when approved by the Senate.

import { html, HttpError } from './util.js';
import { page } from './layout.js';
import { grade } from './data.js';
import { courseTotals } from './reports.js';
import { wantExport, exportBar, exportResponse } from './export.js';

const need = (ok, msg = 'You do not have access to this page.') => { if (!ok) throw new HttpError(403, msg); };
const f2 = (n) => (n === null || n === undefined ? '–' : n.toFixed(2));
const f1 = (n) => (n === null || n === undefined ? '–' : Math.round(n * 10) / 10);

// Class of degree from the CGPA (the usual Nigerian five-point bands).
export const CLASSES = [[4.5, 'First Class'], [3.5, 'Second Class Upper'], [2.4, 'Second Class Lower'], [1.5, 'Third Class'], [1.0, 'Pass'], [0, 'Below pass']];
export const classOf = (cgpa) => (cgpa === null ? '–' : CLASSES.find(([min]) => cgpa >= min - 1e-9)[1]);

// Everything needed for one or many students. personId null: every student of the account (for lists).
export async function records(env, accountId, personId = null) {
  const [{ results: regs }, { results: finals }] = await env.DB.batch([
    env.DB.prepare(`SELECT r.person_id, c.id, c.code, c.title, c.units, c.level, c.semester_id, s.session_label, s.name AS sem_name, s.lectures_start
      FROM registrations r JOIN courses c ON c.id = r.course_id AND c.account_id = r.account_id LEFT JOIN semesters s ON s.id = c.semester_id
      WHERE r.account_id = ? ${personId ? 'AND r.person_id = ?' : ''} ORDER BY s.lectures_start, c.code`).bind(accountId, ...(personId ? [personId] : [])),
    env.DB.prepare("SELECT DISTINCT course_id FROM assessments WHERE account_id = ? AND kind = 'exam' AND released = 1").bind(accountId),
  ]);
  const final = new Set(finals.map((r) => r.course_id));
  const { totals } = await courseTotals(env, accountId, { personId, onlyReleased: true });
  const byPerson = new Map();
  for (const r of regs) {
    if (!byPerson.has(r.person_id)) byPerson.set(r.person_id, []);
    byPerson.get(r.person_id).push(r);
  }
  const out = new Map();
  for (const [pid, list] of byPerson) out.set(pid, summarise(list, totals, final, pid));
  return out;
}

function summarise(list, totals, final, pid) {
  const sems = [];
  for (const c of list) {
    const key = c.semester_id ?? 0;
    let s = sems.find((x) => x.key === key);
    if (!s) { s = { key, label: c.semester_id ? `${c.session_label} · ${c.sem_name}` : 'No semester', courses: [] }; sems.push(s); }
    const t = totals.get(c.id)?.get(pid);
    const isFinal = final.has(c.id) && t && t.total !== null;
    const g = isFinal ? grade(t.total) : { letter: null, point: null };
    s.courses.push({ ...c, total: t?.total ?? null, final: isFinal, letter: g.letter, point: g.point });
  }
  let ctu = 0, ctcp = 0;
  const passed = new Set();
  for (const s of sems) {
    s.tu = s.courses.filter((c) => c.final).reduce((n, c) => n + c.units, 0);
    s.tcp = s.courses.filter((c) => c.final).reduce((n, c) => n + c.units * c.point, 0);
    s.gpa = s.tu ? s.tcp / s.tu : null;
    s.registered = s.courses.reduce((n, c) => n + c.units, 0);
    s.earned = s.courses.filter((c) => c.final && c.letter !== 'F').reduce((n, c) => n + c.units, 0);
    ctu += s.tu; ctcp += s.tcp;
    s.ctu = ctu; s.ctcp = ctcp; s.cgpa = ctu ? ctcp / ctu : null;
    for (const c of s.courses) if (c.final && c.letter !== 'F') passed.add(c.code);
  }
  const carry = [];
  for (const s of sems) for (const c of s.courses) if (c.final && c.letter === 'F' && !passed.has(c.code) && !carry.some((x) => x.code === c.code)) carry.push(c);
  const cgpa = ctu ? ctcp / ctu : null;
  return { semesters: sems, ctu, ctcp, cgpa, standing: classOf(cgpa), carry, earned: sems.reduce((n, s) => n + s.earned, 0) };
}

export const emptyRecord = { semesters: [], ctu: 0, ctcp: 0, cgpa: null, standing: '–', carry: [], earned: 0 };

// /a/<slug>/transcript: a student's own; staff choose a student (?student=<id>) from a list.
export async function transcript(ctx) {
  const { env, account, access, person, url } = ctx;
  need(access.member);
  const seesOthers = access.manage || access.oversight || access.levels.length > 0;
  const asked = url.searchParams.get('student');
  if (!asked && seesOthers && !(access.student && url.searchParams.get('mine') === '1')) return studentList(ctx);
  const pid = asked && seesOthers ? asked : person.id;
  need(pid === person.id ? access.student : seesOthers, 'Transcripts are for students, and for their HOD, administrators and level advisers.');
  const st = await env.DB.prepare('SELECT s.*, p.name, p.email FROM students s JOIN people p ON p.id = s.person_id WHERE s.account_id = ? AND s.person_id = ?').bind(account.id, pid).first();
  if (!st) throw new HttpError(404, 'Student not found in this account.');
  if (pid !== person.id && !access.manage && !access.oversight && !access.levels.includes(st.level)) throw new HttpError(403, `You advise ${access.levels.join(', ')} level; this student is at ${st.level} level.`);
  const rec = (await records(env, account.id, pid)).get(pid) || emptyRecord;
  const note = 'Unofficial transcript from Erionka. Results count only once the exam results are released; final results need Senate approval.';
  const fx = wantExport(url);
  if (fx) {
    const rows = [];
    for (const s of rec.semesters) {
      rows.push([s.label, '', '', '', '', '', '']);
      for (const c of s.courses) rows.push([c.code, c.title, c.units, c.final ? f1(c.total) : null, c.final ? c.letter : 'In progress', c.final ? c.point : null, c.final ? c.point * c.units : null]);
      rows.push(['', `GPA ${f2(s.gpa)} · CGPA ${f2(s.cgpa)}`, s.registered, null, `${s.earned} units earned`, null, s.tcp]);
    }
    return exportResponse(fx, { filename: `${account.slug}-transcript-${st.matric}`, title: `Transcript: ${st.name} (${st.matric})`,
      subtitle: `${account.name}${st.programme ? ` · ${st.programme}` : ''} · ${st.level} level · CGPA ${f2(rec.cgpa)} (${rec.standing}) · ${rec.ctu} units graded · ${note}`,
      sheets: [{ name: 'Transcript', columns: ['Code', 'Title', 'Units', 'Total %', 'Grade', 'Grade point', 'Points (GP x units)'], rows },
        rec.carry.length ? { name: 'Carry-over', columns: ['Code', 'Title', 'Units', 'Semester'], rows: rec.carry.map((c) => [c.code, c.title, c.units, `${c.session_label} ${c.sem_name}`]) } : null] });
  }
  const mine = pid === person.id;
  return page({ title: 'Transcript', person, account, access, active: '/transcript', body: html`<h1>${mine ? 'My transcript' : `Transcript: ${st.name}`}</h1>
    <p class="muted">${st.matric} · ${st.level} level${st.programme ? ` · ${st.programme}` : ''}</p>
    <div class="cards"><div class="card"><div class="k">CGPA</div><div class="v">${f2(rec.cgpa)}</div><div class="k">out of 5.00</div></div>
      <div class="card"><div class="k">Class so far</div><div class="v" style="font-size:20px">${rec.standing}</div><div class="k">${rec.ctu} units graded</div></div>
      <div class="card"><div class="k">Units earned</div><div class="v">${rec.earned}</div><div class="k">passed</div></div>
      <div class="card"><div class="k">Carry-over</div><div class="v ${rec.carry.length ? 'bad' : ''}">${rec.carry.length}</div><div class="k">${rec.carry.map((c) => c.code).join(', ') || 'none'}</div></div></div>
    ${exportBar(url, 'Download transcript')}
    ${rec.semesters.length ? rec.semesters.map((s) => html`<h2>${s.label}</h2><table><tr><th>Code</th><th>Title</th><th>Units</th><th>Total</th><th>Grade</th><th>Points</th></tr>
      ${s.courses.map((c) => html`<tr><td>${c.code}</td><td>${c.title}</td><td>${c.units}</td><td>${c.final ? `${f1(c.total)}%` : html`<span class="muted">in progress</span>`}</td>
        <td>${c.final ? html`<b class="grade g-${c.letter}">${c.letter}</b>` : '–'}</td><td>${c.final ? c.point * c.units : '–'}</td></tr>`)}
      <tr><td colspan="2"><b>GPA ${f2(s.gpa)}</b> · CGPA ${f2(s.cgpa)}</td><td>${s.registered}</td><td colspan="2" class="small">${s.tu} units graded · ${s.earned} earned</td><td>${s.tcp}</td></tr></table>`)
      : html`<p class="muted">No courses yet.</p>`}
    <p class="muted small">${note} GPA = total points ÷ units graded. Grades: A 70+ (5), B 60+ (4), C 50+ (3), D 45+ (2), E 40+ (1), F below 40 (0). Class: First 4.50+, Second Upper 3.50+, Second Lower 2.40+, Third 1.50+, Pass 1.00+.</p>` });
}

async function studentList(ctx) {
  const { env, account, access, person, url } = ctx;
  const all = access.manage || access.oversight;
  const { results } = await env.DB.prepare('SELECT s.person_id, s.matric, s.level, s.programme, p.name FROM students s JOIN people p ON p.id = s.person_id WHERE s.account_id = ? ORDER BY s.level, s.matric LIMIT 2000').bind(account.id).all();
  const lvl = Number(url.searchParams.get('level')) || null;
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();
  const list = results.filter((s) => (all || access.levels.includes(s.level)) && (!lvl || s.level === lvl) && (!q || `${s.name} ${s.matric} ${s.programme || ''}`.toLowerCase().includes(q)));
  const recs = await records(env, account.id);
  const rows = list.map((s) => ({ s, r: recs.get(s.person_id) || emptyRecord }));
  const fx = wantExport(url);
  if (fx) return exportResponse(fx, { filename: `${account.slug}-cgpa`, title: 'CGPA by student', subtitle: `${account.name}${lvl ? ` · ${lvl} level` : ''} · final results only`,
    sheets: [{ name: 'Students', columns: ['Matric', 'Name', 'Level', 'Programme', 'Units graded', 'CGPA', 'Class so far', 'Carry-over'],
      rows: rows.map(({ s, r }) => [s.matric, s.name, s.level, s.programme || '', r.ctu, r.cgpa === null ? null : Math.round(r.cgpa * 100) / 100, r.standing, r.carry.map((c) => c.code).join(' ')]) }] });
  const levels = [...new Set(results.filter((s) => all || access.levels.includes(s.level)).map((s) => s.level))];
  return page({ title: 'Transcripts', person, account, access, active: '/transcript', body: html`<h1>Transcripts and CGPA</h1>
    <form class="filter" method="get"><label>Find <input name="q" value="${q}" placeholder="Name, matric or programme"></label>
      <label>Level <select name="level"><option value="">All</option>${levels.map((l) => html`<option value="${l}" ${l === lvl ? 'selected' : ''}>${l}</option>`)}</select></label> <button class="quiet">Show</button></form>
    ${access.student ? html`<p><a class="btn quiet" href="?mine=1">My own transcript</a></p>` : ''}
    ${exportBar(url, 'Download CGPA list')}
    ${rows.length ? html`<table><tr><th>Matric</th><th>Name</th><th>Level</th><th>Programme</th><th>Units graded</th><th>CGPA</th><th>Class so far</th><th>Carry-over</th></tr>
      ${rows.map(({ s, r }) => html`<tr><td><a href="?student=${encodeURIComponent(s.person_id)}">${s.matric}</a></td><td>${s.name}</td><td>${s.level}</td><td class="small">${s.programme || ''}</td><td>${r.ctu}</td><td><b>${f2(r.cgpa)}</b></td><td class="small">${r.standing}</td><td class="small ${r.carry.length ? 'bad' : ''}">${r.carry.map((c) => c.code).join(', ')}</td></tr>`)}</table>`
      : html`<p class="muted">No students match.</p>`}
    <p class="muted small">CGPA counts final results only (courses whose exam results are released).</p>` });
}

// For My progress and the dashboard: one student's CGPA.
export async function cgpaOf(env, accountId, personId) {
  return (await records(env, accountId, personId)).get(personId) || emptyRecord;
}
