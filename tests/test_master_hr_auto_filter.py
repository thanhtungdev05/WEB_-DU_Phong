import json
import os
import pathlib
import re
import shutil
import subprocess
import unittest
import zipfile
from tempfile import TemporaryDirectory
from xml.sax.saxutils import escape as xml_escape


ROOT = pathlib.Path(__file__).resolve().parents[1]
PHP_BIN = os.environ.get("PHP_BIN") or shutil.which("php") or r"D:\XAMPP\php\php.exe"


def write_minimal_xlsx(path: pathlib.Path, rows: list[list[object]], sheet_name: str = "Sheet1") -> None:
    def col_letter(idx: int) -> str:
        out = ""
        n = idx + 1
        while n > 0:
            n, rem = divmod(n - 1, 26)
            out = chr(65 + rem) + out
        return out

    row_xml = []
    for r_idx, row in enumerate(rows, start=1):
        cells = []
        for c_idx, val in enumerate(row):
            ref = f"{col_letter(c_idx)}{r_idx}"
            if isinstance(val, bool):
                text = "TRUE" if val else "FALSE"
            elif val is None:
                text = ""
            else:
                text = str(val)
            cells.append(f'<c r="{ref}" t="inlineStr"><is><t>{xml_escape(text)}</t></is></c>')
        row_xml.append(f'<row r="{r_idx}">{"".join(cells)}</row>')

    sheet_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        f'<sheetData>{"".join(row_xml)}</sheetData>'
        "</worksheet>"
    )
    workbook_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        f'<sheets><sheet name="{xml_escape(sheet_name)}" sheetId="1" r:id="rId1"/></sheets>'
        "</workbook>"
    )
    rels_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
        "</Relationships>"
    )
    root_rels_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
        "</Relationships>"
    )
    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        "</Types>"
    )
    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", root_rels_xml)
        zf.writestr("xl/workbook.xml", workbook_xml)
        zf.writestr("xl/_rels/workbook.xml.rels", rels_xml)
        zf.writestr("xl/worksheets/sheet1.xml", sheet_xml)


def load_catalog_units_php_array() -> dict[str, dict[str, str]]:
    units: dict[str, dict[str, str]] = {}
    for mig in ("040_org_unit_catalog.sql", "066_soc_org_unit_catalog.sql"):
        sql = (ROOT / "api" / "migrations" / mig).read_text(encoding="utf-8")
        for unit_code, unit_name, region_code in re.findall(
            r"\('([A-Z0-9_]+)',\s*'([^']*)',\s*'([A-Z0-9_]+)'\)", sql
        ):
            units[unit_code] = {
                "unit_id": f"unit-{unit_code}",
                "unit_code": unit_code,
                "unit_name": unit_name,
                "region_id": f"reg-{region_code}",
                "region_code": region_code,
                "region_name": region_code,
                "dashboard_group": region_code,
            }
    return units


def run_php(code: str) -> dict:
    proc = subprocess.run(
        [PHP_BIN, "-r", code],
        cwd=ROOT,
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
    )
    if proc.returncode != 0:
        raise AssertionError(
            f"PHP failed (exit {proc.returncode}):\nSTDOUT:{proc.stdout}\nSTDERR:{proc.stderr}"
        )
    return json.loads(proc.stdout)


class MasterHrAutoFilterTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rbac_path = (ROOT / "api" / "lib" / "rbac.php").as_posix()
        cls.dir_path = (ROOT / "api" / "lib" / "branch_admin_directory.php").as_posix()
        cls.roster_path = (ROOT / "api" / "lib" / "ktv_roster_import.php").as_posix()
        cls.unit_cache = load_catalog_units_php_array()

    def test_job_title_classifier_rules(self):
        res = run_php(
            f"""
            require_once '{self.rbac_path}';
            require_once '{self.dir_path}';
            require_once '{self.roster_path}';
            echo json_encode([
                'empty_ktv' => ktv_roster_classify_job_title('', 'Ai Do', 'TINHNI', 'THN01', 'HN01'),
                'ktv_test_name' => ktv_roster_classify_job_title('CB Kỹ thuật', 'Nguyễn Văn Test', 'TINHNI', 'HNI001', 'HNI'),
                'ktv_home' => ktv_roster_classify_job_title('CB Hỗ trợ kỹ thuật tại nhà KH', 'Nguyen Van B', 'PNCHCM', 'PSG01', 'SG01'),
                'soc_monitor' => ktv_roster_classify_job_title('CB Điều hành giám sát', 'Tran C', 'SOC', 'SOCHT1', 'SOCHT1'),
                'soc_outside' => ktv_roster_classify_job_title('CB Điều hành giám sát', 'Tran C', 'TINHNI', 'THN01', 'HN01'),
                'admin_gd' => ktv_roster_classify_job_title('Giám đốc Chi nhánh', 'Le D', 'TINHNI', 'THN01', 'HN01'),
                'admin_ho' => ktv_roster_classify_job_title('Giám đốc', 'Le D', 'HO', 'HO', 'HO'),
                'sales_tp' => ktv_roster_classify_job_title('Trưởng phòng Kinh doanh', 'Pham E', 'TINHNI', 'THN01', 'HN01'),
                'collector_lead' => ktv_roster_classify_job_title('Đội trưởng Thu cước', 'Pham F', 'TINHNI', 'THN01', 'HN01'),
                'accounting' => ktv_roster_classify_job_title('Kế toán tổng hợp', 'Hoang G', 'TINHNI', 'THN01', 'HN01'),
                'test_title' => ktv_roster_classify_job_title('Nhân sự test', 'User X', 'TINHNI', 'THN01', 'HN01'),
            ]);
            """
        )

        self.assertTrue(res["empty_ktv"]["keep"])
        self.assertEqual(res["empty_ktv"]["role"], "KTV")

        self.assertTrue(res["ktv_test_name"]["keep"])
        self.assertEqual(res["ktv_test_name"]["role"], "KTV")

        self.assertTrue(res["ktv_home"]["keep"])
        self.assertEqual(res["ktv_home"]["role"], "KTV")

        self.assertTrue(res["soc_monitor"]["keep"])
        self.assertEqual(res["soc_monitor"]["role"], "KTV")

        self.assertFalse(res["soc_outside"]["keep"])
        self.assertEqual(res["soc_outside"]["category"], "unmatched_job_title")

        self.assertTrue(res["admin_gd"]["keep"])
        self.assertEqual(res["admin_gd"]["role"], "ADMIN_BRANCH")

        self.assertFalse(res["admin_ho"]["keep"])
        self.assertEqual(res["admin_ho"]["category"], "excluded_hq_admin")

        self.assertFalse(res["sales_tp"]["keep"])
        self.assertEqual(res["sales_tp"]["category"], "excluded_job_title")

        self.assertFalse(res["collector_lead"]["keep"])
        self.assertEqual(res["collector_lead"]["category"], "excluded_job_title")

        self.assertFalse(res["accounting"]["keep"])
        self.assertEqual(res["accounting"]["category"], "excluded_job_title")

        self.assertFalse(res["test_title"]["keep"])
        self.assertEqual(res["test_title"]["category"], "test_account")

    def test_master_hr_workbook_filters_all_company_rows_without_blocking(self):
        with TemporaryDirectory() as tmpdir:
            master_xlsx = pathlib.Path(tmpdir) / "FTEL_All_Staff_Master.xlsx"
            unit_cache_json = pathlib.Path(tmpdir) / "unit_cache.json"
            unit_cache_json.write_text(json.dumps(self.unit_cache), encoding="utf-8")

            # Master company export WITHOUT "Branch" and WITHOUT "Ghi chú xếp lớp",
            # PLUS unrelated HR columns (Phone, CCCD) and Vietnamese-style sheet name.
            rows = [
                [
                    "TT",
                    "Empl ID",
                    "Name",
                    "Email",
                    "Job Title (VN)",
                    "Parent Department",
                    "Child Department 1",
                    "Child Department 2",
                    "Số điện thoại",
                ],
                # --- Out-of-scope divisions (including malformed CTV ID & blank email: MUST skip, NOT error) ---
                [1, "CTV99", "CTV Sales Ngoai", "", "Cộng tác viên bán hàng", "FTEL", "IBB", "IBB01", "0900000001"],
                [2, "00010002", "Giam Doc Khoi", "gdho@fpt.com", "Giám đốc khối", "HO", "HO", "HO", "0900000002"],
                [3, "00010003", "Ky Thuat FTI", "ktfti@fpt.com", "CB Kỹ thuật hạ tầng", "FTI", "FTI01", "FTI01", "0900000003"],
                [4, "00010004", "Nhan Vien FPL", "fpl@fpt.com", "Chăm sóc khách hàng", "FPL", "FPL01", "FPL01", "0900000004"],
                # --- In TINHNI region, but org_unit NOT in org_units catalog ---
                [5, "00010005", "Van Phong HNI", "vphni@fpt.com", "CB Kỹ thuật TKBT", "TINHNI", "TINHO_VP", "TINHO_VP", "0900000005"],
                # --- Valid technical unit, but excluded office/sales/test titles ---
                [6, "00010006", "Truong Phong Sales", "tpsale@fpt.com", "Trưởng phòng Kinh doanh", "TINHNI", "THN01", "THN01", "0900000006"],
                [7, "00010007", "Ke Toan Chi Nhanh", "ktcn@fpt.com", "Kế toán tổng hợp", "PNCHCM", "PSG01", "PSG01", "0900000007"],
                [8, "00010008", "Hanh Chinh Nhan Su", "hcns@fpt.com", "CB Hành chính Nhân sự", "PNCHCM", "PSG01", "PSG01", "0900000008"],
                [9, "00010009", "Thu Cuoc", "thucuoc@fpt.com", "NV Thu cước", "TINHNI", "THN01", "THN01", "0900000009"],
                [10, "00010010", "Giao Dich Vien", "gdv@fpt.com", "Giao dịch viên", "TINHNI", "THN01", "THN01", "0900000010"],
                [11, "00010011", "Phap Ly", "phaply@fpt.com", "Chuyên viên Pháp chế", "PNCHCM", "PSG01", "PSG01", "0900000011"],
                [12, "00010012", "Account Test", "testacc@fpt.com", "Nhân sự test", "TINHNI", "THN01", "THN01", "0900000012"],
                # --- Valid ADMIN_BRANCH personnel (must be kept as ADMIN_BRANCH) ---
                [13, "00020001", "Nguyen Giam Doc", "gd.hn01@fpt.com", "Giám đốc Chi nhánh", "TINHNI", "THN01", "THN01", "0900000013"],
                [14, "00020002", "Tran Truong Phong", "tpkt.sg01@fpt.com", "Trưởng phòng KT", "PNCHCM", "PSG01", "PSG01", "0900000014"],
                [15, "00020003", "Le Doi Truong", "dt.hn01@fpt.com", "Đội trưởng TKBT", "TINHNI", "THN01", "THN01", "0900000015"],
                [16, "00020004", "Pham QL User", "qlu.sg01@fpt.com", "Quản lý User", "PNCHCM", "PSG01", "PSG01", "0900000016"],
                # --- Valid KTV & SOC personnel (must be kept as KTV, 6-digit ID zero-padded) ---
                [17, "229003", "Ha Quang Huy", "huyhq4@fpt.com", "CB Kỹ thuật TKBT", "TINHNI", "THN01", "THN01", "0900000017"],
                [18, "00030002", "KTV Tai Nha", "tainha@fpt.com", "CB Hỗ trợ kỹ thuật tại nhà KH", "PNCHCM", "PSG01", "PSG01", "0900000018"],
                [19, "00030003", "SOC Monitor", "socmon@fpt.com", "CB Điều hành giám sát", "SOC", "SOC", "SOCHT1", "0900000019"],
                [20, "00030004", "SOC Call", "soccall@fpt.com", "CB Hỗ trợ KH qua tổng đài", "SOC", "TSOC", "TSOCHT1", "0900000020"],
                [21, "00030005", "SOC Multi", "socmulti@fpt.com", "CB hỗ trợ KH đa kênh", "PSOC", "PSOCHT2", "PSOCHT2", "0900000021"],
                [22, "00030006", "SOC QL", "socql@fpt.com", "QL Hỗ trợ KH", "SOC", "SOCHT1", "SOCHT1", "0900000022"],
            ]
            write_minimal_xlsx(master_xlsx, rows, sheet_name="Tong_Nhan_Su_FTEL")

            res = run_php(
                f"""
                require_once '{self.rbac_path}';
                require_once '{self.dir_path}';
                require_once '{self.roster_path}';
                $unitCache = json_decode(file_get_contents('{unit_cache_json.as_posix()}'), true);
                $detected = directory_detect_xlsx_type('{master_xlsx.as_posix()}');
                $parsed = parse_ktv_roster_xlsx('{master_xlsx.as_posix()}', $unitCache);
                echo json_encode([
                    'detected' => $detected,
                    'parsed' => $parsed,
                ], JSON_UNESCAPED_UNICODE);
                """
            )

        self.assertEqual(res["detected"], "hr_roster")
        parsed = res["parsed"]
        self.assertEqual(parsed["errors"], [])
        self.assertEqual(parsed["scanned_rows"], 22)
        self.assertEqual(parsed["total_rows"], 10)
        self.assertEqual(parsed["skipped_rows"], 12)
        self.assertEqual(parsed["branch_admin_rows"], 4)
        self.assertEqual(parsed["ktv_rows"], 6)
        self.assertFalse(parsed["has_class_code_column"])

        kept_by_email = {r["email"]: r for r in parsed["rows"]}
        self.assertEqual(len(kept_by_email), 10)
        # Verify 6-digit Empl ID zero-padding + omitted class_code flag
        self.assertEqual(kept_by_email["huyhq4@fpt.com"]["employee_id"], "00229003")
        self.assertFalse(kept_by_email["huyhq4@fpt.com"]["_has_class_code"])
        self.assertEqual(kept_by_email["huyhq4@fpt.com"]["classified_role"], "KTV")
        # Verify Branch Admins kept & classified
        for admin_email in ("gd.hn01@fpt.com", "tpkt.sg01@fpt.com", "dt.hn01@fpt.com", "qlu.sg01@fpt.com"):
            self.assertEqual(kept_by_email[admin_email]["classified_role"], "ADMIN_BRANCH")
        # Verify skipped emails NOT present
        self.assertNotIn("tpsale@fpt.com", kept_by_email)
        self.assertNotIn("gdho@fpt.com", kept_by_email)
        self.assertNotIn("ktfti@fpt.com", kept_by_email)
        # Verify zero PII in filter_summary
        summary_blob = json.dumps(parsed["filter_summary"], ensure_ascii=False)
        for skipped_pii in ("tpsale@fpt.com", "CTV Sales Ngoai", "Truong Phong Sales", "0900000001"):
            self.assertNotIn(skipped_pii, summary_blob)

    def test_real_workbooks_keep_every_row(self):
        with TemporaryDirectory() as tmpdir:
            unit_cache_json = pathlib.Path(tmpdir) / "unit_cache.json"
            unit_cache_json.write_text(json.dumps(self.unit_cache), encoding="utf-8")

            ktv_wb = (ROOT / "Mau_Import_KTV (7).xlsx").as_posix()
            soc_wb = (ROOT / "Mau_Import_SOC.xlsx").as_posix()

            res = run_php(
                f"""
                require_once '{self.rbac_path}';
                require_once '{self.dir_path}';
                require_once '{self.roster_path}';
                $unitCache = json_decode(file_get_contents('{unit_cache_json.as_posix()}'), true);
                $ktv = parse_ktv_roster_xlsx('{ktv_wb}', $unitCache);
                $soc = parse_ktv_roster_xlsx('{soc_wb}', $unitCache);
                echo json_encode([
                    'ktv' => [
                        'errors' => $ktv['errors'],
                        'scanned' => $ktv['scanned_rows'],
                        'total' => $ktv['total_rows'],
                        'skipped' => $ktv['skipped_rows'],
                        'has_class_code' => $ktv['has_class_code_column'],
                    ],
                    'soc' => [
                        'errors' => $soc['errors'],
                        'scanned' => $soc['scanned_rows'],
                        'total' => $soc['total_rows'],
                        'skipped' => $soc['skipped_rows'],
                        'ktv_rows' => $soc['ktv_rows'],
                        'admin_rows' => $soc['branch_admin_rows'],
                    ],
                ], JSON_UNESCAPED_UNICODE);
                """
            )

        self.assertEqual(res["ktv"]["errors"], [])
        self.assertEqual(res["ktv"]["scanned"], 5719)
        self.assertEqual(res["ktv"]["total"], 5719)
        self.assertEqual(res["ktv"]["skipped"], 0)
        self.assertTrue(res["ktv"]["has_class_code"])

        self.assertEqual(res["soc"]["errors"], [])
        self.assertEqual(res["soc"]["scanned"], 266)
        self.assertEqual(res["soc"]["total"], 266)
        self.assertEqual(res["soc"]["skipped"], 0)
        self.assertEqual(res["soc"]["ktv_rows"], 266)
        self.assertEqual(res["soc"]["admin_rows"], 0)

    def test_sync_preserves_class_code_when_column_absent(self):
        roster_source = (ROOT / "api" / "lib" / "ktv_roster_import.php").read_text(encoding="utf-8")
        self.assertIn(
            "if ($existing && array_key_exists('_has_class_code', $row) && $row['_has_class_code'] === false) {",
            roster_source,
        )
        self.assertIn("$row['class_code'] = $existing['class_code'] ?? null;", roster_source)

        res = run_php(
            f"""
            require_once '{self.rbac_path}';
            require_once '{self.dir_path}';
            require_once '{self.roster_path}';
            $existing = [
                'email' => 'huyhq4@fpt.com',
                'display_name' => 'Ha Quang Huy',
                'employee_id' => '00229003',
                'job_title' => 'CB Kỹ thuật TKBT',
                'class_code' => 'FTEL_HN01_K1',
                'unit_id' => 'u1',
                'unit_code' => 'THN01',
                'unit_name' => 'THN01',
                'region_code' => 'TINHNI',
                'dashboard_region' => 'HNI',
                'region_id' => 'r1',
                'employee_source' => KTV_ROSTER_IMPORT_SOURCE,
                'role' => 'KTV',
            ];
            $row = [
                'email' => 'huyhq4@fpt.com',
                'display_name' => 'Ha Quang Huy',
                'employee_id' => '00229003',
                'job_title' => 'CB Kỹ thuật TKBT',
                'class_code' => null,
                '_has_class_code' => false,
            ];
            if ($row['_has_class_code'] === false) {{
                $row['class_code'] = $existing['class_code'];
            }}
            $unit = [
                'unit_id' => 'u1',
                'unit_code' => 'THN01',
                'unit_name' => 'THN01',
                'region_code' => 'TINHNI',
                'dashboard_group' => 'HNI',
                'region_name' => 'Hà Nội',
                'region_id' => 'r1',
            ];
            echo json_encode([
                'preserved_class' => $row['class_code'],
                'changes' => ktv_roster_field_changes($existing, $row, $unit, 'KTV'),
            ]);
            """
        )
        self.assertEqual(res["preserved_class"], "FTEL_HN01_K1")
        self.assertEqual(res["changes"], [])


if __name__ == "__main__":
    unittest.main()
