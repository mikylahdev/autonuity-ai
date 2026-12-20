-- AUTONUITY public website: the Global Summit Early Interest Registry (Cloudflare D1, which is SQLite).
--
-- Applied once, by hand, with  wrangler d1 migrations apply REGISTRY --remote  (docs/09-deployment-runbook.md).
-- The local prototype (serve.py) and the tests apply this same file to SQLite, and every query is in
-- worker/registry_sql.json, so the prototype, the tests and production all run the same SQL.
--
-- Personal information is kept in `registry` only, and cleared when a person leaves the registry. The consent log
-- keeps what Canada's anti-spam law (CASL) asks a sender to be able to prove (which words were agreed to, when and
-- how, and when consent was withdrawn), keyed by a one-way fingerprint of the email address, never the address.
-- This database belongs to the public website alone: the private Headquarters cannot reach it, and it holds nothing
-- from the Headquarters.

CREATE TABLE registry (
  ref           TEXT PRIMARY KEY,           -- the reference shown to the person, for example EAA-7KQ2MX
  created_at    TEXT NOT NULL,              -- when the entry was recorded (UTC, ISO 8601)
  email         TEXT,                       -- cleared when the person leaves the registry
  email_key     TEXT NOT NULL,              -- SHA-256 of the trimmed, lower-case address (matches withdrawals)
  first_name    TEXT,
  last_name     TEXT,
  country       TEXT,
  affiliation   TEXT,
  interest      TEXT,                       -- the primary area of interest chosen on the form
  consent_hash  TEXT NOT NULL,              -- the consent wording agreed to (consent_wordings.hash)
  page          TEXT,                       -- the page the form was on, for example /summit/
  review        TEXT NOT NULL DEFAULT 'ok' CHECK (review IN ('ok', 'spam')),
  withdrawn_at  TEXT                        -- when the person left the registry (UTC); empty while they are on it
);
CREATE INDEX registry_email_key ON registry (email_key);

CREATE TABLE consent_wordings (
  hash          TEXT PRIMARY KEY,           -- SHA-256 of the wording
  wording       TEXT NOT NULL,              -- the consent text exactly as shown, without its bold and links markup
  first_used    TEXT NOT NULL
);

CREATE TABLE consent_log (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  ref           TEXT NOT NULL,
  email_key     TEXT NOT NULL,
  event         TEXT NOT NULL CHECK (event IN ('given', 'withdrawn')),
  at            TEXT NOT NULL,
  consent_hash  TEXT,                       -- for consent given: the wording agreed to
  method        TEXT NOT NULL,              -- web form, unsubscribe page, one-click unsubscribe or written request
  page          TEXT
);
CREATE INDEX consent_log_email_key ON consent_log (email_key);
