'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const php = fs.readFileSync(path.join(root, 'api', 'index.php'), 'utf8');
const js = fs.readFileSync(path.join(root, 'dashboard-authen', 'js', 'app.js'), 'utf8');

// Backend contract assertions
assert.match(php, /function dashboard_batch_refresh\(\): void/);
assert.match(php, /\$allowedActions = \['version', 'report', 'all', 'technicians', 'technician-sessions'\];/);
assert.match(php, /count\(\$requests\) > 8/);
assert.match(php, /if \(\$action === 'refresh'\)\s*\{[\s\S]*?dashboard_batch_refresh\(/);
assert.match(php, /if \(!empty\(\$GLOBALS\['respond_capture'\]\)\) \{\s*throw new DashboardCapturedResponse/);
const rethrows = php.match(/catch \(DashboardCapturedResponse \$captured\) \{\s*throw \$captured;/g) || [];
assert.ok(rethrows.length >= 2, 'report and version handlers must rethrow captured responses');

assert.match(php, /function dashboard_prepare_revision_etag\(PDO \$pdo, \?array \$actor = null, \?array \$scope = null\): void/);
assert.match(php, /function etag_matches_if_none_match\(string \$etag, string \$ifNoneMatchHeader\): bool/);
assert.match(php, /function enable_response_etag\(\?string \$preparedEtag = null\): void/);
assert.match(php, /Cache-Control: private, no-cache/);
assert.match(php, /http_response_code\(304\)/);
assert.match(php, /if \(!empty\(\$GLOBALS\['dashboard_skip_etag'\]\)\) \{[\s\S]*?header\('Cache-Control: no-store, private'\);/);

// Frontend contract assertions
assert.match(js, /async function fetchViewRefreshBundle\(view = activeDashboardView\)/);
assert.match(js, /\/dashboard\/refresh\?/);
assert.match(js, /function applyViewRefreshBundle\(bundle\)/);
assert.match(js, /function invalidateActiveViewReportCache\(/);
assert.match(js, /const dashboardViewFreshness = new Map\(\);/);
assert.match(js, /if \(primedRefreshPayloads\.assignments\) \{\s*data = primedRefreshPayloads\.assignments;\s*primedRefreshPayloads\.assignments = null;/);
assert.match(js, /Làm mới gộp không khả dụng; dùng từng yêu cầu riêng\./);
assert.doesNotMatch(js, /primedAssignmentsPayload|dashboardViewLoadedAt/);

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
        append() {},
        appendChild() {},
        prepend() {},
        remove() {},
        replaceChildren() { el.innerHTML = ''; },
        focus() {},
        scrollIntoView() {},
        getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 400, right: 800, bottom: 400 }; }
    };
    return el;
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

function parseBatchRequests(urlStr) {
    const u = new URL(urlStr, 'http://localhost:8080');
    return JSON.parse(u.searchParams.get('requests') || '[]');
}

function bootDashboardSandbox({ search = '?view=overview', fetchImpl }) {
    const elements = new Map();
    [
        'dashboardLoading', 'appPage', 'pageEyebrow', 'pageTitle', 'pageSubtitle',
        'dataSourceLabel', 'dashboardSyncStatus', 'dashboardSyncTitle', 'dashboardSyncDetail',
        'sidebarStatusDot', 'refreshDashboardBtn', 'exportBtn',
        'detailReportHead', 'detailReportBody', 'detailReportFoot', 'detailReportDataQuality',
        'detailReportSessions', 'detailReportRegions', 'detailReportLabs', 'detailReportCompletion',
        'regionUsageChart', 'regionUsageLegend', 'regionUsageInsights', 'regionUsageYear',
        'regionUsageYearLabel', 'regionUsageTooltip', 'regionUsagePeriodNote', 'regionRaceChart',
        'regionRaceSort', 'regionRaceDescription', 'overviewRegionReset', 'overviewMonthlyCard',
        'overviewMonthlyTrend', 'overviewMonthlySummary', 'overviewMonthlyScope', 'overviewMonthlyHeading',
        'classOverviewHead', 'classOverviewBody', 'classOverviewFoot', 'classOverviewScroll',
        'classOverviewEmpty', 'classOverviewCard', 'classDetailCard', 'classMatrixHead',
        'classMatrixBody', 'classMatrixFoot', 'classDeviceProgressList', 'classPersonnelCompleted',
        'classPersonnelRate', 'classPersonnelScope', 'classTableBody', 'classListEmpty',
        'sessionsBody', 'sessionCountBadge', 'learnerTableMeta', 'toastRegion',
        'technicianSummaryBody', 'technicianSummaryMeta', 'technicianSummaryPagination',
        'learnerDetailBody', 'learnerDetailMeta', 'rosterTableBody', 'rosterPagination'
    ].forEach(id => elements.set(id, createMockElement(id)));

    let nowMs = 1_760_000_000_000;
    const NativeDate = Date;
    class MockDate extends NativeDate {
        constructor(...args) {
            super(...(args.length ? args : [nowMs]));
        }
        static now() {
            return nowMs;
        }
    }

    let nextMockTimerId = 1;
    const longTimers = new Map();
    const fakeSetTimeout = (fn, delay = 0, ...args) => {
        if (Number(delay) >= 5000) {
            const id = nextMockTimerId++;
            longTimers.set(id, { fn: () => fn(...args), delay: Number(delay), cleared: false });
            return { __mockTimerId: id, unref() { return this; } };
        }
        const timer = setTimeout(fn, delay, ...args);
        timer?.unref?.();
        return timer;
    };
    const fakeClearTimeout = handle => {
        if (handle && typeof handle === 'object' && handle.__mockTimerId) {
            const entry = longTimers.get(handle.__mockTimerId);
            if (entry) entry.cleared = true;
            longTimers.delete(handle.__mockTimerId);
            return;
        }
        clearTimeout(handle);
    };

    const windowListeners = new Map();
    const windowObj = {
        location: {
            href: `http://localhost:8080/dashboard-authen/${search}`,
            origin: 'http://localhost:8080',
            search,
            replace() {}
        },
        history: { pushState() {} },
        setTimeout: fakeSetTimeout,
        clearTimeout: fakeClearTimeout,
        setInterval: () => 0,
        clearInterval: () => {},
        requestAnimationFrame: fn => fn(),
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
        Date: MockDate,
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
        setTimeout: fakeSetTimeout,
        clearTimeout: fakeClearTimeout,
        setInterval: () => 0,
        clearInterval: () => {},
        requestAnimationFrame: fn => fn(),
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
    vm.runInContext(js, sandbox);
    return {
        sandbox,
        elements,
        advanceMs(delta) { nowMs += delta; },
        fireLongTimers(minDelay = 5000) {
            const fired = [];
            for (const [id, entry] of [...longTimers.entries()]) {
                if (!entry.cleared && entry.delay >= minDelay) {
                    longTimers.delete(id);
                    entry.fn();
                    fired.push(id);
                }
            }
            return fired;
        }
    };
}

function makeReportPayload(sandbox, section, version, marker) {
    const periods = vm.runInContext('getKpiComparisonPeriods()', sandbox);
    return {
        meta: {
            section,
            scope: 'period',
            period_mode: 'month',
            trend_year: null,
            data_version: version,
            period: { from: periods.currentStart, to: periods.currentEnd, label: `${periods.currentStart} - ${periods.currentEnd}` }
        },
        summary: section === 'summary' ? { current: { recorded_practice_count: marker }, previous: {}, lifetime: {} } : null,
        monthly: section === 'trends' ? [{ month: periods.currentStart.slice(0, 7), recorded_practice_count: marker }] : null,
        monthly_regions: section === 'trends' ? [] : null,
        weekly_regions: null,
        daily_regions: null,
        matrix: section === 'matrix' ? { device_groups: [], rows: [], marker } : null
    };
}

async function flushMicrotasks() {
    await new Promise(resolve => setTimeout(resolve, 10));
}

async function runBehavioralTests() {
    // Test A: class_matrix manual refresh uses batched /dashboard/refresh, keeps assignmentsLoaded true, no /dashboard/report
    {
        const calls = [];
        let serverVersion = '10';
        let assignmentName = 'Lớp A1';
        let loadedBeforeBatchResolved = null;
        let sandboxRef = null;
        const batchGate = createDeferred();

        const { sandbox, elements } = bootDashboardSandbox({
            search: '?view=overview',
            fetchImpl: async (url) => {
                const u = String(url);
                calls.push(u);
                if (u.includes('/auth/session')) {
                    return makeJsonResponse({ user: { role: 'ADMIN', is_admin: true, email: 'admin@ftc.local' } });
                }
                if (u.includes('/dashboard/version')) {
                    return makeJsonResponse({ data: { data_version: serverVersion } });
                }
                if (u.includes('/dashboard/catalog')) {
                    return makeJsonResponse({ data: { devices: [], labs: [], technicians: [], technicians_included: true, data_version: serverVersion } });
                }
                if (u.includes('/dashboard/report')) {
                    const sec = new URL(u, 'http://localhost:8080').searchParams.get('section') || 'summary';
                    return makeJsonResponse({ data: makeReportPayload(sandboxRef, sec, serverVersion, 10) });
                }
                if (u.includes('/dashboard/all')) {
                    const includeAssignments = new URL(u, 'http://localhost:8080').searchParams.get('include_assignments') === '1';
                    return makeJsonResponse({
                        data: {
                            data_version: serverVersion,
                            devices: [],
                            labs: [],
                            technicians: [],
                            sessions: [],
                            assignments_available: includeAssignments,
                            assignments: includeAssignments ? [{ assignment_id: 'a1', class_name: assignmentName }] : [],
                            class_memberships: []
                        }
                    });
                }
                if (u.includes('/dashboard/refresh?')) {
                    const reqs = parseBatchRequests(u);
                    loadedBeforeBatchResolved = vm.runInContext('state.assignmentsLoaded', sandboxRef);
                    await batchGate.promise;
                    const results = {};
                    reqs.forEach(item => {
                        if (item.action === 'version') {
                            results[item.key] = { status: 200, body: { data: { data_version: serverVersion } } };
                        } else if (item.action === 'all') {
                            results[item.key] = {
                                status: 200,
                                body: {
                                    data: {
                                        assignments_available: true,
                                        assignments: [{ assignment_id: 'a2', class_name: assignmentName }],
                                        class_memberships: []
                                    }
                                }
                            };
                        }
                    });
                    return makeJsonResponse({ data: { results } });
                }
                return makeJsonResponse({ data: {} });
            }
        });
        sandboxRef = sandbox;
        await vm.runInContext('loadInitialDashboardData()', sandbox);
        await vm.runInContext("switchDashboardView('class_matrix')", sandbox);
        await flushMicrotasks();
        assert.equal(vm.runInContext('state.assignmentsLoaded', sandbox), true);

        calls.length = 0;
        assignmentName = 'Lớp A2-mới';
        const refreshPromise = vm.runInContext('refreshDashboardData({ force: false, announce: true })', sandbox);
        await flushMicrotasks();
        batchGate.resolve();
        await refreshPromise;

        const batchCalls = calls.filter(u => u.includes('/dashboard/refresh?'));
        assert.equal(batchCalls.length, 1, 'class_matrix manual refresh must call /dashboard/refresh once');
        assert.deepEqual(
            parseBatchRequests(batchCalls[0]).map(r => r.action),
            ['version', 'all'],
            'class_matrix batch must include version and all'
        );
        assert.equal(calls.filter(u => u.includes('/dashboard/report')).length, 0, 'class_matrix refresh must not call /dashboard/report');
        assert.equal(loadedBeforeBatchResolved, true, 'state.assignmentsLoaded must stay true while refreshing class_matrix');
        assert.equal(vm.runInContext('trainingAssignments[0]?.className', sandbox), 'Lớp A2-mới');
        assert.equal(elements.get('refreshDashboardBtn').disabled, false);
        assert.equal(vm.runInContext('dashboardRefreshInFlight', sandbox), false);
    }

    // Test B: overview manual refresh when data_version changes '10' -> '11' fetches bundle + catalog without duplicate /dashboard/report
    {
        const calls = [];
        let serverVersion = '10';
        let summaryCount = 10;
        let sandboxRef = null;

        const { sandbox } = bootDashboardSandbox({
            search: '?view=overview',
            fetchImpl: async (url) => {
                const u = String(url);
                calls.push(u);
                if (u.includes('/auth/session')) {
                    return makeJsonResponse({ user: { role: 'ADMIN', is_admin: true, email: 'admin@ftc.local' } });
                }
                if (u.includes('/dashboard/version')) {
                    return makeJsonResponse({ data: { data_version: serverVersion } });
                }
                if (u.includes('/dashboard/catalog')) {
                    return makeJsonResponse({ data: { devices: [], labs: [], technicians: [], technicians_included: true, data_version: serverVersion } });
                }
                if (u.includes('/dashboard/report')) {
                    const sec = new URL(u, 'http://localhost:8080').searchParams.get('section') || 'summary';
                    return makeJsonResponse({ data: makeReportPayload(sandboxRef, sec, serverVersion, summaryCount) });
                }
                if (u.includes('/dashboard/all')) {
                    return makeJsonResponse({
                        data: { data_version: serverVersion, devices: [], labs: [], technicians: [], sessions: [] }
                    });
                }
                if (u.includes('/dashboard/refresh?')) {
                    const reqs = parseBatchRequests(u);
                    const results = {};
                    reqs.forEach(item => {
                        if (item.action === 'version') {
                            results[item.key] = { status: 200, body: { data: { data_version: serverVersion } } };
                        } else if (item.action === 'report') {
                            results[item.key] = {
                                status: 200,
                                body: { data: makeReportPayload(sandboxRef, item.query.section || 'summary', serverVersion, summaryCount) }
                            };
                        }
                    });
                    return makeJsonResponse({ data: { results } });
                }
                return makeJsonResponse({ data: {} });
            }
        });
        sandboxRef = sandbox;
        await vm.runInContext('loadInitialDashboardData()', sandbox);
        await flushMicrotasks();
        assert.equal(vm.runInContext('lastDashboardVersion', sandbox), '10');
        assert.equal(vm.runInContext('dashboardReport?.summary?.current?.recorded_practice_count', sandbox), 10);

        calls.length = 0;
        serverVersion = '11';
        summaryCount = 42;
        await vm.runInContext('refreshDashboardData({ force: false, announce: true })', sandbox);

        assert.equal(calls.filter(u => u.includes('/dashboard/refresh?')).length, 1, 'overview refresh must call /dashboard/refresh once');
        assert.equal(calls.filter(u => u.includes('/dashboard/report')).length, 0, 'overview refresh must not re-fetch /dashboard/report when bundle provided it');
        assert.ok(calls.some(u => u.includes('/dashboard/catalog?') && u.includes('v=11')), 'version change must reload shared /dashboard/catalog data for v=11');
        assert.equal(vm.runInContext('lastDashboardVersion', sandbox), '11');
        assert.equal(vm.runInContext('dashboardReport?.summary?.current?.recorded_practice_count', sandbox), 42);
    }

    // Test C: technicians manual refresh batches version + technicians + technician-sessions, zero report/assignment requests
    {
        const calls = [];
        let batchMarker = 'initial';
        let sandboxRef = null;

        const { sandbox } = bootDashboardSandbox({
            search: '?view=technicians',
            fetchImpl: async (url) => {
                const u = String(url);
                calls.push(u);
                if (u.includes('/auth/session')) {
                    return makeJsonResponse({ user: { role: 'ADMIN', is_admin: true, email: 'admin@ftc.local' } });
                }
                if (u.includes('/dashboard/version')) {
                    return makeJsonResponse({ data: { data_version: '10' } });
                }
                if (u.includes('/dashboard/catalog')) {
                    return makeJsonResponse({ data: { devices: [], labs: [], technicians: [], technicians_included: true, data_version: '10' } });
                }
                if (u.includes('/dashboard/technicians?')) {
                    return makeJsonResponse({
                        data: {
                            items: [{ person_id: 'p1', email: 'ktv1@fpt.com', display_name: 'KTV Initial', total_sessions: 1 }],
                            page: { total: 1, total_sessions: 1, limit: 25 }
                        }
                    });
                }
                if (u.includes('/dashboard/all')) {
                    return makeJsonResponse({ data: { data_version: '10', devices: [], labs: [], technicians: [], sessions: [] } });
                }
                if (u.includes('/dashboard/refresh?')) {
                    const reqs = parseBatchRequests(u);
                    const results = {};
                    reqs.forEach(item => {
                        if (item.action === 'version') {
                            results[item.key] = { status: 200, body: { data: { data_version: '10' } } };
                        } else if (item.action === 'technicians') {
                            results[item.key] = {
                                status: 200,
                                body: {
                                    data: {
                                        items: [{ person_id: 'p1', email: 'ktv1@fpt.com', display_name: `KTV ${batchMarker}`, total_sessions: 5 }],
                                        page: { total: 1, total_sessions: 5, limit: 25 }
                                    }
                                }
                            };
                        } else if (item.action === 'technician-sessions') {
                            results[item.key] = {
                                status: 200,
                                body: {
                                    data: {
                                        sessions: [{ session_id: `sess-${batchMarker}`, started_at: '2026-11-10T08:00:00Z', status: 'completed', learner: 'ktv1@fpt.com' }],
                                        session_page: { has_more: false, next_cursor: '' }
                                    }
                                }
                            };
                        }
                    });
                    return makeJsonResponse({ data: { results } });
                }
                return makeJsonResponse({ data: {} });
            }
        });
        sandboxRef = sandbox;
        vm.runInContext("activeDashboardView = 'technicians';", sandbox);
        await vm.runInContext('loadInitialDashboardData()', sandbox);
        await flushMicrotasks();

        vm.runInContext("state.selectedLearnerPersonId = 'p1'; state.selectedLearner = 'ktv1@fpt.com';", sandbox);
        calls.length = 0;
        batchMarker = 'updated';
        await vm.runInContext('refreshDashboardData({ force: false, announce: true })', sandbox);

        const batchCalls = calls.filter(u => u.includes('/dashboard/refresh?'));
        assert.equal(batchCalls.length, 1);
        assert.deepEqual(
            parseBatchRequests(batchCalls[0]).map(r => r.action),
            ['version', 'technicians', 'technician-sessions']
        );
        assert.equal(calls.filter(u => u.includes('/dashboard/technicians?')).length, 0);
        assert.equal(calls.filter(u => u.includes('/dashboard/technician-sessions?')).length, 0);
        assert.equal(calls.filter(u => u.includes('/dashboard/report')).length, 0);
        assert.equal(calls.filter(u => u.includes('include_assignments=1')).length, 0);
        assert.equal(vm.runInContext('technicianSummaries[0]?.technicianName', sandbox), 'KTV updated');
        assert.equal(vm.runInContext('state.currentLearnerRows[0]?.sessionId', sandbox), 'sess-updated');
    }

    // Test D: fallback when /dashboard/refresh returns 500 clears active cache and falls back cleanly
    {
        const calls = [];
        let reportCount = 10;
        let sandboxRef = null;

        const { sandbox } = bootDashboardSandbox({
            search: '?view=overview',
            fetchImpl: async (url) => {
                const u = String(url);
                calls.push(u);
                if (u.includes('/auth/session')) {
                    return makeJsonResponse({ user: { role: 'ADMIN', is_admin: true, email: 'admin@ftc.local' } });
                }
                if (u.includes('/dashboard/version')) {
                    return makeJsonResponse({ data: { data_version: '10' } });
                }
                if (u.includes('/dashboard/catalog')) {
                    return makeJsonResponse({ data: { devices: [], labs: [], technicians: [], technicians_included: true, data_version: '10' } });
                }
                if (u.includes('/dashboard/report')) {
                    const sec = new URL(u, 'http://localhost:8080').searchParams.get('section') || 'summary';
                    return makeJsonResponse({ data: makeReportPayload(sandboxRef, sec, '10', reportCount) });
                }
                if (u.includes('/dashboard/all')) {
                    return makeJsonResponse({ data: { data_version: '10', devices: [], labs: [], technicians: [], sessions: [] } });
                }
                if (u.includes('/dashboard/refresh?')) {
                    return makeJsonResponse({ error: { message: 'Internal error' } }, 500);
                }
                return makeJsonResponse({ data: {} });
            }
        });
        sandboxRef = sandbox;
        await vm.runInContext('loadInitialDashboardData()', sandbox);
        await flushMicrotasks();

        calls.length = 0;
        reportCount = 77;
        await vm.runInContext('refreshDashboardData({ force: false, announce: true })', sandbox);

        assert.equal(calls.filter(u => u.includes('/dashboard/refresh?')).length, 1);
        assert.equal(calls.filter(u => u.includes('/dashboard/version')).length, 1, 'Fallback must call /dashboard/version');
        assert.ok(calls.some(u => u.includes('/dashboard/report') && u.includes('section=summary')), 'Fallback must re-fetch overview report after clearing cache');
        assert.equal(vm.runInContext('dashboardReport?.summary?.current?.recorded_practice_count', sandbox), 77);
    }

    // Test E: tab switch freshness (<5m -> 0 calls; >5m or version bump -> background revalidation)
    {
        const calls = [];
        let serverVersion = '10';
        let sandboxRef = null;

        const { sandbox, advanceMs } = bootDashboardSandbox({
            search: '?view=overview',
            fetchImpl: async (url) => {
                const u = String(url);
                calls.push(u);
                if (u.includes('/auth/session')) {
                    return makeJsonResponse({ user: { role: 'ADMIN', is_admin: true, email: 'admin@ftc.local' } });
                }
                if (u.includes('/dashboard/version')) {
                    return makeJsonResponse({ data: { data_version: serverVersion } });
                }
                if (u.includes('/dashboard/catalog')) {
                    return makeJsonResponse({ data: { devices: [], labs: [], technicians: [], technicians_included: true, data_version: serverVersion } });
                }
                if (u.includes('/dashboard/report')) {
                    const sec = new URL(u, 'http://localhost:8080').searchParams.get('section') || 'summary';
                    return makeJsonResponse({ data: makeReportPayload(sandboxRef, sec, serverVersion, 10) });
                }
                if (u.includes('/dashboard/all')) {
                    const includeAssignments = new URL(u, 'http://localhost:8080').searchParams.get('include_assignments') === '1';
                    return makeJsonResponse({
                        data: {
                            data_version: serverVersion,
                            devices: [],
                            labs: [],
                            technicians: [],
                            sessions: [],
                            assignments_available: includeAssignments,
                            assignments: includeAssignments ? [{ assignment_id: 'a1', class_name: 'Lớp 1' }] : [],
                            class_memberships: []
                        }
                    });
                }
                if (u.includes('/dashboard/refresh?')) {
                    const reqs = parseBatchRequests(u);
                    const results = {};
                    reqs.forEach(item => {
                        if (item.action === 'version') {
                            results[item.key] = { status: 200, body: { data: { data_version: serverVersion } } };
                        } else if (item.action === 'report') {
                            results[item.key] = {
                                status: 200,
                                body: { data: makeReportPayload(sandboxRef, item.query.section || 'summary', serverVersion, 20) }
                            };
                        } else if (item.action === 'all') {
                            results[item.key] = {
                                status: 200,
                                body: {
                                    data: {
                                        assignments_available: true,
                                        assignments: [{ assignment_id: 'a2', class_name: 'Lớp 2' }],
                                        class_memberships: []
                                    }
                                }
                            };
                        }
                    });
                    return makeJsonResponse({ data: { results } });
                }
                return makeJsonResponse({ data: {} });
            }
        });
        sandboxRef = sandbox;
        await vm.runInContext('loadInitialDashboardData()', sandbox);
        await vm.runInContext("switchDashboardView('class_matrix')", sandbox);
        await flushMicrotasks();
        await vm.runInContext("switchDashboardView('overview')", sandbox);
        await flushMicrotasks();

        // < 5 min, same version -> 0 calls
        advanceMs(60 * 1000);
        calls.length = 0;
        await vm.runInContext("switchDashboardView('class_matrix')", sandbox);
        await flushMicrotasks();
        assert.equal(calls.length, 0, 'Switching to fresh tab (<5m, same version) must make 0 network calls');

        // > 5 min -> background revalidation via /dashboard/refresh
        advanceMs(6 * 60 * 1000);
        calls.length = 0;
        await vm.runInContext("switchDashboardView('overview')", sandbox);
        await flushMicrotasks();
        assert.equal(calls.filter(u => u.includes('/dashboard/refresh?')).length, 1, 'Stale tab (>5m) must revalidate in background');

        // Version bump on overview -> switching back to class_matrix (old version '10' vs '11') revalidates assignments
        serverVersion = '11';
        await vm.runInContext('refreshDashboardData({ force: false, announce: true })', sandbox);
        await flushMicrotasks();
        calls.length = 0;
        await vm.runInContext("switchDashboardView('class_matrix')", sandbox);
        await flushMicrotasks();
        assert.ok(
            calls.some(u => u.includes('/dashboard/all?') && u.includes('include_assignments=1')),
            'class_matrix loaded under older data_version must revalidate on switch'
        );
        assert.equal(vm.runInContext("dashboardViewFreshness.get('class_matrix')?.version", sandbox), '11');

        // Version bump on class_matrix -> switching back to overview (old version '11' vs '12') keeps existing report and triggers background /dashboard/refresh
        serverVersion = '12';
        await vm.runInContext('refreshDashboardData({ force: false, announce: true })', sandbox);
        await flushMicrotasks();
        assert.equal(vm.runInContext('dashboardReport?.meta?.data_version', sandbox), '11');
        calls.length = 0;
        await vm.runInContext("switchDashboardView('overview')", sandbox);
        assert.equal(vm.runInContext('dashboardReport?.meta?.data_version', sandbox), '11', 'Stale tab switch must keep existing data rendered immediately');
        await flushMicrotasks();
        assert.equal(calls.filter(u => u.includes('/dashboard/refresh?')).length, 1, 'Overview loaded under older data_version must revalidate via /dashboard/refresh on switch');
        assert.equal(vm.runInContext("dashboardViewFreshness.get('overview')?.version", sandbox), '12');
    }

    // Test F: 60s watchdog deadline releases button & in-flight state even when network hangs forever
    {
        const hungRefresh = createDeferred();
        let sandboxRef = null;

        const { sandbox, elements, fireLongTimers } = bootDashboardSandbox({
            search: '?view=overview',
            fetchImpl: async (url) => {
                const u = String(url);
                if (u.includes('/auth/session')) {
                    return makeJsonResponse({ user: { role: 'ADMIN', is_admin: true, email: 'admin@ftc.local' } });
                }
                if (u.includes('/dashboard/version')) {
                    return makeJsonResponse({ data: { data_version: '10' } });
                }
                if (u.includes('/dashboard/catalog')) {
                    return makeJsonResponse({ data: { devices: [], labs: [], technicians: [], technicians_included: true, data_version: '10' } });
                }
                if (u.includes('/dashboard/report')) {
                    const sec = new URL(u, 'http://localhost:8080').searchParams.get('section') || 'summary';
                    return makeJsonResponse({ data: makeReportPayload(sandboxRef, sec, '10', 10) });
                }
                if (u.includes('/dashboard/all')) {
                    return makeJsonResponse({ data: { data_version: '10', devices: [], labs: [], technicians: [], sessions: [] } });
                }
                if (u.includes('/dashboard/refresh?')) {
                    return hungRefresh.promise;
                }
                return makeJsonResponse({ data: {} });
            }
        });
        sandboxRef = sandbox;
        await vm.runInContext('loadInitialDashboardData()', sandbox);
        await flushMicrotasks();

        const refreshPromise = vm.runInContext('refreshDashboardData({ force: false, announce: true })', sandbox);
        await flushMicrotasks();
        assert.equal(vm.runInContext('dashboardRefreshInFlight', sandbox), true);
        assert.equal(elements.get('refreshDashboardBtn').disabled, true);

        const fired = fireLongTimers(60_000);
        assert.equal(fired.length, 1, 'Watchdog timer must be scheduled at 60_000ms');
        const result = await refreshPromise;
        assert.equal(result, false);
        assert.equal(vm.runInContext('dashboardRefreshInFlight', sandbox), false, 'Watchdog must release dashboardRefreshInFlight');
        assert.equal(vm.runInContext('refreshButtonBusyCount', sandbox), 0, 'Watchdog must reset refreshButtonBusyCount');
        assert.equal(elements.get('refreshDashboardBtn').disabled, false, 'Watchdog must re-enable #refreshDashboardBtn');

        // Resolving the abandoned fetch later must not corrupt busy count or in-flight state
        hungRefresh.reject(new Error('late network error'));
        await flushMicrotasks();
        assert.equal(vm.runInContext('dashboardRefreshInFlight', sandbox), false);
        assert.equal(vm.runInContext('refreshButtonBusyCount', sandbox), 0);
        assert.equal(elements.get('refreshDashboardBtn').disabled, false);
    }

    console.log('Dashboard batch refresh contract + behavioral tests A-F passed.');
}

runBehavioralTests().catch(err => {
    console.error(err);
    process.exitCode = 1;
});
