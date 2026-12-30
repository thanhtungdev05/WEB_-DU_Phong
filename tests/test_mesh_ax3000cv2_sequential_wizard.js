/**
 * tests/test_mesh_ax3000cv2_sequential_wizard.js
 * Contract test verifying the Live Sequential Validation Wizard for Bài 7 (LAB_AX3000CV2_07).
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');

// 1. Verify canvas.js exports window.studioState and notifyParentTopologyChanged
const canvasCode = fs.readFileSync(path.join(__dirname, '../js/mesh-lab/canvas.js'), 'utf8');
assert(canvasCode.includes('window.studioState = studioState;'), 'canvas.js must attach studioState to window');
assert(canvasCode.includes('function notifyParentTopologyChanged()'), 'canvas.js must define notifyParentTopologyChanged()');
assert(canvasCode.includes('FTC_CANVAS_TOPOLOGY_CHANGED'), 'canvas.js must post FTC_CANVAS_TOPOLOGY_CHANGED message');

// 2. Load devices/ax3000c/tooltips/bai7.js in mock environment
const bai7Code = fs.readFileSync(path.join(__dirname, '../devices/ax3000c/tooltips/bai7.js'), 'utf8');

// Assert NO sub-step numbering (no 1.1, 1.2, 2.1...)
assert(!bai7Code.includes('Bước 1.1'), 'Must not have Bước 1.1');
assert(!bai7Code.includes('Bước 1.2'), 'Must not have Bước 1.2');
assert(!bai7Code.includes('Bước 2.1'), 'Must not have Bước 2.1');
assert(!bai7Code.includes('Bước 2.5'), 'Must not have Bước 2.5');

// Assert FW 0.5.3 exact field labels support
assert(bai7Code.includes('Connection Type'), 'Must support Connection Type label for WAN Protocol');
assert(bai7Code.includes('Passphrase'), 'Must support Passphrase label for Wi-Fi Password');
assert(bai7Code.includes('Use separate SSID'), 'Must support Use separate SSID switch label');

const mockWindow = {
  TOOLTIPS_AX3000C: {},
  FTC_AX3000C: {
    o: nhan => `.el-form-item[data-ftc-nhan="${nhan}"] input`,
    nut: chu => `.el-main button[data-ftc-nut="${chu}"]`
  }
};

const fn = new Function('window', 'document', bai7Code);
fn(mockWindow, {});

const T = mockWindow.TOOLTIPS_AX3000C;
assert(typeof T.getMeshBai7LiveStep === 'function', 'getMeshBai7LiveStep must be exported');

// Mock DOM elements helper
function createMockDoc(hash, selectors) {
  return {
    location: { hash },
    querySelector: sel => {
      const parts = sel.split(',').map(s => s.trim());
      for (const p of parts) {
        if (selectors[p]) return selectors[p];
        const base = p.replace(/:not\([^)]*\)/g, '').trim();
        if (selectors[base]) return selectors[base];
      }
      return null;
    },
    querySelectorAll: sel => {
      const parts = sel.split(',').map(s => s.trim());
      const res = [];
      for (const p of parts) {
        if (selectors[p]) res.push(selectors[p]);
        const base = p.replace(/:not\([^)]*\)/g, '').trim();
        if (selectors[base]) res.push(selectors[base]);
      }
      return res;
    }
  };
}

// 3. Test Easymesh Phase
{
  // Outside easymesh page
  const docMenu = createMockDoc('#/network/lan', {});
  const resMenu = T.getMeshBai7LiveStep(docMenu, 'easymesh');
  assert.strictEqual(resMenu.length, 1);
  assert(resMenu[0].text.includes('Bước 4'), 'Should show Bước 4 menu step');

  // On easymesh, switch disabled
  const swOff = { classList: { contains: () => false }, querySelector: () => null };
  const docSwOff = createMockDoc('#/network/easymesh', {
    '.el-form-item[data-ftc-nhan="Enabled"] .el-switch': swOff
  });
  const resSwOff = T.getMeshBai7LiveStep(docSwOff, 'easymesh');
  assert.strictEqual(resSwOff.length, 1);
  assert(resSwOff[0].text.includes('Bước 5'), 'Should show Bước 5 Enabled switch');

  // Switch enabled, role Agent
  const swOn = { classList: { contains: c => c === 'is-checked' }, querySelector: () => null };
  const roleAgent = { value: 'Agent' };
  const docRoleAgent = createMockDoc('#/network/easymesh', {
    '.el-form-item[data-ftc-nhan="Enabled"] .el-switch': swOn,
    '.el-form-item[data-ftc-nhan="MeshRole"] input': roleAgent
  });
  const resRoleAgent = T.getMeshBai7LiveStep(docRoleAgent, 'easymesh');
  assert.strictEqual(resRoleAgent.length, 1);
  assert(resRoleAgent[0].text.includes('Bước 6'), 'Should show Bước 6 MeshRole Controller');

  // Role Controller -> Apply button
  const roleController = { value: 'Controller' };
  const docController = createMockDoc('#/network/easymesh', {
    '.el-form-item[data-ftc-nhan="Enabled"] .el-switch': swOn,
    '.el-form-item[data-ftc-nhan="MeshRole"] input': roleController
  });
  const resController = T.getMeshBai7LiveStep(docController, 'easymesh');
  assert.strictEqual(resController.length, 1);
  assert(resController[0].text.includes('Bước 7'), 'Should show Bước 7 Apply');
}

// 4. Test WAN PPPoE Phase (using 3-level menu Network -> WAN -> WAN and Connection Type)
{
  // Outside WAN page, Network closed -> Bước 8: Chọn Network
  const docWanMenu1 = createMockDoc('#/status/lanstatus', {});
  const resWanMenu1 = T.getMeshBai7LiveStep(docWanMenu1, 'wan');
  assert.strictEqual(resWanMenu1.length, 1);
  assert(resWanMenu1[0].text.includes('Bước 8'), 'Should show Bước 8 Chọn Network');
  assert(resWanMenu1[0].selector.includes('[data-ftc-menu="Network"]'), 'Should select Network menu');

  // Network opened, WAN submenu closed -> Bước 8: Chọn WAN (submenu)
  const docWanMenu2 = createMockDoc('#/status/lanstatus', {
    'li.el-submenu.is-opened > .el-submenu__title[data-ftc-menu="Network"]': {}
  });
  const resWanMenu2 = T.getMeshBai7LiveStep(docWanMenu2, 'wan');
  assert.strictEqual(resWanMenu2.length, 1);
  assert(resWanMenu2[0].text.includes('Bước 8'), 'Should show Bước 8 Chọn WAN submenu');

  // Network opened, WAN submenu opened -> Bước 8: Chọn WAN (leaf item)
  const docWanMenu3 = createMockDoc('#/status/lanstatus', {
    'li.el-submenu.is-opened > .el-submenu__title[data-ftc-menu="Network"]': {},
    'li.el-submenu.is-opened li.el-submenu.is-opened > .el-submenu__title[data-ftc-menu="WAN"]': {}
  });
  const resWanMenu3 = T.getMeshBai7LiveStep(docWanMenu3, 'wan');
  assert.strictEqual(resWanMenu3.length, 1);
  assert(resWanMenu3[0].text.includes('Bước 8'), 'Should show Bước 8 Chọn WAN leaf item');
  assert(resWanMenu3[0].selector.includes('li.el-menu-item[data-ftc-menu="WAN"]'), 'Should select WAN item');

  // Connection Type DHCP -> Bước 9
  const docProtoDhcp = createMockDoc('#/network/wan', {
    '.el-form-item[data-ftc-nhan="Connection Type"] input': { value: 'DHCP' }
  });
  const resProto = T.getMeshBai7LiveStep(docProtoDhcp, 'wan');
  assert.strictEqual(resProto.length, 1);
  assert(resProto[0].text.includes('Bước 9'), 'Should show Bước 9 Connection Type');

  // Username wrong -> Bước 10
  const docUserWrong = createMockDoc('#/network/wan', {
    '.el-form-item[data-ftc-nhan="Connection Type"] input': { value: 'PPPoE' },
    '.el-form-item[data-ftc-nhan="PPP Username"] input': { value: 'wrong-user' }
  });
  const resUser = T.getMeshBai7LiveStep(docUserWrong, 'wan');
  assert.strictEqual(resUser.length, 1);
  assert(resUser[0].text.includes('Bước 10'), 'Should show Bước 10 Username');

  // Password wrong -> Bước 11
  const docPassWrong = createMockDoc('#/network/wan', {
    '.el-form-item[data-ftc-nhan="Connection Type"] input': { value: 'PPPoE' },
    '.el-form-item[data-ftc-nhan="PPP Username"] input': { value: 'sgfdl-123456-789' },
    '.el-form-item[data-ftc-nhan="PPP Password"] input': { value: 'wrong-pass' }
  });
  const resPass = T.getMeshBai7LiveStep(docPassWrong, 'wan');
  assert.strictEqual(resPass.length, 1);
  assert(resPass[0].text.includes('Bước 11'), 'Should show Bước 11 Password');

  // All correct -> Bước 12 Apply
  const docWanOk = createMockDoc('#/network/wan', {
    '.el-form-item[data-ftc-nhan="Connection Type"] input': { value: 'PPPoE' },
    '.el-form-item[data-ftc-nhan="PPP Username"] input': { value: 'sgfdl-123456-789' },
    '.el-form-item[data-ftc-nhan="PPP Password"] input': { value: 'd123456' }
  });
  const resWanOk = T.getMeshBai7LiveStep(docWanOk, 'wan');
  assert.strictEqual(resWanOk.length, 1);
  assert(resWanOk[0].text.includes('Bước 12'), 'Should show Bước 12 Apply WAN');
}

// 5. Test Wi-Fi Roaming Phase (using Use separate SSID and Passphrase)
{
  // Separate SSID checked -> Bước 14
  const sepOn = { classList: { contains: c => c === 'is-checked' }, querySelector: () => null };
  const docSepOn = createMockDoc('#/network/wifi', {
    '.el-switch[data-ftc-cong-tac="Use separate SSID"]': sepOn
  });
  const resSep = T.getMeshBai7LiveStep(docSepOn, 'wifi');
  assert.strictEqual(resSep.length, 1);
  assert(resSep[0].text.includes('Bước 14'), 'Should show Bước 14 Separate SSID off');

  // Separate SSID off, SSID wrong -> Bước 15
  const sepOff = { classList: { contains: () => false }, querySelector: () => null };
  const docSsidWrong = createMockDoc('#/network/wifi', {
    '.el-switch[data-ftc-cong-tac="Use separate SSID"]': sepOff,
    '#pane-hostssid .el-form-item[data-ftc-nhan="SSID"] input': { value: 'Wrong-SSID' }
  });
  const resSsid = T.getMeshBai7LiveStep(docSsidWrong, 'wifi');
  assert.strictEqual(resSsid.length, 1);
  assert(resSsid[0].text.includes('Bước 15'), 'Should show Bước 15 SSID FPT Telecom');

  // SSID correct, Passphrase wrong -> Bước 16
  const docWifiPassWrong = createMockDoc('#/network/wifi', {
    '.el-switch[data-ftc-cong-tac="Use separate SSID"]': sepOff,
    '#pane-hostssid .el-form-item[data-ftc-nhan="SSID"] input': { value: 'FPT Telecom' },
    '#pane-hostssid .el-form-item[data-ftc-nhan="Passphrase"] input': { value: '123' }
  });
  const resWifiPass = T.getMeshBai7LiveStep(docWifiPassWrong, 'wifi');
  assert.strictEqual(resWifiPass.length, 1);
  assert(resWifiPass[0].text.includes('Bước 16'), 'Should show Bước 16 Passphrase fpt12345');

  // All Wi-Fi correct -> Bước 17 Apply
  const docWifiOk = createMockDoc('#/network/wifi', {
    '.el-switch[data-ftc-cong-tac="Use separate SSID"]': sepOff,
    '#pane-hostssid .el-form-item[data-ftc-nhan="SSID"] input': { value: 'FPT Telecom' },
    '#pane-hostssid .el-form-item[data-ftc-nhan="Passphrase"] input': { value: 'fpt12345' }
  });
  const resWifiOk = T.getMeshBai7LiveStep(docWifiOk, 'wifi');
  assert.strictEqual(resWifiOk.length, 1);
  assert(resWifiOk[0].text.includes('Bước 17'), 'Should show Bước 17 Apply Wi-Fi');
}

// 6. Test Topology & Submit Phase
{
  const docTopoMenu = createMockDoc('#/network/wifi', {
    'li.el-submenu.is-opened > .el-submenu__title[data-ftc-menu="Status"]': {}
  });
  const resTopoMenu = T.getMeshBai7LiveStep(docTopoMenu, 'topo');
  assert.strictEqual(resTopoMenu.length, 1);
  assert(resTopoMenu[0].text.includes('Bước 22'), 'Should show Bước 22 EasyMesh Topo submenu');
  assert(resTopoMenu[0].selector.includes('data-ftc-menu="EasyMesh Topo"'), 'Bước 22 selector must match exact capital-M EasyMesh Topo attribute');

  const docTopo = createMockDoc('#/status/easymeshtopo', {});
  const resTopo = T.getMeshBai7LiveStep(docTopo, 'topo');
  assert.strictEqual(resTopo.length, 1);
  assert(resTopo[0].text.includes('Bước 23'), 'Should show Bước 23 Submit');
  assert(resTopo[0].text.includes('Topology') || resTopo[0].text.includes('Agent'), 'Should guide checking Topology / Agent');
  assert(resTopo[0].selector.includes('#visTopology'), 'Bước 23 selector must target #visTopology on #/status/easymeshtopo');
}

// 7. Verify concise tooltip wording in app.js for Bài 7
const appCode = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
assert(appCode.includes('Bước 1: Kéo AX3000CV2 thứ 1 (Controller) lên Canvas'), 'app.js must have concise Bước 1');
assert(appCode.includes('Bước 2: Kéo tiếp AX3000CV2 thứ 2 (Agent) lên Canvas'), 'app.js must have concise Bước 2');
assert(appCode.includes('Bước 3: Double-click hoặc bấm ⚙️ Mở'), 'app.js must have concise Bước 3');
assert(appCode.includes('Bước 18: Bấm "⬅ Quay lại Sơ đồ Canvas"'), 'app.js must have concise Bước 18');
assert(appCode.includes('Bước 19: Bấm chọn "🔌 Nối Cáp Mạng"'), 'app.js must have concise Bước 19');
assert(appCode.includes('Bước 20: Chọn cổng LAN 1 trên Trạm chính'), 'app.js must have concise Bước 20');
assert(appCode.includes('Bước 21: Chọn cổng LAN 1 trên Trạm phụ'), 'app.js must have concise Bước 21');
assert(appCode.includes('Bước 22: Double-click hoặc bấm ⚙️ Mở kiểm tra Topology'), 'app.js must have concise Bước 22');
assert(appCode.includes('Nhập Username: admin'), 'app.js must have reactive Login Username step');
assert(appCode.includes('Nhập Password: admin'), 'app.js must have reactive Login Password step');
assert(appCode.includes('Bấm Login'), 'app.js must have reactive Login submit step');

// 8. Verify Wi-Fi SSID sync safety fixes in firmware-sync.js & app.js
const syncCode = fs.readFileSync(path.join(__dirname, '../js/mesh-lab/firmware-sync.js'), 'utf8');
assert(syncCode.includes("node.catalogKey === 'ax3000hv2' || node.catalogKey === 'ax3000c'"), 'firmware-sync.js must skip live typing auto-sync on ax3000c');
assert(syncCode.includes("t === 'checkbox' || t === 'radio'"), 'firmware-sync.js isButtonInput must exclude checkbox and radio from text input extraction');
assert(syncCode.includes("if (sNode.id !== syncSrcId)"), 'firmware-sync.js must not reload active controller node iframe during sync');
assert(appCode.replace(/\r\n/g, '\n').includes("const liveStep = window.TOOLTIPS_AX3000C.getMeshBai7LiveStep(doc, 'wifi');\n          if (Array.isArray(liveStep)) return liveStep;"), 'app.js must check Array.isArray for AX3000C wifi liveStep');

// 9. Verify real browser doc does not skip default-valued steps (Bước 5, Bước 9, Bước 14)
{
  const swOn = { classList: { contains: c => c === 'is-checked' }, querySelector: () => null, addEventListener: () => {} };
  const roleAgent = { value: 'Agent', addEventListener: () => {} };
  const realMeshDoc = Object.assign(createMockDoc('#/network/easymesh', {
    '.el-form-item[data-ftc-nhan="Enabled"] .el-switch': swOn,
    '.el-form-item[data-ftc-nhan="MeshRole"] input': roleAgent
  }), { addEventListener: () => {} });
  const r5 = T.getMeshBai7LiveStep(realMeshDoc, 'easymesh');
  assert.strictEqual(r5.length, 1);
  assert(r5[0].text.includes('Bước 5'), 'Real browser doc must show Bước 5 before confirm even when Enabled defaults to on');
  realMeshDoc._ftcCv2Step5Confirmed = true;
  const r6 = T.getMeshBai7LiveStep(realMeshDoc, 'easymesh');
  assert.strictEqual(r6.length, 1);
  assert(r6[0].text.includes('Bước 6'), 'After confirming Bước 5, must advance to Bước 6');

  const realWanDoc = Object.assign(createMockDoc('#/network/wan', {
    '.el-form-item[data-ftc-nhan="Connection Type"] input': { value: 'PPPoE' },
    '.el-form-item[data-ftc-nhan="PPP Username"] input': { value: '' }
  }), { addEventListener: () => {} });
  const r9 = T.getMeshBai7LiveStep(realWanDoc, 'wan');
  assert.strictEqual(r9.length, 1);
  assert(r9[0].text.includes('Bước 9'), 'Real browser doc must show Bước 9 before confirm even when Connection Type defaults to PPPoE');
  realWanDoc._ftcCv2Step9Confirmed = true;
  const r10 = T.getMeshBai7LiveStep(realWanDoc, 'wan');
  assert.strictEqual(r10.length, 1);
  assert(r10[0].text.includes('Bước 10'), 'After confirming Bước 9, must advance to Bước 10');

  const sepOff = { classList: { contains: () => false }, querySelector: () => null, addEventListener: () => {} };
  const realWifiDoc = Object.assign(createMockDoc('#/network/wifi', {
    '.el-switch[data-ftc-cong-tac="Use separate SSID"]': sepOff,
    '#pane-hostssid .el-form-item[data-ftc-nhan="SSID"] input': { value: 'FPT Telecom-0A91' }
  }), { addEventListener: () => {} });
  const r14 = T.getMeshBai7LiveStep(realWifiDoc, 'wifi');
  assert.strictEqual(r14.length, 1);
  assert(r14[0].text.includes('Bước 14'), 'Real browser doc must show Bước 14 before confirm even when Use separate SSID defaults to off');
  realWifiDoc._ftcCv2Step14Confirmed = true;
  const r15 = T.getMeshBai7LiveStep(realWifiDoc, 'wifi');
  assert.strictEqual(r15.length, 1);
  assert(r15[0].text.includes('Bước 15'), 'After confirming Bước 14, must advance to Bước 15');
}

// 10. Verify app.js does not use generic _hasClickedSaveInGuide to skip Wi-Fi steps
assert(appCode.includes('_ftcWifiStep2Saved'), 'app.js must use dedicated _ftcWifiStep2Saved flag so saving WAN does not skip Wi-Fi steps');
assert(appCode.includes('target.scrollIntoView'), 'app.js must auto-scroll offscreen targets into view on step transition');

// 11. Verify all 3 Mesh labs still show the "Double-click mở lại ... kiểm tra Topology" step after LAN1-LAN1 wiring even when g4Canvas.passed is already true
{
  const vm = require('vm');
  const startIdx = appCode.indexOf('function getMeshTopologyGuidePopupsForDoc(');
  const endIdx = appCode.indexOf('function getLessonPopupsForDoc(', startIdx);
  assert(startIdx !== -1 && endIdx !== -1, 'Must locate getMeshTopologyGuidePopupsForDoc in app.js');
  const fnSrc = appCode.slice(startIdx, endIdx);

  function testDoubleClickAfterWiring(lessonObj, expectedCanvasText, expectedSubmitText) {
    let hasPortalBtn = true;
    const mockWin = {
      _ftcTopoChecked: false,
      TOOLTIPS_AX3000C: {},
      TOOLTIPS_AX3000HV2: {},
      TOOLTIPS_AX3000S: {}
    };
    const mockDoc = {
      getElementById: id => (id === 'btn-submit-lab' && hasPortalBtn ? {} : null)
    };
    const ctx = {
      window: mockWin,
      document: mockDoc,
      isSimulatorLoginDocument: () => false
    };
    vm.createContext(ctx);
    vm.runInContext(fnSrc, ctx);

    const canvasWin = {
      _ftcTopoChecked: false,
      _sWifi5gSaved: true,
      studioState: {
        nodes: [
          { id: 'node-1', catalogKey: lessonObj.meshRequiredDevices[0], category: 'gateway' },
          { id: 'node-2', catalogKey: lessonObj.meshRequiredDevices[1], category: 'ap' }
        ],
        links: [
          { srcId: 'node-1', tgtId: 'node-2', srcPort: 'LAN1_1GE', tgtPort: 'LAN1_1GE' }
        ]
      },
      __lastGrading4Step: {
        passed: true,
        primary_mesh_saved: true,
        rules: [
          { id: 'step1_mesh_mode', passed: true },
          { id: 'step3_wiring', passed: true }
        ],
        details: [
          { id: 'step2_pppoe_user', passed: true },
          { id: 'step2_pppoe_pass', passed: true },
          { id: 'step2_wifi_ssid', passed: true },
          { id: 'step2_wifi_pass', passed: true }
        ]
      }
    };
    const canvasDoc = {
      defaultView: canvasWin,
      documentElement: { clientWidth: 1280 },
      getElementById: id => (id === 'net-canvas' ? {} : null),
      querySelectorAll: () => []
    };

    // Immediately after LAN1-LAN1 cable is plugged (g4.passed is true, _ftcTopoChecked is still false)
    const stepsBeforeCheck = ctx.getMeshTopologyGuidePopupsForDoc(lessonObj.deviceId, lessonObj, canvasDoc);
    assert.strictEqual(stepsBeforeCheck.length, 1, `${lessonObj.id} must show 1 double-click step after wiring`);
    assert.strictEqual(stepsBeforeCheck[0].text, expectedCanvasText, `${lessonObj.id} returned wrong post-wiring step`);

    // After KTV opens controller and views Mesh Topology (_ftcTopoChecked becomes true)
    mockWin._ftcTopoChecked = true;
    canvasWin._ftcTopoChecked = true;
    const portalDoc = { getElementById: id => (id === 'btn-submit-lab' ? {} : null) };
    const portalSubmitSteps = ctx.getMeshTopologyGuidePopupsForDoc(lessonObj.deviceId, lessonObj, portalDoc);
    assert.strictEqual(portalSubmitSteps.length, 1);
    assert(portalSubmitSteps[0].text.includes(expectedSubmitText), `${lessonObj.id} Portal submit step mismatch`);
    const embeddedCanvasAfterCheck = ctx.getMeshTopologyGuidePopupsForDoc(lessonObj.deviceId, lessonObj, canvasDoc);
    assert.strictEqual(embeddedCanvasAfterCheck.length, 0, `${lessonObj.id} embedded canvas must avoid duplicate submit tooltip`);

    // Standalone mesh-lab.html (no #btn-submit-lab) still shows grade tooltip
    hasPortalBtn = false;
    const standaloneAfterCheck = ctx.getMeshTopologyGuidePopupsForDoc(lessonObj.deviceId, lessonObj, canvasDoc);
    assert.strictEqual(standaloneAfterCheck.length, 1);
    assert(standaloneAfterCheck[0].text.includes(expectedSubmitText), `${lessonObj.id} standalone grade step mismatch`);
  }

  testDoubleClickAfterWiring(
    { id: 'LAB_AX3000CV2_07', deviceId: 'ax3000c', meshRequiredDevices: ['ax3000c', 'ax3000c'] },
    'Bước 22: Double-click hoặc bấm ⚙️ Mở kiểm tra Topology',
    'Bước 24'
  );
  testDoubleClickAfterWiring(
    { id: 'LAB_AX3000HV2_07', deviceId: 'ax3000hv2', meshRequiredDevices: ['ax3000hv2', 'ax3000c'] },
    'Bước 22: Double-click mở lại ONT AX3000HV2 kiểm tra Topology',
    'Bước 24'
  );
  testDoubleClickAfterWiring(
    { id: 'LAB_AX3000S_07', deviceId: 'ax3000s', meshRequiredDevices: ['ax3000s', 'ax3000s_ap'] },
    'Bước 26: Double-click mở lại ONT AX3000S kiểm tra Topology',
    'Bước 28'
  );
}

console.log('✅ ALL SEQUENTIAL WIZARD TESTS (WITH CONNECTION TYPE & PASSPHRASE FIXES) PASSED SUCCESSFULLY!');
