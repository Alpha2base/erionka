// Joining as student, teacher, HOD or administrator; who approves what; typed levels; colour themes.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { makeD1 } from './d1-shim.mjs';
import { parseLevel } from '../src/util.js';

const ORIGIN = 'https://erionka.example.workers.dev';
const S = '/a/demo-computer-science';

function setup() {
  const env = { DB: makeD1(), DEMO_MODE: '1', OWNER_EMAILS: 'owner@example.com' };
  const jar = {};
  async function req(path, { method = 'GET', as, form, cookie } = {}) {
    const h = new Headers();
    const c = [as ? `erionka_session=${jar[as]}` : '', cookie || ''].filter(Boolean).join('; ');
    if (c) h.set('cookie', c);
    if (method === 'POST') h.set('origin', ORIGIN);
    const body = form ? new URLSearchParams(form) : undefined;
    const res = await worker.fetch(new Request(ORIGIN + path, { method, headers: h, body, redirect: 'manual' }), env);
    return { status: res.status, text: await res.text(), location: res.headers.get('location'), cookie: res.headers.get('set-cookie') };
  }
  // name: the key to keep the session under; as: the demo persona ('newstudent' makes a fresh person each time).
  async function login(name, as = name) {
    const res = await worker.fetch(new Request(ORIGIN + '/auth/demo', { method: 'POST', headers: { origin: ORIGIN }, body: new URLSearchParams({ as }), redirect: 'manual' }), env);
    jar[name] = /erionka_session=([^;]+)/.exec(res.headers.get('set-cookie'))[1];
  }
  return { env, req, login };
}
const msg = (r) => decodeURIComponent(new URL(r.location, ORIGIN).searchParams.get('msg') || '');

test('the entrance offers student, teacher, HOD and administrator', async () => {
  const { req } = setup();
  const r = await req('/');
  for (const k of ['student', 'lecturer', 'hod', 'admin']) assert.match(r.text, new RegExp(`href="/join\\?as=${k}"`));
  const j = await req('/join?as=hod');
  assert.match(j.location, /next=%2Fjoin%3Fas%3Dhod/);
});

test('lecturers approve students; only an administrator approves a new HOD or administrator', async () => {
  const { env, req, login } = setup();
  await login('lecturer'); await login('hod'); await login('admin');
  await login('kid', 'newstudent'); await login('teach', 'newstudent'); await login('boss', 'newstudent');
  const { join_code: code } = await env.DB.prepare("SELECT join_code FROM accounts WHERE slug = 'demo-computer-science'").first();

  const form = await req('/join?as=lecturer', { as: 'teach' });
  assert.match(form.text, /value="lecturer" checked/);
  assert.match((await req('/join', { method: 'POST', as: 'kid', form: { code, role: 'student', matric: 'CSC/2026/900', level: '700' } })).location, /Request%20sent/);
  await req('/join', { method: 'POST', as: 'teach', form: { code, role: 'lecturer' } });
  await req('/join', { method: 'POST', as: 'boss', form: { code, role: 'admin' } });
  const id = async (role) => (await env.DB.prepare("SELECT id FROM join_requests WHERE role = ? AND status = 'pending' ORDER BY id DESC").bind(role).first()).id;

  // The lecturer sees student requests only, and approves one.
  const page = await req(`${S}/people`, { as: 'lecturer' });
  assert.equal(page.status, 200);
  assert.match(page.text, /CSC\/2026\/900 · 700/);
  assert.doesNotMatch(page.text, /Add staff/);
  assert.match(msg(await req(`${S}/people`, { method: 'POST', as: 'lecturer', form: { action: 'approve', request_id: String(await id('student')) } })), /^Approved/);
  assert.equal((await env.DB.prepare("SELECT level FROM students WHERE matric = 'CSC/2026/900'").first()).level, 700);

  // A lecturer cannot approve a lecturer, nor add staff.
  assert.match(msg(await req(`${S}/people`, { method: 'POST', as: 'lecturer', form: { action: 'approve', request_id: String(await id('lecturer')) } })), /HOD or an administrator/);
  assert.equal((await req(`${S}/people`, { method: 'POST', as: 'lecturer', form: { action: 'role', role: 'admin', email: 'x@example.com' } })).status, 403);
  // The HOD approves the lecturer but not a new administrator.
  assert.match(msg(await req(`${S}/people`, { method: 'POST', as: 'hod', form: { action: 'approve', request_id: String(await id('lecturer')) } })), /^Approved/);
  assert.match(msg(await req(`${S}/people`, { method: 'POST', as: 'hod', form: { action: 'approve', request_id: String(await id('admin')) } })), /only an administrator/);
  assert.match(msg(await req(`${S}/people`, { method: 'POST', as: 'admin', form: { action: 'approve', request_id: String(await id('admin')) } })), /^Approved/);
  const roles = await env.DB.prepare("SELECT r.role FROM roles r JOIN people p ON p.id = r.person_id WHERE p.name = 'New Student (Demo)' ORDER BY r.role").all();
  assert.deepEqual(roles.results.map((r) => r.role), ['admin', 'lecturer', 'student']);
  // A student cannot reach the join requests at all.
  await login('student');
  assert.equal((await req(`${S}/people`, { as: 'student' })).status, 403);
});

test('levels are typed, in hundreds up to 1000', async () => {
  assert.equal(parseLevel('700'), 700);
  assert.equal(parseLevel(' 1000 '), 1000);
  assert.equal(parseLevel('500L'), 500);
  for (const bad of ['450', '50', '1100', 'abc', '']) assert.equal(parseLevel(bad), null, bad);
  const { env, req, login } = setup();
  await login('hod');
  const ok = await req(`${S}/courses`, { method: 'POST', as: 'hod', form: { code: 'CSC 701', title: 'Research methods', units: '3', level: '700', category: 'C' } });
  assert.doesNotMatch(msg(ok), /Error/);
  assert.equal((await env.DB.prepare("SELECT level FROM courses WHERE code = 'CSC 701'").first()).level, 700);
  assert.match(msg(await req(`${S}/courses`, { method: 'POST', as: 'hod', form: { code: 'CSC 702', title: 'X', level: '750' } })), /hundreds/);
  const tt = await req(`${S}/courses`, { as: 'hod' });
  assert.match(tt.text, /list="level-hints"/);
  assert.match(tt.text, /<datalist id="level-hints">.*value="1000"/s);
});

test('colour themes: at least five, chosen once and kept', async () => {
  const { req } = setup();
  const page = await req('/theme');
  assert.ok((page.text.match(/name="palette" value="/g) || []).length >= 5);
  const r = await req('/theme', { method: 'POST', form: { palette: 'forest', next: '/demo' } });
  assert.equal(r.location, '/demo');
  assert.match(r.cookie, /^palette=forest; Path=\//);
  assert.match((await req('/demo', { cookie: 'palette=forest' })).text, /<html lang="en" data-palette="forest">/);
  assert.match((await req('/demo')).text, /<html lang="en">/);
  assert.match((await req('/demo', { cookie: 'palette=nope' })).text, /<html lang="en">/);
  assert.match((await req('/theme', { method: 'POST', form: { palette: 'ocean', next: '//evil.example' } })).location, /^\/me$/);
});

test('backgrounds: 3 dark and 7 light, chosen separately from the accent colour', async () => {
  const { req } = setup();
  const page = await req('/theme');
  const dark = page.text.split('<h3>Dark</h3>')[1].split('<h3>Light</h3>')[0];
  const light = page.text.split('<h3>Light</h3>')[1].split('<h2>')[0];
  assert.equal((dark.match(/name="bg" value="/g) || []).length, 3);
  assert.equal((light.match(/name="bg" value="/g) || []).length, 7);
  const r = await req('/theme', { method: 'POST', form: { bg: 'midnight', next: '/demo' } });
  assert.match(r.cookie, /^bg=midnight; Path=\//);
  assert.match((await req('/demo', { cookie: 'bg=midnight; palette=forest' })).text, /<html lang="en" data-palette="forest" data-bg="midnight" data-mode="dark">/);
  assert.match((await req('/demo', { cookie: 'bg=paper' })).text, /<html lang="en" data-bg="paper" data-mode="light">/);
  // A light background keeps the light accent even when the phone is in dark mode.
  assert.match(page.text, /html\[data-palette=forest\]\[data-mode=light\]\{--accent:#047857/);
});
