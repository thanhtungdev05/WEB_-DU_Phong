'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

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

console.log('Phase 2 mobile UI & touch contract tests passed!');
