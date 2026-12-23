# Handoff: continuing in a new Claude Code session

Paste this into a new Claude Code session, with the `Alpha2base/erionka` repository attached:

> Read `docs/HANDOFF.md`, `docs/PLAN.md` and `README.md` in Alpha2base/erionka, run `npm test`, then carry on with "Next jobs" below, one at a time, with tests first. Commit to `main` only when `npm test` passes.

## Where things stand

- **Repo:** https://github.com/Alpha2base/erionka (AGPL-3.0). One Cloudflare Worker plus D1. Every push to `main` runs the tests, then deploys through GitHub Actions.
- **Deploy is waiting on the owner.** The repository needs two secrets, `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Until they are added, the deploy job skips with a warning. The first deploy creates the D1 database and fills in its id. See `docs/SETUP.md`.
- **Google sign-in has never been tried live.** It needs `GOOGLE_CLIENT_ID` (a variable) and `GOOGLE_CLIENT_SECRET` (a secret), both set in the Cloudflare dashboard. The redirect URI is `https://<worker address>/auth/callback`.
- **Tests:** `npm test` runs on Node 22 after `npm ci --omit=dev`. The tests run the Worker against node:sqlite through a D1 shim (`test/d1-shim.mjs`), which counts queries. `test/authenticator.mjs` is a made-up phone that signs like a passkey.

## Code map

| File | What it holds |
| --- | --- |
| `src/index.js` | Router, security headers (CSP `script-src 'self'`), same-origin check on POSTs |
| `src/auth.js` | Signed session cookie, Google OAuth, `signValue`/`readValue`, device cookie helpers, `personFromDevice` |
| `src/qr.js` | Rotating QR: tokens, projector page, status JSON, phone approval, student scan → sign in → register → check in |
| `src/passkey.js`, `public/checkin.js` | Passkeys: securing a phone (`/me/passkey`), signed check-ins (`challengeFor`, the same text on both sides), phone changes (`/a/<slug>/phones`). See docs/PASSKEYS.md |
| `src/home.js` | Landing, `/me`, open account, join by code, typed-code check-in and offline queue API |
| `src/account.js` | Account pages: overview, semester dates (HOD, admin, exam officer, course coordinator), courses with teaching teams, course page, one-save timetable (clash checks), people; `openCheckin` hands over to `openQr` |
| `src/dashboard.js` | Account home: greeting, semester progress and role-based tiles with live counts |
| `src/attendance.js` | Take attendance by QR, typed code or by hand; the register for each class, with marking and unmarking by hand |
| `src/theme.js`, `src/palettes.js` | Colour themes: seven palettes, chosen at /theme and kept in a `palette` cookie; the Worker sets `data-palette` on `<html>` |
| `src/export.js` | Excel (.xlsx, via a small zip writer), PDF (Helvetica, A4 landscape tables) and CSV from one `{ title, subtitle, sheets }` shape; `exportBar` adds the buttons, `?format=` picks the file |
| `src/guide.js`, `public/guide.css`, `public/guide.js` | The handbook at /guide: 28 chapters (`HANDBOOK`) with a 3D chapter carousel, sticky contents with scroll-spy and search, role learning paths (`GUIDE` quick starts), 3D CSS figures, links into the platform and “Try it in the demo” buttons; first tile on every dashboard; the same handbook as a PDF manual (`/guide?all=1&format=pdf`) |
| `src/calendar.js` | Calendar: month, week, day, and (in `src/calview.js`) timetable grid, agenda, rooms and semester views: weekly classes expanded over the lecture period, one-off classes, semester dates and events |
| `src/teaching.js` | Course materials (links, Drive files, embeds from an allowlist that matches the CSP `frame-src`), assessments (quiz, CA, assignment, exam), question builder, timed answering, automatic marking, mark sheet with paste |
| `src/reports.js` | Analytics with tabs (overview, students, attendance, assessments), filters kept across tabs, CSV export; student "My progress" (own dashboard from `studentData` in insights.js: their figures and released marks only; `?tab=marks` lists marks and feedback), staff analytics, student attendance page, staff directory (contact details for staff only), phone number |
| `src/demo.js` | Sample department. `DEMO_MODE`: `owner` (live: only `OWNER_EMAILS`, checked by `demoAllowed` in auth.js), `1` (everyone: tests, local copies), anything else off; `/auth/demo` accepts `next`, and `as=newstudent` creates a fresh person |
| `src/tz.js` | Country → time zone (`COUNTRIES`), and converting between UTC (stored) and the account's local time (`localNow`, `toLocalInput`, `fromLocalInput`, `tzShort`). Every time shown or typed in an account uses `tzOf(account)` |
| `src/notify.js` | In-app notifications (`notify`, `notifyMany`, the inbox at `/a/<slug>/notifications`), and free WhatsApp (wa.me) or email links that follow each person's choice (`reachLinks`) |
| `src/settings.js` | Account settings (country, time zone, privacy notice) at `/a/<slug>/settings`; public notices at `/privacy` (owner edits it on `/owner`) and `/privacy/<slug>`; profile and notification choice (`/me/settings`); "New in class" review of students who joined a course by scanning (`/a/<slug>/joiners`) |
| `public/` | Static assets served before the Worker: `live.js` (canvas QR and animation), `live.css`, `vendor/qrcode.js` (MIT, qrcode-generator 1.4.4) |
| `src/transcript.js` | CGPA and transcripts across semesters (`/a/<slug>/transcript`). A course counts once its exam is released; GPA = points ÷ units graded, CGPA over all semesters, class of degree (`CLASSES`), carry-overs = an F not passed later. Staff with manage, oversight or a level see the CGPA list. `cgpaOf` feeds My progress |
| `src/sheets.js` | Reading uploads without libraries: CSV (separator guessed) and .xlsx (unzipped with `DecompressionStream`), `rowsFromForm` (file or pasted text, 5 MB, 2000 rows), `mapColumns` (finds the headings row, accepts aliases) |
| `src/site.js`, `src/privacy-draft.js` | Owner sign-in page (`/owner/login`), site details the owner edits (one JSON row, `site_details`, in settings), and the suggested platform privacy policy. Update the policy text when the code starts keeping something new |
| `src/import.js` | Bulk import of students and courses (`/a/<slug>/import`, HOD/admin): templates, "Check only" (saves nothing, lists problem lines), then Import. Marks import is on each assessment's mark sheet (file or paste) |
| `src/insights.js`, `public/insights.js` | The Reports dashboard. The Worker sends one set of figures (`?data=1`); the browser filters, draws (Apache ECharts) and writes the files |
| `public/files.js` | Excel, CSV and PDF writers, shared by the Worker and the browser |
| `public/vendor/charts/` | Chart library, built by `npm run build:charts` (`tools/`). The 3D part loads only when a 3D chart is opened |
| `src/spot.js` | Random spot checks at `/a/<slug>/meetings/<id>/spot`; `spotBlock` stops a student marked "not here" checking in again |
| `src/address.js` | One public address: `MAIN_HOST`, www and http to it, and workers.dev once Google sign-in has worked there |
| `src/backup.js`, `public/backup.js` | Owner's Backup page: the whole site as one zip, and restoring it. The browser zips and moves the rows in pieces of up to 1,000. The sign-in key, one-time check-in numbers and QR secrets are left out. A new table must be added to `TABLES` (a test checks) |
| `src/usage.js`, `src/ownerusage.js` | Free-plan cap (`FREE_PLAN = "1"`): counts rows and requests per UTC day, rests pages in steps, asks departments for backups when storage is 70% full, clears old registers hourly (cron). Owner's Usage tab and notices, also emailed from `notices@<MAIN_HOST>` to `OWNER_EMAILS` addresses verified in Cloudflare (Email Routing › Destination addresses; `EMAIL` binding) |
| `src/deptbackup.js` | A department's own backup for its heads and administrators, and the request to clear old registers. A new table with `account_id` belongs in `DEPT_TABLES` too |
| `tools/load-seed.mjs`, `tools/load-test.mjs` | Load test on a local database of made-up students: queries, rows read and time for each page. See `docs/CAPACITY.md` |
| `migrations/` | `0013_free_plan.sql` (usage_days, owner_notices, accounts.exported_at/clear_before), `0012_indexes.sql` (indexes only), `0011_spot_checks.sql`, `0010_fixed_qr.sql` (meetings.qr_static), `0009_passkeys.sql` (passkeys, phone_requests, checkin_nonces, checkins.passkey_id, accounts.passkey_mode, meetings.code_ok, courses.code_until/code_small), `0008_registration_records.sql` (semesters.reg_opens/reg_closes/min_units/max_units, course_programmes: C/E/O per programme), `0007_settings_moderation.sql` (accounts.country/timezone/privacy_notice, assessments.moderation*, people.notify_via/whatsapp, registrations.review/joined_at, notifications table), `0001_init.sql`, `0002_qr_devices.sql` (meetings.mode/secret, checkins.device, devices table), `0005_attendance_categories.sql` (checkins.method and marked_by, courses.category C/E/O), `0004_course_coordinator.sql` (roles table rebuilt to allow `course_coordinator`), `0003_teaching.sql` (course_staff, slot lecturer/date/seats, materials, assessments, questions, submissions, people.phone) | `0006_join_roles.sql` rebuilds join_requests so people can ask to join as student, lecturer, HOD or administrator (with approved_by). Lecturers approve students, HOD or admin approve lecturers, only an admin approves a new HOD or admin. Levels are typed (100 to 1000, in hundreds; `parseLevel` in util.js).

## How QR check-in works

- **Fixed code:** when the lecturer chooses it (`meetings.qr_static = 1`), the only accepted window is 0, valid until check-in closes. Window 0 is refused for changing codes.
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
  - fingerprint ridges: very pale behind the code (alpha .12), light outside the clear band (`#d8dbfa`–`#f5dcef`). Darker ridges broke decoding in tests.
  - no highlight over the code
  - `roundRect(..., true)` keeps the current path; without it the clip around the code inverts

## Page rules

- Public pages pass `description` to `page()` for search results and link previews; `public/og.jpg` is the preview picture and `index.js` adds the site's address.
- Course pages use `?tab=attendance|assessments|materials|students`, and each tab runs only its own queries. Forms return to the tab they came from.
- Text colours meet WCAG AA contrast in light and dark. For coloured text use `color-mix(in srgb, <colour> 60%, var(--ink))`.

## Known gaps (good next jobs, in order)

1. **Passkeys on real phones.** Tested only with Chromium's virtual authenticator. Try a low-end Android in Chrome, an iPhone in Safari and an Android with no screen lock, each online and in aeroplane mode, before any department moves to `required`.
2. **Final domain.** Done: erionka.com. No student had secured a phone before the move. Changing it again would mean securing every phone again.
3. **Spot checks.** Done (`src/spot.js`). Next: a report of students and classes with unusual offline or hand-marked patterns.
4. **Real-device test.** Scan with an iPhone camera and an Android Google Lens, on a real projector, at the back of a 300-seat hall. Make the QR larger if needed. The code is version 4–5, about 37 modules.
5. **Results approval.** Done: results are released only after moderation. Exams are moderated by the HOD (an administrator if there is no HOD); quizzes, CA and assignments by another member of the course's teaching team. Changing marks after approval needs moderation again. An exam-board sign-off for a whole semester's results is a possible next step.
6. **File uploads.** Materials and assignment hand-ins are links (Google Drive). Real uploads need an R2 bucket.
7. **Embedded Google Forms and Jotforms** do not send marks back; lecturers enter or paste them on the mark sheet.

## Rules (keep them)

- Every query filters on `account_id`, and every request stays under 50 D1 queries. There are tests for both.
- Never hard-code the site's address.
- No real student data goes in the repository.
- No inline scripts, because the CSP forbids them.
- Never put `OWNER_EMAILS` or Google values in `[vars]` in `wrangler.toml`: `keep_vars` keeps the dashboard values, and a value in `[vars]` would overwrite them on every deploy.

## Registration rules and programmes

- A semester has an optional registration window and fewest/most units (default 15–24). Students register or drop only inside the window and never above the most units; below the fewest they see a warning. After the window closes, a level adviser (for that level), the course coordinator, the HOD or an administrator registers students late from the course page.
- A course's C/E/O type can differ per programme (`course_programmes`; `categoryFor` in data.js). A student's programme (people page or import) decides which type applies to them, and C cannot be dropped.
- Bulk inserts use literal multi-row statements and `json_each(?)` lists, never more than 100 bound values per statement.
