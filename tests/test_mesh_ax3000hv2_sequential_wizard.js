/**
 * tests/test_mesh_ax3000hv2_sequential_wizard.js
 * Contract test verifying the Live Sequential Validation Wizard for Bài 7 (LAB_AX3000HV2_07).
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');

// 1. Verify devices/ax3000hv2/lessons/bai7.js loads and registers LAB_AX3000HV2_07
const lessonCode = fs.readFileSync(path.join(__dirname, '../devices/ax3000hv2/lessons/bai7.js'), 'utf8');
const mockLessonWin = { DEVICE_AX3000HV2_LESSONS: [] };
const lessonFn = new Function('window', lessonCode);
lessonFn(mockLessonWin);

assert.strictEqual(mockLessonWin.DEVICE_AX3000HV2_LESSONS.length, 1);
const lesson = mockLessonWin.DEVICE_AX3000HV2_LESSONS[0];
assert.strictEqual(lesson.id, 'LAB_AX3000HV2_07');
assert.strictEqual(lesson.isMeshTopologyLab, true);
assert.strictEqual(lesson.meshLabScenario, 'p3_mesh_ax3000hv2');
assert.deepStrictEqual(lesson.meshRequiredDevices, ['ax3000hv2', 'ax3000c']);
assert(lesson.displayTitle.includes('Bài 7 - Cấu hình Mesh ONT AX3000HV2 với AX3000CV2'));
assert(typeof lesson.grading.customGrading === 'function');

// 2. Load devices/ax3000hv2/tooltips/bai7.js in mock environment
const bai7Code = fs.readFileSync(path.join(__dirname, '../devices/ax3000hv2/tooltips/bai7.js'), 'utf8');

// Assert NO sub-step numbering (no 1.1, 1.2, 2.1...)
assert(!bai7Code.includes('Bước 1.1'), 'Must not have Bước 1.1');
assert(!bai7Code.includes('Bước 1.2'), 'Must not have Bước 1.2');
assert(!bai7Code.includes('Bước 2.1'), 'Must not have Bước 2.1');
assert(!bai7Code.includes('Bước 2.5'), 'Must not have Bước 2.5');

const mockTooltipWin = {
  TOOLTIPS_AX3000HV2: {}
};
const tooltipFn = new Function('window', 'document', bai7Code);
tooltipFn(mockTooltipWin, {});

const T = mockTooltipWin.TOOLTIPS_AX3000HV2;
assert(typeof T.getMeshBai7LiveStep === 'function', 'getMeshBai7LiveStep must be exported');

// Mock DOM elements helper
function createMockDoc(url, selectors, opts = {}) {
  const isNav = Boolean(opts.isNav);
  const isHeader = Boolean(opts.isHeader);
  return {
    location: { pathname: url, search: '', hash: '' },
    getElementById: id => {
      if (isHeader && id === 'mainnavibar') return {};
      if (isNav && (id === 'MainMenu' || id === 'container')) return {};
      return selectors['#' + id] || null;
    },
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
  };
}

// 3. Test Header Frame (status.asp) Navigation
{
  // Header with Network not active (class "other")
  const netOther = { classList: { contains: c => c === 'current' ? false : true }, className: 'other' };
  const docHeaderNotActive = createMockDoc('/cgi-bin/status.asp', {
    'a[onclick*="change_basic"]': netOther
  }, { isHeader: true });

  const resH1 = T.getMeshBai7LiveStep(docHeaderNotActive, 'mesh');
  assert.strictEqual(resH1.length, 1);
  assert(resH1[0].text.includes('Bước 4'), 'Should show Bước 4 Network on Header');
  assert.strictEqual(resH1[0].position, 'top', 'Header tooltip must have position top to avoid 159px frame clipping');

  const resH2 = T.getMeshBai7LiveStep(docHeaderNotActive, 'wan');
  assert.strictEqual(resH2.length, 1);
  assert(resH2[0].text.includes('Bước 8'), 'Should show Bước 8 Network on Header');
  assert.strictEqual(resH2[0].position, 'top');

  const resH3 = T.getMeshBai7LiveStep(docHeaderNotActive, 'wifi');
  assert.strictEqual(resH3.length, 1);
  assert(resH3[0].text.includes('Bước 12'), 'Should show Bước 12 Network on Header');
  assert.strictEqual(resH3[0].position, 'top');

  const resH4 = T.getMeshBai7LiveStep(docHeaderNotActive, 'topo');
  assert.strictEqual(resH4.length, 1);
  assert(resH4[0].text.includes('Bước 22'), 'Should show Bước 22 Network on Header');
  assert.strictEqual(resH4[0].position, 'top');

  // Verify safe fallback query via #MainMenu a text without throwing DOMException
  const docHeaderByText = {
    location: { pathname: '/cgi-bin/status.asp', search: '', hash: '' },
    getElementById: id => (id === 'mainnavibar' ? {} : null),
    querySelector: () => null,
    querySelectorAll: sel => (sel === '#MainMenu a' ? [{ textContent: ' Network ', classList: { contains: () => false }, className: 'other' }] : [])
  };
  const resHText = T.getMeshBai7LiveStep(docHeaderByText, 'mesh');
  assert.strictEqual(resHText.length, 1);
  assert(resHText[0].text.includes('Bước 4'));
  assert.strictEqual(resHText[0].position, 'top');

  // Header with Network already active (class "current") -> should return empty (let nav/content guide)
  const netActive = { classList: { contains: c => c === 'current' }, className: 'current' };
  const docHeaderActive = createMockDoc('/cgi-bin/status.asp', {
    'a[onclick*="change_basic"]': netActive
  }, { isHeader: true });
  assert.strictEqual(T.getMeshBai7LiveStep(docHeaderActive, 'mesh').length, 0);
}

// 4. Test Navigation Frame (navigation-basic.asp)
{
  const docNavMesh = createMockDoc('/cgi-bin/navigation-basic.asp', {
    '#MainMenu a[href*="mesh_basic_setting.asp"]': {}
  }, { isNav: true });
  const resNavMesh = T.getMeshBai7LiveStep(docNavMesh, 'mesh');
  assert.strictEqual(resNavMesh.length, 1);
  assert(resNavMesh[0].text.includes('Bước 4'), 'Should show Bước 4 Chọn Mesh Setting');

  // Once Mesh Setting is clicked and has class .current, nav tooltip clears
  const docNavMeshActive = createMockDoc('/cgi-bin/navigation-basic.asp', {
    '#MainMenu a[href*="mesh_basic_setting.asp"]': { classList: { contains: c => c === 'current' }, className: 'current' }
  }, { isNav: true });
  assert.strictEqual(T.getMeshBai7LiveStep(docNavMeshActive, 'mesh').length, 0);

  const docNavWan = createMockDoc('/cgi-bin/navigation-basic.asp', {
    '#MainMenu a[href*="home_wan.asp"]': {}
  }, { isNav: true });
  const resNavWan = T.getMeshBai7LiveStep(docNavWan, 'wan');
  assert.strictEqual(resNavWan.length, 1);
  assert(resNavWan[0].text.includes('Bước 8'), 'Should show Bước 8 Chọn Internet');

  const docNavWifi = createMockDoc('/cgi-bin/navigation-basic.asp', {
    '#MainMenu a[href*="wifi_basic.asp"]': {}
  }, { isNav: true });
  const resNavWifi = T.getMeshBai7LiveStep(docNavWifi, 'wifi');
  assert.strictEqual(resNavWifi.length, 1);
  assert(resNavWifi[0].text.includes('Bước 12'), 'Should show Bước 12 Chọn Host SSID');

  const docNavTopo = createMockDoc('/cgi-bin/navigation-basic.asp', {
    '#MainMenu a[href*="mesh_topo.asp"]': {}
  }, { isNav: true });
  const resNavTopo = T.getMeshBai7LiveStep(docNavTopo, 'topo');
  assert.strictEqual(resNavTopo.length, 1);
  assert(resNavTopo[0].text.includes('Bước 22'), 'Should show Bước 22 Chọn Mesh Topology');
}

// 5. Test Mesh Setting Content Frame (mesh_basic_setting.asp)
{
  // Content frame, Enable radio unchecked -> Bước 5: Chọn Enable: Bật
  const docEnOff = createMockDoc('/cgi-bin/mesh_basic_setting.asp', {
    'input[name="mesh_active"]#enable_radio': { checked: false },
    '#enable_radio': { checked: false }
  });
  const resEnOff = T.getMeshBai7LiveStep(docEnOff, 'mesh');
  assert.strictEqual(resEnOff.length, 1);
  assert(resEnOff[0].text.includes('Bước 5'), 'Should show Bước 5 Bật Enable');

  // Enable radio checked, Role Controller unchecked -> Bước 6: Xác nhận Role Controller
  const docRoleOff = createMockDoc('/cgi-bin/mesh_basic_setting.asp', {
    'input[name="mesh_active"]#enable_radio': { checked: true },
    '#enable_radio': { checked: true },
    '#MeshStateValue': { textContent: 'Controller' }
  });
  docRoleOff._ftcMeshEnableClicked = true;
  const resRoleOff = T.getMeshBai7LiveStep(docRoleOff, 'mesh');
  assert.strictEqual(resRoleOff.length, 1);
  assert(resRoleOff[0].text.includes('Bước 6'), 'Should show Bước 6 Chọn Role Controller');

  // Both confirmed -> Bước 7: Bấm Save
  const docRoleOn = createMockDoc('/cgi-bin/mesh_basic_setting.asp', {
    'input[name="mesh_active"]#enable_radio': { checked: true },
    '#enable_radio': { checked: true },
    '#SaveBtn': {}
  });
  docRoleOn._ftcMeshEnableClicked = true;
  docRoleOn._ftcMeshRoleConfirmed = true;
  const resRoleOn = T.getMeshBai7LiveStep(docRoleOn, 'mesh');
  assert.strictEqual(resRoleOn.length, 1);
  assert(resRoleOn[0].text.includes('Bước 7'), 'Should show Bước 7 Bấm Save');
}

// 6. Test WAN PPPoE Content Frame (home_wan.asp)
{
  // Content frame, wrong username -> Bước 9: Nhập PPPoE Username
  const docUserWrong = createMockDoc('/cgi-bin/home_wan.asp', {
    'input[name="pppUserName"]': { value: 'wrong-user' },
    '#pppUserName': { value: 'wrong-user' }
  });
  const resUser = T.getMeshBai7LiveStep(docUserWrong, 'wan');
  assert.strictEqual(resUser.length, 1);
  assert(resUser[0].text.includes('Bước 9'), 'Should show Bước 9 Username');

  // Right username, wrong password -> Bước 10: Nhập PPPoE Password
  const docPassWrong = createMockDoc('/cgi-bin/home_wan.asp', {
    'input[name="pppUserName"]': { value: 'sgfdl-210208-218' },
    '#pppUserName': { value: 'sgfdl-210208-218' },
    'input[name="pppPassword"]': { value: 'wrong-pass' },
    '#pppPassword': { value: 'wrong-pass' }
  });
  const resPass = T.getMeshBai7LiveStep(docPassWrong, 'wan');
  assert.strictEqual(resPass.length, 1);
  assert(resPass[0].text.includes('Bước 10'), 'Should show Bước 10 Password');

  // All correct -> Bước 11: Bấm Save
  const docWanOk = createMockDoc('/cgi-bin/home_wan.asp', {
    'input[name="pppUserName"]': { value: 'sgfdl-210208-218' },
    '#pppUserName': { value: 'sgfdl-210208-218' },
    'input[name="pppPassword"]': { value: 'fpt12345' },
    '#pppPassword': { value: 'fpt12345' }
  });
  const resWanOk = T.getMeshBai7LiveStep(docWanOk, 'wan');
  assert.strictEqual(resWanOk.length, 1);
  assert(resWanOk[0].text.includes('Bước 11'), 'Should show Bước 11 Save WAN');
}

// 7. Test Wi-Fi Content Frame (wifi_basic.asp)
{
  // Content frame, wrong 2.4G SSID -> Bước 13
  const docSsid2Wrong = createMockDoc('/cgi-bin/wifi_basic.asp', {
    'input[name="ESSID"]': { value: 'wrong-ssid' }
  });
  const resSsid2 = T.getMeshBai7LiveStep(docSsid2Wrong, 'wifi');
  assert.strictEqual(resSsid2.length, 1);
  assert(resSsid2[0].text.includes('Bước 13'), 'Should show Bước 13 SSID 2.4G');

  // Right 2.4G SSID, wrong 2.4G Pass -> Bước 14
  const docPass2Wrong = createMockDoc('/cgi-bin/wifi_basic.asp', {
    'input[name="ESSID"]': { value: 'FPT Telecom' },
    'input[name="PreSharedKey"]': { value: '123' }
  });
  const resPass2 = T.getMeshBai7LiveStep(docPass2Wrong, 'wifi');
  assert.strictEqual(resPass2.length, 1);
  assert(resPass2[0].text.includes('Bước 14'), 'Should show Bước 14 Password 2.4G');

  // Right 2.4G, wrong 5G SSID -> Bước 15
  const docSsid5Wrong = createMockDoc('/cgi-bin/wifi_basic.asp', {
    'input[name="ESSID"]': { value: 'FPT Telecom' },
    'input[name="PreSharedKey"]': { value: 'fpt12345' },
    'input[name="ESSID_5g"]': { value: 'wrong-5g' }
  });
  const resSsid5 = T.getMeshBai7LiveStep(docSsid5Wrong, 'wifi');
  assert.strictEqual(resSsid5.length, 1);
  assert(resSsid5[0].text.includes('Bước 15'), 'Should show Bước 15 SSID 5G');

  // Right 5G SSID, wrong 5G Pass -> Bước 16
  const docPass5Wrong = createMockDoc('/cgi-bin/wifi_basic.asp', {
    'input[name="ESSID"]': { value: 'FPT Telecom' },
    'input[name="PreSharedKey"]': { value: 'fpt12345' },
    'input[name="ESSID_5g"]': { value: 'FPT Telecom' },
    'input[name="PreSharedKey_5g"]': { value: '123' }
  });
  const resPass5 = T.getMeshBai7LiveStep(docPass5Wrong, 'wifi');
  assert.strictEqual(resPass5.length, 1);
  assert(resPass5[0].text.includes('Bước 16'), 'Should show Bước 16 Password 5G');

  // All Wi-Fi correct -> Bước 17
  const docWifiOk = createMockDoc('/cgi-bin/wifi_basic.asp', {
    'input[name="ESSID"]': { value: 'FPT Telecom' },
    'input[name="PreSharedKey"]': { value: 'fpt12345' },
    'input[name="ESSID_5g"]': { value: 'FPT Telecom' },
    'input[name="PreSharedKey_5g"]': { value: 'fpt12345' }
  });
  const resWifiOk = T.getMeshBai7LiveStep(docWifiOk, 'wifi');
  assert.strictEqual(resWifiOk.length, 1);
  assert(resWifiOk[0].text.includes('Bước 17'), 'Should show Bước 17 Save Wi-Fi');
}

// 8. Test Topology Content Frame (mesh_topo.asp)
{
  const docTopo = createMockDoc('/cgi-bin/mesh_topo.asp', {
    '#topo_tree_div': {}
  });
  const resTopo = T.getMeshBai7LiveStep(docTopo, 'topo');
  assert.strictEqual(resTopo.length, 1);
  assert(resTopo[0].text.includes('Bước 23'), 'Should show Bước 23 Submit');
  assert(resTopo[0].selector.includes('#topo_tree_div'), 'Bước 23 selector must target visible #topo_tree_div on mesh_topo.asp');
}

// 9. Verify wording in app.js
const appCode = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
assert(appCode.includes('LAB_AX3000HV2_07'), 'app.js must handle LAB_AX3000HV2_07');
assert(appCode.includes('ONT AX3000HV2 (Controller)'), 'app.js must support ONT AX3000HV2 (Controller)');
assert(appCode.includes('AP AX3000CV2 (Agent)'), 'app.js must support AP AX3000CV2 (Agent)');
assert(appCode.includes('Bước 18: Bấm "⬅ Quay lại Sơ đồ Canvas"'), 'app.js must have Bước 18 back to canvas for AX3000HV2');
assert(appCode.includes('Bước 19: Bấm chọn "🔌 Nối Cáp Mạng"'), 'app.js must have Bước 19 wire tool for AX3000HV2');
assert(appCode.includes('Bước 20: Chọn cổng LAN 1 trên ONT AX3000HV2'), 'app.js must have Bước 20 port 1 on ONT');
assert(appCode.includes('Bước 21: Chọn cổng LAN 1 trên AP AX3000CV2'), 'app.js must have Bước 21 port 1 on AP');
assert(appCode.includes('Bước 22: Double-click mở lại ONT AX3000HV2 kiểm tra Topology'), 'app.js must have Bước 22 reopen ONT');
assert(appCode.includes('Thiết bị phụ AP AX3000CV2 (Mesh Agent)'), 'app.js must have AP AX3000CV2 helper tooltip');
assert(!/querySelector\([^)]*:contains\(/.test(bai7Code), 'bai7.js must not pass non-W3C :contains() directly to doc.querySelector');
assert(appCode.includes('primary_mesh_saved') && appCode.includes('_hv2MeshStep1Saved'), 'app.js must gate LAB_AX3000HV2_07 Step 1 on explicit Mesh Setting save');
assert(appCode.includes('if (Array.isArray(liveStep)) return liveStep;'), 'app.js must honor empty liveStep arrays without falling back to static multi-popup lists');

const fwSyncCode = fs.readFileSync(path.join(__dirname, '../js/mesh-lab/firmware-sync.js'), 'utf8');
assert(fwSyncCode.includes('refreshOpenAx3000cSpaIframe'), 'firmware-sync.js must live-refresh open AX3000CV2 SPA iframes after Mesh sync');
const meshMainCode = fs.readFileSync(path.join(__dirname, '../js/mesh-lab/main.js'), 'utf8');
assert(meshMainCode.includes("'/api/mesh-lab/reset'"), 'main.js must reset backend per-node state when opening embedded Portal Mesh lessons');

console.log('✅ ALL SEQUENTIAL WIZARD TESTS FOR AX3000HV2 PASSED SUCCESSFULLY!');
