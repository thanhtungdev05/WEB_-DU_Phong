-- 070: Optimize Neon query/index efficiency and stop spurious dashboard cache invalidations.
--
-- Forward-only schema/index/trigger optimization; zero persisted rows are modified.
-- 1. Narrow dashboard_revision_seq triggers on users and timer_sessions so normal
--    IAM logins (last_login_at / iam_profile updates) and in_progress lab starts
--    do not flush cached dashboard reports.
-- 2. Add 5 high-impact partial indexes for dashboard reporting, attempt numbering,
--    and class enrollment joins.
-- 3. Drop 4 strictly verified duplicate/unused legacy indexes to save Neon storage
--    and reduce write amplification.

-- 1. Smart dashboard_revision_seq triggers on users
CREATE OR REPLACE FUNCTION bump_dashboard_revision_on_users_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF EXISTS (
        SELECT 1
          FROM old_rows o
          JOIN new_rows n ON n.user_id = o.user_id
         WHERE o.role IS DISTINCT FROM n.role
            OR o.is_terminated IS DISTINCT FROM n.is_terminated
            OR o.unit_id IS DISTINCT FROM n.unit_id
            OR o.region_id IS DISTINCT FROM n.region_id
            OR o.display_name IS DISTINCT FROM n.display_name
            OR o.email IS DISTINCT FROM n.email
            OR o.employee_id IS DISTINCT FROM n.employee_id
            OR o.class_code IS DISTINCT FROM n.class_code
            OR o.job_title IS DISTINCT FROM n.job_title
    ) THEN
        PERFORM nextval('dashboard_revision_seq');
    END IF;
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_dashboard_revision ON users;
DROP TRIGGER IF EXISTS trg_dashboard_revision_users_ins_del ON users;
DROP TRIGGER IF EXISTS trg_dashboard_revision_users_upd ON users;

CREATE TRIGGER trg_dashboard_revision_users_ins_del
    AFTER INSERT OR DELETE ON users
    FOR EACH STATEMENT
    EXECUTE FUNCTION bump_dashboard_revision();

CREATE TRIGGER trg_dashboard_revision_users_upd
    AFTER UPDATE ON users
    REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows
    FOR EACH STATEMENT
    EXECUTE FUNCTION bump_dashboard_revision_on_users_update();

-- 2. Smart dashboard_revision_seq triggers on timer_sessions
CREATE OR REPLACE FUNCTION bump_dashboard_revision_on_timer_insert()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF EXISTS (
        SELECT 1
          FROM new_rows n
         WHERE NOT COALESCE(n.is_mock, FALSE)
           AND n.status IN ('completed', 'failed')
    ) THEN
        PERFORM nextval('dashboard_revision_seq');
    END IF;
    RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION bump_dashboard_revision_on_timer_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF EXISTS (
        SELECT 1
          FROM new_rows n
         WHERE NOT COALESCE(n.is_mock, FALSE)
           AND n.status IN ('completed', 'failed')
    ) OR EXISTS (
        SELECT 1
          FROM old_rows o
         WHERE NOT COALESCE(o.is_mock, FALSE)
           AND o.status IN ('completed', 'failed')
    ) THEN
        PERFORM nextval('dashboard_revision_seq');
    END IF;
    RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION bump_dashboard_revision_on_timer_delete()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF EXISTS (
        SELECT 1
          FROM old_rows o
         WHERE NOT COALESCE(o.is_mock, FALSE)
           AND o.status IN ('completed', 'failed')
    ) THEN
        PERFORM nextval('dashboard_revision_seq');
    END IF;
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_dashboard_revision ON timer_sessions;
DROP TRIGGER IF EXISTS trg_dashboard_revision_timer_ins ON timer_sessions;
DROP TRIGGER IF EXISTS trg_dashboard_revision_timer_upd ON timer_sessions;
DROP TRIGGER IF EXISTS trg_dashboard_revision_timer_del ON timer_sessions;

CREATE TRIGGER trg_dashboard_revision_timer_ins
    AFTER INSERT ON timer_sessions
    REFERENCING NEW TABLE AS new_rows
    FOR EACH STATEMENT
    EXECUTE FUNCTION bump_dashboard_revision_on_timer_insert();

CREATE TRIGGER trg_dashboard_revision_timer_upd
    AFTER UPDATE ON timer_sessions
    REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows
    FOR EACH STATEMENT
    EXECUTE FUNCTION bump_dashboard_revision_on_timer_update();

CREATE TRIGGER trg_dashboard_revision_timer_del
    AFTER DELETE ON timer_sessions
    REFERENCING OLD TABLE AS old_rows
    FOR EACH STATEMENT
    EXECUTE FUNCTION bump_dashboard_revision_on_timer_delete();

-- 3. Missing partial indexes for hot dashboard & tracking queries
CREATE INDEX IF NOT EXISTS idx_firebase_legacy_ktv_imported_session_email
    ON firebase_legacy_import_events (timer_session_id, LOWER(normalized_email))
    WHERE account_group = 'KTV'
      AND resolution_status = 'imported'
      AND NULLIF(normalized_email, '') IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_timer_sessions_practice_attempt_user
    ON timer_sessions (user_id, lab_id, practice_attempt_no DESC)
    WHERE user_id IS NOT NULL
      AND mode IN ('Thực hành', 'practice');

CREATE INDEX IF NOT EXISTS idx_timer_sessions_practice_attempt_email
    ON timer_sessions (LOWER(email), lab_id, practice_attempt_no DESC)
    WHERE NULLIF(email, '') IS NOT NULL
      AND mode IN ('Thực hành', 'practice');

CREATE INDEX IF NOT EXISTS idx_class_enrollments_active_class_user
    ON class_enrollments (class_id, user_id, valid_to)
    WHERE status = 'active'
      AND is_mock = FALSE;

CREATE INDEX IF NOT EXISTS idx_users_active_ktv_lower_email
    ON users (LOWER(email))
    WHERE role = 'KTV'
      AND is_terminated = FALSE;

-- 4. Drop strictly verified duplicate / obsolete legacy indexes
DROP INDEX IF EXISTS idx_users_employee_id_lookup;
DROP INDEX IF EXISTS idx_users_lower_email;
DROP INDEX IF EXISTS idx_timer_sessions_email_trimmed;
DROP INDEX IF EXISTS idx_users_roster_list;
