// Colour palettes, kept apart from theme.js so the layout can import them without an import cycle.

// name, light accent, light second accent, rail (menu panel; white text must stay readable), deep (3D button edge), dark-mode accent, dark-mode second accent, background glows.
export const PALETTES = {
  indigo: { name: 'Indigo', rail: '#1c2a78', a: '#3b5bfd', b: '#7c3aed', deep: '#2a3fb8', da: '#7c8cff', db: '#c084fc', g1: '#7c9bff', g2: '#d9a8ff' },
  ocean: { name: 'Ocean', rail: '#0b3f5e', a: '#0369a1', b: '#0e7490', deep: '#0c4a6e', da: '#38bdf8', db: '#22d3ee', g1: '#7dd3fc', g2: '#99f6e4' },
  forest: { name: 'Forest', rail: '#064236', a: '#047857', b: '#4d7c0f', deep: '#064e3b', da: '#34d399', db: '#a3e635', g1: '#86efac', g2: '#d9f99d' },
  sunset: { name: 'Sunset', rail: '#6b2710', a: '#c2410c', b: '#be185d', deep: '#7c2d12', da: '#fb923c', db: '#f472b6', g1: '#fdba74', g2: '#f9a8d4' },
  royal: { name: 'Royal', rail: '#431a86', a: '#6d28d9', b: '#a21caf', deep: '#4c1d95', da: '#a78bfa', db: '#e879f9', g1: '#c4b5fd', g2: '#f0abfc' },
  crimson: { name: 'Crimson', rail: '#741030', a: '#be123c', b: '#b45309', deep: '#881337', da: '#fb7185', db: '#fbbf24', g1: '#fda4af', g2: '#fde68a' },
  graphite: { name: 'Graphite', rail: '#141c30', a: '#334155', b: '#0f766e', deep: '#0f172a', da: '#94a3b8', db: '#2dd4bf', g1: '#cbd5e1', g2: '#99f6e4' },
};
export const DEFAULT_PALETTE = 'indigo';

// Backgrounds: 3 dark and 7 light. Each sets the page colour, cards, text and two background glows.
// "auto" (the default) follows the device's light or dark setting.
const D = (name, bg, card, solid, ink, muted, g3, g4) => ({ mode: 'dark', name, bg, card, solid, ink, muted, g3, g4 });
const L = (name, bg, card, solid, ink, muted, g3, g4) => ({ mode: 'light', name, bg, card, solid, ink, muted, g3, g4 });
export const BACKGROUNDS = {
  midnight: D('Midnight', '#0a0f24', 'rgba(22,29,62,.72)', '#141b3d', '#e9ecff', '#9aa3c7', '#2b3a8f', '#5b2a86'),
  charcoal: D('Charcoal', '#121316', 'rgba(32,34,40,.78)', '#1d1f24', '#ececf1', '#a1a4ae', '#2f3540', '#3b3346'),
  abyss: D('Deep sea', '#04161a', 'rgba(10,40,46,.74)', '#0b2a30', '#e3fbf8', '#8fb8b4', '#0f5257', '#173f6b'),
  cloud: L('Cloud', '#eef1f8', 'rgba(255,255,255,.78)', '#ffffff', '#101a2b', '#5b6678', '#7ff0e0', '#ffc2e0'),
  paper: L('Paper', '#f7f3ea', 'rgba(255,253,247,.82)', '#fffdf7', '#2a2319', '#6f6455', '#f3d9a4', '#e9c7b5'),
  mint: L('Mint', '#ecf8f2', 'rgba(255,255,255,.8)', '#ffffff', '#0f2a20', '#4f6b60', '#a7f3d0', '#bae6fd'),
  sky: L('Sky', '#eaf4fd', 'rgba(255,255,255,.8)', '#ffffff', '#0d2238', '#52667c', '#bae6fd', '#c7d2fe'),
  blush: L('Blush', '#fbeff3', 'rgba(255,255,255,.8)', '#ffffff', '#2d1420', '#74586a', '#fbcfe8', '#fde68a'),
  sand: L('Sand', '#f6efe4', 'rgba(255,252,246,.82)', '#fffcf6', '#2b2118', '#75644f', '#fcd9a8', '#d9f99d'),
  lavender: L('Lavender', '#f2effb', 'rgba(255,255,255,.8)', '#ffffff', '#1d1838', '#625b80', '#ddd6fe', '#a5f3fc'),
};
export const DEFAULT_BACKGROUND = 'auto';

const rgba = (hex, a) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',')},${a})`;
const DARK_SHADOW = '--shadow:0 1px 0 rgba(255,255,255,.06) inset,0 12px 30px -12px rgba(0,0,0,.6);--lift:0 1px 0 rgba(255,255,255,.08) inset,0 26px 60px -20px rgba(0,0,0,.75),0 0 0 1px rgba(124,140,255,.25);--line:rgba(255,255,255,.1);--good:#3ddc97;--bad:#ff6b7d;--warn:#f5b84a';
const LIGHT_SHADOW = '--shadow:0 1px 0 rgba(255,255,255,.9) inset,0 10px 30px -12px rgba(16,26,43,.25),0 2px 6px -2px rgba(16,26,43,.08);--lift:0 1px 0 rgba(255,255,255,.9) inset,0 24px 50px -18px rgba(40,50,120,.4),0 6px 14px -6px rgba(16,26,43,.15);--line:rgba(16,26,43,.1);--good:#0f7a4b;--bad:#d92d3a;--warn:#9a6700';

// Accent colours follow the background chosen (light or dark), or the device when the background is "auto".
const accentVars = (p, dark) => (dark ? `--accent:${p.da};--accent2:${p.db};--glow:${rgba(p.da, 0.4)}` : `--accent:${p.a};--accent2:${p.b};--glow:${rgba(p.a, 0.35)}`);
export const PALETTE_CSS = [
  ...Object.entries(BACKGROUNDS).map(([k, b]) => `html[data-bg=${k}]{color-scheme:${b.mode};--bg:${b.bg};--card:${b.card};--solid:${b.solid};--ink:${b.ink};--muted:${b.muted};--g3:${b.g3};--g4:${b.g4};${b.mode === 'dark' ? DARK_SHADOW : LIGHT_SHADOW}}`),
  'html[data-mode=dark] body::before{opacity:.35}html[data-mode=dark] body::after{opacity:.3}html[data-mode=light] body::before{opacity:.55}html[data-mode=light] body::after{opacity:.4}',
  ...Object.entries(PALETTES).map(([k, p]) => {
    const sel = k === DEFAULT_PALETTE ? 'html' : `html[data-palette=${k}]`;
    return (k === DEFAULT_PALETTE ? '' : `${sel}{${accentVars(p, false)};--deep:${p.deep};--rail:${p.rail};--g1:${p.g1};--g2:${p.g2}}@media (prefers-color-scheme:dark){${sel}{${accentVars(p, true)}}}`)
      + `${sel}[data-mode=light]{${accentVars(p, false)}}${sel}[data-mode=dark]{${accentVars(p, true)}}`;
  }),
].join('\n');

export function paletteFrom(request) {
  const m = /(?:^|;\s*)palette=([a-z]+)/.exec(request.headers.get('cookie') || '');
  return m && PALETTES[m[1]] ? m[1] : DEFAULT_PALETTE;
}
export function backgroundFrom(request) {
  const m = /(?:^|;\s*)bg=([a-z]+)/.exec(request.headers.get('cookie') || '');
  return m && BACKGROUNDS[m[1]] ? m[1] : DEFAULT_BACKGROUND;
}
// The attributes put on <html> for the chosen palette and background.
export function themeAttrs(request) {
  const p = paletteFrom(request), b = backgroundFrom(request);
  return `${p !== DEFAULT_PALETTE ? ` data-palette="${p}"` : ''}${b !== DEFAULT_BACKGROUND ? ` data-bg="${b}" data-mode="${BACKGROUNDS[b].mode}"` : ''}`;
}
