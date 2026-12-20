-- AUTONUITY Academy: repairs after the private review of Dec 14, 2026 (docs/25-audit-repairs.md).
-- Additive only: new columns and new tables. No table is rebuilt and no existing row is changed or deleted here.
-- In production (Cloudflare D1) each statement runs once, as a migration. The local prototype (tools/academy_local.mjs)
-- runs this file at every start: it adds a column only when it is missing and creates tables only if they don't exist.
-- Rollback: these columns and tables can stay unused by the previous code; nothing here needs to be undone to go back.

-- A non-secret note that the learner key was saved (the key itself is never stored, only its hash, as before).
-- Set when the person ticks "I've saved the key", or when they sign in with the key (which proves they have it).
ALTER TABLE academy_accounts ADD COLUMN key_saved_at TEXT;

-- Adult-only actions on a key that holds a learner under 18 (attestations, certificate claims, data download, deletion,
-- key changes) need the key typed again; this session may then do them until this time.
ALTER TABLE academy_sessions ADD COLUMN adult_until TEXT;

-- Who is learning: the learner's age band only ("under-13", "13-17" or "18-plus"), never a date of birth.
-- Recorded when a place is applied for, paid for, given by a code or approved. NULL on places made before Dec 14, 2026.
ALTER TABLE academy_enrollments ADD COLUMN age_band TEXT;
ALTER TABLE academy_orders ADD COLUMN age_band TEXT;
ALTER TABLE academy_applications ADD COLUMN age_band TEXT;
-- A group's learners, as the institution records them: "under-13", "13-17", "18-plus" or "mixed" (some under 18, so
-- the under-18 rules apply). Copied onto each seat's place. NULL on groups made before Dec 14, 2026: they follow their
-- programme, as before.
ALTER TABLE academy_groups ADD COLUMN age_band TEXT;

-- The price the person saw in the order summary and confirmed, kept with the order. The server still sets the amount
-- from content/pricing.json; a checkout whose amount differs from what was confirmed is refused.
ALTER TABLE academy_orders ADD COLUMN confirmed_amount INTEGER;

-- Lost access after payment: a reviewed request, never an automatic one. The person gives the receipt number and the
-- email address the receipt went to; a person checks it; an approval sends a one-time code (stored only as a hash) to
-- that address; the code gives a new learner key, shown once. Nothing is charged again, and no child's email is asked.
CREATE TABLE IF NOT EXISTS academy_access_recovery (
  id TEXT PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  order_id TEXT NOT NULL,
  account_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'declined', 'used', 'expired')),
  code_hash TEXT UNIQUE,
  created_at TEXT NOT NULL,
  decided_at TEXT,
  expires_at TEXT,
  used_at TEXT
);
CREATE INDEX IF NOT EXISTS academy_access_recovery_status ON academy_access_recovery (status, created_at);

-- Graded attempts whose result the corrected scoring would change. A flag for a person to review: the stored result,
-- and any certificate issued from it, are never changed by this table.
CREATE TABLE IF NOT EXISTS academy_attempt_reviews (
  attempt_id TEXT PRIMARY KEY,
  enrollment_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  stored_passed INTEGER,
  rescored_passed INTEGER,
  stored_percent REAL,
  rescored_percent REAL,
  credential_id TEXT,
  flagged_at TEXT NOT NULL,
  resolved_at TEXT,
  resolution TEXT
);
