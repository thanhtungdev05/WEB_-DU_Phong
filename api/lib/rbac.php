<?php

declare(strict_types=1);

/**
 * Shared RBAC role definitions, permission checks, and schema-aware data scoping.
 *
 * Compatible with both pre-072 schemas (DEV role, no user_admin_scopes/business_domain)
 * and post-072 schemas so local live preview works safely without altering shared DBs.
 */

const RBAC_CANONICAL_ROLE_CODES = [
    'SUPER_ADMIN',
    'ADMIN',
    'ADMIN_FTC',
    'ADMIN_BRANCH',
    'KTV',
];

const RBAC_SOC_REGION_CODES = ['SOC', 'TSOC', 'PSOC'];

const RBAC_MESH_LAB_ALLOWED_ROLES = [
    'SUPER_ADMIN',
    'ADMIN',
    'ADMIN_FTC',
];

const RBAC_MESH_LAB_PREVIEW_IDS = [
    'LAB_AX3000CV2_07',
    'LAB_AX3000HV2_07',
    'LAB_AX3000HV2_08',
    'LAB_AX3000S_07',
    'LAB_BE12000_07',
    'LAB_ONT_BE6500C_07',
    'LAB_AX3000GZV3_07',
];

const RBAC_MESH_LAB_ALL_IDS = [
    'LAB_AX3000CV2_07',
    'LAB_AX3000HV2_07',
    'LAB_AX3000HV2_08',
    'LAB_AX3000S_07',
    'LAB_AX3000S_08',
    'LAB_BE12000_07',
    'LAB_ONT_BE6500C_07',
    'LAB_AX3000GZV3_07',
];

function rbac_user_can_access_mesh_lab(?array $user): bool
{
    if (!$user) {
        return false;
    }
    $isTerminated = function_exists('database_boolean')
        ? database_boolean($user['is_terminated'] ?? false)
        : (bool) filter_var($user['is_terminated'] ?? false, FILTER_VALIDATE_BOOLEAN);
    $isAccessBlocked = function_exists('database_boolean')
        ? database_boolean($user['is_access_blocked'] ?? false)
        : (bool) filter_var($user['is_access_blocked'] ?? false, FILTER_VALIDATE_BOOLEAN);
    if ($isTerminated || $isAccessBlocked) {
        return false;
    }
    $roleCode = rbac_normalize_role_code($user['role'] ?? null);
    if ($roleCode !== null && in_array($roleCode, RBAC_MESH_LAB_ALLOWED_ROLES, true)) {
        return true;
    }
    return function_exists('rbac_user_can') && rbac_user_can($user, 'manageDatabase');
}

function rbac_normalize_role_code(mixed $role): ?string
{
    if (!is_scalar($role)) {
        return null;
    }
    $code = strtoupper(trim((string) $role));
    if ($code === 'USER') {
        $code = 'KTV';
    } elseif ($code === 'DEV') {
        $code = 'SUPER_ADMIN';
    } elseif ($code === 'ADMIN_SOC') {
        $code = 'ADMIN_BRANCH';
    }
    return in_array($code, RBAC_CANONICAL_ROLE_CODES, true) ? $code : null;
}

function rbac_canonical_roles(): array
{
    return [
        'SUPER_ADMIN' => [
            'role_code' => 'SUPER_ADMIN',
            'role_name' => 'SuperAdmin',
            'is_admin' => true,
            'can_export_reports' => true,
            'sort_order' => 1,
            'data_scope' => 'ALL',
            'permissions' => [
                'manageDatabase' => true,
                'createRoster' => true,
                'editRoster' => true,
                'deleteRoster' => true,
                'viewRoster' => true,
                'createClasses' => true,
                'editClasses' => true,
                'deleteClasses' => true,
                'viewClasses' => true,
                'viewDashboard' => true,
                'exportReports' => true,
                'viewDirectory' => true,
                'editDirectory' => true,
                'practiceDevices' => true,
                'viewPersonalDashboard' => true,
                'dataScope' => 'ALL',
            ],
        ],
        'ADMIN' => [
            'role_code' => 'ADMIN',
            'role_name' => 'Admin',
            'is_admin' => true,
            'can_export_reports' => true,
            'sort_order' => 2,
            'data_scope' => 'ALL',
            'permissions' => [
                'manageDatabase' => false,
                'createRoster' => true,
                'editRoster' => true,
                'deleteRoster' => true,
                'viewRoster' => true,
                'createClasses' => true,
                'editClasses' => true,
                'deleteClasses' => true,
                'viewClasses' => true,
                'viewDashboard' => true,
                'exportReports' => true,
                'viewDirectory' => true,
                'editDirectory' => true,
                'practiceDevices' => true,
                'viewPersonalDashboard' => true,
                'dataScope' => 'ALL',
            ],
        ],
        'ADMIN_FTC' => [
            'role_code' => 'ADMIN_FTC',
            'role_name' => 'Admin - FTC (Giảng viên)',
            'is_admin' => true,
            'can_export_reports' => true,
            'sort_order' => 3,
            'data_scope' => 'ALL',
            'permissions' => [
                'manageDatabase' => false,
                'createRoster' => false,
                'editRoster' => false,
                'deleteRoster' => false,
                'viewRoster' => true,
                'createClasses' => true,
                'editClasses' => true,
                'deleteClasses' => true,
                'viewClasses' => true,
                'viewDashboard' => true,
                'exportReports' => true,
                'viewDirectory' => true,
                'editDirectory' => false,
                'practiceDevices' => true,
                'viewPersonalDashboard' => true,
                'dataScope' => 'ALL',
            ],
        ],
        'ADMIN_BRANCH' => [
            'role_code' => 'ADMIN_BRANCH',
            'role_name' => 'Admin - Chi nhánh / SOC',
            'is_admin' => true,
            'can_export_reports' => true,
            'sort_order' => 4,
            'data_scope' => 'BRANCH',
            'permissions' => [
                'manageDatabase' => false,
                'createRoster' => false,
                'editRoster' => false,
                'deleteRoster' => false,
                'viewRoster' => true,
                'createClasses' => true,
                'editClasses' => true,
                'deleteClasses' => true,
                'viewClasses' => true,
                'viewDashboard' => true,
                'exportReports' => true,
                'viewDirectory' => false,
                'editDirectory' => false,
                'practiceDevices' => true,
                'viewPersonalDashboard' => true,
                'dataScope' => 'BRANCH',
            ],
        ],
        'KTV' => [
            'role_code' => 'KTV',
            'role_name' => 'User (KTV TINPNC/SOC)',
            'is_admin' => false,
            'can_export_reports' => false,
            'sort_order' => 5,
            'data_scope' => 'SELF',
            'permissions' => [
                'manageDatabase' => false,
                'createRoster' => false,
                'editRoster' => false,
                'deleteRoster' => false,
                'viewRoster' => false,
                'createClasses' => false,
                'editClasses' => false,
                'deleteClasses' => false,
                'viewClasses' => false,
                'viewDashboard' => false,
                'exportReports' => false,
                'viewDirectory' => false,
                'editDirectory' => false,
                'practiceDevices' => true,
                'viewPersonalDashboard' => true,
                'dataScope' => 'SELF',
            ],
        ],
    ];
}

function rbac_schema_flags(PDO $pdo, bool $reset = false): array
{
    static $cache = [];
    $key = spl_object_id($pdo);
    if (!$reset && isset($cache[$key])) {
        return $cache[$key];
    }

    $flags = [
        'has_role_capabilities' => false,
        'has_directory_capabilities' => false,
        'has_branch_admin_directory' => false,
        'has_region_business_domain' => false,
        'has_user_admin_scopes' => false,
        'has_class_scope_columns' => false,
        'has_v_ktv_business_domain' => false,
        'has_is_reportable_ktv' => false,
    ];

    try {
        $driver = strtolower((string) $pdo->getAttribute(PDO::ATTR_DRIVER_NAME));
        if ($driver !== 'pgsql') {
            $cache[$key] = $flags;
            return $flags;
        }

        $colStmt = $pdo->query("
            SELECT table_name, column_name
              FROM information_schema.columns
             WHERE table_schema = 'public'
               AND (
                    (table_name = 'roles' AND column_name IN ('data_scope', 'can_manage_database', 'can_view_directory', 'can_edit_directory'))
                    OR (table_name = 'regions' AND column_name = 'business_domain')
                    OR (table_name = 'v_ktv_directory' AND column_name IN ('business_domain', 'is_reportable_ktv'))
                    OR (table_name = 'users' AND column_name = 'is_reportable_ktv')
                    OR (table_name = 'training_classes' AND column_name IN ('owner_domain', 'deleted_at'))
               )
        ");
        $found = [];
        foreach ($colStmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $found[$row['table_name']][$row['column_name']] = true;
        }

        $tblStmt = $pdo->query("
            SELECT to_regclass('public.user_admin_scopes') IS NOT NULL AS has_scopes,
                   to_regclass('public.branch_admin_directory') IS NOT NULL AS has_directory
        ");
        $tblRow = $tblStmt ? $tblStmt->fetch(PDO::FETCH_ASSOC) : null;

        $flags['has_role_capabilities'] =
            !empty($found['roles']['data_scope']) && !empty($found['roles']['can_manage_database']);
        $flags['has_directory_capabilities'] =
            !empty($found['roles']['can_view_directory']) && !empty($found['roles']['can_edit_directory']);
        $flags['has_branch_admin_directory'] = !empty($tblRow['has_directory']);
        $flags['has_region_business_domain'] = !empty($found['regions']['business_domain']);
        $flags['has_v_ktv_business_domain'] = !empty($found['v_ktv_directory']['business_domain']);
        $flags['has_is_reportable_ktv'] =
            !empty($found['users']['is_reportable_ktv']) && !empty($found['v_ktv_directory']['is_reportable_ktv']);
        $flags['has_user_admin_scopes'] = !empty($tblRow['has_scopes']);
        $flags['has_class_scope_columns'] =
            !empty($found['training_classes']['owner_domain']) && !empty($found['training_classes']['deleted_at']);
    } catch (Throwable) {
        // Leave default false flags if metadata lookup fails.
    }

    $cache[$key] = $flags;
    return $flags;
}

function rbac_role_definition(string $roleCode, ?array $dbRow = null): array
{
    $normalized = rbac_normalize_role_code($roleCode) ?? 'KTV';
    $canonical = rbac_canonical_roles();
    $def = $canonical[$normalized];

    if ($dbRow !== null) {
        if (!empty($dbRow['role_name'])) {
            $def['role_name'] = (string) $dbRow['role_name'];
        }
        if (array_key_exists('is_admin', $dbRow) && $dbRow['is_admin'] !== null) {
            $def['is_admin'] = (bool) $dbRow['is_admin'];
        }
        if (array_key_exists('sort_order', $dbRow) && $dbRow['sort_order'] !== null) {
            $def['sort_order'] = (int) $dbRow['sort_order'];
        }
        // Only override canonical capability flags if schema 072 columns exist on the DB row
        if (array_key_exists('data_scope', $dbRow) && is_string($dbRow['data_scope']) && $dbRow['data_scope'] !== '') {
            $dbScope = strtoupper(trim($dbRow['data_scope']));
            if ($dbScope === 'SOC') {
                $dbScope = 'BRANCH';
            }
            $def['data_scope'] = $dbScope;
            $def['permissions']['dataScope'] = $def['data_scope'];
        }
        $dbPermMap = [
            'can_manage_database' => 'manageDatabase',
            'can_create_roster' => 'createRoster',
            'can_edit_roster' => 'editRoster',
            'can_delete_roster' => 'deleteRoster',
            'can_view_roster' => 'viewRoster',
            'can_create_classes' => 'createClasses',
            'can_edit_classes' => 'editClasses',
            'can_delete_classes' => 'deleteClasses',
            'can_view_classes' => 'viewClasses',
            'can_view_dashboard' => 'viewDashboard',
            'can_export_reports' => 'exportReports',
            'can_view_directory' => 'viewDirectory',
            'can_edit_directory' => 'editDirectory',
            'can_practice_devices' => 'practiceDevices',
            'can_view_personal_dashboard' => 'viewPersonalDashboard',
        ];
        if (array_key_exists('can_manage_database', $dbRow)) {
            foreach ($dbPermMap as $col => $permKey) {
                if (array_key_exists($col, $dbRow) && $dbRow[$col] !== null) {
                    $def['permissions'][$permKey] = (bool) $dbRow[$col];
                }
            }
            $def['can_export_reports'] = $def['permissions']['exportReports'];
        }
    }

    return $def;
}

function rbac_user_permissions(array $user): array
{
    $roleCode = rbac_normalize_role_code($user['role'] ?? null) ?? 'KTV';
    $def = rbac_role_definition($roleCode, $user);
    $perms = $def['permissions'];

    $isTerminated = !empty($user['is_terminated']);
    $isBlocked = !empty($user['is_access_blocked']);
    if ($isTerminated || $isBlocked) {
        foreach ($perms as $k => $v) {
            if ($k !== 'dataScope') {
                $perms[$k] = false;
            }
        }
        return $perms;
    }

    if (array_key_exists('permissions', $user) && is_array($user['permissions'])) {
        foreach ($user['permissions'] as $k => $v) {
            if (array_key_exists($k, $perms)) {
                $perms[$k] = $k === 'dataScope' ? (string) $v : (bool) $v;
            }
        }
    }

    return $perms;
}

function rbac_user_can(array $user, string $permission): bool
{
    if (!empty($user['is_terminated']) || !empty($user['is_access_blocked'])) {
        return false;
    }
    $perms = rbac_user_permissions($user);
    if ($permission === 'admin') {
        $roleCode = rbac_normalize_role_code($user['role'] ?? null) ?? 'KTV';
        $def = rbac_role_definition($roleCode, $user);
        return (bool) ($def['is_admin'] ?? false);
    }
    return !empty($perms[$permission]);
}

function rbac_normalize_uuid(mixed $value): ?string
{
    if (!is_scalar($value)) {
        return null;
    }
    $clean = strtolower(trim((string) $value));
    return preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iD', $clean)
        ? $clean
        : null;
}

function rbac_normalize_uuid_list(array $values): array
{
    $out = [];
    foreach ($values as $value) {
        $uuid = rbac_normalize_uuid($value);
        if ($uuid !== null) {
            $out[$uuid] = $uuid;
        }
    }
    return array_values($out);
}

function rbac_is_soc_region_expr(string $regionAlias, bool $hasBusinessDomain): string
{
    if ($hasBusinessDomain) {
        return "UPPER(COALESCE({$regionAlias}.business_domain, 'TINPNC')) = 'SOC'";
    }
    $codes = implode("', '", RBAC_SOC_REGION_CODES);
    return "UPPER(COALESCE({$regionAlias}.region_code, '')) IN ('{$codes}')";
}

function rbac_expand_branch_scope_rows(
    PDO $pdo,
    array $requestedRegionIds,
    array $requestedUnitIds
): array {
    $regionIds = rbac_normalize_uuid_list($requestedRegionIds);
    $unitIds = rbac_normalize_uuid_list($requestedUnitIds);

    $validRegionIds = [];
    $regionCodes = [];
    $regionNames = [];
    if ($regionIds) {
        $placeholders = [];
        $params = [];
        foreach ($regionIds as $idx => $rid) {
            $key = ':rid_' . $idx;
            $placeholders[] = "CAST({$key} AS uuid)";
            $params[$key] = $rid;
        }
        $stmt = $pdo->prepare("
            SELECT r.region_id, r.region_code, r.region_name
              FROM regions r
             WHERE r.is_active = TRUE
               AND r.region_id IN (" . implode(', ', $placeholders) . ")
             ORDER BY r.region_code ASC
        ");
        $stmt->execute($params);
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $rid = rbac_normalize_uuid($row['region_id'] ?? null);
            if ($rid !== null) {
                $validRegionIds[] = $rid;
                $regionCodes[] = (string) $row['region_code'];
                $regionNames[] = (string) $row['region_name'];
            }
        }
    }

    $effectiveUnitIds = [];
    $effectiveUnitCodes = [];
    $effectiveUnitNames = [];
    $allRegionIds = $validRegionIds;

    $whereParts = [];
    $params = [];
    if ($validRegionIds) {
        $rPh = [];
        foreach ($validRegionIds as $idx => $rid) {
            $key = ':erid_' . $idx;
            $rPh[] = "CAST({$key} AS uuid)";
            $params[$key] = $rid;
        }
        $whereParts[] = 'u.region_id IN (' . implode(', ', $rPh) . ')';
    }
    if ($unitIds) {
        $uPh = [];
        foreach ($unitIds as $idx => $uid) {
            $key = ':euid_' . $idx;
            $uPh[] = "CAST({$key} AS uuid)";
            $params[$key] = $uid;
        }
        $whereParts[] = 'u.unit_id IN (' . implode(', ', $uPh) . ')';
    }

    if ($whereParts) {
        $stmt = $pdo->prepare("
            SELECT u.unit_id, u.unit_code, u.unit_name, u.region_id, r.region_code, r.region_name
              FROM org_units u
              JOIN regions r ON r.region_id = u.region_id
             WHERE u.is_active = TRUE
               AND r.is_active = TRUE
               AND (" . implode(' OR ', $whereParts) . ")
             ORDER BY r.region_code ASC, u.unit_code ASC
        ");
        $stmt->execute($params);
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $uid = rbac_normalize_uuid($row['unit_id'] ?? null);
            $rid = rbac_normalize_uuid($row['region_id'] ?? null);
            if ($uid === null) {
                continue;
            }
            $effectiveUnitIds[$uid] = $uid;
            $effectiveUnitCodes[$uid] = (string) $row['unit_code'];
            $effectiveUnitNames[$uid] = (string) $row['unit_name'];
            if ($rid !== null) {
                $allRegionIds[] = $rid;
            }
            $regionCodes[] = (string) $row['region_code'];
            $regionNames[] = (string) $row['region_name'];
        }
    }

    return [
        'direct_region_ids' => array_values(array_unique($validRegionIds)),
        'direct_unit_ids' => array_values(array_intersect($unitIds, array_values($effectiveUnitIds))),
        'region_ids' => array_values(array_unique($allRegionIds)),
        'unit_ids' => array_values($effectiveUnitIds),
        'region_codes' => array_values(array_unique($regionCodes)),
        'unit_codes' => array_values($effectiveUnitCodes),
        'unit_names' => array_values($effectiveUnitNames),
    ];
}

function rbac_expand_tinpnc_scope_rows(
    PDO $pdo,
    array $requestedRegionIds,
    array $requestedUnitIds,
    bool $hasBusinessDomain = false
): array {
    unset($hasBusinessDomain);
    return rbac_expand_branch_scope_rows($pdo, $requestedRegionIds, $requestedUnitIds);
}

function rbac_default_preview_branch_scope(PDO $pdo, bool $hasBusinessDomain = false): array
{
    unset($hasBusinessDomain);
    $stmt = $pdo->query("
        SELECT u.unit_id, u.region_id
          FROM org_units u
          JOIN regions r ON r.region_id = u.region_id
         WHERE u.is_active = TRUE
           AND r.is_active = TRUE
           AND UPPER(u.unit_code) LIKE 'THN01%'
         ORDER BY u.unit_code ASC
         LIMIT 25
    ");
    $rows = $stmt ? $stmt->fetchAll(PDO::FETCH_ASSOC) : [];
    if (!$rows) {
        $stmt = $pdo->query("
            SELECT u.unit_id, u.region_id
              FROM org_units u
              JOIN regions r ON r.region_id = u.region_id
             WHERE u.is_active = TRUE
               AND r.is_active = TRUE
             ORDER BY r.region_code ASC, u.unit_code ASC
             LIMIT 3
        ");
        $rows = $stmt ? $stmt->fetchAll(PDO::FETCH_ASSOC) : [];
    }
    $unitIds = rbac_normalize_uuid_list(array_map(static fn ($row) => $row['unit_id'] ?? null, $rows));
    return rbac_expand_branch_scope_rows($pdo, [], $unitIds);
}

function rbac_resolve_actor_scope(PDO $pdo, array $actor): array
{
    $flags = rbac_schema_flags($pdo);
    $hasBusinessDomain = !empty($flags['has_region_business_domain']);
    $roleCode = rbac_normalize_role_code($actor['role'] ?? null) ?? 'KTV';
    $def = rbac_role_definition($roleCode, $actor);
    $dataScope = strtoupper((string) ($def['data_scope'] ?? 'SELF'));
    $userId = trim((string) ($actor['user_id'] ?? ''));

    if ($dataScope === 'ALL') {
        return [
            'role_code' => $roleCode,
            'data_scope' => 'ALL',
            'user_id' => $userId,
            'direct_region_ids' => [],
            'direct_unit_ids' => [],
            'region_ids' => [],
            'unit_ids' => [],
            'region_codes' => [],
            'unit_codes' => [],
            'unit_names' => [],
            'include_unassigned_ftc' => true,
            'is_preview' => !empty($actor['is_dev_preview']),
            'label' => 'Toàn quốc (TINPNC + SOC + FTC)',
            'cache_key' => 'ALL',
        ];
    }

    if ($dataScope === 'TINPNC') {
        return [
            'role_code' => $roleCode,
            'data_scope' => 'TINPNC',
            'user_id' => $userId,
            'direct_region_ids' => [],
            'direct_unit_ids' => [],
            'region_ids' => [],
            'unit_ids' => [],
            'region_codes' => [],
            'unit_codes' => [],
            'unit_names' => [],
            'include_unassigned_ftc' => true,
            'is_preview' => !empty($actor['is_dev_preview']),
            'label' => 'TINPNC + FTC (ẩn khối SOC)',
            'cache_key' => 'TINPNC',
        ];
    }

    if ($dataScope === 'SOC') {
        $dataScope = 'BRANCH';
    }

    if ($dataScope === 'BRANCH') {
        $expanded = [
            'direct_region_ids' => [],
            'direct_unit_ids' => [],
            'region_ids' => [],
            'unit_ids' => [],
            'region_codes' => [],
            'unit_codes' => [],
            'unit_names' => [],
        ];

        if (!empty($actor['is_dev_preview'])) {
            $previewScope = is_array($actor['dev_preview_scope'] ?? null) ? $actor['dev_preview_scope'] : null;
            $reqUnits = ($previewScope !== null && is_array($previewScope['unit_ids'] ?? null))
                ? $previewScope['unit_ids']
                : [];
            if ($reqUnits) {
                $expanded = rbac_expand_branch_scope_rows($pdo, [], $reqUnits);
            }
            if (empty($expanded['unit_ids'])) {
                $expanded = rbac_default_preview_branch_scope($pdo, $hasBusinessDomain);
            }
        } elseif (!empty($flags['has_user_admin_scopes']) && $userId !== '') {
            $stmt = $pdo->prepare("
                SELECT scope_type, region_id, unit_id
                  FROM user_admin_scopes
                 WHERE user_id = CAST(:user_id AS uuid)
            ");
            $stmt->execute([':user_id' => $userId]);
            $reqRegions = [];
            $reqUnits = [];
            foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
                if (($row['scope_type'] ?? '') === 'REGION' && !empty($row['region_id'])) {
                    $reqRegions[] = (string) $row['region_id'];
                } elseif (($row['scope_type'] ?? '') === 'UNIT' && !empty($row['unit_id'])) {
                    $reqUnits[] = (string) $row['unit_id'];
                }
            }
            if ($reqRegions || $reqUnits) {
                $expanded = rbac_expand_branch_scope_rows($pdo, $reqRegions, $reqUnits);
            }
        }

        $unitCodes = $expanded['unit_codes'];
        $regionCodes = $expanded['region_codes'];
        if ($unitCodes) {
            $previewCodes = array_slice($unitCodes, 0, 3);
            $extra = count($unitCodes) - count($previewCodes);
            $label = 'Chi nhánh: ' . implode(', ', $previewCodes) . ($extra > 0 ? " (+{$extra})" : '');
        } elseif ($regionCodes) {
            $label = 'Chi nhánh / SOC: ' . implode(', ', $regionCodes);
        } else {
            $label = 'Chi nhánh / SOC (chưa gán phạm vi)';
        }

        $hashSource = json_encode([$expanded['region_ids'], $expanded['unit_ids']], JSON_UNESCAPED_UNICODE);
        $cacheKey = $expanded['unit_ids'] ? ('BRANCH_' . substr(sha1((string) $hashSource), 0, 16)) : 'BRANCH_EMPTY';

        return [
            'role_code' => $roleCode,
            'data_scope' => 'BRANCH',
            'user_id' => $userId,
            'direct_region_ids' => $expanded['direct_region_ids'],
            'direct_unit_ids' => $expanded['direct_unit_ids'],
            'region_ids' => $expanded['region_ids'],
            'unit_ids' => $expanded['unit_ids'],
            'region_codes' => $regionCodes,
            'unit_codes' => $unitCodes,
            'unit_names' => $expanded['unit_names'],
            'include_unassigned_ftc' => false,
            'is_preview' => !empty($actor['is_dev_preview']),
            'label' => $label,
            'cache_key' => $cacheKey,
        ];
    }

    return [
        'role_code' => $roleCode,
        'data_scope' => 'SELF',
        'user_id' => $userId,
        'direct_region_ids' => [],
        'direct_unit_ids' => [],
        'region_ids' => [],
        'unit_ids' => [],
        'region_codes' => [],
        'unit_codes' => [],
        'unit_names' => [],
        'include_unassigned_ftc' => false,
        'is_preview' => !empty($actor['is_dev_preview']),
        'label' => 'Cá nhân (KTV)',
        'cache_key' => 'SELF_' . ($userId !== '' ? $userId : 'anon'),
    ];
}

function rbac_bind_uuid_in_clause(string $columnSql, array $ids, array &$params, string $prefix): string
{
    $clean = rbac_normalize_uuid_list($ids);
    if (!$clean) {
        return '1 = 0';
    }
    $placeholders = [];
    foreach ($clean as $idx => $id) {
        $key = ':' . $prefix . '_' . $idx;
        $placeholders[] = "CAST({$key} AS uuid)";
        $params[$key] = $id;
    }
    return $columnSql . ' IN (' . implode(', ', $placeholders) . ')';
}

function rbac_ktv_directory_predicate(
    array $scope,
    array &$params,
    string $alias = 'roster',
    string $prefix = 'rbac_ktv',
    bool $hasBusinessDomain = false
): string {
    $dataScope = (string) ($scope['data_scope'] ?? 'SELF');
    if ($dataScope === 'ALL') {
        return '1 = 1';
    }
    $socExpr = rbac_is_soc_region_expr($alias, $hasBusinessDomain);
    if ($dataScope === 'TINPNC') {
        return "(COALESCE({$alias}.location_assigned, FALSE) = FALSE OR {$alias}.unit_id IS NULL OR NOT ({$socExpr}))";
    }
    if ($dataScope === 'BRANCH' || $dataScope === 'SOC') {
        $unitIn = rbac_bind_uuid_in_clause("{$alias}.unit_id", $scope['unit_ids'] ?? [], $params, $prefix . '_unit');
        if ($unitIn === '1 = 0') {
            return '1 = 0';
        }
        return "(COALESCE({$alias}.location_assigned, FALSE) = TRUE AND {$unitIn})";
    }
    $uid = trim((string) ($scope['user_id'] ?? ''));
    if ($uid === '') {
        return '1 = 0';
    }
    $key = ':' . $prefix . '_self_uid';
    $params[$key] = $uid;
    return "{$alias}.user_id = CAST({$key} AS uuid)";
}

function rbac_users_predicate(
    array $scope,
    array &$params,
    string $userAlias = 'u',
    string $regionAlias = 'r',
    string $prefix = 'rbac_u',
    bool $hasBusinessDomain = false
): string {
    $dataScope = (string) ($scope['data_scope'] ?? 'SELF');
    if ($dataScope === 'ALL') {
        return '1 = 1';
    }
    $socExpr = rbac_is_soc_region_expr($regionAlias, $hasBusinessDomain);
    if ($dataScope === 'TINPNC') {
        return "({$userAlias}.unit_id IS NULL OR {$regionAlias}.region_id IS NULL OR NOT ({$socExpr}))";
    }
    if ($dataScope === 'BRANCH' || $dataScope === 'SOC') {
        $unitIn = rbac_bind_uuid_in_clause("{$userAlias}.unit_id", $scope['unit_ids'] ?? [], $params, $prefix . '_unit');
        if ($unitIn === '1 = 0') {
            return '1 = 0';
        }
        return "({$unitIn} AND {$regionAlias}.region_id IS NOT NULL)";
    }
    $uid = trim((string) ($scope['user_id'] ?? ''));
    if ($uid === '') {
        return '1 = 0';
    }
    $key = ':' . $prefix . '_self_uid';
    $params[$key] = $uid;
    return "{$userAlias}.user_id = CAST({$key} AS uuid)";
}

function rbac_region_org_predicate(
    array $scope,
    array &$params,
    string $regionAlias = 'region',
    string $unitAlias = 'unit',
    string $prefix = 'rbac_org',
    bool $hasBusinessDomain = false
): string {
    $dataScope = (string) ($scope['data_scope'] ?? 'SELF');
    if ($dataScope === 'ALL') {
        return '1 = 1';
    }
    $socExpr = rbac_is_soc_region_expr($regionAlias, $hasBusinessDomain);
    if ($dataScope === 'TINPNC') {
        return "NOT ({$socExpr})";
    }
    if ($dataScope === 'BRANCH' || $dataScope === 'SOC') {
        if ($unitAlias !== '') {
            $unitIn = rbac_bind_uuid_in_clause("{$unitAlias}.unit_id", $scope['unit_ids'] ?? [], $params, $prefix . '_unit');
            if ($unitIn === '1 = 0') {
                return '1 = 0';
            }
            return "({$unitIn})";
        }
        $regIn = rbac_bind_uuid_in_clause("{$regionAlias}.region_id", $scope['region_ids'] ?? [], $params, $prefix . '_reg');
        if ($regIn === '1 = 0') {
            return '1 = 0';
        }
        return "({$regIn})";
    }
    return '1 = 0';
}

function rbac_training_class_visibility_sql(
    array $scope,
    array &$params,
    string $classAlias = 'tc',
    string $prefix = 'rbac_cls',
    array $schemaFlags = []
): string {
    $hasClassScope = !empty($schemaFlags['has_class_scope_columns']);
    $hasBusinessDomain = !empty($schemaFlags['has_region_business_domain']);
    $activeSql = $hasClassScope ? "{$classAlias}.deleted_at IS NULL" : '1 = 1';
    $dataScope = (string) ($scope['data_scope'] ?? 'SELF');
    $socExpr = rbac_is_soc_region_expr('r_vis', $hasBusinessDomain);

    if ($dataScope === 'ALL') {
        return $activeSql;
    }

    if ($dataScope === 'TINPNC') {
        $tinpncMemberExists = "
            EXISTS (
                SELECT 1
                  FROM class_enrollments ce_vis
                  JOIN users u_vis ON u_vis.user_id = ce_vis.user_id
                  LEFT JOIN org_units ou_vis ON ou_vis.unit_id = u_vis.unit_id AND ou_vis.is_active = TRUE
                  LEFT JOIN regions r_vis ON r_vis.region_id = ou_vis.region_id AND r_vis.is_active = TRUE
                 WHERE ce_vis.class_id = {$classAlias}.class_id
                   AND ce_vis.status <> 'withdrawn'
                   AND (u_vis.unit_id IS NULL OR r_vis.region_id IS NULL OR NOT ({$socExpr}))
            )
        ";
        $anyMemberExists = "
            EXISTS (
                SELECT 1
                  FROM class_enrollments ce_any
                 WHERE ce_any.class_id = {$classAlias}.class_id
                   AND ce_any.status <> 'withdrawn'
            )
        ";
        if ($hasClassScope) {
            $ownerSocExpr = rbac_is_soc_region_expr('r_own', $hasBusinessDomain);
            $ownerNotSocSql = "NOT EXISTS (SELECT 1 FROM regions r_own WHERE r_own.region_id = {$classAlias}.owner_region_id AND ({$ownerSocExpr}))";
            return "{$activeSql} AND (UPPER(COALESCE({$classAlias}.owner_domain, 'ALL')) IN ('ALL', 'TINPNC') OR (UPPER(COALESCE({$classAlias}.owner_domain, 'ALL')) = 'BRANCH' AND {$ownerNotSocSql}) OR {$tinpncMemberExists})";
        }
        return "{$activeSql} AND (NOT {$anyMemberExists} OR {$tinpncMemberExists})";
    }

    if ($dataScope === 'BRANCH' || $dataScope === 'SOC') {
        $unitInMember = rbac_bind_uuid_in_clause('u_vis.unit_id', $scope['unit_ids'] ?? [], $params, $prefix . '_mem_unit');
        if ($unitInMember === '1 = 0') {
            return '1 = 0';
        }
        $unitInOut = rbac_bind_uuid_in_clause('u_out.unit_id', $scope['unit_ids'] ?? [], $params, $prefix . '_out_unit');
        $noOutOfBranchMembers = "
            NOT EXISTS (
                SELECT 1
                  FROM class_enrollments ce_out
                  JOIN users u_out ON u_out.user_id = ce_out.user_id
                 WHERE ce_out.class_id = {$classAlias}.class_id
                   AND ce_out.status <> 'withdrawn'
                   AND (u_out.unit_id IS NULL OR NOT ({$unitInOut}))
            )
        ";
        $memberInBranch = "
            EXISTS (
                SELECT 1
                  FROM class_enrollments ce_vis
                  JOIN users u_vis ON u_vis.user_id = ce_vis.user_id
                  JOIN org_units ou_vis ON ou_vis.unit_id = u_vis.unit_id AND ou_vis.is_active = TRUE
                  JOIN regions r_vis ON r_vis.region_id = ou_vis.region_id AND r_vis.is_active = TRUE
                 WHERE ce_vis.class_id = {$classAlias}.class_id
                   AND ce_vis.status <> 'withdrawn'
                   AND {$unitInMember}
            )
        ";
        $actorUuid = empty($scope['is_preview']) ? rbac_normalize_uuid($scope['user_id'] ?? null) : null;
        if ($actorUuid !== null) {
            $actorKey = ':' . $prefix . '_actor_uid';
            $params[$actorKey] = $actorUuid;
            $actorCreatorSql = "{$classAlias}.created_by = CAST({$actorKey} AS uuid)";
        } else {
            $actorCreatorSql = '1 = 0';
        }
        if ($hasClassScope) {
            $ownerUnitIn = rbac_bind_uuid_in_clause("{$classAlias}.owner_unit_id", $scope['unit_ids'] ?? [], $params, $prefix . '_own_unit');
            $ownerRegionIn = rbac_bind_uuid_in_clause("{$classAlias}.owner_region_id", $scope['region_ids'] ?? [], $params, $prefix . '_own_reg');
            $ownedBranch = "(UPPER(COALESCE({$classAlias}.owner_domain, 'ALL')) = 'BRANCH' AND (({$ownerUnitIn}) OR ({$classAlias}.owner_unit_id IS NULL AND ({$ownerRegionIn})) OR {$memberInBranch} OR {$actorCreatorSql}))";
            return "{$activeSql} AND {$ownedBranch} AND {$noOutOfBranchMembers}";
        }
        $creatorIsBranchRole = "(EXISTS (SELECT 1 FROM users u_cr WHERE u_cr.user_id = {$classAlias}.created_by AND UPPER(u_cr.role) IN ('ADMIN_BRANCH', 'ADMIN_SOC')) OR {$actorCreatorSql})";
        return "{$activeSql} AND {$creatorIsBranchRole} AND ({$memberInBranch} OR {$actorCreatorSql}) AND {$noOutOfBranchMembers}";
    }

    return '1 = 0';
}

function rbac_class_membership_summaries_batch(PDO $pdo, array $classIds, array $scope, array $schemaFlags = []): array
{
    $cleanIds = rbac_normalize_uuid_list($classIds);
    if (!$cleanIds) {
        return [];
    }
    $hasBusinessDomain = !empty($schemaFlags['has_region_business_domain']);
    $socExpr = rbac_is_soc_region_expr('r', $hasBusinessDomain);
    $params = [];
    $inSql = rbac_bind_uuid_in_clause('ce.class_id', $cleanIds, $params, 'cms_cls');
    $stmt = $pdo->prepare("
        SELECT ce.class_id::text AS class_id,
               u.unit_id,
               CASE WHEN u.unit_id IS NOT NULL AND r.region_id IS NOT NULL AND ({$socExpr}) THEN TRUE ELSE FALSE END AS is_soc,
               CASE WHEN u.unit_id IS NULL OR r.region_id IS NULL THEN TRUE ELSE FALSE END AS is_unassigned
          FROM class_enrollments ce
          JOIN users u ON u.user_id = ce.user_id
          LEFT JOIN org_units ou ON ou.unit_id = u.unit_id AND ou.is_active = TRUE
          LEFT JOIN regions r ON r.region_id = ou.region_id AND r.is_active = TRUE
         WHERE {$inSql}
           AND ce.status <> 'withdrawn'
    ");
    $stmt->execute($params);
    $allowedUnits = array_flip(rbac_normalize_uuid_list($scope['unit_ids'] ?? []));
    $out = [];
    foreach ($cleanIds as $cid) {
        $out[$cid] = [
            'total' => 0,
            'soc_count' => 0,
            'tinpnc_count' => 0,
            'unassigned_count' => 0,
            'in_branch_count' => 0,
            'out_branch_count' => 0,
        ];
    }
    foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
        $cid = rbac_normalize_uuid($row['class_id'] ?? null);
        if ($cid === null || !isset($out[$cid])) {
            continue;
        }
        $out[$cid]['total']++;
        $isSoc = !empty($row['is_soc']);
        $isUnassigned = !empty($row['is_unassigned']);
        $uid = rbac_normalize_uuid($row['unit_id'] ?? null);
        if ($isSoc) {
            $out[$cid]['soc_count']++;
        } elseif ($isUnassigned) {
            $out[$cid]['unassigned_count']++;
        } else {
            $out[$cid]['tinpnc_count']++;
        }
        if (!$isUnassigned && $uid !== null && isset($allowedUnits[$uid])) {
            $out[$cid]['in_branch_count']++;
        } else {
            $out[$cid]['out_branch_count']++;
        }
    }
    return $out;
}

function rbac_class_membership_summary(PDO $pdo, string $classId, array $scope, array $schemaFlags = []): array
{
    $batch = rbac_class_membership_summaries_batch($pdo, [$classId], $scope, $schemaFlags);
    $cid = rbac_normalize_uuid($classId);
    return ($cid !== null && isset($batch[$cid]))
        ? $batch[$cid]
        : ['total' => 0, 'soc_count' => 0, 'tinpnc_count' => 0, 'unassigned_count' => 0, 'in_branch_count' => 0, 'out_branch_count' => 0];
}

function rbac_evaluate_class_access(
    PDO $pdo,
    array $actor,
    array $scope,
    array $classRow,
    array $schemaFlags = [],
    ?array $summaryOverride = null
): array {
    $dataScope = (string) ($scope['data_scope'] ?? 'SELF');
    $hasClassScope = !empty($schemaFlags['has_class_scope_columns']);
    $ownerDomain = strtoupper(trim((string) ($classRow['owner_domain'] ?? 'ALL')));
    if ($ownerDomain === 'SOC') {
        $ownerDomain = 'BRANCH';
    }
    if (!in_array($ownerDomain, ['ALL', 'TINPNC', 'BRANCH'], true)) {
        $ownerDomain = 'ALL';
    }
    $ownerRegionId = rbac_normalize_uuid($classRow['owner_region_id'] ?? null);
    $ownerUnitId = rbac_normalize_uuid($classRow['owner_unit_id'] ?? null);
    $classId = rbac_normalize_uuid($classRow['class_id'] ?? null) ?? '';

    if ($dataScope === 'ALL') {
        return [
            'can_view' => true,
            'can_manage' => rbac_user_can($actor, 'editClasses'),
            'can_delete' => rbac_user_can($actor, 'deleteClasses'),
            'readonly_reason' => null,
            'owner_domain' => $ownerDomain,
        ];
    }

    if ($dataScope === 'SELF') {
        return [
            'can_view' => false,
            'can_manage' => false,
            'can_delete' => false,
            'readonly_reason' => 'Tài khoản KTV không có quyền quản lý lớp.',
            'owner_domain' => $ownerDomain,
        ];
    }

    $summary = $summaryOverride ?? ($classId !== ''
        ? rbac_class_membership_summary($pdo, $classId, $scope, $schemaFlags)
        : ['total' => 0, 'soc_count' => 0, 'tinpnc_count' => 0, 'unassigned_count' => 0, 'in_branch_count' => 0, 'out_branch_count' => 0]);

    if ($dataScope === 'TINPNC') {
        $hasTinpncOrUnassigned = ($summary['tinpnc_count'] + $summary['unassigned_count']) > 0;
        $isPureSoc = $summary['total'] > 0 && $summary['soc_count'] === $summary['total'];
        $canView = !$isPureSoc || $hasTinpncOrUnassigned;
        $canManage = $canView && !$isPureSoc && $summary['soc_count'] === 0 && rbac_user_can($actor, 'editClasses');
        $readonlyReason = !$canManage && $canView
            ? 'Lớp thuộc khối SOC hoặc chứa học viên SOC — Admin FTC chỉ được xem.'
            : null;
        return [
            'can_view' => $canView,
            'can_manage' => $canManage,
            'can_delete' => $canManage && rbac_user_can($actor, 'deleteClasses'),
            'readonly_reason' => $readonlyReason,
            'owner_domain' => $ownerDomain,
        ];
    }

    // BRANCH (Chi nhánh / SOC): chỉ xem và chỉnh sửa lớp do vai trò này tạo trong phạm vi chi nhánh
    $allowedUnits = array_flip(rbac_normalize_uuid_list($scope['unit_ids'] ?? []));
    $allowedRegions = array_flip(rbac_normalize_uuid_list($scope['region_ids'] ?? []));
    $createdBy = rbac_normalize_uuid($classRow['created_by'] ?? null);
    $actorId = empty($actor['is_dev_preview']) ? rbac_normalize_uuid($actor['user_id'] ?? null) : null;
    $isCreatedByActor = $createdBy !== null && $actorId !== null && $createdBy === $actorId;

    $isOwnedByBranch = false;
    if ($hasClassScope) {
        if ($ownerDomain === 'BRANCH') {
            if ($ownerUnitId !== null && isset($allowedUnits[$ownerUnitId])) {
                $isOwnedByBranch = true;
            } elseif ($ownerUnitId === null && $ownerRegionId !== null && isset($allowedRegions[$ownerRegionId])) {
                $isOwnedByBranch = true;
            } elseif ($summary['in_branch_count'] > 0 || $isCreatedByActor) {
                $isOwnedByBranch = true;
            }
        }
    } else {
        $creatorRole = strtoupper(trim((string) ($classRow['creator_role'] ?? '')));
        $isCreatedByBranchRole = in_array($creatorRole, ['ADMIN_BRANCH', 'ADMIN_SOC'], true) || $isCreatedByActor;
        $isOwnedByBranch = $isCreatedByBranchRole && ($summary['in_branch_count'] > 0 || $isCreatedByActor);
    }

    $canView = $isOwnedByBranch && $summary['out_branch_count'] === 0;
    $canManage = $canView && rbac_user_can($actor, 'editClasses');
    $readonlyReason = $canView
        ? null
        : 'Admin Chi nhánh chỉ được xem và chỉnh sửa các lớp do vai trò này tạo trong phạm vi chi nhánh.';

    return [
        'can_view' => $canView,
        'can_manage' => $canManage,
        'can_delete' => $canManage && rbac_user_can($actor, 'deleteClasses'),
        'readonly_reason' => $readonlyReason,
        'owner_domain' => $ownerDomain,
    ];
}

function rbac_user_in_scope(array $userRow, array $scope, bool $hasBusinessDomain = false): bool
{
    $dataScope = (string) ($scope['data_scope'] ?? 'SELF');
    if ($dataScope === 'ALL') {
        return true;
    }
    $uid = rbac_normalize_uuid($userRow['unit_id'] ?? null);
    $rid = rbac_normalize_uuid($userRow['org_region_id'] ?? $userRow['region_id'] ?? null);
    $regionCode = strtoupper(trim((string) ($userRow['org_region_code'] ?? $userRow['region_code'] ?? '')));
    $businessDomain = strtoupper(trim((string) ($userRow['org_business_domain'] ?? $userRow['business_domain'] ?? '')));
    $isSoc = ($uid !== null && $rid !== null) && (
        $hasBusinessDomain && $businessDomain !== ''
            ? $businessDomain === 'SOC'
            : in_array($regionCode, RBAC_SOC_REGION_CODES, true)
    );
    if ($dataScope === 'TINPNC') {
        return $uid === null || $rid === null || !$isSoc;
    }
    if ($dataScope === 'BRANCH' || $dataScope === 'SOC') {
        if ($uid === null || $rid === null) {
            return false;
        }
        $allowedUnits = array_flip(rbac_normalize_uuid_list($scope['unit_ids'] ?? []));
        return isset($allowedUnits[$uid]);
    }
    $actorId = trim((string) ($scope['user_id'] ?? ''));
    return $actorId !== '' && trim((string) ($userRow['user_id'] ?? '')) === $actorId;
}
