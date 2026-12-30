<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/vendor/autoload.php';
require_once dirname(__DIR__) . '/api/lib/rbac.php';
require_once dirname(__DIR__) . '/api/lib/report_xlsx.php';
require_once dirname(__DIR__) . '/api/lib/report_device_results.php';

use PhpOffice\PhpSpreadsheet\Shared\Date as ExcelDate;

function dr_assert(bool $condition, string $message): void
{
    if (!$condition) {
        fwrite(STDERR, "FAIL: {$message}\n");
        exit(1);
    }
}

$tz = new DateTimeZone('Asia/Ho_Chi_Minh');

// 1. Date range validation
$range = report_device_results_validate_range('2026-12-22', '2026-12-24', $tz);
dr_assert($range['days'] === 3, 'Range days should be 3.');
dr_assert($range['period_label'] === '22/12/2026 – 24/12/2026', 'Period label format mismatch.');
dr_assert($range['from_ts'] === '2026-12-22T00:00:00+07:00', 'Start timestamp must be VN midnight.');
dr_assert($range['to_ts'] === '2026-12-25T00:00:00+07:00', 'End timestamp must be half-open next VN midnight.');

foreach ([
    ['2026-12-25', '2026-12-24', 'reversed dates'],
    ['2025-01-01', '2026-01-02', 'over 366 days'],
    ['22/12/2026', '24/12/2026', 'non-ISO format'],
    ['2026-02-30', '2026-03-01', 'invalid calendar date'],
] as [$f, $t, $label]) {
    $threw = false;
    try {
        report_device_results_validate_range($f, $t, $tz);
    } catch (InvalidArgumentException) {
        $threw = true;
    }
    dr_assert($threw, "Expected validation error for {$label}.");
}

// 2. Row assembly: first-pass duration, attempt counts, score rounding, completion timestamp, sorting
$activeLabs = [
    ['lab_id' => 'L1', 'lab_name' => 'Bài 1 - PPPoE', 'sort_order' => 1],
    ['lab_id' => 'L2', 'lab_name' => 'Bài 2 - Wi-Fi', 'sort_order' => 2],
    ['lab_id' => 'L3', 'lab_name' => 'Bài 3 - Wi-Fi IoT', 'sort_order' => 3],
    ['lab_id' => 'L4', 'lab_name' => 'Bài 4 - DNS', 'sort_order' => 4],
    ['lab_id' => 'L5', 'lab_name' => 'Bài 5 - DHCP', 'sort_order' => 5],
    ['lab_id' => 'L6', 'lab_name' => 'Bài 6 - Port Forwarding', 'sort_order' => 6],
];

$userLabRows = [
    // User A: passed all 6 labs (first pass on L1 took 48s at 10:00 VN, re-attempted later at 20:00 VN)
    ['user_id' => 'u-a', 'display_name' => 'KTV Alpha', 'email' => 'a@example.test', 'region_code' => 'SOC', 'unit_code' => 'SOCHT1', 'lab_id' => 'L1', 'attempt_count' => 3, 'has_pass' => true, 'first_pass_duration' => 48, 'first_pass_at' => '2026-12-24 03:00:00+00', 'last_attempt_at' => '2026-12-24 13:00:00+00'],
    ['user_id' => 'u-a', 'display_name' => 'KTV Alpha', 'email' => 'a@example.test', 'region_code' => 'SOC', 'unit_code' => 'SOCHT1', 'lab_id' => 'L2', 'attempt_count' => 1, 'has_pass' => true, 'first_pass_duration' => 82, 'first_pass_at' => '2026-12-24 03:05:00+00', 'last_attempt_at' => '2026-12-24 03:05:00+00'],
    ['user_id' => 'u-a', 'display_name' => 'KTV Alpha', 'email' => 'a@example.test', 'region_code' => 'SOC', 'unit_code' => 'SOCHT1', 'lab_id' => 'L3', 'attempt_count' => 1, 'has_pass' => true, 'first_pass_duration' => 46, 'first_pass_at' => '2026-12-24 03:10:00+00', 'last_attempt_at' => '2026-12-24 03:10:00+00'],
    ['user_id' => 'u-a', 'display_name' => 'KTV Alpha', 'email' => 'a@example.test', 'region_code' => 'SOC', 'unit_code' => 'SOCHT1', 'lab_id' => 'L4', 'attempt_count' => 1, 'has_pass' => true, 'first_pass_duration' => 44, 'first_pass_at' => '2026-12-24 03:15:00+00', 'last_attempt_at' => '2026-12-24 03:15:00+00'],
    ['user_id' => 'u-a', 'display_name' => 'KTV Alpha', 'email' => 'a@example.test', 'region_code' => 'SOC', 'unit_code' => 'SOCHT1', 'lab_id' => 'L5', 'attempt_count' => 1, 'has_pass' => true, 'first_pass_duration' => 28, 'first_pass_at' => '2026-12-24 03:20:00+00', 'last_attempt_at' => '2026-12-24 03:20:00+00'],
    ['user_id' => 'u-a', 'display_name' => 'KTV Alpha', 'email' => 'a@example.test', 'region_code' => 'SOC', 'unit_code' => 'SOCHT1', 'lab_id' => 'L6', 'attempt_count' => 1, 'has_pass' => true, 'first_pass_duration' => 43, 'first_pass_at' => '2026-12-24 03:25:00+00', 'last_attempt_at' => '2026-12-24 03:25:00+00'],

    // User B: completed all 6 labs later than A -> must sort BEFORE A
    ['user_id' => 'u-b', 'display_name' => 'KTV Beta', 'email' => 'b@example.test', 'region_code' => 'TSOC', 'unit_code' => 'TSOCHT2', 'lab_id' => 'L1', 'attempt_count' => 1, 'has_pass' => true, 'first_pass_duration' => 10, 'first_pass_at' => '2026-12-24 05:00:00+00', 'last_attempt_at' => '2026-12-24 05:00:00+00'],
    ['user_id' => 'u-b', 'display_name' => 'KTV Beta', 'email' => 'b@example.test', 'region_code' => 'TSOC', 'unit_code' => 'TSOCHT2', 'lab_id' => 'L2', 'attempt_count' => 1, 'has_pass' => true, 'first_pass_duration' => 10, 'first_pass_at' => '2026-12-24 05:01:00+00', 'last_attempt_at' => '2026-12-24 05:01:00+00'],
    ['user_id' => 'u-b', 'display_name' => 'KTV Beta', 'email' => 'b@example.test', 'region_code' => 'TSOC', 'unit_code' => 'TSOCHT2', 'lab_id' => 'L3', 'attempt_count' => 1, 'has_pass' => true, 'first_pass_duration' => 10, 'first_pass_at' => '2026-12-24 05:02:00+00', 'last_attempt_at' => '2026-12-24 05:02:00+00'],
    ['user_id' => 'u-b', 'display_name' => 'KTV Beta', 'email' => 'b@example.test', 'region_code' => 'TSOC', 'unit_code' => 'TSOCHT2', 'lab_id' => 'L4', 'attempt_count' => 1, 'has_pass' => true, 'first_pass_duration' => 10, 'first_pass_at' => '2026-12-24 05:03:00+00', 'last_attempt_at' => '2026-12-24 05:03:00+00'],
    ['user_id' => 'u-b', 'display_name' => 'KTV Beta', 'email' => 'b@example.test', 'region_code' => 'TSOC', 'unit_code' => 'TSOCHT2', 'lab_id' => 'L5', 'attempt_count' => 1, 'has_pass' => true, 'first_pass_duration' => 10, 'first_pass_at' => '2026-12-24 05:04:00+00', 'last_attempt_at' => '2026-12-24 05:04:00+00'],
    ['user_id' => 'u-b', 'display_name' => 'KTV Beta', 'email' => 'b@example.test', 'region_code' => 'TSOC', 'unit_code' => 'TSOCHT2', 'lab_id' => 'L6', 'attempt_count' => 1, 'has_pass' => true, 'first_pass_duration' => 10, 'first_pass_at' => '2026-12-24 05:05:00+00', 'last_attempt_at' => '2026-12-24 05:05:00+00'],

    // User C: 4/6 passed, 1 failed (2 lượt), 1 untouched -> score 70, after completed users
    ['user_id' => 'u-c', 'display_name' => 'KTV Gamma', 'email' => 'c@example.test', 'region_code' => 'PSOC', 'unit_code' => 'PSOCHT4', 'lab_id' => 'L1', 'attempt_count' => 1, 'has_pass' => true, 'first_pass_duration' => 30, 'first_pass_at' => '2026-12-24 10:00:00+00', 'last_attempt_at' => '2026-12-24 10:00:00+00'],
    ['user_id' => 'u-c', 'display_name' => 'KTV Gamma', 'email' => 'c@example.test', 'region_code' => 'PSOC', 'unit_code' => 'PSOCHT4', 'lab_id' => 'L2', 'attempt_count' => 1, 'has_pass' => true, 'first_pass_duration' => 30, 'first_pass_at' => '2026-12-24 10:01:00+00', 'last_attempt_at' => '2026-12-24 10:01:00+00'],
    ['user_id' => 'u-c', 'display_name' => 'KTV Gamma', 'email' => 'c@example.test', 'region_code' => 'PSOC', 'unit_code' => 'PSOCHT4', 'lab_id' => 'L3', 'attempt_count' => 1, 'has_pass' => true, 'first_pass_duration' => 30, 'first_pass_at' => '2026-12-24 10:02:00+00', 'last_attempt_at' => '2026-12-24 10:02:00+00'],
    ['user_id' => 'u-c', 'display_name' => 'KTV Gamma', 'email' => 'c@example.test', 'region_code' => 'PSOC', 'unit_code' => 'PSOCHT4', 'lab_id' => 'L4', 'attempt_count' => 1, 'has_pass' => true, 'first_pass_duration' => 30, 'first_pass_at' => '2026-12-24 10:03:00+00', 'last_attempt_at' => '2026-12-24 10:03:00+00'],
    ['user_id' => 'u-c', 'display_name' => 'KTV Gamma', 'email' => 'c@example.test', 'region_code' => 'PSOC', 'unit_code' => 'PSOCHT4', 'lab_id' => 'L5', 'attempt_count' => 2, 'has_pass' => false, 'first_pass_duration' => null, 'first_pass_at' => null, 'last_attempt_at' => '2026-12-24 12:00:00+00'],

    // User D: 5/6 passed earlier than C's last attempt -> score 80, sorted AFTER C (both incomplete, C newer)
    ['user_id' => 'u-d', 'display_name' => 'KTV Delta', 'email' => 'd@example.test', 'region_code' => '', 'unit_code' => '', 'lab_id' => 'L1', 'attempt_count' => 1, 'has_pass' => true, 'first_pass_duration' => 20, 'first_pass_at' => '2026-12-23 01:00:00+00', 'last_attempt_at' => '2026-12-23 01:00:00+00'],
    ['user_id' => 'u-d', 'display_name' => 'KTV Delta', 'email' => 'd@example.test', 'region_code' => '', 'unit_code' => '', 'lab_id' => 'L2', 'attempt_count' => 1, 'has_pass' => true, 'first_pass_duration' => 20, 'first_pass_at' => '2026-12-23 01:01:00+00', 'last_attempt_at' => '2026-12-23 01:01:00+00'],
    ['user_id' => 'u-d', 'display_name' => 'KTV Delta', 'email' => 'd@example.test', 'region_code' => '', 'unit_code' => '', 'lab_id' => 'L3', 'attempt_count' => 1, 'has_pass' => true, 'first_pass_duration' => 20, 'first_pass_at' => '2026-12-23 01:02:00+00', 'last_attempt_at' => '2026-12-23 01:02:00+00'],
    ['user_id' => 'u-d', 'display_name' => 'KTV Delta', 'email' => 'd@example.test', 'region_code' => '', 'unit_code' => '', 'lab_id' => 'L4', 'attempt_count' => 1, 'has_pass' => true, 'first_pass_duration' => 20, 'first_pass_at' => '2026-12-23 01:03:00+00', 'last_attempt_at' => '2026-12-23 01:03:00+00'],
    ['user_id' => 'u-d', 'display_name' => 'KTV Delta', 'email' => 'd@example.test', 'region_code' => '', 'unit_code' => '', 'lab_id' => 'L5', 'attempt_count' => 1, 'has_pass' => true, 'first_pass_duration' => 20, 'first_pass_at' => '2026-12-23 01:04:00+00', 'last_attempt_at' => '2026-12-23 01:04:00+00'],

    // User E: 0/6 passed (only abandoned attempts) -> score 0
    ['user_id' => 'u-e', 'display_name' => 'KTV Echo', 'email' => 'e@example.test', 'region_code' => 'SOC', 'unit_code' => 'SOCHT2', 'lab_id' => 'L1', 'attempt_count' => 3, 'has_pass' => false, 'first_pass_duration' => null, 'first_pass_at' => null, 'last_attempt_at' => '2026-12-22 02:00:00+00'],
];

$assembled = report_device_results_assemble_rows($userLabRows, $activeLabs, 'ONT AX3000CV2', $tz);
dr_assert(count($assembled) === 5, 'Expected 5 assembled KTV rows.');
dr_assert($assembled[0]['email'] === 'b@example.test', 'Beta (6/6, newer) must be first.');
dr_assert($assembled[1]['email'] === 'a@example.test', 'Alpha (6/6, older first-pass) must be second.');
dr_assert($assembled[2]['email'] === 'c@example.test', 'Gamma (4/6, newer incomplete) must be third.');
dr_assert($assembled[3]['email'] === 'd@example.test', 'Delta (5/6, older incomplete) must be fourth.');
dr_assert($assembled[4]['email'] === 'e@example.test', 'Echo (0/6, oldest incomplete) must be fifth.');

$alpha = $assembled[1]['cells'];
dr_assert(count($alpha) === 14, 'Expected exactly 14 columns for 6-lab device.');
dr_assert($alpha[2] === 'SOC / SOCHT1', 'Location format must be REGION / UNIT.');
dr_assert($alpha[3] === 8, 'Alpha total attempts must be 8.');
dr_assert($alpha[5] === '48s', 'Lab 1 must use first-pass duration.');
dr_assert($alpha[11] === '2026-12-24 10:25:00', 'Completed user time must be max first-pass time in VN TZ (not later re-attempt 20:00).');
dr_assert($alpha[12] === '291s', 'Completed total time must sum first-pass durations (48+82+46+44+28+43=291s).');
dr_assert($alpha[13] === 100, '6/6 score must be 100.');

$gamma = $assembled[2]['cells'];
dr_assert($gamma[9] === 'Chưa đạt (2 lượt)', 'Failed lab must display Chưa đạt (N lượt).');
dr_assert($gamma[10] === '—', 'Untouched lab must display em dash.');
dr_assert($gamma[11] === '2026-12-24 19:00:00', 'Incomplete user time must use max last_attempt_at in VN TZ.');
dr_assert($gamma[12] === 'Chưa đủ 6 bài (4/6)', 'Incomplete total time label mismatch.');
dr_assert($gamma[13] === 70, '4/6 score must round to 70.');

$delta = $assembled[3]['cells'];
dr_assert($delta[2] === 'FTC', 'Missing region/unit must default to FTC.');
dr_assert($delta[13] === 80, '5/6 score must round to 80.');

$echo = $assembled[4]['cells'];
dr_assert($echo[13] === 0, '0/6 score must be 0.');

// 3. RBAC region_filter enforcement (mock PDO only checks regions query)
class DrMockStatement extends PDOStatement
{
    private string|false $value;
    public function __construct(string|false $value)
    {
        $this->value = $value;
    }
    public function execute(?array $params = null): bool
    {
        return true;
    }
    public function fetchColumn(int $column = 0): mixed
    {
        return $this->value;
    }
}

class DrMockPdo extends PDO
{
    public function __construct() {}
    public function prepare(string $query, array $options = []): PDOStatement|false
    {
        return new DrMockStatement('HNI');
    }
}

$mockPdo = new DrMockPdo();
$p = [];
$branchScope = ['data_scope' => 'BRANCH'];
$branchThrew = false;
try {
    report_device_results_resolve_region_filter($mockPdo, $branchScope, 'SOC_ALL', $p, true);
} catch (InvalidArgumentException) {
    $branchThrew = true;
}
dr_assert($branchThrew, 'BRANCH scope must reject non-empty region_filter.');

$tinpncScope = ['data_scope' => 'TINPNC'];
foreach (['SOC_ALL', 'REGION:SOC', 'REGION:TSOC', 'REGION:PSOC'] as $forbidden) {
    $threw = false;
    try {
        $p = [];
        report_device_results_resolve_region_filter($mockPdo, $tinpncScope, $forbidden, $p, true);
    } catch (InvalidArgumentException) {
        $threw = true;
    }
    dr_assert($threw, "TINPNC scope must reject {$forbidden}.");
}

$allScope = ['data_scope' => 'ALL', 'label' => 'Toàn quốc'];
$p = [];
$socRes = report_device_results_resolve_region_filter($mockPdo, $allScope, 'SOC_ALL', $p, true);
dr_assert($socRes['key'] === 'SOC_ALL' && $socRes['sql'] !== '', 'ALL scope must allow SOC_ALL.');
$p = [];
$tinRes = report_device_results_resolve_region_filter($mockPdo, $allScope, 'TINPNC_ALL', $p, true);
dr_assert($tinRes['key'] === 'TINPNC_ALL' && $tinRes['sql'] !== '', 'ALL scope must allow TINPNC_ALL.');
$p = [];
$regRes = report_device_results_resolve_region_filter($mockPdo, $allScope, 'REGION:HNI', $p, true);
dr_assert($regRes['key'] === 'REGION:HNI' && ($p[':rf_region_code'] ?? '') === 'HNI', 'ALL scope must allow REGION:HNI.');

// 4. XLSX build: datetime timezone accuracy (must NOT shift -7h!), freeze pane, autofilter, zip integrity
$report = ftc_report_xlsx_normalize_descriptor([
    'type' => 'device_results',
    'period' => '22/12/2026 – 24/12/2026',
    'scope' => 'Thiết bị: ONT AX3000CV2 · Toàn khối SOC',
    'filename' => 'FTC_Ket_qua_ONT_AX3000CV2_2026-12-22_den_2026-12-24',
    'headers' => ['KTV', 'Email', 'Khu vực / CN', 'Số lượt', 'Thiết bị', 'Bài 1', 'Bài 2', 'Bài 3', 'Bài 4', 'Bài 5', 'Bài 6', 'Thời gian', 'Thời gian hoàn tất', 'Điểm tổng'],
    'columnTypes' => ['text', 'text', 'text', 'integer', 'text', 'text', 'text', 'text', 'text', 'text', 'text', 'datetime', 'text', 'integer'],
    'columnAlignments' => ['left', 'left', 'left', 'center', 'left', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center'],
    'rows' => array_map(static fn (array $item): array => $item['cells'], $assembled),
    'metadata' => [['Thiết bị', 'ONT AX3000CV2']],
], ['display_name' => 'Tester', 'email' => 'tester@fpt.com'], $tz);

dr_assert($report['freeze'] === 'D5', 'device_results freeze pane must be D5.');
$spreadsheet = ftc_report_xlsx_build($report);
$sheet = $spreadsheet->getSheetByName('Báo cáo');
dr_assert($sheet !== null, 'Report worksheet must exist.');
dr_assert($sheet->getAutoFilter()->getRange() === 'A4:N9', 'AutoFilter range mismatch.');

$alphaExcelSerial = $sheet->getCell('L6')->getValue();
dr_assert(is_numeric($alphaExcelSerial), 'Datetime cell L6 must be stored as Excel serial number.');
$roundTrip = ExcelDate::excelToDateTimeObject((float)$alphaExcelSerial, new DateTimeZone('UTC'));
dr_assert(
    $roundTrip->format('Y-m-d H:i:s') === '2026-12-24 10:25:00',
    'Excel datetime serial must match VN local wall time 2026-12-24 10:25:00, got ' . $roundTrip->format('Y-m-d H:i:s')
);
dr_assert(
    $sheet->getStyle('L6')->getNumberFormat()->getFormatCode() === 'dd/mm/yyyy hh:mm:ss',
    'Datetime column format must be dd/mm/yyyy hh:mm:ss.'
);
dr_assert(
    $sheet->getStyle('D6')->getAlignment()->getHorizontal() === 'center',
    'columnAlignments center override must apply to D6.'
);
$spreadsheet->disconnectWorksheets();

$savedPath = ftc_report_xlsx_save($report);
dr_assert(is_file($savedPath) && filesize($savedPath) > 0, 'Saved XLSX file must exist and be non-empty.');
@unlink($savedPath);

echo "Device results report tests passed.\n";
