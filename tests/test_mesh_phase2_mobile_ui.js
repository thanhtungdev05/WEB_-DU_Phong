'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');

const meshLabHtml = fs.readFileSync(path.join(ROOT, 'mesh-lab.html'), 'utf8');
const canvasJs = fs.readFileSync(path.join(ROOT, 'js', 'mesh-lab', 'canvas.js'), 'utf8');
const firmwareSyncJs = fs.readFileSync(path.join(ROOT, 'js', 'mesh-lab', 'firmware-sync.js'), 'utf8');
const mainJs = fs.readFileSync(path.join(ROOT, 'js', 'mesh-lab', 'main.js'), 'utf8');

// 1. Safe-area top/bottom/left/right support in Mesh Lab mobile styles
assert.ok(meshLabHtml.includes('viewport-fit=cover'), 'viewport-fit=cover missing in mesh-lab.html');
const mobileMediaIdx = meshLabHtml.indexOf('@media (max-width: 900px), (max-height: 500px)');
assert.ok(mobileMediaIdx > 0, 'Expected mobile @media block');
const mobileCss = meshLabHtml.slice(mobileMediaIdx);

assert.ok(
  mobileCss.includes('env(safe-area-inset-top'),
  'Mobile @media CSS must account for env(safe-area-inset-top) on notched devices'
);
assert.ok(
  mobileCss.includes('env(safe-area-inset-bottom'),
  'Mobile @media CSS must account for env(safe-area-inset-bottom) on home-indicator phones'
);

// 2. Touch targets & anti-overlap/iOS-zoom rules
assert.ok(
  meshLabHtml.includes('min-height: 30px;') && meshLabHtml.includes('top: -36px;'),
  'Touch quick bar .nq-btn targets should be enlarged (>= 30px height, positioned at top: -36px)'
);
assert.ok(
  mobileCss.includes('.cfg-input') && mobileCss.includes('font-size: 16px !important'),
  'Mobile inputs (.cfg-input, .cisco-term-input) must use 16px to prevent iOS Safari auto-zoom'
);
assert.ok(
  mobileCss.includes('backdrop-filter: none !important'),
  'Mobile @media must disable stacked backdrop-filter blurs to prevent GPU scroll/drag lag'
);
assert.ok(
  mobileCss.includes('.osi-grid') && mobileCss.includes('grid-template-columns: 1fr;'),
  'OSI Inspector 2-column grid must stack to 1fr on mobile viewports'
);
assert.ok(
  mobileCss.includes('.mesh-config-spec-card') && mobileCss.includes('.mesh-config-spec-pill'),
  'Mobile @media must anchor .mesh-config-spec-card and .mesh-config-spec-pill safely'
);
assert.ok(
  mobileCss.includes('.hud-devices-status') && mobileCss.includes('flex-wrap: wrap'),
  'Scenario HUD must wrap cleanly on narrow phone screens'
);

// 3. Canvas touch clamp >= 42 top margin & viewport/orientation refresh hook
assert.ok(
  canvasJs.includes('Math.max(42, Math.min(Math.max(42, maxH - 76)'),
  'onNodeTouchMove top clamp should be >= 42px so .node-quick-bar at top -36px is never clipped'
);
assert.ok(
  canvasJs.includes('function handleViewportLayoutRefresh') && canvasJs.includes("'orientationchange'"),
  'canvas.js must handle both resize and orientationchange layout refreshes'
);

// 4. Spec card and floating device window drag handlers skip mobile fullscreen and register touchmove dynamically
assert.ok(
  mainJs.includes('function startPointerOrTouchDrag') && mainJs.includes('window.innerWidth <= 900'),
  'main.js initMeshSpecDraggable must support touch drag on tablet/desktop without locking mobile scroll'
);
assert.ok(
  firmwareSyncJs.includes('function startPointerOrTouchDrag') && firmwareSyncJs.includes("window.addEventListener('touchmove'"),
  'firmware-sync.js makeDraggable must dynamically bind touchmove/touchend during drags'
);

// 5. Execute renderMeshConfigSpecCard() via Node VM across all 7 Mesh lab_id scenarios + standalone
{
  const makeEl = (id = '') => ({
    id,
    innerHTML: '',
    textContent: '',
    value: '',
    dataset: {},
    style: { setProperty() {}, removeProperty() {} },
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    addEventListener() {},
    removeEventListener() {},
    setAttribute() {},
    getAttribute: () => '',
    querySelector: () => null,
    querySelectorAll: () => [],
    closest: () => null,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 320, bottom: 200, width: 320, height: 200 })
  });

  const runSpecScenario = (search, expectedTitlePart) => {
    const els = {
      'mesh-config-spec-card': makeEl('mesh-config-spec-card'),
      'mesh-spec-body': makeEl('mesh-spec-body'),
      'mesh-spec-lesson-title': makeEl('mesh-spec-lesson-title'),
      'mesh-config-spec-pill': makeEl('mesh-config-spec-pill'),
      'mesh-config-spec-header': makeEl('mesh-config-spec-header')
    };
    const localStore = new Map();
    const sessStore = new Map();
    const sandbox = {
      console,
      URLSearchParams,
      Math,
      JSON,
      Date,
      setTimeout: () => 0,
      clearTimeout: () => {},
      setInterval: () => 0,
      clearInterval: () => {},
      localStorage: {
        getItem: (k) => (localStore.has(k) ? localStore.get(k) : null),
        setItem: (k, v) => localStore.set(k, String(v)),
        removeItem: (k) => localStore.delete(k)
      },
      sessionStorage: {
        getItem: (k) => (sessStore.has(k) ? sessStore.get(k) : null),
        setItem: (k, v) => sessStore.set(k, String(v)),
        removeItem: (k) => sessStore.delete(k)
      },
      fetch: async () => ({
        status: 200,
        ok: true,
        json: async () => ({
          user: { id: 1, role: 'SUPER_ADMIN', permissions: { manageDatabase: true } },
          ktv_id: 'ktv_vm_test'
        })
      }),
      confirm: () => false,
      studioState: { nodes: [], wires: [], pduMode: false },
      getCurrentScenarioKey: () => '',
      loadPresetTopology: () => {},
      openMissionsModal: () => {},
      initTheme: () => {},
      toggleTheme: () => {},
      closeDeviceModal: () => {},
      closeModal: () => {}
    };
    sandbox.document = {
      documentElement: makeEl('html'),
      body: makeEl('body'),
      cookie: '',
      getElementById: (id) => {
        if (!els[id]) els[id] = makeEl(id);
        return els[id];
      },
      querySelector: () => makeEl('qs'),
      querySelectorAll: () => [],
      addEventListener: () => {}
    };
    sandbox.window = {
      location: { search, pathname: '/mesh-lab.html', replace() {} },
      innerWidth: 390,
      innerHeight: 844,
      visualViewport: null,
      addEventListener: () => {},
      document: sandbox.document,
      localStorage: sandbox.localStorage,
      sessionStorage: sandbox.sessionStorage
    };
    sandbox.globalThis = sandbox;
    Object.assign(sandbox, {
      document: sandbox.document,
      window: sandbox.window
    });

    vm.runInNewContext(mainJs, sandbox, { filename: 'js/mesh-lab/main.js' });
    assert.strictEqual(
      typeof sandbox.window.renderMeshConfigSpecCard,
      'function',
      'main.js must export window.renderMeshConfigSpecCard'
    );
    sandbox.window.renderMeshConfigSpecCard();

    assert.ok(
      els['mesh-spec-body'].innerHTML.includes('Thiết Bị 1:'),
      `Spec body missing expected section for search=${search}`
    );
    assert.ok(
      els['mesh-spec-lesson-title'].textContent.includes(expectedTitlePart),
      `Expected title containing "${expectedTitlePart}" for search="${search}", got "${els['mesh-spec-lesson-title'].textContent}"`
    );
  };

  const specCases = [
    ['?embed=1&device=ax3000c&lab=LAB_AX3000CV2_07', 'AX3000CV2'],
    ['?embed=1&device=ax3000hv2&lab=LAB_AX3000HV2_07', 'AX3000HV2 ↔ AX3000CV2'],
    ['?embed=1&device=ax3000hv2&lab=LAB_AX3000HV2_08', 'AX3000HV2 ↔ AP AX3000S'],
    ['?embed=1&device=ax3000s&lab=LAB_AX3000S_07', 'AX3000S ↔ AP AX3000S'],
    ['?embed=1&device=ax3000gzv3&lab=LAB_AX3000GZV3_07', 'AX3000GZV3'],
    ['?embed=1&device=be12000&lab=LAB_BE12000_07', 'BE12000Z'],
    ['?embed=1&device=ont_be6500c&lab=LAB_ONT_BE6500C_07', 'BE6500C'],
    ['', 'Thông Số Cấu Hình Mesh']
  ];
  for (const [query, expectedTitle] of specCases) {
    runSpecScenario(query, expectedTitle);
  }
}

// 6. Verify clearMeshClientState() in app.js clears ktv_client_id AND all ftc_mesh_grant:* keys from sessionStorage
{
  const appJs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  const clearMatch = appJs.match(/function clearMeshClientState\([\s\S]*?\n  \}/);
  assert.ok(clearMatch, 'app.js must define clearMeshClientState()');
  const sessMap = new Map([
    ['ktv_client_id', 'ktv_user_a'],
    ['ftc_mesh_grant:LAB_AX3000CV2_07', 'token_1'],
    ['ftc_mesh_grant:LAB_AX3000HV2_08', 'token_2'],
    ['unrelated_key', 'keep_me']
  ]);
  const localMap = new Map([['ktv_client_id', 'ktv_user_a'], ['other_local', 'keep']]);
  const cleanupSandbox = {
    _meshGrantsByLab: { LAB_AX3000CV2_07: 'token_1' },
    _meshGrantsLoaded: true,
    _meshGrantsPromise: Promise.resolve({}),
    window: { _serverManagedKtvId: true, _ktvClientId: 'ktv_user_a' },
    sessionStorage: {
      get length() { return sessMap.size; },
      key: (i) => Array.from(sessMap.keys())[i] ?? null,
      removeItem: (k) => sessMap.delete(k)
    },
    localStorage: {
      removeItem: (k) => localMap.delete(k)
    }
  };
  vm.runInNewContext(clearMatch[0] + '; clearMeshClientState();', cleanupSandbox);
  assert.strictEqual(sessMap.has('ktv_client_id'), false, 'ktv_client_id must be removed from sessionStorage');
  assert.strictEqual(sessMap.has('ftc_mesh_grant:LAB_AX3000CV2_07'), false, 'ftc_mesh_grant keys must be removed');
  assert.strictEqual(sessMap.has('ftc_mesh_grant:LAB_AX3000HV2_08'), false, 'all ftc_mesh_grant keys must be removed');
  assert.strictEqual(sessMap.get('unrelated_key'), 'keep_me', 'unrelated sessionStorage keys must stay intact');
  assert.strictEqual(localMap.has('ktv_client_id'), false, 'ktv_client_id must be removed from localStorage');
}

// 7. Verify desktop mouse single-click preserves DOM element for native dblclick (only drags >= 5px)
//    and Practice Bubble rewrites diagram ?v=1 URLs via LESSON_DIAGRAM_HASHES
{
  const startIdx = canvasJs.indexOf('    let activeDragNode = null;');
  const endIdx = canvasJs.indexOf('    // Hỗ trợ cảm ứng ngón tay');
  assert.ok(startIdx > 0 && endIdx > startIdx, 'canvas.js mouse drag block must exist');
  const dragSlice = canvasJs.slice(startIdx, endIdx);

  let renderCalls = 0;
  let hudCalls = 0;
  const winListeners = {};
  const nodeDom1 = {
    id: 'node-1',
    style: {},
    classList: {
      set: new Set(['canvas-node']),
      toggle(cls, on) {
        if (on) this.set.add(cls);
        else this.set.delete(cls);
      }
    }
  };
  const nodeDom2 = {
    id: 'node-2',
    style: {},
    classList: {
      set: new Set(['canvas-node', 'selected']),
      toggle(cls, on) {
        if (on) this.set.add(cls);
        else this.set.delete(cls);
      }
    }
  };
  const canvasSandbox = {
    studioState: {
      nodes: [
        { id: 'node-1', x: 200, y: 150 },
        { id: 'node-2', x: 400, y: 150 }
      ],
      selectedNodeId: 'node-2',
      selectedLinkId: 'link-1'
    },
    window: {
      __canvasZoom: 1.0,
      innerWidth: 1280,
      innerHeight: 800,
      addEventListener(ev, fn) { winListeners[ev] = fn; },
      removeEventListener(ev, fn) { if (winListeners[ev] === fn) delete winListeners[ev]; }
    },
    document: {
      getElementById(id) {
        if (id === 'canvas-nodes') {
          return { querySelectorAll: () => [nodeDom1, nodeDom2] };
        }
        if (id === 'net-canvas') return { clientWidth: 1200, clientHeight: 700 };
        if (id === 'node-1') return nodeDom1;
        return null;
      }
    },
    Math,
    requestAnimationFrame: (fn) => 1,
    cancelAnimationFrame: () => {},
    closeCiscoPortPopup: () => {},
    renderSvgWires: () => {},
    updateFloatingHud: () => { hudCalls += 1; },
    renderCanvas: () => { renderCalls += 1; }
  };

  vm.runInNewContext(dragSlice, canvasSandbox);

  // Click #1 with 2px micro-jitter (below 5px threshold) must NOT call renderCanvas()
  canvasSandbox.startNodeDrag('node-1', { button: 0, clientX: 250, clientY: 200 }, nodeDom1);
  canvasSandbox.onNodeMouseMove({ clientX: 252, clientY: 201 });
  canvasSandbox.onNodeMouseUp();
  assert.strictEqual(renderCalls, 0, 'Plain click (< 5px movement) must NOT rebuild canvas DOM via renderCanvas()');
  assert.strictEqual(canvasSandbox.studioState.selectedNodeId, 'node-1');
  assert.strictEqual(nodeDom1.classList.set.has('selected'), true, 'Clicked node must gain .selected class in-place');
  assert.strictEqual(nodeDom2.classList.set.has('selected'), false, 'Previous node must lose .selected class in-place');
  assert.strictEqual(canvasSandbox.studioState.nodes[0].x, 200, 'Node X must stay unchanged below 5px drag threshold');

  // Drag >= 5px moves node and commits via renderCanvas() on mouseup
  canvasSandbox.startNodeDrag('node-1', { button: 0, clientX: 250, clientY: 200 }, nodeDom1);
  canvasSandbox.onNodeMouseMove({ clientX: 300, clientY: 225 });
  canvasSandbox.onNodeMouseUp();
  assert.strictEqual(renderCalls, 1, 'Real drag (>= 5px) must commit with renderCanvas() on mouseup');
  assert.strictEqual(canvasSandbox.studioState.nodes[0].x, 250, 'Node X must move +50px');
  assert.strictEqual(canvasSandbox.studioState.nodes[0].y, 175, 'Node Y must move +25px');

  const appJs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  assert.ok(appJs.includes('function formatLessonInstructionHtml('), 'app.js must share diagram hash helper');
  assert.ok(appJs.includes('appendLessonInstructions(practiceBubbleContent'), 'Practice bubble must also rewrite ?v=1 diagram hashes');
  assert.ok(
    mainJs.includes("!hasPendingSync &&") && mainJs.includes("!window.__grading4StepDirty"),
    'syncMeshGradingStateForSubmit must reuse fresh grading_4step without redundant network round-trips'
  );
}

console.log('Phase 2 mobile UI & touch contract tests passed!');
