'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// 1. Sprite asset tồn tại, nhẹ (<40 KB) và đúng chuẩn PNG
const spritePath = path.join(root, 'assets', 'fox-runner-sprite.png');
assert.ok(fs.existsSync(spritePath), 'assets/fox-runner-sprite.png must exist');
const spriteBytes = fs.readFileSync(spritePath);
assert.ok(spriteBytes.length > 1000 && spriteBytes.length < 40_000, 'fox-runner-sprite.png must stay lightweight (<40 KB)');
assert.equal(spriteBytes.subarray(0, 4).toString('hex'), '89504e47', 'fox-runner-sprite.png must have PNG header');

// 2. portal.html preload sprite + gắn cho cả #loading-overlay và #iframe-loading
const portalHtml = read('portal.html');
assert.match(
  portalHtml,
  /<link rel="preload" as="image" href="\/assets\/fox-runner-sprite\.png\?v=[a-f0-9]{16}">/,
  'portal.html must preload versioned fox-runner-sprite.png'
);
const spriteImgMatches = portalHtml.match(/src="\/assets\/fox-runner-sprite\.png\?v=[a-f0-9]{16}"/g) || [];
assert.equal(spriteImgMatches.length, 2, 'fox-runner-sprite.png must be rendered in both #loading-overlay and #iframe-loading');
for (const id of [
  'loading-overlay',
  'btn-overlay-f5-reload',
  'btn-sidebar-f5-reload',
  'iframe-loading',
  'iframe-loading-text',
  'iframe-loading-sub',
  'iframe-loading-actions',
  'btn-retry-iframe',
  'btn-dismiss-iframe-loading',
  'btn-fox-f5-reload',
]) {
  assert.ok(portalHtml.includes(`id="${id}"`), `portal.html must contain #${id}`);
}

// 3. styles.css: hiệu ứng chạy + không ẩn #topbar ở bài học cấu hình
const stylesCss = read('styles.css');
assert.match(stylesCss, /@keyframes foxSpriteRun/, 'styles.css must define @keyframes foxSpriteRun');
assert.match(stylesCss, /\.iframe-loading\.is-slow/, 'styles.css must style .iframe-loading.is-slow');
if (stylesCss.includes('body.practice-screen-active.mesh-lab-active #topbar')) {
  assert.match(
    stylesCss,
    /body\.practice-screen-active\.mesh-lab-active #topbar\s*\{\s*display:\s*none\s*!important;/,
    'styles.css must hide #topbar only in Mesh Lab mode, keeping non-mesh config practice topbar accessible'
  );
}
assert.doesNotMatch(
  stylesCss,
  /^\s*body\.practice-screen-active #topbar\s*\{\s*display:\s*none\s*!important;/m,
  'styles.css must not unconditionally hide #topbar in non-mesh practice mode'
);
assert.doesNotMatch(
  stylesCss,
  /^\s*body\.practice-screen-active #topbar \.action-btn span:not\(\.btn-icon\)/m,
  'styles.css must not hide .action-btn text labels in non-mesh practice mode'
);
assert.ok(
  portalHtml.includes('<iframe id="device-iframe"') && portalHtml.includes('loading="eager"'),
  'portal.html must set loading="eager" on #device-iframe'
);
assert.ok(!portalHtml.includes('loading="lazy"'), 'portal.html must not leave loading="lazy" on #device-iframe');

// 4. app.js: chặn ẩn loading câm ở 8s, chặn about:blank load giả, guard DEVICES, sync viewport khi đổi view
const appJs = read('app.js');
assert.match(appJs, /Thiết bị đang tải chậm, đang thử tải lại\.\.\./, 'app.js must show slow-load recovery text');
assert.match(appJs, /function handleIframeSlowTimeout\(/, 'app.js must define handleIframeSlowTimeout()');
assert.match(appJs, /function retryCurrentDeviceIframe\(/, 'app.js must define retryCurrentDeviceIframe()');
assert.match(appJs, /deviceIframe\.dataset\.loadingPhase === 'blank'/, 'app.js must ignore premature about:blank load events');
assert.match(appJs, /ftc_bundle_recover/, 'app.js must guard missing DEVICES bundle in init()');
assert.match(appJs, /function replaceDeviceIframeLocation\(/, 'app.js must use history-replacing iframe navigation');
assert.match(appJs, /unexpected_about_blank_history_recover/, 'app.js must recover if iframe lands back on about:blank during active practice');
assert.match(appJs, /retry500:\s*true/, 'app.js boot requests must enable retry500');
assert.doesNotMatch(appJs, /Failsafe timeout 8s: tự động ẩn loading spinner/, 'app.js must not silently hide loading spinner on 8s timeout');

for (const fnName of ['showHero', 'showLesson', 'backToLesson']) {
  const idx = appJs.indexOf(`function ${fnName}()`);
  assert.ok(idx >= 0, `${fnName} must exist`);
  const snippet = appJs.slice(idx, idx + 800);
  assert.ok(snippet.includes('resetIframeLoadingState()'), `${fnName} must reset iframe loading state`);
  assert.ok(snippet.includes('syncPortalViewportForMeshLab(false)'), `${fnName} must reset non-mesh viewport`);
}

// 4b. Kiểm thử hành vi VM thực tế cho handleIframeSlowTimeout() & retryCurrentDeviceIframe()
const vm = require('node:vm');
const helperStart = appJs.indexOf('  function resetIframeLoadingState() {');
const helperEnd = appJs.indexOf("  const btnBackLesson = document.getElementById('btn-back-lesson');");
assert.ok(helperStart >= 0 && helperEnd > helperStart, 'Must locate iframe loading helpers in app.js');
const helperCode = appJs.slice(helperStart, helperEnd);

const classes = new Set();
const iframeLoadingMock = {
  classList: {
    add: (c) => classes.add(c),
    remove: (c) => classes.delete(c),
    contains: (c) => classes.has(c),
  }
};
const iframeLoadingTextMock = { textContent: '' };
const iframeLoadingSubMock = { textContent: '' };
const iframeLoadingActionsMock = { style: { display: 'none' } };
const deviceIframeMock = { src: '', dataset: {} };
const timeouts = [];
const reportedErrors = [];
const sandbox = {
  window: { location: { origin: 'http://127.0.0.1:8080' }, _iframeLoadingTimeout: null },
  document: { cookie: '' },
  URL,
  Date,
  console: { warn: () => {}, log: () => {} },
  setTimeout: (fn, ms) => { timeouts.push({ fn, ms }); return timeouts.length; },
  clearTimeout: () => {},
  getKtvClientId: () => 'ktv_vm_test',
  reportPortalClientError: (cat, details) => reportedErrors.push({ cat, details }),
  iframeLoading: iframeLoadingMock,
  iframeLoadingText: iframeLoadingTextMock,
  iframeLoadingSub: iframeLoadingSubMock,
  iframeLoadingActions: iframeLoadingActionsMock,
  deviceIframe: deviceIframeMock,
  _iframeRetryUrl: '/sim_ax3000c/?lab=LAB_AX3000C_01',
  _iframeRetrySimId: 'sim_ax3000c',
  _iframeRetryDeviceId: 'ax3000c',
  _iframeSlowRetryCount: 0,
  _activeFrameLoadToken: 7,
  currentDeviceId: 'ax3000c',
  currentLessonId: 'LAB_AX3000C_01',
};
vm.runInNewContext(`
  ${helperCode}
  this._test = {
    handleIframeSlowTimeout,
    retryCurrentDeviceIframe,
    resetIframeLoadingState,
    getRetryCount: () => _iframeSlowRetryCount
  };
`, sandbox);

sandbox._test.handleIframeSlowTimeout();
assert.equal(classes.has('is-slow'), true, '8s timeout must switch fox runner to .is-slow');
assert.equal(classes.has('hidden'), false, '8s timeout must NOT hide #iframe-loading blindly');
assert.equal(iframeLoadingTextMock.textContent, 'Thiết bị đang tải chậm, đang thử tải lại...');
assert.equal(iframeLoadingActionsMock.style.display, 'flex');
assert.equal(sandbox._test.getRetryCount(), 1, 'First 8s timeout must auto-retry iframe once');
assert.equal(deviceIframeMock.dataset.loadingPhase, 'target');
assert.match(deviceIframeMock.src, /\/sim_ax3000c\/\?lab=LAB_AX3000C_01&_t=\d+&_ktv=ktv_vm_test/);
assert.equal(reportedErrors.length, 1);
assert.equal(reportedErrors[0].cat, 'iframe_slow');

// Trigger secondary timeout (+12s) -> must NOT loop auto-retry indefinitely
assert.equal(timeouts.length, 1);
timeouts[0].fn();
assert.equal(sandbox._test.getRetryCount(), 1, 'Secondary timeout must keep retry count capped at 1');
assert.match(iframeLoadingSubMock.textContent, /Tải lại khung thiết bị/);

// Manual retry button resets retry count and reloads cleanly
sandbox._test.retryCurrentDeviceIframe();
assert.equal(sandbox._test.getRetryCount(), 0);
assert.equal(classes.has('is-slow'), false);
assert.equal(classes.has('hidden'), false);
assert.equal(deviceIframeMock.dataset.loadingPhase, 'target');

// 5. nginx/nginx.conf: không để static rule chặn /portal.html và /assets/portal-devices-bundle.*
const nginxConf = read('nginx/nginx.conf');
const rootLocIdx = nginxConf.indexOf('location = / {');
const portalLocIdx = nginxConf.indexOf('location = /portal.html');
const bundleLocIdx = nginxConf.indexOf('location ^~ /assets/portal-devices-bundle.');
const staticAssetsIdx = nginxConf.indexOf('location ~* ^/(assets|devices|login|templates)/');
assert.ok(rootLocIdx >= 0 && rootLocIdx < staticAssetsIdx, 'nginx.conf must proxy = / before static rule');
assert.ok(portalLocIdx >= 0 && portalLocIdx < staticAssetsIdx, 'nginx.conf must proxy = /portal.html before static rule');
assert.ok(bundleLocIdx >= 0 && bundleLocIdx < staticAssetsIdx, 'nginx.conf must proxy /assets/portal-devices-bundle.* before static 404 rule');

// Test history-safe location.replace + blank recovery when contentWindow is present
const replacedUrls = [];
const recoverReports = [];
const blankCw = { location: { href: 'about:blank', replace: (u) => { blankCw.location.href = u; replacedUrls.push(u); } } };
const sandboxWithCw = Object.assign({}, sandbox, {
  practiceScreen: { classList: { contains: (c) => c === 'visible' } },
  reportPortalClientError: (cat, details) => recoverReports.push({ cat, details }),
  _unexpectedBlankRecoverCount: 0,
  deviceIframe: {
    src: '',
    dataset: {},
    contentWindow: blankCw,
    getAttribute: () => null,
  },
});
vm.runInNewContext(`
  ${helperCode}
  this._test = { navigateDeviceIframeTarget, clearDeviceIframeToBlank, recoverUnexpectedBlankDeviceIframe };
`, sandboxWithCw);
sandboxWithCw._test.navigateDeviceIframeTarget('/sim_ax3000c/?lab=LAB_1', 'sim_ax3000c');
blankCw.location.href = 'about:blank';
const recovered = sandboxWithCw._test.recoverUnexpectedBlankDeviceIframe();
assert.equal(recovered, true, 'Unexpected about:blank during active practice must auto-recover');
assert.equal(recoverReports.length, 1);
assert.equal(recoverReports[0].cat, 'iframe_blank');
sandboxWithCw._test.clearDeviceIframeToBlank();
assert.equal(replacedUrls.length, 3, 'Should use contentWindow.location.replace for target, recover, and blank');
assert.match(replacedUrls[0], /\/sim_ax3000c\/\?lab=LAB_1&_t=\d+&_ktv=ktv_vm_test/);
assert.match(replacedUrls[1], /\/sim_ax3000c\/\?lab=LAB_AX3000C_01&_t=\d+&_ktv=ktv_vm_test/);
assert.equal(replacedUrls[2], 'about:blank');

console.log('Fox loading, slow-retry, topbar, and bundle-proxy contract tests passed.');
