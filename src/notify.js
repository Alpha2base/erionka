// Notifications. Every notice goes to the person's inbox in the app (free, always on). Each person also
// chooses how they would like to be told outside the app: in the app only, email, or WhatsApp. Sending
// automatically by email or WhatsApp needs a paid service (the WhatsApp Business API charges per message),
// so the sender gets one-tap links instead: a WhatsApp chat (wa.me) or an email, already written, sent from
// their own phone or mail at no cost to the department.

import { html, form, redirect, nowIso, fmtDate, HttpError } from './util.js';
import { page } from './layout.js';
import { tzOf, localTime, localDate } from './tz.js';

export const CHANNELS = { app: 'In the app only', email: 'Email', whatsapp: 'WhatsApp' };

export async function notify(env, accountId, personId, kind, body, link = null) {
  if (!personId) return;
  await env.DB.prepare('INSERT INTO notifications (account_id, person_id, kind, body, link, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(accountId, personId, kind, String(body).slice(0, 500), link, nowIso()).run();
}

export async function notifyMany(env, accountId, personIds, kind, body, link = null) {
  const ids = [...new Set(personIds.filter(Boolean))];
  if (!ids.length) return;
  const now = nowIso();
  await env.DB.batch(ids.map((id) => env.DB.prepare('INSERT INTO notifications (account_id, person_id, kind, body, link, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(accountId, id, kind, String(body).slice(0, 500), link, now)));
}

export async function unreadCount(env, accountId, personId) {
  return (await env.DB.prepare('SELECT COUNT(*) AS n FROM notifications WHERE account_id = ? AND person_id = ? AND read_at IS NULL').bind(accountId, personId).first()).n;
}

// Country calling codes, for turning a local number (0803…) into an international one for wa.me.
const DIAL = { NG: '234', GH: '233', KE: '254', UG: '256', TZ: '255', RW: '250', ZA: '27', ZM: '260', ZW: '263', CM: '237', BJ: '229', TG: '228', SN: '221', SL: '232', LR: '231', GM: '220', ET: '251', EG: '20', MA: '212', GB: '44', IE: '353', US: '1', CA: '1', IN: '91', AE: '971' };
export function waNumber(raw, country = 'NG') {
  let d = String(raw || '').replace(/[^\d+]/g, '');
  if (!d) return null;
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0') && DIAL[country]) d = DIAL[country] + d.slice(1);
  return /^\d{8,15}$/.test(d) ? d : null;
}

// One-tap links to tell someone outside the app, following their choice. Returns [] when they chose the app only.
export function reachLinks(p, message, country = 'NG') {
  const out = [];
  const wa = waNumber(p.whatsapp || p.phone, country);
  const mail = `mailto:${encodeURIComponent(p.email || '')}?subject=${encodeURIComponent('Erionka')}&body=${encodeURIComponent(message)}`;
  if (p.notify_via === 'whatsapp' && wa) out.push({ label: 'WhatsApp', href: `https://wa.me/${wa}?text=${encodeURIComponent(message)}` });
  if (p.notify_via === 'email' && p.email) out.push({ label: 'Email', href: mail });
  return out;
}

export const reachList = (people, message, country) => {
  const rows = people.map((p) => ({ p, links: reachLinks(p, message, country) })).filter((r) => r.links.length);
  return rows.length ? html`<div class="note"><b>Also tell them outside the app</b> (they asked for this; it is sent from your own phone or email, at no cost):
    <ul class="reach">${rows.map(({ p, links }) => html`<li>${p.name}: ${links.map((l) => html`<a class="btn quiet small" href="${l.href}" target="_blank" rel="noopener noreferrer">${l.label}</a> `)}</li>`)}</ul></div>` : '';
};

// /a/<slug>/notifications: the inbox.
export async function notificationsPage(ctx) {
  const { env, account, access, person, request, url } = ctx;
  if (!access.member) throw new HttpError(403, 'You are not a member of this account.');
  if (request.method === 'POST') {
    const f = await form(request);
    if (f.action === 'read_all') await env.DB.prepare('UPDATE notifications SET read_at = ? WHERE account_id = ? AND person_id = ? AND read_at IS NULL').bind(nowIso(), account.id, person.id).run();
    else if (f.action === 'open') {
      const n = await env.DB.prepare('SELECT * FROM notifications WHERE id = ? AND account_id = ? AND person_id = ?').bind(Number(f.id), account.id, person.id).first();
      if (!n) throw new HttpError(404, 'Notification not found.');
      await env.DB.prepare('UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE id = ?').bind(nowIso(), n.id).run();
      return redirect(n.link && n.link.startsWith(`/a/${account.slug}/`) ? n.link : `/a/${account.slug}/notifications`);
    }
    return redirect(`/a/${account.slug}/notifications`);
  }
  const { results } = await env.DB.prepare('SELECT * FROM notifications WHERE account_id = ? AND person_id = ? ORDER BY id DESC LIMIT 100').bind(account.id, person.id).all();
  const unread = results.filter((n) => !n.read_at).length;
  const tz = tzOf(account);
  return page({ title: 'Notifications', person, account, access, active: '/notifications', flash: url.searchParams.get('msg') || '', body: html`<div class="cal-bar"><h1>Notifications</h1>
    ${unread ? html`<form class="inline" method="post"><input type="hidden" name="action" value="read_all"><button class="quiet">Mark all as read</button></form>` : ''}</div>
    <p class="muted">${unread} unread. Choose how you are told outside the app on <a href="/me">My page</a>.</p>
    ${results.length ? html`<div class="alist">${results.map((n) => html`<form method="post" class="card arow notice ${n.read_at ? '' : 'unread'}"><input type="hidden" name="action" value="open"><input type="hidden" name="id" value="${n.id}">
      <span class="t"><b>${n.body}</b><small>${fmtDate(localDate(n.created_at, tz))} ${localTime(n.created_at, tz)}</small></span>
      <button class="${n.read_at ? 'quiet ' : ''}small">${n.link ? 'Open' : 'Mark read'}</button></form>`)}</div>` : html`<p class="muted">Nothing yet.</p>`}` });
}
