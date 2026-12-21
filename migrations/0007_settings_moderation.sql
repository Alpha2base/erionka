-- Account time zone (set from the country), each account's own privacy notice, moderation before results
-- are released, how each person wants to be told about things, lecturers' review of students who joined a
-- course by scanning in class, and an in-app notification inbox.

ALTER TABLE accounts ADD COLUMN country TEXT NOT NULL DEFAULT 'NG';
ALTER TABLE accounts ADD COLUMN timezone TEXT NOT NULL DEFAULT 'Africa/Lagos';
ALTER TABLE accounts ADD COLUMN privacy_notice TEXT;

-- Moderation: 'none' (not asked), 'requested', 'approved' or 'changes' (the moderator asked for changes).
-- Exams are moderated by the HOD; quizzes, CA and assignments by another member of the course's teaching team.
ALTER TABLE assessments ADD COLUMN moderation TEXT NOT NULL DEFAULT 'none';
ALTER TABLE assessments ADD COLUMN moderation_by TEXT;        -- who asked for moderation
ALTER TABLE assessments ADD COLUMN moderated_by TEXT;         -- who approved or asked for changes
ALTER TABLE assessments ADD COLUMN moderated_at TEXT;
ALTER TABLE assessments ADD COLUMN moderation_note TEXT;
-- Results already released before moderation existed count as approved.
UPDATE assessments SET moderation = 'approved' WHERE released = 1;

-- How a person wants to hear about things outside the app: 'app' (inbox only), 'email' or 'whatsapp'.
ALTER TABLE people ADD COLUMN notify_via TEXT NOT NULL DEFAULT 'app';
ALTER TABLE people ADD COLUMN whatsapp TEXT;

-- A student who joined a course by scanning in class: 'new' until a lecturer confirms them (NULL), keeps them
-- pending ('pending'), or removes them from the course.
ALTER TABLE registrations ADD COLUMN review TEXT;
ALTER TABLE registrations ADD COLUMN joined_at TEXT;

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  person_id TEXT NOT NULL REFERENCES people(id),
  kind TEXT NOT NULL,              -- e.g. 'moderation', 'joiner', 'join_request'
  body TEXT NOT NULL,
  link TEXT,                       -- a path inside this account
  created_at TEXT NOT NULL,
  read_at TEXT
);
CREATE INDEX IF NOT EXISTS notifications_person ON notifications (person_id, account_id, read_at);
