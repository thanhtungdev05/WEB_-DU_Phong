'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const appJsCode = fs.readFileSync(path.join(root, 'app.js'), 'utf8');

// Verify structural guards in app.js
assert.ok(appJsCode.includes('function getActiveSimValidationWarning(doc)'), 'app.js must define getActiveSimValidationWarning');
assert.ok(appJsCode.includes('function centerAx3000sPanelsInViewport(doc, opts)'), 'app.js must define centerAx3000sPanelsInViewport');
assert.ok(appJsCode.includes('function ensureAx3000sWarnHook(doc)'), 'app.js must define ensureAx3000sWarnHook');
assert.ok(appJsCode.includes('!origWarnShow._ftcWrapped'), 'app.js must wrap warninfo_show for AX3000S/AX3000S_AP');
assert.ok(appJsCode.includes('origWarnShow.apply(simWin, arguments)'), 'warninfo_show wrapper must bind simWin');
assert.ok(appJsCode.includes('isToggleControl && elIdLower.includes(\'dhcp\')'), 'app.js must restrict dhcp auto-baseline exclusion to radio/checkbox toggles');
assert.ok(appJsCode.includes("id: 'device_validation_error'"), 'app.js must report device validation failure via device_validation_error');

const bubbleCssStart = appJsCode.indexOf('.ftc-guide-bubble {');
const bubbleCssEnd = appJsCode.indexOf('}', bubbleCssStart);
assert.ok(bubbleCssStart !== -1 && bubbleCssEnd > bubbleCssStart, '.ftc-guide-bubble CSS block must exist');
const bubbleCssBlock = appJsCode.slice(bubbleCssStart, bubbleCssEnd);
assert.ok(bubbleCssBlock.includes('z-index: 2147483640 !important;'), '.ftc-guide-bubble must use z-index 2147483640 so AX3000S warning overlay paints above tooltips');
assert.equal(bubbleCssBlock.includes('2147483647'), false, '.ftc-guide-bubble must not use max z-index 2147483647');

const onSimSaveStart = appJsCode.indexOf('window.onSimulatorSave = function');
const onSimSaveEnd = appJsCode.indexOf("window.addEventListener('message'", onSimSaveStart);
assert.ok(onSimSaveStart !== -1 && onSimSaveEnd > onSimSaveStart, 'window.onSimulatorSave block must be extractable');
const onSimSaveBlock = appJsCode.slice(onSimSaveStart, onSimSaveEnd);
assert.equal(/\bhasSuccHint\b/.test(onSimSaveBlock), false, 'window.onSimulatorSave must not reference undeclared hasSuccHint');

// Extract evaluation functions from app.js
const labelMatch = appJsCode.match(/function getLabelForElement\(el, doc\) \{[\s\S]*?\n  \}/);
assert.ok(labelMatch, 'getLabelForElement must exist in app.js');

const autoBaselineMatch = appJsCode.match(/function evaluateAutoBaseline\(allDocs, rules, lesson\) \{[\s\S]*?\n  \}/);
assert.ok(autoBaselineMatch, 'evaluateAutoBaseline must exist in app.js');

const isNoConfigMatch = appJsCode.slice(appJsCode.indexOf('function isNoConfigDevice('), appJsCode.indexOf('function isSaveRequiredDevice('));
const isSaveReqMatch = appJsCode.slice(appJsCode.indexOf('function isSaveRequiredDevice('), appJsCode.indexOf('function populateDeviceDropdown('));
const evalFnMatch = appJsCode.slice(appJsCode.indexOf('function evaluateLesson('), appJsCode.indexOf('function submitLab('));

assert.ok(isNoConfigMatch && isSaveReqMatch && evalFnMatch, 'Required evaluation functions must be extractable from app.js');

const targets = [
  {
    deviceId: 'ax3000s',
    lessonId: 'LAB_AX3000S_04',
    lessonFile: 'devices/ax3000s/lessons/bai4.js',
    tooltipFile: 'devices/ax3000s/tooltips/bai4.js',
    lessonsVar: 'DEVICE_AX3000S_LESSONS',
    practicePath: '/sim_ax3000s/app.html'
  },
  {
    deviceId: 'ax3000s_ap',
    lessonId: 'LAB_AX3000S_AP_04',
    lessonFile: 'devices/ax3000s_ap/lessons/bai4.js',
    tooltipFile: 'devices/ax3000s_ap/tooltips/bai4.js',
    lessonsVar: 'DEVICE_AX3000S_AP_LESSONS',
    practicePath: '/sim_ax3000s_ap/cgi-bin/luci/admin/network/lancfg/lancfgv4'
  }
];

function buildMockLanDoc(opts) {
  const startVal = opts.startIp !== undefined ? opts.startIp : '192.168.1.2';
  const endVal = opts.endIp !== undefined ? opts.endIp : '192.168.1.254';
  const dhcpChecked = opts.dhcpChecked !== undefined ? opts.dhcpChecked : true;
  const dnsPrimaryVal = opts.dnsPrimary !== undefined ? opts.dnsPrimary : '210.245.31.220';
  const dnsSecondaryVal = opts.dnsSecondary !== undefined ? opts.dnsSecondary : '8.8.8.8';

  const elements = {
    '#dhcpSrvType2': {
      id: 'dhcpSrvType2',
      name: 'dhcpSrvType',
      type: 'radio',
      value: '1',
      checked: dhcpChecked,
      tagName: 'INPUT',
      dataset: { ftcId: 'uid_dhcp_enable' }
    },
    '#dnsmode2': {
      id: 'dnsmode2',
      name: 'dnsmode',
      type: 'radio',
      value: '1',
      checked: true,
      tagName: 'INPUT',
      dataset: { ftcId: 'uid_dns_mode' }
    },
    '#dnsPrimary': {
      id: 'dnsPrimary',
      name: 'dnsPrimary',
      type: 'text',
      value: dnsPrimaryVal,
      tagName: 'INPUT',
      dataset: { ftcId: 'uid_dns_pri' }
    },
    '#dnsSecondary': {
      id: 'dnsSecondary',
      name: 'dnsSecondary',
      type: 'text',
      value: dnsSecondaryVal,
      tagName: 'INPUT',
      dataset: { ftcId: 'uid_dns_sec' }
    },
    '#dhcpEthStart': {
      id: 'dhcpEthStart',
      name: 'dhcpEthStart',
      type: 'text',
      value: startVal,
      tagName: 'INPUT',
      labels: [{ textContent: 'Start IP:' }],
      dataset: { ftcId: 'uid_start_ip' }
    },
    '#dhcpEthEnd': {
      id: 'dhcpEthEnd',
      name: 'dhcpEthEnd',
      type: 'text',
      value: endVal,
      tagName: 'INPUT',
      labels: [{ textContent: 'End IP:' }],
      dataset: { ftcId: 'uid_end_ip' }
    }
  };

  const byFtcId = {};
  for (const el of Object.values(elements)) {
    byFtcId[el.dataset.ftcId] = el;
  }

  const warnNode = opts.warnText ? { textContent: opts.warnText } : null;

  return {
    location: { href: `http://127.0.0.1:8080${opts.practicePath}`, pathname: opts.practicePath, search: '', hash: '' },
    _ftcIsSaved: Boolean(opts.isSaved),
    _ftcSaveRejected: Boolean(opts.saveRejected),
    _ftcLastValidationError: opts.lastValidationError || '',
    _ftcOriginalValues: {
      uid_dhcp_enable: false,
      uid_dns_mode: false,
      uid_dns_pri: '',
      uid_dns_sec: '',
      uid_start_ip: '192.168.1.2',
      uid_end_ip: '192.168.1.254'
    },
    querySelectorAll: (sel) => {
      const out = [];
      for (const [k, el] of Object.entries(elements)) {
        if (sel.includes(k)) out.push(el);
      }
      return out;
    },
    querySelector: (sel) => {
      if (sel.includes('.panel.warn')) return warnNode;
      const ftcMatch = /data-ftc-id="([^"]+)"/.exec(sel);
      if (ftcMatch) return byFtcId[ftcMatch[1]] || null;
      for (const [k, el] of Object.entries(elements)) {
        if (sel.includes(k)) return el;
      }
      return null;
    }
  };
}

for (const t of targets) {
  const ctx = {
    console,
    window: {},
    document: { getElementById: () => null },
    currentDeviceId: t.deviceId,
    currentLessonId: t.lessonId,
    currentMode: 'guide',
    _trackingSession: { activeUnexpectedErrors: {} },
    _hasClickedSaveInGuide: false,
    DEVICES: [{ id: t.deviceId, name: t.deviceId }],
    deviceIframe: { contentWindow: {} },
    getAttemptRuleEvidence: () => ({ interactionAt: Date.now(), savedAfterInteraction: true }),
    getCurrentAttemptId: () => 'attempt_1',
    gradingDisplayValue: (r, v) => String(v),
    getAllAccessibleDocuments: () => []
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(
    `${isNoConfigMatch}\n${isSaveReqMatch}\n${labelMatch[0]}\n${autoBaselineMatch[0]}\n${evalFnMatch}`,
    ctx
  );
  vm.runInContext(fs.readFileSync(path.join(root, t.tooltipFile), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(root, t.lessonFile), 'utf8'), ctx);

  const lesson = ctx.window[t.lessonsVar].find((l) => l.id === t.lessonId);
  assert.ok(lesson, `${t.lessonId} must load cleanly`);
  const device = { id: t.deviceId, name: t.deviceId };

  // Case 1: Valid DNS + corrupted Start IP & End IP + active .panel.warn + save rejected
  ctx.window._hasClickedSaveInGuide = true;
  ctx.window._sessionRuleCache = {};
  ctx.window._sessionRuleCacheScope = null;
  ctx._trackingSession.activeUnexpectedErrors = {};
  const docWarn = buildMockLanDoc({
    practicePath: t.practicePath,
    startIp: 'ttttttt',
    endIp: '192.168.1.254tttt',
    isSaved: false,
    saveRejected: true,
    warnText: 'Start IP : ttttttt is invalid',
    lastValidationError: 'Start IP : ttttttt is invalid'
  });
  ctx.getAllAccessibleDocuments = () => [docWarn];
  const resWarn = ctx.evaluateLesson(device, lesson);
  assert.equal(resWarn.passed, false, `${t.lessonId}: active validation warning must fail grading`);
  assert.equal(resWarn.passedCount, 3, `${t.lessonId}: valid DNS rules must still pass individual check when device rejected save`);
  assert.equal(resWarn.totalRules, 6, `${t.lessonId}: 3 DNS rules + 2 unexpected edits + 1 device_validation_error`);
  for (const rId of ['dns_mode', 'dns_primary', 'dns_secondary']) {
    const det = resWarn.details.find((d) => d.id === rId);
    assert.ok(det && det.passed === true, `${t.lessonId}: ${rId} should show passed when value matches`);
    assert.equal(det.message, 'Chính xác');
    assert.equal(String(det.actual).includes('(Chưa lưu)'), false, `${t.lessonId}: ${rId} must not be masked with (Chưa lưu)`);
  }
  const devErrWarn = resWarn.details.find((d) => d.id === 'device_validation_error');
  assert.ok(devErrWarn && devErrWarn.passed === false, `${t.lessonId}: device_validation_error must fail grading`);
  assert.equal(devErrWarn.actual, 'Start IP : ttttttt is invalid');
  assert.match(devErrWarn.message, /Thiết bị báo lỗi, chưa lưu được cấu hình: Start IP : ttttttt is invalid/);
  const unexpectedWarn = resWarn.details.filter((d) => d.name && d.name.startsWith('Thao tác ngoài hướng dẫn:'));
  assert.equal(unexpectedWarn.length, 2, `${t.lessonId}: Start IP and End IP must both be flagged as unexpected edits`);
  assert.ok(unexpectedWarn.some((d) => d.name.includes('Start IP') && d.actual === 'ttttttt'));
  assert.ok(unexpectedWarn.some((d) => d.name.includes('End IP') && d.actual === '192.168.1.254tttt'));
  assert.deepEqual(ctx.window._sessionRuleCache, {}, `${t.lessonId}: rejected save must not populate _sessionRuleCache`);

  // Case 2: Warning popup dismissed, _ftcSaveRejected === true & _ftcIsSaved === false -> MUST STILL FAIL
  ctx._trackingSession.activeUnexpectedErrors = {};
  const docDismissed = buildMockLanDoc({
    practicePath: t.practicePath,
    startIp: 'ttttttt',
    endIp: '192.168.1.254tttt',
    isSaved: false,
    saveRejected: true,
    warnText: '',
    lastValidationError: 'Start IP : ttttttt is invalid'
  });
  ctx.getAllAccessibleDocuments = () => [docDismissed];
  const resDismissed = ctx.evaluateLesson(device, lesson);
  assert.equal(resDismissed.passed, false, `${t.lessonId}: dismissed warning must still fail while _ftcSaveRejected is set`);
  assert.equal(resDismissed.passedCount, 3);
  assert.equal(resDismissed.totalRules, 6);
  assert.ok(resDismissed.details.some((d) => d.id === 'device_validation_error' && d.passed === false));

  // Case 3: Never clicked Save & Apply (_ftcIsSaved: false, _ftcSaveRejected: false, _hasClickedSaveInGuide: false)
  ctx.window._hasClickedSaveInGuide = false;
  ctx._trackingSession.activeUnexpectedErrors = {};
  const docUnsaved = buildMockLanDoc({
    practicePath: t.practicePath,
    startIp: '192.168.1.2',
    endIp: '192.168.1.254',
    isSaved: false,
    saveRejected: false,
    warnText: ''
  });
  ctx.getAllAccessibleDocuments = () => [docUnsaved];
  const resUnsaved = ctx.evaluateLesson(device, lesson);
  assert.equal(resUnsaved.passed, false, `${t.lessonId}: never clicking Save & Apply must fail grading`);
  assert.equal(resUnsaved.passedCount, 0);
  for (const rId of ['dns_mode', 'dns_primary', 'dns_secondary']) {
    const det = resUnsaved.details.find((d) => d.id === rId);
    assert.ok(det && det.passed === false);
    assert.equal(det.message, 'Chưa bấm Save để lưu cấu hình');
    assert.ok(String(det.actual).includes('(Chưa lưu)'), `${t.lessonId}: ${rId} must include (Chưa lưu) when Save was never clicked`);
  }

  // Case 4: Wrong Primary DNS ('1.1.1.1') + invalid Start IP + save rejected
  ctx.window._hasClickedSaveInGuide = true;
  ctx._trackingSession.activeUnexpectedErrors = {};
  const docWrongDns = buildMockLanDoc({
    practicePath: t.practicePath,
    dnsPrimary: '1.1.1.1',
    startIp: 'ttttttt',
    endIp: '192.168.1.254',
    isSaved: false,
    saveRejected: true,
    warnText: 'Start IP : ttttttt is invalid',
    lastValidationError: 'Start IP : ttttttt is invalid'
  });
  ctx.getAllAccessibleDocuments = () => [docWrongDns];
  const resWrongDns = ctx.evaluateLesson(device, lesson);
  assert.equal(resWrongDns.passed, false);
  assert.equal(resWrongDns.passedCount, 2, `${t.lessonId}: dns_mode and dns_secondary pass while dns_primary fails`);
  const wrongPriDet = resWrongDns.details.find((d) => d.id === 'dns_primary');
  assert.ok(wrongPriDet && wrongPriDet.passed === false);
  assert.equal(wrongPriDet.actual, '1.1.1.1');
  assert.match(wrongPriDet.message, /210\.245\.31\.220.*1\.1\.1\.1/);
  assert.ok(resWrongDns.details.some((d) => d.id === 'device_validation_error' && d.passed === false));

  // Case 5: Even if saved cleanly without warning, modified Start IP / End IP -> MUST FAIL via evaluateAutoBaseline
  ctx._trackingSession.activeUnexpectedErrors = {};
  const docModifiedSaved = buildMockLanDoc({
    practicePath: t.practicePath,
    startIp: '192.168.1.50',
    endIp: '192.168.1.200',
    isSaved: true,
    saveRejected: false,
    warnText: ''
  });
  ctx.getAllAccessibleDocuments = () => [docModifiedSaved];
  const resModifiedSaved = ctx.evaluateLesson(device, lesson);
  assert.equal(resModifiedSaved.passed, false, `${t.lessonId}: modifying Start/End IP in DNS lesson must fail via auto-baseline`);
  assert.equal(resModifiedSaved.passedCount, 3, 'DNS rules matched, but auto-baseline blocks overall pass');
  assert.equal(resModifiedSaved.totalRules, 5);
  const unexpectedModified = resModifiedSaved.details.filter((d) => d.name && d.name.startsWith('Thao tác ngoài hướng dẫn:'));
  assert.equal(unexpectedModified.length, 2);
  assert.equal(resModifiedSaved.details.some((d) => d.id === 'device_validation_error'), false);

  // Case 6: Valid DNS + untouched Start/End IP + DHCP Enable radio toggled + saved cleanly -> MUST PASS
  ctx._trackingSession.activeUnexpectedErrors = {};
  const docValid = buildMockLanDoc({
    practicePath: t.practicePath,
    startIp: '192.168.1.2',
    endIp: '192.168.1.254',
    dhcpChecked: true,
    isSaved: true,
    saveRejected: false,
    warnText: ''
  });
  ctx.getAllAccessibleDocuments = () => [docValid];
  const resValid = ctx.evaluateLesson(device, lesson);
  assert.equal(resValid.passed, true, `${t.lessonId}: valid DNS with untouched Start/End IP and saved cleanly must pass`);
  assert.equal(resValid.passedCount, 3);
  assert.equal(resValid.totalRules, 3);
}

// === Behavioral tests for AX3000S viewport popup centering & warn hook ===
function createMockStyle(initial) {
  const props = {};
  const priorities = {};
  const toKebab = (k) => k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
  const toCamel = (k) => k.replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());

  const styleObj = {
    setProperty(name, value, priority) {
      const k = toKebab(String(name));
      props[k] = String(value);
      priorities[k] = priority || '';
      const camel = toCamel(k);
      props[camel] = String(value);
    },
    removeProperty(name) {
      const k = toKebab(String(name));
      delete props[k];
      delete priorities[k];
      delete props[toCamel(k)];
    },
    getPropertyValue(name) {
      return props[toKebab(String(name))] || '';
    },
    getPropertyPriority(name) {
      return priorities[toKebab(String(name))] || '';
    }
  };

  if (initial) {
    for (const [k, v] of Object.entries(initial)) {
      styleObj.setProperty(k, v, '');
    }
  }

  return new Proxy(styleObj, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (typeof prop === 'string') return props[toKebab(prop)] || '';
      return undefined;
    },
    set(target, prop, value) {
      if (typeof prop === 'string' && !(prop in target)) {
        target.setProperty(prop, value, '');
        return true;
      }
      target[prop] = value;
      return true;
    }
  });
}

function createPanelHarnessDoc(opts) {
  const warnNodes = [];
  const otherPanelNodes = [];
  const backimgNodes = [];

  function makeNode(kind, nodeOpts) {
    const arr = kind === 'warn' ? warnNodes : (kind === 'backimg' ? backimgNodes : otherPanelNodes);
    const classSet = new Set(
      kind === 'warn' ? ['panel', 'warn'] : (kind === 'backimg' ? ['backimg'] : ['panel'])
    );
    const el = {
      classList: { contains: (c) => classSet.has(c) },
      style: createMockStyle(nodeOpts && nodeOpts.style),
      offsetHeight: (nodeOpts && nodeOpts.offsetHeight) || 0,
      offsetWidth: (nodeOpts && nodeOpts.offsetWidth) || 0,
      textContent: (nodeOpts && nodeOpts.textContent) || '',
      remove() {
        const idx = arr.indexOf(el);
        if (idx !== -1) arr.splice(idx, 1);
      }
    };
    arr.push(el);
    return el;
  }

  let wrapRect = opts.wrapRect;
  let iframeRect = opts.iframeRect;
  const iframeWrap = {
    getBoundingClientRect: () => wrapRect
  };
  const iframe = {
    closest: (sel) => (sel === '.iframe-wrap' ? iframeWrap : null),
    parentElement: iframeWrap,
    getBoundingClientRect: () => iframeRect
  };

  const doc = {
    warnNodes,
    otherPanelNodes,
    backimgNodes,
    makeWarn: (o) => makeNode('warn', o),
    makeOtherPanel: (o) => makeNode('other', o),
    makeBackimg: (o) => makeNode('backimg', o),
    setRects(nextWrapRect, nextIframeRect) {
      wrapRect = nextWrapRect;
      iframeRect = nextIframeRect;
    },
    querySelectorAll(sel) {
      if (sel === '.panel.warn') return warnNodes.slice();
      if (sel === '.panel') return [...warnNodes, ...otherPanelNodes];
      if (sel === '.backimg') return backimgNodes.slice();
      return [];
    },
    querySelector(sel) {
      if (sel === '.panel:not(.warn)') return otherPanelNodes[0] || null;
      if (sel === '.panel.warn') return warnNodes[0] || null;
      if (sel === '.panel') return warnNodes[0] || otherPanelNodes[0] || null;
      if (sel === '.backimg') return backimgNodes[0] || null;
      return null;
    }
  };

  return { doc, iframe };
}

// Viewport centering Case 1, 2, 3
{
  const { doc, iframe } = createPanelHarnessDoc({
    wrapRect: { top: 120, bottom: 660, left: 0, right: 1200, width: 1200, height: 540 },
    iframeRect: { top: -240, bottom: 660, left: 0, right: 1200, width: 1200, height: 900 }
  });
  const bg = doc.makeBackimg();
  const warnPanel = doc.makeWarn({
    offsetHeight: 90,
    offsetWidth: 320,
    style: { display: 'none', opacity: '0' },
    textContent: 'Start IP : ttttttt is invalid'
  });

  const vpCtx = {
    console,
    window: {},
    innerHeight: 768,
    innerWidth: 1366,
    deviceIframe: iframe,
    document: { getElementById: (id) => (id === 'device-iframe' ? iframe : null) },
    currentDeviceId: 'ax3000s',
    currentLessonId: 'LAB_AX3000S_04',
    setTimeout,
    requestAnimationFrame: (cb) => cb()
  };
  vpCtx.window = vpCtx;
  vm.createContext(vpCtx);
  vm.runInContext(isNoConfigMatch, vpCtx);

  // 1. Scrolled-down laptop viewport: visTop=360, visBottom=900, visH=540 -> top = 360 + (540-90)/2 = 585px
  vpCtx.centerAx3000sPanelsInViewport(doc, { forceShowWarn: true });
  assert.equal(warnPanel.style.getPropertyValue('top'), '585px');
  assert.equal(warnPanel.style.getPropertyValue('bottom'), 'auto');
  assert.equal(warnPanel.style.getPropertyValue('position'), 'fixed');
  assert.equal(warnPanel.style.getPropertyValue('z-index'), '2147483647');
  assert.equal(warnPanel.style.getPropertyValue('display'), 'block');
  assert.equal(warnPanel.style.getPropertyValue('opacity'), '1');
  assert.equal(warnPanel.style.getPropertyValue('visibility'), 'visible');
  assert.equal(bg.style.getPropertyValue('z-index'), '2147483645');

  // 2. Horizontally scrolled narrow viewport: visLeft=300, visRight=1000, visW=700 -> left = 300 + (700-320)/2 = 490px
  doc.setRects(
    { top: 120, bottom: 660, left: 0, right: 700, width: 700, height: 540 },
    { top: -240, bottom: 660, left: -300, right: 800, width: 1100, height: 900 }
  );
  vpCtx.centerAx3000sPanelsInViewport(doc, { forceShowWarn: true });
  assert.equal(warnPanel.style.getPropertyValue('left'), '490px');
  assert.equal(warnPanel.style.getPropertyValue('right'), 'auto');

  // 3. Scrolled-to-top viewport: visTop=0, visBottom=540 -> top = (540-90)/2 = 225px and horizontal overrides cleared
  doc.setRects(
    { top: 120, bottom: 660, left: 0, right: 1200, width: 1200, height: 540 },
    { top: 120, bottom: 1020, left: 0, right: 1200, width: 1200, height: 900 }
  );
  vpCtx.centerAx3000sPanelsInViewport(doc, { forceShowWarn: true });
  assert.equal(warnPanel.style.getPropertyValue('top'), '225px');
  assert.equal(warnPanel.style.getPropertyValue('left'), '');
  assert.equal(warnPanel.style.getPropertyValue('right'), '');
}

// ensureAx3000sWarnHook behavioral test for both ax3000s and ax3000s_ap
for (const deviceInfo of targets) {
  const { doc, iframe } = createPanelHarnessDoc({
    wrapRect: { top: 120, bottom: 660, left: 0, right: 1200, width: 1200, height: 540 },
    iframeRect: { top: -240, bottom: 660, left: 0, right: 1200, width: 1200, height: 900 }
  });
  // Pre-seed stale warn & backdrop that must be cleaned up before rendering new warning
  doc.makeBackimg({ textContent: 'stale-bg' });
  doc.makeWarn({ textContent: 'stale-warn' });

  let jqStopCalled = false;
  let jqShowCalled = false;
  let origCallThis = null;
  let origCallArg = null;
  const scheduledTimeouts = [];

  const simWin = {
    $(sel) {
      if (sel === '.panel.warn') {
        return {
          stop(clearQueue, jumpToEnd) {
            if (clearQueue === true && jumpToEnd === true) jqStopCalled = true;
            return {
              show() {
                jqShowCalled = true;
              }
            };
          }
        };
      }
      return { stop() { return { show() {} }; } };
    },
    warninfo_show(msg) {
      origCallThis = this;
      origCallArg = msg;
      doc.makeBackimg({ textContent: 'fresh-bg' });
      doc.makeWarn({
        offsetHeight: 90,
        offsetWidth: 320,
        style: { display: 'none', opacity: '0' },
        textContent: msg
      });
      return 'warn-shown';
    }
  };
  doc.defaultView = simWin;
  doc._ftcIsSaved = true;
  doc._ftc2gSaved = true;

  const hookCtx = {
    console,
    window: {},
    innerHeight: 768,
    innerWidth: 1366,
    deviceIframe: iframe,
    document: { getElementById: (id) => (id === 'device-iframe' ? iframe : null) },
    currentDeviceId: deviceInfo.deviceId,
    currentLessonId: deviceInfo.lessonId,
    setTimeout: (fn, ms) => {
      scheduledTimeouts.push({ fn, ms });
      return scheduledTimeouts.length;
    },
    requestAnimationFrame: (cb) => cb()
  };
  hookCtx.window = hookCtx;
  hookCtx.warninfo_show = simWin.warninfo_show; // simulates app.html/server.py assigning window.parent.warninfo_show = warninfo_show
  vm.createContext(hookCtx);
  vm.runInContext(isNoConfigMatch, hookCtx);

  hookCtx.ensureAx3000sWarnHook(doc);
  assert.equal(simWin.warninfo_show._ftcWrapped, true, `${deviceInfo.deviceId}: simWin.warninfo_show must be wrapped`);
  assert.strictEqual(hookCtx.warninfo_show, simWin.warninfo_show, `${deviceInfo.deviceId}: portal window.warninfo_show must stay synced`);

  const ret = simWin.warninfo_show('Start IP : ttttttt is invalid');
  assert.equal(ret, 'warn-shown');
  assert.strictEqual(origCallThis, simWin, `${deviceInfo.deviceId}: origWarnShow must be called with simWin as this`);
  assert.equal(origCallArg, 'Start IP : ttttttt is invalid');
  assert.equal(doc._ftcIsSaved, false);
  assert.equal(doc._ftc2gSaved, false);
  assert.equal(doc._ftcSaveRejected, true);
  assert.equal(doc._ftcLastValidationError, 'Start IP : ttttttt is invalid');
  assert.equal(doc.warnNodes.length, 1, `${deviceInfo.deviceId}: stale .panel.warn must be cleared`);
  assert.equal(doc.backimgNodes.length, 1, `${deviceInfo.deviceId}: stale .backimg must be cleared`);
  assert.equal(jqStopCalled && jqShowCalled, true, `${deviceInfo.deviceId}: jQuery fadeIn on .panel.warn must finish immediately`);
  assert.equal(doc.warnNodes[0].style.getPropertyValue('top'), '585px');
  assert.equal(doc.warnNodes[0].style.getPropertyValue('display'), 'block');
  assert.equal(doc.warnNodes[0].style.getPropertyValue('opacity'), '1');
  assert.equal(doc.warnNodes[0].style.getPropertyValue('visibility'), 'visible');
  assert.equal(doc.warnNodes[0].style.getPropertyValue('z-index'), '2147483647');
  assert.equal(doc.backimgNodes[0].style.getPropertyValue('z-index'), '2147483645');
  assert.ok(scheduledTimeouts.some((t) => t.ms === 60), `${deviceInfo.deviceId}: deferred 60ms re-centering must be scheduled`);
}

console.log('test_ax3000s_bai4_dns_validation passed!');
