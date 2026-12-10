'use strict';

const fs = require('fs');
const assert = require('assert');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');

function extractBlock(code, signature) {
  const start = code.indexOf(signature);
  assert.ok(start !== -1, `Could not find ${signature}`);
  const braceStart = code.indexOf('{', start);
  let depth = 0;
  for (let i = braceStart; i < code.length; i++) {
    const ch = code[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return code.slice(start, i + 1);
    }
  }
  throw new Error(`Unclosed block for ${signature}`);
}

const appJsCode = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const isLoginFn = extractBlock(appJsCode, 'function isSimulatorLoginDocument(doc)');
const guideFn = extractBlock(appJsCode, 'function getMeshTopologyGuidePopupsForDoc(deviceId, lesson, doc)');

const canvasState = { nodes: [], links: [], currentTool: 'select', wireStartNodeId: null };
const mockWin = {
  studioState: canvasState,
  __lastGrading4Step: null,
  _be12kMeshStep1Saved: false,
  _be12kWanStep2Saved: false,
  _be12kWifiStep2Saved: false,
  _ftcWifiStep2Saved: false,
  _ftcTopoChecked: false
};

const guideCtx = {
  console,
  window: {},
  document: { getElementById: (id) => (id === 'btn-submit-lab' ? { id: 'btn-submit-lab' } : null) },
  deviceIframe: { contentWindow: mockWin },
  currentMode: 'guide',
  applyGuidePopups: () => {},
  isSimulatorLoginDocument: null
};
guideCtx.window = guideCtx;
guideCtx.window.top = guideCtx;
guideCtx.window.parent = guideCtx;
vm.createContext(guideCtx);

vm.runInContext(fs.readFileSync(path.join(root, 'devices/be12000/tooltips/bai7.js'), 'utf8'), guideCtx);
vm.runInContext(fs.readFileSync(path.join(root, 'devices/be12000/lessons/bai7.js'), 'utf8'), guideCtx);
vm.runInContext(`${isLoginFn}\n${guideFn}\nwindow.isSimulatorLoginDocument = isSimulatorLoginDocument;\nwindow.getMeshTopologyGuidePopupsForDoc = getMeshTopologyGuidePopupsForDoc;`, guideCtx);

const lesson = guideCtx.DEVICE_BE12000_LESSONS.find(l => l.id === 'LAB_BE12000_07');
assert.ok(lesson, 'LAB_BE12000_07 must be loaded');
assert.strictEqual(lesson.isMeshTopologyLab, true);
assert.strictEqual(lesson.meshLabScenario, 'p3_mesh_zte');
assert.deepStrictEqual(Array.from(lesson.meshRequiredDevices), ['be12000', 'be15000']);

function mkEl(props) {
  return Object.assign({
    style: { display: 'block', visibility: 'visible', opacity: '1' },
    offsetWidth: 100,
    offsetHeight: 24,
    getClientRects: () => [{ width: 100 }],
    classList: { contains: (c) => Boolean(props && props.classes && props.classes.includes(c)) },
    addEventListener: () => {},
    querySelector: () => null,
    querySelectorAll: () => []
  }, props || {});
}

function makeCanvasDoc(winOpen) {
  return {
    defaultView: mockWin,
    documentElement: { clientWidth: 1280 },
    getElementById: (id) => {
      if (id === 'net-canvas') return { id: 'net-canvas' };
      if (id === 'cisco-device-window') {
        return {
          id: 'cisco-device-window',
          style: { display: winOpen ? 'flex' : 'none' },
          classList: { contains: () => false }
        };
      }
      if (id === 'tab-btn-webgui') return { classList: { contains: (c) => c === 'active' } };
      return null;
    },
    querySelector: () => null,
    querySelectorAll: () => []
  };
}

// Bước 1: kéo ONT BE12000Z
let r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, makeCanvasDoc(false));
assert(r[0].text.includes('Bước 1: Kéo ONT BE12000Z'), `Got: ${r[0].text}`);

// Bước 2: kéo AP BE15000Z
canvasState.nodes.push({ id: 'n1', catalogKey: 'be12000', category: 'gateway' });
r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, makeCanvasDoc(false));
assert(r[0].text.includes('Bước 2: Kéo tiếp AP BE15000Z'), `Got: ${r[0].text}`);

// Bước 3: Double-click ONT BE12000Z
canvasState.nodes.push({ id: 'n2', catalogKey: 'be15000', category: 'ap' });
r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, makeCanvasDoc(false));
assert(r[0].text.includes('Bước 3: Double-click hoặc bấm ⚙️ Mở trên ONT BE12000Z'), `Got: ${r[0].text}`);

// Opening AP BE15000Z Web GUI shows gentle Agent notice
const apDoc = {
  location: { href: 'http://127.0.0.1:8080/mesh-node/n2/sim_be15000/login' },
  getElementById: () => null,
  querySelector: () => null
};
r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, apDoc);
assert(r[0].text.includes('AP BE15000Z mặc định Mesh Agent'), `Got: ${r[0].text}`);

// ZTE BE12000 Login Screen
const uEl = mkEl({ id: 'Frm_Username', value: '' });
const pEl = mkEl({ id: 'Frm_Password', value: '' });
const loginDoc = {
  location: { href: 'http://127.0.0.1:8080/mesh-node/n1/sim_be12000/login' },
  querySelector: (sel) => {
    if (sel.includes('#Frm_Username')) return uEl;
    if (sel.includes('#Frm_Password')) return pEl;
    return null;
  }
};
r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, loginDoc);
assert(r[0].text.includes('Username: admin'), `Got: ${r[0].text}`);
uEl.value = 'admin';
r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, loginDoc);
assert(r[0].text.includes('Password: admin'), `Got: ${r[0].text}`);
pEl.value = 'admin';
r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, loginDoc);
assert(r[0].text.includes('Bấm Login'), `Got: ${r[0].text}`);

// Phase 1: Local Network > WLAN > Mesh Wi-Fi (Bước 4 -> 8)
function makeSimDoc(url, byId, qs) {
  return {
    location: { href: `http://127.0.0.1:8080/mesh-node/n1/sim_be12000/${url}` },
    body: {},
    defaultView: mockWin,
    getElementById: (id) => (byId && byId[id]) || null,
    querySelector: (sel) => (qs && qs(sel)) || null,
    querySelectorAll: (sel) => {
      if (byId && byId._all) return byId._all(sel);
      return [];
    }
  };
}

r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, makeSimDoc('', { localnet: mkEl() }));
assert(r[0].text.includes('Bước 4: Chọn menu "Local Network"'), `Got: ${r[0].text}`);

r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, makeSimDoc('', { wlanConfig: mkEl() }));
assert(r[0].text.includes('Bước 5: Chọn mục "WLAN"'), `Got: ${r[0].text}`);

r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, makeSimDoc('', { smNetSphereMAP: mkEl() }));
assert(r[0].text.includes('Bước 6: Chọn tab "Mesh Wi-Fi"'), `Got: ${r[0].text}`);

// When Mesh Wi-Fi is horizontally clipped past right edge of #class3MenuMainContent, Bước 6 must point #scrollRightBtn!
const clippedMeshDoc = makeSimDoc('', {
  class3MenuMainContent: mkEl({ id: 'class3MenuMainContent', getBoundingClientRect: () => ({ left: 200, right: 800, top: 100, bottom: 130, width: 600, height: 30 }) }),
  scrollRightBtn: mkEl({ id: 'scrollRightBtn', getBoundingClientRect: () => ({ left: 805, right: 835, top: 100, bottom: 130, width: 30, height: 30 }) }),
  smNetSphereMAP: mkEl({ id: 'smNetSphereMAP', getBoundingClientRect: () => ({ left: 840, right: 960, top: 100, bottom: 130, width: 120, height: 30 }) })
});
r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, clippedMeshDoc);
assert.strictEqual(r[0].selector, '#scrollRightBtn', `Expected #scrollRightBtn, got ${r[0].selector}`);
assert.strictEqual(r[0].position, 'left');
assert(r[0].text.includes('Bước 6: Nhấn nút ►'), `Got: ${r[0].text}`);

// Even partially protruding tab on right edge keeps #scrollRightBtn until completely visible inside strip
const partialMeshDoc = makeSimDoc('', {
  class3MenuMainContent: mkEl({ id: 'class3MenuMainContent', getBoundingClientRect: () => ({ left: 200, right: 800, top: 100, bottom: 130, width: 600, height: 30 }) }),
  scrollRightBtn: mkEl({ id: 'scrollRightBtn' }),
  smNetSphereMAP: mkEl({ id: 'smNetSphereMAP', getBoundingClientRect: () => ({ left: 690, right: 815, top: 100, bottom: 130, width: 125, height: 30 }) })
});
r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, partialMeshDoc);
assert.strictEqual(r[0].selector, '#scrollRightBtn');

// Once scrolled into #class3MenuMainContent, Bước 6 switches straight to #smNetSphereMAP!
const scrolledMeshDoc = makeSimDoc('', {
  class3MenuMainContent: mkEl({ id: 'class3MenuMainContent', getBoundingClientRect: () => ({ left: 200, right: 800, top: 100, bottom: 130, width: 600, height: 30 }) }),
  scrollRightBtn: mkEl({ id: 'scrollRightBtn' }),
  smNetSphereMAP: mkEl({ id: 'smNetSphereMAP', getBoundingClientRect: () => ({ left: 660, right: 780, top: 100, bottom: 130, width: 120, height: 30 }) })
});
r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, scrolledMeshDoc);
assert.strictEqual(r[0].selector, '#smNetSphereMAP');
assert(r[0].text.includes('Bước 6: Chọn tab "Mesh Wi-Fi"'), `Got: ${r[0].text}`);

const en0 = mkEl({ id: 'Enable0', checked: false });
const en1 = mkEl({ id: 'Enable1', checked: true });
const btnMeshApply = mkEl({ id: 'Btn_apply_Mode_Confirm' });
const meshWrap = mkEl({ id: 'NetSphereMAPMode' });
const meshDoc = makeSimDoc('', {
  Enable0: en0,
  Enable1: en1,
  Btn_apply_Mode_Confirm: btnMeshApply,
  NetSphereMAPMode: meshWrap,
  NetSphereMAPMode_container: mkEl({ id: 'NetSphereMAPMode_container' })
});
r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, meshDoc);
assert(r[0].text.includes('Bước 7: Chọn "Enable: On"'), `Got: ${r[0].text}`);

en0.checked = true;
en1.checked = false;
guideCtx._be12kMeshOnConfirmed = true;
r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, meshDoc);
assert(r[0].text.includes('Bước 8: Nhấn nút "Apply"'), `Got: ${r[0].text}`);

// Mark Step 1 saved -> Phase 2 WAN PPPoE (Bước 9 -> 14)
guideCtx._be12kMeshStep1Saved = true;
mockWin._be12kMeshStep1Saved = true;

r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, makeSimDoc('', { internet: mkEl() }));
assert(r[0].text.includes('Bước 9: Chọn menu "Internet"'), `Got: ${r[0].text}`);

r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, makeSimDoc('', {
  Internet: mkEl(),
  addInstBar_Internet: mkEl(),
  _all: () => []
}));
assert(r[0].text.includes('Bước 10: Nhấn "Create New Item"'), `Got: ${r[0].text}`);

const cnameEl = mkEl({ id: 'WANCName', value: '' });
const userEl = mkEl({ id: 'UserName', value: '' });
const pwdEl = mkEl({ id: 'Password', value: '' });
const nat1El = mkEl({ id: 'IsNAT1', checked: true });
const vlan0El = mkEl({ id: 'VlanEnable0', checked: true });
const wanApply = mkEl({ id: 'Btn_apply_internet' });
const tmplWan = mkEl({
  id: 'template_Internet',
  querySelector: (sel) => {
    if (sel === '.ChangeArea') return mkEl();
    if (sel.includes('WANCName')) return cnameEl;
    if (sel.includes('UserName')) return userEl;
    if (sel.includes('Password')) return pwdEl;
    if (sel.includes('IsNAT1')) return nat1El;
    if (sel.includes('VlanEnable0')) return vlan0El;
    if (sel.includes('Btn_apply')) return wanApply;
    return null;
  }
});
const wanFormDoc = makeSimDoc('', {
  Internet: mkEl({ querySelector: () => null }),
  addInstBar_Internet: mkEl(),
  _all: (sel) => (sel.includes('template_Internet') ? [tmplWan] : [])
});

r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, wanFormDoc);
assert(r[0].text.includes('Bước 11: Nhập Connection Name: FPT'), `Got: ${r[0].text}`);
cnameEl.value = 'FPT';

r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, wanFormDoc);
assert(r[0].text.includes('Bước 12: Nhập Username: hnfdl-123456-789'), `Got: ${r[0].text}`);
userEl.value = 'hnfdl-123456-789';

r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, wanFormDoc);
assert(r[0].text.includes('Bước 13: Nhập Password: d123456'), `Got: ${r[0].text}`);
pwdEl.value = 'd123456';

r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, wanFormDoc);
assert(r[0].text.includes('Bước 14: Nhấn nút "Apply"'), `Got: ${r[0].text}`);

// Phase 3: WLAN Basic SSID1 (Bước 15 -> 22)
guideCtx._be12kWanStep2Saved = true;
mockWin._be12kWanStep2Saved = true;

r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, makeSimDoc('', { localnet: mkEl() }));
assert(r[0].text.includes('Bước 15: Chọn menu "Local Network"'), `Got: ${r[0].text}`);

r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, makeSimDoc('', { wlanConfig: mkEl() }));
assert(r[0].text.includes('Bước 16: Chọn mục "WLAN"'), `Got: ${r[0].text}`);

r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, makeSimDoc('', { wlanBasic: mkEl() }));
assert(r[0].text.includes('Bước 17: Chọn tab "WLAN Basic"'), `Got: ${r[0].text}`);

// When WLAN Basic is clipped left in #class3MenuMainContent, Bước 17 points #scrollLeftBtn
r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, makeSimDoc('', {
  class3MenuMainContent: mkEl({ id: 'class3MenuMainContent', getBoundingClientRect: () => ({ left: 200, right: 800, top: 100, bottom: 130, width: 600, height: 30 }) }),
  scrollLeftBtn: mkEl({ id: 'scrollLeftBtn' }),
  wlanBasic: mkEl({ id: 'wlanBasic', getBoundingClientRect: () => ({ left: 50, right: 170, top: 100, bottom: 130, width: 120, height: 30 }) })
}));
assert.strictEqual(r[0].selector, '#scrollLeftBtn');
assert(r[0].text.includes('Bước 17: Nhấn nút ◄'), `Got: ${r[0].text}`);

const essid0 = mkEl({ id: 'ESSID:0', value: 'ZTE_2.4G' });
const enc0 = mkEl({ id: 'EncryptionType:0', value: 'WPA2-PSK-AES' });
const pass0 = mkEl({ id: 'KeyPassphrase:0', value: '' });
const wifiApply0 = mkEl({ id: 'Btn_apply_WLANSSIDConf:0' });
const wifiDoc = makeSimDoc('', {
  WLANSSIDConf: mkEl({ querySelector: () => null }),
  WLANSSIDConfBar: mkEl(),
  WLANSSIDConf_container: mkEl(),
  template_WLANSSIDConf_0: mkEl({ querySelector: (s) => (s === '.ChangeArea' ? mkEl() : null) }),
  'ESSID:0': essid0,
  'EncryptionType:0': enc0,
  'KeyPassphrase:0': pass0,
  'Btn_apply_WLANSSIDConf:0': wifiApply0
});

r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, wifiDoc);
assert(r[0].text.includes('Bước 20: Nhập SSID Name: FPT Telecom'), `Got: ${r[0].text}`);
essid0.value = 'FPT Telecom';

r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, wifiDoc);
assert(r[0].text.includes('Bước 21: Nhập WPA Passphrase: 19006600'), `Got: ${r[0].text}`);
pass0.value = '19006600';

r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, wifiDoc);
assert(r[0].text.includes('Bước 22: Nhấn nút "Apply"'), `Got: ${r[0].text}`);

// Return to Canvas (Bước 23) + Cable LAN -> LAN (Bước 24 -> 26)
guideCtx._be12kWifiStep2Saved = true;
guideCtx._ftcWifiStep2Saved = true;
mockWin._be12kWifiStep2Saved = true;
mockWin._ftcWifiStep2Saved = true;

r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, makeCanvasDoc(true));
assert(r[0].text.includes('Bước 23: Bấm "⬅ Quay lại Sơ đồ Canvas"'), `Got: ${r[0].text}`);

r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, makeCanvasDoc(false));
assert(r[0].text.includes('Bước 24: Bấm chọn "🔌 Nối Cáp Mạng"'), `Got: ${r[0].text}`);

canvasState.currentTool = 'wire';
r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, makeCanvasDoc(false));
assert(r[0].text.includes('Bước 25: Chọn cổng LAN 1 trên ONT BE12000Z'), `Got: ${r[0].text}`);

// Port modal open -> must point LAN1 / LAN (NEVER WAN!)
const canvasPortModal = makeCanvasDoc(false);
const origById = canvasPortModal.getElementById;
canvasPortModal.getElementById = (id) => {
  if (id === 'cpt-port-popup') return mkEl({ id: 'cpt-port-popup' });
  return origById(id);
};
canvasState.wireStartNodeId = 'n1';
r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, canvasPortModal);
assert(r[0].text.includes('LAN (1GE) trên AP BE15000Z'), `Got: ${r[0].text}`);
assert(!r[0].selector.includes('WAN'), `Port selector must prefer LAN, not WAN: ${r[0].selector}`);

// Wire LAN1_10GE -> LAN_1GE -> Bước 26 reopen ONT BE12000Z
canvasState.links.push({ srcId: 'n1', srcPort: 'LAN1_10GE', tgtId: 'n2', tgtPort: 'LAN_1GE' });
r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, makeCanvasDoc(false));
assert(r[0].text.includes('Bước 26: Double-click mở lại ONT BE12000Z kiểm tra Topology'), `Got: ${r[0].text}`);

// Phase 4: Topology (Bước 27 -> 29)
r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, makeSimDoc('', { mmTopology: mkEl() }));
assert(r[0].text.includes('Bước 27: Chọn menu "Topology"'), `Got: ${r[0].text}`);

// Topology open with ONLY Controller (#master) and NO visible slave -> must warn, NOT show Bước 28!
r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, makeSimDoc('', {
  mmTopology: mkEl({ classes: ['SelectMenuItem'] }),
  master: mkEl({ id: 'master' })
}));
assert(!r[0].text.includes('Bước 28'), `Must NOT claim Bước 28 when no slave visible: ${r[0].text}`);
assert(r[0].text.includes('Chưa thấy AP BE15000Z đồng bộ'), `Expected empty-slave warning, got: ${r[0].text}`);
assert.strictEqual(Boolean(guideCtx._ftcTopoChecked), false);

r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, makeSimDoc('', {
  mmTopology: mkEl({ classes: ['SelectMenuItem'] }),
  master: mkEl({ id: 'master' }),
  'slave1-middle': mkEl({ id: 'slave1-middle', textContent: 'BE15000Z ETH' })
}));
assert(r[0].text.includes('Bước 28: Xác nhận BE15000Z'), `Got: ${r[0].text}`);
assert.strictEqual(guideCtx._ftcTopoChecked, true);

// Final Portal Submit tooltip (Bước 29)
r = guideCtx.getMeshTopologyGuidePopupsForDoc('be12000', lesson, guideCtx.document);
assert(r[0].text.includes('Bước 29: Bấm nút "Nộp bài & Chấm điểm"'), `Got: ${r[0].text}`);

console.log('✓ All sequential tooltips for LAB_BE12000_07 verified cleanly from Bước 1 to Bước 29!');
