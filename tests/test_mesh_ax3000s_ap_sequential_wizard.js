/**
 * tests/test_mesh_ax3000s_ap_sequential_wizard.js
 * Contract test verifying the 28-step Live Sequential Validation Wizard
 * for Bài 7 (LAB_AX3000S_07: ONT AX3000S + AP AX3000S).
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const rootDir = path.join(__dirname, '..');

// 1. Verify devices/ax3000s/lessons/bai7.js & catalog entry ax3000s_ap
const lessonCode = fs.readFileSync(path.join(rootDir, 'devices/ax3000s/lessons/bai7.js'), 'utf8');
const mockLessonWin = { DEVICE_AX3000S_LESSONS: [] };
new Function('window', lessonCode)(mockLessonWin);

assert.strictEqual(mockLessonWin.DEVICE_AX3000S_LESSONS.length, 1);
const lesson = mockLessonWin.DEVICE_AX3000S_LESSONS[0];
assert.strictEqual(lesson.id, 'LAB_AX3000S_07');
assert.strictEqual(lesson.isMeshTopologyLab, true);
assert.strictEqual(lesson.meshLabScenario, 'p3_mesh_ax3000s_ap');
assert.deepStrictEqual(lesson.meshRequiredDevices, ['ax3000s', 'ax3000s_ap']);
assert(lesson.displayTitle.includes('Bài 7 - Cấu hình Mesh ONT AX3000S với AP AX3000S'));
assert(typeof lesson.grading.customGrading === 'function');
assert(fs.existsSync(path.join(rootDir, 'assets/mesh_ax3000s_ap_diagram.jpg')));

const catalogCode = fs.readFileSync(path.join(rootDir, 'js/mesh-lab/catalog.js'), 'utf8');
assert(catalogCode.includes("'ax3000s_ap':"), 'catalog.js must register ax3000s_ap');
assert(catalogCode.includes("model: 'AP AX3000S'"), 'catalog.js ax3000s_ap model must be AP AX3000S');
assert(catalogCode.includes('/assets/devices/ax3000s.png'), 'ax3000s_ap must use the white 5-antenna ax3000s image');

const appCode = fs.readFileSync(path.join(rootDir, 'app.js'), 'utf8');
assert(appCode.includes("lesson.id === 'LAB_AX3000S_07'"), 'app.js must handle LAB_AX3000S_07');

// 2. Load bai7.js + bai8.js tooltips together (as portal.html does)
const bai7Code = fs.readFileSync(path.join(rootDir, 'devices/ax3000s/tooltips/bai7.js'), 'utf8');
const bai8Code = fs.readFileSync(path.join(rootDir, 'devices/ax3000s/tooltips/bai8.js'), 'utf8');
const mockWin = { TOOLTIPS_AX3000S: {}, postMessage: () => {} };
mockWin.top = mockWin;
mockWin.parent = mockWin;
new Function('window', 'document', bai7Code)(mockWin, {});
new Function('window', 'document', bai8Code)(mockWin, {});

const T = mockWin.TOOLTIPS_AX3000S;
assert(typeof T.getMeshBai7LiveStep === 'function', 'getMeshBai7LiveStep must be exported');
assert(Array.isArray(T.LAB_AX3000S_07_AP) && T.LAB_AX3000S_07_AP.length > 0);

// 3. Verify Canvas Wizard Steps 1, 2, 3, 22, 23, 24, 25, 26, 28 via app.js VM
const guideCtx = {
  window: {
    TOOLTIPS_AX3000S: mockWin.TOOLTIPS_AX3000S,
    _sMeshStep1Saved: false,
    _sWanStep2Saved: false,
    _sWifi2gSaved: false,
    _sWifi5gSaved: false,
    _ftcWifiStep2Saved: false,
    _ftcTopoChecked: false
  },
  document: { getElementById: () => ({}) },
  navigator: { userAgent: 'node' },
  location: { origin: 'http://127.0.0.1:8080', pathname: '/portal.html', search: '' },
  DEVICES: [],
  TOOLTIPS_AX3000C: {},
  deviceIframe: null,
  currentMode: 'guide',
  currentDeviceId: 'ax3000s',
  currentLessonId: 'LAB_AX3000S_07',
  isSimulatorLoginDocument: () => false,
  URLSearchParams: URLSearchParams,
  console: console,
  setTimeout: setTimeout,
  clearTimeout: clearTimeout
};
guideCtx.window.top = guideCtx.window;
guideCtx.window.parent = guideCtx.window;

const fnStart = appCode.indexOf('  function getMeshTopologyGuidePopupsForDoc(deviceId, lesson, doc)');
const fnEnd = appCode.indexOf('  function getLessonPopupsForDoc(deviceId, lesson, doc)');
assert(fnStart > 0 && fnEnd > fnStart, 'Could not locate getMeshTopologyGuidePopupsForDoc');
vm.runInNewContext(appCode.slice(fnStart, fnEnd), guideCtx);

const canvasState = {
  nodes: [],
  links: [],
  currentTool: 'select',
  wireStartNodeId: null
};
function makeCanvasDoc(winOpen) {
  return {
    defaultView: { studioState: canvasState, __lastGrading4Step: null },
    documentElement: { clientWidth: 1280 },
    getElementById: (id) => {
      if (id === 'net-canvas') return { id: 'net-canvas' };
      if (id === 'cisco-device-window') return winOpen ? { style: { display: 'flex' }, classList: { contains: () => false } } : null;
      if (id === 'tab-btn-webgui') return { classList: { contains: () => true } };
      return null;
    },
    querySelector: () => null,
    querySelectorAll: () => []
  };
}

// Step 1: drag ONT AX3000S
let r = guideCtx.getMeshTopologyGuidePopupsForDoc('ax3000s', lesson, makeCanvasDoc(false));
assert(r[0].text.includes('Bước 1: Kéo ONT AX3000S (Controller) lên Canvas'));

// Step 2: drag AP AX3000S
canvasState.nodes.push({ id: 'n1', catalogKey: 'ax3000s', category: 'gateway' });
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ax3000s', lesson, makeCanvasDoc(false));
assert(r[0].text.includes('Bước 2: Kéo tiếp AP AX3000S (Agent) lên Canvas'));

// Step 3: open ONT AX3000S
canvasState.nodes.push({ id: 'n2', catalogKey: 'ax3000s_ap', category: 'ap' });
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ax3000s', lesson, makeCanvasDoc(false));
assert(r[0].text.includes('Bước 3: Double-click hoặc bấm ⚙️ Mở trên ONT AX3000S'));

// Opening AP AX3000S Web GUI shows Agent Auto notice
const apDoc = {
  location: { href: 'http://127.0.0.1:8080/mesh-node/n2/sim_ax3000s_ap/cgi-bin/luci/admin/wlan/wlanmesh' },
  getElementById: () => null,
  querySelector: () => null
};
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ax3000s', lesson, apDoc);
assert(r[0].text.includes('Thiết bị phụ AP AX3000S (Mesh Agent mặc định Auto)'));
assert(r[0].selector.includes('.layer1-menu'), 'AP AX3000S tooltip must target real AP DOM selector');

// Hidden #ID_MeshAgentTip inside ONT AX3000S wlanMesh must NOT be misclassified as AP AX3000S (Steps 5..7 & 27)
const ontMeshDoc = {
  location: { href: 'http://127.0.0.1:8080/mesh-node/n1/sim_ax3000s/app.html' },
  defaultView: { oldpath: 'wlanMesh' },
  getElementById: (id) => {
    if (id === 'ID_MeshAgentTip') return { id: 'ID_MeshAgentTip', style: { display: 'none' } };
    if (id === 'btn_mesh_ok') return { id: 'btn_mesh_ok', addEventListener: () => {} };
    if (id === 'Frm_MapEnableOn') return { id: 'Frm_MapEnableOn', checked: false };
    return null;
  },
  querySelector: (sel) => {
    if (sel.includes('Frm_MapEnableOn')) return { id: 'Frm_MapEnableOn', checked: false };
    if (sel.includes('btn_mesh_ok')) return { id: 'btn_mesh_ok', addEventListener: () => {} };
    return null;
  }
};
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ax3000s', lesson, ontMeshDoc);
assert(r[0].text.includes('Bước 5: Bật Mesh Enable'), 'ONT wlanMesh must show Step 5 even with hidden #ID_MeshAgentTip');

// Saving only 2.4G must NOT skip 5G (Bước 18..21) even if grading details mark wifi ssid/pass passed
guideCtx.window._sMeshStep1Saved = true;
guideCtx.window._sWanStep2Saved = true;
guideCtx.window._sWifi2gSaved = true;
mockWin._sWifi2gSaved = true;
const ont2gAfterSaveDoc = {
  location: { href: 'http://127.0.0.1:8080/mesh-node/n1/sim_ax3000s/app.html' },
  defaultView: {
    oldpath: 'wlanBasicSetting2g',
    __lastGrading4Step: {
      rules: [{ id: 'step1_mesh_mode', passed: true }],
      details: [
        { id: 'step2_pppoe_user', passed: true },
        { id: 'step2_pppoe_pass', passed: true },
        { id: 'step2_wifi_ssid', passed: true },
        { id: 'step2_wifi_pass', passed: true }
      ]
    }
  },
  getElementById: (id) => {
    if (id === 'layer2-ul-wlan') return { id: 'layer2-ul-wlan', style: { display: 'block' } };
    if (id === 'Txt_SSID') return { id: 'Txt_SSID', value: 'FPT Telecom' };
    return null;
  },
  querySelector: (sel) => {
    if (sel.includes('#layer2-leaf-wlanaband > .dt')) return { getBoundingClientRect: () => ({ width: 120, height: 28 }) };
    return null;
  }
};
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ax3000s', lesson, ont2gAfterSaveDoc);
assert(r[0].text.includes('Bước 18: Chọn mục "WLAN 5G"'), 'Must show Step 18 (5G) before 5G is saved');

// After ONT config done (5G saved) -> Steps 22..28; CSS-hidden #cpt-port-popup (style.display === "") must NOT hide Step 23
mockWin._sWifi5gSaved = true;
mockWin._ftcWifiStep2Saved = true;
guideCtx.window._sWifi5gSaved = true;
guideCtx.window._ftcWifiStep2Saved = true;

r = guideCtx.getMeshTopologyGuidePopupsForDoc('ax3000s', lesson, makeCanvasDoc(true));
assert(r[0].text.includes('Bước 22: Bấm "⬅ Sơ đồ Canvas"'));

const canvasWithCssHiddenPopup = makeCanvasDoc(false);
const origGetById = canvasWithCssHiddenPopup.getElementById;
canvasWithCssHiddenPopup.getElementById = (id) => {
  if (id === 'cpt-port-popup') return { id: 'cpt-port-popup', style: { display: '' }, offsetParent: null };
  return origGetById(id);
};
canvasWithCssHiddenPopup.defaultView.getComputedStyle = () => ({ display: 'none' });
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ax3000s', lesson, canvasWithCssHiddenPopup);
assert(r[0].text.includes('Bước 23: Bấm chọn "🔌 Nối Cáp Mạng"'), 'CSS-hidden cpt-port-popup must not suppress Step 23');

canvasState.currentTool = 'wire';
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ax3000s', lesson, makeCanvasDoc(false));
assert(r[0].text.includes('Bước 24: Chọn cổng LAN 1 trên ONT AX3000S'));

canvasState.wireStartNodeId = 'n1';
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ax3000s', lesson, makeCanvasDoc(false));
assert(r[0].text.includes('Bước 25: Chọn cổng LAN 1 trên AP AX3000S'));

canvasState.links.push({ srcId: 'n1', srcPort: 'LAN1_1GE', tgtId: 'n2', tgtPort: 'LAN1_1GE' });
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ax3000s', lesson, makeCanvasDoc(false));
assert(r[0].text.includes('Bước 26: Double-click mở lại ONT AX3000S kiểm tra Topology'));

guideCtx.window._ftcTopoChecked = true;
const portalDoc = { getElementById: (id) => (id === 'btn-submit-lab' ? { id: 'btn-submit-lab' } : null) };
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ax3000s', lesson, portalDoc);
assert(r[0].text.includes('Bước 28: Bấm nút "Nộp bài & Chấm điểm"'));

console.log('ALL 28-STEP SEQUENTIAL WIZARD TESTS FOR LAB_AX3000S_07 PASSED!');
