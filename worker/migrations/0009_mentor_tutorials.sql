-- Mentor: Show Me How: learning sessions, tutorial render jobs, video allocations and feedback (founder directive
-- "Mentor: Show Me How", Fri Dec 18, 2026; worker/academy/tutorials.js; docs/36).
-- PREPARED, NOT APPLIED to any Cloudflare database. Rollback: tools/migrations-rollback/0009_mentor_tutorials.down.sql.
-- No free text from the learner is stored here except an optional note on a report, which the page asks them to keep
-- free of personal details. A session holds only the learner's multiple-choice answers.

-- One row per learning session: the plan, its version and the learner's answers. Owned by one account.
CREATE TABLE IF NOT EXISTS tutorial_sessions (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  tutorial_id TEXT NOT NULL,
  plan_version TEXT NOT NULL,
  plan_sha256 TEXT NOT NULL,
  context TEXT NOT NULL,              -- JSON of intake answer ids, e.g. {"who":"grandchild","channel":"call",...}
  walk_step INTEGER NOT NULL DEFAULT 0,
  walk_log TEXT NOT NULL DEFAULT '[]', -- JSON list of {step, answer, at}: what the learner reported seeing
  outcome TEXT,                       -- helped | not-yet: only ever what the learner said
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS tutorial_sessions_account ON tutorial_sessions (account_id, created_at);

-- One row per render job. state moves only forward: queued -> generating -> rendering -> ready, or to failed or
-- canceled from any earlier state. allocation is the learner's video allowance: reserved when the job is created,
-- counted once when the checked video is ready, released if it fails or is cancelled.
CREATE TABLE IF NOT EXISTS tutorial_jobs (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  period_start TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('queued', 'generating', 'rendering', 'ready', 'failed', 'canceled')),
  allocation TEXT NOT NULL CHECK (allocation IN ('reserved', 'counted', 'released')),
  progress INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  lease_until TEXT,
  worker TEXT,
  error TEXT,                         -- a code only, never learner text
  output_kind TEXT,                   -- e.g. timed-visual-video (MP4, captions, transcript; no narration)
  manifest TEXT,                      -- JSON: the timeline the video was rendered from (steps, captions, chapters)
  checks TEXT,                        -- JSON: the output checks and their results
  video_key TEXT,
  captions_key TEXT,
  video_bytes INTEGER,
  video_seconds REAL,
  render_ms INTEGER,                  -- compute time actually spent, including failed attempts
  cost_minor INTEGER,                 -- null: no paid provider is used, cost unknown
  test INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT,
  UNIQUE (account_id, request_id)
);
CREATE INDEX IF NOT EXISTS tutorial_jobs_queue ON tutorial_jobs (state, created_at);
CREATE INDEX IF NOT EXISTS tutorial_jobs_account ON tutorial_jobs (account_id, period_start, allocation);

-- Feedback and reports of misleading content, for a human to read. No account id is kept.
CREATE TABLE IF NOT EXISTS tutorial_feedback (
  id TEXT PRIMARY KEY,
  tutorial_id TEXT NOT NULL,
  plan_version TEXT NOT NULL,
  step_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('helped', 'not-yet', 'still-stuck', 'report')),
  reason TEXT,                        -- a fixed code for reports: wrong-step, unclear, out-of-date, unsafe, other
  note TEXT,                          -- optional, at most 500 characters
  status TEXT NOT NULL DEFAULT 'new', -- new | reviewed | corrected
  test INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

-- Aggregate daily counts for the owner and the HQ (no account, no text).
CREATE TABLE IF NOT EXISTS tutorial_daily (
  day TEXT NOT NULL,
  event TEXT NOT NULL,
  tutorial_id TEXT NOT NULL,
  test INTEGER NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, event, tutorial_id, test)
);

-- Rendering spend, apart from Mentor's text spend. period is 'd:YYYY-MM-DD' (UTC) or 'm:YYYY-MM'.
CREATE TABLE IF NOT EXISTS tutorial_spend (
  period TEXT PRIMARY KEY,
  jobs INTEGER NOT NULL DEFAULT 0,
  cost_minor INTEGER NOT NULL DEFAULT 0
);

-- The owner's pause switch for rendering, apart from Mentor's.
CREATE TABLE IF NOT EXISTS tutorial_control (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  paused INTEGER NOT NULL DEFAULT 0,
  reason TEXT,
  changed_at TEXT
);
INSERT OR IGNORE INTO tutorial_control (id, paused) VALUES (1, 0);
