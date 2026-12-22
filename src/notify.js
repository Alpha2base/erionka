// Notifications and settings.
//
// Notifications are stored here and shown on the dashboard and the notifications page. Erionka does not
// send email or WhatsApp messages itself: automatic WhatsApp messages are charged per message by Meta,
// and automatic email needs a verified sending domain and a paid or keyed provider. Instead, wherever a
// notification goes to someone, the sender is offered a free one-tap link (wa.me or mailto) in the
// channel the receiver chose in their profile settings. It opens the sender's own WhatsApp or email app
// with the message already written.

import { html, raw, esc, form, redirect, nowIso, HttpError, COUNTRIES, DEFAULT_TZ, validTz, tzOf, tzLabel, fmtWhen } from './util.js';
import { page } from './layout.js';
import { audit } from './data.js';

const need = (ok, msg = 'You do not have access to this page.') => { if (!ok) throw new HttpError(403, msg); };
const view = (ctx, title, active, body) => page({ title, person: ctx.person, account: ctx.account, access: ctx.access, active, body, flash: ctx.url.searchParams.get('msg') || '' });

export const CHANNELS = { app: 'Only inside Erionka', email: 'Email', whatsapp: 'WhatsApp' };

// Store one notification for each person (duplicates and the sender are left out).
export async function notify(env, accountId, personIds, kind, text, link = null, except = null) {
  const ids = [...new Set(personIds)].filter((id) => id && id !== except);
  if (!ids.length) return 0;
  const now = nowIso();
  await env.DB.batch(ids.map((id) => env.DB.prepare('INSERT INTO notifications (account_id, person_id, kind, text, link, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(accountId, id, kind, String(text).slice(0, 500), link, now)));
  return ids.length;
}

export const unreadCount = async (env, accountId, personId) =>
  (await env.DB.prepare('SELECT COUNT(*) AS n FROM notifications WHERE account_id = ? AND person_id = ? AND read_at IS NULL').bind(accountId, personId).first()).n;

// A free link that opens the sender's own WhatsApp or email app with the message written, in the channel
// the receiver chose. Returns '' when the receiver wants notifications only inside Erionka, or when
// WhatsApp is chosen but no phone number is saved (then email is offered instead).
export function contactLink(p, subject, message) {
  const digits = String(p.phone || '').replace(/[^\d]/g, '').replace(/^0(?=\d{10}$)/, '234');
  if (p.notify_channel === 'whatsapp' && digits.length >= 8) {
    return html`<a class="btn small wa" href="https://wa.me/${digits}?text=${encodeURIComponent(message)}" target="_blank" rel="noopener noreferrer">WhatsApp ${p.name}</a>`;
  }
  if (p.notify_channel === 'whatsapp' || p.notify_channel === 'email') {
    return html`<a class="btn small quiet" href="mailto:${p.email}?subject=${encodeURIComponent(subject)}&amp;body=${encodeURIComponent(message)}">Email ${p.name}</a>`;
  }
  return '';
}

// The people a message went to, with a free link for each one who asked for email or WhatsApp.
export function tellPanel(people, subject, message) {
  const links = people.map((p) => contactLink(p, subject, message)).filter(Boolean);
  return html`<div class="note ok tell"><b>Sent inside Erionka to ${people.map((p) => p.name).join(', ') || 'nobody'}.</b>
    ${links.length ? html`<p class="small">They also asked to hear by email or WhatsApp. Tap to send it from your own phone (free):</p><p class="tell-links">${links}</p>` : ''}</div>`;
}

export const peopleById = async (env, ids) => {
  if (!ids.length) return [];
  const { results } = await env.DB.prepare(`SELECT id, name, email, phone, notify_channel FROM people WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all();
  return results;
};

// ---------------------------------------------------------------- notifications page

export async function notificationsPage(ctx) {
  const { env, account, person, request } = ctx;
  need(ctx.access.member);
  if (request.method === 'POST') {
    const f = await form(request);
    if (f.action === 'read' && Number(f.id)) await env.DB.prepare('UPDATE notifications SET read_at = ? WHERE id = ? AND person_id = ? AND account_id = ?').bind(nowIso(), Number(f.id), person.id, account.id).run();
    else await env.DB.prepare('UPDATE notifications SET read_at = ? WHERE person_id = ? AND account_id = ? AND read_at IS NULL').bind(nowIso(), person.id, account.id).run();
    if (f.go && /^\/a\/[a-z0-9-]+\//.test(f.go)) return redirect(f.go);
    return redirect(`/a/${account.slug}/notifications?msg=${encodeURIComponent('Marked as read.')}`);
  }
  const { results } = await env.DB.prepare('SELECT * FROM notifications WHERE account_id = ? AND person_id = ? ORDER BY created_at DESC, id DESC LIMIT 100').bind(account.id, person.id).all();
  const tz = tzOf(account);
  const unread = results.filter((n) => !n.read_at).length;
  return view(ctx, 'Notifications', '/notifications', html`<div class="cal-bar"><h1>Notifications</h1>
    ${unread ? html`<form method="post" class="inline"><input type="hidden" name="action" value="all"><button class="quiet">Mark all as read</button></form>` : ''}</div>
    <p class="muted">${unread} unread. Choose how else you hear about things in <a href="/me/settings">your profile settings</a>.</p>
    ${results.length ? html`<ul class="notes">${results.map((n) => html`<li class="card ${n.read_at ? 'read' : 'unread'}"><span class="small muted">${fmtWhen(n.created_at, tz)}</span>
      <p>${n.text}</p><form method="post" class="inline"><input type="hidden" name="action" value="read"><input type="hidden" name="id" value="${n.id}">
      ${n.link ? html`<input type="hidden" name="go" value="${n.link}"><button class="small">Open</button>` : html`<button class="small quiet" ${n.read_at ? 'disabled' : ''}>${n.read_at ? 'Read' : 'Mark as read'}</button>`}</form></li>`)}</ul>`
      : html`<p class="muted">Nothing yet.</p>`}`);
}

// ---------------------------------------------------------------- account settings (administrators)

const TZ_CHOICES = () => [...new Set(Object.values(COUNTRIES).map(([, tz]) => tz))].sort();

export async function accountSettings(ctx) {
  const { env, account, person, request } = ctx;
  need(ctx.access.manage, 'Only an administrator or Head of Department can change the account settings.');
  if (request.method === 'POST') {
    const f = await form(request);
    const country = COUNTRIES[f.country] ? f.country : account.country || 'NG';
    // The time zone follows the country unless one is chosen.
    let tz = f.timezone && f.timezone !== 'auto' ? f.timezone : COUNTRIES[country][1];
    if (!validTz(tz)) tz = DEFAULT_TZ;
    const notice = String(f.privacy_notice || '').replace(/\r\n/g, '\n').trim().slice(0, 8000);
    await env.DB.prepare('UPDATE accounts SET country = ?, timezone = ?, privacy_notice = ? WHERE id = ?').bind(country, tz, notice || null, account.id).run();
    await audit(env, account.id, person.id, 'settings', `${country} ${tz}${notice !== (account.privacy_notice || '') ? ', privacy notice changed' : ''}`);
    return redirect(`/a/${account.slug}/settings?msg=${encodeURIComponent(`Saved. Times now show in ${tz} (${tzLabel(tz)}).`)}`);
  }
  const tz = tzOf(account);
  return view(ctx, 'Settings', '/settings', html`<h1>Account settings</h1>
    <form class="box wide" method="post">
      <h2>Country and time</h2>
      <p class="muted small">Times are stored once and shown in this time zone to everyone in ${account.name}: classes, deadlines, registers and exports.</p>
      <div class="row"><label>Country<select name="country">${Object.entries(COUNTRIES).map(([k, [n]]) => html`<option value="${k}" ${k === (account.country || 'NG') ? 'selected' : ''}>${n}</option>`)}</select></label>
        <label>Time zone<select name="timezone"><option value="auto">Follow the country</option>${TZ_CHOICES().map((z) => html`<option value="${z}" ${z === tz ? 'selected' : ''}>${z} (${tzLabel(z)})</option>`)}</select></label></div>
      <p class="small">Now: <b>${fmtWhen(new Date().toISOString(), tz)}</b></p>
      <h2>Privacy notice</h2>
      <p class="muted small">What ${account.name} tells its students and staff about the data it keeps here, who can see it and how long it is kept. Everyone in the account can read it from their dashboard. Plain text; a blank line starts a new paragraph.</p>
      <label>Privacy notice<textarea name="privacy_notice" rows="12" maxlength="8000" placeholder="${`${account.name} uses Erionka to keep timetables, attendance, assessments and results for its courses. ...`}">${account.privacy_notice || ''}</textarea></label>
      <button>Save settings</button></form>
    <p><a href="/a/${account.slug}/privacy">See the privacy notice as members see it</a></p>`);
}

export async function accountPrivacy(ctx) {
  const { account } = ctx;
  need(ctx.access.member);
  const paras = String(account.privacy_notice || '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  return view(ctx, 'Privacy notice', '/privacy', html`<h1>Privacy notice</h1><p class="muted">${account.name}</p>
    ${paras.length ? paras.map((p) => html`<p>${raw(esc(p).replace(/\n/g, '<br>'))}</p>`) : html`<p class="muted">${account.name} has not written its own notice yet.</p>`}
    <p class="small muted">The platform's own notice: <a href="/privacy">Erionka privacy</a>.</p>
    ${ctx.access.manage ? html`<p><a class="btn quiet" href="/a/${account.slug}/settings">Edit the notice</a></p>` : ''}`);
}

// ---------------------------------------------------------------- profile settings (everyone)

export async function profileSettings(ctx) {
  const { env, person, request, url } = ctx;
  if (!person) return redirect('/login?next=/me/settings');
  if (request.method === 'POST') {
    const f = await form(request);
    const name = String(f.name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const phone = String(f.phone || '').trim();
    const channel = CHANNELS[f.notify_channel] ? f.notify_channel : 'app';
    const back = (m) => redirect('/me/settings?msg=' + encodeURIComponent(m));
    if (!name) return back('Error: type your name.');
    if (phone && !/^\+?[\d\s()-]{7,20}$/.test(phone)) return back('Error: enter a phone number such as +234 803 123 4567.');
    if (channel === 'whatsapp' && !phone) return back('Error: add your WhatsApp number to hear by WhatsApp.');
    await env.DB.prepare('UPDATE people SET name = ?, phone = ?, notify_channel = ? WHERE id = ?').bind(name, phone || null, channel, person.id).run();
    return back('Profile saved.');
  }
  return page({ title: 'Profile settings', person, flash: url.searchParams.get('msg') || '', body: html`<h1>Profile settings</h1>
    <form class="box wide" method="post">
      <label>Name (as it appears to others)<input name="name" value="${person.name}" required maxlength="80"></label>
      <label>Phone or WhatsApp number (staff in your accounts can see it; students cannot)<input type="tel" name="phone" value="${person.phone || ''}" placeholder="+234 803 123 4567" maxlength="20"></label>
      <fieldset class="how"><legend>How should people tell you about things?</legend>
        ${Object.entries(CHANNELS).map(([k, v]) => html`<label class="opt"><input type="radio" name="notify_channel" value="${k}" ${k === (person.notify_channel || 'app') ? 'checked' : ''}> <span><b>${v}</b><small>${{
          app: 'Notifications show on your dashboard only.',
          email: `Also by email to ${person.email}. Colleagues get a one-tap button that writes the email for them.`,
          whatsapp: 'Also by WhatsApp. Colleagues get a one-tap button that opens WhatsApp with the message written.',
        }[k]}</small></span></label>`)}
      </fieldset>
      <p class="small muted">Both are free: Erionka does not send messages itself, so there is nothing to pay for. Notifications always show on your dashboard as well.</p>
      <button>Save</button></form>
    <p><a href="/theme">Colour theme</a> · <a href="/me">My page</a></p>` });
}
