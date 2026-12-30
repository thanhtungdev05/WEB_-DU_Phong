<?php
declare(strict_types=1);

use PhpOffice\PhpSpreadsheet\Cell\Coordinate;
use PhpOffice\PhpSpreadsheet\IOFactory;
use PhpOffice\PhpSpreadsheet\Shared\Date as SpreadsheetDate;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Writer\Xlsx;

const TRAINING_CLASS_IMPORT_MAX_BYTES = 8_388_608;
const TRAINING_CLASS_IMPORT_MAX_ROWS = 5_000;

function training_class_date(mixed $value, string $label, bool $required = true): ?string
{
    if ($value === null || trim((string)$value) === '') {
        if ($required) {
            fail(400, 'bad-request', "$label is required.");
        }
        return null;
    }
    $text = trim((string)$value);
    $date = DateTimeImmutable::createFromFormat('!Y-m-d', $text);
    if (!$date || $date->format('Y-m-d') !== $text) {
        fail(400, 'bad-request', "$label must use YYYY-MM-DD format.");
    }
    return $text;
}

function training_class_array(array $input, string $key, int $maximum = 5000): array
{
    $values = $input[$key] ?? [];
    if (!is_array($values) || count($values) > $maximum) {
        fail(400, 'bad-request', "$key must be an array with at most $maximum items.");
    }
    $result = [];
    foreach ($values as $value) {
        if (!is_scalar($value)) {
            fail(400, 'bad-request', "$key contains an invalid value.");
        }
        $text = trim((string)$value);
        if ($text !== '') {
            $result[$text] = true;
        }
    }
    return array_keys($result);
}

function training_class_status_for_dates(string $startDate): string
{
    $timezone = new DateTimeZone(normalize_app_timezone(env_value('APP_TIMEZONE')));
    $today = (new DateTimeImmutable('today', $timezone))->format('Y-m-d');
    if ($startDate > $today) {
        return 'planned';
    }
    return 'active';
}

function training_class_default_curriculum_id(PDO $pdo): string
{
    $id = $pdo->query(
        "SELECT curriculum_id
          FROM curricula
          WHERE status = 'active'
          ORDER BY CASE WHEN curriculum_code = 'FTC-PORTAL-LABS' THEN 0 ELSE 1 END,
                   is_default DESC,
                   CASE WHEN curriculum_code = 'LEGACY-PORTAL-LABS' THEN 0 ELSE 1 END,
                   effective_from DESC NULLS LAST,
                   created_at DESC
          LIMIT 1"
    )->fetchColumn();
    if (!is_string($id) || $id === '') {
        throw new RuntimeException('No active curriculum is configured.');
    }
    return $id;
}

function training_class_next_code(PDO $pdo): string
{
    $number = (int)$pdo->query("SELECT nextval('training_class_code_seq')")->fetchColumn();
    return sprintf('FTC-%06d', $number);
}

function training_class_assert_dates(string $startDate): void
{
}

function training_class_actor_user_id(PDO $pdo, array $actor): ?string
{
    $userId = trim((string)($actor['user_id'] ?? $actor['id'] ?? ''));
    if (!preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iD', $userId)) {
        return null;
    }
    $lookup = $pdo->prepare('SELECT user_id FROM users WHERE user_id = CAST(:user_id AS uuid)');
    $lookup->execute(['user_id' => $userId]);
    return $lookup->fetchColumn() !== false ? $userId : null;
}

function training_class_fetch_users(PDO $pdo, array $userIds, ?array $scope = null): array
{
    if (!$userIds) {
        return [];
    }
    $placeholders = [];
    $params = [];
    foreach (array_values($userIds) as $index => $userId) {
        if (!preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iD', $userId)) {
            fail(400, 'bad-request', 'memberUserIds contains an invalid UUID.');
        }
        $key = 'user_' . $index;
        $placeholders[] = ':' . $key;
        $params[$key] = $userId;
    }
    $flags = function_exists('rbac_schema_flags') ? rbac_schema_flags($pdo) : [];
    $hasBusinessDomain = !empty($flags['has_region_business_domain']);
    $domainSelect = $hasBusinessDomain ? ', r.business_domain AS org_business_domain' : '';
    $stmt = $pdo->prepare(
        'SELECT u.user_id, u.employee_id, u.email, u.display_name, u.region_id, u.unit_id,
                ou.region_id AS org_region_id, r.region_code AS org_region_code' . $domainSelect . '
           FROM users u
           LEFT JOIN org_units ou ON ou.unit_id = u.unit_id AND ou.is_active = TRUE
           LEFT JOIN regions r ON r.region_id = ou.region_id AND r.is_active = TRUE
          WHERE u.user_id IN (' . implode(',', $placeholders) . ")
            AND u.role = 'KTV'
            AND u.is_terminated = FALSE"
    );
    $stmt->execute($params);
    $rows = $stmt->fetchAll();
    if (count($rows) !== count($userIds)) {
        fail(422, 'invalid-members', 'One or more selected technicians do not exist or are inactive.');
    }
    if ($scope !== null && function_exists('rbac_user_in_scope')) {
        foreach ($rows as $row) {
            if (!rbac_user_in_scope($row, $scope, $hasBusinessDomain)) {
                fail(403, 'permission-denied', 'Một hoặc nhiều KTV được chọn nằm ngoài phạm vi đơn vị của bạn.');
            }
        }
    }
    return $rows;
}

function training_class_fetch_devices(PDO $pdo, array $deviceIds): array
{
    if (!$deviceIds) {
        return [];
    }
    $placeholders = [];
    $params = [];
    foreach (array_values($deviceIds) as $index => $deviceId) {
        if (!preg_match('/^[A-Za-z0-9._:-]{1,50}$/D', $deviceId)) {
            fail(400, 'bad-request', 'deviceIds contains an invalid device code.');
        }
        $key = 'device_' . $index;
        $placeholders[] = ':' . $key;
        $params[$key] = $deviceId;
    }
    $stmt = $pdo->prepare(
        'SELECT device_id, device_name
           FROM device_catalog
          WHERE device_id IN (' . implode(',', $placeholders) . ')
            AND is_active = TRUE'
    );
    $stmt->execute($params);
    $rows = $stmt->fetchAll();
    if (count($rows) !== count($deviceIds)) {
        fail(422, 'invalid-devices', 'One or more selected devices do not exist or are inactive.');
    }
    return $rows;
}

function training_class_member_import_rows(array $input): array
{
    $items = $input['memberImports'] ?? $input['member_imports'] ?? [];
    if (!is_array($items) || count($items) > TRAINING_CLASS_IMPORT_MAX_ROWS) {
        fail(400, 'bad-request', 'memberImports must be an array with at most 5,000 items.');
    }
    $rows = [];
    foreach (array_values($items) as $index => $item) {
        if (!is_array($item)) {
            fail(400, 'bad-request', 'memberImports contains an invalid item.');
        }
        $employeeId = trim((string)($item['employee_id'] ?? $item['employeeId'] ?? ''));
        $displayName = trim((string)($item['display_name'] ?? $item['displayName'] ?? ''));
        $email = strtolower(trim((string)($item['email'] ?? '')));
        if (mb_strlen($employeeId, 'UTF-8') > 20 || mb_strlen($displayName, 'UTF-8') > 200 || strlen($email) > 320) {
            fail(400, 'bad-request', 'An imported class member exceeds the allowed field length.');
        }
        $rows[] = [
            'source_sheet'=>'KTV',
            'source_row'=>$index + 2,
            'employee_id'=>$employeeId,
            'display_name'=>$displayName,
            'email'=>$email,
        ];
    }
    return $rows;
}

function training_class_can_create_member_from_import(?array $actor): bool
{
    if ($actor === null || !function_exists('rbac_user_can')) {
        return true;
    }
    return rbac_user_can($actor, 'createRoster')
        || rbac_user_can($actor, 'createClasses')
        || rbac_user_can($actor, 'editClasses');
}

function training_class_resolve_provisional_branch_unit(PDO $pdo, ?array $scope): ?array
{
    if ($scope === null || strtoupper((string)($scope['data_scope'] ?? 'ALL')) !== 'BRANCH') {
        return null;
    }
    $directUnitIds = function_exists('rbac_normalize_uuid_list')
        ? rbac_normalize_uuid_list($scope['direct_unit_ids'] ?? [])
        : [];
    $allUnitIds = function_exists('rbac_normalize_uuid_list')
        ? rbac_normalize_uuid_list($scope['unit_ids'] ?? [])
        : [];
    if (!$directUnitIds && !$allUnitIds) {
        return null;
    }

    $stmt = $pdo->prepare(
        <<<'SQL'
        SELECT ou.unit_id,
               ou.unit_code,
               ou.unit_name,
               r.region_id,
               r.region_code,
               COALESCE(r.dashboard_group, r.region_name) AS dashboard_region
          FROM org_units ou
          JOIN regions r ON r.region_id = ou.region_id
         WHERE ou.unit_id IN (
                   SELECT CAST(value AS uuid)
                     FROM jsonb_array_elements_text(CAST(:unit_ids AS jsonb)) AS u(value)
               )
           AND ou.is_active = TRUE
           AND r.is_active = TRUE
         ORDER BY LENGTH(ou.unit_code) ASC, ou.unit_code ASC
         LIMIT 1
        SQL
    );

    foreach ([$directUnitIds, $allUnitIds] as $candidateUnitIds) {
        if (!$candidateUnitIds) {
            continue;
        }
        $stmt->execute([
            'unit_ids' => json_encode($candidateUnitIds, JSON_THROW_ON_ERROR),
        ]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (is_array($row) && !empty($row['unit_id']) && !empty($row['region_id'])) {
            return $row;
        }
    }

    return null;
}

function training_class_materialize_imported_users(
    PDO $pdo,
    array $rows,
    ?array $actor = null,
    ?array $scope = null
): array {
    if (!$rows) {
        return [];
    }
    $validated = validate_training_class_member_preview($pdo, ['members'=>$rows, 'errors'=>[]], $actor, $scope);
    if ($validated['errors']) {
        $firstMsg = trim((string)($validated['errors'][0]['message'] ?? ''));
        fail(
            422,
            'invalid-members',
            $firstMsg !== ''
                ? $firstMsg
                : 'Imported KTV data changed or conflicts with the current employee database. Preview the file again.'
        );
    }
    $canCreateMember = training_class_can_create_member_from_import($actor);
    $isBranchScope = $scope !== null && strtoupper((string)($scope['data_scope'] ?? '')) === 'BRANCH';
    $hasCreate = false;
    foreach ($validated['members'] as $member) {
        if (($member['action'] ?? '') === 'create') {
            $hasCreate = true;
            if (!$canCreateMember) {
                fail(403, 'permission-denied', 'Tài khoản không có quyền tạo mới KTV từ danh sách lớp.');
            }
        }
    }
    $branchUnit = null;
    if ($hasCreate && $isBranchScope) {
        $branchUnit = training_class_resolve_provisional_branch_unit($pdo, $scope);
        if ($branchUnit === null) {
            fail(403, 'permission-denied', 'Tài khoản Admin Chi nhánh chưa được gán phạm vi chi nhánh/đơn vị nên không thể tạo mới KTV.');
        }
    }
    $insert = $pdo->prepare(
        <<<'SQL'
        INSERT INTO users (
            email, display_name, role, iam_profile, employee_id,
            unit_id, unit_code, unit_name, region_code, dashboard_region, region_id,
            is_terminated, employee_source, employee_synced_at,
            created_at, updated_at
        ) VALUES (
            :email, :display_name, 'KTV', '{}'::jsonb, :employee_id,
            CAST(:unit_id AS uuid), :unit_code, :unit_name, :region_code, :dashboard_region, CAST(:region_id AS uuid),
            FALSE, 'class-member-import', NOW(), NOW(), NOW()
        )
        RETURNING user_id, employee_id, email, display_name, region_id, unit_id
        SQL
    );
    $backfillEmployeeId = $pdo->prepare(
        "UPDATE users
            SET employee_id = :employee_id,
                updated_at = NOW()
          WHERE user_id = CAST(:user_id AS uuid)
            AND (employee_id IS NULL OR employee_id = '')"
    );
    $users = [];
    foreach ($validated['members'] as $member) {
        if (($member['action'] ?? '') === 'create') {
            try {
                $insert->execute([
                    'email'=>$member['email'],
                    'display_name'=>$member['display_name'],
                    'employee_id'=>$member['employee_id'],
                    'unit_id'=>$branchUnit['unit_id'] ?? null,
                    'unit_code'=>$branchUnit['unit_code'] ?? null,
                    'unit_name'=>$branchUnit['unit_name'] ?? null,
                    'region_code'=>$branchUnit['region_code'] ?? null,
                    'dashboard_region'=>$branchUnit['dashboard_region'] ?? null,
                    'region_id'=>$branchUnit['region_id'] ?? null,
                ]);
            } catch (PDOException $exception) {
                if ($exception->getCode() === '23505') {
                    fail(409, 'member-conflict', 'A KTV was created by another request. Preview the file again.');
                }
                throw $exception;
            }
            $created = $insert->fetch();
            if (!$created) {
                throw new RuntimeException('Unable to create imported KTV.');
            }
            $users[] = $created;
            continue;
        }
        if (!empty($member['backfill_employee_id']) && !empty($member['user_id'])) {
            $backfillEmployeeId->execute([
                'employee_id' => $member['backfill_employee_id'],
                'user_id' => $member['user_id'],
            ]);
        }
        $users[] = $member;
    }
    return $users;
}

function training_class_add_members(
    PDO $pdo,
    string $classId,
    array $users,
    string $validFrom,
    string $source = 'manual'
): int {
    $userIds = array_values(array_unique(array_filter(array_map(
        static fn(array $user): string => trim((string)($user['user_id'] ?? '')),
        $users
    ), static fn(string $id): bool => $id !== '')));
    if (!$userIds) {
        return 0;
    }

    $upsert = $pdo->prepare(
        <<<'SQL'
        INSERT INTO class_enrollments (
            class_id, user_id, source_class_code, status, valid_from, valid_to,
            is_mock, seed_batch, created_at, updated_at
        )
        SELECT training.class_id,
               batch.user_id,
               training.class_code,
               'active',
               CAST(:valid_from AS date),
               NULL,
               FALSE,
               :source,
               NOW(),
               NOW()
          FROM training_classes training
          JOIN (
              SELECT DISTINCT CAST(value AS uuid) AS user_id
                FROM jsonb_array_elements_text(CAST(:user_ids AS jsonb)) AS item(value)
          ) batch ON TRUE
         WHERE training.class_id = CAST(:class_id AS uuid)
        ON CONFLICT (class_id, user_id, valid_from) DO UPDATE SET
            status = 'active',
            valid_to = NULL,
            updated_at = NOW()
        RETURNING enrollment_id
        SQL
    );
    $createAssignments = $pdo->prepare(
        <<<'SQL'
        INSERT INTO lab_assignments (
            enrollment_id, class_lab_assignment_id, curriculum_lab_id,
            assigned_at, due_at, status, region_id_snapshot, unit_id_snapshot, class_id_snapshot,
            assignment_source, is_inferred, created_at, updated_at
        )
        SELECT enrollment.enrollment_id,
               class_assignment.class_lab_assignment_id,
               class_assignment.curriculum_lab_id,
               class_assignment.assigned_at,
               class_assignment.due_at, 'assigned', roster.region_id, roster.unit_id,
               training.class_id,
               :source,
               FALSE,
               NOW(),
               NOW()
          FROM class_lab_assignments class_assignment
          JOIN training_classes training ON training.class_id = class_assignment.class_id
          JOIN curriculum_labs curriculum_lab
            ON curriculum_lab.curriculum_lab_id = class_assignment.curriculum_lab_id
          JOIN lab_catalog lab ON lab.lab_id = curriculum_lab.lab_id
          JOIN device_catalog device ON device.device_id = lab.device_id
          JOIN class_enrollments enrollment
            ON enrollment.enrollment_id IN (
                SELECT CAST(value AS bigint)
                  FROM jsonb_array_elements_text(CAST(:enrollment_ids AS jsonb)) AS item(value)
            )
          JOIN users roster ON roster.user_id = enrollment.user_id
         WHERE class_assignment.class_id = CAST(:class_id AS uuid)
           AND class_assignment.status IN ('assigned', 'active')
           AND lab.is_active = TRUE
           AND device.is_active = TRUE
        ON CONFLICT (enrollment_id, curriculum_lab_id) DO NOTHING
        SQL
    );

    $assignmentSource = $source === 'import' ? 'import' : 'manual';
    $count = 0;
    foreach (array_chunk($userIds, 250) as $chunk) {
        $upsert->execute([
            'class_id' => $classId,
            'user_ids' => json_encode($chunk, JSON_THROW_ON_ERROR),
            'valid_from' => $validFrom,
            'source' => $source,
        ]);
        $enrollmentIds = array_values(array_map('strval', $upsert->fetchAll(PDO::FETCH_COLUMN)));
        if (count($enrollmentIds) < count($chunk)) {
            throw new RuntimeException('Unable to create class enrollment.');
        }
        $createAssignments->execute([
            'enrollment_ids' => json_encode($enrollmentIds, JSON_THROW_ON_ERROR),
            'class_id' => $classId,
            'source' => $assignmentSource,
        ]);
        $count += count($enrollmentIds);
    }
    return $count;
}

function training_class_add_devices(
    PDO $pdo,
    string $classId,
    string $curriculumId,
    array $devices,
    string $startDate,
    string $source = 'manual',
    ?int &$newAssignments = null
): int {
    $insertClassAssignments = $pdo->prepare(
        <<<'SQL'
        INSERT INTO class_lab_assignments (
            class_id, curriculum_lab_id, assigned_at, due_at, status,
            assignment_source, is_inferred, created_at, updated_at
        )
        SELECT CAST(:class_id AS uuid), curriculum_lab.curriculum_lab_id,
               CAST(:start_date AS date)::timestamp,
               NULL,
               'active', :source, FALSE, NOW(), NOW()
          FROM curriculum_labs curriculum_lab
          JOIN lab_catalog lab ON lab.lab_id = curriculum_lab.lab_id
          JOIN device_catalog device ON device.device_id = lab.device_id
         WHERE curriculum_lab.curriculum_id = CAST(:curriculum_id AS uuid)
           AND curriculum_lab.required_mode IN ('practice', 'both')
           AND lab.device_id = :device_id
           AND lab.is_active = TRUE
           AND device.is_active = TRUE
        ON CONFLICT (class_id, curriculum_lab_id) DO UPDATE SET
            assigned_at = EXCLUDED.assigned_at,
            due_at = EXCLUDED.due_at,
            status = 'active',
            assignment_source = EXCLUDED.assignment_source,
            updated_at = NOW()
        SQL
    );
    $createIndividualAssignments = $pdo->prepare(
        <<<'SQL'
        INSERT INTO lab_assignments (
            enrollment_id, class_lab_assignment_id, curriculum_lab_id,
            assigned_at, due_at, status, region_id_snapshot, unit_id_snapshot, class_id_snapshot,
            assignment_source, is_inferred, created_at, updated_at
        )
        SELECT enrollment.enrollment_id, class_assignment.class_lab_assignment_id,
               class_assignment.curriculum_lab_id, class_assignment.assigned_at,
                class_assignment.due_at, 'assigned', roster.region_id, roster.unit_id,
                training.class_id, :assignment_source, FALSE, NOW(), NOW()
           FROM class_enrollments enrollment
           JOIN training_classes training ON training.class_id = enrollment.class_id
           JOIN users roster ON roster.user_id = enrollment.user_id
          JOIN class_lab_assignments class_assignment ON class_assignment.class_id = training.class_id
          JOIN curriculum_labs curriculum_lab
            ON curriculum_lab.curriculum_lab_id = class_assignment.curriculum_lab_id
          JOIN lab_catalog lab ON lab.lab_id = curriculum_lab.lab_id
          JOIN device_catalog device ON device.device_id = lab.device_id
         WHERE enrollment.class_id = CAST(:class_id AS uuid)
           AND enrollment.status = 'active'
           AND class_assignment.status IN ('assigned', 'active')
           AND lab.device_id = :device_id
           AND lab.is_active = TRUE
           AND device.is_active = TRUE
        ON CONFLICT (enrollment_id, curriculum_lab_id) DO NOTHING
        SQL
    );
    $count = 0;
    $newAssignments = 0;
    foreach ($devices as $device) {
        $insertClassAssignments->execute([
            'class_id' => $classId,
            'curriculum_id' => $curriculumId,
            'start_date' => $startDate,
            'source' => $source,
            'device_id' => $device['device_id'],
        ]);
        if ($insertClassAssignments->rowCount() === 0) {
            $syncMissing = $pdo->prepare(
                <<<'SQL'
                INSERT INTO curriculum_labs (
                    curriculum_id, lab_id, required_mode, is_required, sort_order, passing_score, created_at, updated_at
                )
                SELECT CAST(:curriculum_id AS uuid), lab.lab_id, 'practice', TRUE,
                       (device.sort_order * 100) + lab.sort_order, NULL, NOW(), NOW()
                  FROM lab_catalog lab
                  JOIN device_catalog device ON device.device_id = lab.device_id
                 WHERE lab.device_id = :device_id
                   AND lab.is_active = TRUE
                   AND device.is_active = TRUE
                ON CONFLICT (curriculum_id, lab_id, required_mode) DO UPDATE
                SET is_required = TRUE,
                    sort_order = EXCLUDED.sort_order,
                    updated_at = NOW()
                SQL
            );
            $syncMissing->execute([
                'curriculum_id' => $curriculumId,
                'device_id' => $device['device_id'],
            ]);
            if ($syncMissing->rowCount() > 0) {
                $insertClassAssignments->execute([
                    'class_id' => $classId,
                    'curriculum_id' => $curriculumId,
                    'start_date' => $startDate,
                    'source' => $source,
                    'device_id' => $device['device_id'],
                ]);
            }
        }
        if ($insertClassAssignments->rowCount() === 0) {
            fail(422, 'device-without-labs', 'Device ' . $device['device_id'] . ' has no practice labs in the class curriculum.');
        }
        $createIndividualAssignments->execute([
            'class_id' => $classId,
            'device_id' => $device['device_id'],
            'assignment_source' => $source === 'import' ? 'import' : 'manual',
        ]);
        $newAssignments += $createIndividualAssignments->rowCount();
        $count++;
    }
    return $count;
}

function training_class_resolve_owner_scope(PDO $pdo, ?array $scope, array $users): array
{
    $dataScope = strtoupper((string)($scope['data_scope'] ?? 'ALL'));
    $ownerDomain = in_array($dataScope, ['ALL', 'TINPNC', 'BRANCH'], true) ? $dataScope : 'ALL';
    $ownerRegionId = null;
    $ownerUnitId = null;

    if ($ownerDomain === 'BRANCH' && $scope !== null) {
        $unitCounts = [];
        foreach ($users as $user) {
            $uid = function_exists('rbac_normalize_uuid') ? rbac_normalize_uuid($user['unit_id'] ?? null) : null;
            if ($uid !== null) {
                $unitCounts[$uid] = true;
            }
        }
        $directUnits = $scope['direct_unit_ids'] ?? [];
        if (count($unitCounts) === 1) {
            $ownerUnitId = array_key_first($unitCounts);
        } elseif (count($directUnits) === 1) {
            $ownerUnitId = $directUnits[0];
        }
        $regionIds = $scope['region_ids'] ?? [];
        if ($ownerUnitId !== null) {
            $rStmt = $pdo->prepare('SELECT region_id FROM org_units WHERE unit_id = CAST(:unit_id AS uuid)');
            $rStmt->execute(['unit_id' => $ownerUnitId]);
            $foundRegion = $rStmt->fetchColumn();
            if ($foundRegion) {
                $ownerRegionId = (string)$foundRegion;
            }
        } elseif (count($regionIds) === 1) {
            $ownerRegionId = (string)$regionIds[0];
        }
    } elseif ($ownerDomain === 'TINPNC') {
        $regCounts = [];
        foreach ($users as $user) {
            $rid = function_exists('rbac_normalize_uuid') ? rbac_normalize_uuid($user['org_region_id'] ?? $user['region_id'] ?? null) : null;
            if ($rid !== null) {
                $regCounts[$rid] = true;
            }
        }
        if (count($regCounts) === 1) {
            $ownerRegionId = array_key_first($regCounts);
        }
    }

    return [
        'owner_domain' => $ownerDomain,
        'owner_region_id' => $ownerRegionId,
        'owner_unit_id' => $ownerUnitId,
    ];
}

function training_class_create(PDO $pdo, array $input, array $actor, ?array $scope = null): array
{
    $name = optional_text($input, 'className', 200) ?? optional_text($input, 'class_name', 200);
    if ($name === null) {
        fail(400, 'bad-request', 'className is required.');
    }
    $validFrom = training_class_date($input['validFrom'] ?? $input['start_date'] ?? null, 'validFrom');
    training_class_assert_dates($validFrom);
    $memberIds = training_class_array($input, 'memberUserIds');
    $memberImportRows = training_class_member_import_rows($input);
    $deviceIds = training_class_array($input, 'deviceIds');
    if (!$memberIds && !$memberImportRows) {
        fail(400, 'bad-request', 'Select at least one class member.');
    }
    if (!$deviceIds) {
        fail(400, 'bad-request', 'Select at least one assigned device.');
    }

    $users = training_class_fetch_users($pdo, $memberIds, $scope);
    $users = array_merge($users, training_class_materialize_imported_users($pdo, $memberImportRows, $actor, $scope));
    $usersById = [];
    foreach ($users as $user) {
        $usersById[(string)$user['user_id']] = $user;
    }
    $users = array_values($usersById);
    $devices = training_class_fetch_devices($pdo, $deviceIds);
    $curriculumId = training_class_default_curriculum_id($pdo);
    $classCode = training_class_next_code($pdo);
    $status = training_class_status_for_dates($validFrom);
    $regionId = null;
    $regionNames = [];
    foreach ($users as $user) {
        $rVal = $user['org_region_id'] ?? $user['region_id'] ?? null;
        if (!empty($rVal)) {
            $regionNames[(string)$rVal] = true;
        }
    }
    if (count($regionNames) === 1) {
        $regionId = array_key_first($regionNames);
    }
    $regionName = 'Toàn quốc';
    if ($regionId !== null) {
        $lookup = $pdo->prepare('SELECT region_name FROM regions WHERE region_id = CAST(:region_id AS uuid)');
        $lookup->execute(['region_id' => $regionId]);
        $regionName = (string)($lookup->fetchColumn() ?: $regionName);
    }

    $flags = function_exists('rbac_schema_flags') ? rbac_schema_flags($pdo) : [];
    $hasClassScope = !empty($flags['has_class_scope_columns']);
    if ($hasClassScope) {
        $owner = training_class_resolve_owner_scope($pdo, $scope, $users);
        $insert = $pdo->prepare(
            <<<'SQL'
            INSERT INTO training_classes (
                class_code, class_name, region_name, region_id, curriculum_id,
                start_date, capacity, status, created_by,
                owner_domain, owner_region_id, owner_unit_id,
                is_mock, created_at, updated_at
            ) VALUES (
                :class_code, :class_name, :region_name, CAST(:region_id AS uuid),
                CAST(:curriculum_id AS uuid), CAST(:start_date AS date),
                :capacity, :status, CAST(:created_by AS uuid),
                :owner_domain, CAST(:owner_region_id AS uuid), CAST(:owner_unit_id AS uuid),
                FALSE, NOW(), NOW()
            )
            RETURNING class_id
            SQL
        );
        $insert->execute([
            'class_code' => $classCode,
            'class_name' => $name,
            'region_name' => $regionName,
            'region_id' => $regionId,
            'curriculum_id' => $curriculumId,
            'start_date' => $validFrom,
            'capacity' => count($users),
            'status' => $status,
            'created_by' => training_class_actor_user_id($pdo, $actor),
            'owner_domain' => $owner['owner_domain'],
            'owner_region_id' => $owner['owner_region_id'],
            'owner_unit_id' => $owner['owner_unit_id'],
        ]);
    } else {
        $insert = $pdo->prepare(
            <<<'SQL'
            INSERT INTO training_classes (
                class_code, class_name, region_name, region_id, curriculum_id,
                start_date, capacity, status, created_by,
                is_mock, created_at, updated_at
            ) VALUES (
                :class_code, :class_name, :region_name, CAST(:region_id AS uuid),
                CAST(:curriculum_id AS uuid), CAST(:start_date AS date),
                :capacity, :status, CAST(:created_by AS uuid), FALSE, NOW(), NOW()
            )
            RETURNING class_id
            SQL
        );
        $insert->execute([
            'class_code' => $classCode,
            'class_name' => $name,
            'region_name' => $regionName,
            'region_id' => $regionId,
            'curriculum_id' => $curriculumId,
            'start_date' => $validFrom,
            'capacity' => count($users),
            'status' => $status,
            'created_by' => training_class_actor_user_id($pdo, $actor),
        ]);
    }
    $classId = (string)$insert->fetchColumn();
    training_class_add_members($pdo, $classId, $users, $validFrom);
    training_class_add_devices($pdo, $classId, $curriculumId, $devices, $validFrom);
    return training_class_detail($pdo, $classId, $actor, $scope);
}

function training_class_update(
    PDO $pdo,
    string $classId,
    array $input,
    ?array $actor = null,
    ?array $scope = null
): array {
    $name = optional_text($input, 'className', 200) ?? optional_text($input, 'class_name', 200);
    if ($name === null) {
        fail(400, 'bad-request', 'className is required.');
    }
    $validFrom = training_class_date($input['validFrom'] ?? $input['start_date'] ?? null, 'validFrom');
    $expectedUpdatedAt = optional_text($input, 'expectedUpdatedAt', 80)
        ?? optional_text($input, 'expected_updated_at', 80);
    if ($expectedUpdatedAt === null) {
        fail(400, 'bad-request', 'expectedUpdatedAt is required when editing a class.');
    }
    try {
        new DateTimeImmutable($expectedUpdatedAt);
    } catch (Throwable) {
        fail(400, 'bad-request', 'expectedUpdatedAt is invalid.');
    }

    $memberIds = training_class_array($input, 'memberUserIds');
    $memberImportRows = training_class_member_import_rows($input);
    $deviceIds = training_class_array($input, 'deviceIds');
    if (!$memberIds && !$memberImportRows) {
        fail(400, 'bad-request', 'Select at least one class member.');
    }
    if (!$deviceIds) {
        fail(400, 'bad-request', 'Select at least one assigned device.');
    }
    $flags = function_exists('rbac_schema_flags') ? rbac_schema_flags($pdo) : [];
    $hasClassScope = !empty($flags['has_class_scope_columns']);
    $scopeSelect = $hasClassScope
        ? ', owner_domain, owner_region_id, owner_unit_id, deleted_at'
        : '';
    $lock = $pdo->prepare(
        'SELECT class_id, class_code, curriculum_id, start_date, updated_at, created_by,
                (SELECT u_cr.role FROM users u_cr WHERE u_cr.user_id = training_classes.created_by) AS creator_role' . $scopeSelect . '
           FROM training_classes
          WHERE class_id = CAST(:class_id AS uuid)
          FOR UPDATE'
    );
    $lock->execute(['class_id' => $classId]);
    $current = $lock->fetch();
    if (!$current || ($hasClassScope && !empty($current['deleted_at']))) {
        fail(404, 'class-not-found', 'Training class was not found.');
    }
    if ($actor !== null && $scope !== null && function_exists('rbac_evaluate_class_access')) {
        $access = rbac_evaluate_class_access($pdo, $actor, $scope, $current, $flags);
        if (!$access['can_manage']) {
            fail(403, 'permission-denied', $access['readonly_reason'] ?: 'Bạn không có quyền chỉnh sửa lớp đào tạo này.');
        }
    }

    $users = array_merge(
        training_class_fetch_users($pdo, $memberIds, $scope),
        training_class_materialize_imported_users($pdo, $memberImportRows, $actor, $scope)
    );
    $usersById = [];
    foreach ($users as $user) {
        $usersById[(string)$user['user_id']] = $user;
    }
    $users = array_values($usersById);
    $devices = training_class_fetch_devices($pdo, $deviceIds);
    training_class_assert_dates($validFrom);
    $sameVersion = $pdo->prepare(
        'SELECT CAST(:expected_updated_at AS timestamptz) = CAST(:actual_updated_at AS timestamptz)'
    );
    $sameVersion->execute([
        'expected_updated_at' => $expectedUpdatedAt,
        'actual_updated_at' => $current['updated_at'],
    ]);
    if (!$sameVersion->fetchColumn()) {
        fail(409, 'class-conflict', 'Lớp đã được cập nhật sau khi bạn mở. Hãy tải lại trước khi lưu.');
    }
    $timezone = new DateTimeZone(normalize_app_timezone(env_value('APP_TIMEZONE')));
    $today = (new DateTimeImmutable('today', $timezone))->format('Y-m-d');
    if ((string)$current['start_date'] <= $today && (string)$current['start_date'] !== $validFrom) {
        fail(422, 'class-start-locked', 'Không thể đổi ngày bắt đầu sau khi lớp đã có hiệu lực.');
    }
    $curriculumId = (string)($current['curriculum_id'] ?: training_class_default_curriculum_id($pdo));

    $regionIds = [];
    foreach ($users as $user) {
        if (!empty($user['region_id'])) {
            $regionIds[(string)$user['region_id']] = true;
        }
    }
    $regionId = count($regionIds) === 1 ? array_key_first($regionIds) : null;
    $regionName = 'Toàn quốc';
    if ($regionId !== null) {
        $regionLookup = $pdo->prepare('SELECT region_name FROM regions WHERE region_id = CAST(:region_id AS uuid)');
        $regionLookup->execute(['region_id' => $regionId]);
        $regionName = (string)($regionLookup->fetchColumn() ?: $regionName);
    }

    $updateClass = $pdo->prepare(
        'UPDATE training_classes
            SET class_name = :class_name,
                region_name = :region_name,
                region_id = CAST(:region_id AS uuid),
                curriculum_id = CAST(:curriculum_id AS uuid),
                start_date = CAST(:start_date AS date),
                capacity = :capacity,
                status = :status,
                updated_at = NOW()
          WHERE class_id = CAST(:class_id AS uuid)'
    );
    $updateClass->execute([
        'class_name' => $name,
        'region_name' => $regionName,
        'region_id' => $regionId,
        'curriculum_id' => $curriculumId,
        'start_date' => $validFrom,
        'capacity' => count($users),
        'status' => training_class_status_for_dates($validFrom),
        'class_id' => $classId,
    ]);

    $enrollmentQuery = $pdo->prepare(
        "SELECT enrollment_id, user_id, valid_from
           FROM class_enrollments
          WHERE class_id = CAST(:class_id AS uuid) AND status = 'active'
          FOR UPDATE"
    );
    $enrollmentQuery->execute(['class_id' => $classId]);
    $activeEnrollments = [];
    foreach ($enrollmentQuery->fetchAll() as $enrollment) {
        $activeEnrollments[(string)$enrollment['user_id']] = $enrollment;
    }
    $selectedUserIds = array_fill_keys(array_keys($usersById), true);
    $retainEnrollment = $pdo->prepare(
        "UPDATE class_enrollments
            SET valid_from = CAST(:valid_from AS date), valid_to = NULL, updated_at = NOW()
          WHERE enrollment_id = :enrollment_id AND status = 'active'"
    );
    $withdrawEnrollment = $pdo->prepare(
        "UPDATE class_enrollments
            SET status = 'withdrawn',
                valid_to = CASE WHEN valid_from > CURRENT_DATE THEN valid_from
                                ELSE LEAST(COALESCE(valid_to, CURRENT_DATE), CURRENT_DATE) END,
                updated_at = NOW()
          WHERE enrollment_id = :enrollment_id AND status = 'active'"
    );
    $closeMemberAssignments = $pdo->prepare(
        "UPDATE lab_assignments
            SET status = CASE WHEN assigned_at > NOW() THEN 'waived' ELSE status END,
                due_at = GREATEST(assigned_at, LEAST(COALESCE(due_at, NOW()), NOW())),
                updated_at = NOW()
          WHERE enrollment_id = :enrollment_id AND status IN ('assigned', 'in_progress')"
    );
    $newUsers = [];
    foreach ($activeEnrollments as $userId => $enrollment) {
        if (isset($selectedUserIds[$userId])) {
            $retainEnrollment->execute([
                'valid_from' => $validFrom,
                'enrollment_id' => $enrollment['enrollment_id'],
            ]);
            continue;
        }
        $withdrawEnrollment->execute(['enrollment_id' => $enrollment['enrollment_id']]);
        $closeMemberAssignments->execute(['enrollment_id' => $enrollment['enrollment_id']]);
    }
    foreach ($users as $user) {
        if (!isset($activeEnrollments[(string)$user['user_id']])) {
            $newUsers[] = $user;
        }
    }
    if ($newUsers) {
        training_class_add_members($pdo, $classId, $newUsers, $validFrom, 'manual');
    }

    $activeDeviceQuery = $pdo->prepare(
        "SELECT DISTINCT lab.device_id
           FROM class_lab_assignments assignment
           JOIN curriculum_labs curriculum_lab ON curriculum_lab.curriculum_lab_id = assignment.curriculum_lab_id
           JOIN lab_catalog lab ON lab.lab_id = curriculum_lab.lab_id
          WHERE assignment.class_id = CAST(:class_id AS uuid)
            AND assignment.status IN ('assigned', 'active')"
    );
    $activeDeviceQuery->execute(['class_id' => $classId]);
    $selectedDeviceIds = array_fill_keys(array_map(static fn(array $device): string => (string)$device['device_id'], $devices), true);
    $closeClassDevice = $pdo->prepare(
        "UPDATE class_lab_assignments assignment
            SET status = CASE WHEN assignment.assigned_at > NOW() THEN 'cancelled' ELSE 'closed' END,
                due_at = GREATEST(assignment.assigned_at, LEAST(COALESCE(assignment.due_at, NOW()), NOW())),
                updated_at = NOW()
           FROM curriculum_labs curriculum_lab
           JOIN lab_catalog lab ON lab.lab_id = curriculum_lab.lab_id
          WHERE assignment.curriculum_lab_id = curriculum_lab.curriculum_lab_id
            AND assignment.class_id = CAST(:class_id AS uuid)
            AND lab.device_id = :device_id
            AND assignment.status IN ('assigned', 'active')"
    );
    $closeIndividualDevice = $pdo->prepare(
        "UPDATE lab_assignments individual
            SET status = CASE WHEN individual.assigned_at > NOW() THEN 'waived' ELSE individual.status END,
                due_at = GREATEST(individual.assigned_at, LEAST(COALESCE(individual.due_at, NOW()), NOW())),
                updated_at = NOW()
           FROM curriculum_labs curriculum_lab
           JOIN lab_catalog lab ON lab.lab_id = curriculum_lab.lab_id
          WHERE individual.curriculum_lab_id = curriculum_lab.curriculum_lab_id
            AND individual.class_id_snapshot = CAST(:class_id AS uuid)
            AND lab.device_id = :device_id
            AND individual.status IN ('assigned', 'in_progress')"
    );
    foreach ($activeDeviceQuery->fetchAll(PDO::FETCH_COLUMN) as $deviceId) {
        if (isset($selectedDeviceIds[(string)$deviceId])) {
            continue;
        }
        $params = ['class_id' => $classId, 'device_id' => $deviceId];
        $closeClassDevice->execute($params);
        $closeIndividualDevice->execute($params);
    }

    training_class_add_devices($pdo, $classId, $curriculumId, $devices, $validFrom, 'manual');
    $syncIndividualAssignments = $pdo->prepare(
        "UPDATE lab_assignments individual
            SET class_lab_assignment_id = class_assignment.class_lab_assignment_id,
                assigned_at = class_assignment.assigned_at,
                due_at = class_assignment.due_at,
                status = CASE WHEN individual.status = 'waived' THEN 'assigned' ELSE individual.status END,
                updated_at = NOW()
           FROM class_lab_assignments class_assignment
           JOIN curriculum_labs curriculum_lab ON curriculum_lab.curriculum_lab_id = class_assignment.curriculum_lab_id
           JOIN lab_catalog lab ON lab.lab_id = curriculum_lab.lab_id
           JOIN device_catalog device ON device.device_id = lab.device_id
           JOIN class_enrollments enrollment ON enrollment.class_id = class_assignment.class_id
          WHERE individual.enrollment_id = enrollment.enrollment_id
            AND individual.curriculum_lab_id = class_assignment.curriculum_lab_id
            AND class_assignment.class_id = CAST(:class_id AS uuid)
            AND enrollment.status = 'active'
            AND class_assignment.status IN ('assigned', 'active')
            AND lab.device_id = :device_id
            AND lab.is_active = TRUE
            AND device.is_active = TRUE
            AND individual.status <> 'passed'"
    );
    foreach (array_keys($selectedDeviceIds) as $deviceId) {
        $syncIndividualAssignments->execute(['class_id' => $classId, 'device_id' => $deviceId]);
    }

    return training_class_detail($pdo, $classId, $actor, $scope);
}

function training_class_soft_delete(PDO $pdo, string $classId, array $actor, array $scope): array
{
    $flags = function_exists('rbac_schema_flags') ? rbac_schema_flags($pdo) : [];
    $hasClassScope = !empty($flags['has_class_scope_columns']);
    $scopeSelect = $hasClassScope
        ? ', owner_domain, owner_region_id, owner_unit_id, deleted_at'
        : '';
    $lock = $pdo->prepare(
        'SELECT class_id, class_code, class_name, status, created_by,
                (SELECT u_cr.role FROM users u_cr WHERE u_cr.user_id = training_classes.created_by) AS creator_role' . $scopeSelect . '
           FROM training_classes
          WHERE class_id = CAST(:class_id AS uuid)
          FOR UPDATE'
    );
    $lock->execute(['class_id' => $classId]);
    $current = $lock->fetch();
    if (!$current || ($hasClassScope && !empty($current['deleted_at']))) {
        fail(404, 'class-not-found', 'Training class was not found.');
    }
    if (function_exists('rbac_evaluate_class_access')) {
        $access = rbac_evaluate_class_access($pdo, $actor, $scope, $current, $flags);
        if (!$access['can_delete']) {
            fail(403, 'permission-denied', $access['readonly_reason'] ?: 'Bạn không có quyền xóa lớp đào tạo này.');
        }
    }

    if ($hasClassScope) {
        $updateClass = $pdo->prepare(
            "UPDATE training_classes
                SET status = 'archived',
                    deleted_at = NOW(),
                    deleted_by = CAST(:deleted_by AS uuid),
                    updated_at = NOW()
              WHERE class_id = CAST(:class_id AS uuid)"
        );
        $updateClass->execute([
            'deleted_by' => training_class_actor_user_id($pdo, $actor),
            'class_id' => $classId,
        ]);
    } else {
        $updateClass = $pdo->prepare(
            "UPDATE training_classes
                SET status = 'archived',
                    updated_at = NOW()
              WHERE class_id = CAST(:class_id AS uuid)"
        );
        $updateClass->execute(['class_id' => $classId]);
    }

    $closeClassAssignments = $pdo->prepare(
        "UPDATE class_lab_assignments
            SET status = 'closed',
                updated_at = NOW()
          WHERE class_id = CAST(:class_id AS uuid)
            AND status IN ('assigned', 'active')"
    );
    $closeClassAssignments->execute(['class_id' => $classId]);

    $waiveUnpassed = $pdo->prepare(
        "UPDATE lab_assignments
            SET status = 'waived',
                updated_at = NOW()
          WHERE class_id_snapshot = CAST(:class_id AS uuid)
            AND status NOT IN ('passed', 'waived')"
    );
    $waiveUnpassed->execute(['class_id' => $classId]);

    return [
        'class_id' => (string)$current['class_id'],
        'class_code' => (string)$current['class_code'],
        'class_name' => (string)$current['class_name'],
        'deleted' => true,
        'soft_delete' => true,
    ];
}

function training_class_detail(
    PDO $pdo,
    string $classId,
    ?array $actor = null,
    ?array $scope = null
): array {
    $flags = function_exists('rbac_schema_flags') ? rbac_schema_flags($pdo) : [];
    $hasClassScope = !empty($flags['has_class_scope_columns']);
    $scopeSelect = $hasClassScope
        ? ', training.owner_domain, training.owner_region_id, training.owner_unit_id, training.deleted_at'
        : '';
    $stmt = $pdo->prepare(
        <<<SQL
        SELECT training.class_id, training.class_code, training.class_name,
               training.start_date, training.status,
               training.region_name, training.created_by,
               (SELECT u_cr.role FROM users u_cr WHERE u_cr.user_id = training.created_by) AS creator_role,
               training.created_at, training.updated_at{$scopeSelect}
          FROM training_classes training
         WHERE training.class_id = CAST(:class_id AS uuid)
        SQL
    );
    $stmt->execute(['class_id' => $classId]);
    $class = $stmt->fetch();
    if (!$class || ($hasClassScope && !empty($class['deleted_at']))) {
        fail(404, 'class-not-found', 'Training class was not found.');
    }
    $access = [
        'can_view' => true,
        'can_manage' => true,
        'can_delete' => true,
        'readonly_reason' => null,
        'owner_domain' => $class['owner_domain'] ?? 'ALL',
    ];
    if ($actor !== null && $scope !== null && function_exists('rbac_evaluate_class_access')) {
        $access = rbac_evaluate_class_access($pdo, $actor, $scope, $class, $flags);
        if (!$access['can_view']) {
            fail(403, 'permission-denied', 'Lớp đào tạo này nằm ngoài phạm vi quản lý của bạn.');
        }
    }
    $class['can_manage'] = $access['can_manage'];
    $class['can_delete'] = $access['can_delete'];
    $class['readonly_reason'] = $access['readonly_reason'];
    $class['owner_domain'] = $access['owner_domain'];
    $members = $pdo->prepare(
        <<<'SQL'
        SELECT enrollment.enrollment_id, enrollment.valid_from, enrollment.valid_to,
               enrollment.status, users.user_id, users.employee_id, users.email,
               users.display_name
          FROM class_enrollments enrollment
          JOIN users ON users.user_id = enrollment.user_id
         WHERE enrollment.class_id = CAST(:class_id AS uuid)
           AND enrollment.status = 'active'
         ORDER BY users.display_name NULLS LAST, users.employee_id
        SQL
    );
    $members->execute(['class_id' => $classId]);
    $devices = $pdo->prepare(
        <<<'SQL'
        SELECT device.device_id, device.device_name, COUNT(*) AS lab_count
          FROM class_lab_assignments assignment
          JOIN curriculum_labs curriculum_lab
            ON curriculum_lab.curriculum_lab_id = assignment.curriculum_lab_id
          JOIN lab_catalog lab ON lab.lab_id = curriculum_lab.lab_id
          JOIN device_catalog device ON device.device_id = lab.device_id
         WHERE assignment.class_id = CAST(:class_id AS uuid)
           AND assignment.status IN ('assigned', 'active')
           AND lab.is_active = TRUE
           AND device.is_active = TRUE
         GROUP BY device.device_id, device.device_name, device.sort_order
         ORDER BY device.sort_order, device.device_name
        SQL
    );
    $devices->execute(['class_id' => $classId]);
    $class['members'] = $members->fetchAll();
    $class['devices'] = $devices->fetchAll();
    return $class;
}

function training_class_list(PDO $pdo, ?array $actor = null, ?array $scope = null): array
{
    $flags = function_exists('rbac_schema_flags') ? rbac_schema_flags($pdo) : [];
    $hasClassScope = !empty($flags['has_class_scope_columns']);
    $scopeSelect = $hasClassScope
        ? ', training.owner_domain, training.owner_region_id, training.owner_unit_id'
        : '';
    $params = [];
    $visibilitySql = ($scope !== null && function_exists('rbac_training_class_visibility_sql'))
        ? rbac_training_class_visibility_sql($scope, $params, 'training', 'cls_list', $flags)
        : ($hasClassScope ? 'training.deleted_at IS NULL' : '1 = 1');
    $sql = <<<SQL
        SELECT training.class_id, training.class_code, training.class_name,
               training.start_date, training.status,
               training.region_name, training.created_by,
               (SELECT u_cr.role FROM users u_cr WHERE u_cr.user_id = training.created_by) AS creator_role{$scopeSelect},
               COALESCE(member_counts.member_count, 0) AS member_count,
               COALESCE(device_counts.device_count, 0) AS device_count,
               training.created_at, training.updated_at
          FROM training_classes training
          LEFT JOIN (
              SELECT class_id, COUNT(*) AS member_count
                FROM class_enrollments
               WHERE status = 'active'
               GROUP BY class_id
          ) member_counts ON member_counts.class_id = training.class_id
          LEFT JOIN (
              SELECT class_assignment.class_id,
                     COUNT(DISTINCT lab.device_id) AS device_count
                FROM class_lab_assignments class_assignment
                JOIN curriculum_labs curriculum_lab
                  ON curriculum_lab.curriculum_lab_id = class_assignment.curriculum_lab_id
                JOIN lab_catalog lab ON lab.lab_id = curriculum_lab.lab_id
                JOIN device_catalog device ON device.device_id = lab.device_id
               WHERE class_assignment.status IN ('assigned', 'active')
                 AND lab.is_active = TRUE
                 AND device.is_active = TRUE
               GROUP BY class_assignment.class_id
          ) device_counts ON device_counts.class_id = training.class_id
         WHERE training.is_mock = FALSE
           AND ($visibilitySql)
         ORDER BY training.start_date DESC, training.class_code DESC
    SQL;
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $rows = $stmt->fetchAll();

    if ($actor !== null && $scope !== null && function_exists('rbac_evaluate_class_access')) {
        $summaries = function_exists('rbac_class_membership_summaries_batch')
            ? rbac_class_membership_summaries_batch(
                $pdo,
                array_map(static fn ($r) => (string)($r['class_id'] ?? ''), $rows),
                $scope,
                $flags
            )
            : [];
        $filtered = [];
        foreach ($rows as $row) {
            $cid = function_exists('rbac_normalize_uuid') ? rbac_normalize_uuid($row['class_id'] ?? null) : null;
            $access = rbac_evaluate_class_access(
                $pdo,
                $actor,
                $scope,
                $row,
                $flags,
                ($cid !== null && isset($summaries[$cid])) ? $summaries[$cid] : null
            );
            if (!$access['can_view']) {
                continue;
            }
            $row['can_manage'] = $access['can_manage'];
            $row['can_delete'] = $access['can_delete'];
            $row['readonly_reason'] = $access['readonly_reason'];
            $row['owner_domain'] = $access['owner_domain'];
            $filtered[] = $row;
        }
        return $filtered;
    }

    return $rows;
}

function training_class_catalog(PDO $pdo, ?array $scope = null): array
{
    $flags = function_exists('rbac_schema_flags') ? rbac_schema_flags($pdo) : [];
    $hasBusinessDomain = !empty($flags['has_region_business_domain']);
    $params = [];
    $memberFilter = ($scope !== null && function_exists('rbac_users_predicate'))
        ? ' AND (' . rbac_users_predicate($scope, $params, 'u', 'r', 'cls_cat', $hasBusinessDomain) . ')'
        : '';
    $memberStmt = $pdo->prepare(
        "SELECT u.user_id, u.employee_id, u.email, u.display_name, u.unit_id,
                ou.unit_code, ou.unit_name, r.region_code, r.region_name
           FROM users u
           LEFT JOIN org_units ou ON ou.unit_id = u.unit_id AND ou.is_active = TRUE
           LEFT JOIN regions r ON r.region_id = ou.region_id AND r.is_active = TRUE
          WHERE u.role = 'KTV' AND u.is_terminated = FALSE{$memberFilter}
          ORDER BY u.display_name NULLS LAST, u.employee_id"
    );
    $memberStmt->execute($params);
    return [
        'members' => $memberStmt->fetchAll(),
        'devices' => $pdo->query(
            'SELECT device_id, device_name, model
               FROM device_catalog
              WHERE is_active = TRUE
              ORDER BY sort_order, device_name'
        )->fetchAll(),
    ];
}

function training_class_learning_catalog(PDO $pdo, array $user): array
{
    static $memoryCache = [];
    static $memoryCacheVersion = [];

    $canAccessMeshPreview = function_exists('rbac_user_can_access_mesh_lab') && rbac_user_can_access_mesh_lab($user);
    $cacheBucket = $canAccessMeshPreview ? 'mesh_preview' : 'standard';

    $dataVersion = '';
    try {
        $canReadSeq = !$pdo->inTransaction()
            || (bool)$pdo->query("SELECT to_regclass('public.dashboard_revision_seq') IS NOT NULL")->fetchColumn();
        if ($canReadSeq) {
            $ver = $pdo->query('SELECT last_value::text FROM dashboard_revision_seq')->fetchColumn();
            if (is_string($ver) || is_int($ver)) {
                $dataVersion = (string)$ver;
            }
        }
    } catch (Throwable) {
        $dataVersion = '';
    }

    if (array_key_exists($cacheBucket, $memoryCache)
        && ($dataVersion === '' || ($memoryCacheVersion[$cacheBucket] ?? null) === $dataVersion)) {
        return $memoryCache[$cacheBucket];
    }

    $cacheTtl = env_int('LEARNING_CATALOG_CACHE_SECONDS', 21600, 300, 86400);
    $cacheDir = rtrim(sys_get_temp_dir(), DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR . 'ftc-catalog-cache';
    $cacheFileName = $canAccessMeshPreview ? 'learning_catalog_mesh_preview.json' : 'learning_catalog.json';
    $cacheFile = $cacheDir . DIRECTORY_SEPARATOR . $cacheFileName;
    $now = time();

    if (is_file($cacheFile) && ($now - (int)filemtime($cacheFile)) < $cacheTtl) {
        $raw = @file_get_contents($cacheFile);
        if ($raw) {
            $decoded = json_decode($raw, true);
            if (is_array($decoded)
                && isset($decoded['devices'])
                && is_array($decoded['devices'])
                && ($dataVersion === '' || (string)($decoded['version'] ?? '') === $dataVersion)) {
                $memoryCache[$cacheBucket] = $decoded['devices'];
                $memoryCacheVersion[$cacheBucket] = $dataVersion;
                return $memoryCache[$cacheBucket];
            }
        }
    }

    // Authentication is enforced by handle_learning(). Assignments define the
    // reporting scope, not access to the practice catalog. Inactive Mesh labs
    // are previewable only by ADMIN_FTC and above.
    $meshPreviewIds = defined('RBAC_MESH_LAB_PREVIEW_IDS')
        ? RBAC_MESH_LAB_PREVIEW_IDS
        : [
            'LAB_AX3000CV2_07',
            'LAB_AX3000HV2_07',
            'LAB_AX3000HV2_08',
            'LAB_AX3000S_07',
            'LAB_BE12000_07',
            'LAB_ONT_BE6500C_07',
            'LAB_AX3000GZV3_07',
        ];
    $meshAllIds = defined('RBAC_MESH_LAB_ALL_IDS')
        ? RBAC_MESH_LAB_ALL_IDS
        : [
            'LAB_AX3000CV2_07',
            'LAB_AX3000HV2_07',
            'LAB_AX3000HV2_08',
            'LAB_AX3000S_07',
            'LAB_AX3000S_08',
            'LAB_BE12000_07',
            'LAB_ONT_BE6500C_07',
            'LAB_AX3000GZV3_07',
        ];
    if ($canAccessMeshPreview) {
        $inList = implode(', ', array_map(static fn (string $id): string => $pdo->quote($id), $meshPreviewIds));
        $sql = "SELECT device.device_id, device.device_name, device.model,
                       lab.lab_id, lab.lab_name, lab.sort_order
                  FROM device_catalog device
                  JOIN lab_catalog lab ON lab.device_id = device.device_id
                 WHERE device.is_active = TRUE
                   AND (lab.is_active = TRUE OR lab.lab_id IN ($inList))
                 ORDER BY device.sort_order, device.device_name, lab.sort_order, lab.lab_name";
    } else {
        $notInList = implode(', ', array_map(static fn (string $id): string => $pdo->quote($id), $meshAllIds));
        $sql = "SELECT device.device_id, device.device_name, device.model,
                       lab.lab_id, lab.lab_name, lab.sort_order
                  FROM device_catalog device
                  JOIN lab_catalog lab ON lab.device_id = device.device_id
                 WHERE device.is_active = TRUE
                   AND lab.is_active = TRUE
                   AND lab.lab_id NOT IN ($notInList)
                 ORDER BY device.sort_order, device.device_name, lab.sort_order, lab.lab_name";
    }
    $stmt = $pdo->query($sql);
    $devices = [];
    foreach ($stmt->fetchAll() as $row) {
        $deviceId = (string)$row['device_id'];
        if (!isset($devices[$deviceId])) {
            $devices[$deviceId] = [
                'device_id' => $deviceId,
                'device_name' => (string)$row['device_name'],
                'model' => $row['model'] ?? null,
                'labs' => [],
            ];
        }
        $devices[$deviceId]['labs'][] = [
            'lab_id' => (string)$row['lab_id'],
            'lab_name' => (string)$row['lab_name'],
        ];
    }
    $result = array_values($devices);
    $memoryCache[$cacheBucket] = $result;
    $memoryCacheVersion[$cacheBucket] = $dataVersion;
    if (!is_dir($cacheDir)) {
        @mkdir($cacheDir, 0700, true);
    }
    if (is_dir($cacheDir)) {
        $payload = json_encode(['version' => $dataVersion, 'devices' => $result], JSON_UNESCAPED_UNICODE);
        if ($payload !== false) {
            $tmpFile = $cacheFile . '.tmp.' . getmypid();
            if (@file_put_contents($tmpFile, $payload, LOCK_EX) !== false) {
                @chmod($tmpFile, 0600);
                if (!@rename($tmpFile, $cacheFile)) {
                    @file_put_contents($cacheFile, $payload, LOCK_EX);
                    @unlink($tmpFile);
                }
            } else {
                @unlink($tmpFile);
            }
        }
    }
    return $result;
}

function training_class_import_header(string $value): string
{
    $value = mb_strtolower(trim(str_replace("\xEF\xBB\xBF", '', $value)), 'UTF-8');
    $value = strtr($value, [
        'á'=>'a','à'=>'a','ả'=>'a','ã'=>'a','ạ'=>'a','ă'=>'a','ắ'=>'a','ằ'=>'a','ẳ'=>'a','ẵ'=>'a','ặ'=>'a','â'=>'a','ấ'=>'a','ầ'=>'a','ẩ'=>'a','ẫ'=>'a','ậ'=>'a',
        'đ'=>'d','é'=>'e','è'=>'e','ẻ'=>'e','ẽ'=>'e','ẹ'=>'e','ê'=>'e','ế'=>'e','ề'=>'e','ể'=>'e','ễ'=>'e','ệ'=>'e',
        'í'=>'i','ì'=>'i','ỉ'=>'i','ĩ'=>'i','ị'=>'i','ó'=>'o','ò'=>'o','ỏ'=>'o','õ'=>'o','ọ'=>'o','ô'=>'o','ố'=>'o','ồ'=>'o','ổ'=>'o','ỗ'=>'o','ộ'=>'o','ơ'=>'o','ớ'=>'o','ờ'=>'o','ở'=>'o','ỡ'=>'o','ợ'=>'o',
        'ú'=>'u','ù'=>'u','ủ'=>'u','ũ'=>'u','ụ'=>'u','ư'=>'u','ứ'=>'u','ừ'=>'u','ử'=>'u','ữ'=>'u','ự'=>'u','ý'=>'y','ỳ'=>'y','ỷ'=>'y','ỹ'=>'y','ỵ'=>'y',
    ]);
    return preg_replace('/[^a-z0-9]+/', '', $value) ?? '';
}

function training_class_import_date(mixed $value): ?string
{
    if ($value === null || $value === '') {
        return null;
    }
    if (is_numeric($value)) {
        try {
            return SpreadsheetDate::excelToDateTimeObject((float)$value)->format('Y-m-d');
        } catch (Throwable) {
            return null;
        }
    }
    $text = trim((string)$value);
    foreach (['!Y-m-d', '!d/m/Y', '!d-m-Y'] as $format) {
        $date = DateTimeImmutable::createFromFormat($format, $text);
        if ($date instanceof DateTimeImmutable && $date->format(str_replace('!', '', $format)) === $text) {
            return $date->format('Y-m-d');
        }
    }
    return null;
}

function training_class_sheet_rows(object $sheet, array $requiredHeaders, array &$errors): array
{
    $highestRow = min((int)$sheet->getHighestDataRow(), TRAINING_CLASS_IMPORT_MAX_ROWS + 1);
    $highestColumn = Coordinate::columnIndexFromString($sheet->getHighestDataColumn());
    $headers = [];
    for ($column = 1; $column <= $highestColumn; $column++) {
        $raw = $sheet->getCell([$column, 1])->getValue();
        $headers[training_class_import_header((string)$raw)] = $column;
    }
    foreach ($requiredHeaders as $key => $aliases) {
        $found = null;
        foreach ($aliases as $alias) {
            $normalized = training_class_import_header($alias);
            if (isset($headers[$normalized])) {
                $found = $headers[$normalized];
                break;
            }
        }
        if ($found === null) {
            $errors[] = ['sheet' => $sheet->getTitle(), 'row' => 1, 'message' => "Thiếu cột bắt buộc: $key."];
        }
        $requiredHeaders[$key] = $found;
    }
    if (in_array(null, $requiredHeaders, true)) {
        return [];
    }
    if ((int)$sheet->getHighestDataRow() > TRAINING_CLASS_IMPORT_MAX_ROWS + 1) {
        $errors[] = ['sheet' => $sheet->getTitle(), 'row' => null, 'message' => 'Sheet vượt quá 5.000 dòng dữ liệu.'];
        return [];
    }
    $rows = [];
    for ($rowNumber = 2; $rowNumber <= $highestRow; $rowNumber++) {
        $row = ['source_row' => $rowNumber, 'source_sheet' => $sheet->getTitle()];
        $hasValue = false;
        foreach ($requiredHeaders as $key => $column) {
            $value = $sheet->getCell([$column, $rowNumber])->getValue();
            if (is_string($value) && str_starts_with(ltrim($value), '=')) {
                $errors[] = ['sheet' => $sheet->getTitle(), 'row' => $rowNumber, 'message' => "Không chấp nhận công thức tại cột $key."];
                $value = null;
            }
            if ($value !== null && trim((string)$value) !== '') {
                $hasValue = true;
            }
            $row[$key] = $value;
        }
        if ($hasValue) {
            $rows[] = $row;
        }
    }
    return $rows;
}

function parse_training_class_xlsx(string $path): array
{
    if (!class_exists(IOFactory::class)) {
        throw new RuntimeException('PhpSpreadsheet is required to read class assignment workbooks.');
    }
    $reader = IOFactory::createReader('Xlsx');
    $reader->setReadDataOnly(true);
    $workbook = $reader->load($path);
    $errors = [];
    try {
        $sheetMap = [];
        foreach ($workbook->getWorksheetIterator() as $sheet) {
            $sheetMap[training_class_import_header($sheet->getTitle())] = $sheet;
        }
        foreach (['lop', 'thanhvien', 'thietbi'] as $requiredSheet) {
            if (!isset($sheetMap[$requiredSheet])) {
                $errors[] = ['sheet' => null, 'row' => null, 'message' => "Thiếu sheet bắt buộc: $requiredSheet."];
            }
        }
        if ($errors) {
            return ['classes' => [], 'members' => [], 'devices' => [], 'errors' => $errors];
        }
        $classes = training_class_sheet_rows($sheetMap['lop'], [
            'class_code' => ['Mã lớp', 'MaLop'],
            'class_name' => ['Tên lớp', 'TenLop'],
            'valid_from' => ['Hiệu lực từ', 'HieuLucTu'],
        ], $errors);
        $members = training_class_sheet_rows($sheetMap['thanhvien'], [
            'class_code' => ['Mã lớp', 'MaLop'],
            'employee_id' => ['Mã NV', 'MaNV'],
            'email' => ['Email', 'Mail'],
            'display_name' => ['Tên KTV', 'TenKTV'],
        ], $errors);
        $devices = training_class_sheet_rows($sheetMap['thietbi'], [
            'class_code' => ['Mã lớp', 'MaLop'],
            'device_id' => ['Mã thiết bị', 'MaThietBi'],
        ], $errors);
        return compact('classes', 'members', 'devices', 'errors');
    } finally {
        $workbook->disconnectWorksheets();
    }
}

function parse_training_class_members_xlsx(string $path): array
{
    if (!class_exists(IOFactory::class)) {
        throw new RuntimeException('PhpSpreadsheet is required to read class member workbooks.');
    }
    $reader = IOFactory::createReader('Xlsx');
    $reader->setReadDataOnly(true);
    $workbook = $reader->load($path);
    $errors = [];
    try {
        $members = training_class_sheet_rows($workbook->getActiveSheet(), [
            'employee_id' => ['Mã NV', 'Ma NV', 'MaNV', 'Employee ID'],
            'display_name' => ['Tên KTV', 'Ten KTV', 'TenKTV', 'Họ tên', 'Ho ten', 'Name'],
            'email' => ['Email', 'Mail'],
        ], $errors);
        return ['members' => $members, 'errors' => $errors];
    } finally {
        $workbook->disconnectWorksheets();
    }
}

function training_class_normalize_person_name(string $value): string
{
    return mb_strtolower(preg_replace('/\s+/u', ' ', trim($value)) ?? '', 'UTF-8');
}

function training_class_employee_id_key(string $employeeId): string
{
    $trimmed = trim($employeeId);
    if ($trimmed === '') {
        return '';
    }
    if (preg_match('/^\d+$/', $trimmed) === 1) {
        $unpadded = ltrim($trimmed, '0');
        return '#' . ($unpadded !== '' ? $unpadded : '0');
    }
    return strtoupper($trimmed);
}

function training_class_same_employee_id(string $left, string $right): bool
{
    $l = trim($left);
    $r = trim($right);
    if ($l === $r) {
        return true;
    }
    if ($l === '' || $r === '') {
        return false;
    }
    return training_class_employee_id_key($l) === training_class_employee_id_key($r);
}

function training_class_employee_id_lookup_variants(string $employeeId): array
{
    $trimmed = trim($employeeId);
    if ($trimmed === '') {
        return [];
    }
    $variants = [$trimmed];
    if (preg_match('/^\d+$/', $trimmed) === 1) {
        $unpadded = ltrim($trimmed, '0');
        $unpadded = $unpadded !== '' ? $unpadded : '0';
        $variants[] = $unpadded;
        if (strlen($unpadded) < 8) {
            $variants[] = str_pad($unpadded, 8, '0', STR_PAD_LEFT);
        }
    }
    return array_values(array_unique($variants));
}

function training_class_batch_lookup_users(PDO $pdo, array $employeeIds, array $emails): array
{
    $byEmp = [];
    $byEmpKey = [];
    $byEmail = [];
    $expandedEmpIds = [];
    foreach ($employeeIds as $value) {
        foreach (training_class_employee_id_lookup_variants((string)$value) as $variant) {
            $expandedEmpIds[] = $variant;
        }
    }
    $uniqueEmpIds = array_values(array_unique($expandedEmpIds));
    $uniqueEmails = array_values(array_unique(array_filter($emails, static fn(string $v): bool => $v !== '')));
    if (!$uniqueEmpIds && !$uniqueEmails) {
        return ['by_employee_id' => $byEmp, 'by_employee_key' => $byEmpKey, 'by_email' => $byEmail];
    }

    $flags = function_exists('rbac_schema_flags') ? rbac_schema_flags($pdo) : [];
    $domainSelect = !empty($flags['has_region_business_domain']) ? ', r.business_domain AS org_business_domain' : '';
    $stmt = $pdo->prepare(
        <<<SQL
        SELECT u.user_id, u.employee_id, u.email, u.display_name, u.role, u.is_terminated,
               u.region_id, u.unit_id,
               ou.region_id AS org_region_id, r.region_code AS org_region_code{$domainSelect}
          FROM users u
          LEFT JOIN org_units ou ON ou.unit_id = u.unit_id AND ou.is_active = TRUE
          LEFT JOIN regions r ON r.region_id = ou.region_id AND r.is_active = TRUE
         WHERE u.employee_id IN (
                   SELECT value FROM jsonb_array_elements_text(CAST(:employee_ids AS jsonb)) AS e(value)
               )
            OR LOWER(u.email) IN (
                   SELECT value FROM jsonb_array_elements_text(CAST(:emails AS jsonb)) AS m(value)
               )
         ORDER BY u.user_id
        SQL
    );
    $empChunks = $uniqueEmpIds ? array_chunk($uniqueEmpIds, 500) : [[]];
    $emailChunks = $uniqueEmails ? array_chunk($uniqueEmails, 500) : [[]];
    $batchCount = max(count($empChunks), count($emailChunks));
    for ($i = 0; $i < $batchCount; $i++) {
        $stmt->execute([
            'employee_ids' => json_encode($empChunks[$i] ?? [], JSON_THROW_ON_ERROR),
            'emails' => json_encode($emailChunks[$i] ?? [], JSON_THROW_ON_ERROR),
        ]);
        foreach ($stmt->fetchAll() as $row) {
            $emp = trim((string)($row['employee_id'] ?? ''));
            $mail = strtolower(trim((string)($row['email'] ?? '')));
            if ($emp !== '') {
                $byEmp[$emp] = $row;
                $empKey = training_class_employee_id_key($emp);
                if ($empKey !== '' && !isset($byEmpKey[$empKey])) {
                    $byEmpKey[$empKey] = $row;
                }
            }
            if ($mail !== '') {
                $byEmail[$mail] = $row;
            }
        }
    }
    return ['by_employee_id' => $byEmp, 'by_employee_key' => $byEmpKey, 'by_email' => $byEmail];
}

function validate_training_class_member_preview(
    PDO $pdo,
    array $parsed,
    ?array $actor = null,
    ?array $scope = null
): array {
    $errors = $parsed['errors'] ?? [];
    $warnings = [];
    $members = [];
    $seenEmployeeIds = [];
    $seenEmails = [];
    $flags = function_exists('rbac_schema_flags') ? rbac_schema_flags($pdo) : [];
    $hasBusinessDomain = !empty($flags['has_region_business_domain']);
    $canCreateMember = training_class_can_create_member_from_import($actor);
    $isBranchScope = $scope !== null && strtoupper((string)($scope['data_scope'] ?? '')) === 'BRANCH';
    $branchUnitResolved = false;
    $branchUnit = null;

    $empIdsToFetch = [];
    $emailsToFetch = [];
    foreach ($parsed['members'] ?? [] as $row) {
        $emp = trim((string)($row['employee_id'] ?? ''));
        $mail = strtolower(trim((string)($row['email'] ?? '')));
        if ($emp !== '') {
            $empIdsToFetch[] = $emp;
        }
        if ($mail !== '' && filter_var($mail, FILTER_VALIDATE_EMAIL)) {
            $emailsToFetch[] = $mail;
        }
    }
    $prefetched = training_class_batch_lookup_users($pdo, $empIdsToFetch, $emailsToFetch);

    foreach ($parsed['members'] ?? [] as $row) {
        $sheet = (string)($row['source_sheet'] ?? 'KTV');
        $rowNumber = (int)($row['source_row'] ?? 0);
        $employeeId = trim((string)($row['employee_id'] ?? ''));
        $displayName = trim((string)($row['display_name'] ?? ''));
        $email = strtolower(trim((string)($row['email'] ?? '')));
        if ($employeeId === '' || $displayName === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            $errors[] = ['sheet'=>$sheet, 'row'=>$rowNumber, 'message'=>'Mã NV, tên KTV hoặc email không hợp lệ.'];
            continue;
        }
        $empKey = training_class_employee_id_key($employeeId);
        if (isset($seenEmployeeIds[$empKey]) || isset($seenEmails[$email])) {
            $errors[] = ['sheet'=>$sheet, 'row'=>$rowNumber, 'message'=>'Mã NV hoặc email bị lặp trong file.'];
            continue;
        }
        $seenEmployeeIds[$empKey] = true;
        $seenEmails[$email] = true;

        $matchesById = [];
        $userByEmp = $prefetched['by_employee_id'][$employeeId] ?? ($prefetched['by_employee_key'][$empKey] ?? null);
        if ($userByEmp !== null) {
            $matchesById[(string)$userByEmp['user_id']] = $userByEmp;
        }
        if (isset($prefetched['by_email'][$email])) {
            $m = $prefetched['by_email'][$email];
            $matchesById[(string)$m['user_id']] = $m;
        }
        $matches = array_values($matchesById);

        if (count($matches) === 0) {
            if (!$canCreateMember) {
                $errors[] = [
                    'sheet' => $sheet,
                    'row' => $rowNumber,
                    'message' => "KTV chưa có trong danh sách Nhân sự (Mã NV: {$employeeId}, Email: {$email}). Tài khoản của bạn không có quyền tạo mới KTV.",
                ];
                continue;
            }
            if ($isBranchScope && !$branchUnitResolved) {
                $branchUnit = training_class_resolve_provisional_branch_unit($pdo, $scope);
                $branchUnitResolved = true;
            }
            if ($isBranchScope && $branchUnit === null) {
                $errors[] = [
                    'sheet' => $sheet,
                    'row' => $rowNumber,
                    'message' => "KTV chưa có trong danh sách Nhân sự (Mã NV: {$employeeId}, Email: {$email}). Tài khoản Admin Chi nhánh chưa được gán phạm vi chi nhánh/đơn vị nên không thể tạo mới KTV.",
                ];
                continue;
            }
            $members[] = [
                'source_row'=>$rowNumber,
                'user_id'=>null,
                'employee_id'=>$employeeId,
                'display_name'=>$displayName,
                'email'=>$email,
                'imported_display_name'=>$displayName,
                'region_id'=>$branchUnit['region_id'] ?? null,
                'unit_id'=>$branchUnit['unit_id'] ?? null,
                'action'=>'create',
                'warnings'=>[],
            ];
            continue;
        }
        if (count($matches) > 1) {
            $userByEmail = $prefetched['by_email'][$email] ?? null;
            $empOwner = $userByEmp ? (string)$userByEmp['email'] : 'người dùng khác';
            $mailEmpId = $userByEmail && !empty($userByEmail['employee_id']) ? (string)$userByEmail['employee_id'] : '(chưa có)';
            $errors[] = [
                'sheet' => $sheet,
                'row' => $rowNumber,
                'message' => "Mã NV $employeeId (đang thuộc về $empOwner) và email $email (có Mã NV $mailEmpId) đang trỏ tới hai tài khoản khác nhau."
            ];
            continue;
        }
        $matched = $matches[0];
        $matchedEmpId = trim((string)($matched['employee_id'] ?? ''));
        $matchedEmail = strtolower(trim((string)($matched['email'] ?? '')));
        if ($matchedEmpId !== '' && !training_class_same_employee_id($matchedEmpId, $employeeId)) {
            $errors[] = [
                'sheet' => $sheet,
                'row' => $rowNumber,
                'message' => "Mã NV trong file ($employeeId) không khớp với Mã NV trong hồ sơ ($matchedEmpId) của email $email."
            ];
            continue;
        }
        if ($matchedEmail !== $email) {
            $errors[] = [
                'sheet' => $sheet,
                'row' => $rowNumber,
                'message' => "Email trong file ($email) không khớp với email trong hồ sơ ($matchedEmail) của Mã NV $employeeId."
            ];
            continue;
        }
        $backfillEmployeeId = null;
        if ($matchedEmpId === '') {
            // Defer persisting missing employee_id until actual class creation/update
            // so preview endpoints remain strictly read-only.
            $backfillEmployeeId = $employeeId;
            $matchedEmpId = $employeeId;
        }
        $isTerminated = in_array(strtolower(trim((string)($matched['is_terminated'] ?? ''))), ['1', 't', 'true', 'yes', 'on'], true);
        if (strtoupper((string)($matched['role'] ?? '')) !== 'KTV' || $isTerminated) {
            $errors[] = ['sheet'=>$sheet, 'row'=>$rowNumber, 'message'=>'Người dùng đã tồn tại nhưng không phải KTV đang hoạt động.'];
            continue;
        }
        if ($scope !== null && function_exists('rbac_user_in_scope') && !rbac_user_in_scope($matched, $scope, $hasBusinessDomain)) {
            $errors[] = ['sheet'=>$sheet, 'row'=>$rowNumber, 'message'=>'KTV này nằm ngoài phạm vi đơn vị/khối bạn được phân quyền.'];
            continue;
        }
        $memberWarnings = [];
        if (training_class_normalize_person_name((string)($matched['display_name'] ?? '')) !== training_class_normalize_person_name($displayName)) {
            $message = 'Tên trong file khác tên hồ sơ IAM; hệ thống ưu tiên dùng tên từ hồ sơ IAM.';
            $memberWarnings[] = $message;
            $warnings[] = ['sheet'=>$sheet, 'row'=>$rowNumber, 'message'=>$message];
        }
        $memberItem = [
            'source_row'=>$rowNumber,
            'user_id'=>(string)$matched['user_id'],
            'employee_id'=>$matchedEmpId,
            'display_name'=>(string)($matched['display_name'] ?? ''),
            'email'=>(string)$matched['email'],
            'imported_display_name'=>$displayName,
            'region_id'=>$matched['region_id'] ?? null,
            'action'=>'existing',
            'warnings'=>$memberWarnings,
        ];
        if ($backfillEmployeeId !== null) {
            $memberItem['backfill_employee_id'] = $backfillEmployeeId;
        }
        $members[] = $memberItem;
    }
    return ['members'=>$members, 'errors'=>$errors, 'warnings'=>$warnings];
}

function stream_training_class_member_template(): never
{
    $workbook = new Spreadsheet();
    $sheet = $workbook->getActiveSheet();
    $sheet->setTitle('KTV');
    $sheet->fromArray([
        ['Mã NV', 'Tên KTV', 'Email'],
        ['00123456', 'Nguyễn Văn A', 'ktv@example.com'],
    ]);
    $sheet->freezePane('A2');
    $sheet->getStyle('1:1')->getFont()->setBold(true);
    foreach (range(1, 3) as $column) {
        $sheet->getColumnDimension(Coordinate::stringFromColumnIndex($column))->setAutoSize(true);
    }
    $temporary = tempnam(sys_get_temp_dir(), 'class_members_template_');
    if ($temporary === false) {
        fail(500, 'template-failed', 'Unable to create the class member template.');
    }
    try {
        (new Xlsx($workbook))->save($temporary);
        header_remove('Content-Type');
        header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        header('Content-Disposition: attachment; filename="Mau_Import_KTV_Vao_Lop.xlsx"');
        header('Content-Length: ' . filesize($temporary));
        readfile($temporary);
    } finally {
        $workbook->disconnectWorksheets();
        @unlink($temporary);
    }
    exit;
}

function stream_training_class_import_template(): never
{
    $workbook = new Spreadsheet();
    $classSheet = $workbook->getActiveSheet();
    $classSheet->setTitle('Lop');
    $classSheet->fromArray([
        ['Mã lớp', 'Tên lớp', 'Hiệu lực từ'],
        ['FTC-000001', 'Lớp KTV tháng 09/2026', '01/09/2026'],
    ]);
    $memberSheet = $workbook->createSheet();
    $memberSheet->setTitle('ThanhVien');
    $memberSheet->fromArray([
        ['Mã lớp', 'Mã NV', 'Email', 'Tên KTV'],
        ['FTC-000001', '00123456', 'ktv@example.com', 'Nguyễn Văn A'],
    ]);
    $deviceSheet = $workbook->createSheet();
    $deviceSheet->setTitle('ThietBi');
    $deviceSheet->fromArray([
        ['Mã lớp', 'Mã thiết bị'],
        ['FTC-000001', 'DEV_AX3000CV2'],
    ]);
    foreach ($workbook->getWorksheetIterator() as $sheet) {
        $sheet->freezePane('A2');
        $sheet->getStyle('1:1')->getFont()->setBold(true);
        $highestColumn = Coordinate::columnIndexFromString($sheet->getHighestColumn());
        for ($column = 1; $column <= $highestColumn; $column++) {
            $sheet->getColumnDimension(Coordinate::stringFromColumnIndex($column))->setAutoSize(true);
        }
    }
    $temporary = tempnam(sys_get_temp_dir(), 'class_template_');
    if ($temporary === false) {
        fail(500, 'template-failed', 'Unable to create the import template.');
    }
    try {
        (new Xlsx($workbook))->save($temporary);
        header_remove('Content-Type');
        header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        header('Content-Disposition: attachment; filename="Mau_Import_Giao_Bai.xlsx"');
        header('Content-Length: ' . filesize($temporary));
        readfile($temporary);
    } finally {
        $workbook->disconnectWorksheets();
        @unlink($temporary);
    }
    exit;
}

function validate_training_class_import(
    PDO $pdo,
    array $parsed,
    ?array $actor = null,
    ?array $scope = null
): array {
    $errors = $parsed['errors'] ?? [];
    $classes = [];
    $seen = [];
    $flags = function_exists('rbac_schema_flags') ? rbac_schema_flags($pdo) : [];
    $hasClassScope = !empty($flags['has_class_scope_columns']);
    $hasBusinessDomain = !empty($flags['has_region_business_domain']);
    $scopeSelect = $hasClassScope
        ? ', owner_domain, owner_region_id, owner_unit_id, deleted_at'
        : '';

    $classCodes = array_values(array_unique(array_filter(array_map(
        static fn(array $row): string => strtoupper(trim((string)($row['class_code'] ?? ''))),
        $parsed['classes'] ?? []
    ), static fn(string $v): bool => $v !== '')));
    $classesByCode = [];
    if ($classCodes) {
        $classLookup = $pdo->prepare(
            'SELECT class_id, UPPER(class_code) AS class_code, curriculum_id, created_by' . $scopeSelect . '
               FROM training_classes
              WHERE UPPER(class_code) IN (
                  SELECT value FROM jsonb_array_elements_text(CAST(:codes AS jsonb)) AS c(value)
              )'
        );
        $classLookup->execute(['codes' => json_encode($classCodes, JSON_THROW_ON_ERROR)]);
        foreach ($classLookup->fetchAll() as $existingClass) {
            if ($hasClassScope && !empty($existingClass['deleted_at'])) {
                continue;
            }
            $classesByCode[(string)$existingClass['class_code']] = $existingClass;
        }
    }

    $defaultCurriculumId = null;
    foreach ($parsed['classes'] ?? [] as $row) {
        $code = strtoupper(trim((string)($row['class_code'] ?? '')));
        $name = trim((string)($row['class_name'] ?? ''));
        $from = training_class_import_date($row['valid_from'] ?? null);
        if ($code === '' || $name === '' || $from === null) {
            $errors[] = ['sheet'=>$row['source_sheet'], 'row'=>$row['source_row'], 'message'=>'Thông tin lớp hoặc thời gian hiệu lực không hợp lệ.'];
            continue;
        }
        if (isset($seen[$code])) {
            $errors[] = ['sheet'=>$row['source_sheet'], 'row'=>$row['source_row'], 'message'=>"Mã lớp $code bị lặp."];
            continue;
        }
        $existing = $classesByCode[$code] ?? null;
        if (!$existing) {
            $errors[] = ['sheet'=>$row['source_sheet'], 'row'=>$row['source_row'], 'message'=>"Không tìm thấy lớp $code."];
            continue;
        }
        if ($actor !== null && $scope !== null && function_exists('rbac_evaluate_class_access')) {
            $access = rbac_evaluate_class_access($pdo, $actor, $scope, $existing, $flags);
            if (!$access['can_manage']) {
                $errors[] = [
                    'sheet'=>$row['source_sheet'],
                    'row'=>$row['source_row'],
                    'message'=>$access['readonly_reason'] ?: "Bạn không có quyền cập nhật lớp $code.",
                ];
                continue;
            }
        }
        $seen[$code] = true;
        $curriculumId = (string)($existing['curriculum_id'] ?? '');
        if ($curriculumId === '') {
            $defaultCurriculumId ??= training_class_default_curriculum_id($pdo);
            $curriculumId = $defaultCurriculumId;
        }
        $classes[$code] = ['class_id'=>(string)$existing['class_id'], 'curriculum_id'=>$curriculumId, 'class_code'=>$code, 'class_name'=>$name, 'valid_from'=>$from];
    }

    $empIdsToFetch = [];
    $emailsToFetch = [];
    foreach ($parsed['members'] ?? [] as $row) {
        $emp = trim((string)($row['employee_id'] ?? ''));
        $mail = strtolower(trim((string)($row['email'] ?? '')));
        if ($emp !== '') {
            $empIdsToFetch[] = $emp;
        }
        if ($mail !== '' && filter_var($mail, FILTER_VALIDATE_EMAIL)) {
            $emailsToFetch[] = $mail;
        }
    }
    $prefetchedUsers = training_class_batch_lookup_users($pdo, $empIdsToFetch, $emailsToFetch);

    $members = [];
    $memberKeys = [];
    $isActiveKtv = static function (?array $candidate): bool {
        if (!$candidate) {
            return false;
        }
        $isTerminated = in_array(strtolower(trim((string)($candidate['is_terminated'] ?? ''))), ['1', 't', 'true', 'yes', 'on'], true);
        return strtoupper((string)($candidate['role'] ?? '')) === 'KTV' && !$isTerminated;
    };
    foreach ($parsed['members'] ?? [] as $row) {
        $code = strtoupper(trim((string)($row['class_code'] ?? '')));
        $employeeId = trim((string)($row['employee_id'] ?? ''));
        $email = strtolower(trim((string)($row['email'] ?? '')));
        $displayName = trim((string)($row['display_name'] ?? ''));
        if (!isset($classes[$code]) || $employeeId === '' || $displayName === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            $errors[] = ['sheet'=>$row['source_sheet'], 'row'=>$row['source_row'], 'message'=>'Mã lớp, mã NV hoặc email không hợp lệ.'];
            continue;
        }
        $empKey = training_class_employee_id_key($employeeId);
        $empCandidate = $prefetchedUsers['by_employee_id'][$employeeId] ?? ($prefetchedUsers['by_employee_key'][$empKey] ?? null);
        $mailCandidate = $prefetchedUsers['by_email'][$email] ?? null;
        $user = null;
        if ($isActiveKtv($empCandidate)) {
            $user = $empCandidate;
        } elseif ($isActiveKtv($mailCandidate) && trim((string)($mailCandidate['employee_id'] ?? '')) === '') {
            $user = $mailCandidate;
        }
        if (!$user) {
            $foundEmail = $empCandidate !== null ? (string)($empCandidate['email'] ?? '') : false;
            $foundEmpId = $mailCandidate !== null ? (string)($mailCandidate['employee_id'] ?? '') : false;

            if ($foundEmail !== false && $foundEmpId !== false) {
                $errors[] = ['sheet'=>$row['source_sheet'], 'row'=>$row['source_row'], 'message'=>"Mã NV $employeeId (đang thuộc $foundEmail) và email $email đang thuộc về hai tài khoản khác nhau."];
            } elseif ($foundEmail !== false) {
                $errors[] = ['sheet'=>$row['source_sheet'], 'row'=>$row['source_row'], 'message'=>"Email trong file ($email) không khớp với email trong hồ sơ ($foundEmail) của Mã NV $employeeId."];
            } elseif ($foundEmpId !== false) {
                $errors[] = ['sheet'=>$row['source_sheet'], 'row'=>$row['source_row'], 'message'=>"Mã NV trong file ($employeeId) không khớp với Mã NV trong hồ sơ (" . ($foundEmpId ?: 'chưa có') . ") của email $email."];
            } else {
                $errors[] = ['sheet'=>$row['source_sheet'], 'row'=>$row['source_row'], 'message'=>"Không tìm thấy KTV đang hoạt động với mã NV $employeeId hoặc email $email."];
            }
            continue;
        }
        if (empty($user['employee_id'])) {
            $user['employee_id'] = $employeeId;
            $user['backfill_employee_id'] = $employeeId;
        }
        $canonicalName = preg_replace('/\s+/u', ' ', mb_strtolower(trim((string)($user['display_name'] ?? '')), 'UTF-8'));
        $importedName = preg_replace('/\s+/u', ' ', mb_strtolower($displayName, 'UTF-8'));
        if ($canonicalName !== '' && $canonicalName !== $importedName) {
            $errors[] = ['sheet'=>$row['source_sheet'], 'row'=>$row['source_row'], 'message'=>"Tên KTV không khớp hồ sơ của mã NV $employeeId."];
            continue;
        }
        if ($scope !== null && function_exists('rbac_user_in_scope') && !rbac_user_in_scope($user, $scope, $hasBusinessDomain)) {
            $errors[] = ['sheet'=>$row['source_sheet'], 'row'=>$row['source_row'], 'message'=>"KTV $employeeId nằm ngoài phạm vi đơn vị/khối bạn được phân quyền."];
            continue;
        }
        $key = $code . '|' . $user['user_id'];
        if (!isset($memberKeys[$key])) {
            $members[] = ['class_code'=>$code, 'user'=>$user];
            $memberKeys[$key] = true;
        }
    }

    $devicesById = [];
    $deviceIds = array_values(array_unique(array_filter(array_map(
        static fn(array $row): string => trim((string)($row['device_id'] ?? '')),
        $parsed['devices'] ?? []
    ), static fn(string $v): bool => $v !== '')));
    if ($deviceIds) {
        $deviceLookup = $pdo->prepare(
            'SELECT device_id, device_name
               FROM device_catalog
              WHERE is_active = TRUE
                AND device_id IN (
                    SELECT value FROM jsonb_array_elements_text(CAST(:device_ids AS jsonb)) AS d(value)
                )'
        );
        $deviceLookup->execute(['device_ids' => json_encode($deviceIds, JSON_THROW_ON_ERROR)]);
        foreach ($deviceLookup->fetchAll() as $devRow) {
            $devicesById[(string)$devRow['device_id']] = $devRow;
        }
    }

    $devices = [];
    $deviceKeys = [];
    foreach ($parsed['devices'] ?? [] as $row) {
        $code = strtoupper(trim((string)($row['class_code'] ?? '')));
        $deviceId = trim((string)($row['device_id'] ?? ''));
        if (!isset($classes[$code]) || $deviceId === '') {
            $errors[] = ['sheet'=>$row['source_sheet'], 'row'=>$row['source_row'], 'message'=>'Mã lớp hoặc mã thiết bị không hợp lệ.'];
            continue;
        }
        $device = $devicesById[$deviceId] ?? null;
        if (!$device) {
            $errors[] = ['sheet'=>$row['source_sheet'], 'row'=>$row['source_row'], 'message'=>"Không tìm thấy thiết bị đang hoạt động $deviceId."];
            continue;
        }
        $key = $code . '|' . $deviceId;
        if (!isset($deviceKeys[$key])) {
            $devices[] = ['class_code'=>$code, 'device'=>$device];
            $deviceKeys[$key] = true;
        }
    }
    $memberClassSet = array_fill_keys(array_column($members, 'class_code'), true);
    $deviceClassSet = array_fill_keys(array_column($devices, 'class_code'), true);
    foreach (array_keys($classes) as $code) {
        if (!isset($memberClassSet[$code])) {
            $errors[] = ['sheet'=>'ThanhVien', 'row'=>null, 'message'=>"Lớp $code không có thành viên hợp lệ."];
        }
        if (!isset($deviceClassSet[$code])) {
            $errors[] = ['sheet'=>'ThietBi', 'row'=>null, 'message'=>"Lớp $code không có thiết bị hợp lệ."];
        }
    }
    return ['classes'=>$classes, 'members'=>$members, 'devices'=>$devices, 'errors'=>$errors];
}

function apply_training_class_import(PDO $pdo, array $validated, string $batchId, array $actor, ?string $fileName): array
{
    $existing = $pdo->prepare('SELECT class_count, member_count, device_count, assignment_count, error_count FROM assignment_import_log WHERE batch_id = :batch_id');
    $existing->execute(['batch_id'=>$batchId]);
    if ($row = $existing->fetch()) {
        return ['batch_id'=>$batchId, 'duplicate'=>true] + $row;
    }
    $backfillEmployeeId = $pdo->prepare(
        "UPDATE users
            SET employee_id = :employee_id,
                updated_at = NOW()
          WHERE user_id = CAST(:user_id AS uuid)
            AND (employee_id IS NULL OR employee_id = '')"
    );
    foreach ($validated['members'] as $item) {
        $user = $item['user'] ?? [];
        if (!empty($user['backfill_employee_id']) && !empty($user['user_id'])) {
            $backfillEmployeeId->execute([
                'employee_id' => $user['backfill_employee_id'],
                'user_id' => $user['user_id'],
            ]);
        }
    }
    $assignmentCount = 0;
    $update = $pdo->prepare("UPDATE training_classes SET class_name=:class_name, curriculum_id=COALESCE(curriculum_id, CAST(:curriculum_id AS uuid)), start_date=CAST(:valid_from AS date), status=:status, updated_at=NOW() WHERE class_id=CAST(:class_id AS uuid)");
    $updateEnrollments = $pdo->prepare("UPDATE class_enrollments SET valid_to=NULL, updated_at=NOW() WHERE class_id=CAST(:class_id AS uuid) AND status='active'");
    $updateClassAssignments = $pdo->prepare("UPDATE class_lab_assignments SET assigned_at=CAST(:valid_from AS date)::timestamp, due_at=NULL, updated_at=NOW() WHERE class_id=CAST(:class_id AS uuid) AND status IN ('assigned','active')");
    $updateIndividualAssignments = $pdo->prepare("UPDATE lab_assignments SET assigned_at=CAST(:valid_from AS date)::timestamp, due_at=NULL, updated_at=NOW() WHERE class_id_snapshot=CAST(:class_id AS uuid) AND status IN ('assigned','in_progress')");
    foreach ($validated['classes'] as $class) {
        $dateParams = ['valid_from'=>$class['valid_from'], 'class_id'=>$class['class_id']];
        $update->execute(['class_name'=>$class['class_name'], 'curriculum_id'=>$class['curriculum_id'], 'status'=>training_class_status_for_dates($class['valid_from'])] + $dateParams);
        $updateEnrollments->execute(['class_id'=>$class['class_id']]);
        $updateClassAssignments->execute($dateParams);
        $updateIndividualAssignments->execute($dateParams);
        $classMembers = array_values(array_map(static fn(array $item): array => $item['user'], array_filter($validated['members'], static fn(array $item): bool => $item['class_code'] === $class['class_code'])));
        $classDevices = array_values(array_map(static fn(array $item): array => $item['device'], array_filter($validated['devices'], static fn(array $item): bool => $item['class_code'] === $class['class_code'])));
        training_class_add_members($pdo, $class['class_id'], $classMembers, $class['valid_from'], 'import');
        $createdForClass = 0;
        training_class_add_devices($pdo, $class['class_id'], $class['curriculum_id'], $classDevices, $class['valid_from'], 'import', $createdForClass);
        $assignmentCount += $createdForClass;
    }
    $result = ['batch_id'=>$batchId, 'duplicate'=>false, 'class_count'=>count($validated['classes']), 'member_count'=>count($validated['members']), 'device_count'=>count($validated['devices']), 'assignment_count'=>$assignmentCount, 'error_count'=>0];
    $log = $pdo->prepare("INSERT INTO assignment_import_log (batch_id, imported_by, file_name, class_count, member_count, device_count, assignment_count, error_count, error_details) VALUES (:batch_id, CAST(:imported_by AS uuid), :file_name, :class_count, :member_count, :device_count, :assignment_count, 0, '[]'::jsonb)");
    $log->execute(['batch_id'=>$batchId, 'imported_by'=>training_class_actor_user_id($pdo, $actor), 'file_name'=>$fileName, 'class_count'=>$result['class_count'], 'member_count'=>$result['member_count'], 'device_count'=>$result['device_count'], 'assignment_count'=>$result['assignment_count']]);
    return $result;
}

function training_class_personal_dashboard_payload(PDO $pdo, array $user): array
{
    $userId = (string)($user['user_id'] ?? '');
    if ($userId === '') {
        fail(401, 'auth/unauthenticated', 'Sign in to access personal dashboard.');
    }

    $flags = function_exists('rbac_schema_flags') ? rbac_schema_flags($pdo) : [];
    $hasClassScope = !empty($flags['has_class_scope_columns']);
    $classDeletedJoinC = $hasClassScope ? "\n           AND c.deleted_at IS NULL" : '';
    $classDeletedJoinT = $hasClassScope ? "\n           AND training.deleted_at IS NULL" : '';

    // 1. User profile and region (supports all 6 roles, not just KTV)
    $userQuery = $pdo->prepare(
        'SELECT u.user_id, u.employee_id, u.display_name, u.email, u.role, u.job_title,
                unit.unit_id, unit.unit_code, unit.unit_name,
                region.region_id, region.region_code, region.region_name,
                unit.unit_name AS branch_name
           FROM users u
           LEFT JOIN org_units unit ON unit.unit_id = u.unit_id AND unit.is_active = TRUE
           LEFT JOIN regions region ON region.region_id = unit.region_id AND region.is_active = TRUE
          WHERE u.user_id = CAST(:user_id AS uuid)'
    );
    $userQuery->execute(['user_id' => $userId]);
    $userInfo = $userQuery->fetch(PDO::FETCH_ASSOC) ?: $user;

    // 2. Active class enrollments
    $enrollmentsQuery = $pdo->prepare(
        <<<SQL
        SELECT e.enrollment_id, e.status AS enrollment_status, e.valid_from, e.valid_to,
               c.class_id, c.class_code, c.class_name, c.start_date, c.status AS class_status
          FROM class_enrollments e
          JOIN training_classes c ON c.class_id = e.class_id
         WHERE e.user_id = CAST(:user_id AS uuid)
           AND e.status = 'active'
           AND e.valid_from <= CURRENT_DATE
           AND (e.valid_to IS NULL OR e.valid_to >= CURRENT_DATE)
           AND c.status IN ('planned', 'active')
           AND c.start_date <= CURRENT_DATE{$classDeletedJoinC}
         ORDER BY c.start_date DESC
        SQL
    );
    $enrollmentsQuery->execute(['user_id' => $userId]);
    $enrolledClasses = $enrollmentsQuery->fetchAll(PDO::FETCH_ASSOC);

    // 3. Assigned labs from v_lab_assignment_progress
    $assignmentsQuery = $pdo->prepare(
        <<<SQL
        SELECT progress.assignment_id,
               progress.class_code,
               progress.class_name,
               progress.device_id,
               progress.device_name,
               progress.lab_id,
               progress.lab_name,
               progress.assignment_status AS status,
               progress.assigned_at,
               progress.due_at,
               progress.completed_at,
               progress.passed_at,
               official.official_attempt_count,
               official.has_completion_pass,
               official.historical_pass_count,
               official.first_pass_attempt_no,
               official.passed_at AS official_passed_at,
               CASE WHEN official.first_pass_attempt_no IS NOT NULL
                    THEN official.first_pass_attempt_no = 1 ELSE NULL END AS first_try_success,
               device.model,
               device.sort_order AS device_sort_order,
               lab.sort_order AS lab_sort_order
          FROM v_lab_assignment_progress progress
          JOIN lab_assignments assignment ON assignment.assignment_id = progress.assignment_id
          JOIN class_enrollments enrollment ON enrollment.enrollment_id = assignment.enrollment_id
          JOIN training_classes training ON training.class_id = progress.class_id
          JOIN device_catalog device ON device.device_id = progress.device_id
          JOIN lab_catalog lab ON lab.lab_id = progress.lab_id
          LEFT JOIN LATERAL (
              SELECT COUNT(*) AS official_attempt_count,
                     BOOL_OR(s.is_passed IS TRUE) AS has_completion_pass,
                     COUNT(*) FILTER (
                         WHERE s.is_passed IS TRUE
                           AND s.attempt_sequence_complete IS FALSE
                           AND s.seed_batch LIKE 'firebase-v1-%'
                     ) AS historical_pass_count,
                     MIN(s.practice_attempt_no) FILTER (
                         WHERE s.is_passed IS TRUE
                           AND s.attempt_sequence_complete IS TRUE
                     ) AS first_pass_attempt_no,
                     MIN(COALESCE(s.finished_at, s.started_at, s.created_at)) FILTER (WHERE s.is_passed IS TRUE) AS passed_at
                FROM timer_sessions s
               WHERE s.lab_id = progress.lab_id
                 AND (
                     s.user_id = progress.user_id
                     OR (s.user_id IS NULL AND NULLIF(:email, '') IS NOT NULL AND LOWER(s.email) = LOWER(:email))
                     OR (s.user_id IS NULL AND NULLIF(s.email, '') IS NULL AND NULLIF(:employee_id, '') IS NOT NULL AND s.technician_id = :employee_id)
                 )
                 AND s.mode IN ('Thực hành', 'practice')
                 AND (
                     (s.is_passed IS NOT NULL AND s.attempt_sequence_complete IS TRUE)
                     OR (
                         s.is_passed IS TRUE
                         AND s.attempt_sequence_complete IS FALSE
                         AND s.seed_batch LIKE 'firebase-v1-%'
                     )
                 )
                 AND s.status IN ('completed', 'failed')
                 AND NOT COALESCE(s.is_mock, FALSE)
                 AND COALESCE(s.started_at, s.finished_at, s.created_at) >= progress.assigned_at
          ) official ON TRUE
         WHERE progress.user_id = CAST(:user_id AS uuid)
           AND progress.assignment_status <> 'waived'
           AND lab.is_active = TRUE
           AND device.is_active = TRUE
           AND enrollment.status = 'active'
           AND enrollment.valid_from <= CURRENT_DATE
           AND (enrollment.valid_to IS NULL OR enrollment.valid_to >= CURRENT_DATE)
           AND training.status IN ('planned', 'active')
           AND training.start_date <= CURRENT_DATE{$classDeletedJoinT}
         ORDER BY device.sort_order, progress.device_name, lab.sort_order, progress.lab_name
        SQL
    );
    $assignmentsQuery->execute([
        'user_id' => $userId,
        'email' => $userInfo['email'] ?? ($user['email'] ?? ''),
        'employee_id' => $userInfo['employee_id'] ?? ($user['employee_id'] ?? ''),
    ]);
    $rawAssignments = $assignmentsQuery->fetchAll(PDO::FETCH_ASSOC);

    // 4. Group by device
    $deviceProgressMap = [];
    $totalAssignedLabs = count($rawAssignments);
    $passedLabsCount = 0;
    $inProgressLabsCount = 0;
    $firstTryPassCount = 0;
    $firstTryEligibleCount = 0;
    $assignments = [];

    foreach ($rawAssignments as $row) {
        $devId = (string)$row['device_id'];
        if (!isset($deviceProgressMap[$devId])) {
            $deviceProgressMap[$devId] = [
                'device_id' => $devId,
                'device_name' => (string)$row['device_name'],
                'model' => $row['model'] ?? null,
                'total_labs' => 0,
                'passed_labs' => 0,
                'in_progress_labs' => 0,
                'assigned_labs' => 0,
                'progress_percent' => 0,
                'labs' => [],
            ];
        }
        $deviceProgressMap[$devId]['total_labs']++;
        $hasEligiblePass = database_boolean($row['has_completion_pass'] ?? false);
        $officialAttemptCount = (int)($row['official_attempt_count'] ?? 0);
        $status = $hasEligiblePass ? 'passed' : ($officialAttemptCount > 0 ? 'in_progress' : 'assigned');
        if ($status === 'passed') {
            $deviceProgressMap[$devId]['passed_labs']++;
            $passedLabsCount++;
            if ($row['first_pass_attempt_no'] !== null) {
                $firstTryEligibleCount++;
                if ((int)$row['first_pass_attempt_no'] === 1) {
                    $firstTryPassCount++;
                }
            }
        } elseif ($status === 'in_progress') {
            $deviceProgressMap[$devId]['in_progress_labs']++;
            $inProgressLabsCount++;
        } else {
            $deviceProgressMap[$devId]['assigned_labs']++;
        }

        $assignmentItem = [
            'assignment_id' => (string)$row['assignment_id'],
            'class_code' => (string)$row['class_code'],
            'class_name' => (string)$row['class_name'],
            'device_id' => $devId,
            'device_name' => (string)$row['device_name'],
            'lab_id' => (string)$row['lab_id'],
            'lab_name' => (string)$row['lab_name'],
            'status' => $status,
            'assigned_at' => safe_datetime($row['assigned_at']),
            'due_at' => safe_datetime($row['due_at']),
            'completed_at' => $hasEligiblePass ? safe_datetime($row['official_passed_at']) : null,
            'first_pass_attempt_no' => $row['first_pass_attempt_no'] !== null ? (int)$row['first_pass_attempt_no'] : null,
            'first_try_success' => $row['first_try_success'] !== null ? (bool)$row['first_try_success'] : null,
            'historical_pass_count' => (int)($row['historical_pass_count'] ?? 0),
        ];
        $deviceProgressMap[$devId]['labs'][] = $assignmentItem;
        $assignments[] = $assignmentItem;
    }

    foreach ($deviceProgressMap as &$dev) {
        $dev['progress_percent'] = $dev['total_labs'] > 0
            ? round(($dev['passed_labs'] / $dev['total_labs']) * 100, 1)
            : 0;
    }
    unset($dev);
    $deviceProgressList = array_values($deviceProgressMap);

    // 5. Timer sessions history. KPI and trend queries below still cover the
    // complete history; only the client-side detail table is bounded.
    $sessionHistoryLimit = env_int('PERSONAL_DASHBOARD_SESSION_LIMIT', 100, 24, 500);
    $sessionsQuery = $pdo->prepare(
        <<<'SQL'
        SELECT s.id,
               s.lab_id,
               l.lab_name,
               s.device AS device_name_snapshot,
               s.device_id,
               COALESCE(d.device_name, s.device) AS device_name,
               s.mode,
               s.session_type,
               s.status,
               s.is_passed,
               s.duration_sec,
               s.started_at,
               s.finished_at,
               s.practice_attempt_no,
               s.attempt_sequence_complete,
               s.seed_batch,
               s.last_action
          FROM timer_sessions s
          JOIN lab_catalog l ON l.lab_id = s.lab_id AND l.is_active = TRUE
          JOIN device_catalog d ON d.device_id = l.device_id AND d.is_active = TRUE
         WHERE (
               s.user_id = CAST(:user_id AS uuid)
            OR (NULLIF(:email, '') IS NOT NULL AND LOWER(s.email) = LOWER(:email))
            OR (NULLIF(:employee_id, '') IS NOT NULL AND s.technician_id = :employee_id)
         )
           AND s.status IN ('completed', 'failed')
           AND NOT COALESCE(s.is_mock, FALSE)
           AND (
               COALESCE(s.mode, 'Thực hành') IN ('Hướng dẫn', 'guide')
               OR s.session_type = 'guide'
               OR (
                   s.is_passed IS NOT NULL
                   AND s.attempt_sequence_complete IS TRUE
               )
               OR (
                   s.is_passed IS TRUE
                   AND s.attempt_sequence_complete IS FALSE
                   AND s.seed_batch LIKE 'firebase-v1-%'
               )
           )
         ORDER BY s.finished_at DESC NULLS LAST, s.id DESC
         LIMIT CAST(:session_history_limit AS INTEGER)
        SQL
    );
    $sessionsQuery->execute([
        'user_id' => $userId,
        'email' => $user['email'] ?? '',
        'employee_id' => $user['employee_id'] ?? '',
        'session_history_limit' => $sessionHistoryLimit,
    ]);
    $rawSessions = $sessionsQuery->fetchAll(PDO::FETCH_ASSOC);

    $sessions = [];
    foreach ($rawSessions as $sess) {
        $mode = (string)($sess['mode'] ?? 'Thực hành');
        $sessionType = (string)($sess['session_type'] ?? ($mode === 'Hướng dẫn' ? 'guide' : 'practice'));
        $duration = (int)($sess['duration_sec'] ?? 0);
        $isPassed = $sess['is_passed'] === null
            ? null
            : database_boolean($sess['is_passed']);
        $finishedAt = safe_datetime($sess['finished_at']);
        $startedAt = safe_datetime($sess['started_at']);
        $isPractice = !($mode === 'Hướng dẫn' || $sessionType === 'guide');
        $attemptSequenceComplete = database_boolean($sess['attempt_sequence_complete'] ?? false);
        $isHistoricalPass = $isPractice
            && $isPassed === true
            && !$attemptSequenceComplete
            && str_starts_with((string)($sess['seed_batch'] ?? ''), 'firebase-v1-');
        $labId = (string)($sess['lab_id'] ?? '');

        $sessions[] = [
            'id' => (int)$sess['id'],
            'lab_id' => $labId,
            'lab_name' => (string)($sess['lab_name'] ?? ''),
            'device_id' => (string)($sess['device_id'] ?? ''),
            'device_name' => (string)($sess['device_name'] ?? ($sess['device_name_snapshot'] ?? '')),
            'mode' => $mode,
            'session_type' => $sessionType,
            'status' => (string)($sess['status'] ?? 'completed'),
            'is_passed' => $isPassed,
            'duration_sec' => $duration,
            'started_at' => $startedAt,
            'finished_at' => $finishedAt,
            'practice_attempt_no' => $sess['practice_attempt_no'] !== null ? (int)$sess['practice_attempt_no'] : null,
            'attempt_sequence_complete' => $attemptSequenceComplete,
            'historical_pass' => $isHistoricalPass,
            'last_action' => (string)($sess['last_action'] ?? ''),
        ];
    }

    // Compute overall KPI totals and daily trend in one single timer_sessions scan
    // using GROUPING SETS instead of scanning the full user history twice.
    $sessionStatsAndTrendQuery = $pdo->prepare(
        <<<'SQL'
        SELECT GROUPING(COALESCE(s.finished_at, s.started_at)::date) AS is_grand_total,
               COALESCE(s.finished_at, s.started_at)::date AS activity_date,
               COUNT(*) AS total_sessions_count,
               COUNT(*) FILTER (WHERE COALESCE(s.mode, 'Thực hành') IN ('Hướng dẫn', 'guide') OR s.session_type = 'guide') AS guide_count,
               COUNT(*) FILTER (WHERE NOT (COALESCE(s.mode, 'Thực hành') IN ('Hướng dẫn', 'guide') OR s.session_type = 'guide')) AS practice_count,
               COUNT(*) FILTER (
                   WHERE NOT (COALESCE(s.mode, 'Thực hành') IN ('Hướng dẫn', 'guide') OR s.session_type = 'guide')
                     AND s.is_passed IS NOT NULL
                     AND s.attempt_sequence_complete IS TRUE
               ) AS graded_count,
               COUNT(*) FILTER (
                   WHERE NOT (COALESCE(s.mode, 'Thực hành') IN ('Hướng dẫn', 'guide') OR s.session_type = 'guide')
                     AND s.is_passed IS TRUE
                     AND s.attempt_sequence_complete IS TRUE
               ) AS passed_count,
               COUNT(*) FILTER (
                   WHERE NOT (COALESCE(s.mode, 'Thực hành') IN ('Hướng dẫn', 'guide') OR s.session_type = 'guide')
                     AND NOT COALESCE(s.attempt_sequence_complete, FALSE)
               ) AS legacy_incomplete_count,
               COUNT(*) FILTER (
                   WHERE NOT (COALESCE(s.mode, 'Thực hành') IN ('Hướng dẫn', 'guide') OR s.session_type = 'guide')
                     AND s.is_passed IS TRUE
                     AND s.attempt_sequence_complete IS FALSE
                     AND s.seed_batch LIKE 'firebase-v1-%'
               ) AS historical_pass_count,
               COUNT(*) FILTER (
                   WHERE NOT (COALESCE(s.mode, 'Thực hành') IN ('Hướng dẫn', 'guide') OR s.session_type = 'guide')
                     AND s.is_passed IS NOT NULL
                     AND s.attempt_sequence_complete IS TRUE
                     AND COALESCE(s.duration_sec, 0) > 0
               ) AS duration_known_count,
               COALESCE(SUM(COALESCE(s.duration_sec, 0)) FILTER (
                   WHERE NOT (COALESCE(s.mode, 'Thực hành') IN ('Hướng dẫn', 'guide') OR s.session_type = 'guide')
                     AND s.is_passed IS NOT NULL
                     AND s.attempt_sequence_complete IS TRUE
               ), 0) AS practice_duration_sec
          FROM timer_sessions s
          JOIN lab_catalog l ON l.lab_id = s.lab_id AND l.is_active = TRUE
          JOIN device_catalog d ON d.device_id = l.device_id AND d.is_active = TRUE
         WHERE (
               s.user_id = CAST(:user_id AS uuid)
            OR (NULLIF(:email, '') IS NOT NULL AND LOWER(s.email) = LOWER(:email))
            OR (NULLIF(:employee_id, '') IS NOT NULL AND s.technician_id = :employee_id)
         )
           AND s.status IN ('completed', 'failed')
           AND NOT COALESCE(s.is_mock, FALSE)
           AND (
               COALESCE(s.mode, 'Thực hành') IN ('Hướng dẫn', 'guide')
               OR s.session_type = 'guide'
               OR (
                   s.is_passed IS NOT NULL
                   AND s.attempt_sequence_complete IS TRUE
               )
               OR (
                   s.is_passed IS TRUE
                   AND s.attempt_sequence_complete IS FALSE
                   AND s.seed_batch LIKE 'firebase-v1-%'
               )
           )
         GROUP BY GROUPING SETS ((COALESCE(s.finished_at, s.started_at)::date), ())
         ORDER BY is_grand_total DESC, activity_date ASC NULLS LAST
        SQL
    );
    $sessionStatsAndTrendQuery->execute([
        'user_id' => $userId,
        'email' => $user['email'] ?? '',
        'employee_id' => $user['employee_id'] ?? '',
    ]);

    $allSessionStats = [];
    $trendList = [];
    foreach ($sessionStatsAndTrendQuery->fetchAll(PDO::FETCH_ASSOC) as $row) {
        if ((int)($row['is_grand_total'] ?? 0) === 1) {
            $allSessionStats = $row;
            continue;
        }
        if (empty($row['activity_date'])) {
            continue;
        }
        $graded = (int)$row['graded_count'];
        $passed = (int)$row['passed_count'];
        $practice = (int)$row['practice_count'];
        $guide = (int)$row['guide_count'];
        $historical = (int)$row['historical_pass_count'];
        $trendList[] = [
            'date' => (string)$row['activity_date'],
            'total_sessions' => $practice + $guide,
            'practice_count' => $practice,
            'guide_count' => $guide,
            'graded_count' => $graded,
            'passed_count' => $passed,
            'historical_pass_count' => $historical,
            'pass_rate_percent' => $graded > 0 ? round(100 * $passed / $graded, 1) : null,
            'duration_sec' => (int)$row['practice_duration_sec'],
        ];
    }

    $practiceCount = (int)($allSessionStats['practice_count'] ?? 0);
    $guideCount = (int)($allSessionStats['guide_count'] ?? 0);
    $gradedPracticeSessionsCount = (int)($allSessionStats['graded_count'] ?? 0);
    $passedPracticeSessionsCount = (int)($allSessionStats['passed_count'] ?? 0);
    $historicalPassedSessionsCount = (int)($allSessionStats['historical_pass_count'] ?? 0);
    $durationKnownPracticeSessionsCount = (int)($allSessionStats['duration_known_count'] ?? 0);
    $totalDurationSec = (int)($allSessionStats['practice_duration_sec'] ?? 0);
    $allSessionsCount = (int)($allSessionStats['total_sessions_count'] ?? 0);

    $completionRate = $totalAssignedLabs > 0 ? round(($passedLabsCount / $totalAssignedLabs) * 100, 1) : null;
    $firstTryRate = $firstTryEligibleCount > 0 ? round(($firstTryPassCount / $firstTryEligibleCount) * 100, 1) : null;
    $practicePassRate = $gradedPracticeSessionsCount > 0
        ? round(100 * $passedPracticeSessionsCount / $gradedPracticeSessionsCount, 1)
        : null;

    return [
        'user' => [
            'user_id' => (string)($userInfo['user_id'] ?? $userId),
            'employee_id' => (string)($userInfo['employee_id'] ?? ($user['employee_id'] ?? '')),
            'display_name' => (string)($userInfo['display_name'] ?? ($user['display_name'] ?? 'Kỹ thuật viên')),
            'email' => (string)($userInfo['email'] ?? ($user['email'] ?? '')),
            'role' => (string)($userInfo['role'] ?? ($user['role'] ?? 'KTV')),
            'role_name' => (string)($userInfo['role_name'] ?? 'Kỹ thuật viên'),
            'job_title' => $userInfo['job_title'] ?? null,
            'unit_name' => $userInfo['unit_name'] ?? null,
            'region_name' => $userInfo['region_name'] ?? null,
        ],
        'classes' => $enrolledClasses,
        'stats' => [
            'total_assigned_labs'        => $totalAssignedLabs,
            'passed_labs'                => $passedLabsCount,
            'in_progress_labs'           => $inProgressLabsCount,
            'unstarted_labs'             => max(0, $totalAssignedLabs - $passedLabsCount - $inProgressLabsCount),
            'completion_rate_percent'    => $completionRate,
            'first_try_pass_rate_percent'=> $firstTryRate,
            'first_try_eligible_labs'    => $firstTryEligibleCount,
            'first_try_passed_labs'      => $firstTryPassCount,
            'total_sessions_count'       => $allSessionsCount,
            'practice_sessions_count'    => $practiceCount,
            'submitted_practice_sessions_count' => $practiceCount,
            'guide_sessions_count'       => $guideCount,
            'graded_practice_sessions_count' => $gradedPracticeSessionsCount,
            'rate_eligible_practice_sessions_count' => $gradedPracticeSessionsCount,
            'passed_practice_sessions_count' => $passedPracticeSessionsCount,
            'passed_eligible_practice_sessions_count' => $passedPracticeSessionsCount,
            'historical_passed_sessions_count' => $historicalPassedSessionsCount,
            'recorded_practice_sessions_count' => $gradedPracticeSessionsCount + $historicalPassedSessionsCount,
            'legacy_incomplete_practice_sessions_count' => $historicalPassedSessionsCount,
            'practice_pass_rate_percent' => $practicePassRate,
            'total_practice_duration_sec'=> $totalDurationSec,
            'practice_duration_known_count' => $durationKnownPracticeSessionsCount,
            'practice_duration_coverage_percent' => $gradedPracticeSessionsCount > 0
                ? round(100 * $durationKnownPracticeSessionsCount / $gradedPracticeSessionsCount, 1)
                : null,
        ],
        'device_progress' => $deviceProgressList,
        'assignments' => $assignments,
        'sessions' => $sessions,
        'session_history_returned_count' => count($sessions),
        'session_history_truncated' => count($sessions) < $allSessionsCount,
        'trend' => $trendList,
    ];
}

