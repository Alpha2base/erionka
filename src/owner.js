// Platform owner console: every account, verification, and usage at a glance.

import { html, form, redirect, nowIso, fmtDate, HttpError } from './util.js';
import { page } from './layout.js';
import { isOwner } from './auth.js';
import { audit } from './data.js';
import { platformPrivacy, platformPrivacyForm } from './settings.js';

export async function ownerConsole(ctx) {
  const { env, person, request, url } = ctx;
  if (!isOwner(env, person)) throw new HttpError(403, 'Owner console: only the platform owner can open this.');
  if (request.method === 'POST') {
    const f = await form(request);
    const acc = await env.DB.prepare('SELECT * FROM accounts WHERE id = ?').bind(f.account_id).first();
    if (!acc) return redirect('/owner?msg=' + encodeURIComponent('Error: account not found.'));
    if (f.action === 'verify') {
      const cap = Math.max(Number(f.cap) || 1000, 50);
      await env.DB.prepare('UPDATE accounts SET verified = 1, student_cap = ? WHERE id = ?').bind(cap, acc.id).run();
      await audit(env, acc.id, person.id, 'account.verify', `cap ${cap} at ${nowIso()}`);
      return redirect('/owner?msg=' + encodeURIComponent(`${acc.name} verified, limit ${cap} students.`));
    }
    if (f.action === 'unverify') {
      await env.DB.prepare('UPDATE accounts SET verified = 0, student_cap = 50 WHERE id = ?').bind(acc.id).run();
      await audit(env, acc.id, person.id, 'account.unverify');
      return redirect('/owner?msg=' + encodeURIComponent(`${acc.name} set back to unverified.`));
    }
    return redirect('/owner');
  }
  const { results } = await env.DB.prepare(`SELECT a.*, (SELECT COUNT(*) FROM roles r WHERE r.account_id = a.id AND r.role = 'student') AS students,
      (SELECT p.email FROM roles r JOIN people p ON p.id = r.person_id WHERE r.account_id = a.id AND r.role = 'admin' ORDER BY r.id LIMIT 1) AS contact
    FROM accounts a ORDER BY a.verified, a.created_at DESC`).all();
  const verified = results.filter((a) => a.verified).length;
  const students = results.reduce((n, a) => n + a.students, 0);
  return page({ title: 'Owner console', person, flash: url.searchParams.get('msg') || '', body: html`<h1>Owner console</h1>
    <div class="cards"><div class="card"><div class="k">Accounts</div><div class="v">${results.length}</div></div>
      <div class="card"><div class="k">Awaiting verification</div><div class="v">${results.length - verified}</div></div>
      <div class="card"><div class="k">Students on platform</div><div class="v">${students}</div></div></div>
    <table><tr><th>Account</th><th>Kind</th><th>Contact</th><th>Students</th><th>Opened</th><th></th></tr>
    ${results.map((a) => html`<tr><td><a href="/a/${a.slug}">${a.name}</a>${a.institution && a.institution !== a.name ? html` <span class="muted">· ${a.institution}</span>` : ''}${a.demo ? html` <span class="tag">demo</span>` : ''}${a.email_domain ? html`<div class="muted">@${a.email_domain}</div>` : ''}</td>
      <td>${a.kind}</td><td class="muted">${a.contact || ''}</td><td>${a.students} / ${a.student_cap}</td><td>${fmtDate(a.created_at.slice(0, 10))}</td>
      <td><form class="inline" method="post"><input type="hidden" name="account_id" value="${a.id}">${a.verified
        ? html`<button class="quiet" name="action" value="unverify">Unverify</button>`
        : html`<input type="number" name="cap" value="1000" min="50" style="width:90px" aria-label="Student limit"> <button name="action" value="verify">Verify</button>`}</form></td></tr>`)}</table>
    <p class="muted">Verify only after checking the official email domain or a signed letter from the HOD or registrar.</p>
    ${platformPrivacyForm(await platformPrivacy(env))}` });
}
