// Site details the platform owner can change without a deploy: who runs the site, how to reach them, and the
// wording at the top of the landing page. Kept as one JSON row in the settings table.

import { html, form, redirect, HttpError } from './util.js';
import { page } from './layout.js';
import { googleConfigured, isOwner } from './auth.js';
import { audit } from './data.js';

export const SITE_FIELDS = {
  operator: { label: 'Who runs this site (person or organisation)', max: 120 },
  email: { label: 'Public contact email', max: 120, type: 'email' },
  address: { label: 'Postal address (used in the privacy policy)', max: 200 },
  headline: { label: 'Landing page headline (empty for the default)', max: 90 },
  intro: { label: 'Landing page introduction (empty for the default)', max: 500, rows: 4 },
  announcement: { label: 'Announcement at the top of the landing page (empty for none)', max: 300, rows: 2 },
};

export async function siteDetails(env) {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'site_details'").first();
  let saved = {};
  try { saved = JSON.parse(row?.value || '{}') || {}; } catch { /* use the defaults */ }
  return Object.fromEntries(Object.keys(SITE_FIELDS).map((k) => [k, String(saved[k] || '')]));
}

// POST /owner/site
export async function saveSiteDetails(ctx) {
  const { env, person, request } = ctx;
  if (!isOwner(env, person)) throw new HttpError(403, 'Only the platform owner can change the site details.');
  const f = await form(request);
  const next = Object.fromEntries(Object.entries(SITE_FIELDS).map(([k, d]) => [k, String(f[k] || '').replace(/\r\n/g, '\n').trim().slice(0, d.max)]));
  if (next.email && !/^[^\s@<>"?&]+@[^\s@<>"?&]+\.[a-z]{2,}$/i.test(next.email)) {
    return page({ title: 'Site details', person, flash: 'Error: enter a contact email such as hello@example.com. Nothing was saved.', body: siteForm(next) });
  }
  await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('site_details', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").bind(JSON.stringify(next)).run();
  await audit(env, null, person.id, 'site.details');
  return redirect('/owner?msg=' + encodeURIComponent('Site details saved. They are live now.'));
}

export const siteForm = (s) => html`<h2 id="site">Site details</h2><p class="muted">Everything here is public. Changes appear on the <a href="/">landing page</a> at once.</p>
  <form class="box wide" method="post" action="/owner/site">
    ${Object.entries(SITE_FIELDS).map(([k, d]) => html`<label>${d.label}${d.rows
      ? html`<textarea name="${k}" rows="${d.rows}" maxlength="${d.max}">${s[k]}</textarea>`
      : html`<input type="${d.type || 'text'}" name="${k}" value="${s[k]}" maxlength="${d.max}">`}</label>`)}
    <button>Save site details</button></form>`;

// GET /owner/login: the owner's own way in. It uses the same Google sign-in as everyone else, so there is no
// separate password to leak; OWNER_EMAILS decides who gets through.
export function ownerLogin(ctx) {
  const { env, person } = ctx;
  if (isOwner(env, person)) return redirect('/owner');
  const google = googleConfigured(env), named = Boolean(String(env.OWNER_EMAILS || '').trim());
  return page({ title: 'Owner sign-in', person, body: html`<h1>Owner sign-in</h1>
    <p>For the person who runs this site. Students and staff should use the <a href="/login">normal sign-in</a>.</p>
    ${person ? html`<div class="note err">You are signed in as ${person.email}, which is not an owner of this site.</div>` : ''}
    ${google && named ? html`<p><a class="btn" href="/auth/google?next=%2Fowner">${person ? 'Use another Google account' : 'Sign in with Google'}</a></p>`
      : html`<div class="note">Owner sign-in is not ready on this copy. Still to set in Cloudflare:<ul>${google ? '' : html`<li>GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET</li>`}${named ? '' : html`<li>OWNER_EMAILS</li>`}</ul>The steps are in docs/SETUP.md.</div>`}` });
}
