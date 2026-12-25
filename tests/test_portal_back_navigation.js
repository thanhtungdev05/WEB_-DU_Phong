'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const appJs = fs.readFileSync(path.join(root, 'app.js'), 'utf8');

// 1. Extract SPA history & view switcher functions directly from app.js
const histStart = appJs.indexOf('  // ── In-App Browser Back History (Hero <-> Lesson <-> Practice)');
const histEnd = appJs.indexOf('  // Trên màn hình điện thoại (<= 640px)');
assert.ok(histStart >= 0 && histEnd > histStart, 'Must locate SPA Back History & View Switchers in app.js');
const historySection = appJs.slice(histStart, histEnd);

const blankHelperStart = appJs.indexOf('  function replaceDeviceIframeLocation(');
const blankHelperEnd = appJs.indexOf('  function showIframeSlowLoading(');
assert.ok(blankHelperStart >= 0 && blankHelperEnd > blankHelperStart);
const blankHelpers = appJs.slice(blankHelperStart, blankHelperEnd);

// Build a faithful History API + DOM simulator
function makeClassList(initial = []) {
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

const listeners = {};
const historyEntries = [{ state: null, url: 'http://127.0.0.1:8080/portal.html' }];
let historyIndex = 0;

function simulateHistoryMove(delta) {
  const next = historyIndex + delta;
  if (next < 0 || next >= historyEntries.length) {
    throw new Error(`Browser exited portal or exceeded history bounds: next=${next}, len=${historyEntries.length}`);
  }
  historyIndex = next;
  const entry = historyEntries[historyIndex];
  const fn = listeners.popstate;
  if (fn) fn({ state: entry.state });
}

const historyApi = {
  get length() { return historyEntries.length; },
  get state() { return historyEntries[historyIndex].state; },
  pushState(state, _title, url) {
    historyEntries.splice(historyIndex + 1);
    historyEntries.push({ state, url: url || 'http://127.0.0.1:8080/portal.html' });
    historyIndex = historyEntries.length - 1;
  },
  replaceState(state, _title, url) {
    historyEntries[historyIndex] = { state, url: url || 'http://127.0.0.1:8080/portal.html' };
  },
  back() { simulateHistoryMove(-1); },
  forward() { simulateHistoryMove(1); },
};

const heroScreen = { style: { display: 'none' }, classList: makeClassList() };
const lessonScreen = { style: {}, classList: makeClassList(), offsetWidth: 1, scrollTop: 0 };
const practiceScreen = { style: {}, classList: makeClassList(), offsetWidth: 1 };
const sidebar = { classList: makeClassList() };
const iframeLoc = {
  href: 'about:blank',
  replace(u) { iframeLoc.href = u; },
};
const deviceIframe = {
  src: '',
  dataset: {},
  contentWindow: { location: iframeLoc },
  getAttribute: () => null,
};

let confirmReturnValue = true;
let backToLessonCalls = 0;
let resetCalls = 0;
let renderBreadcrumb = [];

const devicesFixture = [
  {
    id: 'ac1000f',
    name: 'ONT AC1000F',
    categories: [{
      title: 'HOC TAP',
      lessons: [
        { id: 'ac1000f-bai1', title: 'Bai 1 - PPPoE' },
        { id: 'ac1000f-bai2', title: 'Bai 2 - Wi-Fi' },
      ],
    }],
  },
  {
    id: 'ax3000c',
    name: 'AX3000C',
    categories: [{
      title: 'HOC TAP',
      lessons: [
        { id: 'ax3000c-bai1', title: 'Bai 1 - LAN' },
      ],
    }],
  },
];

const sandbox = {
  URL,
  Date,
  setTimeout: (fn) => { fn(); return 1; },
  clearTimeout: () => {},
  window: {
    innerWidth: 1280,
    location: { origin: 'http://127.0.0.1:8080', href: 'http://127.0.0.1:8080/portal.html' },
    history: historyApi,
  },
  document: {
    cookie: '',
    body: { classList: makeClassList() },
  },
  DEVICES: devicesFixture,
  heroScreen,
  lessonScreen,
  practiceScreen,
  sidebar,
  deviceIframe,
  deviceSelect: { value: 'ac1000f' },
  navList: { querySelector: () => null },
  iframeLoading: { classList: makeClassList() },
  iframeLoadingText: { textContent: '' },
  iframeLoadingSub: { textContent: '' },
  currentDeviceId: null,
  currentLessonId: null,
  currentMode: 'practice',
  _iframeRetryUrl: '/sim_ac1000f/cgi-bin/login.asp',
  _iframeRetrySimId: 'sim_ac1000f',
  _unexpectedBlankRecoverCount: 0,
  normalizeDeviceId: (v) => String(v || '').trim().toLowerCase(),
  normalizeLabId: (v) => String(v || '').trim().toLowerCase(),
  getKtvClientId: () => 'ktv_back_vm',
  reportPortalClientError: () => {},
  resetIframeLoadingState: () => {},
  syncPortalViewportForMeshLab: () => {},
  releaseSimulatorIframeMemory: () => {
    resetCalls += 1;
    sandbox.clearDeviceIframeToBlank();
  },
  hidePracticeBubble: () => {},
  renderNavList: () => {},
  setBreadcrumb: (items) => { renderBreadcrumb = items; },
  confirmLeavePracticeSession: () => confirmReturnValue,
  reportPortalClientError: () => {},
  selectLesson(dev, lesson) {
    sandbox.currentDeviceId = dev.id;
    sandbox.currentLessonId = lesson.id;
    sandbox.showLesson();
  },
  backToLesson() {
    backToLessonCalls += 1;
    sandbox.showLesson();
  },
};
sandbox.window.history = historyApi;

vm.runInNewContext(`
  ${blankHelpers}
  ${historySection}
  listenersPopstateRef = handlePortalPopstate;
  this._test = {
    syncPortalHistory,
    handlePortalPopstate,
    showHero,
    showLesson,
    showPractice,
    clearDeviceIframeToBlank,
    navigateDeviceIframeTarget,
    selectLesson,
    backToLesson
  };
`, sandbox);
listeners.popstate = sandbox.listenersPopstateRef;
sandbox.clearDeviceIframeToBlank = sandbox._test.clearDeviceIframeToBlank;

// Boot sequence: init root Hero -> select Initial Lesson (Bai 1) -> switch Bai 2 -> enter Practice
sandbox._test.syncPortalHistory('hero', 'replace');
assert.equal(historyEntries.length, 1);
assert.equal(historyEntries[0].state.view, 'hero');

sandbox.selectLesson(devicesFixture[0], devicesFixture[0].categories[0].lessons[0]);
assert.equal(historyEntries.length, 2, 'Initial lesson pushes lesson entry onto hero root');

sandbox.selectLesson(devicesFixture[0], devicesFixture[0].categories[0].lessons[1]);
assert.equal(historyEntries.length, 3, 'Switching lesson pushes next lesson entry');

sandbox._test.navigateDeviceIframeTarget('/sim_ac1000f/', 'sim_ac1000f');
sandbox._test.showPractice();
assert.equal(historyEntries.length, 4, 'Opening practice pushes practice entry');
assert.equal(practiceScreen.classList.contains('visible'), true);

// Test A: Back from active practice while confirm() returns false -> stays on practice!
confirmReturnValue = false;
historyApi.back();
assert.equal(practiceScreen.classList.contains('visible'), true, 'Cancel on confirm must stay on practice');
assert.equal(historyApi.state.view, 'practice');

// Test B: Back from Practice -> Bai 2 Lesson card (stays inside web!)
confirmReturnValue = true;
historyApi.back();
assert.equal(backToLessonCalls, 1);
assert.equal(practiceScreen.classList.contains('visible'), false);
assert.equal(lessonScreen.classList.contains('visible'), true, 'Back #1 from practice must return to Bai 2 lesson screen');
assert.equal(sandbox.currentLessonId, 'ac1000f-bai2');

// Test C: Accidental Forward -> toward closed practice entry stays safely on Bai 2 lesson card
historyApi.forward();
assert.equal(practiceScreen.classList.contains('visible'), false, 'Forward must not revive closed practice exam');
assert.equal(lessonScreen.classList.contains('visible'), true);
assert.equal(historyApi.state.view, 'lesson');

// Test D: Back #2 from Bai 2 -> Bai 1 lesson card
historyApi.back();
assert.equal(lessonScreen.classList.contains('visible'), true, 'Back #2 must return to Bai 1');
assert.equal(sandbox.currentLessonId, 'ac1000f-bai1');

// Test E: Back #3 from Bai 1 -> Hero screen (still index 0 inside portal.html, never exited!)
historyApi.back();
assert.equal(lessonScreen.classList.contains('visible'), false);
assert.equal(heroScreen.style.display, 'flex', 'Back #3 must land on hero screen inside portal');
assert.equal(historyIndex, 0);

console.log('Portal SPA back-navigation history tests passed.');
