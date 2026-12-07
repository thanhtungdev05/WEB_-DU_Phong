'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const portal = fs.readFileSync(path.join(root, 'portal.html'), 'utf8');
const appJs = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const migrationSql = fs.readFileSync(path.join(root, 'api/migrations/072_activate_ax3000gzv3_catalog.sql'), 'utf8');

function fileHashPrefix16(relPath) {
  let bytes = fs.readFileSync(path.join(root, relPath));
  if (/\.(?:css|js|svg)$/i.test(relPath)) {
    bytes = Buffer.from(bytes.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
  }
  return crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16);
}

const expectedScripts = [
  'devices/ax3000gzv3/tooltips/common_login.js',
  'devices/ax3000gzv3/tooltips/bai1.js',
  'devices/ax3000gzv3/tooltips/bai2.js',
  'devices/ax3000gzv3/tooltips/bai3.js',
  'devices/ax3000gzv3/tooltips/bai4.js',
  'devices/ax3000gzv3/tooltips/bai5.js',
  'devices/ax3000gzv3/tooltips/bai6.js',
  'devices/ax3000gzv3/utils.js',
  'devices/ax3000gzv3/lessons/bai1.js',
  'devices/ax3000gzv3/lessons/bai2.js',
  'devices/ax3000gzv3/lessons/bai3.js',
  'devices/ax3000gzv3/lessons/bai4.js',
  'devices/ax3000gzv3/lessons/bai5.js',
  'devices/ax3000gzv3/lessons/bai6.js',
  'devices/ax3000gzv3/data.js'
];

// 1. Verify script tags appear exactly once, in dependency order before devices/index.js, with matching 16-hex hashes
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
  'devices/ax3000gzv3/data.js must load before devices/index.js'
);

// 2. Load ONT AX3000GZV3 modules in VM alongside devices/index.js
const ctx = { console };
ctx.window = ctx;
vm.createContext(ctx);
for (const rel of expectedScripts) {
  vm.runInContext(fs.readFileSync(path.join(root, rel), 'utf8'), ctx, { filename: rel });
}
vm.runInContext(fs.readFileSync(path.join(root, 'devices/index.js'), 'utf8'), ctx, { filename: 'devices/index.js' });

const dev = ctx.DEVICE_AX3000GZV3;
assert.ok(dev, 'DEVICE_AX3000GZV3 must be defined');
assert.equal(dev.id, 'ax3000gzv3');
assert.equal(dev.name, 'ONT AX3000GZV3');
assert.equal(dev.shortName, 'AX3000GZV3');
assert.equal(dev.model, 'ZTE F6201B');
assert.equal(dev.folder, 'sim_ax3000gzv3');
assert.equal(dev.loginUrl, '/sim_ax3000gzv3/cgi-bin/luci/');
assert.equal(dev.resetSessionUrl, '/sim_ax3000gzv3/sim-reset-session');
assert.ok(ctx.DEVICES.some((d) => d && d.id === 'ax3000gzv3'), 'DEVICES must include ax3000gzv3');

const lessons = dev.categories.flatMap((c) => c.lessons || []);
assert.equal(lessons.length, 6);
assert.deepEqual(Array.from(lessons, (l) => l.id), [
  'LAB_AX3000GZV3_01',
  'LAB_AX3000GZV3_02',
  'LAB_AX3000GZV3_03',
  'LAB_AX3000GZV3_04',
  'LAB_AX3000GZV3_05',
  'LAB_AX3000GZV3_06'
]);

const expectedRoutes = [
  '/sim_ax3000gzv3/cgi-bin/luci/admin/internet/wan',
  '/sim_ax3000gzv3/cgi-bin/luci/admin/localnetwork/WLAN/WLANbasic',
  '/sim_ax3000gzv3/cgi-bin/luci/admin/localnetwork/WLAN/WLANbasic',
  '/sim_ax3000gzv3/cgi-bin/luci/admin/localnetwork/lan',
  '/sim_ax3000gzv3/cgi-bin/luci/admin/localnetwork/lan',
  '/sim_ax3000gzv3/cgi-bin/luci/admin/internet/security/forwards'
];
lessons.forEach((l, i) => {
  assert.equal(l.practiceUrl, expectedRoutes[i], `${l.id} must route to real LuCI 25.x path`);
  assert.ok(Array.isArray(l.grading?.rules) && l.grading.rules.length > 0, `${l.id} needs grading rules`);
  assert.ok(Array.isArray(ctx.TOOLTIPS_AX3000GZV3[l.id]) && ctx.TOOLTIPS_AX3000GZV3[l.id].length > 0, `${l.id} needs tooltips`);
});

// 3. Verify tooltip coverage & common login tooltips
assert.ok(Array.isArray(ctx.TOOLTIPS_AX3000GZV3._common_login) && ctx.TOOLTIPS_AX3000GZV3._common_login.length === 3);
assert.match(ctx.TOOLTIPS_AX3000GZV3._common_login[0].selector, /#luci_username/);
assert.match(ctx.TOOLTIPS_AX3000GZV3._common_login[1].selector, /#luci_password/);
assert.match(ctx.TOOLTIPS_AX3000GZV3._common_login[2].selector, /#login-button/);

// Modal tooltips must strictly require body.modal-overlay-active
for (const lid of ['LAB_AX3000GZV3_02', 'LAB_AX3000GZV3_03', 'LAB_AX3000GZV3_06']) {
  const modalTips = ctx.TOOLTIPS_AX3000GZV3[lid].filter((t) => String(t.selector).includes('.cbi-modal'));
  assert.ok(modalTips.length >= 3, `${lid} must target modal controls`);
  for (const tip of modalTips) {
    assert.ok(
      String(tip.selector).startsWith('body.modal-overlay-active .cbi-modal'),
      `${lid} modal selector "${tip.selector}" must be scoped with body.modal-overlay-active`
    );
  }
}

// 4. Verify PostgreSQL catalog migration alignment
assert.match(migrationSql, /'DEV_AX3000GZV3',\s*'ZTE F6201B',\s*'ONT AX3000GZV3'/);
for (let i = 1; i <= 6; i++) {
  assert.match(migrationSql, new RegExp(`'LAB_AX3000GZV3_0${i}'`));
}

// 5. Verify app.js hooks and real VM evaluation + modal snapshot behavior
assert.match(appJs, /#luci_username.*#luci_password/);
assert.match(appJs, /id === 'ax3000gzv3'/);
assert.match(appJs, /isAx3000gzV3/);

const evalFn = appJs.slice(appJs.indexOf('function evaluateLesson('), appJs.indexOf('function submitLab('));
const isSaveFn = appJs.slice(appJs.indexOf('function isSaveRequiredDevice('), appJs.indexOf('function populateDeviceDropdown('));
const isNoCfgFn = appJs.slice(appJs.indexOf('function isNoConfigDevice('), appJs.indexOf('function isSaveRequiredDevice('));
const clearFn = appJs.slice(appJs.indexOf('function clearLessonFields('), appJs.indexOf('window.ftcLayCheDo'));
const isDhcpFn = appJs.slice(appJs.indexOf('function isDhcpLesson('), appJs.indexOf('function clearLessonFields('));

function createEvalContext(lessonIdx) {
  const lesson = lessons[lessonIdx];
  const evalCtx = {
    console,
    currentDeviceId: 'ax3000gzv3',
    currentLessonId: lesson.id,
    currentMode: 'guide',
    _trackingSession: { ruleCache: {} },
    _currentLesson: lesson,
    DEVICES: [dev],
    TOOLTIPS_AX3000GZV3: ctx.TOOLTIPS_AX3000GZV3,
    AX3000GZV3_UTILS: ctx.AX3000GZV3_UTILS,
    document: { getElementById: () => null },
    _sessionRuleCache: null,
    _sessionRuleCacheScope: null,
    _hasClickedSaveInGuide: false,
    deviceIframe: { contentWindow: {} },
    getAllAccessibleDocuments: () => []
  };
  evalCtx.window = evalCtx;
  vm.createContext(evalCtx);
  vm.runInContext(`${isNoCfgFn}\n${isSaveFn}\n${evalFn}\n${isDhcpFn}\n${clearFn}`, evalCtx);
  // Load utils + lesson inside evalCtx so _trackingSession and _sessionRuleCache live in evalCtx
  vm.runInContext(fs.readFileSync(path.join(root, 'devices/ax3000gzv3/utils.js'), 'utf8'), evalCtx);
  vm.runInContext(fs.readFileSync(path.join(root, `devices/ax3000gzv3/lessons/bai${lessonIdx + 1}.js`), 'utf8'), evalCtx);
  const boundLesson = evalCtx.DEVICE_AX3000GZV3_LESSONS.find((l) => l.id === lesson.id);
  evalCtx._currentLesson = boundLesson;
  return { evalCtx, boundLesson };
}

// Check save-required status
{
  const { evalCtx } = createEvalContext(0);
  assert.equal(evalCtx.isSaveRequiredDevice('ax3000gzv3'), true);
}

// Bài 1 (PPPoE): fails if unsaved, passes when saved with exact values
{
  const { evalCtx, boundLesson } = createEvalContext(0);
  const wanDoc = {
    _ftcIsSaved: false,
    location: { href: '/sim_ax3000gzv3/cgi-bin/luci/admin/internet/wan', search: '', hash: '' },
    querySelectorAll: (sel) => {
      if (sel.includes('username')) return [{ value: 'sgfdl-123456-789', type: 'text', tagName: 'INPUT' }];
      if (sel.includes('password')) return [{ value: 'fpt12345', type: 'password', tagName: 'INPUT' }];
      return [];
    },
    querySelector: () => null,
    getElementById: () => null
  };
  evalCtx.getAllAccessibleDocuments = () => [wanDoc];
  assert.equal(evalCtx.evaluateLesson(dev, boundLesson).passed, false, 'Unsaved Bài 1 must not pass');

  wanDoc._ftcIsSaved = true;
  assert.equal(evalCtx.evaluateLesson(dev, boundLesson).passed, true, 'Saved Bài 1 with exact creds must pass');
}

// Bài 2 (Wi-Fi): rejects short WPA key, snapshots valid modal, and passes even after modal closes/reloads
{
  const { evalCtx, boundLesson } = createEvalContext(1);
  let modalOpen = true;
  let ssidVal = 'FPT Telecom';
  let keyVal = '123'; // Too short (< 8)
  const makeModalDoc = () => {
    const ssidInput = { value: ssidVal, type: 'text', tagName: 'INPUT' };
    const keyInput = { value: keyVal, type: 'text', tagName: 'INPUT' };
    const modal = {
      querySelector: (sel) => {
        if (sel.includes('cbi-input-invalid')) return null;
        if (sel.includes('WLANSSID0.SSID')) return ssidInput;
        if (sel.includes('WLANSSID0.KeyPassphrase')) return keyInput;
        return null;
      }
    };
    return {
      _ftcIsSaved: true,
      _ftcSaveRejected: false,
      location: { href: '/sim_ax3000gzv3/cgi-bin/luci/admin/localnetwork/WLAN/WLANbasic', search: '', hash: '' },
      querySelector: (sel) => {
        if (!modalOpen && sel.includes('body.modal-overlay-active')) return null;
        if (sel === 'body.modal-overlay-active .cbi-modal') return modal;
        if (sel.includes('WLANSSID0.SSID')) return ssidInput;
        if (sel.includes('WLANSSID0.KeyPassphrase')) return keyInput;
        return null;
      },
      querySelectorAll: (sel) => {
        if (!modalOpen && sel.includes('body.modal-overlay-active')) return [];
        if (sel.includes('WLANSSID0.SSID')) return [ssidInput];
        if (sel.includes('WLANSSID0.KeyPassphrase')) return [keyInput];
        return [];
      },
      getElementById: () => null
    };
  };

  const invalidDoc = makeModalDoc();
  boundLesson.onSimSave({ document: invalidDoc });
  assert.equal(invalidDoc._ftcSaveRejected, true, 'WPA key shorter than 8 chars must reject save');
  assert.equal(invalidDoc._ftcIsSaved, false);

  keyVal = 'fpt12345';
  const validDoc = makeModalDoc();
  evalCtx._hasClickedSaveInGuide = true;
  boundLesson.onSimSave({ document: validDoc });
  assert.equal(validDoc._ftcSaveRejected, false);
  assert.equal(evalCtx._sessionRuleCache.wlan_ssid.isMatch, true);
  assert.equal(evalCtx._sessionRuleCache.wlan_key.isMatch, true);

  // Now simulate page reload / modal closed: DOM selectors no longer match, fallback reads _sessionRuleCache
  modalOpen = false;
  const reloadedDoc = makeModalDoc();
  evalCtx.getAllAccessibleDocuments = () => [reloadedDoc];
  const resAfterReload = evalCtx.evaluateLesson(dev, boundLesson);
  assert.equal(resAfterReload.passed, true, 'Saved Bài 2 must pass via _sessionRuleCache after reload');
}

// Bài 3 (Wi-Fi IoT): captures Enable checkbox state cleanly (fails when unchecked, passes when checked)
{
  const { evalCtx, boundLesson } = createEvalContext(2);
  let enableChecked = false;
  let modalOpen = true;
  const makeIotDoc = () => {
    const cbEl = { checked: enableChecked, value: '1', type: 'checkbox', tagName: 'INPUT' };
    const ssidEl = { value: 'FPT IoT', type: 'text', tagName: 'INPUT' };
    const keyEl = { value: 'fptiot123', type: 'text', tagName: 'INPUT' };
    const modal = {
      querySelector: (sel) => {
        if (sel.includes('cbi-input-invalid')) return null;
        if (sel.includes('WLANSSID3.SSID')) return ssidEl;
        if (sel.includes('WLANSSID3.KeyPassphrase')) return keyEl;
        return null;
      }
    };
    return {
      _ftcIsSaved: true,
      _ftcSaveRejected: false,
      location: { href: '/sim_ax3000gzv3/cgi-bin/luci/admin/localnetwork/WLAN/WLANbasic', search: '', hash: '' },
      querySelector: (sel) => {
        if (!modalOpen && sel.includes('body.modal-overlay-active')) return null;
        if (sel === 'body.modal-overlay-active .cbi-modal') return modal;
        if (sel.includes('WLANSSID3.Enable')) return cbEl;
        if (sel.includes('WLANSSID3.SSID')) return ssidEl;
        if (sel.includes('WLANSSID3.KeyPassphrase')) return keyEl;
        return null;
      },
      querySelectorAll: () => [],
      getElementById: () => null
    };
  };

  evalCtx._hasClickedSaveInGuide = true;
  const uncheckedDoc = makeIotDoc();
  boundLesson.onSimSave({ document: uncheckedDoc });
  modalOpen = false;
  evalCtx.getAllAccessibleDocuments = () => [makeIotDoc()];
  assert.equal(evalCtx.evaluateLesson(dev, boundLesson).passed, false, 'Bài 3 must fail when Enable checkbox is off');

  modalOpen = true;
  enableChecked = true;
  const checkedDoc = makeIotDoc();
  boundLesson.onSimSave({ document: checkedDoc });
  modalOpen = false;
  evalCtx.getAllAccessibleDocuments = () => [makeIotDoc()];
  assert.equal(evalCtx.evaluateLesson(dev, boundLesson).passed, true, 'Bài 3 must pass when Enable=On and fields match');
}

// Bài 5 (DHCP): clears nothing on LAN page and validates ignore.0 radio + 43200 leasetime
{
  const { evalCtx, boundLesson } = createEvalContext(4);
  const ipEl = { value: '192.168.1.1', tagName: 'INPUT', dataset: {} };
  const lanDoc = {
    _ftcIsSaved: true,
    location: { href: '/sim_ax3000gzv3/cgi-bin/luci/admin/localnetwork/lan', search: '', hash: '' },
    querySelectorAll: (sel) => {
      if (sel.includes('ignore.0')) return [{ checked: true, value: '0', type: 'radio', name: 'cbid.network.lan.ignore', tagName: 'INPUT' }];
      if (sel.includes('.ipaddr')) return [{ value: '192.168.10.1', type: 'text', tagName: 'INPUT' }];
      if (sel.includes('.netmask')) return [{ value: '255.255.255.0', type: 'text', tagName: 'INPUT' }];
      if (sel.includes('.start')) return [{ value: '192.168.10.2', type: 'text', tagName: 'INPUT' }];
      if (sel.includes('.end')) return [{ value: '192.168.10.254', type: 'text', tagName: 'INPUT' }];
      if (sel.includes('.leasetime')) return [{ value: '43200', type: 'text', tagName: 'INPUT' }];
      return [];
    },
    querySelector: () => null,
    getElementById: () => null
  };
  evalCtx.getAllAccessibleDocuments = () => [lanDoc];
  evalCtx.clearLessonFields();
  assert.equal(ipEl.value, '192.168.1.1', 'clearFields must remain empty for DHCP');
  assert.equal(evalCtx.evaluateLesson(dev, boundLesson).passed, true, 'Saved Bài 5 DHCP must pass');
}

// Bài 6 (Port Forwarding): captures radio/select/inputs inside active modal and fails when enabled=Off
{
  const { evalCtx, boundLesson } = createEvalContext(5);
  let enabledRadioVal = '0'; // Default Off in forwards.js
  let modalOpen = true;
  const makePfDoc = () => {
    const rOn = { checked: enabledRadioVal === '1', value: '1', type: 'radio', name: 'enabled', tagName: 'INPUT' };
    const rOff = { checked: enabledRadioVal === '0', value: '0', type: 'radio', name: 'enabled', tagName: 'INPUT' };
    const nameIn = { value: 'FPT Telecom', type: 'text', tagName: 'INPUT' };
    const protoSel = { value: 'tcp', type: 'select-one', tagName: 'SELECT' };
    const srcIpIn = { value: '0.0.0.0/0', type: 'text', tagName: 'INPUT' };
    const destIpIn = { value: '192.168.1.254', type: 'text', tagName: 'INPUT' };
    const srcDportIn = { value: '8080', type: 'text', tagName: 'INPUT' };
    const destPortIn = { value: '8080', type: 'text', tagName: 'INPUT' };
    const modal = {
      querySelector: (sel) => {
        if (sel.includes('cbi-input-invalid')) return null;
        if (sel.includes('[data-name="name"]')) return nameIn;
        if (sel.includes('[data-name="dest_ip"]')) return destIpIn;
        if (sel.includes('[data-name="src_dport"]')) return srcDportIn;
        if (sel.includes('[data-name="dest_port"]')) return destPortIn;
        return null;
      },
      querySelectorAll: (sel) => (sel === 'input[type="radio"]' ? [rOn, rOff] : [])
    };
    return {
      _ftcIsSaved: true,
      _ftcSaveRejected: false,
      location: { href: '/sim_ax3000gzv3/cgi-bin/luci/admin/internet/security/forwards', search: '', hash: '' },
      querySelector: (sel) => {
        if (!modalOpen && sel.includes('body.modal-overlay-active')) return null;
        if (sel === 'body.modal-overlay-active .cbi-modal') return modal;
        if (sel.includes('[data-name="enabled"]')) return rOn;
        if (sel.includes('[data-name="name"]')) return nameIn;
        if (sel.includes('[data-name="proto"]')) return protoSel;
        if (sel.includes('[data-name="src_ip"]')) return srcIpIn;
        if (sel.includes('[data-name="dest_ip"]')) return destIpIn;
        if (sel.includes('[data-name="src_dport"]')) return srcDportIn;
        if (sel.includes('[data-name="dest_port"]')) return destPortIn;
        return null;
      },
      querySelectorAll: () => [],
      getElementById: () => null
    };
  };

  evalCtx._hasClickedSaveInGuide = true;
  boundLesson.onSimSave({ document: makePfDoc() });
  modalOpen = false;
  evalCtx.getAllAccessibleDocuments = () => [makePfDoc()];
  assert.equal(evalCtx.evaluateLesson(dev, boundLesson).passed, false, 'Bài 6 must fail if Enable radio remained Off');

  modalOpen = true;
  enabledRadioVal = '1';
  boundLesson.onSimSave({ document: makePfDoc() });
  modalOpen = false;
  evalCtx.getAllAccessibleDocuments = () => [makePfDoc()];
  assert.equal(evalCtx.evaluateLesson(dev, boundLesson).passed, true, 'Bài 6 must pass after saving enabled=On and closing modal');
}

// Collapsed accordion steps & page scoping for Bài 2, 3, 4, 5 + wlanssid.js payload cloning
for (const lid of ['LAB_AX3000GZV3_02', 'LAB_AX3000GZV3_03']) {
  const tips = ctx.TOOLTIPS_AX3000GZV3[lid];
  assert.ok(tips.some((t) => String(t.selector).includes('WLAN SSID Configuration')), `${lid} must guide expanding WLAN SSID Configuration`);
  const wlanSteps = tips.filter((t) => t.page === 'wlan|wlanbasic');
  assert.ok(wlanSteps.length >= 5, `${lid} WLAN steps must work under both /WLAN and /WLAN/WLANbasic`);
}
for (const lid of ['LAB_AX3000GZV3_04', 'LAB_AX3000GZV3_05']) {
  const tips = ctx.TOOLTIPS_AX3000GZV3[lid];
  assert.ok(tips.some((t) => String(t.selector).includes('DHCP Server')), `${lid} must guide expanding DHCP Server`);
}
{
  const wlanssidJs = fs.readFileSync(path.join(root, 'simulators/ax3000gzv3/reference/luci-static/resources/view/localnetwork/wlanssid.js'), 'utf8');
  assert.match(wlanssidJs, /activeMap\.save\(null,\s*true\)\.then\(/, 'wlanssid.js must wait for activeMap.save before building API payload');
  assert.match(wlanssidJs, /const\s+payload\s*=\s*Object\.assign\(\{\}/, 'wlanssid.js must clone activeMap section data instead of mutating Enable in place');
}

// Bài 6 post-close duplicate onSimSave guard: same save stamp after modal closes must NOT rejectSave
{
  const { evalCtx, boundLesson } = createEvalContext(5);
  let modalOpen = true;
  const rOn = { checked: true, value: '1', type: 'radio', name: 'enabled', tagName: 'INPUT' };
  const nameIn = { value: 'FPT Telecom', type: 'text', tagName: 'INPUT' };
  const protoSel = { value: 'tcp', type: 'select-one', tagName: 'SELECT' };
  const srcIpIn = { value: '0.0.0.0/0', type: 'text', tagName: 'INPUT' };
  const destIpIn = { value: '192.168.1.254', type: 'text', tagName: 'INPUT' };
  const srcDportIn = { value: '8080', type: 'text', tagName: 'INPUT' };
  const destPortIn = { value: '8080', type: 'text', tagName: 'INPUT' };
  const modal = {
    querySelector: (sel) => {
      if (sel.includes('cbi-input-invalid')) return null;
      if (sel.includes('[data-name="name"]')) return nameIn;
      if (sel.includes('[data-name="dest_ip"]')) return destIpIn;
      if (sel.includes('[data-name="src_dport"]')) return srcDportIn;
      if (sel.includes('[data-name="dest_port"]')) return destPortIn;
      return null;
    },
    querySelectorAll: (sel) => (sel === 'input[type="radio"]' ? [rOn] : [])
  };
  const doc = {
    _ftcIsSaved: true,
    _ftcSaveRejected: false,
    _ftcLastSaveInteraction: 123456,
    location: { href: '/sim_ax3000gzv3/cgi-bin/luci/admin/internet/security/forwards', search: '', hash: '' },
    querySelector: (sel) => {
      if (!modalOpen && sel.includes('body.modal-overlay-active')) return null;
      if (sel === 'body.modal-overlay-active .cbi-modal') return modal;
      if (sel.includes('[data-name="enabled"]')) return rOn;
      if (sel.includes('[data-name="name"]')) return nameIn;
      if (sel.includes('[data-name="proto"]')) return protoSel;
      if (sel.includes('[data-name="src_ip"]')) return srcIpIn;
      if (sel.includes('[data-name="dest_ip"]')) return destIpIn;
      if (sel.includes('[data-name="src_dport"]')) return srcDportIn;
      if (sel.includes('[data-name="dest_port"]')) return destPortIn;
      return null;
    },
    querySelectorAll: () => [],
    getElementById: () => null
  };
  evalCtx._hasClickedSaveInGuide = true;
  boundLesson.onSimSave({ document: doc });
  modalOpen = false;
  boundLesson.onSimSave({ document: doc });
  assert.equal(doc._ftcSaveRejected, false, 'Post-close duplicate callback must not reject a saved Bài 6 modal');
  assert.equal(doc._ftcIsSaved, true);
  assert.equal(evalCtx._hasClickedSaveInGuide, true);
  evalCtx.getAllAccessibleDocuments = () => [doc];
  assert.equal(evalCtx.evaluateLesson(dev, boundLesson).passed, true);
}

console.log('test_ax3000gzv3_portal passed!');
