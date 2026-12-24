# Setup

Everything here is free: a Cloudflare account on the free plan, a Google Cloud project, and this GitHub repository.

## 1. Cloudflare (deploys)

1. Sign up at dash.cloudflare.com (free plan).
2. Copy your **Account ID**: Workers & Pages → the right-hand panel ("Account ID").
3. Create an **API token**: My Profile → API Tokens → Create Token → "Edit Cloudflare Workers" template, then add the permission **Account → D1 → Edit**. Limit it to your account.
4. In this GitHub repository: Settings → Secrets and variables → Actions → New repository secret:
   - `CLOUDFLARE_API_TOKEN` = the token
   - `CLOUDFLARE_ACCOUNT_ID` = the account ID
5. Run the workflow: Actions → "Test and deploy" → Run workflow (or push to `main`).

The first run creates the `erionka` database (Western Europe, the nearest region to Nigeria), applies the migrations and deploys. The address appears in the log, like `https://erionka.<your-subdomain>.workers.dev`. On a new copy with no domain yet, set `workers_dev = true` in `wrangler.toml` first. Once `OWNER_EMAILS` is set, sign in with that account and open `/demo`.

Until the two secrets exist, pushes still run the tests; the deploy step is skipped with a warning.

## 2. Make yourself the platform owner

Cloudflare dashboard → Workers & Pages → erionka → Settings → Variables and secrets → set `OWNER_EMAILS` to your Google email address (comma-separated for more than one). Deploys keep it.

Once Google sign-in (step 3) works, sign in at `/owner/login`. The owner console at `/owner` shows every account and who has access, and lets you edit the site details and the privacy policy. Save the site details first: they fill the gaps in the suggested policy, which stays private until you publish it.

## 3. Google sign-in

1. console.cloud.google.com → create a project (for example "Erionka").
2. Google Auth Platform → Branding: app name, support email, and the privacy policy address (`https://<your address>/privacy`). Audience: External.
3. Clients → Create client → Web application. Authorized redirect URI: `https://erionka.<your-subdomain>.workers.dev/auth/callback`. Add a second one later for a custom domain.
4. In Cloudflare (erionka → Settings → Variables and secrets):
   - `GOOGLE_CLIENT_ID` as a variable
   - `GOOGLE_CLIENT_SECRET` as a **secret**

The app asks Google only for `openid email profile`. Until the app is published in Google's console, only test users you list there can sign in; that is fine for the pilot.

## 4. Your own address

The live site is erionka.com. For another copy:

1. Add the domain to the same Cloudflare account as the Worker.
2. Workers › erionka › Settings › Domains & Routes: add the domain and `www` as custom domains.
3. Add `https://<your domain>/auth/callback` to the Google client's redirect URIs, and the domain to Branding › Authorized domains.
4. Set `MAIN_HOST` in `wrangler.toml`. www goes to it at once. The workers.dev address goes to it after the first successful Google sign-in on the new address, so a missed step 3 cannot lock you out. Then set `workers_dev = false`, so that nothing goes round your domain's firewall.

The same database and data serve the new address. People sign in once more, and any phone already secured must be secured again.

## 5. Backups

- Code: this repository.
- Data: D1 keeps its own restore history (Time Travel). Before real data arrives, add a nightly export (`wrangler d1 export`) to a **private** place. Never commit data to this public repository.

## Sign-in key

Every session is signed with `SESSION_SECRET`. Set it as a Worker secret (`npx wrangler secret put SESSION_SECRET`, at least 32 random characters), so that nobody who can read the database can sign in as someone else. Without it, a key is made and kept in the database. Changing it signs everybody out once.
