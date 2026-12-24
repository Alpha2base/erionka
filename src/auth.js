// Sign-in: Google OAuth (any Google account), a signed session cookie, and a demo sign-in for the pilot.

import { randomId, nowIso, redirect, HttpError } from './util.js';

const COOKIE = 'erionka_session';
const STATE_COOKIE = 'erionka_oauth';
const SESSION_DAYS = 14;
const enc = new TextEncoder();

const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlText = (s) => b64url(enc.encode(s));
const fromB64urlText = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));

// The signing secret: SESSION_SECRET if set, otherwise generated once and kept in the database.
export async function sessionSecret(env) {
  if (env.SESSION_SECRET) return env.SESSION_SECRET;
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'session_secret'").first();
  if (row) return row.value;
  const fresh = randomId(32);
  await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('session_secret', ?)").bind(fresh).run();
  const again = await env.DB.prepare("SELECT value FROM settings WHERE key = 'session_secret'").first();
  return again.value;
}

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

// Any small signed value with an expiry (used for the pending QR check-in while a student signs in).
export async function signValue(env, obj, ttlMs, now = Date.now()) {
  const body = b64urlText(JSON.stringify({ ...obj, exp: now + ttlMs }));
  return `${body}.${await hmac(await sessionSecret(env), 'v:' + body)}`;
}
export async function readValue(env, token, now = Date.now()) {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  if (!timingSafeEqual(sig, await hmac(await sessionSecret(env), 'v:' + body))) return null;
  try { const v = JSON.parse(fromB64urlText(body)); return typeof v.exp === 'number' && v.exp >= now ? v : null; } catch { return null; }
}

export async function hmacHex(secret, data) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export async function sha256Hex(s) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ---- The phone. A random id in a long-lived cookie; the database keeps only its SHA-256.
export const DEVICE_COOKIE = 'erionka_device';
export async function deviceOf(request) {
  const raw = getCookie(request, DEVICE_COOKIE);
  return raw && /^[a-f0-9]{32,64}$/.test(raw) ? { raw, hash: await sha256Hex(raw), fresh: false } : null;
}
export async function newDevice() {
  const raw = randomId(24);
  return { raw, hash: await sha256Hex(raw), fresh: true };
}
export const deviceCookie = (request, raw) => `${DEVICE_COOKIE}=${raw}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${400 * 86400}${secureFlag(request)}`;

// A remembered phone signs its student in automatically on check-in pages (only there).
export async function personFromDevice(env, request) {
  const d = await deviceOf(request);
  if (!d) return null;
  return env.DB.prepare("SELECT p.id, p.email, p.name, p.picture FROM devices d JOIN people p ON p.id = d.person_id WHERE d.id = ? AND d.status = 'active' LIMIT 1").bind(d.hash).first();
}

export async function signSession(env, personId, now = Date.now()) {
  const body = b64urlText(JSON.stringify({ pid: personId, exp: now + SESSION_DAYS * 864e5 }));
  return `${body}.${await hmac(await sessionSecret(env), body)}`;
}

// The session's contents, or null. `since` is when it started.
async function openSession(env, token, now = Date.now()) {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const good = await hmac(await sessionSecret(env), body);
  if (!timingSafeEqual(sig, good)) return null;
  let data;
  try { data = JSON.parse(fromB64urlText(body)); } catch { return null; }
  if (!data.pid || typeof data.exp !== 'number' || data.exp < now) return null;
  return { pid: data.pid, since: data.exp - SESSION_DAYS * 864e5 };
}
export const readSession = async (env, token, now) => (await openSession(env, token, now))?.pid ?? null;

export function getCookie(request, name) {
  const all = request.headers.get('cookie') || '';
  for (const part of all.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

const secureFlag = (request) => (new URL(request.url).protocol === 'https:' ? '; Secure' : '');
export const sessionCookie = (request, token) => `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secureFlag(request)}`;
export const clearCookie = (request, name = COOKIE) => `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureFlag(request)}`;

export async function currentPerson(request, env) {
  const s = await openSession(env, getCookie(request, COOKIE));
  if (!s) return null;
  const p = await env.DB.prepare('SELECT id, email, name, picture, phone, whatsapp, notify_via, sessions_from FROM people WHERE id = ?').bind(s.pid).first();
  return p && s.since >= (p.sessions_from || 0) ? p : null;
}

// Signing out ends every session of this person, on every device. Shared demo people are left alone.
export async function endSessions(env, people, now = Date.now()) {
  const ids = people.filter((p) => p && !isDemoPerson(p)).map((p) => p.id);
  if (ids.length) await env.DB.prepare('UPDATE people SET sessions_from = ? WHERE id IN (SELECT value FROM json_each(?))').bind(now, JSON.stringify(ids)).run();
}

// ---- Messages shown after an action travel in the address (?msg=). Each is signed for the person it was made for,
// so a link from someone else cannot put words in the site's mouth. Unsigned messages are not shown.
const messageKey = async (env, personId, msg) => (await hmac(await sessionSecret(env), `m:${personId || ''}:${msg}`)).slice(0, 22);
export async function signMessage(env, personId, location, origin) {
  const msg = new URL(location, origin).searchParams.get('msg');
  if (!msg) return location;
  const [path, hash] = location.split('#');
  return `${path}&mk=${await messageKey(env, personId, msg)}${hash === undefined ? '' : '#' + hash}`;
}
export async function checkMessage(env, personId, url) {
  const msg = url.searchParams.get('msg');
  if (msg && !timingSafeEqual(url.searchParams.get('mk') || '', await messageKey(env, personId, msg))) url.searchParams.delete('msg');
  url.searchParams.delete('mk');
}

export function isOwner(env, person) {
  if (!person) return false;
  const owners = String(env.OWNER_EMAILS || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
  return owners.includes(person.email.toLowerCase());
}

// ---- Who may use the demo. DEMO_MODE "owner": only the platform owner; "1": everyone (local copies and tests); else nobody.
// Trying a demo person replaces the owner's session, so a signed cookie remembers which owner opened the demo.
export const DEMO_DOMAIN = 'demo.erionka.invalid';
export const DEMO_COOKIE = 'erionka_demo';
export const isDemoPerson = (p) => Boolean(p?.email?.endsWith('@' + DEMO_DOMAIN));
export const demoCookie = (request, value) => `${DEMO_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secureFlag(request)}`;

// The owner behind this browser: signed in as themselves, or as a demo person they opened. Null for anyone else.
export async function ownerBehind(env, request, person) {
  if (isOwner(env, person)) return person;
  const pass = await readValue(env, getCookie(request, DEMO_COOKIE));
  if (!pass?.owner) return null;
  const p = await env.DB.prepare('SELECT id, email, name, sessions_from FROM people WHERE id = ?').bind(pass.owner).first();
  return isOwner(env, p) && pass.exp - SESSION_DAYS * 864e5 >= (p.sessions_from || 0) ? p : null;
}
export async function demoAllowed(env, request, person) {
  if (env.DEMO_MODE === '1') return true;
  return env.DEMO_MODE === 'owner' && Boolean(await ownerBehind(env, request, person));
}

export async function upsertPerson(env, { email, name, picture }) {
  const e = String(email).toLowerCase();
  const found = await env.DB.prepare('SELECT id FROM people WHERE email = ?').bind(e).first();
  if (found) {
    await env.DB.prepare('UPDATE people SET name = ?, picture = ? WHERE id = ?').bind(name || e, picture || null, found.id).run();
    return found.id;
  }
  const id = randomId();
  await env.DB.prepare('INSERT INTO people (id, email, name, picture, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(id, e, name || e, picture || null, nowIso()).run();
  return id;
}

// ---- Google OAuth (authorization code flow). The redirect address is worked out from the request,
// so the same code works on workers.dev today and on a custom subdomain later.

export const googleConfigured = (env) => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

export function startGoogle(request, env) {
  if (!googleConfigured(env)) throw new HttpError(503, 'Google sign-in is not set up yet. See docs/SETUP.md.');
  const origin = new URL(request.url).origin;
  const state = randomId(16);
  const next = safeNext(new URL(request.url).searchParams.get('next'));
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  u.searchParams.set('client_id', env.GOOGLE_CLIENT_ID);
  u.searchParams.set('redirect_uri', `${origin}/auth/callback`);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('scope', 'openid email profile');
  u.searchParams.set('state', state);
  u.searchParams.set('prompt', 'select_account');
  return redirect(u.toString(), 302, {
    'set-cookie': `${STATE_COOKIE}=${state}.${b64urlText(next)}; Path=/auth; HttpOnly; SameSite=Lax; Max-Age=600${secureFlag(request)}`,
  });
}

export async function finishGoogle(request, env) {
  const url = new URL(request.url);
  const saved = getCookie(request, STATE_COOKIE) || '';
  const [state, nextB64] = saved.split('.');
  if (!state || url.searchParams.get('state') !== state) throw new HttpError(400, 'Sign-in expired or was started elsewhere. Please try again.');
  const code = url.searchParams.get('code');
  if (!code) throw new HttpError(400, 'Google did not return a sign-in code.');
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: `${url.origin}/auth/callback`, grant_type: 'authorization_code',
    }),
  });
  if (!tokenRes.ok) throw new HttpError(502, 'Google sign-in failed. Please try again.');
  const tokens = await tokenRes.json();
  const infoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { authorization: `Bearer ${tokens.access_token}` } });
  if (!infoRes.ok) throw new HttpError(502, 'Could not read your Google profile.');
  const info = await infoRes.json();
  if (!info.email || ![true, 'true'].includes(info.email_verified)) throw new HttpError(403, 'Your Google email address is not verified.');
  const pid = await upsertPerson(env, { email: info.email, name: info.name, picture: info.picture });
  let next = '/me';
  try { next = safeNext(fromB64urlText(nextB64 || '')); } catch { /* keep /me */ }
  const headers = new Headers({ location: next });
  headers.append('set-cookie', sessionCookie(request, await signSession(env, pid)));
  headers.append('set-cookie', clearCookie(request, STATE_COOKIE).replace('Path=/', 'Path=/auth'));
  return new Response(null, { status: 303, headers });
}

// Only same-site paths, never another host. Browsers drop tabs and line breaks from an address and read "\\" as "/",
// so any of those is refused, and the rest is resolved the way a browser does.
export function safeNext(n) {
  const s = String(n || '');
  if (!s.startsWith('/') || /[\u0000-\u0020\u007f\\]/.test(s)) return '/me';
  const home = 'https://erionka.invalid';
  try { return new URL(s, home).origin === home ? s : '/me'; } catch { return '/me'; }
}
