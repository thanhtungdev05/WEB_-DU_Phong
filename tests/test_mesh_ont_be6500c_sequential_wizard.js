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
  _be6500cWanStep2Saved: false,
  _be6500cWifiStep2Saved: false,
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

vm.runInContext(fs.readFileSync(path.join(root, 'devices/ONT_be6500c/tooltips/bai7.js'), 'utf8'), guideCtx);
vm.runInContext(fs.readFileSync(path.join(root, 'devices/ONT_be6500c/lessons/bai7.js'), 'utf8'), guideCtx);
vm.runInContext(`${isLoginFn}\n${guideFn}\nwindow.isSimulatorLoginDocument = isSimulatorLoginDocument;\nwindow.getMeshTopologyGuidePopupsForDoc = getMeshTopologyGuidePopupsForDoc;`, guideCtx);

const lesson = guideCtx.DEVICE_ONT_BE6500C_LESSONS.find(l => l.id === 'LAB_ONT_BE6500C_07');
assert.ok(lesson, 'LAB_ONT_BE6500C_07 must be loaded');
assert.strictEqual(lesson.isMeshTopologyLab, true);
assert.strictEqual(lesson.meshLabScenario, 'p3_mesh_ont_be6500c');
assert.deepStrictEqual(Array.from(lesson.meshRequiredDevices), ['ont_be6500c', 'be6500c']);
assert(lesson.instructions.join(' ').includes('mesh_ont_be6500c_ap_be6500c_diagram.jpg'));

function mkEl(props) {
  return Object.assign({
    style: { display: 'block', visibility: 'visible', opacity: '1' },
    offsetWidth: 100,
    offsetHeight: 24,
    getClientRects: () => [{ width: 100 }],
    classList: { contains: (c) => Boolean(props && props.classes && props.classes.includes(c)) },
    addEventListener: () => {},
    closest: () => null,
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

// Bước 1: kéo ONT BE6500C
let r = guideCtx.getMeshTopologyGuidePopupsForDoc('ONT_be6500c', lesson, makeCanvasDoc(false));
assert(r[0].text.includes('Bước 1: Kéo ONT BE6500C'), `Got: ${r[0].text}`);

canvasState.nodes = [{ id: 'n1', catalogKey: 'ont_be6500c', category: 'gateway' }];
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ONT_be6500c', lesson, makeCanvasDoc(false));
assert(r[0].text.includes('Bước 2: Kéo tiếp AP BE6500C'), `Got: ${r[0].text}`);

// Check wrong device warning
canvasState.nodes = [
  { id: 'n1', catalogKey: 'ont_be6500c', category: 'gateway' },
  { id: 'n2', catalogKey: 'be15000', category: 'ap' }
];
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ONT_be6500c', lesson, makeCanvasDoc(false));
assert(r[0].text.includes('Sai thiết bị!'), `Got: ${r[0].text}`);

canvasState.nodes = [
  { id: 'n1', catalogKey: 'ont_be6500c', category: 'gateway' },
  { id: 'n2', catalogKey: 'be6500c', category: 'ap' }
];

// Bước 3: Double-click mở ONT BE6500C
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ONT_be6500c', lesson, makeCanvasDoc(false));
assert(r[0].text.includes('Bước 3: Double-click hoặc bấm ⚙️ Mở trên ONT BE6500C'), `Got: ${r[0].text}`);

function makeSimDoc(href, nodesMap) {
  return {
    location: { href, hash: '' },
    defaultView: mockWin,
    body: mkEl(),
    getElementById: (id) => (nodesMap && nodesMap[id]) || null,
    querySelector: (sel) => {
      if (!nodesMap || !nodesMap._qs) return null;
      return nodesMap._qs(sel);
    },
    querySelectorAll: (sel) => {
      if (!nodesMap || !nodesMap._qsa) return [];
      return nodesMap._qsa(sel);
    }
  };
}

// Mở nhầm AP BE6500C -> hiện nhắc quay lại cấu hình ONT BE6500C
r = guideCtx.getMeshTopologyGuidePopupsForDoc(
  'ONT_be6500c',
  lesson,
  makeSimDoc('http://127.0.0.1:8080/mesh-node/n2/sim_be6500c/home__overview.html', {})
);
assert(r[0].text.includes('AP BE6500C') && r[0].text.includes('Mesh Agent'), `Got: ${r[0].text}`);

// Login page on ONT BE6500C
const uInp = mkEl({ value: '' });
const pInp = mkEl({ value: '' });
r = guideCtx.getMeshTopologyGuidePopupsForDoc(
  'ONT_be6500c',
  lesson,
  makeSimDoc('http://127.0.0.1:8080/mesh-node/n1/sim_ONT_be6500c/login.html', {
    _qs: (sel) => {
      if (sel.includes('username')) return uInp;
      if (sel.includes('password')) return pInp;
      return null;
    }
  })
);
assert(r[0].text.includes('Nhập Username: admin'), `Got: ${r[0].text}`);
uInp.value = 'admin';
r = guideCtx.getMeshTopologyGuidePopupsForDoc(
  'ONT_be6500c',
  lesson,
  makeSimDoc('http://127.0.0.1:8080/mesh-node/n1/sim_ONT_be6500c/login.html', {
    _qs: (sel) => (sel.includes('username') ? uInp : (sel.includes('password') ? pInp : null))
  })
);
assert(r[0].text.includes('Nhập Password: admin'), `Got: ${r[0].text}`);
pInp.value = 'admin';
r = guideCtx.getMeshTopologyGuidePopupsForDoc(
  'ONT_be6500c',
  lesson,
  makeSimDoc('http://127.0.0.1:8080/mesh-node/n1/sim_ONT_be6500c/login.html', {
    _qs: (sel) => (sel.includes('username') ? uInp : (sel.includes('password') ? pInp : null))
  })
);
assert(r[0].text.includes('Bấm Login'), `Got: ${r[0].text}`);

// Phase WAN PPPoE (Bước 4 -> 9)
// Collapsed sidebar -> Bước 4
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ONT_be6500c', lesson, makeSimDoc('http://127.0.0.1:8080/mesh-node/n1/sim_ONT_be6500c/home__overview.html', {}));
assert(r[0].text.includes('Bước 4: Rê chuột'), `Got: ${r[0].text}`);

// Expanded sidebar shows WAN item -> Bước 5
const wanMenuLi = mkEl({ textContent: 'WAN' });
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ONT_be6500c', lesson, makeSimDoc('http://127.0.0.1:8080/mesh-node/n1/sim_ONT_be6500c/home__overview.html', {
  _qsa: (sel) => (sel.includes('li.MuiMenuItem-root') ? [wanMenuLi] : [])
}));
assert(r[0].text.includes('Bước 5: Chọn mục "WAN"'), `Got: ${r[0].text}`);

// On advanced__wan.html
const radio10 = mkEl({ value: '10', checked: false });
const protoInp = mkEl({ value: 'static' });
const wanUser = mkEl({ value: '' });
const wanPass = mkEl({ value: '' });
const wanSave = mkEl({ textContent: 'Save' });
const wanDoc = makeSimDoc('http://127.0.0.1:8080/mesh-node/n1/sim_ONT_be6500c/advanced__wan.html', {
  'mui-component-select-ipv4Settings.protocol': mkEl({ id: 'mui-component-select-ipv4Settings.protocol' }),
  _qs: (sel) => {
    if (sel.includes('input[name="radio"][value="10"]')) return radio10;
    if (sel.includes('input[name="ipv4Settings.protocol"]')) return protoInp;
    if (sel.includes('ipv4Settings.pppoe.username')) return wanUser;
    if (sel.includes('ipv4Settings.pppoe.password')) return wanPass;
    if (sel.includes('alternative-layout--submit')) return wanSave;
    return null;
  },
  _qsa: (sel) => (sel.includes('input[name="radio"]') ? [radio10] : [])
});

// If radio 10 unchecked -> asks to choose IPv4 & IPv6
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ONT_be6500c', lesson, wanDoc);
assert(r[0].text.includes('IPv4 & IPv6'), `Got: ${r[0].text}`);

radio10.checked = true;
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ONT_be6500c', lesson, wanDoc);
assert(r[0].text.includes('Bước 6:') && r[0].text.includes('PPPoE'), `Got: ${r[0].text}`);

protoInp.value = 'pppoe';
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ONT_be6500c', lesson, wanDoc);
assert(r[0].text.includes('Bước 7: Nhập Username: hnfdl-123456-789'), `Got: ${r[0].text}`);

wanUser.value = 'hnfdl-123456-789';
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ONT_be6500c', lesson, wanDoc);
assert(r[0].text.includes('Bước 8: Nhập Password: d123456'), `Got: ${r[0].text}`);

wanPass.value = 'd123456';
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ONT_be6500c', lesson, wanDoc);
assert(r[0].text.includes('Bước 9: Nhấn nút "Save"'), `Got: ${r[0].text}`);

// Phase Wi-Fi General (Bước 10 -> 14)
guideCtx._be6500cWanStep2Saved = true;
mockWin._be6500cWanStep2Saved = true;

r = guideCtx.getMeshTopologyGuidePopupsForDoc('ONT_be6500c', lesson, wanDoc);
assert(r[0].text.includes('Bước 10:') && r[0].text.includes('Wi-Fi'), `Got: ${r[0].text}`);

const genMenuLi = mkEl({ textContent: 'General' });
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ONT_be6500c', lesson, makeSimDoc('http://127.0.0.1:8080/mesh-node/n1/sim_ONT_be6500c/advanced__wan.html', {
  _qsa: (sel) => (sel.includes('li.MuiMenuItem-root') ? [genMenuLi] : [])
}));
assert(r[0].text.includes('Bước 11: Chọn mục "General"'), `Got: ${r[0].text}`);

const sepEl = mkEl({ type: 'checkbox', checked: true });
const ssidEl = mkEl({ value: '' });
const passEl = mkEl({ value: '' });
const wifiSave = mkEl({ textContent: 'Save' });
const wifiDoc = makeSimDoc('http://127.0.0.1:8080/mesh-node/n1/sim_ONT_be6500c/wifi__general.html', {
  _qs: (sel) => {
    if (sel.includes('useSeparateNetwork')) return sepEl;
    if (sel.includes('networks.1.name')) return ssidEl;
    if (sel.includes('networks.1.passphrase')) return passEl;
    if (sel.includes('alternative-layout--submit')) return wifiSave;
    return null;
  }
});

r = guideCtx.getMeshTopologyGuidePopupsForDoc('ONT_be6500c', lesson, wifiDoc);
assert(r[0].text.includes('Use separate network'), `Got: ${r[0].text}`);

sepEl.checked = false;
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ONT_be6500c', lesson, wifiDoc);
assert(r[0].text.includes('Bước 12: Nhập SSID Name: FPT Telecom'), `Got: ${r[0].text}`);

ssidEl.value = 'FPT Telecom';
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ONT_be6500c', lesson, wifiDoc);
assert(r[0].text.includes('Bước 13: Nhập WPA Key: fpt12345'), `Got: ${r[0].text}`);

passEl.value = 'fpt12345';
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ONT_be6500c', lesson, wifiDoc);
assert(r[0].text.includes('Bước 14: Nhấn nút "Save"'), `Got: ${r[0].text}`);

// Phase Canvas Wiring (Bước 15 -> 19)
guideCtx._ftcWifiStep2Saved = true;
guideCtx._be6500cWifiStep2Saved = true;
mockWin._ftcWifiStep2Saved = true;
mockWin._be6500cWifiStep2Saved = true;

r = guideCtx.getMeshTopologyGuidePopupsForDoc('ONT_be6500c', lesson, wifiDoc);
assert(r[0].text.includes('Bước 15: Bấm "⬅ Quay lại Sơ đồ Canvas"'), `Got: ${r[0].text}`);

r = guideCtx.getMeshTopologyGuidePopupsForDoc('ONT_be6500c', lesson, makeCanvasDoc(false));
assert(r[0].text.includes('Bước 16: Bấm chọn "🔌 Nối Cáp Mạng"'), `Got: ${r[0].text}`);

canvasState.currentTool = 'wire';
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ONT_be6500c', lesson, makeCanvasDoc(false));
assert(r[0].text.includes('Bước 17: Chọn cổng LAN 1 trên ONT BE6500C'), `Got: ${r[0].text}`);

canvasState.wireStartNodeId = 'n1';
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ONT_be6500c', lesson, makeCanvasDoc(false));
assert(r[0].text.includes('Bước 18: Chọn cổng LAN 1 (1GE) trên AP BE6500C'), `Got: ${r[0].text}`);

canvasState.links = [{ id: 'l1', srcId: 'n1', srcPort: 'LAN1_25GE', tgtId: 'n2', tgtPort: 'LAN1_1GE' }];
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ONT_be6500c', lesson, makeCanvasDoc(false));
assert(r[0].text.includes('Bước 19: Double-click mở lại ONT BE6500C'), `Got: ${r[0].text}`);

// Phase Topology Check (Bước 20 -> 23)
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ONT_be6500c', lesson, wifiDoc);
assert(r[0].text.includes('Bước 20:') && r[0].text.includes('Home'), `Got: ${r[0].text}`);

const topoMenuLi = mkEl({ textContent: 'Topology' });
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ONT_be6500c', lesson, makeSimDoc('http://127.0.0.1:8080/mesh-node/n1/sim_ONT_be6500c/home__overview.html', {
  _qsa: (sel) => (sel.includes('li.MuiMenuItem-root') ? [topoMenuLi] : [])
}));
assert(r[0].text.includes('Bước 21: Chọn mục "Topology"'), `Got: ${r[0].text}`);

// Topology loaded WITHOUT Extender
const topoDocEmpty = makeSimDoc('http://127.0.0.1:8080/mesh-node/n1/sim_ONT_be6500c/home__topology.html', {
  _qs: (sel) => {
    if (sel === '.css-6n4fw9' || sel === 'svg.css-whh5e5') return mkEl();
    return null;
  }
});
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ONT_be6500c', lesson, topoDocEmpty);
assert(r[0].text.includes('Chưa thấy AP BE6500C'), `Got: ${r[0].text}`);
assert.strictEqual(guideCtx._ftcTopoChecked, false);

// Topology loaded WITH online Extender
const topoDocReady = makeSimDoc('http://127.0.0.1:8080/mesh-node/n1/sim_ONT_be6500c/home__topology.html', {
  _qs: (sel) => {
    if (sel === '.css-6n4fw9' || sel === 'svg.css-whh5e5' || sel === '[data-ftc-topo-role="extender"]') return mkEl();
    return null;
  }
});
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ONT_be6500c', lesson, topoDocReady);
assert(r[0].text.includes('Bước 22: Xác nhận AP BE6500C'), `Got: ${r[0].text}`);
assert.strictEqual(guideCtx._ftcTopoChecked, true);

// Outer portal submit step -> Bước 23
r = guideCtx.getMeshTopologyGuidePopupsForDoc('ONT_be6500c', lesson, {
  getElementById: (id) => (id === 'btn-submit-lab' ? { id: 'btn-submit-lab' } : null)
});
assert(r[0].text.includes('Bước 23: Bấm nút "Nộp bài & Chấm điểm"'), `Got: ${r[0].text}`);

console.log('✓ All sequential tooltips for LAB_ONT_BE6500C_07 verified cleanly from Bước 1 to Bước 23!');
