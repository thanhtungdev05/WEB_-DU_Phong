'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const appJs = fs.readFileSync(path.join(root, 'app.js'), 'utf8');

assert.ok(
  !appJs.includes('sessionStorage.clear()'),
  'app.js must never call raw sessionStorage.clear() on same-origin iframe window'
);

// VM behavioral check for clearSimulatorSessionStorage
const fnStart = appJs.indexOf('function clearSimulatorSessionStorage(iframeWin)');
assert.notEqual(fnStart, -1, 'clearSimulatorSessionStorage must exist in app.js');
const fnEnd = appJs.indexOf('function showChallengeGuideOnce(', fnStart);
assert.notEqual(fnEnd, -1, 'showChallengeGuideOnce boundary must exist after clearSimulatorSessionStorage');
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

const ctx = {
  CHALLENGE_GUIDE_KEY: 'ftc_challenge_guide_seen'
};
vm.createContext(ctx);
vm.runInContext(fnBlock, ctx);

const st = createStorage();
st.setItem('ktv_client_id', 'ktv_abc');
st.setItem('ftc_challenge_guide_seen', 'w5_user_123');
st.setItem('ftc_consumed_iam_state', 'state_xyz');
st.setItem('sid', 'sim_sid_123');
st.setItem('vg_session', 'vg_123');

ctx.clearSimulatorSessionStorage({ sessionStorage: st });

assert.equal(st.getItem('sid'), null, 'simulator key sid must be removed');
assert.equal(st.getItem('vg_session'), null, 'simulator key vg_session must be removed');
assert.equal(st.getItem('ktv_client_id'), 'ktv_abc', 'portal key ktv_client_id must be preserved');
assert.equal(st.getItem('ftc_challenge_guide_seen'), 'w5_user_123', 'portal key ftc_challenge_guide_seen must be preserved');
assert.equal(st.getItem('ftc_consumed_iam_state'), 'state_xyz', 'portal key ftc_consumed_iam_state must be preserved');

console.log('test_simulator_session_storage passed!');
