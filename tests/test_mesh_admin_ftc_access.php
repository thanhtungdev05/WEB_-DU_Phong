<?php

declare(strict_types=1);

require_once dirname(__DIR__) . '/api/lib/rbac.php';

function assert_true(bool $cond, string $msg): void
{
    if (!$cond) {
        fwrite(STDERR, "FAIL: {$msg}\n");
        exit(1);
    }
}

// 1. Positive role checks (Admin - FTC and above)
foreach (['SUPER_ADMIN', 'DEV', 'ADMIN', 'ADMIN_FTC'] as $role) {
    assert_true(
        rbac_user_can_access_mesh_lab(['role' => $role, 'is_terminated' => false, 'is_access_blocked' => false]),
        "Role {$role} must be allowed Mesh Lab access"
    );
}

// 2. Negative role checks (below Admin - FTC, null, terminated, blocked)
foreach (['ADMIN_BRANCH', 'ADMIN_SOC', 'KTV', 'USER', '', 'UNKNOWN'] as $role) {
    assert_true(
        !rbac_user_can_access_mesh_lab(['role' => $role, 'is_terminated' => false, 'is_access_blocked' => false]),
        "Role {$role} must NOT be allowed Mesh Lab access"
    );
}

assert_true(!rbac_user_can_access_mesh_lab(null), 'Null user must NOT access Mesh Lab');
assert_true(
    !rbac_user_can_access_mesh_lab(['role' => 'ADMIN_FTC', 'is_terminated' => true, 'is_access_blocked' => false]),
    'Terminated ADMIN_FTC must NOT access Mesh Lab'
);
assert_true(
    !rbac_user_can_access_mesh_lab(['role' => 'SUPER_ADMIN', 'is_terminated' => false, 'is_access_blocked' => true]),
    'Access-blocked SUPER_ADMIN must NOT access Mesh Lab'
);

// 3. Static contract checks on api/index.php (direct email login + server-side mesh-grant gate)
$apiPhp = (string)file_get_contents(dirname(__DIR__) . '/api/index.php');
assert_true(str_contains($apiPhp, 'login_or_register_fpt_user'), 'Direct email login helper must be enabled');
assert_true(str_contains($apiPhp, 'fpt_direct_login'), 'Direct email login event must be recorded');
assert_true(
    str_contains($apiPhp, "in_array(\$action, ['register', 'send-verification', 'verify', 'password-reset', 'reset-password'], true)"),
    'Password register/reset must remain blocked with 410 auth/iam-only'
);
assert_true(
    str_contains($apiPhp, "if (!rbac_user_can_access_mesh_lab(\$user))"),
    '/learning/mesh-grant must enforce rbac_user_can_access_mesh_lab($user)'
);
assert_true(
    str_contains($apiPhp, "fail(403, 'mesh-lab-grant-forbidden'"),
    '/learning/mesh-grant must return 403 mesh-lab-grant-forbidden for unauthorized users'
);

// 4. Separate cache files & SQL gating in api/lib/training_classes.php
$trainingPhp = (string)file_get_contents(dirname(__DIR__) . '/api/lib/training_classes.php');
assert_true(
    str_contains($trainingPhp, "'learning_catalog_mesh_preview.json' : 'learning_catalog.json'"),
    'Learning catalog file cache must be isolated between Admin-FTC+ preview and standard catalog'
);
assert_true(
    str_contains($trainingPhp, 'AND lab.lab_id NOT IN ($notInList)'),
    'Standard catalog query must exclude all Mesh labs even if DB is pre-088'
);
assert_true(
    str_contains($trainingPhp, 'AND (lab.is_active = TRUE OR lab.lab_id IN ($inList))'),
    'Admin-FTC+ catalog query must include inactive preview Mesh labs'
);

// 5. Verify all 8 Mesh labs are listed in RBAC_MESH_LAB_ALL_IDS
$expectedAll = [
    'LAB_AX3000CV2_07',
    'LAB_AX3000HV2_07',
    'LAB_AX3000HV2_08',
    'LAB_AX3000S_07',
    'LAB_AX3000S_08',
    'LAB_BE12000_07',
    'LAB_ONT_BE6500C_07',
    'LAB_AX3000GZV3_07',
];
foreach ($expectedAll as $labId) {
    assert_true(in_array($labId, RBAC_MESH_LAB_ALL_IDS, true), "Missing {$labId} in RBAC_MESH_LAB_ALL_IDS");
}

// 6. Verify migration 088 exists and deactivates all 8 Mesh labs
$mig088 = (string)file_get_contents(dirname(__DIR__) . '/api/migrations/088_deactivate_mesh_labs_for_admin_ftc_preview.sql');
assert_true(str_contains($mig088, 'SET is_active = FALSE'), 'Migration 088 must set is_active = FALSE');
foreach ($expectedAll as $labId) {
    assert_true(str_contains($mig088, "'{$labId}'"), "Migration 088 must include {$labId}");
}

// 7. Behavioral test of training_class_learning_catalog() using SQLite PDO (if available)
if (in_array('sqlite', PDO::getAvailableDrivers(), true)) {
    require_once dirname(__DIR__) . '/api/lib/training_classes.php';
    if (!function_exists('env_int')) {
        function env_int(string $key, int $default, int $min = 0, int $max = PHP_INT_MAX): int {
            return $default;
        }
    }
    $pdo = new PDO('sqlite::memory:');
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
    $pdo->exec('CREATE TABLE device_catalog (device_id TEXT PRIMARY KEY, device_name TEXT, model TEXT, sort_order INT, is_active INT)');
    $pdo->exec('CREATE TABLE lab_catalog (lab_id TEXT PRIMARY KEY, device_id TEXT, lab_name TEXT, sort_order INT, is_active INT)');
    $pdo->exec("INSERT INTO device_catalog VALUES ('DEV_AX3000CV2', 'AX3000CV2', 'AX3000CV2', 1, 1)");
    $pdo->exec("INSERT INTO lab_catalog VALUES ('LAB_AX3000CV2_01', 'DEV_AX3000CV2', 'Bai 1', 1, 1)");
    $pdo->exec("INSERT INTO lab_catalog VALUES ('LAB_AX3000CV2_07', 'DEV_AX3000CV2', 'Bai 7 Mesh', 7, 0)");

    $cacheDir = rtrim(sys_get_temp_dir(), DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR . 'ftc-catalog-cache';
    @unlink($cacheDir . DIRECTORY_SEPARATOR . 'learning_catalog.json');
    @unlink($cacheDir . DIRECTORY_SEPARATOR . 'learning_catalog_mesh_preview.json');

    $ktvCatalog = training_class_learning_catalog($pdo, ['role' => 'KTV', 'is_terminated' => false, 'is_access_blocked' => false]);
    $ftcCatalog = training_class_learning_catalog($pdo, ['role' => 'ADMIN_FTC', 'is_terminated' => false, 'is_access_blocked' => false]);
    $ktvLabs = array_column($ktvCatalog[0]['labs'] ?? [], 'lab_id');
    $ftcLabs = array_column($ftcCatalog[0]['labs'] ?? [], 'lab_id');
    assert_true($ktvLabs === ['LAB_AX3000CV2_01'], 'KTV must NOT see inactive Mesh lab in catalog');
    assert_true($ftcLabs === ['LAB_AX3000CV2_01', 'LAB_AX3000CV2_07'], 'ADMIN_FTC must see inactive preview Mesh lab in catalog');

    @unlink($cacheDir . DIRECTORY_SEPARATOR . 'learning_catalog.json');
    @unlink($cacheDir . DIRECTORY_SEPARATOR . 'learning_catalog_mesh_preview.json');
}

echo "Mesh Admin - FTC+ access & catalog gating tests passed.\n";
