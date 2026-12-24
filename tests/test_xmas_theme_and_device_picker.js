'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const xmasCode = fs.readFileSync(path.join(root, 'assets/xmas-theme.js'), 'utf8');
const xmasCss = fs.readFileSync(path.join(root, 'assets/xmas-theme.css'), 'utf8');
const portalCss = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
const portalApp = fs.readFileSync(path.join(root, 'app.js'), 'utf8');

// 1. All 5 Xmas artwork files exist, non-empty, and stay lightweight
const expectedAssets = [
  ['assets/fox-mesh-hero-xmas.jpg', 200_000],
  ['assets/fox-assistant-badge-xmas.png', 25_000],
  ['assets/fox-dashboard-cheer-xmas.png', 30_000],
  ['assets/fox-grading-sprite-xmas.png', 35_000],
  ['assets/fox-runner-sprite-xmas.png', 40_000],
];
for (const [rel, maxBytes] of expectedAssets) {
  const full = path.join(root, rel);
  assert.ok(fs.existsSync(full), `Missing asset: ${rel}`);
  const size = fs.statSync(full).size;
  assert.ok(size > 1000 && size <= maxBytes, `${rel} size ${size} bytes out of expected (1000..${maxBytes})`);
}

// 2. Non-mesh public web pages link /assets/xmas-theme.css and /assets/xmas-theme.js with version hashes
for (const page of [
  'portal.html',
  'personal-dashboard.html',
  'dashboard-authen/index.html',
  'login/index.html',
]) {
  const html = fs.readFileSync(path.join(root, page), 'utf8');
  assert.match(html, /href="\/assets\/xmas-theme\.css\?v=[a-f0-9]{16}"/, `${page} must include hashed xmas-theme.css`);
  assert.match(html, /src="\/assets\/xmas-theme\.js\?v=[a-f0-9]{16}"/, `${page} must include hashed xmas-theme.js`);
}
const meshHtml = fs.readFileSync(path.join(root, 'mesh-lab.html'), 'utf8');
assert.doesNotMatch(meshHtml, /xmas-theme/, 'main mesh-lab.html must stay untouched without Mesh branch Xmas integration');

// 3. CSS & copy checks
assert.match(xmasCss, /body\.practice-screen-active\s+\.xmas-snow-overlay,/);
assert.match(xmasCss, /@keyframes\s+xmasSnowFall/);
assert.match(xmasCss, /#overview\s+\.section-title\s*>\s*\.xmas-da-corner-l/);
assert.doesNotMatch(xmasCode, /24\/12/, 'Xmas copy must not hardcode date 24/12');

// 4. Device picker CTA on Portal (highlighted unselected prompt without auto-selecting AC1000F)
assert.match(portalCss, /@keyframes\s+ftcDevicePickerGlow/);
assert.match(portalCss, /\.device-select\.needs-selection\b/);
assert.match(portalCss, /\.sidebar-pick-hint\b/);
assert.match(portalApp, /👉 HÃY CHỌN THIẾT BỊ GIẢ LẬP:/);
assert.doesNotMatch(portalApp, /switchMenuSection\(/, 'main portal must not include 2-section Mesh menu helpers');

const helperStart = portalApp.indexOf('  function populateDeviceDropdown(devices) {');
const helperEnd = portalApp.indexOf('  function synchronizePortalCatalog(');
assert.ok(helperStart >= 0 && helperEnd > helperStart, 'Must locate device picker helpers in app.js');
const pickerSlice = portalApp.slice(helperStart, helperEnd);

const pickerClasses = new Set();
const selectOptions = [];
const navStub = { innerHTML: '' };
const selectStub = {
  value: 'init',
  disabled: false,
  classList: {
    toggle: (cls, force) => (force ? pickerClasses.add(cls) : pickerClasses.delete(cls)),
    contains: (cls) => pickerClasses.has(cls),
  },
  replaceChildren: (...items) => { selectOptions.length = 0; selectOptions.push(...items); },
  appendChild: (item) => { selectOptions.push(item); },
};
const pickerSandbox = {
  deviceSelect: selectStub,
  navList: navStub,
  document: {
    createElement: (tag) => ({ tagName: tag.toUpperCase(), value: '', textContent: '', hidden: false }),
  },
};
vm.createContext(pickerSandbox);
vm.runInContext(
  `${pickerSlice}\nthis.__exports = { populateDeviceDropdown, syncDeviceSelectPromptState, renderSidebarPickDeviceHint };`,
  pickerSandbox
);
pickerSandbox.__exports.populateDeviceDropdown([{ id: 'ac1000f', name: 'ONT AC1000F' }]);
assert.equal(selectOptions.length, 2, 'Dropdown should include prompt option plus device option');
assert.equal(selectOptions[0].value, '', 'Prompt option must have empty value');
assert.equal(selectOptions[0].hidden, true, 'Prompt option must be hidden from expanded list');
assert.equal(selectOptions[0].textContent, '👉 HÃY CHỌN THIẾT BỊ GIẢ LẬP:');
assert.equal(selectOptions[1].value, 'ac1000f');

pickerSandbox.__exports.syncDeviceSelectPromptState(true);
assert.equal(pickerClasses.has('needs-selection'), true);
pickerSandbox.__exports.renderSidebarPickDeviceHint();
assert.match(navStub.innerHTML, /class="sidebar-pick-hint"/);
assert.doesNotMatch(navStub.innerHTML, /btn-pick-hint-mesh/, 'main sidebar hint must not include Mesh button');
pickerSandbox.__exports.syncDeviceSelectPromptState(false);
assert.equal(pickerClasses.has('needs-selection'), false);

// 5. VM behavioral test for Xmas theme: active Dec 24-26, inactive Dec 27, overridable via ?xmas=0 / ?xmas=1
function runXmasVm({ isoDate, search = '' }) {
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [isoDate]));
    }
    static now() { return new RealDate(isoDate).getTime(); }
  }
  const imgs = [
    { _attrs: { src: '/assets/fox-runner-sprite.png?v=1234567890abcdef' }, dataset: {}, getAttribute(k) { return this._attrs[k] || ''; }, setAttribute(k, v) { this._attrs[k] = String(v); } },
    { _attrs: { src: 'assets/fox-mesh-hero.jpg?v=1234567890abcdef' }, dataset: {}, getAttribute(k) { return this._attrs[k] || ''; }, setAttribute(k, v) { this._attrs[k] = String(v); } },
    { _attrs: { src: 'assets/fox-grading-sprite.png?v=1234567890abcdef' }, dataset: {}, getAttribute(k) { return this._attrs[k] || ''; }, setAttribute(k, v) { this._attrs[k] = String(v); } },
    { _attrs: { src: 'assets/fox-assistant-badge.png?v=1234567890abcdef' }, dataset: {}, getAttribute(k) { return this._attrs[k] || ''; }, setAttribute(k, v) { this._attrs[k] = String(v); } },
  ];
  const bodyChildren = [];
  const rootClasses = new Set();
  function makeStubEl(tag) {
    return {
      tagName: tag,
      className: '',
      textContent: '',
      children: [],
      style: { setProperty() {} },
      setAttribute() {},
      appendChild(ch) { this.children.push(ch); return ch; },
    };
  }
  const sandbox = {
    Date: FakeDate,
    URLSearchParams,
    sessionStorage: { getItem: () => null, setItem: () => {} },
    window: { location: { search } },
    document: {
      readyState: 'complete',
      hidden: false,
      documentElement: { classList: { add: (c) => rootClasses.add(c), contains: (c) => rootClasses.has(c), toggle: () => {} } },
      body: { classList: { add: () => {} }, appendChild: (ch) => bodyChildren.push(ch) },
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: (sel) => (sel === 'img' ? imgs : []),
      createElement: (tag) => makeStubEl(tag),
      addEventListener: () => {},
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(xmasCode, sandbox, { filename: 'assets/xmas-theme.js' });
  return { rootClasses, imgs, bodyChildren };
}

const xmasOn = runXmasVm({ isoDate: '2026-12-24T12:00:00+07:00' });
assert.equal(xmasOn.rootClasses.has('xmas-theme'), true, 'Dec 24 must activate html.xmas-theme');
assert.ok(xmasOn.imgs.every((im) => im.getAttribute('src').includes('-xmas.')), 'All fox images must swap to -xmas versions on Dec 24');
const snowLayer = xmasOn.bodyChildren.find((el) => el.className === 'xmas-snow-overlay');
assert.ok(snowLayer && snowLayer.children.length >= 15, 'Falling snow overlay must populate flakes when Xmas theme is active');

const xmasOff = runXmasVm({ isoDate: '2026-12-27T08:00:00+07:00' });
assert.equal(xmasOff.rootClasses.has('xmas-theme'), false, 'Dec 27 must automatically deactivate html.xmas-theme');
assert.ok(xmasOff.imgs.every((im) => !im.getAttribute('src').includes('-xmas.')), 'Dec 27 must keep default non-Xmas sprites');

const forcedOff = runXmasVm({ isoDate: '2026-12-24T12:00:00+07:00', search: '?xmas=0' });
assert.equal(forcedOff.rootClasses.has('xmas-theme'), false, '?xmas=0 must force disable Xmas theme');

const forcedOn = runXmasVm({ isoDate: '2026-11-10T12:00:00+07:00', search: '?xmas=1' });
assert.equal(forcedOn.rootClasses.has('xmas-theme'), true, '?xmas=1 must force enable Xmas theme');

console.log('Xmas theme & prominent device picker contract tests passed.');
