/**
 * tests/test_mesh_ax3000s_sequential_wizard.js
 * Comprehensive contract test verifying the 28-step Live Sequential Validation Wizard
 * and simulated LuCI backend persistence for Bài 7 (LAB_AX3000S_07: ONT AX3000S + AP AX3000CV2).
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const rootDir = path.join(__dirname, '..');

// 1. Verify devices/ax3000s/lessons/bai7.js loads and registers LAB_AX3000S_07
const lessonCode = fs.readFileSync(path.join(rootDir, 'devices/ax3000s/lessons/bai7.js'), 'utf8');
const mockLessonWin = { DEVICE_AX3000S_LESSONS: [] };
new Function('window', lessonCode)(mockLessonWin);

assert.strictEqual(mockLessonWin.DEVICE_AX3000S_LESSONS.length, 1);
const lesson = mockLessonWin.DEVICE_AX3000S_LESSONS[0];
assert.strictEqual(lesson.id, 'LAB_AX3000S_07');
assert.strictEqual(lesson.isMeshTopologyLab, true);
assert.strictEqual(lesson.meshLabScenario, 'p3_mesh_ax3000s');
assert.deepStrictEqual(lesson.meshRequiredDevices, ['ax3000s', 'ax3000c']);
assert(lesson.displayTitle.includes('Bài 7 - Cấu hình Mesh ONT AX3000S với AX3000CV2'));
assert(typeof lesson.grading.customGrading === 'function');

// 2. Verify app.js login button selector & flag resets for LAB_AX3000S_07
const appCode = fs.readFileSync(path.join(rootDir, 'app.js'), 'utf8');
assert(appCode.includes('.btn-login'), 'app.js login selector must include .btn-login for AX3000S login.html');
assert(appCode.includes('window._sMeshStep1Saved = false;'), 'app.js must reset _sMeshStep1Saved');
assert(appCode.includes('window._sWanStep2Saved = false;'), 'app.js must reset _sWanStep2Saved');
assert(appCode.includes('window._sWifi2gSaved = false;'), 'app.js must reset _sWifi2gSaved');
assert(appCode.includes('window._sWifi5gSaved = false;'), 'app.js must reset _sWifi5gSaved');
assert(appCode.includes('Bước 22: Bấm "⬅ Sơ đồ Canvas"'), 'app.js must define Bước 22 back-to-canvas for LAB_AX3000S_07');
assert(appCode.includes('Bước 23: Bấm chọn "🔌 Nối Cáp Mạng"'), 'app.js must define Bước 23 wire tool for LAB_AX3000S_07');
assert(appCode.includes('Bước 24: Chọn cổng LAN 1 trên ONT AX3000S'), 'app.js must define Bước 24 ONT LAN1 for LAB_AX3000S_07');
assert(appCode.includes('Bước 25: Chọn cổng LAN 1 trên AP AX3000CV2'), 'app.js must define Bước 25 AP LAN1 for LAB_AX3000S_07');
assert(appCode.includes('Bước 26: Double-click mở lại ONT AX3000S kiểm tra Topology'), 'app.js must define Bước 26 reopen ONT for LAB_AX3000S_07');
assert(appCode.includes('Bước 28: Bấm nút "Nộp bài & Chấm điểm"'), 'app.js must define Bước 28 submit for LAB_AX3000S_07');

// 3. Load devices/ax3000s/tooltips/bai7.js in mock environment
const bai7Code = fs.readFileSync(path.join(rootDir, 'devices/ax3000s/tooltips/bai7.js'), 'utf8');
assert(!bai7Code.includes('Bước 1.1'), 'Must not have decimal step numbers');

const postedMessages = [];
const mockTooltipWin = {
  TOOLTIPS_AX3000S: {},
  postMessage: (msg) => postedMessages.push(msg)
};
mockTooltipWin.top = mockTooltipWin;
mockTooltipWin.parent = mockTooltipWin;

new Function('window', 'document', bai7Code)(mockTooltipWin, {});
const T = mockTooltipWin.TOOLTIPS_AX3000S;
assert(typeof T.getMeshBai7LiveStep === 'function', 'getMeshBai7LiveStep must be exported');

// Helper creating mock LuCI SPA document (note: url stays /sim_ax3000s/app.html, view changes via defaultView.oldpath!)
function createSpaDoc(oldpath, selectors) {
  const listeners = {};
  const makeInteractiveEl = (base) => {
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
  };
  Object.keys(selectors).forEach(k => {
    selectors[k] = makeInteractiveEl(selectors[k]);
  });

  return {
    defaultView: { oldpath: oldpath || '' },
    location: { href: '/sim_ax3000s/app.html?v=1000', pathname: '/sim_ax3000s/app.html', search: '?v=1000', hash: '' },
    addEventListener: (ev, fn) => { listeners[ev] = fn; },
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
  };
}

// 4. Test Phase 1: Mesh Controller (Bước 4 -> Bước 7)
{
  // Step 4a: On devinfo, WLAN submenu hidden -> click WLAN
  const docDevInfo = createSpaDoc('devinfo', {
    '#layer2-ul-wlan': { style: { display: 'none' } },
    '#Sky_WLAN li': {}
  });
  const s4a = T.getMeshBai7LiveStep(docDevInfo, 'mesh');
  assert(s4a[0].text.startsWith('Bước 4: Chọn menu "WLAN"'), `Unexpected Step 4a: ${s4a[0].text}`);

  // Step 4b: WLAN submenu visible -> click Mesh
  const docWlanOpen = createSpaDoc('wlanBasicSetting2g', {
    '#layer2-ul-wlan': { style: { display: 'block' } },
    '#layer2-leaf-wlanmesh .dt': {}
  });
  const s4b = T.getMeshBai7LiveStep(docWlanOpen, 'mesh');
  assert(s4b[0].text.startsWith('Bước 4: Chọn menu con "Mesh"'), `Unexpected Step 4b: ${s4b[0].text}`);

  // Step 5: In wlanMesh, Mesh Enable unchecked -> targets visible label[for="Frm_MapEnableOn"] first
  const meshState = {
    '#Frm_MapEnableOn': { checked: false, value: '0' },
    '#Frm_DeviceRole': { value: '3' },
    '#btn_mesh_ok': {}
  };
  const docMesh = createSpaDoc('wlanMesh', meshState);
  const s5 = T.getMeshBai7LiveStep(docMesh, 'mesh');
  assert.strictEqual(s5[0].text, 'Bước 5: Bật Mesh Enable');
  assert(s5[0].selector.startsWith('label[for="Frm_MapEnableOn"]'), 'Must target visible checkbox label first');

  // Step 6: Enable checked, Role is Auto ('3') -> select Role: Controller
  meshState['#Frm_MapEnableOn'].checked = true;
  const s6 = T.getMeshBai7LiveStep(docMesh, 'mesh');
  assert.strictEqual(s6[0].text, 'Bước 6: Chọn Role: Controller');

  // Clicking Save while Role is still '3' MUST NOT mark _sMeshStep1Saved
  meshState['#btn_mesh_ok'].click();
  assert.strictEqual(Boolean(mockTooltipWin._sMeshStep1Saved), false, 'Should not mark saved when Role !== 1');

  // Step 7: Role set to '1' (Controller) -> click Save & Apply
  meshState['#Frm_DeviceRole'].value = '1';
  const s7 = T.getMeshBai7LiveStep(docMesh, 'mesh');
  assert(s7[0].text.startsWith('Bước 7: Bấm nút "Save & Apply"'));
  meshState['#btn_mesh_ok'].click();
  assert.strictEqual(mockTooltipWin._sMeshStep1Saved, true, 'Must set _sMeshStep1Saved after valid click');
}

// 5. Test Phase 2: WAN PPPoE (Bước 8 -> Bước 13)
{
  // Step 8: On wlanMesh, Network submenu hidden -> click Network
  const docBeforeWan = createSpaDoc('wlanMesh', {
    '#layer2-ul-network': { style: { display: 'none' } }
  });
  const s8 = T.getMeshBai7LiveStep(docBeforeWan, 'wan');
  assert(s8[0].text.startsWith('Bước 8: Chọn menu "Network"'));

  // Step 9: On wancfg, wanform hidden -> auto-reveals wanindex and points to #btn_add
  const wanState = {
    '#wanindex': { style: { display: 'none' } },
    '#wan_entry_list': { children: [{}] },
    '#wanform': { style: { display: 'none' } },
    '#btn_add': {},
    '#ipprotopppoe': { checked: false },
    '#userName': { value: '' },
    '#uPsd': { value: '' },
    '#Sky_Apply': {}
  };
  const docWan = createSpaDoc('wancfg', wanState);
  const s9 = T.getMeshBai7LiveStep(docWan, 'wan');
  assert.strictEqual(wanState['#wanindex'].style.display, 'block', 'Must reveal #wanindex immediately if entries loaded');
  assert(s9[0].text.startsWith('Bước 9: Bấm nút "Add"'));

  // Step 10: After clicking Add, wanform opens with DHCP default (ipprotopppoe.checked === false) -> select PPPoE!
  wanState['#wanindex'].style.display = 'none';
  wanState['#wanform'].style.display = 'block';
  const s10 = T.getMeshBai7LiveStep(docWan, 'wan');
  assert.strictEqual(s10[0].text, 'Bước 10: Chọn chế độ kết nối: PPPoE');

  // Step 11: PPPoE radio selected -> Username
  wanState['#ipprotopppoe'].checked = true;
  const s11 = T.getMeshBai7LiveStep(docWan, 'wan');
  assert.strictEqual(s11[0].text, 'Bước 11: Nhập PPPoE Username: sgfdl-123456-789');

  // Step 12: Username filled -> Password
  wanState['#userName'].value = 'sgfdl-123456-789';
  const s12 = T.getMeshBai7LiveStep(docWan, 'wan');
  assert.strictEqual(s12[0].text, 'Bước 12: Nhập PPPoE Password: d123456');

  // Wrong password -> stays on Step 12, clicking Save does NOT advance
  wanState['#uPsd'].value = 'wrong';
  assert.strictEqual(T.getMeshBai7LiveStep(docWan, 'wan')[0].text, 'Bước 12: Nhập PPPoE Password: d123456');
  wanState['#Sky_Apply'].click();
  assert.strictEqual(Boolean(mockTooltipWin._sWanStep2Saved), false);

  // Step 13: Correct password -> Save & Apply
  wanState['#uPsd'].value = 'd123456';
  const s13 = T.getMeshBai7LiveStep(docWan, 'wan');
  assert(s13[0].text.startsWith('Bước 13: Bấm nút "Save & Apply"'));
  wanState['#Sky_Apply'].click();
  assert.strictEqual(mockTooltipWin._sWanStep2Saved, true);
}

// 6. Test Phase 3: Wi-Fi 2.4G (Bước 14..17) AND Wi-Fi 5G (Bước 18..21)
{
  // Step 14: From wancfg -> click WLAN
  const docFromWan = createSpaDoc('wancfg', {
    '#layer2-ul-wlan': { style: { display: 'none' } }
  });
  const s14 = T.getMeshBai7LiveStep(docFromWan, 'wifi');
  assert(s14[0].text.startsWith('Bước 14: Chọn menu "WLAN"'));

  // Step 15..17 on 2.4G page (oldpath === 'wlanBasicSetting2g')
  const wifi2gState = {
    '#layer2-ul-wlan': { style: { display: 'block' } },
    '#layer2-leaf-wlanaband > .dt': {},
    '#Txt_SSID': { value: '' },
    '#Pwd_WpaPsk': { value: '' },
    '#button_apply': {}
  };
  const doc2g = createSpaDoc('wlanBasicSetting2g', wifi2gState);
  assert.strictEqual(T.getMeshBai7LiveStep(doc2g, 'wifi')[0].text, 'Bước 15: Nhập SSID 2.4G: FPT Telecom');

  wifi2gState['#Txt_SSID'].value = 'FPT Telecom';
  assert.strictEqual(T.getMeshBai7LiveStep(doc2g, 'wifi')[0].text, 'Bước 16: Nhập Password 2.4G: fpt12345');

  wifi2gState['#Pwd_WpaPsk'].value = 'fpt12345';
  assert(T.getMeshBai7LiveStep(doc2g, 'wifi')[0].text.startsWith('Bước 17: Bấm nút "Save & Apply" để lưu cấu hình Wi-Fi 2.4G'));

  // Clicking Save on 2.4G MUST set _sWifi2gSaved=true, MUST NOT set _ftcWifiStep2Saved=true yet!
  wifi2gState['#button_apply'].click();
  assert.strictEqual(mockTooltipWin._sWifi2gSaved, true);
  assert.strictEqual(Boolean(mockTooltipWin._ftcWifiStep2Saved), false, '5G is not saved yet — must NOT skip 5G!');

  // Step 18: Still on 2.4G page -> must prompt clicking "WLAN 5G" in left sidebar!
  const s18 = T.getMeshBai7LiveStep(doc2g, 'wifi');
  assert.strictEqual(s18[0].text, 'Bước 18: Chọn mục "WLAN 5G" ở menu trái');

  // Step 19..21: On 5G page (oldpath === 'wlanBasicSetting5g' + #11n_BandWidth5G, even though URL is still /sim_ax3000s/app.html!)
  const wifi5gState = {
    '#11n_BandWidth5G': {},
    '#Txt_SSID': { value: '' },
    '#Pwd_WpaPsk': { value: '' },
    '#button_apply': {}
  };
  const doc5g = createSpaDoc('wlanBasicSetting5g', wifi5gState);
  assert.strictEqual(T.getMeshBai7LiveStep(doc5g, 'wifi')[0].text, 'Bước 19: Nhập SSID 5G: FPT Telecom');

  wifi5gState['#Txt_SSID'].value = 'FPT Telecom';
  assert.strictEqual(T.getMeshBai7LiveStep(doc5g, 'wifi')[0].text, 'Bước 20: Nhập Password 5G: fpt12345');

  wifi5gState['#Pwd_WpaPsk'].value = 'fpt12345';
  assert(T.getMeshBai7LiveStep(doc5g, 'wifi')[0].text.startsWith('Bước 21: Bấm nút "Save & Apply" để lưu cấu hình Wi-Fi 5G'));

  wifi5gState['#button_apply'].click();
  assert.strictEqual(mockTooltipWin._sWifi5gSaved, true);
  assert.strictEqual(mockTooltipWin._ftcWifiStep2Saved, true, 'Now both 2.4G & 5G are saved!');
}

// 7. Test Phase 4: Topology Check (Bước 26 -> Bước 27)
{
  // Step 26: Re-opened ONT still on 5G page -> click Mesh in WLAN sidebar
  const docReopen = createSpaDoc('wlanBasicSetting5g', {
    '#layer2-ul-wlan': { style: { display: 'block' } },
    '#layer2-leaf-wlanmesh .dt': {}
  });
  const s26 = T.getMeshBai7LiveStep(docReopen, 'topo');
  assert.strictEqual(s26[0].text, 'Bước 26: Chọn menu con "Mesh" để kiểm tra Topology');

  // Step 27: On wlanMesh -> highlights #toposhow_mode, sets _ftcTopoChecked, posts FTC_MESH_TOPO_CHECKED
  const docTopo = createSpaDoc('wlanMesh', {
    '#toposhow_mode': { style: { display: 'none' } },
    '#toposhow': {}
  });
  const s27 = T.getMeshBai7LiveStep(docTopo, 'topo');
  assert.strictEqual(docTopo.getElementById('toposhow_mode').style.display, 'block');
  assert(s27[0].text.startsWith('Bước 27: Kiểm tra MESH Topology'));
  assert.strictEqual(mockTooltipWin._ftcTopoChecked, true);
  assert(postedMessages.some(m => m && m.type === 'FTC_MESH_TOPO_CHECKED'), 'Must post FTC_MESH_TOPO_CHECKED to top window');
}

// 8. Test simulated LuCI backend.js ubus handlers (Mesh Set + AES-encrypted WAN PPPoE Save)
{
  const cryptoCode = fs.readFileSync(path.join(rootDir, 'simulators/sim_ax3000s/www/luci-static/resources/crypto-js.js'), 'utf8');
  const backendCode = fs.readFileSync(path.join(rootDir, 'simulators/sim_ax3000s/www/sim/backend.js'), 'utf8');
  const persistedPayloads = [];
  const simCtx = {
    location: { pathname: '/mesh-node/node-1/sim_ax3000s/app.html' },
    __FPT_MESH_NODE_ID: 'node-1',
    __FPT_SIM_ID: 'sim_ax3000s',
    __AX3000S_INIT_STATE: { mesh: { enable: 0, role: 'Auto', meshroleexchange: 0, nodes: [] } },
    fetch: (url, opts) => {
      if (opts && opts.method === 'POST' && opts.body) {
        persistedPayloads.push({ url, body: JSON.parse(opts.body) });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
    },
    console
  };
  simCtx.window = simCtx;
  simCtx.parent = { postMessage: () => {} };
  simCtx.top = { postMessage: () => {} };
  vm.createContext(simCtx);
  vm.runInContext(cryptoCode, simCtx);
  vm.runInContext(backendCode, simCtx);

  // Initial Mesh state starts with enable=0, meshroleexchange=0 (Auto)
  const mInit = simCtx.SIM.dispatch('rtweb.mesh', 'wlanMeshGet', {})[1];
  assert.strictEqual(mInit.enable, 0);
  assert.strictEqual(mInit.meshroleexchange, 0);

  // Save Mesh Controller
  simCtx.SIM.dispatch('rtweb.mesh', 'wlanMeshSet', { enable: 1, role: 1, meshroleexchange: 1, rssi_threshhold: -70 });
  const mAfter = simCtx.SIM.dispatch('rtweb.mesh', 'wlanMeshGet', {})[1];
  assert.strictEqual(mAfter.enable, 1);
  assert.strictEqual(mAfter.role, 1);
  assert.strictEqual(mAfter.meshroleexchange, 1);
  assert(persistedPayloads.some(p => p.body.mesh && p.body.mesh.enable === 1 && p.body.mesh.role === 'Controller'));

  // Encrypt PPPoE password with exact firmware getAES key/iv and call add_WanConnection_encrypt
  const key = simCtx.CryptoJS.enc.Utf8.parse(simCtx.SIM.DEV.key);
  const iv = simCtx.CryptoJS.enc.Utf8.parse('0000000000000000');
  const encPwd = simCtx.CryptoJS.AES.encrypt('d123456', key, {
    iv,
    mode: simCtx.CryptoJS.mode.CBC,
    padding: simCtx.CryptoJS.pad.Pkcs7
  }).toString();

  simCtx.SIM.dispatch('gwweb.wancfg', 'add_WanConnection_encrypt', {
    enable: 1,
    networktype: 'pppoe',
    pppoename: 'sgfdl-123456-789',
    pppoepwd: encPwd,
    vlanmode: 1,
    vlanid: 0
  });
  const lastWan = persistedPayloads[persistedPayloads.length - 1].body.wan;
  assert.strictEqual(lastWan.proto, 'pppoe');
  assert.strictEqual(lastWan.userName, 'sgfdl-123456-789');
  assert.strictEqual(lastWan.uPsd, 'd123456');
}

console.log('✅ ALL 28-STEP SEQUENTIAL WIZARD & BACKEND PERSISTENCE TESTS FOR AX3000S PASSED!');
