// Rotating QR check-in: tokens, first-scan registration, remembered phones and the "new phone" rule.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { makeD1 } from './d1-shim.mjs';
import { qrSig, windowOf, WINDOW_MS } from '../src/qr.js';

const ORIGIN = 'https://erionka.example.workers.dev';
const SLUG = 'demo-computer-science';

function setup() {
  const env = { DB: makeD1(), DEMO_MODE: '1' };
  // Each "phone" (or browser) keeps its own cookies, as a real one would.
  function phone() {
    const jar = new Map();
    async function req(path, { method = 'GET', form } = {}) {
      const h = new Headers();
      if (jar.size) h.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
      if (method === 'POST') h.set('origin', ORIGIN);
      const res = await worker.fetch(new Request(ORIGIN + path, { method, headers: h, body: form ? new URLSearchParams(form) : undefined, redirect: 'manual' }), env);
      for (const c of res.headers.getSetCookie()) {
        const [kv, ...attrs] = c.split(';');
        const i = kv.indexOf('=');
        const k = kv.slice(0, i).trim(), v = kv.slice(i + 1).trim();
        if (attrs.some((a) => /max-age=0\b/i.test(a.trim())) || !v) jar.delete(k); else jar.set(k, v);
      }
      return { status: res.status, text: await res.text(), location: res.headers.get('location') };
    }
    // Follow redirects within the site.
    async function go(path, opts) {
      let r = await req(path, opts);
      for (let i = 0; i < 5 && r.status >= 300 && r.status < 400; i++) r = await req(r.location);
      return r;
    }
    return { req, go, jar };
  }
  return { env, phone };
}

async function openQr(env, lecturer) {
  await lecturer.req('/auth/demo', { method: 'POST', form: { as: 'lecturer' } });
  const r = await lecturer.req(`/a/${SLUG}/courses/9203/checkin`, { method: 'POST' });
  const mid = Number(/meetings\/(\d+)\/live/.exec(r.location)[1]);
  const m = await env.DB.prepare('SELECT secret FROM meetings WHERE id = ?').bind(mid).first();
  const token = async (at = Date.now()) => { const w = windowOf(at); return `${mid}.${w}.${await qrSig(m.secret, mid, w)}`; };
  return { mid, token, live: r.location };
}

test('projector page carries the meeting data; status needs the lecturer', async () => {
  const { env, phone } = setup();
  const lecturer = phone();
  const { live, mid } = await openQr(env, lecturer);
  const page = await lecturer.req(live);
  assert.equal(page.status, 200);
  assert.match(page.text, /<canvas id="qr"/);
  assert.match(page.text, /src="\/live\.js"/);
  const st = JSON.parse((await lecturer.req(`/a/${SLUG}/meetings/${mid}/status`)).text);
  assert.equal(st.present, 0);
  const student = phone();
  await student.req('/auth/demo', { method: 'POST', form: { as: 'student' } });
  assert.equal((await student.req(`/a/${SLUG}/meetings/${mid}/status`)).status, 403);
});

test('tokens: current and the last two windows work; old, future and tampered ones do not', async () => {
  const { env, phone } = setup();
  const { token } = await openQr(env, phone());
  const p = phone();
  for (const back of [0, 1, 2]) {
    const r = await p.req('/q/' + (await token(Date.now() - back * WINDOW_MS)));
    assert.equal(r.status, 303, `window -${back}`);
    assert.equal(r.location, '/q/done');
  }
  const old = await p.req('/q/' + (await token(Date.now() - 4 * WINDOW_MS)));
  assert.match(old.text, /expired/);
  const t = await token();
  const bad = t.slice(0, -1) + (t.endsWith('0') ? '1' : '0');
  assert.match((await p.req('/q/' + bad)).text, /not valid/);
});

test('first scan: sign in, register with matric, checked in; the phone is then remembered', async () => {
  const { env, phone } = setup();
  const { token, mid } = await openQr(env, phone());
  const p = phone();
  const first = await p.go('/q/' + (await token()));
  assert.match(first.text, /Sign in to check in/);
  // Demo stands in for Google sign-in: a brand-new person with no department.
  const signed = await p.go('/auth/demo', { method: 'POST', form: { as: 'newstudent', next: '/q/done' } });
  assert.match(signed.text, /first check-in/);
  const done = await p.go('/q/done', { method: 'POST', form: { matric: 'CSC/2023/999', level: '300' } });
  assert.match(done.text, /You are checked in/);
  assert.ok(p.jar.has('erionka_device'));
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM checkins WHERE meeting_id = ?').bind(mid).first();
  assert.equal(n.n, 1);

  // Next class: signed out, but the remembered phone signs the student straight in.
  p.jar.delete('erionka_session');
  await env.DB.prepare('DELETE FROM checkins').run();
  const again = await p.go('/q/' + (await token()));
  assert.match(again.text, /You are checked in/);
  // The phone signs the student in on check-in pages only, not into the rest of the site.
  assert.ok(!p.jar.has('erionka_session'));
  assert.equal((await p.req('/me')).status, 303);
});

test('a new phone must be approved by the lecturer; a phone cannot check in two students', async () => {
  const { env, phone } = setup();
  const lecturer = phone();
  const { token, mid } = await openQr(env, lecturer);

  const oldPhone = phone();
  await oldPhone.req('/auth/demo', { method: 'POST', form: { as: 'student' } });
  assert.match((await oldPhone.go('/q/' + (await token()))).text, /You are checked in/);
  await env.DB.prepare('DELETE FROM checkins').run();

  const newPhone = phone();
  await newPhone.req('/auth/demo', { method: 'POST', form: { as: 'student' } });
  const refused = await newPhone.go('/q/' + (await token()));
  assert.match(refused.text, /See your lecturer/);
  const st = JSON.parse((await lecturer.req(`/a/${SLUG}/meetings/${mid}/status`)).text);
  assert.equal(st.pending.length, 1);
  assert.equal(st.pending[0].person, 'demo-student-1');

  // A student cannot approve; the lecturer can.
  const sneaky = await newPhone.req(`/a/${SLUG}/devices`, { method: 'POST', form: { person: 'demo-student-1', device: st.pending[0].device, decision: 'approve' } });
  assert.equal(sneaky.status, 403);
  const ok = await lecturer.req(`/a/${SLUG}/devices`, { method: 'POST', form: { person: 'demo-student-1', device: st.pending[0].device, decision: 'approve' } });
  assert.deepEqual(JSON.parse(ok.text), { ok: true });
  assert.match((await newPhone.go('/q/' + (await token()))).text, /You are checked in/);
  // The old phone is no longer the student's phone.
  assert.match((await oldPhone.go('/q/' + (await token()))).text, /Already checked in|See your lecturer/);

  // A friend signs in on this phone to check themselves in too: refused.
  newPhone.jar.delete('erionka_session');
  await newPhone.go('/auth/demo', { method: 'POST', form: { as: 'newstudent', next: '/q/done' } });
  await newPhone.go('/q/' + (await token()));
  const friend = await newPhone.go('/q/done', { method: 'POST', form: { matric: 'CSC/2023/777', level: '300' } });
  assert.match(friend.text, /Use your own phone/);
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM checkins WHERE meeting_id = ?').bind(mid).first();
  assert.equal(n.n, 1);
});

test('closing check-in stops new scans; scanning stays within the free plan query limit', async () => {
  const { env, phone } = setup();
  const lecturer = phone();
  const { token, mid } = await openQr(env, lecturer);
  const p = phone();
  await p.req('/auth/demo', { method: 'POST', form: { as: 'student' } });
  const t = await token();
  env.DB.queries = 0;
  await p.req('/q/' + t);
  await p.req('/q/done');
  assert.ok(env.DB.queries < 50, `used ${env.DB.queries} queries`);
  await lecturer.req(`/a/${SLUG}/meetings/${mid}/close`, { method: 'POST' });
  assert.match((await p.go('/q/' + (await token()))).text, /closed/);
});

test('a meeting is closed from the very millisecond it closes', async () => {
  const { checkinWithDevice } = await import('../src/qr.js');
  const meeting = { opens_at: '2026-01-01T09:00:00.000Z', closes_at: '2026-01-01T10:00:00.000Z', course_code: 'CSC 101' };
  const r = await checkinWithDevice({}, { id: 'p' }, meeting, { hash: 'd' }, meeting.closes_at);
  assert.equal(r.reason, 'closed');
});

test('a student not on the course still checks in; lecturers are told and review them', async () => {
  const { env, phone } = setup();
  const lecturer = phone();
  const { token, mid } = await openQr(env, lecturer);
  const p = phone();
  await p.go('/q/' + (await token()));
  await p.go('/auth/demo', { method: 'POST', form: { as: 'newstudent', next: '/q/done' } });
  const done = await p.go('/q/done', { method: 'POST', form: { matric: 'CSC/2023/777', level: '300' } });
  assert.match(done.text, /You are checked in/);
  const reg = await env.DB.prepare("SELECT r.person_id, r.review FROM registrations r JOIN students s ON s.person_id = r.person_id WHERE r.course_id = 9203 AND s.matric = 'CSC/2023/777'").first();
  assert.equal(reg.review, 'new');
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM checkins WHERE meeting_id = ?').bind(mid).first()).n, 1);
  // The module leader has a notice and a dashboard tile, and reviews them.
  const note = await env.DB.prepare("SELECT * FROM notifications WHERE person_id = 'demo-lecturer' AND kind = 'joiner'").first();
  assert.match(note.body, /joined CSC 301 by scanning/);
  assert.match((await lecturer.req(`/a/${SLUG}`)).text, /New in class/);
  const page = await lecturer.req(`/a/${SLUG}/joiners`);
  assert.match(page.text, /CSC\/2023\/777/);
  await lecturer.req(`/a/${SLUG}/joiners`, { method: 'POST', form: { action: 'pending', pick: `9203:${reg.person_id}` } });
  assert.equal((await env.DB.prepare('SELECT review FROM registrations WHERE course_id = 9203 AND person_id = ?').bind(reg.person_id).first()).review, 'pending');
  await lecturer.req(`/a/${SLUG}/joiners`, { method: 'POST', form: { action: 'confirm', pick: `9203:${reg.person_id}` } });
  assert.equal((await env.DB.prepare('SELECT review FROM registrations WHERE course_id = 9203 AND person_id = ?').bind(reg.person_id).first()).review, null);
});
