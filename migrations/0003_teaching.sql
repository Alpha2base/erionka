-- Teaching: course teams, timetable details, course materials, assessments with questions and marks,
-- and a phone number on each person (shown to staff only).

ALTER TABLE people ADD COLUMN phone TEXT;

-- A course's teaching team. courses.lecturer_id stays the module leader; this table adds
-- the other lecturers and the moderators.
CREATE TABLE IF NOT EXISTS course_staff (
  course_id INTEGER NOT NULL REFERENCES courses(id),
  person_id TEXT NOT NULL REFERENCES people(id),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  role TEXT NOT NULL CHECK (role IN ('lecturer', 'moderator')),
  PRIMARY KEY (course_id, person_id, role)
);
CREATE INDEX IF NOT EXISTS course_staff_person ON course_staff (account_id, person_id);

-- A timetabled class may name its own lecturer (else the module leader), a single date
-- (else it repeats weekly through the lecture period), and the seats it needs.
ALTER TABLE slots ADD COLUMN lecturer_id TEXT REFERENCES people(id);
ALTER TABLE slots ADD COLUMN on_date TEXT;
ALTER TABLE slots ADD COLUMN seats INTEGER;

-- Links, Google Drive files and embedded pages (video, slides, forms) for a course.
CREATE TABLE IF NOT EXISTS materials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  course_id INTEGER NOT NULL REFERENCES courses(id),
  kind TEXT NOT NULL CHECK (kind IN ('link', 'file', 'embed')),
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  note TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS materials_course ON materials (account_id, course_id);

-- Quizzes, continuous assessment, assignments and exams. Marks count towards the course total by weight (%).
CREATE TABLE IF NOT EXISTS assessments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  course_id INTEGER NOT NULL REFERENCES courses(id),
  kind TEXT NOT NULL CHECK (kind IN ('quiz', 'ca', 'assignment', 'exam')),
  title TEXT NOT NULL,
  instructions TEXT,
  mode TEXT NOT NULL DEFAULT 'online' CHECK (mode IN ('online', 'upload', 'external', 'offline')),
  external_url TEXT,                     -- an embedded Google Form or Jotform, for mode 'external'
  max_score REAL NOT NULL DEFAULT 100,
  weight REAL NOT NULL DEFAULT 10,       -- percent of the course total
  opens_at TEXT,
  due_at TEXT,
  time_limit_min INTEGER,
  shuffle INTEGER NOT NULL DEFAULT 0,
  published INTEGER NOT NULL DEFAULT 0,  -- students can see and take it
  released INTEGER NOT NULL DEFAULT 0,   -- students can see their marks
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS assessments_course ON assessments (account_id, course_id);

CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  assessment_id INTEGER NOT NULL REFERENCES assessments(id),
  position INTEGER NOT NULL DEFAULT 0,
  type TEXT NOT NULL CHECK (type IN ('short', 'paragraph', 'choice', 'checkbox', 'dropdown', 'number', 'scale', 'date', 'link')),
  prompt TEXT NOT NULL,
  options TEXT,                          -- JSON array of choices
  answer TEXT,                           -- JSON: the correct choice(s), number or text; empty means marked by hand
  points REAL NOT NULL DEFAULT 1,
  required INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS questions_assessment ON questions (assessment_id, position);

-- One row per student per assessment: answers, the automatic score, the final mark and feedback.
CREATE TABLE IF NOT EXISTS submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  assessment_id INTEGER NOT NULL REFERENCES assessments(id),
  person_id TEXT NOT NULL REFERENCES people(id),
  status TEXT NOT NULL CHECK (status IN ('started', 'submitted', 'marked')),
  answers TEXT,                          -- JSON object: question id -> answer
  link TEXT,                             -- the student's Drive link for an assignment
  auto_score REAL,
  score REAL,
  feedback TEXT,
  started_at TEXT,
  submitted_at TEXT,
  marked_by TEXT,
  marked_at TEXT,
  UNIQUE (assessment_id, person_id)
);
CREATE INDEX IF NOT EXISTS submissions_person ON submissions (account_id, person_id);
