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
  const bytes = fs.readFileSync(path.join(root, relPath));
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

// 1. Verify script tags, ordering before devices/index.js, and 16-hex hashes in portal.html
const positions = expectedScripts.map((rel) => {
  const expectedHash = fileHashPrefix16(rel);
  const re = new RegExp(`<script\\s+src="${rel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\?v=${expectedHash}"`);
  assert.match(portal, re, `portal.html must include ${rel} with matching hash ${expectedHash}`);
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

// 3. Verify tooltip selectors match real ax3000s_ap LuCI DOM IDs
assert.ok(Array.isArray(ctx.TOOLTIPS_AX3000S_AP._common_login) && ctx.TOOLTIPS_AX3000S_AP._common_login.length === 2);
assert.match(ctx.TOOLTIPS_AX3000S_AP._common_login[0].selector, /#luci_username/);
assert.match(ctx.TOOLTIPS_AX3000S_AP._common_login[1].selector, /#luci_password/);
assert.match(ctx.TOOLTIPS_AX3000S_AP['LAB_AX3000S_AP_01'][0].selector, /#Sky_network_title/);
assert.match(ctx.TOOLTIPS_AX3000S_AP['LAB_AX3000S_AP_01'][1].selector, /#Sky_wancfg_title/);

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
