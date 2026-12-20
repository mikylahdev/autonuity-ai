-- AUTONUITY Mentor: allowance, usage, entitlements and spending guard (founder directive "Subscriptions & usage
-- implementation", Fri Dec 18, 2026; worker/academy/mentor.js; docs/34).
-- PREPARED, NOT APPLIED to any Cloudflare database. Every row is metadata: no question or answer text is stored.

-- One row per account that has used Mentor: when its monthly allowance periods start, and its adult confirmation.
CREATE TABLE IF NOT EXISTS mentor_accounts (
  account_id TEXT PRIMARY KEY,
  anchor_at TEXT NOT NULL,            -- the first period's start; later periods are counted from it (never chained)
  adult_confirmed_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- One row per Mentor request. A request is reserved before the AI is asked, then settled: counted (a complete,
-- substantive answer) or released (failed, refused for safety alone, interrupted, or expired). Only counted rows and
-- live reservations use the allowance. request_id is the browser's idempotency key, unique per account.
CREATE TABLE IF NOT EXISTS mentor_usage (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  period_start TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('answer', 'regeneration')),
  state TEXT NOT NULL CHECK (state IN ('reserved', 'counted', 'released')),
  outcome TEXT,                       -- ok, partial, refused, error, unavailable, expired
  tokens_in INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  settled_at TEXT,
  UNIQUE (account_id, request_id)
);
CREATE INDEX IF NOT EXISTS mentor_usage_period ON mentor_usage (account_id, period_start, state);

-- Internal spending, for every provider call whether or not it used an allowance. period is 'd:YYYY-MM-DD' (UTC) or
-- 'm:YYYY-MM'.
CREATE TABLE IF NOT EXISTS mentor_spend (
  period TEXT PRIMARY KEY,
  requests INTEGER NOT NULL DEFAULT 0,
  tokens INTEGER NOT NULL DEFAULT 0
);

-- The pause control: one row. Paused by the owner's tool, or automatically when a budget is reached.
CREATE TABLE IF NOT EXISTS mentor_control (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  paused INTEGER NOT NULL DEFAULT 0,
  reason TEXT,
  changed_at TEXT
);
INSERT OR IGNORE INTO mentor_control (id, paused, reason, changed_at) VALUES (1, 0, NULL, NULL);

-- Plan entitlements: one source of truth for paid subscriptions, sponsored memberships (AUTONUITY Access) and
-- institutional seats. A subscription row follows the provider's signed events; an older event never overwrites a
-- newer one (event_at).
CREATE TABLE IF NOT EXISTS mentor_entitlements (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('subscription', 'sponsored', 'institution')),
  provider TEXT,
  provider_ref TEXT,                  -- the provider's subscription id
  provider_customer TEXT,
  status TEXT NOT NULL,               -- incomplete, active, trialing, past_due, canceled, unpaid, ended, revoked
  current_period_end TEXT,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
  livemode INTEGER NOT NULL DEFAULT 0,
  event_at INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (provider, provider_ref)
);
CREATE INDEX IF NOT EXISTS mentor_entitlements_account ON mentor_entitlements (account_id, status);

-- Aggregate counts for the HQ's funnel, by UTC day: no account, no text. event is one of quota.warning,
-- quota.exhausted, checkout.started, subscription.active, subscription.canceled, subscription.payment_failed.
CREATE TABLE IF NOT EXISTS mentor_daily (
  day TEXT NOT NULL,
  event TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  test INTEGER NOT NULL DEFAULT 1,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, event, plan_id, test)
);
