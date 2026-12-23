// Platform owner console: every account, verification and usage at a glance, who has access, the site details
// and the platform privacy policy.

import { html, raw, form, redirect, nowIso, fmtDate, HttpError } from './util.js';
import { page } from './layout.js';
import { isOwner } from './auth.js';
import { audit } from './data.js';
import { platformPrivacyForm, privacyEditor } from './settings.js';
import { siteDetails, siteForm } from './site.js';
import { ROLE_LABELS } from './roles.js';
import { demoPeople } from './demo.js';
import { backupPanel } from './backup.js';
import { usagePanel, usagePost, ownerNotices } from './ownerusage.js';

export async function ownerConsole(ctx) {
  const { env, person, request, url } = ctx;
  if (!person) return redirect('/owner/login');
  if (!isOwner(env, person)) throw new HttpError(403, 'Owner console: only the platform owner can open this.');
  if (request.method === 'POST') {
    const f = await form(request);
    if (['ask', 'read', 'test-email'].includes(f.action)) return usagePost(ctx, f);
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
  const tabs = (on) => html`<nav class="seg tabs" aria-label="Owner console">${[['', '/owner', 'Accounts'], ['access', '/owner#access', 'Who has access'], ['site', '/owner#site', 'Site details'], ['privacy', '/owner#privacy', 'Privacy policy'], ['usage', '/owner?tab=usage', 'Usage'], ['backup', '/owner?tab=backup', 'Backup'], ctx.demo && ['demo', '/owner?tab=demo', 'Demo']].filter(Boolean)
    .map(([k, to, label]) => html`<a href="${to}" class="${on === k ? 'on' : ''}" ${on === k ? raw('aria-current="page"') : ''}>${label}</a>`)}</nav>`;
  if (ctx.demo && url.searchParams.get('tab') === 'demo') return page({ title: 'Owner console', person, body: html`<div class="dash"><h1>Owner console</h1>${tabs('demo')}${demoPeople(ctx)}</div>` });
  if (url.searchParams.get('tab') === 'usage') return page({ title: 'Usage', person, flash: url.searchParams.get('msg') || '', body: html`<h1>Owner console</h1>${tabs('usage')}${await usagePanel(ctx)}` });
  if (url.searchParams.get('tab') === 'backup') return page({ title: 'Backup', person, body: html`<h1>Owner console</h1>${tabs('backup')}${backupPanel()}` });
  const { results } = await env.DB.prepare(`SELECT a.*, (SELECT COUNT(*) FROM roles r WHERE r.account_id = a.id AND r.role = 'student') AS students,
      (SELECT p.email FROM roles r JOIN people p ON p.id = r.person_id WHERE r.account_id = a.id AND r.role = 'admin' ORDER BY r.id LIMIT 1) AS contact
    FROM accounts a ORDER BY a.verified, a.created_at DESC`).all();
  const { results: managers } = await env.DB.prepare(`SELECT p.name, p.email, r.role, a.name AS account, a.slug FROM roles r JOIN people p ON p.id = r.person_id JOIN accounts a ON a.id = r.account_id
    WHERE r.role IN ('admin', 'hod') AND a.demo = 0 ORDER BY a.name, r.role, p.name LIMIT 200`).all();
  const owners = String(env.OWNER_EMAILS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const site = await siteDetails(env);
  const verified = results.filter((a) => a.verified).length;
  const students = results.reduce((n, a) => n + a.students, 0);
  return page({ title: 'Owner console', person, flash: url.searchParams.get('msg') || '', body: html`<h1>Owner console</h1>
    ${tabs('')}${await ownerNotices(env)}
    <div class="cards"><div class="card"><div class="k">Accounts</div><div class="v">${results.length}</div></div>
      <div class="card"><div class="k">Awaiting verification</div><div class="v">${results.length - verified}</div></div>
      <div class="card"><div class="k">Students on platform</div><div class="v">${students}</div></div></div>
    <table><tr><th>Account</th><th>Kind</th><th>Contact</th><th>Students</th><th>Opened</th><th><span class="vh">Actions</span></th></tr>
    ${results.map((a) => html`<tr><td><a href="/a/${a.slug}">${a.name}</a>${a.institution && a.institution !== a.name ? html` <span class="muted">· ${a.institution}</span>` : ''}${a.demo ? html` <span class="tag">demo</span>` : ''}${a.email_domain ? html`<div class="muted">@${a.email_domain}</div>` : ''}</td>
      <td>${a.kind}</td><td class="muted">${a.contact || ''}</td><td>${a.students} / ${a.student_cap}</td><td>${fmtDate(a.created_at.slice(0, 10))}</td>
      <td><form class="inline" method="post"><input type="hidden" name="account_id" value="${a.id}">${a.verified
        ? html`<button class="quiet" name="action" value="unverify">Unverify</button>`
        : html`<input type="number" name="cap" value="1000" min="50" style="width:90px" aria-label="Student limit"> <button name="action" value="verify">Verify</button>`}</form></td></tr>`)}</table>
    <p class="muted">Verify only after checking the official email domain or a signed letter from the HOD or registrar.</p>
    <h2 id="access">Who has access</h2>
    <p class="muted">Owners can open every account and this console. Change them in Cloudflare (OWNER_EMAILS). Administrators and Heads of Department manage only their own account: change them on its People page.</p>
    <table><tr><th>Person</th><th>Access</th><th>Where</th></tr>
    ${owners.map((e) => html`<tr><td>${e}</td><td>Owner</td><td>Whole site</td></tr>`)}
    ${managers.map((m) => html`<tr><td>${m.name}<div class="muted small">${m.email}</div></td><td>${ROLE_LABELS[m.role]}</td><td><a href="/a/${m.slug}/people">${m.account}</a></td></tr>`)}</table>
    ${managers.length === 200 ? html`<p class="muted">Only the first 200 are listed.</p>` : ''}
    ${siteForm(site)}
    ${platformPrivacyForm(await privacyEditor(env, site))}` });
}
