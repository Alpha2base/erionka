-- Rotating QR check-in and one registered phone per student.

ALTER TABLE meetings ADD COLUMN mode TEXT NOT NULL DEFAULT 'code';   -- 'code' (typed) or 'qr' (rotating QR)
ALTER TABLE meetings ADD COLUMN secret TEXT;                         -- signs the rotating QR tokens of this meeting

ALTER TABLE checkins ADD COLUMN device TEXT;                         -- SHA-256 of the phone's device id

-- A student's phones. One is 'active'; a new phone is 'pending' until a lecturer or the department approves it.
CREATE TABLE IF NOT EXISTS devices (
  id TEXT NOT NULL,                 -- SHA-256 (hex) of the device cookie; the cookie itself is never stored
  person_id TEXT NOT NULL REFERENCES people(id),
  status TEXT NOT NULL CHECK (status IN ('active', 'pending', 'revoked')),
  label TEXT,                       -- short description from the browser, e.g. "Android phone"
  created_at TEXT NOT NULL,
  decided_by TEXT,
  decided_at TEXT,
  PRIMARY KEY (id, person_id)
);
CREATE INDEX IF NOT EXISTS devices_person ON devices (person_id, status);
