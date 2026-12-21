-- Course coordinators: staff who set semester dates and see every course's assessments and reports.
-- SQLite cannot change a CHECK constraint in place, so the roles table is rebuilt with the new role allowed.
CREATE TABLE roles_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id TEXT NOT NULL REFERENCES people(id),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  role TEXT NOT NULL CHECK (role IN ('admin', 'hod', 'exam_officer', 'course_coordinator', 'level_adviser', 'lecturer', 'student', 'dean')),
  scope TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE (person_id, account_id, role, scope)
);
INSERT INTO roles_new (id, person_id, account_id, role, scope, created_at) SELECT id, person_id, account_id, role, scope, created_at FROM roles;
DROP TABLE roles;
ALTER TABLE roles_new RENAME TO roles;
CREATE INDEX IF NOT EXISTS roles_account ON roles (account_id, role);
