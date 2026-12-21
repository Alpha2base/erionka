// Colour palettes, kept apart from theme.js so the layout can import them without an import cycle.

// name, light accent, light second accent, deep (3D button edge), dark-mode accent, dark-mode second accent, background glows.
export const PALETTES = {
  indigo: { name: 'Indigo', a: '#3b5bfd', b: '#7c3aed', deep: '#2a3fb8', da: '#7c8cff', db: '#c084fc', g1: '#7c9bff', g2: '#d9a8ff' },
  ocean: { name: 'Ocean', a: '#0369a1', b: '#0e7490', deep: '#0c4a6e', da: '#38bdf8', db: '#22d3ee', g1: '#7dd3fc', g2: '#99f6e4' },
  forest: { name: 'Forest', a: '#047857', b: '#4d7c0f', deep: '#064e3b', da: '#34d399', db: '#a3e635', g1: '#86efac', g2: '#d9f99d' },
  sunset: { name: 'Sunset', a: '#c2410c', b: '#be185d', deep: '#7c2d12', da: '#fb923c', db: '#f472b6', g1: '#fdba74', g2: '#f9a8d4' },
  royal: { name: 'Royal', a: '#6d28d9', b: '#a21caf', deep: '#4c1d95', da: '#a78bfa', db: '#e879f9', g1: '#c4b5fd', g2: '#f0abfc' },
  crimson: { name: 'Crimson', a: '#be123c', b: '#b45309', deep: '#881337', da: '#fb7185', db: '#fbbf24', g1: '#fda4af', g2: '#fde68a' },
  graphite: { name: 'Graphite', a: '#334155', b: '#0f766e', deep: '#0f172a', da: '#94a3b8', db: '#2dd4bf', g1: '#cbd5e1', g2: '#99f6e4' },
};
export const DEFAULT_PALETTE = 'indigo';

const rgba = (hex, a) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',')},${a})`;

// CSS for every palette except the default, which is the base stylesheet.
export const PALETTE_CSS = Object.entries(PALETTES).filter(([k]) => k !== DEFAULT_PALETTE).map(([k, p]) =>
  `html[data-palette=${k}]{--accent:${p.a};--accent2:${p.b};--deep:${p.deep};--glow:${rgba(p.a, 0.35)};--g1:${p.g1};--g2:${p.g2}}`
  + `@media (prefers-color-scheme:dark){html[data-palette=${k}]{--accent:${p.da};--accent2:${p.db};--glow:${rgba(p.da, 0.4)}}}`).join('\n');

export function paletteFrom(request) {
  const m = /(?:^|;\s*)palette=([a-z]+)/.exec(request.headers.get('cookie') || '');
  return m && PALETTES[m[1]] ? m[1] : DEFAULT_PALETTE;
}
