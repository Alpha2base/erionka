// Settings: country and time zone, privacy notices, profile and notification choice, exam moderation by the HOD.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { makeD1 } from './d1-shim.mjs';
import { fromLocalInput, toLocalInput, localNow, tzForCountry } from '../src/tz.js';
import { waNumber, reachLinks } from '../src/notify.js';

const ORIGIN = 'https://erionka.example.workers.dev';
const S = '/a/demo-computer-science';

function setup() {
  const env = { DB: makeD1(), DEMO_MODE: '1', OWNER_EMAILS: 'owner@example.com' };
  const jar = {};
  async function req(path, { method = 'GET', as, form } = {}) {
    const h = new Headers();
    if (as) h.set('cookie', `erionka_session=${jar[as]}`);
    if (method === 'POST') h.set('origin', ORIGIN);
    let body;
    if (form) { body = new URLSearchParams(); for (const [k, v] of Object.entries(form)) for (const x of [].concat(v)) body.append(k, x); }
    const res = await worker.fetch(new Request(ORIGIN + path, { method, headers: h, body, redirect: 'manual' }), env);
    return { status: res.status, text: await res.text(), location: res.headers.get('location') };
  }
  async function login(...who) {
    for (const w of who) {
      const res = await worker.fetch(new Request(ORIGIN + '/auth/demo', { method: 'POST', headers: { origin: ORIGIN }, body: new URLSearchParams({ as: w }), redirect: 'manual' }), env);
      jar[w] = /erionka_session=([^;]+)/.exec(res.headers.get('set-cookie'))[1];
    }
  }
  return { env, req, login };
}
const msg = (r) => decodeURIComponent(new URL(r.location, ORIGIN).searchParams.get('msg') || '');

test('time zones: local times convert both ways, including daylight saving', () => {
  assert.equal(fromLocalInput('2027-01-10T10:00', 'Africa/Lagos'), '2027-01-10T09:00:00.000Z');
  assert.equal(fromLocalInput('2027-07-10T10:00', 'Europe/London'), '2027-07-10T09:00:00.000Z');
  assert.equal(fromLocalInput('2027-01-10T10:00', 'Europe/London'), '2027-01-10T10:00:00.000Z');
  assert.equal(toLocalInput('2027-01-10T23:30:00.000Z', 'Africa/Nairobi'), '2027-01-11T02:30');
  assert.deepEqual(localNow('Africa/Lagos', new Date('2027-01-10T23:30:00Z')), { date: '2027-01-11', weekday: 1, min: 30, hour: 0 });
  assert.equal(tzForCountry('GH'), 'Africa/Accra');
  assert.equal(fromLocalInput('nonsense', 'Africa/Lagos'), null);
});

test('settings: HOD sets the country, and assessment times are typed in that zone', async () => {
  const { env, req, login } = setup();
  await login('hod', 'lecturer');
  assert.equal((await req(`${S}/settings`, { as: 'lecturer' })).status, 403);
  assert.match((await req(`${S}/settings`, { as: 'hod' })).text, /Country and time/);
  // Default: Nigeria, West Africa Time.
  await req(`${S}/assessments/9503`, { method: 'POST', as: 'lecturer', form: { action: 'settings', title: 'A', kind: 'assignment', mode: 'upload', max_score: '30', weight: '10', due_at: '2027-01-10T10:00' } });
  assert.equal((await env.DB.prepare('SELECT due_at FROM assessments WHERE id = 9503').first()).due_at, '2027-01-10T09:00:00.000Z');
  assert.match(msg(await req(`${S}/settings`, { method: 'POST', as: 'hod', form: { action: 'general', country: 'KE', timezone: 'auto' } })), /Kenya/);
  assert.equal((await env.DB.prepare("SELECT timezone FROM accounts WHERE slug = 'demo-computer-science'").first()).timezone, 'Africa/Nairobi');
  await req(`${S}/assessments/9503`, { method: 'POST', as: 'lecturer', form: { action: 'settings', title: 'A', kind: 'assignment', mode: 'upload', max_score: '30', weight: '10', due_at: '2027-01-10T10:00' } });
  assert.equal((await env.DB.prepare('SELECT due_at FROM assessments WHERE id = 9503').first()).due_at, '2027-01-10T07:00:00.000Z');
  assert.match((await req(`${S}/assessments/9503`, { as: 'lecturer' })).text, /value="2027-01-10T10:00"/);
  assert.match(msg(await req(`${S}/settings`, { method: 'POST', as: 'hod', form: { action: 'general', country: 'KE', timezone: 'Mars/Base' } })), /Error/);
});

test('privacy notices: the account edits its own, the owner edits the platform one', async () => {
  const { req, login } = setup();
  await login('hod', 'admin');
  await req(`${S}/settings`, { method: 'POST', as: 'admin', form: { action: 'privacy', privacy_notice: 'We keep attendance for 5 years.\n\nContact the <HOD> office.' } });
  const pub = await req('/privacy/demo-computer-science');
  assert.equal(pub.status, 200);
  assert.match(pub.text, /We keep attendance for 5 years\./);
  assert.match(pub.text, /&lt;HOD&gt;/);
  assert.equal((await req('/owner/privacy', { method: 'POST', as: 'hod', form: { privacy_notice: 'x' } })).status, 403);
  assert.equal((await req('/privacy/nope')).status, 404);
});

test('profile: notification choice; WhatsApp needs a number; links cost nothing to send', async () => {
  const { env, req, login } = setup();
  await login('hod');
  assert.match(msg(await req('/me/settings', { method: 'POST', as: 'hod', form: { notify_via: 'whatsapp', phone: '', whatsapp: '' } })), /WhatsApp number/);
  assert.match(msg(await req('/me/settings', { method: 'POST', as: 'hod', form: { notify_via: 'whatsapp', phone: '', whatsapp: '0803 123 4567' } })), /Profile saved/);
  const p = await env.DB.prepare("SELECT notify_via, whatsapp FROM people WHERE id = 'demo-hod'").first();
  assert.deepEqual({ ...p }, { notify_via: 'whatsapp', whatsapp: '0803 123 4567' });
  assert.equal(waNumber('0803 123 4567', 'NG'), '2348031234567');
  assert.equal(waNumber('+44 7700 900123'), '447700900123');
  assert.match(reachLinks({ ...p, name: 'x' }, 'hi')[0].href, /^https:\/\/wa\.me\/2348031234567\?text=hi$/);
  assert.deepEqual(reachLinks({ notify_via: 'app', email: 'a@b.c' }, 'hi'), []);
  assert.match((await req('/me', { as: 'hod' })).text, /Profile and notifications/);
});

test('exams are moderated by the HOD; changed marks need moderating again', async () => {
  const { env, req, login } = setup();
  await login('hod', 'lecturer');
  await req('/me/settings', { method: 'POST', as: 'hod', form: { notify_via: 'whatsapp', whatsapp: '+234 803 123 4567' } });
  const A = `${S}/assessments/9504`;
  assert.match(msg(await req(A, { method: 'POST', as: 'lecturer', form: { action: 'mod_request' } })), /Ada Okoro/);
  // The lecturer sees a one-tap WhatsApp link, because the HOD chose WhatsApp.
  assert.match((await req(A, { as: 'lecturer' })).text, /wa\.me\/2348031234567/);
  // The HOD is told, and has it on the dashboard.
  assert.match((await env.DB.prepare("SELECT body FROM notifications WHERE person_id = 'demo-hod' AND kind = 'moderation' ORDER BY id DESC").first()).body, /moderate CSC 301 Examination/);
  assert.match((await req(S, { as: 'hod' })).text, /To moderate<\/span><b class="tv">2</);
  assert.match(msg(await req(A, { method: 'POST', as: 'hod', form: { action: 'mod_changes' } })), /say what needs changing/);
  await req(A, { method: 'POST', as: 'hod', form: { action: 'mod_changes', note: 'Question 3 is ambiguous.' } });
  assert.match((await env.DB.prepare("SELECT body FROM notifications WHERE person_id = 'demo-lecturer' AND kind = 'moderation' ORDER BY id DESC").first()).body, /Question 3 is ambiguous/);
  await req(A, { method: 'POST', as: 'lecturer', form: { action: 'mod_request' } });
  await req(A, { method: 'POST', as: 'hod', form: { action: 'mod_approve' } });
  assert.equal((await env.DB.prepare('SELECT moderation FROM assessments WHERE id = 9504').first()).moderation, 'approved');
  // Marks changed after approval: moderation is needed again.
  await req(`${A}/marks`, { method: 'POST', as: 'lecturer', form: { paste: 'CSC/2024/002, 55' } });
  assert.equal((await env.DB.prepare('SELECT moderation FROM assessments WHERE id = 9504').first()).moderation, 'none');
  // Notifications inbox.
  const inbox = await req(`${S}/notifications`, { as: 'lecturer' });
  assert.match(inbox.text, /approved CSC 301 Examination/);
  await req(`${S}/notifications`, { method: 'POST', as: 'lecturer', form: { action: 'read_all' } });
  assert.equal((await env.DB.prepare("SELECT COUNT(*) AS n FROM notifications WHERE person_id = 'demo-lecturer' AND read_at IS NULL").first()).n, 0);
});
