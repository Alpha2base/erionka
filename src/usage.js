// Keeps the site within Cloudflare's free plan. Every database answer says how many rows it read and wrote; these are
// added up per UTC day. As a daily limit gets near, the site rests in steps, so that check-ins go on longest and
// Cloudflare never has to refuse. Storage does not reset at midnight: when it fills up, every department must save
// its backup, and may then clear the registers of finished semesters (src/deptbackup.js).
// On only where FREE_PLAN = "1" (wrangler.toml). After moving to a paid plan, set it to "0".

import { html, nowIso } from './util.js';
import { page } from './layout.js';

export const LIMITS = { reads: 5e6, writes: 1e5, requests: 1e5, bytes: 5e8 };
export const STEPS = { tell: 70, rest: 80, checkins: 90, stop: 98 };          // percent of a daily limit
export const STORE = { tell: 70, grow: 90, stop: 98 };                        // percent of the storage
const REFRESH_MS = 30e3, FLUSH_MS = 60e3, ROUND_MS = 30 * 864e5;
const today = () => nowIso().slice(0, 10);

export const percents = (u) => Object.fromEntries(Object.entries(LIMITS).map(([k, max]) => [k, (u[k] || 0) / max * 100]));
export const dailyPercent = (u) => { const p = percents(u); return Math.max(p.reads, p.writes, p.requests); };

// One per Worker instance. Others are seen when the shared count is read again, every 30 seconds.
const shared = {};
const fresh = (s, day) => Object.assign(s, { day, base: { reads: 0, writes: 0, requests: 0 }, bytes: s.bytes || 0, more: { reads: 0, writes: 0, requests: 0 }, readAt: 0, flushedAt: 0, full: false, round: s.round || null });
const total = (s) => ({ reads: s.base.reads + s.more.reads, writes: s.base.writes + s.more.writes, requests: s.base.requests + s.more.requests, bytes: s.bytes });

function counted(db, s) {
  const add = (r) => { const m = r?.meta; if (m) { s.more.reads += m.rows_read || 0; s.more.writes += m.rows_written || 0; if (m.size_after) s.bytes = m.size_after; } return r; };
  const wrap = (st) => ({
    st, bind: (...a) => wrap(st.bind(...a)), all: async () => add(await st.all()), run: async () => add(await st.run()),
    // first() does not say what it cost, so the same query is run with all().
    first: async (col) => { const row = add(await st.all()).results[0]; return row === undefined ? null : col ? row[col] : row; },
  });
  return { prepare: (sql) => wrap(db.prepare(sql)), batch: async (list) => { const rs = await db.batch(list.map((x) => x.st)); rs.forEach(add); return rs; } };
}

const FREE = /^\/(manifest\.webmanifest|icon\.svg|sw\.js|app\.js|health|checkin\/offline)$/;            // no database needed
const HEAVY = /^\/(a\/[^/]+\/(reports|transcript|import|backup)|owner\/backup)(\/|$)/;
const GROWS = /^\/(a\/[^/]+\/import|new|owner\/backup)(\/|$)/;
const CLASS = /^\/(q\/.*|checkin|api\/checkin|auth\/.*|login|logout|owner|owner\/login|me\/passkey.*|a\/[^/]+\/(meetings\/.*|devices|courses\/\d+(\/checkin|\/attendance|\/codes)?))$/;
const KEEP = /^\/(auth\/.*|logout|owner|owner\/login|a\/[^/]+\/backup(\/data)?)$/;

const LATER = 'It opens again at 00:00 UTC (1:00 am in Nigeria).';
export function refusal(request, u) {
  const path = new URL(request.url).pathname.replace(/\/+$/, '') || '/', day = dailyPercent(u), store = percents(u).bytes;
  if (FREE.test(path)) return null;
  if (u.full || day >= STEPS.stop) return `Erionka has reached what it can do in one day. ${LATER} Check-ins saved on phones are kept and sent then.`;
  if (day >= STEPS.checkins && !CLASS.test(path)) return `Erionka is nearly at its limit for today, so only class check-ins are open. ${LATER}`;
  if (day >= STEPS.rest && (HEAVY.test(path) || new URL(request.url).searchParams.has('format'))) return `Reports, transcripts, imports and backups are resting, to keep check-ins going today. ${LATER}`;
  if (request.method === 'POST' && store >= STORE.stop && !KEEP.test(path)) return 'Erionka’s storage is full, so nothing new can be saved. Heads of Department: save your backup, then clear old registers.';
  if (request.method === 'POST' && store >= STORE.grow && GROWS.test(path)) return 'Erionka’s storage is nearly full, so imports, restores and new accounts are off until departments clear old registers.';
  return null;
}
export function restPage(request, why) {
  const url = new URL(request.url), wait = String(Math.ceil((Date.parse(`${today()}T00:00:00Z`) + 864e5 - Date.now()) / 1000));
  if (url.pathname.startsWith('/api/') || /\/(data|status)$/.test(url.pathname) || url.pathname === '/owner/backup' || url.searchParams.has('data')) {
    return new Response(JSON.stringify({ ok: false, stop: true, error: why }), { status: 503, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'retry-after': wait } });
  }
  const r = page({ title: 'Resting', person: null, body: html`<h1>Resting for now</h1><p>${why}</p><p>Nothing is lost.</p>` });
  return new Response(r.body, { status: 503, headers: [...r.headers, ['retry-after', wait]] });
}

export const isLimitError = (e) => /exceeded D1|daily row|maximum DB size/i.test(String(e?.message || e));

export async function meter(env, { state = env.USAGE_STATE || shared } = {}) {
  if (env.FREE_PLAN !== '1') return null;
  const s = state, db = env.DB;
  if (s.day !== today()) fresh(s, today());
  const own = { ...env, DB: counted(db, s) };
  const refresh = async () => {
    const r = await own.DB.prepare("SELECT (SELECT value FROM settings WHERE key = 'export_round') AS round, u.* FROM (SELECT 1) LEFT JOIN usage_days u ON u.day = ?").bind(s.day).first();
    s.base = { reads: r?.reads || 0, writes: r?.writes || 0, requests: r?.requests || 0 };
    s.round = r?.round || null; s.readAt = Date.now();
    if (!s.bytes) s.bytes = r?.bytes || 0;
  };
  const save = async (now = false) => {
    const m = s.more;
    if (s.full || !(now || m.reads >= 20000 || m.writes >= 100 || m.requests >= 50 || Date.now() - s.flushedAt > FLUSH_MS)) return;
    s.flushedAt = Date.now(); s.more = { reads: 1, writes: 1, requests: 0 };   // 1 and 1: this very query
    const day = s.day;
    try {
      const { results: [r] } = await db.prepare(`INSERT INTO usage_days (day, reads, writes, requests, bytes) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (day) DO UPDATE SET reads = reads + excluded.reads, writes = writes + excluded.writes, requests = requests + excluded.requests, bytes = excluded.bytes RETURNING *`).bind(day, m.reads, m.writes, m.requests, s.bytes).all();
      if (s.day !== day) return;
      s.base = { reads: r.reads, writes: r.writes, requests: r.requests }; s.readAt = Date.now();
      await tell(own, r, s);
    } catch (e) { if (isLimitError(e)) s.full = true; else { for (const k of Object.keys(m)) s.more[k] += m[k]; console.error(e); } }
  };
  return {
    env: own, state: s, now: () => ({ ...total(s), full: s.full, round: s.round }), refresh, save,
    async check(request) {
      s.more.requests++;
      if (FREE.test(new URL(request.url).pathname)) return null;
      if (!s.full && Date.now() - s.readAt > REFRESH_MS) await refresh().catch((e) => { if (isLimitError(e)) s.full = true; else console.error(e); });
      return refusal(request, { ...total(s), full: s.full });
    },
  };
}

// Sends a notice to each owner's inbox too. Cloudflare's free plan delivers only to addresses verified in the account
// (Email Routing › Destination addresses); one that is not verified is skipped. The notice on the site is always there.
export async function emailOwners(env, body, link = '/owner?tab=usage') {
  if (!env.EMAIL || !env.MAIN_HOST) return 0;
  const owners = String(env.OWNER_EMAILS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const sent = await Promise.allSettled(owners.map(async (to) => env.EMAIL.send({ to, from: { email: `notices@${env.MAIN_HOST}`, name: 'Erionka' }, subject: 'Erionka notice', text: `${body}\n\nhttps://${env.MAIN_HOST}${link}\n` })));
  for (const r of sent) if (r.status === 'rejected') console.warn('Owner email not sent:', r.reason?.code || 'error');   // never the address
  return sent.filter((r) => r.status === 'fulfilled').length;
}
export async function tellOwner(env, body, link = '/owner?tab=usage') {
  await env.DB.prepare('INSERT INTO owner_notices (body, link, created_at) VALUES (?, ?, ?)').bind(body, link, nowIso()).run();
  await emailOwners(env, body, link);
}

// Tells the owner once per step each day, and asks departments for their backups when storage fills up.
async function tell(env, row, s) {
  const day = dailyPercent(row), step = [STEPS.checkins, STEPS.rest, STEPS.tell].find((x) => day >= x);
  if (step && row.told < step && (await env.DB.prepare('UPDATE usage_days SET told = ? WHERE day = ? AND told < ?').bind(step, row.day, step).run()).meta.changes) {
    await tellOwner(env, `Today’s free Cloudflare limit is ${step}% used. ${step === STEPS.tell ? 'Nothing is paused yet.' : step === STEPS.rest ? 'Reports, imports and backups are paused until 00:00 UTC.' : 'Only class check-ins are open until 00:00 UTC.'}`);
  }
  if (percents(row).bytes >= STORE.tell && (!s.round || Date.now() - Date.parse(s.round) > ROUND_MS)) await startRound(env, s, 'Storage is over 70% full');
}

// A round: from now on, heads and administrators must save their department's backup before they carry on.
export async function startRound(env, s, why) {
  const at = nowIso(), before = new Date(Date.now() - 6e4).toISOString();
  const r = await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('export_round', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value WHERE value < ?").bind(at, before).run();
  if (!r.meta.changes) return;   // another copy of the Worker has just done it
  if (s) s.round = at;
  await env.DB.prepare(`INSERT INTO notifications (account_id, person_id, kind, body, link, created_at)
      SELECT DISTINCT r.account_id, r.person_id, 'backup', 'Save your department’s backup now. Other management pages open again once it is saved.', '/a/' || a.slug || '/backup', ?
      FROM accounts a JOIN roles r ON r.account_id = a.id AND r.role IN ('admin', 'hod') WHERE a.demo = 0`).bind(at).run();
  await tellOwner(env, `${why}. Every department was asked to save its backup. See who has not, and save it for them.`);
}

// This department still owes a backup in the current round.
export const owes = (account, round) => !!round && !account.demo && account.created_at < round && (account.exported_at || '') < round;
// What a head can still open while the backup is owed: the backup itself, notices, and running a class.
export const openWhileOwed = (rest) => /^\/(backup(\/data)?|notifications|meetings\/.*|devices|courses\/\d+(\/.*)?)$/.test(rest);

// ---------------------------------------------------------------- clearing old registers, a little every hour

const OLD = `m.account_id = ? AND m.closes_at < ? AND m.course_id IN (SELECT c.id FROM courses c JOIN semesters s ON s.id = c.semester_id WHERE c.account_id = ? AND s.results_due < ?)`;
export const oldMeetings = (env, accountId, before) => env.DB.prepare(`SELECT COUNT(*) AS n FROM meetings m WHERE ${OLD}`).bind(accountId, before, accountId, today()).first('n');

export async function hourly(env, { state } = {}) {
  const use = await meter(env, state ? { state } : {});
  if (!use) return;
  env = use.env;
  await use.refresh();
  // Deleting counts as writing, so only spare writes are used: up to 60% of the day's limit, 80% in its last hour.
  const upTo = (new Date().getUTCHours() === 23 ? 0.8 : 0.6) * LIMITS.writes;
  await env.DB.prepare('DELETE FROM tries WHERE at < ?').bind(Date.now() - 2 * 864e5).run();
  const { results: waiting } = await env.DB.prepare('SELECT id, slug, name, clear_before FROM accounts WHERE clear_before IS NOT NULL ORDER BY clear_before').all();
  let left = 12;
  for (const a of waiting) {
    for (; left > 0 && use.now().writes < upTo && dailyPercent(use.now()) < STEPS.rest; left--) {
      const { results } = await env.DB.prepare(`SELECT m.id FROM meetings m WHERE ${OLD} ORDER BY m.id LIMIT 10`).bind(a.id, a.clear_before, a.id, today()).all();
      if (!results.length) {
        await env.DB.batch([env.DB.prepare('UPDATE accounts SET clear_before = NULL WHERE id = ?').bind(a.id),
          env.DB.prepare(`INSERT INTO notifications (account_id, person_id, kind, body, link, created_at) SELECT DISTINCT account_id, person_id, 'backup', 'The old registers you asked to clear are gone from Erionka. They are in the backup you saved.', ?, ? FROM roles WHERE account_id = ? AND role IN ('admin', 'hod')`).bind(`/a/${a.slug}/backup`, nowIso(), a.id)]);
        await tellOwner(env, `${a.name}: old registers cleared.`);
        break;
      }
      // Whole classes at a time, so attendance percentages never count a class whose register is gone.
      const ids = JSON.stringify(results.map((m) => m.id));
      await env.DB.batch(['spot_checks WHERE meeting_id', 'checkins WHERE meeting_id', 'meetings WHERE id'].map((t) => env.DB.prepare(`DELETE FROM ${t} IN (SELECT value FROM json_each(?)) AND account_id = ?`).bind(ids, a.id)));
    }
  }
  await use.save(true);
}
