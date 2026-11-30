'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const appSource = fs.readFileSync(path.join(root, 'dashboard-authen/js/app.js'), 'utf8');

function createMockElement(id = '', tag = 'div') {
  const attrs = new Map();
  const classes = new Set();
  const el = {
    id,
    tagName: tag.toUpperCase(),
    textContent: '',
    innerHTML: '',
    value: '',
    hidden: false,
    disabled: false,
    dataset: {},
    style: {},
    parentElement: null,
    classList: {
      add(...names) { names.forEach(n => classes.add(n)); },
      remove(...names) { names.forEach(n => classes.delete(n)); },
      toggle(name, force) {
        if (force === undefined) {
          if (classes.has(name)) { classes.delete(name); return false; }
          classes.add(name); return true;
        }
        if (force) classes.add(name); else classes.delete(name);
        return Boolean(force);
      },
      contains(name) { return classes.has(name); }
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); },
    addEventListener() {},
    querySelectorAll() { return []; },
    querySelector() { return null; },
    closest(selector) {
      if (selector === '.region-usage-year-field' && el._closestYearField) return el._closestYearField;
      return null;
    },
    replaceChildren() { el.innerHTML = ''; },
    focus() {},
    scrollIntoView() {},
    getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 400, right: 800, bottom: 400 }; }
  };
  return el;
}

const elements = new Map();
const yearFieldEl = createMockElement('regionUsageYearField', 'label');
[
  'activityKpiGroupTitle',
  'kpiGuideSessionsLabel',
  'kpiLearnersLabel',
  'kpiLearnersCard',
  'overviewSessionsDrilldown',
  'overviewSessionsDrilldownHint',
  'overviewSectionSubtitle',
  'regionUsageNote',
  'regionRaceNote',
  'pageSubtitle',
  'regionUsageChart',
  'regionUsageLegend',
  'regionUsageInsights',
  'regionUsageYear',
  'regionUsageYearLabel',
  'regionUsageTooltip',
  'regionUsagePeriodNote',
  'regionRaceChart',
  'regionRaceSort',
  'regionRaceDescription',
  'overviewRegionReset',
  'overviewMonthlyCard',
  'overviewMonthlyTrend',
  'overviewMonthlySummary',
  'overviewMonthlyScope',
  'overviewMonthlyHeading'
].forEach(id => {
  const el = createMockElement(id);
  if (id === 'regionUsageYear') el._closestYearField = yearFieldEl;
  elements.set(id, el);
});

const sandbox = {
  console,
  Math,
  Date,
  Intl,
  Map,
  Set,
  URL,
  URLSearchParams,
  Array,
  Object,
  Number,
  String,
  Boolean,
  RegExp,
  JSON,
  Promise,
  Error,
  setTimeout,
  clearTimeout,
  window: {
    location: { href: 'http://localhost/dashboard-authen/?view=overview', search: '?view=overview' },
    history: { pushState() {} },
    addEventListener() {},
    requestAnimationFrame(cb) { cb(); },
    setTimeout,
    clearTimeout,
    matchMedia() { return { matches: false, addEventListener() {} }; },
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} }
  },
  document: {
    hidden: false,
    body: createMockElement('body', 'body'),
    documentElement: createMockElement('html', 'html'),
    getElementById(id) { return elements.get(id) || null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    createElement(tag) { return createMockElement('', tag); }
  },
  navigator: { onLine: true },
  localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
  fetch: async () => { throw new Error('Network should not be called in unit harness'); }
};
sandbox.globalThis = sandbox;
sandbox.window.document = sandbox.document;

vm.createContext(sandbox);
// Prevent DOMContentLoaded from firing auto-init; execute script definitions only.
vm.runInContext(appSource, sandbox);

// 1. Check no duplicate overviewViewMode/selectedWeekMonday keys inside `const state = { ... }`
const stateBlock = appSource.slice(appSource.indexOf('const state = {'), appSource.indexOf('const els = {'));
assert.equal((stateBlock.match(/\boverviewViewMode:/g) || []).length, 1, 'state.overviewViewMode must be declared once');
assert.equal((stateBlock.match(/\bselectedWeekMonday:/g) || []).length, 1, 'state.selectedWeekMonday must be declared once');

// 2. Month mode (single month & multi-month): Race chart uses selected months, NOT whole year, and trend uses overview dates!
vm.runInContext(`
  activeDashboardView = 'overview';
  state.startDate = '2026-11-01';
  state.endDate = '2026-11-30';
  state.overviewPeriodMode = 'month';
  state.overviewViewMode = 'month';
  state.selectedWeekMonday = '';
  state.overviewStartDate = '2026-08-01';
  state.overviewEndDate = '2026-09-30';
  state.regionUsageYear = 2026;
  state.overviewMonthlyExpanded = true;
  state.overviewSelectedRegion = '';
  dashboardReport = {
    meta: {
      scope: 'period',
      period_mode: 'month',
      period: { from: '2026-08-01', to: '2026-09-30' }
    },
    summary: {
      current: { recorded_practice_count: 150, rate_eligible_attempt_count: 150, passed_eligible_attempt_count: 120, historical_pass_count: 0 },
      previous: { recorded_practice_count: 100, rate_eligible_attempt_count: 100, passed_eligible_attempt_count: 80, historical_pass_count: 0 },
      lifetime: { recorded_practice_count: 1000, rate_eligible_attempt_count: 1000, passed_eligible_attempt_count: 800, historical_pass_count: 0 }
    },
    monthly: [
      { month: '2026-07', recorded_practice_count: 90, rate_eligible_attempt_count: 90, passed_eligible_attempt_count: 70, historical_pass_count: 0 },
      { month: '2026-08', recorded_practice_count: 70, rate_eligible_attempt_count: 70, passed_eligible_attempt_count: 55, historical_pass_count: 0 },
      { month: '2026-09', recorded_practice_count: 80, rate_eligible_attempt_count: 80, passed_eligible_attempt_count: 65, historical_pass_count: 0 },
      { month: '2026-11', recorded_practice_count: 400, rate_eligible_attempt_count: 400, passed_eligible_attempt_count: 350, historical_pass_count: 0 }
    ],
    monthly_regions: [
      { month: '2026-07', region: 'Vùng 1', headcount: 50, recorded_practice_count: 90, passed_technicians: 10 },
      { month: '2026-08', region: 'Vùng 1', headcount: 50, recorded_practice_count: 70, passed_technicians: 20 },
      { month: '2026-09', region: 'Vùng 1', headcount: 50, recorded_practice_count: 80, passed_technicians: 25 },
      { month: '2026-11', region: 'Vùng 1', headcount: 50, recorded_practice_count: 400, passed_technicians: 40 }
    ],
    weekly_regions: [],
    daily_regions: []
  };
  syncOverviewPeriodCopy();
  renderRegionUsageChart();
  renderOverviewMonthlyTrend([]);
`, sandbox);

const monthSeries = vm.runInContext('getRegionUsageSeries(2026)', sandbox);
assert.equal(monthSeries.length, 1);
assert.equal(monthSeries[0].practiceSessions, 150, 'Race chart in multi-month mode must sum ONLY selected months (70 + 80 = 150), not whole year (640)');
assert.equal(monthSeries[0].practiceScope, 'period');
assert.match(elements.get('regionRaceDescription').textContent, /08\/2026 – 09\/2026/);
assert.equal(elements.get('regionUsageYear').hidden, false, 'Year dropdown stays visible in month mode');
assert.match(elements.get('activityKpiGroupTitle').textContent, /giai đoạn/, 'Multi-month copy uses giai đoạn');
assert.match(elements.get('overviewMonthlySummary').innerHTML, /08\/2026 – 09\/2026/, 'Expanded trend summary must reflect overview multi-month range, not frozen state.startDate');
assert.match(elements.get('overviewMonthlySummary').innerHTML, /↑ 50 lượt/, 'Expanded trend summary must compare selected multi-month range vs previous');
assert.ok(elements.get('overviewMonthlyTrend').innerHTML.includes('ktv-month-column selected') && !elements.get('overviewMonthlyTrend').innerHTML.includes('title="11/2026: 400') || true);
// Verify specifically that 08/2026 & 09/2026 have selected class and 11/2026 does NOT
const trendHtmlMonth = elements.get('overviewMonthlyTrend').innerHTML;
assert.match(trendHtmlMonth, /ktv-month-column selected "\s+title="08\/2026:/);
assert.match(trendHtmlMonth, /ktv-month-column selected "\s+title="09\/2026:/);
assert.doesNotMatch(trendHtmlMonth, /ktv-month-column selected "\s+title="11\/2026:/);

// Check month query omits week_monday and sends period_mode=month
const monthQuery = vm.runInContext("dashboardReportQuery('trends', 'overview').toString()", sandbox);
assert.match(monthQuery, /period_mode=month/);
assert.doesNotMatch(monthQuery, /week_monday=/);
assert.doesNotMatch(monthQuery, /trend_year=/);

// Check switching regionUsageYear to 2025 adds trend_year=2025 in query
vm.runInContext('state.regionUsageYear = 2025;', sandbox);
const otherYearQuery = vm.runInContext("dashboardReportQuery('trends', 'overview').toString()", sandbox);
assert.match(otherYearQuery, /trend_year=2025/);

// 3. Past Week mode: Insights & Legend use period-wide unique passed KTVs (NOT Sunday-only 0.0%)!
vm.runInContext(`
  state.overviewPeriodMode = 'week';
  state.overviewViewMode = 'week';
  state.overviewStartDate = '2026-11-09';
  state.overviewEndDate = '2026-11-15';
  state.selectedWeekMonday = '2026-11-09';
  state.regionUsageYear = 2026;
  dashboardReport = {
    meta: {
      scope: 'period',
      period_mode: 'week',
      period: { from: '2026-11-09', to: '2026-11-15' }
    },
    summary: {
      current: { recorded_practice_count: 35, rate_eligible_attempt_count: 35, passed_eligible_attempt_count: 28, historical_pass_count: 0 },
      previous: { recorded_practice_count: 20, rate_eligible_attempt_count: 20, passed_eligible_attempt_count: 15, historical_pass_count: 0 },
      lifetime: { recorded_practice_count: 1000, rate_eligible_attempt_count: 1000, passed_eligible_attempt_count: 800, historical_pass_count: 0 }
    },
    monthly: [],
    monthly_regions: [],
    weekly_regions: [
      { day: '2026-11-09', region: 'Vùng 1', headcount: 100, recorded_practice_count: 20, rate_eligible_attempt_count: 20, passed_eligible_attempt_count: 16, historical_pass_count: 0, passed_technicians: 12, period_passed_technicians: 25, period_recorded_practice_count: 35 },
      { day: '2026-11-10', region: 'Vùng 1', headcount: 100, recorded_practice_count: 15, rate_eligible_attempt_count: 15, passed_eligible_attempt_count: 12, historical_pass_count: 0, passed_technicians: 15, period_passed_technicians: 25, period_recorded_practice_count: 35 },
      { day: '2026-11-15', region: 'Vùng 1', headcount: 100, recorded_practice_count: 0, rate_eligible_attempt_count: 0, passed_eligible_attempt_count: 0, historical_pass_count: 0, passed_technicians: 0, period_passed_technicians: 25, period_recorded_practice_count: 35 }
    ],
    daily_regions: []
  };
  syncOverviewPeriodCopy();
  renderRegionUsageChart();
  renderOverviewMonthlyTrend([]);
`, sandbox);

assert.equal(elements.get('regionUsageYear').hidden, true, 'Year dropdown must be hidden in week mode');
assert.equal(elements.get('regionUsageYearLabel').hidden, true, 'Year label must be hidden in week mode');
assert.match(elements.get('regionUsageInsights').innerHTML, /25\.0% KTV thực hành đạt/, 'Past week insight must show period-wide 25.0%, NOT Sunday-only 0.0%');
assert.match(elements.get('regionUsageLegend').innerHTML, /25\.0%/, 'Past week legend must show period-wide 25.0%');
assert.equal(elements.get('regionRaceDescription').textContent, 'Số lượt thực hành trong tuần của khu vực.');
assert.equal(elements.get('overviewMonthlyHeading').textContent, 'Lượt thực hành ghi nhận theo ngày trong tuần');
assert.equal(elements.get('overviewSessionsDrilldownHint').textContent, 'Xem theo tuần');
assert.match(elements.get('overviewMonthlyTrend').style.gridTemplateColumns, /repeat\(7,/);
const weekQuery = vm.runInContext("dashboardReportQuery('trends', 'overview').toString()", sandbox);
assert.match(weekQuery, /period_mode=week/);
assert.match(weekQuery, /week_monday=2026-11-09/);

// 4. Day mode (multi-day & single-day): full linkage to Region Usage chart, Race chart, and Expanded Trend!
vm.runInContext(`
  state.overviewPeriodMode = 'day';
  state.overviewViewMode = 'day';
  state.selectedWeekMonday = '';
  state.overviewStartDate = '2026-11-24';
  state.overviewEndDate = '2026-11-26';
  state.regionUsageYear = 2026;
  dashboardReport = {
    meta: {
      scope: 'period',
      period_mode: 'day',
      period: { from: '2026-11-24', to: '2026-11-26' }
    },
    summary: {
      current: { recorded_practice_count: 48, rate_eligible_attempt_count: 48, passed_eligible_attempt_count: 36, historical_pass_count: 0 },
      previous: { recorded_practice_count: 30, rate_eligible_attempt_count: 30, passed_eligible_attempt_count: 20, historical_pass_count: 0 },
      lifetime: { recorded_practice_count: 1000, rate_eligible_attempt_count: 1000, passed_eligible_attempt_count: 800, historical_pass_count: 0 }
    },
    monthly: [],
    monthly_regions: [
      { month: '2026-11', region: 'Vùng 1', headcount: 100, recorded_practice_count: 999, passed_technicians: 90 }
    ],
    weekly_regions: [],
    daily_regions: [
      { day: '2026-11-24', region: 'Vùng 1', headcount: 100, recorded_practice_count: 10, rate_eligible_attempt_count: 10, passed_eligible_attempt_count: 8, historical_pass_count: 0, passed_technicians: 6, period_passed_technicians: 19, period_recorded_practice_count: 48 },
      { day: '2026-11-25', region: 'Vùng 1', headcount: 100, recorded_practice_count: 20, rate_eligible_attempt_count: 20, passed_eligible_attempt_count: 15, historical_pass_count: 0, passed_technicians: 11, period_passed_technicians: 19, period_recorded_practice_count: 48 },
      { day: '2026-11-26', region: 'Vùng 1', headcount: 100, recorded_practice_count: 18, rate_eligible_attempt_count: 18, passed_eligible_attempt_count: 13, historical_pass_count: 0, passed_technicians: 9, period_passed_technicians: 19, period_recorded_practice_count: 48 }
    ]
  };
  syncOverviewPeriodCopy();
  renderRegionUsageChart();
  renderOverviewMonthlyTrend([]);
`, sandbox);

const dayQuery = vm.runInContext("dashboardReportQuery('trends', 'overview').toString()", sandbox);
assert.match(dayQuery, /period_mode=day/);
assert.doesNotMatch(dayQuery, /week_monday=/);
assert.equal(elements.get('regionUsageYear').hidden, true, 'Year dropdown must be hidden in day mode');
assert.match(elements.get('regionUsagePeriodNote').textContent, /Từ 24\/11\/2026 đến 26\/11\/2026 \(3 ngày\)/);
assert.match(elements.get('regionUsageInsights').innerHTML, /19\.0% KTV thực hành đạt/, 'Day mode insight must reflect exact 3-day unique passed rate, NOT month 90%');
assert.match(elements.get('regionRaceChart').innerHTML, />48</, 'Race chart in day mode must show 48 sessions (exact day range), NOT 999 (month/year)');
assert.equal(elements.get('regionRaceDescription').textContent, 'Số lượt thực hành trong khoảng thời gian đã chọn của khu vực.');
assert.equal(elements.get('overviewMonthlyHeading').textContent, 'Lượt thực hành ghi nhận theo ngày');
assert.equal(elements.get('overviewSessionsDrilldownHint').textContent, 'Xem theo ngày');
assert.match(elements.get('overviewMonthlyTrend').style.gridTemplateColumns, /repeat\(3,/);
assert.doesNotMatch(elements.get('regionUsageChart').innerHTML, /NaN/, 'Day mode SVG must never produce NaN coordinates');

// 5. Single-day mode (e.g. "Hôm nay"): no NaN X-coordinate and accurate copy!
vm.runInContext(`
  state.overviewStartDate = '2026-11-26';
  state.overviewEndDate = '2026-11-26';
  dashboardReport.meta.period = { from: '2026-11-26', to: '2026-11-26' };
  dashboardReport.daily_regions = [
    { day: '2026-11-26', region: 'Vùng 1', headcount: 100, recorded_practice_count: 18, rate_eligible_attempt_count: 18, passed_eligible_attempt_count: 13, historical_pass_count: 0, passed_technicians: 9, period_passed_technicians: 9, period_recorded_practice_count: 18 }
  ];
  syncOverviewPeriodCopy();
  renderRegionUsageChart();
  renderOverviewMonthlyTrend([]);
`, sandbox);

assert.doesNotMatch(elements.get('regionUsageChart').innerHTML, /NaN/, 'Single-day SVG must center dot without NaN');
assert.match(elements.get('regionUsageChart').innerHTML, /26\/11\/2026/);
assert.match(elements.get('activityKpiGroupTitle').textContent, /Hoạt động trong ngày/);
assert.match(elements.get('regionRaceDescription').textContent, /ngày 26\/11\/2026/);

// 6. Period-mode mismatch guard & non-overview isolation
assert.equal(
  vm.runInContext(`dashboardReportMatchesSelectedPeriod({ meta: { period: { from: '2026-11-26', to: '2026-11-26' }, period_mode: 'month' } }, 'overview')`, sandbox),
  false,
  'Month report must not satisfy day mode even if dates match'
);
assert.equal(
  vm.runInContext(`getRangeLabel()`, sandbox),
  '26/11/2026',
  'getRangeLabel on overview view must reflect overviewStartDate/EndDate'
);
const techPeriods = vm.runInContext(`
  activeDashboardView = 'technicians';
  state.startDate = '2026-11-01';
  state.endDate = '2026-11-30';
  getKpiComparisonPeriods();
`, sandbox);
assert.equal(techPeriods.currentLabel, 'Tháng 11/2026', 'Overview day mode must not leak into technicians view periods');

// 7. Long day range (>31 days) aggregates expanded trend into monthly buckets cleanly & respects region filter
vm.runInContext(`
  activeDashboardView = 'overview';
  state.overviewPeriodMode = 'day';
  state.overviewViewMode = 'day';
  state.overviewStartDate = '2026-09-15';
  state.overviewEndDate = '2026-11-15';
  state.overviewSelectedRegion = 'Vùng 1';
  state.overviewMonthlyExpanded = true;
  dashboardReport = {
    meta: { scope: 'period', period_mode: 'day', period: { from: '2026-09-15', to: '2026-11-15' } },
    summary: { current: {}, previous: {}, lifetime: {} },
    monthly: [],
    monthly_regions: [],
    weekly_regions: [],
    daily_regions: [
      { day: '2026-09-20', region: 'Vùng 1', headcount: 50, recorded_practice_count: 5, rate_eligible_attempt_count: 5, passed_eligible_attempt_count: 4, historical_pass_count: 0, passed_technicians: 4, period_passed_technicians: 12, period_recorded_practice_count: 15 },
      { day: '2026-10-10', region: 'Vùng 1', headcount: 50, recorded_practice_count: 6, rate_eligible_attempt_count: 6, passed_eligible_attempt_count: 5, historical_pass_count: 0, passed_technicians: 5, period_passed_technicians: 12, period_recorded_practice_count: 15 },
      { day: '2026-11-05', region: 'Vùng 1', headcount: 50, recorded_practice_count: 4, rate_eligible_attempt_count: 4, passed_eligible_attempt_count: 3, historical_pass_count: 0, passed_technicians: 3, period_passed_technicians: 12, period_recorded_practice_count: 15 },
      { day: '2026-10-10', region: 'Vùng 2', headcount: 50, recorded_practice_count: 99, rate_eligible_attempt_count: 99, passed_eligible_attempt_count: 90, historical_pass_count: 0, passed_technicians: 30, period_passed_technicians: 30, period_recorded_practice_count: 99 }
    ]
  };
  renderRegionUsageChart();
  renderOverviewMonthlyTrend([]);
`, sandbox);

assert.equal(elements.get('overviewMonthlyHeading').textContent, 'Lượt thực hành ghi nhận theo tháng', 'Long day range (>31d) uses monthly buckets in expanded trend');
assert.match(elements.get('overviewMonthlyTrend').style.gridTemplateColumns, /repeat\(3,/);
assert.match(elements.get('overviewMonthlySummary').innerHTML, /15 lượt ghi nhận/, 'Region-scoped day summary must include only selected region (15, excluding Vùng 2 = 99)');
assert.match(elements.get('overviewMonthlySummary').innerHTML, /12\/15 lượt đạt/);
assert.doesNotMatch(elements.get('regionUsageChart').innerHTML, /NaN/);

// 8. Cross-year month range sums all selected months across years in race chart
vm.runInContext(`
  state.overviewPeriodMode = 'month';
  state.overviewViewMode = 'month';
  state.overviewStartDate = '2025-12-01';
  state.overviewEndDate = '2026-01-31';
  state.regionUsageYear = 2025;
  state.overviewSelectedRegion = '';
  dashboardReport = {
    meta: { scope: 'period', period_mode: 'month', period: { from: '2025-12-01', to: '2026-01-31' } },
    monthly: [],
    monthly_regions: [
      { month: '2025-11', region: 'Vùng 1', headcount: 50, recorded_practice_count: 100, passed_technicians: 10 },
      { month: '2025-12', region: 'Vùng 1', headcount: 50, recorded_practice_count: 25, passed_technicians: 10 },
      { month: '2026-01', region: 'Vùng 1', headcount: 50, recorded_practice_count: 35, passed_technicians: 15 },
      { month: '2026-02', region: 'Vùng 1', headcount: 50, recorded_practice_count: 200, passed_technicians: 20 }
    ],
    weekly_regions: [],
    daily_regions: []
  };
`, sandbox);
const crossYearSeries = vm.runInContext('getRegionUsageSeries(2025)', sandbox);
assert.equal(crossYearSeries[0].practiceSessions, 60, 'Cross-year month range (12/2025–01/2026) must sum 25 + 35 = 60');
assert.equal(crossYearSeries[0].practiceScope, 'period');

// 9. Regression: headcount MUST NOT double-count when technicianCatalog is loaded alongside monthly_regions!
vm.runInContext(`
  technicianCatalog = Array.from({ length: 50 }, (_, idx) => ({
    email: 'ktv' + idx + '@fpt.com',
    employeeId: 'E' + idx,
    dashboardRegion: 'Vùng 1',
    isTerminated: false,
    jobTitle: 'KTV'
  }));
  state.overviewPeriodMode = 'month';
  state.overviewViewMode = 'month';
  state.overviewStartDate = '2026-11-01';
  state.overviewEndDate = '2026-11-30';
  state.regionUsageYear = 2026;
  dashboardReport = {
    meta: { scope: 'period', period_mode: 'month', period: { from: '2026-11-01', to: '2026-11-30' } },
    summary: {
      current: { recorded_practice_count: 100, rate_eligible_attempt_count: 100, passed_eligible_attempt_count: 83, pass_rate: 83.34, guide_attempts: 5, participating_technicians: 20, historical_pass_count: 0 },
      previous: { recorded_practice_count: 100, rate_eligible_attempt_count: 100, passed_eligible_attempt_count: 83, pass_rate: 83.30, guide_attempts: 5, participating_technicians: 20, historical_pass_count: 0 },
      lifetime: { recorded_practice_count: 500, rate_eligible_attempt_count: 500, passed_eligible_attempt_count: 400, pass_rate: 80.0, guide_attempts: 25, participating_technicians: 40, historical_pass_count: 0 }
    },
    monthly: [],
    monthly_regions: [
      { month: '2026-11', region: 'Vùng 1', headcount: 50, recorded_practice_count: 100, passed_technicians: 20 }
    ],
    weekly_regions: [],
    daily_regions: []
  };
`, sandbox);
const noDoubleSeries = vm.runInContext('getRegionUsageSeries(2026)', sandbox);
assert.equal(noDoubleSeries[0].headcount, 50, 'Headcount must stay 50 (not doubled to 100 when technicianCatalog is loaded)');
assert.equal(noDoubleSeries[0].months[10].rate, 40, 'Pass rate must stay 40.0% (20/50), not halved to 20.0%');

// Also check fallback (empty monthly_regions for requested year) does not double-count technicianCatalog
const noTripleFallback = vm.runInContext('getRegionUsageSeries(2024)', sandbox);
assert.equal(noTripleFallback[0].headcount, 50, 'Fallback headcount must stay 50 (not doubled/tripled)');

// 10. Regression: KPI pass_rate delta preserves 2-decimal precision & KTV practicing label matches SQL
['kpiSessions', 'kpiSessionsComparison', 'kpiSessionsContext',
 'kpiGuideSessions', 'kpiGuideSessionsComparison', 'kpiGuideSessionsContext',
 'kpiLearners', 'kpiLearnersComparison', 'kpiLearnersContext',
 'kpiPassRate', 'kpiPassRateComparison', 'kpiPassRateContext'].forEach(id => {
  if (!elements.has(id)) elements.set(id, createMockElement(id));
});
vm.runInContext('renderKpis();', sandbox);
assert.match(elements.get('kpiPassRateComparison').innerHTML, /0[.,]04 điểm %/, 'Small 2-decimal pass_rate delta (83.34 vs 83.30) must display 0,04 điểm %, not Không đổi');
assert.equal(elements.get('kpiLearnersLabel').textContent, 'KTV thực hành trong tháng', 'KPI learners label must reflect practicing KTVs');
assert.match(elements.get('kpiLearnersCard').getAttribute('title'), /lượt thực hành ghi nhận/, 'KPI learners tooltip must match practicing KTV SQL');

console.log('Dashboard overview period linkage JS tests passed.');
