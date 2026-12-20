-- The Launch Playbook of Dec 16, 2026 (pages 101 to 105): a workshop booking's private code, activated at /unlock.
-- New tables only. One code per booking, shared in the room: each person activates one seat in the named programme
-- at no charge, until the booking's seats are used or 60 days after the workshop. Group administration and reporting
-- run 12 months from the workshop and renew yearly. A learner's course stays theirs either way.
CREATE TABLE IF NOT EXISTS academy_workshop_codes (
  code_hash TEXT PRIMARY KEY,
  pool_id TEXT NOT NULL,
  booking TEXT NOT NULL,
  offer_id TEXT,
  programme TEXT NOT NULL,
  workshop_date TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  admin_until TEXT NOT NULL,
  created_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS academy_workshop_codes_pool ON academy_workshop_codes (pool_id);
CREATE INDEX IF NOT EXISTS academy_workshop_codes_booking ON academy_workshop_codes (booking);
-- One row for each person and code: the same person claiming again uses no second seat.
CREATE TABLE IF NOT EXISTS academy_workshop_claims (
  code_hash TEXT NOT NULL,
  account_id TEXT NOT NULL,
  enrollment_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (code_hash, account_id)
);
