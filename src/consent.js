// People decide which departments they belong to.
//
// A department can type any email address. Someone who already uses Erionka gets an invite, and nothing about them is
// shown until they accept. Someone new is added at once under the details the department typed, but until they accept,
// the department cannot see a phone number they save, or approve, cancel or look into their check-in phone.

import { html, form, redirect, nowIso } from './util.js';
import { audit, studentCount } from './data.js';
import { ROLE_LABELS } from './roles.js';

export const hasConsent = async (env, accountId, personId) => Boolean(await env.DB.prepare('SELECT 1 FROM consents WHERE account_id = ? AND person_id = ?').bind(accountId, personId).first());
export const consentStmt = (env, accountId, personId) => env.DB.prepare('INSERT OR IGNORE INTO consents (account_id, person_id, at) VALUES (?, ?, ?)').bind(accountId, personId, nowIso());

// Of these people, the ones who already belong to the account (so another role needs no new invite).
export async function alreadyHere(env, accountId, ids) {
  const { results } = await env.DB.prepare('SELECT person_id FROM consents WHERE account_id = ?1 AND person_id IN (SELECT value FROM json_each(?2)) UNION SELECT person_id FROM roles WHERE account_id = ?1 AND person_id IN (SELECT value FROM json_each(?2))')
    .bind(accountId, JSON.stringify(ids)).all();
  return new Set(results.map((r) => r.person_id));
}

// Allows `max` of something for each person within `ms`. Counting after writing means requests sent together cannot slip through.
export async function tooMany(env, personId, what, max, ms, now = Date.now()) {
  const r = await env.DB.prepare('INSERT INTO tries (person_id, what, at) VALUES (?, ?, ?)').bind(personId, what, now).run();
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM tries WHERE person_id = ? AND what = ? AND at > ?').bind(personId, what, now - ms).first('n');
  if (n <= max) return false;
  await env.DB.prepare('DELETE FROM tries WHERE rowid = ?').bind(r.meta.last_row_id).run();   // a refused try does not make the wait longer
  return true;
}

// ---------------------------------------------------------------- My page

export async function waitingFor(ctx) {
  const { env, person } = ctx;
  const demo = ctx.demo ? 1 : 0;
  const [inv, added] = await env.DB.batch([
    env.DB.prepare('SELECT i.*, a.name, a.institution, a.verified FROM invites i JOIN accounts a ON a.id = i.account_id WHERE i.person_id = ? AND (a.demo = 0 OR ?) ORDER BY i.id LIMIT 50').bind(person.id, demo),
    env.DB.prepare(`SELECT a.id, a.name, a.institution, a.verified, GROUP_CONCAT(r.role) AS roles FROM roles r JOIN accounts a ON a.id = r.account_id
      WHERE r.person_id = ? AND (a.demo = 0 OR ?) AND NOT EXISTS (SELECT 1 FROM consents c WHERE c.account_id = a.id AND c.person_id = r.person_id) GROUP BY a.id ORDER BY a.name LIMIT 50`).bind(person.id, demo),
  ]);
  const where = (a) => html`<b>${a.name}</b>${a.institution ? html` <span class="muted">· ${a.institution}</span>` : ''}${a.verified ? '' : html` <span class="tag">not verified</span>`}`;
  const buttons = (name, id, no) => html`<form class="inline" method="post" action="/me/departments"><input type="hidden" name="${name}" value="${id}"><button name="action" value="accept">Accept</button> <button class="quiet" name="action" value="refuse">${no}</button></form>`;
  if (!inv.results.length && !added.results.length) return '';
  return html`<h2>Waiting for your answer</h2><p class="muted">Accept only a department you know. After you accept, its staff can see your phone number if you save one, and can help you change your check-in phone.</p>
    <table><tr><th>Department</th><th>As</th><th><span class="vh">Actions</span></th></tr>
    ${inv.results.map((i) => html`<tr><td>${where(i)}</td><td>${ROLE_LABELS[i.role] || i.role}${i.scope ? ` (${i.scope} level)` : ''}${i.matric ? ` · ${i.matric}` : ''}</td><td>${buttons('invite', i.id, 'Refuse')}</td></tr>`)}
    ${added.results.map((a) => html`<tr><td>${where(a)}</td><td>${a.roles.split(',').map((r) => ROLE_LABELS[r] || r).join(', ')}</td><td>${buttons('account', a.id, 'I am not in this')}</td></tr>`)}</table>`;
}

// POST /me/departments: accept or refuse.
export async function answerDepartment(ctx) {
  const { env, person, request } = ctx;
  if (!person) return redirect('/login?next=/me');
  const f = await form(request);
  const back = (m) => redirect('/me?msg=' + encodeURIComponent(m));
  const yes = f.action === 'accept';
  if (f.invite) {
    const i = await env.DB.prepare('SELECT i.*, a.name, a.student_cap FROM invites i JOIN accounts a ON a.id = i.account_id WHERE i.id = ? AND i.person_id = ?').bind(Number(f.invite), person.id).first();
    if (!i) return back('Error: that invitation is no longer open.');
    const gone = env.DB.prepare('DELETE FROM invites WHERE id = ?').bind(i.id);
    if (!yes) {
      await gone.run();
      await audit(env, i.account_id, person.id, 'invite.refuse', i.role);
      return back('Refused. The department was not given your details.');
    }
    const add = [];
    if (i.role === 'student') {
      const taken = await env.DB.prepare('SELECT 1 FROM students WHERE account_id = ? AND matric = ? AND person_id <> ?').bind(i.account_id, i.matric, person.id).first();
      if (taken) return back('Error: that matric number is already used by another student there. See the department.');
      if ((await studentCount(env, i.account_id)) >= i.student_cap) return back('Error: this department has reached its student limit. See the department.');
      add.push(env.DB.prepare('INSERT INTO students (account_id, person_id, matric, level, programme) VALUES (?, ?, ?, ?, ?) ON CONFLICT (account_id, person_id) DO UPDATE SET matric = excluded.matric, level = excluded.level, programme = COALESCE(excluded.programme, students.programme)')
        .bind(i.account_id, person.id, i.matric, i.level, i.programme));
    }
    await env.DB.batch([...add,
      env.DB.prepare('INSERT OR IGNORE INTO roles (person_id, account_id, role, scope, created_at) VALUES (?, ?, ?, ?, ?)').bind(person.id, i.account_id, i.role, i.scope, nowIso()),
      consentStmt(env, i.account_id, person.id), gone]);
    await audit(env, i.account_id, person.id, 'invite.accept', i.role);
    return back(`You are now in ${i.name}.`);
  }
  const a = await env.DB.prepare('SELECT a.id, a.name FROM accounts a WHERE a.id = ? AND EXISTS (SELECT 1 FROM roles r WHERE r.account_id = a.id AND r.person_id = ?)').bind(String(f.account || ''), person.id).first();
  if (!a || (await hasConsent(env, a.id, person.id))) return back('Error: that was already answered.');
  if (yes) {
    await consentStmt(env, a.id, person.id).run();
    await audit(env, a.id, person.id, 'department.accept');
    return back(`Accepted. You are in ${a.name}.`);
  }
  await env.DB.batch(['registrations', 'students', 'roles'].map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE account_id = ? AND person_id = ?`).bind(a.id, person.id)));
  await audit(env, a.id, person.id, 'department.refuse');
  return back(`You were removed from ${a.name}.`);
}
