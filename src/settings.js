// Settings: the account's country and time zone and its own privacy notice (administrators and HODs),
// the platform's privacy notice (owner), each person's profile and how they want to be told about things,
// and the lecturers' review of students who joined a course by scanning in class.

import { html, form, redirect, nowIso, fmtDate, HttpError } from './util.js';
import { page } from './layout.js';
import { audit, myCourseIds } from './data.js';
import { COUNTRIES, ZONES, countryByCode, tzForCountry, validTz, tzOf, tzShort, localDate, localTime } from './tz.js';
import { CHANNELS, waNumber } from './notify.js';
import { isOwner } from './auth.js';
import { siteDetails } from './site.js';
import { PASSKEY_MODES } from './passkey.js';
import { gapsIn, privacyDraft } from './privacy-draft.js';

const need = (ok, msg = 'You do not have access to this page.') => { if (!ok) throw new HttpError(403, msg); };
const go = (ctx, path, msg) => redirect(`/a/${ctx.account.slug}${path}${msg ? `?msg=${encodeURIComponent(msg)}` : ''}`);
const MAX_NOTICE = 20000;

// Plain text with blank lines between paragraphs, shown safely. A paragraph may open with a "## Heading" line.
export const paragraphs = (text) => String(text || '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => {
  const lines = p.split('\n');
  const heading = lines[0].startsWith('## ') ? lines.shift().slice(3) : '';
  return html`${heading ? html`<h2>${heading}</h2>` : ''}${lines.length ? html`<p>${lines.map((l, i) => html`${i ? html`<br>` : ''}${l}`)}</p>` : ''}`;
});

// ---------------------------------------------------------------- account settings

export async function accountSettings(ctx) {
  const { env, account, access, person, request, url } = ctx;
  need(access.manage, 'Only an administrator or the Head of Department can change the account settings.');
  if (request.method === 'POST') {
    const f = await form(request);
    if (f.action === 'general') {
      const c = countryByCode(f.country);
      if (!c) return go(ctx, '/settings', 'Error: choose a country.');
      const tz = f.timezone && f.timezone !== 'auto' ? f.timezone : tzForCountry(c[0]);
      if (!validTz(tz)) return go(ctx, '/settings', 'Error: choose a time zone from the list.');
      await env.DB.prepare('UPDATE accounts SET country = ?, timezone = ? WHERE id = ?').bind(c[0], tz, account.id).run();
      await audit(env, account.id, person.id, 'settings.timezone', `${c[0]} ${tz}`);
      return go(ctx, '/settings', `Saved: ${c[1]}, times shown in ${tz.replace(/_/g, ' ')} (${tzShort(tz)}).`);
    }
    if (f.action === 'checkin') {
      if (!PASSKEY_MODES[f.passkey_mode]) return go(ctx, '/settings', 'Error: choose off, optional or required.');
      await env.DB.prepare('UPDATE accounts SET passkey_mode = ? WHERE id = ?').bind(f.passkey_mode, account.id).run();
      await audit(env, account.id, person.id, 'settings.passkey', f.passkey_mode);
      return go(ctx, '/settings', `Phone unlock at check-in: ${PASSKEY_MODES[f.passkey_mode][0].toLowerCase()}.`);
    }
    if (f.action === 'privacy') {
      const notice = String(f.privacy_notice || '').replace(/\r\n/g, '\n').trim().slice(0, MAX_NOTICE);
      await env.DB.prepare('UPDATE accounts SET privacy_notice = ? WHERE id = ?').bind(notice || null, account.id).run();
      await audit(env, account.id, person.id, 'settings.privacy', `${notice.length} characters`);
      return go(ctx, '/settings', notice ? 'Privacy notice saved and published.' : 'Privacy notice removed: the platform notice is shown instead.');
    }
    return go(ctx, '/settings');
  }
  const tz = tzOf(account);
  const auto = tzForCountry(account.country) === tz;
  const now = new Date().toISOString();
  return page({ title: 'Settings', person, account, access, active: '/settings', flash: url.searchParams.get('msg') || '', body: html`<h1>Settings</h1>
    <h2>Country and time</h2>
    <form class="box" method="post"><input type="hidden" name="action" value="general">
      <label>Country<select name="country">${COUNTRIES.map(([c, n]) => html`<option value="${c}" ${c === account.country ? 'selected' : ''}>${n}</option>`)}</select></label>
      <label>Time zone<select name="timezone"><option value="auto" ${auto ? 'selected' : ''}>Use the country’s time zone</option>${ZONES.map((z) => html`<option value="${z}" ${!auto && z === tz ? 'selected' : ''}>${z.replace(/_/g, ' ')}</option>`)}</select></label>
      <p class="muted small">Every time in this account is shown and typed in this zone: today’s classes, assessment opening and due times, registers and exports. It is now ${localTime(now, tz)} ${tzShort(tz)} on ${fmtDate(localDate(now, tz))}.</p>
      <button>Save</button></form>
    <h2 id="checkin">Phone unlock at check-in</h2>
    <form class="box" method="post"><input type="hidden" name="action" value="checkin"><fieldset class="how"><legend>Do students unlock their phone to check in?</legend>
      ${Object.entries(PASSKEY_MODES).map(([k, [l, what]]) => html`<label class="opt"><input type="radio" name="passkey_mode" value="${k}" ${k === account.passkey_mode ? 'checked' : ''}> <span><b>${l}</b><small>${what}</small></span></label>`)}</fieldset>
      <p class="muted small">Start with Optional. Move to Required once most students have secured a phone: see <a href="/a/${account.slug}/phones">Phones</a>. Fingerprints and faces never reach Erionka.</p>
      <button>Save</button></form>
    <h2>Privacy notice</h2>
    <p class="muted">Your department is the data controller for its records. Write the notice your students and staff should read: what you keep, why, who sees it, how long you keep it and who to contact. Leave a blank line between paragraphs. It is published at <a href="/privacy/${account.slug}">/privacy/${account.slug}</a> — share that link with your students and staff.</p>
    <form class="box wide" method="post"><input type="hidden" name="action" value="privacy">
      <label>Notice<textarea name="privacy_notice" rows="14" maxlength="${MAX_NOTICE}" placeholder="Privacy notice for the ${account.name}…">${account.privacy_notice || ''}</textarea></label>
      <button>Save and publish</button></form>` });
}

// ---------------------------------------------------------------- privacy notices

const DEFAULT_PRIVACY = `Each university, faculty or department decides what information about its staff and students is held here and is the data controller for it; the platform stores and handles it on their instructions. Files stay in each account's own Google Drive; this site stores only links.

We collect your name, email address and profile picture from Google sign-in, and the academic records your institution keeps here (courses, timetable, attendance, assessments). We do not sell data or show advertising.`;

// Always shown, whatever text the owner published: it describes what the code itself does.
const PHONE_PRIVACY = html`<h2>Unlocking your phone to check in</h2><p>Your fingerprint, face and PIN never leave your phone. Erionka never receives or stores them. When you secure your phone we keep a public key and its ID, a name for the phone, whether your Google or Apple account syncs it, and the dates it was made and last used.</p>`;

export const platformPrivacy = async (env) => (await env.DB.prepare("SELECT value FROM settings WHERE key = 'privacy_notice'").first())?.value || '';

// /privacy: the platform notice (the owner edits it on the owner console). /privacy/<slug>: an account's own notice.
export async function privacyPage(ctx, slug = null) {
  const { env, person } = ctx;
  const platform = (await platformPrivacy(env)) || DEFAULT_PRIVACY;
  if (slug) {
    const acc = await env.DB.prepare('SELECT name, institution, privacy_notice FROM accounts WHERE slug = ?').bind(slug).first();
    if (!acc) throw new HttpError(404, 'No account at this address.');
    return page({ title: `Privacy: ${acc.name}`, person, body: html`<h1>Privacy notice</h1><p class="muted">${acc.name}${acc.institution && acc.institution !== acc.name ? ` · ${acc.institution}` : ''}</p>
      ${acc.privacy_notice ? paragraphs(acc.privacy_notice) : html`<p class="muted">This account has not published its own notice yet. The platform notice applies:</p>${paragraphs(platform)}`}
      ${acc.privacy_notice ? html`<h2>The platform</h2>${paragraphs(platform)}` : ''}${PHONE_PRIVACY}` });
  }
  return page({ title: 'Privacy', description: 'What Erionka records, why, who sees it and how long it is kept. Your fingerprint and face never leave your phone.', person, body: html`<h1>Privacy</h1>${paragraphs(platform)}${PHONE_PRIVACY}
    ${(await platformPrivacy(env)) ? '' : html`<p class="muted">Pilot notice: this is a pilot. The full privacy policy will be published here before any real department's data is added.</p>`}` });
}

const setSetting = (env, key, value) => env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').bind(key, value).run();
const dropSetting = (env, key) => env.DB.prepare('DELETE FROM settings WHERE key = ?').bind(key).run();

// Owner console: save the platform notice as a private draft, or publish it.
export async function savePlatformPrivacy(ctx) {
  const { env, person, request } = ctx;
  if (!isOwner(env, person)) throw new HttpError(403, 'Only the platform owner can change the platform privacy notice.');
  const f = await form(request);
  const notice = String(f.privacy_notice || '').replace(/\r\n/g, '\n').trim().slice(0, MAX_NOTICE);
  const back = (m) => redirect('/owner?msg=' + encodeURIComponent(m));
  if (f.action === 'draft') {
    if (notice) await setSetting(env, 'privacy_draft', notice); else await dropSetting(env, 'privacy_draft');
    return back(notice ? 'Privacy policy draft saved. The public page has not changed.' : 'Privacy policy draft cleared.');
  }
  // Shown again rather than redirected, so nothing typed is lost.
  const gaps = gapsIn(notice);
  if (gaps.length) return page({ title: 'Privacy policy', person, flash: `Error: not published. Replace ${gaps.join(', ')} first.`, body: platformPrivacyForm({ text: notice, state: 'Not published: gaps are left in the text.' }) });
  if (notice) await setSetting(env, 'privacy_notice', notice); else await dropSetting(env, 'privacy_notice');
  await dropSetting(env, 'privacy_draft');
  await audit(env, null, person.id, 'site.privacy', `${notice.length} characters`);
  return back(notice ? 'Platform privacy notice published at /privacy.' : 'Platform privacy notice reset to the default.');
}

// What the owner's editor opens with: their saved draft, else the published notice, else the suggested policy.
export async function privacyEditor(env, site = null) {
  const draft = (await env.DB.prepare("SELECT value FROM settings WHERE key = 'privacy_draft'").first())?.value;
  if (draft) return { text: draft, state: 'You are editing a saved draft that is not public yet.' };
  const published = await platformPrivacy(env);
  if (published) return { text: published, state: 'This is the published policy.' };
  const suggested = privacyDraft(site || await siteDetails(env), fmtDate(nowIso().slice(0, 10)));
  return { text: suggested, state: 'Suggested policy, not public yet. Save your site details first to fill in the gaps, then check every line. Have a data protection lawyer review it before real student data is added.' };
}

export const platformPrivacyForm = ({ text, state }) => html`<h2 id="privacy">Platform privacy policy</h2><div class="note">${state}</div>
  <p class="muted">Published at <a href="/privacy">/privacy</a> and under every account’s own notice. Leave a blank line between paragraphs and start a heading with ##. Publish an empty box to go back to the short default.</p>
  <form class="box wide" method="post" action="/owner/privacy"><label>Policy<textarea name="privacy_notice" rows="24" maxlength="${MAX_NOTICE}">${text}</textarea></label>
    <p><button name="action" value="publish">Save and publish</button> <button class="quiet" name="action" value="draft">Save draft</button></p></form>`;

// ---------------------------------------------------------------- profile

// /me/settings: phone, WhatsApp number and how to be told about things outside the app.
export async function saveProfile(ctx) {
  const { env, person, request } = ctx;
  if (!person) return redirect('/login?next=/me');
  const f = await form(request);
  const bad = (m) => redirect('/me?msg=' + encodeURIComponent(`Error: ${m}`));
  const phone = String(f.phone || '').trim(), whatsapp = String(f.whatsapp || '').trim();
  if (phone && !/^\+?[\d\s()-]{7,20}$/.test(phone)) return bad('enter a phone number such as +234 803 123 4567.');
  if (whatsapp && !/^\+?[\d\s()-]{7,20}$/.test(whatsapp)) return bad('enter a WhatsApp number such as +234 803 123 4567.');
  const via = CHANNELS[f.notify_via] ? f.notify_via : 'app';
  if (via === 'whatsapp' && !waNumber(whatsapp || phone)) return bad('add a WhatsApp number (with the country code, e.g. +234) to be told on WhatsApp.');
  await env.DB.prepare('UPDATE people SET phone = ?, whatsapp = ?, notify_via = ? WHERE id = ?').bind(phone || null, whatsapp || null, via, person.id).run();
  return redirect('/me?msg=' + encodeURIComponent(`Profile saved. You will be told: ${CHANNELS[via].toLowerCase()}${via === 'app' ? '' : ' as well as in the app'}.`));
}

export const profileForm = (person, staff) => html`<h2>Profile and notifications</h2><form class="box" method="post" action="/me/settings">
  ${staff ? html`<label>Phone number (staff in my accounts can see it; students cannot)<input type="tel" name="phone" value="${person.phone || ''}" placeholder="+234 803 123 4567" maxlength="20"></label>` : html`<input type="hidden" name="phone" value="${person.phone || ''}">`}
  <label>WhatsApp number (if different)<input type="tel" name="whatsapp" value="${person.whatsapp || ''}" placeholder="+234 803 123 4567" maxlength="20"></label>
  <fieldset class="how"><legend>Tell me about moderation, new students and requests</legend>
    ${Object.entries(CHANNELS).map(([k, v]) => html`<label class="opt"><input type="radio" name="notify_via" value="${k}" ${(person.notify_via || 'app') === k ? 'checked' : ''}> <span><b>${k === 'app' ? v : `${v} and in the app`}</b><small>${k === 'app' ? 'Notices wait on your dashboard and in Notifications.' : k === 'email' ? 'Colleagues get a one-tap button to email you, sent from their own email. No cost.' : 'Colleagues get a one-tap button to message you on WhatsApp, sent from their own phone. No cost.'}</small></span></label>`)}
  </fieldset><button>Save profile</button></form>`;

// ---------------------------------------------------------------- students who joined by scanning in class

export async function joiners(ctx) {
  const { env, account, access, person, request, url } = ctx;
  need(access.staff, 'Only staff can see this page.');
  const ids = await myCourseIds(env, account.id, person.id);
  const all = access.manage || access.oversight;
  const mine = (cid) => all || ids.teach.has(cid);
  if (request.method === 'POST') {
    const f = await form(request);
    const picks = [].concat(f.pick || []).map(String);
    const rows = picks.map((p) => { const [cid, pid] = p.split(':'); return { cid: Number(cid), pid }; }).filter((r) => r.cid && r.pid && mine(r.cid));
    if (!rows.length) return go(ctx, '/joiners', 'Error: tick at least one student.');
    const stmt = { confirm: 'UPDATE registrations SET review = NULL WHERE course_id = ? AND person_id = ? AND account_id = ?',
      pending: "UPDATE registrations SET review = 'pending' WHERE course_id = ? AND person_id = ? AND account_id = ?",
      remove: 'DELETE FROM registrations WHERE course_id = ? AND person_id = ? AND account_id = ?' }[f.action];
    if (!stmt) return go(ctx, '/joiners');
    await env.DB.batch(rows.map((r) => env.DB.prepare(stmt).bind(r.cid, r.pid, account.id)));
    await audit(env, account.id, person.id, `joiners.${f.action}`, rows.map((r) => `${r.cid}:${r.pid}`).join(' '));
    const n = rows.length, s = n === 1 ? '' : 's';
    return go(ctx, '/joiners', f.action === 'confirm' ? `${n} student${s} confirmed on the course.` : f.action === 'pending' ? `${n} student${s} kept pending.` : `${n} student${s} removed from the course.`);
  }
  const { results } = await env.DB.prepare(`SELECT r.course_id, r.person_id, r.review, r.joined_at, c.code, c.title, p.name, p.email, st.matric, st.level
    FROM registrations r JOIN courses c ON c.id = r.course_id JOIN people p ON p.id = r.person_id LEFT JOIN students st ON st.person_id = r.person_id AND st.account_id = r.account_id
    WHERE r.account_id = ? AND r.review IS NOT NULL ORDER BY r.review, r.joined_at DESC`).bind(account.id).all();
  const list = results.filter((r) => mine(r.course_id));
  const tz = tzOf(account);
  const table = (rows) => html`<table><tr><th><span class="vh">Select</span></th><th>Student</th><th>Matric</th><th>Level</th><th>Course</th><th>Joined</th></tr>
    ${rows.map((r) => html`<tr><td><input type="checkbox" name="pick" value="${r.course_id}:${r.person_id}" aria-label="Select ${r.name}"></td><td>${r.name}<div class="muted small">${r.email}</div></td><td>${r.matric || ''}</td><td>${r.level || ''}</td><td>${r.code}</td>
      <td class="small">${r.joined_at ? `${fmtDate(localDate(r.joined_at, tz))} ${localTime(r.joined_at, tz)}` : ''}</td></tr>`)}</table>`;
  const actions = html`<p><button name="action" value="confirm">Confirm as students</button> <button class="quiet" name="action" value="pending">Keep pending</button> <button class="quiet" name="action" value="remove">Remove from course</button></p>`;
  const fresh = list.filter((r) => r.review === 'new'), held = list.filter((r) => r.review === 'pending');
  return page({ title: 'New in class', person, account, access, active: '/joiners', flash: url.searchParams.get('msg') || '', body: html`<h1>New in class</h1>
    <p class="muted">Students who were not on a course’s list can still check in by scanning the QR code in class: they are added to the course and their attendance counts. Review them here: confirm them as students of the course, keep them pending while you check, or remove them.</p>
    <h2>To review (${fresh.length})</h2>${fresh.length ? html`<form method="post">${table(fresh)}${actions}</form>` : html`<p class="muted">No one new.</p>`}
    <h2>Kept pending (${held.length})</h2>${held.length ? html`<form method="post">${table(held)}${actions}</form>` : html`<p class="muted">None.</p>`}` });
}
