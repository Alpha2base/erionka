# Erionka

An open-source academic platform for universities, faculties and departments. Any university, faculty or department can open its own account and keep its own records: semester dates, calendars, courses, timetables with clash checks, and class check-in that works on weak networks.

Licence: [AGPL-3.0](LICENSE). Anyone may run, study, change and share it; anyone who offers a changed copy as a service must publish their changes.

## Pilot status

This is the pilot (build-order modules 1 to 3):

| Module | In the pilot |
| --- | --- |
| Foundation | Open accounts (university, faculty, department), join codes, roles scoped to one account, Google sign-in, owner console with verification, 50-student cap for unverified accounts |
| Calendar | Semester dates chosen by date, events with audiences (everyone, staff, one level, one course), holidays and closures |
| Courses and attendance | Courses and lecturers, student course registration, weekly timetable with venue, lecturer and level clash checks, rotating circular QR check-in (changes every 10 s, or a fixed code if the lecturer prefers, Gmail sign-up on first scan, remembered phone after, new phone needs the lecturer), typed-code fallback, offline check-in, attendance rates against 75% |

Since the pilot: assessments with moderation before results are released (exams by the HOD, other work by another tutor on the course), a time zone per account set from its country, each account's own privacy notice, a notification inbox with free WhatsApp or email hand-off, and lecturer review of students who joined a course by scanning in class. Course registration windows with fewest and most units per semester, C/E/O types that differ by programme, CGPA and transcripts across semesters (class of degree, carry-overs), and import of students, courses and marks from Excel or CSV.

Next: CA and grading schemes, exams and results, rota, analytics, subscriptions. See [docs/PLAN.md](docs/PLAN.md).

## QR check-in

| Projector (lecturer) | Phone (student) |
| --- | --- |
| ![Projector](docs/img/qr-projector.jpg) | ![Phone](docs/img/qr-phone-success.jpg) |

The lecturer presses **Open check-in** on a course. The projector shows a circular QR code that slowly rotates and changes every 10 seconds, with a countdown ring, a live count of who has arrived and a list of new phones to approve. A student scans it with the phone camera: the first time, they sign in with Google (Gmail) and give their matric number and level; after that the phone is remembered and a scan is all it takes. A different phone is held until the lecturer approves it, and one phone cannot check in two students.

## Try it

With `DEMO_MODE = "owner"` (the default) only the site owner (`OWNER_EMAILS`) can open `/demo`; with `"1"` anyone can, which suits a local copy (`npx wrangler dev --var DEMO_MODE:1`). Open it and sign in as the HOD, the administrator, a lecturer or a student of a made-up Computer Science department. Demo people use the reserved `.invalid` email domain and cannot be real accounts. Set `DEMO_MODE = "0"` to switch it off.

## How it runs

- One Cloudflare Worker (`src/index.js`) serves every account and role; one D1 database holds the records, every row tagged with its account.
- Files (later modules) stay in each account's own Google Drive; the platform stores links only.
- The app installs on a phone from the browser and keeps check-ins on the phone when there is no connection.
- Address: erionka.com (`MAIN_HOST` in `wrangler.toml`). The free `workers.dev` address is switched off (`workers_dev` in `wrangler.toml`), because it would go round the firewall.

## Develop

```bash
npm test          # Node 22+, no install needed: tests run the Worker against an in-memory SQLite database
npx wrangler dev  # local copy at http://localhost:8787 (run the migrations locally first: npm run dev)
```

Every push to `main` runs the tests and deploys through GitHub Actions. Setup: [docs/SETUP.md](docs/SETUP.md).
