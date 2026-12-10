/**
 * tests/test_mesh_ax3000s_sequential_wizard.js
 * Comprehensive contract test verifying the 28-step Live Sequential Validation Wizard
 * and simulated LuCI backend persistence for Bài 7 (LAB_AX3000S_07: ONT AX3000S + AP AX3000S).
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
assert.strictEqual(lesson.meshLabScenario, 'p3_mesh_ax3000s_ap');
assert.deepStrictEqual(lesson.meshRequiredDevices, ['ax3000s', 'ax3000s_ap']);
assert(lesson.displayTitle.includes('Bài 7 - Cấu hình Mesh ONT AX3000S với AP AX3000S'));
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
assert(appCode.includes('Bước 25: Chọn cổng LAN 1 trên AP AX3000S'), 'app.js must define Bước 25 AP LAN1 for LAB_AX3000S_07');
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

// 9. Execute real LuCI views (wlanMesh.js + wancfg.js btnSave) & verify async POST-before-postMessage + cache-bust hashes
{
  const crypto = require('crypto');
  const appHtmlPath = path.join(rootDir, 'simulators/sim_ax3000s/www/app.html');
  const appHtml = fs.readFileSync(appHtmlPath, 'utf8');
  for (const rel of [
    'sim/backend.js',
    'sim/backend-ext.js',
    'sim/net-mock.js',
    'menu.js',
    'luci-static/resources/sk_gateway.js'
  ]) {
    const fileBuf = fs.readFileSync(path.join(rootDir, 'simulators/sim_ax3000s/www', rel));
    const norm = Buffer.from(fileBuf.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
    const hash = crypto.createHash('sha256').update(norm).digest('hex').slice(0, 16);
    assert(appHtml.includes(`${rel}?v=${hash}`), `app.html must include cache-busted ${rel}?v=${hash}`);
  }

  const cryptoCode = fs.readFileSync(path.join(rootDir, 'simulators/sim_ax3000s/www/luci-static/resources/crypto-js.js'), 'utf8');
  const backendCode = fs.readFileSync(path.join(rootDir, 'simulators/sim_ax3000s/www/sim/backend.js'), 'utf8');
  const wlanMeshCode = fs.readFileSync(path.join(rootDir, 'simulators/sim_ax3000s/www/luci-static/resources/view/skgwfpt/wlanMesh.js'), 'utf8');
  const wancfgCode = fs.readFileSync(path.join(rootDir, 'simulators/sim_ax3000s/www/luci-static/resources/view/skgwfpt/wancfg.js'), 'utf8');

  const elements = {};
  const makeEl = (id, tag) => {
    if (!elements[id]) {
      elements[id] = {
        id,
        tagName: tag || 'INPUT',
        value: '',
        checked: false,
        disabled: false,
        style: {},
        children: [],
        innerHTML: '',
        focus() {},
        appendChild() {},
        setAttribute() {}
      };
    }
    return elements[id];
  };
  [
    'Frm_MapEnableOn', 'Frm_DeviceRole', 'Frm_Steering', 'btn_mesh_ok', 'toposhow_mode', 'wan_mesh', 'toposhow',
    'agenttips', 'mesh_cfg', 'wanindex', 'wanform', 'wan_entry_list', 'seletall', 'btn_add', 'btn_edit', 'btn_del',
    'portbindtable', 'lan_port_list', 'IpVersion', 'connMode', 'serviceMode', 'vlanMode', 'vlanID', 'multiVID',
    'd8021', 'mtu', 'nat', 'ipAddr', 'netMask', 'defGW', 'firstDns', 'secondDns', 'userName', 'uPsd', 'dialMode',
    'idleTime', 'EnableStaticIp', 'pppStaticIPAddress', 'pppStaticSubnetMask', 'pppStaticStartAddress',
    'pppStaticEndAddress', 'enblIANA', 'defaultroute', 'defaultroutev6', 'wanAddress6', 'wanAddress6prefix',
    'wanGateway6', 'enblPD', 'delegatePrefix', 'delegatePrefixLen', 'dns6Primary', 'dns6Secondary', 'enbl6RD',
    'ipv6rdBrAddr', 'ipv6rdIpv4MaskLen', 'ipv6rdPrefix', 'ipv6rdPrefixLen', 'enblDSLite', 'dsLiteServer',
    'enable', 'ipprotopppoe', 'ipprotodhcp', 'wantittleinfo', 'span_mtu', 'nattable', 'PDTable', 'PDTableStatic',
    'static6Table', 'IANATable', 'dialTable', 'pppStaticIPEnableTable', 'dnsv6Table', 'ipv6rdTable', 'dsliteTable',
    'ipversionmode', 'Networkconfigid', 'ipv6Table', 'bridgeapply', 'noipv6apply', 'fullapply', 'vlanvfg',
    'OnDemandTable', 'default_route', 'default_routev6', 'dnsv6disable', 'dnsv6enable', 'autoOption'
  ].forEach(id => makeEl(id));
  elements.connMode.value = 'route';
  elements.IpVersion.value = '2';
  elements.serviceMode.value = '8';
  elements.vlanMode.value = '1';
  elements.dialMode.value = '1';
  elements.enblIANA.value = '0';
  elements.Frm_Steering.value = '-70';
  elements.ipprotopppoe.value = 'pppoe';
  elements.ipprotodhcp.value = 'dhcp';
  for (let i = 0; i < 6; i++) makeEl('LanPort' + i, 'INPUT');

  const formObj = new Proxy(elements, { get(t, k) { return t[k] || makeEl(String(k)); } });
  const warns = [];
  const events = [];
  let resolvePost;
  let postResolved = false;

  function jqWrap(sel) {
    let list = [];
    if (typeof sel === 'string') {
      if (sel.trim().startsWith('<')) list = [{ _html: sel, _kids: [], style: {}, _render() { return this._html + this._kids.map(k => (typeof k === 'string' ? k : k._render())).join(''); } }];
      else if (sel.startsWith('#')) list = [makeEl(sel.slice(1))];
      else if (sel.includes("name='rml'") || sel.includes('name="rml"')) {
        list = [
          Object.assign(makeEl('rml0'), { checked: true, value: '1' }),
          Object.assign(makeEl('rml1'), { checked: true, value: '8' })
        ];
      } else if (sel.includes('value=\'dhcp\'')) {
        list = [elements.ipprotodhcp];
      } else if (sel.includes('value=\'pppoe\'')) {
        list = [elements.ipprotopppoe];
      } else if (sel.includes('name="ipproto"]:checked')) {
        list = elements.ipprotopppoe.checked ? [elements.ipprotopppoe] : [elements.ipprotodhcp];
      } else if (sel.includes('dnsv6mode')) {
        list = [elements.dnsv6enable];
      }
    } else if (sel && typeof sel === 'object') {
      list = sel[0] ? [sel[0]] : [sel];
    }
    const wrapper = {
      length: list.length,
      val(v) {
        if (v !== undefined) {
          if (list[0]) list[0].value = String(v);
          return this;
        }
        return list[0] ? list[0].value : '';
      },
      prop(k, v) {
        if (v !== undefined) {
          list.forEach(e => {
            e[k] = v;
            if (k === 'checked' && e === elements.ipprotopppoe && v) elements.ipprotodhcp.checked = false;
            if (k === 'checked' && e === elements.ipprotodhcp && v) elements.ipprotopppoe.checked = false;
          });
          return this;
        }
        return list[0] ? Boolean(list[0][k]) : false;
      },
      attr() { return this; },
      show() { if (list[0]) list[0].style.display = 'block'; return this; },
      hide() { if (list[0]) list[0].style.display = 'none'; return this; },
      fadeIn() { return this.show(); },
      empty() { if (list[0]) { list[0].innerHTML = ''; if (list[0]._kids) list[0]._kids = []; } return this; },
      append(h) {
        const target = list[0];
        if (!target) return this;
        if (target._kids) {
          target._kids.push((h && typeof h === 'object' && h[0]) ? h[0] : String(h));
        } else {
          const htmlStr = (h && typeof h === 'object' && h[0]) ? (typeof h[0]._render === 'function' ? h[0]._render() : (h[0].innerHTML || '')) : String(h);
          target.innerHTML = (target.innerHTML || '') + htmlStr;
        }
        return this;
      },
      appendTo(target) {
        if (target && typeof target.append === 'function') {
          target.append(this);
        }
        return this;
      },
      html(h) {
        if (h !== undefined) {
          if (list[0]) list[0].innerHTML = String(h);
          return this;
        }
        return list[0] ? list[0].innerHTML : '';
      },
      is(q) {
        if (q === ':checked') return Boolean(list[0] && list[0].checked);
        if (q === ':visible') return Boolean(list[0] && list[0].style.display !== 'none');
        return false;
      },
      css() { return this; },
      children() { return this; },
      eq() { return this; },
      parents() { return this; },
      parent() { return this; },
      closest() { return this; },
      next() { return this; },
      prev() { return this; },
      find() { return this; },
      hasClass() { return false; },
      addClass() { return this; },
      removeClass() { return this; },
      jOrgChart() { return this; }
    };
    list.forEach((el, idx) => { wrapper[idx] = el; });
    return wrapper;
  }
  jqWrap.each = (arr, fn) => {
    if (Array.isArray(arr)) arr.forEach((v, i) => fn(i, v));
    else if (arr) Object.keys(arr).forEach(k => fn(k, arr[k]));
  };

  let topoRenderCalls = 0;
  const domCtx = {
    location: { pathname: '/mesh-node/node-1/sim_ax3000s/app.html' },
    __FPT_MESH_NODE_ID: 'node-1',
    __FPT_SIM_ID: 'sim_ax3000s',
    __AX3000S_INIT_STATE: { mesh: { enable: 0, role: 'Auto', meshroleexchange: 0, nodes: [] } },
    oldpath: 'wlanBasicSetting5g', // Deliberately NOT 'wlanMesh' yet during pageLoad!
    ft_passthrough_bridge: '0',
    lanPortNum: '4',
    document: {
      forms: [formObj],
      getElementById: (id) => (id === 'toposhow' ? elements.toposhow : elements[id] || makeEl(id)),
      querySelectorAll: () => []
    },
    $: jqWrap,
    jQuery: jqWrap,
    _: (s) => s,
    setChecked: (id, v) => { makeEl(id).checked = Boolean(v); },
    getChecked: (id) => Boolean(makeEl(id).checked),
    setValue: (id, v) => { makeEl(id).value = String(v); },
    getValue: (id) => makeEl(id).value,
    warninfo_show: (msg) => { warns.push(msg); },
    hide_mode: () => {},
    isNumber: (v) => /^\d+$/.test(String(v)),
    getAES: (txt) => {
      const k = domCtx.CryptoJS.enc.Utf8.parse(domCtx.SIM.DEV.key);
      const iv = domCtx.CryptoJS.enc.Utf8.parse('0000000000000000');
      return domCtx.CryptoJS.AES.encrypt(String(txt), k, { iv, mode: domCtx.CryptoJS.mode.CBC, padding: domCtx.CryptoJS.pad.Pkcs7 }).toString();
    },
    sk_auth_post: (req, cb) => {
      const fill = (d) => ({ jsonrpc: '2.0', method: 'call', id: d.id, params: ['sim_session_01'].concat(d.params) });
      const payload = Array.isArray(req) ? req.map(fill) : fill(req);
      const res = domCtx.SIM.handleRpc(payload);
      if (typeof cb === 'function') cb(res);
    },
    sk_auth_apply: (req, cb) => {
      const fill = (d) => ({ jsonrpc: '2.0', method: 'call', id: d.id, params: ['sim_session_01'].concat(d.params) });
      const payload = Array.isArray(req) ? req.map(fill) : fill(req);
      const res = domCtx.SIM.handleRpc(payload);
      if (typeof cb === 'function') cb(res);
    },
    fetch: (url, opts) => {
      if (opts && opts.method === 'POST') {
        return new Promise((res) => {
          resolvePost = () => {
            postResolved = true;
            events.push('post_resolved');
            res({ ok: true, json: () => Promise.resolve({ ok: true }) });
          };
          setTimeout(resolvePost, 5);
        });
      }
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({
          mesh: {
            nodes: [{ role: 2, mac: '5C:1A:6F:C3:A2:61', ip: '192.168.1.200', model: 'AP-AX3000CV2', backhaul: 'Ethernet' }]
          }
        })
      });
    },
    parent: {
      postMessage: (m) => {
        if (m && m.type === 'fpt_mesh_fw_saved') {
          assert.strictEqual(postResolved, true, 'postMessage must fire AFTER /api/sim-state POST resolves');
          events.push('postMessage:' + m.savedPage);
        }
      }
    },
    top: { postMessage: () => {} },
    setTimeout: (fn, ms) => (typeof fn === 'function' ? setTimeout(fn, ms) : 1),
    clearTimeout,
    setInterval: () => 1,
    clearInterval,
    console
  };
  domCtx.window = domCtx;
  domCtx.self = domCtx;
  domCtx.sk_isValidIpAddress6 = (v) => typeof v === 'string' && v.includes(':');
  Object.keys(elements).forEach(k => { domCtx[k] = elements[k]; });
  vm.createContext(domCtx);
  vm.runInContext(cryptoCode, domCtx);
  vm.runInContext(backendCode, domCtx);
  vm.runInContext(wlanMeshCode, domCtx);
  const origMeshTopoShow = domCtx.meshTopo_show;
  domCtx.meshTopo_show = function (data) {
    topoRenderCalls++;
    return origMeshTopoShow(data);
  };

  // Run wlanMesh pageLoad + save Controller
  domCtx.pageLoad();
  domCtx.setChecked('Frm_MapEnableOn', true);
  domCtx.setValue('Frm_DeviceRole', '1');
  domCtx.meshcfg_apply();

  // Run real wancfg pageLoad + Add PPPoE + btnSave TWICE (ensuring zero TR069ExistedError!)
  vm.runInContext(wancfgCode, domCtx);
  domCtx.pageLoad();
  domCtx.addwan();
  elements.ipprotopppoe.checked = true;
  elements.ipprotodhcp.checked = false;
  domCtx.selectipproto();
  elements.userName.value = 'sgfdl-123456-789';
  elements.uPsd.value = 'd123456';
  domCtx.btnSave();
  domCtx.addwan();
  elements.ipprotopppoe.checked = true;
  elements.ipprotodhcp.checked = false;
  domCtx.selectipproto();
  elements.userName.value = 'sgfdl-123456-789';
  elements.uPsd.value = 'd123456';
  domCtx.btnSave();

  setTimeout(() => {
    assert.deepStrictEqual(warns, [], 'Real LuCI wancfg btnSave must produce zero validation warnings');
    assert.strictEqual(domCtx.SIM.WAN[0].proto, 'pppoe');
    assert.strictEqual(domCtx.SIM.WAN[0].pppoename, 'sgfdl-123456-789');
    assert.strictEqual(domCtx.SIM.WAN[0].pppoepwd, 'd123456');
    assert(events.includes('post_resolved') && events.includes('postMessage:wancfg'), 'Must complete HTTP persist before signaling parent');
    assert(topoRenderCalls >= 2, 'Syncing nodes from Python must re-render meshTopo_show even when #toposhow DOM is visible');
    assert(
      elements.toposhow.innerHTML.includes('Agent') && elements.toposhow.innerHTML.includes('Controller'),
      `Rendered MESH Topology DOM must show both Controller and Agent (calls=${topoRenderCalls}, html=${elements.toposhow.innerHTML})`
    );
    console.log('✅ ALL 28-STEP SEQUENTIAL WIZARD, REAL LUCI DOM & BACKEND PERSISTENCE TESTS FOR AX3000S PASSED!');
  }, 50);
}
