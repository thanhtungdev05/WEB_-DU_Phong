'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const appJs = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const stylesCss = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
const loginJs = fs.readFileSync(path.join(root, 'login/app.js'), 'utf8');
const pdJs = fs.readFileSync(path.join(root, 'assets/personal-dashboard.js'), 'utf8');

// 1. Static contract checks
const applyCurrentUserSrc = appJs.slice(
  appJs.indexOf('function applyCurrentUser('),
  appJs.indexOf("const CHALLENGE_GUIDE_KEY = 'ftc_challenge_guide_seen';")
);
assert.ok(
  !applyCurrentUserSrc.includes('showChallengeGuideOnce'),
  'applyCurrentUser must NOT call showChallengeGuideOnce on background session re-checks'
);

const fetchCurrentUserSrc = appJs.slice(
  appJs.indexOf('function fetchCurrentUser('),
  appJs.indexOf('function showSessionCheckError(')
);
assert.ok(
  fetchCurrentUserSrc.includes('showChallengeGuideOnce(user.technician_id)'),
  'fetchCurrentUser must invoke showChallengeGuideOnce once after initial authenticated fetch'
);

assert.ok(
  !appJs.includes('sessionStorage.clear()'),
  'app.js must never call raw sessionStorage.clear() on same-origin iframe window'
);
assert.ok(
  loginJs.includes('ftc_challenge_guide_seen') && loginJs.includes('Max-Age=0'),
  'login/app.js must clear ftc_challenge_guide_seen (including cookie) before fresh login'
);
assert.ok(
  pdJs.includes('ftc_challenge_guide_seen') && pdJs.includes('Max-Age=0'),
  'personal-dashboard.js must clear ftc_challenge_guide_seen (including cookie) on logout'
);

const bannerPath = path.join(root, 'assets/challenge-week5-banner.jpg');
assert.equal(fs.existsSync(bannerPath), true, 'assets/challenge-week5-banner.jpg must exist');
const bannerHash = crypto.createHash('sha256').update(fs.readFileSync(bannerPath)).digest('hex').slice(0, 16);
assert.ok(
  appJs.includes(`/assets/challenge-week5-banner.jpg?v=${bannerHash}`),
  `app.js must reference /assets/challenge-week5-banner.jpg?v=${bannerHash}`
);

for (const cssMarker of [
  '.challenge-guide-overlay',
  '.challenge-guide-banner',
  '.challenge-guide-overlay.is-mobile',
]) {
  assert.ok(
    stylesCss.includes(cssMarker),
    `styles.css must include ${cssMarker}`
  );
}

const challengeBlock = appJs.slice(
  appJs.indexOf("const CHALLENGE_GUIDE_KEY = 'ftc_challenge_guide_seen';"),
  appJs.indexOf('function requestCurrentUserSession()')
);

for (const fact of ['01/12', '06/12', '100 gold', 'Top 30', 'Router MikroTik', '6 bài']) {
  assert.ok(
    challengeBlock.includes(fact),
    `Week 5 popup template must include fact: ${fact}`
  );
}

// 2. VM behavioral checks
function createStorage() {
  const map = new Map();
  return {
    get length() { return map.size; },
    key(i) { return Array.from(map.keys())[i] ?? null; },
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(String(k), String(v)); },
    removeItem(k) { map.delete(String(k)); },
    clear() { map.clear(); }
  };
}

function createHarness(options) {
  const opts = options || {};
  const sessionStorage = createStorage();
  const localStorage = createStorage();
  const cookieJar = new Map();
  const selectedDevices = [];
  let backToLessonCalls = 0;
  let modalNode = null;
  let shownCount = 0;

  function createButtonStub() {
    const handlers = {};
    return {
      addEventListener(type, fn) {
        if (!handlers[type]) handlers[type] = [];
        handlers[type].push(fn);
      },
      click() {
        (handlers.click || []).forEach((fn) => fn({ target: this }));
      },
      focus() {}
    };
  }

  const doc = {
    activeElement: null,
    get cookie() {
      return Array.from(cookieJar.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
    },
    set cookie(raw) {
      const parts = String(raw || '').split(';').map((p) => p.trim());
      const [nameVal, ...attrs] = parts;
      const eq = nameVal.indexOf('=');
      if (eq === -1) return;
      const name = nameVal.slice(0, eq).trim();
      const val = nameVal.slice(eq + 1);
      const isExpired = attrs.some((a) => /^max-age=0$/i.test(a));
      if (isExpired || val === '') cookieJar.delete(name);
      else cookieJar.set(name, val);
    },
    getElementById(id) {
      return id === 'challenge-guide-modal' ? modalNode : null;
    },
    createElement() {
      const closeBtn = createButtonStub();
      const okBtn = createButtonStub();
      const classes = new Set();
      const styleMap = {};
      const el = {
        id: '',
        className: '',
        style: {
          setProperty(k, v) { styleMap[k] = v; },
          getPropertyValue(k) { return styleMap[k] || ''; }
        },
        classList: {
          add(c) { classes.add(c); },
          contains(c) { return classes.has(c); }
        },
        setAttribute() {},
        addEventListener() {},
        querySelector(sel) {
          if (sel === '.challenge-guide-close') return closeBtn;
          if (sel === '.challenge-guide-ok') return okBtn;
          return createButtonStub();
        },
        remove() { if (modalNode === this) modalNode = null; }
      };
      return el;
    },
    body: {
      appendChild(el) {
        if (el.id === 'challenge-guide-modal') {
          modalNode = el;
          shownCount += 1;
        }
      }
    },
    addEventListener() {},
    removeEventListener() {}
  };

  const ctx = {
    console,
    document: doc,
    sessionStorage,
    localStorage,
    window: {
      screen: opts.screen || { width: 1920, height: 1080 },
      innerWidth: typeof opts.innerWidth === 'number' ? opts.innerWidth : 1920,
      matchMedia: opts.matchMedia || (() => ({ matches: false }))
    },
    normalizeDeviceId: (x) => String(x || '').toLowerCase(),
    currentDeviceId: opts.currentDeviceId || 'ax3000s_ap',
    confirmLeavePracticeSession: () => true,
    practiceScreen: null,
    backToLesson() { backToLessonCalls += 1; },
    selectDevice(target) { selectedDevices.push(target); },
    setInterval() { return 1; },
    clearInterval() {}
  };
  ctx.window.window = ctx.window;
  vm.createContext(ctx);
  vm.runInContext(challengeBlock, ctx);

  return {
    ctx,
    doc,
    sessionStorage,
    localStorage,
    cookieJar,
    selectedDevices,
    getBackToLessonCalls: () => backToLessonCalls,
    getShownCount: () => shownCount,
    getModal: () => modalNode,
    closeModal: () => { if (modalNode) modalNode.remove(); }
  };
}

// Scenario A: Shows once on first authenticated visit
const h = createHarness();
h.ctx.showChallengeGuideOnce('user-123');
assert.equal(h.getShownCount(), 1, 'First login must display challenge modal');
assert.equal(h.sessionStorage.getItem('ftc_challenge_guide_seen'), 'w5_user-123');
h.closeModal();

// Repeating in same page session (e.g. heartbeat or re-check) must not re-show
h.ctx.showChallengeGuideOnce('user-123');
assert.equal(h.getShownCount(), 1, 'Repeating call in same login session must not re-show');

// Scenario A2: Legacy marker without w5_ prefix must NOT suppress Week 5 modal
const hLegacy = createHarness();
hLegacy.localStorage.setItem('ftc_challenge_guide_seen', 'user-123');
hLegacy.ctx.showChallengeGuideOnce('user-123');
assert.equal(hLegacy.getShownCount(), 1, 'Legacy marker from previous challenge must not suppress Week 5 modal');

// Scenario B: clearSimulatorSessionStorage preserves Portal keys while wiping simulator keys
h.sessionStorage.setItem('ktv_client_id', 'ktv_abc');
h.sessionStorage.setItem('ftc_consumed_iam_state', 'state_xyz');
h.sessionStorage.setItem('sid', 'sim_sid_123');
h.sessionStorage.setItem('vg_session', 'vg_123');
h.ctx.clearSimulatorSessionStorage({ sessionStorage: h.sessionStorage });
assert.equal(h.sessionStorage.getItem('sid'), null);
assert.equal(h.sessionStorage.getItem('vg_session'), null);
assert.equal(h.sessionStorage.getItem('ktv_client_id'), 'ktv_abc');
assert.equal(h.sessionStorage.getItem('ftc_consumed_iam_state'), 'state_xyz');
assert.equal(h.sessionStorage.getItem('ftc_challenge_guide_seen'), 'w5_user-123');

// Scenario C: External simulator clears BOTH sessionStorage and localStorage -> still does NOT re-open modal!
h.sessionStorage.clear();
h.localStorage.clear();
h.ctx.showChallengeGuideOnce('user-123');
assert.equal(h.getShownCount(), 1, 'Must remain suppressed after iframe sessionStorage/localStorage clear');

// Scenario D: Simulated page reload (fresh JS heap, same cookie jar) -> still suppressed!
const hReload = createHarness();
hReload.doc.cookie = 'ftc_challenge_guide_seen=w5_user-123; path=/; SameSite=Lax';
hReload.ctx.showChallengeGuideOnce('user-123');
assert.equal(hReload.getShownCount(), 0, 'Session cookie must suppress modal across reloads / submit-induced checks');

// Scenario E: Logout / fresh login clears marker -> next login shows modal once again
hReload.ctx.clearChallengeGuideSeen();
assert.equal(hReload.cookieJar.has('ftc_challenge_guide_seen'), false);
hReload.ctx.showChallengeGuideOnce('user-123');
assert.equal(hReload.getShownCount(), 1, 'After logout/clear, next login shows modal once');

// Scenario F: OK button switches to mikrotik_hexs & closes; Close button closes without switching
const hOk = createHarness();
hOk.ctx.showChallengeGuideOnce('user-ok');
assert.ok(hOk.getModal(), 'Modal must be open before clicking OK');
hOk.getModal().querySelector('.challenge-guide-ok').click();
assert.deepEqual(hOk.selectedDevices, ['mikrotik_hexs'], 'Confirming guide must select mikrotik_hexs');
assert.equal(hOk.getModal(), null, 'Confirming guide must close modal');

const hClose = createHarness();
hClose.ctx.showChallengeGuideOnce('user-close');
assert.ok(hClose.getModal(), 'Modal must be open before clicking close');
hClose.getModal().querySelector('.challenge-guide-close').click();
assert.deepEqual(hClose.selectedDevices, [], 'Dismissing guide via X must not switch device');
assert.equal(hClose.getModal(), null, 'Dismissing guide via X must close modal');

// Scenario G: Touch phone viewport applies is-mobile and --cg-boost
const hMobile = createHarness({
  screen: { width: 390, height: 844 },
  innerWidth: 1280,
  matchMedia: (q) => ({ matches: q === '(pointer: coarse)' })
});
hMobile.ctx.showChallengeGuideOnce('user-mobile');
const mobileModal = hMobile.getModal();
assert.ok(mobileModal, 'Mobile modal must open');
assert.equal(mobileModal.classList.contains('is-mobile'), true, 'Touch phone must apply is-mobile class');
assert.equal(mobileModal.style.getPropertyValue('--cg-boost'), '3.28', 'Touch phone must compute --cg-boost=3.28');

console.log('test_challenge_guide_once passed!');
