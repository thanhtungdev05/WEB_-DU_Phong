-- 078: Activate the seventh ONT AX3000GZV3 lesson (Mesh ONT AX3000GZV3 voi AX3000CV2).
-- Forward-only idempotent catalog upsert keeping LAB_AX3000GZV3_01..06 active;
-- no historical assignment or session rows are rewritten or deleted.

INSERT INTO lab_catalog (lab_id, device_id, lab_name, sort_order, is_active)
VALUES (
    'LAB_AX3000GZV3_07',
    'DEV_AX3000GZV3',
    'Bài 7 - Cấu hình Mesh ONT AX3000GZV3 với AX3000CV2',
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
               AND lab.lab_id = 'LAB_AX3000GZV3_07'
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
