-- People joining with a code may now ask to be a lecturer, Head of Department or administrator, as well as a student.
-- Every request still waits for approval. SQLite cannot change a CHECK constraint in place, so the table is rebuilt.
CREATE TABLE join_requests_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  person_id TEXT NOT NULL REFERENCES people(id),
  role TEXT NOT NULL CHECK (role IN ('student', 'lecturer', 'hod', 'admin')),
  matric TEXT,
  level INTEGER,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at TEXT NOT NULL,
  approved_by TEXT,
  UNIQUE (account_id, person_id, role)
);
INSERT INTO join_requests_new (id, account_id, person_id, role, matric, level, status, created_at)
  SELECT id, account_id, person_id, role, matric, level, status, created_at FROM join_requests;
DROP TABLE join_requests;
ALTER TABLE join_requests_new RENAME TO join_requests;
