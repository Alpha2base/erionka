// Erionka: request router. One Worker serves every account and role.

import { takeAttendance, register, codeSettings, meetingCode } from './attendance.js';
import { html, text, redirect, HttpError } from './util.js';
import { page } from './layout.js';
import { currentPerson, isOwner, startGoogle, finishGoogle, clearCookie, demoAllowed, isDemoPerson, DEMO_COOKIE, ownerBehind, endSessions, signMessage, checkMessage } from './auth.js';
import { accessFor } from './roles.js';
import { answerDepartment } from './consent.js';
import { getAccountBySlug } from './data.js';
import { landing, login, me, openAccount, join, checkin, checkinApi, checkinOffline } from './home.js';
import { phonePage, enrolOptions, enrolFinish, phonesPage } from './passkey.js';
import { themePage } from './theme.js';
import { guidePage } from './guide.js';
import { themeAttrs } from './palettes.js';
import { overview, semesters, courses, courseDetail, openCheckin, timetable, people } from './account.js';
import { calendar } from './calendar.js';
import { assessments, assessment, marks, materialsPost, FRAME_HOSTS } from './teaching.js';
import { reports, attendancePage, directory, savePhone } from './reports.js';
import { ownerConsole } from './owner.js';
import { backupApi } from './backup.js';
import { deptBackupPage, deptBackupData } from './deptbackup.js';
import { meter, restPage, isLimitError, owes, openWhileOwed, hourly, dailyPercent, STEPS } from './usage.js';
import { scan, done, verifyScan, livePage, liveStatus, closeMeeting, decideDevice } from './qr.js';
import { personFromDevice } from './auth.js';
import { demoPage, demoSignIn } from './demo.js';
import { MANIFEST, ICON, SERVICE_WORKER, APP_JS } from './static.js';
import { accountSettings, joiners, privacyPage, savePlatformPrivacy, saveProfile } from './settings.js';
import { ownerLogin, saveSiteDetails } from './site.js';
import { notificationsPage } from './notify.js';
import { spotPage } from './spot.js';
import { moveTo, signedInHere } from './address.js';
import { transcript } from './transcript.js';
import { importPage } from './import.js';

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
  // Embedded course videos, slides and forms may come only from these hosts.
  'content-security-policy': `default-src 'self'; img-src 'self' data: https://*.googleusercontent.com; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-src ${FRAME_HOSTS.join(' ')}; form-action 'self' https://accounts.google.com; frame-ancestors 'none'; base-uri 'none'`,
};

// Forms must come from this site (stops another site posting on a signed-in person's behalf).
function sameOrigin(request) {
  const origin = request.headers.get('origin');
  if (origin) return origin === new URL(request.url).origin;
  const ref = request.headers.get('referer');
  return ref ? new URL(ref).origin === new URL(request.url).origin : false;
}

const asset = (body, type, cache = 'public, max-age=3600') => new Response(body, { headers: { 'content-type': type, 'cache-control': cache } });

async function route(request, env, usage, seen) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const method = request.method;
  if (!['GET', 'HEAD', 'POST'].includes(method)) throw new HttpError(405, 'Method not allowed');

  const moved = await moveTo(request, env);
  if (moved) return moved;

  if (path === '/manifest.webmanifest') return asset(MANIFEST, 'application/manifest+json');
  if (path === '/icon.svg') return asset(ICON, 'image/svg+xml');
  if (path === '/sw.js') return asset(SERVICE_WORKER, 'text/javascript', 'no-cache');
  if (path === '/app.js') return asset(APP_JS, 'text/javascript', 'no-cache');
  if (path === '/health') return text('ok');

  if (method === 'POST' && !sameOrigin(request)) throw new HttpError(403, 'This form was sent from another site and was refused.');

  let person = await currentPerson(request, env);
  // A remembered phone signs its student in on the check-in pages only.
  if (!person && (path.startsWith('/q/') || path === '/checkin' || path === '/api/checkin')) person = await personFromDevice(env, request);
  // The demo and its people are for the owner alone (or everyone, on a copy with DEMO_MODE = "1").
  const demo = await demoAllowed(env, request, person);
  if (isDemoPerson(person) && !demo) person = null;
  seen.id = person?.id;
  if (url.searchParams.has('msg')) await checkMessage(env, person?.id, url);
  const ctx = { request, env, url, person, demo, usage: usage?.now(), meter: usage };

  const q = /^\/q\/([0-9a-f.]+)$/.exec(path);
  if (path === '/checkin/offline') return checkinOffline();
  if (path === '/q/done') return done(ctx);
  if (path === '/q/verify' && method === 'POST') return verifyScan(ctx);
  if (q && method === 'GET') return scan(ctx, q[1]);

  if (path === '/') return landing(ctx);
  if (path === '/login') return login(ctx);
  if (path === '/auth/google') return startGoogle(request, env);
  if (path === '/auth/callback') { const r = await finishGoogle(request, env); await signedInHere(request, env); return r; }
  if (path === '/auth/demo' && method === 'POST') return demoSignIn(ctx);
  if (path === '/demo') return demoPage(ctx);
  if (path === '/logout' && method === 'POST') {
    await endSessions(env, [person, await ownerBehind(env, request, person)]);
    const out = redirect('/', 303, { 'set-cookie': clearCookie(request) });
    out.headers.append('set-cookie', clearCookie(request, DEMO_COOKIE));
    return out;
  }
  if (path === '/privacy') return privacyPage(ctx);
  const pv = /^\/privacy\/([a-z0-9-]+)$/.exec(path);
  if (pv) return privacyPage(ctx, pv[1]);
  if (path === '/me/departments' && method === 'POST') return answerDepartment(ctx);
  if (path === '/me/phone' && method === 'POST') return savePhone(ctx);
  if (path === '/me/passkey') return phonePage(ctx);
  if (path === '/me/passkey/options' && method === 'POST') return enrolOptions(ctx);
  if (path === '/me/passkey/register' && method === 'POST') return enrolFinish(ctx);
  if (path === '/me/settings' && method === 'POST') return saveProfile(ctx);
  if (path === '/owner/privacy' && method === 'POST') return savePlatformPrivacy(ctx);
  if (path === '/owner/site' && method === 'POST') return saveSiteDetails(ctx);
  if (path === '/owner/login') return ownerLogin(ctx);
  if (path === '/me') return me(ctx);
  if (path === '/new') return openAccount(ctx);
  if (path === '/join') return join(ctx);
  if (path === '/theme') return themePage(ctx);
  if (path === '/guide') return guidePage(ctx);
  if (path === '/checkin') return checkin(ctx);
  if (path === '/api/checkin' && method === 'POST') return checkinApi(ctx);
  if (path === '/owner') return ownerConsole(ctx);
  if (path === '/owner/backup') return backupApi(ctx);

  const m = /^\/a\/([a-z0-9-]+)(\/.*)?$/.exec(path);
  if (m) {
    if (!person) return redirect(`/login?next=${encodeURIComponent(path)}`);
    const account = await getAccountBySlug(env, m[1]);
    if (!account || (account.demo && !demo)) throw new HttpError(404, 'No account at this address.');
    const access = await accessFor(env, person, account, { owner: isOwner(env, person) });
    access.demo = demo && (access.owner || isDemoPerson(person));   // shows Demo in the menu
    const actx = { ...ctx, account, access };
    const rest = m[2] || '';
    // While a backup is owed, the head's other pages wait (not when backups themselves are resting).
    if (method === 'GET' && access.manage && !access.owner && owes(account, ctx.usage?.round) && !openWhileOwed(rest) && dailyPercent(ctx.usage) < STEPS.rest) return redirect(`/a/${account.slug}/backup`);
    if (rest === '/backup') return deptBackupPage(actx);
    if (rest === '/backup/data') return deptBackupData(actx);
    if (rest === '') return overview(actx);
    if (rest === '/semester') return semesters(actx);
    if (rest === '/calendar') return calendar(actx);
    if (rest === '/courses') return courses(actx);
    if (rest === '/timetable') return timetable(actx);
    if (rest === '/people') return people(actx);
    if (rest === '/reports') return reports(actx);
    if (rest === '/attendance') return attendancePage(actx);
    if (rest === '/staff') return directory(actx);
    if (rest === '/assessments') return assessments(actx);
    if (rest === '/settings') return accountSettings(actx);
    if (rest === '/transcript') return transcript(actx);
    if (rest === '/import') return importPage(actx);
    if (rest === '/notifications') return notificationsPage(actx);
    if (rest === '/joiners') return joiners(actx);
    const as = /^\/assessments\/(\d+)(\/marks)?$/.exec(rest);
    if (as) { if (!access.member) throw new HttpError(403, 'You are not a member of this account.'); return as[2] ? marks(actx, Number(as[1])) : assessment(actx, Number(as[1])); }
    const c = /^\/courses\/(\d+)(\/checkin|\/materials|\/attendance|\/codes)?$/.exec(rest);
    if (c && !c[2]) { if (!access.member) throw new HttpError(403, 'You are not a member of this account.'); return courseDetail(actx, Number(c[1])); }
    if (c && c[2] === '/checkin' && method === 'POST') return openCheckin(actx, Number(c[1]));
    if (c && c[2] === '/materials' && method === 'POST') { if (!access.member) throw new HttpError(403, 'You are not a member of this account.'); return materialsPost(actx, Number(c[1])); }
    if (c && c[2] === '/codes' && method === 'POST') return codeSettings(actx, Number(c[1]));
    if (c && c[2] === '/attendance' && method === 'POST') return takeAttendance(actx, Number(c[1]));
    const reg = /^\/meetings\/(\d+)$/.exec(rest);
    if (reg) return register(actx, Number(reg[1]));
    const mt = /^\/meetings\/(\d+)\/(live|status|close|code|spot)$/.exec(rest);
    if (mt && mt[2] === 'live') return livePage(actx, Number(mt[1]));
    if (mt && mt[2] === 'spot') return spotPage(actx, Number(mt[1]));
    if (mt && mt[2] === 'status') return liveStatus(actx, Number(mt[1]));
    if (mt && mt[2] === 'close' && method === 'POST') return closeMeeting(actx, Number(mt[1]));
    if (mt && mt[2] === 'code' && method === 'POST') return meetingCode(actx, Number(mt[1]));
    if (rest === '/phones') return phonesPage(actx);
    if (rest === '/devices' && method === 'POST') return decideDevice(actx);
  }
  throw new HttpError(404, 'Page not found.');
}

export default {
  async fetch(request, env, cx) {
    const usage = await meter(env);
    if (usage) env = usage.env;
    let res;
    const seen = {};
    try {
      const why = await usage?.check(request);
      res = why ? restPage(request, why) : await route(request, env, usage, seen);
      const to = res.headers.get('location');
      if (to && /[?&]msg=/.test(to)) { res = new Response(res.body, res); res.headers.set('location', await signMessage(env, seen.id, to, request.url)); }
    } catch (e) {
      if (usage && isLimitError(e)) {
        console.error(e);
        if (!/DB size/i.test(e.message)) usage.state.full = true;
        return restPage(request, 'Erionka has reached a limit of its free hosting, so this could not be done. Try again after 00:00 UTC (1:00 am in Nigeria).');
      }
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      let person = await currentPerson(request, env).catch(() => null);
      if (isDemoPerson(person) && !(await demoAllowed(env, request, person).catch(() => false))) person = null;
      res = page({ title: status === 404 ? 'Not found' : 'Problem', person, body: html`<h1>${status === 404 ? 'Not found' : 'Sorry'}</h1><p>${status === 500 ? 'Something went wrong. Please try again.' : e.message}</p><p><a href="/">Home</a></p>` });
      res = new Response(res.body, { status, headers: res.headers });
    }
    if (usage) { const saved = usage.save(); if (cx?.waitUntil) cx.waitUntil(saved); else await saved; }
    // The chosen colour theme is set on <html> here, so every page arrives in it. Link previews need the picture's full address.
    const attrs = themeAttrs(request);
    let body = res.body;
    if ((res.headers.get('content-type') || '').startsWith('text/html')) body = (await res.text()).replace('<html lang="en">', () => `<html lang="en"${attrs || ''}>`).replace('content="/og.jpg"', `content="${new URL(request.url).origin}/og.jpg"`);
    const out = new Response(body, res);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) if (!out.headers.has(k)) out.headers.set(k, v);
    return out;
  },
  // Every hour (wrangler.toml): clears the old registers that departments asked to have cleared.
  async scheduled(event, env, cx) { cx.waitUntil(hourly(env)); },
};
