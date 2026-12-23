-- Keeping within Cloudflare's free plan (src/usage.js): what was used each day (UTC), and notices for the platform owner.
CREATE TABLE IF NOT EXISTS usage_days (
  day TEXT PRIMARY KEY,
  reads INTEGER NOT NULL DEFAULT 0,
  writes INTEGER NOT NULL DEFAULT 0,
  requests INTEGER NOT NULL DEFAULT 0,
  bytes INTEGER NOT NULL DEFAULT 0,       -- size of the database when last seen
  told INTEGER NOT NULL DEFAULT 0         -- the highest percentage the owner was told about
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS owner_notices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  body TEXT NOT NULL,
  link TEXT,
  created_at TEXT NOT NULL,
  read_at TEXT
);
ALTER TABLE accounts ADD COLUMN exported_at TEXT;    -- when a head or administrator last saved the department's backup
ALTER TABLE accounts ADD COLUMN clear_before TEXT;   -- set when they asked for the registers in that backup to be cleared
