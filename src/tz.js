// Time zones. Each account picks its country; the country sets the time zone used for every time shown
// or typed in that account (today's classes, the greeting, assessment opening and due times, registers).
// Times are still stored in UTC.

// [code, country, time zone]. Countries with several zones use the capital's.
export const COUNTRIES = [
  ['NG', 'Nigeria', 'Africa/Lagos'], ['GH', 'Ghana', 'Africa/Accra'], ['BJ', 'Benin', 'Africa/Porto-Novo'], ['TG', 'Togo', 'Africa/Lome'],
  ['CM', 'Cameroon', 'Africa/Douala'], ['SN', 'Senegal', 'Africa/Dakar'], ['SL', 'Sierra Leone', 'Africa/Freetown'], ['LR', 'Liberia', 'Africa/Monrovia'],
  ['GM', 'The Gambia', 'Africa/Banjul'], ['CI', "Côte d'Ivoire", 'Africa/Abidjan'], ['NE', 'Niger', 'Africa/Niamey'], ['TD', 'Chad', 'Africa/Ndjamena'],
  ['KE', 'Kenya', 'Africa/Nairobi'], ['UG', 'Uganda', 'Africa/Kampala'], ['TZ', 'Tanzania', 'Africa/Dar_es_Salaam'], ['RW', 'Rwanda', 'Africa/Kigali'],
  ['ET', 'Ethiopia', 'Africa/Addis_Ababa'], ['ZA', 'South Africa', 'Africa/Johannesburg'], ['ZM', 'Zambia', 'Africa/Lusaka'], ['ZW', 'Zimbabwe', 'Africa/Harare'],
  ['BW', 'Botswana', 'Africa/Gaborone'], ['NA', 'Namibia', 'Africa/Windhoek'], ['MW', 'Malawi', 'Africa/Blantyre'], ['EG', 'Egypt', 'Africa/Cairo'],
  ['MA', 'Morocco', 'Africa/Casablanca'], ['GB', 'United Kingdom', 'Europe/London'], ['IE', 'Ireland', 'Europe/Dublin'], ['FR', 'France', 'Europe/Paris'],
  ['DE', 'Germany', 'Europe/Berlin'], ['NL', 'Netherlands', 'Europe/Amsterdam'], ['US', 'United States (Eastern)', 'America/New_York'],
  ['CA', 'Canada (Eastern)', 'America/Toronto'], ['AE', 'United Arab Emirates', 'Asia/Dubai'], ['SA', 'Saudi Arabia', 'Asia/Riyadh'],
  ['IN', 'India', 'Asia/Kolkata'], ['PK', 'Pakistan', 'Asia/Karachi'], ['MY', 'Malaysia', 'Asia/Kuala_Lumpur'], ['CN', 'China', 'Asia/Shanghai'],
  ['AU', 'Australia (Sydney)', 'Australia/Sydney'],
];
export const DEFAULT_TZ = 'Africa/Lagos';
export const countryByCode = (code) => COUNTRIES.find((c) => c[0] === code) || null;
export const tzForCountry = (code) => countryByCode(code)?.[2] || DEFAULT_TZ;
export const ZONES = [...new Set(COUNTRIES.map((c) => c[2]))].sort();

export function validTz(tz) {
  try { new Intl.DateTimeFormat('en-GB', { timeZone: tz }); return true; } catch { return false; }
}
export const tzOf = (account) => (account?.timezone && validTz(account.timezone) ? account.timezone : DEFAULT_TZ);

const fmtCache = new Map();
function parts(date, tz) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short' });
    fmtCache.set(tz, f);
  }
  const o = {};
  for (const p of f.formatToParts(date)) o[p.type] = p.value;
  return o;
}

// Minutes the zone is ahead of UTC at that moment (e.g. 60 for Lagos).
export function offsetMin(tz, date = new Date()) {
  const p = parts(date, tz);
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour) % 24, Number(p.minute), Number(p.second));
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000);
}

const WD = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

// The local date (YYYY-MM-DD), weekday (1 = Monday) and minutes after midnight, in the zone.
export function localNow(tz, date = new Date()) {
  const p = parts(date, tz);
  return { date: `${p.year}-${p.month}-${p.day}`, weekday: WD[p.weekday], min: (Number(p.hour) % 24) * 60 + Number(p.minute), hour: Number(p.hour) % 24 };
}

// UTC ISO -> "YYYY-MM-DDTHH:MM" in the zone (for <input type="datetime-local">).
export function toLocalInput(iso, tz) {
  if (!iso || Number.isNaN(Date.parse(iso))) return '';
  const p = parts(new Date(iso), tz);
  return `${p.year}-${p.month}-${p.day}T${String(Number(p.hour) % 24).padStart(2, '0')}:${p.minute}`;
}

// "YYYY-MM-DDTHH:MM" typed in the zone -> UTC ISO, or null.
export function fromLocalInput(s, tz) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(s || ''))) return null;
  const guess = Date.parse(`${s}:00Z`);
  if (Number.isNaN(guess)) return null;
  let t = guess - offsetMin(tz, new Date(guess)) * 60000;
  t = guess - offsetMin(tz, new Date(t)) * 60000;   // second pass settles daylight-saving changes
  return new Date(t).toISOString();
}

// Short name for the zone, e.g. "WAT" or "GMT+1".
export function tzShort(tz, date = new Date()) {
  try {
    const n = new Intl.DateTimeFormat('en-GB', { timeZone: tz, timeZoneName: 'short' }).formatToParts(date).find((p) => p.type === 'timeZoneName')?.value;
    if (n && !/^GMT|^UTC/.test(n)) return n;
  } catch { /* fall through */ }
  const LABELS = { 'Africa/Lagos': 'WAT', 'Africa/Accra': 'GMT', 'Africa/Nairobi': 'EAT', 'Africa/Johannesburg': 'SAST', 'Asia/Kolkata': 'IST' };
  if (LABELS[tz]) return LABELS[tz];
  const o = offsetMin(tz, date);
  return o === 0 ? 'GMT' : `GMT${o > 0 ? '+' : '-'}${Math.floor(Math.abs(o) / 60)}${Math.abs(o) % 60 ? `:${String(Math.abs(o) % 60).padStart(2, '0')}` : ''}`;
}

// UTC ISO -> "YYYY-MM-DD HH:MM" and "HH:MM" in the zone.
export const localStamp = (iso, tz) => toLocalInput(iso, tz).replace('T', ' ');
export const localTime = (iso, tz) => toLocalInput(iso, tz).slice(11, 16);
export const localDate = (iso, tz) => toLocalInput(iso, tz).slice(0, 10);
