// Taking attendance for one class. The lecturer picks how:
//   - QR: a code on the projector (qr.js) that changes every 10 seconds, or a fixed one, with a typed code as fallback;
//   - typed code only: a 6-character code shown on screen, typed at /checkin;
//   - by hand: a register the lecturer ticks.
// Every class, however it was taken, has a register page where the lecturer can mark students present or absent by hand.

import { wantExport, exportBar, exportResponse } from './export.js';
import { openQr } from './qr.js';
import { html, form, redirect, nowIso, shortCode, fmtDate, HttpError } from './util.js';
import { page } from './layout.js';
import { canPick } from './spot.js';
import { audit } from './data.js';
import { courseRights } from './teaching.js';
import { tzOf, tzShort, toLocalInput, fromLocalInput, localTime, localDate } from './tz.js';

const need = (ok, msg = 'You do not have access to this page.') => { if (!ok) throw new HttpError(403, msg); };
const go = (ctx, path, msg) => redirect(`/a/${ctx.account.slug}${path}${msg ? `${path.includes('?') ? '&' : '?'}msg=${encodeURIComponent(msg)}` : ''}`);
export const METHODS = { scan: 'Scanned QR', code: 'Typed code', manual: 'Marked by hand' };
export const MODES = { qr: 'QR code', code: 'Typed code', manual: 'Register by hand' };
export const modeLabel = (m) => (m.qr_static ? 'Fixed QR code' : MODES[m.mode] || 'Typed code');
const SPOT = { here: 'Here', missing: 'Not here' };
const DURATIONS = [5, 10, 15, 20, 30, 45, 60];

async function courseFor(ctx, courseId) {
  const c = await ctx.env.DB.prepare('SELECT * FROM courses WHERE id = ? AND account_id = ?').bind(courseId, ctx.account.id).first();
  if (!c) throw new HttpError(404, 'Course not found.');
  need((await courseRights(ctx, c)).teach, 'Only the course’s lecturers can take attendance.');
  return c;
}

// ---------------------------------------------------------------- typed codes
// QR is the normal way. A lecturer turns typed codes on for one class (the box on the form, or the register page
// while check-in is open), for some days, or for as long as the course is small.

const CODE_DAYS = [0, 1, 3, 7, 14, 30];
const codeReason = (course, students, now = nowIso()) => course.code_until && course.code_until > now ? 'days' : course.code_small > 0 && students <= course.code_small ? 'small' : null;

export async function codeAllowed(env, course) {
  const n = (await env.DB.prepare('SELECT COUNT(*) AS n FROM registrations WHERE course_id = ? AND +account_id = ?').bind(course.id, course.account_id).first()).n;
  return Boolean(codeReason(course, n));
}

// POST /courses/<id>/codes
export async function codeSettings(ctx, courseId) {
  const { env, account, person, request } = ctx;
  const c = await courseFor(ctx, courseId);
  const f = await form(request);
  const days = Number(f.days), small = Number(f.small || 0);
  if (f.days !== 'keep' && !CODE_DAYS.includes(days)) return go(ctx, `/courses/${c.id}?tab=attendance`, 'Error: choose for how many days.');
  if (!Number.isInteger(small) || small < 0 || small > 100) return go(ctx, `/courses/${c.id}?tab=attendance`, 'Error: a small class has 100 students or fewer.');
  const until = f.days === 'keep' ? c.code_until : days ? new Date(Date.now() + days * 864e5).toISOString() : null;
  await env.DB.prepare('UPDATE courses SET code_until = ?, code_small = ? WHERE id = ? AND account_id = ?').bind(until, small, c.id, account.id).run();
  await audit(env, account.id, person.id, 'codes.course', `${c.code}: until ${until || 'off'}, small class ${small || 'off'}`);
  return go(ctx, `/courses/${c.id}?tab=attendance`, until && until > nowIso() ? `Typed codes are on for ${c.code} until ${fmtDate(localDate(until, tzOf(account)))}.` : small ? `Typed codes are on for ${c.code} while it has ${small} students or fewer.` : `Typed codes are off for ${c.code}. Students scan the QR code.`);
}

// POST /meetings/<id>/code: turn the typed code on or off for a class that is open now.
export async function meetingCode(ctx, mid) {
  const { env, account, person, request } = ctx;
  const m = await env.DB.prepare("SELECT * FROM meetings WHERE id = ? AND account_id = ? AND mode = 'qr'").bind(mid, account.id).first();
  if (!m) throw new HttpError(404, 'Class not found.');
  await courseFor(ctx, m.course_id);
  const on = (await form(request)).on === '1' ? 1 : 0;
  await env.DB.prepare('UPDATE meetings SET code_ok = ? WHERE id = ?').bind(on, m.id).run();
  await audit(env, account.id, person.id, 'codes.class', `meeting ${m.id}: ${on ? 'on' : 'off'}`);
  return go(ctx, `/meetings/${m.id}`, on ? `Typed code on. Students can type ${m.code}.` : 'Typed code off. Students scan the QR code.');
}

// The "Take attendance" form shown on a course page.
export function takeForm(account, course, students = 0) {
  const why = codeReason(course, students);
  const until = course.code_until && course.code_until > nowIso() ? course.code_until : null;
  const tz = tzOf(account);
  const local = toLocalInput(new Date().toISOString(), tz);   // in the account's time zone
  return html`<form class="box wide take" method="post" action="/a/${account.slug}/courses/${course.id}/attendance">
    <fieldset class="how"><legend>How do students check in?</legend>
      <label class="opt"><input type="radio" name="mode" value="qr" checked> <span><b>Changing QR code</b><small>Changes every 10 seconds, so a photo sent to a friend soon stops working. The safest way.</small></span></label>
      <label class="opt"><input type="radio" name="mode" value="fixed"> <span><b>Fixed QR code</b><small>Stays the same until check-in closes. Easier to scan on a slow phone, but a photo of it works for anyone it is sent to.</small></span></label>
      <label class="opt"><input type="radio" name="mode" value="code"> <span><b>Type a code</b><small>A 6-character code on screen; students type it at the check-in page.</small></span></label>
      <label class="opt"><input type="radio" name="mode" value="manual"> <span><b>Mark by hand</b><small>Tick names on a register. Works with no phones and no internet in the hall.</small></span></label>
    </fieldset>
    <div class="row"><label>Open for (QR or code)<select name="minutes">${DURATIONS.map((m) => html`<option value="${m}" ${m === 15 ? 'selected' : ''}>${m} minutes</option>`)}</select></label>
      <label>Class date and time (by hand, ${tzShort(tz)})<input type="datetime-local" name="when" value="${local}"></label></div>
    <label class="tick"><input type="checkbox" name="code_too" value="1" ${why ? 'checked' : ''}> <span>Also allow a typed code in this class, beside the QR</span></label>
    <button>Start</button></form>
  <details class="addev"><summary class="btn quiet">Typed codes for this course: ${why === 'days' ? `on until ${fmtDate(localDate(until, tz))}` : why === 'small' ? 'on (small class)' : 'off'}</summary>
    <form class="box" method="post" action="/a/${account.slug}/courses/${course.id}/codes">
      <p class="muted small">QR with phone unlock is safer: a typed code can be sent to a friend. Turn codes on for some days, or while the class is small enough to know every face.</p>
      <label>Allow typed codes for<select name="days">${until ? html`<option value="keep" selected>Until ${fmtDate(localDate(until, tz))} (as now)</option>` : ''}${CODE_DAYS.map((d) => html`<option value="${d}">${d === 0 ? 'No days (off)' : d === 1 ? '1 day' : `${d} days`}</option>`)}</select></label>
      <label>Always allow while the course has this many students or fewer (0 = never; it has ${students} now)<input type="number" name="small" min="0" max="100" value="${course.code_small || 0}"></label>
      <button>Save</button></form></details>`;
}

export async function takeAttendance(ctx, courseId) {
  const { env, account, person, request } = ctx;
  const c = await courseFor(ctx, courseId);
  const f = await form(request);
  const minutes = DURATIONS.includes(Number(f.minutes)) ? Number(f.minutes) : 15;
  if (f.mode === 'manual') {
    // datetime-local is in the account's time zone.
    const typed = fromLocalInput(f.when, tzOf(account));
    const t = typed ? new Date(typed) : new Date();
    if (Number.isNaN(t.getTime()) || t > new Date(Date.now() + 864e5)) return go(ctx, `/courses/${c.id}?tab=attendance`, 'Error: choose the date and time of the class.');
    const at = t.toISOString();
    const r = await env.DB.prepare("INSERT INTO meetings (account_id, course_id, code, opens_at, closes_at, created_by, created_at, mode) VALUES (?, ?, '-', ?, ?, ?, ?, 'manual')")
      .bind(account.id, c.id, at, at, person.id, nowIso()).run();
    return go(ctx, `/meetings/${r.meta.last_row_id}`, 'Register opened. Tick the students who are present, then save.');
  }
  if (f.mode === 'code') {
    const now = new Date();
    let code = shortCode();
    for (let i = 0; i < 5 && (await env.DB.prepare('SELECT 1 FROM meetings WHERE code = ? AND closes_at > ?').bind(code, now.toISOString()).first()); i++) code = shortCode();
    const r = await env.DB.prepare("INSERT INTO meetings (account_id, course_id, code, opens_at, closes_at, created_by, created_at, mode) VALUES (?, ?, ?, ?, ?, ?, ?, 'code')")
      .bind(account.id, c.id, code, now.toISOString(), new Date(now.getTime() + minutes * 60e3).toISOString(), person.id, now.toISOString()).run();
    return go(ctx, `/meetings/${r.meta.last_row_id}`);
  }
  return openQr(ctx, c, minutes, f.code_too === '1', f.mode === 'fixed');
}

// The register for one class: who is present and how, with marking by hand.
export async function register(ctx, mid) {
  const { env, account, person, request, url } = ctx;
  const m = await env.DB.prepare('SELECT m.*, c.code AS course_code, c.title AS course_title FROM meetings m JOIN courses c ON c.id = m.course_id WHERE m.id = ? AND m.account_id = ?').bind(mid, account.id).first();
  if (!m) throw new HttpError(404, 'Class not found.');
  const rights = await courseRights(ctx, { id: m.course_id });
  need(rights.view || ctx.access.oversight, 'Only the course’s lecturers and moderators can see this register.');
  const { results: list } = await env.DB.prepare(`SELECT p.id, p.name, st.matric, k.at, k.method, k.offline, k.device, k.passkey_id, p.passkey_unsupported,
      (SELECT 1 FROM phone_requests q WHERE q.person_id = p.id AND q.decision = 'approved' AND q.completed_at IS NULL AND q.effective_at > ?) AS changing, mb.name AS marked_by_name, sp.result AS spot
    FROM registrations r JOIN people p ON p.id = r.person_id LEFT JOIN students st ON st.person_id = p.id AND st.account_id = r.account_id
    LEFT JOIN checkins k ON k.meeting_id = ? AND k.person_id = p.id LEFT JOIN people mb ON mb.id = k.marked_by LEFT JOIN spot_checks sp ON sp.meeting_id = ? AND sp.person_id = p.id
    WHERE r.course_id = ? AND +r.account_id = ? ORDER BY st.matric, p.name`).bind(nowIso(), m.id, m.id, m.course_id, account.id).all();

  if (request.method === 'POST') {
    need(rights.teach, 'Only the course’s lecturers can change the register.');
    const fd = await request.formData();
    const all = fd.get('action') === 'all';
    // "Everyone" leaves out those who were not in the room at a spot check; a lecturer can still tick them by name.
    const want = new Set(all ? list.filter((s) => s.spot !== 'missing').map((s) => s.id) : fd.getAll('present').map(String));
    const now = nowIso();
    const add = list.filter((s) => want.has(s.id) && !s.at);
    // Only students the lecturer saw as present can be unticked: someone who scanned while the page was open stays.
    const saw = new Set(fd.getAll('was').map(String));
    const remove = all ? [] : list.filter((s) => !want.has(s.id) && s.at && saw.has(s.id));
    if (add.length || remove.length) {
      // One statement for any class size (the free plan allows 50 queries per request).
      const ids = (rows) => JSON.stringify(rows.map((s) => s.id));
      const log = [];
      for (const [what, rows] of [['present', add], ['absent', remove]]) {
        for (let i = 0; i < rows.length; i += 12) log.push(`meeting ${m.id}, ${what}: ${rows.slice(i, i + 12).map((s) => s.matric || s.id).join(', ')}`.slice(0, 500));
      }
      await env.DB.batch([
        env.DB.prepare("INSERT OR IGNORE INTO checkins (meeting_id, person_id, account_id, at, received_at, offline, method, marked_by) SELECT ?, value, ?, ?, ?, 0, 'manual', ? FROM json_each(?)")
          .bind(m.id, account.id, m.mode === 'manual' ? m.opens_at : now, now, person.id, ids(add)),
        env.DB.prepare('DELETE FROM checkins WHERE meeting_id = ? AND person_id IN (SELECT value FROM json_each(?))').bind(m.id, ids(remove)),
        env.DB.prepare("INSERT INTO audit (account_id, person_id, action, detail, at) SELECT ?, ?, 'register.edit', value, ? FROM json_each(?)").bind(account.id, person.id, now, JSON.stringify(log)),
      ]);
    }
    return go(ctx, `/meetings/${m.id}`, `Register saved: ${add.length} marked present, ${remove.length} marked absent.`);
  }

  const now = nowIso();
  const tz = tzOf(account);
  const open = m.mode !== 'manual' && m.opens_at <= now && m.closes_at > now;
  const present = list.filter((s) => s.at).length;
  const how = (s) => s.method ? METHODS[s.method] : s.device ? METHODS.scan : s.at ? METHODS.code : '';
  const fx = wantExport(url);
  if (fx) return exportResponse(fx, { filename: `${m.course_code}-register-${m.opens_at.slice(0, 10)}`, title: `${m.course_code} register, ${fmtDate(localDate(m.opens_at, tz))} ${localTime(m.opens_at, tz)} ${tzShort(tz)}`,
    subtitle: `${m.course_title} · ${account.name} · ${modeLabel(m)} · ${present} of ${list.length} present`,
    sheets: [{ name: 'Register', columns: ['Matric', 'Name', 'Present', 'How', 'Phone unlocked', 'Marked by', 'Spot check', `Time (${tzShort(tz)})`, 'Sent offline'],
      rows: list.map((s) => [s.matric || '', s.name, s.at ? 'Present' : 'Absent', how(s), s.passkey_id ? 'Yes' : '', s.marked_by_name || '', SPOT[s.spot] || '', s.at ? localTime(s.at, tz) : '', s.offline ? 'Yes' : '']) }] });
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();
  const shown = q ? list.filter((s) => `${s.name} ${s.matric || ''}`.toLowerCase().includes(q)) : list;
  const host = new URL(request.url).host;
  const body = html`<p class="crumbs"><a href="/a/${account.slug}/courses/${m.course_id}?tab=attendance">${m.course_code}</a> › Register</p>
    <div class="cal-bar"><h1>${m.course_code} · ${fmtDate(localDate(m.opens_at, tz))} ${localTime(m.opens_at, tz)} ${tzShort(tz)}</h1>
      <span class="tag">${modeLabel(m)}</span></div>
    ${open && m.mode === 'code' ? html`<div class="card codeboard"><div class="k">Go to <b>${host}/checkin</b> and type</div><div class="bigcode">${m.code}</div>
      <div class="k">Open until ${localTime(m.closes_at, tz)} ${tzShort(tz)}. Reload this page to see who has checked in.</div></div>` : ''}
    ${open && m.mode === 'qr' ? html`<p><a class="btn" href="/a/${account.slug}/meetings/${m.id}/live">Show the QR code on the projector</a></p>
      <form method="post" action="/a/${account.slug}/meetings/${m.id}/code"><input type="hidden" name="on" value="${m.code_ok ? '0' : '1'}">${m.code_ok ? html`Typed code <b class="mono">${m.code}</b> is on. ` : ''}<button class="quiet">${m.code_ok ? 'Turn the typed code off' : 'Allow a typed code in this class'}</button></form>` : ''}
    <div class="cards"><div class="card"><div class="k">Present</div><div class="v">${present}</div><div class="k">of ${list.length} registered</div></div>
      <div class="card"><div class="k">Rate</div><div class="v">${list.length ? Math.round((present / list.length) * 100) : 0}%</div></div>
      <div class="card"><div class="k">Phone unlocked</div><div class="v">${list.filter((s) => s.passkey_id).length}</div></div>
      <div class="card"><div class="k">Marked by hand</div><div class="v">${list.filter((s) => s.method === 'manual').length}</div></div></div>
    ${rights.teach && canPick(m) ? html`<p><a class="btn quiet" href="/a/${account.slug}/meetings/${m.id}/spot">Spot check</a> <span class="muted small">Pick a few names at random and see who is really here.</span></p>` : ''}
    ${exportBar(url, 'Download register')}
    <form class="filter" method="get"><label>Find a student <input name="q" value="${q}" placeholder="Name or matric"></label> <button class="quiet">Find</button>${q ? html` <a class="btn quiet" href="?">Clear</a>` : ''}</form>
    ${rights.teach ? html`<form method="post" class="inline"><input type="hidden" name="action" value="all"><button class="quiet">Mark everyone present</button></form>
      <p class="tickers"><button type="button" class="quiet small" data-tick="1">Tick everyone shown</button> <button type="button" class="quiet small" data-tick="0">Untick everyone shown</button> <span class="muted small" id="tick-count"></span></p>` : ''}
    <form method="post" class="register">
    <table><tr><th>Present</th><th>Matric</th><th>Name</th><th>How</th><th>Time</th></tr>
    ${shown.map((s) => html`<tr class="${s.at ? 'here' : ''}"><td><label class="tick-big"><input type="checkbox" name="present" value="${s.id}" ${s.at ? 'checked' : ''} ${rights.teach ? '' : 'disabled'} aria-label="${s.name} present"></label></td>
      <td>${s.matric || ''}</td><td>${s.name}</td><td class="small">${how(s)}${s.marked_by_name ? html` <span class="muted">(${s.marked_by_name})</span>` : ''}${s.passkey_id ? html` <span class="tag">verified</span>` : ''}${s.offline ? html` <span class="tag">offline</span>` : ''}${s.spot ? html` <span class="tag ${s.spot === 'here' ? 'ok-tag' : 'bad-tag'}">spot check: ${SPOT[s.spot].toLowerCase()}</span>` : ''}${s.changing ? html` <span class="tag warn-tag">phone change pending</span>` : s.passkey_unsupported ? html` <span class="tag">phone cannot be secured</span>` : ''}</td>
      <td class="small">${s.at ? `${localTime(s.at, tz)}` : html`<span class="muted">absent</span>`}</td></tr>`)}</table>
    ${list.filter((s) => s.at).map((s) => html`<input type="hidden" name="was" value="${s.id}">`)}
    ${q ? html`${list.filter((s) => !shown.includes(s) && s.at).map((s) => html`<input type="hidden" name="present" value="${s.id}">`)}` : ''}
    ${rights.teach ? html`<p><button>Save register</button></p><p class="muted small">Unticking a student removes their check-in, even a scanned one. Every change is recorded.</p>` : ''}</form>`;
  return page({ title: `${m.course_code} register`, person: ctx.person, account, access: ctx.access, active: '/courses', body, flash: url.searchParams.get('msg') || '' });
}
