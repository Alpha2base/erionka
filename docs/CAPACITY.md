# Capacity

Measured with `tools/load-seed.mjs` and `tools/load-test.mjs`: made-up students in a local copy, never on the live site.

```bash
node --no-warnings tools/load-seed.mjs big.sqlite 50 500      # 50 departments of 500 students
mkdir work && node --no-warnings tools/load-test.mjs big.sqlite work
```

## Rows read per page, with 25,000 students on the site

| Page | Before `0012_indexes.sql` | After |
|---|---|---|
| Student dashboard | 4,157,458 | 2,367 |
| Student progress data | 3,979,655 | 3,483 |
| Lecturer dashboard | 209,356 | 1,355 |
| HOD report data | 8,043,949 | 414,930 |
| Check-in (typed code) | not measured | 8 read, 3 written |

Department pages now cost the same with 1,000 or 25,000 students on the site: they depend on the size of the department only.
The owner console still grows with the site.

## Limits

- Storage: about 36 KB per student per semester. One D1 database holds 10 GB at most (paid plan), about 290,000 student-semesters. The free plan's 500 MB holds about 14,000.
- Free plan, per day: 5 million rows read (about 2,100 student dashboards, or 12 HOD reports) and 100,000 rows written (about 33,000 check-ins). When a limit is reached, the site fails until midnight UTC.
- Restoring a backup also counts as writing: 1,000 students with a full semester are about 180,000 records, more than a day of the free plan. The same file can be uploaded again the next day; it carries on.
- An unverified department takes 50 students (`accounts.student_cap`). The owner raises this when verifying it.

## Staying inside the free plan

`FREE_PLAN = "1"` in `wrangler.toml` turns the cap on (`src/usage.js`). Set it to "0" after moving to a paid plan.

| Used today | What happens |
|---|---|
| 70% | The owner gets a notice |
| 80% | Reports, transcripts, imports, exports and backups rest |
| 90% | Only class check-ins, class registers and the owner console are open |
| 98% | The whole site rests until 00:00 UTC. Phones keep their check-ins and send them later (accepted for 24 hours) |

Storage does not start again each day. At 70% of 500 MB every department must save its backup. At 90% imports, restores and new accounts stop. At 98% nothing new is saved.
Saving a backup frees nothing by itself: clearing old registers does. Deleting a check-in costs 3 written rows, so about 20,000 check-ins a day can be cleared.
A backup of a 500-student department reads about 185,000 rows (4% of a day).
The counts are the app's own and can miss up to a minute of use when Cloudflare stops a copy of the Worker; the gap between 98% and 100% covers this. They cover this Worker only, which is all there is on its Cloudflare account.

## Beyond one database

50 million students would need about 1.8 TB for each semester: some 180 databases, over Cloudflare's default 1 TB per account.
This is not built. The way there is one database per university, each with its own copy of the site, on the paid plan.
