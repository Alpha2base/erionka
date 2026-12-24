// Bulk import from Excel (.xlsx) or CSV: students and courses (marks are imported on each mark sheet).
// Best practice followed here:
//   - a template to download, with the expected headings; headings are matched loosely (case, spaces);
//   - "Check only" first: every row is validated and problems are listed by line, nothing is saved;
//   - "Import" saves the valid rows and lists the rows it skipped, with the reason;
//   - existing records are updated, not duplicated (students by email or matric, courses by code);
//   - every import is recorded in the audit log.
// Rows are written with a few multi-row statements, to stay inside the free plan's 50 queries per request.

import { alreadyHere } from './consent.js';
import { html, nowIso, randomId, HttpError, parseLevel } from './util.js';
import { page } from './layout.js';
import { audit, studentCount, currentSemester, cleanProgramme, parseProgrammeTypes } from './data.js';
import { rowsFromForm, mapColumns } from './sheets.js';
import { exportResponse } from './export.js';

const need = (ok, msg = 'You do not have access to this page.') => { if (!ok) throw new HttpError(403, msg); };

// SQL literals for validated values only (strings are quoted with '' doubled; control characters removed).
const lit = (v) => (v === null || v === undefined || v === '' ? 'NULL' : typeof v === 'number' && Number.isFinite(v) ? String(v) : `'${String(v).replace(/[\u0000-\u001f]/g, ' ').replace(/'/g, "''")}'`);
function multiInsert(sql, rows, chunk = 200) {
  const out = [];
  for (let i = 0; i < rows.length; i += chunk) out.push(sql.replace('VALUES ?', `VALUES ${rows.slice(i, i + chunk).map((r) => `(${r.map(lit).join(', ')})`).join(', ')}`));
  return out;
}
const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[a-z]{2,}$/i;

export const KINDS = {
  students: {
    label: 'Students',
    fields: { matric: ['matric number', 'matricno', 'reg no', 'registration number'], name: ['full name', 'student name'], email: ['email address', 'gmail', 'google email'], level: ['current level'], programme: ['program', 'course of study', 'degree'] },
    required: ['matric', 'name', 'email', 'level'],
    template: [['Matric', 'Name', 'Email', 'Level', 'Programme'], ['CSC/2024/001', 'Chioma Adeyemi', 'chioma.adeyemi@example.com', '300', 'B.Sc. Computer Science']],
    help: 'Email is the Google (Gmail) address the student signs in with. Level in hundreds (100 to 1000). Programme is optional, and decides which courses are compulsory for them.',
  },
  courses: {
    label: 'Courses',
    fields: { code: ['course code'], title: ['course title', 'name'], units: ['credit units', 'credits', 'cu'], level: [], type: ['category', 'status', 'c e o'], leader: ['module leader', 'lecturer', 'lecturer email', 'leader email'], programmes: ['programme types', 'by programme'] },
    required: ['code', 'title', 'units', 'level'],
    template: [['Code', 'Title', 'Units', 'Level', 'Type', 'Leader', 'Programmes'], ['CSC 301', 'Operating Systems', '3', '300', 'C', 'lecturer@example.edu.ng', 'B.Sc. Mathematics: E']],
    help: 'Added to the current semester. Type is C (compulsory), E (elective) or O (optional). Leader is the module leader’s email (they must already be staff here). Programmes lists different types for some programmes, e.g. “B.Sc. Mathematics: E; B.Sc. Physics: O”.',
  },
};

export async function importPage(ctx) {
  const { env, account, access, person, request, url } = ctx;
  need(access.manage, 'Only an administrator or the Head of Department can import.');
  const t = url.searchParams.get('template');
  if (KINDS[t]) return exportResponse(url.searchParams.get('format') === 'csv' ? 'csv' : 'xlsx', { filename: `erionka-${t}-template`, title: `${KINDS[t].label} import template`, subtitle: 'Keep the headings row. Delete the example row.', sheets: [{ name: KINDS[t].label, columns: KINDS[t].template[0], rows: KINDS[t].template.slice(1) }] });
  let result = null;
  if (request.method === 'POST') {
    const fd = await request.formData();
    const kind = KINDS[fd.get('kind')] ? String(fd.get('kind')) : null;
    if (!kind) throw new HttpError(400, 'Choose what to import.');
    const commit = fd.get('action') === 'import';
    let rows;
    try { rows = await rowsFromForm(fd); } catch (e) { result = { kind, error: e.message }; }
    if (rows) {
      const { records, missing, tooMany } = mapColumns(rows, KINDS[kind].fields, KINDS[kind].required);
      if (missing.length) result = { kind, error: `No headings row with ${missing.join(', ')} was found in the first 10 rows. Download the template to see the headings.` };
      else if (!records.length) result = { kind, error: 'There are no rows under the headings.' };
      else result = { kind, commit, tooMany, ...(kind === 'students' ? await importStudents(ctx, records, commit) : await importCourses(ctx, records, commit)) };
      if (commit && result.saved) await audit(env, account.id, person.id, `import.${kind}`, `${result.saved} saved, ${result.problems.length} skipped`);
    }
  }
  const section = (k) => html`<section class="card imp"><h2>${KINDS[k].label}</h2><p class="muted small">${KINDS[k].help}</p>
    <p class="small">Template: <a href="?template=${k}">Excel</a> · <a href="?template=${k}&format=csv">CSV</a></p>
    <form class="box wide" method="post" enctype="multipart/form-data"><input type="hidden" name="kind" value="${k}">
      <label>Excel (.xlsx) or CSV file<input type="file" name="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label>
      <label>Or paste rows copied from a spreadsheet (with the headings)<textarea name="paste" rows="3"></textarea></label>
      <div class="row"><button class="quiet" name="action" value="check">Check only</button><button name="action" value="import">Import</button></div></form>
    ${result && result.kind === k ? report(result) : ''}</section>`;
  return page({ title: 'Import', person, account, access, active: '/import', body: html`<h1>Import from Excel or CSV</h1>
    <p class="muted">Upload a spreadsheet to add or update many records at once. Press <b>Check only</b> first: nothing is saved, and any problem rows are listed. Marks are imported on each assessment’s mark sheet.</p>
    ${section('students')}${section('courses')}` });
}

function report(r) {
  if (r.error) return html`<div class="note err">${r.error}</div>`;
  const verb = r.commit ? 'Saved' : 'Ready to save';
  return html`<div class="note ${r.problems.length ? '' : 'ok'}"><b>${verb}: ${r.commit ? r.saved : r.ok} row${(r.commit ? r.saved : r.ok) === 1 ? '' : 's'}</b>${r.summary ? html` (${r.summary})` : ''}.
    ${r.problems.length ? html` ${r.problems.length} row${r.problems.length === 1 ? '' : 's'} ${r.commit ? 'skipped' : 'to fix'}:` : ''}${r.commit ? '' : html` Nothing has been saved yet.`}
    ${r.tooMany ? html`<br>Only the first 2000 rows were read; split the file.` : ''}</div>
    ${r.problems.length ? html`<table><tr><th>Line</th><th>Row</th><th>Problem</th></tr>${r.problems.slice(0, 200).map((p) => html`<tr><td>${p.line}</td><td class="small">${p.what}</td><td class="bad">${p.why}</td></tr>`)}</table>` : ''}`;
}

// ---------------------------------------------------------------- students

async function importStudents(ctx, records, commit) {
  const { env, account, person } = ctx;
  const problems = [], good = [];
  const seenEmail = new Set(), seenMatric = new Set();
  for (const r of records) {
    const what = `${r.matric || ''} ${r.name || ''}`.trim();
    const email = String(r.email || '').toLowerCase(), matric = String(r.matric || '').toUpperCase().replace(/\s+/g, '').slice(0, 30), level = parseLevel(r.level);
    const why = !matric ? 'Matric number is empty.' : !r.name ? 'Name is empty.' : !EMAIL.test(email) ? 'Email is not a valid address.' : !level ? 'Level must be in hundreds, from 100 to 1000.'
      : seenEmail.has(email) ? 'This email appears twice in the file.' : seenMatric.has(matric) ? 'This matric number appears twice in the file.' : null;
    if (why) { problems.push({ line: r.line, what, why }); continue; }
    seenEmail.add(email); seenMatric.add(matric);
    good.push({ line: r.line, what, email, matric, level, name: String(r.name).replace(/\s+/g, ' ').slice(0, 120), programme: cleanProgramme(r.programme) || null });
  }
  const [{ results: people }, { results: taken }] = await env.DB.batch([
    env.DB.prepare('SELECT id, email FROM people WHERE email IN (SELECT value FROM json_each(?))').bind(JSON.stringify(good.map((g) => g.email))),
    env.DB.prepare('SELECT person_id, matric FROM students WHERE account_id = ? AND matric IN (SELECT value FROM json_each(?))').bind(account.id, JSON.stringify(good.map((g) => g.matric))),
  ]);
  const idOf = new Map(people.map((p) => [p.email.toLowerCase(), p.id]));
  const matricOwner = new Map(taken.map((t) => [t.matric, t.person_id]));
  const { results: already } = await env.DB.prepare('SELECT person_id FROM students WHERE account_id = ? AND person_id IN (SELECT value FROM json_each(?))').bind(account.id, JSON.stringify([...idOf.values()])).all();
  const here = await alreadyHere(env, account.id, [...idOf.values()]);
  const { results: asked } = await env.DB.prepare("SELECT person_id FROM invites WHERE account_id = ? AND role = 'student'").bind(account.id).all();
  const invited = new Set(asked.map((a) => a.person_id));
  const enrolled = new Set(already.map((a) => a.person_id));
  let count = (await studentCount(env, account.id)) + invited.size;
  const ok = [];
  let added = 0, updated = 0;
  for (const g of good) {
    const id = idOf.get(g.email) || null;
    const owner = matricOwner.get(g.matric);
    if (owner && owner !== id) { problems.push({ line: g.line, what: g.what, why: 'That matric number already belongs to another student here.' }); continue; }
    const isNew = !id || !(enrolled.has(id) || invited.has(id));
    if (isNew && count >= account.student_cap) { problems.push({ line: g.line, what: g.what, why: `The account’s limit of ${account.student_cap} students is reached. Verify the account to raise it.` }); continue; }
    if (isNew) { count++; added++; } else updated++;
    ok.push({ ...g, id: id || `p-${randomId(9)}`, newPerson: !id, invite: Boolean(id) && !here.has(id) });
  }
  problems.sort((a, b) => a.line - b.line);
  const invites = ok.filter((o) => o.invite), direct = ok.filter((o) => !o.invite);
  const summary = `${added} new, ${updated} updated${invites.length ? `, of whom ${invites.length} already use${invites.length === 1 ? 's' : ''} Erionka and must accept on My page first` : ''}`;
  if (!commit || !ok.length) return { ok: ok.length, saved: 0, problems, summary };
  const now = nowIso();
  const stmts = [
    ...multiInsert('INSERT INTO people (id, email, name, created_at) VALUES ? ON CONFLICT (email) DO NOTHING', ok.filter((o) => o.newPerson).map((o) => [o.id, o.email, o.name, now])),
    ...multiInsert(`INSERT INTO students (account_id, person_id, matric, level, programme) VALUES ? ON CONFLICT (account_id, person_id) DO UPDATE SET matric = excluded.matric, level = excluded.level, programme = COALESCE(excluded.programme, students.programme)`,
      direct.map((o) => [account.id, o.id, o.matric, o.level, o.programme])),
    ...multiInsert('INSERT INTO invites (account_id, person_id, role, matric, level, programme, created_by, created_at) VALUES ? ON CONFLICT (account_id, person_id, role, scope) DO UPDATE SET matric = excluded.matric, level = excluded.level, programme = excluded.programme',
      invites.map((o) => [account.id, o.id, 'student', o.matric, o.level, o.programme, person.id, now])),
    ...multiInsert("INSERT OR IGNORE INTO roles (person_id, account_id, role, created_at) VALUES ?", direct.map((o) => [o.id, account.id, 'student', now])),
  ];
  await env.DB.batch(stmts.map((s) => env.DB.prepare(s)));
  return { ok: ok.length, saved: ok.length, problems, summary };
}

// ---------------------------------------------------------------- courses

async function importCourses(ctx, records, commit) {
  const { env, account } = ctx;
  const sem = await currentSemester(env, account.id);
  if (!sem) return { error: 'Set the semester dates first: courses are added to the current semester.' };
  const { results: staff } = await env.DB.prepare("SELECT DISTINCT p.id, lower(p.email) AS email FROM roles r JOIN people p ON p.id = r.person_id WHERE r.account_id = ? AND r.role != 'student'").bind(account.id).all();
  const staffBy = new Map(staff.map((s) => [s.email, s.id]));
  const problems = [], ok = [], seen = new Set();
  for (const r of records) {
    const code = String(r.code || '').toUpperCase().replace(/\s+/g, ' ').trim().replace(/^([A-Z]{2,4})(\d)/, '$1 $2').slice(0, 12);
    const what = `${code} ${r.title || ''}`.trim();
    const units = Number(r.units), level = parseLevel(r.level), type = String(r.type || 'C').trim().toUpperCase().slice(0, 1) || 'C';
    const leaderEmail = String(r.leader || '').trim().toLowerCase();
    const pt = parseProgrammeTypes(r.programmes);
    const why = !/^[A-Z]{2,4} \d{3}[A-Z]?$/.test(code) ? 'Course code should look like CSC 301.' : !r.title ? 'Title is empty.' : !(Number.isInteger(units) && units >= 1 && units <= 12) ? 'Units must be a whole number from 1 to 12.'
      : !level ? 'Level must be in hundreds, from 100 to 1000.' : !['C', 'E', 'O'].includes(type) ? 'Type must be C, E or O.'
      : leaderEmail && !staffBy.has(leaderEmail) ? `${leaderEmail} is not on the staff of this account. Add them first.` : pt.error ? pt.error : seen.has(code) ? 'This course code appears twice in the file.' : null;
    if (why) { problems.push({ line: r.line, what, why }); continue; }
    seen.add(code);
    ok.push({ code, title: String(r.title).slice(0, 120), units, level, type, leader: leaderEmail ? staffBy.get(leaderEmail) : null, programmes: r.programmes !== undefined && r.programmes !== '' ? pt.list : null });
  }
  const { results: existing } = await env.DB.prepare('SELECT code FROM courses WHERE account_id = ? AND semester_id = ?').bind(account.id, sem.id).all();
  const had = new Set(existing.map((e) => e.code));
  const summary = `${ok.filter((o) => !had.has(o.code)).length} new, ${ok.filter((o) => had.has(o.code)).length} updated, in ${sem.session_label} ${sem.name}`;
  if (!commit || !ok.length) return { ok: ok.length, saved: 0, problems, summary };
  await env.DB.batch(multiInsert(`INSERT INTO courses (account_id, semester_id, code, title, units, level, category, lecturer_id) VALUES ?
    ON CONFLICT (account_id, semester_id, code) DO UPDATE SET title = excluded.title, units = excluded.units, level = excluded.level, category = excluded.category, lecturer_id = COALESCE(excluded.lecturer_id, courses.lecturer_id)`,
  ok.map((o) => [account.id, sem.id, o.code, o.title, o.units, o.level, o.type, o.leader])).map((s) => env.DB.prepare(s)));
  // Programme types: replaced for the courses whose row gave a Programmes cell.
  const withP = ok.filter((o) => o.programmes);
  if (withP.length) {
    const { results: ids } = await env.DB.prepare('SELECT id, code FROM courses WHERE account_id = ? AND semester_id = ? AND code IN (SELECT value FROM json_each(?))').bind(account.id, sem.id, JSON.stringify(withP.map((o) => o.code))).all();
    const idOf = new Map(ids.map((i) => [i.code, i.id]));
    const rows = withP.flatMap((o) => o.programmes.map((p) => [idOf.get(o.code), account.id, p.programme, p.category]));
    await env.DB.batch([
      env.DB.prepare('DELETE FROM course_programmes WHERE account_id = ? AND course_id IN (SELECT value FROM json_each(?))').bind(account.id, JSON.stringify([...idOf.values()])),
      ...multiInsert('INSERT INTO course_programmes (course_id, account_id, programme, category) VALUES ?', rows).map((s) => env.DB.prepare(s)),
    ]);
  }
  return { ok: ok.length, saved: ok.length, problems, summary };
}
