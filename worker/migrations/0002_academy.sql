-- AUTONUITY Academy (founder directive, V6 Full Build, Dec 8, 2026; docs/19-autonuity-academy.md).
-- Minimal data by design: no passwords, no learner email addresses for children, no birth dates or student IDs.
-- Keys and codes are stored only as SHA-256 hashes. Credential records are immutable (see the triggers below).
-- Applied with the website's other migrations when the founder creates the database; nothing exists in production yet.

CREATE TABLE IF NOT EXISTS academy_accounts (
  id TEXT PRIMARY KEY,
  key_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  guide_confirmed_at TEXT
);

CREATE TABLE IF NOT EXISTS academy_institutions (
  id TEXT PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  region TEXT NOT NULL,
  applicant_role TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'verified', 'suspended', 'closed')),
  created_at TEXT NOT NULL,
  verified_at TEXT
);

CREATE TABLE IF NOT EXISTS academy_staff (
  id TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'facilitator')),
  label TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS academy_staff_institution ON academy_staff (institution_id);

CREATE TABLE IF NOT EXISTS academy_invites (
  code_hash TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'facilitator')),
  label TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  used_by TEXT
);

CREATE TABLE IF NOT EXISTS academy_groups (
  id TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL,
  name TEXT NOT NULL,
  programme TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  join_hash TEXT UNIQUE,
  join_expires_at TEXT,
  archived_at TEXT
);
CREATE INDEX IF NOT EXISTS academy_groups_institution ON academy_groups (institution_id);

CREATE TABLE IF NOT EXISTS academy_group_staff (
  group_id TEXT NOT NULL,
  staff_id TEXT NOT NULL,
  PRIMARY KEY (group_id, staff_id)
);

CREATE TABLE IF NOT EXISTS academy_seats (
  id TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL,
  group_id TEXT NOT NULL,
  label TEXT NOT NULL,
  code_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS academy_seats_group ON academy_seats (group_id);

CREATE TABLE IF NOT EXISTS academy_enrollments (
  id TEXT PRIMARY KEY,
  owner_type TEXT NOT NULL CHECK (owner_type IN ('account', 'seat')),
  owner_id TEXT NOT NULL,
  institution_id TEXT,
  group_id TEXT,
  programme TEXT NOT NULL,
  version TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('self', 'guided', 'institution')),
  requirements TEXT NOT NULL,
  label TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS academy_enrollments_owner ON academy_enrollments (owner_type, owner_id);
CREATE INDEX IF NOT EXISTS academy_enrollments_group ON academy_enrollments (group_id);

CREATE TABLE IF NOT EXISTS academy_progress (
  enrollment_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('started', 'done')),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (enrollment_id, item_id)
);

CREATE TABLE IF NOT EXISTS academy_attempts (
  id TEXT PRIMARY KEY,
  enrollment_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('baseline', 'final', 'task')),
  form TEXT NOT NULL,
  started_at TEXT NOT NULL,
  submitted_at TEXT,
  answers TEXT,
  score REAL,
  max REAL,
  percent REAL,
  critical_ok INTEGER,
  passed INTEGER,
  result TEXT
);
CREATE INDEX IF NOT EXISTS academy_attempts_enrollment ON academy_attempts (enrollment_id, kind);

CREATE TABLE IF NOT EXISTS academy_attestations (
  id TEXT PRIMARY KEY,
  enrollment_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('picture-prompts', 'rubric', 'support')),
  by_type TEXT NOT NULL CHECK (by_type IN ('account', 'staff')),
  by_id TEXT NOT NULL,
  detail TEXT NOT NULL,
  met INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  withdrawn_at TEXT
);
CREATE INDEX IF NOT EXISTS academy_attestations_enrollment ON academy_attestations (enrollment_id);

CREATE TABLE IF NOT EXISTS academy_credentials (
  id TEXT PRIMARY KEY,
  enrollment_id TEXT NOT NULL,
  programme TEXT NOT NULL,
  programme_title TEXT NOT NULL,
  audience TEXT NOT NULL,
  credential_type TEXT NOT NULL CHECK (credential_type IN ('achievement', 'completion')),
  route TEXT NOT NULL,
  version TEXT NOT NULL,
  issued_at TEXT NOT NULL,
  -- The calendar dates the certificate shows, where the learner was (their browser's time zone, never stored).
  issued_on TEXT NOT NULL,
  completed_on TEXT NOT NULL,
  name_mode TEXT NOT NULL CHECK (name_mode IN ('stored', 'local')),
  holder_name TEXT,
  name_key TEXT,
  show_name INTEGER NOT NULL DEFAULT 0,
  age_group TEXT,
  verified_by TEXT NOT NULL,
  evidence TEXT NOT NULL,
  environment TEXT NOT NULL CHECK (environment IN ('preview', 'production')),
  status TEXT NOT NULL CHECK (status IN ('valid', 'revoked', 'superseded')),
  status_reason TEXT,
  status_at TEXT,
  superseded_by TEXT
);
CREATE INDEX IF NOT EXISTS academy_credentials_enrollment ON academy_credentials (enrollment_id);
-- One valid credential of each type per enrollment: a repeated request returns the same credential.
CREATE UNIQUE INDEX IF NOT EXISTS academy_credentials_one_valid
  ON academy_credentials (enrollment_id, credential_type) WHERE status = 'valid';
-- Issuance records are immutable. A correction issues a new credential and marks the old one superseded.
CREATE TRIGGER IF NOT EXISTS academy_credentials_immutable
  BEFORE UPDATE OF id, enrollment_id, programme, programme_title, audience, credential_type, route, version, issued_at,
    issued_on, completed_on, name_mode, verified_by, evidence, environment ON academy_credentials
  BEGIN SELECT RAISE(ABORT, 'credential records are immutable'); END;
-- A stored name, and the fingerprint used to check it, can only be erased (a privacy request). A misspelt name is
-- corrected by issuing a new credential.
CREATE TRIGGER IF NOT EXISTS academy_credentials_name_erase_only
  BEFORE UPDATE OF holder_name, name_key ON academy_credentials
  WHEN (NEW.holder_name IS NOT NULL AND NEW.holder_name IS NOT OLD.holder_name)
    OR (NEW.name_key IS NOT NULL AND NEW.name_key IS NOT OLD.name_key)
  BEGIN SELECT RAISE(ABORT, 'a stored name can only be erased; a correction issues a new credential'); END;
CREATE TRIGGER IF NOT EXISTS academy_credentials_status_forward
  BEFORE UPDATE OF status ON academy_credentials
  WHEN OLD.status <> 'valid' AND NEW.status IS NOT OLD.status
  BEGIN SELECT RAISE(ABORT, 'a revoked or superseded credential cannot change status'); END;
CREATE TRIGGER IF NOT EXISTS academy_credentials_no_delete
  BEFORE DELETE ON academy_credentials
  BEGIN SELECT RAISE(ABORT, 'credential records are never deleted'); END;

-- Certificate requests (founder directive, Dec 8, 2026): the learner's full name, an age group, the email address of
-- the adult learner or of the parent or legal guardian (never a child's), and the two separate consents.
CREATE TABLE IF NOT EXISTS academy_certificate_requests (
  id TEXT PRIMARY KEY,
  credential_id TEXT NOT NULL,
  enrollment_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  learner_name TEXT,
  age_group TEXT NOT NULL CHECK (age_group IN ('adult', 'minor')),
  email TEXT,
  email_key TEXT,
  email_role TEXT NOT NULL CHECK (email_role IN ('learner', 'guardian')),
  processing_consent_at TEXT NOT NULL,
  processing_wording TEXT NOT NULL,
  marketing_consent INTEGER NOT NULL DEFAULT 0,
  marketing_wording TEXT,
  marketing_withdrawn_at TEXT,
  delivery TEXT NOT NULL CHECK (delivery IN ('held', 'outbox', 'sent', 'failed', 'link-only')),
  delivered_at TEXT,
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS academy_certificate_requests_credential ON academy_certificate_requests (credential_id);
-- One open request per credential: two requests sent at the same moment create one request and one email.
CREATE UNIQUE INDEX IF NOT EXISTS academy_certificate_requests_open ON academy_certificate_requests (credential_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS academy_certificate_requests_email ON academy_certificate_requests (email_key);

CREATE TABLE IF NOT EXISTS academy_consent_wordings (
  hash TEXT PRIMARY KEY,
  wording TEXT NOT NULL,
  first_used TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS academy_privacy_requests (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('delete', 'withdraw-marketing')),
  credential_id TEXT,
  email_key TEXT,
  status TEXT NOT NULL CHECK (status IN ('done', 'pending', 'no-match')),
  done_at TEXT
);

CREATE TABLE IF NOT EXISTS academy_sessions (
  token_hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('account', 'staff', 'seat')),
  principal_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS academy_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  actor_type TEXT NOT NULL,
  actor_id TEXT,
  institution_id TEXT,
  action TEXT NOT NULL,
  target TEXT,
  detail TEXT
);
CREATE INDEX IF NOT EXISTS academy_audit_institution ON academy_audit (institution_id, at);
