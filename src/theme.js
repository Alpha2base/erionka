// Colour themes. The choice is kept in a cookie, so the page arrives already in the right colours
// (no flash, and no inline script, which the content security policy forbids).

import { html, form, redirect } from './util.js';
import { page } from './layout.js';
import { safeNext } from './auth.js';
import { PALETTES, DEFAULT_PALETTE, paletteFrom } from './palettes.js';

export async function themePage(ctx) {
  const { request, person, url } = ctx;
  const current = paletteFrom(request);
  if (request.method === 'POST') {
    const f = await form(request);
    const pick = PALETTES[f.palette] ? f.palette : DEFAULT_PALETTE;
    const secure = url.protocol === 'https:' ? '; Secure' : '';
    return redirect(f.next ? safeNext(f.next) : '/', 303, { 'set-cookie': `palette=${pick}; Path=/; SameSite=Lax; Max-Age=${400 * 86400}${secure}` });
  }
  let next = url.searchParams.get('next') || '';
  const ref = request.headers.get('referer');
  if (!next && ref) { try { const r = new URL(ref); if (r.origin === url.origin && r.pathname !== '/theme') next = r.pathname + r.search; } catch { /* ignore */ } }
  return page({ title: 'Colour theme', person, body: html`<h1>Colour theme</h1>
    <p>Pick the colours you like. It is kept on this device and works with light and dark mode.</p>
    <div class="tiles palettes">${Object.entries(PALETTES).map(([k, p]) => html`<form class="tile pal ${k === current ? 'on' : ''}" method="post">
      <input type="hidden" name="palette" value="${k}"><input type="hidden" name="next" value="${next}">
      <span class="sw" style="background:linear-gradient(135deg,${p.a},${p.b})"></span><span class="dots"><i style="background:${p.a}"></i><i style="background:${p.b}"></i><i style="background:${p.g1}"></i><i style="background:${p.g2}"></i></span>
      <b class="tl">${p.name}</b>${k === current ? html`<small>In use</small>` : html`<button class="quiet">Use ${p.name}</button>`}</form>`)}</div>` });
}
