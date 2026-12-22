// Random spot checks. A phone unlock proves the phone, not the person: a student can hand a friend both phone and PIN.
// So the lecturer lets Erionka pick a few of those who checked in, calls their names, and answers "here" or "not here".
// "Not here" removes the check-in, tells the student, and stops them checking in to that class again.

import { html, form, redirect, nowIso, HttpError } from './util.js';
import { page } from './layout.js';
import { audit } from './data.js';
import { courseRights } from './teaching.js';
import { notify } from './notify.js';
import { tzOf, tzShort, localTime, localStamp } from './tz.js';

const SIZES = [3, 5, 10, 20];
const PICK_MS = 3 * 36e5;   // names can be picked until 3 hours after check-in closes

export const canPick = (m, now = Date.now()) => m.mode !== 'manual' && now < Date.parse(m.closes_at) + PICK_MS;

// Why this student may not check in to this class any more, or null.
export async function spotBlock(env, meetingId, personId) {
  const r = await env.DB.prepare("SELECT 1 FROM spot_checks WHERE meeting_id = ? AND person_id = ? AND result = 'missing'").bind(meetingId, personId).first();
  return r ? 'You were not in the room at a spot check for this class. See your lecturer.' : null;
}

// /a/<slug>/meetings/<id>/spot
export async function spotPage(ctx, mid) {
  const { env, account, person, request, url } = ctx;
  const m = await env.DB.prepare('SELECT m.*, c.code AS course_code FROM meetings m JOIN courses c ON c.id = m.course_id WHERE m.id = ? AND m.account_id = ?').bind(mid, account.id).first();
  if (!m) throw new HttpError(404, 'Class not found.');
  if (!(await courseRights(ctx, { id: m.course_id })).teach) throw new HttpError(403, 'Only the course’s lecturers can make spot checks.');
  const base = `/a/${account.slug}/meetings/${m.id}`;
  const back = (msg) => redirect(`${base}/spot${msg ? `?msg=${encodeURIComponent(msg)}` : ''}`);
  if (request.method === 'POST') {
    const f = await form(request);
    if (f.action === 'pick') {
      if (!canPick(m)) return back('Error: this class is over, so there is nobody to call.');
      const n = SIZES.includes(Number(f.n)) ? Number(f.n) : 5;
      // Anyone the lecturer marked by hand was seen already. Nobody is picked twice in one class.
      const r = await env.DB.prepare(`INSERT OR IGNORE INTO spot_checks (meeting_id, person_id, account_id, picked_by, picked_at)
        SELECT k.meeting_id, k.person_id, k.account_id, ?, ? FROM checkins k WHERE k.meeting_id = ? AND k.account_id = ? AND k.method IS NOT 'manual'
          AND NOT EXISTS (SELECT 1 FROM spot_checks s WHERE s.meeting_id = k.meeting_id AND s.person_id = k.person_id)
        ORDER BY RANDOM() LIMIT ?`).bind(person.id, nowIso(), m.id, account.id, n).run();
      if (!r.meta.changes) return back('Error: nobody is left to pick. Everyone who checked in was picked or marked by hand.');
      await audit(env, account.id, person.id, 'spot.pick', `meeting ${m.id}: ${r.meta.changes}`);
      return back('');
    }
    if (f.action === 'here' || f.action === 'missing') return back(await answer(ctx, m, String(f.person || ''), f.action));
    return back('');
  }

  const [picked, count] = await env.DB.batch([
    env.DB.prepare(`SELECT s.person_id, s.result, s.picked_at, p.name, st.matric FROM spot_checks s JOIN people p ON p.id = s.person_id
      LEFT JOIN students st ON st.person_id = s.person_id AND st.account_id = s.account_id
      WHERE s.meeting_id = ? AND s.account_id = ? ORDER BY s.result IS NOT NULL, s.picked_at DESC, p.name`).bind(m.id, account.id),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM checkins k WHERE k.meeting_id = ? AND k.method IS NOT 'manual'
      AND NOT EXISTS (SELECT 1 FROM spot_checks s WHERE s.meeting_id = k.meeting_id AND s.person_id = k.person_id)`).bind(m.id),
  ]);
  const list = picked.results, left = count.results[0].n, tz = tzOf(account);
  const waiting = list.filter((s) => !s.result), done = list.filter((s) => s.result);
  const btn = (s, action, label, cls = '') => html`<form class="inline" method="post"><input type="hidden" name="person" value="${s.person_id}"><button class="${cls}" name="action" value="${action}" aria-label="${label}: ${s.name}">${label}</button></form>`;
  const body = html`<p class="crumbs"><a href="/a/${account.slug}/courses/${m.course_id}?tab=attendance">${m.course_code}</a> › <a href="${base}">Register</a> › Spot check</p>
    <h1>Spot check · ${m.course_code}</h1><p class="muted">Class of ${localStamp(m.opens_at, tz)} ${tzShort(tz)}. Erionka picks names at random from those who checked in by phone. Call each name and look for a raised hand.</p>
    ${waiting.length ? html`<h2>Call these names</h2><div class="spots">${waiting.map((s) => html`<div class="card spot"><div><b>${s.name}</b><small>${s.matric || ''}</small></div><div>${btn(s, 'here', 'Here')} ${btn(s, 'missing', 'Not here', 'quiet')}</div></div>`)}</div>
      <p class="muted small">“Not here” removes the check-in, tells the student, and stops them checking in to this class again.</p>` : ''}
    ${canPick(m) ? (left ? html`<form class="box" method="post"><label>How many names?<select name="n">${SIZES.map((n) => html`<option value="${n}" ${n === 5 ? 'selected' : ''}>${n}</option>`)}</select></label>
      <button name="action" value="pick">${list.length ? 'Pick more names' : 'Pick names'}</button><p class="muted small">${left} checked in and not yet picked.</p></form>`
      : html`<p class="muted">${list.length ? 'Nobody else is left to pick.' : 'Nobody has checked in by phone yet.'}</p>`) : html`<p class="muted">Names can be picked until 3 hours after check-in closes.</p>`}
    ${done.length ? html`<h2>Answered</h2><table><tr><th>Matric</th><th>Name</th><th>Picked</th><th>Answer</th><th><span class="vh">Actions</span></th></tr>${done.map((s) => html`<tr><td>${s.matric || ''}</td><td>${s.name}</td><td>${localTime(s.picked_at, tz)}</td>
      <td>${s.result === 'here' ? html`<span class="good">Here</span>` : html`<span class="bad">Not here</span>`}</td><td>${s.result === 'here' ? btn(s, 'missing', 'Change to not here', 'quiet small') : btn(s, 'here', 'Change to here', 'quiet small')}</td></tr>`)}</table>` : ''}`;
  return page({ title: `Spot check · ${m.course_code}`, person, account, access: ctx.access, active: '/courses', body, flash: url.searchParams.get('msg') || '' });
}

async function answer(ctx, m, studentId, result) {
  const { env, account, person } = ctx;
  const s = await env.DB.prepare('SELECT s.result, p.name FROM spot_checks s JOIN people p ON p.id = s.person_id WHERE s.meeting_id = ? AND s.person_id = ? AND s.account_id = ?').bind(m.id, studentId, account.id).first();
  if (!s) throw new HttpError(404, 'This student was not picked.');
  if (s.result === result) return '';
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare('UPDATE spot_checks SET result = ?, decided_by = ?, decided_at = ? WHERE meeting_id = ? AND person_id = ?').bind(result, person.id, now, m.id, studentId),
    result === 'missing'
      ? env.DB.prepare('DELETE FROM checkins WHERE meeting_id = ? AND person_id = ? AND account_id = ?').bind(m.id, studentId, account.id)
      : env.DB.prepare("INSERT OR IGNORE INTO checkins (meeting_id, person_id, account_id, at, received_at, offline, method, marked_by) VALUES (?, ?, ?, ?, ?, 0, 'manual', ?)").bind(m.id, studentId, account.id, now, now, person.id),
  ]);
  await audit(env, account.id, person.id, `spot.${result}`, `meeting ${m.id}: ${studentId}`);
  const when = localStamp(m.opens_at, tzOf(account));
  if (result === 'missing') await notify(env, account.id, studentId, 'spot', `You were not in the room at a spot check in ${m.course_code} (${when}), so your attendance for that class was removed. If this is wrong, see your lecturer.`, `/a/${account.slug}/attendance`);
  else if (s.result === 'missing') await notify(env, account.id, studentId, 'spot', `Your attendance in ${m.course_code} (${when}) was restored after a spot check.`, `/a/${account.slug}/attendance`);
  return result === 'missing' ? `${s.name}: check-in removed.` : '';
}
