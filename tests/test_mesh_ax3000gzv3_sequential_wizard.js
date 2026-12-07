/**
 * tests/test_mesh_ax3000gzv3_sequential_wizard.js
 * Comprehensive contract test verifying the 24-step Live Sequential Validation Wizard
 * for Bài 7 (LAB_AX3000GZV3_07: ONT AX3000GZV3 + AP AX3000CV2).
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const rootDir = path.join(__dirname, '..');

// 1. Verify devices/ax3000gzv3/lessons/bai7.js loads and registers LAB_AX3000GZV3_07
const lessonCode = fs.readFileSync(path.join(rootDir, 'devices/ax3000gzv3/lessons/bai7.js'), 'utf8');
const mockLessonWin = { DEVICE_AX3000GZV3_LESSONS: [] };
new Function('window', lessonCode)(mockLessonWin);

assert.strictEqual(mockLessonWin.DEVICE_AX3000GZV3_LESSONS.length, 1);
const lesson = mockLessonWin.DEVICE_AX3000GZV3_LESSONS[0];
assert.strictEqual(lesson.id, 'LAB_AX3000GZV3_07');
assert.strictEqual(lesson.isMeshTopologyLab, true);
assert.strictEqual(lesson.meshLabScenario, 'p3_mesh_ax3000gzv3');
assert.deepStrictEqual(lesson.meshRequiredDevices, ['ax3000gzv3', 'ax3000c']);
assert(lesson.displayTitle.includes('Bài 7 - Cấu hình Mesh ONT AX3000GZV3 với AX3000CV2'));
assert(typeof lesson.grading.customGrading === 'function');
assert(fs.existsSync(path.join(rootDir, 'assets/mesh_ax3000gzv3_cv2_diagram.jpg')));
assert(fs.existsSync(path.join(rootDir, 'assets/devices/ax3000gzv3.png')));

const catalogCode = fs.readFileSync(path.join(rootDir, 'js/mesh-lab/catalog.js'), 'utf8');
const gzv3CatalogMatch = catalogCode.match(/'ax3000gzv3':\s*\{[\s\S]*?ports:\s*\[/);
assert(gzv3CatalogMatch, 'Could not locate ax3000gzv3 block in catalog.js');
assert(gzv3CatalogMatch[0].includes("model: 'AX3000GZ V3'"), 'catalog.js ax3000gzv3 model must be AX3000GZ V3');
assert(!gzv3CatalogMatch[0].includes('F6201B'), 'catalog.js ax3000gzv3 display labels must not include ZTE F6201B');

// 2. Verify app.js login button selector, flag resets, & canvas step contracts
const appCode = fs.readFileSync(path.join(rootDir, 'app.js'), 'utf8');
assert(appCode.includes('#luci_username'), 'app.js login selector must include #luci_username');
assert(appCode.includes('#luci_password'), 'app.js login selector must include #luci_password');
assert(appCode.includes('#login-button'), 'app.js login selector must include #login-button');
assert(appCode.includes('window._gzv3MeshOnConfirmed = false;'), 'app.js must reset _gzv3MeshOnConfirmed');
assert(appCode.includes('window._gzv3MeshStep1Saved = false;'), 'app.js must reset _gzv3MeshStep1Saved');
assert(appCode.includes('window._gzv3WanStep2Saved = false;'), 'app.js must reset _gzv3WanStep2Saved');
assert(appCode.includes('window._gzv3WifiStep2Saved = false;'), 'app.js must reset _gzv3WifiStep2Saved');
assert(appCode.includes('Bước 1: Kéo ONT AX3000GZV3 (Controller) lên Canvas'));
assert(appCode.includes('Bước 3: Double-click hoặc bấm ⚙️ Mở trên ONT AX3000GZV3'));
assert(appCode.includes('Bước 17: Bấm "⬅ Quay lại Sơ đồ Canvas"'));
assert(appCode.includes('Bước 18: Bấm chọn "🔌 Nối Cáp Mạng"'));
assert(appCode.includes('Bước 19: Chọn cổng LAN 1 trên ONT AX3000GZV3'));
assert(appCode.includes('Bước 20: Chọn cổng LAN 1 trên AP AX3000CV2'));
assert(appCode.includes('Bước 21: Double-click mở lại ONT AX3000GZV3 kiểm tra Topology'));
assert(appCode.includes('Bước 24: Bấm nút "Nộp bài & Chấm điểm"'));

// 3. Load devices/ax3000gzv3/tooltips/bai7.js in mock environment
const bai7Code = fs.readFileSync(path.join(rootDir, 'devices/ax3000gzv3/tooltips/bai7.js'), 'utf8');
assert(!bai7Code.includes('Bước 1.1'), 'Must not have decimal step numbers');

const postedMessages = [];
const mockTooltipWin = {
  TOOLTIPS_AX3000GZV3: {},
  postMessage: (msg) => postedMessages.push(msg)
};
mockTooltipWin.top = mockTooltipWin;
mockTooltipWin.parent = mockTooltipWin;

new Function('window', 'document', bai7Code)(mockTooltipWin, {});
const T = mockTooltipWin.TOOLTIPS_AX3000GZV3;
assert(typeof T.getMeshBai7LiveStep === 'function', 'getMeshBai7LiveStep must be exported');

function makeInteractiveEl(base) {
  if (!base || typeof base !== 'object') return base;
  if (!base._handlers) base._handlers = {};
  if (typeof base.addEventListener !== 'function') {
    base.addEventListener = (ev, fn) => {
      base._handlers[ev] = base._handlers[ev] || [];
      base._handlers[ev].push(fn);
    };
  }
  if (typeof base.click !== 'function') {
    base.click = () => {
      (base._handlers.click || []).forEach(fn => fn());
    };
  }
  if (base.offsetParent === undefined) base.offsetParent = {};
  return base;
}

function createLuciDoc(opts) {
  const options = opts || {};
  const selectors = options.selectors || {};
  Object.keys(selectors).forEach(k => {
    selectors[k] = makeInteractiveEl(selectors[k]);
  });
  const bodyClasses = new Set(options.bodyClasses || []);
  return {
    body: {
      getAttribute: (name) => (name === 'data-page' ? (options.dataPage || '') : null),
      classList: {
        contains: (cls) => bodyClasses.has(cls),
        add: (cls) => bodyClasses.add(cls),
        remove: (cls) => bodyClasses.delete(cls)
      }
    },
    location: {
      href: options.href || 'http://127.0.0.1:8080/sim_ax3000gzv3/cgi-bin/luci/admin/home',
      hash: ''
    },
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
    },
    defaultView: {
      getComputedStyle: el => ({ display: (el && el.style && el.style.display) || 'block' })
    }
  };
}

// =========================================================================
// TEST 4: Phase 1 - Mesh Wi-Fi (Steps 4 -> 6)
// =========================================================================
let r = T.getMeshBai7LiveStep(createLuciDoc({ dataPage: 'admin-home', selectors: {} }), 'mesh');
assert(r[0].text.includes('Bước 4: Chọn menu "Local Network"'), 'Expected Bước 4 Local Network');

r = T.getMeshBai7LiveStep(createLuciDoc({
  dataPage: 'admin-localnetwork-lan',
  href: 'http://127.0.0.1/cgi-bin/luci/admin/localnetwork/lan',
  selectors: { '#sidebarmenu a[href*="/localnetwork/WLAN"]': { textContent: 'WLAN' } }
}), 'mesh');
assert(r[0].text.includes('Bước 4: Chọn mục "WLAN"'), 'Expected Bước 4 WLAN sidebar');

r = T.getMeshBai7LiveStep(createLuciDoc({
  dataPage: 'admin-localnetwork-wlan-wlanbasic',
  href: 'http://127.0.0.1/mesh-node/node_1/sim_ax3000gzv3/cgi-bin/luci/admin/localnetwork/WLAN/WLANbasic',
  selectors: {
    '.tabs a[href*="mesh"]': { textContent: 'WLAN Basic', href: '/mesh-node/node_1/sim_ax3000gzv3/cgi-bin/luci/admin/localnetwork/WLAN/WLANbasic' },
    '.tabs li.tabmenu-item-mesh a': { textContent: 'Mesh Wi-Fi', href: '/mesh-node/node_1/sim_ax3000gzv3/cgi-bin/luci/admin/localnetwork/WLAN/mesh' }
  }
}), 'mesh');
assert(r[0].text.includes('Bước 4: Chọn tab "Mesh Wi-Fi"'), 'Expected Bước 4 Mesh Wi-Fi tab');
assert(!r[0].selector.includes('a[href*="mesh"]'), 'Mesh Wi-Fi selector must not use a[href*="mesh"] which collides with /mesh-node/ prefix on WLAN Basic tab');
assert(r[0].selector.includes('.tabs li.tabmenu-item-mesh a'), 'Expected Mesh Wi-Fi tab selector via tabmenu-item-mesh / /WLAN/mesh');

const meshRadioOn = { checked: true, value: '1' };
const meshRadioOff = { checked: false, value: '0' };
const meshSaveBtn = {};
const meshDoc = createLuciDoc({
  dataPage: 'admin-localnetwork-wlan-mesh',
  href: 'http://127.0.0.1/cgi-bin/luci/admin/localnetwork/WLAN/mesh',
  selectors: {
    'input[name="cbid.json.data.Enable"][value="1"]': meshRadioOn,
    'input[name="cbid.json.data.Enable"][value="0"]': meshRadioOff,
    '#cbi-json-data-Enable input[value="1"]': meshRadioOn,
    '.cbi-page-actions .cbi-button-save': meshSaveBtn
  }
});
r = T.getMeshBai7LiveStep(meshDoc, 'mesh');
assert(r[0].text.includes('Bước 5: Kiểm tra / chọn Enable: On'), 'Expected Bước 5 even when Enable On defaults checked');

meshRadioOn.click();
assert.strictEqual(mockTooltipWin._gzv3MeshOnConfirmed, true);

r = T.getMeshBai7LiveStep(meshDoc, 'mesh');
assert(r[0].text.includes('Bước 6: Bấm nút "Apply"'), 'Expected Bước 6 Apply');

meshSaveBtn.click();
assert.strictEqual(mockTooltipWin._gzv3MeshStep1Saved, true, 'Apply must set _gzv3MeshStep1Saved');

// =========================================================================
// TEST 5: Phase 2 - WAN PPPoE (Steps 7 -> 10)
// =========================================================================
r = T.getMeshBai7LiveStep(createLuciDoc({ dataPage: 'admin-localnetwork-wlan-mesh' }), 'wan');
assert(r[0].text.includes('Bước 7: Chọn menu "Internet"'));

r = T.getMeshBai7LiveStep(createLuciDoc({
  dataPage: 'admin-internet-status',
  href: 'http://127.0.0.1/cgi-bin/luci/admin/internet',
  selectors: { '#sidebarmenu a[href*="/internet/wan"]': { textContent: 'WAN' } }
}), 'wan');
assert(r[0].text.includes('Bước 7: Chọn mục "WAN"'));

const wanUserInp = { value: 'admin' };
const wanPassInp = { value: 'ZTEGDA783ED7' };
const wanSaveBtn = {};
const wanDoc = createLuciDoc({
  dataPage: 'admin-internet-wan',
  href: 'http://127.0.0.1/cgi-bin/luci/admin/internet/wan',
  selectors: {
    '[id="widget.cbid.network.wan.username"]': wanUserInp,
    '[id="widget.cbid.network.wan.password"]': wanPassInp,
    '.cbi-page-actions .cbi-button-save': wanSaveBtn
  }
});

r = T.getMeshBai7LiveStep(wanDoc, 'wan');
assert(r[0].text.includes('Bước 8: Nhập Username PPPoE: sgfdl-123456-789'));

wanUserInp.value = 'sgfdl-123456-789';
r = T.getMeshBai7LiveStep(wanDoc, 'wan');
assert(r[0].text.includes('Bước 9: Nhập Password PPPoE: fpt12345'));

wanPassInp.value = 'fpt12345';
r = T.getMeshBai7LiveStep(wanDoc, 'wan');
assert(r[0].text.includes('Bước 10: Bấm nút "Apply"'));

wanSaveBtn.click();
assert.strictEqual(mockTooltipWin._gzv3WanStep2Saved, true, 'Apply WAN must set _gzv3WanStep2Saved');

// =========================================================================
// TEST 6: Phase 3 - WLAN Basic Accordion + SSID1(2.4G) + Modal (Steps 11 -> 16)
// =========================================================================
r = T.getMeshBai7LiveStep(createLuciDoc({
  dataPage: 'admin-internet-wan',
  href: 'http://127.0.0.1/cgi-bin/luci/admin/internet/wan'
}), 'wifi');
assert(r[0].text.includes('Bước 11: Chọn menu "Local Network"'));

const ssidHdr = { textContent: 'WLAN SSID Configuration' };
const ssidSec = { style: { display: 'none' } };
const editBtn = {};
const ssidInp = { value: 'FPT-WiFi6' };
const passInp = { value: '12345678' };
const modalSaveBtn = {};
const wifiDoc = createLuciDoc({
  dataPage: 'admin-localnetwork-wlan-wlanbasic',
  href: 'http://127.0.0.1/cgi-bin/luci/admin/localnetwork/WLAN/WLANbasic',
  selectors: {
    '#cbi-json-WLANSSID': ssidSec,
    'h3[name="content"]': ssidHdr,
    '#cbi-json-WLANSSID0 .cbi-button-edit': editBtn,
    '.cbi-modal': { textContent: 'Modal' },
    'body.modal-overlay-active .cbi-modal [id="widget.cbid.json.WLANSSID0.SSID"]': ssidInp,
    'body.modal-overlay-active .cbi-modal [id="widget.cbid.json.WLANSSID0.KeyPassphrase"]': passInp,
    'body.modal-overlay-active .cbi-modal .button-row .cbi-button-positive': modalSaveBtn
  }
});

// Collapsed #cbi-json-WLANSSID (LuCI mapIndex !== 0 default) -> Bước 12 expand accordion
r = T.getMeshBai7LiveStep(wifiDoc, 'wifi');
assert(r[0].selector === 'h3[name="content"]:contains("WLAN SSID Configuration")', 'Expected Bước 12 accordion selector');
assert(r[0].text.includes('Bước 12: Bấm mở mục "WLAN SSID Configuration"'), 'Expected Bước 12 expand prompt');

// Also verify devices/ax3000gzv3/tooltips/bai2.js guards collapsed #cbi-json-WLANSSID
const bai2Code = fs.readFileSync(path.join(rootDir, 'devices/ax3000gzv3/tooltips/bai2.js'), 'utf8');
const mockBai2Win = { TOOLTIPS_AX3000GZV3: {} };
new Function('window', 'document', bai2Code)(mockBai2Win, {});
const bai2Steps = mockBai2Win.TOOLTIPS_AX3000GZV3.LAB_AX3000GZV3_02;
const bai2Expand = bai2Steps.find(s => s.selector.includes('WLAN SSID Configuration'));
const bai2Edit = bai2Steps.find(s => s.selector === '#cbi-json-WLANSSID0 .cbi-button-edit');
assert(bai2Expand && typeof bai2Expand.condition === 'function', 'bai2.js must include WLAN SSID Configuration step');
assert.strictEqual(bai2Expand.condition(wifiDoc), true, 'bai2.js expand condition must be true when #cbi-json-WLANSSID is collapsed');
assert.strictEqual(bai2Edit.condition(wifiDoc), false, 'bai2.js Edit condition must be false when #cbi-json-WLANSSID is collapsed');

// User expands WLAN SSID Configuration -> Bước 13 Edit button
ssidSec.style.display = 'block';
assert.strictEqual(bai2Expand.condition(wifiDoc), false, 'bai2.js expand condition must be false after expansion');
assert.strictEqual(bai2Edit.condition(wifiDoc), true, 'bai2.js Edit condition must be true after expansion');

r = T.getMeshBai7LiveStep(wifiDoc, 'wifi');
assert(r[0].text.includes('Bước 13: Bấm nút "Edit" ở dòng SSID1(2.4G)'));

wifiDoc.body.classList.add('modal-overlay-active');
r = T.getMeshBai7LiveStep(wifiDoc, 'wifi');
assert(r[0].text.includes('Bước 14: Nhập SSID Name: FPT Telecom'));

ssidInp.value = 'FPT Telecom';
r = T.getMeshBai7LiveStep(wifiDoc, 'wifi');
assert(r[0].text.includes('Bước 15: Nhập WPA Passphrase: fpt12345'));

passInp.value = 'fpt12345';
r = T.getMeshBai7LiveStep(wifiDoc, 'wifi');
assert(r[0].text.includes('Bước 16: Bấm nút "Apply"'));

modalSaveBtn.click();
assert.strictEqual(mockTooltipWin._gzv3WifiStep2Saved, true, 'Modal Apply must set _gzv3WifiStep2Saved');
assert.strictEqual(mockTooltipWin._ftcWifiStep2Saved, true);

// =========================================================================
// TEST 7: Phase 4 - Topology check (Steps 22 -> 23)
// =========================================================================
r = T.getMeshBai7LiveStep(createLuciDoc({ dataPage: 'admin-localnetwork-wlan-wlanbasic' }), 'topo');
assert(r[0].text.includes('Bước 22: Chọn menu "Topology"'));

const topoDoc = createLuciDoc({
  dataPage: 'admin-topology',
  href: 'http://127.0.0.1/cgi-bin/luci/admin/topology',
  selectors: { '#svg_topo': { id: 'svg_topo' }, '#topo-ap-form': { id: 'topo-ap-form' } }
});
r = T.getMeshBai7LiveStep(topoDoc, 'topo');
assert(r[0].text.includes('Bước 23: Kiểm tra sơ đồ Topology'));
assert.strictEqual(mockTooltipWin._ftcTopoChecked, true);
assert(postedMessages.some(m => m && m.type === 'FTC_MESH_TOPO_CHECKED'), 'Must emit FTC_MESH_TOPO_CHECKED');

// =========================================================================
// TEST 8: Canvas Wizard Check (Steps 17, 18, 21, 24 in getMeshTopologyGuidePopupsForDoc via app.js VM)
// =========================================================================
const guideCtx = {
  window: {
    TOOLTIPS_AX3000GZV3: mockTooltipWin.TOOLTIPS_AX3000GZV3,
    _gzv3MeshStep1Saved: true,
    _gzv3WanStep2Saved: true,
    _gzv3WifiStep2Saved: true,
    _ftcWifiStep2Saved: true,
    _ftcTopoChecked: false
  },
  document: { getElementById: () => ({}) },
  navigator: { userAgent: 'node' },
  location: { origin: 'http://127.0.0.1:8080', pathname: '/portal.html', search: '' },
  DEVICES: [],
  TOOLTIPS_AX3000C: {},
  currentMode: 'guide',
  currentDeviceId: 'ax3000gzv3',
  currentLessonId: 'LAB_AX3000GZV3_07',
  isSimulatorLoginDocument: () => false,
  URLSearchParams: URLSearchParams,
  console: console,
  setTimeout: setTimeout,
  clearTimeout: clearTimeout
};
guideCtx.window.top = guideCtx.window;
guideCtx.window.parent = guideCtx.window;

// Extract getMeshTopologyGuidePopupsForDoc from app.js safely using slice between signature and closing brace
const fnStart = appCode.indexOf('  function getMeshTopologyGuidePopupsForDoc(deviceId, lesson, doc)');
const fnEnd = appCode.indexOf('  function getLessonPopupsForDoc(deviceId, lesson, doc)');
assert(fnStart > 0 && fnEnd > fnStart, 'Could not locate getMeshTopologyGuidePopupsForDoc in app.js');
const fnSlice = appCode.slice(fnStart, fnEnd);
vm.runInNewContext(fnSlice, guideCtx);

const canvasState = {
  nodes: [
    { id: 'n1', catalogKey: 'ax3000gzv3', category: 'gateway' },
    { id: 'n2', catalogKey: 'ax3000c', category: 'ap' }
  ],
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

// Before wiring while window open -> Bước 17
let cRes = guideCtx.getMeshTopologyGuidePopupsForDoc('ax3000gzv3', lesson, makeCanvasDoc(true));
assert(cRes[0].text.includes('Bước 17: Bấm "⬅ Quay lại Sơ đồ Canvas"'), 'Expected Bước 17 when win1 open pre-wiring');

// Before wiring on canvas -> Bước 18
cRes = guideCtx.getMeshTopologyGuidePopupsForDoc('ax3000gzv3', lesson, makeCanvasDoc(false));
assert(cRes[0].text.includes('Bước 18: Bấm chọn "🔌 Nối Cáp Mạng"'), 'Expected Bước 18 wire tool');

// After wiring -> Bước 21 double-click ONT AX3000GZV3
canvasState.links.push({ srcId: 'n1', srcPort: 'LAN1', tgtId: 'n2', tgtPort: 'LAN1' });
cRes = guideCtx.getMeshTopologyGuidePopupsForDoc('ax3000gzv3', lesson, makeCanvasDoc(false));
assert(cRes[0].text.includes('Bước 21: Double-click mở lại ONT AX3000GZV3 kiểm tra Topology'), 'Expected Bước 21 reopen ONT after LAN-LAN wiring');

// After Topology checked -> Portal Submit Bước 24
guideCtx.window._ftcTopoChecked = true;
const portalDoc = { getElementById: (id) => (id === 'btn-submit-lab' ? { id: 'btn-submit-lab' } : null) };
cRes = guideCtx.getMeshTopologyGuidePopupsForDoc('ax3000gzv3', lesson, portalDoc);
assert(cRes[0].text.includes('Bước 24: Bấm nút "Nộp bài & Chấm điểm"'), 'Expected Bước 24 portal submit');

console.log('ALL 24-STEP SEQUENTIAL WIZARD TESTS FOR LAB_AX3000GZV3_07 PASSED!');
