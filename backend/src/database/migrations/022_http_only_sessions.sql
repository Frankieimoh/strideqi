-- 022: sign-in sessions held in an HttpOnly cookie (agreed 10 November 2026).
-- The browser keeps only a random session key in a cookie that page scripts
-- cannot read; the server keeps its SHA-256 hash here. Short access tokens are
-- issued from it and held in memory only. A session ends when the user signs
-- out, after a period without use, at a fixed maximum length, or when the
-- password changes. Safe to run more than once.

BEGIN;

ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS last_used_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS user_agent varchar(200);

CREATE UNIQUE INDEX IF NOT EXISTS uq_user_sessions_token_hash ON user_sessions (refresh_token_hash);
CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions (user_id) WHERE revoked_at IS NULL;

-- Keep the table small: drop sessions that ended more than 30 days ago.
DELETE FROM user_sessions WHERE coalesce(revoked_at, expires_at) < now() - interval '30 days';

COMMIT;
