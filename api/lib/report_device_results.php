<?php
declare(strict_types=1);

/**
 * Server-side report builder for "Kết quả làm bài theo thiết bị" (device_results).
 * Strictly read-only and enforces server-side RBAC scoping via rbac_users_predicate().
 */

const REPORT_DEVICE_RESULTS_MAX_DAYS = 366;
const REPORT_DEVICE_RESULTS_PRACTICE_MODE = 'Thực hành';

function report_device_results_parse_date(string $raw, string $fieldName, DateTimeZone $timezone): DateTimeImmutable
{
    $value = trim($raw);
    if ($value === '') {
        throw new InvalidArgumentException("Vui lòng chọn {$fieldName}.");
    }
    $parsed = DateTimeImmutable::createFromFormat('!Y-m-d', $value, $timezone);
    $errors = DateTimeImmutable::getLastErrors();
    $valid = $parsed !== false
        && ($errors === false || ($errors['warning_count'] === 0 && $errors['error_count'] === 0))
        && $parsed->format('Y-m-d') === $value;
    if (!$valid) {
        throw new InvalidArgumentException("Định dạng {$fieldName} không hợp lệ (cần YYYY-MM-DD).");
    }
    return $parsed;
}

function report_device_results_validate_range(string $fromRaw, string $toRaw, DateTimeZone $timezone): array
{
    $fromDt = report_device_results_parse_date($fromRaw, 'ngày bắt đầu', $timezone);
    $toDt = report_device_results_parse_date($toRaw, 'ngày kết thúc', $timezone);
    if ($fromDt > $toDt) {
        throw new InvalidArgumentException('Ngày bắt đầu không được lớn hơn ngày kết thúc.');
    }
    $days = (int)$fromDt->diff($toDt)->days + 1;
    if ($days > REPORT_DEVICE_RESULTS_MAX_DAYS) {
        throw new InvalidArgumentException(
            'Khoảng thời gian xuất tối đa là ' . REPORT_DEVICE_RESULTS_MAX_DAYS . ' ngày.'
        );
    }
    return [
        'from' => $fromDt->format('Y-m-d'),
        'to' => $toDt->format('Y-m-d'),
        'from_ts' => $fromDt->format('c'),
        'to_ts' => $toDt->modify('+1 day')->format('c'),
        'days' => $days,
        'period_label' => $fromDt->format('d/m/Y') . ' – ' . $toDt->format('d/m/Y'),
    ];
}

function report_device_results_active_devices(PDO $pdo): array
{
    $stmt = $pdo->query(
        <<<'SQL'
        SELECT d.device_id,
               d.device_name,
               COALESCE(d.model, '') AS model,
               COUNT(l.lab_id) AS active_lab_count
          FROM device_catalog d
          JOIN lab_catalog l
            ON l.device_id = d.device_id
           AND l.is_active = TRUE
         WHERE d.is_active = TRUE
         GROUP BY d.device_id, d.device_name, d.model, d.sort_order
        HAVING COUNT(l.lab_id) > 0
         ORDER BY d.sort_order ASC, d.device_name ASC
        SQL
    );
    $rows = $stmt ? $stmt->fetchAll(PDO::FETCH_ASSOC) : [];
    return array_map(static fn (array $row): array => [
        'device_id' => (string)$row['device_id'],
        'device_name' => (string)$row['device_name'],
        'model' => (string)($row['model'] ?? ''),
        'active_lab_count' => (int)($row['active_lab_count'] ?? 0),
    ], $rows);
}

function report_device_results_options(PDO $pdo, array $scope): array
{
    $dataScope = strtoupper((string)($scope['data_scope'] ?? 'SELF'));
    $flags = function_exists('rbac_schema_flags') ? rbac_schema_flags($pdo) : [];
    $hasBusinessDomain = !empty($flags['has_region_business_domain']);

    $devices = report_device_results_active_devices($pdo);
    $canFilterRegion = in_array($dataScope, ['ALL', 'TINPNC'], true);
    $regionFilters = [];

    if ($canFilterRegion) {
        $regionFilters[] = [
            'value' => '',
            'label' => 'Tất cả trong phạm vi',
        ];
        if ($dataScope === 'ALL') {
            $regionFilters[] = [
                'value' => 'SOC_ALL',
                'label' => 'Toàn khối SOC (SOC + TSOC + PSOC)',
            ];
        }
        $regionFilters[] = [
            'value' => 'TINPNC_ALL',
            'label' => 'Toàn khối TINPNC',
        ];

        $socWhere = '';
        if ($dataScope === 'TINPNC' && function_exists('rbac_is_soc_region_expr')) {
            $socWhere = ' AND NOT (' . rbac_is_soc_region_expr('r', $hasBusinessDomain) . ')';
        }
        $stmt = $pdo->query(
            <<<SQL
            SELECT r.region_code, r.region_name
              FROM regions r
             WHERE r.is_active = TRUE{$socWhere}
             ORDER BY r.region_code ASC
            SQL
        );
        $regions = $stmt ? $stmt->fetchAll(PDO::FETCH_ASSOC) : [];
        foreach ($regions as $region) {
            $code = strtoupper(trim((string)($region['region_code'] ?? '')));
            $name = trim((string)($region['region_name'] ?? $code));
            if ($code === '') {
                continue;
            }
            $regionFilters[] = [
                'value' => 'REGION:' . $code,
                'label' => strcasecmp($code, $name) === 0 ? $code : "{$code} — {$name}",
            ];
        }
    }

    return [
        'devices' => $devices,
        'can_filter_region' => $canFilterRegion,
        'region_filters' => $regionFilters,
        'scope_label' => (string)($scope['label'] ?? 'Phạm vi hiện tại'),
    ];
}

function report_device_results_resolve_region_filter(
    PDO $pdo,
    array $scope,
    string $rawFilter,
    array &$params,
    bool $hasBusinessDomain
): array {
    $dataScope = strtoupper((string)($scope['data_scope'] ?? 'SELF'));
    $filter = trim($rawFilter);
    if ($filter === '' || strtoupper($filter) === 'ALL') {
        return [
            'sql' => '',
            'label' => (string)($scope['label'] ?? 'Toàn quốc'),
            'key' => '',
        ];
    }

    if (!in_array($dataScope, ['ALL', 'TINPNC'], true)) {
        throw new InvalidArgumentException(
            'Tài khoản chỉ được xuất dữ liệu trong phạm vi chi nhánh/đơn vị được gán.'
        );
    }

    $upper = strtoupper($filter);
    $socExpr = function_exists('rbac_is_soc_region_expr')
        ? rbac_is_soc_region_expr('r', $hasBusinessDomain)
        : "UPPER(COALESCE(r.region_code, '')) IN ('SOC', 'TSOC', 'PSOC')";

    if ($upper === 'SOC_ALL') {
        if ($dataScope !== 'ALL') {
            throw new InvalidArgumentException('Bạn không có quyền lọc dữ liệu khối SOC.');
        }
        return [
            'sql' => "({$socExpr})",
            'label' => 'Toàn khối SOC (SOC + TSOC + PSOC)',
            'key' => 'SOC_ALL',
        ];
    }

    if ($upper === 'TINPNC_ALL') {
        return [
            'sql' => "(r.region_id IS NULL OR NOT ({$socExpr}))",
            'label' => 'Toàn khối TINPNC',
            'key' => 'TINPNC_ALL',
        ];
    }

    if (str_starts_with($upper, 'REGION:')) {
        $code = strtoupper(trim(substr($filter, 7)));
        if (!preg_match('/^[A-Z0-9_-]{2,32}$/', $code)) {
            throw new InvalidArgumentException('Mã khu vực không hợp lệ.');
        }
        if ($dataScope === 'TINPNC' && defined('RBAC_SOC_REGION_CODES') && in_array($code, RBAC_SOC_REGION_CODES, true)) {
            throw new InvalidArgumentException('Bạn không có quyền lọc khu vực thuộc khối SOC.');
        }
        $checkStmt = $pdo->prepare(
            'SELECT region_code FROM regions WHERE is_active = TRUE AND UPPER(region_code) = :code LIMIT 1'
        );
        $checkStmt->execute([':code' => $code]);
        if (!$checkStmt->fetchColumn()) {
            throw new InvalidArgumentException("Không tìm thấy khu vực đang hoạt động: {$code}.");
        }
        $params[':rf_region_code'] = $code;
        return [
            'sql' => 'UPPER(r.region_code) = :rf_region_code',
            'label' => "Khu vực {$code}",
            'key' => 'REGION:' . $code,
        ];
    }

    throw new InvalidArgumentException('Bộ lọc khối / khu vực không hợp lệ.');
}

function report_device_results_parse_timestamp(mixed $raw, DateTimeZone $timezone): ?DateTimeImmutable
{
    if ($raw instanceof DateTimeInterface) {
        return DateTimeImmutable::createFromInterface($raw)->setTimezone($timezone);
    }
    $text = trim((string)($raw ?? ''));
    if ($text === '') {
        return null;
    }
    try {
        return (new DateTimeImmutable($text, $timezone))->setTimezone($timezone);
    } catch (Throwable) {
        return null;
    }
}

function report_device_results_safe_slug(string $value): string
{
    $replacements = [
        'đ' => 'd', 'Đ' => 'D',
        'à' => 'a', 'á' => 'a', 'ạ' => 'a', 'ả' => 'a', 'ã' => 'a',
        'â' => 'a', 'ầ' => 'a', 'ấ' => 'a', 'ậ' => 'a', 'ẩ' => 'a', 'ẫ' => 'a',
        'ă' => 'a', 'ằ' => 'a', 'ắ' => 'a', 'ặ' => 'a', 'ẳ' => 'a', 'ẵ' => 'a',
        'è' => 'e', 'é' => 'e', 'ẹ' => 'e', 'ẻ' => 'e', 'ẽ' => 'e',
        'ê' => 'e', 'ề' => 'e', 'ế' => 'e', 'ệ' => 'e', 'ể' => 'e', 'ễ' => 'e',
        'ì' => 'i', 'í' => 'i', 'ị' => 'i', 'ỉ' => 'i', 'ĩ' => 'i',
        'ò' => 'o', 'ó' => 'o', 'ọ' => 'o', 'ỏ' => 'o', 'õ' => 'o',
        'ô' => 'o', 'ồ' => 'o', 'ố' => 'o', 'ộ' => 'o', 'ổ' => 'o', 'ỗ' => 'o',
        'ơ' => 'o', 'ờ' => 'o', 'ớ' => 'o', 'ợ' => 'o', 'ở' => 'o', 'ỡ' => 'o',
        'ù' => 'u', 'ú' => 'u', 'ụ' => 'u', 'ủ' => 'u', 'ũ' => 'u',
        'ư' => 'u', 'ừ' => 'u', 'ứ' => 'u', 'ự' => 'u', 'ử' => 'u', 'ữ' => 'u',
        'ỳ' => 'y', 'ý' => 'y', 'ỵ' => 'y', 'ỷ' => 'y', 'ỹ' => 'y',
    ];
    $ascii = strtr($value, $replacements);
    $slug = preg_replace('/[^A-Za-z0-9]+/', '_', $ascii) ?? '';
    $slug = trim(preg_replace('/_+/', '_', $slug) ?? '', '_');
    return $slug !== '' ? substr($slug, 0, 48) : 'Thiet_bi';
}

function report_device_results_assemble_rows(
    array $userLabRows,
    array $activeLabs,
    string $deviceName,
    DateTimeZone $timezone
): array {
    $totalLabs = count($activeLabs);
    if ($totalLabs === 0) {
        return [];
    }

    $users = [];
    foreach ($userLabRows as $row) {
        $uid = (string)($row['user_id'] ?? '');
        $labId = (string)($row['lab_id'] ?? '');
        if ($uid === '' || $labId === '') {
            continue;
        }
        if (!isset($users[$uid])) {
            $regionCode = trim((string)($row['region_code'] ?? ''));
            $unitCode = trim((string)($row['unit_code'] ?? ''));
            if ($regionCode !== '' && $unitCode !== '') {
                $location = "{$regionCode} / {$unitCode}";
            } elseif ($regionCode !== '') {
                $location = $regionCode;
            } elseif ($unitCode !== '') {
                $location = $unitCode;
            } else {
                $location = 'FTC';
            }
            $email = trim((string)($row['email'] ?? ''));
            $displayName = trim((string)($row['display_name'] ?? ''));
            if ($displayName === '') {
                $displayName = $email !== '' ? $email : 'KTV';
            }
            $users[$uid] = [
                'display_name' => $displayName,
                'email' => $email,
                'location' => $location,
                'labs' => [],
            ];
        }

        $hasPassRaw = $row['has_pass'] ?? false;
        $hasPass = is_bool($hasPassRaw)
            ? $hasPassRaw
            : in_array(strtolower(trim((string)$hasPassRaw)), ['t', 'true', '1'], true);

        $users[$uid]['labs'][$labId] = [
            'attempt_count' => (int)($row['attempt_count'] ?? 0),
            'has_pass' => $hasPass,
            'first_pass_duration' => max(0, (int)($row['first_pass_duration'] ?? 0)),
            'first_pass_at' => report_device_results_parse_timestamp($row['first_pass_at'] ?? null, $timezone),
            'last_attempt_at' => report_device_results_parse_timestamp($row['last_attempt_at'] ?? null, $timezone),
        ];
    }

    $assembled = [];
    foreach ($users as $user) {
        $totalAttempts = 0;
        $passedCount = 0;
        $sumFirstPassSec = 0;
        $maxFirstPassAt = null;
        $maxLastAttemptAt = null;
        $labCells = [];

        foreach ($activeLabs as $lab) {
            $lid = (string)$lab['lab_id'];
            $entry = $user['labs'][$lid] ?? null;
            if ($entry === null || $entry['attempt_count'] <= 0) {
                $labCells[] = '—';
                continue;
            }
            $totalAttempts += $entry['attempt_count'];
            if ($entry['last_attempt_at'] !== null && ($maxLastAttemptAt === null || $entry['last_attempt_at'] > $maxLastAttemptAt)) {
                $maxLastAttemptAt = $entry['last_attempt_at'];
            }
            if ($entry['has_pass']) {
                $passedCount++;
                $sumFirstPassSec += $entry['first_pass_duration'];
                $labCells[] = $entry['first_pass_duration'] . 's';
                if ($entry['first_pass_at'] !== null && ($maxFirstPassAt === null || $entry['first_pass_at'] > $maxFirstPassAt)) {
                    $maxFirstPassAt = $entry['first_pass_at'];
                }
            } else {
                $labCells[] = 'Chưa đạt (' . $entry['attempt_count'] . ' lượt)';
            }
        }

        if ($totalAttempts <= 0) {
            continue;
        }

        $completedAll = ($passedCount === $totalLabs);
        $displayTimeDt = $completedAll ? ($maxFirstPassAt ?? $maxLastAttemptAt) : $maxLastAttemptAt;
        $displayTimeStr = $displayTimeDt !== null ? $displayTimeDt->format('Y-m-d H:i:s') : '';
        $sortTimestamp = $displayTimeDt !== null ? (float)$displayTimeDt->format('U.u') : 0.0;
        $totalTimeLabel = $completedAll
            ? ($sumFirstPassSec . 's')
            : "Chưa đủ {$totalLabs} bài ({$passedCount}/{$totalLabs})";
        $score = (int)(round(($passedCount / $totalLabs) * 10) * 10);

        $assembled[] = [
            'completed_all' => $completedAll ? 1 : 0,
            'sort_ts' => $sortTimestamp,
            'display_name' => $user['display_name'],
            'email' => $user['email'],
            'total_attempts' => $totalAttempts,
            'cells' => [
                $user['display_name'],
                $user['email'],
                $user['location'],
                $totalAttempts,
                $deviceName,
                ...$labCells,
                $displayTimeStr,
                $totalTimeLabel,
                $score,
            ],
        ];
    }

    usort($assembled, static function (array $left, array $right): int {
        if ($left['completed_all'] !== $right['completed_all']) {
            return $right['completed_all'] <=> $left['completed_all'];
        }
        if ($left['sort_ts'] !== $right['sort_ts']) {
            return $right['sort_ts'] <=> $left['sort_ts'];
        }
        $nameCmp = strnatcasecmp($left['display_name'], $right['display_name']);
        if ($nameCmp !== 0) {
            return $nameCmp;
        }
        return strcasecmp($left['email'], $right['email']);
    });

    return $assembled;
}

function report_device_results_fetch(
    PDO $pdo,
    array $scope,
    string $deviceId,
    string $fromRaw,
    string $toRaw,
    string $regionFilter,
    DateTimeZone $timezone,
    bool $summaryOnly = false
): array {
    $deviceId = trim($deviceId);
    if ($deviceId === '') {
        throw new InvalidArgumentException('Vui lòng chọn thiết bị.');
    }

    $range = report_device_results_validate_range($fromRaw, $toRaw, $timezone);

    $devStmt = $pdo->prepare(
        'SELECT device_id, device_name, COALESCE(model, \'\') AS model
           FROM device_catalog
          WHERE device_id = :device_id
            AND is_active = TRUE
          LIMIT 1'
    );
    $devStmt->execute([':device_id' => $deviceId]);
    $device = $devStmt->fetch(PDO::FETCH_ASSOC);
    if (!$device) {
        throw new InvalidArgumentException('Không tìm thấy thiết bị đang hoạt động.');
    }
    $deviceName = (string)$device['device_name'];

    $labStmt = $pdo->prepare(
        'SELECT lab_id, lab_name, sort_order
           FROM lab_catalog
          WHERE device_id = :device_id
            AND is_active = TRUE
          ORDER BY sort_order ASC, lab_id ASC'
    );
    $labStmt->execute([':device_id' => $deviceId]);
    $activeLabs = $labStmt->fetchAll(PDO::FETCH_ASSOC);
    if (!$activeLabs) {
        throw new InvalidArgumentException('Thiết bị này chưa có bài lab đang hoạt động.');
    }

    $flags = function_exists('rbac_schema_flags') ? rbac_schema_flags($pdo) : [];
    $hasBusinessDomain = !empty($flags['has_region_business_domain']);

    $params = [];
    $scopeSql = function_exists('rbac_users_predicate')
        ? rbac_users_predicate($scope, $params, 'u', 'r', 'dr_dev', $hasBusinessDomain)
        : '1 = 1';
    $regionMeta = report_device_results_resolve_region_filter($pdo, $scope, $regionFilter, $params, $hasBusinessDomain);
    $regionExtraSql = $regionMeta['sql'] !== '' ? ("\n       AND " . $regionMeta['sql']) : '';

    $labPlaceholders1 = [];
    $labPlaceholders2 = [];
    foreach ($activeLabs as $idx => $lab) {
        $k1 = ':lab_a_' . $idx;
        $k2 = ':lab_b_' . $idx;
        $labPlaceholders1[] = $k1;
        $labPlaceholders2[] = $k2;
        $params[$k1] = (string)$lab['lab_id'];
        $params[$k2] = (string)$lab['lab_id'];
    }
    $labIn1 = implode(', ', $labPlaceholders1);
    $labIn2 = implode(', ', $labPlaceholders2);

    $params[':dev_a'] = $deviceId;
    $params[':dev_b'] = $deviceId;
    $params[':mode_a'] = REPORT_DEVICE_RESULTS_PRACTICE_MODE;
    $params[':mode_b'] = REPORT_DEVICE_RESULTS_PRACTICE_MODE;
    $params[':from_ts_a'] = $range['from_ts'];
    $params[':from_ts_b'] = $range['from_ts'];
    $params[':to_ts_a'] = $range['to_ts'];
    $params[':to_ts_b'] = $range['to_ts'];

    $commonCte = <<<SQL
    WITH scoped_ktvs AS (
        SELECT u.user_id,
               COALESCE(NULLIF(BTRIM(u.display_name), ''), u.email) AS display_name,
               COALESCE(u.email, '') AS email,
               COALESCE(r.region_code, '') AS region_code,
               COALESCE(ou.unit_code, '') AS unit_code
          FROM users u
          LEFT JOIN org_units ou ON ou.unit_id = u.unit_id AND ou.is_active = TRUE
          LEFT JOIN regions r ON r.region_id = ou.region_id AND r.is_active = TRUE
         WHERE u.role = 'KTV'
           AND ({$scopeSql}){$regionExtraSql}
    ),
    matched_sessions AS (
        SELECT u.user_id,
               ts.lab_id,
               ts.id,
               ts.is_passed,
               ts.duration_sec,
               COALESCE(ts.started_at, ts.finished_at, ts.created_at) AS occurred_at,
               COALESCE(ts.finished_at, ts.started_at, ts.created_at) AS event_end_at
          FROM timer_sessions ts
          JOIN scoped_ktvs u ON u.user_id = ts.user_id
         WHERE ts.user_id IS NOT NULL
           AND ts.device_id = :dev_a
           AND ts.mode = :mode_a
           AND NOT COALESCE(ts.is_mock, FALSE)
           AND ts.lab_id IN ({$labIn1})
           AND COALESCE(ts.started_at, ts.finished_at, ts.created_at) >= CAST(:from_ts_a AS timestamptz)
           AND COALESCE(ts.started_at, ts.finished_at, ts.created_at) < CAST(:to_ts_a AS timestamptz)
        UNION ALL
        SELECT u.user_id,
               ts.lab_id,
               ts.id,
               ts.is_passed,
               ts.duration_sec,
               COALESCE(ts.started_at, ts.finished_at, ts.created_at) AS occurred_at,
               COALESCE(ts.finished_at, ts.started_at, ts.created_at) AS event_end_at
          FROM timer_sessions ts
          JOIN scoped_ktvs u ON LOWER(u.email) = LOWER(BTRIM(ts.email))
         WHERE ts.user_id IS NULL
           AND NULLIF(BTRIM(ts.email), '') IS NOT NULL
           AND ts.device_id = :dev_b
           AND ts.mode = :mode_b
           AND NOT COALESCE(ts.is_mock, FALSE)
           AND ts.lab_id IN ({$labIn2})
           AND COALESCE(ts.started_at, ts.finished_at, ts.created_at) >= CAST(:from_ts_b AS timestamptz)
           AND COALESCE(ts.started_at, ts.finished_at, ts.created_at) < CAST(:to_ts_b AS timestamptz)
    ),
    per_user_lab AS (
        SELECT user_id,
               lab_id,
               COUNT(*) AS attempt_count,
               BOOL_OR(is_passed IS TRUE) AS has_pass,
               (ARRAY_AGG(COALESCE(duration_sec, 0) ORDER BY occurred_at ASC, id ASC) FILTER (WHERE is_passed IS TRUE))[1] AS first_pass_duration,
               (ARRAY_AGG(event_end_at ORDER BY occurred_at ASC, id ASC) FILTER (WHERE is_passed IS TRUE))[1] AS first_pass_at,
               MAX(event_end_at) AS last_attempt_at
          FROM matched_sessions
         GROUP BY user_id, lab_id
    )
    SQL;

    $labCount = count($activeLabs);
    $suggestedFilename = sprintf(
        'FTC_Ket_qua_%s_%s_den_%s.xlsx',
        report_device_results_safe_slug($deviceName),
        $range['from'],
        $range['to']
    );

    if ($summaryOnly) {
        $params[':required_labs'] = $labCount;
        $summarySql = $commonCte . <<<'SQL'
        , per_user AS (
            SELECT user_id,
                   SUM(attempt_count) AS total_attempts,
                   COUNT(*) FILTER (WHERE has_pass IS TRUE) AS passed_labs
              FROM per_user_lab
             GROUP BY user_id
        )
        SELECT COUNT(*) AS ktv_count,
               COUNT(*) FILTER (WHERE passed_labs >= :required_labs) AS completed_ktv_count,
               COALESCE(SUM(total_attempts), 0) AS total_attempts
          FROM per_user
        SQL;
        $stmt = $pdo->prepare($summarySql);
        $stmt->execute($params);
        $summary = $stmt->fetch(PDO::FETCH_ASSOC) ?: [];
        return [
            'device_id' => $deviceId,
            'device_name' => $deviceName,
            'from' => $range['from'],
            'to' => $range['to'],
            'period_label' => $range['period_label'],
            'scope_label' => $regionMeta['label'],
            'region_filter' => $regionMeta['key'],
            'lab_count' => $labCount,
            'ktv_count' => (int)($summary['ktv_count'] ?? 0),
            'completed_ktv_count' => (int)($summary['completed_ktv_count'] ?? 0),
            'total_attempts' => (int)($summary['total_attempts'] ?? 0),
            'filename' => $suggestedFilename,
        ];
    }

    $detailSql = $commonCte . <<<'SQL'
    SELECT u.user_id,
           u.display_name,
           u.email,
           u.region_code,
           u.unit_code,
           p.lab_id,
           p.attempt_count,
           p.has_pass,
           p.first_pass_duration,
           p.first_pass_at,
           p.last_attempt_at
      FROM per_user_lab p
      JOIN scoped_ktvs u ON u.user_id = p.user_id
    SQL;
    $stmt = $pdo->prepare($detailSql);
    $stmt->execute($params);
    $userLabRows = $stmt->fetchAll(PDO::FETCH_ASSOC);

    $assembled = report_device_results_assemble_rows($userLabRows, $activeLabs, $deviceName, $timezone);
    $ktvCount = count($assembled);
    $completedCount = 0;
    $totalAttempts = 0;
    foreach ($assembled as $item) {
        $completedCount += $item['completed_all'];
        $totalAttempts += $item['total_attempts'];
    }

    return [
        'device_id' => $deviceId,
        'device_name' => $deviceName,
        'from' => $range['from'],
        'to' => $range['to'],
        'period_label' => $range['period_label'],
        'scope_label' => $regionMeta['label'],
        'region_filter' => $regionMeta['key'],
        'active_labs' => $activeLabs,
        'lab_count' => $labCount,
        'ktv_count' => $ktvCount,
        'completed_ktv_count' => $completedCount,
        'total_attempts' => $totalAttempts,
        'filename' => $suggestedFilename,
        'rows' => array_map(static fn (array $item): array => $item['cells'], $assembled),
    ];
}

function build_device_results_report_input(
    PDO $pdo,
    array $input,
    array $scope,
    DateTimeZone $timezone
): array {
    $deviceId = (string)($input['device_id'] ?? $input['deviceId'] ?? '');
    $fromRaw = (string)($input['from'] ?? '');
    $toRaw = (string)($input['to'] ?? '');
    $regionFilter = (string)($input['region_filter'] ?? $input['regionFilter'] ?? '');

    $result = report_device_results_fetch(
        $pdo,
        $scope,
        $deviceId,
        $fromRaw,
        $toRaw,
        $regionFilter,
        $timezone,
        false
    );

    if ($result['ktv_count'] === 0) {
        throw new InvalidArgumentException(
            'Không có dữ liệu thực hành phù hợp trong khoảng thời gian và thiết bị đã chọn.'
        );
    }

    $labCount = $result['lab_count'];
    $labNames = array_map(static fn (array $lab): string => (string)$lab['lab_name'], $result['active_labs']);
    $completionPct = (int)round(($result['completed_ktv_count'] / $result['ktv_count']) * 100);

    $headers = [
        'KTV',
        'Email',
        'Khu vực / CN',
        'Số lượt',
        'Thiết bị',
        ...$labNames,
        'Thời gian',
        'Thời gian hoàn tất',
        'Điểm tổng',
    ];
    $columnTypes = [
        'text',
        'text',
        'text',
        'integer',
        'text',
        ...array_fill(0, $labCount, 'text'),
        'datetime',
        'text',
        'integer',
    ];
    $columnAlignments = [
        'left',
        'left',
        'left',
        'center',
        'left',
        ...array_fill(0, $labCount, 'center'),
        'center',
        'center',
        'center',
    ];

    $filenameBase = preg_replace('/\.xlsx$/i', '', $result['filename']) ?? $result['filename'];

    return [
        'type' => 'device_results',
        'period' => $result['period_label'],
        'scope' => 'Thiết bị: ' . $result['device_name'] . ' · ' . $result['scope_label'],
        'filename' => $filenameBase,
        'metadata' => [
            ['Thiết bị', $result['device_name']],
            ['Số bài lab áp dụng', $labCount],
            ['Tổng KTV có thực hành', $result['ktv_count']],
            ['KTV đạt đủ bài', $result['completed_ktv_count'] . '/' . $result['ktv_count'] . ' (' . $completionPct . '%)'],
            ['Tổng lượt thực hành', $result['total_attempts']],
            ['Quy ước thời lượng bài lab', 'Lần đạt đầu tiên (giây) trong khoảng ngày chọn'],
            ['Quy ước điểm tổng', 'Thang 100 làm tròn hàng chục theo tỷ lệ bài đạt'],
        ],
        'headers' => $headers,
        'columnTypes' => $columnTypes,
        'columnAlignments' => $columnAlignments,
        'rows' => $result['rows'],
    ];
}
