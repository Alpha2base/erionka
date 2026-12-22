-- Random spot checks: a few students who checked in are picked, and the lecturer says whether each is really in the room.
CREATE TABLE IF NOT EXISTS spot_checks (
  meeting_id INTEGER NOT NULL REFERENCES meetings(id),
  person_id TEXT NOT NULL REFERENCES people(id),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  picked_by TEXT NOT NULL,
  picked_at TEXT NOT NULL,
  result TEXT CHECK (result IN ('here', 'missing')),   -- empty until the lecturer answers
  decided_by TEXT,
  decided_at TEXT,
  PRIMARY KEY (meeting_id, person_id)
);
CREATE INDEX IF NOT EXISTS spot_checks_person ON spot_checks (account_id, person_id, result);
