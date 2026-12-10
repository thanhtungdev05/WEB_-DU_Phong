/**
 * tests/test_mesh_ax3000hv2_bai8_sequential_wizard.js
 * Contract test verifying the Live Sequential Validation Wizard for Bài 8 (LAB_AX3000HV2_08).
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');

// 1. Verify devices/ax3000hv2/lessons/bai8.js registers LAB_AX3000HV2_08 cleanly
const bai7LessonCode = fs.readFileSync(path.join(__dirname, '../devices/ax3000hv2/lessons/bai7.js'), 'utf8');
const bai8LessonCode = fs.readFileSync(path.join(__dirname, '../devices/ax3000hv2/lessons/bai8.js'), 'utf8');
const mockLessonWin = { DEVICE_AX3000HV2_LESSONS: [] };
new Function('window', bai7LessonCode)(mockLessonWin);
new Function('window', bai8LessonCode)(mockLessonWin);

assert.strictEqual(mockLessonWin.DEVICE_AX3000HV2_LESSONS.length, 2);
const lesson7 = mockLessonWin.DEVICE_AX3000HV2_LESSONS[0];
const lesson8 = mockLessonWin.DEVICE_AX3000HV2_LESSONS[1];
assert.strictEqual(lesson7.id, 'LAB_AX3000HV2_07');
assert.strictEqual(lesson8.id, 'LAB_AX3000HV2_08');
assert.strictEqual(lesson8.isMeshTopologyLab, true);
assert.strictEqual(lesson8.meshLabScenario, 'p3_mesh_ax3000hv2_ap');
assert.deepStrictEqual(lesson8.meshRequiredDevices, ['ax3000hv2', 'ax3000s_ap']);
assert(lesson8.displayTitle.includes('Bài 8 - Cấu hình Mesh ONT AX3000HV2 với AP AX3000S'));
assert(lesson8.instructions[0].includes('assets/mesh_ax3000hv2_ap_ax3000s_diagram.jpg'));

// 2. Load bai7 + bai8 tooltips
const bai7Code = fs.readFileSync(path.join(__dirname, '../devices/ax3000hv2/tooltips/bai7.js'), 'utf8');
const bai8Code = fs.readFileSync(path.join(__dirname, '../devices/ax3000hv2/tooltips/bai8.js'), 'utf8');
const mockTooltipWin = { TOOLTIPS_AX3000HV2: {}, top: null, parent: null };
mockTooltipWin.top = mockTooltipWin;
new Function('window', 'document', bai7Code)(mockTooltipWin, {});
new Function('window', 'document', bai8Code)(mockTooltipWin, {});

const T = mockTooltipWin.TOOLTIPS_AX3000HV2;
assert(typeof T.getMeshBai8LiveStep === 'function', 'getMeshBai8LiveStep must be exported');

function createMockDoc(url, selectors, extra = {}) {
  return Object.assign({
    location: { href: url, pathname: url, search: '', hash: '' },
    getElementById: id => selectors['#' + id] || null,
    querySelector: sel => {
      const parts = sel.split(',').map(s => s.trim());
      for (const p of parts) {
        if (selectors[p]) return selectors[p];
      }
      return null;
    },
    querySelectorAll: sel => {
      const parts = sel.split(',').map(s => s.trim());
      const res = [];
      for (const p of parts) {
        if (selectors[p]) res.push(selectors[p]);
      }
      return res;
    }
  }, extra);
}

// 3. Test AP AX3000S phase ("ap_mesh") sequence
{
  // Step 20: Status / Home page -> click WLAN top tab
  const docStatus = createMockDoc('/cgi-bin/luci/admin/status/overview', {
    '#Sky_WLAN': { id: 'Sky_WLAN' }
  });
  const s20 = T.getMeshBai8LiveStep(docStatus, 'ap_mesh');
  assert.strictEqual(s20.length, 1);
  assert(s20[0].text.includes('Bước 20'), `Expected Bước 20, got: ${s20[0].text}`);

  // Step 21: Inside /admin/wlan -> click Mesh sidebar menu
  const docWlan = createMockDoc('/cgi-bin/luci/admin/wlan/wlangband/wlanBasicSetting2g', {
    '#Sky_WLAN': { id: 'Sky_WLAN' },
    '#Sky_Mesh': { id: 'Sky_Mesh', offsetParent: {} }
  });
  const s21 = T.getMeshBai8LiveStep(docWlan, 'ap_mesh');
  assert.strictEqual(s21.length, 1);
  assert(s21[0].text.includes('Bước 21'), `Expected Bước 21, got: ${s21[0].text}`);

  // Step 22 (Enable unchecked) -> toggle Mesh Enable
  const roleAuto = { value: '3', disabled: false, addEventListener: () => {} };
  const enOff = { checked: false, addEventListener: () => {} };
  const btnOk = { style: { display: '' }, addEventListener: (ev, cb) => { btnOk._cb = cb; } };
  const docMeshOff = createMockDoc('/cgi-bin/luci/admin/wlan/wlanmesh', {
    '#Frm_DeviceRole': roleAuto,
    '#Frm_MapEnableOn': enOff,
    '#btn_mesh_ok': btnOk
  });
  const s22a = T.getMeshBai8LiveStep(docMeshOff, 'ap_mesh');
  assert(s22a[0].text.includes('Mesh Enable'));

  // Step 22 (Enable checked, Role Auto) -> switch Role to Agent
  enOff.checked = true;
  const s22b = T.getMeshBai8LiveStep(docMeshOff, 'ap_mesh');
  assert.strictEqual(s22b.length, 1);
  assert(s22b[0].text.includes('Bước 22') && s22b[0].text.includes('Agent'));

  // Step 23 (Enable checked, Role = '2' Agent) -> click Save & Apply
  roleAuto.value = '2';
  const s23 = T.getMeshBai8LiveStep(docMeshOff, 'ap_mesh');
  assert.strictEqual(s23.length, 1);
  assert(s23[0].text.includes('Bước 23') && s23[0].text.includes('Save & Apply'));

  // Click Save & Apply -> sets _sApMeshStep1Saved and clears page step
  btnOk._cb();
  assert.strictEqual(mockTooltipWin._sApMeshStep1Saved, true);
  assert.strictEqual(T.getMeshBai8LiveStep(docMeshOff, 'ap_mesh').length, 0);
}

// 4. Test ONT AX3000HV2 topo delegation uses Bước 28
{
  const docTopo = createMockDoc('/cgi-bin/mesh_topo.asp', {
    '#topo_tree_div': {}
  });
  const s28 = T.getMeshBai8LiveStep(docTopo, 'topo');
  assert.strictEqual(s28.length, 1);
  assert(s28[0].text.includes('Bước 28'), `Expected Bước 28, got: ${s28[0].text}`);
}

console.log('ALL test_mesh_ax3000hv2_bai8_sequential_wizard PASSED');
