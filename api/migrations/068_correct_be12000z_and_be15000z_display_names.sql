-- 068: Correct ONT BE1200Z and AP BE1500Z display names to ONT BE12000Z and AP BE15000Z.
-- Migration 058 has already been applied in production and must remain immutable.
-- Stable device_id and lab_id values are intentionally preserved.
-- Forward-only, idempotent updates to catalog and historical timer session labels.

-- Guard against any inactive legacy row holding the target unique device_name.
UPDATE device_catalog
   SET device_name = device_name || ' (legacy ' || device_id || ')',
       updated_at = NOW()
 WHERE device_id <> 'DEV_BE12000'
   AND device_name = 'ONT BE12000Z'
   AND is_active = FALSE;

UPDATE device_catalog
   SET device_name = device_name || ' (legacy ' || device_id || ')',
       updated_at = NOW()
 WHERE device_id <> 'DEV_BE15000'
   AND device_name = 'AP BE15000Z'
   AND is_active = FALSE;

UPDATE device_catalog
   SET device_name = 'ONT BE12000Z',
       model = 'BE12000Z',
       updated_at = NOW()
 WHERE device_id = 'DEV_BE12000';

UPDATE device_catalog
   SET device_name = 'AP BE15000Z',
       model = 'BE15000Z',
       updated_at = NOW()
 WHERE device_id = 'DEV_BE15000';

UPDATE lab_catalog
   SET lab_name = 'Xem thiết bị AP BE15000Z',
       updated_at = NOW()
 WHERE lab_id = 'be15-bai1';

UPDATE timer_sessions
   SET device = 'ONT BE12000Z'
 WHERE device_id = 'DEV_BE12000'
    OR lab_id IN (SELECT lab_id FROM lab_catalog WHERE device_id = 'DEV_BE12000');

UPDATE timer_sessions
   SET device = 'AP BE15000Z',
       lab_name = CASE
           WHEN lab_id = 'be15-bai1'
             OR lab_name IN (
                 'Xem thiết bị AP BE1500Z',
                 'Xem thiết bị AP BE15000',
                 'Xem thiết bị AP BE1500',
                 'Xem thiết bị ONT BE15000'
             )
           THEN 'Xem thiết bị AP BE15000Z'
           ELSE lab_name
       END
 WHERE device_id = 'DEV_BE15000'
    OR lab_id = 'be15-bai1';
