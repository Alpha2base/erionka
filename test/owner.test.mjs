// Owner sign-in, site details and the platform privacy policy (draft, gaps, publish).
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { makeD1 } from './d1-shim.mjs';
import { signSession, upsertPerson } from '../src/auth.js';

const ORIGIN = 'https://erionka.example.workers.dev';

async function setup(extra = {}) {
  const env = { DB: makeD1(), DEMO_MODE: '1', OWNER_EMAILS: 'owner@example.com', GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret', ...extra };
  const jar = {};
  for (const w of ['owner', 'x']) jar[w] = await signSession(env, await upsertPerson(env, { email: `${w}@example.com`, name: w }));
  async function req(path, { as, form } = {}) {
    const h = new Headers(form ? { origin: ORIGIN } : {});
    if (as) h.set('cookie', `erionka_session=${jar[as]}`);
    const res = await worker.fetch(new Request(ORIGIN + path, { method: form ? 'POST' : 'GET', headers: h, body: form && new URLSearchParams(form), redirect: 'manual' }), env);
    return { status: res.status, text: await res.text(), location: res.headers.get('location') };
  }
  return { env, req };
}
const SITE = { operator: 'Sample <Org>', email: 'hello@example.com', address: '1 Sample Street', headline: 'Hello & welcome', intro: '', announcement: 'Closed on Friday' };

test('owner sign-in: strangers are sent to it, others are told, the owner goes through', async () => {
  const { req } = await setup();
  assert.equal((await req('/owner')).location, '/owner/login');
  assert.match((await req('/owner/login')).text, /\/auth\/google\?next=%2Fowner/);
  const other = await req('/owner/login', { as: 'x' });
  assert.match(other.text, /not an owner/);
  assert.doesNotMatch(other.text, /owner@example\.com/);
  assert.equal((await req('/owner', { as: 'x' })).status, 403);
  assert.equal((await req('/owner/login', { as: 'owner' })).location, '/owner');
  const bare = await setup({ OWNER_EMAILS: '', GOOGLE_CLIENT_ID: '' });
  assert.match((await bare.req('/owner/login')).text, /not ready on this copy/);
});

test('site details: only the owner saves them; they show, escaped, on the landing page', async () => {
  const { req } = await setup();
  assert.equal((await req('/owner/site', { form: SITE })).status, 403);
  assert.equal((await req('/owner/site', { as: 'x', form: SITE })).status, 403);
  assert.match((await req('/owner/site', { as: 'owner', form: { ...SITE, email: 'nope' } })).text, /Nothing was saved/);
  assert.match((await req('/')).text, /in one place\./);
  assert.equal((await req('/owner/site', { as: 'owner', form: SITE })).status, 303);
  const home = (await req('/')).text;
  assert.match(home, /Hello &amp; welcome/);
  assert.match(home, /Run by Sample &lt;Org&gt;/);
  assert.match(home, /Closed on Friday/);
  const console_ = (await req('/owner', { as: 'owner' })).text;
  assert.match(console_, /Who has access/);
  assert.doesNotMatch(console_, /session_secret/);
});

test('the repository link is not shown on the landing page or the handbook', async () => {
  const { req } = await setup();
  for (const p of ['/', '/guide', '/guide?all=1']) assert.doesNotMatch((await req(p)).text, /github\.com/i);
});

test('privacy policy: suggested, saved as a draft, refused with gaps, then published', async () => {
  const { req } = await setup();
  const editor = async () => /<textarea name="privacy_notice"[^>]*>([\s\S]*?)<\/textarea>/.exec((await req('/owner', { as: 'owner' })).text)[1];
  assert.match(await editor(), /\[OPERATOR NAME\]/);
  assert.doesNotMatch((await req('/privacy')).text, /\[OPERATOR NAME\]/, 'the suggestion is not public');
  const refused = await req('/owner/privacy', { as: 'owner', form: { action: 'publish', privacy_notice: 'My words. [CONTACT EMAIL]' } });
  assert.match(refused.text, /not published/);
  assert.match(refused.text, /My words\./, 'typed text is kept');
  await req('/owner/site', { as: 'owner', form: SITE });
  const filled = await editor();
  assert.doesNotMatch(filled, /\[(OPERATOR|CONTACT|POSTAL)/);
  assert.match(filled, /hello@example\.com/);
  await req('/owner/privacy', { as: 'owner', form: { action: 'draft', privacy_notice: 'Draft words' } });
  assert.equal(await editor(), 'Draft words');
  assert.doesNotMatch((await req('/privacy')).text, /Draft words/);
  await req('/owner/privacy', { as: 'owner', form: { action: 'publish', privacy_notice: '## Who <we> are\nFinal words' } });
  const pub = (await req('/privacy')).text;
  assert.match(pub, /<h2>Who &lt;we&gt; are<\/h2><p>Final words<\/p>/);
  assert.doesNotMatch(pub, /Pilot notice/);
  assert.match(await editor(), /Final words/);
});
