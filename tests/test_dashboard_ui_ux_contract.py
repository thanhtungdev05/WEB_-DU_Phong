import re
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


class DashboardUiUxContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = (ROOT / "dashboard-authen" / "index.html").read_text(encoding="utf-8")
        cls.pro_css = (ROOT / "dashboard-authen" / "css" / "dashboard-professional.css").read_text(encoding="utf-8")
        cls.js = (ROOT / "dashboard-authen" / "js" / "app.js").read_text(encoding="utf-8")

    def test_edit_modals_are_outside_main_and_hidden_by_default(self):
        main_end = self.html.index("</main>")
        for modal_id in ("rosterEditBackdrop", "directoryEditBackdrop"):
            modal_pos = self.html.index(f'id="{modal_id}"')
            self.assertGreater(
                modal_pos,
                main_end,
                f"{modal_id} must be rendered outside <main> to avoid stacking-context clipping.",
            )
            tag_match = re.search(rf'<div[^>]*id="{modal_id}"[^>]*>', self.html)
            self.assertIsNotNone(tag_match)
            self.assertIn("hidden", tag_match.group(0))

    def test_directory_toolbar_groups_filters_and_actions(self):
        self.assertIn('class="directory-toolbar-filters"', self.html)
        self.assertIn('class="directory-toolbar-actions"', self.html)

    def test_page_view_animation_does_not_trap_fixed_descendants(self):
        rule_match = re.search(r"\.dashboard-page-view:not\(\[hidden\]\)\s*\{([^}]+)\}", self.pro_css)
        self.assertIsNotNone(rule_match)
        body = rule_match.group(1)
        self.assertNotIn("both", body)
        self.assertNotIn("forwards", body)
        kf_match = re.search(r"@keyframes ui-view-in\s*\{(.*?)\n\}", self.pro_css, re.S)
        self.assertIsNotNone(kf_match)
        self.assertIn("transform: none;", kf_match.group(1))

    def test_shell_uses_overflow_clip_and_fixed_desktop_sidebar(self):
        self.assertRegex(self.pro_css, r"html\s*\{[^}]*overflow-x:\s*clip;")
        self.assertRegex(self.pro_css, r"body\s*\{[^}]*overflow-x:\s*clip;")
        self.assertRegex(
            self.pro_css,
            r"@media \(min-width: 961px\)\s*\{[^}]*\.sidebar,\s*\.page\.sidebar-collapsed \.sidebar,[^}]*position:\s*fixed;\s*inset:\s*0 auto 0 0;",
        )

    def test_modal_z_index_sits_above_topbar_and_sidebar_and_below_dropdown_popover(self):
        modal_rules = re.findall(r"\.sub-modal-backdrop,\s*\.report-export-backdrop\s*\{([^}]+)\}", self.pro_css)
        z_values = [int(m.group(1)) for body in modal_rules if (m := re.search(r"z-index:\s*(\d+)", body))]
        self.assertTrue(z_values, "Expected an explicit z-index for modal backdrops.")
        modal_z = z_values[-1]
        self.assertGreater(modal_z, 1000)
        self.assertLess(modal_z, 9500)

    def test_mobile_bottom_nav_allows_scrolling_all_tabs(self):
        mobile_block = self.pro_css.split("@media (max-width: 960px)", 1)[1].split("@media (max-width: 640px)", 1)[0]
        self.assertNotIn("grid-template-columns: repeat(5", mobile_block)
        self.assertIn("overflow-x: auto", mobile_block)

    def test_class_overview_table_allows_wrapped_headers_and_action_fit(self):
        self.assertIn("#classOverviewTable.class-overview-table thead th", self.pro_css)
        self.assertIn("white-space: normal !important;", self.pro_css)
        self.assertIn("#classOverviewTable.class-overview-table tbody td.class-overview-action-cell", self.pro_css)

    def test_edit_modal_overrides_legacy_fixed_height(self):
        rule = re.search(r"\.sub-modal-card\.roster-edit-card\s*\{([^}]+)\}", self.pro_css)
        self.assertIsNotNone(rule)
        self.assertIn("height: auto;", rule.group(1))

    def test_directory_edit_modal_traps_focus_and_handles_escape(self):
        idx = self.js.index("document.getElementById('directoryEditBackdrop')?.addEventListener('keydown'")
        snippet = self.js[idx:idx + 320]
        self.assertIn("event.key === 'Escape'", snippet)
        self.assertIn("closeDirectoryModal()", snippet)
        self.assertIn("trapDialogFocus(event, document.getElementById('directoryEditDialog'))", snippet)

    def test_directory_edit_modal_focuses_custom_select_trigger_and_syncs_values(self):
        start = self.js.index("function openDirectoryModal(")
        end = self.js.index("function closeDirectoryModal(", start)
        snippet = self.js[start:end]
        self.assertIn("searchable-sync", snippet)
        self.assertIn('[data-for-select="directoryEditBranchCode"] .searchable-select-trigger', snippet)
        self.assertIn("bodyEl.scrollTop = 0", snippet)

    def test_tables_fill_container_and_keep_actions_single_line(self):
        self.assertIn("min-width: max(100%, 760px);", self.pro_css)
        self.assertIn("min-width: max(100%, 860px);", self.pro_css)
        self.assertIn("min-width: max(100%, 920px);", self.pro_css)
        self.assertIn("min-width: max(100%, 780px);", self.pro_css)
        self.assertRegex(self.pro_css, r"\.table-action-group\s*\{[^}]*flex-wrap:\s*nowrap;")

    def test_desktop_brand_mark_hidden_rule_follows_base_definition(self):
        base_pos = self.pro_css.index(".app-main .brand-mark {")
        hide_match = re.search(
            r"@media \(min-width: 961px\)\s*\{\s*\.app-main \.brand-mark\s*\{\s*display:\s*none;\s*\}\s*\}",
            self.pro_css,
        )
        self.assertIsNotNone(hide_match)
        self.assertGreater(hide_match.start(), base_pos)

    def test_no_native_confirm_dialogs_remain_in_app_js(self):
        self.assertIsNone(re.search(r"\b(?:window\.)?confirm\s*\(", self.js))
        self.assertIn("function showConfirmDialog(", self.js)
        self.assertGreater(self.html.index('id="confirmActionBackdrop"'), self.html.index("</main>"))

    def test_no_raw_summary_emojis_remain_in_index_html(self):
        self.assertNotIn("👥", self.html)
        self.assertNotIn("💻", self.html)

    def test_dark_mode_covers_all_modals_forms_and_toolbars(self):
        for selector in (
            ':root[data-theme="dark"] .report-export-option',
            ':root[data-theme="dark"] .report-export-summary',
            ':root[data-theme="dark"] .report-export-file-preview',
            ':root[data-theme="dark"] .report-export-footer',
            ':root[data-theme="dark"] .upload-zone',
            ':root[data-theme="dark"] .class-summary-card',
            ':root[data-theme="dark"] .class-summary-chip',
            ':root[data-theme="dark"] .learner-table-toolbar',
            ':root[data-theme="dark"] .class-personnel-summary',
            ':root[data-theme="dark"] .sub-modal-item',
        ):
            self.assertIn(selector, self.pro_css)

    def test_numbered_pagination_helper_used_by_roster_and_directory(self):
        self.assertIn("function buildPaginationButtonsHtml(", self.js)
        self.assertIn("buildPaginationButtonsHtml(state.rosterPage, totalPages)", self.js)
        self.assertIn("buildPaginationButtonsHtml(state.directoryPage, totalPages, 'directory-page-btn')", self.js)

    def test_directory_uses_spinner_loading_state_and_consistent_copy(self):
        self.assertIn("table-state-spinner", self.js[self.js.index("async function loadDirectoryList"):self.js.index("fetchWithTimeout", self.js.index("async function loadDirectoryList"))])
        self.assertNotIn("Import Danh bạ", self.html)
        self.assertNotIn("Import Danh bạ", self.js)
        self.assertNotIn("tuỳ chọn", self.html)

    def test_directory_import_uses_dedicated_modal_outside_main(self):
        main_end = self.html.index("</main>")
        modal_pos = self.html.index('id="directoryImportBackdrop"')
        self.assertGreater(modal_pos, main_end)
        self.assertIn('/templates/Mau_Import_DanhBa_AdminCN.xlsx', self.html[modal_pos:])
        roster_start = self.html.index('id="rosterImportPanel"')
        roster_end = self.html.index('id="rosterHistoryPanel"')
        roster_panel = self.html[roster_start:roster_end]
        self.assertIn('/templates/Mau_Import_KTV.xlsx', roster_panel)
        self.assertIn('id="rosterOpenDirImportBtn"', roster_panel)
        self.assertIn('ktv_termination_skipped', self.js)
        self.assertIn('function openDirectoryImportModal()', self.js)
        self.assertIn('${API_BASE_URL}/directory/import', self.js)


if __name__ == "__main__":
    unittest.main()
