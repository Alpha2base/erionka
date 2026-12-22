// Colour themes: a background (3 dark, 7 light, or follow the device) and an accent palette, chosen
// separately. Both are kept in cookies, so the page arrives already in the right colours (no flash, and
// no inline script, which the content security policy forbids).

import { html, form, redirect } from './util.js';
import { page } from './layout.js';
import { safeNext } from './auth.js';
import { PALETTES, DEFAULT_PALETTE, paletteFrom, BACKGROUNDS, DEFAULT_BACKGROUND, backgroundFrom } from './palettes.js';

export async function themePage(ctx) {
  const { request, person, url } = ctx;
  const current = paletteFrom(request), bg = backgroundFrom(request);
  if (request.method === 'POST') {
    const f = await form(request);
    const secure = url.protocol === 'https:' ? '; Secure' : '';
    const keep = `; Path=/; SameSite=Lax; Max-Age=${400 * 86400}${secure}`;
    const to = f.next ? safeNext(f.next) : '/';
    if (f.bg !== undefined) {
      const pick = f.bg === 'auto' || !BACKGROUNDS[f.bg] ? DEFAULT_BACKGROUND : f.bg;
      return redirect(to, 303, { 'set-cookie': `bg=${pick}${keep}` });
    }
    const pick = PALETTES[f.palette] ? f.palette : DEFAULT_PALETTE;
    return redirect(to, 303, { 'set-cookie': `palette=${pick}${keep}` });
  }
  let next = url.searchParams.get('next') || '';
  const ref = request.headers.get('referer');
  if (!next && ref) { try { const r = new URL(ref); if (r.origin === url.origin && r.pathname !== '/theme') next = r.pathname + r.search; } catch { /* ignore */ } }
  const hidden = html`<input type="hidden" name="next" value="${next}">`;
  const bgTile = (k, b) => html`<form class="tile pal bgpick ${k === bg ? 'on' : ''}" method="post"><input type="hidden" name="bg" value="${k}">${hidden}
    <span class="sw bgsw" style="background:radial-gradient(60% 70% at 20% 15%,${b.g3},transparent 70%),radial-gradient(60% 70% at 90% 90%,${b.g4},transparent 70%),${b.bg}"><i style="background:${b.solid};color:${b.ink}">Aa</i></span>
    <b class="tl">${b.name}</b>${k === bg ? html`<small>In use</small>` : html`<button class="quiet">Use ${b.name}</button>`}</form>`;
  const group = (mode) => Object.entries(BACKGROUNDS).filter(([, b]) => b.mode === mode);
  return page({ title: 'Colour theme', person, body: html`<h1>Colour theme</h1>
    <p>Choose a background, then an accent colour. Both are kept on this device.</p>
    <h2>Background</h2>
    <div class="tiles palettes"><form class="tile pal bgpick ${bg === DEFAULT_BACKGROUND ? 'on' : ''}" method="post"><input type="hidden" name="bg" value="auto">${hidden}
      <span class="sw bgsw" style="background:linear-gradient(135deg,#eef1f8 50%,#0a0f24 50%)"><i style="background:#fff;color:#101a2b">Aa</i></span>
      <b class="tl">Follow my device</b>${bg === DEFAULT_BACKGROUND ? html`<small>In use</small>` : html`<button class="quiet">Use automatic</button>`}</form></div>
    <h3>Dark</h3><div class="tiles palettes">${group('dark').map(([k, b]) => bgTile(k, b))}</div>
    <h3>Light</h3><div class="tiles palettes">${group('light').map(([k, b]) => bgTile(k, b))}</div>
    <h2>Accent colour</h2><p class="muted small">Buttons, links and the glow behind the page. Each one has a light and a dark shade, so it suits any background.</p>
    <div class="tiles palettes">${Object.entries(PALETTES).map(([k, p]) => html`<form class="tile pal ${k === current ? 'on' : ''}" method="post">
      <input type="hidden" name="palette" value="${k}">${hidden}
      <span class="sw" style="background:linear-gradient(135deg,${p.a},${p.b})"></span><span class="dots"><i style="background:${p.a}"></i><i style="background:${p.b}"></i><i style="background:${p.g1}"></i><i style="background:${p.g2}"></i></span>
      <b class="tl">${p.name}</b>${k === current ? html`<small>In use</small>` : html`<button class="quiet">Use ${p.name}</button>`}</form>`)}</div>` });
}
