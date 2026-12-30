<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/api/lib/dashboard_report.php';
require_once dirname(__DIR__) . '/api/lib/dashboard_report_cache.php';

function overview_assert(bool $condition, string $message): void
{
    if (!$condition) {
        fwrite(STDERR, 'ASSERTION FAILED: ' . $message . PHP_EOL);
        exit(1);
    }
}

function overview_expect_invalid_argument(callable $fn, string $label): void
{
    try {
        $fn();
    } catch (InvalidArgumentException) {
        return;
    }
    fwrite(STDERR, 'Expected InvalidArgumentException for: ' . $label . PHP_EOL);
    exit(1);
}

final class RecordingStatement extends PDOStatement
{
    private RecordingPDO $pdo;
    private string $sql;
    private array $rows = [];

    public function __construct(RecordingPDO $pdo, string $sql)
    {
        $this->pdo = $pdo;
        $this->sql = $sql;
    }

    public function execute(?array $params = null): bool
    {
        $this->pdo->executed[] = [
            'sql' => $this->sql,
            'params' => $params ?? [],
        ];
        if (str_contains($this->sql, 'period_passed_technicians')) {
            $start = (string)($params['range_start'] ?? '2026-11-01');
            $this->rows = [[
                'day' => $start,
                'region' => 'Khu vực 1',
                'headcount' => 100,
                'recorded_practice_count' => 12,
                'rate_eligible_attempt_count' => 12,
                'passed_eligible_attempt_count' => 9,
                'historical_pass_count' => 0,
                'passed_technicians' => 7,
                'period_passed_technicians' => 18,
                'period_recorded_practice_count' => 42,
            ]];
        } elseif (str_contains($this->sql, 'AS passed_technicians')) {
            $year = substr((string)($params['year_start'] ?? '2026-01-01'), 0, 4);
            $this->rows = [[
                'month' => $year . '-11',
                'region' => 'Khu vực 1',
                'headcount' => 100,
                'recorded_practice_count' => 88,
                'rate_eligible_attempt_count' => 88,
                'passed_eligible_attempt_count' => 70,
                'historical_pass_count' => 0,
                'passed_technicians' => 45,
            ]];
        } elseif (str_contains($this->sql, 'AS is_future')) {
            $year = substr((string)($params['year_start'] ?? '2026-01-01'), 0, 4);
            $this->rows = [[
                'month' => $year . '-11',
                'recorded_practice_count' => 88,
                'rate_eligible_attempt_count' => 88,
                'passed_eligible_attempt_count' => 70,
                'historical_pass_count' => 0,
                'is_future' => false,
            ]];
        } elseif (str_contains($this->sql, 'periods (period_key, from_date, to_date)')) {
            $this->rows = [
                ['period_key' => 'current', 'assigned_count' => 10, 'recorded_practice_count' => 15, 'passed_count' => 12, 'graded_count' => 15],
                ['period_key' => 'previous', 'assigned_count' => 10, 'recorded_practice_count' => 8, 'passed_count' => 6, 'graded_count' => 8],
                ['period_key' => 'lifetime', 'assigned_count' => 10, 'recorded_practice_count' => 40, 'passed_count' => 30, 'graded_count' => 40],
            ];
        } else {
            $this->rows = [];
        }
        return true;
    }

    public function fetchAll(int $mode = PDO::FETCH_DEFAULT, mixed ...$args): array
    {
        return $this->rows;
    }

    public function fetch(int $mode = PDO::FETCH_DEFAULT, int $cursorOrientation = PDO::FETCH_ORI_NEXT, int $cursorOffset = 0): mixed
    {
        return $this->rows[0] ?? false;
    }
}

final class RecordingPDO extends PDO
{
    public array $executed = [];

    public function __construct()
    {
        // Intentionally bypass parent::__construct to stay DB-free in unit tests.
    }

    public function prepare(string $query, array $options = []): PDOStatement|false
    {
        return new RecordingStatement($this, $query);
    }
}

$pdo = new RecordingPDO();

// 1. Validation guards
overview_expect_invalid_argument(
    static fn() => dashboard_report_payload($pdo, ['section' => 'trends', 'period_mode' => 'decade']),
    'invalid period_mode'
);
overview_expect_invalid_argument(
    static fn() => dashboard_report_payload($pdo, [
        'section' => 'trends',
        'period_mode' => 'day',
        'from' => '2025-01-01',
        'to' => '2026-11-30',
    ]),
    'day range exceeding 366 days'
);
overview_expect_invalid_argument(
    static fn() => dashboard_report_payload($pdo, ['section' => 'trends', 'trend_year' => '1999']),
    'out-of-range trend_year'
);
overview_expect_invalid_argument(
    static fn() => dashboard_report_payload($pdo, ['section' => 'trends', 'period_mode' => 'week', 'week_monday' => '2026-02-31']),
    'invalid calendar week_monday'
);

// 2. Day mode runs daily_regions for exact from..to and skips weekly_regions
$pdo->executed = [];
$dayPayload = dashboard_report_payload($pdo, [
    'section' => 'trends',
    'scope' => 'period',
    'period_mode' => 'day',
    'from' => '2026-11-10',
    'to' => '2026-11-16',
]);
overview_assert($dayPayload['meta']['period_mode'] === 'day', 'Day mode must echo period_mode=day.');
overview_assert($dayPayload['daily_period'] === ['from' => '2026-11-10', 'to' => '2026-11-16'], 'Day mode must return matching daily_period.');
overview_assert(count($dayPayload['daily_regions']) === 1, 'Day mode must populate daily_regions.');
overview_assert($dayPayload['weekly_regions'] === [], 'Day mode must skip redundant weekly_regions.');
overview_assert((int)$dayPayload['daily_regions'][0]['period_passed_technicians'] === 18, 'Daily rows must carry period-wide unique passed technicians.');
overview_assert(count($pdo->executed) === 3, 'Day mode trends must execute exactly 3 queries.');
overview_assert(
    $pdo->executed[2]['params'] === ['range_start' => '2026-11-10', 'range_end' => '2026-11-16'],
    'Daily query must bind exact from..to bounds.'
);

// 3. Week mode runs weekly_regions (via daily_regions) and exposes both weekly_regions and daily_regions
$pdo->executed = [];
$weekPayload = dashboard_report_payload($pdo, [
    'section' => 'trends',
    'scope' => 'period',
    'period_mode' => 'week',
    'from' => '2026-11-09',
    'to' => '2026-11-15',
    'week_monday' => '2026-11-09',
]);
overview_assert($weekPayload['meta']['period_mode'] === 'week', 'Week mode must echo period_mode=week.');
overview_assert(count($weekPayload['weekly_regions']) === 1, 'Week mode must populate weekly_regions.');
overview_assert($weekPayload['daily_regions'] === $weekPayload['weekly_regions'], 'Week mode daily_regions must mirror weekly_regions.');
overview_assert($weekPayload['weekly_period'] === ['monday' => '2026-11-09', 'sunday' => '2026-11-15'], 'Week mode must return matching weekly_period.');
overview_assert(count($pdo->executed) === 3, 'Week mode trends must execute exactly 3 queries.');

// 4. Month mode skips daily/weekly queries (only 2 queries!) and respects trend_year
$pdo->executed = [];
$monthPayload = dashboard_report_payload($pdo, [
    'section' => 'trends',
    'scope' => 'period',
    'period_mode' => 'month',
    'from' => '2026-11-01',
    'to' => '2026-11-30',
    'trend_year' => '2025',
]);
overview_assert($monthPayload['meta']['period_mode'] === 'month', 'Month mode must echo period_mode=month.');
overview_assert($monthPayload['meta']['trend_year'] === 2025, 'Month mode must echo requested trend_year.');
overview_assert($monthPayload['weekly_regions'] === [], 'Explicit month mode must skip weekly_regions.');
overview_assert($monthPayload['daily_regions'] === [], 'Explicit month mode must skip daily_regions.');
overview_assert(count($pdo->executed) === 2, 'Month mode trends must execute only 2 queries.');
overview_assert(
    $pdo->executed[0]['params'] === ['year_start' => '2025-01-01', 'year_end' => '2025-01-01'],
    'trend_year must scope monthly query to requested year.'
);
overview_assert(
    $pdo->executed[1]['params'] === ['year_start' => '2025-01-01', 'year_end' => '2025-01-01'],
    'trend_year must scope monthly_regions query to requested year.'
);

// 5. Default timezone uses Asia/Ho_Chi_Minh (+07:00) even when PHP default timezone is UTC
date_default_timezone_set('UTC');
$tzPayload = dashboard_report_payload($pdo, [
    'section' => 'summary',
    'scope' => 'lifetime',
]);
overview_assert(
    str_ends_with((string)$tzPayload['meta']['generated_at'], '+07:00'),
    'dashboard_report_payload must use Asia/Ho_Chi_Minh timezone by default.'
);

// 6. All firebase_legacy_import_events CTEs in dashboard_report.php filter out mock sessions
$reportSource = file_get_contents(dirname(__DIR__) . '/api/lib/dashboard_report.php');
overview_assert($reportSource !== false, 'Unable to read dashboard_report.php.');
$firebaseBlocks = substr_count($reportSource, 'FROM firebase_legacy_import_events event');
$mockFilteredBlocks = substr_count(
    $reportSource,
    "FROM firebase_legacy_import_events event\n      JOIN timer_sessions timer ON timer.id = event.timer_session_id"
) + substr_count(
    $reportSource,
    "FROM firebase_legacy_import_events event\r\n      JOIN timer_sessions timer ON timer.id = event.timer_session_id"
);
overview_assert(
    $firebaseBlocks > 0 && $firebaseBlocks === $mockFilteredBlocks,
    'Every firebase_legacy_import_events CTE must join timer_sessions and exclude mock rows.'
);

// 7. Period summary merges current/previous/lifetime into ONE single SQL query
$pdo->executed = [];
$summaryPayload = dashboard_report_payload($pdo, [
    'section' => 'summary',
    'scope' => 'period',
    'from' => '2026-11-01',
    'to' => '2026-11-30',
]);
overview_assert(
    count($pdo->executed) === 1,
    'section=summary&scope=period must execute 1 combined query instead of 3 separate queries.'
);
overview_assert(
    (int)($summaryPayload['summary']['current']['recorded_practice_count'] ?? 0) === 15
        && (int)($summaryPayload['summary']['previous']['recorded_practice_count'] ?? 0) === 8
        && (int)($summaryPayload['summary']['lifetime']['recorded_practice_count'] ?? 0) === 40,
    'Combined summary query must map current, previous, and lifetime metrics accurately.'
);
overview_assert(
    !str_contains($reportSource, 'eligible_identities AS'),
    'Unused eligible_identities CTE must stay removed from dashboard_report_common_cte().'
);
overview_assert(
    str_contains($reportSource, 'pair_monthly_outcomes AS'),
    'Monthly report must pre-aggregate sessions per (person, lab, month) before joining month_cohort.'
);

echo "Dashboard overview period linkage PHP tests passed.\n";
