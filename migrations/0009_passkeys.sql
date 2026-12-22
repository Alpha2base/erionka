-- Passkeys (phone unlock) for check-in, phone changes, and lecturers' control over typed codes.
-- No fingerprint or face data is ever received: a passkey is a public key.

-- 'off': passkeys are not used. 'optional': used when the student has one, marked "verified".
-- 'required': check-ins without a passkey are refused (a lecturer can still mark by hand).
ALTER TABLE accounts ADD COLUMN passkey_mode TEXT NOT NULL DEFAULT 'optional' CHECK (passkey_mode IN ('off', 'optional', 'required'));
ALTER TABLE people ADD COLUMN passkey_unsupported INTEGER NOT NULL DEFAULT 0;   -- this person's phone cannot create a passkey

CREATE TABLE IF NOT EXISTS passkeys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id TEXT NOT NULL REFERENCES people(id),
  credential_id TEXT NOT NULL UNIQUE,   -- base64url
  public_key TEXT NOT NULL,             -- base64url (COSE)
  counter INTEGER NOT NULL DEFAULT 0,   -- kept for information only: synced passkeys often report 0
  transports TEXT,                      -- JSON list
  backed_up INTEGER NOT NULL DEFAULT 0, -- synced by Google Password Manager or iCloud Keychain
  device_label TEXT,
  rp_id TEXT NOT NULL,                  -- the hostname it was made for
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  revoked_at TEXT,
  revoked_by TEXT,
  revoke_reason TEXT
);
-- At most one active passkey per person, whatever two requests at once try to do.
CREATE UNIQUE INDEX IF NOT EXISTS passkeys_one_active ON passkeys (person_id) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS phone_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  person_id TEXT NOT NULL REFERENCES people(id),
  reason TEXT NOT NULL,
  requested_at TEXT NOT NULL,
  decision TEXT CHECK (decision IN ('approved', 'rejected')),
  decided_by TEXT,
  decided_at TEXT,
  effective_at TEXT,       -- approval + 7 days, or straight away when waived
  override_reason TEXT,    -- set only when the wait was waived
  completed_at TEXT        -- when the old passkey was revoked
);
CREATE INDEX IF NOT EXISTS phone_requests_account ON phone_requests (account_id, decision);
-- At most one open request per person.
CREATE UNIQUE INDEX IF NOT EXISTS phone_requests_one_open ON phone_requests (person_id) WHERE decision IS NULL OR (decision = 'approved' AND completed_at IS NULL);

-- Signed check-ins already used, so a copy sent again is refused even if the lecturer removed the first.
CREATE TABLE IF NOT EXISTS checkin_nonces (
  nonce TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  meeting_id INTEGER NOT NULL,
  at TEXT NOT NULL
);

ALTER TABLE checkins ADD COLUMN passkey_id INTEGER REFERENCES passkeys(id);  -- the passkey that signed it; empty = unverified

-- Typed codes: a lecturer turns them on for a class, for some days, or while the course is small.
ALTER TABLE meetings ADD COLUMN code_ok INTEGER NOT NULL DEFAULT 1;
ALTER TABLE courses ADD COLUMN code_until TEXT;
ALTER TABLE courses ADD COLUMN code_small INTEGER NOT NULL DEFAULT 0;        -- allowed while the course has this many students or fewer
