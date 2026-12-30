import json
import os
import re
import subprocess
import sys
import unittest
import uuid
from datetime import date, datetime
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[1]
ADMIN_APP_ROOT = ROOT / "admin_app"
if str(ADMIN_APP_ROOT) not in sys.path:
    sys.path.insert(0, str(ADMIN_APP_ROOT))

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "admin_site.settings")

import django

django.setup()

from admin_portal.admin import AccessBlockFilter, FtcUserAdmin
from admin_portal.models import FtcUser
from django.contrib import admin
from django.utils import timezone


def extract_php_function(source: str, name: str) -> str:
    pattern = rf"function\s+{re.escape(name)}\s*\("
    match = re.search(pattern, source)
    if not match:
        raise AssertionError(f"PHP function {name} not found")
    start = match.start()
    brace_start = source.find("{", match.end())
    depth = 0
    in_single = False
    in_double = False
    escape = False
    i = brace_start
    while i < len(source):
        ch = source[i]
        if escape:
            escape = False
        elif ch == "\\" and (in_single or in_double):
            escape = True
        elif ch == "'" and not in_double:
            in_single = not in_single
        elif ch == '"' and not in_single:
            in_double = not in_double
        elif not in_single and not in_double:
            if ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    return source[start : i + 1]
        i += 1
    raise AssertionError(f"Unclosed braces for PHP function {name}")


class IamAccessAndManualBlockTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.api = (ROOT / "api" / "index.php").read_text(encoding="utf-8")
        cls.tracking = (ROOT / "api" / "lib" / "tracking_handler.php").read_text(encoding="utf-8")
        cls.roster_import = (ROOT / "api" / "lib" / "ktv_roster_import.php").read_text(encoding="utf-8")
        cls.report = (ROOT / "api" / "lib" / "dashboard_report.php").read_text(encoding="utf-8")
        cls.login_js = (ROOT / "login" / "app.js").read_text(encoding="utf-8")
        cls.merge_script = (ROOT / "scripts" / "merge_fallback_into_primary.py").read_text(encoding="utf-8")

    def run_php(self, code: str) -> dict:
        proc = subprocess.run(
            ["php", "-r", code],
            cwd=ROOT,
            text=True,
            capture_output=True,
            check=False,
        )
        self.assertEqual(proc.returncode, 0, f"PHP failed:\nSTDOUT:{proc.stdout}\nSTDERR:{proc.stderr}")
        return json.loads(proc.stdout)

    def test_php_runtime_access_and_admin_privilege_matrix(self):
        fn_names = [
            "normalize_role_code",
            "database_boolean",
            "safe_datetime",
            "user_role_definition",
            "role_is_admin",
            "role_can_export_reports",
            "user_is_access_blocked",
            "user_has_active_admin_access",
            "user_can_export_reports_access",
            "user_response",
        ]
        extracted = "\n\n".join(extract_php_function(self.api, name) for name in fn_names)
        php_code = f"""
function role_definition(mixed $role): array {{
    $code = normalize_role_code($role) ?? 'KTV';
    return match ($code) {{
        'SUPER_ADMIN', 'DEV' => ['role_code' => 'SUPER_ADMIN', 'role_name' => 'SuperAdmin', 'is_admin' => true, 'can_export_reports' => true, 'sort_order' => 1],
        'ADMIN' => ['role_code' => 'ADMIN', 'role_name' => 'Quản trị', 'is_admin' => true, 'can_export_reports' => false, 'sort_order' => 2],
        default => ['role_code' => 'KTV', 'role_name' => 'KTV', 'is_admin' => false, 'can_export_reports' => false, 'sort_order' => 3],
    }};
}}
{extracted}
$cases = [
    'ktv_active' => ['user_id' => 'u1', 'email' => 'a@fpt.com', 'role' => 'KTV', 'is_terminated' => false, 'is_access_blocked' => false],
    'ktv_terminated' => ['user_id' => 'u2', 'email' => 'b@fpt.com', 'role' => 'KTV', 'is_terminated' => true, 'is_access_blocked' => false],
    'ktv_blocked' => ['user_id' => 'u3', 'email' => 'c@fpt.com', 'role' => 'KTV', 'is_terminated' => false, 'is_access_blocked' => true, 'access_blocked_at' => '2026-11-21T10:00:00+07:00', 'access_blocked_reason' => 'Manual lock'],
    'admin_active' => ['user_id' => 'u4', 'email' => 'd@fpt.com', 'role' => 'ADMIN', 'is_terminated' => false, 'is_access_blocked' => false],
    'admin_terminated' => ['user_id' => 'u5', 'email' => 'e@fpt.com', 'role' => 'ADMIN', 'is_terminated' => true, 'is_access_blocked' => false],
    'dev_active' => ['user_id' => 'u6', 'email' => 'f@fpt.com', 'role' => 'DEV', 'is_terminated' => false, 'is_access_blocked' => false],
    'dev_terminated' => ['user_id' => 'u7', 'email' => 'g@fpt.com', 'role' => 'DEV', 'is_terminated' => true, 'is_access_blocked' => false],
    'dev_blocked' => ['user_id' => 'u8', 'email' => 'h@fpt.com', 'role' => 'DEV', 'is_terminated' => false, 'is_access_blocked' => true],
];
$out = [];
foreach ($cases as $key => $row) {{
    $resp = user_response($row);
    $out[$key] = [
        'blocked' => user_is_access_blocked($row),
        'active_admin' => user_has_active_admin_access($row),
        'active_export' => user_can_export_reports_access($row),
        'resp_is_admin' => $resp['isAdmin'],
        'resp_can_export' => $resp['canExportReports'],
        'resp_perm_admin' => $resp['permissions']['admin'],
        'resp_perm_export' => $resp['permissions']['exportReports'],
        'resp_is_terminated' => $resp['isTerminated'],
        'resp_is_access_blocked' => $resp['isAccessBlocked'],
        'resp_blocked_reason' => $resp['accessBlockedReason'],
    ];
}}
echo json_encode($out);
"""
        res = self.run_php(php_code)

        # Terminated KTV is NOT access-blocked and remains allowed on IAM web flow
        self.assertFalse(res["ktv_terminated"]["blocked"])
        self.assertTrue(res["ktv_terminated"]["resp_is_terminated"])
        self.assertFalse(res["ktv_terminated"]["resp_is_access_blocked"])

        # Blocked KTV IS access-blocked
        self.assertTrue(res["ktv_blocked"]["blocked"])
        self.assertTrue(res["ktv_blocked"]["resp_is_access_blocked"])
        self.assertEqual(res["ktv_blocked"]["resp_blocked_reason"], "Manual lock")

        # Active ADMIN/DEV have expected privileges
        self.assertTrue(res["admin_active"]["active_admin"])
        self.assertFalse(res["admin_active"]["active_export"])
        self.assertTrue(res["admin_active"]["resp_is_admin"])
        self.assertTrue(res["dev_active"]["active_admin"])
        self.assertTrue(res["dev_active"]["active_export"])
        self.assertTrue(res["dev_active"]["resp_can_export"])

        # Terminated or blocked ADMIN/DEV lose ALL admin & export privileges
        for denied_case in ("admin_terminated", "dev_terminated", "dev_blocked"):
            with self.subTest(case=denied_case):
                self.assertFalse(res[denied_case]["active_admin"])
                self.assertFalse(res[denied_case]["active_export"])
                self.assertFalse(res[denied_case]["resp_is_admin"])
                self.assertFalse(res[denied_case]["resp_can_export"])
                self.assertFalse(res[denied_case]["resp_perm_admin"])
                self.assertFalse(res[denied_case]["resp_perm_export"])

    def test_php_runtime_verify_tracking_access(self):
        tracking_path = (ROOT / "api" / "lib" / "tracking_handler.php").as_posix()
        php_code = f"""
final class FailSignal extends RuntimeException {{
    public function __construct(public int $status, public string $errorCode, string $message) {{
        parent::__construct($message);
    }}
}}
function dev_bypass_enabled(): bool {{ return false; }}
function current_user_id(): ?string {{ return 'user-1'; }}
function current_email(): ?string {{ return 'ktv@fpt.com'; }}
function database_boolean(mixed $v): bool {{
    return is_bool($v) ? $v : in_array(strtolower(trim((string)$v)), ['1', 't', 'true', 'yes', 'y', 'on'], true);
}}
function fail(int $status, string $code, string $message): never {{
    throw new FailSignal($status, $code, $message);
}}
function require_user(): array {{
    return $GLOBALS['mock_user'];
}}
require_once '{tracking_path}';

$GLOBALS['mock_user'] = ['user_id' => 'user-1', 'is_terminated' => true, 'is_access_blocked' => false];
$allowedUser = verify_tracking_access();

$GLOBALS['mock_user'] = ['user_id' => 'user-2', 'is_terminated' => false, 'is_access_blocked' => true];
$blockedErr = null;
try {{
    verify_tracking_access();
}} catch (FailSignal $ex) {{
    $blockedErr = ['status' => $ex->status, 'code' => $ex->errorCode];
}}
echo json_encode(['allowed_id' => $allowedUser['user_id'] ?? null, 'blocked' => $blockedErr]);
"""
        res = self.run_php(php_code)
        self.assertEqual(res["allowed_id"], "user-1")
        self.assertEqual(res["blocked"], {"status": 403, "code": "tracking/user-blocked"})

    def test_php_runtime_require_gates_and_session_revocation(self):
        fn_names = [
            "normalize_role_code",
            "database_boolean",
            "user_role_definition",
            "role_is_admin",
            "role_can_export_reports",
            "user_is_access_blocked",
            "user_has_active_admin_access",
            "user_can_export_reports_access",
            "current_email",
            "current_user_id",
            "clear_session_identity",
            "require_user",
            "require_admin",
            "require_report_export",
            "find_active_session_user",
        ]
        extracted = "\n\n".join(extract_php_function(self.api, name) for name in fn_names)
        php_code = f"""
final class GateFail extends RuntimeException {{
    public function __construct(public int $status, public string $errorCode, string $message) {{
        parent::__construct($message);
    }}
}}
function is_dev_bypass_session(): bool {{ return false; }}
function dev_bypass_enabled(): bool {{ return false; }}
function mock_bypass_user(): array {{ return []; }}
function report_exception(Throwable $e, string $ctx): void {{}}
function fail(int $status, string $code, string $message): never {{
    throw new GateFail($status, $code, $message);
}}
function role_definition(mixed $role): array {{
    $code = normalize_role_code($role) ?? 'KTV';
    return match ($code) {{
        'SUPER_ADMIN', 'DEV' => ['role_code' => 'SUPER_ADMIN', 'role_name' => 'SuperAdmin', 'is_admin' => true, 'can_export_reports' => true, 'sort_order' => 1],
        'ADMIN' => ['role_code' => 'ADMIN', 'role_name' => 'Quản trị', 'is_admin' => true, 'can_export_reports' => false, 'sort_order' => 2],
        default => ['role_code' => 'KTV', 'role_name' => 'KTV', 'is_admin' => false, 'can_export_reports' => false, 'sort_order' => 3],
    }};
}}
function find_user_by_id(string $userId, bool $authorizationOnly = false): ?array {{
    return $GLOBALS['mock_users'][$userId] ?? null;
}}
function find_user(string $email, bool $authorizationOnly = false): ?array {{
    return null;
}}
{extracted}

$GLOBALS['mock_users'] = [
    'ktv-term' => ['user_id' => 'ktv-term', 'email' => 'ktv@fpt.com', 'role' => 'KTV', 'is_terminated' => true, 'is_access_blocked' => false],
    'dev-term' => ['user_id' => 'dev-term', 'email' => 'dev@fpt.com', 'role' => 'DEV', 'is_terminated' => true, 'is_access_blocked' => false],
    'ktv-blocked' => ['user_id' => 'ktv-blocked', 'email' => 'blk@fpt.com', 'role' => 'KTV', 'is_terminated' => false, 'is_access_blocked' => true],
    'dev-active' => ['user_id' => 'dev-active', 'email' => 'ok@fpt.com', 'role' => 'DEV', 'is_terminated' => false, 'is_access_blocked' => false],
];

$capture = static function (callable $fn, string $uid): array {{
    $_SESSION = ['user_id' => $uid, 'user_email' => $GLOBALS['mock_users'][$uid]['email'], 'iam_subject' => 'sub-' . $uid];
    try {{
        $res = $fn();
        return ['ok' => true, 'user_id' => is_array($res) ? $res['user_id'] : null, 'session_keys' => array_keys($_SESSION)];
    }} catch (GateFail $ex) {{
        return ['ok' => false, 'status' => $ex->status, 'code' => $ex->errorCode, 'session_keys' => array_keys($_SESSION)];
    }}
}};

echo json_encode([
    'ktv_term_user' => $capture('require_user', 'ktv-term'),
    'ktv_term_session' => $capture('find_active_session_user', 'ktv-term'),
    'ktv_term_admin' => $capture('require_admin', 'ktv-term'),
    'dev_term_user' => $capture('require_user', 'dev-term'),
    'dev_term_admin' => $capture('require_admin', 'dev-term'),
    'dev_term_export' => $capture('require_report_export', 'dev-term'),
    'ktv_blocked_user' => $capture('require_user', 'ktv-blocked'),
    'ktv_blocked_session' => $capture('find_active_session_user', 'ktv-blocked'),
    'dev_active_export' => $capture('require_report_export', 'dev-active'),
]);
"""
        res = self.run_php(php_code)
        # Terminated KTV & terminated DEV can still authenticate as regular users
        self.assertTrue(res["ktv_term_user"]["ok"])
        self.assertEqual(res["ktv_term_session"]["user_id"], "ktv-term")
        self.assertTrue(res["dev_term_user"]["ok"])

        # Terminated KTV and terminated DEV cannot access admin or export endpoints
        self.assertEqual(res["ktv_term_admin"]["status"], 403)
        self.assertEqual(res["ktv_term_admin"]["code"], "permission-denied")
        self.assertEqual(res["dev_term_admin"]["status"], 403)
        self.assertEqual(res["dev_term_admin"]["code"], "permission-denied")
        self.assertEqual(res["dev_term_export"]["status"], 403)
        self.assertEqual(res["dev_term_export"]["code"], "permission-denied")

        # Manually blocked user is rejected AND session identity keys are purged
        self.assertFalse(res["ktv_blocked_user"]["ok"])
        self.assertEqual(res["ktv_blocked_user"]["status"], 403)
        self.assertEqual(res["ktv_blocked_user"]["code"], "auth/account-inactive")
        self.assertEqual(res["ktv_blocked_user"]["session_keys"], [])
        self.assertIsNone(res["ktv_blocked_session"]["user_id"])
        self.assertEqual(res["ktv_blocked_session"]["session_keys"], [])

        # Active DEV passes export gate
        self.assertTrue(res["dev_active_export"]["ok"])
        self.assertEqual(res["dev_active_export"]["user_id"], "dev-active")

    def test_api_session_and_iam_callback_enforce_access_block_not_hr_termination(self):
        require_user_src = extract_php_function(self.api, "require_user")
        self.assertIn("user_is_access_blocked($user)", require_user_src)
        self.assertNotIn("is_terminated", require_user_src)

        require_admin_src = extract_php_function(self.api, "require_admin")
        self.assertIn("user_has_active_admin_access($user)", require_admin_src)

        require_export_src = extract_php_function(self.api, "require_report_export")
        self.assertIn("user_has_active_admin_access($user)", require_export_src)
        self.assertIn("user_can_export_reports_access($user)", require_export_src)

        find_session_src = extract_php_function(self.api, "find_active_session_user")
        self.assertIn("user_is_access_blocked($user)", find_session_src)
        self.assertNotIn("is_terminated", find_session_src)

        handle_auth_src = extract_php_function(self.api, "handle_auth")
        self.assertIn("user_is_access_blocked($user)", handle_auth_src)
        self.assertNotIn("is_terminated", handle_auth_src)

        iam_callback_src = extract_php_function(self.api, "process_iam_callback")
        self.assertIn("user_is_access_blocked($user)", iam_callback_src)
        self.assertIn("iam_login_page_url('auth/account-inactive')", iam_callback_src)
        self.assertNotIn("is_terminated", iam_callback_src)

        handle_users_src = extract_php_function(self.api, "handle_users")
        self.assertIn("!user_has_active_admin_access($current)", handle_users_src)
        self.assertIn("AND u.is_terminated = FALSE", handle_users_src)
        self.assertIn("AND u.is_access_blocked = FALSE", handle_users_src)
        self.assertIn("user_has_active_admin_access($target)", handle_users_src)

        handle_roster_update_src = extract_php_function(self.api, "handle_roster_update")
        self.assertIn("'is_terminated' => $isTerminated ? 'true' : 'false'", handle_roster_update_src)

        self.assertIn("is_access_blocked, access_blocked_at, access_blocked_reason", self.api)
        self.assertIn("'auth/account-inactive':", self.login_js)

    def test_tracking_allows_terminated_users_and_blocks_manual_lock(self):
        handle_tracking_src = extract_php_function(self.tracking, "handle_tracking")
        self.assertIn("roster.is_access_blocked", handle_tracking_src)
        self.assertIn("database_boolean($canonicalUser['is_access_blocked'] ?? false)", handle_tracking_src)
        self.assertIn("tracking/user-blocked", handle_tracking_src)
        self.assertNotIn("tracking/user-terminated", self.tracking)

    def test_roster_import_and_hr_reports_remain_decoupled_from_manual_access_block(self):
        self.assertNotIn("is_access_blocked", self.roster_import)
        self.assertIn("WHERE roster.is_terminated = FALSE", self.report)

    def test_merge_fallback_script_preserves_access_block_columns(self):
        self.assertIn('"is_access_blocked"', self.merge_script)
        self.assertIn('"access_blocked_at"', self.merge_script)
        self.assertIn('"access_blocked_reason"', self.merge_script)
        self.assertIn("is_access_blocked=(is_access_blocked OR %s)", self.merge_script)

    def test_django_ftcuser_model_and_admin_manual_access_block_lifecycle(self):
        self.assertFalse(FtcUser._meta.managed)
        field_names = {f.name for f in FtcUser._meta.get_fields()}
        self.assertTrue({"is_access_blocked", "access_blocked_at", "access_blocked_reason"}.issubset(field_names))

        model_admin = FtcUserAdmin(FtcUser, admin.site)
        self.assertIn("access_status_badge", model_admin.list_display)
        self.assertIn(AccessBlockFilter, model_admin.list_filter)
        self.assertIn("access_blocked_at", model_admin.readonly_fields)

        # Verify AccessBlockFilter queryset behavior
        qs = Mock()
        allowed_filter = AccessBlockFilter(None, {"access_status": ["allowed"]}, FtcUser, model_admin)
        allowed_filter.queryset(None, qs)
        qs.filter.assert_called_once_with(is_access_blocked=False)

        qs.reset_mock()
        blocked_filter = AccessBlockFilter(None, {"access_status": ["blocked"]}, FtcUser, model_admin)
        blocked_filter.queryset(None, qs)
        qs.filter.assert_called_once_with(is_access_blocked=True)

        # Verify save_model clears termination metadata when is_terminated=False
        # and manages access_blocked_at / access_blocked_reason cleanly.
        request = SimpleNamespace(user=SimpleNamespace(pk=1))
        user = FtcUser(
            user_id=uuid.uuid4(),
            email="chinhmq@fpt.com",
            role_id="KTV",
            is_terminated=False,
            termination_date=date(2026, 11, 17),
            termination_reason="Không có trong danh sách import",
            is_access_blocked=True,
            access_blocked_at=None,
            access_blocked_reason="Tạm khóa kiểm tra",
        )
        with (
            patch.object(admin.ModelAdmin, "save_model") as super_save,
            patch("admin_portal.admin.LabAssignment.objects.filter") as lab_filter,
        ):
            model_admin.save_model(request, user, form=None, change=True)
            super_save.assert_called_once()
            lab_filter.assert_called_once_with(enrollment__user_id=user.user_id)

        self.assertIsNone(user.termination_date)
        self.assertIsNone(user.termination_reason)
        self.assertIsInstance(user.access_blocked_at, datetime)
        self.assertEqual(user.access_blocked_reason, "Tạm khóa kiểm tra")

        # Unlocking clears access_blocked_at and access_blocked_reason
        user.is_access_blocked = False
        user.access_blocked_at = timezone.now()
        user.access_blocked_reason = "Lý do cũ"
        with (
            patch.object(admin.ModelAdmin, "save_model"),
            patch("admin_portal.admin.LabAssignment.objects.filter"),
        ):
            model_admin.save_model(request, user, form=None, change=True)

        self.assertIsNone(user.access_blocked_at)
        self.assertIsNone(user.access_blocked_reason)


if __name__ == "__main__":
    unittest.main()
