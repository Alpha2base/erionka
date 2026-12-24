// Backup, for the platform owner: the whole site as one zip file, and putting such a file back.
// The browser (public/backup.js) does the zipping and unzipping and moves the rows in small pieces, so that no single
// request is large, whatever the size of the site. Nothing here ever deletes real data: a restore only adds missing
// records, and changes existing ones when the owner asks for that.

import { html, raw, json, nowIso, randomId, HttpError } from './util.js';
import { isOwner } from './auth.js';
import { audit } from './data.js';

// Every table, parents before children. Left out: checkin_nonces (only stops a signed check-in being replayed), usage_days, owner_notices and tries (about this copy of the site).
export const TABLES = ['settings', 'accounts', 'people', 'roles', 'students', 'join_requests', 'consents', 'invites', 'semesters', 'events', 'venues', 'courses', 'course_staff', 'course_programmes', 'slots', 'registrations',
  'devices', 'passkeys', 'phone_requests', 'meetings', 'checkins', 'spot_checks', 'materials', 'assessments', 'questions', 'submissions', 'notifications', 'audit'];
// Whoever has the sign-in key could sign in as anyone, so it never leaves the site and is never taken from a file.
const PRIVATE_SETTINGS = ['session_secret', 'site_id', 'export_round'];
const PERSON = new Set(['person_id', 'lecturer_id', 'created_by', 'decided_by', 'marked_by', 'approved_by', 'revoked_by', 'picked_by', 'moderation_by', 'moderated_by']);
const PAGE = 1000, MOST = 1000;

export async function siteId(env) {
  const get = () => env.DB.prepare("SELECT value FROM settings WHERE key = 'site_id'").first('value');
  const have = await get();
  if (have) return have;
  await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('site_id', ?)").bind(randomId(16)).run();
  return get();
}
const columnsOf = async (env, table) => (await env.DB.prepare(`SELECT name, pk FROM pragma_table_info('${table}') ORDER BY cid`).all()).results;

// Never in a file. QR secrets: left out as a column, so a restore never blanks the one an open class is using. The rest is about this site's own backups.
const STAYS = { meetings: ['secret'], accounts: ['exported_at', 'clear_before'], people: ['sessions_from'] };
export const exportColumns = async (env, table) => (await columnsOf(env, table)).map((c) => c.name).filter((c) => !STAYS[table]?.includes(c));

export function backupPanel() {
  return html`<div id="backup"><p>Save everything on Erionka as one zip file, or put a saved file back. Only the platform owner can do this.</p>
    <div class="grid2"><section class="card"><h2>Download the whole site</h2>
      <p>Every account, person, course, register, mark and message. Files that lecturers linked to stay where they are (Google Drive and so on).</p>
      <p class="note">The file holds the personal details and marks of real students. Keep it somewhere private, and delete old copies.</p>
      <p><button type="button" id="bk-save">Download zip</button></p></section>
    <section class="card"><h2>Upload a backup</h2>
      <p>Use a zip file made on this page or on a department’s Backup page, from this site, or for a new site with no accounts yet. Nothing on the site is deleted.</p>
      <p class="note">Only upload a file you trust: someone could have changed what is inside.</p>
      <form id="bk-form"><label>Backup file<input type="file" id="bk-file" accept=".zip,application/zip" required></label>
        <fieldset style="margin:12px 0"><legend>If a record is already here</legend>
          <label class="check"><input type="radio" name="mode" value="add" checked> Keep it, and only add what is missing</label>
          <label class="check"><input type="radio" name="mode" value="replace"> Change it back to the backup (newer marks and edits are lost)</label></fieldset>
        <label>Type RESTORE to confirm<input id="bk-sure" autocomplete="off" required pattern="RESTORE"></label>
        <p><button>Upload and restore</button></p></form></section></div>
    <div id="bk-status" role="status" hidden><p id="bk-text"></p><progress id="bk-bar" max="${TABLES.length}" value="0" aria-label="Progress"></progress></div>
    <div id="bk-notes"></div>
    <noscript><p class="note">This page needs JavaScript.</p></noscript></div>${raw('<script type="module" src="/backup.js"></script>')}`;
}

export async function backupApi(ctx) {
  const { env, person, request, url } = ctx;
  if (!person || !isOwner(env, person)) throw new HttpError(403, 'Only the platform owner can open this.');
  if (request.method === 'GET') {
    const table = url.searchParams.get('table');
    if (!table) {
      await audit(env, null, person.id, 'site.export');
      return json({ tables: TABLES, site: await siteId(env), at: nowIso() });
    }
    if (!TABLES.includes(table)) throw new HttpError(400, 'Unknown table.');
    const cols = await exportColumns(env, table);
    const { results } = await env.DB.prepare(`SELECT rowid AS _at, ${cols.join(', ')} FROM ${table} WHERE rowid > ? ORDER BY rowid LIMIT ${PAGE}`).bind(Number(url.searchParams.get('after')) || 0).all();
    const rows = results.filter((r) => table !== 'settings' || !PRIVATE_SETTINGS.includes(r.key)).map((r) => cols.map((c) => r[c]));
    return json({ columns: cols, rows, next: results.length === PAGE ? results.at(-1)._at : null });
  }

  let b;
  try { b = await request.json(); } catch { b = null; }
  if (!b || typeof b !== 'object') throw new HttpError(400, 'Bad request');
  if (b.start) return json(await start(env, person, b));
  if (b.finish) { await audit(env, null, person.id, 'site.restore', `finished: ${Number(b.changed) || 0} records`); return json({ ok: true }); }
  const mode = b.mode === 'replace' && !(b.account && b.table === 'people') ? 'replace' : 'add';
  if (!TABLES.includes(b.table) || !Array.isArray(b.columns) || !Array.isArray(b.rows) || b.rows.length > MOST) throw new HttpError(400, 'Bad request');
  if (b.site !== await siteId(env)) throw new HttpError(409, 'This backup is from another site.');
  const info = await columnsOf(env, b.table), known = new Set(info.map((c) => c.name));
  if (!b.columns.length || new Set(b.columns).size !== b.columns.length || !b.columns.every((c) => known.has(c))) throw new HttpError(400, 'This backup was made by a newer version of Erionka.');
  // Someone who already signed in here under the same email keeps the id they have here.
  const people = new Map(Object.entries(b.people && typeof b.people === 'object' ? b.people : {}));
  const swap = b.columns.map((c) => PERSON.has(c));
  let rows = b.rows.filter((r) => Array.isArray(r) && r.length === b.columns.length).map((r) => r.map((v, i) => (v !== null && typeof v === 'object' ? null : swap[i] && people.has(v) ? people.get(v) : v)));
  if (b.table === 'settings') rows = rows.filter((r) => !PRIVATE_SETTINGS.includes(r[b.columns.indexOf('key')]));
  // A department's file changes that department only, and never the details of people already here.
  const only = typeof b.account === 'string' ? b.account : null;
  if (only) {
    const own = b.columns.indexOf(b.table === 'accounts' ? 'id' : 'account_id');
    if (own < 0 && b.table !== 'people') throw new HttpError(400, 'Bad request');
    if (own >= 0) rows = rows.filter((r) => r[own] === only);
  }
  const moved = {};
  if (b.table === 'people') {
    const id = b.columns.indexOf('id'), email = b.columns.indexOf('email');
    const { results } = await env.DB.prepare('SELECT id, email FROM people WHERE email IN (SELECT value FROM json_each(?))').bind(JSON.stringify(rows.map((r) => r[email]))).all();
    const here = new Map(results.map((p) => [p.email, p.id]));
    rows = rows.filter((r) => { const own = here.get(r[email]); if (own && own !== r[id]) { moved[r[id]] = own; return false; } return true; });
  }
  const pk = info.filter((c) => c.pk).map((c) => c.name), rest = b.columns.filter((c) => !pk.includes(c));
  const upsert = mode === 'replace' && rest.length ? `ON CONFLICT (${pk.join(', ')}) DO UPDATE SET ${rest.map((c) => `${c} = excluded.${c}`).join(', ')}` : '';
  try {
    const r = await env.DB.prepare(`INSERT OR IGNORE INTO ${b.table} (${b.columns.join(', ')}) SELECT ${b.columns.map((c, i) => (b.table === 'checkins' && c === 'passkey_id' ? `(SELECT id FROM passkeys WHERE id = json_extract(value, '$[${i}]'))` : `json_extract(value, '$[${i}]')`)).join(', ')} FROM json_each(?) WHERE true ${upsert}`).bind(JSON.stringify(rows)).run();
    return json({ ok: true, changed: r.meta.changes, moved });
  } catch (e) {
    // The browser sends the same rows again in halves, until it knows which one cannot be stored.
    const why = String(e.message || e);
    if (/FOREIGN KEY/i.test(why)) return json({ ok: false, error: 'It belongs to a record that is not on this site.' }, 422);
    if (/limit/i.test(why)) return json({ ok: false, stop: true, error: 'Cloudflare’s limit for today is reached. Upload the same file again tomorrow: it carries on from there.' }, 429);
    throw e;
  }
}

// A backup goes back to the site it came from, or to a site with no accounts yet. Two sites with accounts of their own
// number their records alike, so mixing them would attach marks to the wrong people.
async function start(env, person, b) {
  // What comes back must not be cleared again.
  await env.DB.prepare('UPDATE accounts SET clear_before = NULL WHERE clear_before IS NOT NULL').run();
  if (typeof b.site !== 'string' || !/^[\w-]{8,64}$/.test(b.site)) throw new HttpError(400, 'This is not an Erionka backup.');
  if (b.site !== await siteId(env)) {
    if (await env.DB.prepare('SELECT 1 FROM accounts WHERE demo = 0 LIMIT 1').first()) throw new HttpError(409, 'This backup is from another site, and this site already has accounts. Nothing was changed.');
    // Only the made-up demo department can be here. It is cleared, and comes back with the backup or on the next visit to /demo.
    await env.DB.batch([env.DB.prepare('DELETE FROM checkin_nonces'), ...TABLES.slice().reverse().filter((t) => t !== 'settings').map((t) => env.DB.prepare(`DELETE FROM ${t}${t === 'people' ? " WHERE id LIKE 'demo-%'" : ''}`)),
      env.DB.prepare("UPDATE settings SET value = ? WHERE key = 'site_id'").bind(b.site)]);
  } else await audit(env, null, person.id, 'site.restore', b.mode === 'replace' ? 'started: replace' : 'started: add');
  return { ok: true, tables: TABLES };
}
