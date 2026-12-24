-- A department may add an email address, but the person decides (src/consent.js).
-- consents: the person has accepted this department. Until then it cannot see their phone number or touch their check-in phone.
CREATE TABLE IF NOT EXISTS consents (
  account_id TEXT NOT NULL REFERENCES accounts(id),
  person_id TEXT NOT NULL REFERENCES people(id),
  at TEXT NOT NULL,
  PRIMARY KEY (account_id, person_id)
);
-- invites: someone who already uses Erionka was added by a department and has not answered yet.
CREATE TABLE IF NOT EXISTS invites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  person_id TEXT NOT NULL REFERENCES people(id),
  role TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT '',
  matric TEXT,
  level INTEGER,
  programme TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (account_id, person_id, role, scope)
);
CREATE INDEX IF NOT EXISTS invites_person ON invites (person_id);
-- tries: recent actions that are limited for each person (opening departments, join codes). Cleared every hour.
CREATE TABLE IF NOT EXISTS tries (
  person_id TEXT NOT NULL,
  what TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS tries_person ON tries (person_id, what, at);
-- Sessions started before this moment (milliseconds) no longer count: set when a person signs out.
ALTER TABLE people ADD COLUMN sessions_from INTEGER;
-- Everyone who is already in a department stays as they are.
INSERT OR IGNORE INTO consents (account_id, person_id, at) SELECT DISTINCT account_id, person_id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM roles;
