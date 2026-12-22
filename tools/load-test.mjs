// Opens the busiest pages as each kind of person against a database made by tools/load-seed.mjs, on Cloudflare's local
// D1, and reports what Cloudflare would count: queries, rows read and rows written. Never run it against the live site.
// node --no-warnings tools/load-test.mjs <file> <empty working folder>
import { getPlatformProxy } from 'wrangler';
import { copyFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import worker from '../src/index.js';
import { signSession } from '../src/auth.js';

const [file, work] = process.argv.slice(2);
const open = () => getPlatformProxy({ configPath: new URL('../wrangler.toml', import.meta.url).pathname, persist: { path: work } });
let proxy = await open();
await proxy.env.DB.prepare('SELECT 1').all();
await proxy.dispose();
const folder = join(work, 'd1', 'miniflare-D1DatabaseObject');
const target = readdirSync(folder).find((f) => f.endsWith('.sqlite') && !f.startsWith('metadata'));
for (const f of readdirSync(folder)) if (f.startsWith(target)) rmSync(join(folder, f));
copyFileSync(file, join(folder, target));
proxy = await open();
const real = proxy.env.DB, c = {};
const count = (m) => { c.read += m.rows_read || 0; c.written += m.rows_written || 0; c.ms += m.duration || 0; };
const wrap = (st, sql) => ({ st, bind: (...a) => wrap(st.bind(...a.map((v) => (v === undefined ? null : v))), sql), run: () => go(st, sql), all: () => go(st, sql), first: async (col) => { const r = (await go(st, sql)).results[0] ?? null; return r && col ? r[col] : r; } });
const go = async (st, sql) => { c.queries++; const r = await st.all(); count(r.meta); c.slow.push([r.meta.rows_read, sql]); return r; };
const DB = { prepare: (sql) => wrap(real.prepare(sql), sql), batch: async (l) => { c.queries++; const rs = await real.batch(l.map((x) => x.st)); rs.forEach((r) => { count(r.meta); c.slow.push([r.meta.rows_read, '(batch)']); }); return rs; } };
const env = { DB, OWNER_EMAILS: 'hod1@dept-1.example', DEMO_MODE: '0', SESSION_SECRET: 'load-test' };
const A = '/a/dept-1', as = { student: 'dept-1-s-1', lecturer: 'dept-1-lecturer-1', hod: 'dept-2-hod-1', owner: 'dept-1-hod-1' };
const B = '/a/dept-2', live = await real.prepare("SELECT id, code, course_id FROM meetings WHERE account_id = 'dept-1' AND closes_at > ? AND course_id = 9").bind(new Date().toISOString()).first();
const pages = [['student', '/me'], ...['', '/calendar?view=timetable', '/courses', '/courses/9', '/assessments', '/attendance', '/reports', '/reports?data=1', '/notifications', '/transcript'].map((p) => ['student', A + p]),
  ['student', '/api/checkin', live.code], ...['', '/courses/9', `/meetings/${live.id}`, `/meetings/${live.id}/status`, '/assessments', '/people'].map((p) => ['lecturer', A + p]),
  ...['', '/courses', '/people', '/reports', '/reports?data=1', '/transcript', '/phones', '/joiners', '/staff'].map((p) => ['hod', B + p]), ['owner', '/owner']];
const out = [];
for (const [who, path, code] of pages) {
  Object.assign(c, { queries: 0, read: 0, written: 0, ms: 0, slow: [] });
  const headers = { cookie: `erionka_session=${await signSession(env, as[who])}`, origin: 'https://x.dev', 'content-type': 'application/json' };
  const t = performance.now();
  const res = await worker.fetch(new Request('https://x.dev' + path, code ? { method: 'POST', headers, body: JSON.stringify({ code, at: new Date().toISOString() }) } : { headers }), env);
  const size = (await res.text()).length;
  out.push({ who, path, status: res.status, queries: c.queries, read: c.read, written: c.written, dbMs: Math.round(c.ms * 10) / 10, totalMs: Math.round(performance.now() - t), kB: Math.round(size / 1e3), worst: c.slow.sort((a, b) => b[0] - a[0]).slice(0, 3) });
}
await proxy.dispose();
if (process.env.JSON_OUT) (await import('node:fs')).writeFileSync(process.env.JSON_OUT, JSON.stringify(out));
console.table(out.map(({ worst, ...r }) => r));
