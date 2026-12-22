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

The first run creates the `erionka` database (Western Europe, the nearest region to Nigeria), applies the migrations and deploys. The address appears in the log, like `https://erionka.<your-subdomain>.workers.dev`. Once `OWNER_EMAILS` is set, sign in with that account and open `/demo`.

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

## 4. Moving to your own subdomain later

1. Add the domain to Cloudflare.
2. Add a route in `wrangler.toml`, for one address `routes = [{ pattern = "app.example.com", custom_domain = true }]`, or for a subdomain per department a wildcard DNS record `*.example.com` plus `routes = [{ pattern = "*.example.com/*", zone_name = "example.com" }]`.
3. Add `https://<new address>/auth/callback` to the Google client's redirect URIs.

The same database and data serve the new address; people sign in once more.

## 5. Backups

- Code: this repository.
- Data: D1 keeps its own restore history (Time Travel). Before real data arrives, add a nightly export (`wrangler d1 export`) to a **private** place. Never commit data to this public repository.
