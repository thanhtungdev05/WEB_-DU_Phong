import json
import os
import pathlib
import shutil
import subprocess
import unittest
import zipfile
from tempfile import TemporaryDirectory
from xml.sax.saxutils import escape as xml_escape


ROOT = pathlib.Path(__file__).resolve().parents[1]
PHP_BIN = os.environ.get("PHP_BIN") or shutil.which("php") or r"D:\XAMPP\php\php.exe"


def write_minimal_xlsx(path: pathlib.Path, rows: list[list[object]]) -> None:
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
        '</worksheet>'
    )
    workbook_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        '<sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets>'
        '</workbook>'
    )
    rels_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
        '</Relationships>'
    )
    root_rels_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
        '</Relationships>'
    )
    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        '</Types>'
    )
    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", root_rels_xml)
        zf.writestr("xl/workbook.xml", workbook_xml)
        zf.writestr("xl/_rels/workbook.xml.rels", rels_xml)
        zf.writestr("xl/worksheets/sheet1.xml", sheet_xml)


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


class BranchAdminDirectoryTests(unittest.TestCase):
    def test_migration_079_format_and_zero_pii(self):
        path = ROOT / "api" / "migrations" / "079_branch_admin_directory.sql"
        raw = path.read_bytes()
        self.assertNotIn(b"\r\n", raw, "Migration 079 must use Unix LF line endings only.")
        sql = raw.decode("utf-8")

        for expected in (
            "can_view_directory",
            "can_edit_directory",
            "branch_admin_directory",
            "uq_branch_admin_directory_email_branch",
            "idx_branch_admin_directory_branch_active",
            "idx_branch_admin_directory_user_id",
            "'directory_import', 'roster_import', 'manual'",
        ):
            self.assertIn(expected, sql)

        self.assertNotIn("@fpt", sql.lower())
        self.assertNotIn("@gmail", sql.lower())

    def test_rbac_directory_permissions_matrix(self):
        rbac_path = (ROOT / "api" / "lib" / "rbac.php").as_posix()
        data = run_php(
            f"""
            require_once '{rbac_path}';
            $out = [];
            foreach (rbac_canonical_roles() as $code => $def) {{
                $user = [
                    'user_id' => '00000000-0000-0000-0000-000000000001',
                    'email' => strtolower($code) . '@ftc.local',
                    'role' => $code,
                    'is_terminated' => false,
                    'is_access_blocked' => false,
                ];
                $out[$code] = [
                    'viewDirectory' => rbac_user_can($user, 'viewDirectory'),
                    'editDirectory' => rbac_user_can($user, 'editDirectory'),
                ];
            }}
            echo json_encode($out);
            """
        )
        self.assertEqual(data["SUPER_ADMIN"], {"viewDirectory": True, "editDirectory": True})
        self.assertEqual(data["ADMIN"], {"viewDirectory": True, "editDirectory": True})
        self.assertEqual(data["ADMIN_FTC"], {"viewDirectory": True, "editDirectory": False})
        self.assertEqual(data["ADMIN_BRANCH"], {"viewDirectory": False, "editDirectory": False})
        self.assertEqual(data["KTV"], {"viewDirectory": False, "editDirectory": False})

    def test_directory_title_normalization_and_unit_extraction(self):
        rbac_path = (ROOT / "api" / "lib" / "rbac.php").as_posix()
        dir_path = (ROOT / "api" / "lib" / "branch_admin_directory.php").as_posix()
        data = run_php(
            f"""
            require_once '{rbac_path}';
            require_once '{dir_path}';
            $titles = [
                'Giám Đốc' => directory_is_branch_admin_title('Giám Đốc'),
                'Phó giám đốc (Kn)' => directory_is_branch_admin_title("Pho\\u{{0301}} giám đốc (Kn)"),
                'Trưởng phòng KT DNI01 (tt)' => directory_is_branch_admin_title('Trưởng phòng KT DNI01 (tt)'),
                'Phó phòng TKBT 2 (tt)' => directory_is_branch_admin_title('Phó phòng TKBT 2 (tt)'),
                'Quản lý User' => directory_is_branch_admin_title('Quản lý User'),
                'Đội trưởng TKBT' => directory_is_branch_admin_title('Đội trưởng TKBT'),
                'Nhân sự test' => directory_is_branch_admin_title('Nhân sự test', 'Nhân sự test 2'),
                'Trưởng phòng test' => directory_is_branch_admin_title('Trưởng phòng', 'Nhân sự test dev'),
                'Kỹ thuật viên' => directory_is_branch_admin_title('Kỹ thuật viên triển khai'),
            ];
            $units = [
                'THN01USR1' => directory_extract_branch_code_from_unit('THN01USR1', 'TINHNI'),
                'PAGGUSR' => directory_extract_branch_code_from_unit('PAGGUSR', 'PNCTNB'),
                'PBDG01USR' => directory_extract_branch_code_from_unit('PBDG01USR', 'PNCTDDT'),
                'PDNI2USR' => directory_extract_branch_code_from_unit('PDNI2USR', 'PNCTDDT'),
                'PSG16USR' => directory_extract_branch_code_from_unit('PSG16USR', 'PNCHCM'),
                'TIN0402USR' => directory_extract_branch_code_from_unit('TIN0402USR', 'TINHNI'),
                'SOCDHMB' => directory_extract_branch_code_from_unit('SOCDHMB', 'SOC'),
            ];
            echo json_encode(['titles' => $titles, 'units' => $units]);
            """
        )
        t = data["titles"]
        self.assertTrue(t["Giám Đốc"])
        self.assertTrue(t["Phó giám đốc (Kn)"])
        self.assertTrue(t["Trưởng phòng KT DNI01 (tt)"])
        self.assertTrue(t["Phó phòng TKBT 2 (tt)"])
        self.assertTrue(t["Quản lý User"])
        self.assertTrue(t["Đội trưởng TKBT"])
        self.assertFalse(t["Nhân sự test"])
        self.assertFalse(t["Trưởng phòng test"])
        self.assertFalse(t["Kỹ thuật viên"])

        u = data["units"]
        self.assertEqual(u["THN01USR1"], "HN01")
        self.assertEqual(u["PAGGUSR"], "AGG")
        self.assertEqual(u["PBDG01USR"], "BDG")
        self.assertEqual(u["PDNI2USR"], "DNI")
        self.assertEqual(u["PSG16USR"], "SG16")
        self.assertEqual(u["TIN0402USR"], "TIN0402")
        self.assertEqual(u["SOCDHMB"], "SOCDHMB")

    def test_parse_branch_admin_directory_xlsx_skips_and_dedup(self):
        rbac_path = (ROOT / "api" / "lib" / "rbac.php").as_posix()
        dir_path = (ROOT / "api" / "lib" / "branch_admin_directory.php").as_posix()
        roster_path = (ROOT / "api" / "lib" / "ktv_roster_import.php").as_posix()

        with TemporaryDirectory() as tmpdir:
            xlsx_path = pathlib.Path(tmpdir) / "directory_sample.xlsx"
            write_minimal_xlsx(
                xlsx_path,
                [
                    ["ID", "Khu vực", "Họ tên", "Chức vụ", "Email", "isActive"],
                    [1, "HN01", "Nguyen Van A", "Giám Đốc", "a@example.test", True],
                    [2, "HO", "Test Account", "Nhân sự test", "test@example.test", True],
                    [3, "TINPNC", "Director TINPNC", "Giám Đốc", "tinpnc@example.test", True],
                    [4, "GLI", "Multi Branch", "Giám Đốc", "multi@example.test", True],
                    [5, "KTM", "Multi Branch", "Giám Đốc", "multi@example.test", True],
                    [6, "DNG", "Dup User", "Trưởng Phòng KT", "dup@example.test", False],
                    [7, "DNG", "Dup User", "Giám Đốc", "dup@example.test", True],
                    [8, "AGG", "Inactive Lead", "Đội trưởng TKBT", "off@example.test", False],
                ],
            )

            res = run_php(
                f"""
                require_once '{rbac_path}';
                require_once '{dir_path}';
                require_once '{roster_path}';
                $parsed = parse_branch_admin_directory_xlsx('{xlsx_path.as_posix()}');
                echo json_encode($parsed);
                """
            )

        self.assertEqual(res["errors"], [])
        self.assertEqual(len(res["skipped_excluded"]), 2)
        self.assertEqual(len(res["deduplicated"]), 1)
        rows = res["rows"]
        self.assertEqual(len(rows), 5)

        by_key = {(r["email"], r["branch_code"]): r for r in rows}
        self.assertIn(("multi@example.test", "GLI"), by_key)
        self.assertIn(("multi@example.test", "KTM"), by_key)
        self.assertTrue(by_key[("dup@example.test", "DNG")]["is_active"])
        self.assertFalse(by_key[("off@example.test", "AGG")]["is_active"])

    def test_directory_detect_xlsx_type_both_formats(self):
        rbac_path = (ROOT / "api" / "lib" / "rbac.php").as_posix()
        dir_path = (ROOT / "api" / "lib" / "branch_admin_directory.php").as_posix()
        roster_path = (ROOT / "api" / "lib" / "ktv_roster_import.php").as_posix()

        with TemporaryDirectory() as tmpdir:
            dir_xlsx = pathlib.Path(tmpdir) / "dir.xlsx"
            hr_xlsx = pathlib.Path(tmpdir) / "hr.xlsx"
            write_minimal_xlsx(dir_xlsx, [["ID", "Khu vực", "Họ tên", "Chức vụ", "Email", "isActive"]])
            write_minimal_xlsx(
                hr_xlsx,
                [["Empl ID", "Name", "Email", "Job Title (VN)", "Branch", "Parent Department", "Child Department 1", "Child Department 2", "Ghi chú xếp lớp"]],
            )
            detected = run_php(
                f"""
                require_once '{rbac_path}';
                require_once '{dir_path}';
                require_once '{roster_path}';
                echo json_encode([
                    'dir' => directory_detect_xlsx_type('{dir_xlsx.as_posix()}'),
                    'hr' => directory_detect_xlsx_type('{hr_xlsx.as_posix()}'),
                ]);
                """
            )
        self.assertEqual(detected["dir"], "branch_directory")
        self.assertEqual(detected["hr"], "hr_roster")

    def test_directory_ui_and_api_contracts(self):
        html = (ROOT / "dashboard-authen" / "index.html").read_text(encoding="utf-8")
        js = (ROOT / "dashboard-authen" / "js" / "app.js").read_text(encoding="utf-8")
        api = (ROOT / "api" / "index.php").read_text(encoding="utf-8")
        roster = (ROOT / "api" / "lib" / "ktv_roster_import.php").read_text(encoding="utf-8")

        for token in (
            'data-dashboard-view="directory"',
            'id="sidebarDirectoryLink"',
            'id="directoryGoImportBtn"',
            'id="directoryAddBtn"',
            'id="directoryEditBackdrop"',
            'id="directoryImportBackdrop"',
            'id="rosterOpenDirImportBtn"',
        ):
            self.assertIn(token, html)

        for token in (
            "perms.viewDirectory",
            "perms.editDirectory",
            "promoted_to_branch_admin",
            "protected_privileged",
            "initDirectory()",
        ):
            self.assertIn(token, js)

        runtime = (ROOT / "api" / "lib" / "runtime.php").read_text(encoding="utf-8")

        for token in (
            "handle_directory",
            "require_permission('viewDirectory'",
            "require_permission('editDirectory'",
            "'viewDirectory'",
            "'editDirectory'",
        ):
            self.assertIn(token, api)

        self.assertIn("'directory'", runtime)
        self.assertIn("DIRECTORY_PROTECTED_ROLES", roster)
        self.assertIn("directory_upsert_from_roster_entries", roster)
        self.assertIn("admin_only_preserve_ktv", roster)
        self.assertIn("$incomingKtvCount === 0 && $incomingAdminCount > 0", roster)

    def test_directory_template_and_ma_nv_header_detection(self):
        template_path = ROOT / "templates" / "Mau_Import_DanhBa_AdminCN.xlsx"
        self.assertTrue(template_path.is_file())
        rbac_path = (ROOT / "api" / "lib" / "rbac.php").as_posix()
        dir_path = (ROOT / "api" / "lib" / "branch_admin_directory.php").as_posix()
        roster_path = (ROOT / "api" / "lib" / "ktv_roster_import.php").as_posix()
        with TemporaryDirectory() as tmp:
            dir_ma_nv = pathlib.Path(tmp) / "dir_ma_nv.xlsx"
            write_minimal_xlsx(
                dir_ma_nv,
                [
                    ["Mã NV", "Chi nhánh", "Họ tên", "Job Title (VN)", "Email", "isActive"],
                    ["00123456", "HNI", "Nguyen Van A", "Giám đốc", "a@example.com", "1"],
                ],
            )
            detected = run_php(
                f"""
                require_once '{rbac_path}';
                require_once '{dir_path}';
                require_once '{roster_path}';
                $parsed = parse_branch_admin_directory_xlsx('{dir_ma_nv.as_posix()}', null);
                echo json_encode([
                    'template_type' => directory_detect_xlsx_type('{template_path.as_posix()}'),
                    'ma_nv_type' => directory_detect_xlsx_type('{dir_ma_nv.as_posix()}'),
                    'ma_nv_errors' => count($parsed['errors']),
                    'ma_nv_external_id' => $parsed['rows'][0]['external_id'] ?? null,
                ]);
                """
            )
        self.assertEqual(detected["template_type"], "branch_directory")
        self.assertEqual(detected["ma_nv_type"], "branch_directory")
        self.assertEqual(detected["ma_nv_errors"], 0)
        self.assertEqual(detected["ma_nv_external_id"], "00123456")


if __name__ == "__main__":
    unittest.main()
