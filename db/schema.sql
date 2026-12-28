-- STREAM X — Supabase / PostgreSQL schema.
-- Money is BIGINT paise (₹1 = 100). Timestamps are BIGINT ms epoch.
-- Idempotent: safe to re-run.

CREATE TABLE IF NOT EXISTS schema_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
INSERT INTO schema_meta (key, value) VALUES ('version', '2')
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;

CREATE TABLE IF NOT EXISTS users (
  id                TEXT PRIMARY KEY,
  email             TEXT NOT NULL UNIQUE,
  name              TEXT NOT NULL,
  password_hash     TEXT NOT NULL,
  role              TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
  avatar            INTEGER NOT NULL DEFAULT 0,
  upi_id            TEXT,
  country           TEXT NOT NULL DEFAULT 'IN',
  cohort            TEXT NOT NULL DEFAULT 'Standard' CHECK (cohort IN ('Standard','Creator','QA')),
  device            TEXT NOT NULL DEFAULT 'Web',
  status            TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  susp_reason       TEXT,
  susp_note         TEXT,
  susp_at           BIGINT,
  susp_until        BIGINT,
  susp_by           TEXT,
  notes             TEXT NOT NULL DEFAULT '',
  risk_score        INTEGER NOT NULL DEFAULT 0,
  created_at        BIGINT NOT NULL,
  last_active_at    BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_users_status ON users(status);
CREATE INDEX IF NOT EXISTS idx_users_active ON users(last_active_at DESC);

CREATE TABLE IF NOT EXISTS auth_sessions (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf_token  TEXT NOT NULL,
  ip          TEXT,
  user_agent  TEXT,
  created_at  BIGINT NOT NULL,
  expires_at  BIGINT NOT NULL,
  revoked_at  BIGINT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON auth_sessions(user_id);

CREATE TABLE IF NOT EXISTS wallets (
  user_id          TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  available_paise  BIGINT NOT NULL DEFAULT 0,
  pending_paise    BIGINT NOT NULL DEFAULT 0,
  lifetime_paise   BIGINT NOT NULL DEFAULT 0,
  withdrawn_paise  BIGINT NOT NULL DEFAULT 0,
  reserved_paise   BIGINT NOT NULL DEFAULT 0,
  updated_at       BIGINT NOT NULL
);

-- Append-only source of truth. Wallet balances are folded from this table.
CREATE TABLE IF NOT EXISTS ledger (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type          TEXT NOT NULL CHECK (type IN ('video','ad','bonus','withdrawal','reversal')),
  amount_paise  BIGINT NOT NULL CHECK (amount_paise > 0),
  status        TEXT NOT NULL CHECK (status IN ('pending','completed','processing','failed','reversed')),
  description   TEXT NOT NULL,
  meta_json     TEXT NOT NULL DEFAULT '{}',
  session_id    TEXT,
  created_at    BIGINT NOT NULL,
  release_at    BIGINT,
  released_at   BIGINT,
  decided_at    BIGINT
);
CREATE INDEX IF NOT EXISTS idx_ledger_user_time ON ledger(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_due ON ledger(status, release_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ledger_session ON ledger(session_id) WHERE session_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS videos (
  id               TEXT PRIMARY KEY,
  title            TEXT NOT NULL,
  category         TEXT NOT NULL,
  duration_seconds INTEGER NOT NULL CHECK (duration_seconds BETWEEN 5 AND 7200),
  theme            TEXT NOT NULL DEFAULT 'aurora',
  seed             INTEGER NOT NULL DEFAULT 1,
  source_url       TEXT,
  poster_url       TEXT,
  description      TEXT NOT NULL DEFAULT '',
  reward_paise     BIGINT,
  enabled          BOOLEAN NOT NULL DEFAULT TRUE,
  views            INTEGER NOT NULL DEFAULT 0,
  sort_order       INTEGER NOT NULL DEFAULT 0,
  created_at       BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS ads (
  id               TEXT PRIMARY KEY,
  advertiser       TEXT NOT NULL,
  tagline          TEXT NOT NULL DEFAULT '',
  duration_seconds INTEGER NOT NULL CHECK (duration_seconds BETWEEN 5 AND 120),
  hue              INTEGER NOT NULL DEFAULT 150,
  pattern          TEXT NOT NULL DEFAULT 'waves',
  creative_type    TEXT NOT NULL DEFAULT 'generated' CHECK (creative_type IN ('generated','image','video')),
  creative_url     TEXT,
  destination_url  TEXT,
  reward_paise     BIGINT,
  enabled          BOOLEAN NOT NULL DEFAULT TRUE,
  start_date       TEXT,
  end_date         TEXT,
  created_at       BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS watch_sessions (
  id               TEXT PRIMARY KEY,
  user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind             TEXT NOT NULL CHECK (kind IN ('video','ad')),
  content_id       TEXT NOT NULL,
  title            TEXT NOT NULL,
  duration_ms      BIGINT NOT NULL,
  required_ms      BIGINT NOT NULL,
  reward_paise     BIGINT NOT NULL,
  frontier_ms      BIGINT NOT NULL DEFAULT 0,
  started_at       BIGINT NOT NULL,
  last_heartbeat   BIGINT NOT NULL,
  completed_at     BIGINT,
  credited_at      BIGINT,
  status           TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','credited','abandoned'))
);
CREATE INDEX IF NOT EXISTS idx_watch_user ON watch_sessions(user_id, started_at DESC);

CREATE TABLE IF NOT EXISTS daily_counters (
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day         TEXT NOT NULL,
  video_count INTEGER NOT NULL DEFAULT 0,
  ad_count    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);

CREATE TABLE IF NOT EXISTS daily_claims (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day        TEXT NOT NULL,
  kind       TEXT NOT NULL,
  content_id TEXT NOT NULL,
  PRIMARY KEY (user_id, day, kind, content_id)
);

CREATE TABLE IF NOT EXISTS withdrawals (
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ledger_id       TEXT NOT NULL REFERENCES ledger(id),
  amount_paise    BIGINT NOT NULL CHECK (amount_paise > 0),
  upi_id          TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'processing' CHECK (status IN ('processing','approved','rejected')),
  reason          TEXT,
  idempotency_key TEXT UNIQUE,
  created_at      BIGINT NOT NULL,
  decided_at      BIGINT,
  decided_by      TEXT
);
CREATE INDEX IF NOT EXISTS idx_wd_status ON withdrawals(status, created_at DESC);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id          TEXT PRIMARY KEY,
  actor_id    TEXT,
  actor_name  TEXT,
  action      TEXT NOT NULL,
  target_type TEXT,
  target_id   TEXT,
  detail_json TEXT NOT NULL DEFAULT '{}',
  created_at  BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_target ON audit_log(target_type, target_id, created_at DESC);

-- ── Lock down the Supabase Data API ────────────────────────────────────────
-- The Express server connects as the table owner and bypasses RLS. Enabling
-- RLS with NO policies means the anon / authenticated Supabase API roles get
-- zero access, so a leaked anon key cannot read wallets or password hashes.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['users','auth_sessions','wallets','ledger','videos','ads',
                           'watch_sessions','daily_counters','daily_claims',
                           'withdrawals','settings','audit_log','schema_meta']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', t);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE format('REVOKE ALL ON public.%I FROM authenticated', t);
    END IF;
  END LOOP;
END $$;
