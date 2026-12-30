<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/vendor/autoload.php';
require_once dirname(__DIR__) . '/api/lib/runtime.php';
require_once dirname(__DIR__) . '/api/lib/PostgresSessionHandler.php';
require_once dirname(__DIR__) . '/api/lib/dashboard_report.php';
require_once dirname(__DIR__) . '/api/lib/dashboard_report_cache.php';
require_once dirname(__DIR__) . '/api/lib/dashboard_technicians.php';
require_once dirname(__DIR__) . '/api/lib/tracking_handler.php';
require_once dirname(__DIR__) . '/api/lib/training_classes.php';
require_once dirname(__DIR__) . '/api/lib/report_xlsx.php';

function opt_assert(bool $condition, string $message): void
{
    if (!$condition) {
        fwrite(STDERR, 'ASSERTION FAILED: ' . $message . PHP_EOL);
        exit(1);
    }
}

final class MockStmt extends PDOStatement
{
    private MockDb $db;
    private string $sql;
    private array $rows = [];
    private array $bound = [];

    public function __construct(MockDb $db, string $sql)
    {
        $this->db = $db;
        $this->sql = $sql;
    }

    public function bindValue(string|int $param, mixed $value, int $type = PDO::PARAM_STR): bool
    {
        $this->bound[(string)$param] = $value;
        return true;
    }

    public function execute(?array $params = null): bool
    {
        $allParams = $params ?? $this->bound;
        $this->db->queries[] = ['sql' => $this->sql, 'params' => $allParams];
        $handler = $this->db->handler;
        $this->rows = $handler ? ($handler)($this->sql, $allParams) : [];
        return true;
    }

    public function fetchAll(int $mode = PDO::FETCH_DEFAULT, mixed ...$args): array
    {
        if ($mode === PDO::FETCH_COLUMN) {
            return array_map(static fn(array $r) => array_values($r)[0] ?? null, $this->rows);
        }
        return $this->rows;
    }

    public function fetch(int $mode = PDO::FETCH_DEFAULT, int $cursorOrientation = PDO::FETCH_ORI_NEXT, int $cursorOffset = 0): mixed
    {
        return $this->rows[0] ?? false;
    }

    public function fetchColumn(int $column = 0): mixed
    {
        if (!$this->rows) {
            return false;
        }
        $values = array_values($this->rows[0]);
        return $values[$column] ?? false;
    }
}

final class MockDb extends PDO
{
    public array $queries = [];
    public array $execs = [];
    /** @var callable|null */
    public $handler = null;

    public function __construct(?callable $handler = null)
    {
        $this->handler = $handler;
    }

    public function prepare(string $query, array $options = []): PDOStatement|false
    {
        return new MockStmt($this, $query);
    }

    public function query(string $query, ?int $fetchMode = null, mixed ...$fetchModeArgs): PDOStatement|false
    {
        $stmt = new MockStmt($this, $query);
        $stmt->execute([]);
        return $stmt;
    }

    public function exec(string $statement): int|false
    {
        $this->execs[] = $statement;
        return 0;
    }
}

// 1. PostgresSessionHandler::updateTimestamp throttles sliding writes
$sessionDb = new MockDb();
$handler = new PostgresSessionHandler(static fn(): PDO => $sessionDb, 3600);
$handler->updateTimestamp('sid-123', 'payload');
opt_assert(count($sessionDb->queries) === 1, 'updateTimestamp should execute 1 query.');
opt_assert(
    str_contains($sessionDb->queries[0]['sql'], 'updated_at < NOW() - make_interval'),
    'updateTimestamp must throttle session touch writes using updated_at.'
);
opt_assert(
    ($sessionDb->queries[0]['params']['touch_interval'] ?? 0) === 300,
    'Default touch interval should be 300s for 3600s session TTL.'
);

// 2. Dashboard report cache defers SET statement_timeout on cache HIT
$cacheDir = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'ftc-opt-cache-' . bin2hex(random_bytes(5));
mkdir($cacheDir, 0700, true);
putenv('DASHBOARD_REPORT_CACHE_DIR=' . $cacheDir);
$cacheDb = new MockDb(static function (string $sql): array {
    if (str_contains($sql, 'dashboard_revision_seq')) {
        return [['last_value' => '42']];
    }
    return [['assigned_count' => 5]];
});
$query = [
    'section' => 'summary',
    'scope' => 'lifetime',
    'include_branch_drilldown' => '0',
];
$missPayload = dashboard_report_cached_payload($cacheDb, $query, 20000);
opt_assert($missPayload['meta']['cache']['status'] === 'miss', 'First cached report request should miss.');
opt_assert(
    count($cacheDb->execs) === 1 && $cacheDb->execs[0] === 'SET statement_timeout = 20000',
    'Cache miss must apply SET statement_timeout.'
);
$cacheDb->execs = [];
$hitPayload = dashboard_report_cached_payload($cacheDb, $query, 20000);
opt_assert($hitPayload['meta']['cache']['status'] === 'hit', 'Second cached report request should hit.');
opt_assert(
    count($cacheDb->execs) === 0,
    'Cache HIT must NOT waste a Neon round-trip executing SET statement_timeout.'
);
foreach (glob($cacheDir . DIRECTORY_SEPARATOR . '*') ?: [] as $f) {
    @unlink($f);
}
@rmdir($cacheDir);
putenv('DASHBOARD_REPORT_CACHE_DIR=');

// 3. tracking_cached_lab_catalog_lookup prevents cache penetration on unknown lab_id
$catalogDb = new MockDb(static fn(string $sql): array => [
    ['lab_id' => 'LAB_KNOWN', 'lab_name' => 'Lab Known', 'device_id' => 'DEV_1', 'device_name' => 'Dev 1', 'model' => 'M1'],
]);
$known = tracking_cached_lab_catalog_lookup($catalogDb, 'LAB_KNOWN');
$queriesAfterWarm = count($catalogDb->queries);
$unknown1 = tracking_cached_lab_catalog_lookup($catalogDb, 'LAB_DOES_NOT_EXIST');
$unknown2 = tracking_cached_lab_catalog_lookup($catalogDb, 'LAB_DOES_NOT_EXIST');
opt_assert($unknown1 === null && $unknown2 === null, 'Unknown lab_id must return null.');
opt_assert(
    count($catalogDb->queries) === $queriesAfterWarm,
    'Unknown lab_id lookups must not bypass cache and re-query the database.'
);

// 4. dashboard_technician_session_page uses partial-index UNION ALL branches
$techDb = new MockDb(static function (string $sql): array {
    if (str_contains($sql, 'FROM v_ktv_directory')) {
        return [[
            'person_id' => '11111111-1111-4111-8111-111111111111',
            'user_id' => '11111111-1111-4111-8111-111111111111',
            'employee_id' => '00123456',
            'email' => 'ktv@fpt.com',
            'display_name' => 'KTV Test',
            'region' => 'Vùng 1',
            'job_title' => 'KTV',
            'unit_code' => 'U1',
            'unit_name' => 'Chi nhánh 1',
            'branch_name' => 'Chi nhánh 1',
            'class_code' => 'C1',
        ]];
    }
    return [[
        'session_id' => 99,
        'occurred_at' => '2026-11-10T10:00:00+07:00',
        'duration_sec' => 120,
        'mode' => 'Thực hành',
        'status' => 'completed',
        'is_passed' => true,
        'completed_first_try' => true,
        'practice_attempt_no' => 1,
        'attempt_sequence_complete' => true,
        'seed_batch' => null,
        'last_action' => 'OK',
        'device_id' => 'DEV_1',
        'device_name' => 'Device 1',
        'lab_id' => 'LAB_1',
        'lab_name' => 'Lab 1',
    ]];
});
$page = dashboard_technician_session_page(
    $techDb,
    '11111111-1111-4111-8111-111111111111',
    '2026-11-01',
    '2026-11-30',
    25,
    []
);
opt_assert(count($page['rows']) === 1 && $page['rows'][0]['email'] === 'ktv@fpt.com', 'Person metadata must merge onto session rows.');
opt_assert(count($techDb->queries) === 2, 'Technician history should run 1 person lookup + 1 indexed UNION ALL session query.');
opt_assert(
    str_contains($techDb->queries[1]['sql'], 'UNION ALL')
        && str_contains($techDb->queries[1]['sql'], 'timer.user_id = CAST(:person_user_id AS uuid)')
        && !str_contains($techDb->queries[1]['sql'], 'WHEN timer.user_id IS NOT NULL THEN'),
    'Technician history query must use partial-index UNION ALL instead of a CASE join.'
);

// 5. validate_training_class_member_preview batches lookups and performs ZERO writes
$previewDb = new MockDb(static fn(string $sql): array => [
    [
        'user_id' => '22222222-2222-4222-8222-222222222222',
        'employee_id' => '',
        'email' => 'alice@fpt.com',
        'display_name' => 'Alice Nguyen',
        'role' => 'KTV',
        'is_terminated' => false,
        'region_id' => null,
    ],
]);
$previewResult = validate_training_class_member_preview($previewDb, [
    'errors' => [],
    'members' => [
        ['source_sheet' => 'KTV', 'source_row' => 2, 'employee_id' => '00111111', 'display_name' => 'Alice Nguyen', 'email' => 'alice@fpt.com'],
        ['source_sheet' => 'KTV', 'source_row' => 3, 'employee_id' => '00222222', 'display_name' => 'Bob Tran', 'email' => 'bob@fpt.com'],
    ],
]);
opt_assert(count($previewDb->queries) === 1, 'Preview must batch-lookup all members in 1 query instead of N+1.');
opt_assert(
    !str_contains(strtoupper($previewDb->queries[0]['sql']), 'UPDATE '),
    'Preview must NEVER execute UPDATE statements against users.'
);
opt_assert($previewResult['errors'] === [], 'Preview should validate cleanly.');
opt_assert(($previewResult['members'][0]['backfill_employee_id'] ?? null) === '00111111', 'Missing employee_id must be marked for deferred backfill.');
opt_assert(($previewResult['members'][1]['action'] ?? '') === 'create', 'Unknown KTV should be marked create.');

// 6. report_xlsx uses column-level number formats and single conditional zebra rule
$spreadsheet = ftc_report_xlsx_build([
    'type' => 'activity',
    'title' => 'Báo cáo kiểm thử',
    'scope' => 'Toàn quốc',
    'period' => '11/2026',
    'actorLabel' => 'tester@fpt.com',
    'generatedAt' => new DateTimeImmutable('2026-11-30 15:00:00', new DateTimeZone('Asia/Ho_Chi_Minh')),
    'headers' => ['STT', 'Ngày', 'Tỷ lệ', 'Tên'],
    'columnTypes' => ['integer', 'date', 'percent', 'text'],
    'rows' => [
        [1, '2026-11-01', 0.85, 'KTV 1'],
        [2, '2026-11-02', 1.0, 'KTV 2'],
    ],
    'metadata' => [['Nguồn', 'Test']],
    'freeze' => 'A5',
]);
$sheet = $spreadsheet->getSheetByName('Báo cáo');
opt_assert($sheet !== null, 'Report sheet must exist.');
opt_assert($sheet->getStyle('A5')->getNumberFormat()->getFormatCode() === '#,##0', 'Integer column must have #,##0 format.');
opt_assert($sheet->getStyle('B5')->getNumberFormat()->getFormatCode() === 'dd/mm/yyyy', 'Date column must have dd/mm/yyyy format.');
opt_assert($sheet->getStyle('C5')->getNumberFormat()->getFormatCode() === '0%', 'Percent column must have 0% format.');
$condStyles = $sheet->getStyle('A5:D6')->getConditionalStyles();
opt_assert(
    count($condStyles) === 1 && in_array('MOD(ROW(),2)=0', $condStyles[0]->getConditions(), true),
    'Zebra row striping must use a single MOD(ROW(),2)=0 conditional formatting rule.'
);
$spreadsheet->disconnectWorksheets();

// 7. Static source & migration 070 contract checks
$apiSource = (string)file_get_contents(dirname(__DIR__) . '/api/index.php');
$userCols = explode(';', explode('const USER_COLUMNS =', $apiSource, 2)[1], 2)[0];
$dirCols = explode(';', explode('const KTV_DIRECTORY_COLUMNS =', $apiSource, 2)[1], 2)[0];
opt_assert(!str_contains($userCols, 'iam_profile'), 'USER_COLUMNS must not fetch large iam_profile JSONB.');
opt_assert(!str_contains($dirCols, 'iam_profile'), 'KTV_DIRECTORY_COLUMNS must not fetch large iam_profile JSONB.');
opt_assert(str_contains($apiSource, 'LEFT JOIN roles r ON'), 'find_user queries must LEFT JOIN roles.');
opt_assert(str_contains($apiSource, '$isAuthSessionCheck = $resource === \'auth\' && ($segments[1] ?? \'\') === \'session\' && $method === \'GET\''), 'GET /auth/session must use read_and_close session.');
opt_assert(str_contains($apiSource, 'ftc-health-cache-'), 'handle_health must cache healthy responses.');
opt_assert(str_contains($apiSource, 'ROSTER_IMPORT_MAX_UNCOMPRESSED_BYTES'), 'roster_uploaded_file must enforce zip-bomb uncompressed size limit.');
opt_assert(!str_contains($apiSource, 'COALESCE(timer.started_at, timer.finished_at) >='), '/dashboard/all timerSql must use 3-arg COALESCE matching migration 050 index.');

$mig070 = (string)file_get_contents(dirname(__DIR__) . '/api/migrations/070_neon_performance_indexes_and_smart_triggers.sql');
foreach ([
    'bump_dashboard_revision_on_users_update',
    'bump_dashboard_revision_on_timer_insert',
    'bump_dashboard_revision_on_timer_update',
    'bump_dashboard_revision_on_timer_delete',
    'idx_firebase_legacy_ktv_imported_session_email',
    'idx_timer_sessions_practice_attempt_user',
    'idx_timer_sessions_practice_attempt_email',
    'idx_class_enrollments_active_class_user',
    'idx_users_active_ktv_lower_email',
    'DROP INDEX IF EXISTS idx_users_employee_id_lookup',
    'DROP INDEX IF EXISTS idx_users_lower_email',
    'DROP INDEX IF EXISTS idx_timer_sessions_email_trimmed',
    'DROP INDEX IF EXISTS idx_users_roster_list',
] as $token) {
    opt_assert(str_contains($mig070, $token), 'Migration 070 missing expected token: ' . $token);
}

echo "Backend optimization tests passed.\n";
