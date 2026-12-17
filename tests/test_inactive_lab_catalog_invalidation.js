'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const js = fs.readFileSync(path.join(root, 'dashboard-authen', 'js', 'app.js'), 'utf8');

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

function createStorage(initialEntries = {}) {
    const map = new Map(Object.entries(initialEntries));
    return {
        get length() { return map.size; },
        key(index) { return [...map.keys()][index] ?? null; },
        getItem(k) { return map.has(k) ? map.get(k) : null; },
        setItem(k, v) { map.set(k, String(v)); },
        removeItem(k) { map.delete(k); }
    };
}

function bootDashboardSandbox({ search = '?view=overview', fetchImpl, initialLocalStorage = {} }) {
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

    const nowMs = 1_760_000_000_000;
    const NativeDate = Date;
    class MockDate extends NativeDate {
        constructor(...args) {
            super(...(args.length ? args : [nowMs]));
        }
        static now() {
            return nowMs;
        }
    }

    const storage = createStorage(initialLocalStorage);
    const sessionStorage = createStorage();
    const fakeSetTimeout = (fn, delay = 0, ...args) => {
        if (Number(delay) >= 5000) {
            return { __ignoredLongTimer: true, unref() { return this; } };
        }
        const timer = setTimeout(fn, delay, ...args);
        timer?.unref?.();
        return timer;
    };
    const fakeClearTimeout = handle => {
        if (handle && typeof handle === 'object' && handle.__ignoredLongTimer) return;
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
        localStorage: storage,
        sessionStorage,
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
    return { sandbox, storage, nowMs };
}

function makeReportPayload(sandbox, section, version) {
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
        summary: section === 'summary' ? { current: { recorded_practice_count: 1 }, previous: {}, lifetime: {} } : null,
        monthly: section === 'trends' ? [] : null,
        monthly_regions: section === 'trends' ? [] : null,
        weekly_regions: null,
        daily_regions: null,
        matrix: section === 'matrix' ? { device_groups: [], rows: [] } : null
    };
}

async function flushMicrotasks() {
    await new Promise(resolve => setTimeout(resolve, 15));
}

async function runTests() {
    const suffix = 'u-admin|ADMIN|ALL';
    const coreKey = `ftc-dashboard-catalog-core-v3:${suffix}`;
    const fullKey = `ftc-dashboard-catalog-full-v3:${suffix}`;
    const techFilterKey = `ftc-dashboard-technician-filter-catalog-v2:${suffix}`;
    const savedAt = 1_760_000_000_000 - 60_000;

    const oldCatalogData = {
        devices: [{ device_id: 'DEV_1', model: 'M1', device_name: 'Device 1' }],
        labs: [
            { lab_id: 'LAB_1', lab_name: 'Lab Active', device_id: 'DEV_1' },
            { lab_id: 'LAB_INACTIVE', lab_name: 'Lab Deactivated', device_id: 'DEV_1' }
        ],
        technicians: [],
        technicians_included: false,
        data_version: '10'
    };

    const newCatalogData = {
        devices: [{ device_id: 'DEV_1', model: 'M1', device_name: 'Device 1' }],
        labs: [
            { lab_id: 'LAB_1', lab_name: 'Lab Active', device_id: 'DEV_1' }
        ],
        technicians: [],
        technicians_included: false,
        data_version: '11'
    };

    // Case 1: Initial reload after DB edit bumps dashboard_revision_seq (10 -> 11)
    {
        const fetchCalls = [];
        let sandboxRef = null;
        const { sandbox, storage } = bootDashboardSandbox({
            search: '?view=overview',
            initialLocalStorage: {
                [coreKey]: JSON.stringify({ savedAt, version: '10', data: oldCatalogData }),
                [fullKey]: JSON.stringify({ savedAt, version: '10', data: { ...oldCatalogData, technicians_included: true } }),
                [techFilterKey]: JSON.stringify({ savedAt, version: '10', data: [{ email: 'a@ftc.local', displayName: 'A' }] })
            },
            fetchImpl: async (url, options = {}) => {
                const u = String(url);
                fetchCalls.push({ url: u, options });
                if (u.includes('/auth/session')) {
                    return makeJsonResponse({ user: { user_id: 'u-admin', role: 'ADMIN', is_admin: true, email: 'admin@ftc.local' } });
                }
                if (u.includes('/roster/regions')) {
                    return makeJsonResponse({ data: { items: [] } });
                }
                if (u.includes('/dashboard/report')) {
                    const sec = new URL(u, 'http://localhost:8080').searchParams.get('section') || 'summary';
                    return makeJsonResponse({ data: makeReportPayload(sandboxRef, sec, '11') });
                }
                if (u.includes('/dashboard/catalog')) {
                    return makeJsonResponse({ data: newCatalogData });
                }
                if (u.includes('/dashboard/all')) {
                    return makeJsonResponse({ data: { data_version: '11', sessions: [] } });
                }
                return makeJsonResponse({ data: {} });
            }
        });
        sandboxRef = sandbox;

        await vm.runInContext('loadInitialDashboardData()', sandbox);
        await flushMicrotasks();

        const catalogRequests = fetchCalls.filter(c => c.url.includes('/dashboard/catalog'));
        assert.equal(catalogRequests.length, 1, 'Reload after DB version bump must re-fetch /dashboard/catalog');
        assert.ok(catalogRequests[0].url.includes('v=11'), 'Catalog re-fetch must use authoritative version v=11');
        assert.equal(storage.getItem(fullKey), null, 'Stale full catalog cache must be cleared');
        assert.equal(storage.getItem(techFilterKey), null, 'Stale technician filter catalog cache must be cleared');

        const updatedCore = JSON.parse(storage.getItem(coreKey));
        assert.equal(updatedCore.version, '11');
        assert.deepEqual(updatedCore.data.labs.map(l => l.lab_id), ['LAB_1']);

        const deviceCatalog = vm.runInContext('deviceCatalog', sandbox);
        assert.deepEqual(Array.from(deviceCatalog[0].labs), ['Lab Active'], 'Inactive lab must be gone from rendered deviceCatalog');
    }

    // Case 2: Unchanged dashboard_revision_seq (11 == 11) reuses localStorage without network /dashboard/catalog call
    {
        const fetchCalls = [];
        let sandboxRef = null;
        const { sandbox } = bootDashboardSandbox({
            search: '?view=overview',
            initialLocalStorage: {
                [coreKey]: JSON.stringify({ savedAt, version: '11', data: newCatalogData })
            },
            fetchImpl: async (url) => {
                const u = String(url);
                fetchCalls.push(u);
                if (u.includes('/auth/session')) {
                    return makeJsonResponse({ user: { user_id: 'u-admin', role: 'ADMIN', is_admin: true, email: 'admin@ftc.local' } });
                }
                if (u.includes('/roster/regions')) {
                    return makeJsonResponse({ data: { items: [] } });
                }
                if (u.includes('/dashboard/report')) {
                    const sec = new URL(u, 'http://localhost:8080').searchParams.get('section') || 'summary';
                    return makeJsonResponse({ data: makeReportPayload(sandboxRef, sec, '11') });
                }
                if (u.includes('/dashboard/all')) {
                    return makeJsonResponse({ data: { data_version: '11', sessions: [] } });
                }
                return makeJsonResponse({ data: {} });
            }
        });
        sandboxRef = sandbox;

        await vm.runInContext('loadInitialDashboardData()', sandbox);
        await flushMicrotasks();

        const catalogRequests = fetchCalls.filter(u => u.includes('/dashboard/catalog'));
        assert.equal(catalogRequests.length, 0, 'Unchanged version must reuse localStorage catalog without network call');
        const deviceCatalog = vm.runInContext('deviceCatalog', sandbox);
        assert.deepEqual(Array.from(deviceCatalog[0].labs), ['Lab Active']);
    }

    // Case 3: Live refresh when dashboard_revision_seq bumps (11 -> 12) clears stale caches and updates labs
    {
        let serverVersion = '11';
        let serverLabs = [
            { lab_id: 'LAB_1', lab_name: 'Lab Active', device_id: 'DEV_1' },
            { lab_id: 'LAB_2', lab_name: 'Lab To Deactivate', device_id: 'DEV_1' }
        ];
        const fetchCalls = [];
        let sandboxRef = null;
        const { sandbox, storage } = bootDashboardSandbox({
            search: '?view=overview',
            fetchImpl: async (url) => {
                const u = String(url);
                fetchCalls.push(u);
                if (u.includes('/auth/session')) {
                    return makeJsonResponse({ user: { user_id: 'u-admin', role: 'ADMIN', is_admin: true, email: 'admin@ftc.local' } });
                }
                if (u.includes('/roster/regions')) {
                    return makeJsonResponse({ data: { items: [] } });
                }
                if (u.includes('/dashboard/version')) {
                    return makeJsonResponse({ data: { data_version: serverVersion } });
                }
                if (u.includes('/dashboard/report')) {
                    const sec = new URL(u, 'http://localhost:8080').searchParams.get('section') || 'summary';
                    return makeJsonResponse({ data: makeReportPayload(sandboxRef, sec, serverVersion) });
                }
                if (u.includes('/dashboard/catalog')) {
                    return makeJsonResponse({
                        data: {
                            devices: [{ device_id: 'DEV_1', model: 'M1', device_name: 'Device 1' }],
                            labs: serverLabs,
                            technicians: [],
                            technicians_included: false,
                            data_version: serverVersion
                        }
                    });
                }
                if (u.includes('/dashboard/refresh?')) {
                    const reqs = JSON.parse(new URL(u, 'http://localhost:8080').searchParams.get('requests') || '[]');
                    const results = {};
                    reqs.forEach(item => {
                        if (item.action === 'version') {
                            results[item.key] = { status: 200, body: { data: { data_version: serverVersion } } };
                        } else if (item.action === 'report') {
                            results[item.key] = { status: 200, body: { data: makeReportPayload(sandboxRef, item.query?.section || 'summary', serverVersion) } };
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

        // Populate extra catalog keys at version 11
        storage.setItem(fullKey, JSON.stringify({ savedAt, version: '11', data: { devices: [], labs: serverLabs, technicians: [], technicians_included: true } }));
        storage.setItem(techFilterKey, JSON.stringify({ savedAt, version: '11', data: [] }));
        assert.deepEqual(Array.from(vm.runInContext('deviceCatalog[0].labs', sandbox)), ['Lab Active', 'Lab To Deactivate']);

        // Simulate direct DB edit deactivating LAB_2 -> dashboard_revision_seq bumps to 12
        serverVersion = '12';
        serverLabs = [{ lab_id: 'LAB_1', lab_name: 'Lab Active', device_id: 'DEV_1' }];

        await vm.runInContext('refreshDashboardData({ force: false, announce: true })', sandbox);
        await flushMicrotasks();

        assert.equal(storage.getItem(fullKey), null, 'Live version change must purge full catalog cache');
        assert.equal(storage.getItem(techFilterKey), null, 'Live version change must purge technician filter cache');
        const refreshedCore = JSON.parse(storage.getItem(coreKey));
        assert.equal(refreshedCore.version, '12');
        assert.deepEqual(refreshedCore.data.labs.map(l => l.lab_id), ['LAB_1']);
        assert.deepEqual(Array.from(vm.runInContext('deviceCatalog[0].labs', sandbox)), ['Lab Active']);
    }

    console.log('Inactive lab catalog invalidation JS tests passed.');
}

runTests().catch(err => {
    console.error(err);
    process.exitCode = 1;
});
