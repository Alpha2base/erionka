// More ways to see the calendar: the departmental timetable grid (days down, hours across), an agenda, rooms, and the whole semester.

import { html, raw, fmtDate, fmtTime, DAYS } from './util.js';
import { addDays, weekday, lanes } from './calendar.js';

const OPEN = 6 * 60, SHUT = 20 * 60;   // 6:00 a.m. to 8:00 p.m.; wider only if a class falls outside
const hueOf = (s) => ((s.level / 100) * 67) % 360;
const clock = (m) => `${((m / 60 + 11) % 12) + 1}:00`;
const hourLabel = (m) => `${clock(m)} – ${clock(m + 60)} ${m + 60 <= 12 * 60 - 1 ? 'a.m.' : 'p.m.'}`;
const plural = (n) => `${n} class${n === 1 ? '' : 'es'}`;
// Monday to Friday, and Saturday or Sunday only when something is on.
const shownDays = (get, from) => [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(from, i)).filter((d) => weekday(d) < 6 || get(d).classes.length || get(d).allDay.length);

export function timetableView({ get, from, today, link, chip, base }) {
  const days = shownDays(get, from), all = days.flatMap((d) => get(d).classes);
  const start = Math.min(OPEN, ...all.map((s) => Math.floor(s.start_min / 60) * 60)), end = Math.max(SHUT, ...all.map((s) => Math.ceil(s.end_min / 60) * 60));
  const hours = Array.from({ length: (end - start) / 60 }, (_, i) => start + i * 60), at = (m) => (m - start) / (end - start);
  const levels = [...new Set(all.map((s) => s.level))].sort((a, b) => a - b);
  return html`${all.length ? '' : html`<p class="note">No classes this week.</p>`}
    <div class="tt" tabindex="0" role="region" aria-label="Timetable, scrolls sideways"><div class="tt-in" style="--hours:${hours.length};--noon:${at(720)}">
      <div class="tt-row tt-top" aria-hidden="true"><span class="tt-day"></span><div class="tt-hours">${hours.map((m) => html`<span>${hourLabel(m)}</span>`)}</div></div>
      ${days.map((d) => { const it = get(d), ls = lanes(it.classes), high = Math.max(1, ...ls.map((l) => l.of));
        return html`<section class="tt-row${d === today ? ' today' : ''}" aria-label="${DAYS[weekday(d)]} ${fmtDate(d)}"><a class="tt-day" href="${link('day', d)}"><b>${DAYS[weekday(d)]}</b><small>${fmtDate(d)}</small>${it.allDay.map(chip)}</a>
          <div class="tt-track" style="--high:${high}">${ls.map(({ s, lane, of }) => html`<a class="tt-cl${s.start_min < 720 && s.end_min > 720 ? ' over' : ''}" href="${base}/courses/${s.course_id}" title="${s.title}${s.lecturer ? ` · ${s.lecturer}` : ''}" style="--h:${hueOf(s)};--t:${at(s.start_min)};--l:${(s.end_min - s.start_min) / (end - start)};--lane:${lane};--of:${of}"><b>${s.code}</b><span>${s.venue}</span><small>${fmtTime(s.start_min)}–${fmtTime(s.end_min)}</small></a>`)}</div></section>`; })}</div></div>
    ${levels.length > 1 ? html`<p class="legend">${levels.map((l) => html`<span class="tt-key" style="--h:${hueOf({ level: l })}">${l} level</span>`)}</p>` : ''}`;
}

export function agendaView({ get, from, to, today, link, chip, cls }) {
  const days = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (get(d).classes.length || get(d).allDay.length) days.push(d);
  return days.length ? html`<div class="ag">${days.map((d) => html`<section class="ag-day${d === today ? ' today' : ''}"><h2><a href="${link('day', d)}"><b>${Number(d.slice(8))}</b><span>${DAYS[weekday(d)]}<small>${d === today ? 'Today' : fmtDate(d)}</small></span></a></h2>
    <div>${get(d).allDay.length ? html`<p class="ag-ev">${get(d).allDay.map(chip)}</p>` : ''}${get(d).classes.length ? html`<ol class="agenda">${get(d).classes.map((s) => html`<li>${cls(s, true)}</li>`)}</ol>` : ''}</div></section>`)}</div>` : html`<p class="muted">Nothing in these two weeks.</p>`;
}

// venues: every room (for those who manage the timetable), so free rooms show too; otherwise only rooms in use.
export function roomsView({ get, from, today, link, base, venues }) {
  const days = shownDays(get, from), rooms = new Map(venues.map((v) => [v.id, v]));
  for (const d of days) for (const s of get(d).classes) if (!rooms.has(s.venue_id)) rooms.set(s.venue_id, { id: s.venue_id, name: s.venue, capacity: s.capacity });
  const list = [...rooms.values()].sort((a, b) => a.name.localeCompare(b.name));
  if (!list.length) return html`<p class="muted">No rooms in use this week.</p>`;
  return html`<div class="rooms" tabindex="0" role="region" aria-label="Rooms, scrolls sideways"><table><thead><tr><th scope="col">Room</th>${days.map((d) => html`<th scope="col" class="${d === today ? 'today' : ''}"><a href="${link('day', d)}">${DAYS[weekday(d)].slice(0, 3)} ${Number(d.slice(8))}</a></th>`)}</tr></thead>
    <tbody>${list.map((v) => html`<tr><th scope="row">${v.name}${v.capacity ? html`<small>${v.capacity} seats</small>` : ''}</th>${days.map((d) => { const here = get(d).classes.filter((s) => s.venue_id === v.id);
      return html`<td>${here.length ? here.map((s) => html`<a class="rm" href="${base}/courses/${s.course_id}" title="${s.title}" style="--h:${hueOf(s)}"><b>${fmtTime(s.start_min)}–${fmtTime(s.end_min)}</b> ${s.code}</a>`) : html`<span class="muted small">No class</span>`}</td>`; })}</tr>`)}</tbody></table></div>`;
}

export function semesterView({ get, from, to, today, link, chip, sem }) {
  const weeks = [];
  for (let m = from, n = 0; m <= to; m = addDays(m, 7)) {
    const days = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(m, i)), last = days[6];
    const teaching = last >= sem.lectures_start && m <= sem.lectures_end;
    if (teaching) n++;
    weeks.push({ days, label: teaching ? `Week ${n}` : last >= sem.exams_start && m <= sem.exams_end ? 'Exams' : 'Break', events: [...new Map(days.flatMap((d) => get(d).allDay).map((e) => [e.title + e.kind, e])).values()] });
  }
  const top = Math.max(1, ...weeks.flatMap((w) => w.days.map((d) => get(d).classes.length)));
  return html`<div class="sem" tabindex="0" role="region" aria-label="Semester, scrolls sideways"><table><thead><tr><th scope="col">Week</th>${DAYS.slice(1).map((d) => html`<th scope="col">${d.slice(0, 3)}</th>`)}<th scope="col">What is on</th></tr></thead>
    <tbody>${weeks.map((w) => html`<tr class="${w.days.includes(today) ? 'now' : ''}"><th scope="row">${w.label}<small>${fmtDate(w.days[0])}</small></th>
      ${w.days.map((d) => { const it = get(d), n = it.classes.length, kind = ['closure', 'key', 'event', 'course'].find((k) => it.allDay.some((e) => e.kind === k)); return html`<td><a class="sd${kind ? ` sd-${kind}` : ''}${d === today ? ' today' : ''}" style="--p:${Math.round((n / top) * 55)}%" ${d === today ? raw('aria-current="date"') : ''} href="${link('day', d)}"><b>${Number(d.slice(8))}</b><small>${n || ''}</small><span class="vh">${n ? plural(n).replace(/^\d+/, '') : 'no classes'}${it.allDay.map((e) => `, ${e.title}`).join('')}</span></a></td>`; })}
      <td class="sem-ev">${w.events.map(chip)}</td></tr>`)}</tbody></table></div>
    <p class="muted small">The small number is how many classes there are that day. A darker day is a busier one.</p>`;
}
