// Small shared helpers: safe HTML, ids, dates and times, responses.

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

// Marks a string as already-safe HTML.
export class Html { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Html(String(s));

// Tagged template: interpolated values are escaped unless they are Html (or arrays of Html).
export function html(strings, ...values) {
  let out = strings[0];
  values.forEach((v, i) => { out += part(v) + strings[i + 1]; });
  return new Html(out);
}
function part(v) {
  if (v instanceof Html) return v.s;
  if (Array.isArray(v)) return v.map(part).join('');
  if (v === null || v === undefined || v === false) return '';
  return esc(v);
}

export const nowIso = () => new Date().toISOString();

export function randomId(bytes = 12) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Short codes people type on a phone: no 0/O or 1/I/L.
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function shortCode(n = 6) {
  const a = crypto.getRandomValues(new Uint8Array(n));
  return [...a].map((b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
}

// Web-address-safe name, at most 64 characters, cut at a word boundary.
export function slugify(s) {
  let out = String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '')
    .trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  if (out.length > 64) out = out.slice(0, 65).replace(/-[^-]*$/, '');
  return out;
}

export const isIsoDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));

// "08:30" -> 510
export function parseTime(s) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '').trim());
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}
export const fmtTime = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export const DAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function fmtDate(iso) {
  if (!isIsoDate(iso)) return String(iso || '');
  return `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
}

export async function form(request) {
  const fd = await request.formData();
  const o = {};
  for (const [k, v] of fd.entries()) o[k] = typeof v === 'string' ? v.trim() : v;
  return o;
}

export const text = (s, status = 200) => new Response(s, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } });
export const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
export const redirect = (to, status = 303, headers = {}) => new Response(null, { status, headers: { location: to, ...headers } });

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// Levels: typed by hand, in hundreds from 100 to 1000 (postgraduate and long programmes go past 400).
// Suggestions come from the shared <datalist id="level-hints"> in the page layout.
export const LEVEL_HINTS = [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000];
export function parseLevel(v) {
  const n = Number(String(v ?? '').replace(/\s*l(evel)?$/i, '').trim());
  return Number.isInteger(n) && n >= 100 && n <= 1000 && n % 100 === 0 ? n : null;
}
export const LEVEL_ERROR = 'Error: type a level in hundreds, from 100 to 1000 (for example 400 or 700).';
export const levelInput = (name = 'level', value = '', { required = true } = {}) =>
  html`<input type="number" name="${name}" value="${value}" min="100" max="1000" step="100" list="level-hints" inputmode="numeric" placeholder="e.g. 400" ${required ? raw('required') : ''}>`;
