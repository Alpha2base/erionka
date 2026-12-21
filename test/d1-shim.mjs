// Minimal D1-compatible wrapper over node:sqlite, for tests only. Counts queries so tests can check the free-plan limit.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';

class Stmt {
  constructor(d1, sql, args = []) { this.d1 = d1; this.sql = sql; this.args = args; }
  bind(...a) { return new Stmt(this.d1, this.sql, a.map((v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v))); }
  _p() { this.d1.queries++; return this.d1.raw.prepare(this.sql); }
  async all() { return { results: this._p().all(...this.args).map((r) => ({ ...r })), success: true }; }
  async first(col) { const r = this._p().get(...this.args); if (!r) return null; return col ? r[col] : { ...r }; }
  async run() { const r = this._p().run(...this.args); return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; }
}

export function makeD1() {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON');
  const dir = new URL('../migrations/', import.meta.url);
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) raw.exec(readFileSync(new URL(f, dir), 'utf8'));
  const d1 = {
    raw,
    queries: 0,
    prepare: (sql) => new Stmt(d1, sql),
    batch: async (stmts) => {
      raw.exec('BEGIN');
      try { const out = []; for (const s of stmts) out.push(/^\s*(SELECT|WITH)\b/i.test(s.sql) ? await s.all() : await s.run()); raw.exec('COMMIT'); return out; } catch (e) { raw.exec('ROLLBACK'); throw e; }
    },
    exec: async (sql) => { raw.exec(sql); return { count: 1 }; },
  };
  return d1;
}
