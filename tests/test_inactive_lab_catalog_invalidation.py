import json
import os
import re
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class InactiveLabAndCacheInvalidationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.api = (ROOT / 'api' / 'index.php').read_text(encoding='utf-8')
        cls.training_classes = (ROOT / 'api' / 'lib' / 'training_classes.php').read_text(encoding='utf-8')
        cls.tracking_handler = (ROOT / 'api' / 'lib' / 'tracking_handler.php').read_text(encoding='utf-8')

    def test_php_syntax_valid(self):
        for rel in (
            'api/index.php',
            'api/lib/training_classes.php',
            'api/lib/tracking_handler.php',
        ):
            proc = subprocess.run(
                ['php', '-l', str(ROOT / rel)],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(proc.returncode, 0, msg=f'{rel}: {proc.stdout}\n{proc.stderr}')

    def test_dashboard_catalog_exposes_data_version(self):
        match = re.search(
            r"if \(\$action === 'catalog'\)(.*?)if \(\$action === 'technician-filter-options'\)",
            self.api,
            re.S,
        )
        self.assertIsNotNone(match)
        self.assertIn("'data_version' => dashboard_report_data_version($pdo)", match.group(1))

    def test_dashboard_all_filters_inactive_labs_and_devices(self):
        timer_match = re.search(
            r"FROM timer_sessions timer\s+JOIN lab_catalog active_lab.*?JOIN device_catalog active_device.*?\n",
            self.api,
            re.S,
        )
        self.assertIsNotNone(timer_match)
        self.assertIn('active_lab.is_active = TRUE', timer_match.group(0))
        self.assertIn('active_device.is_active = TRUE', timer_match.group(0))

        assign_match = re.search(
            r"WITH progress AS \(.*?FROM lab_assignments assignment.*?progress_users AS \(",
            self.api,
            re.S,
        )
        self.assertIsNotNone(assign_match)
        self.assertIn('AND lab.is_active = TRUE', assign_match.group(0))
        self.assertIn('AND device.is_active = TRUE', assign_match.group(0))

    def test_training_classes_queries_filter_inactive_labs_and_devices(self):
        personal = re.search(
            r"function training_class_personal_dashboard_payload\(.*?\n}\n",
            self.training_classes,
            re.S,
        )
        self.assertIsNotNone(personal)
        assign_section = re.search(
            r"FROM v_lab_assignment_progress progress.*?ORDER BY device\.sort_order",
            personal.group(0),
            re.S,
        )
        self.assertIsNotNone(assign_section)
        self.assertIn('AND lab.is_active = TRUE', assign_section.group(0))
        self.assertIn('AND device.is_active = TRUE', assign_section.group(0))

        detail = re.search(
            r"function training_class_detail\(.*?\n}\n",
            self.training_classes,
            re.S,
        )
        self.assertIsNotNone(detail)
        self.assertIn('AND lab.is_active = TRUE', detail.group(0))
        self.assertIn('AND device.is_active = TRUE', detail.group(0))

        cls_list = re.search(
            r"function training_class_list\(.*?\n}\n",
            self.training_classes,
            re.S,
        )
        self.assertIsNotNone(cls_list)
        self.assertIn('JOIN device_catalog device ON device.device_id = lab.device_id', cls_list.group(0))
        self.assertIn('AND lab.is_active = TRUE', cls_list.group(0))
        self.assertIn('AND device.is_active = TRUE', cls_list.group(0))

        add_members = re.search(
            r"function training_class_add_members\(.*?\n}\n",
            self.training_classes,
            re.S,
        )
        self.assertIsNotNone(add_members)
        self.assertIn('AND lab.is_active = TRUE', add_members.group(0))
        self.assertIn('AND device.is_active = TRUE', add_members.group(0))

        add_devices = re.search(
            r"function training_class_add_devices\(.*?\n}\n",
            self.training_classes,
            re.S,
        )
        self.assertIsNotNone(add_devices)
        self.assertGreaterEqual(add_devices.group(0).count('AND lab.is_active = TRUE'), 2)
        self.assertGreaterEqual(add_devices.group(0).count('AND device.is_active = TRUE'), 2)

        cls_update = re.search(
            r"function training_class_update\(.*?\n}\n",
            self.training_classes,
            re.S,
        )
        self.assertIsNotNone(cls_update)
        self.assertIn('AND lab.is_active = TRUE', cls_update.group(0))
        self.assertIn('AND device.is_active = TRUE', cls_update.group(0))

    def test_php_file_caches_invalidate_when_dashboard_revision_seq_changes(self):
        php_script = r"""
<?php
declare(strict_types=1);

$root = $argv[1];
require_once $root . '/api/lib/runtime.php';
require_once $root . '/api/lib/training_classes.php';
require_once $root . '/api/lib/tracking_handler.php';

class FakeStmt extends PDOStatement {
    private array $rows;
    public function __construct(array $rows) { $this->rows = $rows; }
    public function fetchAll(int $mode = PDO::FETCH_DEFAULT, mixed ...$args): array { return $this->rows; }
    public function fetchColumn(int $column = 0): mixed {
        if (!$this->rows) return false;
        $first = $this->rows[0];
        return is_array($first) ? reset($first) : $first;
    }
}

class FakePdo extends PDO {
    public string $revision = '100';
    public array $rows = [];
    public int $catalogQueries = 0;
    public function __construct() {}
    public function inTransaction(): bool { return false; }
    public function query(string $query, ?int $fetchMode = null, mixed ...$fetchModeArgs): PDOStatement|false {
        if (str_contains($query, 'dashboard_revision_seq')) {
            return new FakeStmt([[$this->revision]]);
        }
        $this->catalogQueries++;
        return new FakeStmt($this->rows);
    }
}

$cacheDir = rtrim(sys_get_temp_dir(), DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR . 'ftc-catalog-cache';
foreach (['learning_catalog.json', 'active_labs.json'] as $f) {
    $p = $cacheDir . DIRECTORY_SEPARATOR . $f;
    if (is_file($p)) @unlink($p);
}

$pdo = new FakePdo();
$pdo->rows = [
    ['device_id' => 'DEV_1', 'device_name' => 'Dev 1', 'model' => 'M1', 'lab_id' => 'LAB_1', 'lab_name' => 'Lab 1', 'sort_order' => 1],
    ['device_id' => 'DEV_1', 'device_name' => 'Dev 1', 'model' => 'M1', 'lab_id' => 'LAB_2', 'lab_name' => 'Lab 2', 'sort_order' => 2],
];

$firstLearning = training_class_learning_catalog($pdo, ['user_id' => 'u1']);
$firstTrackingHit = tracking_cached_lab_catalog_lookup($pdo, 'LAB_2');
// Same revision -> cache hit (no extra catalog queries)
$queriesAfterFirst = $pdo->catalogQueries;
$secondLearning = training_class_learning_catalog($pdo, ['user_id' => 'u1']);
$secondTrackingHit = tracking_cached_lab_catalog_lookup($pdo, 'LAB_2');
$queriesSameRev = $pdo->catalogQueries;

// Simulate DB deactivation of LAB_2 bumping dashboard_revision_seq
$pdo->revision = '101';
$pdo->rows = [
    ['device_id' => 'DEV_1', 'device_name' => 'Dev 1', 'model' => 'M1', 'lab_id' => 'LAB_1', 'lab_name' => 'Lab 1', 'sort_order' => 1],
];
$thirdLearning = training_class_learning_catalog($pdo, ['user_id' => 'u1']);
$thirdTrackingRemoved = tracking_cached_lab_catalog_lookup($pdo, 'LAB_2');
$thirdTrackingActive = tracking_cached_lab_catalog_lookup($pdo, 'LAB_1');

echo json_encode([
    'first_labs' => array_map(fn($l) => $l['lab_id'], $firstLearning[0]['labs'] ?? []),
    'first_tracking_found' => $firstTrackingHit !== null,
    'queries_after_first' => $queriesAfterFirst,
    'queries_same_rev' => $queriesSameRev,
    'third_labs' => array_map(fn($l) => $l['lab_id'], $thirdLearning[0]['labs'] ?? []),
    'third_tracking_removed' => $thirdTrackingRemoved,
    'third_tracking_active_found' => $thirdTrackingActive !== null,
]);
"""
        with tempfile.NamedTemporaryFile('w', suffix='.php', delete=False, encoding='utf-8') as f:
            f.write(php_script.lstrip())
            tmp_path = f.name
        try:
            proc = subprocess.run(
                ['php', tmp_path, str(ROOT)],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(proc.returncode, 0, msg=f'PHP failed: {proc.stdout}\n{proc.stderr}')
            result = json.loads(proc.stdout)
            self.assertEqual(result['first_labs'], ['LAB_1', 'LAB_2'])
            self.assertTrue(result['first_tracking_found'])
            self.assertEqual(result['queries_after_first'], result['queries_same_rev'])
            self.assertEqual(result['third_labs'], ['LAB_1'])
            self.assertIsNone(result['third_tracking_removed'])
            self.assertTrue(result['third_tracking_active_found'])
        finally:
            if os.path.exists(tmp_path):
                os.unlink(tmp_path)


if __name__ == '__main__':
    unittest.main()
