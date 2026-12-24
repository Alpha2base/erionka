// Teaching: course materials (links, Drive files, embeds) and assessments (quiz, CA, assignment, exam)
// with a question builder, timed online answering, automatic marking, a mark sheet and released results.

import { html, raw, form, redirect, nowIso, fmtDate, HttpError } from './util.js';
import { page } from './layout.js';
import { myCourseIds, studentRecord, audit } from './data.js';
import { wantExport, exportBar, exportResponse } from './export.js';
import { tzOf, tzShort, toLocalInput, fromLocalInput, localStamp, localDate, localTime } from './tz.js';
import { notify, notifyMany, reachList } from './notify.js';
import { rowsFromForm, mapColumns } from './sheets.js';

const need = (ok, msg = 'You do not have access to this page.') => { if (!ok) throw new HttpError(403, msg); };
const view = (ctx, title, active, body) => page({ title, person: ctx.person, account: ctx.account, access: ctx.access, active, body, flash: ctx.url.searchParams.get('msg') || '' });
const go = (ctx, path, msg) => redirect(`/a/${ctx.account.slug}${path}${msg ? `${path.includes('?') ? '&' : '?'}msg=${encodeURIComponent(msg)}` : ''}`);

export const KINDS = { quiz: 'Quiz', ca: 'Continuous assessment', assignment: 'Assignment', exam: 'Exam' };
const MODES = { online: 'Answer online here', upload: 'Hand in a link (Google Drive file)', external: 'Embedded Google Form or Jotform', offline: 'On paper (marks entered here)' };
export const QTYPES = { choice: 'Multiple choice', checkbox: 'Checkboxes (pick several)', dropdown: 'Dropdown', short: 'Short answer', paragraph: 'Paragraph', number: 'Number', scale: 'Linear scale (1 to 5)', date: 'Date', link: 'Link (e.g. Google Drive)' };

// ---------------------------------------------------------------- who may do what

// Per course: teach (leader or lecturer: edit, mark), moderate (see and comment), view (see everything).
export async function courseRights(ctx, course) {
  const { env, account, access, person } = ctx;
  const ids = await myCourseIds(env, account.id, person.id);
  const all = access.oversight;
  const teach = access.manage || ids.teach.has(course.id);
  return { teach, moderate: ids.moderate.has(course.id), view: all || teach || ids.moderate.has(course.id), ids };
}

async function getCourse(ctx, id) {
  const c = await ctx.env.DB.prepare('SELECT c.*, p.name AS leader FROM courses c LEFT JOIN people p ON p.id = c.lecturer_id WHERE c.id = ? AND c.account_id = ?').bind(Number(id), ctx.account.id).first();
  if (!c) throw new HttpError(404, 'Course not found.');
  return c;
}

const registered = async (ctx, courseId) => !!(await ctx.env.DB.prepare('SELECT 1 FROM registrations WHERE course_id = ? AND person_id = ? AND account_id = ?').bind(courseId, ctx.person.id, ctx.account.id).first());

// ---------------------------------------------------------------- embeds

// Pages that may be shown inside Erionka. Anything else is shown as a plain link.
export const FRAME_HOSTS = ['https://www.youtube-nocookie.com', 'https://docs.google.com', 'https://drive.google.com', 'https://form.jotform.com', 'https://player.vimeo.com'];

export function embedUrl(u) {
  let url;
  try { url = new URL(u); } catch { return null; }
  if (url.protocol !== 'https:') return null;
  const h = url.hostname.replace(/^www\./, '');
  if (h === 'youtube.com' || h === 'm.youtube.com') { const v = url.searchParams.get('v'); return v && /^[\w-]{6,20}$/.test(v) ? `https://www.youtube-nocookie.com/embed/${v}` : null; }
  if (h === 'youtu.be') { const v = url.pathname.slice(1); return /^[\w-]{6,20}$/.test(v) ? `https://www.youtube-nocookie.com/embed/${v}` : null; }
  if (h === 'vimeo.com') { const v = url.pathname.split('/')[1]; return /^\d+$/.test(v) ? `https://player.vimeo.com/video/${v}` : null; }
  if (h === 'docs.google.com') {
    if (url.pathname.startsWith('/forms/')) { url.searchParams.set('embedded', 'true'); return url.toString(); }
    return url.toString().replace(/\/(edit|view)([?#].*)?$/, '/preview');
  }
  if (h === 'drive.google.com') return url.toString().replace(/\/(view|edit)([?#].*)?$/, '/preview');
  if (h === 'form.jotform.com' || h === 'jotform.com' || h === 'eu.jotform.com') { const id = url.pathname.split('/').filter(Boolean).pop(); return /^\d+$/.test(id || '') ? `https://form.jotform.com/${id}` : null; }
  return null;
}
const frame = (src, title) => html`<div class="embed"><iframe src="${src}" title="${title}" loading="lazy" allowfullscreen referrerpolicy="no-referrer"></iframe></div>`;
const safeUrl = (u) => { try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:' ? x.toString() : null; } catch { return null; } };

// ---------------------------------------------------------------- materials

export async function materialsSection(ctx, course, rights) {
  const { env, account } = ctx;
  const { results } = await env.DB.prepare('SELECT m.*, p.name AS by FROM materials m LEFT JOIN people p ON p.id = m.created_by WHERE m.account_id = ? AND m.course_id = ? ORDER BY m.created_at DESC').bind(account.id, course.id).all();
  return html`    ${results.length ? html`<div class="materials">${results.map((m) => html`<div class="card mat">
      <div class="mat-head"><span class="tag">${m.kind === 'file' ? 'File' : m.kind === 'embed' ? 'Embedded' : 'Link'}</span> <b>${m.title}</b>
        ${rights.teach ? html`<form class="inline" method="post" action="/a/${account.slug}/courses/${course.id}/materials"><input type="hidden" name="action" value="delete"><input type="hidden" name="id" value="${m.id}"><button class="quiet small">Remove</button></form>` : ''}</div>
      ${m.note ? html`<p class="muted">${m.note}</p>` : ''}
      ${m.kind === 'embed' && embedUrl(m.url) ? frame(embedUrl(m.url), m.title) : html`<a href="${m.url}" target="_blank" rel="noopener noreferrer">${m.kind === 'file' ? 'Open file' : 'Open link'} ↗</a>`}
      <p class="muted small">${m.by || ''} · ${fmtDate(m.created_at.slice(0, 10))}</p></div>`)}</div>` : html`<p class="muted">No materials yet.</p>`}
    ${rights.teach ? html`<details class="addev"><summary class="btn quiet">Add material</summary><form class="box" method="post" action="/a/${account.slug}/courses/${course.id}/materials"><input type="hidden" name="action" value="add">
      <div class="row"><label>Type<select name="kind"><option value="file">File (Google Drive link)</option><option value="link">Web link</option><option value="embed">Embed (YouTube, Vimeo, Google Slides, Docs, Forms, Jotform)</option></select></label>
      <label>Title<input name="title" required maxlength="120"></label></div>
      <label>Address<input type="url" name="url" required placeholder="https://drive.google.com/file/d/…/view"></label>
      <label>Note (optional)<input name="note" maxlength="300"></label>
      <p class="muted small">Files stay in your Google Drive: share them as “Anyone with the link can view”, then paste the link here.</p>
      <button>Add</button></form></details>` : ''}`;
}

export async function materialsPost(ctx, courseId) {
  const { env, account, person, request } = ctx;
  const course = await getCourse(ctx, courseId);
  const rights = await courseRights(ctx, course);
  need(rights.teach, 'Only the course’s lecturers can change its materials.');
  const f = await form(request);
  const back = (msg) => go(ctx, `/courses/${course.id}?tab=materials`, msg);
  if (f.action === 'delete') {
    await env.DB.prepare('DELETE FROM materials WHERE id = ? AND course_id = ? AND account_id = ?').bind(Number(f.id), course.id, account.id).run();
    return back('Material removed.');
  }
  const kind = ['link', 'file', 'embed'].includes(f.kind) ? f.kind : 'link';
  const url = safeUrl(f.url);
  if (!url) return back('Error: paste a full web address starting with https://');
  if (!f.title) return back('Error: give it a title.');
  if (kind === 'embed' && !embedUrl(url)) return back('Error: that address cannot be embedded. Use YouTube, Vimeo, Google Docs, Slides, Forms or Drive, or Jotform; or add it as a link.');
  await env.DB.prepare('INSERT INTO materials (account_id, course_id, kind, title, url, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(account.id, course.id, kind, f.title.slice(0, 120), url, (f.note || '').slice(0, 300) || null, person.id, nowIso()).run();
  return back('Material added.');
}

// ---------------------------------------------------------------- automatic marking

const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
export function parseList(s) { try { const v = JSON.parse(s || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } }

// Correct answer as stored: JSON (string, array or number). null means "marked by hand".
export function isAutoMarked(q) { return q.answer !== null && q.answer !== undefined && q.answer !== '' && ['choice', 'checkbox', 'dropdown', 'short', 'number', 'scale'].includes(q.type); }

export function markOne(q, given) {
  if (!isAutoMarked(q)) return null;
  let key; try { key = JSON.parse(q.answer); } catch { return null; }
  switch (q.type) {
    case 'checkbox': {
      const a = new Set((Array.isArray(given) ? given : []).map(norm)), b = new Set((Array.isArray(key) ? key : [key]).map(norm));
      return a.size === b.size && [...a].every((x) => b.has(x)) ? q.points : 0;
    }
    case 'number': {
      const [v, tol = 0] = String(key).split('±').map(Number);
      const g = Number(given);
      return given !== '' && given !== undefined && Number.isFinite(g) && Math.abs(g - v) <= tol + 1e-9 ? q.points : 0;
    }
    case 'short': return String(key).split('|').map(norm).includes(norm(given)) ? q.points : 0;
    default: return norm(given) === norm(key) ? q.points : 0;
  }
}

// Returns { auto, total, manual }: points scored automatically, points available, and whether a person must mark some.
export function markAll(questions, answers) {
  let auto = 0, total = 0, manual = false;
  for (const q of questions) {
    total += q.points;
    const m = markOne(q, answers[q.id]);
    if (m === null) manual = true; else auto += m;
  }
  return { auto, total, manual };
}

// ---------------------------------------------------------------- assessments list

export async function assessments(ctx) {
  const { env, account, access, person, request, url } = ctx;
  need(access.member);
  const ids = await myCourseIds(env, account.id, person.id);
  const seeAll = access.oversight;
  if (request.method === 'POST') {
    const f = await form(request);
    const course = await getCourse(ctx, f.course_id);
    need(access.manage || ids.teach.has(course.id), 'You can add assessments only to courses you teach.');
    const kind = KINDS[f.kind] ? f.kind : 'quiz';
    const title = String(f.title || '').slice(0, 120) || `${course.code} ${KINDS[kind]}`;
    const mode = kind === 'exam' ? 'offline' : kind === 'assignment' ? 'upload' : 'online';
    const r = await env.DB.prepare('INSERT INTO assessments (account_id, course_id, kind, title, mode, max_score, weight, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(account.id, course.id, kind, title, mode, kind === 'exam' ? 70 : 10, kind === 'exam' ? 70 : 10, person.id, nowIso()).run();
    return go(ctx, `/assessments/${r.meta.last_row_id}`, `${KINDS[kind]} created. Set it up, add questions, then publish it.`);
  }
  const tab = KINDS[url.searchParams.get('kind')] ? url.searchParams.get('kind') : '';
  const parts = [];
  if (access.student) {
    const { results } = await env.DB.prepare(`SELECT a.*, c.code, s.status, s.score, s.submitted_at FROM assessments a
      JOIN courses c ON c.id = a.course_id JOIN registrations r ON r.course_id = a.course_id AND r.person_id = ?
      LEFT JOIN submissions s ON s.assessment_id = a.id AND s.person_id = ?
      WHERE a.account_id = ? AND a.published = 1 ORDER BY COALESCE(a.due_at, '9999'), a.id`).bind(person.id, person.id, account.id).all();
    const list = results.filter((a) => !tab || a.kind === tab);
    const now = nowIso();
    const fx = wantExport(url);
    if (fx && (!access.staff || url.searchParams.get('mine') === '1')) {
      const status = (a) => (a.released && a.score !== null ? 'Marked' : a.status === 'submitted' || a.status === 'marked' ? 'Handed in' : a.mode === 'offline' ? 'On paper' : a.due_at && now > a.due_at ? 'Closed' : a.status === 'started' ? 'In progress' : 'To do');
      return exportResponse(fx, { filename: `${account.slug}-my-assessments${tab ? `-${tab}` : ''}`, title: `${person.name}: assessments`, subtitle: `${account.name}${tab ? ` · ${KINDS[tab]} only` : ''}`,
        sheets: [{ name: 'Assessments', columns: ['Course', 'Assessment', 'Kind', `Due (${tzShort(tzOf(account))})`, 'Weight %', 'Status', 'Mark', 'Out of'],
          rows: list.map((a) => [a.code, a.title, KINDS[a.kind], a.due_at ? localStamp(a.due_at, tzOf(account)) : '', a.weight, status(a), a.released ? a.score : null, a.max_score]) }] });
    }
    const state = (a) => (a.released && a.score !== null ? html`<span class="good"><b>${fmt(a.score)}</b> / ${fmt(a.max_score)}</span>`
      : a.status === 'submitted' || a.status === 'marked' ? html`<span class="tag ok-tag">Handed in</span>`
      : a.mode === 'offline' ? html`<span class="muted">On paper</span>`
      : a.due_at && now > a.due_at ? html`<span class="tag bad-tag">Closed</span>`
      : a.opens_at && now < a.opens_at ? html`<span class="muted">Opens ${fmtDate(localDate(a.opens_at, tzOf(account)))}</span>`
      : a.status === 'started' ? html`<span class="tag warn-tag">In progress</span>` : html`<span class="tag">To do</span>`);
    parts.push(list.length ? html`<div class="alist">${list.map((a) => html`<a class="card arow" href="/a/${account.slug}/assessments/${a.id}">
      <span class="kind k-${a.kind}">${KINDS[a.kind]}</span><span class="t"><b>${a.title}</b><small>${a.code}${a.due_at ? ` · due ${fmtDate(localDate(a.due_at, tzOf(account)))} ${localTime(a.due_at, tzOf(account))}` : ''}${a.time_limit_min ? ` · ${a.time_limit_min} min` : ''} · ${fmt(a.weight)}% of the course</small></span>${state(a)}</a>`)}</div>`
      : html`<p class="muted">Nothing here yet.</p>`);
    if (list.length) parts.push(exportBar(new URL(access.staff ? `?mine=1${tab ? `&kind=${tab}` : ''}` : (tab ? `?kind=${tab}` : '?'), url), 'Download my assessments'));
  }
  if (access.staff) {
    const { results } = await env.DB.prepare(`SELECT a.*, c.code, (SELECT COUNT(*) FROM submissions s WHERE s.assessment_id = a.id AND s.status != 'started') AS handed,
      (SELECT COUNT(*) FROM registrations r WHERE r.course_id = a.course_id) AS students FROM assessments a JOIN courses c ON c.id = a.course_id
      WHERE a.account_id = ? ORDER BY c.code, a.id`).bind(account.id).all();
    const mine = results.filter((a) => (seeAll || ids.teach.has(a.course_id) || ids.moderate.has(a.course_id)) && (!tab || a.kind === tab));
    const { results: courses } = await env.DB.prepare('SELECT id, code, title FROM courses WHERE account_id = ? ORDER BY code').bind(account.id).all();
    const teachable = courses.filter((c) => access.manage || ids.teach.has(c.id));
    const fx = wantExport(url);
    if (fx) return exportResponse(fx, { filename: `${account.slug}-assessments${tab ? `-${tab}` : ''}`, title: `Assessments${tab ? `: ${KINDS[tab]}` : ''}`, subtitle: account.name,
      sheets: [{ name: 'Assessments', columns: ['Course', 'Assessment', 'Kind', 'Weight %', 'Out of', `Due (${tzShort(tzOf(account))})`, 'Handed in', 'Students', 'Status'],
        rows: mine.map((a) => [a.code, a.title, KINDS[a.kind], a.weight, a.max_score, a.due_at ? localStamp(a.due_at, tzOf(account)) : '', a.mode === 'offline' ? null : a.handed, a.students, a.released ? 'Results released' : a.published ? 'Published' : 'Draft']) }] });
    parts.push(html`${access.student ? html`<h2>Courses I teach</h2>` : ''}${mine.length ? exportBar(new URL(tab ? `?kind=${tab}` : '?', url)) : ''}${mine.length ? html`<table><tr><th>Course</th><th>Assessment</th><th>Type</th><th>Weight</th><th>Handed in</th><th>Status</th></tr>
      ${mine.map((a) => html`<tr><td>${a.code}</td><td><a href="/a/${account.slug}/assessments/${a.id}">${a.title}</a></td><td>${KINDS[a.kind]}</td><td>${fmt(a.weight)}%</td><td>${a.mode === 'offline' ? '–' : `${a.handed} of ${a.students}`}</td>
      <td>${a.released ? html`<span class="tag ok-tag">Results released</span>` : a.published ? html`<span class="tag">Published</span>` : html`<span class="tag warn-tag">Draft</span>`}${!a.released && a.moderation === 'requested' ? html` <span class="tag warn-tag">Awaiting moderation</span>` : !a.released && a.moderation === 'approved' ? html` <span class="tag ok-tag">Moderated</span>` : !a.released && a.moderation === 'changes' ? html` <span class="tag bad-tag">Changes asked</span>` : ''}</td></tr>`)}</table>` : html`<p class="muted">No assessments yet.</p>`}
      ${teachable.length ? html`<h2>New assessment</h2><form class="box" method="post"><div class="row">
        <label>Course<select name="course_id">${teachable.map((c) => html`<option value="${c.id}">${c.code} · ${c.title}</option>`)}</select></label>
        <label>Type<select name="kind">${Object.entries(KINDS).map(([k, v]) => html`<option value="${k}" ${k === tab ? 'selected' : ''}>${v}</option>`)}</select></label></div>
        <label>Title<input name="title" maxlength="120" placeholder="e.g. Quiz 1: processes and threads"></label><button>Create</button></form>` : ''}`);
  }
  return view(ctx, 'Assessments', '/assessments', html`<h1>Assessments</h1>
    <div class="seg tabs">${[['', 'All'], ...Object.entries(KINDS)].map(([k, v]) => html`<a class="${k === tab ? 'on' : ''}" href="/a/${account.slug}/assessments${k ? `?kind=${k}` : ''}">${k === 'ca' ? 'CA' : v}</a>`)}</div>${parts}`);
}

const fmt = (n) => (n === null || n === undefined ? '–' : Number.isInteger(Number(n)) ? String(Number(n)) : Number(n).toFixed(1));

// ---------------------------------------------------------------- one assessment

async function getAssessment(ctx, id) {
  const a = await ctx.env.DB.prepare('SELECT a.*, c.code, c.title AS course_title FROM assessments a JOIN courses c ON c.id = a.course_id WHERE a.id = ? AND a.account_id = ?').bind(Number(id), ctx.account.id).first();
  if (!a) throw new HttpError(404, 'Assessment not found.');
  return a;
}
// ---------------------------------------------------------------- moderation
// Results are released only after moderation. Exams are moderated by the Head of Department (or, in an
// account with no HOD, an administrator). Quizzes, CA and assignments are moderated by another member of the
// course's teaching team (module leader, lecturers or named moderators), never by the person who asked;
// if the course has no one else, the HOD moderates.

export const MODERATION = { none: 'Not sent for moderation', requested: 'Waiting for moderation', approved: 'Moderated and approved', changes: 'Moderator asked for changes' };
// Phone numbers only of people who accepted the account (?1).
const ACCEPTED = 'EXISTS (SELECT 1 FROM consents k WHERE k.account_id = ?1 AND k.person_id = p.id)';
const PERSON_COLS = `p.id, p.name, p.email, CASE WHEN ${ACCEPTED} THEN p.phone END AS phone, CASE WHEN ${ACCEPTED} THEN p.whatsapp END AS whatsapp, p.notify_via`;

async function headsOf(env, accountId) {
  const { results } = await env.DB.prepare(`SELECT DISTINCT ${PERSON_COLS}, r.role FROM roles r JOIN people p ON p.id = r.person_id WHERE r.account_id = ?1 AND r.role IN ('hod', 'admin') ORDER BY p.name`).bind(accountId).all();
  const hods = results.filter((r) => r.role === 'hod');
  return hods.length ? hods : results.filter((r) => r.role === 'admin');
}

// The people who may moderate this assessment.
export async function moderatorsFor(ctx, a, requester = a.moderation_by) {
  const { env, account } = ctx;
  if (a.kind === 'exam') return headsOf(env, account.id);
  const { results } = await env.DB.prepare(`SELECT ${PERSON_COLS} FROM people p WHERE p.id IN (
      SELECT lecturer_id FROM courses WHERE id = ?2 AND account_id = ?1 UNION SELECT person_id FROM course_staff WHERE course_id = ?2 AND account_id = ?1) ORDER BY p.name`)
    .bind(account.id, a.course_id).all();
  const team = results.filter((p) => p.id !== requester);
  return team.length ? team : (await headsOf(env, account.id)).filter((p) => p.id !== requester);
}

async function moderationPost(ctx, a, f, rights) {
  const { env, account, person } = ctx;
  const back = (msg) => go(ctx, `/assessments/${a.id}`, msg);
  const link = `/a/${account.slug}/assessments/${a.id}`;
  const what = `${a.code} ${a.title}`;
  if (f.action === 'mod_request') {
    need(rights.teach, 'Only the course’s lecturers can send it for moderation.');
    if (a.moderation === 'requested') return back('Error: it is already waiting for moderation.');
    const mods = await moderatorsFor(ctx, a, person.id);
    if (!mods.length) return back(a.kind === 'exam' ? 'Error: this account has no Head of Department to moderate exams. Ask an administrator to add one.' : 'Error: there is no one else on this course’s team to moderate it. Add a lecturer or moderator to the course.');
    await env.DB.prepare("UPDATE assessments SET moderation = 'requested', moderation_by = ?, moderated_by = NULL, moderated_at = NULL, moderation_note = NULL WHERE id = ? AND account_id = ?").bind(person.id, a.id, account.id).run();
    await notifyMany(env, account.id, mods.map((m) => m.id), 'moderation', `${person.name} asks you to moderate ${what}${a.kind === 'exam' ? ' (exam)' : ''}.`, link);
    await audit(env, account.id, person.id, 'moderation.request', `assessment ${a.id}`);
    return back(`Sent for moderation to ${mods.map((m) => m.name).join(', ')}. They see it on their dashboard.`);
  }
  if (f.action === 'mod_approve' || f.action === 'mod_changes') {
    const mods = await moderatorsFor(ctx, a);
    need(a.moderation === 'requested', 'This is not waiting for moderation.');
    need(mods.some((m) => m.id === person.id) || ctx.access.owner, a.kind === 'exam' ? 'Exams are moderated by the Head of Department.' : 'Only another member of the course’s teaching team can moderate this.');
    const note = String(f.note || '').trim().slice(0, 2000);
    if (f.action === 'mod_changes' && !note) return back('Error: say what needs changing.');
    const status = f.action === 'mod_approve' ? 'approved' : 'changes';
    await env.DB.prepare('UPDATE assessments SET moderation = ?, moderated_by = ?, moderated_at = ?, moderation_note = ? WHERE id = ? AND account_id = ?').bind(status, person.id, nowIso(), note || null, a.id, account.id).run();
    await notify(env, account.id, a.moderation_by, 'moderation', status === 'approved' ? `${person.name} approved ${what}. You can release results.` : `${person.name} asked for changes to ${what}: ${note}`, link);
    await audit(env, account.id, person.id, `moderation.${status}`, `assessment ${a.id}`);
    return back(status === 'approved' ? 'Approved. The lecturer can now release results.' : 'Changes requested. The lecturer has been told.');
  }
  return null;
}

async function moderationCard(ctx, a, rights) {
  const { env, account, person, access } = ctx;
  const names = a.moderation_by || a.moderated_by ? (await env.DB.prepare('SELECT id, name FROM people WHERE id IN (?, ?)').bind(a.moderation_by || '', a.moderated_by || '').all()).results : [];
  const nm = (id) => names.find((n) => n.id === id)?.name || '';
  const mods = await moderatorsFor(ctx, a);
  const canMod = a.moderation === 'requested' && (mods.some((m) => m.id === person.id) || access.owner);
  const tz = tzOf(account);
  const who = a.kind === 'exam' ? 'the Head of Department' : 'another tutor on this course';
  const tone = { approved: 'ok', changes: 'err', requested: '', none: '' }[a.moderation] || '';
  const tell = a.moderation === 'requested' && a.moderation_by === person.id
    ? reachList(mods, `Please moderate ${a.code} ${a.title} on Erionka: ${new URL(`/a/${account.slug}/assessments/${a.id}`, ctx.url).toString()}`, account.country) : '';
  return html`<div class="note ${tone} modcard"><b>Moderation:</b> ${MODERATION[a.moderation] || MODERATION.none}
    ${a.moderation === 'requested' ? html` · asked by ${nm(a.moderation_by)} · moderated by ${who}${mods.length ? ` (${mods.map((m) => m.name).join(', ')})` : ''}` : ''}
    ${a.moderated_at && a.moderation !== 'requested' ? html` · ${nm(a.moderated_by)}, ${fmtDate(localDate(a.moderated_at, tz))}` : ''}
    ${a.moderation_note ? html`<p class="small">“${a.moderation_note}”</p>` : ''}
    ${a.moderation === 'none' ? html`<p class="small muted">Results can be released after moderation by ${who}.</p>` : ''}
    ${rights.teach && a.moderation !== 'requested' ? html`<form class="inline" method="post"><input type="hidden" name="action" value="mod_request"><button class="quiet small">${a.moderation === 'approved' ? 'Send for moderation again' : 'Send for moderation'}</button></form>` : ''}
    ${canMod ? html`<form class="box" method="post"><label>Moderator’s comments (needed when asking for changes)<textarea name="note" rows="2" maxlength="2000"></textarea></label>
      <div class="btns"><button name="action" value="mod_approve">Approve</button> <button class="quiet" name="action" value="mod_changes">Ask for changes</button></div></form>` : ''}</div>${tell}`;
}

const questionsOf = async (ctx, aid) => (await ctx.env.DB.prepare('SELECT * FROM questions WHERE assessment_id = ? AND account_id = ? ORDER BY position, id').bind(aid, ctx.account.id).all()).results;

export async function assessment(ctx, id) {
  const a = await getAssessment(ctx, id);
  const rights = await courseRights(ctx, { id: a.course_id });
  if (ctx.request.method === 'POST') {
    const f = await form(ctx.request.clone());
    if (String(f.action || '').startsWith('mod_')) return (await moderationPost(ctx, a, f, rights)) || go(ctx, `/assessments/${a.id}`);
    return rights.teach ? builderPost(ctx, a) : answerPost(ctx, a);
  }
  if (rights.view) return builder(ctx, a, rights);
  need(ctx.access.student && a.published && (await registered(ctx, a.course_id)), 'This assessment is not open to you.');
  return take(ctx, a);
}

// Lecturer's page: settings, questions, publishing.
async function builder(ctx, a, rights) {
  const { account } = ctx;
  const qs = await questionsOf(ctx, a.id);
  const pts = qs.reduce((s, q) => s + q.points, 0);
  const ro = !rights.teach;
  const base = `/a/${account.slug}/assessments/${a.id}`;
  const tz = tzOf(account);
  const dt = (v) => toLocalInput(v, tz);
  return view(ctx, a.title, '/assessments', html`<p class="crumbs"><a href="/a/${account.slug}/assessments">Assessments</a> › ${a.code}</p>
    <div class="cal-bar"><h1>${a.title}</h1><div class="nav">
      <a class="btn quiet" href="${base}/marks">Marks${a.mode === 'offline' ? '' : ' and answers'}</a>
      ${rights.teach ? html`<form class="inline" method="post"><input type="hidden" name="action" value="${a.published ? 'unpublish' : 'publish'}"><button class="${a.published ? 'quiet' : ''}">${a.published ? 'Unpublish' : 'Publish to students'}</button></form>
      <form class="inline" method="post"><input type="hidden" name="action" value="${a.released ? 'unrelease' : 'release'}"><button class="quiet" ${!a.released && a.moderation !== 'approved' ? raw('disabled title="Moderation first"') : ''}>${a.released ? 'Hide results' : 'Release results'}</button></form>` : ''}</div></div>
    <p class="muted">${KINDS[a.kind]} · ${a.code} · ${a.published ? 'Published' : 'Draft (students cannot see it)'} · ${a.released ? 'Results released' : 'Results not released'}</p>
    ${await moderationCard(ctx, a, rights)}
    ${ro ? html`<div class="note">You can see everything here but not change it.</div>` : ''}
    <form class="box wide" method="post"><input type="hidden" name="action" value="settings"><fieldset ${ro ? 'disabled' : ''}>
      <div class="row"><label>Title<input name="title" value="${a.title}" required maxlength="120"></label><label>Type<select name="kind">${Object.entries(KINDS).map(([k, v]) => html`<option value="${k}" ${k === a.kind ? 'selected' : ''}>${v}</option>`)}</select></label></div>
      <label>How students do it<select name="mode">${Object.entries(MODES).map(([k, v]) => html`<option value="${k}" ${k === a.mode ? 'selected' : ''}>${v}</option>`)}</select></label>
      <label>Instructions<textarea name="instructions" rows="3" maxlength="4000">${a.instructions || ''}</textarea></label>
      <label>Google Form or Jotform address (for “Embedded”)<input type="url" name="external_url" value="${a.external_url || ''}" placeholder="https://docs.google.com/forms/d/e/…/viewform"></label>
      <div class="row"><label>Marked out of<input type="number" name="max_score" value="${a.max_score}" min="1" step="0.5"></label><label>Counts for (% of course)<input type="number" name="weight" value="${a.weight}" min="0" max="100" step="0.5"></label>
        <label>Time limit (minutes)<input type="number" name="time_limit_min" value="${a.time_limit_min || ''}" min="1" max="600"></label></div>
      <div class="row"><label>Opens (${tzShort(tz)})<input type="datetime-local" name="opens_at" value="${dt(a.opens_at)}"></label><label>Due (${tzShort(tz)})<input type="datetime-local" name="due_at" value="${dt(a.due_at)}"></label></div>
      <label class="check"><input type="checkbox" name="shuffle" value="1" ${a.shuffle ? 'checked' : ''}> Shuffle question order for each student</label>
      <button>Save settings</button></fieldset></form>
    ${a.mode === 'external' && a.external_url && embedUrl(a.external_url) ? html`<h2>Preview</h2>${frame(embedUrl(a.external_url), a.title)}<p class="muted small">Marks from an embedded form do not come back automatically: enter or paste them on the marks page.</p>` : ''}
    ${a.mode === 'online' ? html`<h2>Questions <span class="muted" style="font-size:14px">· ${qs.length} questions, ${fmt(pts)} points, scaled to ${fmt(a.max_score)}</span></h2>
      ${qs.length ? html`<ol class="qlist">${qs.map((q, i) => html`<li class="card q"><div class="qhead"><span class="tag">${QTYPES[q.type]}</span> <span class="muted">${fmt(q.points)} pt${q.points === 1 ? '' : 's'}${q.required ? '' : ' · optional'}${isAutoMarked(q) ? ' · marked automatically' : ' · marked by hand'}</span>
        ${rights.teach ? html`<form class="inline qact" method="post"><input type="hidden" name="qid" value="${q.id}">${i ? html`<button class="quiet small" name="action" value="up" aria-label="Move up">↑</button>` : ''}${i < qs.length - 1 ? html`<button class="quiet small" name="action" value="down" aria-label="Move down">↓</button>` : ''}<button class="quiet small" name="action" value="qdelete">Delete</button></form>` : ''}</div>
        <p class="prompt">${q.prompt}</p>${parseList(q.options).length ? html`<ul class="opts">${parseList(q.options).map((o) => html`<li class="${isKey(q, o) ? 'key' : ''}">${o}</li>`)}</ul>` : ''}
        ${q.answer && !parseList(q.options).length ? html`<p class="muted small">Answer: ${showKey(q)}</p>` : ''}</li>`)}</ol>` : html`<p class="muted">No questions yet.</p>`}
      ${rights.teach ? html`<details class="addev" open><summary class="btn quiet">Add a question</summary><form class="box wide" method="post"><input type="hidden" name="action" value="question">
        <div class="row"><label>Type<select name="type">${Object.entries(QTYPES).map(([k, v]) => html`<option value="${k}">${v}</option>`)}</select></label><label>Points<input type="number" name="points" value="1" min="0" step="0.5"></label>
        <label class="check"><input type="checkbox" name="required" value="1" checked> Required</label></div>
        <label>Question<textarea name="prompt" rows="2" required maxlength="2000"></textarea></label>
        <label>Choices (one per line; for multiple choice, checkboxes and dropdown)<textarea name="options" rows="4" maxlength="2000"></textarea></label>
        <label>Correct answer (leave empty to mark by hand)<input name="answer" maxlength="500" placeholder="Choice text · several choices: separate with ; · short answers: alternatives with | · number: 42 or 42±0.5"></label>
        <button>Add question</button></form></details>` : ''}` : ''}`);
}

const keyList = (q) => { try { const k = JSON.parse(q.answer); return (Array.isArray(k) ? k : [k]).map(norm); } catch { return []; } };
const isKey = (q, o) => q.answer && keyList(q).includes(norm(o));
const showKey = (q) => { try { const k = JSON.parse(q.answer); return Array.isArray(k) ? k.join('; ') : String(k); } catch { return ''; } };

async function builderPost(ctx, a) {
  const { env, account, request } = ctx;
  const f = await form(request);
  const back = (msg) => go(ctx, `/assessments/${a.id}`, msg);
  const upd = (sql, ...v) => env.DB.prepare(`UPDATE assessments SET ${sql} WHERE id = ? AND account_id = ?`).bind(...v, a.id, account.id).run();
  switch (f.action) {
    case 'publish': await upd('published = 1'); return back('Published: registered students can now see it.');
    case 'unpublish': await upd('published = 0'); return back('Unpublished: students cannot see it.');
    case 'release':
      if (a.moderation !== 'approved') return back(`Error: results can be released only after moderation by ${a.kind === 'exam' ? 'the Head of Department' : 'another tutor on this course'}. Send it for moderation first.`);
      await upd('released = 1'); return back('Results released: students can see their marks and feedback.');
    case 'unrelease': await upd('released = 0'); return back('Results hidden from students.');
    case 'settings': {
      const when = (v) => fromLocalInput(v, tzOf(account));   // typed in the account's time zone
      const opens = when(f.opens_at), due = when(f.due_at);
      if (opens && due && due <= opens) return back('Error: the due time must be after the opening time.');
      if (f.mode === 'external' && f.external_url && !embedUrl(f.external_url)) return back('Error: paste a Google Form or Jotform address.');
      const max = Number(f.max_score), weight = Number(f.weight);
      if (!(max > 0)) return back('Error: “marked out of” must be more than 0.');
      if (!(weight >= 0 && weight <= 100)) return back('Error: the weight is a percentage from 0 to 100.');
      await upd('title = ?, kind = ?, mode = ?, instructions = ?, external_url = ?, max_score = ?, weight = ?, time_limit_min = ?, opens_at = ?, due_at = ?, shuffle = ?',
        String(f.title || a.title).slice(0, 120), KINDS[f.kind] ? f.kind : a.kind, MODES[f.mode] ? f.mode : a.mode, (f.instructions || '').slice(0, 4000) || null,
        safeUrl(f.external_url) || null, max, weight, Number(f.time_limit_min) > 0 ? Math.min(600, Math.round(Number(f.time_limit_min))) : null, opens, due, f.shuffle ? 1 : 0);
      return back('Settings saved.');
    }
    case 'question': {
      const type = QTYPES[f.type] ? f.type : 'short';
      if (!f.prompt) return back('Error: write the question.');
      const options = ['choice', 'checkbox', 'dropdown'].includes(type) ? String(f.options || '').split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 30) : [];
      if (['choice', 'checkbox', 'dropdown'].includes(type) && options.length < 2) return back('Error: give at least two choices, one per line.');
      let answer = null;
      const raw = String(f.answer || '').trim();
      if (raw) {
        if (type === 'checkbox') answer = raw.split(';').map((s) => s.trim()).filter(Boolean);
        else if (type === 'number') { if (!/^-?\d+(\.\d+)?(±\d+(\.\d+)?)?$/.test(raw)) return back('Error: a number answer looks like 42 or 42±0.5.'); answer = raw; }
        else answer = raw;
        const opts = options.map(norm);
        if (['choice', 'dropdown'].includes(type) && !opts.includes(norm(answer))) return back('Error: the correct answer must be one of the choices, exactly as written.');
        if (type === 'checkbox' && !answer.every((x) => opts.includes(norm(x)))) return back('Error: each correct answer must be one of the choices, exactly as written.');
        answer = JSON.stringify(answer);
      }
      const pos = (await env.DB.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM questions WHERE assessment_id = ?').bind(a.id).first()).p;
      await env.DB.prepare('INSERT INTO questions (account_id, assessment_id, position, type, prompt, options, answer, points, required) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(account.id, a.id, pos, type, f.prompt.slice(0, 2000), options.length ? JSON.stringify(options) : null, answer, Math.max(0, Number(f.points) || 0), f.required ? 1 : 0).run();
      return back('Question added.');
    }
    case 'qdelete': await env.DB.prepare('DELETE FROM questions WHERE id = ? AND assessment_id = ? AND account_id = ?').bind(Number(f.qid), a.id, account.id).run(); return back('Question deleted.');
    case 'up': case 'down': {
      const qs = await questionsOf(ctx, a.id);
      const i = qs.findIndex((q) => q.id === Number(f.qid)), j = f.action === 'up' ? i - 1 : i + 1;
      if (i < 0 || j < 0 || j >= qs.length) return back();
      [qs[i], qs[j]] = [qs[j], qs[i]];
      await env.DB.batch(qs.map((q, k) => env.DB.prepare('UPDATE questions SET position = ? WHERE id = ? AND account_id = ?').bind(k + 1, q.id, account.id)));
      return back();
    }
    default: return back();
  }
}

// ---------------------------------------------------------------- students: taking an assessment

// A stable per-student order when shuffling.
function shuffled(list, seed) {
  let h = 2166136261; for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return list.map((q) => { h = Math.imul(h ^ q.id, 16777619); return [h >>> 0, q]; }).sort((x, y) => x[0] - y[0]).map(([, q]) => q);
}

function windowState(a, now = nowIso(), tz = 'Africa/Lagos') {
  if (a.opens_at && now < a.opens_at) return `This opens on ${fmtDate(localDate(a.opens_at, tz))} at ${localTime(a.opens_at, tz)} ${tzShort(tz)}.`;
  if (a.due_at && now > a.due_at) return 'This closed at its due time.';
  return null;
}

async function take(ctx, a) {
  const { env, account, person } = ctx;
  const sub = await env.DB.prepare('SELECT * FROM submissions WHERE assessment_id = ? AND person_id = ?').bind(a.id, person.id).first();
  const base = `/a/${account.slug}/assessments/${a.id}`;
  const head = html`<p class="crumbs"><a href="/a/${account.slug}/assessments">Assessments</a> › ${a.code}</p><h1>${a.title}</h1>
    <p class="muted">${KINDS[a.kind]} · ${a.code} ${a.course_title} · marked out of ${fmt(a.max_score)} · ${fmt(a.weight)}% of the course${a.due_at ? ` · due ${fmtDate(localDate(a.due_at, tzOf(ctx.account)))} ${localTime(a.due_at, tzOf(ctx.account))} ${tzShort(tzOf(ctx.account))}` : ''}${a.time_limit_min ? ` · ${a.time_limit_min} minutes` : ''}</p>
    ${a.instructions ? html`<div class="card instr">${a.instructions}</div>` : ''}`;
  if (a.released && sub && sub.score !== null) return view(ctx, a.title, '/assessments', html`${head}<div class="result card"><div class="k">Your mark</div><div class="v">${fmt(sub.score)} <small>/ ${fmt(a.max_score)}</small></div>
    ${sub.feedback ? html`<p><b>Feedback:</b> ${sub.feedback}</p>` : ''}</div>${a.mode === 'online' ? await review(ctx, a, sub) : ''}`);
  if (sub && sub.status !== 'started') return view(ctx, a.title, '/assessments', html`${head}<div class="note ok">Handed in on ${fmtDate(localDate(sub.submitted_at, tzOf(ctx.account)))} at ${localTime(sub.submitted_at, tzOf(ctx.account))} ${tzShort(tzOf(ctx.account))}. Your mark will show here when the lecturer releases results.</div>${sub.link ? html`<p>Your link: <a href="${sub.link}" target="_blank" rel="noopener noreferrer">${sub.link}</a></p>` : ''}`);
  if (a.mode === 'offline') return view(ctx, a.title, '/assessments', html`${head}<div class="note">This is done on paper. Your mark will show here when results are released.</div>`);
  const closed = windowState(a, nowIso(), tzOf(ctx.account));
  if (closed) return view(ctx, a.title, '/assessments', html`${head}<div class="note">${closed}</div>`);
  if (a.mode === 'external') {
    const src = a.external_url && embedUrl(a.external_url);
    return view(ctx, a.title, '/assessments', html`${head}${src ? frame(src, a.title) : html`<p class="muted">The lecturer has not added the form yet.</p>`}
      <form method="post" class="box"><input type="hidden" name="action" value="done"><p>When you have sent the form above, confirm here so your lecturer knows.</p><button>I have submitted the form</button></form>`);
  }
  if (a.mode === 'upload') return view(ctx, a.title, '/assessments', html`${head}<form method="post" class="box"><input type="hidden" name="action" value="upload">
    <label>Link to your work (Google Drive: share as “Anyone with the link can view”)<input type="url" name="link" required placeholder="https://drive.google.com/file/d/…/view"></label>
    <label>Note to the lecturer (optional)<textarea name="note" rows="2" maxlength="1000"></textarea></label><button>Hand in</button></form>`);

  // Online: a timed attempt starts when the student presses Start.
  if (!sub) return view(ctx, a.title, '/assessments', html`${head}<form method="post" class="box"><input type="hidden" name="action" value="start">
    <p>${a.time_limit_min ? html`You will have <b>${a.time_limit_min} minutes</b> once you start. It is handed in automatically when time runs out.` : 'Your answers are handed in when you press Submit.'}</p><button class="big">Start</button></form>`);
  const qs = a.shuffle ? shuffled(await questionsOf(ctx, a.id), person.id + a.id) : await questionsOf(ctx, a.id);
  const ends = a.time_limit_min ? new Date(Date.parse(sub.started_at) + a.time_limit_min * 60e3).toISOString() : null;
  const saved = (() => { try { return JSON.parse(sub.answers || '{}'); } catch { return {}; } })();
  return view(ctx, a.title, '/assessments', html`${head}${ends ? html`<div class="timer-pill" id="countdown" data-ends="${ends}">Time left: <b>–</b></div>`
    : a.due_at ? html`<div class="note">This closes at the due time above. In the last hour a clock appears here, and your answers are handed in when it reaches zero. Later answers are refused.</div><div class="timer-pill" id="countdown" data-ends="${a.due_at}" data-last-hour="1" style="display:none">Closes in: <b>–</b></div>` : ''}
    <form method="post" class="quiz" id="quiz"><input type="hidden" name="action" value="submit">
    ${qs.map((q, i) => html`<fieldset class="card q"><legend><span class="qn">${i + 1}</span> ${q.prompt}${q.required ? html` <span class="req" aria-label="required">*</span>` : ''} <small class="muted">${fmt(q.points)} pt${q.points === 1 ? '' : 's'}</small></legend>${field(q, saved[q.id])}</fieldset>`)}
    <button class="big">Submit</button></form>`);
}

function field(q, v) {
  const name = `q${q.id}`, req = q.required ? raw('required') : '';
  const opts = parseList(q.options);
  switch (q.type) {
    case 'choice': return html`<div class="choices">${opts.map((o) => html`<label class="opt"><input type="radio" name="${name}" value="${o}" ${req} ${v === o ? 'checked' : ''}> <span>${o}</span></label>`)}</div>`;
    case 'checkbox': return html`<div class="choices">${opts.map((o) => html`<label class="opt"><input type="checkbox" name="${name}" value="${o}" ${Array.isArray(v) && v.includes(o) ? 'checked' : ''}> <span>${o}</span></label>`)}</div>`;
    case 'dropdown': return html`<select name="${name}" ${req}><option value="">Choose…</option>${opts.map((o) => html`<option ${v === o ? 'selected' : ''}>${o}</option>`)}</select>`;
    case 'paragraph': return html`<textarea name="${name}" rows="5" maxlength="10000" ${req}>${v || ''}</textarea>`;
    case 'number': return html`<input type="number" step="any" name="${name}" value="${v ?? ''}" ${req}>`;
    case 'scale': return html`<div class="scale">${[1, 2, 3, 4, 5].map((n) => html`<label class="opt"><input type="radio" name="${name}" value="${n}" ${req} ${String(v) === String(n) ? 'checked' : ''}> <span>${n}</span></label>`)}</div>`;
    case 'date': return html`<input type="date" name="${name}" value="${v || ''}" ${req}>`;
    case 'link': return html`<input type="url" name="${name}" value="${v || ''}" placeholder="https://" ${req}>`;
    default: return html`<input name="${name}" value="${v || ''}" maxlength="500" ${req}>`;
  }
}

async function review(ctx, a, sub) {
  const qs = await questionsOf(ctx, a.id);
  const ans = (() => { try { return JSON.parse(sub.answers || '{}'); } catch { return {}; } })();
  return html`<h2>Your answers</h2><ol class="qlist">${qs.map((q) => { const m = markOne(q, ans[q.id]); const given = Array.isArray(ans[q.id]) ? ans[q.id].join('; ') : ans[q.id];
    return html`<li class="card q ${m === null ? '' : m > 0 ? 'right' : 'wrong'}"><p class="prompt">${q.prompt}</p><p>Your answer: <b>${given ?? '–'}</b></p>${m === null ? html`<p class="muted small">Marked by hand.</p>` : m > 0 ? html`<p class="good small">Correct</p>` : html`<p class="bad small">Correct answer: ${showKey(q)}</p>`}</li>`; })}</ol>`;
}

const GRACE = 2 * 60e3; // time for a slow connection to deliver an automatic hand-in

async function answerPost(ctx, a) {
  const { env, account, person, request } = ctx;
  need(ctx.access.student && a.published && (await registered(ctx, a.course_id)), 'This assessment is not open to you.');
  const back = (msg) => go(ctx, `/assessments/${a.id}`, msg);
  const fd = await request.formData();
  const action = fd.get('action');
  const sub = await env.DB.prepare('SELECT * FROM submissions WHERE assessment_id = ? AND person_id = ?').bind(a.id, person.id).first();
  if (sub && sub.status !== 'started') return back('Error: you have already handed this in.');
  const now = nowIso();
  const closed = windowState(a, now, tzOf(ctx.account));
  // An attempt already under way: a timed one may finish within its own limit; any other must arrive by the due time.
  const late = a.due_at && Date.now() > Date.parse(a.due_at) + GRACE;
  if (closed && !(action === 'submit' && sub && (a.time_limit_min || !late))) return back(`Error: ${closed}`);
  if (action === 'start' && a.mode === 'online') {
    await env.DB.prepare("INSERT OR IGNORE INTO submissions (account_id, assessment_id, person_id, status, started_at) VALUES (?, ?, ?, 'started', ?)").bind(account.id, a.id, person.id, now).run();
    return back();
  }
  const save = (fields, values) => env.DB.prepare(`INSERT INTO submissions (account_id, assessment_id, person_id, ${fields.join(', ')}) VALUES (?, ?, ?, ${fields.map(() => '?').join(', ')})
    ON CONFLICT (assessment_id, person_id) DO UPDATE SET ${fields.map((x) => `${x} = excluded.${x}`).join(', ')}`).bind(account.id, a.id, person.id, ...values).run();
  if (action === 'upload' && a.mode === 'upload') {
    const link = safeUrl(fd.get('link'));
    if (!link) return back('Error: paste the full link to your work.');
    await save(['status', 'link', 'feedback', 'submitted_at'], ['submitted', link, null, now]);
    if (fd.get('note')) await env.DB.prepare("UPDATE submissions SET answers = ? WHERE assessment_id = ? AND person_id = ?").bind(JSON.stringify({ note: String(fd.get('note')).slice(0, 1000) }), a.id, person.id).run();
    return back('Handed in.');
  }
  if (action === 'done' && a.mode === 'external') { await save(['status', 'submitted_at'], ['submitted', now]); return back('Thank you. Your lecturer will enter your mark.'); }
  if (action === 'submit' && a.mode === 'online') {
    if (!sub) return back('Error: press Start first.');
    if (a.time_limit_min && Date.now() > Date.parse(sub.started_at) + a.time_limit_min * 60e3 + GRACE) {
      await env.DB.prepare("UPDATE submissions SET status = 'submitted', submitted_at = ? WHERE id = ?").bind(now, sub.id).run();
      return back('Error: time ran out before your answers arrived. Speak to your lecturer.');
    }
    const qs = await questionsOf(ctx, a.id);
    const answers = {};
    for (const q of qs) {
      const v = q.type === 'checkbox' ? fd.getAll(`q${q.id}`).map(String) : fd.get(`q${q.id}`);
      if (v !== null && v !== '' && !(Array.isArray(v) && !v.length)) answers[q.id] = Array.isArray(v) ? v : String(v).slice(0, 10000);
    }
    const missing = qs.filter((q) => q.required && answers[q.id] === undefined);
    if (missing.length && !fd.get('auto')) return back(`Error: answer every required question (${missing.length} left).`);
    const m = markAll(qs, answers);
    const scaled = m.total ? Math.round((m.auto / m.total) * a.max_score * 10) / 10 : 0;
    await env.DB.prepare('UPDATE submissions SET answers = ?, auto_score = ?, score = ?, status = ?, submitted_at = ? WHERE id = ?')
      .bind(JSON.stringify(answers), scaled, m.manual ? null : scaled, m.manual ? 'submitted' : 'marked', now, sub.id).run();
    return back('Handed in.');
  }
  return back();
}

// ---------------------------------------------------------------- mark sheet

export async function marks(ctx, id) {
  const { env, account, person, request, url } = ctx;
  const a = await getAssessment(ctx, id);
  const rights = await courseRights(ctx, { id: a.course_id });
  need(rights.view);
  const back = (msg) => go(ctx, `/assessments/${a.id}/marks`, msg);
  const { results: list } = await env.DB.prepare(`SELECT p.id, p.name, st.matric, s.status, s.auto_score, s.score, s.feedback, s.link, s.answers, s.submitted_at
    FROM registrations r JOIN people p ON p.id = r.person_id LEFT JOIN students st ON st.person_id = p.id AND st.account_id = r.account_id
    LEFT JOIN submissions s ON s.assessment_id = ? AND s.person_id = p.id WHERE r.course_id = ? AND +r.account_id = ? ORDER BY st.matric, p.name`).bind(a.id, a.course_id, account.id).all();
  if (request.method === 'POST') {
    need(rights.teach, 'Only the course’s lecturers can enter marks.');
    const fd = await request.formData();
    const now = nowIso();
    const updates = [];
    const byMatric = new Map(list.map((s) => [norm(s.matric), s]));
    const setMark = (s, score, feedback) => {
      if (score !== '' && score !== null && !(Number(score) >= 0 && Number(score) <= a.max_score)) throw new HttpError(400, `${s.name}: the mark must be between 0 and ${a.max_score}.`);
      const v = score === '' || score === null ? null : Number(score);
      updates.push(env.DB.prepare(`INSERT INTO submissions (account_id, assessment_id, person_id, status, score, feedback, marked_by, marked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (assessment_id, person_id) DO UPDATE SET score = excluded.score, feedback = excluded.feedback, marked_by = excluded.marked_by, marked_at = excluded.marked_at,
        status = CASE WHEN excluded.score IS NULL THEN submissions.status ELSE 'marked' END`).bind(account.id, a.id, s.id, v === null ? 'submitted' : 'marked', v, feedback || null, person.id, now));
    };
    // Pasted from a spreadsheet: one "matric, mark" per line.
    let paste = String(fd.get('paste') || '').trim();
    // An uploaded Excel or CSV file: the Matric and Mark columns become "matric, mark" lines.
    const up = fd.get('file');
    if (up && typeof up === 'object' && up.size) {
      let rows;
      try { rows = await rowsFromForm(fd); } catch (e) { return back(`Error: ${e.message}`); }
      const { records, missing } = mapColumns(rows, { matric: ['matric number', 'matricno', 'reg no'], mark: ['score', 'marks', 'total', 'result'] }, ['matric', 'mark']);
      if (missing.length) return back('Error: the file needs a headings row with Matric and Mark columns.');
      paste = records.filter((r) => r.matric && r.mark !== '').map((r) => `${r.matric}\t${r.mark}`).join('\n');
      if (!paste) return back('Error: no marks found in the file.');
    }
    let unknown = [];
    try {
      if (paste) {
        for (const line of paste.split('\n')) {
          const [m, sc] = line.split(/[,\t;]/).map((x) => x.trim());
          if (!m || sc === undefined || /matric/i.test(m)) continue;
          const s = byMatric.get(norm(m));
          if (!s) { unknown.push(m); continue; }
          setMark(s, sc, s.feedback);
        }
      } else {
        for (const s of list) {
          const sc = fd.get(`score_${s.id}`), fb = fd.get(`fb_${s.id}`);
          if (sc === null) continue;
          if (String(sc) === (s.score === null || s.score === undefined ? '' : String(s.score)) && String(fb || '') === String(s.feedback || '')) continue;
          setMark(s, String(sc).trim(), String(fb || '').slice(0, 1000));
        }
      }
    } catch (e) { if (e instanceof HttpError) return back(`Error: ${e.message}`); throw e; }
    if (updates.length) await env.DB.batch(updates);
    // Marks changed after approval: moderation has to be done again before results are released.
    if (updates.length && a.moderation === 'approved' && !a.released) await env.DB.prepare("UPDATE assessments SET moderation = 'none' WHERE id = ? AND account_id = ?").bind(a.id, account.id).run();
    return back(`${updates.length} mark${updates.length === 1 ? '' : 's'} saved.${unknown.length ? ` Not found: ${unknown.slice(0, 10).join(', ')}.` : ''}`);
  }
  const qs = a.mode === 'online' ? await questionsOf(ctx, a.id) : [];
  const done = list.filter((s) => s.score !== null && s.score !== undefined);
  const fx = wantExport(url);
  if (fx) {
    const answersOf = (s) => { try { return JSON.parse(s.answers || '{}'); } catch { return {}; } };
    const pass = done.filter((s) => (s.score / a.max_score) * 100 >= 40).length;
    const mean = done.length ? done.reduce((t, s) => t + s.score, 0) / done.length : null;
    const sheets = [{ name: 'Marks', columns: ['Matric', 'Name', `Handed in (${tzShort(tzOf(account))})`, ...(a.mode === 'online' ? ['Automatic'] : []), 'Mark', 'Out of', 'Percent', 'Feedback'],
      rows: list.map((s) => [s.matric || '', s.name, s.submitted_at ? localStamp(s.submitted_at, tzOf(account)) : '', ...(a.mode === 'online' ? [s.auto_score ?? null] : []), s.score ?? null, a.max_score,
        s.score === null || s.score === undefined ? null : Math.round((s.score / a.max_score) * 1000) / 10, s.feedback || '']) }];
    if (qs.length) sheets.push({ name: 'Answers', columns: ['Matric', 'Name', ...qs.map((q, i) => `Q${i + 1}. ${q.prompt}`.slice(0, 80))],
      rows: list.filter((s) => s.answers).map((s) => [s.matric || '', s.name, ...qs.map((q) => { const v = answersOf(s)[q.id]; return Array.isArray(v) ? v.join('; ') : v ?? ''; })]) });
    return exportResponse(fx, { filename: `${a.code}-${a.title}-marks`, title: `${a.code} ${a.title}: mark sheet`,
      subtitle: `${KINDS[a.kind]} · out of ${fmt(a.max_score)} · weight ${fmt(a.weight)}% · ${done.length} of ${list.length} marked · average ${mean === null ? '-' : fmt(mean)} · ${done.length ? Math.round((pass / done.length) * 100) : 0}% passed · ${a.released ? 'released' : 'not released'}`, sheets });
  }
  const ro = !rights.teach;
  const answersOf = (s) => { try { return JSON.parse(s.answers || '{}'); } catch { return {}; } };
  return view(ctx, `Marks · ${a.title}`, '/assessments', html`<p class="crumbs"><a href="/a/${account.slug}/assessments">Assessments</a> › <a href="/a/${account.slug}/assessments/${a.id}">${a.title}</a></p>
    <h1>Marks</h1><p class="muted">${a.code} · out of ${fmt(a.max_score)} · ${done.length} of ${list.length} marked · ${a.released ? 'released to students' : 'not released yet'}</p>
    ${exportBar(url, 'Download mark sheet')}
    <form method="post"><fieldset ${ro ? 'disabled' : ''}><table class="marks"><tr><th>Matric</th><th>Name</th><th>Handed in</th>${a.mode === 'online' ? html`<th>Automatic</th>` : ''}<th>Mark</th><th>Feedback</th></tr>
    ${list.map((s) => html`<tr><td>${s.matric || ''}</td><td>${s.name}${s.link ? html`<br><a class="small" href="${s.link}" target="_blank" rel="noopener noreferrer">Their work ↗</a>` : ''}
      ${a.mode === 'online' && s.answers ? html`<details class="small"><summary>Answers</summary><ol>${qs.map((q) => { const v = answersOf(s)[q.id]; const m = markOne(q, v); return html`<li>${q.prompt}: <b>${Array.isArray(v) ? v.join('; ') : v ?? '–'}</b> ${m === null ? html`<span class="tag warn-tag">by hand, ${fmt(q.points)} pts</span>` : m ? '✓' : '✗'}</li>`; })}</ol></details>` : ''}</td>
      <td>${s.submitted_at ? `${fmtDate(localDate(s.submitted_at, tzOf(account)))} ${localTime(s.submitted_at, tzOf(account))}` : html`<span class="muted">${s.status === 'started' ? 'started' : '–'}</span>`}</td>
      ${a.mode === 'online' ? html`<td>${fmt(s.auto_score)}</td>` : ''}
      <td><input class="mark" type="number" name="score_${s.id}" value="${s.score ?? ''}" min="0" max="${a.max_score}" step="0.5" aria-label="Mark for ${s.name}"></td>
      <td><input name="fb_${s.id}" value="${s.feedback || ''}" maxlength="1000" aria-label="Feedback for ${s.name}"></td></tr>`)}</table>
    ${list.length ? html`<p><button>Save marks</button></p>` : html`<p class="muted">No students registered.</p>`}</fieldset></form>
    ${rights.teach ? html`<h2>Import marks</h2><form method="post" class="box" enctype="multipart/form-data"><label>Excel (.xlsx) or CSV file with Matric and Mark columns (the Excel download of this page works)<input type="file" name="file" accept=".xlsx,.csv"></label>
      <label>Or paste, one student per line: matric number, mark<textarea name="paste" rows="5" placeholder="CSC/2024/001, 56&#10;CSC/2024/002, 61"></textarea></label><button>Save marks</button></form>` : ''}`);
}
