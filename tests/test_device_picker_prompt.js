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
assert.match(portalApp, /function canUserAccessMeshLab\(/, 'portal must gate Mesh menu helpers by role');

const syncStart = portalApp.indexOf('  function syncDeviceSelectPromptState(isNeedsSelection) {');
const syncEnd = portalApp.indexOf('  function populateAppliedTopicDropdown() {');
assert.ok(syncStart >= 0 && syncEnd > syncStart, 'Must locate device picker helpers in app.js');
const pickerSlice = portalApp.slice(syncStart, syncEnd);

const pickerClasses = new Set();
const selectOptions = [];
const navStub = { innerHTML: '', querySelector: () => null };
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
let visibleAppliedEntries = [];
const pickerSandbox = {
  deviceSelect: selectStub,
  navList: navStub,
  DEVICE_DROPDOWN_GROUPS: [],
  normalizeDeviceId: (id) => String(id || '').toLowerCase(),
  getVisibleAppliedEntries: () => visibleAppliedEntries,
  switchMenuSection: () => {},
  document: {
    createElement: (tag) => ({
      tagName: tag.toUpperCase(),
      value: '',
      textContent: '',
      label: '',
      hidden: false,
      children: [],
      appendChild(child) { this.children.push(child); },
    }),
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
visibleAppliedEntries = [];
pickerSandbox.__exports.renderSidebarPickDeviceHint();
assert.match(navStub.innerHTML, /class="sidebar-pick-hint"/);
assert.doesNotMatch(navStub.innerHTML, /btn-pick-hint-mesh/, 'sidebar hint must hide Mesh button for KTV / no applied labs');
visibleAppliedEntries = [{ lesson: { id: 'LAB_BE12000_07' } }];
pickerSandbox.__exports.renderSidebarPickDeviceHint();
assert.match(navStub.innerHTML, /btn-pick-hint-mesh/, 'sidebar hint must show Mesh button when applied labs are visible (Admin - FTC+)');
pickerSandbox.__exports.syncDeviceSelectPromptState(false);
assert.equal(pickerClasses.has('needs-selection'), false);

console.log('Default Fox & prominent device picker contract tests passed.');
