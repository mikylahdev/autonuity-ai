-- AUTONUITY Academy: enrolment fees, payments, places, sponsorship and subsidies (founder directive of Dec 10, 2026;
-- docs/20-autonuity-academy-payments.md). Prices come only from content/pricing.json, through the server.
-- Card details never reach this database: Stripe's and PayPal's hosted pages take them. Amounts are whole cents.
-- Applied with the website's other migrations when the founder creates the database; nothing exists in production yet.

-- An order: one learner's place in a programme, an institution's places, or a sponsorship's payment.
CREATE TABLE IF NOT EXISTS academy_orders (
  id TEXT PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('enrolment', 'institution', 'sponsorship')),
  pathway TEXT NOT NULL CHECK (pathway IN ('standard', 'subsidized', 'volume', 'quote', 'sponsor')),
  programme TEXT,
  slot INTEGER,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_amount INTEGER NOT NULL CHECK (unit_amount >= 0),
  amount INTEGER NOT NULL CHECK (amount >= 0),
  currency TEXT NOT NULL,
  pricing_version TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('test', 'live')),
  status TEXT NOT NULL CHECK (status IN ('requested', 'quoted', 'invoiced', 'open', 'pending', 'paid', 'partially_refunded',
    'refunded', 'disputed', 'charged_back', 'failed', 'expired', 'canceled', 'void', 'declined', 'review')),
  account_id TEXT,
  institution_id TEXT,
  sponsorship_id TEXT,
  application_id TEXT,
  provider TEXT CHECK (provider IN ('stripe', 'paypal', 'stripe-invoice', 'bank', 'wise')),
  provider_ref TEXT,
  provider_payment TEXT,
  checkout_url TEXT,
  checkout_expires_at TEXT,
  -- From the provider, for the receipt: the payer's email address and name (never a child's: an adult pays).
  payer_email TEXT,
  payer_name TEXT,
  -- Institutions: who asked, so that a quotation and an invoice can reach them.
  organisation TEXT,
  contact_name TEXT,
  contact_email TEXT,
  contact_role TEXT,
  note TEXT,
  consent_at TEXT,
  consent_wording TEXT,
  fee_amount INTEGER,
  fee_currency TEXT,
  net_amount INTEGER,
  exchange_rate REAL,
  refunded_amount INTEGER NOT NULL DEFAULT 0,
  dispute_status TEXT,
  -- Why a person must look at it: duplicate-payment, amount-mismatch, account-deleted, refund-failed.
  attention TEXT,
  enrollment_id TEXT,
  receipt_delivery TEXT CHECK (receipt_delivery IN ('held', 'outbox', 'sent', 'failed', 'none')),
  receipt_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  paid_at TEXT,
  closed_at TEXT
);
-- One active order per learner place (a key, a programme, a learner number): a second request for the same place
-- finds the first, so the same learner is never charged twice for one place.
CREATE UNIQUE INDEX IF NOT EXISTS academy_orders_place ON academy_orders (account_id, programme, slot)
  WHERE kind = 'enrolment' AND status IN ('open', 'pending', 'paid', 'partially_refunded', 'disputed');
CREATE UNIQUE INDEX IF NOT EXISTS academy_orders_provider ON academy_orders (provider, provider_ref) WHERE provider_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS academy_orders_account ON academy_orders (account_id);
CREATE INDEX IF NOT EXISTS academy_orders_payment ON academy_orders (provider_payment);
CREATE INDEX IF NOT EXISTS academy_orders_status ON academy_orders (status, kind);
-- The amount is fixed once it is offered for payment, and payment records are never deleted (personal details in
-- them can be erased).
CREATE TRIGGER IF NOT EXISTS academy_orders_amount_fixed
  BEFORE UPDATE OF quantity, unit_amount, amount, currency, pricing_version, mode ON academy_orders
  WHEN OLD.status NOT IN ('requested', 'quoted')
  BEGIN SELECT RAISE(ABORT, 'an order''s amount is fixed once it is offered for payment'); END;
CREATE TRIGGER IF NOT EXISTS academy_orders_no_delete
  BEFORE DELETE ON academy_orders
  BEGIN SELECT RAISE(ABORT, 'payment records are never deleted'); END;

-- Each provider event, recorded once it has been handled: a repeated delivery changes nothing.
CREATE TABLE IF NOT EXISTS academy_payment_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  type TEXT NOT NULL,
  livemode INTEGER NOT NULL,
  order_id TEXT,
  received_at TEXT NOT NULL,
  outcome TEXT NOT NULL
);

-- How each enrollment got its place. Every enrollment has one (made before fees existed: "legacy").
CREATE TABLE IF NOT EXISTS academy_enrollment_access (
  enrollment_id TEXT PRIMARY KEY,
  pathway TEXT NOT NULL CHECK (pathway IN ('standard', 'subsidized', 'sponsored', 'institution', 'free', 'legacy')),
  source TEXT NOT NULL CHECK (source IN ('order', 'code', 'application', 'pool', 'free')),
  order_id TEXT UNIQUE,
  pool_id TEXT,
  created_at TEXT NOT NULL,
  ended_at TEXT,
  ended_reason TEXT
);
CREATE INDEX IF NOT EXISTS academy_enrollment_access_pool ON academy_enrollment_access (pool_id);

-- Places that are paid for or sponsored: an institution's (seats draw on them), or a sponsorship's or the
-- organization's own, from which sponsored codes and approved sponsored places are drawn.
CREATE TABLE IF NOT EXISTS academy_place_pools (
  id TEXT PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  source TEXT NOT NULL CHECK (source IN ('order', 'sponsorship', 'grant')),
  source_id TEXT,
  parent_id TEXT,
  institution_id TEXT,
  places INTEGER NOT NULL CHECK (places >= 0),
  programme TEXT,
  note TEXT,
  created_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS academy_place_pools_institution ON academy_place_pools (institution_id);

-- Sponsored place codes, shown once and stored as hashes, like every key and code.
CREATE TABLE IF NOT EXISTS academy_place_codes (
  code_hash TEXT PRIMARY KEY,
  pool_id TEXT NOT NULL,
  programme TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  used_enrollment TEXT
);
CREATE INDEX IF NOT EXISTS academy_place_codes_pool ON academy_place_codes (pool_id);

-- A request for a subsidized or sponsored place, made with a learner key: a reason category, never a document,
-- a name or an email address. The owner decides (tools/academy_admin.mjs).
CREATE TABLE IF NOT EXISTS academy_applications (
  id TEXT PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  account_id TEXT,
  programme TEXT NOT NULL,
  slot INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('subsidized', 'sponsored')),
  reason TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'declined', 'used', 'expired', 'withdrawn')),
  pool_id TEXT,
  created_at TEXT NOT NULL,
  decided_at TEXT,
  expires_at TEXT,
  used_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS academy_applications_open ON academy_applications (account_id, programme, slot)
  WHERE status IN ('pending', 'approved');

-- The Global Accessibility Initiative: an offer to fund places for underserved learners, schools and communities.
CREATE TABLE IF NOT EXISTS academy_sponsorships (
  id TEXT PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  sponsor_type TEXT NOT NULL CHECK (sponsor_type IN ('individual', 'company', 'foundation', 'philanthropic', 'other')),
  organisation TEXT,
  contact_name TEXT,
  contact_email TEXT,
  learners INTEGER NOT NULL CHECK (learners > 0),
  focus TEXT NOT NULL,
  region TEXT,
  payment_preference TEXT NOT NULL CHECK (payment_preference IN ('bank', 'wise', 'stripe-invoice')),
  benchmark_amount INTEGER NOT NULL,
  currency TEXT NOT NULL,
  pricing_version TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('test', 'live')),
  status TEXT NOT NULL CHECK (status IN ('requested', 'invoiced', 'funded', 'declined', 'closed')),
  consent_at TEXT NOT NULL,
  consent_wording TEXT NOT NULL,
  order_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Enrollments made before fees existed keep their place.
INSERT OR IGNORE INTO academy_enrollment_access (enrollment_id, pathway, source, created_at)
  SELECT id, 'legacy', 'free', created_at FROM academy_enrollments;
