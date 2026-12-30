-- 069: Separate manual web access lock from HR roster termination status.
--
-- Web/portal entry is governed by FPT IAM authentication unless an administrator
-- explicitly locks an account via is_access_blocked. HR roster imports continue
-- to manage is_terminated for reporting and privileged role enforcement without
-- locking out valid IAM users or touching is_access_blocked.

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS is_access_blocked BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS access_blocked_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS access_blocked_reason TEXT;

CREATE INDEX IF NOT EXISTS idx_users_access_blocked
    ON users (is_access_blocked)
    WHERE is_access_blocked = TRUE;

COMMENT ON COLUMN users.is_access_blocked IS
    'Manual emergency web access lock managed by administrators; never modified by HR roster imports.';
COMMENT ON COLUMN users.access_blocked_at IS
    'Timestamp when the account was manually locked from accessing the web application.';
COMMENT ON COLUMN users.access_blocked_reason IS
    'Optional administrator note explaining why web access was manually locked.';
