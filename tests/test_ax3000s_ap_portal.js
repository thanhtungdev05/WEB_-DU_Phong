'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const portal = fs.readFileSync(path.join(root, 'portal.html'), 'utf8');
const appJs = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const migrationSql = fs.readFileSync(path.join(root, 'api/migrations/067_activate_ax3000s_ap_catalog.sql'), 'utf8');
const serverPy = fs.readFileSync(path.join(root, 'simulators/ax3000s_ap/src/server.py'), 'utf8');

function fileHashPrefix16(relPath) {
  let bytes = fs.readFileSync(path.join(root, relPath));
  if (/\.(?:css|js|svg)$/i.test(relPath)) {
    bytes = Buffer.from(bytes.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
  }
  return crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16);
}

const expectedScripts = [
  'devices/ax3000s_ap/tooltips/common_login.js',
  'devices/ax3000s_ap/tooltips/bai1.js',
  'devices/ax3000s_ap/tooltips/bai2.js',
  'devices/ax3000s_ap/tooltips/bai3.js',
  'devices/ax3000s_ap/tooltips/bai4.js',
  'devices/ax3000s_ap/tooltips/bai5.js',
  'devices/ax3000s_ap/tooltips/bai6.js',
  'devices/ax3000s_ap/lessons/bai1.js',
  'devices/ax3000s_ap/lessons/bai2.js',
  'devices/ax3000s_ap/lessons/bai3.js',
  'devices/ax3000s_ap/lessons/bai4.js',
  'devices/ax3000s_ap/lessons/bai5.js',
  'devices/ax3000s_ap/lessons/bai6.js',
  'devices/ax3000s_ap/data.js'
];

// 1. Verify script tags appear exactly once, ordering before devices/index.js, and 16-hex hashes in portal.html
const positions = expectedScripts.map((rel) => {
  const expectedHash = fileHashPrefix16(rel);
  const re = new RegExp(`<script\\s+src="${rel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\?v=${expectedHash}"`, 'g');
  const matches = portal.match(re) || [];
  assert.equal(matches.length, 1, `portal.html must include ${rel} exactly once with matching hash ${expectedHash}`);
  return portal.indexOf(rel);
});
for (let i = 1; i < positions.length; i++) {
  assert.ok(positions[i] > positions[i - 1], `Script order broken at ${expectedScripts[i]}`);
}
assert.ok(
  positions[positions.length - 1] < portal.indexOf('devices/index.js'),
  'devices/ax3000s_ap/data.js must load before devices/index.js'
);

// 2. Load AP AX3000S modules in VM alongside devices/index.js
const ctx = { console };
ctx.window = ctx;
vm.createContext(ctx);
for (const rel of expectedScripts) {
  vm.runInContext(fs.readFileSync(path.join(root, rel), 'utf8'), ctx, { filename: rel });
}
vm.runInContext(fs.readFileSync(path.join(root, 'devices/index.js'), 'utf8'), ctx, { filename: 'devices/index.js' });

const dev = ctx.DEVICE_AX3000S_AP;
assert.ok(dev, 'DEVICE_AX3000S_AP must be defined');
assert.equal(dev.id, 'ax3000s_ap');
assert.equal(dev.name, 'AP AX3000S');
assert.equal(dev.shortName, 'AX3000S_AP');
assert.equal(dev.folder, 'sim_ax3000s_ap');
assert.equal(dev.loginUrl, '/sim_ax3000s_ap/cgi-bin/luci/');
assert.equal(dev.port, 8099);
assert.ok(ctx.DEVICES.some((d) => d && d.id === 'ax3000s_ap'), 'DEVICES must include ax3000s_ap');

const lessons = dev.categories.flatMap((c) => c.lessons || []);
assert.equal(lessons.length, 6);
assert.deepEqual(Array.from(lessons, (l) => l.id), [
  'LAB_AX3000S_AP_01',
  'LAB_AX3000S_AP_02',
  'LAB_AX3000S_AP_03',
  'LAB_AX3000S_AP_04',
  'LAB_AX3000S_AP_05',
  'LAB_AX3000S_AP_06'
]);

const expectedRoutes = [
  '/sim_ax3000s_ap/cgi-bin/luci/admin/network/wancfg',
  '/sim_ax3000s_ap/cgi-bin/luci/admin/wlan/wlangband/wlanBasicSetting2g',
  '/sim_ax3000s_ap/cgi-bin/luci/admin/wlan/advance/wlanMapSettingAll',
  '/sim_ax3000s_ap/cgi-bin/luci/admin/network/lancfg/lancfgv4',
  '/sim_ax3000s_ap/cgi-bin/luci/admin/network/lancfg/lancfgv4',
  '/sim_ax3000s_ap/cgi-bin/luci/admin/advanced/nat/portforward'
];
lessons.forEach((l, i) => {
  assert.equal(l.practiceUrl, expectedRoutes[i], `${l.id} must route to real LuCI path`);
  assert.ok(Array.isArray(l.grading?.rules) && l.grading.rules.length > 0, `${l.id} needs grading rules`);
  assert.ok(Array.isArray(ctx.TOOLTIPS_AX3000S_AP[l.id]) && ctx.TOOLTIPS_AX3000S_AP[l.id].length > 0, `${l.id} needs tooltips`);
});

// 3. Verify tooltip selectors and continuous step numbering match real ax3000s_ap LuCI DOM
assert.ok(Array.isArray(ctx.TOOLTIPS_AX3000S_AP._common_login) && ctx.TOOLTIPS_AX3000S_AP._common_login.length === 2);
assert.match(ctx.TOOLTIPS_AX3000S_AP._common_login[0].selector, /#luci_username/);
assert.match(ctx.TOOLTIPS_AX3000S_AP._common_login[1].selector, /#luci_password/);
assert.match(ctx.TOOLTIPS_AX3000S_AP['LAB_AX3000S_AP_01'][0].selector, /#Sky_network_title/);
assert.match(ctx.TOOLTIPS_AX3000S_AP['LAB_AX3000S_AP_01'][1].selector, /#Sky_wancfg_title/);

const expectedStepCounts = {
  LAB_AX3000S_AP_01: 5,
  LAB_AX3000S_AP_02: 5,
  LAB_AX3000S_AP_03: 8,
  LAB_AX3000S_AP_04: 7,
  LAB_AX3000S_AP_05: 8,
  LAB_AX3000S_AP_06: 10
};

for (const [lessonId, totalSteps] of Object.entries(expectedStepCounts)) {
  const list = ctx.TOOLTIPS_AX3000S_AP[lessonId];
  assert.ok(Array.isArray(list), `${lessonId} tooltips must be an array`);
  const stepNums = [];
  for (const item of list) {
    const mainMatch = /^Bước (\d+):/.exec(item.text);
    if (mainMatch) {
      stepNums.push(Number(mainMatch[1]));
    } else {
      assert.match(item.text, /^Bước phụ:/, `${lessonId} non-numbered tooltip must use "Bước phụ:": ${item.text}`);
    }
  }
  assert.deepEqual(
    stepNums,
    Array.from({ length: totalSteps }, (_, idx) => idx + 1),
    `${lessonId} must number main steps consecutively 1..${totalSteps}`
  );
}

// 3a. Bai 1: direct edit TR069_INTERNET (no #btn_add, hide WAN Configuration helper on wancfg)
const tips1 = ctx.TOOLTIPS_AX3000S_AP['LAB_AX3000S_AP_01'];
assert.ok(!tips1.some((t) => String(t.selector).includes('#btn_add')), 'LAB_AX3000S_AP_01 must not have #btn_add');
const wanHelperTip = tips1.find((t) => String(t.selector).includes('#Sky_wancfg_title'));
assert.ok(wanHelperTip);
assert.match(wanHelperTip.text, /^Bước phụ:/);
assert.equal(wanHelperTip.page, 'network');
assert.equal(wanHelperTip.hideOnPage, 'wancfg');
assert.ok(tips1[2].selector.startsWith('#pppoeMode'), 'PPPoE tooltip must anchor visible #pppoeMode first');

// 3b. Bai 3: Band Steering is Bước 5; 2.4GHz Enable is conditional Bước phụ; Advance hides when submenu open
const tips3 = ctx.TOOLTIPS_AX3000S_AP['LAB_AX3000S_AP_03'];
const advanceTip3 = tips3.find((t) => /^Bước 2:/.test(t.text));
assert.ok(advanceTip3 && typeof advanceTip3.condition === 'function');
assert.equal(advanceTip3.condition({
  querySelector: () => ({}),
  defaultView: { getComputedStyle: () => ({ display: 'none' }) }
}), true);
assert.equal(advanceTip3.condition({
  querySelector: () => ({}),
  defaultView: { getComputedStyle: () => ({ display: 'block' }) }
}), false);
const bsTip3 = tips3.find((t) => t.text.includes('Tắt Band Steering'));
assert.ok(bsTip3 && bsTip3.text.startsWith('Bước 5:'));
const enable2gTip3 = tips3.find((t) => String(t.selector).includes('Chk_SsidEnable_2G_3'));
assert.ok(enable2gTip3 && enable2gTip3.text.startsWith('Bước phụ:') && typeof enable2gTip3.condition === 'function');
assert.equal(enable2gTip3.condition({ querySelector: () => ({ checked: true }) }), false);
assert.equal(enable2gTip3.condition({ querySelector: () => ({ checked: false }) }), true);

// 3c. Bai 4 & Bai 5: IPv4 Configuration helper is Bước phụ (only shown on lancfgv6, hidden on lancfgv4)
for (const lid of ['LAB_AX3000S_AP_04', 'LAB_AX3000S_AP_05']) {
  const tips = ctx.TOOLTIPS_AX3000S_AP[lid];
  const ipv4Tip = tips.find((t) => String(t.selector).includes('#Sky_IPv4_Configuration'));
  assert.ok(ipv4Tip, `${lid} needs #Sky_IPv4_Configuration helper`);
  assert.match(ipv4Tip.text, /^Bước phụ:/);
  assert.equal(ipv4Tip.page, 'lancfgv6');
  assert.equal(ipv4Tip.hideOnPage, 'lancfgv4');
}

// 3d. Bai 6: NAT helper is Bước phụ; Port Forwarding is Bước 2 across nat subpages
const tips6 = ctx.TOOLTIPS_AX3000S_AP['LAB_AX3000S_AP_06'];
const natHelper6 = tips6.find((t) => String(t.selector).includes('#layer2-leaf-nat'));
assert.ok(natHelper6);
assert.match(natHelper6.text, /^Bước phụ:/);
assert.equal(natHelper6.page, 'advanced');
assert.equal(natHelper6.hideOnPage, 'nat');
const pfStep6 = tips6.find((t) => String(t.selector).includes('#Sky_Port_Forwarding'));
assert.ok(pfStep6);
assert.match(pfStep6.text, /^Bước 2:/);
assert.equal(pfStep6.position, 'right');
assert.equal(pfStep6.page, 'nat');
assert.equal(pfStep6.hideOnPage, 'portforward');

// 4. Verify database migration 067
assert.match(migrationSql, /'DEV_AX3000S_AP',\s*'AX3000S',\s*'AP AX3000S'/);
for (let i = 1; i <= 6; i++) {
  assert.match(migrationSql, new RegExp(`'LAB_AX3000S_AP_0${i}'`));
}

// 5. Verify app.js hooks and isolated VM behavior
assert.match(appJs, /#luci_username.*#luci_password.*form#fLogin/);
assert.match(appJs, /normDev === 'ax3000s_ap'/);
assert.match(appJs, /\/sim_ax3000s_ap\/api\/reset/);

const evalFn = appJs.slice(appJs.indexOf('function evaluateLesson('), appJs.indexOf('function submitLab('));
const isSaveFn = appJs.slice(appJs.indexOf('function isSaveRequiredDevice('), appJs.indexOf('function populateDeviceDropdown('));
const isNoCfgFn = appJs.slice(appJs.indexOf('function isNoConfigDevice('), appJs.indexOf('function isSaveRequiredDevice('));
const clearFn = appJs.slice(appJs.indexOf('function clearLessonFields('), appJs.indexOf('window.ftcLayCheDo'));
const isDhcpFn = appJs.slice(appJs.indexOf('function isDhcpLesson('), appJs.indexOf('function clearLessonFields('));

const evalCtx = {
  console,
  currentDeviceId: 'ax3000s_ap',
  currentLessonId: 'LAB_AX3000S_AP_02',
  currentMode: 'guide',
  _trackingSession: null,
  _currentLesson: lessons[1],
  DEVICES: [dev],
  document: { getElementById: () => null },
  _sessionRuleCache: null,
  _sessionRuleCacheScope: null,
  _hasClickedSaveInGuide: false,
  _ftc2gSaved: false,
  deviceIframe: { contentWindow: {} },
  getAllAccessibleDocuments: () => []
};
evalCtx.window = evalCtx;
vm.createContext(evalCtx);
vm.runInContext(`${isNoCfgFn}\n${isSaveFn}\n${evalFn}\n${isDhcpFn}\n${clearFn}`, evalCtx);

assert.equal(evalCtx.isSaveRequiredDevice('ax3000s_ap'), true);

// Fail when not saved even with matching 2.4G values
const docUnsaved2g = {
  _ftcIsSaved: false,
  _ftc2gSaved: false,
  location: { href: '/sim_ax3000s_ap/cgi-bin/luci/admin/wlan/wlangband/wlanBasicSetting2g', search: '', hash: '' },
  querySelectorAll: (sel) => {
    if (sel.includes('Txt_SSID')) return [{ value: 'FPT Telecom', type: 'text' }];
    if (sel.includes('Pwd_WpaPsk')) return [{ value: '19006600', type: 'password' }];
    if (sel.includes('Sel_BandWidth')) return [{ value: '20Mhz', type: 'select-one', querySelector: () => null, closest: () => null }];
    return [];
  },
  querySelector: () => null,
  getElementById: () => null
};
evalCtx.getAllAccessibleDocuments = () => [docUnsaved2g];
const resUnsaved = evalCtx.evaluateLesson(dev, lessons[1]);
assert.equal(resUnsaved.passed, false, 'Unsaved LAB_AX3000S_AP_02 must not pass');

// Pass when saved on 2.4G even if a stale 5G node is present
const docSaved2g = {
  _ftcIsSaved: true,
  _ftc2gSaved: true,
  location: docUnsaved2g.location,
  querySelectorAll: docUnsaved2g.querySelectorAll,
  querySelector: () => null,
  getElementById: () => null
};
evalCtx.getAllAccessibleDocuments = () => [docSaved2g];
const resSaved = evalCtx.evaluateLesson(dev, lessons[1]);
assert.equal(resSaved.passed, true, 'Saved LAB_AX3000S_AP_02 must pass');

// Test clearLessonFields preserves saved 2.4G input and clears unsaved 2.4G input
const ssidEl = { value: 'FPT_DEFAULT', tagName: 'INPUT', dataset: {} };
const pwdEl = { value: '251001B9', tagName: 'INPUT', dataset: {} };
const clearDocUnsaved = {
  _ftcIsSaved: false,
  _ftc2gSaved: false,
  location: { href: '/sim_ax3000s_ap/cgi-bin/luci/admin/wlan/wlangband/wlanBasicSetting2g', search: '' },
  querySelectorAll: (sel) => (sel.includes('Txt_SSID') ? [ssidEl] : sel.includes('Pwd_WpaPsk') ? [pwdEl] : [])
};
evalCtx.getAllAccessibleDocuments = () => [clearDocUnsaved];
evalCtx.window._ftc2gSaved = false;
evalCtx.window._hasClickedSaveInGuide = false;
evalCtx.clearLessonFields();
assert.equal(ssidEl.value, '');
assert.equal(pwdEl.value, '');

ssidEl.value = 'FPT Telecom';
pwdEl.value = '19006600';
clearDocUnsaved._ftc2gSaved = true;
clearDocUnsaved._ftcIsSaved = true;
evalCtx.window._ftc2gSaved = true;
evalCtx.clearLessonFields();
assert.equal(ssidEl.value, 'FPT Telecom');
assert.equal(pwdEl.value, '19006600');

// 6. Verify simulator server.py shim contracts
for (const token of [
  'parent.warninfo_show',
  'parent.panel_show',
  'window.loadScript',
  'Txt_SSID_2G_3',
  'Txt_SSID_5G_',
  'Pwd_WpaPsk_5G_',
  'SelChange_Enable(index',
  'FTC_SAVE_SUCCESS',
  'ax3000s_ap_'
]) {
  assert.ok(serverPy.includes(token), `server.py shim must contain ${token}`);
}

console.log('test_ax3000s_ap_portal passed!');
