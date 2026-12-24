// Pages outside any one account: landing, sign-in, my page, opening an account, joining one, check-in.

import { consentStmt, tooMany, waitingFor } from './consent.js';
import { ownerNotices } from './ownerusage.js';
import { html, raw, form, redirect, nowIso, slugify, shortCode, randomId, fmtTime, json, HttpError, parseLevel, levelInput, LEVEL_ERROR } from './util.js';
import { tzOf, localNow, COUNTRIES, countryByCode, tzForCountry } from './tz.js';
import { page } from './layout.js';
import { ROLE_LABELS } from './roles.js';
import { googleConfigured, isOwner, deviceOf, newDevice, deviceCookie } from './auth.js';
import { audit, slotsFor, currentSemester } from './data.js';
import { scanLater } from './qr.js';
import { phoneState, verifySigned, nonceState, nonceStmt, passkeyForPage, passkeyScripts, deviceLabel } from './passkey.js';
import { icon } from './dashboard.js';
import { spotBlock } from './spot.js';
import { handbookFor, GUIDE } from './guide.js';
import { profileForm } from './settings.js';
import { siteDetails } from './site.js';

const flash = (url) => url.searchParams.get('msg') || '';

export async function landing(ctx) {
  const { env, person } = ctx;
  const site = await siteDetails(env);
  const panels = [
    ['Calendar', '📅', '#3b5bfd', 'Semester dates, exams and breaks for every level', '72%'],
    ['Timetable', '🕑', '#8b5cf6', 'Clash checks for venues, lecturers and levels', '88%'],
    ['Courses', '📚', '#ec4899', 'Registrations, lecturers and course pages', '64%'],
    ['Check-in', '✅', '#10b981', 'Rotating QR codes that work on weak networks', '95%'],
  ];
  const features = [
    ['🏛️', '#3b5bfd', 'One account per unit', 'A university, faculty or department opens its own account. Up to 50 students is free.'],
    ['🧭', '#8b5cf6', 'Roles that fit', 'Deans, HODs, administrators, exam officers, level advisers, lecturers and students each see what they need.'],
    ['⚡', '#f59e0b', 'Clash checks', 'The timetable refuses double-booked venues, lecturers and levels before they reach students.'],
    ['📶', '#10b981', 'Weak-network ready', 'A secured phone keeps your check-in when there is no signal and sends it when the connection returns.'],
  ];
  return page({ title: 'Welcome', heading: 'Erionka: your department, in one place', description: 'Free, open-source academic platform for universities and departments: calendars, timetables, class check-in on weak networks, assessments and results.', person, body: html`${site.announcement ? html`<div class="note">${site.announcement}</div>` : ''}<section class="hero">
    <div>
      <span class="eyebrow">Open source · for universities everywhere</span>
      <h1>${site.headline || html`Your department, <em>in one place.</em>`}</h1>
      <p class="lead">${site.intro || html`Erionka is a free, open-source academic platform for universities, colleges, faculties and departments anywhere in the world: semester dates, calendars, courses, timetables with clash checks, class check-in that works on weak networks, assessments, results and reports.`}</p>
      <p class="name-line">Named from the Yorùbá <span lang="yo" class="yo">ẹ̀rí òǹkà</span>, “proof of figures”. <a href="#about">Why the name?</a></p>
      <div class="cta">${person ? html`<a class="btn" href="/me">Go to my page</a>` : html`<a class="btn" href="/login">Sign in with Google</a>`}
        <a class="btn quiet" href="/new">Open an account</a> <a class="btn quiet" href="/join">Join with a code</a> <a class="btn quiet" href="/guide">${icon('book')} How to use it</a></div>
      ${ctx.demo ? html`<div class="note"><strong>Demo:</strong> <a href="/demo">try the sample Computer Science department</a> as an HOD, administrator, lecturer or student. Demo data only.</div>` : ''}
    </div>
    <div class="scene" id="scene" aria-hidden="true"><div class="world" id="world">
      <div class="orbit"><span class="moon"></span></div><div class="orbit o2"><span class="moon"></span></div>
    </div><div class="bills" id="bills">
      <div class="core"></div>
      ${panels.map(([t, ico, c, d, w], i) => html`<div class="panel" data-a="${i * 90}" style="--c:${c};--w:${w};--d:${-i * 1.2}s"><b><span>${ico}</span>${t}</b><small>${d}</small><div class="bar"><i></i></div></div>`)}
    </div><p class="scene-hint">Drag to turn</p></div>
  </section>
  <section class="about reveal" id="about">
    <div class="about-text">
      <span class="eyebrow">About Erionka</span>
      <h2>Every figure in the academic year, <em>with proof.</em></h2>
      <p>Erionka (<span lang="yo" class="yo">ẹ̀ríòǹkà</span>) is an academic platform that any university, college, faculty or department, in any country, can open for itself in minutes. It keeps the records a teaching year runs on: semester dates, courses and who is registered, the timetable, who came to each class, assessments, marks and released results.</p>
      <p>Every one of those figures carries its evidence. A check-in records the phone and the minute; a corrected register, an approval or a changed mark records who made it and when. Reports and downloads are built from the same records, so the numbers a department shows can always be traced back.</p>
      <ul class="why">
        <li><b>Proof, not paperwork.</b> Attendance, approvals and marks are recorded once, with who and when, and exported to Excel, PDF or CSV.</li>
        <li><b>Made for real classrooms.</b> It runs in any browser on any phone, keeps a secured phone’s check-ins when there is no signal, and handles halls of hundreds.</li>
        <li><b>Open and yours.</b> Free for up to 50 students, open source under the AGPL, and files stay in your institution’s own Google Drive.</li>
      </ul>
    </div>
    <aside class="name-card" data-tilt aria-labelledby="name-h">
      <small>The name</small>
      <p class="yo big" lang="yo" id="name-h">ẹ̀rí òǹkà</p>
      <p class="gloss-line">Yorùbá: “proof of figures”, or “evidence of numeration”</p>
      <dl>
        <div><dt lang="yo">Ẹ̀rí</dt><dd>evidence, proof, witness</dd></div>
        <div><dt lang="yo">Òǹkà</dt><dd>numeration, counting, figures, arithmetic</dd></div>
      </dl>
      <p class="muted small">Said together as one word, <span lang="yo" class="yo">ẹ̀ríòǹkà</span>, and written without tone marks as Erionka.</p>
    </aside>
  </section>
  <section class="guide-band card reveal" data-tilt>
    <span class="gb-ico">${icon('book')}</span>
    <div class="gb-text"><h2>New here? Start with the handbook</h2>
      <p>${handbookFor(ctx).length} illustrated chapters for students, lecturers, coordinators and heads of department, with a 3D chapter wheel, search, a quick start for each role and a PDF manual.</p>
      <p class="gb-roles">${Object.entries(GUIDE).map(([k, g]) => html`<a href="/guide?role=${k}#path">${g.label} &rarr;</a>`)}</p></div>
    <div class="gb-cta"><a class="btn" href="/guide">Open the handbook</a><a class="btn quiet ex-pdf" href="/guide?all=1&amp;format=pdf">PDF manual</a></div>
  </section>
  <section class="entrance reveal"><h2>Come in as</h2>
    <p class="muted">Choose who you are. You sign in with Google, enter your department's join code, and someone in the department approves you.</p>
    <div class="tiles enter-tiles">${Object.entries(JOIN_ROLES).map(([k, r]) => html`<a class="tile" href="/join?as=${k}" data-tilt><span class="ti">${icon(joinIcon[k])}</span><b class="tl">${r.label}</b><small>${r.what}</small><span class="go">Join as ${r.label.split(' (')[0].toLowerCase()} &rarr;</span></a>`)}</div>
    <p class="muted">Opening a new department instead? <a href="/new">Open an account</a>. New here? Read <a href="/guide">how to use Erionka</a>, or download the <a href="/guide?all=1&amp;format=pdf">PDF manual</a>.</p></section>
  <div class="stats">
    <div class="card" data-tilt><div class="k">Free for up to</div><div class="v" data-count="50">50</div><div class="k">students per account</div></div>
    <div class="card" data-tilt><div class="k">Check-in code changes every</div><div class="v" data-count="10">10</div><div class="k">seconds</div></div>
    <div class="card" data-tilt><div class="k">Roles supported</div><div class="v" data-count="7">7</div><div class="k">dean to student</div></div>
  </div>
  <h2 class="reveal">What it does</h2>
  <div class="features">${features.map(([ico, c, t, d]) => html`<div class="card feature reveal" data-tilt style="--c:${c}"><div class="ico">${ico}</div><h3>${t}</h3><p>${d}</p></div>`)}</div>
  <p class="muted foot"><span>Any university, faculty or department can open its own account. Small accounts (up to 50 students) are free.</span>
    <span>${site.operator ? html`Run by ${site.operator}. ` : ''}${site.email ? html`<a href="mailto:${site.email}">${site.email}</a> · ` : ''}<a href="/privacy">Privacy</a> · <a href="/owner/login">Owner sign-in</a></span></p>` });
}

export function login(ctx) {
  const { env, url } = ctx;
  const next = url.searchParams.get('next') || '/me';
  return page({ title: 'Sign in', description: 'Sign in to Erionka with any Google account to see your classes, check-ins, assessments and results.', person: null, flash: flash(url), body: html`<h1>Sign in</h1>
    ${googleConfigured(env) ? html`<p><a class="btn" href="/auth/google?next=${encodeURIComponent(next)}">Sign in with Google</a></p><p class="muted">Any Google account works, including personal Gmail.</p>`
      : html`<div class="note">Google sign-in is not set up on this copy yet (see docs/SETUP.md).${ctx.demo ? html` Meanwhile, <a href="/demo">try the demo</a>.` : ''}</div>`}` });
}

export async function me(ctx) {
  const { env, person, url } = ctx;
  if (!person) return redirect('/login?next=/me');
  const { results } = await env.DB.prepare('SELECT r.role, r.scope, a.slug, a.name, a.kind, a.institution FROM roles r JOIN accounts a ON a.id = r.account_id WHERE r.person_id = ? AND (a.demo = 0 OR ?) ORDER BY a.name, r.role').bind(person.id, ctx.demo ? 1 : 0).all();
  const answers = await waitingFor(ctx);
  const { results: pending } = await env.DB.prepare("SELECT j.role, a.name FROM join_requests j JOIN accounts a ON a.id = j.account_id WHERE j.person_id = ? AND j.status = 'pending'").bind(person.id).all();
  const accounts = new Map();
  for (const r of results) {
    if (!accounts.has(r.slug)) accounts.set(r.slug, { ...r, roles: [] });
    accounts.get(r.slug).roles.push(ROLE_LABELS[r.role] + (r.scope ? ` (${r.scope} level)` : ''));
  }
  // Today's classes across every account where this person studies.
  const classes = [];
  for (const a of accounts.values()) {
    if (!a.roles.includes(ROLE_LABELS.student)) continue;
    const acc = await env.DB.prepare('SELECT id, timezone FROM accounts WHERE slug = ?').bind(a.slug).first();
    const today = localNow(tzOf(acc)).weekday;   // each account's own time zone
    const sem = await currentSemester(env, acc.id);
    const { results: reg } = await env.DB.prepare('SELECT course_id FROM registrations WHERE account_id = ? AND person_id = ?').bind(acc.id, person.id).all();
    const ids = new Set(reg.map((r) => r.course_id));
    for (const s of await slotsFor(env, acc.id, sem?.id)) if (s.day === today && ids.has(s.course_id)) classes.push(s);
  }
  classes.sort((a, b) => a.start_min - b.start_min);
  return page({ title: 'My page', person, flash: flash(url), body: html`<h1>${person.name}</h1><p class="muted">${person.email}</p>
    ${isOwner(env, person) ? html`${await ownerNotices(env)}<p><a class="btn" href="/owner">Owner console</a>${ctx.demo ? html` <a class="btn quiet" href="/owner?tab=demo">Demo</a>` : ''}</p>` : ''}
    ${answers}
    ${results.length ? profileForm(person, results.some((r) => r.role !== 'student')) : ''}
    ${results.some((r) => r.role === 'student') ? html`<p><a class="btn quiet" href="/me/passkey">Your check-in phone</a></p>` : ''}
    <h2>My accounts</h2>${accounts.size ? html`<table><tr><th>Account</th><th>My roles</th></tr>${[...accounts.values()].map((a) => html`<tr><td><a href="/a/${a.slug}">${a.name}</a>${a.institution ? html` <span class="muted">· ${a.institution}</span>` : ''}</td><td>${a.roles.join(', ')}</td></tr>`)}</table>`
      : html`<p class="muted">You are not in any account yet.</p>`}
    ${pending.length ? html`<p class="muted">Waiting for approval: ${pending.map((p) => `${p.name} (${p.role})`).join(', ')}</p>` : ''}
    ${classes.length ? html`<h2>Today</h2><table>${classes.map((s) => html`<tr><td>${fmtTime(s.start_min)}–${fmtTime(s.end_min)}</td><td>${s.code} · ${s.title}</td><td>${s.venue}</td></tr>`)}</table>` : ''}
    <p><a class="btn" href="/checkin">Check in to a class</a> <a class="btn quiet" href="/join">Join an account</a> <a class="btn quiet" href="/new">Open an account</a></p>` });
}

// ---------------------------------------------------------------- open an account

export async function openAccount(ctx) {
  const { env, person, request, url } = ctx;
  if (!person) return redirect('/login?next=/new');
  if (request.method === 'POST') {
    const f = await form(request);
    const kind = ['university', 'faculty', 'department'].includes(f.kind) ? f.kind : null;
    if (!kind) return redirect('/new?msg=' + encodeURIComponent('Error: choose university, faculty or department.'));
    if (!f.name || f.name.length < 3) return redirect('/new?msg=' + encodeURIComponent('Error: enter the name.'));
    if (kind !== 'university' && (!f.institution || f.institution.length < 3)) return redirect('/new?msg=' + encodeURIComponent('Error: enter the university or college it belongs to.'));
    const domain = String(f.email_domain || '').toLowerCase().replace(/^@/, '');
    if (domain && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) return redirect('/new?msg=' + encodeURIComponent('Error: the email domain should look like unilag.edu.ng.'));
    if (!isOwner(env, person) && (await tooMany(env, person.id, 'open', 3, 864e5))) return redirect('/new?msg=' + encodeURIComponent('Error: you can open 3 accounts a day. Try again tomorrow.'));
    const base = slugify(`${f.name} ${f.institution || ''}`) || 'account';
    let slug = base;
    for (let i = 2; await env.DB.prepare('SELECT 1 FROM accounts WHERE slug = ?').bind(slug).first(); i++) slug = `${base}-${i}`;
    const id = randomId();
    const country = countryByCode(f.country) ? f.country : 'NG';
    await env.DB.prepare('INSERT INTO accounts (id, slug, name, kind, institution, email_domain, join_code, created_at, country, timezone) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, slug, f.name.slice(0, 120), kind, kind === 'university' ? f.name.slice(0, 120) : f.institution.slice(0, 120), domain || null, shortCode(8), nowIso(), country, tzForCountry(country)).run();
    await env.DB.prepare('INSERT INTO roles (person_id, account_id, role, scope, created_at) VALUES (?, ?, ?, ?, ?)').bind(person.id, id, 'admin', '', nowIso()).run();
    await consentStmt(env, id, person.id).run();
    if (kind === 'department' && f.i_am_hod === '1') await env.DB.prepare('INSERT INTO roles (person_id, account_id, role, scope, created_at) VALUES (?, ?, ?, ?, ?)').bind(person.id, id, 'hod', '', nowIso()).run();
    await audit(env, id, person.id, 'account.open', `${kind} ${f.name}`);
    return redirect(`/a/${slug}?msg=` + encodeURIComponent('Account opened. Next: set the semester dates, then share the join code.'));
  }
  return page({ title: 'Open an account', person, flash: flash(url), body: html`<h1>Open an account</h1>
    <p>A university, faculty or department can open its own account. It starts unverified and free for up to 50 students.</p>
    <form class="box" method="post"><label>This account is for a<select name="kind"><option value="department">Department</option><option value="faculty">Faculty</option><option value="university">University</option></select></label>
    <label>Name<input name="name" placeholder="Department of Computer Science" required maxlength="120"></label>
    <label>University or college (not needed for a university)<input name="institution" placeholder="University of Lagos" maxlength="120"></label>
    <label>Official email domain (optional)<input name="email_domain" placeholder="unilag.edu.ng"></label>
    <label>Country (sets the time zone for every time shown)<select name="country">${COUNTRIES.map(([c, n]) => html`<option value="${c}" ${c === 'NG' ? 'selected' : ''}>${n}</option>`)}</select></label>
    <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="i_am_hod" value="1"> I am the Head of this department</label>
    <p class="muted">By opening an account you confirm you are authorised to act for it, and you accept the terms and the <a href="/privacy">privacy policy</a>.</p>
    <button>Open account</button></form>` });
}

// ---------------------------------------------------------------- join with a code

// Who may ask to join with a code. Every request waits for approval: lecturers approve students,
// administrators and HODs approve lecturers, and only an administrator approves a new HOD or administrator.
export const JOIN_ROLES = {
  student: { label: 'Student', what: 'Register courses, check in to classes, take assessments, see results.' },
  lecturer: { label: 'Teacher (lecturer)', what: 'Take attendance, see student lists, set and mark assessments.' },
  hod: { label: 'Head of Department', what: 'Run the department: courses, timetable, staff, reports.' },
  admin: { label: 'Administrator', what: 'Set up the account, people, join requests and semester dates.' },
};
export const joinIcon = { student: 'user', lecturer: 'finger', hod: 'flag', admin: 'people' };

export async function join(ctx) {
  const { env, person, request, url } = ctx;
  const as = JOIN_ROLES[url.searchParams.get('as')] ? url.searchParams.get('as') : 'student';
  if (!person) return redirect('/login?next=' + encodeURIComponent(`/join?as=${as}`));
  if (request.method === 'POST') {
    const f = await form(request);
    if (await tooMany(env, person.id, 'join', 10, 36e5)) return redirect(`/join?as=${as}&msg=` + encodeURIComponent('Error: too many tries. Wait an hour, or ask your department for the code.'));
    const acc = await env.DB.prepare('SELECT * FROM accounts WHERE join_code = ?').bind(String(f.code || '').toUpperCase().replace(/\s/g, '')).first();
    if (!acc || (acc.demo && !ctx.demo)) return redirect(`/join?as=${as}&msg=` + encodeURIComponent('Error: no account has that join code.'));
    const role = JOIN_ROLES[f.role] ? f.role : 'student';
    let matric = null, level = null;
    if (role === 'student') {
      matric = String(f.matric || '').toUpperCase().trim().slice(0, 30);
      level = parseLevel(f.level);
      if (!matric) return redirect('/join?as=student&msg=' + encodeURIComponent('Error: enter your student ID or matric number.'));
      if (!level) return redirect('/join?as=student&msg=' + encodeURIComponent(LEVEL_ERROR));
    }
    await env.DB.prepare(`INSERT INTO join_requests (account_id, person_id, role, matric, level, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)
      ON CONFLICT (account_id, person_id, role) DO UPDATE SET matric = excluded.matric, level = excluded.level, status = CASE WHEN join_requests.status = 'approved' THEN 'approved' ELSE 'pending' END`)
      .bind(acc.id, person.id, role, matric, level, nowIso()).run();
    const who = role === 'student' ? 'a lecturer or the department' : role === 'lecturer' ? 'the HOD or an administrator' : 'an administrator';
    return redirect('/me?msg=' + encodeURIComponent(`Request sent to ${acc.name} as ${JOIN_ROLES[role].label}. ${who[0].toUpperCase() + who.slice(1)} will approve it; you will then see it under My accounts.`));
  }
  return page({ title: 'Join an account', person, flash: flash(url), body: html`<h1>Join an account</h1>
    <p>Choose who you are, then enter the join code from your department. Someone in the department approves every request.</p>
    <form class="box join-form" method="post">
      <fieldset class="rolepick"><legend>I am joining as</legend>${Object.entries(JOIN_ROLES).map(([k, r]) => html`<label class="tick"><input type="radio" name="role" value="${k}" ${k === as ? raw('checked') : ''}><span><b>${r.label}</b><small>${r.what}</small></span></label>`)}</fieldset>
      <label>Join code (from your department)<input name="code" required autocapitalize="characters" autocomplete="off"></label>
      <div class="row student-only"><label>Student ID or matric number (students)<input name="matric"></label><label>Level (students; type it, e.g. 400 or 700)${levelInput('level', '', { required: false })}</label></div>
      <button>Send request</button></form>` });
}

// ---------------------------------------------------------------- check-in

// Records one check-in. A phone unlocked with its passkey signs the time the student pressed the button, so that check-in
// may arrive later (up to 24 hours). Anything else counts at the moment it arrives, and only while check-in is open.
// `signed` is what verifySigned returned, or null; `device` is the phone's cookie.
export async function recordCheckin(env, person, code, atIso, now = new Date(), { signedBy = null, device = null } = {}) {
  const c = String(code || '').toUpperCase().replace(/\s/g, '');
  if (!/^[A-Z0-9]{6}$/.test(c)) return { ok: false, error: 'Enter the 6-character code shown in class.' };
  const at = signedBy && atIso && !Number.isNaN(Date.parse(atIso)) ? new Date(atIso) : now;
  if (at > new Date(now.getTime() + 2 * 60e3)) return { ok: false, error: 'Your phone clock is ahead. Check the time and try again.' };
  const m = await env.DB.prepare('SELECT m.*, c.code AS course_code, a.passkey_mode FROM meetings m JOIN courses c ON c.id = m.course_id JOIN accounts a ON a.id = m.account_id WHERE m.code = ? AND m.opens_at <= ? AND m.closes_at > ? ORDER BY m.opens_at DESC LIMIT 1')
    .bind(c, at.toISOString(), at.toISOString()).first();
  if (!m) return { ok: false, error: signedBy ? 'That code was not open then. Check it, or ask your lecturer.' : 'That code is not open. Check it. If check-in has closed, ask your lecturer to mark you by hand.' };
  if (!m.code_ok) return { ok: false, error: 'Typed codes are off for this class. Scan the QR code on the screen, or see your lecturer.' };
  if (now - new Date(m.closes_at) > 864e5) return { ok: false, error: 'This check-in arrived more than a day late.' };
  const reg = await env.DB.prepare('SELECT 1 FROM registrations WHERE course_id = ? AND person_id = ? AND account_id = ?').bind(m.course_id, person.id, m.account_id).first();
  if (!reg) return { ok: false, error: `You are not registered for ${m.course_code}.` };
  const block = await spotBlock(env, m.id, person.id);
  if (block) return { ok: false, error: block };
  if (device && (await env.DB.prepare("SELECT 1 WHERE EXISTS (SELECT 1 FROM devices WHERE id = ? AND person_id <> ? AND status = 'active') OR EXISTS (SELECT 1 FROM checkins WHERE meeting_id = ? AND device = ? AND person_id <> ?)").bind(device.hash, person.id, m.id, device.hash, person.id).first())) {
    return { ok: false, error: 'This phone is already used by another student. Each student checks in on their own phone. See your lecturer.' };
  }
  let signed = null;
  if (signedBy) {
    signed = await signedBy(m.account_id);
    if (signed.error) return { ok: false, error: signed.error };
    const used = await nonceState(env, signed.nonce, person.id, m.id);
    if (used === 'done') return { ok: true, course: m.course_code, already: true };
    if (used === 'used') return { ok: false, error: 'This check-in was already used.' };
  } else if (m.passkey_mode === 'required') {
    return { ok: false, error: 'This department needs a phone unlock to check in. Secure your phone on My page, or ask your lecturer to mark you by hand.' };
  }
  const offline = now - at > 60e3 ? 1 : 0;
  const [r] = await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO checkins (meeting_id, person_id, account_id, at, received_at, offline, method, device, passkey_id) VALUES (?, ?, ?, ?, ?, ?, 'code', ?, ?)")
      .bind(m.id, person.id, m.account_id, at.toISOString(), now.toISOString(), offline, device?.hash ?? null, signed?.passkey.id ?? null),
    ...(signed ? [nonceStmt(env, signed.nonce, person.id, m.id, now.toISOString())] : []),
  ]);
  return { ok: true, course: m.course_code, already: r.meta.changes === 0 };
}

export async function checkin(ctx) {
  const { env, person, request, url } = ctx;
  if (!person) return redirect('/login?next=/checkin');
  if (request.method === 'POST') {
    const f = await form(request);
    const r = await recordCheckin(env, person, f.code, f.at, new Date(), { device: await deviceOf(request) });
    return redirect('/checkin?msg=' + encodeURIComponent(r.ok ? `${r.already ? 'Already checked in' : 'Checked in'} to ${r.course}.` : `Error: ${r.error}`));
  }
  const { passkey } = await phoneState(env, person.id);
  return page({ title: 'Check in', person, flash: flash(url), scripts: passkeyScripts, body: html`<h1>Check in to a class</h1>
    <p>Scan the moving code on the lecture screen with your phone camera. If your lecturer allows typed codes, type the code here.</p>
    <div id="pk" data-pk="${passkeyForPage(passkey)}" hidden></div>${codeForm}
    ${passkey ? '' : html`<p class="muted"><a href="/me/passkey">Secure this phone</a> so nobody else can check in as you.</p>`}` });
}

const codeForm = html`<form class="box" method="post" action="/checkin" id="checkin-form"><label>Code shown in class<input name="code" required maxlength="6" autocapitalize="characters" autocomplete="off" style="font-size:24px;letter-spacing:4px"></label>
    <input type="hidden" name="at"><button>Check in</button> <button type="button" class="quiet" id="no-unlock" hidden>Check in without unlocking</button></form>
    <p class="muted" id="queue-note" role="status">No data? A secured phone keeps your check-in and sends it later today. Without one, it must arrive before check-in closes.</p>`;

// Shown by the service worker when there is no connection. It names nobody, so it is safe to keep on any phone.
export function checkinOffline() {
  return page({ title: 'Check in', person: null, scripts: passkeyScripts, body: html`<h1>No connection</h1>
    <div id="offline-qr" hidden><p>Your phone read the code. Unlock it to save this check-in; it is sent when you are back online today.</p>
      <p><button class="big" id="offline-unlock">Unlock and save check-in</button></p><p class="muted" id="pk-note" role="status"></p></div>
    <p><a class="btn quiet" href="" id="retry">Try again</a></p>
    <h2>Type a code</h2><p class="muted">Only if your lecturer shows a code to type.</p>${codeForm}` });
}

// POST /api/checkin: { person?, kind, value, at, nonce?, response? }, or the older { code, at }.
export async function checkinApi(ctx) {
  const { env, person, request } = ctx;
  if (!person) return json({ ok: false, error: 'Sign in again, then your saved check-ins will be sent.' }, 401);
  let body;
  try { body = await request.json(); } catch { throw new HttpError(400, 'Bad request'); }
  if (!body || typeof body !== 'object') throw new HttpError(400, 'Bad request');
  // Saved by another person on this phone: keep it there until they sign in.
  if (body.person && body.person !== person.id) return json({ ok: false, error: 'This check-in belongs to someone else who used this phone. They need to sign in to send it.' }, 401);
  let device = await deviceOf(request);
  const fresh = !device;
  if (fresh) device = await newDevice();
  device.label = deviceLabel(request.headers.get('user-agent'));
  let r;
  if (body.kind === 'qr') r = await scanLater(ctx, body, device);
  else r = await recordCheckin(env, person, body.value ?? body.code, body.at, new Date(), { device, signedBy: body.response ? (accountId) => verifySigned(ctx, { ...body, kind: 'code' }, accountId) : null });
  const res = json(r);
  if (fresh && r.ok) res.headers.append('set-cookie', deviceCookie(request, device.raw));
  return res;
}
