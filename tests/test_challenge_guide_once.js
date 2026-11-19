'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const appJs = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const loginJs = fs.readFileSync(path.join(root, 'login/app.js'), 'utf8');
const pdJs = fs.readFileSync(path.join(root, 'assets/personal-dashboard.js'), 'utf8');

// 1. Static contract checks
const applyCurrentUserSrc = appJs.slice(
  appJs.indexOf('function applyCurrentUser('),
  appJs.indexOf('const CHALLENGE_GUIDE_KEY')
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

// 2. VM behavioral checks for showChallengeGuideOnce, clearChallengeGuideSeen, and clearSimulatorSessionStorage
const challengeBlock = appJs.slice(
  appJs.indexOf("const CHALLENGE_GUIDE_KEY = 'ftc_challenge_guide_seen';"),
  appJs.indexOf('function requestCurrentUserSession()')
);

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

function createHarness() {
  const sessionStorage = createStorage();
  const localStorage = createStorage();
  const cookieJar = new Map();
  let modalNode = null;
  let shownCount = 0;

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
      const btnStub = { addEventListener() {}, focus() {} };
      return {
        id: '',
        className: '',
        style: { setProperty() {} },
        classList: { add() {} },
        setAttribute() {},
        addEventListener() {},
        querySelector() { return btnStub; },
        remove() { if (modalNode === this) modalNode = null; }
      };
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
      screen: { width: 1920, height: 1080 },
      innerWidth: 1920,
      matchMedia: () => ({ matches: false })
    },
    normalizeDeviceId: (x) => String(x || '').toLowerCase(),
    currentDeviceId: 'ax3000s_ap',
    confirmLeavePracticeSession: () => true,
    practiceScreen: null,
    backToLesson() {},
    selectDevice() {}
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
    getShownCount: () => shownCount,
    closeModal: () => { if (modalNode) modalNode.remove(); }
  };
}

// Scenario A: Shows once on first authenticated visit
const h = createHarness();
h.ctx.showChallengeGuideOnce('user-123');
assert.equal(h.getShownCount(), 1, 'First login must display challenge modal');
h.closeModal();

// Repeating in same page session (e.g. heartbeat or re-check) must not re-show
h.ctx.showChallengeGuideOnce('user-123');
assert.equal(h.getShownCount(), 1, 'Repeating call in same login session must not re-show');

// Scenario B: clearSimulatorSessionStorage preserves Portal keys while wiping simulator keys
h.sessionStorage.setItem('ktv_client_id', 'ktv_abc');
h.sessionStorage.setItem('sid', 'sim_sid_123');
h.sessionStorage.setItem('vg_session', 'vg_123');
h.ctx.clearSimulatorSessionStorage({ sessionStorage: h.sessionStorage });
assert.equal(h.sessionStorage.getItem('sid'), null);
assert.equal(h.sessionStorage.getItem('vg_session'), null);
assert.equal(h.sessionStorage.getItem('ktv_client_id'), 'ktv_abc');
assert.equal(h.sessionStorage.getItem('ftc_challenge_guide_seen'), 'user-123');

// Scenario C: External simulator clears BOTH sessionStorage and localStorage -> still does NOT re-open modal!
h.sessionStorage.clear();
h.localStorage.clear();
h.ctx.showChallengeGuideOnce('user-123');
assert.equal(h.getShownCount(), 1, 'Must remain suppressed after iframe sessionStorage/localStorage clear');

// Scenario D: Simulated page reload (fresh JS heap, same cookie jar) -> still suppressed!
const hReload = createHarness();
hReload.doc.cookie = 'ftc_challenge_guide_seen=user-123; path=/; SameSite=Lax';
hReload.ctx.showChallengeGuideOnce('user-123');
assert.equal(hReload.getShownCount(), 0, 'Session cookie must suppress modal across reloads / submit-induced checks');

// Scenario E: Logout / fresh login clears marker -> next login shows modal once again
hReload.ctx.clearChallengeGuideSeen();
assert.equal(hReload.cookieJar.has('ftc_challenge_guide_seen'), false);
hReload.ctx.showChallengeGuideOnce('user-123');
assert.equal(hReload.getShownCount(), 1, 'After logout/clear, next login shows modal once');

console.log('test_challenge_guide_once passed!');
