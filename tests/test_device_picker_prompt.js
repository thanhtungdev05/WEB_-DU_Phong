'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const portalCss = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
const portalApp = fs.readFileSync(path.join(root, 'app.js'), 'utf8');

// 1. Default non-seasonal Fox assets remain intact, and seasonal xmas assets are removed
for (const rel of [
  'assets/fox-mesh-hero.jpg',
  'assets/fox-assistant-badge.png',
  'assets/fox-dashboard-cheer.png',
  'assets/fox-grading-sprite.png',
  'assets/fox-runner-sprite.png',
]) {
  assert.ok(fs.existsSync(path.join(root, rel)), `Default fox asset missing: ${rel}`);
}

for (const page of [
  'portal.html',
  'personal-dashboard.html',
  'dashboard-authen/index.html',
  'login/index.html',
  'mesh-lab.html',
]) {
  const html = fs.readFileSync(path.join(root, page), 'utf8');
  assert.doesNotMatch(html, /xmas-theme/, `${page} must not link archived xmas-theme assets`);
}

// 2. Device picker CTA on Portal (highlighted unselected prompt without auto-selecting AC1000F)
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

console.log('Default Fox & prominent device picker contract tests passed.');
