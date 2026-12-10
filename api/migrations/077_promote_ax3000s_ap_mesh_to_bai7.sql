-- 077: Promote ONT AX3000S + AP AX3000S Mesh lab from Bai 8 (LAB_AX3000S_08)
-- to Bai 7 (LAB_AX3000S_07), hiding the incompatible AX3000S + AX3000CV2 entry.
-- Forward-only idempotent catalog update; preserves all historical sessions and assignments.

UPDATE lab_catalog
   SET is_active = FALSE,
       updated_at = NOW()
 WHERE device_id = 'DEV_AX3000S'
   AND lab_id = 'LAB_AX3000S_08'
   AND is_active = TRUE;

INSERT INTO lab_catalog (lab_id, device_id, lab_name, sort_order, is_active)
VALUES (
    'LAB_AX3000S_07',
    'DEV_AX3000S',
    'Bài 7 - Cấu hình Mesh ONT AX3000S với AP AX3000S',
    7,
    TRUE
)
ON CONFLICT (lab_id) DO UPDATE
SET device_id = EXCLUDED.device_id,
    lab_name = EXCLUDED.lab_name,
    sort_order = EXCLUDED.sort_order,
    is_active = TRUE,
    updated_at = NOW();

DO $migration$
BEGIN
    IF to_regclass('public.curricula') IS NOT NULL
       AND to_regclass('public.curriculum_labs') IS NOT NULL THEN
        EXECUTE $sql$
            INSERT INTO curriculum_labs (
                curriculum_id,
                lab_id,
                required_mode,
                is_required,
                sort_order,
                passing_score,
                created_at,
                updated_at
            )
            SELECT curriculum.curriculum_id,
                   lab.lab_id,
                   'practice',
                   TRUE,
                   (device.sort_order * 100) + lab.sort_order,
                   NULL,
                   NOW(),
                   NOW()
              FROM curricula curriculum
             CROSS JOIN lab_catalog lab
              JOIN device_catalog device ON device.device_id = lab.device_id
             WHERE curriculum.status = 'active'
               AND lab.lab_id = 'LAB_AX3000S_07'
               AND lab.is_active = TRUE
               AND device.is_active = TRUE
            ON CONFLICT (curriculum_id, lab_id, required_mode) DO UPDATE
            SET is_required = TRUE,
                sort_order = EXCLUDED.sort_order,
                passing_score = NULL,
                updated_at = NOW()
        $sql$;
    END IF;
END
$migration$;
