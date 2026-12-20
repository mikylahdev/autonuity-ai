-- AUTONUITY, Dec 15, 2026: the 2027 implementation (docs/28). New tables and new columns only: nothing that exists
-- changes, and the earlier code runs unchanged against this database. Undo, after an export:
-- tools/migrations-rollback/0006_2027_implementation.down.sql (kept out of this folder, so it is never applied).

-- Workshop and organization requests (workshop.enquiry.v1, docs/contracts/). "payload" is the exact JSON the
-- Headquarters will receive. Acceptance (state) and the hand-over to the Headquarters (sync_state) are kept apart.
CREATE TABLE IF NOT EXISTS workshop_enquiries (
  id TEXT PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL UNIQUE,
  content_hash TEXT NOT NULL,
  schema TEXT NOT NULL,
  route TEXT NOT NULL,
  offer_id TEXT NOT NULL,
  offer_version TEXT NOT NULL,
  payload TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('saved', 'flagged')),
  mode TEXT NOT NULL CHECK (mode IN ('local', 'production')),
  sync_state TEXT NOT NULL CHECK (sync_state IN ('blocked', 'pending', 'sending', 'synced', 'review', 'rejected', 'failed', 'held')),
  sync_attempts INTEGER NOT NULL DEFAULT 0,
  sync_next_at TEXT,
  sync_error TEXT,
  hq_reference TEXT,
  synced_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS workshop_enquiries_sync ON workshop_enquiries (sync_state, sync_next_at);

-- The same idempotency key arriving with different content: kept for a person to review, never merged.
CREATE TABLE IF NOT EXISTS workshop_enquiry_conflicts (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL,
  enquiry_id TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL,
  resolved_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS workshop_enquiry_conflicts_once ON workshop_enquiry_conflicts (idempotency_key, content_hash);

-- Household passes (test mode only until the founder approves each offer for sale): an order names the catalogue
-- offer and version it was bought on, and its invitations are issued once, in numbered batches.
ALTER TABLE academy_orders ADD COLUMN offer_id TEXT;
ALTER TABLE academy_orders ADD COLUMN offer_version TEXT;
ALTER TABLE academy_orders ADD COLUMN invite_batch TEXT;
ALTER TABLE academy_orders ADD COLUMN invites_issued_at TEXT;
ALTER TABLE academy_place_codes ADD COLUMN batch TEXT;
ALTER TABLE academy_place_codes ADD COLUMN seat INTEGER;
ALTER TABLE academy_place_codes ADD COLUMN revoked_at TEXT;
-- A new name: academy_place_codes_pool (pool_id) exists since 0003 and stays as it is.
CREATE INDEX IF NOT EXISTS academy_place_codes_pool_used ON academy_place_codes (pool_id, used_at);
-- One unfinished household checkout per learner key and pass: a second press never opens a second payment.
CREATE UNIQUE INDEX IF NOT EXISTS academy_orders_household_open ON academy_orders (account_id, offer_id)
  WHERE status = 'open' AND offer_id IS NOT NULL AND institution_id IS NULL;
