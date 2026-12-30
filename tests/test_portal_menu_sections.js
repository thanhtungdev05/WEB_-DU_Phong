'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const portalHtml = fs.readFileSync(path.join(root, 'portal.html'), 'utf8');
const appJs = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const meshLabHtml = fs.readFileSync(path.join(root, 'mesh-lab.html'), 'utf8');

// 1. Structural assertions in portal.html & mesh-lab.html
for (const id of [
  'sidebar-logo-home',
  'menu-tab-device',
  'menu-tab-applied',
  'device-selector-wrap',
  'applied-selector-wrap',
  'device-select',
  'applied-topic-select',
  'nav-list',
]) {
  assert.ok(portalHtml.includes(`id="${id}"`), `portal.html must define #${id}`);
}
assert.ok(portalHtml.includes('assets/fox-mesh-hero.jpg'), 'portal.html must render fox-mesh-hero.jpg on Landing Page');
assert.ok(portalHtml.includes('assets/fox-grading-sprite.png'), 'portal.html must render fox-grading-sprite.png in Grading Modal');
assert.ok(portalHtml.includes('HÃY CHỌN THIẾT BỊ GIẢ LẬP:'), 'portal.html Landing Page heading must be present');
assert.equal(portalHtml.includes('id="hero-device-grid"'), false, 'Minimalist Hero Landing must hide extra device grid');
assert.match(meshLabHtml, /KỆ 23 THIẾT BỊ:/, 'mesh-lab.html shelf heading must reflect 23 catalog devices');
assert.match(meshLabHtml, /Tất Cả \(23\)/, 'mesh-lab.html All filter button must reflect 23 devices');
assert.match(meshLabHtml, /Wi-Fi 6 \(8\)/, 'mesh-lab.html Wi-Fi 6 filter button must reflect 8 devices');

// 2. Minimal DOM harness to boot real devices/* + app.js and verify two-section menu behavior
function createFakeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...cls) => cls.forEach((c) => set.add(c)),
    remove: (...cls) => cls.forEach((c) => set.delete(c)),
    toggle: (c, force) => {
      if (force === undefined) {
        if (set.has(c)) set.delete(c); else set.add(c);
      } else if (force) set.add(c); else set.delete(c);
    },
    contains: (c) => set.has(c),
  };
}

function createFakeElement(tagName, id = '') {
  const el = {
    tagName: String(tagName || 'div').toUpperCase(),
    id,
    className: '',
    classList: createFakeClassList(),
    style: {},
    dataset: {},
    attributes: {},
    children: [],
    listeners: {},
    hidden: false,
    disabled: false,
    scrollTop: 0,
    offsetWidth: 10,
    _textContent: '',
    _innerHTML: '',
    _hasExplicitValue: false,
    _value: '',
    parentNode: null,
    setAttribute(name, val) {
      el.attributes[name] = String(val);
      if (name === 'hidden') el.hidden = true;
    },
    getAttribute(name) {
      return el.attributes[name] ?? null;
    },
    addEventListener(type, fn) {
      el.listeners[type] = el.listeners[type] || [];
      el.listeners[type].push(fn);
    },
    dispatchEvent(type, ev = {}) {
      for (const fn of (el.listeners[type] || [])) {
        fn({ target: el, currentTarget: el, preventDefault() {}, stopPropagation() {}, ...ev });
      }
    },
    click() {
      if (typeof el.onclick === 'function') el.onclick();
      el.dispatchEvent('click');
    },
    appendChild(child) {
      child.parentNode = el;
      el.children.push(child);
      if (el.tagName === 'SELECT' && child.tagName === 'OPTION' && !el._value) {
        el._value = child.value;
      }
      if (el.tagName === 'SELECT' && child.tagName === 'OPTGROUP' && !el._value && child.children[0]) {
        el._value = child.children[0].value;
      }
      return child;
    },
    append(...nodes) {
      nodes.forEach((n) => el.appendChild(n));
    },
    replaceChildren(...nodes) {
      el.children = [];
      el._value = '';
      nodes.forEach((n) => el.appendChild(n));
    },
    contains(target) {
      if (target === el) return true;
      return el.children.some((c) => typeof c.contains === 'function' && c.contains(target));
    },
    querySelector(sel) {
      return el.querySelectorAll(sel)[0] || null;
    },
    querySelectorAll(sel) {
      const out = [];
      const attrMatch = sel.match(/^\[data-lesson-id="([^"]+)"\]$/);
      const heroAttrMatch = sel.match(/^\[data-hero-device-id="([^"]+)"\]$/);
      const classMatch = sel.match(/^\.([A-Za-z0-9_-]+)$/);
      const idMatch = sel.match(/^#([A-Za-z0-9_-]+)$/);
      const visit = (node) => {
        for (const ch of (node.children || [])) {
          if (attrMatch && ch.dataset && ch.dataset.lessonId === attrMatch[1]) {
            out.push(ch);
          } else if (heroAttrMatch && ch.dataset && ch.dataset.heroDeviceId === heroAttrMatch[1]) {
            out.push(ch);
          } else if (classMatch && String(ch.className || '').split(/\s+/).includes(classMatch[1])) {
            out.push(ch);
          } else if (idMatch && ch.id === idMatch[1]) {
            out.push(ch);
          }
          visit(ch);
        }
      };
      visit(el);
      return out;
    },
    scrollIntoView() {},
    focus() {},
    remove() {},
    get options() {
      const opts = [];
      for (const ch of el.children) {
        if (ch.tagName === 'OPTION') opts.push(ch);
        else if (ch.tagName === 'OPTGROUP') opts.push(...ch.children.filter((g) => g.tagName === 'OPTION'));
      }
      return opts;
    },
    get value() {
      if (el.tagName === 'SELECT') return el._value;
      return el._value;
    },
    set value(v) {
      el._hasExplicitValue = true;
      el._value = String(v ?? '');
    },
    get textContent() {
      return el._textContent;
    },
    set textContent(v) {
      el._textContent = String(v ?? '');
      if (el.tagName === 'OPTION' && !el._hasExplicitValue) el._value = el._textContent;
    },
    get innerHTML() {
      return el._innerHTML;
    },
    set innerHTML(v) {
      el._innerHTML = String(v ?? '');
      if (v === '') {
        el.children = [];
        return;
      }
      // Support lightweight child button queries inside rendered hero device cards & pick-device hint
      if (el._innerHTML.includes('hero-card-config-btn')) {
        el.children = [];
        const cfgBtn = createFakeElement('button');
        cfgBtn.className = 'hero-card-config-btn';
        el.appendChild(cfgBtn);
        if (el._innerHTML.includes('hero-card-mesh-btn')) {
          const meshBtn = createFakeElement('button');
          meshBtn.className = 'hero-card-mesh-btn';
          el.appendChild(meshBtn);
        }
      } else if (el._innerHTML.includes('sidebar-pick-mesh-btn')) {
        el.children = [];
        const pickMeshBtn = createFakeElement('button', 'btn-pick-hint-mesh');
        pickMeshBtn.className = 'sidebar-pick-mesh-btn';
        el.appendChild(pickMeshBtn);
      }
    },
  };
  return el;
}

const elementIds = [
  'sidebar', 'sidebar-logo-home', 'btn-collapse', 'menu-tab-device', 'menu-tab-applied',
  'device-selector-wrap', 'applied-selector-wrap', 'device-select', 'applied-topic-select',
  'nav-list', 'breadcrumb', 'status-text', 'hero-screen', 'lesson-screen', 'loading-overlay',
  'lc-title', 'lc-subtitle', 'lc-instructions', 'btn-guide', 'btn-practice',
  'practice-screen', 'device-iframe', 'iframe-loading', 'iframe-loading-text',
  'iframe-loading-sub', 'iframe-loading-actions', 'btn-retry-iframe',
  'btn-dismiss-iframe-loading', 'btn-open-new-tab', 'btn-back-lesson',
  'practice-mode-label', 'practice-lesson-title', 'server-warning', 'server-warning-text',
  'btn-submit-lab', 'btn-guide-errors', 'grading-modal', 'grading-backdrop',
  'btn-modal-retry', 'btn-modal-close', 'btn-dashboard', 'btn-mesh-lab',
  'user-profile-section', 'practice-timer', 'practice-bubble-container',
  'practice-bubble-head', 'practice-bubble-card', 'practice-bubble-drag-handle',
  'practice-bubble-btn-min', 'practice-bubble-lesson-title', 'practice-bubble-body',
  'gm-header', 'gm-icon-wrap', 'gm-icon', 'gm-title', 'gm-subtitle',
  'gm-meta-device', 'gm-meta-lesson', 'gm-meta-mode', 'gm-meta-time',
  'gm-status-box', 'gm-status-title', 'gm-status-desc', 'gm-save-status',
  'gm-checklist-body', 'content', 'challenge-guide-modal'
];

function createPortalEnv(searchQuery = '', options = {}) {
  const userRole = options.role || 'ADMIN_FTC';
  const isAdmin = Boolean(options.isAdmin ?? (userRole !== 'KTV'));
  const meshGrantCalls = [];
  const byId = new Map();
  for (const id of elementIds) {
    byId.set(id, createFakeElement(id.endsWith('-select') ? 'select' : 'div', id));
  }
  byId.get('applied-selector-wrap').hidden = true;
  byId.get('menu-tab-device').classList.add('active');

  const deviceIframe = byId.get('device-iframe');
  deviceIframe.contentWindow = {
    location: { href: 'about:blank', replace(u) { this.href = u; } }
  };

  let confirmPromptAnswer = true;
  let storageData = {};
  const sandbox = {
    console,
    Date,
    Math,
    Set,
    Map,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    JSON,
    URL,
    URLSearchParams,
    Error,
    Promise,
    encodeURIComponent,
    decodeURIComponent,
    crypto: globalThis.crypto,
    performance: globalThis.performance,
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    confirm: () => confirmPromptAnswer,
    sessionStorage: {
      getItem: (k) => (k in storageData ? storageData[k] : null),
      setItem: (k, v) => { storageData[k] = String(v); },
      removeItem: (k) => { delete storageData[k]; },
    },
    localStorage: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    },
    navigator: { userAgent: 'Mozilla/5.0', maxTouchPoints: 0, platform: 'Win32' },
    fetch: (url) => {
      const target = String(url || '');
      if (target.includes('/api/index.php/auth/session')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({
            user: { user_id: 'u-1', technician_id: 'test_user', email: 'user@fpt.com', role: userRole, is_admin: isAdmin }
          }),
        });
      }
      if (target.includes('/api/index.php/learning/mesh-grant')) {
        meshGrantCalls.push(target);
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({
            ktv_id: 'ktv_menu_test_hash',
            grants: { LAB_BE12000_07: 'mock.grant.be12k', LAB_AX3000GZV3_07: 'mock.grant.gzv3' }
          }),
        });
      }
      if (target.includes('/api/index.php/learning/catalog')) {
        // Mirror active DB catalog after migration 088: Mesh labs only returned for ADMIN_FTC+
        const allowMesh = userRole === 'ADMIN_FTC' || userRole === 'ADMIN' || userRole === 'SUPER_ADMIN' || userRole === 'DEV';
        const catalogDevices = sandbox.DEVICES.map((dev) => ({
          device_id: dev.id,
          device_name: dev.name,
          labs: dev.categories.flatMap((c) => c.lessons || [])
            .filter((l) => allowMesh || !l.isMeshTopologyLab)
            .map((l) => ({
              lab_id: l.id,
              lab_name: l.title,
            })),
        }));
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ devices: catalogDevices }),
        });
      }
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) });
    },
    document: {
      cookie: '',
      body: { classList: createFakeClassList(), dataset: {}, appendChild() {} },
      head: { appendChild() {} },
      documentElement: { dataset: {} },
      visibilityState: 'visible',
      activeElement: null,
      getElementById: (id) => byId.get(id) || null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: (tag) => createFakeElement(tag),
      addEventListener() {},
      removeEventListener() {},
    },
    window: null,
  };
  sandbox.location = {
    origin: 'http://127.0.0.1:8080',
    pathname: '/portal.html',
    search: searchQuery,
    href: `http://127.0.0.1:8080/portal.html${searchQuery}`,
    replace() {},
  };
  sandbox.history = {
    state: null,
    pushState(s) { this.state = s; },
    replaceState(s) { this.state = s; },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.addEventListener = () => {};
  vm.createContext(sandbox);

  const scriptPaths = [...portalHtml.matchAll(/<script\s+src="([^"]+\.js)(?:\?[^"]*)?"/g)]
    .map((m) => m[1])
    .filter((rel) => rel.startsWith('devices/') || rel === 'data.js' || rel === 'app.js');
  for (const rel of scriptPaths) {
    vm.runInContext(fs.readFileSync(path.join(root, rel), 'utf8'), sandbox, { filename: rel });
  }

  return {
    sandbox,
    byId,
    meshGrantCalls,
    setConfirmAnswer(v) { confirmPromptAnswer = Boolean(v); },
  };
}

async function flushMicrotasks() {
  for (let i = 0; i < 12; i += 1) {
    await Promise.resolve();
  }
}

(async () => {
  // Scenario A: Default boot lands on "Cấu hình thiết bị", groups 18 devices into 4 optgroups,
  // and keeps Mesh lessons out of the single-device menu.
  const envA = createPortalEnv();
  await flushMicrotasks();

  const { byId } = envA;
  const tabDevice = byId.get('menu-tab-device');
  const tabApplied = byId.get('menu-tab-applied');
  const deviceWrap = byId.get('device-selector-wrap');
  const appliedWrap = byId.get('applied-selector-wrap');
  const deviceSelect = byId.get('device-select');
  const appliedSelect = byId.get('applied-topic-select');
  const navList = byId.get('nav-list');
  const lcTitle = byId.get('lc-title');
  const breadcrumb = byId.get('breadcrumb');

  assert.equal(envA.byId.get('hero-screen').style.display, 'flex', 'Default /portal.html boot must land on Hero Landing Page');
  assert.equal(envA.byId.get('lesson-screen').classList.contains('visible'), false, 'Default boot must not jump straight into Bai 1');
  assert.equal(deviceSelect.value, '', 'Default /portal.html boot must leave #device-select unselected on prompt option');
  assert.equal(deviceSelect.classList.contains('needs-selection'), true, 'Unselected #device-select must highlight with .needs-selection');
  assert.ok(navList.innerHTML.includes('sidebar-pick-hint'), 'Unselected default boot must show prominent pick-device hint in sidebar');

  assert.equal(tabDevice.classList.contains('active'), true);
  assert.equal(tabApplied.classList.contains('active'), false);
  assert.equal(deviceWrap.hidden, false);
  assert.equal(appliedWrap.hidden, true);

  const optgroups = deviceSelect.children.filter((c) => c.tagName === 'OPTGROUP');
  assert.equal(optgroups.length, 4, 'Device dropdown must organize devices into 4 generation/role groups');
  assert.deepEqual(optgroups.map((g) => g.label), [
    'Wi-Fi 7 (ONT & AP)',
    'Wi-Fi 6 (ONT & AP)',
    'Wi-Fi 5 (ONT)',
    'Router Doanh nghiệp (SMB)',
  ]);
  assert.equal(deviceSelect.options[0].value, '', 'First option must be empty prompt');
  assert.match(deviceSelect.options[0].textContent, /HÃY CHỌN THIẾT BỊ GIẢ LẬP/i);
  const realDeviceOptions = deviceSelect.options.filter((o) => Boolean(o.value));
  assert.equal(realDeviceOptions.length, 18, 'All 18 portal devices must appear inside #device-select');
  assert.equal(appliedSelect.options.length, 1);
  assert.equal(appliedSelect.options[0].value, 'mesh');
  assert.match(appliedSelect.options[0].textContent, /\(7\)/, 'Applied Mesh topic must list all 7 active Mesh lessons');

  // Quick mesh shortcut inside pick-device hint switches cleanly to Applied Mesh labs
  navList.querySelector('#btn-pick-hint-mesh').click();
  assert.equal(tabApplied.classList.contains('active'), true);
  assert.equal(navList.querySelectorAll('.nav-item').length, 7);
  tabDevice.click();
  assert.equal(tabDevice.classList.contains('active'), true);
  assert.equal(deviceSelect.classList.contains('needs-selection'), false);

  // Select AX3000HV2 under tab 1: drops .needs-selection and shows only 6 config lessons (excluding Bai 7 & Bai 8 Mesh)
  deviceSelect.value = 'ax3000hv2';
  deviceSelect.dispatchEvent('change');
  assert.equal(deviceSelect.classList.contains('needs-selection'), false, 'Selecting a device must clear .needs-selection');
  const hv2ConfigItems = navList.querySelectorAll('.nav-item');
  assert.equal(hv2ConfigItems.length, 6, 'Device config section for ax3000hv2 must show 6 single-device lessons');
  assert.ok(hv2ConfigItems.every((el) => !String(el.dataset.lessonId).endsWith('_07') && !String(el.dataset.lessonId).endsWith('_08')));
  assert.match(breadcrumb.innerHTML, /Cấu hình thiết bị/);

  // Switch to tab 2 ("Bài học vận dụng"): hides device select, shows applied topic select + 7 Mesh items
  tabApplied.click();
  assert.equal(tabApplied.classList.contains('active'), true);
  assert.equal(tabDevice.classList.contains('active'), false);
  assert.equal(deviceWrap.hidden, true);
  assert.equal(appliedWrap.hidden, false);

  const meshItems = navList.querySelectorAll('.nav-item');
  assert.equal(meshItems.length, 7, 'Applied Mesh section must show all 7 Mesh topology labs');
  const meshLabIds = meshItems.map((el) => el.dataset.lessonId);
  assert.deepEqual(
    new Set(meshLabIds),
    new Set([
      'LAB_AX3000CV2_07',
      'LAB_AX3000HV2_07',
      'LAB_AX3000HV2_08',
      'LAB_AX3000S_07',
      'LAB_AX3000GZV3_07',
      'LAB_BE12000_07',
      'LAB_ONT_BE6500C_07',
    ])
  );
  assert.match(breadcrumb.innerHTML, /Bài học vận dụng/);

  // Click the BE12000 Mesh item inside Applied section and verify underlying device/lesson mapping stays intact
  const be12kMeshItem = meshItems.find((el) => el.dataset.lessonId === 'LAB_BE12000_07');
  assert.ok(be12kMeshItem, 'Applied menu must contain LAB_BE12000_07');
  be12kMeshItem.click();
  assert.equal(deviceSelect.value, 'be12000', 'Underlying deviceSelect value must track owner device for grading/tracking');
  assert.match(lcTitle.textContent, /BE12000Z/);
  assert.match(breadcrumb.innerHTML, /ONT BE12000Z ↔ AP BE15000Z/);

  // Entering practice mode and canceling confirm() on tab switch must keep user inside practice session
  byId.get('btn-practice').click();
  assert.equal(byId.get('practice-screen').classList.contains('visible'), true);
  envA.setConfirmAnswer(false);
  tabDevice.click();
  assert.equal(tabApplied.classList.contains('active'), true, 'Canceling leave confirmation must preserve active Applied tab');
  assert.equal(byId.get('practice-screen').classList.contains('visible'), true);

  // Confirming leave allows switching back to "Cấu hình thiết bị" and restoring BE12000 single-device labs
  envA.setConfirmAnswer(true);
  tabDevice.click();
  assert.equal(tabDevice.classList.contains('active'), true);
  assert.equal(byId.get('practice-screen').classList.contains('visible'), false);
  const be12kConfigItems = navList.querySelectorAll('.nav-item');
  assert.equal(be12kConfigItems.length, 6, 'Returning to device config section must show 6 config lessons for BE12000');

  // Scenario A2: Clicking sidebar logo returns cleanly from Lesson view to Hero Landing Page
  byId.get('sidebar-logo-home').click();
  assert.equal(byId.get('hero-screen').style.display, 'flex', 'Clicking sidebar logo must return to Hero Landing Page');
  assert.equal(byId.get('lesson-screen').classList.contains('visible'), false);

  // Scenario B: Deep-link directly to a Mesh lab (?device=ax3000gzv3&lab=LAB_AX3000GZV3_07)
  // must automatically activate the "Bài học vận dụng" tab and select the target lesson.
  const envB = createPortalEnv('?device=ax3000gzv3&lab=LAB_AX3000GZV3_07');
  await flushMicrotasks();
  assert.equal(envB.byId.get('menu-tab-applied').classList.contains('active'), true, 'Deep-link to Mesh lab must activate Applied tab');
  assert.equal(envB.byId.get('applied-selector-wrap').hidden, false);
  assert.match(envB.byId.get('lc-title').textContent, /AX3000GZV3/);
  const activeGzv3Item = envB.byId.get('nav-list').querySelector('[data-lesson-id="LAB_AX3000GZV3_07"]');
  assert.ok(activeGzv3Item && activeGzv3Item.classList.contains('active'), 'Target Mesh lab must be highlighted active');

  // Scenario C: Deep-link with ONLY ?lab=LAB_AX3000GZV3_07 (missing ?device=) must resolve owner device automatically.
  const envC = createPortalEnv('?lab=LAB_AX3000GZV3_07');
  await flushMicrotasks();
  assert.equal(envC.byId.get('device-select').value, 'ax3000gzv3', 'Missing ?device= must resolve owner device from ?lab=');
  assert.equal(envC.byId.get('menu-tab-applied').classList.contains('active'), true);
  assert.match(envC.byId.get('lc-title').textContent, /AX3000GZV3/);

  // Scenario D: KTV and ADMIN_BRANCH must NOT see Mesh lab button, Applied tab, pick-hint Mesh button, or call /mesh-grant
  for (const deniedRole of ['KTV', 'ADMIN_BRANCH']) {
    const envDenied = createPortalEnv('', { role: deniedRole, isAdmin: deniedRole === 'ADMIN_BRANCH' });
    await flushMicrotasks();
    assert.equal(envDenied.byId.get('btn-mesh-lab').style.display, 'none', `${deniedRole} must not see #btn-mesh-lab`);
    assert.equal(envDenied.byId.get('menu-tab-applied').hidden, true, `${deniedRole} must not see #menu-tab-applied`);
    assert.equal(envDenied.byId.get('menu-tab-applied').style.display, 'none', `${deniedRole} #menu-tab-applied must be hidden`);
    assert.ok(!envDenied.byId.get('nav-list').innerHTML.includes('btn-pick-hint-mesh'), `${deniedRole} must not see #btn-pick-hint-mesh`);
    assert.equal(envDenied.meshGrantCalls.length, 0, `${deniedRole} must not call /learning/mesh-grant on boot`);

    // Selecting AX3000HV2 for KTV/ADMIN_BRANCH shows only 6 non-Mesh lessons
    const ds = envDenied.byId.get('device-select');
    ds.value = 'ax3000hv2';
    ds.dispatchEvent('change');
    const items = envDenied.byId.get('nav-list').querySelectorAll('.nav-item');
    assert.equal(items.length, 6, `${deniedRole} must only see 6 non-Mesh lessons on AX3000HV2`);
    assert.ok(items.every((el) => !String(el.dataset.lessonId).endsWith('_07') && !String(el.dataset.lessonId).endsWith('_08')));
  }

  console.log('Portal two-section menu tests passed (ADMIN_FTC+ sees 7 Mesh labs; KTV & ADMIN_BRANCH strictly hidden).');
})();
