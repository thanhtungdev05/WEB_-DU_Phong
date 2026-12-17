-- 072_rbac_roles_and_scopes.sql
-- Expand RBAC to 5 roles (SUPER_ADMIN, ADMIN, ADMIN_FTC, ADMIN_BRANCH, KTV),
-- migrate DEV -> SUPER_ADMIN and ADMIN_SOC -> ADMIN_BRANCH,
-- add business_domain to regions, add user_admin_scopes for branch/SOC scoping,
-- and add ownership/soft-delete columns to training_classes.

-- 1. Extend roles table with capability & data_scope flags
ALTER TABLE roles
    ADD COLUMN IF NOT EXISTS data_scope VARCHAR(16) NOT NULL DEFAULT 'SELF',
    ADD COLUMN IF NOT EXISTS can_manage_database BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS can_create_roster BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS can_edit_roster BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS can_delete_roster BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS can_view_roster BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS can_create_classes BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS can_edit_classes BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS can_delete_classes BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS can_view_classes BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS can_view_dashboard BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS can_practice_devices BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS can_view_personal_dashboard BOOLEAN NOT NULL DEFAULT TRUE;

-- Drop legacy role CHECK constraints safely on roles, users, and user_role_audit_logs
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN (
        SELECT conname
          FROM pg_constraint
         WHERE conrelid = 'roles'::regclass
           AND contype = 'c'
    ) LOOP
        EXECUTE format('ALTER TABLE roles DROP CONSTRAINT IF EXISTS %I', r.conname);
    END LOOP;

    FOR r IN (
        SELECT conname
          FROM pg_constraint
         WHERE conrelid = 'users'::regclass
           AND contype = 'c'
           AND pg_get_constraintdef(oid) ~* '\yrole\y'
    ) LOOP
        EXECUTE format('ALTER TABLE users DROP CONSTRAINT IF EXISTS %I', r.conname);
    END LOOP;

    IF to_regclass('public.user_role_audit_logs') IS NOT NULL THEN
        FOR r IN (
            SELECT conname
              FROM pg_constraint
             WHERE conrelid = 'user_role_audit_logs'::regclass
               AND contype = 'c'
               AND pg_get_constraintdef(oid) ~* '(old_role|new_role)'
        ) LOOP
            EXECUTE format('ALTER TABLE user_role_audit_logs DROP CONSTRAINT IF EXISTS %I', r.conname);
        END LOOP;
    END IF;
END $$;

-- 2. Seed SUPER_ADMIN and migrate legacy DEV -> SUPER_ADMIN cleanly
INSERT INTO roles (
    role_code,
    role_name,
    is_admin,
    can_export_reports,
    sort_order,
    data_scope,
    can_manage_database,
    can_create_roster,
    can_edit_roster,
    can_delete_roster,
    can_view_roster,
    can_create_classes,
    can_edit_classes,
    can_delete_classes,
    can_view_classes,
    can_view_dashboard,
    can_practice_devices,
    can_view_personal_dashboard
) VALUES (
    'SUPER_ADMIN',
    'SuperAdmin',
    TRUE,
    TRUE,
    1,
    'ALL',
    TRUE,
    TRUE,
    TRUE,
    TRUE,
    TRUE,
    TRUE,
    TRUE,
    TRUE,
    TRUE,
    TRUE,
    TRUE,
    TRUE
)
ON CONFLICT (role_code) DO UPDATE SET
    role_name = EXCLUDED.role_name,
    is_admin = EXCLUDED.is_admin,
    can_export_reports = EXCLUDED.can_export_reports,
    sort_order = EXCLUDED.sort_order,
    data_scope = EXCLUDED.data_scope,
    can_manage_database = EXCLUDED.can_manage_database,
    can_create_roster = EXCLUDED.can_create_roster,
    can_edit_roster = EXCLUDED.can_edit_roster,
    can_delete_roster = EXCLUDED.can_delete_roster,
    can_view_roster = EXCLUDED.can_view_roster,
    can_create_classes = EXCLUDED.can_create_classes,
    can_edit_classes = EXCLUDED.can_edit_classes,
    can_delete_classes = EXCLUDED.can_delete_classes,
    can_view_classes = EXCLUDED.can_view_classes,
    can_view_dashboard = EXCLUDED.can_view_dashboard,
    can_practice_devices = EXCLUDED.can_practice_devices,
    can_view_personal_dashboard = EXCLUDED.can_view_personal_dashboard;

UPDATE users
   SET role = 'SUPER_ADMIN',
       updated_at = NOW()
 WHERE UPPER(role) = 'DEV';

DO $$
BEGIN
    IF to_regclass('public.user_role_audit_logs') IS NOT NULL THEN
        UPDATE user_role_audit_logs
           SET old_role = 'SUPER_ADMIN'
         WHERE UPPER(old_role) = 'DEV';

        UPDATE user_role_audit_logs
           SET new_role = 'SUPER_ADMIN'
         WHERE UPPER(new_role) = 'DEV';
    END IF;
END $$;

DELETE FROM roles WHERE UPPER(role_code) = 'DEV';

-- 3. Upsert canonical 5 roles matching the RBAC permission matrix
-- Also migrate any ADMIN_SOC rows to ADMIN_BRANCH ('Admin - Chi nhánh / SOC') before applying constraints.
INSERT INTO roles (
    role_code,
    role_name,
    is_admin,
    can_export_reports,
    sort_order,
    data_scope,
    can_manage_database,
    can_create_roster,
    can_edit_roster,
    can_delete_roster,
    can_view_roster,
    can_create_classes,
    can_edit_classes,
    can_delete_classes,
    can_view_classes,
    can_view_dashboard,
    can_practice_devices,
    can_view_personal_dashboard
) VALUES
    ('ADMIN',        'Admin',                    TRUE,  TRUE, 2, 'ALL',    FALSE, TRUE,  TRUE,  TRUE,  TRUE,  TRUE,  TRUE,  TRUE,  TRUE,  TRUE,  TRUE, TRUE),
    ('ADMIN_FTC',    'Admin - FTC (Giảng viên)', TRUE,  TRUE, 3, 'ALL',    FALSE, FALSE, FALSE, FALSE, TRUE,  TRUE,  TRUE,  TRUE,  TRUE,  TRUE,  TRUE, TRUE),
    ('ADMIN_BRANCH', 'Admin - Chi nhánh / SOC',  TRUE,  TRUE, 4, 'BRANCH', FALSE, FALSE, FALSE, FALSE, TRUE,  TRUE,  TRUE,  TRUE,  TRUE,  TRUE,  TRUE, TRUE),
    ('KTV',          'User (KTV TINPNC/SOC)',    FALSE, FALSE, 5, 'SELF',  FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, TRUE, TRUE)
ON CONFLICT (role_code) DO UPDATE SET
    role_name = EXCLUDED.role_name,
    is_admin = EXCLUDED.is_admin,
    can_export_reports = EXCLUDED.can_export_reports,
    sort_order = EXCLUDED.sort_order,
    data_scope = EXCLUDED.data_scope,
    can_manage_database = EXCLUDED.can_manage_database,
    can_create_roster = EXCLUDED.can_create_roster,
    can_edit_roster = EXCLUDED.can_edit_roster,
    can_delete_roster = EXCLUDED.can_delete_roster,
    can_view_roster = EXCLUDED.can_view_roster,
    can_create_classes = EXCLUDED.can_create_classes,
    can_edit_classes = EXCLUDED.can_edit_classes,
    can_delete_classes = EXCLUDED.can_delete_classes,
    can_view_classes = EXCLUDED.can_view_classes,
    can_view_dashboard = EXCLUDED.can_view_dashboard,
    can_practice_devices = EXCLUDED.can_practice_devices,
    can_view_personal_dashboard = EXCLUDED.can_view_personal_dashboard;

UPDATE users
   SET role = 'ADMIN_BRANCH',
       updated_at = NOW()
 WHERE UPPER(role) = 'ADMIN_SOC';

DO $$
BEGIN
    IF to_regclass('public.user_role_audit_logs') IS NOT NULL THEN
        UPDATE user_role_audit_logs
           SET old_role = 'ADMIN_BRANCH'
         WHERE UPPER(old_role) = 'ADMIN_SOC';

        UPDATE user_role_audit_logs
           SET new_role = 'ADMIN_BRANCH'
         WHERE UPPER(new_role) = 'ADMIN_SOC';
    END IF;
END $$;

DELETE FROM roles WHERE UPPER(role_code) = 'ADMIN_SOC';

ALTER TABLE roles
    ADD CONSTRAINT roles_role_code_check
    CHECK (role_code IN ('SUPER_ADMIN', 'ADMIN', 'ADMIN_FTC', 'ADMIN_BRANCH', 'KTV')),
    ADD CONSTRAINT roles_data_scope_check
    CHECK (data_scope IN ('ALL', 'TINPNC', 'BRANCH', 'SELF'));

DO $$
BEGIN
    IF to_regclass('public.user_role_audit_logs') IS NOT NULL THEN
        ALTER TABLE user_role_audit_logs
            ADD CONSTRAINT user_role_audit_logs_old_role_check CHECK (BTRIM(old_role) <> ''),
            ADD CONSTRAINT user_role_audit_logs_new_role_check CHECK (BTRIM(new_role) <> '');
    END IF;
END $$;

-- 4. Add business_domain to regions and append to v_ktv_directory
ALTER TABLE regions
    ADD COLUMN IF NOT EXISTS business_domain VARCHAR(16) NOT NULL DEFAULT 'TINPNC';

DO $$
BEGIN
    ALTER TABLE regions DROP CONSTRAINT IF EXISTS regions_business_domain_check;
    ALTER TABLE regions
        ADD CONSTRAINT regions_business_domain_check
        CHECK (business_domain IN ('TINPNC', 'SOC'));
END $$;

UPDATE regions
   SET business_domain = 'SOC',
       updated_at = NOW()
 WHERE UPPER(region_code) IN ('SOC', 'TSOC', 'PSOC');

UPDATE regions
   SET business_domain = 'TINPNC',
       updated_at = NOW()
 WHERE UPPER(region_code) NOT IN ('SOC', 'TSOC', 'PSOC');

CREATE OR REPLACE VIEW v_ktv_directory AS
SELECT u.user_id,
       u.email,
       u.display_name,
       u.role,
       u.last_login_at,
       u.iam_profile,
       u.employee_id,
       u.job_title,
       u.training_start_date,
       u.training_end_date,
       u.class_code,
       u.is_terminated,
       u.termination_date,
       u.termination_reason,
       CAST(unit.unit_code AS VARCHAR(50)) AS unit_code,
       unit.unit_name,
       region.region_id,
       CAST(region.region_code AS VARCHAR) AS region_code,
       region.region_name,
       COALESCE(region.dashboard_group, region.region_name) AS dashboard_region,
       region.dashboard_group,
       unit.unit_name AS branch_name,
       u.region_code AS source_region_code,
       u.dashboard_region AS source_dashboard_region,
       u.employee_source,
       u.employee_seed_batch,
       u.employee_synced_at,
       u.created_at,
       u.updated_at,
       (unit.unit_id IS NOT NULL AND region.region_id IS NOT NULL) AS location_assigned,
       unit.unit_id,
       region.business_domain
  FROM users u
  LEFT JOIN org_units unit
    ON unit.unit_id = u.unit_id
   AND unit.is_active = TRUE
  LEFT JOIN regions region
    ON region.region_id = unit.region_id
   AND region.is_active = TRUE
 WHERE u.role = 'KTV';

-- 5. Create user_admin_scopes for ADMIN_BRANCH (1/many org_units or regions across TINPNC or SOC)
CREATE TABLE IF NOT EXISTS user_admin_scopes (
    scope_id BIGSERIAL PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    scope_type VARCHAR(16) NOT NULL CHECK (scope_type IN ('REGION', 'UNIT')),
    region_id UUID NULL REFERENCES regions(region_id) ON DELETE CASCADE,
    unit_id UUID NULL REFERENCES org_units(unit_id) ON DELETE CASCADE,
    created_by UUID NULL REFERENCES users(user_id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT user_admin_scopes_target_check CHECK (
        (scope_type = 'REGION' AND region_id IS NOT NULL AND unit_id IS NULL)
        OR
        (scope_type = 'UNIT' AND unit_id IS NOT NULL)
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_user_admin_scopes_user_region
    ON user_admin_scopes (user_id, region_id)
 WHERE scope_type = 'REGION' AND region_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_user_admin_scopes_user_unit
    ON user_admin_scopes (user_id, unit_id)
 WHERE scope_type = 'UNIT' AND unit_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_user_admin_scopes_user_id
    ON user_admin_scopes (user_id);

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'bump_dashboard_revision') THEN
        DROP TRIGGER IF EXISTS trg_user_admin_scopes_dashboard_revision ON user_admin_scopes;
        CREATE TRIGGER trg_user_admin_scopes_dashboard_revision
            AFTER INSERT OR UPDATE OR DELETE ON user_admin_scopes
            FOR EACH STATEMENT EXECUTE FUNCTION bump_dashboard_revision();
    END IF;
END $$;

-- 6. Extend training_classes for ownership scoping & soft delete
ALTER TABLE training_classes
    ADD COLUMN IF NOT EXISTS owner_domain VARCHAR(16) NOT NULL DEFAULT 'ALL',
    ADD COLUMN IF NOT EXISTS owner_region_id UUID NULL REFERENCES regions(region_id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS owner_unit_id UUID NULL REFERENCES org_units(unit_id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS deleted_by UUID NULL REFERENCES users(user_id) ON DELETE SET NULL;

DO $$
BEGIN
    ALTER TABLE training_classes DROP CONSTRAINT IF EXISTS training_classes_owner_domain_check;
    ALTER TABLE training_classes
        ADD CONSTRAINT training_classes_owner_domain_check
        CHECK (owner_domain IN ('ALL', 'TINPNC', 'BRANCH'));
END $$;

CREATE INDEX IF NOT EXISTS idx_training_classes_active
    ON training_classes (status, deleted_at)
 WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_training_classes_owner_scope
    ON training_classes (owner_domain, owner_region_id, owner_unit_id)
 WHERE deleted_at IS NULL;
