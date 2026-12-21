-- Erionka: core schema. Every academic record carries account_id; every query filters on it.

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- A university, faculty or department that opened an account.
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('university', 'faculty', 'department')),
  parent_id TEXT REFERENCES accounts(id),
  institution TEXT,                         -- e.g. "University of Lagos", shown beside the name
  email_domain TEXT,                        -- e.g. "unilag.edu.ng": matching people may request to join
  join_code TEXT NOT NULL,
  verified INTEGER NOT NULL DEFAULT 0,
  student_cap INTEGER NOT NULL DEFAULT 50,  -- unverified and free accounts are capped
  plan TEXT NOT NULL DEFAULT 'free',
  demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS people (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  picture TEXT,
  created_at TEXT NOT NULL
);

-- One row per role a person holds in an account. scope narrows it (a level for a level adviser).
CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id TEXT NOT NULL REFERENCES people(id),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  role TEXT NOT NULL CHECK (role IN ('admin', 'hod', 'exam_officer', 'level_adviser', 'lecturer', 'student', 'dean')),
  scope TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE (person_id, account_id, role, scope)
);
CREATE INDEX IF NOT EXISTS roles_account ON roles (account_id, role);

CREATE TABLE IF NOT EXISTS students (
  account_id TEXT NOT NULL REFERENCES accounts(id),
  person_id TEXT NOT NULL REFERENCES people(id),
  matric TEXT NOT NULL,
  level INTEGER NOT NULL,
  programme TEXT,
  PRIMARY KEY (account_id, person_id),
  UNIQUE (account_id, matric)
);

CREATE TABLE IF NOT EXISTS join_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  person_id TEXT NOT NULL REFERENCES people(id),
  role TEXT NOT NULL CHECK (role IN ('student', 'lecturer')),
  matric TEXT,
  level INTEGER,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at TEXT NOT NULL,
  UNIQUE (account_id, person_id, role)
);

CREATE TABLE IF NOT EXISTS semesters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  session_label TEXT NOT NULL,     -- e.g. 2026/2027
  name TEXT NOT NULL,              -- e.g. First semester
  lectures_start TEXT NOT NULL,    -- ISO dates
  lectures_end TEXT NOT NULL,
  exams_start TEXT NOT NULL,
  exams_end TEXT NOT NULL,
  results_due TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS semesters_account ON semesters (account_id, lectures_start);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  title TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  visibility TEXT NOT NULL CHECK (visibility IN ('account', 'staff', 'level', 'course')),
  level INTEGER,
  course_id INTEGER,
  is_closure INTEGER NOT NULL DEFAULT 0,   -- holidays and closures pause attendance counting
  created_by TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_account ON events (account_id, start_date);

CREATE TABLE IF NOT EXISTS venues (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  name TEXT NOT NULL,
  capacity INTEGER,
  UNIQUE (account_id, name)
);

CREATE TABLE IF NOT EXISTS courses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  semester_id INTEGER REFERENCES semesters(id),
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  units INTEGER NOT NULL DEFAULT 3,
  level INTEGER NOT NULL,
  lecturer_id TEXT REFERENCES people(id),
  UNIQUE (account_id, semester_id, code)
);

CREATE TABLE IF NOT EXISTS registrations (
  course_id INTEGER NOT NULL REFERENCES courses(id),
  person_id TEXT NOT NULL REFERENCES people(id),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  PRIMARY KEY (course_id, person_id)
);

-- Weekly timetable: day 1 = Monday ... 7 = Sunday; times in minutes after midnight.
CREATE TABLE IF NOT EXISTS slots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  course_id INTEGER NOT NULL REFERENCES courses(id),
  venue_id INTEGER NOT NULL REFERENCES venues(id),
  day INTEGER NOT NULL CHECK (day BETWEEN 1 AND 7),
  start_min INTEGER NOT NULL,
  end_min INTEGER NOT NULL,
  CHECK (end_min > start_min)
);
CREATE INDEX IF NOT EXISTS slots_account ON slots (account_id, day);

-- One class meeting with a short check-in code.
CREATE TABLE IF NOT EXISTS meetings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  course_id INTEGER NOT NULL REFERENCES courses(id),
  code TEXT NOT NULL,
  opens_at TEXT NOT NULL,
  closes_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS meetings_code ON meetings (code);

CREATE TABLE IF NOT EXISTS checkins (
  meeting_id INTEGER NOT NULL REFERENCES meetings(id),
  person_id TEXT NOT NULL REFERENCES people(id),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  at TEXT NOT NULL,             -- when the student checked in (on the phone, if it was offline)
  received_at TEXT NOT NULL,    -- when the server got it
  offline INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (meeting_id, person_id)
);

CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT,
  person_id TEXT,
  action TEXT NOT NULL,
  detail TEXT,
  at TEXT NOT NULL
);
