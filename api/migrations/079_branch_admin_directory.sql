-- 079_branch_admin_directory.sql
-- Add directory view/edit capabilities to roles and create branch_admin_directory
-- for managing Branch Admin / SOC contacts and syncing HR roster role assignments.

ALTER TABLE roles
    ADD COLUMN IF NOT EXISTS can_view_directory BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS can_edit_directory BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE roles
   SET can_view_directory = CASE
           WHEN role_code IN ('SUPER_ADMIN', 'ADMIN', 'ADMIN_FTC') THEN TRUE
           ELSE FALSE
       END,
       can_edit_directory = CASE
           WHEN role_code IN ('SUPER_ADMIN', 'ADMIN') THEN TRUE
           ELSE FALSE
       END;

CREATE TABLE IF NOT EXISTS branch_admin_directory (
    directory_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    external_id VARCHAR(64),
    branch_code VARCHAR(64) NOT NULL,
    full_name VARCHAR(255) NOT NULL,
    job_title VARCHAR(255),
    email VARCHAR(255) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    source VARCHAR(32) NOT NULL DEFAULT 'manual'
        CHECK (source IN ('directory_import', 'roster_import', 'manual')),
    user_id UUID REFERENCES users(user_id) ON DELETE SET NULL,
    created_by UUID REFERENCES users(user_id) ON DELETE SET NULL,
    updated_by UUID REFERENCES users(user_id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_branch_admin_directory_email_branch
    ON branch_admin_directory (LOWER(email), UPPER(branch_code));

CREATE INDEX IF NOT EXISTS idx_branch_admin_directory_branch_active
    ON branch_admin_directory (UPPER(branch_code), is_active);

CREATE INDEX IF NOT EXISTS idx_branch_admin_directory_user_id
    ON branch_admin_directory (user_id);
