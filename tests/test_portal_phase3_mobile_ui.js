'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const portalHtml = fs.readFileSync(path.join(ROOT, 'portal.html'), 'utf8');
const stylesCss = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
const appJs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');

// 1. Preserve fixed 1280px legacy viewport contract & forbid known breaking regressions
assert.ok(
  portalHtml.includes('<meta name="viewport" content="width=1280, user-scalable=yes">'),
  'portal.html must preserve legacy width=1280 viewport'
);
assert.ok(
  !stylesCss.includes('--sidebar-width: min(86vw, 320px)'),
  'styles.css must not break test_responsive_layout_contract.py sidebar-width rule'
);
assert.ok(
  !appJs.includes("window.matchMedia('(max-width: 600px)')"),
  'app.js must not reintroduce max-width: 600px matchMedia'
);

// 2. Dynamic viewport height (100dvh), mobile overlay drawer, GPU blur opt-out, keyboard-open, notch safe-area, grading modal responsive
assert.ok(stylesCss.includes('height: 100dvh;'), 'html, body and #app must use 100dvh');
assert.ok(
  stylesCss.includes('html.mobile-device-mode #sidebar') && stylesCss.includes('position: fixed;'),
  'html.mobile-device-mode must render #sidebar as a fixed overlay drawer'
);
assert.ok(
  stylesCss.includes('html.mobile-device-mode body:not(.mesh-lab-active) .nav-item'),
  'Legacy 1280px mobile readability boost must scope strictly to body:not(.mesh-lab-active)'
);
assert.ok(
  stylesCss.includes('html.mobile-device-mode #loading-overlay') &&
  stylesCss.includes('html.mobile-device-mode .grading-modal-backdrop') &&
  stylesCss.includes('backdrop-filter: none !important;'),
  'Mobile overlay blurs must be disabled to prevent GPU drag/scroll stutter'
);
assert.ok(
  stylesCss.includes('body.keyboard-open .practice-bubble-head') &&
  stylesCss.includes('body.keyboard-open .practice-bubble-card') &&
  stylesCss.includes('body.keyboard-open .practice-toolbar'),
  'body.keyboard-open rules must exist in styles.css'
);
assert.ok(
  stylesCss.includes('body.practice-screen-active.mesh-lab-active .practice-toolbar') &&
  stylesCss.includes('env(safe-area-inset-top'),
  'Mesh Lab fullscreen practice toolbar must respect env(safe-area-inset-top)'
);
assert.ok(
  stylesCss.includes('.gm-table-wrap') &&
  stylesCss.includes('overflow-x: auto;') &&
  stylesCss.includes('.gm-meta-grid') &&
  stylesCss.includes('.gm-footer .btn-modal'),
  'Grading modal must support scrollable tables and wrapped/touch-sized footer buttons on mobile'
);

// 3. VM runtime verification: showPracticeBubble + touchcancel cleanup in setupPracticeBubbleDraggable
const bubbleMatch = appJs.match(/\/\/ ── Practice Requirements Floating Bubble[\s\S]*?(?=\n  function resetDeviceSession)/);
assert.ok(bubbleMatch, 'Could not locate Practice Floating Bubble controller in app.js');

const listeners = { window: {}, handle: {} };
function makeClassList(initial) {
  const set = new Set(initial || []);
  return {
    add: (c) => set.add(c),
    remove: (c) => set.delete(c),
    contains: (c) => set.has(c)
  };
}
const mockContainer = {
  style: { display: 'none' },
  offsetWidth: 56,
  offsetHeight: 56,
  getBoundingClientRect: () => ({ left: 200, top: 200 })
};
const mockHandle = {
  addEventListener: (evt, fn) => { listeners.handle[evt] = fn; }
};
const bubbleElements = {
  'practice-bubble-container': mockContainer,
  'practice-bubble-head': { style: { display: 'none' }, classList: makeClassList(), addEventListener: () => {} },
  'practice-bubble-card': { style: { display: 'none' }, addEventListener: () => {} },
  'practice-bubble-lesson-title': { textContent: '' },
  'practice-bubble-content': { innerHTML: '', children: [], appendChild(el) { this.children.push(el); } },
  'practice-bubble-btn-min': { addEventListener: () => {} },
  'practice-bubble-btn-close': { addEventListener: () => {} },
  'practice-bubble-drag-handle': mockHandle
};

const bubbleSandbox = {
  isMobileOrTouch: () => true,
  document: {
    body: { classList: makeClassList(['mesh-lab-active']) },
    getElementById: (id) => bubbleElements[id] || null,
    createElement: (tag) => ({ tagName: tag, className: '', innerHTML: '', textContent: '' })
  },
  window: {
    innerWidth: 390,
    innerHeight: 844,
    addEventListener: (evt, fn) => { listeners.window[evt] = fn; },
    removeEventListener: (evt, fn) => {
      if (listeners.window[evt] === fn) delete listeners.window[evt];
    }
  },
  setTimeout: (fn) => setTimeout(fn, 0),
  clearTimeout: (t) => clearTimeout(t),
  console
};

vm.runInNewContext(`
  const practiceBubbleContainer = document.getElementById('practice-bubble-container');
  const practiceBubbleHead = document.getElementById('practice-bubble-head');
  const practiceBubbleCard = document.getElementById('practice-bubble-card');
  const practiceBubbleLessonTitle = document.getElementById('practice-bubble-lesson-title');
  const practiceBubbleContent = document.getElementById('practice-bubble-content');
  const practiceBubbleBtnMin = document.getElementById('practice-bubble-btn-min');
  const practiceBubbleBtnClose = document.getElementById('practice-bubble-btn-close');
  const practiceBubbleDragHandle = document.getElementById('practice-bubble-drag-handle');
  ${bubbleMatch[0]}
  this.__exports = { showPracticeBubble, setupPracticeBubbleDraggable };
`, bubbleSandbox);

bubbleSandbox.__exports.showPracticeBubble({ title: 'Mesh Bai 1', instructions: ['Step 1'] });
assert.strictEqual(mockContainer.style.right, '10px');
assert.strictEqual(mockContainer.style.top, '88px');
assert.strictEqual(mockContainer.style.bottom, 'auto', 'Mesh mobile bubble must sit at top-right (top: 88px), not bottom: 82px over spec pill');

bubbleSandbox.__exports.setupPracticeBubbleDraggable(mockHandle);
assert.strictEqual(typeof listeners.handle.touchstart, 'function');
// Empty touches array must not throw
listeners.handle.touchstart({ type: 'touchstart', touches: [] });
assert.ok(!listeners.window.touchmove, 'touchstart with empty touches must return early');
// Valid touchstart binds touchmove, touchend, touchcancel and touchcancel cleans all up
listeners.handle.touchstart({ type: 'touchstart', touches: [{ clientX: 100, clientY: 120 }] });
assert.strictEqual(typeof listeners.window.touchmove, 'function');
assert.strictEqual(typeof listeners.window.touchend, 'function');
assert.strictEqual(typeof listeners.window.touchcancel, 'function');
listeners.window.touchcancel();
assert.strictEqual(listeners.window.touchmove, undefined, 'touchcancel must detach touchmove listener');
assert.strictEqual(listeners.window.touchend, undefined, 'touchcancel must detach touchend listener');
assert.strictEqual(listeners.window.touchcancel, undefined, 'touchcancel must detach itself');

// 4. VM runtime verification: horizontal scroll guide alignment + scroll listener attachment
const guideMatch = appJs.match(/  function applyGuidePopups\(\) \{[\s\S]*?(?=\n  function layoutGuidePopupsWithoutOverlap)/);
assert.ok(guideMatch, 'Could not locate guide popup controller in app.js');

const createdBubbles = [];
const mockDocListeners = {};
const mockWinListeners = {};
const targetRect = { top: 140, bottom: 170, left: 60, right: 200, width: 140, height: 30 };
// Parent frame scrolled right by 500px (parentRect.left = -500) in a 390px viewport!
const parentRectMock = { top: 0, left: -500 };

const mockTargetEl = {
  classList: makeClassList(),
  offsetParent: {},
  getBoundingClientRect: () => targetRect
};

const fakeIframeDoc = {
  _ftcLastAutoScrolledStepText: 'Đã scroll',
  location: { pathname: '/', search: '', href: 'http://localhost/' },
  getElementById: (id) => (id === 'ftc-guide-styles' ? { id } : null),
  body: {
    classList: makeClassList(),
    appendChild: (el) => { createdBubbles.push(el); }
  },
  documentElement: {
    clientWidth: 390,
    clientHeight: 700,
    getBoundingClientRect: () => parentRectMock
  },
  head: { appendChild: () => {} },
  defaultView: {
    innerWidth: 390,
    innerHeight: 700,
    getComputedStyle: () => ({ position: 'static' }),
    addEventListener: (evt, fn) => { mockWinListeners[evt] = fn; }
  },
  addEventListener: (evt, fn) => { mockDocListeners[evt] = fn; },
  querySelectorAll: (sel) => {
    if (sel === '#input-wan') return [mockTargetEl];
    if (sel && sel.includes('.ftc-guide-bubble')) return createdBubbles;
    return [];
  },
  querySelector: (sel) => {
    if (sel === '#input-wan') return mockTargetEl;
    if (sel && sel.startsWith('.ftc-guide-bubble') && createdBubbles.length > 0) return createdBubbles[0];
    return null;
  },
  createElement: (tag) => ({
    tagName: tag,
    className: '',
    innerHTML: '',
    textContent: '',
    style: { setProperty: () => {} },
    dataset: {},
    offsetWidth: 160,
    offsetHeight: 36
  })
};

const guideSandbox = {
  currentMode: 'guide',
  currentLessonId: 'bai1',
  currentDeviceId: 'ax1800az',
  getCurrentLesson: () => ({ id: 'bai1', isMeshTopologyLab: false }),
  clearGuidePopups: () => {},
  deviceIframe: { contentWindow: { document: fakeIframeDoc } },
  getAllAccessibleDocuments: () => [fakeIframeDoc],
  getLessonPopupsForDoc: () => ([
    { selector: '#input-wan', text: 'Nhap WAN', position: 'bottom' }
  ]),
  requestAnimationFrame: (cb) => { cb(); return 1; },
  setTimeout,
  document: { querySelector: () => null },
  window: { innerWidth: 390, innerHeight: 700 },
  console
};

vm.runInNewContext(`
  ${guideMatch[0]}
  this.__guideExports = { applyGuidePopups, injectGuidePopupsIntoDoc };
`, guideSandbox);

guideSandbox.__guideExports.applyGuidePopups();
assert.strictEqual(createdBubbles.length, 1, 'Expected guide bubble to be injected');
const injected = createdBubbles[0];
// Target is at document X = 60 - (-500) = 560, targetW = 140, bWidth = 160 => calcLeft = 560 + 70 - 80 = 550.
// Under horizontal scroll (-parentRect.left = 500, winW = 390), viewport is [505 .. 720], so calcLeft must stay ~550 (NOT yanked left to 220)!
const calcLeftNum = parseInt(injected.style.left, 10);
assert.ok(calcLeftNum >= 505 && calcLeftNum <= 600, `Expected calcLeft ~550 aligned with target under horizontal scroll, got ${injected.style.left}`);
assert.strictEqual(injected.style.display, '', 'Visible target must keep bubble displayed');
assert.strictEqual(typeof mockDocListeners.scroll, 'function', 'Document passive scroll listener must be registered');
assert.strictEqual(typeof mockWinListeners.scroll, 'function', 'Window passive scroll listener must be registered');

// Now simulate target scrolled horizontally off-screen to the left (right edge -20 < 0)
targetRect.left = -160;
targetRect.right = -20;
guideSandbox.__guideExports.injectGuidePopupsIntoDoc(fakeIframeDoc, [
  { selector: '#input-wan', text: 'Nhap WAN', position: 'bottom' }
]);
// Look up updated bubble via querySelector override
const offscreenCheckBubble = createdBubbles[createdBubbles.length - 1];
assert.strictEqual(offscreenCheckBubble.style.display, 'none', 'Target scrolled off-screen horizontally must hide guide bubble');

// Also verify showLesson auto-collapses #sidebar when mobile 1280px layout is active
const showLessonMatch = appJs.match(/  function showLesson\(\) \{[\s\S]*?(?=\n  function showPractice)/);
assert.ok(showLessonMatch, 'Could not locate showLesson in app.js');
const sidebarCls = makeClassList([]);
const lessonCls = makeClassList([]);
const lessonSandbox = {
  resetIframeLoadingState: () => {},
  syncPortalViewportForMeshLab: () => {},
  releaseSimulatorIframeMemory: () => {},
  hidePracticeBubble: () => {},
  syncPortalHistory: () => {},
  isMobileOrTouch: () => true,
  practiceScreen: { classList: makeClassList() },
  heroScreen: { style: { display: 'flex' } },
  lessonScreen: { classList: lessonCls, offsetWidth: 100, scrollTop: 0 },
  sidebar: { classList: sidebarCls },
  document: { body: { classList: makeClassList(['mesh-lab-active']) } },
  window: { innerWidth: 1280 }
};
vm.runInNewContext(`${showLessonMatch[0]}\nthis.__showLesson = showLesson;`, lessonSandbox);
lessonSandbox.__showLesson();
assert.ok(sidebarCls.contains('collapsed'), 'showLesson must collapse #sidebar on touch/mobile phones even when innerWidth is 1280');

console.log('Phase 3 Portal mobile UI & guide scroll alignment tests passed!');
