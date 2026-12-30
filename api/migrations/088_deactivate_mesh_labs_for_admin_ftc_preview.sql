-- 088: Deactivate all Mesh topology labs in lab_catalog for Admin - FTC+ preview only.
-- Forward-only idempotent catalog update; preserves all historical timer_sessions,
-- user_progress, curriculum_labs, and lab_assignments rows without deleting data.
-- KTV and ADMIN_BRANCH accounts only see active non-Mesh labs; ADMIN_FTC, ADMIN,
-- and SUPER_ADMIN can still preview Mesh labs via server-side RBAC in the API/dispatcher.

UPDATE lab_catalog
   SET is_active = FALSE,
       updated_at = NOW()
 WHERE lab_id IN (
     'LAB_AX3000CV2_07',
     'LAB_AX3000HV2_07',
     'LAB_AX3000HV2_08',
     'LAB_AX3000S_07',
     'LAB_AX3000S_08',
     'LAB_BE12000_07',
     'LAB_ONT_BE6500C_07',
     'LAB_AX3000GZV3_07'
 )
   AND is_active = TRUE;
