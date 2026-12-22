-- Settings, moderation, registration rules, course types per programme, QR-join review and notifications.

-- Each account keeps its own country and time zone (times are stored in UTC and shown in this zone),
-- and its own privacy notice, written by its administrators.
ALTER TABLE accounts ADD COLUMN country TEXT NOT NULL DEFAULT 'NG';
ALTER TABLE accounts ADD COLUMN timezone TEXT NOT NULL DEFAULT 'Africa/Lagos';
ALTER TABLE accounts ADD COLUMN privacy_notice TEXT;

-- How each person wants to be told about things: email or WhatsApp (both free), or only inside Erionka.
ALTER TABLE people ADD COLUMN notify_channel TEXT NOT NULL DEFAULT 'app' CHECK (notify_channel IN ('app', 'email', 'whatsapp'));

-- Moderation: marks are checked by another course tutor (an exam by the HOD) before results are released.
ALTER TABLE assessments ADD COLUMN moderation TEXT NOT NULL DEFAULT 'none' CHECK (moderation IN ('none', 'pending', 'approved', 'returned'));
ALTER TABLE assessments ADD COLUMN moderation_sent_by TEXT;
ALTER TABLE assessments ADD COLUMN moderated_by TEXT;
ALTER TABLE assessments ADD COLUMN moderated_at TEXT;
ALTER TABLE assessments ADD COLUMN moderation_note TEXT;

-- Every change to a mark, with who made it.
CREATE TABLE IF NOT EXISTS mark_changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  assessment_id INTEGER NOT NULL REFERENCES assessments(id),
  person_id TEXT NOT NULL REFERENCES people(id),
  old_score REAL,
  new_score REAL,
  changed_by TEXT NOT NULL,
  changed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS mark_changes_assessment ON mark_changes (assessment_id, changed_at);

-- Course registration window and unit limits for a semester (common Nigerian practice: 15 to 24 units).
ALTER TABLE semesters ADD COLUMN reg_opens TEXT;
ALTER TABLE semesters ADD COLUMN reg_closes TEXT;
ALTER TABLE semesters ADD COLUMN min_units INTEGER;
ALTER TABLE semesters ADD COLUMN max_units INTEGER;

-- A course can be compulsory for one programme and elective or optional for another.
CREATE TABLE IF NOT EXISTS course_types (
  course_id INTEGER NOT NULL REFERENCES courses(id),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  programme TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('C', 'E', 'O')),
  PRIMARY KEY (course_id, programme)
);

-- Students who joined by scanning a class code are added straight away; lecturers review them afterwards.
ALTER TABLE join_requests ADD COLUMN via TEXT NOT NULL DEFAULT 'code';
ALTER TABLE join_requests ADD COLUMN reviewed INTEGER NOT NULL DEFAULT 1;

-- Notifications shown on the dashboard (and, when the person chooses, offered for email or WhatsApp).
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  person_id TEXT NOT NULL REFERENCES people(id),
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  link TEXT,
  created_at TEXT NOT NULL,
  read_at TEXT
);
CREATE INDEX IF NOT EXISTS notifications_person ON notifications (person_id, read_at, created_at);

-- Results already released before moderation existed count as approved, so students keep seeing them.
UPDATE assessments SET moderation = 'approved' WHERE released = 1;
