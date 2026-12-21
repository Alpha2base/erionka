# Handoff: continuing in a new Claude Code session

Paste this into a new Claude Code session, with the `Alpha2base/erionka` repository attached:

> Read `docs/HANDOFF.md`, `docs/PLAN.md` and `README.md` in Alpha2base/erionka, run `npm test`, then carry on with "Next jobs" below, one at a time, with tests first. Commit to `main` only when `npm test` passes.

## Where things stand

- **Repo:** https://github.com/Alpha2base/erionka (AGPL-3.0). One Cloudflare Worker plus D1. Every push to `main` runs the tests, then deploys through GitHub Actions.
- **Deploy is waiting on the owner.** The repository needs two secrets, `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Until they are added, the deploy job skips with a warning. The first deploy creates the D1 database and fills in its id. See `docs/SETUP.md`.
- **Google sign-in has never been tried live.** It needs `GOOGLE_CLIENT_ID` (a variable) and `GOOGLE_CLIENT_SECRET` (a secret), both set in the Cloudflare dashboard. The redirect URI is `https://<worker address>/auth/callback`.
- **Tests:** `npm test` runs on Node 22 with no install. 22 tests run the Worker against node:sqlite through a D1 shim (`test/d1-shim.mjs`), which counts queries.

## Code map

| File | What it holds |
| --- | --- |
| `src/index.js` | Router, security headers (CSP `script-src 'self'`), same-origin check on POSTs |
| `src/auth.js` | Signed session cookie, Google OAuth, `signValue`/`readValue`, device cookie helpers, `personFromDevice` |
| `src/qr.js` | Rotating QR: tokens, projector page, status JSON, phone approval, student scan → sign in → register → check in |
| `src/home.js` | Landing, `/me`, open account, join by code, typed-code check-in and offline queue API |
| `src/account.js` | Account pages: overview, semester, calendar, courses, timetable (clash checks), people; `openCheckin` hands over to `openQr` |
| `src/demo.js` | Sample department (DEMO_MODE=1); `/auth/demo` accepts `next`, and `as=newstudent` creates a fresh person |
| `public/` | Static assets served before the Worker: `live.js` (canvas QR and animation), `live.css`, `vendor/qrcode.js` (MIT, qrcode-generator 1.4.4) |
| `migrations/` | `0001_init.sql`, `0002_qr_devices.sql` (meetings.mode/secret, checkins.device, devices table) |

## How QR check-in works

- **Token:** `/q/<meeting>.<window>.<sig>`, where `window = floor(ms / 10000)` and `sig` is the first 16 hex characters of `HMAC-SHA256(meeting.secret, "<meeting>.<window>")`. The server accepts windows from current−2 to current+1. The projector page computes tokens in the browser (WebCrypto, using the server clock offset), so it keeps working on a weak connection.
- **Scan:** it sets `erionka_pending` (signed, 10 minutes, Path=/q), then goes to `/q/done`.
  - Not signed in: Google sign-in with `next=/q/done`.
  - Not yet a student of the account: matric and level form. This is auto-approved, but if the student cap is reached it becomes a join request instead.
  - Then `checkinWithDevice`.
- **Phones:** `erionka_device` is a random cookie kept 400 days; the database stores its SHA-256 hash.
  - The first phone becomes `active`.
  - A different phone becomes `pending` ("See your lecturer"). The lecturer approves it on the projector, which revokes the old phone.
  - A phone that is active for another student, or already used in this meeting by another student, is refused as `shared_phone`.
  - A remembered phone signs the student in **only** on `/q/*`, `/checkin` and `/api/checkin`. It never creates a full session.
- **Scannability:** checked by decoding Playwright screenshots with jsQR. Every frame decodes except during the 0.65 s change animation. If you change the drawing in `live.js`, keep these:
  - dots at radius 0.45 with joins to neighbouring dots
  - a 4-module clear band around the code
  - light decoration (`#dfe2f7`)
  - no highlight over the code

## Known gaps (good next jobs, in order)

1. **Typed-code fallback skips phone checks.** `/checkin` with the 6-character code does not apply the phone rules. Either apply `checkinWithDevice` there too, or let lecturers hide the code.
2. **Phone management page.** Add a page where staff list and reset a student's phones outside a live class (today, approval only happens on the projector).
3. **Lecturer chooses the duration.** Check-in currently stays open for a fixed 15 minutes.
4. **Real-device test.** Scan with an iPhone camera and an Android Google Lens, on a real projector, at the back of a 300-seat hall. Make the QR larger if needed. The code is version 4–5, about 37 modules.
5. **Module 4 from `docs/PLAN.md`.** CA and grading schemes set by the HOD.
6. **Node 20 deprecation warning in Actions.** Bump `actions/setup-node` to Node 22.

## Rules (keep them)

- Every query filters on `account_id`, and every request stays under 50 D1 queries. There are tests for both.
- Never hard-code the site's address.
- No real student data goes in the repository.
- No inline scripts, because the CSP forbids them.
- Never put `OWNER_EMAILS` or Google values in `[vars]` in `wrangler.toml`: `keep_vars` keeps the dashboard values, and a value in `[vars]` would overwrite them on every deploy.
