import json
import os
import pathlib
import subprocess
import unittest


ROOT = pathlib.Path(__file__).resolve().parents[1]
PHP_BIN = os.environ.get("PHP_BIN", r"D:\XAMPP\php\php.exe")


def run_php(code: str) -> dict:
    proc = subprocess.run(
        [PHP_BIN, "-r", code],
        cwd=ROOT,
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
    )
    if proc.returncode != 0:
        raise AssertionError(f"PHP failed (exit {proc.returncode}):\nSTDOUT:{proc.stdout}\nSTDERR:{proc.stderr}")
    return json.loads(proc.stdout)


class RbacRolesAndScopesTests(unittest.TestCase):
    def test_migration_078_format_objects_and_zero_pii(self):
        path = ROOT / "api" / "migrations" / "078_rbac_roles_and_scopes.sql"
        raw = path.read_bytes()
        self.assertNotIn(b"\r\n", raw, "Migration 078 must use Unix LF line endings only.")
        sql = raw.decode("utf-8")

        for expected in (
            "SUPER_ADMIN",
            "ADMIN_FTC",
            "ADMIN_BRANCH",
            "ADMIN",
            "KTV",
            "ADMIN_SOC",
            "user_admin_scopes",
            "business_domain",
            "owner_domain",
            "owner_region_id",
            "owner_unit_id",
            "deleted_at",
            "deleted_by",
            "can_manage_database",
            "can_create_roster",
            "can_view_dashboard",
            "UUID NULL REFERENCES regions(region_id)",
            "UUID NULL REFERENCES org_units(unit_id)",
        ):
            self.assertIn(expected, sql)
        self.assertIn("CHECK (role_code IN ('SUPER_ADMIN', 'ADMIN', 'ADMIN_FTC', 'ADMIN_BRANCH', 'KTV'))", sql)
        self.assertIn("CHECK (data_scope IN ('ALL', 'TINPNC', 'BRANCH', 'SELF'))", sql)

        # Zero personal emails or employee PII in migration SQL
        self.assertNotIn("@fpt", sql.lower())
        self.assertNotIn("@gmail", sql.lower())

    def test_six_role_fourteen_permission_matrix(self):
        rbac_path = (ROOT / "api" / "lib" / "rbac.php").as_posix()
        php_code = f"""
require_once '{rbac_path}';
$roles = rbac_canonical_roles();
$out = [];
foreach ($roles as $code => $def) {{
    $row = [
        'user_id' => '00000000-0000-0000-0000-000000000010',
        'email' => strtolower($code) . '@ftc.local',
        'role' => $code,
        'is_terminated' => false,
        'is_access_blocked' => false,
    ];
    $out[$code] = [
        'data_scope' => $def['data_scope'],
        'is_admin' => $def['is_admin'],
        'permissions' => rbac_user_permissions($row),
        'can_manage_database' => rbac_user_can($row, 'manageDatabase'),
        'can_create_roster' => rbac_user_can($row, 'createRoster'),
        'can_edit_roster' => rbac_user_can($row, 'editRoster'),
        'can_delete_roster' => rbac_user_can($row, 'deleteRoster'),
        'can_view_roster' => rbac_user_can($row, 'viewRoster'),
        'can_create_classes' => rbac_user_can($row, 'createClasses'),
        'can_edit_classes' => rbac_user_can($row, 'editClasses'),
        'can_delete_classes' => rbac_user_can($row, 'deleteClasses'),
        'can_view_classes' => rbac_user_can($row, 'viewClasses'),
        'can_view_dashboard' => rbac_user_can($row, 'viewDashboard'),
        'can_export_reports' => rbac_user_can($row, 'exportReports'),
        'can_practice_devices' => rbac_user_can($row, 'practiceDevices'),
        'can_view_personal' => rbac_user_can($row, 'viewPersonalDashboard'),
    ];
}}
$out['dev_norm'] = rbac_normalize_role_code('DEV');
$out['soc_norm'] = rbac_normalize_role_code('ADMIN_SOC');
$out['user_norm'] = rbac_normalize_role_code('user');
$out['bad_norm'] = rbac_normalize_role_code('HACKER');
$terminatedAdmin = [
    'user_id' => '00000000-0000-0000-0000-000000000011',
    'email' => 'term@ftc.local',
    'role' => 'SUPER_ADMIN',
    'is_terminated' => true,
    'is_access_blocked' => false,
];
$out['terminated_super_admin_manage_db'] = rbac_user_can($terminatedAdmin, 'manageDatabase');
$out['terminated_super_admin_practice'] = rbac_user_can($terminatedAdmin, 'practiceDevices');
echo json_encode($out);
"""
        res = run_php(php_code)
        self.assertEqual(res["dev_norm"], "SUPER_ADMIN")
        self.assertEqual(res["soc_norm"], "ADMIN_BRANCH")
        self.assertEqual(res["user_norm"], "KTV")
        self.assertIsNone(res["bad_norm"])
        self.assertFalse(res["terminated_super_admin_manage_db"])
        self.assertFalse(res["terminated_super_admin_practice"])

        expected_matrix = {
            "SUPER_ADMIN": ("ALL", True, True, True, True, True, True, True, True, True, True, True, True, True, True),
            "ADMIN": ("ALL", True, False, True, True, True, True, True, True, True, True, True, True, True, True),
            "ADMIN_FTC": ("ALL", True, False, False, False, False, True, True, True, True, True, True, True, True, True),
            "ADMIN_BRANCH": ("BRANCH", True, False, False, False, False, True, True, True, True, True, True, True, True, True),
            "KTV": ("SELF", False, False, False, False, False, False, False, False, False, False, False, False, True, True),
        }
        self.assertEqual(sorted(k for k in res if k in expected_matrix), sorted(expected_matrix.keys()))
        self.assertNotIn("ADMIN_SOC", res)
        for role_code, (
            scope, is_admin, m_db, c_rst, e_rst, d_rst, v_rst, c_cls, e_cls, d_cls, v_cls, v_dash, exp, prac, pers
        ) in expected_matrix.items():
            with self.subTest(role=role_code):
                row = res[role_code]
                self.assertEqual(row["data_scope"], scope)
                self.assertEqual(row["is_admin"], is_admin)
                self.assertEqual(row["can_manage_database"], m_db)
                self.assertEqual(row["can_create_roster"], c_rst)
                self.assertEqual(row["can_edit_roster"], e_rst)
                self.assertEqual(row["can_delete_roster"], d_rst)
                self.assertEqual(row["can_view_roster"], v_rst)
                self.assertEqual(row["can_create_classes"], c_cls)
                self.assertEqual(row["can_edit_classes"], e_cls)
                self.assertEqual(row["can_delete_classes"], d_cls)
                self.assertEqual(row["can_view_classes"], v_cls)
                self.assertEqual(row["can_view_dashboard"], v_dash)
                self.assertEqual(row["can_export_reports"], exp)
                self.assertEqual(row["can_practice_devices"], prac)
                self.assertEqual(row["can_view_personal"], pers)

    def test_scope_sql_predicates_and_empty_branch_fail_closed(self):
        rbac_path = (ROOT / "api" / "lib" / "rbac.php").as_posix()
        php_code = f"""
require_once '{rbac_path}';
$unit1 = '11111111-1111-4111-8111-111111111111';
$unit2 = '22222222-2222-4222-8222-222222222222';
$reg1  = '33333333-3333-4333-8333-333333333333';

$pTin = [];
$sTin = rbac_ktv_directory_predicate(['data_scope' => 'TINPNC'], $pTin, 'roster', 't', true);

$pBranch = [];
$sBranch = rbac_ktv_directory_predicate(['data_scope' => 'BRANCH', 'unit_ids' => [$unit1, $unit2]], $pBranch, 'roster', 'b', true);

$pBranchEmpty = [];
$sBranchEmpty = rbac_ktv_directory_predicate(['data_scope' => 'BRANCH', 'unit_ids' => []], $pBranchEmpty, 'roster', 'be', true);

$pUsersEmpty = [];
$sUsersEmpty = rbac_users_predicate(['data_scope' => 'BRANCH', 'unit_ids' => []], $pUsersEmpty, 'u', 'r', 'ub', false);

$tinUser = ['unit_id' => $unit1, 'org_region_id' => $reg1, 'org_region_code' => 'TINHNI'];
$socUser = ['unit_id' => $unit2, 'org_region_id' => $reg1, 'org_region_code' => 'TSOC'];
$unassignedUser = ['unit_id' => null, 'org_region_id' => null, 'org_region_code' => null];

$bTinpncScope = ['data_scope' => 'BRANCH', 'unit_ids' => [$unit1], 'region_ids' => [$reg1], 'user_id' => ''];
$bSocScope = ['data_scope' => 'BRANCH', 'unit_ids' => [$unit2], 'region_ids' => [$reg1], 'user_id' => ''];
$ftcScope = ['data_scope' => 'TINPNC', 'user_id' => ''];

echo json_encode([
    's_tin' => $sTin,
    's_branch' => $sBranch,
    'p_branch' => $pBranch,
    's_branch_empty' => $sBranchEmpty,
    's_users_empty' => $sUsersEmpty,
    'ftc_sees_tin' => rbac_user_in_scope($tinUser, $ftcScope, false),
    'ftc_sees_unassigned' => rbac_user_in_scope($unassignedUser, $ftcScope, false),
    'ftc_hides_soc' => !rbac_user_in_scope($socUser, $ftcScope, false),
    'branch_tinpnc_sees_unit1' => rbac_user_in_scope($tinUser, $bTinpncScope, false),
    'branch_tinpnc_hides_soc' => !rbac_user_in_scope($socUser, $bTinpncScope, false),
    'branch_soc_sees_assigned_soc' => rbac_user_in_scope($socUser, $bSocScope, false),
    'branch_soc_hides_unassigned' => !rbac_user_in_scope($unassignedUser, $bSocScope, false),
    'branch_tinpnc_hides_unassigned' => !rbac_user_in_scope($unassignedUser, $bTinpncScope, false),
]);
"""
        res = run_php(php_code)
        self.assertIn("location_assigned, FALSE) = FALSE", res["s_tin"])
        self.assertIn("business_domain", res["s_tin"])
        self.assertIn("location_assigned, FALSE) = TRUE", res["s_branch"])
        self.assertEqual(len(res["p_branch"]), 2)
        self.assertEqual(res["s_branch_empty"], "1 = 0")
        self.assertEqual(res["s_users_empty"], "1 = 0")
        self.assertTrue(res["ftc_sees_tin"])
        self.assertTrue(res["ftc_sees_unassigned"])
        self.assertTrue(res["ftc_hides_soc"])
        self.assertTrue(res["branch_tinpnc_sees_unit1"])
        self.assertTrue(res["branch_tinpnc_hides_soc"])
        self.assertTrue(res["branch_soc_sees_assigned_soc"])
        self.assertTrue(res["branch_soc_hides_unassigned"])
        self.assertTrue(res["branch_tinpnc_hides_unassigned"])

        cls_code = f"""
require_once '{rbac_path}';
$pdo = new PDO('sqlite::memory:');
$actor = ['user_id' => '00000000-0000-0000-0000-000000000010', 'role' => 'ADMIN_BRANCH'];
$unitSoc = '22222222-2222-4222-8222-222222222222';
$regSoc = '33333333-3333-4333-8333-333333333333';
$scope = ['data_scope' => 'BRANCH', 'unit_ids' => [$unitSoc], 'region_ids' => [$regSoc], 'user_id' => ''];
$flags = ['has_class_scope_columns' => true];
$ownSocClass = ['class_id' => 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'owner_domain' => 'BRANCH', 'owner_region_id' => $regSoc, 'owner_unit_id' => $unitSoc];
$ftcSharedClass = ['class_id' => 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'owner_domain' => 'TINPNC', 'owner_region_id' => null, 'owner_unit_id' => null];
$pre072FtcClass = ['class_id' => 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'created_by' => '00000000-0000-0000-0000-000000000099', 'creator_role' => 'ADMIN_FTC'];
$pre072BranchClass = ['class_id' => 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'created_by' => '00000000-0000-0000-0000-000000000010', 'creator_role' => 'ADMIN_BRANCH'];
echo json_encode([
    'own_soc' => rbac_evaluate_class_access($pdo, $actor, $scope, $ownSocClass, $flags, ['total' => 2, 'soc_count' => 2, 'tinpnc_count' => 0, 'unassigned_count' => 0, 'in_branch_count' => 2, 'out_branch_count' => 0]),
    'ftc_shared' => rbac_evaluate_class_access($pdo, $actor, $scope, $ftcSharedClass, $flags, ['total' => 3, 'soc_count' => 1, 'tinpnc_count' => 2, 'unassigned_count' => 0, 'in_branch_count' => 1, 'out_branch_count' => 2]),
    'pre072_ftc' => rbac_evaluate_class_access($pdo, $actor, $scope, $pre072FtcClass, ['has_class_scope_columns' => false], ['total' => 2, 'soc_count' => 2, 'tinpnc_count' => 0, 'unassigned_count' => 0, 'in_branch_count' => 2, 'out_branch_count' => 0]),
    'pre072_branch' => rbac_evaluate_class_access($pdo, $actor, $scope, $pre072BranchClass, ['has_class_scope_columns' => false], ['total' => 2, 'soc_count' => 2, 'tinpnc_count' => 0, 'unassigned_count' => 0, 'in_branch_count' => 2, 'out_branch_count' => 0]),
]);
"""
        cls_res = run_php(cls_code)
        self.assertTrue(cls_res["own_soc"]["can_view"])
        self.assertTrue(cls_res["own_soc"]["can_manage"])
        self.assertTrue(cls_res["own_soc"]["can_delete"])
        self.assertFalse(cls_res["ftc_shared"]["can_view"])
        self.assertFalse(cls_res["ftc_shared"]["can_manage"])
        self.assertFalse(cls_res["ftc_shared"]["can_delete"])
        self.assertFalse(cls_res["pre072_ftc"]["can_view"])
        self.assertFalse(cls_res["pre072_ftc"]["can_manage"])
        self.assertTrue(cls_res["pre072_branch"]["can_view"])
        self.assertTrue(cls_res["pre072_branch"]["can_manage"])
        self.assertTrue(cls_res["pre072_branch"]["can_delete"])

    def test_report_cache_key_isolates_by_scope(self):
        runtime_path = (ROOT / "api" / "lib" / "runtime.php").as_posix()
        cache_path = (ROOT / "api" / "lib" / "dashboard_report_cache.php").as_posix()
        php_code = f"""
require_once '{runtime_path}';
require_once '{cache_path}';
$q = ['section' => 'summary', 'scope' => 'period', 'from' => '2026-12-01', 'to' => '2026-12-08'];
echo json_encode([
    'all' => dashboard_report_cache_key('42', $q, 'ALL'),
    'tinpnc' => dashboard_report_cache_key('42', $q, 'TINPNC'),
    'branch1' => dashboard_report_cache_key('42', $q, 'BRANCH_aaa'),
    'branch2' => dashboard_report_cache_key('42', $q, 'BRANCH_bbb'),
]);
"""
        res = run_php(php_code)
        keys = list(res.values())
        self.assertEqual(len(keys), len(set(keys)), "Each data scope must produce a distinct report cache key.")

    def test_dev_preview_and_api_index_security_guards(self):
        index_php = (ROOT / "api" / "index.php").read_text(encoding="utf-8")
        # Both GET /dev/preview-options and POST /dev/preview-role sit behind if (!dev_bypass_enabled()) fail(404, ...)
        dev_fn_start = index_php.index("function handle_dev(")
        dev_fn_end = index_php.index("function roster_batch_id(")
        dev_fn = index_php[dev_fn_start:dev_fn_end]
        guard_pos = dev_fn.index("if (!dev_bypass_enabled())")
        self.assertLess(guard_pos, dev_fn.index("preview-options"))
        self.assertLess(guard_pos, dev_fn.index("preview-role"))
        self.assertIn("'units' => $units", dev_fn)
        self.assertNotIn("'regions' => $regions", dev_fn)

        # Ensure require_admin does NOT bypass into mock_bypass_user when user is KTV
        req_admin_start = index_php.index("function require_admin(")
        req_admin_end = index_php.index("function require_permission(")
        req_admin_fn = index_php[req_admin_start:req_admin_end]
        self.assertNotIn("dev_bypass_enabled", req_admin_fn)
        self.assertNotIn("mock_bypass_user", req_admin_fn)

        # Ensure upsert_iam_user maps SUPER_ADMIN -> DEV when legacy roles table lacks 078 columns
        upsert_start = index_php.index("function upsert_iam_user(")
        upsert_end = index_php.index("function iam_post_login_url(")
        upsert_fn = index_php[upsert_start:upsert_end]
        self.assertIn("empty($schemaFlags['has_role_capabilities'])", upsert_fn)
        self.assertIn("if ($role === 'SUPER_ADMIN')", upsert_fn)
        self.assertIn("$role = 'DEV';", upsert_fn)

        # Local preview script must appear in portal, dashboard, and personal-dashboard
        for html_rel in ("portal.html", "personal-dashboard.html", "dashboard-authen/index.html"):
            html = (ROOT / html_rel).read_text(encoding="utf-8")
            self.assertIn("/assets/dev-role-preview.js", html, f"{html_rel} missing dev-role-preview.js")


if __name__ == "__main__":
    unittest.main()
