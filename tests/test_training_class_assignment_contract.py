import os
import re
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class TrainingClassAssignmentContractTests(unittest.TestCase):
    def test_migration_allows_multiple_classes_and_uses_sequence(self):
        sql = (ROOT / "api" / "migrations" / "033_training_class_assignment_management.sql").read_text(encoding="utf-8")
        self.assertIn("CREATE SEQUENCE IF NOT EXISTS training_class_code_seq", sql)
        self.assertIn("DROP INDEX IF EXISTS idx_class_enrollments_one_current_class", sql)
        self.assertRegex(sql, r"ON class_enrollments \(class_id, user_id\)")

    def test_migration_restores_tables_removed_by_cleanup_025(self):
        cleanup = (ROOT / "api" / "migrations" / "025_cleanup_obsolete_lms_tables.sql").read_text(encoding="utf-8")
        migration = (ROOT / "api" / "migrations" / "033_training_class_assignment_management.sql").read_text(encoding="utf-8")
        removed_tables = re.findall(r"DROP TABLE IF EXISTS ([a-z_]+)", cleanup)
        required = {
            "curricula",
            "curriculum_labs",
            "training_classes",
            "class_enrollments",
            "lab_assignments",
        }
        self.assertTrue(required.issubset(set(removed_tables)))
        for table in required:
            with self.subTest(table=table):
                self.assertIn(f"CREATE TABLE IF NOT EXISTS {table}", migration)
        self.assertLess(
            migration.index("CREATE TABLE IF NOT EXISTS training_classes"),
            migration.index("FROM training_classes;"),
        )

    def test_class_routes_require_admin_and_learning_requires_user(self):
        api = (ROOT / "api" / "index.php").read_text(encoding="utf-8")
        class_handler = re.search(r"function handle_training_classes\(.*?\n}\n\nfunction handle_learning", api, re.S)
        self.assertIsNotNone(class_handler)
        self.assertIn("require_admin()", class_handler.group(0))
        learning_handler = re.search(r"function handle_learning\(.*?\n}", api, re.S)
        self.assertIsNotNone(learning_handler)
        self.assertIn("require_user()", learning_handler.group(0))

    def test_tracking_accepts_active_catalog_labs_without_assignment(self):
        tracking = (ROOT / "api" / "lib" / "tracking_handler.php").read_text(encoding="utf-8")
        self.assertNotIn("training_class_user_has_lab", tracking)
        self.assertNotIn("tracking/not-assigned", tracking)
        self.assertGreaterEqual(tracking.count("lab.is_active = TRUE"), 2)
        self.assertGreaterEqual(tracking.count("device.is_active = TRUE"), 2)
        self.assertIn("if ((string)$existingTimer['status'] === 'in_progress')", tracking)
        self.assertRegex(tracking, re.compile(r"UPDATE timer_sessions.*?status = :status", re.S))

    def test_tracking_updates_every_overlapping_effective_assignment(self):
        tracking = (ROOT / "api" / "lib" / "tracking_handler.php").read_text(encoding="utf-8")
        sync = re.search(
            r"function sync_tracking_attempt\(.*?\n}\n\nfunction reserve_tracking_timer_start",
            tracking,
            re.S,
        )
        self.assertIsNotNone(sync)
        self.assertIn("$assignments = $lookup->fetchAll()", sync.group(0))
        self.assertIn("foreach ($assignments as $assignment)", sync.group(0))
        self.assertNotIn("LIMIT 1", sync.group(0))
        self.assertIn("FOR UPDATE OF assignment", sync.group(0))
        self.assertIn("enrollment.is_mock = FALSE", sync.group(0))
        self.assertIn("training.status IN ('planned', 'active')", sync.group(0))
        self.assertIn("class_assignment.status IN ('assigned', 'active')", sync.group(0))
        self.assertIn("class_assignment.assigned_at <= NOW()", sync.group(0))
        self.assertIn("first_try_evidence IS DISTINCT FROM 'derived_complete'", sync.group(0))

    def test_timer_sessions_link_to_every_effective_assignment(self):
        migration = (ROOT / "api" / "migrations" / "034_link_timer_sessions_to_assignments.sql").read_text(encoding="utf-8")
        tracking = (ROOT / "api" / "lib" / "tracking_handler.php").read_text(encoding="utf-8")
        api = (ROOT / "api" / "index.php").read_text(encoding="utf-8")

        self.assertIn("CREATE TABLE IF NOT EXISTS timer_session_assignment_links", migration)
        self.assertIn("PRIMARY KEY (timer_session_id, assignment_id)", migration)
        self.assertIn("ON CONFLICT (timer_session_id, assignment_id) DO NOTHING", migration)
        self.assertIn("'historical_effective'", migration)
        self.assertIn("INSERT INTO timer_session_assignment_links", tracking)
        self.assertIn("'live_sync'", tracking)
        self.assertIn("timer_session_assignment_links link", api)
        self.assertIn("assignment_class_codes", api)

    def test_dashboard_counts_only_explicit_assignment_pairs(self):
        api = (ROOT / "api" / "index.php").read_text(encoding="utf-8")
        report = (ROOT / "api" / "lib" / "dashboard_report.php").read_text(encoding="utf-8")
        timer_scope = re.search(r"\$timerSql = 'SELECT.*?\$timerParams", api, re.S)
        technician_scope = re.search(r"SELECT (?:\$directoryColumns|directory\.\*),.*?->fetchAll\(\)", api, re.S)
        self.assertIsNotNone(timer_scope)
        self.assertIsNotNone(technician_scope)
        for scope in (timer_scope.group(0), technician_scope.group(0), report):
            self.assertNotIn("job_title =", scope)
            self.assertNotIn("employee_source LIKE", scope)
        self.assertIn("FROM v_ktv_directory roster", report)
        self.assertIn("JOIN users roster ON roster.user_id = enrollment.user_id", report)
        self.assertIn("WHERE roster.role = 'KTV'", report)
        self.assertIn("FROM lab_assignments assignment", report)
        self.assertIn("JOIN class_enrollments enrollment", report)
        self.assertIn("SELECT (SELECT COUNT(*) FROM cohort_pairs) AS assigned_count", report)
        self.assertNotIn("(SELECT COUNT(*) FROM eligible) * (SELECT COUNT(*) FROM active_labs)", report)
        self.assertIn("'cohort' => 'assigned_as_of_period_end'", report)

    def test_new_assignments_snapshot_class_or_current_user_region(self):
        library = (ROOT / "api" / "lib" / "training_classes.php").read_text(encoding="utf-8")
        self.assertGreaterEqual(
            library.count("class_assignment.due_at, 'assigned', roster.region_id, roster.unit_id"),
            2,
        )

    def test_class_creation_refreshes_roster_report_and_dashboard_version(self):
        api = (ROOT / "api" / "index.php").read_text(encoding="utf-8")
        dashboard = (ROOT / "dashboard-authen" / "js" / "app.js").read_text(encoding="utf-8")
        report_cache = (ROOT / "api" / "lib" / "dashboard_report_cache.php").read_text(encoding="utf-8")
        revision_migration = (ROOT / "api" / "migrations" / "047_dashboard_transfer_guard.sql").read_text(encoding="utf-8")

        self.assertIn("function roster_assigned_class_join_sql", api)
        self.assertIn("STRING_AGG(DISTINCT training.class_code", api)
        self.assertIn("assigned_class.assigned_class_code", api)
        for table in ("training_classes", "class_enrollments", "class_lab_assignments", "lab_assignments"):
            self.assertIn(f"'{table}'", revision_migration)
        self.assertIn("'timer_session_assignment_links'", revision_migration)
        self.assertIn("dashboard_report_data_version($pdo)", api)
        self.assertIn("FROM dashboard_revision_seq", report_cache)
        self.assertIn("data_version: version", dashboard)
        self.assertRegex(
            dashboard,
            re.compile(r"loadTrainingClasses\(\).*?loadRosterList\(\).*?refreshDashboardData\(\{ force: true \}\)", re.S),
        )

    def test_existing_classes_can_be_edited_without_deleting_history(self):
        api = (ROOT / "api" / "index.php").read_text(encoding="utf-8")
        library = (ROOT / "api" / "lib" / "training_classes.php").read_text(encoding="utf-8")
        html = (ROOT / "dashboard-authen" / "index.html").read_text(encoding="utf-8")
        dashboard = (ROOT / "dashboard-authen" / "js" / "app.js").read_text(encoding="utf-8")

        self.assertIn("function training_class_update", library)
        self.assertIn("FOR UPDATE", library)
        self.assertIn("expectedUpdatedAt", dashboard)
        self.assertIn("'class-conflict'", library)
        self.assertIn("status = 'withdrawn'", library)
        self.assertIn("THEN 'cancelled' ELSE 'closed'", library)
        self.assertIn("THEN 'waived' ELSE", library)
        self.assertIn("GREATEST(assignment.assigned_at", library)
        self.assertIn("individual.status <> 'passed'", library)
        self.assertNotIn("DELETE FROM class_enrollments", library)
        self.assertNotIn("DELETE FROM class_lab_assignments", library)
        self.assertRegex(api, re.compile(r"\$method === 'PATCH'.*?training_class_update", re.S))
        self.assertIn('data-edit-class-id=', dashboard)
        self.assertNotIn('id="classValidTo"', html)
        self.assertIn('id="classEditCancelBtn"', html)
        self.assertNotIn("'validTo'", library)
        self.assertNotIn('end_date', library)

    def test_result_modal_waits_for_tracking_save(self):
        portal = (ROOT / "app.js").read_text(encoding="utf-8")
        self.assertIn("if (trackingSaveInFlight) return;", portal)
        self.assertIn("if (trackingSaveInFlight || (practiceScreen", portal)
        self.assertRegex(
            portal,
            re.compile(
                r"const savePromise = sendTrackingTimer\(evalResult, durationSec\);\s*showGradingModal\(evalResult, device, lesson, currentMode, durationSec\);",
                re.S,
            ),
        )
        send_block = portal[portal.index("function sendTrackingTimer"):portal.index("function startPracticeTimer")]
        self.assertIn("trackingSaveInFlight = true;", send_block)
        self.assertIn("setTrackingActionsDisabled(true);", send_block)
        self.assertIn("setTrackingActionsDisabled(false);", send_block)

    def test_reports_only_include_submitted_sessions(self):
        api = (ROOT / "api" / "index.php").read_text(encoding="utf-8")
        report = (ROOT / "api" / "lib" / "dashboard_report.php").read_text(encoding="utf-8")
        library = (ROOT / "api" / "lib" / "training_classes.php").read_text(encoding="utf-8")
        personal_html = (ROOT / "personal-dashboard.html").read_text(encoding="utf-8")
        personal_js = (ROOT / "assets" / "personal-dashboard.js").read_text(encoding="utf-8")

        self.assertIn("timer.status IN (\\'completed\\', \\'failed\\')", api)
        self.assertIn("timer.status IN ('completed', 'failed')", report)
        self.assertIn("s.status IN ('completed', 'failed')", library)
        self.assertNotIn('option value="in_progress"', personal_html)
        self.assertNotIn('option value="abandoned"', personal_html)
        self.assertIn("s.status === 'completed' || s.status === 'failed'", personal_js)
        self.assertNotIn("<th>Trạng thái</th>", personal_html)
        self.assertIn('option value="ungraded"', personal_html)
        self.assertIn("Chưa có kết quả", personal_js)

    def test_learning_catalog_is_full_active_catalog_for_every_user(self):
        library = (ROOT / "api" / "lib" / "training_classes.php").read_text(encoding="utf-8")
        catalog = re.search(
            r"function training_class_learning_catalog\(.*?\n}\n\nfunction training_class_import_header",
            library,
            re.S,
        )
        self.assertIsNotNone(catalog)
        body = catalog.group(0)
        normalized = re.sub(r"\s+", " ", body)
        self.assertIn("FROM device_catalog device", normalized)
        self.assertIn("JOIN lab_catalog lab", normalized)
        self.assertIn("device.is_active = TRUE AND lab.is_active = TRUE AND lab.lab_id NOT IN ($notInList)", normalized)
        self.assertIn("rbac_user_can_access_mesh_lab", body)
        self.assertIn("learning_catalog_mesh_preview.json", body)
        self.assertNotIn("class_enrollments", body)
        self.assertNotIn("lab_assignments", body)

    def test_portal_uses_server_active_catalog(self):
        portal = (ROOT / "app.js").read_text(encoding="utf-8")
        self.assertIn("/api/index.php/learning/catalog", portal)
        self.assertIn("_catalogDeviceIds", portal)
        self.assertIn("_catalogLabIds", portal)
        self.assertNotIn("_allowedDeviceIds", portal)
        self.assertNotIn("_allowedLabIds", portal)

    def test_portal_catalog_fetch_respects_server_cache_headers(self):
        # cache: 'force-cache' ghi đè Cache-Control của server, khiến trình
        # duyệt phục vụ catalog cũ vô thời hạn sau mỗi lần thêm/sửa catalog
        # trong database. Phải để fetch tôn trọng max-age do server gửi.
        portal = (ROOT / "app.js").read_text(encoding="utf-8")
        loader = re.search(
            r"function loadLearningCatalog\(\)[\s\S]*?\}\n", portal
        )
        self.assertIsNotNone(loader)
        body = loader.group(0)
        self.assertNotIn("force-cache", body)
        self.assertNotIn("cache: 'no-store'", body)
        self.assertIn("credentials: 'include'", body)

        # URL phải mang fingerprint catalog để đổi theo nội dung catalog,
        # nhờ đó URL mới mỗi lần deploy thêm/sửa thiết bị nên không còn
        # entry cache cũ (Cache-Control mặc định 6 tiếng).
        self.assertIn("/api/index.php/learning/catalog?v=", body)

        api = (ROOT / "api" / "index.php").read_text(encoding="utf-8")
        self.assertIn(
            "LEARNING_CATALOG_CACHE_SECONDS", api
        )

    def test_class_member_import_is_previewed_inside_create_tab(self):
        html = (ROOT / "dashboard-authen" / "index.html").read_text(encoding="utf-8")
        javascript = (ROOT / "dashboard-authen" / "js" / "app.js").read_text(encoding="utf-8")
        api = (ROOT / "api" / "index.php").read_text(encoding="utf-8")
        library = (ROOT / "api" / "lib" / "training_classes.php").read_text(encoding="utf-8")
        self.assertNotIn('data-class-tab="import"', html)
        self.assertNotIn('id="classImportPanel"', html)
        self.assertIn('id="classMemberFileBtn"', html)
        self.assertNotIn('id="classMemberFileBtn" disabled', html)
        self.assertIn('Đặt tên cho lớp mới (Ví dụ: BDG01, HNI01, ...)', html)
        self.assertIn('id="classConfigModal"', html)
        self.assertIn('id="classKtvSearchInput"', html)
        self.assertIn('id="classKtvSearchDropdown"', html)
        self.assertIn('id="classOpenConfigModalBtn"', html)
        self.assertIn('id="classCreateBtn"', html)
        self.assertIn("/classes/members/preview", javascript)
        self.assertIn("memberImports", javascript)
        self.assertIn("openClassConfigModal", javascript)
        self.assertIn("handle_training_class_member_preview", api)
        self.assertIn("parse_training_class_members_xlsx", library)
        self.assertIn("'action'=>'create'", library)
        self.assertIn("'action'=>'existing'", library)
        self.assertIn("'class-member-import'", library)
        self.assertRegex(library, re.compile(r"INSERT INTO users \(.*?'KTV'", re.S))
        self.assertIn("Mã NV trong file ($employeeId) không khớp với Mã NV trong hồ sơ", library)
        self.assertIn("Email trong file ($email) không khớp với email trong hồ sơ", library)
        self.assertIn("employee_id IS NULL OR employee_id = ''", library)

    def test_local_bypass_actor_does_not_break_foreign_keys(self):
        library = (ROOT / "api" / "lib" / "training_classes.php").read_text(encoding="utf-8")
        self.assertIn("function training_class_actor_user_id", library)
        self.assertIn("'created_by' => training_class_actor_user_id($pdo, $actor)", library)

    def test_personal_dashboard_endpoint_and_portal_integration(self):
        api = (ROOT / "api" / "index.php").read_text(encoding="utf-8")
        library = (ROOT / "api" / "lib" / "training_classes.php").read_text(encoding="utf-8")
        portal = (ROOT / "portal.html").read_text(encoding="utf-8")
        dashboard_html = (ROOT / "personal-dashboard.html").read_text(encoding="utf-8")
        dashboard_js = (ROOT / "assets" / "personal-dashboard.js").read_text(encoding="utf-8")
        example_env = (ROOT / ".env.example").read_text(encoding="utf-8")

        self.assertIn("training_class_personal_dashboard_payload", api)
        self.assertIn("personal-dashboard", api)
        self.assertIn("function training_class_personal_dashboard_payload", library)
        self.assertIn("submitted_practice_sessions_count", library)
        self.assertIn("rate_eligible_practice_sessions_count", library)
        self.assertIn("legacy_incomplete_practice_sessions_count", library)
        self.assertIn("s.attempt_sequence_complete IS TRUE", library)
        session_queries = library[library.index("$sessionsQuery ="):]
        self.assertEqual(
            session_queries.count("JOIN lab_catalog l ON l.lab_id = s.lab_id AND l.is_active = TRUE"),
            session_queries.count("FROM timer_sessions s"),
        )
        self.assertEqual(session_queries.count("FROM timer_sessions s"), 2)
        self.assertIn("GROUP BY GROUPING SETS", session_queries)
        self.assertIn("official_attempt_count", library)
        self.assertIn("has_completion_pass", library)
        self.assertIn("historical_passed_sessions_count", library)
        self.assertIn("practice_duration_coverage_percent", library)
        self.assertIn("env_int('PERSONAL_DASHBOARD_SESSION_LIMIT', 100, 24, 500)", library)
        self.assertIn("LIMIT CAST(:session_history_limit AS INTEGER)", library)
        self.assertIn("PERSONAL_DASHBOARD_SESSION_LIMIT=100", example_env)
        self.assertIn('id="btn-personal-dashboard"', portal)
        self.assertIn('href="/personal-dashboard.html"', portal)
        self.assertIn('id="btn-goto-practice"', dashboard_html)
        self.assertIn("/api/index.php/learning/personal-dashboard", dashboard_js)
        self.assertIn("'/login/index.html?redirect='", dashboard_js)
        self.assertIn("window.location.href = '/login/index.html';", dashboard_js)
        self.assertNotIn("'/login/?redirect='", dashboard_js)
        self.assertNotIn("stats.submitted_practice_sessions_count", dashboard_js)
        self.assertNotIn("stats.legacy_incomplete_practice_sessions_count", dashboard_js)
        self.assertIn("${passedSessions}/${gradedSessions} lượt đạt", dashboard_js)
        self.assertIn("historicalPassedSessions", dashboard_js)
        self.assertRegex(dashboard_html, r'assets/personal-dashboard\.js\?v=[a-f0-9]{16}')
        self.assertRegex(dashboard_html, r'/assets/logoFPT\.png\?v=[a-f0-9]{16}')

    def test_report_denominator_excludes_maintenance_team_leaders(self):
        report = (ROOT / "api" / "lib" / "dashboard_report.php").read_text(encoding="utf-8")
        dashboard = (ROOT / "dashboard-authen" / "js" / "app.js").read_text(encoding="utf-8")

        self.assertEqual(
            report.count("COALESCE(BTRIM(roster.job_title), '') <> 'Đội trưởng Triển khai bảo trì'"),
            3,
        )
        self.assertNotIn("SELECT 1 FROM roster_people roster", report)
        self.assertIn("function isExcludedFromKtvReportDenominator(item)", dashboard)
        self.assertIn(
            "!item.isTerminated && !isExcludedFromKtvReportDenominator(item) && item.email && regions.has(item.dashboardRegion)",
            dashboard,
        )
        self.assertEqual(
            dashboard.count("!technician.isTerminated && !isExcludedFromKtvReportDenominator(technician) && (technician.email || technician.employeeId)"),
            3,
        )

    def test_class_member_employee_id_normalization_and_error_detail(self):
        php_bin = os.environ.get("PHP_BIN", r"D:\XAMPP\php\php.exe")
        lib_path = (ROOT / "api" / "lib" / "training_classes.php").as_posix()
        php_code = f"""
require_once '{lib_path}';
echo json_encode([
    'same_padded' => training_class_same_employee_id('229003', '00229003'),
    'diff_id' => training_class_same_employee_id('00229003', '00229004'),
    'variants' => training_class_employee_id_lookup_variants('229003'),
]);
"""
        proc = subprocess.run(
            [php_bin, "-r", php_code],
            cwd=ROOT,
            capture_output=True,
            text=True,
            encoding="utf-8",
            check=False,
        )
        self.assertEqual(proc.returncode, 0, f"PHP failed: {proc.stderr or proc.stdout}")
        import json
        res = json.loads(proc.stdout)
        self.assertTrue(res["same_padded"])
        self.assertFalse(res["diff_id"])
        self.assertIn("00229003", res["variants"])
        self.assertIn("229003", res["variants"])

        library = (ROOT / "api" / "lib" / "training_classes.php").read_text(encoding="utf-8")
        self.assertIn(
            "KTV chưa có trong danh sách Nhân sự (Mã NV: {$employeeId}, Email: {$email})",
            library,
        )

    def test_class_member_import_creation_permission_for_ftc_and_branch(self):
        php_bin = os.environ.get("PHP_BIN", r"D:\XAMPP\php\php.exe")
        rbac_path = (ROOT / "api" / "lib" / "rbac.php").as_posix()
        lib_path = (ROOT / "api" / "lib" / "training_classes.php").as_posix()
        php_code = f"""
require_once '{rbac_path}';
require_once '{lib_path}';
$roles = ['SUPER_ADMIN', 'ADMIN', 'ADMIN_FTC', 'ADMIN_BRANCH', 'KTV'];
$out = [];
foreach ($roles as $role) {{
    $active = [
        'user_id' => '00000000-0000-0000-0000-000000000010',
        'email' => strtolower($role) . '@ftc.local',
        'role' => $role,
        'is_terminated' => false,
        'is_access_blocked' => false,
    ];
    $terminated = array_merge($active, ['is_terminated' => true]);
    $out[$role] = [
        'can_import_create' => training_class_can_create_member_from_import($active),
        'can_import_create_terminated' => training_class_can_create_member_from_import($terminated),
        'can_create_roster' => rbac_user_can($active, 'createRoster'),
    ];
}}
$pdo = new PDO('sqlite::memory:');
$out['empty_branch_unit'] = training_class_resolve_provisional_branch_unit($pdo, [
    'data_scope' => 'BRANCH',
    'direct_unit_ids' => [],
    'unit_ids' => [],
]);
$out['tinpnc_branch_unit'] = training_class_resolve_provisional_branch_unit($pdo, [
    'data_scope' => 'TINPNC',
    'direct_unit_ids' => [],
    'unit_ids' => [],
]);
echo json_encode($out);
"""
        proc = subprocess.run(
            [php_bin, "-r", php_code],
            cwd=ROOT,
            capture_output=True,
            text=True,
            encoding="utf-8",
            check=False,
        )
        self.assertEqual(proc.returncode, 0, f"PHP failed: {proc.stderr or proc.stdout}")
        import json
        res = json.loads(proc.stdout)

        for role in ("SUPER_ADMIN", "ADMIN", "ADMIN_FTC", "ADMIN_BRANCH"):
            with self.subTest(role=role):
                self.assertTrue(res[role]["can_import_create"])
                self.assertFalse(res[role]["can_import_create_terminated"])
        self.assertFalse(res["KTV"]["can_import_create"])
        self.assertFalse(res["ADMIN_FTC"]["can_create_roster"])
        self.assertFalse(res["ADMIN_BRANCH"]["can_create_roster"])
        self.assertIsNone(res["empty_branch_unit"])
        self.assertIsNone(res["tinpnc_branch_unit"])

        library = (ROOT / "api" / "lib" / "training_classes.php").read_text(encoding="utf-8")
        update_fn = library[library.index("function training_class_update("):library.index("function training_class_soft_delete(")]
        self.assertLess(
            update_fn.index("rbac_evaluate_class_access("),
            update_fn.index("training_class_materialize_imported_users("),
        )
        self.assertIn("unit_id, unit_code, unit_name, region_code, dashboard_region, region_id", library)
        self.assertIn("Tài khoản Admin Chi nhánh chưa được gán phạm vi chi nhánh/đơn vị nên không thể tạo mới KTV.", library)


if __name__ == "__main__":
    unittest.main()
