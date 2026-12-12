-- Visitor observability schema (Cloudflare D1 / SQLite).
-- All timestamps are UTC ISO-8601 strings. Raw IPs are never stored.

CREATE TABLE IF NOT EXISTS visitors (
  id          TEXT PRIMARY KEY,          -- random UUID from the browser (localStorage)
  first_seen  TEXT NOT NULL,
  last_seen   TEXT NOT NULL,
  sessions    INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS sessions (
  id               TEXT PRIMARY KEY,     -- random UUID, new after 30 min inactivity
  visitor_id       TEXT NOT NULL,
  started_at       TEXT NOT NULL,
  last_seen        TEXT NOT NULL,
  landing_path     TEXT NOT NULL,
  referrer         TEXT,                 -- cleaned: domain + path, no query string
  referrer_domain  TEXT,
  referrer_source  TEXT,                 -- label: LinkedIn, Google, GitHub, ... or the domain
  utm_source       TEXT,
  country          TEXT,
  city             TEXT,
  region           TEXT,
  timezone         TEXT,
  device           TEXT,
  browser          TEXT,
  os               TEXT,
  repeat_visitor   INTEGER NOT NULL DEFAULT 0,  -- visitor seen before
  returning_recent INTEGER NOT NULL DEFAULT 0,  -- previous session within 7 days
  pageviews        INTEGER NOT NULL DEFAULT 0,
  project_views    INTEGER NOT NULL DEFAULT 0,  -- project link clicks + project page views
  max_scroll       INTEGER NOT NULL DEFAULT 0,  -- percent
  visible_ms       INTEGER NOT NULL DEFAULT 0,
  engaged          INTEGER NOT NULL DEFAULT 0,  -- visible >= 3s at least once
  resume_download  INTEGER NOT NULL DEFAULT 0,
  linkedin_click   INTEGER NOT NULL DEFAULT 0,
  github_click     INTEGER NOT NULL DEFAULT 0,
  contact_submit   INTEGER NOT NULL DEFAULT 0,
  intent_score     INTEGER NOT NULL DEFAULT 0,
  high_intent      INTEGER NOT NULL DEFAULT 0,
  alerted          INTEGER NOT NULL DEFAULT 0,  -- visit alert sent (or rolled into digest)
  intent_alerted   TEXT NOT NULL DEFAULT ''     -- comma list of high-intent actions already alerted
);
CREATE INDEX IF NOT EXISTS idx_sessions_started ON sessions (started_at);

CREATE TABLE IF NOT EXISTS events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  ts          TEXT NOT NULL,
  session_id  TEXT NOT NULL,
  type        TEXT NOT NULL,               -- pageview | engaged | engagement | click | contact_submit
  path        TEXT,
  target      TEXT,                        -- click target (resume_download, github, linkedin, project_link:<name>, email)
  value       INTEGER                      -- visible ms / scroll % where relevant
);
CREATE INDEX IF NOT EXISTS idx_events_ts ON events (ts);
CREATE INDEX IF NOT EXISTS idx_events_session ON events (session_id);

-- Generic counters for quotas and caps. Keys start with the period so cleanup is a
-- simple range delete: "2026-12-12|ingest", "2026-12-12T09|alerts", "2026-12-12|alerts".
CREATE TABLE IF NOT EXISTS counters (
  key    TEXT PRIMARY KEY,
  value  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS alerts_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  ts          TEXT NOT NULL,
  session_id  TEXT,
  kind        TEXT NOT NULL,               -- visit | intent | contact | digest | cap_notice | test
  channel     TEXT NOT NULL,               -- email | telegram | none
  ok          INTEGER NOT NULL,
  error       TEXT
);
CREATE INDEX IF NOT EXISTS idx_alerts_ts ON alerts_log (ts);

CREATE TABLE IF NOT EXISTS errors_log (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  ts       TEXT NOT NULL,
  source   TEXT NOT NULL,
  message  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_errors_ts ON errors_log (ts);

-- Aggregates kept after detailed rows are deleted by retention.
CREATE TABLE IF NOT EXISTS daily_stats (
  day        TEXT PRIMARY KEY,             -- YYYY-MM-DD (UTC)
  sessions   INTEGER NOT NULL DEFAULT 0,
  visitors   INTEGER NOT NULL DEFAULT 0,
  pageviews  INTEGER NOT NULL DEFAULT 0
);

-- Contact form submissions (Phase 7).
CREATE TABLE IF NOT EXISTS messages (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  ts          TEXT NOT NULL,
  session_id  TEXT,
  name        TEXT NOT NULL,
  email       TEXT NOT NULL,
  message     TEXT NOT NULL,
  country     TEXT
);
CREATE INDEX IF NOT EXISTS idx_messages_ts ON messages (ts);
