<?php
declare(strict_types=1);

/**
 * Script truy vấn READ-ONLY các chỉ số tổng hợp (Aggregate KPIs) từ Database dự án
 * tính đến thời điểm hiện tại (17/11/2026) để phục vụ Hồ sơ Sáng kiến FCU 2026.
 *
 * BẢO MẬT & AN TOÀN:
 * - Bật chế độ READ ONLY ngay trên phiên kết nối PostgreSQL.
 * - Tuyệt đối KHÔNG truy vấn hoặc in ra bất kỳ thông tin cá nhân nào (tên, email, mã NV) hay chuỗi kết nối.
 * - Sử dụng đúng hàm chuẩn dashboard_report_metric() và dashboard_report_monthly() của hệ thống.
 */

$root = dirname(__DIR__);
require_once $root . '/api/lib/runtime.php';
require_once $root . '/api/lib/dashboard_report.php';

load_app_environment($root);

$pdo = create_database_connection();
$pdo->exec('SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY');

$today = (new DateTimeImmutable('now', new DateTimeZone('Asia/Ho_Chi_Minh')))->format('Y-m-d');

// 1. Chỉ số tổng quan hệ thống (Bảng danh mục & quy mô dữ liệu)
$systemCounts = $pdo->query(<<<'SQL'
SELECT
    (SELECT COUNT(*) FROM device_catalog WHERE is_active = TRUE) AS active_devices,
    (SELECT COUNT(*) FROM device_catalog) AS total_devices,
    (SELECT COUNT(*) FROM lab_catalog WHERE is_active = TRUE) AS active_labs,
    (SELECT COUNT(*) FROM lab_catalog) AS total_labs,
    (SELECT COUNT(*) FROM users) AS total_users,
    (SELECT COUNT(*) FROM users WHERE is_terminated = FALSE AND role = 'KTV') AS active_ktv_users,
    (SELECT COUNT(*) FROM users WHERE last_login_at IS NOT NULL) AS logged_in_users,
    (SELECT COUNT(*) FROM regions WHERE is_active = TRUE) AS active_regions,
    (SELECT COUNT(*) FROM org_units WHERE is_active = TRUE) AS active_org_units,
    (SELECT COUNT(*) FROM curricula WHERE status = 'active') AS active_curricula,
    (SELECT COUNT(*) FROM training_classes WHERE is_mock = FALSE) AS real_training_classes,
    (SELECT COUNT(*) FROM training_classes WHERE is_mock = FALSE AND status IN ('planned', 'active')) AS active_training_classes,
    (SELECT COUNT(*) FROM class_enrollments WHERE is_mock = FALSE AND status = 'active') AS active_enrollments,
    (SELECT COUNT(*) FROM lab_assignments WHERE status <> 'waived') AS total_lab_assignments,
    (SELECT COUNT(*) FROM lab_assignments WHERE status = 'passed') AS passed_lab_assignments,
    (SELECT COUNT(*) FROM timer_sessions WHERE COALESCE(is_mock, FALSE) = FALSE) AS total_real_timer_sessions,
    (SELECT COUNT(*) FROM timer_sessions WHERE COALESCE(is_mock, FALSE) = FALSE AND mode IN ('Thực hành', 'practice')) AS total_real_practice_sessions,
    (SELECT COUNT(*) FROM timer_sessions WHERE COALESCE(is_mock, FALSE) = FALSE AND mode IN ('Hướng dẫn', 'guide')) AS total_real_guide_sessions,
    (SELECT MIN(COALESCE(started_at, finished_at, created_at)) FROM timer_sessions WHERE COALESCE(is_mock, FALSE) = FALSE) AS first_session_at,
    (SELECT MAX(COALESCE(finished_at, started_at, created_at)) FROM timer_sessions WHERE COALESCE(is_mock, FALSE) = FALSE) AS latest_session_at,
    ROUND((pg_database_size(current_database()) / 1024.0 / 1024.0)::numeric, 2) AS db_size_mb
SQL)->fetch(PDO::FETCH_ASSOC);

// 2. Chỉ số chuẩn hóa theo công thức Dashboard chính thức (dashboard_report_metric)
// - Toàn thời gian (All-time đến hiện tại)
$allTimeMetric = dashboard_report_metric($pdo, null, $today);
// - Quý 3/2026 (01/07/2026 -> 30/09/2026)
$q3Metric = dashboard_report_metric($pdo, '2026-07-01', '2026-09-30');
// - Quý 4/2026 tính đến hiện tại (01/10/2026 -> hiện tại)
$q4ToDateMetric = dashboard_report_metric($pdo, '2026-10-01', $today);
// - Từ 01/07/2026 đến hiện tại (Giai đoạn vận hành chuẩn hóa v2)
$sinceQ3Metric = dashboard_report_metric($pdo, '2026-07-01', $today);

// 3. Xu hướng theo từng tháng trong năm 2026
$monthly2026 = dashboard_report_monthly($pdo, 2026, 2026);

// 4. Phân bố lượt thực hành theo dòng thiết bị đang active (chỉ số lượng, không có dữ liệu cá nhân)
$deviceBreakdown = $pdo->query(<<<'SQL'
SELECT
    d.device_id,
    d.device_name,
    COUNT(l.lab_id) FILTER (WHERE l.is_active = TRUE) AS active_lab_count,
    (
        SELECT COUNT(*)
          FROM timer_sessions ts
         WHERE COALESCE(ts.is_mock, FALSE) = FALSE
           AND ts.status IN ('completed', 'failed')
           AND ts.device_id = d.device_id
           AND ts.mode IN ('Thực hành', 'practice')
    ) AS practice_sessions,
    (
        SELECT COUNT(*)
          FROM timer_sessions ts
         WHERE COALESCE(ts.is_mock, FALSE) = FALSE
           AND ts.status IN ('completed', 'failed')
           AND ts.device_id = d.device_id
           AND ts.mode IN ('Hướng dẫn', 'guide')
    ) AS guide_sessions
  FROM device_catalog d
  LEFT JOIN lab_catalog l ON l.device_id = d.device_id
 WHERE d.is_active = TRUE
 GROUP BY d.device_id, d.device_name, d.sort_order
 ORDER BY d.sort_order ASC, d.device_name ASC
SQL)->fetchAll(PDO::FETCH_ASSOC);

echo json_encode([
    'queried_at_date' => $today,
    'system_counts' => $systemCounts,
    'dashboard_metric_all_time' => $allTimeMetric,
    'dashboard_metric_since_q3_2026' => $sinceQ3Metric,
    'dashboard_metric_q3_2026' => $q3Metric,
    'dashboard_metric_q4_to_date' => $q4ToDateMetric,
    'monthly_2026' => $monthly2026,
    'device_breakdown' => $deviceBreakdown,
], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE) . PHP_EOL;
