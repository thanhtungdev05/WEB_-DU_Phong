-- 080_user_reportable_ktv_flag.sql
-- Add is_reportable_ktv flag on users to keep full FTEL HR roster records
-- without inflating branch/region KTV reporting denominators.

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS is_reportable_ktv BOOLEAN NOT NULL DEFAULT TRUE;

UPDATE users
   SET is_reportable_ktv = FALSE
 WHERE UPPER(BTRIM(role)) <> 'KTV'
   AND is_reportable_ktv = TRUE;

CREATE INDEX IF NOT EXISTS idx_users_reportable_ktv_active
    ON users (unit_id, region_id)
 WHERE role = 'KTV'
   AND is_terminated = FALSE
   AND is_reportable_ktv = TRUE;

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
       region.business_domain,
       u.is_reportable_ktv
  FROM users u
  LEFT JOIN org_units unit
    ON unit.unit_id = u.unit_id
   AND unit.is_active = TRUE
  LEFT JOIN regions region
    ON region.region_id = unit.region_id
   AND region.is_active = TRUE
 WHERE u.role = 'KTV';
