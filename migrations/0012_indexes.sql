-- So that a page reads only the rows of its own student or department, however many others share the database
-- (found with tools/load-test.mjs: without these, one student's dashboard read every check-in on the site).
CREATE INDEX IF NOT EXISTS registrations_person ON registrations (account_id, person_id);
CREATE INDEX IF NOT EXISTS registrations_review ON registrations (account_id) WHERE review IS NOT NULL;
CREATE INDEX IF NOT EXISTS checkins_person ON checkins (person_id);
CREATE INDEX IF NOT EXISTS meetings_account ON meetings (account_id, course_id, opens_at);
CREATE INDEX IF NOT EXISTS submissions_waiting ON submissions (account_id, assessment_id) WHERE status = 'submitted';
-- A plus sign before account_id in a query about one course (+account_id) tells SQLite to go by the course, not by registrations_person.
