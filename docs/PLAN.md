# Build plan

Each session builds one small module with its tests first. Read this file and [HANDOFF.md](HANDOFF.md) at the start of a session.

| # | Module | State |
| --- | --- | --- |
| 1 | Foundation: accounts, roles, Google sign-in, join codes, owner console | Pilot done |
| 2 | Calendar: semester dates, events with audiences, closures | Pilot done (Google Calendar feed still to do) |
| 3 | Courses and attendance: courses, registration, timetable clash checks, check-in, offline check-in, rotating QR check-in with phone binding | Pilot done |
| 4 | CA: grading schemes set by the HOD, assignments with Drive submission, quizzes, mark entry | Next |
| 5 | Exams and results: exam timetable, online exams, approval chain, GPA and CGPA | |
| 6 | Rota and notifications: duty rotas and swaps, push, email digests | |
| 7 | Analytics: role dashboards, early warning, exports to Sheets and PDF | |
| 8 | Subscriptions: sign-up, Paystack, renewals, read-only lapse | |

## Rules

- Every academic record carries `account_id`; every query filters on it. Tests check one account cannot reach another.
- Every page stays within 50 database queries (the free plan's limit per request); a test checks the demo pages.
- A page reads only its own student's or department's rows. After changing a query, run the load test (`docs/CAPACITY.md`) at two sizes: the figures should match.
- Never hard-code the site's own address.
- Student data never goes into this public repository.
