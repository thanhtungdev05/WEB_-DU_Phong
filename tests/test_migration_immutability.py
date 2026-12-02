import hashlib
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = ROOT / "api" / "migrations"


class MigrationImmutabilityTests(unittest.TestCase):
    def test_ap_be1500_migration_keeps_production_checksum(self):
        migration = MIGRATIONS / "054_rename_be15000_to_ap_be1500.sql"
        normalized = migration.read_text(encoding="utf-8").replace("\r\n", "\n").replace("\r", "\n")
        checksum = hashlib.sha256(normalized.encode("utf-8")).hexdigest()
        self.assertEqual(
            checksum,
            "499bbc5b5237ea48c3ae0318166709917c93826c27b50207ffb59d8087255a4a",
        )

    def test_ap_be15000_correction_is_forward_only(self):
        correction = MIGRATIONS / "057_correct_ap_be15000_display_name.sql"
        sql = correction.read_text(encoding="utf-8")
        self.assertIn("device_name = 'AP BE15000'", sql)
        self.assertIn("model = 'BE15000'", sql)
        self.assertIn("lab_name = 'Xem thiết bị AP BE15000'", sql)
        self.assertNotIn("schema_migrations", sql.lower())
        self.assertNotRegex(sql, r"(?i)\b(delete|drop|truncate)\b")

    def test_standardize_device_display_names_is_forward_only(self):
        correction = MIGRATIONS / "058_standardize_device_display_names.sql"
        sql = correction.read_text(encoding="utf-8")
        self.assertIn("device_name = 'ONT AX3000S'", sql)
        self.assertIn("device_name = 'ONT AC1000C V2'", sql)
        self.assertIn("device_name = 'ONT BE1200Z'", sql)
        self.assertIn("device_name = 'AP BE1500Z'", sql)
        self.assertIn("lab_name = 'Xem thiết bị AP BE1500Z'", sql)
        self.assertNotIn("schema_migrations", sql.lower())
    def test_sync_curriculum_labs_is_forward_only(self):
        correction = MIGRATIONS / "062_sync_curriculum_labs_all_active_devices.sql"
        sql = correction.read_text(encoding="utf-8")
        self.assertIn("curriculum_labs", sql)
        self.assertIn("curriculum.status = 'active'", sql)
        self.assertNotIn("schema_migrations", sql.lower())
        self.assertNotRegex(sql, r"(?i)\b(delete|drop|truncate)\b")

    def test_be12000z_and_be15000z_display_name_correction_is_forward_only(self):
        correction = MIGRATIONS / "068_correct_be12000z_and_be15000z_display_names.sql"
        raw = correction.read_bytes()
        self.assertNotIn(b"\r", raw)
        sql = raw.decode("utf-8")
        self.assertIn("device_name = 'ONT BE12000Z'", sql)
        self.assertIn("model = 'BE12000Z'", sql)
        self.assertIn("device_name = 'AP BE15000Z'", sql)
        self.assertIn("model = 'BE15000Z'", sql)
        self.assertIn("lab_name = 'Xem thiết bị AP BE15000Z'", sql)
        self.assertIn("DEV_BE12000", sql)
        self.assertIn("DEV_BE15000", sql)
        self.assertIn("be15-bai1", sql)
        self.assertIn("timer_sessions", sql)
        self.assertNotIn("schema_migrations", sql.lower())
        self.assertNotRegex(sql, r"(?i)\b(delete|drop|truncate)\b")

    def test_user_manual_access_block_is_forward_only(self):
        migration = MIGRATIONS / "069_user_manual_access_block.sql"
        raw = migration.read_bytes()
        self.assertNotIn(b"\r", raw)
        sql = raw.decode("utf-8")
        self.assertIn("ADD COLUMN IF NOT EXISTS is_access_blocked BOOLEAN NOT NULL DEFAULT FALSE", sql)
        self.assertIn("ADD COLUMN IF NOT EXISTS access_blocked_at TIMESTAMPTZ", sql)
        self.assertIn("ADD COLUMN IF NOT EXISTS access_blocked_reason TEXT", sql)
        self.assertIn("idx_users_access_blocked", sql)
        self.assertNotIn("schema_migrations", sql.lower())
        self.assertNotRegex(sql, r"(?i)\b(delete|drop|truncate)\b")


if __name__ == "__main__":
    unittest.main()

