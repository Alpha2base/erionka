// Random spot checks, and the move to the site's own address.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { makeD1 } from './d1-shim.mjs';
import { signedInHere } from '../src/address.js';

const ORIGIN = 'https://erionka.example.workers.dev';
const S = '/a/demo-computer-science';

function setup(extra = {}) {
  const env = { DB: makeD1(), DEMO_MODE: '1', ...extra };
  const browser = () => {
    const jar = new Map();
    const req = async (path, form) => {
      const h = new Headers({ origin: ORIGIN });
      if (jar.size) h.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
      env.DB.queries = 0;
      const res = await worker.fetch(new Request(ORIGIN + path, { method: form ? 'POST' : 'GET', headers: h, body: form ? new URLSearchParams(form) : undefined, redirect: 'manual' }), env);
      if (path !== '/auth/demo') assert.ok(env.DB.queries < 50, `${path} used ${env.DB.queries} queries`);
      for (const c of res.headers.getSetCookie()) { const kv = c.split(';')[0], i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)); }
      return { status: res.status, text: await res.text(), location: decodeURIComponent(res.headers.get('location') || '') };
    };
    return { req, as: (who) => req('/auth/demo', { as: who }) };
  };
  const all = async (sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
  return { env, browser, all, one: async (...a) => (await all(...a))[0] };
}

test('spot check: random picks, "not here" removes the check-in and blocks another, and it can be undone', async () => {
  const t = setup();
  const lec = t.browser(), stu = t.browser();
  await lec.as('lecturer'); await stu.as('student');
  const open = await lec.req(`${S}/courses/9203/attendance`, { mode: 'code', minutes: '30' });
  const id = Number(/meetings\/(\d+)/.exec(open.location)[1]), spot = `${S}/meetings/${id}/spot`;
  const m = await t.one('SELECT * FROM meetings WHERE id = ?', id);
  assert.match((await lec.req(spot, { action: 'pick', n: '5' })).location, /nobody is left/);
  // 12 by phone, one marked by hand.
  const ids = Array.from({ length: 13 }, (_, i) => `demo-student-${i + 1}`);
  for (const p of ids) await t.env.DB.prepare("INSERT INTO checkins (meeting_id, person_id, account_id, at, received_at, method) VALUES (?, ?, 'demo-account', ?, ?, ?)").bind(id, p, m.opens_at, m.opens_at, p === 'demo-student-13' ? 'manual' : 'code').run();
  assert.equal((await stu.req(spot)).status, 403);
  assert.equal((await stu.req(spot, { action: 'pick' })).status, 403);
  await lec.req(spot, { action: 'pick', n: '5' });
  const first = (await t.all('SELECT person_id FROM spot_checks')).map((r) => r.person_id);
  assert.equal(first.length, 5);
  await lec.req(spot, { action: 'pick', n: '20' });
  const picked = (await t.all('SELECT person_id FROM spot_checks')).map((r) => r.person_id);
  assert.equal(new Set(picked).size, 12, 'nobody twice');
  assert.ok(!picked.includes('demo-student-13'), 'marked by hand is not picked');
  assert.match((await lec.req(spot)).text, /Call these names/);
  // Not here.
  const who = 'demo-student-1', has = () => t.one('SELECT method FROM checkins WHERE meeting_id = ? AND person_id = ?', id, who);
  assert.match((await lec.req(spot, { action: 'missing', person: who })).location, /check-in removed/);
  assert.equal(await has(), undefined);
  assert.match((await t.one("SELECT body FROM notifications WHERE person_id = ? AND kind = 'spot'", who)).body, /spot check in CSC 301/);
  assert.match((await stu.req('/checkin', { code: m.code })).location, /not in the room/);
  await lec.req(`${S}/meetings/${id}`, { action: 'all' });
  assert.equal(await has(), undefined, 'mark everyone leaves them out');
  assert.match((await lec.req(`${S}/meetings/${id}`)).text, /spot check: not here/);
  assert.match((await lec.req(`${S}/courses/9203?tab=students`)).text, /missed 1 spot check</);
  // A mistake is put right.
  await lec.req(spot, { action: 'here', person: who });
  assert.equal((await has()).method, 'manual');
  await lec.req(spot, { action: 'here', person: 'demo-student-2' });
  assert.equal((await t.one("SELECT method FROM checkins WHERE meeting_id = ? AND person_id = 'demo-student-2'", id)).method, 'code', 'here keeps the original check-in');
  assert.equal((await lec.req(spot, { action: 'missing', person: 'demo-student-13' })).status, 404);
  assert.deepEqual((await t.all("SELECT action FROM audit WHERE action LIKE 'spot.%' ORDER BY id")).map((r) => r.action), ['spot.pick', 'spot.pick', 'spot.missing', 'spot.here', 'spot.here']);
  // Long after class there is nobody to call.
  await t.env.DB.prepare("UPDATE meetings SET closes_at = '2020-01-01T00:00:00Z' WHERE id = ?").bind(id).run();
  assert.match((await lec.req(spot, { action: 'pick', n: '3' })).location, /class is over/);
});

test('address: www and http go to the main one; workers.dev only after a sign-in there', async () => {
  const { env } = setup({ MAIN_HOST: 'erionka.com' });
  const get = async (u, method = 'GET') => { const r = await worker.fetch(new Request(u, { method, redirect: 'manual' }), env); return [r.status, r.headers.get('location')]; };
  assert.deepEqual(await get('https://www.erionka.com/guide?role=student'), [301, 'https://erionka.com/guide?role=student']);
  assert.deepEqual(await get('http://erionka.com/login'), [301, 'https://erionka.com/login']);
  assert.equal((await get('https://erionka.com/'))[0], 200);
  assert.equal((await get('http://localhost:8788/'))[0], 200);
  assert.equal((await get(`${ORIGIN}/`))[0], 200, 'stays until sign-in works on the new address');
  await signedInHere(new Request(`${ORIGIN}/auth/callback`), env);
  assert.equal((await get(`${ORIGIN}/`))[0], 200);
  await signedInHere(new Request('https://erionka.com/auth/callback'), env);
  assert.deepEqual(await get(`${ORIGIN}/a/x?y=1`), [301, 'https://erionka.com/a/x?y=1']);
  for (const p of ['/sw.js', '/app.js', '/checkin/offline', '/health']) assert.equal((await get(ORIGIN + p))[0], 200, p);
  assert.equal((await get('https://erionka.com/'))[0], 200);
});
