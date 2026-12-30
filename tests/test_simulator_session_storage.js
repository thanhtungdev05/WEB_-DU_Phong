'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const appJs = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const stylesCss = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
const loginJs = fs.readFileSync(path.join(root, 'login/app.js'), 'utf8');
const pdJs = fs.readFileSync(path.join(root, 'assets/personal-dashboard.js'), 'utf8');

// 1. Static assertions confirming challenge guide popup removal
const removedAppMarkers = [
  'showChallengeGuideOnce',
  'clearChallengeGuideSeen',
  'CHALLENGE_GUIDE_KEY',
  'CHALLENGE_GUIDE_VERSION',
  'challenge-guide-modal',
  'ftc_challenge_guide_seen',
  'challenge-week5-banner.jpg',
];
for (const marker of removedAppMarkers) {
  assert.ok(
    !appJs.includes(marker),
    `app.js must not contain removed challenge guide marker: ${marker}`
  );
}

for (const cssMarker of [
  '.challenge-guide-',
  '.cg-highlights',
  '.cg-steps-grid',
  '.cg-rules-grid',
]) {
  assert.ok(
    !stylesCss.includes(cssMarker),
    `styles.css must not contain removed challenge popup selector: ${cssMarker}`
  );
}

for (const [label, src] of [
  ['login/app.js', loginJs],
  ['assets/personal-dashboard.js', pdJs],
]) {
  assert.ok(
    !src.includes('ftc_challenge_guide_seen'),
    `${label} must not reference ftc_challenge_guide_seen`
  );
  assert.ok(
    !src.includes('clearChallengeGuideSeen'),
    `${label} must not reference clearChallengeGuideSeen`
  );
}

assert.equal(
  fs.existsSync(path.join(root, 'assets/challenge-week5-banner.jpg')),
  false,
  'assets/challenge-week5-banner.jpg must be deleted'
);

assert.equal(
  fs.existsSync(path.join(root, 'tests/test_challenge_guide_once.js')),
  false,
  'tests/test_challenge_guide_once.js must be deleted'
);

assert.ok(
  !appJs.includes('sessionStorage.clear()'),
  'app.js must never call raw sessionStorage.clear() on same-origin iframe window'
);

// 2. VM behavioral check for clearSimulatorSessionStorage
const fnStart = appJs.indexOf('function clearSimulatorSessionStorage(iframeWin)');
assert.notEqual(fnStart, -1, 'clearSimulatorSessionStorage must exist in app.js');
const fnEnd = appJs.indexOf('function requestCurrentUserSession()', fnStart);
assert.notEqual(fnEnd, -1, 'requestCurrentUserSession boundary must exist after clearSimulatorSessionStorage');
const fnBlock = appJs.slice(fnStart, fnEnd);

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

const ctx = {};
vm.createContext(ctx);
vm.runInContext(fnBlock, ctx);

const st = createStorage();
st.setItem('ktv_client_id', 'ktv_abc');
st.setItem('ftc_consumed_iam_state', 'state_xyz');
st.setItem('sid', 'sim_sid_123');
st.setItem('vg_session', 'vg_123');

ctx.clearSimulatorSessionStorage({ sessionStorage: st });

assert.equal(st.getItem('sid'), null, 'simulator key sid must be removed');
assert.equal(st.getItem('vg_session'), null, 'simulator key vg_session must be removed');
assert.equal(st.getItem('ktv_client_id'), 'ktv_abc', 'portal key ktv_client_id must be preserved');
assert.equal(st.getItem('ftc_consumed_iam_state'), 'state_xyz', 'portal key ftc_consumed_iam_state must be preserved');

console.log('test_simulator_session_storage passed!');
