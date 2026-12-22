// One public address. MAIN_HOST (wrangler.toml) is the site's own domain. www and http always go to it. The free
// workers.dev address goes to it once someone has signed in with Google there: until Google knows the new address,
// sending people away from the old one would leave nobody able to sign in.

const KEY = 'main_host_ready';
const STAY = /^\/(api\/|auth\/|health$|sw\.js$|app\.js$|checkin\/offline$)/;   // needed by phones that still hold saved check-ins

export async function moveTo(request, env) {
  const main = env.MAIN_HOST;
  if (!main || !['GET', 'HEAD'].includes(request.method)) return null;
  const url = new URL(request.url);
  const here = url.hostname;
  if (here === main ? url.protocol === 'https:' : here !== `www.${main}`) {
    if (!here.endsWith('.workers.dev') || STAY.test(url.pathname)) return null;
    if ((await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(KEY).first())?.value !== main) return null;
  }
  return new Response(null, { status: 301, headers: { location: `https://${main}${url.pathname}${url.search}`, 'cache-control': 'public, max-age=3600' } });
}

// Called after a successful Google sign-in.
export async function signedInHere(request, env) {
  const main = env.MAIN_HOST;
  if (main && new URL(request.url).hostname === main) await env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value WHERE value <> excluded.value').bind(KEY, main).run();
}
