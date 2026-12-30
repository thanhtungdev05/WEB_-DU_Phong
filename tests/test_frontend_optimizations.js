'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// 1. Dead images removed and lightweight favicon-32.png exists (<10 KB)
for (const deadFile of [
  'assets/bklogin.png',
  'assets/Sơ đồ LAN_WAN và IP PC.png',
  'assets/server-hero.png',
  'assets/1758759820918-Anhmanhinh20250925luc072336.png',
  'Infographic tiếng Việt sắc nét hơn.png',
  'devices/ax3000hv2/tooltips/bai6.js',
]) {
  assert.equal(
    fs.existsSync(path.join(root, deadFile)),
    false,
    `Dead or empty asset should stay removed: ${deadFile}`
  );
}

const faviconStats = fs.statSync(path.join(root, 'assets/favicon-32.png'));
assert.ok(faviconStats.size > 200 && faviconStats.size < 10_000, 'favicon-32.png should be a compact 32x32 icon (<10 KB).');

const logoStats = fs.statSync(path.join(root, 'assets/logoFPT.png'));
assert.ok(logoStats.size > 1000 && logoStats.size < 40_000, 'logoFPT.png should stay optimized (<40 KB).');

for (const page of [
  'index.html',
  'portal.html',
  'personal-dashboard.html',
  'mesh-lab.html',
  'login/index.html',
  'dashboard-authen/index.html',
]) {
  const html = read(page);
  assert.match(
    html,
    /<link rel="icon" type="image\/png" sizes="32x32" href="\/assets\/favicon-32\.png\?v=[a-f0-9]{16}">/,
    `${page} must use the lightweight 32x32 favicon.`
  );
}

// 2. Portal CSS/HTML/JS optimizations
const portalHtml = read('portal.html');
const portalCss = read('styles.css');
const portalApp = read('app.js');

const personalDashboardHtml = read('personal-dashboard.html');
assert.match(
  portalHtml,
  /<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com\/css2\?family=Inter:wght@300;400;500;600;700&display=swap" media="print" onload="this\.media='all'">/,
  'portal.html must load Google Fonts non-blocking.'
);
assert.match(
  personalDashboardHtml,
  /<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com\/css2\?family=Inter:wght@400;500;600;700;800&display=swap" media="print" onload="this\.media='all'">/,
  'personal-dashboard.html must load Google Fonts non-blocking.'
);
assert.doesNotMatch(portalCss, /@import\s+url\(/, 'styles.css must not use render-blocking @import for Google Fonts.');
const heroImgBlock = portalCss.match(/\.hero-image-wrap\s+img\s*\{[^}]*\}/);
assert.ok(heroImgBlock, '.hero-image-wrap img rule must exist in styles.css.');
assert.doesNotMatch(heroImgBlock[0], /min-width:\s*1100px/, '.hero-image-wrap img must not force min-width: 1100px.');
assert.doesNotMatch(portalHtml, /devices\/ax3000hv2\/tooltips\/bai6\.js/, 'portal.html must not load removed 0-byte tooltip script.');
assert.doesNotMatch(portalHtml, / defer><\/script>/, 'Portal bottom-of-body scripts must keep normal fetch priority instead of defer.');

const indexHtml = read('index.html');
assert.match(indexHtml, /#071632/, 'index.html redirect page must use dark background to avoid blank white flash.');

assert.match(portalApp, /function startLearningCatalogPrefetch\(\)/, 'Portal must prefetch learning catalog in parallel with auth session.');
assert.match(
  portalApp,
  /function fetchCurrentUser\(\)\s*\{\s*(?:\/\/[^\n]*\n\s*)?startLearningCatalogPrefetch\(\);/,
  'fetchCurrentUser() must kick off catalog prefetch before awaiting /auth/session.'
);
const practiceBlockMatch = portalApp.match(/if \(currentMode === 'practice'\) \{([\s\S]*?)\} else \{([\s\S]*?)const trangDangLamSach/);
assert.ok(practiceBlockMatch, 'Practice/guide polling branch must remain structured.');
const practiceCodeOnly = practiceBlockMatch[1].replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
assert.doesNotMatch(practiceCodeOnly, /evaluateLesson\(/, 'Practice mode 400ms poll must skip evaluateLesson().');
assert.match(practiceBlockMatch[2], /evaluateLesson\(device, lesson\)/, 'Guide mode must still run evaluateLesson().');

// 3. Dashboard optimizations
const dashboardHtml = read('dashboard-authen/index.html');
const dashboardApp = read('dashboard-authen/js/app.js');
const systemMonitor = read('dashboard-authen/js/system_monitor.js');
const apiPhp = read('api/index.php');

assert.match(dashboardHtml, /<script src="js\/app\.js\?v=[a-f0-9]{16}"><\/script>/, 'Dashboard app.js must keep normal fetch priority at bottom of body.');
assert.match(dashboardHtml, /<script src="js\/system_monitor\.js\?v=[a-f0-9]{16}"><\/script>/, 'Dashboard system_monitor.js must keep normal fetch priority at bottom of body.');
assert.match(apiPhp, /\$summaryOnly = isset\(\$_GET\['summary'\]\)/, '/roster/regions must support ?summary=1 compact payload.');
assert.match(dashboardApp, /summary:\s*'1'/, 'fetchAndBuildRegionCatalog() must request compact summary=1 payload.');
assert.match(dashboardApp, /REGION_SUMMARY_CACHE_KEY/, 'fetchAndBuildRegionCatalog() must cache summary by dashboard version.');
assert.match(dashboardApp, /reloadDashboardReportDetails\(requestSequence, targetView, \{ skipRender: true \}\)/, 'reloadDashboardReport() must avoid double consecutive renderAll().');
assert.match(dashboardApp, /_regionChartDelegatedBound/, 'Overview region chart must use delegated container listeners instead of per-point listeners.');
assert.match(dashboardApp, /\{ capture: true, passive: true \}/, 'Dashboard scroll listeners must be passive.');
assert.match(systemMonitor, /refreshOriginalHtml/, 'System monitor refresh button must preserve its SVG icon.');

// 4. Personal dashboard & Mesh Lab & CSS image versioning
const personalJs = read('assets/personal-dashboard.js');
const personalCss = read('assets/personal-dashboard.css');
const loginCss = read('login/styles.css');
const meshLabHtml = read('mesh-lab.html');
const meshLabMainJs = read('js/mesh-lab/main.js');
const meshLabCanvasJs = read('js/mesh-lab/canvas.js');
const meshLabPduJs = read('js/mesh-lab/pdu-dispatcher.js');

assert.ok(
  personalJs.indexOf('showLoading(false);') < personalJs.indexOf('renderDashboard(_dashboardData);'),
  'personal-dashboard.js must unhide container BEFORE rendering SVG charts so clientWidth is non-zero.'
);
assert.match(personalCss, /url\('server-hero\.jpg\?v=[a-f0-9]{16}'\)/, 'personal-dashboard.css must version server-hero.jpg.');
assert.match(loginCss, /url\("\.\.\/assets\/bklogin\.jpg\?v=[a-f0-9]{16}"\)/, 'login/styles.css must version bklogin.jpg.');
assert.doesNotMatch(meshLabMainJs, /setInterval\s*\(\s*syncZteBackend/, 'Mesh Lab must use event-driven ZTE sync instead of continuous background polling.');
assert.match(meshLabPduJs, /if \([^)]*document\.hidden\)\s*return;/, 'Mesh Lab real timers must pause when tab is hidden.');
assert.match(meshLabCanvasJs, /let dragWireRaf = 0;/, 'Mesh Lab mouse drag must update style directly + rAF wires instead of rebuilding all DOM nodes.');
assert.match(meshLabCanvasJs, /let _touchWireRaf = 0;/, 'Mesh Lab touch drag must update style directly + rAF wires.');
assert.match(meshLabHtml, /mesh-lab\/main\.js/, 'mesh-lab.html must load modular mesh-lab scripts.');

console.log('Frontend optimization tests passed.');
