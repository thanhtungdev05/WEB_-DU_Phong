-- 073: Activate the eighth AX3000S lesson (Mesh ONT AX3000S voi AP AX3000S).
-- Idempotent catalog upsert; no historical assignment or session rows are rewritten.

INSERT INTO lab_catalog (lab_id, device_id, lab_name, sort_order, is_active)
VALUES (
    'LAB_AX3000S_08',
    'DEV_AX3000S',
    'Bài 8 - Cấu hình Mesh ONT AX3000S với AP AX3000S',
    8,
    TRUE
)
ON CONFLICT (lab_id) DO UPDATE
SET device_id = EXCLUDED.device_id,
    lab_name = EXCLUDED.lab_name,
    sort_order = EXCLUDED.sort_order,
    is_active = TRUE,
    updated_at = NOW();
