-- Course registration rules per semester, and course types (C, E, O) that differ by programme.

-- Registration window (dates in the account's time zone) and the units a student may register in the semester.
ALTER TABLE semesters ADD COLUMN reg_opens TEXT;
ALTER TABLE semesters ADD COLUMN reg_closes TEXT;
ALTER TABLE semesters ADD COLUMN min_units INTEGER NOT NULL DEFAULT 15;
ALTER TABLE semesters ADD COLUMN max_units INTEGER NOT NULL DEFAULT 24;

-- A course is compulsory, elective or optional by default (courses.category); a programme may differ.
CREATE TABLE IF NOT EXISTS course_programmes (
  course_id INTEGER NOT NULL REFERENCES courses(id),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  programme TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('C', 'E', 'O')),
  PRIMARY KEY (course_id, programme)
);
CREATE INDEX IF NOT EXISTS course_programmes_account ON course_programmes (account_id, programme);
