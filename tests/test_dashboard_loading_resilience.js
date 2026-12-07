'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const appSource = fs.readFileSync(path.join(root, 'dashboard-authen/js/app.js'), 'utf8');
const systemMonitorSource = fs.readFileSync(path.join(root, 'dashboard-authen/js/system_monitor.js'), 'utf8');

function createMockElement(id = '', tag = 'div') {
  const attrs = new Map();
  const classes = new Set();
  const listeners = new Map();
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
    children: [],
    options: [],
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
    hasAttribute(k) { return attrs.has(k) || (k === 'hidden' && el.hidden); },
    removeAttribute(k) { attrs.delete(k); if (k === 'hidden') el.hidden = false; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(event) {
      for (const fn of (listeners.get(event.type) || [])) fn(event);
    },
    querySelectorAll() { return []; },
    querySelector() { return null; },
    closest() { return null; },
    contains() { return false; },
    replaceChildren() { el.innerHTML = ''; },
    focus() {},
    scrollIntoView() {},
    getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 400, right: 800, bottom: 400 }; }
  };
  return el;
}

function bootDashboardSandbox({ search = '?view=overview', fetchImpl }) {
  const elements = new Map();
  [
    'dashboardLoading',
    'appPage',
    'pageEyebrow',
    'pageTitle',
    'pageSubtitle',
    'dataSourceLabel',
    'dashboardSyncStatus',
    'dashboardSyncTitle',
    'dashboardSyncDetail',
    'sidebarStatusDot',
    'refreshDashboardBtn',
    'exportBtn',
    'detailReportHead',
    'detailReportBody',
    'detailReportFoot',
    'detailReportDataQuality',
    'detailReportSessions',
    'detailReportRegions',
    'detailReportLabs',
    'detailReportCompletion',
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
    'overviewMonthlyHeading',
    'classOverviewHead',
    'classOverviewBody',
    'classOverviewFoot',
    'classOverviewScroll',
    'classOverviewEmpty',
    'classOverviewCard',
    'classDetailCard',
    'classMatrixHead',
    'classMatrixBody',
    'classMatrixFoot',
    'classDeviceProgressList',
    'classPersonnelCompleted',
    'classPersonnelRate',
    'classPersonnelScope',
    'classTableBody',
    'classListEmpty',
    'sessionsBody',
    'sessionCountBadge',
    'learnerTableMeta',
    'toastRegion'
  ].forEach(id => elements.set(id, createMockElement(id)));

  const windowListeners = new Map();
  const windowObj = {
    location: {
      href: `http://localhost:8080/dashboard-authen/${search}`,
      origin: 'http://localhost:8080',
      search,
      replace() {}
    },
    history: { pushState() {} },
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    requestAnimationFrame: fn => fn(),
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener(type, fn) {
      if (!windowListeners.has(type)) windowListeners.set(type, []);
      windowListeners.get(type).push(fn);
    },
    dispatchEvent(event) {
      for (const fn of (windowListeners.get(event.type) || [])) fn(event);
    }
  };

  const sandbox = {
    console: { ...console, warn() {}, error() {}, debug() {} },
    Math,
    Date,
    Intl,
    JSON,
    Map,
    Set,
    Array,
    Object,
    Number,
    String,
    Boolean,
    RegExp,
    Error,
    Promise,
    URL,
    URLSearchParams,
    AbortController,
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
    HTMLElement: class HTMLElement {},
    Option: class Option {
      constructor(text, value) {
        this.text = text;
        this.value = value;
      }
    },
    navigator: { onLine: true },
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    localStorage: {
      _data: new Map(),
      getItem(k) { return this._data.has(k) ? this._data.get(k) : null; },
      setItem(k, v) { this._data.set(k, String(v)); },
      removeItem(k) { this._data.delete(k); }
    },
    window: windowObj,
    fetch: fetchImpl,
    document: {
      body: { dataset: {}, classList: createMockElement().classList },
      documentElement: { dataset: {}, style: {} },
      visibilityState: 'visible',
      hidden: false,
      title: '',
      getElementById: id => elements.get(id) || null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: tag => createMockElement('', tag),
      addEventListener() {}
    }
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;

  vm.createContext(sandbox);
  vm.runInContext(appSource, sandbox);
  return { sandbox, elements, windowObj };
}

function makeJsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    async json() { return payload; }
  };
}

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function runTests() {
  // 1. Overview detail sections no longer wastefully fetch section=matrix
  {
    const { sandbox } = bootDashboardSandbox({ fetchImpl: async () => makeJsonResponse({ data: {} }) });
    const overviewSections = vm.runInContext("dashboardReportDetailSections('overview')", sandbox);
    const analyticsSections = vm.runInContext("dashboardReportDetailSections('analytics')", sandbox);
    assert.deepEqual([...overviewSections], ['trends'], 'Overview must only load trends in detail sections, not 544 KB matrix');
    assert.deepEqual([...analyticsSections], ['matrix'], 'Analytics detail section remains matrix');
  }

  // 2. mergeDashboardReportSection handles out-of-order trends->summary AND isolates period switches
  {
    const { sandbox } = bootDashboardSandbox({ fetchImpl: async () => makeJsonResponse({ data: {} }) });
    const mergedSamePeriod = vm.runInContext(`
      mergeDashboardReportSection(
        {
          meta: { section: 'trends', scope: 'period', period: { from: '2026-11-01', to: '2026-11-30' }, period_mode: 'month', trend_year: null },
          monthly: [{ month: '2026-11', recorded_practice_count: 15 }],
          monthly_regions: [{ month: '2026-11', region: 'Vùng 1', headcount: 10, recorded_practice_count: 15, passed_technicians: 5 }]
        },
        {
          meta: { section: 'summary', scope: 'period', period: { from: '2026-11-01', to: '2026-11-30' }, period_mode: 'month', trend_year: null },
          summary: { current: { recorded_practice_count: 15 } }
        }
      )
    `, sandbox);
    assert.equal(mergedSamePeriod.summary.current.recorded_practice_count, 15);
    assert.equal(mergedSamePeriod.monthly_regions.length, 1, 'Summary arriving after trends must preserve monthly_regions');

    const replacedNewPeriod = vm.runInContext(`
      mergeDashboardReportSection(
        {
          meta: { section: 'composed', scope: 'period', period: { from: '2026-11-01', to: '2026-11-30' }, period_mode: 'month', trend_year: null },
          summary: { current: { recorded_practice_count: 99 } },
          monthly_regions: [{ month: '2026-11', region: 'Vùng 1' }]
        },
        {
          meta: { section: 'trends', scope: 'period', period: { from: '2026-11-16', to: '2026-11-22' }, period_mode: 'week', trend_year: null },
          weekly_regions: [{ day: '2026-11-16', region: 'Vùng 1' }]
        }
      )
    `, sandbox);
    assert.equal(replacedNewPeriod.summary, undefined, 'New period trends must not inherit stale summary from previous period');
    assert.equal(replacedNewPeriod.weekly_regions.length, 1);
  }

  // 3. Direct URL load on ?view=classes loads training classes & fires initial-ready
  {
    const urls = [];
    let initialReadyFired = false;
    const { sandbox, elements, windowObj } = bootDashboardSandbox({
      search: '?view=classes',
      fetchImpl: async (url) => {
        urls.push(String(url));
        if (String(url).includes('/auth/session')) {
          return makeJsonResponse({ user: { role: 'DEV', is_admin: true, email: 'dev@ftc.local' } });
        }
        if (String(url).includes('/classes')) {
          return makeJsonResponse({ items: [{ class_id: 'C1', class_code: 'CLS-01', class_name: 'Lớp 1', status: 'active' }] });
        }
        return makeJsonResponse({ data: {} });
      }
    });
    windowObj.addEventListener('ftc:dashboard-initial-ready', () => { initialReadyFired = true; });
    vm.runInContext("activeDashboardView = 'classes';", sandbox);
    await vm.runInContext('loadInitialDashboardData()', sandbox);
    assert.ok(urls.some(u => u.includes('/api/index.php/classes')), 'Direct ?view=classes must load /classes');
    assert.ok(!urls.some(u => u.includes('/dashboard/report')), 'Direct ?view=classes must not call /dashboard/report');
    assert.equal(vm.runInContext('state.classLoaded', sandbox), true);
    assert.equal(elements.get('dashboardLoading').hidden, true, 'Loading overlay must hide after classes load');
    assert.equal(initialReadyFired, true, 'ftc:dashboard-initial-ready must fire');
  }

  // 4. Direct URL load on ?view=technicians loads technician summaries immediately
  {
    const urls = [];
    const { sandbox } = bootDashboardSandbox({
      search: '?view=technicians',
      fetchImpl: async (url) => {
        urls.push(String(url));
        if (String(url).includes('/auth/session')) {
          return makeJsonResponse({ user: { role: 'ADMIN', is_admin: true, email: 'admin@ftc.local' } });
        }
        if (String(url).includes('/dashboard/technicians?')) {
          return makeJsonResponse({
            data: {
              items: [{ person_id: 'p1', email: 'ktv1@fpt.com', display_name: 'KTV 1', total_sessions: 3 }],
              page: { total: 1, total_sessions: 3, limit: 25 }
            }
          });
        }
        return makeJsonResponse({ data: { devices: [], labs: [], items: [], data_version: '10' } });
      }
    });
    vm.runInContext("activeDashboardView = 'technicians';", sandbox);
    await vm.runInContext('loadInitialDashboardData()', sandbox);
    assert.ok(urls.some(u => u.includes('/dashboard/technicians?')), 'Direct ?view=technicians must load /dashboard/technicians');
    assert.equal(vm.runInContext('state.technicianSummaryLoaded', sandbox), true);
    assert.equal(vm.runInContext('technicianSummaries.length', sandbox), 1);
  }

  // 5. Direct URL load on ?view=class_matrix loads assignments AND shows loading state while in flight
  {
    const urls = [];
    const assignmentsDeferred = createDeferred();
    const { sandbox, elements } = bootDashboardSandbox({
      search: '?view=class_matrix',
      fetchImpl: async (url) => {
        urls.push(String(url));
        if (String(url).includes('/auth/session')) {
          return makeJsonResponse({ user: { role: 'ADMIN', is_admin: true, email: 'admin@ftc.local' } });
        }
        if (String(url).includes('include_assignments=1')) {
          return assignmentsDeferred.promise;
        }
        if (String(url).includes('/dashboard/catalog')) {
          return makeJsonResponse({ data: { devices: [], labs: [], technicians: [], technicians_included: true } });
        }
        return makeJsonResponse({ data: { items: [], data_version: '10' } });
      }
    });
    vm.runInContext("activeDashboardView = 'class_matrix';", sandbox);
    await vm.runInContext('loadInitialDashboardData()', sandbox);
    assert.ok(urls.some(u => u.includes('include_assignments=1')), 'Direct ?view=class_matrix must load assignments');
    assert.equal(vm.runInContext('state.assignmentsLoading', sandbox), true);
    assert.match(elements.get('classOverviewEmpty').textContent, /Đang tải danh sách và tiến độ các lớp/, 'Class overview must show loading copy while assignments are loading');
    assert.match(elements.get('classDeviceProgressList').innerHTML, /Đang tải dữ liệu thiết bị theo lớp/, 'Class device list must show loading copy instead of false empty');

    assignmentsDeferred.resolve(makeJsonResponse({
      data: { assignments_available: true, assignments: [], class_memberships: [] }
    }));
    await new Promise(r => setTimeout(r, 10));
    assert.equal(vm.runInContext('state.assignmentsLoading', sandbox), false);
    assert.equal(vm.runInContext('state.assignmentsLoaded', sandbox), true);
  }

  // 6. Analytics loads section=matrix directly (no sequential summary) AND shows loading spinner instead of false error
  {
    const urls = [];
    const matrixDeferred = createDeferred();
    const { sandbox, elements } = bootDashboardSandbox({
      search: '?view=analytics',
      fetchImpl: async (url) => {
        urls.push(String(url));
        if (String(url).includes('/dashboard/report') && String(url).includes('section=matrix')) {
          return matrixDeferred.promise;
        }
        return makeJsonResponse({ data: {} });
      }
    });
    vm.runInContext("state.dashboardDataLoaded = true; state.isAdmin = true; activeDashboardView = 'analytics';", sandbox);
    const loadPromise = vm.runInContext("reloadDashboardReport('analytics')", sandbox);
    assert.match(elements.get('detailReportBody').innerHTML, /Đang tải báo cáo KTV theo khu vực/, 'Analytics must show loading state instead of false error while loading');
    assert.ok(!elements.get('detailReportBody').innerHTML.includes('Không tải được'), 'Analytics must not flash error message while loading');
    assert.ok(!urls.some(u => u.includes('section=summary')), 'Analytics must not waste a sequential section=summary call');
    assert.ok(urls.some(u => u.includes('section=matrix') && u.includes('include_branch_drilldown=1')));

    matrixDeferred.resolve(makeJsonResponse({
      data: {
        meta: {
          section: 'matrix',
          scope: 'period',
          includes_branch_drilldown: true,
          period: {
            from: vm.runInContext('getBranchReportPeriods().currentStart', sandbox),
            to: vm.runInContext('getBranchReportPeriods().currentEnd', sandbox)
          }
        },
        matrix: { device_groups: [], rows: [], branch_drilldown: { regions: [] } }
      }
    }));
    await loadPromise;
    assert.equal(vm.runInContext('state.dashboardReportStatus', sandbox), 'ready');
  }

  // 7. Switching rapidly overview -> analytics while overview is loading must NOT deadlock dashboardReportStatus
  {
    const overviewSummaryDeferred = createDeferred();
    const overviewTrendsDeferred = createDeferred();
    const analyticsMatrixDeferred = createDeferred();
    const urls = [];
    const { sandbox } = bootDashboardSandbox({
      search: '?view=overview',
      fetchImpl: async (url) => {
        const str = String(url);
        urls.push(str);
        if (str.includes('include_branch_drilldown=1')) return analyticsMatrixDeferred.promise;
        if (str.includes('section=summary')) return overviewSummaryDeferred.promise;
        if (str.includes('section=trends')) return overviewTrendsDeferred.promise;
        return makeJsonResponse({ data: { assignments_available: true, assignments: [], class_memberships: [] } });
      }
    });
    vm.runInContext("state.dashboardDataLoaded = true; state.isAdmin = true; activeDashboardView = 'overview';", sandbox);
    const overviewPromise = vm.runInContext("reloadDashboardReport('overview')", sandbox);
    assert.equal(vm.runInContext('state.dashboardReportStatus', sandbox), 'loading');

    // Switch quickly to analytics BEFORE overview resolves
    vm.runInContext("switchDashboardView('analytics', { updateHistory: false, focusHeading: false })", sandbox);
    assert.ok(urls.some(u => u.includes('include_branch_drilldown=1')), 'Switching to analytics while overview is loading must still start analytics report instead of deadlocking');

    // Old overview requests finish later; analytics resolves
    overviewSummaryDeferred.resolve(makeJsonResponse({ data: { meta: { section: 'summary', scope: 'period', period: { from: '2026-11-01', to: '2026-11-30' } }, summary: { current: {} } } }));
    overviewTrendsDeferred.resolve(makeJsonResponse({ data: { meta: { section: 'trends', scope: 'period', period: { from: '2026-11-01', to: '2026-11-30' } }, monthly: [], monthly_regions: [] } }));
    analyticsMatrixDeferred.resolve(makeJsonResponse({
      data: {
        meta: {
          section: 'matrix',
          scope: 'period',
          includes_branch_drilldown: true,
          period: {
            from: vm.runInContext('getBranchReportPeriods().currentStart', sandbox),
            to: vm.runInContext('getBranchReportPeriods().currentEnd', sandbox)
          }
        },
        matrix: { device_groups: [], rows: [], branch_drilldown: { regions: [] } }
      }
    }));
    await overviewPromise;
    await new Promise(r => setTimeout(r, 15));
    assert.equal(vm.runInContext('state.dashboardReportStatus', sandbox), 'ready', 'Status must end ready, never stuck in loading');
    assert.ok(vm.runInContext('Boolean(dashboardReport && dashboardReport.matrix)', sandbox), 'Active analytics view must hold analytics matrix');
  }

  // 8. Overview charts show loading state while trends are still in flight
  {
    const { sandbox, elements } = bootDashboardSandbox({ fetchImpl: async () => makeJsonResponse({ data: {} }) });
    vm.runInContext("activeDashboardView = 'overview'; state.dashboardReportDetailsLoading = true; dashboardReport = null; renderRegionUsageChart();", sandbox);
    assert.match(elements.get('regionUsageChart').innerHTML, /Đang tải dữ liệu biểu đồ theo khu vực/);
    assert.match(elements.get('regionRaceChart').innerHTML, /Đang tải bảng xếp hạng khu vực/);
  }

  // 9. refreshActiveDashboardView refreshes assignments on class_matrix
  {
    const urls = [];
    const { sandbox } = bootDashboardSandbox({
      fetchImpl: async (url) => {
        urls.push(String(url));
        return makeJsonResponse({ data: { assignments_available: true, assignments: [], class_memberships: [], technicians: [], technicians_included: true } });
      }
    });
    vm.runInContext("activeDashboardView = 'class_matrix'; state.assignmentsLoaded = true; state.technicianCatalogLoaded = true;", sandbox);
    await vm.runInContext('refreshActiveDashboardView()', sandbox);
    assert.ok(urls.some(u => u.includes('include_assignments=1')), 'Manual refresh on class_matrix must force-refresh assignments');
  }

  // 10. system_monitor.js defers initial load until ftc:dashboard-initial-ready and deduplicates concurrent clicks
  {
    const usageDeferred = createDeferred();
    let fetchCount = 0;
    const trigger = createMockElement('systemUsageTrigger', 'button');
    const popover = createMockElement('systemUsagePopover', 'div');
    popover.hidden = true;
    const refreshBtn = createMockElement('systemRefreshUsageBtn', 'button');
    const cleanupBtn = createMockElement('systemCleanupBtn', 'button');
    const label = createMockElement('systemUsageTier', 'span');
    const docListeners = new Map();
    const winListeners = new Map();
    const monitorWindow = {
      __ftcDashboardInitialReady: false,
      setTimeout: () => 999,
      clearTimeout() {},
      addEventListener(type, fn) {
        if (!winListeners.has(type)) winListeners.set(type, []);
        winListeners.get(type).push(fn);
      },
      dispatchEvent(ev) {
        for (const fn of (winListeners.get(ev.type) || [])) fn(ev);
      }
    };
    const monitorSandbox = {
      console: { ...console, warn() {}, debug() {} },
      window: monitorWindow,
      AbortController,
      setInterval: () => 0,
      clearInterval: () => {},
      fetch: async () => {
        fetchCount++;
        return usageDeferred.promise;
      },
      document: {
        readyState: 'complete',
        visibilityState: 'visible',
        getElementById(id) {
          return ({
            systemUsageTrigger: trigger,
            systemUsagePopover: popover,
            systemRefreshUsageBtn: refreshBtn,
            systemCleanupBtn: cleanupBtn,
            systemUsageTier: label
          })[id] || null;
        },
        addEventListener(type, fn) {
          if (!docListeners.has(type)) docListeners.set(type, []);
          docListeners.get(type).push(fn);
        }
      }
    };
    vm.createContext(monitorSandbox);
    vm.runInContext(systemMonitorSource, monitorSandbox);
    assert.equal(fetchCount, 0, 'system_monitor must defer /api/system/usage until dashboard initial load completes');

    // Triggering event starts exactly 1 load; clicking trigger while in-flight must NOT fire a 2nd fetch
    monitorWindow.dispatchEvent({ type: 'ftc:dashboard-initial-ready' });
    assert.equal(fetchCount, 1, 'ftc:dashboard-initial-ready should trigger initial system usage fetch');
    trigger.dispatchEvent({ type: 'click', stopPropagation() {} });
    assert.equal(fetchCount, 1, 'Clicking popover trigger while request is in-flight must reuse existing request');

    usageDeferred.resolve(makeJsonResponse({
      data: { activeTier: 'primary', storage: { databaseSizeMb: 146.4, usagePercent: 28.6, neonLimitMb: 512, status: 'OK' } }
    }));
    await new Promise(r => setTimeout(r, 10));
    assert.match(label.textContent, /146\.4 MB/, 'Header label should update once usage resolves');
  }

  // 11. Changing dates in Tra cuu KTV (technicians) must NOT poison dashboardReportStatus='loading'
  {
    const urls = [];
    const applyBtn = createMockElement('dateRangeApply', 'button');
    const clearBtn = createMockElement('dateRangeClear', 'button');
    const picker = createMockElement('dateRangePicker', 'div');
    const { sandbox, elements } = bootDashboardSandbox({
      search: '?view=technicians',
      fetchImpl: async (url) => {
        urls.push(String(url));
        return makeJsonResponse({
          data: {
            items: [],
            page: { total: 0, total_sessions: 0, limit: 25 },
            meta: { section: 'matrix', scope: 'period', includes_branch_drilldown: true, period: { from: '2026-11-01', to: '2026-11-30' } },
            matrix: { device_groups: [], rows: [], branch_drilldown: { regions: [] } },
            assignments_available: true,
            assignments: [],
            class_memberships: []
          }
        });
      }
    });
    elements.set('dateRangeApply', applyBtn);
    elements.set('dateRangeClear', clearBtn);
    elements.set('dateRangePicker', picker);
    vm.runInContext("state.dashboardDataLoaded = true; state.isAdmin = true; activeDashboardView = 'technicians'; state.dashboardReportStatus = 'idle'; state.tempStartDate = '2026-11-01'; state.tempEndDate = '2026-11-15'; initDateRangePicker();", sandbox);
    applyBtn.dispatchEvent({ type: 'click', stopPropagation() {} });
    assert.notEqual(vm.runInContext('state.dashboardReportStatus', sandbox), 'loading', 'Date apply on technicians tab must not leave dashboardReportStatus stuck at loading');

    // Now switch to analytics: must immediately fetch analytics matrix!
    vm.runInContext("switchDashboardView('analytics', { updateHistory: false, focusHeading: false });", sandbox);
    await new Promise(r => setTimeout(r, 15));
    assert.ok(urls.some(u => u.includes('section=matrix') && u.includes('include_branch_drilldown=1')), 'Switching from technicians after date change must load analytics report');
  }

  // 12. fetchWithTimeout aborts stalled requests cleanly
  {
    const { sandbox } = bootDashboardSandbox({
      fetchImpl: (_url, opts) => new Promise((_resolve, reject) => {
        opts.signal.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      })
    });
    let aborted = false;
    try {
      await vm.runInContext("fetchWithTimeout('/api/index.php/dashboard/version', {}, 25)", sandbox);
    } catch (err) {
      aborted = err?.name === 'AbortError';
    }
    assert.equal(aborted, true, 'fetchWithTimeout must abort hung fetches instead of hanging forever');
  }

  // 13. openTrainingClassEditor blocks double-click race and restores trigger button state
  {
    let detailFetchCount = 0;
    const detailDeferred = createDeferred();
    const { sandbox } = bootDashboardSandbox({
      search: '?view=classes',
      fetchImpl: async (url) => {
        if (String(url).includes('/classes/catalog')) {
          return makeJsonResponse({ data: { members: [], devices: [] } });
        }
        if (String(url).includes('/classes/C1')) {
          detailFetchCount++;
          return detailDeferred.promise;
        }
        return makeJsonResponse({});
      }
    });
    const editBtn = createMockElement('editC1', 'button');
    editBtn.textContent = 'Sửa';
    const firstOpen = sandbox.openTrainingClassEditor('C1', editBtn);
    const secondOpen = sandbox.openTrainingClassEditor('C1', editBtn);
    assert.equal(editBtn.disabled, true, 'Edit button must disable while loading class details');
    assert.equal(editBtn.textContent, 'Đang mở…');
    detailDeferred.resolve(makeJsonResponse({ item: { class_id: 'C1', class_code: 'CLS-1', class_name: 'Lớp 1', start_date: '2026-12-01', members: [], devices: [] } }));
    await Promise.all([firstOpen, secondOpen]);
    assert.equal(detailFetchCount, 1, 'Double-clicking Edit class must only fire one request');
    assert.equal(editBtn.disabled, false, 'Edit button must re-enable after loading');
    assert.equal(editBtn.textContent, 'Sửa', 'Edit button label must restore after loading');
  }

  // 14. fetchDashboardCatalog and fetchDashboardTechnicianFilterCatalog never reuse stale cache when versionHint is empty
  {
    const requests = [];
    let serverDevices = [{ device_id: 'DEV_AX3000GZV3', device_name: 'ONT AX3000GZV3' }];
    let serverTechnicians = [{ email: 'ktv1@fpt.com', display_name: 'KTV 1' }];
    const { sandbox } = bootDashboardSandbox({
      fetchImpl: async (url, opts) => {
        const str = String(url);
        requests.push({ url: str, cache: opts?.cache });
        if (str.includes('/dashboard/technician-filter-options')) {
          return makeJsonResponse({ data: { items: serverTechnicians } });
        }
        return makeJsonResponse({ data: { devices: serverDevices, labs: [], technicians: [], technicians_included: false } });
      }
    });

    sandbox.localStorage.setItem('ftc-dashboard-catalog-core-v2', JSON.stringify({
      savedAt: Date.now(),
      version: '41',
      data: { devices: [{ device_id: 'DEV_OLD', device_name: 'Old Device' }], labs: [] }
    }));
    sandbox.localStorage.setItem('ftc-dashboard-technician-filter-catalog-v1', JSON.stringify({
      savedAt: Date.now(),
      version: '41',
      data: [{ email: 'old@fpt.com', display_name: 'Old KTV' }]
    }));

    const freshCatalog = await sandbox.fetchDashboardCatalog({ includeTechnicians: false, versionHint: '' });
    const freshFilter = await sandbox.fetchDashboardTechnicianFilterCatalog('');
    assert.equal(freshCatalog.devices[0].device_id, 'DEV_AX3000GZV3');
    assert.equal(freshFilter[0].email, 'ktv1@fpt.com');
    assert.equal(requests[0].cache, 'no-store');
    assert.equal(requests[1].cache, 'no-store');
    assert.equal(requests[0].url.includes('v='), false);
    assert.equal(requests[1].url.includes('v='), false);

    const v42Catalog = await sandbox.fetchDashboardCatalog({ includeTechnicians: false, versionHint: '42' });
    const v42Filter = await sandbox.fetchDashboardTechnicianFilterCatalog('42');
    assert.equal(v42Catalog.devices[0].device_id, 'DEV_AX3000GZV3');
    assert.equal(v42Filter[0].email, 'ktv1@fpt.com');
    assert.equal(requests.length, 4);
    assert.equal(requests[2].cache, 'force-cache');
    assert.match(requests[2].url, /[?&]v=42/);
    assert.match(requests[3].url, /[?&]v=42/);

    await sandbox.fetchDashboardCatalog({ includeTechnicians: false, versionHint: '42' });
    await sandbox.fetchDashboardTechnicianFilterCatalog('42');
    assert.equal(requests.length, 4);

    serverDevices = [{ device_id: 'DEV_NEW', device_name: 'New Device' }];
    serverTechnicians = [{ email: 'ktv2@fpt.com', display_name: 'KTV 2' }];
    const v43Catalog = await sandbox.fetchDashboardCatalog({ includeTechnicians: false, versionHint: '43' });
    const v43Filter = await sandbox.fetchDashboardTechnicianFilterCatalog('43');
    assert.equal(requests.length, 6);
    assert.equal(v43Catalog.devices[0].device_id, 'DEV_NEW');
    assert.equal(v43Filter[0].email, 'ktv2@fpt.com');
  }

  console.log('Dashboard loading resilience JS tests passed.');
}

runTests().catch(err => {
  console.error(err);
  process.exit(1);
});
