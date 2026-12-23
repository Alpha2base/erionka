// The owner's Usage tab: today's use of the free plan, notices, and each department's backup.

import { html, redirect, nowIso, fmtDate } from './util.js';
import { emailOwners, LIMITS, STEPS, percents, dailyPercent, startRound } from './usage.js';
import { waNumber } from './notify.js';

export async function ownerNotices(env, all = false) {
  const { results } = await env.DB.prepare(`SELECT * FROM owner_notices ${all ? '' : 'WHERE read_at IS NULL'} ORDER BY id DESC LIMIT ${all ? 20 : 3}`).all();
  if (!results.length) return all ? html`<p class="muted">No notices yet.</p>` : '';
  if (!all) return html`<div class="note"><b>Notices for you</b><ul>${results.map((n) => html`<li>${n.body}</li>`)}</ul><a href="/owner?tab=usage">Open Usage</a></div>`;
  return html`<ul>${results.map((n) => html`<li>${n.read_at ? n.body : html`<b>${n.body}</b>`} <span class="muted small">${fmtDate(n.created_at.slice(0, 10))} ${n.created_at.slice(11, 16)} UTC</span></li>`)}</ul>
    ${results.some((n) => !n.read_at) ? html`<form method="post" action="/owner"><button class="quiet" name="action" value="read">Mark all as read</button></form>` : ''}`;
}

export async function usagePost(ctx, f) {
  const { env, meter } = ctx, back = (m) => redirect(`/owner?tab=usage&msg=${encodeURIComponent(m)}`);
  if (f.action === 'read') { await env.DB.prepare('UPDATE owner_notices SET read_at = ? WHERE read_at IS NULL').bind(nowIso()).run(); return back('Notices marked as read.'); }
  if (f.action === 'test-email') {
    const n = await emailOwners(env, 'This is a test. Notices about usage and backups will arrive like this.');
    return back(n ? `Test email sent to ${n} owner ${n === 1 ? 'address' : 'addresses'}.` : 'Error: no email was sent. Each owner address must be verified in Cloudflare (Email Routing, Destination addresses).');
  }
  if (!meter) return back('Error: the free-plan cap is off (FREE_PLAN), so departments cannot be asked.');
  await startRound(env, meter.state, 'You asked for backups');
  return back('Every department must now save its backup.');
}

const NAMES = { reads: ['Records read today', (n) => n.toLocaleString('en')], writes: ['Records written today', (n) => n.toLocaleString('en')], requests: ['Page requests today', (n) => n.toLocaleString('en')], bytes: ['Storage', (n) => `${(n / 1e6).toFixed(1)} MB`] };

export async function usagePanel(ctx) {
  const { env, usage, url } = ctx, round = usage?.round;
  const { results } = await env.DB.prepare(`SELECT a.*, (SELECT COUNT(*) FROM roles r WHERE r.account_id = a.id AND r.role = 'student') AS students,
      (SELECT r.person_id FROM roles r WHERE r.account_id = a.id AND r.role IN ('hod', 'admin') ORDER BY r.role DESC, r.id LIMIT 1) AS head
    FROM accounts a WHERE a.demo = 0 ORDER BY COALESCE(a.exported_at, ''), a.name LIMIT 300`).all();
  const { results: heads } = await env.DB.prepare('SELECT id, name, email, phone, whatsapp FROM people WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(results.map((a) => a.head).filter(Boolean))).all();
  const headOf = new Map(heads.map((h) => [h.id, h]));
  const p = usage && percents(usage), day = usage ? dailyPercent(usage) : 0;
  const status = (a) => (a.clear_before ? 'Clearing old registers' : round && a.created_at < round && (a.exported_at || '') < round ? 'Must save a backup' : a.exported_at ? 'Saved' : 'Not saved yet');
  return html`${usage ? html`<div class="cards">${Object.entries(NAMES).map(([k, [label, show]]) => html`<div class="card"><div class="k">${label}</div><div class="v">${p[k].toFixed(p[k] < 10 ? 1 : 0)}%</div>
      <progress max="100" value="${Math.min(100, p[k]).toFixed(1)}" aria-label="${label}"></progress><div class="muted small">${show(usage[k])} of ${show(LIMITS[k])}</div></div>`)}</div>
    <p><b>${day >= STEPS.checkins ? 'Only class check-ins are open.' : day >= STEPS.rest ? 'Reports, imports and backups are resting.' : 'Everything is open.'}</b> <span class="muted">Daily figures start again at 00:00 UTC. At ${STEPS.rest}% reports, imports and backups rest; at ${STEPS.checkins}% only class check-ins stay open; at ${STEPS.stop}% the site rests. Counts can lag by a minute.</span></p>`
    : html`<p class="note">The free-plan cap is off (FREE_PLAN in wrangler.toml).</p>`}
    <h2>Notices</h2>${await ownerNotices(env, true)}
    ${env.EMAIL ? html`<form method="post" action="/owner"><p><button class="quiet" name="action" value="test-email">Send a test email</button> <span class="muted small">Notices are also emailed to owner addresses verified in Cloudflare.</span></p></form>` : ''}
    <h2>Department backups</h2>
    <p class="muted">Storage does not start again each day. At 70% every department is asked for its backup by itself. ${round ? `Last asked: ${fmtDate(round.slice(0, 10))}.` : ''}</p>
    <form method="post" action="/owner"><p><button name="action" value="ask">Ask every department now</button> <span class="muted small">Heads and administrators must save a backup before opening other management pages. Running classes still works.</span></p></form>
    <table><tr><th>Department</th><th>Students</th><th>Backup</th><th>Last saved</th><th>Remind</th><th><span class="vh">Actions</span></th></tr>
    ${results.map((a) => { const h = headOf.get(a.head), text = `Please save the Erionka backup for ${a.name}: ${url.origin}/a/${a.slug}/backup`, wa = h && waNumber(h.whatsapp || h.phone, a.country || 'NG'), s = status(a);
      return html`<tr><td><a href="/a/${a.slug}">${a.name}</a>${h ? html`<div class="muted small">${h.name}</div>` : ''}</td><td>${a.students}</td><td><span class="tag ${s === 'Saved' ? 'ok-tag' : s === 'Must save a backup' ? 'bad-tag' : ''}">${s}</span></td><td>${a.exported_at ? fmtDate(a.exported_at.slice(0, 10)) : '–'}</td>
      <td>${h ? html`<a class="btn quiet small" href="mailto:${encodeURIComponent(h.email)}?subject=${encodeURIComponent('Erionka backup')}&body=${encodeURIComponent(text)}">Email</a> ${wa ? html`<a class="btn quiet small" href="https://wa.me/${wa}?text=${encodeURIComponent(text)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ''}` : '–'}</td>
      <td><a class="btn small" href="/a/${a.slug}/backup">Save it myself</a></td></tr>`; })}</table>`;
}
