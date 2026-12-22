// Bulk import of students and courses from a CSV file, an Excel workbook (.xlsx) or rows pasted from a
// spreadsheet. Nothing is saved until every row has been checked; the page then shows what was added,
// what was updated and which rows were skipped and why.

import { html, form, redirect, nowIso, randomId, parseLevel, HttpError } from './util.js';
import { page } from './layout.js';
import { audit, currentSemester, studentCount } from './data.js';

const need = (ok, msg = 'You do not have access to this page.') => { if (!ok) throw new HttpError(403, msg); };
const view = (ctx, title, body) => page({ title, person: ctx.person, account: ctx.account, access: ctx.access, active: '/import', body, flash: ctx.url.searchParams.get('msg') || '' });
const MAX_ROWS = 2000;

// ---------------------------------------------------------------- reading rows

// CSV or tab-separated text, with quoted fields ("a, b" and "" inside quotes).
export function parseDelimited(text) {
  const src = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const first = src.split('\n', 1)[0];
  const sep = first.includes('\t') ? '\t' : first.split(';').length > first.split(',').length ? ';' : ',';
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"' && cell === '') q = true;
    else if (ch === sep) { row.push(cell); cell = ''; } else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ''));
}

async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// The first worksheet of an .xlsx file as rows of text. Reads the zip's central directory, then
// sharedStrings.xml and the first sheet. Formulas come through as their saved values.
export async function parseXlsx(buf) {
  const b = new Uint8Array(buf), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new HttpError(400, 'This file is not an Excel workbook (.xlsx).');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = new Map();
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    files.set(dec.decode(b.subarray(p + 46, p + 46 + nlen)), { method, csize, off });
    p += 46 + nlen + xlen + clen;
  }
  const read = async (name) => {
    const f = files.get(name);
    if (!f) return null;
    const start = f.off + 30 + dv.getUint16(f.off + 26, true) + dv.getUint16(f.off + 28, true);
    const data = b.subarray(start, start + f.csize);
    if (data.length > 30e6) throw new HttpError(400, 'This workbook is too large.');
    return dec.decode(f.method === 8 ? await inflate(data) : data);
  };
  const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d))).replace(/&amp;/g, '&');
  const shared = [];
  const ss = await read('xl/sharedStrings.xml');
  if (ss) for (const m of ss.matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(unxml([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')));
  const sheetName = [...files.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort((x, y) => parseInt(x.match(/\d+/)[0], 10) - parseInt(y.match(/\d+/)[0], 10))[0];
  const sheet = sheetName ? await read(sheetName) : null;
  if (!sheet) throw new HttpError(400, 'No worksheet was found in this workbook.');
  const col = (ref) => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  const rows = [];
  for (const r of sheet.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const c of r[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = /r="([A-Z]+\d+)"/.exec(c[1])?.[1], type = /t="(\w+)"/.exec(c[1])?.[1];
      const v = /<v>([\s\S]*?)<\/v>/.exec(c[2] || '')?.[1] ?? '';
      const val = type === 's' ? shared[Number(v)] ?? '' : type === 'inlineStr' ? unxml([...(c[2] || '').matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')) : unxml(v);
      row[ref ? col(ref) : row.length] = String(val).trim();
    }
    rows.push(Array.from(row, (x) => x ?? ''));
  }
  return rows.filter((r) => r.some((x) => x !== ''));
}

async function rowsFrom(f) {
  const file = f.file;
  if (file && typeof file === 'object' && file.size) {
    if (file.size > 5e6) throw new HttpError(400, 'The file is larger than 5 MB. Split it into smaller files.');
    const buf = await file.arrayBuffer();
    const head = new Uint8Array(buf.slice(0, 2));
    return head[0] === 0x50 && head[1] === 0x4b ? parseXlsx(buf) : parseDelimited(new TextDecoder().decode(buf));
  }
  return parseDelimited(f.paste || '');
}

// Columns are found by their heading, in any order and with common spellings.
const HEADS = {
  email: /^e-?mail/, name: /^(full ?)?name|^student|^surname/, matric: /^(matric|reg|registration|student ?(no|number|id))/, level: /^level|^year/, programme: /^(programme|program|course of study|department|dept)/,
  code: /^(course ?)?code/, title: /^(course ?)?title|^course name/, units: /^(units?|credits?|cu)/, category: /^(type|category|status)/, leader: /^(module leader|leader|lecturer)/,
};
function mapHeader(row) {
  const out = {};
  row.forEach((h, i) => { const k = Object.entries(HEADS).find(([key, re]) => out[key] === undefined && re.test(h.toLowerCase().trim())); if (k) out[k[0]] = i; });
  return out;
}

// ---------------------------------------------------------------- page

export async function importPage(ctx) {
  const { env, account, access, person, request } = ctx;
  need(access.manage, 'Only an administrator or Head of Department can import.');
  if (request.method !== 'POST') return view(ctx, 'Import', importForm(account));
  const f = await form(request);
  const kind = f.kind === 'courses' ? 'courses' : 'students';
  let rows;
  try { rows = await rowsFrom(f); } catch (e) { if (e instanceof HttpError) return redirect(`/a/${account.slug}/import?msg=${encodeURIComponent('Error: ' + e.message)}`); throw e; }
  if (rows.length < 2) return redirect(`/a/${account.slug}/import?msg=${encodeURIComponent('Error: add a heading row and at least one row of data.')}`);
  if (rows.length > MAX_ROWS + 1) return redirect(`/a/${account.slug}/import?msg=${encodeURIComponent(`Error: at most ${MAX_ROWS} rows at a time.`)}`);
  const h = mapHeader(rows[0]);
  const result = kind === 'students' ? await importStudents(ctx, rows.slice(1), h) : await importCourses(ctx, rows.slice(1), h);
  if (result.error) return redirect(`/a/${account.slug}/import?msg=${encodeURIComponent('Error: ' + result.error)}`);
  await audit(env, account.id, person.id, `import.${kind}`, `${result.added} added, ${result.updated} updated, ${result.skipped.length} skipped`);
  return view(ctx, 'Import', html`<h1>Import finished</h1>
    <div class="cards"><div class="card"><div class="k">Added</div><div class="v">${result.added}</div></div><div class="card"><div class="k">Updated</div><div class="v">${result.updated}</div></div>
      <div class="card"><div class="k">Skipped</div><div class="v ${result.skipped.length ? 'bad' : ''}">${result.skipped.length}</div></div></div>
    ${result.skipped.length ? html`<h2>Skipped rows</h2><table><tr><th>Row</th><th>Why</th></tr>${result.skipped.slice(0, 200).map(([n, why]) => html`<tr><td>${n}</td><td>${why}</td></tr>`)}</table>` : ''}
    <p><a class="btn" href="/a/${account.slug}/${kind === 'students' ? 'people' : 'courses'}">See ${kind}</a> <a class="btn quiet" href="/a/${account.slug}/import">Import more</a></p>`);
}

function importForm(account) {
  return html`<h1>Import students or courses</h1>
    <p class="muted">Upload a CSV or Excel (.xlsx) file, or paste rows copied from a spreadsheet. The first row must be the headings; columns can be in any order. Rows already here are updated, not duplicated.</p>
    <form class="box wide" method="post" enctype="multipart/form-data">
      <fieldset class="how"><legend>What are you importing?</legend>
        <label class="opt"><input type="radio" name="kind" value="students" checked> <span><b>Students</b><small>Headings: email, name, matric, level, programme (programme is optional). Students sign in with Google using this email.</small></span></label>
        <label class="opt"><input type="radio" name="kind" value="courses"> <span><b>Courses</b><small>Headings: code, title, units, level, type (C, E or O), module leader email (optional). Added to the current semester.</small></span></label>
      </fieldset>
      <label>File (.csv or .xlsx, up to 5 MB)<input type="file" name="file" accept=".csv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label>
      <label>Or paste rows<textarea name="paste" rows="8" placeholder="email, name, matric, level, programme&#10;ada@student.unilag.edu.ng, Ada Eze, CSC/2025/001, 100, Computer Science"></textarea></label>
      <button>Import</button></form>
    <p class="small muted">Tip: in Excel or Google Sheets, select the cells including the heading row, copy, and paste them above.</p>`;
}

async function importStudents(ctx, rows, h) {
  const { env, account } = ctx;
  if (h.email === undefined || h.matric === undefined || h.level === undefined) return { error: 'the heading row needs email, matric and level columns (name and programme are optional).' };
  const skipped = [], good = [];
  const seenE = new Set(), seenM = new Set();
  rows.forEach((r, i) => {
    const n = i + 2;
    const email = String(r[h.email] || '').toLowerCase().trim(), matric = String(r[h.matric] || '').toUpperCase().replace(/\s+/g, ''), level = parseLevel(r[h.level]);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return skipped.push([n, 'Email address missing or not valid.']);
    if (!matric || matric.length > 30) return skipped.push([n, 'Matric number missing.']);
    if (!level) return skipped.push([n, 'Level must be in hundreds, from 100 to 1000.']);
    if (seenE.has(email) || seenM.has(matric)) return skipped.push([n, 'Repeats an email or matric number from an earlier row.']);
    seenE.add(email); seenM.add(matric);
    good.push({ n, email, matric, level, name: String(r[h.name] ?? '').replace(/\s+/g, ' ').trim().slice(0, 80) || email.split('@')[0], programme: h.programme !== undefined ? String(r[h.programme] || '').trim().slice(0, 80) || null : null });
  });
  // Look up existing people and students in a few queries, not one per row.
  const people = new Map(), byMatric = new Map(), enrolled = new Set();
  for (let i = 0; i < good.length; i += 90) {
    const part = good.slice(i, i + 90);
    const { results } = await env.DB.prepare(`SELECT id, email FROM people WHERE email IN (${part.map(() => '?').join(',')})`).bind(...part.map((g) => g.email)).all();
    for (const p of results) people.set(p.email, p.id);
  }
  const { results: st } = await env.DB.prepare('SELECT person_id, matric FROM students WHERE account_id = ?').bind(account.id).all();
  for (const s of st) { byMatric.set(s.matric.toUpperCase().replace(/\s+/g, ''), s.person_id); enrolled.add(s.person_id); }
  const cap = account.student_cap, have = await studentCount(env, account.id);
  const now = nowIso(), stmts = [];
  let added = 0, updated = 0;
  for (const g of good) {
    let pid = people.get(g.email);
    const owner = byMatric.get(g.matric);
    if (owner && owner !== pid) { skipped.push([g.n, `Matric ${g.matric} already belongs to another student.`]); continue; }
    const isNew = !pid || !enrolled.has(pid);
    if (isNew && have + added >= cap) { skipped.push([g.n, `The account's limit of ${cap} students is reached. Ask for the account to be verified to add more.`]); continue; }
    if (!pid) { pid = randomId(); people.set(g.email, pid); stmts.push(env.DB.prepare('INSERT INTO people (id, email, name, created_at) VALUES (?, ?, ?, ?)').bind(pid, g.email, g.name, now)); }
    stmts.push(env.DB.prepare(`INSERT INTO students (account_id, person_id, matric, level, programme) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (account_id, person_id) DO UPDATE SET matric = excluded.matric, level = excluded.level, programme = COALESCE(excluded.programme, students.programme)`).bind(account.id, pid, g.matric, g.level, g.programme));
    stmts.push(env.DB.prepare("INSERT OR IGNORE INTO roles (person_id, account_id, role, scope, created_at) VALUES (?, ?, 'student', '', ?)").bind(pid, account.id, now));
    enrolled.add(pid); byMatric.set(g.matric, pid);
    if (isNew) added++; else updated++;
  }
  for (let i = 0; i < stmts.length; i += 300) await env.DB.batch(stmts.slice(i, i + 300));
  skipped.sort((a, b) => a[0] - b[0]);
  return { added, updated, skipped };
}

async function importCourses(ctx, rows, h) {
  const { env, account } = ctx;
  if (h.code === undefined || h.level === undefined) return { error: 'the heading row needs code and level columns (title, units, type and module leader are optional).' };
  const sem = await currentSemester(env, account.id);
  if (!sem) return { error: 'set the semester dates first: courses are added to the current semester.' };
  const { results: staff } = await env.DB.prepare("SELECT DISTINCT p.id, lower(p.email) AS email FROM roles r JOIN people p ON p.id = r.person_id WHERE r.account_id = ? AND r.role != 'student'").bind(account.id).all();
  const staffBy = new Map(staff.map((p) => [p.email, p.id]));
  const { results: existing } = await env.DB.prepare('SELECT id, code FROM courses WHERE account_id = ? AND semester_id = ?').bind(account.id, sem.id).all();
  const have = new Map(existing.map((c) => [c.code, c.id]));
  const skipped = [], stmts = [], seen = new Set();
  let added = 0, updated = 0;
  rows.forEach((r, i) => {
    const n = i + 2;
    const raw = String(r[h.code] || '').toUpperCase().replace(/\s+/g, ' ').trim();
    const code = raw.replace(/^([A-Z]{2,4})(\d)/, '$1 $2');
    if (!/^[A-Z]{2,4} ?\d{3}[A-Z]?$/.test(code)) return skipped.push([n, 'Course code should look like CSC 301.']);
    if (seen.has(code)) return skipped.push([n, `${code} appears twice.`]);
    seen.add(code);
    const level = parseLevel(r[h.level]);
    if (!level) return skipped.push([n, 'Level must be in hundreds, from 100 to 1000.']);
    const units = h.units !== undefined && r[h.units] !== '' ? Number(r[h.units]) : 3;
    if (!(Number.isInteger(units) && units >= 1 && units <= 12)) return skipped.push([n, 'Units must be a whole number from 1 to 12.']);
    const catRaw = h.category !== undefined ? String(r[h.category] || '').trim().toUpperCase() : '';
    const category = catRaw ? ({ C: 'C', COMPULSORY: 'C', CORE: 'C', E: 'E', ELECTIVE: 'E', O: 'O', OPTIONAL: 'O', R: 'E', REQUIRED: 'C' }[catRaw] || null) : 'C';
    if (!category) return skipped.push([n, 'Type must be C, E or O (compulsory, elective, optional).']);
    let leader = null;
    if (h.leader !== undefined && r[h.leader]) { leader = staffBy.get(String(r[h.leader]).toLowerCase().trim()) || null; if (!leader) return skipped.push([n, `Module leader ${r[h.leader]} is not on the staff list. Add them under People first, or leave the column empty.`]); }
    const title = String(h.title !== undefined ? r[h.title] || '' : '').replace(/\s+/g, ' ').trim().slice(0, 120) || code;
    if (have.has(code)) {
      stmts.push(env.DB.prepare('UPDATE courses SET title = ?, units = ?, level = ?, category = ?, lecturer_id = COALESCE(?, lecturer_id) WHERE id = ? AND account_id = ?').bind(title, units, level, category, leader, have.get(code), account.id));
      updated++;
    } else {
      stmts.push(env.DB.prepare('INSERT INTO courses (account_id, semester_id, code, title, units, level, lecturer_id, category) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(account.id, sem.id, code, title, units, level, leader, category));
      added++;
    }
  });
  for (let i = 0; i < stmts.length; i += 300) await env.DB.batch(stmts.slice(i, i + 300));
  return { added, updated, skipped };
}
