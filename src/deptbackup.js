// A department's own backup, for its heads and administrators (and the platform owner): /a/<slug>/backup.
// Only that department's records, never another's. Putting a file back is done by the owner (src/backup.js).

import { html, raw, json, nowIso, HttpError } from './util.js';
import { page } from './layout.js';
import { audit } from './data.js';
import { siteId, exportColumns } from './backup.js';
import { fmtDate } from './util.js';
import { oldMeetings, owes } from './usage.js';

const PAGE = 1000, CLASSES = 10;
// Left out: other people's notices, the audit trail, and phones and passkeys, which belong to the person and not to a department.
export const DEPT_TABLES = ['accounts', 'people', 'roles', 'students', 'join_requests', 'semesters', 'events', 'venues', 'courses', 'course_staff', 'course_programmes', 'slots', 'registrations',
  'meetings', 'checkins', 'spot_checks', 'materials', 'assessments', 'questions', 'submissions'];
const PEOPLE = ['id', 'email', 'name', 'created_at'];
// How to walk each table in steps that follow an index: [from and where (binds the account), the columns to walk by].
const WALK = {
  accounts: ['accounts t WHERE t.id = ?', ['t.rowid']],
  people: ['people t WHERE t.id IN (SELECT person_id FROM roles WHERE account_id = ?1 UNION SELECT person_id FROM students WHERE account_id = ?1 UNION SELECT person_id FROM registrations WHERE account_id = ?1 UNION SELECT lecturer_id FROM courses WHERE account_id = ?1)', ['t.id']],
  registrations: ['registrations t WHERE t.account_id = ?', ['t.person_id', 't.course_id']],
  submissions: ['submissions t WHERE t.account_id = ?', ['t.person_id', 't.id']],
};

export async function deptBackupData(ctx) {
  const { env, account, access, person, request, url } = ctx;
  if (!access.manage) throw new HttpError(403, 'Only administrators and Heads of Department can save this backup.');
  if (request.method === 'GET') {
    const table = url.searchParams.get('table');
    if (!table) return json({ tables: DEPT_TABLES, site: await siteId(env), at: nowIso(), account: { id: account.id, slug: account.slug, name: account.name } });
    if (!DEPT_TABLES.includes(table)) throw new HttpError(400, 'Unknown table.');
    const cols = table === 'people' ? PEOPLE : await exportColumns(env, table);
    if (table === 'checkins' || table === 'spot_checks') {
      // Ten classes at a time, by class number (the plus sign keeps to that order): reads each register once.
      const { results: ids } = await env.DB.prepare(`SELECT id FROM meetings WHERE id > ? AND +account_id = ? ORDER BY id LIMIT ${CLASSES}`).bind(Number(url.searchParams.get('after')) || 0, account.id).all();
      const { results } = await env.DB.prepare(`SELECT ${cols.join(', ')} FROM ${table} WHERE meeting_id IN (SELECT value FROM json_each(?)) AND +account_id = ?`).bind(JSON.stringify(ids.map((m) => m.id)), account.id).all();
      return json({ columns: cols, rows: results.map((r) => cols.map((c) => r[c])), next: ids.length === CLASSES ? ids.at(-1).id : null });
    }
    const [from, by] = WALK[table] || [`${table} t WHERE t.account_id = ?`, ['t.rowid']];
    let after = [];
    try { after = JSON.parse(url.searchParams.get('after') || '0') || []; } catch { throw new HttpError(400, 'Bad request'); }
    if (!Array.isArray(after) || (after.length && after.length !== by.length)) throw new HttpError(400, 'Bad request');
    const step = after.length ? `AND (${by.join(', ')}) > (${by.map((_, i) => `?${i + 2}`).join(', ')})` : '';
    const { results } = await env.DB.prepare(`SELECT ${cols.map((c) => `t.${c}`).join(', ')}, ${by.map((c, i) => `${c} AS _k${i}`).join(', ')} FROM ${from.replace(/\?(?!\d)/, '?1')} ${step} ORDER BY ${by.join(', ')} LIMIT ${PAGE}`)
      .bind(account.id, ...after).all();
    const last = results.at(-1);
    return json({ columns: cols, rows: results.map((r) => cols.map((c) => r[c])), next: results.length === PAGE ? JSON.stringify(by.map((_, i) => last[`_k${i}`])) : null });
  }
  let b;
  try { b = await request.json(); } catch { b = null; }
  if (b?.saved) {
    // The time the download began: anything newer is not in the file.
    const at = Date.parse(b.saved);
    if (Number.isNaN(at) || at > Date.now() || at < Date.now() - 6 * 36e5) throw new HttpError(400, 'Bad request');
    await env.DB.prepare('UPDATE accounts SET exported_at = ? WHERE id = ?').bind(new Date(at).toISOString(), account.id).run();
    await audit(env, account.id, person.id, 'account.export', `${Number(b.records) || 0} records`);
    return json({ ok: true });
  }
  if (b?.clear === 'CLEAR') {
    if (!account.exported_at || Date.parse(account.exported_at) < Date.now() - 7 * 864e5) return json({ ok: false, error: 'Save the backup first: the last one is more than 7 days old.' }, 409);
    await env.DB.prepare('UPDATE accounts SET clear_before = exported_at WHERE id = ?').bind(account.id).run();
    await audit(env, account.id, person.id, 'account.clear', `registers before ${account.exported_at}`);
    return json({ ok: true });
  }
  if (b?.keep) {
    await env.DB.prepare('UPDATE accounts SET clear_before = NULL WHERE id = ?').bind(account.id).run();
    await audit(env, account.id, person.id, 'account.clear', 'stopped');
    return json({ ok: true });
  }
  throw new HttpError(400, 'Bad request');
}

export async function deptBackupPage(ctx) {
  const { env, account, access, person, usage, url } = ctx;
  if (!access.manage) throw new HttpError(403, 'Only administrators and Heads of Department can open this page.');
  const old = await oldMeetings(env, account.id, account.clear_before || account.exported_at || nowIso());
  const saved = account.exported_at && Date.parse(account.exported_at) > Date.now() - 7 * 864e5;
  return page({ title: 'Backup', person, account, access, active: '/backup', flash: url.searchParams.get('msg') || '', body: html`<h1>Backup</h1>
    ${owes(account, usage?.round) ? html`<div class="note err"><b>Save your department’s backup to carry on.</b> Erionka needs every department to save its records now. Your other pages open again as soon as it is done. Running a class still works.</div>` : ''}
    <div id="backup" data-api="/a/${account.slug}/backup/data" data-name="${account.slug}"><div class="grid2"><section class="card"><h2>1. Save the department’s records</h2>
      <p>One zip file: Excel-ready lists of students, attendance and marks, and a full copy that can be put back. Files on Google Drive and so on stay where they are.</p>
      <p class="muted">Last saved: ${account.exported_at ? fmtDate(account.exported_at.slice(0, 10)) : 'never'}</p>
      <p class="note">The file holds the personal details and marks of real students. Keep it somewhere private, and delete old copies.</p>
      <p><button type="button" id="bk-save">Download zip</button></p></section>
    <section class="card"><h2>2. Clear old registers</h2>
      ${account.clear_before ? html`<p><b>Clearing.</b> ${old} ${old === 1 ? 'class is' : 'classes are'} left. A few go every hour; it can take days.</p><p><button type="button" class="quiet" id="bk-keep">Stop clearing</button></p>`
        : !old ? html`<p class="muted">Nothing to clear: no classes from finished semesters.</p>`
        : html`<p>Frees space by deleting the attendance registers of finished semesters: ${old} ${old === 1 ? 'class' : 'classes'}. Marks, transcripts, courses and people stay.</p>
        <p class="note">Attendance for those semesters will no longer show on Erionka, for you or for students. It will be only in your zip file. Open the file and check it first. Only the platform owner can put it back.</p>
        ${saved ? html`<form id="bk-clear"><label>Type CLEAR to confirm<input id="bk-sure" autocomplete="off" required pattern="CLEAR"></label><p><button>Clear old registers</button></p></form>` : html`<p class="muted">Save the backup first.</p>`}`}</section></div>
    <div id="bk-status" role="status" hidden><p id="bk-text"></p><progress id="bk-bar" max="${DEPT_TABLES.length}" value="0" aria-label="Progress"></progress></div><div id="bk-notes"></div>
    <noscript><p class="note">This page needs JavaScript.</p></noscript></div>${raw('<script type="module" src="/backup.js"></script>')}
    <p class="muted">To put a backup back, send the file to the platform owner.</p>` });
}
