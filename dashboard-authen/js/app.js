const API_BASE_URL = '/api/index.php';

let sessions = [];
let deviceCatalog = [];
let technicianCatalog = [];
let trainingAssignments = [];
let classMemberships = [];
let dashboardReport = null;
const dashboardReportsByView = {
    overview: null,
    analytics: null
};
let technicianByIdentity = new Map();
let technicianCatalogAuthoritative = false;
let instructorSearchTimer = null;
let reportExportReturnFocus = null;
let reportExportBusy = false;
let activeToastTimer = null;
let rosterEditReturnFocus = null;
let dashboardLoadRequest = null;
let deviceSubModalReturnFocus = null;
let learnerDetailReturnIdentity = '';
let dashboardSessionHeartbeatInterval = null;
let dashboardSessionHeartbeatRequest = null;
let dashboardSessionsRequest = null;
let technicianSummaries = [];
let technicianSummaryRequest = null;
let technicianDetailRequest = null;
let technicianExportSessions = null;
let technicianCatalogRequest = null;
let technicianFilterCatalog = [];
let technicianFilterCatalogRequest = null;
const dashboardReportCache = new Map();
const dashboardReportRequests = new Map();
// One-shot payloads delivered by the batched /dashboard/refresh request.
let primedRefreshPayloads = {
    assignments: null,
    technicians: null,
    technicianHistory: null,
    sessions: null
};
function clearPrimedRefreshPayloads() {
    primedRefreshPayloads = {
        assignments: null,
        technicians: null,
        technicianHistory: null,
        sessions: null
    };
}
let dashboardReportLoadingView = '';
let classEditorOpenInFlight = false;

async function fetchWithTimeout(url, options = {}, timeoutMs = 25_000) {
    if (options.signal) {
        const externalSignal = options.signal;
        const controller = new AbortController();
        const onExternalAbort = () => controller.abort();
        if (externalSignal.aborted) {
            controller.abort();
        } else {
            externalSignal.addEventListener('abort', onExternalAbort, { once: true });
        }
        const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
        try {
            return await fetch(url, { ...options, signal: controller.signal });
        } finally {
            window.clearTimeout(timeoutId);
            externalSignal.removeEventListener('abort', onExternalAbort);
        }
    }
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(url, { ...options, signal: controller.signal });
    } finally {
        window.clearTimeout(timeoutId);
    }
}

async function readResponseJson(response, timeoutMs = 20_000) {
    let timerId = 0;
    const timeoutPromise = new Promise((_, reject) => {
        timerId = window.setTimeout(() => {
            const err = new Error('Hết thời gian đọc phản hồi từ máy chủ.');
            err.name = 'AbortError';
            reject(err);
        }, timeoutMs);
    });
    try {
        return await Promise.race([response.json(), timeoutPromise]);
    } finally {
        window.clearTimeout(timerId);
    }
}

function isOverviewTrendsLoading() {
    return state.dashboardReportDetailsLoading
        || (state.dashboardReportStatus === 'loading'
            && (!dashboardReportLoadingView || dashboardReportLoadingView === 'overview'));
}

const DASHBOARD_SESSION_HEARTBEAT_INTERVAL_MS = 20 * 60 * 1000;
const SESSION_HEARTBEAT_LAST_SUCCESS_KEY = 'ftc-session-heartbeat-last-success-v1';
const SESSION_HEARTBEAT_LEASE_KEY = 'ftc-session-heartbeat-lease-v1';
const SESSION_HEARTBEAT_LEASE_MS = 30 * 1000;
const dashboardSessionHeartbeatOwner = globalThis.crypto?.randomUUID?.()
    || `dashboard-${Date.now()}-${Math.random().toString(36).slice(2)}`;

const formatNumber = new Intl.NumberFormat('vi-VN');
const LEARNER_TABLE_PAGE_SIZE = 4;
const LEARNER_HISTORY_PAGE_SIZE = 6;

const now = new Date();
const currentMonthFirst = new Date(now.getFullYear(), now.getMonth(), 1);
const fmtDate = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const state = {
    currentUser: null,
    isAdmin: false,
    isDeveloper: false,
    canExportReports: false,
    permissions: {},
    scopeSummary: null,
    startDate: fmtDate(currentMonthFirst),
    endDate: fmtDate(now),
    overviewStartDate: fmtDate(currentMonthFirst),
    overviewEndDate: fmtDate(now),
    overviewPeriodMode: 'month',
    overviewViewMode: 'month',
    selectedWeekMonday: '',
    tempStartDate: '',
    tempEndDate: '',
    calendarMonth: new Date(now.getFullYear(), now.getMonth(), 1),

    hourlyStartDate: '',
    hourlyEndDate: '',
    hourlyTempStartDate: '',
    hourlyTempEndDate: '',
    hourlyCalendarMonth: new Date(now.getFullYear(), now.getMonth(), 1),
    hourlyCalendarFocusDate: fmtDate(now),

    selectedLearner: '',

    // Real-time table filters & sort
    realtimeTimeSortDir: 'desc',
    realtimeSelectedKtvs: new Set(),
    realtimeSelectedModes: new Set(['Thực hành', 'Hướng dẫn']),
    realtimeSelectedDevices: new Set(),
    realtimeSelectedStatuses: new Set(['Đạt', 'Chưa đạt', 'Chưa có kết quả', 'Không đánh giá']),
    realtimeSearchKtv: '',
    realtimeSearchDevice: '',
    realtimeSearchLab: '',
    realtimePage: 1,
    realtimeSelectedLabs: new Set(),
    realtimeLabsTouched: false,

    // Instructor class progress workspace
    instructorClasses: [],
    instructorClassesLoaded: false,
    instructorActiveClassId: '',
    instructorSelectedDevices: null,
    instructorSearchKtv: '',
    instructorCompletionFilter: 'all',
    instructorImportMembers: [],
    instructorImportFileName: '',
    instructorWorkspaceBound: false,
    assignmentsLoaded: false,
    assignmentsLoading: false,

    // Class Matrix state
    classMatrixSelectedClass: '',
    classMatrixSelectedDevices: null,
    classOverviewSearch: '',
    classOverviewSelectedClasses: null,
    classMatrixKtvSearch: '',
    classMatrixSelectedKtvs: null,
    classMatrixProgressFilter: null,
    classMatrixPersonnelSort: 'name_asc',
    classMatrixPersonnelSortDirection: 'asc',
    classMatrixDeviceStatSearch: '',
    classMatrixDeviceStatSort: 'completed_desc',
    classOverviewSort: 'name',
    classOverviewSortDirection: 'asc',

    // Learner table filters & sort
    learnerSelectedKtvs: new Set(),
    learnerSelectedDevices: new Set(),
    learnerSelectedLabs: new Set(),
    learnerSearchKtv: '',
    learnerSelectedEmails: new Set(),
    learnerEmailsTouched: false,
    learnerSelectedRegions: new Set(),
    learnerRegionsTouched: false,
    learnerTablePage: 1,
    learnerDetailPage: 1,
    sessionsSort: { key: 'lastDateTimeMs', direction: 'desc' },
    technicianSummaryLoaded: false,
    technicianSummaryLoading: false,
    technicianSummaryTotal: 0,
    technicianSummarySessionTotal: 0,
    technicianSummaryPageSize: 25,
    technicianSummaryFrom: '',
    technicianSummaryTo: '',
    selectedLearnerPersonId: '',
    selectedLearnerTotalSessions: 0,
    selectedLearnerHistoryHasMore: false,
    selectedLearnerHistoryCursor: '',
    selectedLearnerHistoryLoading: false,

    // Learner Detail popup filters & sort
    detailTimeSortDir: 'desc',
    detailDurationSortDir: 'desc',
    detailSortKey: 'time',
    detailSelectedModes: new Set(['Thực hành', 'Hướng dẫn']),
    detailSelectedDevices: new Set(),
    detailDevicesTouched: false,
    detailSelectedStatuses: new Set(['Đạt', 'Chưa đạt', 'Chưa có kết quả', 'Không đánh giá']),
    detailSearchDevice: '',
    detailSelectedLabs: new Set(),
    detailLabsTouched: false,
    detailSearchLab: '',

    detailReportExpandedRegions: new Set(['TDDT', 'TNMT']),
    branchMatrixRegionCode: '',
    branchMatrixUnitCode: '',
    regionUsageYear: now.getFullYear(),
    regionRaceSort: 'practice_desc',
    overviewSelectedRegion: '',
    overviewMonthlyExpanded: false,
    branchReportPeriodType: 'month',
    branchReportPeriodValue: now.getMonth() + 1,
    branchReportYear: now.getFullYear(),

    filtersBound: false,
    popoversInitialized: false,
    dataSourceLabel: 'Đang đồng bộ dữ liệu vận hành',
    dashboardDataLoaded: false,
    dashboardReportStatus: 'loading',
    dashboardReportDetailsLoading: false,
    technicianCatalogLoaded: false,
    technicianCatalogLoading: false,
    technicianFilterCatalogLoaded: false,
    lastSuccessfulRefreshAt: null,
    sessionHistoryDays: null,
    sessionHistoryFrom: '',
    sessionHistoryTo: '',
    sessionHistoryHasMore: false,
    sessionHistoryLoaded: false,

    // Roster (Quản lý KTV) — Admin
    rosterTab: 'list',
    rosterItems: [],
    rosterRegions: [],
    rosterRegionsLoaded: false,
    rosterStats: null,
    rosterMetaLoaded: false,
    rosterMetaRequest: null,
    rosterFacetRenderToken: 0,
    rosterPage: 1,
    rosterTotal: 0,
    rosterKtvScope: 'reportable',
    rosterStatusFilter: ['active'],
    rosterColumnFilters: {
        employeeId: null,
        name: null,
        email: null,
        jobTitle: null,
        region: null,
        branch: null,
        className: null
    },
    rosterFilterFacets: {
        employeeIds: [],
        names: [],
        emails: [],
        jobTitles: [],
        regions: [],
        branches: [],
        classes: []
    },
    rosterHistoryItems: [],
    rosterPreviewData: null,
    rosterImportFile: null,
    rosterImportBatchId: '',
    rosterImportBusy: false,
    rosterLoaded: false,
    rosterHistoryLoaded: false,
    rosterEditEmployeeId: '',
    rosterInitialized: false,
    rosterRequestSequence: 0,
    rosterHistoryRequestSequence: 0,

    // Training class registration and assignment management
    classTab: 'list',
    classItems: [],
    classCatalog: { members: [], devices: [] },
    classSelectedMembers: new Set(),
    classPendingMembers: new Map(),
    classSelectedDevices: new Set(),
    classMemberSearch: '',
    classEditingId: '',
    classEditingUpdatedAt: '',
    classLoaded: false,
    classCatalogLoaded: false,
    classInitialized: false,
    classMemberImportFile: null,
    classMemberImportPreview: null,
    classMemberImportBusy: false,
    classFinalPreviewReady: false,
    classSortKey: 'startDate',
    classSortDirection: 'desc',
    classCodeFilter: null,
    classNameFilter: null,
    classStatusFilter: null,

    // Danh bạ Admin Chi nhánh (SuperAdmin / Admin / Admin FTC)
    directoryTab: 'list',
    directoryItems: [],
    directoryBranches: [],
    directoryStats: { total: 0, active: 0, inactive: 0, branch_count: 0 },
    directoryTotal: 0,
    directoryPage: 1,
    directoryPageSize: 50,
    directorySearch: '',
    directoryBranchFilter: '',
    directoryStatusFilter: '',
    directorySourceFilter: '',
    directoryStorageMode: 'postgres',
    directoryCanEdit: false,
    directoryLoaded: false,
    directoryInitialized: false,
    directoryImportFile: null,
    directoryPreviewData: null,
    directoryImportBusy: false,
    directoryRequestSequence: 0,
    directoryEditId: '',
};

const els = {
    sessionsBody: document.getElementById('sessionsBody'),
    learnerTableMeta: document.getElementById('learnerTableMeta'),
    detailReportHead: document.getElementById('detailReportHead'),
    detailReportBody: document.getElementById('detailReportBody'),
    detailReportFoot: document.getElementById('detailReportFoot'),
    branchMatrixCard: document.getElementById('branchMatrixCard'),
    branchMatrixTitle: document.getElementById('branchMatrixTitle'),
    branchMatrixHead: document.getElementById('branchMatrixHead'),
    branchMatrixBody: document.getElementById('branchMatrixBody'),
    branchMatrixFoot: document.getElementById('branchMatrixFoot'),
    branchKtvMatrixCard: document.getElementById('branchKtvMatrixCard'),
    branchKtvMatrixTitle: document.getElementById('branchKtvMatrixTitle'),
    branchKtvMatrixHead: document.getElementById('branchKtvMatrixHead'),
    branchKtvMatrixBody: document.getElementById('branchKtvMatrixBody'),
    branchKtvMatrixFoot: document.getElementById('branchKtvMatrixFoot'),
    sessionCountBadge: document.getElementById('sessionCountBadge'),
    learnerDetailCard: document.getElementById('learnerDetailCard'),
    learnerDetailTitle: document.getElementById('learnerDetailTitle'),
    learnerDetailSubtitle: document.getElementById('learnerDetailSubtitle'),
    detailTotalSessions: document.getElementById('detailTotalSessions'),
    detailTotalSessionsSub: document.getElementById('detailTotalSessionsSub'),
    detailUniqueLabs: document.getElementById('detailUniqueLabs'),
    detailUniqueDevices: document.getElementById('detailUniqueDevices'),
    detailLastTime: document.getElementById('detailLastTime'),
    learnerHistoryBody: document.getElementById('learnerHistoryBody'),
    learnerHistoryMeta: document.getElementById('learnerHistoryMeta'),
    learnerDetailClose: document.getElementById('learnerDetailClose')
};

function parseDate(value) {
    if (!value) return new Date(0);
    if (value instanceof Date) return isNaN(value.getTime()) ? new Date(0) : value;
    const str = String(value).trim();
    if (str.includes('-')) {
        const parts = str.split('T')[0].split('-').map(Number);
        if (parts.length === 3 && !parts.some(isNaN)) {
            return new Date(parts[0], parts[1] - 1, parts[2]);
        }
    }
    if (str.includes('/')) {
        const parts = str.split('/');
        if (parts.length === 3) {
            if (parts[0].length === 4) {
                return new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
            }
            return new Date(Number(parts[2]), Number(parts[1]) - 1, Number(parts[0]));
        }
    }
    const d = new Date(str);
    return isNaN(d.getTime()) ? new Date(0) : d;
}

function toDateKey(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function getMonthBounds(monthValue) {
    const match = /^(\d{4})-(\d{2})$/.exec(monthValue || '');
    if (!match) return null;
    const year = Number(match[1]);
    const monthIndex = Number(match[2]) - 1;
    if (monthIndex < 0 || monthIndex > 11) return null;
    return {
        start: toDateKey(new Date(year, monthIndex, 1)),
        end: toDateKey(new Date(year, monthIndex + 1, 0)),
        year,
        monthIndex
    };
}

function isFullCalendarMonth(startValue, endValue) {
    if (!startValue || !endValue) return false;
    const start = parseDate(startValue);
    const end = parseDate(endValue);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return false;
    return start.getDate() === 1
        && start.getFullYear() === end.getFullYear()
        && start.getMonth() === end.getMonth()
        && end.getDate() === new Date(end.getFullYear(), end.getMonth() + 1, 0).getDate();
}

function isFullCalendarMonthRange(startValue, endValue) {
    if (!startValue || !endValue) return false;
    const start = parseDate(startValue);
    const end = parseDate(endValue);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return false;
    return start.getDate() === 1
        && end.getDate() === new Date(end.getFullYear(), end.getMonth() + 1, 0).getDate();
}

function getWeekBounds(dateValue) {
    const date = parseDate(dateValue);
    if (Number.isNaN(date.getTime()) || date.getTime() === 0) return null;
    const mondayOffset = (date.getDay() + 6) % 7;
    const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate() - mondayOffset);
    const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
    return {
        start: toDateKey(monday),
        end: toDateKey(sunday),
        monday,
        sunday,
        year: monday.getFullYear()
    };
}

function isFullCalendarWeek(startValue, endValue) {
    if (!startValue || !endValue) return false;
    const bounds = getWeekBounds(startValue);
    if (!bounds) return false;
    return bounds.start === startValue && bounds.end === endValue;
}

function formatDayMonthShort(dateValue) {
    const date = parseDate(dateValue);
    if (Number.isNaN(date.getTime()) || date.getTime() === 0) return '—';
    return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function formatDayFull(dateValue) {
    const date = parseDate(dateValue);
    if (Number.isNaN(date.getTime()) || date.getTime() === 0) return '—';
    return `${formatDayMonthShort(date)}/${date.getFullYear()}`;
}

function formatWeekRangeLabel(startValue, endValue, referenceYear = new Date().getFullYear()) {
    const start = parseDate(startValue);
    const end = parseDate(endValue);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return '—';
    const range = `${formatDayMonthShort(start)} - ${formatDayMonthShort(end)}`;
    if (start.getFullYear() !== referenceYear && end.getFullYear() !== referenceYear) {
        return `${range}/${end.getFullYear()}`;
    }
    return range;
}

function getRelativeWeekOffset(startValue, endValue, referenceDate = new Date()) {
    if (!isFullCalendarWeek(startValue, endValue)) return null;
    const currentWeek = getWeekBounds(referenceDate);
    const selectedWeek = getWeekBounds(startValue);
    if (!currentWeek || !selectedWeek) return null;
    const diffDays = Math.round((currentWeek.monday.getTime() - selectedWeek.monday.getTime()) / 86400000);
    if (diffDays % 7 !== 0) return null;
    return diffDays / 7;
}

function getRelativeWeekDisplayLabel(startValue, endValue, { lowercase = false, referenceDate = new Date() } = {}) {
    const offset = getRelativeWeekOffset(startValue, endValue, referenceDate);
    const range = formatWeekRangeLabel(startValue, endValue, referenceDate.getFullYear());
    if (offset === 0) return `${lowercase ? 'tuần này' : 'Tuần này'} (${range})`;
    if (offset === 1) return `${lowercase ? 'tuần trước' : 'Tuần trước'} (${range})`;
    if (offset === 2) return `2 tuần trước (${range})`;
    return `${lowercase ? 'tuần' : 'Tuần'} (${range})`;
}

function getOverviewActiveMode() {
    if (state.overviewPeriodMode === 'day') return 'day';
    if (state.overviewViewMode === 'week' || state.overviewPeriodMode === 'week') return 'week';
    return 'month';
}

function getOverviewActiveRange() {
    const start = state.overviewStartDate || state.startDate;
    const end = state.overviewEndDate || state.endDate || start;
    return {
        start,
        end,
        mode: getOverviewActiveMode()
    };
}

function syncOverviewPeriodCopy() {
    const { start, end, mode } = getOverviewActiveRange();
    const isWeekMode = mode === 'week' && (state.overviewViewMode === 'week' || isFullCalendarWeek(start, end));
    const isDayMode = mode === 'day';
    const isSingleDay = isDayMode && Boolean(start) && start === end;
    const isMultiMonth = !isDayMode && !isWeekMode && isFullCalendarMonthRange(start, end) && !isFullCalendarMonth(start, end);
    const unitWord = isSingleDay
        ? 'ngày'
        : (isDayMode
            ? 'khoảng thời gian'
            : (isWeekMode ? 'tuần' : (isMultiMonth ? 'giai đoạn' : 'tháng')));
    const trendUnit = isDayMode
        ? 'theo ngày'
        : (isWeekMode ? 'theo ngày trong tuần' : 'theo tháng');
    const drilldownHintText = isDayMode
        ? 'Xem theo ngày'
        : (isWeekMode ? 'Xem theo tuần' : 'Xem theo tháng');
    const activityTitle = document.getElementById('activityKpiGroupTitle');
    if (activityTitle) activityTitle.textContent = `Hoạt động trong ${unitWord}`;
    const guideLabel = document.getElementById('kpiGuideSessionsLabel');
    if (guideLabel) guideLabel.textContent = `Lượt hướng dẫn trong ${unitWord}`;
    const learnersLabel = document.getElementById('kpiLearnersLabel');
    if (learnersLabel) learnersLabel.textContent = `KTV thực hành trong ${unitWord}`;
    const learnersCard = document.getElementById('kpiLearnersCard');
    if (learnersCard) {
        learnersCard.setAttribute('title', `Số lượng KTV có ít nhất 1 lượt thực hành ghi nhận trong ${unitWord}`);
    }
    const drilldownBtn = document.getElementById('overviewSessionsDrilldown');
    if (drilldownBtn) {
        drilldownBtn.setAttribute('title', `Xem biểu đồ lượt thực hành ${trendUnit}`);
    }
    const drilldownHint = document.getElementById('overviewSessionsDrilldownHint');
    if (drilldownHint) drilldownHint.textContent = drilldownHintText;
    const sectionSubtitle = document.getElementById('overviewSectionSubtitle');
    if (sectionSubtitle) {
        sectionSubtitle.textContent = `Hoạt động và kết quả trong ${unitWord} báo cáo đang chọn.`;
    }
    const regionUsageNote = document.getElementById('regionUsageNote');
    if (regionUsageNote) {
        regionUsageNote.textContent = `Chọn tên khu vực để mở xu hướng lượt thực hành ${trendUnit} tương ứng.`;
    }
    const regionRaceNote = document.getElementById('regionRaceNote');
    if (regionRaceNote) {
        regionRaceNote.textContent = `Bấm một khu vực để xem chi tiết ${trendUnit}.`;
    }
    if (typeof activeDashboardView !== 'undefined' && activeDashboardView === 'overview') {
        const pageSubtitle = document.getElementById('pageSubtitle');
        if (pageSubtitle) pageSubtitle.textContent = `Trong ${unitWord} báo cáo đã chọn`;
    }
}

function formatDate(value) {
    if (!value) return 'Chưa chọn';
    return parseDate(value).toLocaleDateString('vi-VN');
}

function formatDateTime(dateValue, timeValue) {
    if (!dateValue) return 'Chưa chọn';
    const dateFormatted = parseDate(dateValue).toLocaleDateString('vi-VN');
    return timeValue ? `${dateFormatted} ${timeValue}` : dateFormatted;
}

function escapeHTML(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;'
    }[char]));
}

function safeStorageGet(key) {
    try {
        return window.localStorage.getItem(key);
    } catch (error) {
        return null;
    }
}

function safeStorageSet(key, value) {
    try {
        window.localStorage.setItem(key, value);
    } catch (error) {
        // Storage có thể bị vô hiệu hóa bởi chính sách trình duyệt; giao diện vẫn hoạt động bình thường.
    }
}

function showToast(message, type = 'info', duration = 4200) {
    const region = document.getElementById('toastRegion');
    if (!region || !message) return;
    window.clearTimeout(activeToastTimer);
    region.setAttribute('aria-live', type === 'error' ? 'assertive' : 'polite');

    const toast = document.createElement('div');
    toast.className = `dashboard-toast is-${type}`;
    toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
    const icon = document.createElement('span');
    icon.className = 'dashboard-toast-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = type === 'success' ? '✓' : (type === 'error' ? '!' : 'i');
    const copy = document.createElement('span');
    copy.className = 'dashboard-toast-copy';
    copy.textContent = message;
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'dashboard-toast-close';
    close.setAttribute('aria-label', 'Đóng thông báo');
    close.textContent = '×';
    close.addEventListener('click', () => toast.remove());
    toast.append(icon, copy, close);
    region.replaceChildren(toast);

    requestAnimationFrame(() => toast.classList.add('is-visible'));
    activeToastTimer = window.setTimeout(() => {
        toast.classList.remove('is-visible');
        window.setTimeout(() => toast.remove(), 180);
    }, duration);
}

function getFocusableElements(container) {
    if (!container) return [];
    return [...container.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )].filter(element => !element.hidden && element.offsetParent !== null);
}

function trapDialogFocus(event, container) {
    if (event.key !== 'Tab' || !container) return;
    const focusable = getFocusableElements(container);
    if (!focusable.length) {
        event.preventDefault();
        container.focus();
        return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
    }
}

function getStatusClass(status) {
    if (status === 'Đạt' || status === 'Hoàn thành') return 'status-done';
    if (status === 'Chưa đạt') return 'status-risk';
    if (status === 'Chưa có kết quả') return 'status-running';
    if (status === 'Không đánh giá') return 'status-ungraded';
    return 'status-notstarted';
}

function formatCompactList(values, limit = 2) {
    const sorted = [...values].sort((a, b) => a.localeCompare(b, 'vi'));
    const visible = sorted.slice(0, limit).join(', ');
    return sorted.length > limit ? `${visible} +${sorted.length - limit}` : visible;
}

function sessionTimestampMs(item) {
    const base = item?.date ? parseDate(item.date).getTime() : 0;
    return (Number.isFinite(base) ? base : 0) + (item?.time ? parseTimeMs(item.time) : 0);
}

function getLatestSession(rows) {
    return [...rows].sort((a, b) => sessionTimestampMs(b) - sessionTimestampMs(a))[0];
}

function getDateFilteredSessions() {
    return sessions.filter(item => {
        if (!item.date) return false;
        const date = parseDate(item.date);
        if (isNaN(date.getTime()) || date.getTime() === 0) return false;

        if (state.startDate) {
            const start = parseDate(state.startDate);
            start.setHours(0, 0, 0, 0);
            if (date < start) return false;
        }

        if (state.endDate) {
            const end = parseDate(state.endDate);
            end.setHours(23, 59, 59, 999);
            if (date > end) return false;
        }

        return true;
    });
}

function compareValues(a, b, direction) {
    const aVal = a ?? '';
    const bVal = b ?? '';
    let result;
    if (typeof aVal === 'number' && typeof bVal === 'number') {
        result = aVal - bVal;
    } else {
        result = String(aVal).localeCompare(String(bVal), 'vi');
    }
    return direction === 'asc' ? result : -result;
}

function sortRows(rows, sortState) {
    return [...rows].sort((a, b) => compareValues(a[sortState.key], b[sortState.key], sortState.direction));
}

function renderSortMarks() {
    document.querySelectorAll('.sort-button[data-table="realtime"], .sort-button[data-table="sessions"]').forEach(button => {
        const table = button.dataset.table;
        const header = button.closest('th');
        if (table === 'realtime') {
            const mark = button.querySelector('.sort-mark');
            if (mark) mark.textContent = state.realtimeTimeSortDir === 'asc' ? '↑' : '↓';
            if (header) header.setAttribute('aria-sort', state.realtimeTimeSortDir === 'asc' ? 'ascending' : 'descending');
            return;
        }
        const sortState = state.sessionsSort;
        const mark = button.querySelector('.sort-mark');
        if (mark) {
            const isActive = sortState.key === button.dataset.key;
            mark.textContent = isActive ? (sortState.direction === 'asc' ? '↑' : '↓') : '↕';
            button.classList.toggle('is-sorted', isActive);
            if (header) header.setAttribute('aria-sort', isActive ? (sortState.direction === 'asc' ? 'ascending' : 'descending') : 'none');
        }
    });

    const timeMark = document.querySelector('#detailTimeSort .sort-mark');
    if (timeMark) timeMark.textContent = state.detailSortKey === 'time' ? (state.detailTimeSortDir === 'asc' ? '↑' : '↓') : '↕';
    document.getElementById('detailTimeSort')?.closest('th')?.setAttribute(
        'aria-sort',
        state.detailSortKey === 'time' ? (state.detailTimeSortDir === 'asc' ? 'ascending' : 'descending') : 'none'
    );
    const durMark = document.querySelector('#detailDurationSort .sort-mark');
    if (durMark) durMark.textContent = state.detailSortKey === 'duration' ? (state.detailDurationSortDir === 'asc' ? '↑' : '↓') : '↕';
    document.getElementById('detailDurationSort')?.closest('th')?.setAttribute(
        'aria-sort',
        state.detailSortKey === 'duration' ? (state.detailDurationSortDir === 'asc' ? 'ascending' : 'descending') : 'none'
    );
}

function getKpiComparisonPeriodsFor(startDate, endDate, periodMode = 'month') {
    if (startDate || endDate) {
        const currentStart = parseDate(startDate || endDate);
        const currentEnd = parseDate(endDate || startDate);

        if (periodMode !== 'week' && periodMode !== 'day' && isFullCalendarMonth(startDate, endDate)) {
            const year = currentStart.getFullYear();
            const month = currentStart.getMonth();
            const previousMonth = new Date(year, month - 1, 1);
            return {
                currentStart: startDate,
                currentEnd: endDate,
                previousStart: toDateKey(previousMonth),
                previousEnd: toDateKey(new Date(year, month, 0)),
                currentLabel: `Tháng ${String(month + 1).padStart(2, '0')}/${year}`,
                previousLabel: `tháng ${String(previousMonth.getMonth() + 1).padStart(2, '0')}/${previousMonth.getFullYear()}`
            };
        }

        if (periodMode !== 'week' && periodMode !== 'day' && isFullCalendarMonthRange(startDate, endDate)) {
            const monthCount = ((currentEnd.getFullYear() - currentStart.getFullYear()) * 12)
                + currentEnd.getMonth() - currentStart.getMonth() + 1;
            const previousStart = new Date(
                currentStart.getFullYear(),
                currentStart.getMonth() - monthCount,
                1
            );
            const previousEnd = new Date(currentStart.getFullYear(), currentStart.getMonth(), 0);
            return {
                currentStart: toDateKey(currentStart),
                currentEnd: toDateKey(currentEnd),
                previousStart: toDateKey(previousStart),
                previousEnd: toDateKey(previousEnd),
                currentLabel: `${String(currentStart.getMonth() + 1).padStart(2, '0')}/${currentStart.getFullYear()} – ${String(currentEnd.getMonth() + 1).padStart(2, '0')}/${currentEnd.getFullYear()}`,
                previousLabel: `${monthCount} tháng liền trước`
            };
        }

        if (periodMode !== 'day' && isFullCalendarWeek(startDate, endDate)) {
            const currentWeek = getWeekBounds(startDate);
            const prevDay = new Date(currentWeek.monday.getFullYear(), currentWeek.monday.getMonth(), currentWeek.monday.getDate() - 7);
            const previousWeek = getWeekBounds(prevDay);
            const offset = getRelativeWeekOffset(startDate, endDate);
            const currentLabel = getRelativeWeekDisplayLabel(startDate, endDate);
            let previousLabel;
            if (offset === 0 || offset === 1) {
                previousLabel = getRelativeWeekDisplayLabel(previousWeek.start, previousWeek.end, { lowercase: true });
            } else {
                previousLabel = `tuần liền trước (${formatWeekRangeLabel(previousWeek.start, previousWeek.end)})`;
            }
            return {
                currentStart: currentWeek.start,
                currentEnd: currentWeek.end,
                previousStart: previousWeek.start,
                previousEnd: previousWeek.end,
                currentLabel,
                previousLabel
            };
        }

        // Khoảng ngày tuỳ chọn: so sánh với kỳ liền trước có đúng số ngày bằng nhau.
        const periodLengthDays = Math.max(0, Math.round((currentEnd.getTime() - currentStart.getTime()) / 86400000));
        const previousEnd = new Date(currentStart.getFullYear(), currentStart.getMonth(), currentStart.getDate() - 1);
        const previousStart = new Date(previousEnd.getFullYear(), previousEnd.getMonth(), previousEnd.getDate() - periodLengthDays);

        return {
            currentStart: toDateKey(currentStart),
            currentEnd: toDateKey(currentEnd),
            previousStart: toDateKey(previousStart),
            previousEnd: toDateKey(previousEnd),
            currentLabel: `${formatDate(currentStart)} - ${formatDate(currentEnd)}`,
            previousLabel: periodMode === 'day'
                ? `kỳ liền trước (${formatDate(previousStart)} - ${formatDate(previousEnd)})`
                : 'kỳ liền trước'
        };
    }

    const today = new Date();
    const year = today.getFullYear();
    const month = today.getMonth();
    return {
        currentStart: toDateKey(new Date(year, month, 1)),
        currentEnd: toDateKey(new Date(year, month + 1, 0)),
        previousStart: toDateKey(new Date(year, month - 1, 1)),
        previousEnd: toDateKey(new Date(year, month, 0)),
        currentLabel: `Tháng ${String(month + 1).padStart(2, '0')}/${year}`,
        previousLabel: 'tháng trước'
    };
}

function getOverviewComparisonPeriods() {
    const { start, end, mode } = getOverviewActiveRange();
    return getKpiComparisonPeriodsFor(start, end, mode);
}

function getKpiComparisonPeriods() {
    if (typeof activeDashboardView !== 'undefined' && activeDashboardView === 'overview') {
        return getOverviewComparisonPeriods();
    }
    return getKpiComparisonPeriodsFor(state.startDate, state.endDate, 'month');
}

function getBranchReportPeriods() {
    const year = Number(state.branchReportYear) || now.getFullYear();
    const periodType = state.branchReportPeriodType === 'quarter' ? 'quarter' : 'month';
    const maxValue = periodType === 'quarter' ? 4 : 12;
    const value = Math.min(maxValue, Math.max(1, Number(state.branchReportPeriodValue) || 1));
    const startMonth = periodType === 'quarter' ? (value - 1) * 3 : value - 1;
    const monthCount = periodType === 'quarter' ? 3 : 1;
    const currentStart = new Date(year, startMonth, 1);
    const currentEnd = new Date(year, startMonth + monthCount, 0);
    const previousStart = new Date(year, startMonth - monthCount, 1);
    const previousEnd = new Date(year, startMonth, 0);
    return {
        currentStart: toDateKey(currentStart),
        currentEnd: toDateKey(currentEnd),
        previousStart: toDateKey(previousStart),
        previousEnd: toDateKey(previousEnd),
        currentLabel: periodType === 'quarter'
            ? `Quý ${value}/${year}`
            : `Tháng ${String(value).padStart(2, '0')}/${year}`
    };
}

const MIN_DURATION_SAMPLE_COUNT = 30;
const MIN_DURATION_COVERAGE_RATE = 10;

function mapReportMetrics(metric) {
    const rateEligibleAttempts = Number(metric?.rate_eligible_attempt_count ?? metric?.graded_count) || 0;
    const passedEligibleAttempts = Number(metric?.passed_eligible_attempt_count ?? metric?.passed_count) || 0;
    const historicalPasses = Number(metric?.historical_pass_count) || 0;
    const recordedPractices = Number(metric?.recorded_practice_count) || (rateEligibleAttempts + historicalPasses);
    const historicalOnlyPassRate = rateEligibleAttempts === 0 && historicalPasses > 0;
    const durationKnown = Number(metric?.duration_known_count) || 0;
    const durationCoverage = metric?.duration_coverage_rate === null || metric?.duration_coverage_rate === undefined
        ? (rateEligibleAttempts ? Math.round((durationKnown / rateEligibleAttempts) * 1000) / 10 : null)
        : Number(metric.duration_coverage_rate);
    const durationReliable = durationKnown >= MIN_DURATION_SAMPLE_COUNT
        && durationCoverage !== null
        && durationCoverage >= MIN_DURATION_COVERAGE_RATE;

    return {
        assigned: Number(metric?.assigned_count) || 0,
        graded: Number(metric?.graded_count) || 0,
        passed: Number(metric?.passed_count) || 0,
        rateEligibleAttempts,
        passedEligibleAttempts,
        historicalPasses,
        recordedPractices,
        totalSessions: recordedPractices,
        guideSessions: Number(metric?.guide_attempts) || 0,
        learners: Number(metric?.participating_technicians) || 0,
        completed: Number(metric?.completed_count) || 0,
        rate: metric?.completion_rate === null || metric?.completion_rate === undefined
            ? null
            : Number(metric.completion_rate),
        passRate: historicalOnlyPassRate
            ? 100
            : (metric?.pass_rate === null || metric?.pass_rate === undefined
                ? null
                : Number(metric.pass_rate)),
        historicalOnlyPassRate,
        firstTryRate: metric?.first_try_rate === null || metric?.first_try_rate === undefined
            ? null
            : Number(metric.first_try_rate),
        avgDuration: durationReliable && metric?.avg_duration_sec !== null && metric?.avg_duration_sec !== undefined
            ? Number(metric.avg_duration_sec)
            : null,
        durationKnown,
        durationAttempts: rateEligibleAttempts,
        durationCoverage,
        durationReliable
    };
}

function dashboardReportMatchesSelectedPeriod(report = dashboardReport, viewName = activeDashboardView) {
    if (viewName === 'analytics') {
        const periods = getBranchReportPeriods();
        const reportPeriod = report?.meta?.period;
        return (report?.meta?.scope === 'period' || dashboardReport?.meta?.scope === 'period')
            && reportPeriod?.from === periods.currentStart
            && reportPeriod?.to === periods.currentEnd;
    }
    const periods = viewName === 'overview' ? getOverviewComparisonPeriods() : getKpiComparisonPeriods();
    const reportPeriod = report?.meta?.period;
    const periodMatches = reportPeriod?.from === periods.currentStart && reportPeriod?.to === periods.currentEnd;
    if (!periodMatches) return false;
    if (viewName === 'overview' && report?.meta?.period_mode) {
        return report.meta.period_mode === getOverviewActiveMode();
    }
    return true;
}

function renderKpis() {
    syncOverviewPeriodCopy();
    const periods = getKpiComparisonPeriods();
    const definitions = [
        { key: 'totalSessions', valueId: 'kpiSessions', comparisonId: 'kpiSessionsComparison', contextId: 'kpiSessionsContext', type: 'count', unit: 'phiên' },
        { key: 'guideSessions', valueId: 'kpiGuideSessions', comparisonId: 'kpiGuideSessionsComparison', contextId: 'kpiGuideSessionsContext', type: 'count', unit: 'lượt' },
        { key: 'learners', valueId: 'kpiLearners', comparisonId: 'kpiLearnersComparison', contextId: 'kpiLearnersContext', type: 'count', unit: 'KTV' },
        { key: 'passRate', valueId: 'kpiPassRate', comparisonId: 'kpiPassRateComparison', contextId: 'kpiPassRateContext', type: 'rate', unit: '%' }
    ];

    const reportMatchesPeriod = dashboardReportMatchesSelectedPeriod();
    const authoritativeSummary = reportMatchesPeriod ? dashboardReport?.summary : null;
    if (!authoritativeSummary) {
        const message = state.dashboardReportStatus === 'loading'
            ? 'Đang tải dữ liệu báo cáo tổng hợp'
            : 'Không có dữ liệu báo cáo tổng hợp cho kỳ đã chọn';
        definitions.forEach(definition => {
            const valueElement = document.getElementById(definition.valueId);
            const comparisonElement = document.getElementById(definition.comparisonId);
            const contextElement = document.getElementById(definition.contextId);
            if (valueElement) valueElement.textContent = '—';
            if (comparisonElement) comparisonElement.replaceChildren();
            if (contextElement) contextElement.textContent = message;
        });
        renderDashboardDataNotice(null);
        return;
    }

    const currentMetrics = mapReportMetrics(authoritativeSummary.current);
    const previousMetrics = mapReportMetrics(authoritativeSummary.previous);
    const lifetimeMetrics = mapReportMetrics(authoritativeSummary.lifetime);

    const formatMetric = (value, definition) => {
        if (value === null || value === undefined) return '—';
        if (definition.type === 'rate') return `${value}%`;
        if (definition.type === 'duration') return formatDuration(value);
        return formatNumber.format(value);
    };

    const formatDecimal = value => Number(value).toLocaleString('vi-VN', { maximumFractionDigits: 2 });

    definitions.forEach(definition => {
        const currentValue = currentMetrics[definition.key];
        const previousValue = previousMetrics[definition.key];
        const lifetimeValue = lifetimeMetrics[definition.key];
        const usesHistoricalOnlyRate = definition.key === 'passRate'
            && (currentMetrics.historicalOnlyPassRate || previousMetrics.historicalOnlyPassRate);
        const comparable = currentValue !== null && previousValue !== null && !usesHistoricalOnlyRate;
        const precisionFactor = definition.type === 'rate' ? 100 : 10;
        const difference = comparable ? Math.round((currentValue - previousValue) * precisionFactor) / precisionFactor : null;
        const valueElement = document.getElementById(definition.valueId);
        const comparisonElement = document.getElementById(definition.comparisonId);
        const contextElement = document.getElementById(definition.contextId);

        if (valueElement) valueElement.textContent = formatMetric(currentValue, definition);

        if (comparisonElement) {
            let comparisonClass = 'neutral';
            let changeText = 'Không đổi';
            let arrow = '•';

            if (difference === null) {
                changeText = usesHistoricalOnlyRate ? 'Không so sánh dữ liệu lịch sử' : 'Chưa đủ mẫu số';
            } else if (difference !== 0) {
                comparisonClass = difference > 0 ? 'positive' : 'negative';
                arrow = difference > 0 ? '↑' : '↓';

                if (definition.type === 'rate') {
                    changeText = `${formatDecimal(Math.abs(difference))} điểm %`;
                } else if (definition.type === 'duration') {
                    changeText = formatDuration(Math.abs(difference));
                } else {
                    if (previousValue === 0) {
                        changeText = `${formatNumber.format(Math.abs(difference))} (kỳ trước: 0)`;
                    } else {
                        const percentChange = Math.round((difference / previousValue) * 100);
                        changeText = `${formatNumber.format(Math.abs(difference))} (${percentChange > 0 ? '+' : ''}${percentChange}%)`;
                    }
                }
            }

            comparisonElement.className = `kpi-comparison ${comparisonClass}`;
            comparisonElement.innerHTML = `
                <span class="kpi-delta">${arrow} ${changeText}</span>
                <span class="kpi-comparison-label">so với ${periods.previousLabel}</span>
            `;
        }

        if (contextElement) {
            if (definition.key === 'passRate') {
                contextElement.textContent = currentMetrics.historicalOnlyPassRate
                    ? `${periods.currentLabel} • 100% trên ${formatNumber.format(currentMetrics.historicalPasses)} lượt đạt lịch sử*`
                    : `${periods.currentLabel} • ${formatNumber.format(currentMetrics.passedEligibleAttempts)}/${formatNumber.format(currentMetrics.rateEligibleAttempts)} lượt đạt`;
                const card = contextElement.closest('.kpi-card');
                if (currentMetrics.historicalOnlyPassRate) {
                    card?.setAttribute('title', 'Hệ thống cũ chỉ lưu kết quả đạt; tỷ lệ này không phản ánh các lần làm không đạt.');
                } else {
                    card?.removeAttribute('title');
                }
            } else if (definition.key === 'totalSessions') {
                contextElement.textContent = currentMetrics.historicalPasses > 0
                    ? `${periods.currentLabel} • Trong đó ${formatNumber.format(currentMetrics.historicalPasses)} lượt đạt lịch sử`
                    : `${periods.currentLabel} • Dữ liệu hợp lệ`;
            } else {
                contextElement.textContent = `${periods.currentLabel} • Lũy kế ${formatMetric(lifetimeValue, definition)}${definition.type === 'count' ? ` ${definition.unit}` : ''}`;
            }
        }
    });

    renderDashboardDataNotice(currentMetrics);
}

function renderDashboardDataNotice(currentMetrics) {
    const notice = document.getElementById('dashboardDataNotice');
    if (!notice) return;
    if (!state.isDeveloper) {
        notice.hidden = true;
        notice.replaceChildren();
        return;
    }

    const messages = [];
    if (state.dashboardReportStatus === 'stale') {
        messages.push('Báo cáo tổng hợp chưa cập nhật được; hệ thống đang giữ bản dữ liệu thành công gần nhất.');
    } else if (state.dashboardReportStatus === 'unavailable') {
        messages.push('Không tải được báo cáo tổng hợp; các chỉ số được để trống để tránh hiển thị sai nghiệp vụ.');
    }
    if (currentMetrics?.historicalOnlyPassRate) {
        messages.push('Tỷ lệ đạt 100%* của kỳ này chỉ dựa trên các lượt đạt lịch sử; hệ thống cũ không lưu các lượt không đạt.');
    }
    const unassignedRegions = currentMetrics ? (dashboardReport?.matrix?.rows || []).filter(row => {
        const region = row?.region || {};
        return !region.region_id || ['UNASSIGNED', 'FTC'].includes(String(region.code || region.region_code || '').toUpperCase());
    }) : [];
    const unassignedPopulationPairs = unassignedRegions.reduce(
        (sum, row) => sum + Number(row?.total?.population_count || 0),
        0
    );
    if (unassignedPopulationPairs > 0) {
        messages.push(`${formatNumber.format(unassignedPopulationPairs)} cặp KTV–bài chưa có khu vực đang được tạm gom vào “FTC”; khi KTV được cập nhật đơn vị, báo cáo sẽ tự chuyển sang khu vực tương ứng.`);
    }
    notice.hidden = messages.length === 0;
    notice.replaceChildren();
    if (!messages.length) return;

    const icon = document.createElement('span');
    icon.className = 'dashboard-data-notice-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = '!';
    const content = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = state.dashboardReportStatus === 'ready'
        ? 'Cần hoàn thiện dữ liệu trước khi dùng báo cáo chính thức'
        : 'Trạng thái dữ liệu báo cáo';
    const list = document.createElement('ul');
    messages.forEach(message => {
        const item = document.createElement('li');
        item.textContent = message;
        list.appendChild(item);
    });
    content.append(title, list);
    notice.append(icon, content);
}

function buildLearnerSummaries(rows) {
    const map = new Map();
    rows.forEach(item => {
        if (!map.has(item.learner)) {
            map.set(item.learner, {
                learner: item.learner,
                rows: [],
                devices: new Set(),
                labs: new Set(),
                modes: new Set()
            });
        }
        const summary = map.get(item.learner);
        summary.rows.push(item);
        summary.devices.add(item.device);
        summary.labs.add(item.lab);
        if (item.mode) summary.modes.add(item.mode);
    });

    return [...map.values()].map(item => {
        const latest = getLatestSession(item.rows);
        const practiceRows = item.rows.filter(row => row.mode === 'Thực hành' || row.mode === 'practice');
        const rateEligibleRows = practiceRows.filter(hasCompleteAttemptEvidence);
        const completed = rateEligibleRows.filter(isSuccessfulSession).length;
        const modesArray = [...item.modes];
        const primaryMode = modesArray.length === 1 ? modesArray[0] : (latest?.mode || 'Thực hành');
        return {
            learner: item.learner,
            region: item.rows[0]?.region || getLearnerRegion(item.learner),
            total: item.rows.length,
            devicesCount: item.devices.size,
            labsCount: item.labs.size,
            devicesLabel: formatCompactList(item.devices),
            labsLabel: formatCompactList(item.labs),
            mode: primaryMode,
            modesLabel: formatCompactList(item.modes.size ? item.modes : new Set(['Thực hành'])),
            status: latest?.status || 'N/A',
            lastDate: latest?.date || '',
            lastTime: latest?.time || '',
            lastDateTimeMs: latest ? sessionTimestampMs(latest) : 0,
            lastDateTimeFormatted: formatDateTime(latest?.date, latest?.time),
            lastAction: latest?.lastAction || 'N/A',
            latestDuration: latest?.duration ?? null,
            passRate: rateEligibleRows.length ? Math.round((completed / rateEligibleRows.length) * 100) : null
        };
    });
}

function renderSessions(rows) {
    if (activeDashboardView === 'technicians') {
        renderTechnicianSummaryTable();
        return;
    }
    let filteredRows = rows.filter(item => (
        state.learnerSelectedKtvs.has(item.learner)
        && state.learnerSelectedEmails.has(item.learner)
        && state.learnerSelectedDevices.has(item.device)
        && state.learnerSelectedLabs.has(item.lab)
        && state.learnerSelectedRegions.has(item.region)
    ));
    const learnerKeyword = state.learnerSearchKtv.trim().toLocaleLowerCase('vi');
    if (learnerKeyword) {
        filteredRows = filteredRows.filter(item => {
            const haystack = `${item.learner} ${getLearnerName(item.learner)}`.toLocaleLowerCase('vi');
            return haystack.includes(learnerKeyword);
        });
    }

    const summaries = buildLearnerSummaries(filteredRows);
    const sorted = sortRows(summaries, state.sessionsSort);

    if (els.sessionCountBadge) els.sessionCountBadge.textContent = `${summaries.length} KTV / ${filteredRows.length} phiên`;

    if (!sorted.length) {
        if (els.sessionsBody) els.sessionsBody.innerHTML = '<tr><td colspan="7" class="empty">Không có KTV phù hợp với bộ lọc.</td></tr>';
        if (els.learnerTableMeta) els.learnerTableMeta.innerHTML = '';
        return;
    }
    const pageData = getPageSlice(sorted, state.learnerTablePage, LEARNER_TABLE_PAGE_SIZE);
    state.learnerTablePage = pageData.currentPage;
    if (els.sessionsBody) {
        els.sessionsBody.innerHTML = pageData.rows.map(item => `
            <tr class="clickable-row ${state.selectedLearner === item.learner ? 'active' : ''}">
                <td>
                    <button type="button" class="learner-link" data-open-learner data-learner="${escapeHTML(item.learner)}" title="Mở chi tiết ${escapeHTML(item.learner)}">${escapeHTML(getLearnerName(item.learner))}</button>
                    <div class="item-sub">${item.passRate === null ? 'Chưa có phiên thực hành' : `${item.passRate}% phiên thực hành đạt`}</div>
                </td>
                <td>${escapeHTML(item.learner)}</td>
                <td>${escapeHTML(item.region)}</td>
                <td><strong>${item.total}</strong></td>
                <td>${escapeHTML(item.devicesLabel)}</td>
                <td>${escapeHTML(item.labsLabel)}</td>
                <td>
                    <div><strong>${escapeHTML(item.lastDateTimeFormatted)}</strong></div>
                    <div class="item-sub">Thời gian phiên gần nhất: ${formatDuration(item.latestDuration)}</div>
                </td>
            </tr>
        `).join('');
        els.sessionsBody.querySelectorAll('[data-open-learner]').forEach(button => {
            const openLearner = () => {
                const nextLearner = button.getAttribute('data-learner');
                if (state.selectedLearner !== nextLearner) resetLearnerDetailFilters();
                learnerDetailReturnIdentity = nextLearner;
                state.selectedLearner = nextLearner;
                renderAll();
            };
            button.addEventListener('click', openLearner);
        });
    }
    renderLearnerTableMeta(pageData);
}

function renderTechnicianSummaryTable() {
    if (els.sessionCountBadge) {
        els.sessionCountBadge.textContent = state.technicianSummaryLoaded
            ? `${formatNumber.format(state.technicianSummaryTotal)} KTV / ${formatNumber.format(state.technicianSummarySessionTotal)} phiên`
            : 'Đang tải dữ liệu KTV';
    }
    if (state.technicianSummaryLoading && !state.technicianSummaryLoaded) {
        if (els.sessionsBody) {
            els.sessionsBody.innerHTML = '<tr><td colspan="7" class="empty">Đang tải danh sách KTV…</td></tr>';
        }
        if (els.learnerTableMeta) els.learnerTableMeta.innerHTML = '';
        return;
    }
    if (!technicianSummaries.length) {
        if (els.sessionsBody) {
            els.sessionsBody.innerHTML = '<tr><td colspan="7" class="empty">Không có KTV phù hợp với bộ lọc.</td></tr>';
        }
        if (els.learnerTableMeta) els.learnerTableMeta.innerHTML = '';
        return;
    }
    if (els.sessionsBody) {
        els.sessionsBody.innerHTML = technicianSummaries.map(item => `
            <tr class="clickable-row ${state.selectedLearnerPersonId === item.personId ? 'active' : ''}">
                <td>
                    <button type="button" class="learner-link" data-open-technician="${escapeHTML(item.personId)}" title="Mở chi tiết ${escapeHTML(item.learner)}">${escapeHTML(item.technicianName || getLearnerName(item.learner))}</button>
                    <div class="item-sub">${item.passRate === null ? 'Chưa có phiên thực hành' : `${item.passRate}% phiên thực hành đạt`}</div>
                </td>
                <td>${escapeHTML(item.learner)}</td>
                <td>${escapeHTML(item.region)}</td>
                <td><strong>${formatNumber.format(item.total)}</strong></td>
                <td>${escapeHTML(item.devicesLabel)}</td>
                <td>${escapeHTML(item.labsLabel)}</td>
                <td>
                    <div><strong>${escapeHTML(item.lastDateTimeFormatted)}</strong></div>
                    <div class="item-sub">Thời gian phiên gần nhất: ${formatDuration(item.latestDuration)}</div>
                </td>
            </tr>
        `).join('');
        els.sessionsBody.querySelectorAll('[data-open-technician]').forEach(button => {
            button.addEventListener('click', () => {
                const summary = technicianSummaries.find(item => item.personId === button.dataset.openTechnician);
                openTechnicianSummary(summary);
            });
        });
    }
    const pageSize = state.technicianSummaryPageSize || 25;
    const totalPages = Math.max(1, Math.ceil(state.technicianSummaryTotal / pageSize));
    const start = (state.learnerTablePage - 1) * pageSize;
    renderLearnerTableMeta({
        rows: technicianSummaries,
        currentPage: state.learnerTablePage,
        totalPages,
        totalRows: state.technicianSummaryTotal,
        start,
        end: Math.min(start + technicianSummaries.length, state.technicianSummaryTotal),
        serverSide: true
    });
}

function getPageSlice(rows, page, pageSize) {
    const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
    const currentPage = Math.min(Math.max(1, page), totalPages);
    const start = (currentPage - 1) * pageSize;
    const end = Math.min(start + pageSize, rows.length);
    return {
        rows: rows.slice(start, end),
        currentPage,
        totalPages,
        totalRows: rows.length,
        start,
        end
    };
}

function renderLearnerTableMeta(pageData) {
    if (!els.learnerTableMeta) return;
    if (!pageData.totalRows) {
        els.learnerTableMeta.innerHTML = '';
        return;
    }
    els.learnerTableMeta.innerHTML = `
        <span>Hiển thị ${pageData.start + 1}-${pageData.end} / ${pageData.totalRows} KTV</span>
        <span class="table-page-controls">
            <button type="button" class="table-page-btn" data-learner-table-page="prev" ${pageData.currentPage <= 1 ? 'disabled' : ''}>Trước</button>
            <span>Trang ${pageData.currentPage}/${pageData.totalPages}</span>
            <button type="button" class="table-page-btn" data-learner-table-page="next" ${pageData.currentPage >= pageData.totalPages ? 'disabled' : ''}>Sau</button>
        </span>
    `;
    els.learnerTableMeta.querySelectorAll('[data-learner-table-page]').forEach(button => {
        button.addEventListener('click', (event) => {
            event.stopPropagation();
            const action = button.dataset.learnerTablePage;
            state.learnerTablePage += action === 'next' ? 1 : -1;
            if (pageData.serverSide) void reloadTechnicianSummaries();
            else renderAll();
        });
    });
}

function renderLearnerHistoryMeta(pageData, totalHistoryRows = pageData.totalRows, hasMoreServerRows = false) {
    if (!els.learnerHistoryMeta) return;
    if (!totalHistoryRows && !hasMoreServerRows) {
        els.learnerHistoryMeta.innerHTML = '';
        return;
    }

    const isFiltered = pageData.totalRows !== totalHistoryRows;
    const rangeText = pageData.totalRows
        ? `Dòng ${pageData.start + 1}-${pageData.end}`
        : '';
    const summaryText = isFiltered
        ? `Đang hiển thị ${pageData.totalRows}/${totalHistoryRows} phiên theo bộ lọc${rangeText ? ` • ${rangeText}` : ''}`
        : `Hiển thị ${pageData.start + 1}-${pageData.end} / ${pageData.totalRows} phiên`;
    const canLoadNextPage = pageData.currentPage < pageData.totalPages || hasMoreServerRows;
    const pagination = pageData.totalRows || hasMoreServerRows ? `
        <span class="table-page-controls">
            <button type="button" class="table-page-btn" data-learner-page="prev" ${pageData.currentPage <= 1 ? 'disabled' : ''}>Trước</button>
            <span>Trang ${pageData.currentPage}/${pageData.totalPages}${hasMoreServerRows ? '+' : ''}</span>
            <button type="button" class="table-page-btn" data-learner-page="next" ${canLoadNextPage ? '' : 'disabled'}>${state.selectedLearnerHistoryLoading ? 'Đang tải…' : 'Sau'}</button>
        </span>
    ` : '';
    els.learnerHistoryMeta.innerHTML = `
        <span>${summaryText}</span>
        ${pagination}
    `;
    els.learnerHistoryMeta.querySelectorAll('[data-learner-page]').forEach(button => {
        button.addEventListener('click', async (event) => {
            event.stopPropagation();
            const action = button.dataset.learnerPage;
            if (action === 'next' && pageData.currentPage >= pageData.totalPages && hasMoreServerRows) {
                await loadSelectedTechnicianHistory({ append: true });
                const loadedPages = Math.ceil((state.currentLearnerRows || []).length / LEARNER_HISTORY_PAGE_SIZE);
                if (state.learnerDetailPage < loadedPages) state.learnerDetailPage += 1;
            } else {
                state.learnerDetailPage += action === 'next' ? 1 : -1;
            }
            renderAll();
        });
    });
}

function hideLearnerDetail() {
    const returnIdentity = state.selectedLearner || learnerDetailReturnIdentity;
    if (technicianDetailRequest) {
        technicianDetailRequest.abort();
        technicianDetailRequest = null;
    }
    state.selectedLearner = '';
    state.selectedLearnerPersonId = '';
    state.selectedLearnerTotalSessions = 0;
    state.selectedLearnerHistoryHasMore = false;
    state.selectedLearnerHistoryCursor = '';
    state.selectedLearnerHistoryLoading = false;
    state.learnerDetailPage = 1;
    document.body.classList.remove('detail-open');
    els.learnerDetailCard?.classList.remove('visible');
    els.learnerDetailCard?.setAttribute('aria-hidden', 'true');
    state.currentLearnerRows = null;
    document.getElementById('learnerDeviceDonut')?.replaceChildren();
    document.getElementById('learnerDeviceLegend')?.replaceChildren();
    learnerDetailReturnIdentity = '';
    if (returnIdentity) {
        window.requestAnimationFrame(() => {
            [...(els.sessionsBody?.querySelectorAll('[data-open-learner], [data-open-technician]') || [])]
                .find(button => button.dataset.learner === returnIdentity
                    || technicianSummaries.find(item => item.personId === button.dataset.openTechnician)?.learner === returnIdentity)
                ?.focus({ preventScroll: true });
        });
    }
}

function renderOverviewMonthlyTrend(rows) {
    const card = document.getElementById('overviewMonthlyCard');
    const container = document.getElementById('overviewMonthlyTrend');
    const summary = document.getElementById('overviewMonthlySummary');
    const scope = document.getElementById('overviewMonthlyScope');
    const heading = document.getElementById('overviewMonthlyHeading');
    const trigger = document.getElementById('overviewSessionsDrilldown');
    if (!container || !card) return;

    card.hidden = !state.overviewMonthlyExpanded;
    trigger?.setAttribute('aria-expanded', String(state.overviewMonthlyExpanded));
    if (!state.overviewMonthlyExpanded) return;

    container.classList.remove('is-empty');

    const { start: activeStart, end: activeEnd, mode: activeMode } = getOverviewActiveRange();
    const selectedDate = activeStart ? parseDate(activeStart) : now;
    const selectedStartKey = String(activeStart || '').slice(0, 7);
    const selectedEndKey = String(activeEnd || activeStart || '').slice(0, 7);
    const reportYear = state.regionUsageYear || selectedDate.getFullYear();
    const today = new Date();
    const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const selectedRegion = state.overviewSelectedRegion;
    const availableRegions = new Set(getActiveOverviewRegionSeries().map(item => item.region));
    if (selectedRegion && !availableRegions.has(selectedRegion)) state.overviewSelectedRegion = '';
    const effectiveRegion = state.overviewSelectedRegion;
    const defaultScopeText = isBranchScopedRole() ? 'Tất cả chi nhánh' : 'Tất cả khu vực';
    if (scope) scope.textContent = effectiveRegion || defaultScopeText;

    if (activeMode === 'week' || activeMode === 'day') {
        const startDateObj = parseDate(activeStart);
        const endDateObj = parseDate(activeEnd || activeStart);
        const dayCount = Math.max(1, Math.round((endDateObj.getTime() - startDateObj.getTime()) / 86400000) + 1);
        const useMonthlyBuckets = activeMode === 'day' && dayCount > 31;
        if (heading) {
            heading.textContent = activeMode === 'week'
                ? 'Lượt thực hành ghi nhận theo ngày trong tuần'
                : (useMonthlyBuckets ? 'Lượt thực hành ghi nhận theo tháng' : 'Lượt thực hành ghi nhận theo ngày');
        }

        const sourceDailyRows = (activeMode === 'week'
            ? (dashboardReport?.weekly_regions?.length ? dashboardReport.weekly_regions : dashboardReport?.daily_regions)
            : dashboardReport?.daily_regions) || [];
        const scopedDailyRows = sourceDailyRows.filter(row => {
            const rowDay = String(row?.day || '').trim();
            if (!rowDay || rowDay < activeStart || rowDay > activeEnd) return false;
            if (effectiveRegion && normalizeRegionName(row.region || 'FTC') !== effectiveRegion) return false;
            return true;
        });

        const bucketTotals = new Map();
        const addBucket = (key, recorded, eligible, passed, historical) => {
            const cur = bucketTotals.get(key) || { totalSessions: 0, eligibleSessions: 0, passedSessions: 0, historicalPasses: 0 };
            cur.totalSessions += recorded;
            cur.eligibleSessions += eligible;
            cur.passedSessions += passed;
            cur.historicalPasses += historical;
            bucketTotals.set(key, cur);
        };

        if (scopedDailyRows.length) {
            scopedDailyRows.forEach(row => {
                const dayStr = String(row.day || '').trim();
                const key = useMonthlyBuckets ? dayStr.slice(0, 7) : dayStr;
                addBucket(
                    key,
                    Number(row.recorded_practice_count) || 0,
                    Number(row.rate_eligible_attempt_count ?? row.graded_count) || 0,
                    Number(row.passed_eligible_attempt_count ?? row.passed_count) || 0,
                    Number(row.historical_pass_count) || 0
                );
            });
        } else {
            rows.forEach(session => {
                const date = parseDate(session.date);
                if (date.getTime() <= 0) return;
                const dayKey = toDateKey(date);
                if (dayKey < activeStart || dayKey > activeEnd) return;
                if (session.mode !== 'Thực hành' && session.mode !== 'practice') return;
                if (effectiveRegion && getLearnerRegion(session.learner) !== effectiveRegion) return;
                if (!isRecordedPracticeSession(session)) return;
                const key = useMonthlyBuckets ? dayKey.slice(0, 7) : dayKey;
                const eligible = isRateEligiblePracticeSession(session) ? 1 : 0;
                const passed = eligible && isSuccessfulSession(session) ? 1 : 0;
                const historical = isHistoricalPassSession(session) ? 1 : 0;
                addBucket(key, 1, eligible, passed, historical);
            });
        }

        let periods = [];
        if (useMonthlyBuckets) {
            const multiYear = startDateObj.getFullYear() !== endDateObj.getFullYear();
            let cursor = new Date(startDateObj.getFullYear(), startDateObj.getMonth(), 1);
            const lastMonth = new Date(endDateObj.getFullYear(), endDateObj.getMonth(), 1);
            while (cursor <= lastMonth) {
                const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`;
                const agg = bucketTotals.get(key) || { totalSessions: 0, eligibleSessions: 0, passedSessions: 0, historicalPasses: 0 };
                const historicalOnlyPassRate = agg.eligibleSessions === 0 && agg.historicalPasses > 0;
                periods.push({
                    key,
                    label: `${String(cursor.getMonth() + 1).padStart(2, '0')}/${cursor.getFullYear()}`,
                    shortLabel: multiYear
                        ? `${String(cursor.getMonth() + 1).padStart(2, '0')}/${String(cursor.getFullYear()).slice(2)}`
                        : `T${String(cursor.getMonth() + 1).padStart(2, '0')}`,
                    isFuture: cursor > new Date(today.getFullYear(), today.getMonth(), 1),
                    isSelected: true,
                    ...agg,
                    passRate: historicalOnlyPassRate
                        ? 100
                        : (agg.eligibleSessions > 0 ? Math.round((agg.passedSessions / agg.eligibleSessions) * 10000) / 100 : null),
                    historicalOnlyPassRate
                });
                cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
            }
        } else {
            const weekShortLabels = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
            const todayIso = toDateKey(todayStart);
            periods = Array.from({ length: dayCount }, (_, idx) => {
                const d = new Date(startDateObj.getFullYear(), startDateObj.getMonth(), startDateObj.getDate() + idx);
                const key = toDateKey(d);
                const agg = bucketTotals.get(key) || { totalSessions: 0, eligibleSessions: 0, passedSessions: 0, historicalPasses: 0 };
                const historicalOnlyPassRate = agg.eligibleSessions === 0 && agg.historicalPasses > 0;
                const dm = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
                return {
                    key,
                    label: activeMode === 'week' ? `${WEEK_DAY_LABELS[idx % 7]} (${dm}/${d.getFullYear()})` : `${dm}/${d.getFullYear()}`,
                    shortLabel: activeMode === 'week' ? `${weekShortLabels[idx % 7]} ${dm}` : dm,
                    isFuture: d > todayStart,
                    isSelected: activeMode === 'week' ? key === todayIso : true,
                    ...agg,
                    passRate: historicalOnlyPassRate
                        ? 100
                        : (agg.eligibleSessions > 0 ? Math.round((agg.passedSessions / agg.eligibleSessions) * 10000) / 100 : null),
                    historicalOnlyPassRate
                };
            });
        }

        const comparison = getOverviewComparisonPeriods();
        if (periods.every(period => period.totalSessions === 0)) {
            container.style.gridTemplateColumns = '';
            container.classList.add('is-empty');
            container.innerHTML = isOverviewTrendsLoading()
                ? '<div class="empty">Đang tải biểu đồ xu hướng thực hành…</div>'
                : `<div class="empty">Không có lượt thực hành ghi nhận của ${escapeHTML(effectiveRegion || 'toàn hệ thống')} trong ${escapeHTML(comparison.currentLabel)}.</div>`;
            if (summary) summary.innerHTML = '';
            return;
        }

        container.style.gridTemplateColumns = `repeat(${periods.length}, minmax(58px, 1fr))`;
        const maxSessions = Math.max(...periods.map(period => period.totalSessions), 1);
        container.innerHTML = periods.map(period => {
            const height = period.totalSessions ? Math.max(12, Math.round((period.totalSessions / maxSessions) * 100)) : 0;
            return `
                <div class="ktv-month-column ${period.isSelected ? 'selected' : ''} ${period.isFuture ? 'future' : ''}" title="${escapeHTML(period.label)}: ${period.totalSessions} lượt thực hành ghi nhận${period.historicalOnlyPassRate ? '; 100% trên dữ liệu đạt lịch sử — hệ thống cũ không lưu lượt không đạt' : `; ${period.passedSessions}/${period.eligibleSessions} lượt đạt${period.historicalPasses ? `; ${period.historicalPasses} lượt đạt lịch sử không tính vào tỷ lệ` : ''}`}.">
                    <strong>${period.totalSessions}</strong>
                    <div class="ktv-month-bar-track">
                        <div class="ktv-month-bar" style="height: ${height}%;"></div>
                    </div>
                    <span class="ktv-month-label">${escapeHTML(period.shortLabel)}</span>
                    <span class="ktv-month-rate">${period.passRate === null ? '—' : `${period.passRate}%${period.historicalOnlyPassRate ? '*' : ''}`}</span>
                </div>
            `;
        }).join('');

        if (summary) {
            const totalRecorded = periods.reduce((acc, p) => acc + p.totalSessions, 0);
            const totalEligible = periods.reduce((acc, p) => acc + p.eligibleSessions, 0);
            const totalPassed = periods.reduce((acc, p) => acc + p.passedSessions, 0);
            const totalHistorical = periods.reduce((acc, p) => acc + p.historicalPasses, 0);
            const currentMetrics = (!effectiveRegion && dashboardReportMatchesSelectedPeriod())
                ? mapReportMetrics(dashboardReport?.summary?.current)
                : null;
            if (currentMetrics && totalRecorded === currentMetrics.totalSessions) {
                const previousMetrics = mapReportMetrics(dashboardReport?.summary?.previous);
                const difference = currentMetrics.totalSessions - previousMetrics.totalSessions;
                const changeClass = difference > 0 ? 'positive' : (difference < 0 ? 'negative' : 'neutral');
                const changeText = difference === 0 ? 'Không đổi' : `${difference > 0 ? '↑' : '↓'} ${Math.abs(difference)} lượt`;
                summary.className = `ktv-monthly-summary ${changeClass}`;
                summary.innerHTML = `
                    <strong>${escapeHTML(comparison.currentLabel)}</strong>
                    <span>${changeText} so với ${escapeHTML(comparison.previousLabel)} · ${currentMetrics.passedEligibleAttempts}/${currentMetrics.rateEligibleAttempts} lượt đạt${currentMetrics.historicalPasses > 0 ? ` · ${currentMetrics.historicalPasses} lượt đạt lịch sử không tính vào tỷ lệ` : ''}</span>
                `;
            } else {
                const historicalOnly = totalEligible === 0 && totalHistorical > 0;
                summary.className = 'ktv-monthly-summary neutral';
                summary.innerHTML = `
                    <strong>${escapeHTML(comparison.currentLabel)}</strong>
                    <span>${formatNumber.format(totalRecorded)} lượt ghi nhận · ${historicalOnly
                        ? '100% trên dữ liệu đạt lịch sử*'
                        : `${totalPassed}/${totalEligible} lượt đạt${totalHistorical > 0 ? ` · ${totalHistorical} lượt đạt lịch sử không tính vào tỷ lệ` : ''}`}</span>
                `;
            }
        }
        return;
    }

    container.style.gridTemplateColumns = '';
    if (heading) heading.textContent = 'Lượt thực hành ghi nhận theo tháng';

    const monthlySessions = new Map();
    const monthlyPassedSessions = new Map();
    const monthlyEligibleSessions = new Map();
    const monthlyHistoricalPasses = new Map();
    const reportMonthlyRows = effectiveRegion
        ? (dashboardReport?.monthly_regions || []).filter(row => normalizeRegionName(row.region || 'FTC') === effectiveRegion)
        : (dashboardReport?.monthly || []);
    const authoritativeRows = reportMonthlyRows.filter(row => (
        Number(String(row?.month || '').slice(0, 4)) === reportYear
    ));
    if (authoritativeRows.length) {
        authoritativeRows.forEach(row => {
            const monthIndex = Number(String(row.month || '').slice(5, 7)) - 1;
            if (monthIndex < 0 || monthIndex > 11) return;
            monthlySessions.set(monthIndex, Number(row.recorded_practice_count) || 0);
            monthlyEligibleSessions.set(monthIndex, Number(row.rate_eligible_attempt_count ?? row.graded_count) || 0);
            monthlyPassedSessions.set(monthIndex, Number(row.passed_eligible_attempt_count ?? row.passed_count) || 0);
            monthlyHistoricalPasses.set(monthIndex, Number(row.historical_pass_count) || 0);
        });
    } else {
        rows.forEach(session => {
            const date = parseDate(session.date);
            if (date.getTime() <= 0 || date.getFullYear() !== reportYear) return;
            if (session.mode !== 'Thực hành' && session.mode !== 'practice') return;
            if (effectiveRegion && getLearnerRegion(session.learner) !== effectiveRegion) return;
            if (!isRecordedPracticeSession(session)) return;
            const monthIndex = date.getMonth();
            monthlySessions.set(monthIndex, (monthlySessions.get(monthIndex) || 0) + 1);
            if (isRateEligiblePracticeSession(session)) {
                monthlyEligibleSessions.set(monthIndex, (monthlyEligibleSessions.get(monthIndex) || 0) + 1);
                if (isSuccessfulSession(session)) {
                    monthlyPassedSessions.set(monthIndex, (monthlyPassedSessions.get(monthIndex) || 0) + 1);
                }
            }
            if (isHistoricalPassSession(session)) {
                monthlyHistoricalPasses.set(monthIndex, (monthlyHistoricalPasses.get(monthIndex) || 0) + 1);
            }
        });
    }

    const periods = Array.from({ length: 12 }, (_, index) => {
        const date = new Date(reportYear, index, 1);
        const eligibleSessions = monthlyEligibleSessions.get(index) || 0;
        const passedSessions = monthlyPassedSessions.get(index) || 0;
        const historicalPasses = monthlyHistoricalPasses.get(index) || 0;
        const historicalOnlyPassRate = eligibleSessions === 0 && historicalPasses > 0;
        return {
            date,
            key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`,
            label: `${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`,
            shortLabel: `T${String(date.getMonth() + 1).padStart(2, '0')}`,
            isFuture: date > new Date(today.getFullYear(), today.getMonth(), 1),
            totalSessions: monthlySessions.get(index) || 0,
            eligibleSessions,
            passedSessions,
            historicalPasses,
            passRate: historicalOnlyPassRate
                ? 100
                : (eligibleSessions > 0 ? Math.round((passedSessions / eligibleSessions) * 10000) / 100 : null),
            historicalOnlyPassRate
        };
    });

    if (periods.every(period => period.totalSessions === 0)) {
        container.classList.add('is-empty');
        container.innerHTML = isOverviewTrendsLoading()
            ? '<div class="empty">Đang tải biểu đồ xu hướng thực hành…</div>'
            : `<div class="empty">Không có lượt thực hành ghi nhận của ${escapeHTML(effectiveRegion || 'toàn hệ thống')} trong năm ${reportYear}.</div>`;
        if (summary) summary.innerHTML = '';
        return;
    }

    const maxSessions = Math.max(...periods.map(period => period.totalSessions), 1);
    container.innerHTML = periods.map(period => {
        const height = period.totalSessions ? Math.max(12, Math.round((period.totalSessions / maxSessions) * 100)) : 0;
        const isSelected = period.key >= selectedStartKey && period.key <= selectedEndKey;
        return `
            <div class="ktv-month-column ${isSelected ? 'selected' : ''} ${period.isFuture ? 'future' : ''}" title="${period.label}: ${period.totalSessions} lượt thực hành ghi nhận${period.historicalOnlyPassRate ? '; 100% trên dữ liệu đạt lịch sử — hệ thống cũ không lưu lượt không đạt' : `; ${period.passedSessions}/${period.eligibleSessions} lượt đạt${period.historicalPasses ? `; ${period.historicalPasses} lượt đạt lịch sử không tính vào tỷ lệ` : ''}`}.">
                <strong>${period.totalSessions}</strong>
                <div class="ktv-month-bar-track">
                    <div class="ktv-month-bar" style="height: ${height}%;"></div>
                </div>
                <span class="ktv-month-label">${period.shortLabel}</span>
                <span class="ktv-month-rate">${period.passRate === null ? '—' : `${period.passRate}%${period.historicalOnlyPassRate ? '*' : ''}`}</span>
            </div>
        `;
    }).join('');

    const isMultiMonthRange = isFullCalendarMonthRange(activeStart, activeEnd)
        && !isFullCalendarMonth(activeStart, activeEnd);
    if (isMultiMonthRange) {
        const comparison = getOverviewComparisonPeriods();
        if (!effectiveRegion && dashboardReportMatchesSelectedPeriod()) {
            const currentMetrics = mapReportMetrics(dashboardReport?.summary?.current);
            const previousMetrics = mapReportMetrics(dashboardReport?.summary?.previous);
            const difference = currentMetrics.totalSessions - previousMetrics.totalSessions;
            const changeClass = difference > 0 ? 'positive' : (difference < 0 ? 'negative' : 'neutral');
            const changeText = difference === 0 ? 'Không đổi' : `${difference > 0 ? '↑' : '↓'} ${Math.abs(difference)} lượt`;
            if (summary) {
                summary.className = `ktv-monthly-summary ${changeClass}`;
                summary.innerHTML = `
                    <strong>${escapeHTML(comparison.currentLabel)}</strong>
                    <span>${changeText} so với ${escapeHTML(comparison.previousLabel)} · ${currentMetrics.passedEligibleAttempts}/${currentMetrics.rateEligibleAttempts} lượt đạt${currentMetrics.historicalPasses > 0 ? ` · ${currentMetrics.historicalPasses} lượt đạt lịch sử không tính vào tỷ lệ` : ''}</span>
                `;
            }
            return;
        }
        const rangeRows = reportMonthlyRows.filter(row => {
            const key = String(row?.month || '');
            return key >= selectedStartKey && key <= selectedEndKey;
        });
        const totalRecorded = rangeRows.reduce((acc, row) => acc + (Number(row.recorded_practice_count) || 0), 0);
        const totalEligible = rangeRows.reduce((acc, row) => acc + (Number(row.rate_eligible_attempt_count ?? row.graded_count) || 0), 0);
        const totalPassed = rangeRows.reduce((acc, row) => acc + (Number(row.passed_eligible_attempt_count ?? row.passed_count) || 0), 0);
        const totalHistorical = rangeRows.reduce((acc, row) => acc + (Number(row.historical_pass_count) || 0), 0);
        const historicalOnly = totalEligible === 0 && totalHistorical > 0;
        if (summary) {
            summary.className = 'ktv-monthly-summary neutral';
            summary.innerHTML = `
                <strong>${escapeHTML(comparison.currentLabel)}</strong>
                <span>${formatNumber.format(totalRecorded)} lượt ghi nhận · ${historicalOnly
                    ? '100% trên dữ liệu đạt lịch sử*'
                    : `${totalPassed}/${totalEligible} lượt đạt${totalHistorical > 0 ? ` · ${totalHistorical} lượt đạt lịch sử không tính vào tỷ lệ` : ''}`}</span>
            `;
        }
        return;
    }

    const matchedIndex = periods.findIndex(period => period.key === selectedStartKey);
    const selectedIndex = matchedIndex >= 0 ? matchedIndex : Math.min(today.getMonth(), periods.length - 1);
    const currentPeriod = periods[selectedIndex] || periods[Math.min(today.getMonth(), periods.length - 1)];
    let previousPeriod = periods[selectedIndex - 1];
    if (!previousPeriod && !effectiveRegion && matchedIndex === 0 && dashboardReportMatchesSelectedPeriod() && dashboardReport?.summary?.previous) {
        const prevMetrics = mapReportMetrics(dashboardReport.summary.previous);
        previousPeriod = {
            totalSessions: prevMetrics.totalSessions,
            eligibleSessions: prevMetrics.rateEligibleAttempts,
            passedSessions: prevMetrics.passedEligibleAttempts,
            historicalPasses: prevMetrics.historicalPasses
        };
    }
    if (!previousPeriod) {
        const previousDate = new Date(reportYear, 0, 1);
        previousDate.setMonth(previousDate.getMonth() - 1);
        const previousSessions = rows.filter(session => {
            const date = parseDate(session.date);
            return date.getFullYear() === previousDate.getFullYear()
                && date.getMonth() === previousDate.getMonth()
                && isPracticeSession(session)
                && (!effectiveRegion || getLearnerRegion(session.learner) === effectiveRegion);
        });
        previousPeriod = {
            totalSessions: previousSessions.filter(isRecordedPracticeSession).length,
            eligibleSessions: previousSessions.filter(isRateEligiblePracticeSession).length,
            passedSessions: previousSessions.filter(session => isRateEligiblePracticeSession(session) && isSuccessfulSession(session)).length,
            historicalPasses: previousSessions.filter(isHistoricalPassSession).length
        };
    }
    const difference = currentPeriod.totalSessions - previousPeriod.totalSessions;
    const changeClass = difference > 0 ? 'positive' : (difference < 0 ? 'negative' : 'neutral');
    const changeText = difference === 0 ? 'Không đổi' : `${difference > 0 ? '↑' : '↓'} ${Math.abs(difference)} lượt`;
    if (summary) {
        summary.className = `ktv-monthly-summary ${changeClass}`;
        summary.innerHTML = `
            <strong>${currentPeriod.label}</strong>
            <span>${currentPeriod.historicalOnlyPassRate
                ? `${changeText} so với tháng trước · 100% trên dữ liệu đạt lịch sử*`
                : `${changeText} so với tháng trước · ${currentPeriod.passedSessions}/${currentPeriod.eligibleSessions} lượt đạt${currentPeriod.historicalPasses > 0 ? ` · ${currentPeriod.historicalPasses} lượt đạt lịch sử không tính vào tỷ lệ` : ''}`}</span>
        `;
    }
}

function renderLearnerDetail(rows) {
    if (!state.selectedLearner) {
        els.learnerDetailCard?.classList.remove('visible');
        els.learnerDetailCard?.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('detail-open');
        if (els.learnerHistoryMeta) els.learnerHistoryMeta.innerHTML = '';
        return;
    }

    const wasVisible = els.learnerDetailCard?.classList.contains('visible');
    const usesLazyHistory = Boolean(state.selectedLearnerPersonId);
    if (usesLazyHistory && state.selectedLearnerHistoryLoading && !(state.currentLearnerRows || []).length) {
        if (els.learnerDetailTitle) els.learnerDetailTitle.textContent = getLearnerName(state.selectedLearner);
        if (els.learnerDetailSubtitle) els.learnerDetailSubtitle.textContent = 'Đang tải lịch sử hoạt động…';
        if (els.learnerHistoryBody) {
            els.learnerHistoryBody.innerHTML = '<tr><td colspan="6" class="empty">Đang tải lịch sử KTV…</td></tr>';
        }
        if (els.learnerHistoryMeta) els.learnerHistoryMeta.innerHTML = '';
        els.learnerDetailCard?.classList.add('visible');
        els.learnerDetailCard?.setAttribute('aria-hidden', 'false');
        document.body.classList.add('detail-open');
        return;
    }
    const sourceRows = usesLazyHistory ? (state.currentLearnerRows || []) : rows;
    const allLearnerRows = sourceRows.filter(item => item.learner === state.selectedLearner);

    if (!allLearnerRows.length) {
        els.learnerDetailCard?.classList.remove('visible');
        els.learnerDetailCard?.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('detail-open');
        if (els.learnerHistoryMeta) els.learnerHistoryMeta.innerHTML = '';
        return;
    }

    const ktvDevices = [...new Set(allLearnerRows.map(item => item.device))].sort();
    if (!state.detailDevicesTouched) {
        state.detailSelectedDevices = new Set(ktvDevices);
    }
    populatePopoverOptions('detailDeviceOptions', ktvDevices, state.detailSelectedDevices, () => {
        state.detailDevicesTouched = filterSelectionDiffersFromUniverse(state.detailSelectedDevices, ktvDevices);
    }, state.detailSearchDevice);

    const ktvLabs = [...new Set(allLearnerRows.map(item => item.lab))].sort((a, b) => a.localeCompare(b, 'vi'));
    if (!state.detailLabsTouched) {
        state.detailSelectedLabs = new Set(ktvLabs);
    }
    populatePopoverOptions('detailLabOptions', ktvLabs, state.detailSelectedLabs, () => {
        state.detailLabsTouched = filterSelectionDiffersFromUniverse(state.detailSelectedLabs, ktvLabs);
    }, state.detailSearchLab);

    let filteredHistory = [...allLearnerRows];
    filteredHistory = filteredHistory.filter(item => state.detailSelectedModes.has(item.mode || 'Thực hành'));
    filteredHistory = filteredHistory.filter(item => state.detailSelectedDevices.has(item.device));
    filteredHistory = filteredHistory.filter(item => state.detailSelectedLabs.has(item.lab));
    filteredHistory = filteredHistory.filter(item => state.detailSelectedStatuses.has(item.status));

    if (state.detailSortKey === 'duration') {
        filteredHistory.sort((a, b) => {
            const durA = Number(a.duration) || 0;
            const durB = Number(b.duration) || 0;
            return state.detailDurationSortDir === 'asc' ? durA - durB : durB - durA;
        });
    } else {
        filteredHistory.sort((a, b) => {
            const timeA = parseDate(a.date).getTime() + (a.time ? parseTimeMs(a.time) : 0);
            const timeB = parseDate(b.date).getTime() + (b.time ? parseTimeMs(b.time) : 0);
            return state.detailTimeSortDir === 'asc' ? timeA - timeB : timeB - timeA;
        });
    }

    const normalizeAssignmentPart = value => String(value || '').trim().toLocaleLowerCase('vi');
    const assignmentKey = (device, lab) => `${normalizeAssignmentPart(device)}\u001f${normalizeAssignmentPart(lab)}`;
    const learnerAssignments = trainingAssignments.filter(item => item.learner === state.selectedLearner);
    const assignedLabKeys = new Set(learnerAssignments.map(item => assignmentKey(item.device, item.lab)));
    const assignedDevices = new Set(learnerAssignments.map(item => normalizeAssignmentPart(item.device)).filter(Boolean));
    const assignedPracticeRows = allLearnerRows.filter(item =>
        item.mode === 'Thực hành' && assignedLabKeys.has(assignmentKey(item.device, item.lab))
    );
    const practicedAssignedLabs = new Set(assignedPracticeRows.map(item => assignmentKey(item.device, item.lab)));
    const practicedAssignedDevices = new Set(assignedPracticeRows.map(item => normalizeAssignmentPart(item.device)).filter(Boolean));
    const latest = getLatestSession(allLearnerRows);

    const guideSessionsCount = allLearnerRows.filter(item => item.mode === 'Hướng dẫn').length;
    const practiceSessionsCount = allLearnerRows.filter(item => item.mode === 'Thực hành').length;

    if (els.learnerDetailTitle) els.learnerDetailTitle.textContent = getLearnerName(state.selectedLearner);
    if (els.learnerDetailSubtitle) {
        const historyScope = state.sessionHistoryFrom && state.sessionHistoryTo
            ? `khoảng ${formatDate(state.sessionHistoryFrom)} – ${formatDate(state.sessionHistoryTo)}${state.sessionHistoryHasMore ? ' (trang đầu)' : ''}`
            : 'phạm vi dữ liệu hiện có';
        const totalSessions = usesLazyHistory ? state.selectedLearnerTotalSessions : allLearnerRows.length;
        const loadedNote = usesLazyHistory && state.selectedLearnerHistoryHasMore
            ? `; đã tải ${allLearnerRows.length}`
            : '';
        els.learnerDetailSubtitle.textContent = `${allLearnerRows[0]?.region || getLearnerRegion(state.selectedLearner)} • ${state.selectedLearner} • ${totalSessions} phiên hoạt động trong ${historyScope}${loadedNote}.`;
    }
    if (els.detailTotalSessions) {
        els.detailTotalSessions.textContent = usesLazyHistory
            ? state.selectedLearnerTotalSessions
            : allLearnerRows.length;
    }
    if (els.detailTotalSessionsSub) {
        els.detailTotalSessionsSub.innerHTML = `
            <div>${practiceSessionsCount} Thực hành</div>
            <div>${guideSessionsCount} Hướng dẫn</div>
        `;
    }
    if (els.detailUniqueLabs) {
        els.detailUniqueLabs.textContent = state.assignmentsLoaded
            ? `${practicedAssignedLabs.size} / ${assignedLabKeys.size}`
            : '— / —';
    }
    if (els.detailUniqueDevices) {
        els.detailUniqueDevices.textContent = state.assignmentsLoaded
            ? `${practicedAssignedDevices.size} / ${assignedDevices.size}`
            : '— / —';
    }
    if (els.detailLastTime) els.detailLastTime.textContent = latest ? formatDateTime(latest.date, latest.time) : 'N/A';
    renderDeviceDonutChart(allLearnerRows);
    renderHourlyBarChart(allLearnerRows);

    // Đánh số thứ tự lượt thực hành theo trình tự thời gian cho từng bài lab
    const attemptCounters = new Map();
    const sortedChronological = [...allLearnerRows].sort((a, b) => {
        return (a.startedAtMs || 0) - (b.startedAtMs || 0)
            || String(a.sessionId || '').localeCompare(String(b.sessionId || ''));
    });
    sortedChronological.forEach(s => {
        if (s.mode !== 'Thực hành') return;
        const key = `${s.device}\u001f${s.lab}`;
        const count = (attemptCounters.get(key) || 0) + 1;
        attemptCounters.set(key, count);
        s._attemptNumber = Number(s.practiceAttemptNo) || count;
    });

    const pageData = getPageSlice(filteredHistory, state.learnerDetailPage, LEARNER_HISTORY_PAGE_SIZE);
    state.learnerDetailPage = pageData.currentPage;
    if (els.learnerHistoryBody) {
        if (!pageData.rows.length) {
            els.learnerHistoryBody.innerHTML = '<tr><td colspan="6" class="empty">Không có phiên phù hợp với bộ lọc trong nhật ký.</td></tr>';
        } else {
            els.learnerHistoryBody.innerHTML = pageData.rows.map(item => `
                <tr>
                    <td>
                        <div><strong>${escapeHTML(formatDateTime(item.date, item.time))}</strong></div>
                    </td>
                    <td><span class="mode-pill ${item.mode === 'Hướng dẫn' ? 'mode-guide' : 'mode-practice'}">${escapeHTML(item.mode || 'Thực hành')}</span></td>
                    <td>${escapeHTML(item.device)}</td>
                    <td>
                        <div>${escapeHTML(item.lab)}</div>
                        <div style="font-size: 11px; color: var(--muted); margin-top: 2px;">${item.mode === 'Thực hành' ? `Lần thực hành ${item._attemptNumber || item.practiceAttemptNo || 1}` : 'Lượt hướng dẫn'}</div>
                    </td>
                    <td><span class="status-pill ${getStatusClass(item.status)}">${escapeHTML(item.status)}</span></td>
                    <td>${formatDuration(item.duration)}</td>
                </tr>
            `).join('');
        }
    }
    renderLearnerHistoryMeta(pageData, allLearnerRows.length, usesLazyHistory && state.selectedLearnerHistoryHasMore);
    els.learnerDetailCard?.classList.add('visible');
    els.learnerDetailCard?.setAttribute('aria-hidden', 'false');
    document.body.classList.add('detail-open');
    if (!wasVisible) window.requestAnimationFrame(() => els.learnerDetailClose?.focus());
}

function sameDay(a, b) {
    return a && b && toDateKey(a) === toDateKey(b);
}

function renderHourlyCalendar() {
    const monthSelect = document.getElementById('hourlyMonthSelect');
    const yearSelect = document.getElementById('hourlyYearSelect');
    const startText = document.getElementById('hourlyStartText');
    const endText = document.getElementById('hourlyEndText');
    const daysContainer = document.getElementById('hourlyDays');
    if (!daysContainer) return;

    if (monthSelect && !monthSelect.children.length) {
        monthSelect.innerHTML = Array.from({ length: 12 }, (_, index) => `<option value="${index}">Tháng ${index + 1}</option>`).join('');
    }
    if (yearSelect && !yearSelect.children.length) {
        const y = new Date().getFullYear();
        yearSelect.innerHTML = [y - 1, y, y + 1].map(year => `<option value="${year}">${year}</option>`).join('');
    }

    const month = state.hourlyCalendarMonth.getMonth();
    const year = state.hourlyCalendarMonth.getFullYear();

    if (monthSelect) monthSelect.value = month;
    if (yearSelect) yearSelect.value = year;
    if (startText) startText.textContent = formatDate(state.hourlyTempStartDate);
    if (endText) endText.textContent = formatDate(state.hourlyTempEndDate);

    const firstOfMonth = new Date(year, month, 1);
    const mondayOffset = (firstOfMonth.getDay() + 6) % 7;
    const gridStart = new Date(year, month, 1 - mondayOffset);
    const todayKey = fmtDate(new Date());
    const focusKey = state.hourlyCalendarFocusDate || todayKey;
    const days = [];
    for (let i = 0; i < 42; i += 1) {
        const day = new Date(gridStart);
        day.setDate(gridStart.getDate() + i);
        const key = toDateKey(day);
        const selectedStart = state.hourlyTempStartDate ? parseDate(state.hourlyTempStartDate) : null;
        const selectedEnd = state.hourlyTempEndDate ? parseDate(state.hourlyTempEndDate) : null;
        const inRange = selectedStart && selectedEnd && day >= selectedStart && day <= selectedEnd;
        const isSelected = sameDay(day, selectedStart) || sameDay(day, selectedEnd);
        const fullDateLabel = day.toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
        days.push(`
            <button type="button" role="gridcell" class="date-day ${day.getMonth() !== month ? 'outside' : ''} ${inRange ? 'in-range' : ''} ${isSelected ? 'selected' : ''}" data-hourly-date="${key}"
                tabindex="${key === focusKey ? '0' : '-1'}" aria-label="${escapeHTML(fullDateLabel)}" aria-selected="${isSelected ? 'true' : 'false'}" ${key === todayKey ? 'aria-current="date"' : ''}>
                ${day.getDate()}
            </button>
        `);
    }
    daysContainer.innerHTML = days.join('');
    daysContainer.querySelectorAll('[data-hourly-date]').forEach(button => {
        button.addEventListener('click', (e) => {
            e.stopPropagation();
            const selected = button.dataset.hourlyDate;
            if (!state.hourlyTempStartDate || (state.hourlyTempStartDate && state.hourlyTempEndDate)) {
                state.hourlyTempStartDate = selected;
                state.hourlyTempEndDate = '';
            } else if (parseDate(selected) < parseDate(state.hourlyTempStartDate)) {
                state.hourlyTempEndDate = state.hourlyTempStartDate;
                state.hourlyTempStartDate = selected;
            } else {
                state.hourlyTempEndDate = selected;
            }
            state.hourlyCalendarFocusDate = selected;
            renderHourlyCalendar();
            document.querySelector(`[data-hourly-date="${selected}"]`)?.focus();
        });
        button.addEventListener('keydown', event => {
            const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
            let nextDate = parseDate(button.dataset.hourlyDate);
            if (Object.hasOwn(offsets, event.key)) {
                nextDate.setDate(nextDate.getDate() + offsets[event.key]);
            } else if (event.key === 'PageUp' || event.key === 'PageDown') {
                nextDate.setMonth(nextDate.getMonth() + (event.key === 'PageUp' ? -1 : 1));
            } else if (event.key === 'Home' || event.key === 'End') {
                const weekday = (nextDate.getDay() + 6) % 7;
                nextDate.setDate(nextDate.getDate() + (event.key === 'Home' ? -weekday : 6 - weekday));
            } else {
                return;
            }
            event.preventDefault();
            const nextKey = fmtDate(nextDate);
            state.hourlyCalendarFocusDate = nextKey;
            state.hourlyCalendarMonth = new Date(nextDate.getFullYear(), nextDate.getMonth(), 1);
            renderHourlyCalendar();
            document.querySelector(`[data-hourly-date="${nextKey}"]`)?.focus();
        });
    });
}

function initHourlyDatePicker() {
    const picker = document.getElementById('hourlyDatePicker');
    const trigger = document.getElementById('hourlyDateTrigger');
    const panel = document.getElementById('hourlyDatePanel');
    const prevMonth = document.getElementById('hourlyPrevMonth');
    const nextMonth = document.getElementById('hourlyNextMonth');
    const monthSelect = document.getElementById('hourlyMonthSelect');
    const yearSelect = document.getElementById('hourlyYearSelect');
    const applyBtn = document.getElementById('hourlyApplyDate');
    const clearBtn = document.getElementById('hourlyClearDate');

    const closeHourlyPanel = ({ restoreFocus = false } = {}) => {
        picker?.classList.remove('open');
        trigger?.setAttribute('aria-expanded', 'false');
        if (restoreFocus) trigger?.focus();
    };

    renderHourlyCalendar();

    trigger?.addEventListener('click', (e) => {
        e.stopPropagation();
        state.hourlyTempStartDate = state.hourlyStartDate;
        state.hourlyTempEndDate = state.hourlyEndDate;
        state.hourlyCalendarFocusDate = state.hourlyStartDate || fmtDate(new Date());
        renderHourlyCalendar();
        const willOpen = !picker?.classList.contains('open');
        picker?.classList.toggle('open', willOpen);
        trigger.setAttribute('aria-expanded', String(willOpen));
        if (willOpen) {
            window.requestAnimationFrame(() => {
                const focusDay = document.querySelector(`[data-hourly-date="${state.hourlyCalendarFocusDate}"]`);
                if (focusDay) focusDay.focus();
                else panel?.focus();
            });
        }
    });

    panel?.addEventListener('click', (e) => e.stopPropagation());
    panel?.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            closeHourlyPanel({ restoreFocus: true });
            return;
        }
        trapDialogFocus(event, panel);
    });

    prevMonth?.addEventListener('click', (e) => {
        e.stopPropagation();
        state.hourlyCalendarMonth.setMonth(state.hourlyCalendarMonth.getMonth() - 1);
        state.hourlyCalendarFocusDate = fmtDate(state.hourlyCalendarMonth);
        renderHourlyCalendar();
    });

    nextMonth?.addEventListener('click', (e) => {
        e.stopPropagation();
        state.hourlyCalendarMonth.setMonth(state.hourlyCalendarMonth.getMonth() + 1);
        state.hourlyCalendarFocusDate = fmtDate(state.hourlyCalendarMonth);
        renderHourlyCalendar();
    });

    monthSelect?.addEventListener('change', (e) => {
        state.hourlyCalendarMonth.setMonth(parseInt(e.target.value, 10));
        state.hourlyCalendarFocusDate = fmtDate(state.hourlyCalendarMonth);
        renderHourlyCalendar();
    });

    yearSelect?.addEventListener('change', (e) => {
        state.hourlyCalendarMonth.setFullYear(parseInt(e.target.value, 10));
        state.hourlyCalendarFocusDate = fmtDate(state.hourlyCalendarMonth);
        renderHourlyCalendar();
    });

    applyBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        state.hourlyStartDate = state.hourlyTempStartDate;
        state.hourlyEndDate = state.hourlyTempEndDate;
        closeHourlyPanel({ restoreFocus: true });
        if (state.currentLearnerRows) {
            renderHourlyBarChart(state.currentLearnerRows);
        }
    });

    clearBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        state.hourlyStartDate = '';
        state.hourlyEndDate = '';
        state.hourlyTempStartDate = '';
        state.hourlyTempEndDate = '';
        renderHourlyCalendar();
        closeHourlyPanel({ restoreFocus: true });
        if (state.currentLearnerRows) {
            renderHourlyBarChart(state.currentLearnerRows);
        }
    });

    document.addEventListener('click', () => {
        closeHourlyPanel();
    });
}

function renderHourlyBarChart(learnerRows) {
    const container = document.getElementById('hourlyBarChartContainer');
    const dateText = document.getElementById('hourlyDateText');
    if (!container) return;

    state.currentLearnerRows = learnerRows;

    if (dateText) {
        if (state.hourlyStartDate && state.hourlyEndDate) {
            dateText.textContent = `${formatDate(state.hourlyStartDate)} - ${formatDate(state.hourlyEndDate)}`;
        } else if (state.hourlyStartDate) {
            dateText.textContent = `Từ ${formatDate(state.hourlyStartDate)}`;
        } else if (state.hourlyEndDate) {
            dateText.textContent = `Đến ${formatDate(state.hourlyEndDate)}`;
        } else {
            dateText.textContent = 'Tất cả thời gian';
        }
    }

    let filteredRows = learnerRows;
    if (state.hourlyStartDate || state.hourlyEndDate) {
        filteredRows = learnerRows.filter(item => {
            const date = parseDate(item.date);
            const start = state.hourlyStartDate ? parseDate(state.hourlyStartDate) : null;
            const end = state.hourlyEndDate ? parseDate(state.hourlyEndDate) : null;
            if (start && date < start) return false;
            if (end && date > end) return false;
            return true;
        });
    }

    const slots = [
        { label: '00:00 - 02:00', shortLabel: '00h', start: 0, end: 2, count: 0 },
        { label: '02:00 - 04:00', shortLabel: '02h', start: 2, end: 4, count: 0 },
        { label: '04:00 - 06:00', shortLabel: '04h', start: 4, end: 6, count: 0 },
        { label: '06:00 - 08:00', shortLabel: '06h', start: 6, end: 8, count: 0 },
        { label: '08:00 - 10:00', shortLabel: '08h', start: 8, end: 10, count: 0 },
        { label: '10:00 - 12:00', shortLabel: '10h', start: 10, end: 12, count: 0 },
        { label: '12:00 - 14:00', shortLabel: '12h', start: 12, end: 14, count: 0 },
        { label: '14:00 - 16:00', shortLabel: '14h', start: 14, end: 16, count: 0 },
        { label: '16:00 - 18:00', shortLabel: '16h', start: 16, end: 18, count: 0 },
        { label: '18:00 - 20:00', shortLabel: '18h', start: 18, end: 20, count: 0 },
        { label: '20:00 - 22:00', shortLabel: '20h', start: 20, end: 22, count: 0 },
        { label: '22:00 - 24:00', shortLabel: '22h', start: 22, end: 24, count: 0 }
    ];

    filteredRows.forEach(item => {
        let hour = 8;
        if (item.time) {
            const parts = item.time.split(':');
            hour = parseInt(parts[0], 10);
            if (isNaN(hour)) hour = 8;
        }
        const slot = slots.find(s => hour >= s.start && hour < s.end);
        if (slot) slot.count++;
    });

    if (!filteredRows.length) {
        container.innerHTML = '<div class="empty" style="padding: 24px; font-size: 12px;">Không có dữ liệu trong khoảng thời gian đã chọn.</div>';
        return;
    }

    const maxVal = Math.max(...slots.map(s => s.count), 1);

    const svgBars = slots.map((slot, idx) => {
        const x = 24 + idx * 25;
        const height = slot.count > 0 ? Math.max(Math.round((slot.count / maxVal) * 85), 8) : 2;
        const y = 115 - height;
        const HOURLY_BAR_COLORS = ['#e33f86', '#cf438f', '#aa4eac', '#7654c7', '#5d70d5', '#3aaed1'];
        const barColor = slot.count > 0 ? HOURLY_BAR_COLORS[idx % HOURLY_BAR_COLORS.length] : '#e4e7ec';

        return `
            <g class="bar-group">
                <title>${slot.label}: ${slot.count} lần làm bài</title>
                <rect x="${x}" y="${y}" width="16" height="${height}" rx="3" fill="${barColor}" class="bar-rect" />
                ${slot.count > 0 ? `<text x="${x + 8}" y="${y - 4}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#1e293b">${slot.count}</text>` : ''}
                <text x="${x + 8}" y="132" text-anchor="middle" font-size="9.5" font-weight="600" fill="#64748b">${slot.shortLabel}</text>
            </g>
        `;
    }).join('');

    container.innerHTML = `
        <svg viewBox="0 0 330 145" width="100%" height="145" style="overflow: visible;">
            <line x1="20" y1="30" x2="325" y2="30" stroke="#f1f5f9" stroke-width="1" />
            <line x1="20" y1="72" x2="325" y2="72" stroke="#f1f5f9" stroke-width="1" />
            <line x1="20" y1="115" x2="325" y2="115" stroke="#e2e8f0" stroke-width="1.5" />

            <text x="15" y="34" text-anchor="end" font-size="9" font-weight="600" fill="#94a3b8">${maxVal}</text>
            <text x="15" y="76" text-anchor="end" font-size="9" font-weight="600" fill="#94a3b8">${Math.round(maxVal / 2)}</text>
            <text x="15" y="119" text-anchor="end" font-size="9" font-weight="600" fill="#94a3b8">0</text>

            ${svgBars}
        </svg>
    `;
}

function aggregateBy(rows, key) {
    const map = new Map();
    rows.forEach(item => {
        if (!map.has(item[key])) {
            map.set(item[key], { name: item[key], sessions: 0, rateSessions: 0, completed: 0, duration: 0, durationCount: 0 });
        }
        const row = map.get(item[key]);
        row.sessions += 1;
        if ((item.mode === 'Thực hành' || item.mode === 'practice') && hasCompleteAttemptEvidence(item)) {
            row.rateSessions += 1;
            row.completed += isSuccessfulSession(item) ? 1 : 0;
        }
        if (Number(item.duration) > 0) {
            row.duration += Number(item.duration);
            row.durationCount += 1;
        }
    });
    return [...map.values()].map(item => ({
        ...item,
        completion: item.rateSessions ? Math.round((item.completed / item.rateSessions) * 100) : null,
        avgDuration: item.durationCount ? Math.round(item.duration / item.durationCount) : null
    }));
}

let BASE_REGION_CATALOG = [];

let REGION_CATALOG = [];
let REGION_FILTER_OPTIONS = [];

const REGION_SUMMARY_CACHE_KEY = 'ftc_dashboard_region_summary_v1';

function dashboardCacheSuffix() {
    const uid = String(state.currentUser?.user_id || state.currentUser?.userId || 'anon');
    const role = String(state.currentUser?.role || 'NONE').toUpperCase();
    const scopeKey = String(state.scopeSummary?.cache_key || state.currentUser?.data_scope || 'ALL');
    return `${uid}|${role}|${scopeKey}`;
}

async function fetchAndBuildRegionCatalog(versionHint = lastDashboardVersion) {
    const applyItems = items => {
        const groupMap = new Map();
        items.forEach(item => {
            const group = String(item.dashboard_group || '').trim();
            const regionCode = String(item.region_code || item.regionCode || '').trim();
            const regionName = String(item.region_name || item.regionName || '').trim();
            const label = regionName || regionCode;
            if (!group && !label) return;
            if (group && group.toLocaleLowerCase('vi') !== label.toLocaleLowerCase('vi')) {
                if (!groupMap.has(group)) groupMap.set(group, new Set());
                if (label) groupMap.get(group).add(label);
            } else if (label) {
                if (!groupMap.has(label)) groupMap.set(label, new Set());
            }
        });
        const catalog = [];
        groupMap.forEach((children, code) => {
            if (children.size > 0) {
                catalog.push({ code, children: [...children].sort((a, b) => a.localeCompare(b, 'vi')) });
            } else {
                catalog.push({ code });
            }
        });
        catalog.sort((a, b) => a.code.localeCompare(b.code, 'vi'));
        BASE_REGION_CATALOG = catalog;
        catalog.filter(region => region.children?.length).forEach(region => {
            state.detailReportExpandedRegions.add(region.code);
        });
        REGION_CATALOG = BASE_REGION_CATALOG.map(region => ({
            ...region,
            children: region.children ? [...region.children] : undefined
        }));
        REGION_FILTER_OPTIONS = REGION_CATALOG.flatMap(region => region.children || [region.code]);
    };

    try {
        const cacheVersion = String(versionHint || '');
        const scopedRegionCacheKey = `${REGION_SUMMARY_CACHE_KEY}:${dashboardCacheSuffix()}`;
        if (cacheVersion) {
            try {
                const cachedRaw = sessionStorage.getItem(scopedRegionCacheKey);
                if (cachedRaw) {
                    const cached = JSON.parse(cachedRaw);
                    if (cached && cached.version === cacheVersion && Array.isArray(cached.items) && cached.items.length > 0) {
                        applyItems(cached.items);
                        return;
                    }
                }
            } catch (_) {}
        }
        const params = new URLSearchParams({ summary: '1', scope: dashboardCacheSuffix() });
        if (cacheVersion) params.set('v', cacheVersion);
        const response = await fetchWithTimeout(`${API_BASE_URL}/roster/regions?${params.toString()}`, { cache: 'force-cache' }, 25_000);
        if (!response.ok) return;
        const payload = await response.json();
        const items = payload.data?.items || [];
        applyItems(items);
        if (cacheVersion && items.length > 0) {
            try {
                sessionStorage.setItem(scopedRegionCacheKey, JSON.stringify({ version: cacheVersion, items }));
            } catch (_) {}
        }
    } catch (error) {
        console.warn('Không tải được vùng từ database.', error);
    }
}

function getTechnicianOverviewGroup(technician) {
    if (!technician) return isBranchScopedRole() ? 'Chi nhánh' : 'FTC';
    if (isBranchScopedRole()) {
        return String(technician.branchName || technician.unitName || technician.unitCode || 'Chi nhánh').trim() || 'Chi nhánh';
    }
    return normalizeRegionName(technician.dashboardRegion || 'FTC');
}

function getLearnerRegion(learner) {
    const key = String(learner || '').trim().toLowerCase();
    return getTechnicianOverviewGroup(technicianByIdentity.get(key));
}

function normalizeRegionName(region, learner) {
    const value = String(region || '').trim();
    if (!value) return getLearnerRegion(learner);
    const directMatch = REGION_FILTER_OPTIONS.find(option => option.toLowerCase() === value.toLowerCase());
    return directMatch || value;
}

function getDetailReportDeviceGroups(rows) {
    const groups = [];
    const groupMap = new Map();

    const ensureGroup = (deviceName) => {
        const name = deviceName || 'Thiết bị chưa xác định';
        if (!groupMap.has(name)) {
            const group = { device: name, labs: [] };
            groupMap.set(name, group);
            groups.push(group);
        }
        return groupMap.get(name);
    };

    deviceCatalog.forEach(device => {
        const group = ensureGroup(device.device || device.device_name || device.model);
        (device.labs || []).forEach(lab => {
            if (lab && !group.labs.includes(lab)) group.labs.push(lab);
        });
    });

    rows.forEach(item => {
        const group = ensureGroup(item.device);
        if (item.lab && !group.labs.includes(item.lab)) group.labs.push(item.lab);
    });

    return groups.filter(group => group.labs.length > 0);
}

function detailReportCellKey(region, device, lab) {
    return `${region}\u001f${device}\u001f${lab}`;
}

function aggregateAuthoritativeMetrics(metrics = []) {
    const result = {
        population_count: 0,
        attempted_count: 0,
        completed_count: 0,
        attempt_count: 0,
        rate_eligible_attempt_count: 0,
        recorded_practice_count: 0,
        historical_pass_count: 0
    };
    metrics.forEach(metric => {
        Object.keys(result).forEach(key => { result[key] += Number(metric?.[key]) || 0; });
    });
    result.completion_rate = result.population_count
        ? Math.round((result.completed_count / result.population_count) * 1000) / 10
        : null;
    return result;
}

function aggregateAuthoritativeRows(rows = [], columns = []) {
    return {
        cells: Object.fromEntries(columns.map(column => [
            column.labId,
            aggregateAuthoritativeMetrics(rows.map(row => row.cells?.[column.labId]))
        ])),
        total: aggregateAuthoritativeMetrics(rows.map(row => row.total))
    };
}

function buildAuthoritativeRegionRows(reportRows = [], columns = []) {
    if (isBranchScopedRole()) {
        return [...reportRows].sort((a, b) => String(a.region?.name || a.region?.code || '').localeCompare(
            String(b.region?.name || b.region?.code || ''),
            'vi'
        ));
    }
    const remaining = new Set(reportRows);
    const normalized = value => String(value || '').trim().toLocaleLowerCase('vi');
    const matchesRegion = (row, values) => {
        const region = row.region || {};
        const candidates = [region.name, region.region_name, region.code, region.region_code].map(normalized);
        return values.some(value => candidates.includes(normalized(value)));
    };
    const result = [];
    const emptyRow = region => ({
        region,
        cells: Object.fromEntries(columns.map(column => [column.labId, aggregateAuthoritativeMetrics([])])),
        total: aggregateAuthoritativeMetrics([])
    });

    REGION_CATALOG.forEach(region => {
        const children = region.children || [];
        if (children.length) {
            const matched = reportRows.filter(row => {
                const group = normalized(row.region?.dashboard_group);
                return group === normalized(region.code) || matchesRegion(row, children);
            });
            matched.forEach(row => remaining.delete(row));
            const aggregate = matched.length
                ? aggregateAuthoritativeRows(matched, columns)
                : emptyRow({ code: region.code, name: region.code });
            result.push({
                region: { code: region.code, name: region.code },
                ...aggregate,
                isParent: true,
                isExpanded: state.detailReportExpandedRegions.has(region.code)
            });
            if (state.detailReportExpandedRegions.has(region.code)) {
                children.forEach(child => {
                    const childRows = matched.filter(row => matchesRegion(row, [child]));
                    result.push({
                        ...(childRows.length
                            ? aggregateAuthoritativeRows(childRows, columns)
                            : emptyRow({ code: child, name: child })),
                        region: { ...(childRows[0]?.region || {}), code: childRows[0]?.region?.code || child, name: child },
                        isChild: true
                    });
                });
            }
            return;
        }

        const matched = reportRows.filter(row => matchesRegion(row, [region.code]));
        matched.forEach(row => remaining.delete(row));
        result.push(matched.length ? {
            region: matched[0].region || { code: region.code, name: region.code },
            ...aggregateAuthoritativeRows(matched, columns)
        } : emptyRow({ code: region.code, name: region.code }));
    });

    [...remaining]
        .sort((a, b) => String(a.region?.name || '').localeCompare(String(b.region?.name || ''), 'vi'))
        .forEach(row => result.push(row));
    return result;
}

function reportMatrixHeader(groups, columns, firstLabel, lastLabel) {
    return `
        <tr class="report-device-header-row">
            <th class="report-region-head" rowspan="2" scope="col"><strong>${escapeHTML(firstLabel)}</strong></th>
            ${groups.map((group, index) => `<th class="report-device-group report-device-tone-${index % 5}" colspan="${(group.labs || []).length}" scope="colgroup">${escapeHTML(group.device?.name || group.device_name || '')}<span>${(group.labs || []).length} bài lab</span></th>`).join('')}
            <th class="report-summary-head" rowspan="2" scope="col">${escapeHTML(lastLabel)}</th>
        </tr>
        <tr class="report-lab-header-row">${columns.map(column => `<th class="report-lab-head report-device-tone-${column.groupIndex % 5} ${column.isFirst ? 'group-start' : ''} ${column.isLast ? 'group-end' : ''}" scope="col" title="${escapeHTML(`${column.device} • ${column.lab}`)}">${escapeHTML(column.lab)}</th>`).join('')}</tr>`;
}

function renderBranchReportDrilldown(reportMatrix, groups, columns, completionCell) {
    const branchScoped = isBranchScopedRole();
    const drilldownRegions = reportMatrix.branch_drilldown?.regions || [];
    let selectedRegion = drilldownRegions.find(item => String(item.region?.code || '') === state.branchMatrixRegionCode);
    if (branchScoped && !selectedRegion && state.branchMatrixUnitCode) {
        selectedRegion = drilldownRegions.find(item => (item.branches || []).some(
            b => String(b.unit_code || '') === state.branchMatrixUnitCode
        ));
        if (selectedRegion) {
            state.branchMatrixRegionCode = String(selectedRegion.region?.code || '');
        }
    }
    if (!selectedRegion) {
        state.branchMatrixRegionCode = '';
        state.branchMatrixUnitCode = '';
        if (els.branchMatrixCard) els.branchMatrixCard.hidden = true;
        if (els.branchKtvMatrixCard) els.branchKtvMatrixCard.hidden = true;
        return;
    }

    const branches = selectedRegion.branches || [];
    if (branchScoped) {
        if (els.branchMatrixCard) els.branchMatrixCard.hidden = true;
    } else {
        els.branchMatrixCard.hidden = false;
    }
    els.branchMatrixTitle.textContent = `Chi nhánh thuộc ${selectedRegion.region?.name || selectedRegion.region?.code || ''}`;
    els.branchMatrixHead.innerHTML = reportMatrixHeader(groups, columns, 'Chi nhánh', 'Tổng');
    els.branchMatrixBody.innerHTML = branches.map(branch => `
        <tr class="branch-report-row ${String(branch.unit_code) === state.branchMatrixUnitCode ? 'is-selected' : ''}">
            <th class="report-region-cell" scope="row"><button type="button" class="branch-report-open" data-branch-unit-code="${escapeHTML(branch.unit_code)}">${escapeHTML(branch.name || branch.unit_code)}</button></th>
            ${columns.map(column => completionCell(branch.cells?.[column.labId], column.isFirst ? 'group-start' : '')).join('')}
            ${completionCell(branch.total, 'report-row-total', true)}
        </tr>`).join('') || `<tr><td colspan="${columns.length + 2}" class="empty">Khu vực này chưa có chi nhánh trong danh mục tổ chức.</td></tr>`;
    const branchAggregate = aggregateAuthoritativeRows(branches, columns);
    els.branchMatrixFoot.innerHTML = `<tr><th class="report-region-cell report-grand-label" scope="row">Tổng khu vực</th>${columns.map(column => completionCell(branchAggregate.cells?.[column.labId], column.isFirst ? 'group-start' : '')).join('')}${completionCell(branchAggregate.total, 'report-row-total report-grand-total', true)}</tr>`;

    els.branchMatrixBody.querySelectorAll('[data-branch-unit-code]').forEach(button => {
        button.addEventListener('click', () => {
            state.branchMatrixUnitCode = button.dataset.branchUnitCode || '';
            renderBranchReportDrilldown(reportMatrix, groups, columns, completionCell);
            els.branchKtvMatrixTitle?.focus({ preventScroll: true });
            els.branchKtvMatrixCard?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
    });

    const selectedBranch = branches.find(item => String(item.unit_code || '') === state.branchMatrixUnitCode);
    if (!selectedBranch) {
        state.branchMatrixUnitCode = '';
        els.branchKtvMatrixCard.hidden = true;
        return;
    }

    const technicians = selectedBranch.technicians || [];
    const passMetricCell = (cell = {}, extraClass = '') => {
        const passes = Number(cell.passed_eligible_attempt_count ?? cell.pass_count) || 0;
        const attempts = Number(cell.rate_eligible_attempt_count ?? cell.attempt_count) || 0;
        const historicalPasses = Number(cell.historical_pass_count) || 0;
        const rate = attempts ? Math.round((passes / attempts) * 1000) / 10 : null;
        const cssClass = rate === null
            ? (historicalPasses > 0 ? 'report-cell-high' : 'report-cell-zero')
            : (rate >= 80 ? 'report-cell-high' : (rate >= 50 ? 'report-cell-medium' : 'report-cell-low'));
        const detail = historicalPasses > 0
            ? `${historicalPasses} lịch sử${rate === null ? '' : ` · ${rate}%`}`
            : (rate === null ? '—' : `${rate}%`);
        return `<td class="report-metric-cell ${cssClass} ${extraClass}" title="${escapeHTML(`${passes} lượt đạt / ${attempts} lượt thực hành${historicalPasses ? ` • ${historicalPasses} lượt đạt lịch sử` : ''}`)}"><strong>${passes}/${attempts}</strong><span>${detail}</span></td>`;
    };
    els.branchKtvMatrixCard.hidden = false;
    els.branchKtvMatrixTitle.textContent = `KTV thuộc chi nhánh ${selectedBranch.name || selectedBranch.unit_code}`;
    els.branchKtvMatrixHead.innerHTML = `
        <tr class="report-device-header-row">
            <th class="ktv-stt-head" rowspan="2" scope="col">STT</th>
            <th class="ktv-code-head" rowspan="2" scope="col">Mã NV</th>
            <th class="ktv-info-head" rowspan="2" scope="col">Kỹ thuật viên</th>
            ${groups.map((group, index) => `<th class="report-device-group report-device-tone-${index % 5}" colspan="${(group.labs || []).length}" scope="colgroup">${escapeHTML(group.device?.name || group.device_name || '')}<span>${(group.labs || []).length} bài lab</span></th>`).join('')}
            <th class="ktv-total-head" rowspan="2" scope="col">Đạt / lượt thực hành</th>
            <th class="ktv-rate-head" rowspan="2" scope="col">Tỷ lệ</th>
        </tr>
        <tr class="report-lab-header-row">${columns.map(column => `<th class="report-lab-head report-device-tone-${column.groupIndex % 5} ${column.isFirst ? 'group-start' : ''}" scope="col">${escapeHTML(column.lab)}</th>`).join('')}</tr>`;
    els.branchKtvMatrixBody.innerHTML = technicians.map((technician, index) => {
        const totalAttempts = Number(technician.total?.rate_eligible_attempt_count ?? technician.total?.attempt_count) || 0;
        const totalPasses = Number(technician.total?.passed_eligible_attempt_count ?? technician.total?.pass_count) || 0;
        const totalHistoricalPasses = Number(technician.total?.historical_pass_count) || 0;
        const totalRate = totalAttempts ? Math.round((totalPasses / totalAttempts) * 1000) / 10 : null;
        const totalClass = totalRate === null
            ? (totalHistoricalPasses > 0 ? 'report-cell-high' : 'report-cell-zero')
            : (totalRate >= 80 ? 'report-cell-high' : (totalRate >= 50 ? 'report-cell-medium' : 'report-cell-low'));
        return `
        <tr>
            <td class="ktv-stt-cell">${index + 1}</td>
            <td class="ktv-code-cell">${escapeHTML(technician.employee_id || '—')}</td>
            <th class="ktv-info-cell" scope="row"><div class="ktv-info-wrap"><span class="ktv-info-name">${escapeHTML(technician.display_name || technician.email || 'Chưa có tên')}</span><div class="ktv-info-meta"><span>${escapeHTML(technician.email || '')}</span></div></div></th>
            ${columns.map(column => passMetricCell(technician.cells?.[column.labId], column.isFirst ? 'group-start' : '')).join('')}
            <td class="ktv-total-cell ${totalClass}" title="${totalHistoricalPasses ? `${totalHistoricalPasses} lượt đạt lịch sử` : ''}"><strong>${totalPasses}/${totalAttempts}</strong></td>
            <td class="ktv-rate-cell ${totalClass}">${totalRate === null ? (totalHistoricalPasses > 0 ? `${totalHistoricalPasses} lịch sử` : '—') : `${totalRate}%`}</td>
        </tr>`;
    }).join('') || `<tr><td colspan="${columns.length + 5}" class="empty">Chi nhánh này chưa có KTV đang hoạt động.</td></tr>`;
    const technicianTotals = Object.fromEntries(columns.map(column => [column.labId, { pass_count: 0, attempt_count: 0, historical_pass_count: 0 }]));
    const overall = { pass_count: 0, attempt_count: 0, historical_pass_count: 0 };
    technicians.forEach(technician => {
        columns.forEach(column => {
            technicianTotals[column.labId].pass_count += Number(technician.cells?.[column.labId]?.pass_count) || 0;
            technicianTotals[column.labId].attempt_count += Number(technician.cells?.[column.labId]?.attempt_count) || 0;
            technicianTotals[column.labId].historical_pass_count += Number(technician.cells?.[column.labId]?.historical_pass_count) || 0;
        });
        overall.pass_count += Number(technician.total?.pass_count) || 0;
        overall.attempt_count += Number(technician.total?.attempt_count) || 0;
        overall.historical_pass_count += Number(technician.total?.historical_pass_count) || 0;
    });
    const overallRate = overall.attempt_count ? Math.round((overall.pass_count / overall.attempt_count) * 1000) / 10 : null;
    els.branchKtvMatrixFoot.innerHTML = `<tr><td class="ktv-footer-stt" aria-hidden="true"></td><td class="ktv-footer-code" aria-hidden="true"></td><th class="ktv-footer-label" scope="row">Tổng chi nhánh</th>${columns.map(column => passMetricCell(technicianTotals[column.labId], column.isFirst ? 'group-start' : '')).join('')}<td class="ktv-footer-total"><strong>${overall.pass_count}/${overall.attempt_count}</strong></td><td class="ktv-footer-rate">${overallRate === null ? (overall.historical_pass_count > 0 ? `${overall.historical_pass_count} lịch sử` : '—') : `${overallRate}%`}</td></tr>`;
}

function renderAuthoritativeDetailedReport(reportMatrix) {
    if (!els.detailReportHead || !els.detailReportBody || !els.detailReportFoot) return;
    const groups = reportMatrix.device_groups || [];
    const qualityNote = document.getElementById('detailReportDataQuality');
    setDeveloperDiagnosticNotice(
        qualityNote,
        'Toàn bộ KTV và bài lab đang hoạt động; lượt ghi nhận gồm dữ liệu hợp lệ và kết quả đạt lịch sử.'
    );
    const columns = groups.flatMap((group, groupIndex) => (group.labs || []).map((lab, labIndex) => ({
        device: group.device?.name || group.device?.device_name || group.device_name || '',
        deviceId: group.device?.device_id || group.device_id || '',
        lab: lab.name || lab.lab_name || '',
        labId: lab.lab_id || '',
        groupIndex,
        isFirst: labIndex === 0,
        isLast: labIndex === group.labs.length - 1
    })));
    const metricCell = (cell = {}, extraClass = '', aggregate = false) => {
        const population = Number(cell.population_count) || 0;
        const completed = Number(cell.completed_count) || 0;
        const rate = cell.completion_rate === null || cell.completion_rate === undefined
            ? null
            : Number(cell.completion_rate);
        if (!population || rate === null) {
            return `<td class="report-metric-cell report-cell-zero ${extraClass}" title="Không có KTV đang hoạt động trong phạm vi"><strong>—</strong><span aria-hidden="true">&nbsp;</span></td>`;
        }
        const cssClass = rate >= 80 ? 'report-cell-high' : (rate >= 50 ? 'report-cell-medium' : 'report-cell-low');
        const attempted = Number(cell.attempted_count) || 0;
        const eligibleAttempts = Number(cell.rate_eligible_attempt_count ?? cell.attempt_count) || 0;
        const recordedPractices = Number(cell.recorded_practice_count) || eligibleAttempts;
        const historicalPasses = Number(cell.historical_pass_count) || 0;
        const unit = aggregate ? 'cặp KTV–bài' : 'KTV';
        return `<td class="report-metric-cell ${cssClass} ${extraClass}" title="${escapeHTML(`${completed}/${population} ${unit} đã đạt • ${attempted} ${unit} đã thực hành • ${recordedPractices} lượt ghi nhận${historicalPasses ? `, gồm ${historicalPasses} lượt đạt lịch sử` : ''}`)}"><strong>${completed}/${population}</strong><span>${rate}%</span></td>`;
    };
    const branchScoped = isBranchScopedRole();
    els.detailReportHead.innerHTML = reportMatrixHeader(groups, columns, branchScoped ? 'Chi nhánh' : 'Khu vực / CN', 'Tổng');
    const visibleRows = buildAuthoritativeRegionRows(reportMatrix.rows || [], columns);
    const drilldownRegions = reportMatrix.branch_drilldown?.regions || [];
    const normalizeRegionLabel = value => String(value || '').trim().toLocaleLowerCase('vi');
    const visibleRegionCount = visibleRows.filter(row => !row.isParent).length;
    els.detailReportBody.innerHTML = visibleRows.map(row => {
        const region = row.region || {};
        const regionName = region.name || region.region_name || region.code || region.region_code || '';
        const locationLabel = regionName;
        const rowClass = row.isParent ? 'report-region-parent' : (row.isChild ? 'report-region-child' : '');
        const regionCode = String(region.code || region.region_code || '');
        if (branchScoped) {
            let directRegionCode = '';
            let matchedBranch = null;
            for (const candidateReg of drilldownRegions) {
                const found = (candidateReg.branches || []).find(item => (
                    String(item.unit_code || '') === regionCode
                    || normalizeRegionLabel(item.name || item.unit_code) === normalizeRegionLabel(regionName)
                ));
                if (found) {
                    directRegionCode = String(candidateReg.region?.code || '');
                    matchedBranch = found;
                    break;
                }
            }
            const directUnitCode = String(matchedBranch?.unit_code || regionCode);
            const branchButton = matchedBranch
                ? `<button type="button" class="report-region-label report-region-open" data-direct-branch-unit="${escapeHTML(directUnitCode)}" data-direct-branch-region="${escapeHTML(directRegionCode)}"><span class="report-region-spacer"></span>${escapeHTML(locationLabel)}</button>`
                : `<div class="report-region-label"><span class="report-region-spacer"></span>${escapeHTML(locationLabel)}</div>`;
            return `<tr class="${directUnitCode && directUnitCode === state.branchMatrixUnitCode ? 'is-selected' : ''}"><th class="report-region-cell" scope="row">${branchButton}</th>${columns.map(column => metricCell(row.cells?.[column.labId], column.isFirst ? 'group-start' : '')).join('')}${metricCell(row.total, 'report-row-total', true)}</tr>`;
        }
        const drilldownRegion = row.isParent ? null : drilldownRegions.find(item => {
            const candidate = item.region || {};
            return String(candidate.code || '') === regionCode
                || normalizeRegionLabel(candidate.name) === normalizeRegionLabel(regionName);
        });
        const drilldownRegionCode = String(drilldownRegion?.region?.code || '');
        const regionLabel = row.isParent
            ? `<button type="button" class="report-region-toggle" data-report-region-toggle="${escapeHTML(regionName)}" aria-expanded="${row.isExpanded}"><span>${row.isExpanded ? '▾' : '▸'}</span>${escapeHTML(regionName)}</button>`
            : (drilldownRegion
                ? `<button type="button" class="report-region-label report-region-open" data-branch-region-code="${escapeHTML(drilldownRegionCode)}">${row.isChild ? '<span class="report-region-bullet">•</span>' : '<span class="report-region-spacer"></span>'}${escapeHTML(locationLabel)}</button>`
                : `<div class="report-region-label">${row.isChild ? '<span class="report-region-bullet">•</span>' : '<span class="report-region-spacer"></span>'}${escapeHTML(locationLabel)}</div>`);
        return `<tr class="${rowClass} ${drilldownRegionCode === state.branchMatrixRegionCode ? 'is-selected' : ''}"><th class="report-region-cell" scope="row">${regionLabel}</th>${columns.map(column => metricCell(row.cells?.[column.labId], column.isFirst ? 'group-start' : '')).join('')}${metricCell(row.total, 'report-row-total', true)}</tr>`;
    }).join('') || `<tr><td colspan="${columns.length + 2}" class="empty">Không có KTV đang hoạt động trong danh mục ${branchScoped ? 'chi nhánh' : 'khu vực'}.</td></tr>`;
    const grand = reportMatrix.grand_total || {};
    els.detailReportFoot.innerHTML = `<tr><th class="report-region-cell report-grand-label" scope="row">${branchScoped ? 'Tổng các chi nhánh' : 'Tổng hệ thống'}</th>${columns.map(column => metricCell(grand.cells?.[column.labId], column.isFirst ? 'group-start' : '')).join('')}${metricCell(grand.total || grand, 'report-row-total report-grand-total', true)}</tr>`;
    const summaryValues = {
        detailReportPeriod: dashboardReport?.meta?.period?.label || getRangeLabel(),
        detailReportSessions: formatNumber.format(Number(grand.total?.recorded_practice_count ?? grand.recorded_practice_count ?? grand.total?.rate_eligible_attempt_count ?? grand.rate_eligible_attempt_count) || 0),
        detailReportRegions: formatNumber.format(visibleRegionCount),
        detailReportLabs: formatNumber.format(columns.length),
        detailReportCompletion: grand.total?.completion_rate === null || grand.completion_rate === null
            ? '—'
            : `${Number(grand.total?.completion_rate ?? grand.completion_rate) || 0}%`
    };
    Object.entries(summaryValues).forEach(([id, value]) => {
        const element = document.getElementById(id);
        if (element) element.textContent = value;
    });
    els.detailReportBody.querySelectorAll('[data-report-region-toggle]').forEach(button => {
        button.addEventListener('click', () => {
            const region = button.dataset.reportRegionToggle;
            if (state.detailReportExpandedRegions.has(region)) state.detailReportExpandedRegions.delete(region);
            else state.detailReportExpandedRegions.add(region);
            renderAuthoritativeDetailedReport(reportMatrix);
        });
    });
    els.detailReportBody.querySelectorAll('[data-branch-region-code]').forEach(button => {
        button.addEventListener('click', () => {
            state.branchMatrixRegionCode = button.dataset.branchRegionCode || '';
            state.branchMatrixUnitCode = '';
            renderAuthoritativeDetailedReport(reportMatrix);
            els.branchMatrixTitle?.focus({ preventScroll: true });
            els.branchMatrixCard?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
    });
    els.detailReportBody.querySelectorAll('[data-direct-branch-unit]').forEach(button => {
        button.addEventListener('click', () => {
            state.branchMatrixRegionCode = button.dataset.directBranchRegion || '';
            state.branchMatrixUnitCode = button.dataset.directBranchUnit || '';
            renderAuthoritativeDetailedReport(reportMatrix);
            els.branchKtvMatrixTitle?.focus({ preventScroll: true });
            els.branchKtvMatrixCard?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
    });
    renderBranchReportDrilldown(reportMatrix, groups, columns, metricCell);
    const branchClose = document.getElementById('branchMatrixClose');
    if (branchClose) branchClose.onclick = () => {
        state.branchMatrixRegionCode = '';
        state.branchMatrixUnitCode = '';
        renderAuthoritativeDetailedReport(reportMatrix);
    };
    const technicianClose = document.getElementById('branchKtvMatrixClose');
    if (technicianClose) technicianClose.onclick = () => {
        state.branchMatrixUnitCode = '';
        renderBranchReportDrilldown(reportMatrix, groups, columns, metricCell);
    };
}

function resetLearnerDetailFilters() {
    state.detailSelectedModes = new Set(['Thực hành', 'Hướng dẫn']);
    state.detailSelectedDevices = new Set();
    state.detailDevicesTouched = false;
    state.detailSelectedLabs = new Set();
    state.detailLabsTouched = false;
    state.detailSelectedStatuses = new Set(['Đạt', 'Chưa đạt', 'Chưa có kết quả', 'Không đánh giá']);
    state.detailSearchDevice = '';
    state.detailSearchLab = '';
    state.learnerDetailPage = 1;

    document.querySelectorAll('#detailModeOptions input[type="checkbox"], #detailStatusOptions input[type="checkbox"]')
        .forEach(checkbox => { checkbox.checked = true; });
    ['detailDeviceSearch', 'detailLabSearch'].forEach(id => {
        const input = document.getElementById(id);
        if (input) input.value = '';
    });
}

function buildDetailReportIndex(rows) {
    const index = new Map();
    rows.forEach(item => {
        if (!isRateEligiblePracticeSession(item)) return;
        const region = item.region || getLearnerRegion(item.learner);
        const key = detailReportCellKey(region, item.device, item.lab);
        if (!index.has(key)) index.set(key, { attempts: 0, learners: new Set(), completedLearners: new Set(), duration: 0 });
        const cell = index.get(key);
        cell.attempts += 1;
        cell.learners.add(item.learner);
        if (isSuccessfulSession(item)) cell.completedLearners.add(item.learner);
        cell.duration += Number(item.duration) || 0;
    });
    return index;
}

function isExcludedFromKtvReportDenominator(item) {
    return String(item?.jobTitle || item?.job_title || '').trim() === 'Đội trưởng Triển khai bảo trì';
}

function getDetailReportEligibleLearners(regionKeys) {
    const regions = new Set(regionKeys);
    return new Set(technicianCatalog
        .filter(item => !item.isTerminated && !isExcludedFromKtvReportDenominator(item) && item.email && regions.has(item.dashboardRegion))
        .map(item => item.email));
}

function getDetailReportCell(index, regionKeys, column) {
    const eligibleLearners = getDetailReportEligibleLearners(regionKeys);
    const result = { attempts: 0, learners: new Set(), completedLearners: new Set(), duration: 0 };
    regionKeys.forEach(region => {
        const cell = index.get(detailReportCellKey(region, column.device, column.lab));
        if (!cell) return;
        result.attempts += cell.attempts;
        cell.learners.forEach(learner => result.learners.add(learner));
        cell.completedLearners.forEach(learner => result.completedLearners.add(learner));
        result.duration += cell.duration;
    });
    result.eligible = eligibleLearners.size;
    result.attempted = result.learners.size;
    result.completed = result.completedLearners.size;
    result.rate = result.eligible ? Math.round((result.completed / result.eligible) * 100) : null;
    result.avgDuration = result.attempts ? Math.round(result.duration / result.attempts) : 0;
    return result;
}

function getDetailReportTotal(index, regionKeys, columns) {
    const eligibleLearners = getDetailReportEligibleLearners(regionKeys);
    const result = { attempts: 0, attempted: 0, completed: 0, eligible: eligibleLearners.size * columns.length, duration: 0, isAggregate: true };
    columns.forEach(column => {
        const cell = getDetailReportCell(index, regionKeys, column);
        result.attempts += cell.attempts;
        result.attempted += cell.attempted;
        result.completed += cell.completed;
        result.duration += cell.duration;
    });
    result.rate = result.eligible ? Math.round((result.completed / result.eligible) * 100) : null;
    result.avgDuration = result.attempts ? Math.round(result.duration / result.attempts) : 0;
    return result;
}

function getDetailReportCellClass(cell) {
    if (cell.rate === null || !cell.attempts) return 'report-cell-zero';
    if (cell.rate >= 80) return 'report-cell-high';
    if (cell.rate >= 50) return 'report-cell-medium';
    return 'report-cell-low';
}

function renderDetailReportMetricCell(cell, extraClass = '') {
    if (!cell.eligible) return `<td class="report-metric-cell report-cell-zero ${extraClass}" title="Không có KTV trong phạm vi này"><strong>—</strong><span>N/A</span></td>`;
    if (!cell.attempts) return `<td class="report-metric-cell report-cell-zero ${extraClass}" title="Chưa có KTV thực hiện trong khoảng lọc"><strong>—</strong><span>Chưa có dữ liệu</span></td>`;
    const coverageUnit = cell.isAggregate ? 'lượt KTV-lab' : 'KTV';
    const title = `${cell.completed}/${cell.eligible} ${coverageUnit} hoàn thành • ${cell.attempted} ${coverageUnit} đã làm • ${cell.attempts} phiên • Trung bình ${formatDuration(cell.avgDuration)}`;
    return `
        <td class="report-metric-cell ${getDetailReportCellClass(cell)} ${extraClass}" title="${escapeHTML(title)}">
            <strong>${formatNumber.format(cell.completed)}/${formatNumber.format(cell.eligible)}</strong>
            <span>${cell.rate}%</span>
        </td>
    `;
}

function renderDetailedReport(rows) {
    if (!els.detailReportHead || !els.detailReportBody || !els.detailReportFoot) return;
    if (dashboardReport?.matrix && dashboardReportMatchesSelectedPeriod()) {
        renderAuthoritativeDetailedReport(dashboardReport.matrix);
        const qualityNote = document.getElementById('detailReportDataQuality');
        if (state.dashboardReportStatus === 'stale') {
            setDeveloperDiagnosticNotice(
                qualityNote,
                'Đang hiển thị bản báo cáo thành công gần nhất đúng với kỳ đã chọn; dữ liệu mới chưa đồng bộ được.'
            );
        }
        return;
    }
    const columns = Math.max(1, (deviceCatalog || []).reduce((sum, device) => sum + (device.labs || []).length, 0));
    els.detailReportHead.innerHTML = '';
    els.detailReportFoot.innerHTML = '';
    const isLoadingReport = state.dashboardReportStatus === 'loading' || state.dashboardReportDetailsLoading;
    const loadingScopeNoun = isBranchScopedRole() ? 'chi nhánh' : 'khu vực';
    if (isLoadingReport) {
        els.detailReportBody.innerHTML = `<tr class="table-loading-row"><td colspan="${columns + 2}"><div class="table-state"><span class="table-state-spinner" aria-hidden="true"></span><span>Đang tải báo cáo KTV theo ${loadingScopeNoun}…</span></div></td></tr>`;
        const qualityNote = document.getElementById('detailReportDataQuality');
        setDeveloperDiagnosticNotice(qualityNote, '');
        ['detailReportSessions', 'detailReportRegions', 'detailReportLabs', 'detailReportCompletion'].forEach(id => {
            const element = document.getElementById(id);
            if (element) element.textContent = '…';
        });
        return;
    }
    els.detailReportBody.innerHTML = `<tr><td colspan="${columns + 2}" class="empty">Không tải được báo cáo KTV theo ${loadingScopeNoun} cho kỳ đã chọn.</td></tr>`;
    const qualityNote = document.getElementById('detailReportDataQuality');
    setDeveloperDiagnosticNotice(
        qualityNote,
        'Không thể tải danh mục KTV đang hoạt động và phiên thực hành cho kỳ này; các chỉ số được để trống để tránh gây hiểu nhầm.'
    );
    ['detailReportSessions', 'detailReportRegions', 'detailReportLabs', 'detailReportCompletion'].forEach(id => {
        const element = document.getElementById(id);
        if (element) element.textContent = '—';
    });
}

const REGION_USAGE_COLORS = [
    '#2f6fed', '#e43f86', '#12a594', '#8b5cf6', '#f59e0b', '#0ea5e9',
    '#ef5da8', '#22a06b', '#6366f1', '#d97706', '#0891b2', '#c026d3'
];

function getRegionUsageYears() {
    const years = new Set([now.getFullYear()]);
    if (Number.isInteger(state.regionUsageYear) && state.regionUsageYear > 0) {
        years.add(state.regionUsageYear);
    }
    const { start, end } = getOverviewActiveRange();
    if (start) {
        const sy = parseDate(start).getFullYear();
        if (sy > 1970) years.add(sy);
    }
    if (end) {
        const ey = parseDate(end).getFullYear();
        if (ey > 1970) years.add(ey);
    }
    [...(dashboardReport?.monthly || []), ...(dashboardReport?.monthly_regions || [])].forEach(row => {
        const year = Number(String(row?.month || '').slice(0, 4));
        if (Number.isInteger(year) && year > 0) years.add(year);
    });
    sessions.forEach(session => {
        const date = parseDate(session.date);
        if (date.getTime() > 0) years.add(date.getFullYear());
    });
    return [...years].sort((left, right) => right - left);
}

function isPracticeSession(session) {
    return session?.mode === 'Thực hành' || session?.mode === 'practice';
}

const WEEK_DAY_LABELS = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];

function formatDateISO(d) {
    if (!d || isNaN(d.getTime())) return '';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

function getMondayOfWeek(d) {
    const date = new Date(d);
    const day = date.getDay();
    const diff = (day === 0 ? -6 : 1) - day;
    date.setDate(date.getDate() + diff);
    date.setHours(0, 0, 0, 0);
    return date;
}

function getSundayOfWeek(monday) {
    const sunday = new Date(monday);
    sunday.setDate(sunday.getDate() + 6);
    sunday.setHours(23, 59, 59, 999);
    return sunday;
}

function getISOWeekNumber(d) {
    const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const dayNum = date.getUTCDay() || 7;
    date.setUTCDate(date.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
    return Math.ceil((((date - yearStart) / 86400000) + 1) / 7);
}

function getWeekOptionsForYear(year) {
    const options = [];
    const jan1 = new Date(year, 0, 1);
    const firstMonday = getMondayOfWeek(jan1);
    const seen = new Set();
    for (let i = 0; i < 54; i++) {
        const m = new Date(firstMonday.getTime() + i * 7 * 86400000);
        const sun = getSundayOfWeek(m);
        if (m.getFullYear() !== year && sun.getFullYear() !== year) {
            if (m.getFullYear() > year) break;
            continue;
        }
        const key = formatDateISO(m);
        if (seen.has(key)) continue;
        seen.add(key);
        const wNum = getISOWeekNumber(m);
        const mStr = `${String(m.getDate()).padStart(2, '0')}/${String(m.getMonth() + 1).padStart(2, '0')}`;
        const sunStr = `${String(sun.getDate()).padStart(2, '0')}/${String(sun.getMonth() + 1).padStart(2, '0')}/${sun.getFullYear()}`;
        options.push({
            value: key,
            label: `Tuần ${wNum} (${mStr} - ${sunStr})`,
            weekNumber: wNum,
            monday: m,
            sunday: sun
        });
    }
    return options;
}

function getRegionUsageSeries(year) {
    const dbHeadcountByRegion = new Map();
    (dashboardReport?.monthly_regions || []).forEach(row => {
        const region = normalizeRegionName(row.region || 'FTC');
        const hc = Number(row.headcount) || 0;
        if (hc > (dbHeadcountByRegion.get(region) || 0)) {
            dbHeadcountByRegion.set(region, hc);
        }
    });
    const catalogHeadcountByRegion = new Map();
    technicianCatalog
        .filter(technician => !technician.isTerminated && !isExcludedFromKtvReportDenominator(technician) && (technician.email || technician.employeeId))
        .forEach(technician => {
            const region = getTechnicianOverviewGroup(technician);
            catalogHeadcountByRegion.set(region, (catalogHeadcountByRegion.get(region) || 0) + 1);
        });
    const headcountByRegion = new Map(dbHeadcountByRegion);
    catalogHeadcountByRegion.forEach((count, region) => {
        headcountByRegion.set(region, Math.max(headcountByRegion.get(region) || 0, count));
    });

    const { start: activeStart, end: activeEnd, mode: activeMode } = getOverviewActiveRange();
    const selectedStartKey = String(activeStart || '').slice(0, 7);
    const selectedEndKey = String(activeEnd || activeStart || '').slice(0, 7);
    const selectedStartYear = activeStart ? parseDate(activeStart).getFullYear() : year;
    const selectedEndYear = activeEnd ? parseDate(activeEnd).getFullYear() : selectedStartYear;
    const useSelectedMonthPeriod = activeMode === 'month'
        && Boolean(selectedStartKey && selectedEndKey)
        && year >= selectedStartYear
        && year <= selectedEndYear;

    const reportRows = (dashboardReport?.monthly_regions || []).filter(row => (
        Number(String(row?.month || '').slice(0, 4)) === year
    ));
    if (reportRows.length) {
        const periodPracticeByRegion = new Map();
        if (useSelectedMonthPeriod) {
            (dashboardReport?.monthly_regions || []).forEach(row => {
                const key = String(row?.month || '');
                if (key < selectedStartKey || key > selectedEndKey) return;
                const region = normalizeRegionName(row.region || 'FTC');
                periodPracticeByRegion.set(
                    region,
                    (periodPracticeByRegion.get(region) || 0) + (Number(row.recorded_practice_count) || 0)
                );
            });
        }
        const byRegion = new Map();
        reportRows.forEach(row => {
            const region = normalizeRegionName(row.region || 'FTC');
            if (!byRegion.has(region)) {
                byRegion.set(region, {
                    region,
                    headcount: Number(row.headcount) || 0,
                    monthly: new Map()
                });
            }
            const item = byRegion.get(region);
            const dbCount = headcountByRegion.get(region) || 0;
            item.headcount = Math.max(item.headcount, dbCount || Number(row.headcount) || 0);
            const monthIndex = Number(String(row.month || '').slice(5, 7)) - 1;
            if (monthIndex >= 0 && monthIndex < 12) {
                item.monthly.set(monthIndex, {
                    practiceSessions: Number(row.recorded_practice_count) || 0,
                    passedLearners: Number(row.passed_technicians) || 0
                });
            }
        });
        const currentYear = now.getFullYear();
        const observedMonthCount = year < currentYear ? 12 : (year === currentYear ? now.getMonth() + 1 : 0);
        return [...byRegion.values()]
            .sort((left, right) => left.region.localeCompare(right.region, 'vi', { numeric: true, sensitivity: 'base' }))
            .map((item, colorIndex) => {
                const months = Array.from({ length: 12 }, (_, monthIndex) => {
                    if (monthIndex >= observedMonthCount) return null;
                    const metric = item.monthly.get(monthIndex) || { practiceSessions: 0, passedLearners: 0 };
                    return {
                        month: monthIndex + 1,
                        ...metric,
                        headcount: item.headcount,
                        rate: item.headcount > 0
                            ? Math.round((metric.passedLearners / item.headcount) * 1000) / 10
                            : 0
                    };
                });
                const yearPracticeSessions = months.filter(Boolean)
                    .reduce((sum, month) => sum + month.practiceSessions, 0);
                const practiceSessions = useSelectedMonthPeriod
                    ? (periodPracticeByRegion.get(item.region) || 0)
                    : yearPracticeSessions;
                return {
                    region: item.region,
                    headcount: item.headcount,
                    color: REGION_USAGE_COLORS[colorIndex % REGION_USAGE_COLORS.length],
                    months,
                    practiceSessions,
                    yearPracticeSessions,
                    practiceScope: useSelectedMonthPeriod ? 'period' : 'year',
                    sessionsPerKtv: item.headcount > 0
                        ? Math.round((practiceSessions / item.headcount) * 10) / 10
                        : 0
                };
            })
            .filter(item => item.headcount > 0);
    }

    const activeLearnerIdentities = new Set(sessions.map(s => String(s.learner || s.technicianId || '').trim().toLowerCase()).filter(Boolean));
    const fallbackHeadcountByRegion = new Map();
    technicianCatalog
        .filter(technician => !technician.isTerminated && !isExcludedFromKtvReportDenominator(technician) && (technician.email || technician.employeeId))
        .forEach(technician => {
            const region = getTechnicianOverviewGroup(technician);
            fallbackHeadcountByRegion.set(region, (fallbackHeadcountByRegion.get(region) || 0) + 1);
        });
    dbHeadcountByRegion.forEach((count, region) => {
        fallbackHeadcountByRegion.set(region, Math.max(fallbackHeadcountByRegion.get(region) || 0, count));
    });

    const practiceSessionsByRegionMonth = new Map();
    const passedLearnersByRegionMonth = new Map();
    const periodPracticeByRegionFallback = new Map();

    sessions.forEach(session => {
        const date = parseDate(session.date);
        if (date.getTime() <= 0) return;
        const region = getLearnerRegion(session.learner);
        if (!fallbackHeadcountByRegion.has(region)) {
            fallbackHeadcountByRegion.set(region, 0);
        }
        const learnerIdentity = String(session.learner || session.technicianId || '').trim().toLowerCase();
        if (!learnerIdentity) return;
        if (!isRecordedPracticeSession(session)) return;
        if (useSelectedMonthPeriod) {
            const ym = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
            if (ym >= selectedStartKey && ym <= selectedEndKey) {
                periodPracticeByRegionFallback.set(region, (periodPracticeByRegionFallback.get(region) || 0) + 1);
            }
        }
        if (date.getFullYear() !== year) return;
        const monthIndex = date.getMonth();
        const bucketKey = `${region}\u001f${monthIndex}`;
        practiceSessionsByRegionMonth.set(bucketKey, (practiceSessionsByRegionMonth.get(bucketKey) || 0) + 1);
        if (!isCompletionEvidenceSession(session)) return;
        if (!passedLearnersByRegionMonth.has(bucketKey)) passedLearnersByRegionMonth.set(bucketKey, new Set());
        passedLearnersByRegionMonth.get(bucketKey).add(learnerIdentity);
    });

    const currentYear = now.getFullYear();
    const observedMonthCount = year < currentYear ? 12 : (year === currentYear ? now.getMonth() + 1 : 0);
    return [...fallbackHeadcountByRegion.entries()]
        .sort(([left], [right]) => left.localeCompare(right, 'vi', { numeric: true, sensitivity: 'base' }))
        .map(([region, headcount], colorIndex) => {
            const months = Array.from({ length: 12 }, (_, monthIndex) => {
                if (monthIndex >= observedMonthCount) return null;
                const bucketKey = `${region}\u001f${monthIndex}`;
                const practiceSessions = practiceSessionsByRegionMonth.get(bucketKey) || 0;
                const passedLearners = passedLearnersByRegionMonth.get(bucketKey)?.size || 0;
                return {
                    month: monthIndex + 1,
                    practiceSessions,
                    passedLearners,
                    headcount,
                    rate: headcount > 0
                        ? Math.round((passedLearners / headcount) * 1000) / 10
                        : 0
                };
            });
            const observedMonths = months.filter(Boolean);
            const yearPracticeSessions = observedMonths.reduce((sum, month) => sum + month.practiceSessions, 0);
            const practiceSessions = useSelectedMonthPeriod
                ? (periodPracticeByRegionFallback.get(region) || 0)
                : yearPracticeSessions;
            const sessionsPerKtv = headcount > 0
                ? Math.round((practiceSessions / headcount) * 10) / 10
                : 0;
            return {
                region,
                headcount,
                color: REGION_USAGE_COLORS[colorIndex % REGION_USAGE_COLORS.length],
                months,
                practiceSessions,
                yearPracticeSessions,
                practiceScope: useSelectedMonthPeriod ? 'period' : 'year',
                sessionsPerKtv
            };
        })
        .filter(item => item.headcount > 0);
}

function getRegionUsageWeekSeries(mondayDateStr) {
    const monday = mondayDateStr ? parseDate(mondayDateStr) : getMondayOfWeek(now);
    monday.setHours(0, 0, 0, 0);
    const weekStartMs = monday.getTime();
    const weekEndMs = weekStartMs + 7 * 86400000;

    const days = [0, 1, 2, 3, 4, 5, 6].map(dayIndex => {
        const d = new Date(monday.getTime() + dayIndex * 86400000);
        const dStr = formatDateISO(d);
        const dmStr = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
        return {
            dayIndex,
            date: d,
            dateStr: dStr,
            dmStr,
            label: WEEK_DAY_LABELS[dayIndex],
            displayLabel: `${WEEK_DAY_LABELS[dayIndex]} (${dmStr})`
        };
    });

    const today = new Date();
    today.setHours(23, 59, 59, 999);

    const sourceRows = dashboardReport?.weekly_regions?.length
        ? dashboardReport.weekly_regions
        : (dashboardReport?.daily_regions || []);
    const reportRows = sourceRows.filter(row => {
        const rowDay = String(row?.day || '').trim();
        return days.some(d => d.dateStr === rowDay);
    });

    if (reportRows.length) {
        const byRegion = new Map();
        reportRows.forEach(row => {
            const region = normalizeRegionName(row.region || 'FTC');
            if (!byRegion.has(region)) {
                byRegion.set(region, {
                    region,
                    headcount: Number(row.headcount) || 0,
                    periodPassedLearners: Number(row.period_passed_technicians) || 0,
                    periodPracticeSessions: Number(row.period_recorded_practice_count) || 0,
                    hasPeriodPassed: row.period_passed_technicians !== undefined && row.period_passed_technicians !== null,
                    daily: new Map()
                });
            }
            const item = byRegion.get(region);
            item.headcount = Math.max(item.headcount, Number(row.headcount) || 0);
            if (row.period_passed_technicians !== undefined && row.period_passed_technicians !== null) {
                item.periodPassedLearners = Math.max(item.periodPassedLearners, Number(row.period_passed_technicians) || 0);
                item.hasPeriodPassed = true;
            }
            if (row.period_recorded_practice_count !== undefined && row.period_recorded_practice_count !== null) {
                item.periodPracticeSessions = Math.max(item.periodPracticeSessions, Number(row.period_recorded_practice_count) || 0);
            }
            const dayStr = String(row.day || '').trim();
            item.daily.set(dayStr, {
                practiceSessions: Number(row.recorded_practice_count) || 0,
                passedLearners: Number(row.passed_technicians) || 0
            });
        });

        (dashboardReport?.monthly_regions || []).forEach(row => {
            const region = normalizeRegionName(row.region || 'FTC');
            if (byRegion.has(region)) {
                const item = byRegion.get(region);
                item.headcount = Math.max(item.headcount, Number(row.headcount) || 0);
            }
        });

        return [...byRegion.values()]
            .sort((left, right) => left.region.localeCompare(right.region, 'vi', { numeric: true, sensitivity: 'base' }))
            .map((item, colorIndex) => {
                const dayMetrics = days.map(({ dayIndex, date, dateStr, dmStr, label, displayLabel }) => {
                    const isFuture = date > today;
                    if (isFuture) return null;

                    const metric = item.daily.get(dateStr) || { practiceSessions: 0, passedLearners: 0 };
                    const rate = item.headcount > 0
                        ? Math.round((metric.passedLearners / item.headcount) * 1000) / 10
                        : 0;

                    return {
                        dayIndex,
                        dayName: label,
                        date: dateStr,
                        dmStr,
                        displayLabel,
                        month: dayIndex + 1,
                        practiceSessions: metric.practiceSessions,
                        passedLearners: metric.passedLearners,
                        headcount: item.headcount,
                        rate
                    };
                });

                const observedDays = dayMetrics.filter(Boolean);
                const summedSessions = observedDays.reduce((sum, day) => sum + day.practiceSessions, 0);
                const practiceSessions = item.periodPracticeSessions || summedSessions;
                const periodPassedLearners = item.hasPeriodPassed
                    ? item.periodPassedLearners
                    : observedDays.reduce((maxVal, day) => Math.max(maxVal, day.passedLearners), 0);
                const periodRate = item.headcount > 0
                    ? Math.round((periodPassedLearners / item.headcount) * 1000) / 10
                    : 0;
                const sessionsPerKtv = item.headcount > 0
                    ? Math.round((practiceSessions / item.headcount) * 10) / 10
                    : 0;

                return {
                    region: item.region,
                    headcount: item.headcount,
                    color: REGION_USAGE_COLORS[colorIndex % REGION_USAGE_COLORS.length],
                    days: dayMetrics,
                    months: dayMetrics,
                    practiceSessions,
                    periodPassedLearners,
                    periodRate,
                    sessionsPerKtv
                };
            })
            .filter(item => item.headcount > 0);
    }

    const headcountByRegion = new Map();
    technicianCatalog
        .filter(technician => !technician.isTerminated && !isExcludedFromKtvReportDenominator(technician) && (technician.email || technician.employeeId))
        .forEach(technician => {
            const region = getTechnicianOverviewGroup(technician);
            headcountByRegion.set(region, (headcountByRegion.get(region) || 0) + 1);
        });

    const practiceSessionsByRegionDay = new Map();
    const passedLearnersByRegionDay = new Map();
    const passedLearnersByRegionWeek = new Map();
    const totalSessionsByRegionWeek = new Map();

    sessions.forEach(session => {
        const date = parseDate(session.date);
        const timeMs = date.getTime();
        if (isNaN(timeMs) || timeMs < weekStartMs || timeMs >= weekEndMs) return;

        const dayDiff = Math.floor((timeMs - weekStartMs) / 86400000);
        if (dayDiff < 0 || dayDiff > 6) return;

        const region = getLearnerRegion(session.learner);
        if (!headcountByRegion.has(region)) {
            headcountByRegion.set(region, 0);
        }

        if (!isRecordedPracticeSession(session)) return;

        const bucketKey = `${region}\u001f${dayDiff}`;
        practiceSessionsByRegionDay.set(bucketKey, (practiceSessionsByRegionDay.get(bucketKey) || 0) + 1);
        totalSessionsByRegionWeek.set(region, (totalSessionsByRegionWeek.get(region) || 0) + 1);

        if (!isCompletionEvidenceSession(session)) return;
        const learnerIdentity = String(session.learner || session.technicianId || '').trim().toLowerCase();
        if (!learnerIdentity) return;
        if (!passedLearnersByRegionDay.has(bucketKey)) {
            passedLearnersByRegionDay.set(bucketKey, new Set());
        }
        passedLearnersByRegionDay.get(bucketKey).add(learnerIdentity);
        if (!passedLearnersByRegionWeek.has(region)) {
            passedLearnersByRegionWeek.set(region, new Set());
        }
        passedLearnersByRegionWeek.get(region).add(learnerIdentity);
    });

    return [...headcountByRegion.entries()]
        .sort(([left], [right]) => left.localeCompare(right, 'vi', { numeric: true, sensitivity: 'base' }))
        .map(([region, headcount], colorIndex) => {
            const dayMetrics = days.map(({ dayIndex, date, dateStr, dmStr, label, displayLabel }) => {
                const isFuture = date > today;
                if (isFuture) return null;

                const bucketKey = `${region}\u001f${dayIndex}`;
                const practiceSessions = practiceSessionsByRegionDay.get(bucketKey) || 0;
                const passedLearners = passedLearnersByRegionDay.get(bucketKey)?.size || 0;
                const rate = headcount > 0
                    ? Math.round((passedLearners / headcount) * 1000) / 10
                    : 0;

                return {
                    dayIndex,
                    dayName: label,
                    date: dateStr,
                    dmStr,
                    displayLabel,
                    month: dayIndex + 1,
                    practiceSessions,
                    passedLearners,
                    headcount,
                    rate
                };
            });

            const practiceSessions = totalSessionsByRegionWeek.get(region) || 0;
            const periodPassedLearners = passedLearnersByRegionWeek.get(region)?.size || 0;
            const periodRate = headcount > 0
                ? Math.round((periodPassedLearners / headcount) * 1000) / 10
                : 0;
            const sessionsPerKtv = headcount > 0
                ? Math.round((practiceSessions / headcount) * 10) / 10
                : 0;

            return {
                region,
                headcount,
                color: REGION_USAGE_COLORS[colorIndex % REGION_USAGE_COLORS.length],
                days: dayMetrics,
                months: dayMetrics,
                practiceSessions,
                periodPassedLearners,
                periodRate,
                sessionsPerKtv
            };
        })
        .filter(item => item.headcount > 0);
}

function getRegionUsageDaySeries(fromDateStr, toDateStr) {
    const start = parseDate(fromDateStr || formatDateISO(now));
    const end = parseDate(toDateStr || fromDateStr || formatDateISO(now));
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) return [];
    start.setHours(0, 0, 0, 0);
    end.setHours(0, 0, 0, 0);

    const dayCount = Math.min(366, Math.max(1, Math.round((end.getTime() - start.getTime()) / 86400000) + 1));
    const multiYear = start.getFullYear() !== end.getFullYear();
    const days = Array.from({ length: dayCount }, (_, dayIndex) => {
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + dayIndex);
        const dateStr = formatDateISO(d);
        const dmStr = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
        const fullStr = `${dmStr}/${d.getFullYear()}`;
        return {
            dayIndex,
            date: d,
            dateStr,
            dmStr,
            axisLabel: multiYear ? `${dmStr}/${String(d.getFullYear()).slice(2)}` : dmStr,
            displayLabel: fullStr
        };
    });

    const today = new Date();
    today.setHours(23, 59, 59, 999);
    const startIso = days[0].dateStr;
    const endIso = days[days.length - 1].dateStr;

    const reportRows = (dashboardReport?.daily_regions || []).filter(row => {
        const rowDay = String(row?.day || '').trim();
        return rowDay >= startIso && rowDay <= endIso;
    });

    if (reportRows.length) {
        const byRegion = new Map();
        reportRows.forEach(row => {
            const region = normalizeRegionName(row.region || 'FTC');
            if (!byRegion.has(region)) {
                byRegion.set(region, {
                    region,
                    headcount: Number(row.headcount) || 0,
                    periodPassedLearners: Number(row.period_passed_technicians) || 0,
                    periodPracticeSessions: Number(row.period_recorded_practice_count) || 0,
                    hasPeriodPassed: row.period_passed_technicians !== undefined && row.period_passed_technicians !== null,
                    daily: new Map()
                });
            }
            const item = byRegion.get(region);
            item.headcount = Math.max(item.headcount, Number(row.headcount) || 0);
            if (row.period_passed_technicians !== undefined && row.period_passed_technicians !== null) {
                item.periodPassedLearners = Math.max(item.periodPassedLearners, Number(row.period_passed_technicians) || 0);
                item.hasPeriodPassed = true;
            }
            if (row.period_recorded_practice_count !== undefined && row.period_recorded_practice_count !== null) {
                item.periodPracticeSessions = Math.max(item.periodPracticeSessions, Number(row.period_recorded_practice_count) || 0);
            }
            const dayStr = String(row.day || '').trim();
            item.daily.set(dayStr, {
                practiceSessions: Number(row.recorded_practice_count) || 0,
                passedLearners: Number(row.passed_technicians) || 0
            });
        });

        (dashboardReport?.monthly_regions || []).forEach(row => {
            const region = normalizeRegionName(row.region || 'FTC');
            if (byRegion.has(region)) {
                const item = byRegion.get(region);
                item.headcount = Math.max(item.headcount, Number(row.headcount) || 0);
            }
        });

        return [...byRegion.values()]
            .sort((left, right) => left.region.localeCompare(right.region, 'vi', { numeric: true, sensitivity: 'base' }))
            .map((item, colorIndex) => {
                const dayMetrics = days.map(({ dayIndex, date, dateStr, dmStr, axisLabel, displayLabel }) => {
                    if (date > today) return null;
                    const metric = item.daily.get(dateStr) || { practiceSessions: 0, passedLearners: 0 };
                    const rate = item.headcount > 0
                        ? Math.round((metric.passedLearners / item.headcount) * 1000) / 10
                        : 0;
                    return {
                        dayIndex,
                        dayName: displayLabel,
                        date: dateStr,
                        dmStr,
                        axisLabel,
                        displayLabel,
                        month: dayIndex + 1,
                        practiceSessions: metric.practiceSessions,
                        passedLearners: metric.passedLearners,
                        headcount: item.headcount,
                        rate
                    };
                });

                const observedDays = dayMetrics.filter(Boolean);
                const summedSessions = observedDays.reduce((sum, day) => sum + day.practiceSessions, 0);
                const practiceSessions = item.periodPracticeSessions || summedSessions;
                const periodPassedLearners = item.hasPeriodPassed
                    ? item.periodPassedLearners
                    : observedDays.reduce((maxVal, day) => Math.max(maxVal, day.passedLearners), 0);
                const periodRate = item.headcount > 0
                    ? Math.round((periodPassedLearners / item.headcount) * 1000) / 10
                    : 0;
                const sessionsPerKtv = item.headcount > 0
                    ? Math.round((practiceSessions / item.headcount) * 10) / 10
                    : 0;

                return {
                    region: item.region,
                    headcount: item.headcount,
                    color: REGION_USAGE_COLORS[colorIndex % REGION_USAGE_COLORS.length],
                    days: dayMetrics,
                    months: dayMetrics,
                    dayCount,
                    practiceSessions,
                    periodPassedLearners,
                    periodRate,
                    sessionsPerKtv
                };
            })
            .filter(item => item.headcount > 0);
    }

    const headcountByRegion = new Map();
    technicianCatalog.forEach(item => {
        if (item.isTerminated || isExcludedFromKtvReportDenominator(item) || !(item.email || item.employeeId)) return;
        const region = getTechnicianOverviewGroup(item);
        headcountByRegion.set(region, (headcountByRegion.get(region) || 0) + 1);
    });

    const practiceByRegionDay = new Map();
    const passedByRegionDay = new Map();
    const passedByRegionPeriod = new Map();
    const totalByRegionPeriod = new Map();

    sessions.forEach(session => {
        const date = parseDate(session.date);
        if (date.getTime() <= 0) return;
        const dayStr = formatDateISO(date);
        if (dayStr < startIso || dayStr > endIso) return;
        const region = getLearnerRegion(session.learner);
        if (!headcountByRegion.has(region)) headcountByRegion.set(region, 0);
        if (!isRecordedPracticeSession(session)) return;
        const bucketKey = `${region}\u001f${dayStr}`;
        practiceByRegionDay.set(bucketKey, (practiceByRegionDay.get(bucketKey) || 0) + 1);
        totalByRegionPeriod.set(region, (totalByRegionPeriod.get(region) || 0) + 1);
        if (!isCompletionEvidenceSession(session)) return;
        const learnerIdentity = String(session.learner || session.technicianId || '').trim().toLowerCase();
        if (!learnerIdentity) return;
        if (!passedByRegionDay.has(bucketKey)) passedByRegionDay.set(bucketKey, new Set());
        passedByRegionDay.get(bucketKey).add(learnerIdentity);
        if (!passedByRegionPeriod.has(region)) passedByRegionPeriod.set(region, new Set());
        passedByRegionPeriod.get(region).add(learnerIdentity);
    });

    return [...headcountByRegion.entries()]
        .sort(([left], [right]) => left.localeCompare(right, 'vi', { numeric: true, sensitivity: 'base' }))
        .map(([region, headcount], colorIndex) => {
            const dayMetrics = days.map(({ dayIndex, date, dateStr, dmStr, axisLabel, displayLabel }) => {
                if (date > today) return null;
                const bucketKey = `${region}\u001f${dayStr}`;
                const practiceSessions = practiceByRegionDay.get(bucketKey) || 0;
                const passedLearners = passedByRegionDay.get(bucketKey)?.size || 0;
                const rate = headcount > 0
                    ? Math.round((passedLearners / headcount) * 1000) / 10
                    : 0;
                return {
                    dayIndex,
                    dayName: displayLabel,
                    date: dateStr,
                    dmStr,
                    axisLabel,
                    displayLabel,
                    month: dayIndex + 1,
                    practiceSessions,
                    passedLearners,
                    headcount,
                    rate
                };
            });

            const practiceSessions = totalByRegionPeriod.get(region) || 0;
            const periodPassedLearners = passedByRegionPeriod.get(region)?.size || 0;
            const periodRate = headcount > 0
                ? Math.round((periodPassedLearners / headcount) * 1000) / 10
                : 0;
            const sessionsPerKtv = headcount > 0
                ? Math.round((practiceSessions / headcount) * 10) / 10
                : 0;

            return {
                region,
                headcount,
                color: REGION_USAGE_COLORS[colorIndex % REGION_USAGE_COLORS.length],
                days: dayMetrics,
                months: dayMetrics,
                dayCount,
                practiceSessions,
                periodPassedLearners,
                periodRate,
                sessionsPerKtv
            };
        })
        .filter(item => item.headcount > 0);
}

function getActiveOverviewRegionSeries() {
    const { start, end, mode } = getOverviewActiveRange();
    if (mode === 'day') return getRegionUsageDaySeries(start, end);
    if (mode === 'week') return getRegionUsageWeekSeries(state.selectedWeekMonday || start);
    return getRegionUsageSeries(state.regionUsageYear);
}

function selectOverviewRegion(region, { revealTrend = true, focusTrend = false } = {}) {
    state.overviewSelectedRegion = region || '';
    if (revealTrend) state.overviewMonthlyExpanded = true;
    renderRegionUsageChart();
    renderOverviewMonthlyTrend(sessions);
    if (focusTrend && state.overviewMonthlyExpanded) {
        window.requestAnimationFrame(() => {
            document.getElementById('overviewMonthlyCard')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
    }
}

function renderRegionRaceChart(series) {
    const container = document.getElementById('regionRaceChart');
    const reset = document.getElementById('overviewRegionReset');
    const sortSelect = document.getElementById('regionRaceSort');
    const raceDesc = document.getElementById('regionRaceDescription');
    if (!container || !reset) return;

    const branchScoped = isBranchScopedRole();
    const unitNoun = branchScoped ? 'chi nhánh' : 'khu vực';
    if (raceDesc) {
        const { start: activeStart, end: activeEnd, mode: activeMode } = getOverviewActiveRange();
        if (activeMode === 'week') {
            raceDesc.textContent = branchScoped
                ? 'Số lượt thực hành trong tuần của chi nhánh.'
                : 'Số lượt thực hành trong tuần của khu vực.';
        } else if (activeMode === 'day') {
            raceDesc.textContent = activeStart && activeStart === activeEnd
                ? `Số lượt thực hành ngày ${formatDayFull(activeStart)} của ${unitNoun}.`
                : `Số lượt thực hành trong khoảng thời gian đã chọn của ${unitNoun}.`;
        } else {
            const usesYearScope = series.some(item => item.practiceScope === 'year');
            if (usesYearScope) {
                raceDesc.textContent = branchScoped
                    ? 'Số lượt thực hành trong năm của chi nhánh.'
                    : 'Số lượt thực hành trong năm của khu vực.';
            } else if (activeStart && activeEnd && isFullCalendarMonth(activeStart, activeEnd)) {
                const startDateObj = parseDate(activeStart);
                raceDesc.textContent = `Số lượt thực hành trong tháng ${String(startDateObj.getMonth() + 1).padStart(2, '0')}/${startDateObj.getFullYear()} của ${unitNoun}.`;
            } else if (activeStart && activeEnd && isFullCalendarMonthRange(activeStart, activeEnd)) {
                const sObj = parseDate(activeStart);
                const eObj = parseDate(activeEnd);
                raceDesc.textContent = `Số lượt thực hành giai đoạn ${String(sObj.getMonth() + 1).padStart(2, '0')}/${sObj.getFullYear()} – ${String(eObj.getMonth() + 1).padStart(2, '0')}/${eObj.getFullYear()} của ${unitNoun}.`;
            } else {
                raceDesc.textContent = branchScoped
                    ? 'Số lượt thực hành trong năm của chi nhánh.'
                    : 'Số lượt thực hành trong năm của khu vực.';
            }
        }
    }

    const sortMode = state.regionRaceSort || 'practice_desc';
    if (sortSelect && sortSelect.value !== sortMode) {
        sortSelect.value = sortMode;
    }

    const ranked = [...series].sort((left, right) => {
        switch (sortMode) {
            case 'practice_asc':
                return (left.practiceSessions - right.practiceSessions)
                    || left.region.localeCompare(right.region, 'vi');
            case 'name_asc':
                return left.region.localeCompare(right.region, 'vi')
                    || (right.practiceSessions - left.practiceSessions);
            case 'name_desc':
                return right.region.localeCompare(left.region, 'vi')
                    || (right.practiceSessions - left.practiceSessions);
            case 'headcount_desc':
                return (right.headcount - left.headcount)
                    || (right.practiceSessions - left.practiceSessions)
                    || left.region.localeCompare(right.region, 'vi');
            case 'headcount_asc':
                return (left.headcount - right.headcount)
                    || (right.practiceSessions - left.practiceSessions)
                    || left.region.localeCompare(right.region, 'vi');
            case 'practice_desc':
            default:
                return (right.practiceSessions - left.practiceSessions)
                    || (right.headcount - left.headcount)
                    || left.region.localeCompare(right.region, 'vi');
        }
    });

    const maxSessions = Math.max(1, ...series.map(item => item.practiceSessions));
    reset.classList.toggle('is-selected', !state.overviewSelectedRegion);
    reset.setAttribute('aria-pressed', String(!state.overviewSelectedRegion));

    if (!ranked.length) {
        container.innerHTML = isOverviewTrendsLoading()
            ? `<div class="region-race-empty">Đang tải bảng xếp hạng ${unitNoun}…</div>`
            : `<div class="region-race-empty">Chưa có dữ liệu ${unitNoun}.</div>`;
        return;
    }

    container.innerHTML = ranked.map((item, index) => {
        const width = item.practiceSessions > 0 ? Math.max(4, (item.practiceSessions / maxSessions) * 100) : 0;
        const selected = state.overviewSelectedRegion === item.region;
        const formattedSessions = formatNumber.format(item.practiceSessions);
        const formattedHeadcount = formatNumber.format(item.headcount);
        return `
            <button type="button" class="region-race-row ${selected ? 'is-selected' : ''}"
                data-overview-region="${escapeHTML(item.region)}" aria-pressed="${selected}"
                title="${escapeHTML(item.region)}: ${formattedSessions} lượt thực hành (${formattedHeadcount} KTV)">
                <span class="region-race-rank">${index + 1}</span>
                <span class="region-race-content">
                    <span class="region-race-label"><strong>${escapeHTML(item.region)}</strong><small>${formattedHeadcount} KTV</small></span>
                    <span class="region-race-track"><i style="width:${width.toFixed(1)}%; --race-color:${item.color}"></i></span>
                </span>
                <strong class="region-race-value">${formattedSessions}</strong>
            </button>
        `;
    }).join('');

    container.querySelectorAll('[data-overview-region]').forEach(button => {
        button.addEventListener('click', () => selectOverviewRegion(button.dataset.overviewRegion, { focusTrend: true }));
    });
}

function renderRegionUsageChart() {
    const container = document.getElementById('regionUsageChart');
    const legend = document.getElementById('regionUsageLegend');
    const insights = document.getElementById('regionUsageInsights');
    const yearSelect = document.getElementById('regionUsageYear');
    const yearLabel = document.getElementById('regionUsageYearLabel');
    const yearField = yearSelect?.closest('.region-usage-year-field');
    const tooltip = document.getElementById('regionUsageTooltip');
    const periodNote = document.getElementById('regionUsagePeriodNote');
    if (!container || !legend || !insights || !yearSelect || !tooltip) return;

    const branchScoped = isBranchScopedRole();
    const unitNoun = branchScoped ? 'chi nhánh' : 'khu vực';
    const unitNounCap = branchScoped ? 'Chi nhánh' : 'Khu vực';
    const { start: activeStart, end: activeEnd, mode: activeMode } = getOverviewActiveRange();
    const isWeekView = activeMode === 'week';
    const isDayView = activeMode === 'day';
    const isDailyAxis = isWeekView || isDayView;

    yearSelect.hidden = isDailyAxis;
    if (yearLabel) yearLabel.hidden = isDailyAxis;
    yearField?.classList.toggle('is-period-only', isDailyAxis);

    const years = getRegionUsageYears();
    if (!years.includes(state.regionUsageYear)) state.regionUsageYear = years[0] || now.getFullYear();
    const yearOptions = years.map(year => `<option value="${year}">${year}</option>`).join('');
    if (yearSelect.innerHTML !== yearOptions) yearSelect.innerHTML = yearOptions;
    yearSelect.value = String(state.regionUsageYear);
    const selectedReportStartYear = activeStart ? parseDate(activeStart).getFullYear() : state.regionUsageYear;
    const selectedReportEndYear = activeEnd ? parseDate(activeEnd).getFullYear() : selectedReportStartYear;

    let weekScopeLabel = '';
    let dayScopeLabel = '';
    if (isWeekView) {
        const monday = parseDate(state.selectedWeekMonday || activeStart || formatDateISO(getMondayOfWeek(now)));
        const sunday = getSundayOfWeek(monday);
        const wNum = getISOWeekNumber(monday);
        const mStr = `${String(monday.getDate()).padStart(2, '0')}/${String(monday.getMonth() + 1).padStart(2, '0')}`;
        const sStr = `${String(sunday.getDate()).padStart(2, '0')}/${String(sunday.getMonth() + 1).padStart(2, '0')}`;
        weekScopeLabel = `Tuần ${wNum} (${mStr}–${sStr})`;
        if (periodNote) {
            periodNote.textContent = `Tuần ${wNum} (${mStr} – ${sStr}); tính trên toàn bộ KTV của từng ${unitNoun} có trong database.`;
        }
    } else if (isDayView) {
        const startObj = parseDate(activeStart);
        const endObj = parseDate(activeEnd || activeStart);
        const dayCount = Math.max(1, Math.round((endObj.getTime() - startObj.getTime()) / 86400000) + 1);
        const todayIso = toDateKey(new Date());
        if (activeStart === activeEnd) {
            dayScopeLabel = activeStart === todayIso ? `Hôm nay (${formatDayFull(activeStart)})` : formatDayFull(activeStart);
            if (periodNote) {
                periodNote.textContent = `Ngày ${formatDayFull(activeStart)}; tính trên toàn bộ KTV của từng ${unitNoun} có trong database.`;
            }
        } else {
            dayScopeLabel = `${formatDayMonthShort(activeStart)}–${formatDayMonthShort(activeEnd)} (${dayCount} ngày)`;
            if (periodNote) {
                periodNote.textContent = `Từ ${formatDayFull(activeStart)} đến ${formatDayFull(activeEnd)} (${dayCount} ngày); tính trên toàn bộ KTV của từng ${unitNoun} có trong database.`;
            }
        }
    } else if (periodNote) {
        const inSelectedRange = state.regionUsageYear >= selectedReportStartYear
            && state.regionUsageYear <= selectedReportEndYear;
        const selectedYearsLabel = selectedReportStartYear === selectedReportEndYear
            ? String(selectedReportStartYear)
            : `${selectedReportStartYear}–${selectedReportEndYear}`;
        const mismatch = !inSelectedRange
            ? ` Khác kỳ báo cáo đang chọn (${selectedYearsLabel}).`
            : '';
        periodNote.textContent = `Toàn năm ${state.regionUsageYear}; tính trên toàn bộ KTV của từng ${unitNoun} có trong database.${mismatch}`;
    }

    const series = isDayView
        ? getRegionUsageDaySeries(activeStart, activeEnd)
        : (isWeekView
            ? getRegionUsageWeekSeries(state.selectedWeekMonday || activeStart)
            : getRegionUsageSeries(state.regionUsageYear));

    if (!series.length) {
        const emptyMessage = isOverviewTrendsLoading()
            ? `Đang tải dữ liệu biểu đồ theo ${unitNoun}…`
            : (isDayView
                ? 'Chưa có dữ liệu thống kê cho khoảng ngày đã chọn.'
                : (isWeekView ? 'Chưa có dữ liệu thống kê cho tuần này.' : `Chưa có danh mục nhân sự theo ${unitNoun} để tính tỷ lệ.`));
        container.innerHTML = `<div class="region-usage-empty">${emptyMessage}</div>`;
        legend.innerHTML = '';
        insights.innerHTML = '';
        renderRegionRaceChart([]);
        return;
    }

    if (state.overviewSelectedRegion && !series.some(item => item.region === state.overviewSelectedRegion)) {
        state.overviewSelectedRegion = '';
    }

    renderRegionRaceChart(series);

    const selectedMonthIndexes = new Set();
    if (!isDailyAxis && activeStart && activeEnd) {
        const start = parseDate(activeStart);
        const end = parseDate(activeEnd);
        if (start.getFullYear() === state.regionUsageYear || end.getFullYear() === state.regionUsageYear) {
            const startMonth = start.getFullYear() === state.regionUsageYear ? start.getMonth() : 0;
            const endMonth = end.getFullYear() === state.regionUsageYear ? end.getMonth() : 11;
            for (let month = startMonth; month <= endMonth; month += 1) {
                selectedMonthIndexes.add(month);
            }
        }
    }

    const width = 1080;
    const height = 400;
    const plot = {
        top: 24,
        right: 26,
        bottom: 46,
        left: 68
    };
    const plotWidth = width - plot.left - plot.right;
    const plotHeight = height - plot.top - plot.bottom;
    const ticks = [0, 25, 50, 75, 100];
    const yAt = rate => plot.top + plotHeight - (plotHeight * (Math.max(0, Math.min(100, rate)) / 100));
    const dayAxisSlots = isDayView ? (series[0]?.days || []) : [];
    const dayAxisCount = Math.max(1, dayAxisSlots.length);
    const xAt = isDayView
        ? (dayAxisCount === 1
            ? (() => plot.left + (plotWidth / 2))
            : (dayIndex => plot.left + (plotWidth * dayIndex / (dayAxisCount - 1))))
        : (isWeekView
            ? (dayIndex => plot.left + (plotWidth * dayIndex / 6))
            : (monthIndex => plot.left + (plotWidth * monthIndex / 11)));

    const grid = ticks.map(value => {
        const y = yAt(value);
        return `
            <line x1="${plot.left}" y1="${y}" x2="${width - plot.right}" y2="${y}" class="region-usage-grid-line" />
            <text x="${plot.left - 13}" y="${y + 4}" text-anchor="end" class="region-usage-axis-label">${value}%</text>
        `;
    }).join('');

    const todayIso = toDateKey(new Date());
    const currentDayIndex = (() => {
        if (!isWeekView) return -1;
        const today = new Date();
        const m = parseDate(state.selectedWeekMonday || activeStart || formatDateISO(getMondayOfWeek(now)));
        const diff = Math.floor((today.getTime() - m.getTime()) / 86400000);
        return (diff >= 0 && diff <= 6) ? diff : -1;
    })();

    let xAxisLabels = '';
    if (isDayView) {
        const startObj = parseDate(activeStart);
        const multiYear = startObj.getFullYear() !== parseDate(activeEnd || activeStart).getFullYear();
        const maxTicks = 10;
        const step = dayAxisCount <= maxTicks ? 1 : Math.ceil((dayAxisCount - 1) / (maxTicks - 1));
        const tickIndices = [];
        for (let idx = 0; idx < dayAxisCount; idx += step) {
            tickIndices.push(idx);
        }
        if (tickIndices[tickIndices.length - 1] !== dayAxisCount - 1) {
            if (tickIndices.length > 1 && (dayAxisCount - 1 - tickIndices[tickIndices.length - 1]) < Math.max(1, Math.floor(step / 2))) {
                tickIndices[tickIndices.length - 1] = dayAxisCount - 1;
            } else {
                tickIndices.push(dayAxisCount - 1);
            }
        }
        xAxisLabels = tickIndices.map(idx => {
            const d = new Date(startObj.getFullYear(), startObj.getMonth(), startObj.getDate() + idx);
            const iso = formatDateISO(d);
            const dm = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
            const labelText = dayAxisCount === 1
                ? `${dm}/${d.getFullYear()}`
                : (multiYear ? `${dm}/${String(d.getFullYear()).slice(2)}` : dm);
            const isSelected = dayAxisCount === 1 || iso === todayIso;
            return `<text x="${xAt(idx)}" y="${height - 22}" text-anchor="middle" class="region-usage-month-label ${isSelected ? 'is-selected' : ''}">${escapeHTML(labelText)}</text>`;
        }).join('');
    } else if (isWeekView) {
        xAxisLabels = WEEK_DAY_LABELS.map((dayLabel, dayIndex) => `
            <text x="${xAt(dayIndex)}" y="${height - 22}" text-anchor="middle" class="region-usage-month-label ${dayIndex === currentDayIndex ? 'is-selected' : ''}">${escapeHTML(dayLabel)}</text>
        `).join('');
    } else {
        xAxisLabels = Array.from({ length: 12 }, (_, monthIndex) => `
            <text x="${xAt(monthIndex)}" y="${height - 22}" text-anchor="middle" class="region-usage-month-label ${selectedMonthIndexes.has(monthIndex) ? 'is-selected' : ''}">Th ${monthIndex + 1}</text>
        `).join('');
    }

    const lines = series.map((item, seriesIndex) => {
        const points = (isDailyAxis ? item.days : item.months)
            .map((point, idx) => point ? { ...point, x: xAt(idx), y: yAt(point.rate) } : null)
            .filter(Boolean);
        const path = points.length > 1
            ? points.map((point, index) => `${index ? 'L' : 'M'} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' ')
            : '';
        const visibleCirclePoints = isDayView && points.length > 35
            ? points.filter((point, idx) => idx === 0 || idx === points.length - 1 || point.practiceSessions > 0 || point.passedLearners > 0)
            : points;
        const circles = visibleCirclePoints.map(point => {
            if (isDayView) {
                const isSelected = dayAxisCount === 1 || point.date === todayIso;
                const radius = dayAxisCount === 1 ? '6' : (isSelected ? '5.5' : (points.length > 14 ? '3.5' : '4.5'));
                const ariaLabel = `${item.region}, ngày ${point.displayLabel}: ${point.rate.toFixed(1)}%, ${point.passedLearners} trên ${item.headcount} KTV có lượt đạt`;
                const title = `${item.region} • ${point.displayLabel}: ${point.rate.toFixed(1)}% (${point.passedLearners}/${item.headcount} KTV có ít nhất 1 phiên đạt)`;
                return `
                    <circle class="region-usage-point ${isSelected ? 'is-selected-month' : ''}" cx="${point.x}" cy="${point.y}" r="${radius}" tabindex="0"
                        data-region="${escapeHTML(item.region)}" data-day="${point.dayIndex}" data-label="${escapeHTML(point.displayLabel)}" data-rate="${point.rate.toFixed(1)}"
                        data-sessions="${point.practiceSessions}" data-passed-learners="${point.passedLearners}"
                        data-headcount="${item.headcount}"
                        aria-label="${escapeHTML(ariaLabel)}">
                        <title>${escapeHTML(title)}</title>
                    </circle>
                `;
            }
            if (isWeekView) {
                const isSelected = point.dayIndex === currentDayIndex;
                const ariaLabel = `${item.region}, ${point.dayName}: ${point.rate.toFixed(1)}%, ${point.passedLearners} trên ${item.headcount} KTV có lượt đạt`;
                const title = `${item.region} • ${point.displayLabel}: ${point.rate.toFixed(1)}% (${point.passedLearners}/${item.headcount} KTV có ít nhất 1 phiên đạt)`;
                return `
                    <circle class="region-usage-point ${isSelected ? 'is-selected-month' : ''}" cx="${point.x}" cy="${point.y}" r="${isSelected ? '6' : '4.5'}" tabindex="0"
                        data-region="${escapeHTML(item.region)}" data-day="${point.dayIndex}" data-label="${escapeHTML(point.displayLabel)}" data-rate="${point.rate.toFixed(1)}"
                        data-sessions="${point.practiceSessions}" data-passed-learners="${point.passedLearners}"
                        data-headcount="${item.headcount}"
                        aria-label="${escapeHTML(ariaLabel)}">
                        <title>${escapeHTML(title)}</title>
                    </circle>
                `;
            }
            return `
                <circle class="region-usage-point ${selectedMonthIndexes.has(point.month - 1) ? 'is-selected-month' : ''}" cx="${point.x}" cy="${point.y}" r="${selectedMonthIndexes.has(point.month - 1) ? '6' : '4.5'}" tabindex="0"
                    data-region="${escapeHTML(item.region)}" data-month="${point.month}" data-rate="${point.rate.toFixed(1)}"
                    data-sessions="${point.practiceSessions}" data-passed-learners="${point.passedLearners}"
                    data-headcount="${item.headcount}"
                    aria-label="${escapeHTML(`${item.region}, tháng ${point.month}: ${point.rate.toFixed(1)}%, ${point.passedLearners} trên ${item.headcount} KTV có lượt đạt`)}">
                    <title>${escapeHTML(`${item.region} • Tháng ${point.month}: ${point.rate.toFixed(1)}% (${point.passedLearners}/${item.headcount} KTV có ít nhất 1 phiên đạt)`)}</title>
                </circle>
            `;
        }).join('');
        return `
            <g class="region-usage-series" data-series-region="${escapeHTML(item.region)}" style="--series-color:${item.color}; --series-order:${seriesIndex}">
                ${path ? `<path d="${path}" class="region-usage-line" />` : ''}
                ${circles}
            </g>
        `;
    }).join('');

    const svgTitle = isDayView
        ? `Tỷ lệ KTV thực hành đạt theo ${unitNoun} (${dayScopeLabel})`
        : (isWeekView
            ? `Tỷ lệ KTV thực hành đạt theo ${unitNoun} theo tuần`
            : `Tỷ lệ KTV thực hành đạt theo ${unitNoun} năm ${state.regionUsageYear}`);
    const svgDesc = isDayView
        ? `Biểu đồ đường gồm ${series.length} ${unitNoun} theo từng ngày trong khoảng thời gian đã chọn và trục dọc là tỷ lệ KTV có ít nhất một lượt thực hành đạt trên tổng số KTV ${unitNoun} có trong database.`
        : (isWeekView
            ? `Biểu đồ đường gồm ${series.length} ${unitNoun}, trục ngang là các thứ trong tuần từ Thứ 2 đến Chủ nhật và trục dọc là tỷ lệ KTV có ít nhất một lượt thực hành đạt trên tổng số KTV ${unitNoun} có trong database.`
            : `Biểu đồ đường gồm ${series.length} ${unitNoun}, trục ngang là 12 tháng và trục dọc là tỷ lệ KTV có ít nhất một lượt thực hành đạt trên tổng số KTV ${unitNoun}.`);

    container.innerHTML = `
        <svg class="region-usage-svg" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="regionUsageSvgTitle regionUsageSvgDesc">
            <title id="regionUsageSvgTitle">${escapeHTML(svgTitle)}</title>
            <desc id="regionUsageSvgDesc">${escapeHTML(svgDesc)}</desc>
            <text x="18" y="${plot.top + plotHeight / 2}" text-anchor="middle" class="region-usage-y-title" transform="rotate(-90 18 ${plot.top + plotHeight / 2})">KTV thực hành đạt (%)</text>
            ${grid}
            ${xAxisLabels}
            ${lines}
        </svg>
    `;

    const summaryScopeText = branchScoped ? 'Tổng các chi nhánh' : 'Toàn hệ thống';
    if (isWeekView || isDayView) {
        const periodLabel = isDayView ? dayScopeLabel : weekScopeLabel;
        const rankedForPeriod = [...series].sort((left, right) => (
            ((right.periodRate || 0) - (left.periodRate || 0))
            || ((right.periodPassedLearners || 0) - (left.periodPassedLearners || 0))
        ));
        const highest = rankedForPeriod[0];
        const totalHeadcount = series.reduce((sum, item) => sum + item.headcount, 0);
        const totalPassedLearners = series.reduce((sum, item) => sum + (item.periodPassedLearners || 0), 0);
        const systemRate = totalHeadcount ? Math.round((totalPassedLearners / totalHeadcount) * 1000) / 10 : 0;
        insights.innerHTML = `
            <article><span>Cao nhất · ${escapeHTML(periodLabel)}</span><strong>${highest ? escapeHTML(highest.region) : '—'}</strong><small>${highest ? `${(highest.periodRate || 0).toFixed(1)}% KTV thực hành đạt` : `Chưa có ${unitNoun} hợp lệ`}</small></article>
            <article><span>${summaryScopeText} · ${escapeHTML(periodLabel)}</span><strong>${systemRate.toFixed(1)}%</strong><small>${totalPassedLearners}/${totalHeadcount} KTV đạt</small></article>
        `;
        legend.innerHTML = series.map(item => `
            <button type="button" class="region-usage-legend-item ${state.overviewSelectedRegion === item.region ? 'is-selected' : ''}"
                data-legend-region="${escapeHTML(item.region)}" aria-pressed="${state.overviewSelectedRegion === item.region}">
                <i style="--legend-color:${item.color}"></i>
                <span>${escapeHTML(item.region)}</span>
                <small>${(item.periodRate || 0).toFixed(1)}%</small>
            </button>
        `).join('');
    } else {
        const selectedMonthIndex = [...selectedMonthIndexes].at(-1) ?? -1;
        const focusMonthIndex = selectedMonthIndex >= 0
            ? selectedMonthIndex
            : Math.max(0, Math.min(11, state.regionUsageYear === now.getFullYear() ? now.getMonth() : 11));
        const rankedForMonth = [...series].sort((left, right) => (
            (right.months[focusMonthIndex]?.rate || 0) - (left.months[focusMonthIndex]?.rate || 0)
        ));
        const highest = rankedForMonth[0];
        const totalHeadcount = series.reduce((sum, item) => sum + item.headcount, 0);
        const totalPassedLearners = series.reduce((sum, item) => sum + (item.months[focusMonthIndex]?.passedLearners || 0), 0);
        const systemRate = totalHeadcount ? Math.round((totalPassedLearners / totalHeadcount) * 1000) / 10 : 0;
        insights.innerHTML = `
            <article><span>Cao nhất · Tháng ${focusMonthIndex + 1}</span><strong>${highest ? escapeHTML(highest.region) : '—'}</strong><small>${highest ? `${(highest.months[focusMonthIndex]?.rate || 0).toFixed(1)}% KTV thực hành đạt` : `Chưa có ${unitNoun} hợp lệ`}</small></article>
            <article><span>${summaryScopeText} · Tháng ${focusMonthIndex + 1}</span><strong>${systemRate.toFixed(1)}%</strong><small>${totalPassedLearners}/${totalHeadcount} KTV đạt</small></article>
        `;
        legend.innerHTML = series.map(item => `
            <button type="button" class="region-usage-legend-item ${state.overviewSelectedRegion === item.region ? 'is-selected' : ''}"
                data-legend-region="${escapeHTML(item.region)}" aria-pressed="${state.overviewSelectedRegion === item.region}">
                <i style="--legend-color:${item.color}"></i>
                <span>${escapeHTML(item.region)}</span>
                <small>${(item.months[focusMonthIndex]?.rate || 0).toFixed(1)}%</small>
            </button>
        `).join('');
    }

    const setSeriesFocus = region => {
        if (container._focusedRegion === region) return;
        container._focusedRegion = region;
        container.querySelectorAll('.region-usage-series').forEach(group => {
            group.classList.toggle('is-muted', Boolean(region) && group.dataset.seriesRegion !== region);
            group.classList.toggle('is-focused', Boolean(region) && group.dataset.seriesRegion === region);
        });
    };
    const showTooltip = (point, event) => {
        const activeTip = container.querySelector('.region-usage-tooltip');
        if (!activeTip) return;
        const pointLabel = point.dataset.label || (`Tháng ${point.dataset.month}`);
        if (container._activePoint !== point) {
            container._activePoint = point;
            activeTip.innerHTML = `<strong>${escapeHTML(point.dataset.region)} · ${escapeHTML(pointLabel)}</strong><span>${point.dataset.rate}%</span><small>${point.dataset.passedLearners}/${point.dataset.headcount} KTV có lượt đạt · ${point.dataset.sessions} phiên thực hành</small>`;
            activeTip.hidden = false;
            container._cachedChartRect = container.getBoundingClientRect();
            container._cachedTipSize = { w: activeTip.offsetWidth, h: activeTip.offsetHeight };
            setSeriesFocus(point.dataset.region);
        }
        const chartRect = container._cachedChartRect || container.getBoundingClientRect();
        const tipW = container._cachedTipSize?.w || activeTip.offsetWidth;
        const tipH = container._cachedTipSize?.h || activeTip.offsetHeight;
        let clientX = event?.clientX;
        let clientY = event?.clientY;
        if (!clientX || !clientY) {
            const pointRect = point.getBoundingClientRect();
            clientX = pointRect.left + pointRect.width / 2;
            clientY = pointRect.top;
        }
        const left = Math.max(10, Math.min(chartRect.width - tipW - 10, clientX - chartRect.left + 12));
        const top = Math.max(8, clientY - chartRect.top - tipH - 12);
        activeTip.style.left = `${left}px`;
        activeTip.style.top = `${top}px`;
    };
    const hideTooltip = () => {
        container._activePoint = null;
        container._cachedChartRect = null;
        const activeTip = container.querySelector('.region-usage-tooltip');
        if (activeTip) activeTip.hidden = true;
        setSeriesFocus('');
    };

    // Delegate legend & SVG point interactions once per container instead of
    // attaching 6 listeners to every rendered SVG <circle> on every redraw.
    if (!legend._regionDelegatedBound) {
        legend._regionDelegatedBound = true;
        legend.addEventListener('mouseover', event => {
            const btn = event.target?.closest?.('[data-legend-region]');
            if (btn) setSeriesFocus(btn.dataset.legendRegion);
        });
        legend.addEventListener('mouseout', event => {
            if (!legend.contains(event.relatedTarget)) setSeriesFocus('');
        });
        legend.addEventListener('focusin', event => {
            const btn = event.target?.closest?.('[data-legend-region]');
            if (btn) setSeriesFocus(btn.dataset.legendRegion);
        });
        legend.addEventListener('focusout', event => {
            if (!legend.contains(event.relatedTarget)) setSeriesFocus('');
        });
        legend.addEventListener('click', event => {
            const btn = event.target?.closest?.('[data-legend-region]');
            if (btn) selectOverviewRegion(btn.dataset.legendRegion, { focusTrend: true });
        });
    }
    if (!container._regionChartDelegatedBound) {
        container._regionChartDelegatedBound = true;
        container.addEventListener('mouseover', event => {
            const point = event.target?.closest?.('.region-usage-point');
            if (point) showTooltip(point, event);
        });
        container.addEventListener('mousemove', event => {
            const point = event.target?.closest?.('.region-usage-point');
            if (point) showTooltip(point, event);
        });
        container.addEventListener('mouseout', event => {
            const point = event.target?.closest?.('.region-usage-point');
            if (point && (!event.relatedTarget || !point.contains(event.relatedTarget))) {
                hideTooltip();
            }
        });
        container.addEventListener('focusin', event => {
            const point = event.target?.closest?.('.region-usage-point');
            if (point) showTooltip(point, event);
        });
        container.addEventListener('focusout', event => {
            const point = event.target?.closest?.('.region-usage-point');
            if (point) hideTooltip();
        });
        container.addEventListener('click', event => {
            const point = event.target?.closest?.('.region-usage-point');
            if (point) selectOverviewRegion(point.dataset.region, { focusTrend: true });
        });
    }
}

function initOverviewViewMode() {
    if (state.overviewViewModeInitialized) return;
    state.overviewViewModeInitialized = true;

    const monthBtn = document.getElementById('overviewViewMonthBtn');
    const weekBtn = document.getElementById('overviewViewWeekBtn');
    const monthField = document.getElementById('overviewMonthField');
    const weekField = document.getElementById('overviewWeekField');
    const weekSelect = document.getElementById('overviewWeekSelect');
    const weekPrev = document.getElementById('overviewWeekPrev');
    const weekNext = document.getElementById('overviewWeekNext');

    function syncWeekSelectOptions() {
        if (!weekSelect) return;
        const year = state.regionUsageYear || now.getFullYear();
        const weeks = getWeekOptionsForYear(year);
        weekSelect.innerHTML = weeks.map(w => `<option value="${w.value}">${w.label}</option>`).join('');
        let resolvedMonday = state.selectedWeekMonday;
        if (!resolvedMonday || !weeks.some(w => w.value === resolvedMonday)) {
            const curMonday = formatDateISO(getMondayOfWeek(now));
            const curMatch = weeks.find(w => w.value === curMonday);
            if (curMatch) {
                resolvedMonday = curMonday;
            } else if (weeks.length) {
                const todayIso = formatDateISO(now);
                const past = weeks.filter(w => w.value <= todayIso);
                resolvedMonday = (past.length ? past[past.length - 1] : weeks[weeks.length - 1]).value;
            }
        }
        if (getOverviewActiveMode() === 'week') {
            state.selectedWeekMonday = resolvedMonday;
        }
        if (resolvedMonday) {
            weekSelect.value = resolvedMonday;
        }
    }

    function applyWeekSelection(mondayStr) {
        state.selectedWeekMonday = mondayStr;
        if (weekSelect) weekSelect.value = mondayStr;
        const monday = parseDate(mondayStr);
        const sunday = getSundayOfWeek(monday);
        state.overviewStartDate = formatDateISO(monday);
        state.overviewEndDate = formatDateISO(sunday);
        state.overviewPeriodMode = 'week';
        state.regionUsageYear = monday.getFullYear();
        syncOverviewPeriodCopy();
        const hasWeekData = (dashboardReport?.weekly_regions || []).some(
            row => row.day === formatDateISO(monday)
        );
        if (!hasWeekData) {
            reloadDashboardReport('overview');
        } else {
            renderRegionUsageChart();
            renderOverviewMonthlyTrend(sessions);
        }
    }

    monthBtn?.addEventListener('click', () => {
        state.overviewViewMode = 'month';
        state.overviewPeriodMode = 'month';
        monthBtn.classList.add('is-active');
        weekBtn?.classList.remove('is-active');
        if (monthField) monthField.hidden = false;
        if (weekField) weekField.hidden = true;
        syncOverviewPeriodCopy();
        renderRegionUsageChart();
        renderOverviewMonthlyTrend(sessions);
    });

    weekBtn?.addEventListener('click', () => {
        state.overviewViewMode = 'week';
        state.overviewPeriodMode = 'week';
        weekBtn.classList.add('is-active');
        monthBtn?.classList.remove('is-active');
        if (monthField) monthField.hidden = true;
        if (weekField) weekField.hidden = false;
        syncWeekSelectOptions();
        syncOverviewPeriodCopy();
        if (state.selectedWeekMonday) {
            applyWeekSelection(state.selectedWeekMonday);
        } else {
            renderRegionUsageChart();
            renderOverviewMonthlyTrend(sessions);
        }
    });

    weekSelect?.addEventListener('change', event => {
        applyWeekSelection(event.target.value);
    });

    weekPrev?.addEventListener('click', () => {
        if (!weekSelect) return;
        const curIdx = weekSelect.selectedIndex;
        if (curIdx > 0) {
            weekSelect.selectedIndex = curIdx - 1;
            applyWeekSelection(weekSelect.value);
        }
    });

    weekNext?.addEventListener('click', () => {
        if (!weekSelect) return;
        const curIdx = weekSelect.selectedIndex;
        if (curIdx < weekSelect.options.length - 1) {
            weekSelect.selectedIndex = curIdx + 1;
            applyWeekSelection(weekSelect.value);
        }
    });

    syncWeekSelectOptions();
}

function initRegionUsageChart() {
    initOverviewViewMode();
    document.getElementById('regionUsageYear')?.addEventListener('change', event => {
        state.regionUsageYear = Number(event.target.value) || now.getFullYear();
        if (getOverviewActiveMode() !== 'month') return;
        const hasYearTrends = (dashboardReport?.monthly_regions || []).some(
            row => Number(String(row?.month || '').slice(0, 4)) === state.regionUsageYear
        );
        if (!hasYearTrends && state.dashboardDataLoaded) {
            reloadDashboardReport('overview');
            return;
        }
        renderRegionUsageChart();
        renderOverviewMonthlyTrend(sessions);
    });
    document.getElementById('overviewSessionsDrilldown')?.addEventListener('click', () => {
        state.overviewMonthlyExpanded = true;
        renderOverviewMonthlyTrend(sessions);
        window.requestAnimationFrame(() => {
            document.getElementById('overviewMonthlyCard')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
    });
    document.getElementById('overviewMonthlyClose')?.addEventListener('click', () => {
        state.overviewMonthlyExpanded = false;
        renderOverviewMonthlyTrend(sessions);
        document.getElementById('overviewSessionsDrilldown')?.focus({ preventScroll: true });
    });
    document.getElementById('overviewRegionReset')?.addEventListener('click', () => {
        selectOverviewRegion('', { revealTrend: state.overviewMonthlyExpanded });
    });
    document.getElementById('regionRaceSort')?.addEventListener('change', event => {
        state.regionRaceSort = event.target.value || 'practice_desc';
        renderRegionRaceChart(getActiveOverviewRegionSeries());
    });
}

function getRangeLabel() {
    const isOverview = typeof activeDashboardView !== 'undefined' && activeDashboardView === 'overview';
    const startVal = isOverview ? (state.overviewStartDate || state.startDate) : state.startDate;
    const endVal = isOverview ? (state.overviewEndDate || state.endDate) : state.endDate;
    const mode = isOverview ? getOverviewActiveMode() : 'month';
    if (mode !== 'day' && mode !== 'week' && isFullCalendarMonth(startVal, endVal)) {
        const date = parseDate(startVal);
        return `Tháng ${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
    }
    if (mode !== 'day' && isFullCalendarWeek(startVal, endVal)) {
        return getRelativeWeekDisplayLabel(startVal, endVal);
    }
    if (startVal && endVal) return startVal === endVal ? formatDate(startVal) : `${formatDate(startVal)} - ${formatDate(endVal)}`;
    if (startVal) return `Từ ${formatDate(startVal)}`;
    if (endVal) return `Đến ${formatDate(endVal)}`;
    const today = new Date();
    return `Tháng ${String(today.getMonth() + 1).padStart(2, '0')}/${today.getFullYear()}`;
}

function updateRangeText(rows) {
    const label = getRangeLabel();
    const dateRangeText = document.getElementById('dateRangeText');
    if (dateRangeText) dateRangeText.textContent = label;
}

function statusToVietnamese(status) {
    const map = {
        completed: 'Chưa có kết quả',
        failed: 'Chưa đạt'
    };
    return map[status] || status || '';
}

function getSessionDisplayStatus(rawStatus, mode, isPassed) {
    if (mode === 'Hướng dẫn' || mode === 'guide') return 'Không đánh giá';
    if (isPassed === true) return 'Đạt';
    if (rawStatus === 'failed' || isPassed === false) return 'Chưa đạt';
    if (rawStatus === 'completed' || rawStatus === 'Hoàn thành') return 'Chưa có kết quả';
    return statusToVietnamese(rawStatus);
}

function dateOnly(value) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
    return toDateKey(date);
}

function timeOnly(value) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        const match = String(value).match(/T(\d{2}:\d{2})/);
        return match?.[1] || '';
    }
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function formatDuration(seconds) {
    if (seconds === null || seconds === undefined || seconds === '') return '—';
    const total = Math.max(0, Math.round(Number(seconds) || 0));
    if (total < 60) return `${total} giây`;
    const minutes = Math.floor(total / 60);
    const rem = total % 60;
    return rem ? `${minutes} phút ${rem} giây` : `${minutes} phút`;
}

let learnerNameMap = new Map();

function normalizeTechnicianCatalog(apiTechnicians = []) {
    return apiTechnicians.map(item => ({
        userId: item.user_id || item.userId || item.id || '',
        employeeId: item.employee_id || item.employeeId || '',
        email: String(item.email || '').trim().toLowerCase(),
        displayName: item.display_name || item.displayName || item.email || 'KTV chưa xác định',
        jobTitle: item.job_title || item.jobTitle || '',
        classCode: item.class_code || item.classCode || '',
        className: item.class_name || item.className || item.class_code || item.classCode || '',
        unitCode: item.unit_code || item.unitCode || '',
        unitName: item.unit_name || item.unitName || '',
        regionId: item.region_id || item.regionId || '',
        regionCode: item.region_code || item.regionCode || '',
        regionName: item.region_name || item.regionName || item.dashboard_region || item.dashboardRegion || 'FTC',
        branchName: item.branch_name || item.branchName || '',
        dashboardRegion: item.dashboard_region || item.dashboardRegion || item.region_name || item.regionName || 'FTC',
        locationAssigned: Boolean(item.location_assigned ?? item.locationAssigned ?? item.region_id ?? item.regionId),
        lastLoginAt: item.last_login_at || item.lastLoginAt || null,
        isTerminated: Boolean(item.is_terminated ?? item.isTerminated)
    }));
}

function normalizeTrainingAssignments(apiAssignments = []) {
    return apiAssignments.map(item => {
        const lifetimeCounts = Array.isArray(item.lifetime_counts) ? item.lifetime_counts : null;
        return ({
            learner: String(item.email || item.learner || '').trim().toLowerCase(),
            classCode: item.class_code || item.classCode || '',
            className: item.class_name || item.className || item.class_code || item.classCode || '',
            device: item.device_name || item.deviceName || item.device || 'N/A',
            lab: item.lab_name || item.labName || item.lab || 'N/A',
            status: item.status || 'assigned',
            completed: item.status === 'passed' || Boolean(item.passed),
            completedAt: item.completed_at || item.completedAt || null,
            historicalPassCount: Number(item.historical_pass_count ?? item.historicalPassCount) || 0,
            recordedPracticeCount: Number(item.recorded_practice_count ?? item.recordedPracticeCount) || 0,
            lifetimePassCount: lifetimeCounts ? (Number(lifetimeCounts[0]) || 0) : null,
            lifetimeAttemptCount: lifetimeCounts ? (Number(lifetimeCounts[1]) || 0) : null,
            lifetimeHistoricalPassCount: lifetimeCounts ? (Number(lifetimeCounts[2]) || 0) : null,
            firstPassAttemptNo: item.first_pass_attempt_no == null
                ? null
                : Number(item.first_pass_attempt_no)
        });
    });
}

function rebuildTechnicianIndex() {
    technicianByIdentity = new Map();
    REGION_CATALOG = BASE_REGION_CATALOG.map(region => ({
        ...region,
        children: region.children ? [...region.children] : undefined
    }));
    REGION_FILTER_OPTIONS = REGION_CATALOG.flatMap(region => region.children || [region.code]);
    technicianCatalog.forEach(item => {
        [item.email, item.employeeId, item.userId].filter(Boolean).forEach(identity => {
            technicianByIdentity.set(String(identity).trim().toLowerCase(), item);
        });
    });
    const dynamicRegions = [...new Set(technicianCatalog.map(item => (
        isBranchScopedRole()
            ? (item.branchName || item.unitName || item.unitCode)
            : item.dashboardRegion
    )).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, 'vi'));
    dynamicRegions.forEach(region => {
        if (REGION_FILTER_OPTIONS.includes(region)) return;
        REGION_CATALOG.push({ code: region });
        REGION_FILTER_OPTIONS.push(region);
    });
}

function rebuildLearnerNameMap() {
    learnerNameMap = new Map();
    technicianCatalog.forEach(item => {
        if (item.email) learnerNameMap.set(item.email, item.displayName || item.email);
    });
    technicianFilterCatalog.forEach(item => {
        if (item.email && !learnerNameMap.has(item.email)) learnerNameMap.set(item.email, item.displayName || item.email);
    });
    sessions.forEach(item => {
        if (!item.learner || learnerNameMap.has(item.learner)) return;
        learnerNameMap.set(item.learner, item.technicianName || item.learner);
    });
}

function getLearnerName(learner) {
    return learnerNameMap.get(learner) || learner || 'KTV chưa xác định';
}

function normalizeActionText(item) {
    return item?.latest_action?.message || item?.latest_action?.action || item?.last_action || 'N/A';
}

function normalizeSessionMode(mode) {
    const value = String(mode || '').trim().toLocaleLowerCase('vi');
    if (value === 'practice' || value === 'thực hành' || value === 'thuc hanh') return 'Thực hành';
    if (value === 'guide' || value === 'hướng dẫn' || value === 'huong dan') return 'Hướng dẫn';
    return mode || 'Thực hành';
}

function mapApiSessions(apiSessions = []) {
    return apiSessions
        .filter(item => item.status === 'completed' || item.status === 'failed')
        .map(item => {
        const learner = item.technician?.email || item.email || item.technician?.full_name || item.full_name || item.technician_id || 'Unknown';
        const technician = technicianByIdentity.get(String(item.technician_id || '').trim().toLowerCase())
            || technicianByIdentity.get(String(item.email || '').trim().toLowerCase());
        const isPassed = item.is_passed === null || item.is_passed === undefined
            ? null
            : item.is_passed === true || item.is_passed === 1
                || ['1', 't', 'true', 'yes'].includes(String(item.is_passed).trim().toLowerCase());
        const normalizedMode = normalizeSessionMode(item.mode);
        return {
            sessionId: item.session_id,
            technicianId: item.technician_id || item.technician?.technician_id,
            technicianName: technician?.displayName || item.technician?.full_name || item.full_name || '',
            date: dateOnly(item.started_at),
            time: timeOnly(item.started_at),
            startedAtMs: item.started_at ? new Date(item.started_at).getTime() : 0,
            learner,
            region: normalizeRegionName(technician?.regionName || item.region_name || item.region || item.technician?.region, learner),
            classCode: technician?.classCode || item.class_code || '',
            assignmentClassCodes: Array.isArray(item.assignment_class_codes)
                ? [...new Set(item.assignment_class_codes.map(String).filter(Boolean))]
                : [],
            jobTitle: technician?.jobTitle || item.job_title || '',
            unitCode: technician?.unitCode || item.unit_code || '',
            unitName: technician?.unitName || item.unit_name || '',
            branchName: technician?.branchName || item.branch_name || '',
            deviceId: item.device_id || item.device?.device_id || null,
            device: item.device?.device_name || item.device_name || item.device_id || 'N/A',
            labId: item.lab_id || item.lab?.lab_id || null,
            lab: item.lab?.lab_name || item.lab_name || item.lab_id || 'N/A',
            skill: item.skill?.skill_name || item.skill?.skill_id || item.lab?.lab_name || item.lab_name || 'N/A',
            mode: normalizedMode,
            rawStatus: item.status,
            status: getSessionDisplayStatus(item.status, normalizedMode, isPassed),
            duration: item.duration_sec === null || item.duration_sec === undefined
                ? null
                : Number(item.duration_sec),
            isPassed,
            firstTry: item.completed_first_try === null || item.completed_first_try === undefined
                ? null
                : item.completed_first_try === true || item.completed_first_try === 1
                    || ['1', 't', 'true', 'yes'].includes(String(item.completed_first_try).trim().toLowerCase()),
            practiceAttemptNo: item.practice_attempt_no === null || item.practice_attempt_no === undefined
                ? null
                : Number(item.practice_attempt_no),
            attemptSequenceComplete: item.attempt_sequence_complete === null || item.attempt_sequence_complete === undefined
                ? true
                : item.attempt_sequence_complete === true || item.attempt_sequence_complete === 1
                    || ['1', 't', 'true', 'yes'].includes(String(item.attempt_sequence_complete).trim().toLowerCase()),
            seedBatch: item.seed_batch || '',
            historicalPass: item.historical_pass === true
                || (
                    isPassed === true
                    && item.attempt_sequence_complete === false
                    && String(item.seed_batch || '').startsWith('firebase-v1-')
                ),
            lastAction: normalizeActionText(item)
        };
        });
}

function buildDeviceCatalog(devices = [], labs = []) {
    const labsByDevice = new Map();
    labs.forEach(lab => {
        if (!labsByDevice.has(lab.device_id)) labsByDevice.set(lab.device_id, []);
        labsByDevice.get(lab.device_id).push(lab.lab_name);
    });
    return devices.map(device => {
        const deviceLabs = (labsByDevice.get(device.device_id) || []).filter(Boolean);
        return {
            ...device,
            device: device.device_name || device.model || device.device_id,
            totalLabs: deviceLabs.length,
            labs: deviceLabs
        };
    });
}

function setDataSourceLabel(text) {
    state.dataSourceLabel = text;
    const el = document.getElementById('dataSourceLabel');
    if (el) el.textContent = text;
}

function formatDashboardSyncDetail(date = new Date()) {
    return `Cập nhật lúc ${date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
}

function setDashboardSyncState(status = 'ready', detail = '') {
    const sync = document.getElementById('dashboardSyncStatus');
    const title = document.getElementById('dashboardSyncTitle');
    const detailEl = document.getElementById('dashboardSyncDetail');
    const sidebarDot = document.getElementById('sidebarStatusDot');
    const titles = {
        syncing: 'Đang đồng bộ',
        ready: 'Dữ liệu mới nhất',
        stale: 'Đang dùng dữ liệu gần nhất',
        offline: 'Mất kết nối'
    };
    if (sync) sync.className = `dashboard-sync-status is-${status}`;
    if (title) title.textContent = titles[status] || titles.ready;
    if (detailEl) detailEl.textContent = detail || (state.lastSuccessfulRefreshAt
        ? formatDashboardSyncDetail(state.lastSuccessfulRefreshAt)
        : 'Chưa có dữ liệu đồng bộ');
    if (sidebarDot) sidebarDot.className = `sidebar-status-dot is-${status}`;
}

let refreshButtonBusyCount = 0;

function setRefreshButtonBusy(requestedBusy) {
    const button = document.getElementById('refreshDashboardBtn');
    // Reference-count overlapping refreshes so one finishing early never
    // re-enables the button while another request is still running.
    refreshButtonBusyCount = Math.max(0, refreshButtonBusyCount + (requestedBusy ? 1 : -1));
    const busy = refreshButtonBusyCount > 0;
    if (!button) return;
    button.disabled = busy;
    button.classList.toggle('is-busy', busy);
    button.setAttribute('aria-label', busy ? 'Đang làm mới dữ liệu' : 'Làm mới dữ liệu');
    button.setAttribute('aria-busy', String(busy));
    button.title = busy ? 'Đang làm mới dữ liệu' : 'Làm mới dữ liệu';
}

function setDashboardLoading(visible, message = '') {
    const el = document.getElementById('dashboardLoading');
    if (el) {
        el.hidden = !visible;
        el.setAttribute('aria-hidden', String(!visible));
        const copy = el.querySelector('.dashboard-loading-text');
        if (copy && message) copy.textContent = message;
    }
    document.getElementById('appPage')?.setAttribute('aria-busy', String(visible));
}

let dashboardRefreshInFlight = false;
let lastDashboardSignature = '';
let lastDashboardVersion = '';
let dashboardReportRequestSequence = 0;
// Stay above Neon's default five-minute idle window so an unattended browser
// does not keep serverless compute awake. Manual refresh and tab focus remain
// available when fresher data is needed.

function dashboardReportQuery(section = 'summary', viewName = activeDashboardView) {
    if (viewName === 'analytics') {
        const periods = getBranchReportPeriods();
        return new URLSearchParams({
            scope: 'period',
            from: periods.currentStart,
            to: periods.currentEnd,
            compare_from: periods.previousStart,
            compare_to: periods.previousEnd,
            cohort: 'assigned_as_of_period_end',
            section,
            include_branch_drilldown: section === 'matrix' ? '1' : '0'
        });
    }
    const periods = viewName === 'overview' ? getOverviewComparisonPeriods() : getKpiComparisonPeriods();
    const params = {
        scope: 'period',
        from: periods.currentStart,
        to: periods.currentEnd,
        compare_from: periods.previousStart,
        compare_to: periods.previousEnd,
        cohort: 'assigned_as_of_period_end',
        section,
        include_branch_drilldown: '0'
    };
    if (viewName === 'overview') {
        const activeMode = getOverviewActiveMode();
        params.period_mode = activeMode;
        if (activeMode === 'week' && state.selectedWeekMonday) {
            params.week_monday = state.selectedWeekMonday;
        }
        if (activeMode === 'month' && state.regionUsageYear) {
            const startYear = parseDate(periods.currentStart).getFullYear();
            const endYear = parseDate(periods.currentEnd).getFullYear();
            if (state.regionUsageYear < startYear || state.regionUsageYear > endYear) {
                params.trend_year = String(state.regionUsageYear);
            }
        }
    }
    return new URLSearchParams(params);
}

function dashboardReportDetailSections(viewName = activeDashboardView) {
    return viewName === 'analytics' ? ['matrix'] : ['trends'];
}

function mergeDashboardReportSection(current, incoming) {
    if (!incoming) return current;
    const section = incoming.meta?.section || 'full';
    if (!current || section === 'full') return incoming;
    const currentPeriod = current.meta?.period || {};
    const incomingPeriod = incoming.meta?.period || {};
    const sameMode = (current.meta?.period_mode || 'month') === (incoming.meta?.period_mode || 'month');
    const sameTrendYear = (current.meta?.trend_year ?? null) === (incoming.meta?.trend_year ?? null);
    const samePeriod = current.meta?.scope === incoming.meta?.scope
        && currentPeriod.from === incomingPeriod.from
        && currentPeriod.to === incomingPeriod.to
        && sameMode
        && sameTrendYear;
    if (!samePeriod) return incoming;
    if (section === 'summary') {
        return {
            ...current,
            summary: incoming.summary,
            meta: {
                ...(current.meta || {}),
                ...(incoming.meta || {}),
                section: 'composed',
                data_quality: current.meta?.data_quality || [],
                includes_branch_drilldown: Boolean(current.meta?.includes_branch_drilldown)
            }
        };
    }
    const merged = {
        ...current,
        meta: {
            ...(current.meta || {}),
            ...(incoming.meta || {}),
            section: 'composed',
            data_quality: incoming.meta?.data_quality?.length
                ? incoming.meta.data_quality
                : (current.meta?.data_quality || []),
            includes_branch_drilldown: Boolean(
                current.meta?.includes_branch_drilldown || incoming.meta?.includes_branch_drilldown
            )
        }
    };
    if (section === 'trends') {
        merged.monthly = incoming.monthly || [];
        merged.monthly_regions = incoming.monthly_regions || [];
        merged.weekly_regions = incoming.weekly_regions || [];
        merged.weekly_period = incoming.weekly_period || null;
        merged.daily_regions = incoming.daily_regions || [];
        merged.daily_period = incoming.daily_period || null;
    }
    if (section === 'matrix') merged.matrix = incoming.matrix || null;
    return merged;
}

function dashboardViewNeedsReport(viewName = activeDashboardView) {
    return viewName === 'overview' || viewName === 'analytics';
}

function dashboardViewNeedsSessions(viewName = activeDashboardView) {
    return viewName === 'instructors';
}

function dashboardViewNeedsTechnicianCatalog(viewName = activeDashboardView) {
    return viewName === 'instructors' || viewName === 'class_matrix';
}

async function fetchDashboardReport(query = dashboardReportQuery()) {
    const key = query.toString();
    if (dashboardReportCache.has(key)) return dashboardReportCache.get(key);
    if (dashboardReportRequests.has(key)) return dashboardReportRequests.get(key);
    const request = (async () => {
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 25_000);
        try {
            const response = await fetch(`${API_BASE_URL}/dashboard/report?${query}`, {
                signal: controller.signal
            });
            if (!response.ok) throw new Error(`API báo cáo trả về HTTP ${response.status}`);
            const payload = await readResponseJson(response);
            const report = payload.data || null;
            dashboardReportCache.set(key, report);
            return report;
        } finally {
            window.clearTimeout(timeoutId);
        }
    })().finally(() => dashboardReportRequests.delete(key));
    dashboardReportRequests.set(key, request);
    return request;
}

// One request that carries the version check plus the data the active tab
// needs. Returns a pure bundle object without mutating caches so callers can
// decide cache invalidation before applying it.
async function fetchViewRefreshBundle(view = activeDashboardView) {
    const items = [{ key: 'version', action: 'version', query: {} }];
    const reportQueries = [];
    let technicianHistoryPersonId = '';
    if (view === 'overview' || view === 'analytics') {
        const sections = view === 'analytics'
            ? ['matrix']
            : ['summary', ...dashboardReportDetailSections(view)];
        sections.forEach(section => {
            const query = dashboardReportQuery(section, view);
            reportQueries.push({ key: `report:${section}`, cacheKey: query.toString() });
            items.push({ key: `report:${section}`, action: 'report', query: Object.fromEntries(query) });
        });
    } else if (view === 'class_matrix') {
        const requestDate = toDateKey(new Date());
        items.push({
            key: 'assignments',
            action: 'all',
            query: { from: requestDate, to: requestDate, limit: '50', include_sessions: '0', include_assignments: '1' }
        });
    } else if (view === 'instructors') {
        const requestDate = toDateKey(new Date());
        const periods = getKpiComparisonPeriods();
        items.push({
            key: 'assignments',
            action: 'all',
            query: { from: requestDate, to: requestDate, limit: '50', include_sessions: '0', include_assignments: '1' }
        });
        items.push({
            key: 'sessions',
            action: 'all',
            query: { from: periods.currentStart, to: periods.currentEnd, limit: '500', include_assignments: '0' }
        });
    } else if (view === 'technicians') {
        items.push({
            key: 'technicians',
            action: 'technicians',
            query: Object.fromEntries(buildTechnicianSummaryQuery())
        });
        if (state.selectedLearnerPersonId) {
            const periods = getKpiComparisonPeriods();
            technicianHistoryPersonId = state.selectedLearnerPersonId;
            items.push({
                key: 'technicianHistory',
                action: 'technician-sessions',
                query: {
                    from: periods.currentStart,
                    to: periods.currentEnd,
                    person_id: technicianHistoryPersonId
                }
            });
        }
    } else {
        return null;
    }
    const response = await fetchWithTimeout(
        `${API_BASE_URL}/dashboard/refresh?${new URLSearchParams({ requests: JSON.stringify(items) })}`,
        {},
        30_000
    );
    if (!response.ok) throw new Error(`API làm mới gộp trả về HTTP ${response.status}`);
    const payload = await readResponseJson(response);
    const results = payload.data?.results || {};
    const bodyOf = key => (results[key]?.status === 200 ? results[key].body?.data : undefined);
    const reports = [];
    reportQueries.forEach(({ key, cacheKey }) => {
        const report = bodyOf(key);
        if (report) reports.push({ cacheKey, report });
    });
    const rawAssignments = bodyOf('assignments');
    const assignments = (rawAssignments && rawAssignments.assignments_available === true) ? rawAssignments : null;
    const technicians = bodyOf('technicians') || null;
    const rawHistory = bodyOf('technicianHistory');
    const technicianHistory = (technicianHistoryPersonId && rawHistory)
        ? { personId: technicianHistoryPersonId, payload: rawHistory }
        : null;
    const sessionsPayload = bodyOf('sessions') || null;
    return {
        view,
        version: String(bodyOf('version')?.data_version || ''),
        reports,
        assignments,
        technicians,
        technicianHistory,
        sessions: sessionsPayload
    };
}

function applyViewRefreshBundle(bundle) {
    if (!bundle) return;
    (bundle.reports || []).forEach(({ cacheKey, report }) => {
        dashboardReportCache.set(cacheKey, report);
    });
    primedRefreshPayloads = {
        assignments: bundle.assignments || null,
        technicians: bundle.technicians || null,
        technicianHistory: bundle.technicianHistory || null,
        sessions: bundle.sessions || null
    };
}

function invalidateActiveViewReportCache(view = activeDashboardView) {
    if (view === 'analytics') {
        dashboardReportCache.delete(dashboardReportQuery('matrix', 'analytics').toString());
        return;
    }
    if (view === 'overview') {
        ['summary', ...dashboardReportDetailSections('overview')].forEach(section => {
            dashboardReportCache.delete(dashboardReportQuery(section, 'overview').toString());
        });
    }
}

async function fetchDashboardVersion() {
    const response = await fetchWithTimeout(`${API_BASE_URL}/dashboard/version`, {}, 10_000);
    if (!response.ok) throw new Error(`API phiên bản dashboard trả về HTTP ${response.status}`);
    const payload = await readResponseJson(response);
    return String(payload.data?.data_version || '');
}

function dashboardCatalogCacheKey(includeTechnicians = false, suffix = dashboardCacheSuffix()) {
    return (includeTechnicians
        ? 'ftc-dashboard-catalog-full-v3:'
        : 'ftc-dashboard-catalog-core-v3:') + suffix;
}

function readDashboardCatalogCacheEntry(includeTechnicians = false, suffix = dashboardCacheSuffix(), maxAgeMs = 6 * 60 * 60 * 1000) {
    const cacheKey = dashboardCatalogCacheKey(includeTechnicians, suffix);
    try {
        const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
        if (cached?.savedAt && Date.now() - cached.savedAt < maxAgeMs && cached.data) {
            return {
                version: String(cached.version || ''),
                savedAt: cached.savedAt,
                data: cached.data
            };
        }
    } catch (_error) {
        // HTTP caching remains available when localStorage is disabled.
    }
    return null;
}

function writeDashboardCatalogCacheEntry(includeTechnicians, version, data, suffix = dashboardCacheSuffix()) {
    const normalizedVersion = String(version || '');
    if (!normalizedVersion || !data) return;
    const cacheKey = dashboardCatalogCacheKey(includeTechnicians, suffix);
    try {
        localStorage.setItem(cacheKey, JSON.stringify({
            savedAt: Date.now(),
            version: normalizedVersion,
            data
        }));
    } catch (_error) {
        // Catalog loading must not fail because browser storage is unavailable.
    }
}

function clearDashboardCatalogCache() {
    try {
        const suffix = dashboardCacheSuffix();
        localStorage.removeItem(dashboardCatalogCacheKey(false, suffix));
        localStorage.removeItem(dashboardCatalogCacheKey(true, suffix));
        localStorage.removeItem(`ftc-dashboard-technician-filter-catalog-v2:${suffix}`);
        localStorage.removeItem('ftc-dashboard-technician-filter-catalog-v1');
        if (typeof localStorage.length === 'number' && typeof localStorage.key === 'function') {
            const keysToRemove = [];
            for (let index = 0; index < localStorage.length; index += 1) {
                const key = localStorage.key(index);
                if (key && (
                    key.startsWith('ftc-dashboard-catalog-core-v3:')
                    || key.startsWith('ftc-dashboard-catalog-full-v3:')
                    || key.startsWith('ftc-dashboard-technician-filter-catalog-v2:')
                )) {
                    keysToRemove.push(key);
                }
            }
            keysToRemove.forEach(key => localStorage.removeItem(key));
        }
    } catch (_error) {
        // In-memory state invalidation still proceeds when localStorage is blocked.
    }
}

async function fetchDashboardCatalog({ includeTechnicians = false, versionHint = lastDashboardVersion } = {}) {
    const suffix = dashboardCacheSuffix();
    const effectiveVersion = String(versionHint || '').trim();
    const maxAgeMs = 6 * 60 * 60 * 1000;
    const cachedEntry = readDashboardCatalogCacheEntry(includeTechnicians, suffix, maxAgeMs);
    if (cachedEntry) {
        if (effectiveVersion && cachedEntry.version === effectiveVersion) {
            return cachedEntry.data;
        }
        if (effectiveVersion && cachedEntry.version && cachedEntry.version !== effectiveVersion) {
            clearDashboardCatalogCache();
        }
    }
    const query = new URLSearchParams({ include_technicians: includeTechnicians ? '1' : '0', scope: suffix });
    if (effectiveVersion) query.set('v', effectiveVersion);
    const response = await fetchWithTimeout(
        `${API_BASE_URL}/dashboard/catalog?${query}`,
        { cache: effectiveVersion ? 'force-cache' : 'no-store' },
        25_000
    );
    if (!response.ok) throw new Error(`API danh mục dashboard trả về HTTP ${response.status}`);
    const data = (await response.json()).data || {};
    writeDashboardCatalogCacheEntry(includeTechnicians, data.data_version || effectiveVersion, data, suffix);
    return data;
}

async function fetchDashboardTechnicianFilterCatalog(versionHint = lastDashboardVersion) {
    const suffix = dashboardCacheSuffix();
    const cacheKey = `ftc-dashboard-technician-filter-catalog-v2:${suffix}`;
    const effectiveVersion = String(versionHint || '').trim();
    const maxAgeMs = 6 * 60 * 60 * 1000;
    try {
        const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
        const cachedVersion = String(cached?.version || '');
        if (effectiveVersion && cachedVersion && cachedVersion !== effectiveVersion) {
            localStorage.removeItem(cacheKey);
        } else if (cached?.savedAt
            && effectiveVersion
            && cachedVersion === effectiveVersion
            && Date.now() - cached.savedAt < maxAgeMs
            && Array.isArray(cached.data)) {
            return cached.data;
        }
    } catch (_error) {
        // HTTP caching remains available when localStorage is unavailable.
    }
    const query = new URLSearchParams({ scope: suffix });
    if (effectiveVersion) query.set('v', effectiveVersion);
    const response = await fetchWithTimeout(
        `${API_BASE_URL}/dashboard/technician-filter-options?${query.toString()}`,
        { cache: effectiveVersion ? 'force-cache' : 'no-store' },
        25_000
    );
    if (!response.ok) throw new Error(`API danh mục lọc KTV trả về HTTP ${response.status}`);
    const data = (await response.json()).data?.items || [];
    if (effectiveVersion) {
        try {
            localStorage.setItem(cacheKey, JSON.stringify({
                savedAt: Date.now(),
                version: effectiveVersion,
                data
            }));
        } catch (_error) {
            // Filter loading must not fail because browser storage is unavailable.
        }
    }
    return data;
}

async function ensureDashboardTechnicianFilterCatalogLoaded() {
    if (state.technicianFilterCatalogLoaded) return technicianFilterCatalog;
    if (technicianFilterCatalogRequest) return technicianFilterCatalogRequest;
    technicianFilterCatalogRequest = (async () => {
        const items = await fetchDashboardTechnicianFilterCatalog();
        technicianFilterCatalog = items
            .map(item => ({
                email: String(item.email || '').trim().toLowerCase(),
                displayName: String(item.display_name || item.email || '').trim()
            }))
            .filter(item => item.email);
        state.technicianFilterCatalogLoaded = true;
        technicianFilterCatalog.forEach(item => learnerNameMap.set(item.email, item.displayName || item.email));
        const allIdentities = getLearnerFilterIdentities();
        if (!state.learnerKtvsTouched) state.learnerSelectedKtvs = new Set(allIdentities);
        if (!state.learnerEmailsTouched) state.learnerSelectedEmails = new Set(allIdentities);
        refreshFilterOptionLists();
        renderAll();
        return technicianFilterCatalog;
    })().finally(() => { technicianFilterCatalogRequest = null; });
    return technicianFilterCatalogRequest;
}

async function ensureDashboardTechnicianCatalogLoaded() {
    if (state.technicianCatalogLoaded) return technicianCatalog;
    if (technicianCatalogRequest) return technicianCatalogRequest;
    state.technicianCatalogLoading = true;
    if (activeDashboardView === 'class_matrix' || activeDashboardView === 'instructors') renderAll();
    technicianCatalogRequest = (async () => {
        const data = await fetchDashboardCatalog({ includeTechnicians: true });
        if (data.technicians_included !== true || !Array.isArray(data.technicians)) {
            throw new Error('API danh mục KTV không trả về dữ liệu đầy đủ.');
        }
        technicianCatalog = normalizeTechnicianCatalog(data.technicians);
        technicianCatalogAuthoritative = true;
        state.technicianCatalogLoaded = true;
        rebuildTechnicianIndex();
        rebuildLearnerNameMap();
        const allIdentities = getLearnerFilterIdentities();
        if (!state.learnerKtvsTouched) state.learnerSelectedKtvs = new Set(allIdentities);
        if (!state.learnerEmailsTouched) state.learnerSelectedEmails = new Set(allIdentities);
        refreshFilterOptionLists();
        return technicianCatalog;
    })().finally(() => {
        technicianCatalogRequest = null;
        state.technicianCatalogLoading = false;
        renderAll();
    });
    return technicianCatalogRequest;
}

async function reloadDashboardSessionsForRange() {
    if (!state.dashboardDataLoaded) return;
    let data;
    if (primedRefreshPayloads.sessions) {
        data = primedRefreshPayloads.sessions;
        primedRefreshPayloads.sessions = null;
    } else {
        const periods = getKpiComparisonPeriods();
        const query = new URLSearchParams({
            from: periods.currentStart,
            to: periods.currentEnd,
            limit: '500',
            include_assignments: '0'
        });
        const response = await fetchWithTimeout(`${API_BASE_URL}/dashboard/all?${query}`, {}, 25_000);
        if (!response.ok) throw new Error(`API dữ liệu chi tiết trả về HTTP ${response.status}`);
        data = (await readResponseJson(response)).data || {};
    }
    const activeLabNames = new Set(deviceCatalog.flatMap(device => device.labs || []).filter(Boolean));
    sessions = mapApiSessions(data.sessions || []).filter(item => (
        (!activeLabNames.size || activeLabNames.has(item.lab))
        && (!isPracticeSession(item) || isRecordedPracticeSession(item))
    ));
    state.sessionHistoryFrom = String(data.session_page?.from || '');
    state.sessionHistoryTo = String(data.session_page?.to || '');
    state.sessionHistoryHasMore = data.session_page?.has_more === true;
    state.sessionHistoryLoaded = true;
    rebuildLearnerNameMap();
    mergeUntouchedFilterSets(
        [...new Set(sessions.map(item => item.learner))].sort(),
        getCanonicalDeviceList(),
        getCanonicalLabList(),
        [...new Set(sessions.map(item => item.region))].sort((a, b) => a.localeCompare(b, 'vi'))
    );
    refreshFilterOptionLists();
    renderAll();
    return true;
}

async function ensureDashboardSessionsLoaded() {
    if (!state.dashboardDataLoaded) return;
    const periods = getKpiComparisonPeriods();
    const matchesRange = state.sessionHistoryLoaded
        && state.sessionHistoryFrom === periods.currentStart
        && state.sessionHistoryTo === periods.currentEnd;
    if (matchesRange) return;
    if (dashboardSessionsRequest) return dashboardSessionsRequest;
    dashboardSessionsRequest = reloadDashboardSessionsForRange()
        .finally(() => { dashboardSessionsRequest = null; });
    return dashboardSessionsRequest;
}

function selectedTechnicianFilterValues(values, touched) {
    if (!touched) return [];
    const selected = [...values];
    return selected.length ? selected : ['__no_matching_value__'];
}

function buildTechnicianSummaryQuery() {
    const periods = getKpiComparisonPeriods();
    let identities = [];
    if (state.learnerKtvsTouched || state.learnerEmailsTouched) {
        const ktvs = state.learnerKtvsTouched ? state.learnerSelectedKtvs : state.learnerSelectedEmails;
        const emails = state.learnerEmailsTouched ? state.learnerSelectedEmails : state.learnerSelectedKtvs;
        identities = [...ktvs].filter(value => emails.has(value));
        if (!identities.length) identities = ['__no_matching_value__'];
    }
    return new URLSearchParams({
        from: periods.currentStart,
        to: periods.currentEnd,
        page: String(state.learnerTablePage),
        search: state.learnerSearchKtv.trim(),
        sort: state.sessionsSort.key,
        direction: state.sessionsSort.direction,
        identities: JSON.stringify(identities),
        regions: JSON.stringify(selectedTechnicianFilterValues(state.learnerSelectedRegions, state.learnerRegionsTouched)),
        devices: JSON.stringify(selectedTechnicianFilterValues(state.learnerSelectedDevices, state.learnerDevicesTouched)),
        labs: JSON.stringify(selectedTechnicianFilterValues(state.learnerSelectedLabs, state.learnerLabsTouched))
    });
}

function mapTechnicianSummaries(items = []) {
    return items.map(item => {
        const devices = Array.isArray(item.device_names) ? item.device_names.filter(Boolean) : [];
        const labs = Array.isArray(item.lab_names) ? item.lab_names.filter(Boolean) : [];
        const eligible = Number(item.rate_eligible_count) || 0;
        const passed = Number(item.passed_count) || 0;
        return {
            personId: String(item.person_id || ''),
            learner: String(item.email || item.employee_id || item.person_id || ''),
            technicianId: String(item.employee_id || ''),
            technicianName: String(item.display_name || item.email || item.person_id || ''),
            region: normalizeRegionName(item.region || 'FTC'),
            total: Number(item.total_sessions) || 0,
            devices,
            labs,
            devicesLabel: formatCompactList(new Set(devices)),
            labsLabel: formatCompactList(new Set(labs)),
            lastDate: dateOnly(item.last_started_at),
            lastTime: timeOnly(item.last_started_at),
            lastDateTimeMs: item.last_started_at ? new Date(item.last_started_at).getTime() : 0,
            lastDateTimeFormatted: formatDateTime(dateOnly(item.last_started_at), timeOnly(item.last_started_at)),
            latestDuration: item.latest_duration_sec === null || item.latest_duration_sec === undefined
                ? null
                : Number(item.latest_duration_sec),
            passRate: eligible > 0 ? Math.round((passed / eligible) * 100) : null
        };
    });
}

async function reloadTechnicianSummaries({ resetPage = false } = {}) {
    if (!state.dashboardDataLoaded) return;
    if (resetPage) state.learnerTablePage = 1;
    if (technicianSummaryRequest) technicianSummaryRequest.abort();
    const controller = new AbortController();
    technicianSummaryRequest = controller;
    state.technicianSummaryLoading = true;
    renderAll();
    try {
        let payload;
        if (!resetPage && primedRefreshPayloads.technicians) {
            payload = primedRefreshPayloads.technicians;
            primedRefreshPayloads.technicians = null;
        } else {
            const response = await fetchWithTimeout(`${API_BASE_URL}/dashboard/technicians?${buildTechnicianSummaryQuery()}`, {
                signal: controller.signal
            }, 25_000);
            if (!response.ok) throw new Error(`API tổng hợp KTV trả về HTTP ${response.status}`);
            payload = (await readResponseJson(response)).data || {};
        }
        if (technicianSummaryRequest !== controller) return false;
        technicianSummaries = mapTechnicianSummaries(payload.items || []);
        state.technicianSummaryTotal = Number(payload.page?.total) || 0;
        state.technicianSummarySessionTotal = Number(payload.page?.total_sessions) || 0;
        state.technicianSummaryPageSize = Number(payload.page?.limit) || 25;
        const periods = getKpiComparisonPeriods();
        state.technicianSummaryFrom = periods.currentStart;
        state.technicianSummaryTo = periods.currentEnd;
        state.technicianSummaryLoaded = true;
        rebuildLearnerNameMap();
        technicianSummaries.forEach(item => {
            if (item.learner) learnerNameMap.set(item.learner, item.technicianName || item.learner);
        });
        mergeUntouchedFilterSets(
            getLearnerFilterIdentities(),
            getCanonicalDeviceList(),
            getCanonicalLabList(),
            getLearnerFilterRegions()
        );
        refreshFilterOptionLists();
        renderAll();
        markViewLoaded('technicians');
        return true;
    } catch (error) {
        if (error?.name !== 'AbortError') {
            console.warn('Không tải được danh sách KTV tổng hợp.', error);
            if (activeDashboardView === 'technicians') {
                showToast('Chưa thể tải danh sách KTV.', 'error');
            }
        }
        return false;
    } finally {
        if (technicianSummaryRequest === controller) {
            state.technicianSummaryLoading = false;
            technicianSummaryRequest = null;
            renderAll();
        }
    }
}

function ensureTechnicianSummariesLoaded() {
    const periods = getKpiComparisonPeriods();
    if (state.technicianSummaryLoaded
        && state.technicianSummaryFrom === periods.currentStart
        && state.technicianSummaryTo === periods.currentEnd) {
        return Promise.resolve();
    }
    return reloadTechnicianSummaries({ resetPage: true });
}

async function loadSelectedTechnicianHistory({ append = false } = {}) {
    const personId = state.selectedLearnerPersonId;
    if (!personId || (append && !state.selectedLearnerHistoryHasMore)) return;
    if (technicianDetailRequest) technicianDetailRequest.abort();
    const controller = new AbortController();
    technicianDetailRequest = controller;
    state.selectedLearnerHistoryLoading = true;
    renderAll();
    const periods = getKpiComparisonPeriods();
    const query = new URLSearchParams({
        from: periods.currentStart,
        to: periods.currentEnd,
        person_id: personId
    });
    if (append && state.selectedLearnerHistoryCursor) {
        query.set('cursor', state.selectedLearnerHistoryCursor);
    }
    try {
        let payload;
        if (!append
            && primedRefreshPayloads.technicianHistory?.personId === personId
            && primedRefreshPayloads.technicianHistory.payload) {
            payload = primedRefreshPayloads.technicianHistory.payload;
            primedRefreshPayloads.technicianHistory = null;
        } else {
            const response = await fetchWithTimeout(`${API_BASE_URL}/dashboard/technician-sessions?${query}`, {
                signal: controller.signal
            }, 25_000);
            if (!response.ok) throw new Error(`API lịch sử KTV trả về HTTP ${response.status}`);
            payload = (await readResponseJson(response)).data || {};
        }
        const mapped = mapApiSessions(payload.sessions || []);
        if (state.selectedLearnerPersonId !== personId) return false;
        state.currentLearnerRows = append
            ? [...(state.currentLearnerRows || []), ...mapped]
            : mapped;
        state.selectedLearnerHistoryHasMore = payload.session_page?.has_more === true;
        state.selectedLearnerHistoryCursor = String(payload.session_page?.next_cursor || '');
        return true;
    } catch (error) {
        if (error?.name !== 'AbortError') {
            console.warn('Không tải được lịch sử KTV.', error);
            showToast('Chưa thể tải lịch sử KTV.', 'error');
            return false;
        }
        return true;
    } finally {
        if (technicianDetailRequest === controller) technicianDetailRequest = null;
        if (state.selectedLearnerPersonId === personId) {
            state.selectedLearnerHistoryLoading = false;
            renderAll();
        }
    }
}

function openTechnicianSummary(summary) {
    if (!summary?.personId) return;
    if (state.selectedLearner !== summary.learner) resetLearnerDetailFilters();
    learnerDetailReturnIdentity = summary.learner;
    state.selectedLearner = summary.learner;
    state.selectedLearnerPersonId = summary.personId;
    state.selectedLearnerTotalSessions = summary.total;
    state.currentLearnerRows = [];
    state.selectedLearnerHistoryHasMore = true;
    state.selectedLearnerHistoryCursor = '';
    state.learnerDetailPage = 1;
    void loadSelectedTechnicianHistory();
}

function reloadDashboardSelectedRange() {
    if (!state.dashboardDataLoaded) return;
    const requests = [];
    if (activeDashboardView === 'technicians') {
        requests.push(reloadTechnicianSummaries({ resetPage: true }));
    } else if (dashboardViewNeedsSessions()) {
        requests.push(reloadDashboardSessionsForRange());
    } else {
        sessions = [];
        state.sessionHistoryLoaded = false;
        state.sessionHistoryHasMore = false;
    }
    if (dashboardViewNeedsReport()) requests.push(reloadDashboardReport());
    void Promise.allSettled(requests);
}

async function reloadDashboardReportDetails(
    requestSequence = dashboardReportRequestSequence,
    targetView = activeDashboardView,
    { skipRender = false } = {}
) {
    const viewName = targetView;
    const sections = dashboardReportDetailSections(viewName);
    if (!sections.length) {
        if (requestSequence === dashboardReportRequestSequence) state.dashboardReportDetailsLoading = false;
        return true;
    }
    state.dashboardReportDetailsLoading = true;
    try {
        const results = await Promise.allSettled(
            sections.map(section => fetchDashboardReport(dashboardReportQuery(section, viewName)))
        );
        if (requestSequence !== dashboardReportRequestSequence) return false;
        let loaded = 0;
        results.forEach(result => {
            if (result.status !== 'fulfilled' || !result.value) return;
            const currentVersion = String(dashboardReportsByView[viewName]?.meta?.data_version || dashboardReport?.meta?.data_version || '');
            const incomingVersion = String(result.value?.meta?.data_version || '');
            if (currentVersion && incomingVersion && currentVersion !== incomingVersion) return;
            dashboardReportsByView[viewName] = mergeDashboardReportSection(dashboardReportsByView[viewName] || null, result.value);
            loaded++;
        });
        if (activeDashboardView === viewName) {
            dashboardReport = dashboardReportsByView[viewName] || dashboardReport;
        }
        results.filter(result => result.status === 'rejected').forEach(result => {
            console.warn('Không tải được một phần báo cáo dashboard.', result.reason);
        });
        return loaded === results.length;
    } finally {
        if (requestSequence === dashboardReportRequestSequence) {
            state.dashboardReportDetailsLoading = false;
            if (!skipRender && activeDashboardView === viewName) renderAll();
        }
    }
}

async function reloadDashboardReport(targetView = activeDashboardView) {
    const requestSequence = ++dashboardReportRequestSequence;
    dashboardReportLoadingView = targetView;
    state.dashboardReportStatus = 'loading';
    state.dashboardReportDetailsLoading = true;
    renderAll();
    try {
        if (targetView === 'analytics') {
            const report = await fetchDashboardReport(dashboardReportQuery('matrix', targetView));
            if (requestSequence !== dashboardReportRequestSequence) return false;
            dashboardReportsByView[targetView] = mergeDashboardReportSection(dashboardReportsByView[targetView] || null, report);
            state.dashboardReportDetailsLoading = false;
            if (activeDashboardView === targetView) {
                dashboardReport = dashboardReportsByView[targetView];
                state.dashboardReportStatus = 'ready';
                renderAll();
            }
            const ready = Boolean(report?.matrix);
            if (ready) markViewLoaded(targetView);
            return ready;
        }
        const summaryPromise = fetchDashboardReport(dashboardReportQuery('summary', targetView));
        const detailsPromise = reloadDashboardReportDetails(requestSequence, targetView, { skipRender: true });
        const report = await summaryPromise;
        if (requestSequence !== dashboardReportRequestSequence) return false;
        dashboardReportsByView[targetView] = mergeDashboardReportSection(dashboardReportsByView[targetView] || null, report);
        if (activeDashboardView === targetView) {
            dashboardReport = dashboardReportsByView[targetView];
            state.dashboardReportStatus = 'ready';
            renderAll();
        }
        const detailsReady = await detailsPromise;
        if (requestSequence !== dashboardReportRequestSequence) return false;
        if (activeDashboardView === targetView) {
            dashboardReport = dashboardReportsByView[targetView] || dashboardReport;
            state.dashboardReportStatus = detailsReady ? 'ready' : 'stale';
            renderAll();
        }
        if (detailsReady) markViewLoaded(targetView);
        return detailsReady;
    } catch (error) {
        console.warn('Không tải được báo cáo dashboard theo kỳ.', error);
        if (requestSequence !== dashboardReportRequestSequence) return false;
        if (activeDashboardView === targetView) {
            state.dashboardReportStatus = dashboardReport ? 'stale' : 'unavailable';
            renderAll();
        }
        return false;
    } finally {
        if (requestSequence === dashboardReportRequestSequence) {
            dashboardReportLoadingView = '';
            state.dashboardReportDetailsLoading = false;
            if (state.dashboardReportStatus === 'loading') {
                state.dashboardReportStatus = dashboardReport ? 'ready' : 'idle';
                renderAll();
            }
        }
    }
}

async function refreshActiveDashboardView() {
    const requests = [];
    if (activeDashboardView === 'technicians') {
        requests.push(reloadTechnicianSummaries());
        if (state.selectedLearnerPersonId) {
            requests.push(loadSelectedTechnicianHistory());
        }
    } else if (dashboardViewNeedsSessions()) {
        requests.push(reloadDashboardSessionsForRange());
    }
    if (dashboardViewNeedsTechnicianCatalog()) {
        requests.push(ensureDashboardTechnicianCatalogLoaded());
    }
    if (activeDashboardView === 'class_matrix' || activeDashboardView === 'instructors') {
        requests.push(ensureTrainingAssignmentsLoaded({ force: true }));
    }
    if (dashboardViewNeedsReport()) {
        requests.push(reloadDashboardReport(activeDashboardView));
    }
    if (!requests.length) return { attempted: false, succeeded: true };

    const results = await Promise.allSettled(requests);
    return {
        attempted: true,
        succeeded: results.every(result => result.status === 'fulfilled' && result.value !== false)
    };
}

function buildDashboardSignature(data) {
    const list = data.sessions || [];
    const technicians = data.technicians || [];
    const first = list[0];
    const last = list[list.length - 1];
    const latestTechnicianUpdate = technicians.reduce((latest, item) => {
        const value = item.updated_at || item.updatedAt || '';
        return value > latest ? value : latest;
    }, '');
    const completedCount = list.filter(item => item.status === 'completed').length;
    const knownFirstTryCount = list.filter(item => item.completed_first_try !== null && item.completed_first_try !== undefined).length;
    const firstTryCount = list.filter(item => item.completed_first_try === true).length;
    const completeAttemptEvidenceCount = list.filter(item => item.attempt_sequence_complete !== false).length;
    return [
        list.length,
        first?.session_id || '',
        first?.started_at || '',
        last?.session_id || '',
        last?.started_at || '',
        (data.catalog_device_count ?? (data.devices || []).length),
        data.catalog_signature || '',
        technicians.length,
        latestTechnicianUpdate,
        completedCount,
        knownFirstTryCount,
        firstTryCount,
        completeAttemptEvidenceCount,
        data.data_version || '',
        data.report_meta?.data_version || ''
    ].join('|');
}

async function fetchDashboardData(versionHint = '') {
    const allParams = new URLSearchParams();
    const periods = getKpiComparisonPeriods();
    const assignmentsRequested = false;
    allParams.set('from', periods.currentStart);
    allParams.set('to', periods.currentEnd);
    allParams.set('limit', '500');
    allParams.set('include_assignments', '0');
    const sessionsRequested = dashboardViewNeedsSessions();
    allParams.set('include_sessions', sessionsRequested ? '1' : '0');
    const reportRequested = dashboardViewNeedsReport();
    const reportRequest = reportRequested
        ? fetchDashboardReport(
            activeDashboardView === 'analytics'
                ? dashboardReportQuery('matrix', 'analytics')
                : dashboardReportQuery('summary')
        )
        : Promise.resolve(undefined);
    if (reportRequested && activeDashboardView === 'overview') {
        void fetchDashboardReport(dashboardReportQuery('trends', 'overview')).catch(() => null);
    }
    const versionRequest = versionHint
        ? Promise.resolve(versionHint)
        : (reportRequested
            ? reportRequest.then(report => String(report?.meta?.data_version || ''))
            : fetchDashboardVersion());
    const technicianCatalogRequested = dashboardViewNeedsTechnicianCatalog();
    const knownVersion = String(versionHint || lastDashboardVersion || '');
    const speculativeCatalog = !knownVersion
        ? readDashboardCatalogCacheEntry(technicianCatalogRequested)
        : null;
    const dashboardCatalogRequest = (speculativeCatalog && speculativeCatalog.version)
        ? Promise.resolve(speculativeCatalog.data)
        : fetchDashboardCatalog({
            includeTechnicians: technicianCatalogRequested,
            versionHint: knownVersion
        });
    const regionCatalogPromise = fetchAndBuildRegionCatalog(knownVersion);
    const optionalRequests = Promise.allSettled([reportRequest, versionRequest]);
    const detailRequest = sessionsRequested
        ? fetchWithTimeout(`${API_BASE_URL}/dashboard/all?${allParams}`, {}, 25_000).then(async response => {
            if (!response.ok) throw new Error(`API dữ liệu chi tiết trả về HTTP ${response.status}`);
            return readResponseJson(response);
        })
        : Promise.resolve({
            data: {
                sessions: [],
                session_page: {
                    from: periods.currentStart,
                    to: periods.currentEnd,
                    has_more: false
                }
            }
        });
    const [payload, initialCatalogData, [reportResult, versionResult]] = await Promise.all([
        detailRequest, dashboardCatalogRequest, optionalRequests
    ]);
    const data = payload.data || {};
    if (assignmentsRequested && data.assignments_available !== true) {
        throw new Error('Dữ liệu phân lớp hiện không khả dụng.');
    }
    const report = reportResult.status === 'fulfilled' && reportResult.value !== undefined
        ? reportResult.value
        : dashboardReport;
    const reportStatus = !reportRequested
        ? (report ? 'ready' : 'idle')
        : (reportResult.status === 'fulfilled' ? 'ready' : (report ? 'stale' : 'unavailable'));
    const version = versionResult.status === 'fulfilled' ? String(versionResult.value || '') : String(knownVersion);
    if (reportRequested && reportResult.status === 'rejected') console.warn('Không đồng bộ được báo cáo tổng hợp; giữ dữ liệu gần nhất.', reportResult.reason);
    if (versionResult.status === 'rejected') console.warn('Không đọc được phiên bản dữ liệu dashboard.', versionResult.reason);
    let catalogData = initialCatalogData || {};
    if (speculativeCatalog && speculativeCatalog.version) {
        if (version && speculativeCatalog.version !== version) {
            clearDashboardCatalogCache();
            catalogData = await fetchDashboardCatalog({
                includeTechnicians: technicianCatalogRequested,
                versionHint: version
            });
        }
    } else if (!knownVersion && version) {
        writeDashboardCatalogCacheEntry(
            technicianCatalogRequested,
            catalogData.data_version || version,
            catalogData
        );
    }
    await regionCatalogPromise;
    const techniciansAuthoritative = catalogData.technicians_included === true
        && Array.isArray(catalogData.technicians);
    const technicians = techniciansAuthoritative
        ? normalizeTechnicianCatalog(catalogData.technicians)
        : technicianCatalog;
    technicianCatalog = technicians;
    if (techniciansAuthoritative) technicianCatalogAuthoritative = true;
    rebuildTechnicianIndex();
    const activeLabIds = new Set((catalogData.labs || []).map(item => String(item.lab_id || '')).filter(Boolean));
    const mappedSessions = mapApiSessions(data.sessions || []).filter(item => (
        activeLabIds.has(String(item.labId || ''))
        && (!isPracticeSession(item) || isRecordedPracticeSession(item))
    ));
    return {
        sessions: mappedSessions,
        deviceCatalog: (Array.isArray(catalogData.devices) && Array.isArray(catalogData.labs))
            ? buildDeviceCatalog(catalogData.devices, catalogData.labs)
            : [],
        technicians,
        techniciansAuthoritative,
        technicianCatalogLoaded: techniciansAuthoritative || state.technicianCatalogLoaded,
        assignments: normalizeTrainingAssignments(data.assignments || []),
        classMemberships: normalizeClassMemberships(data.class_memberships || []),
        assignmentsRequested,
        assignmentsAvailable: data.assignments_available === true,
        report,
        reportStatus,
        version,
        sessionHistoryDays: null,
        sessionHistoryFrom: String(data.session_page?.from || ''),
        sessionHistoryTo: String(data.session_page?.to || ''),
        sessionHistoryHasMore: data.session_page?.has_more === true,
        sessionHistoryLoaded: sessionsRequested,
        raw: {
            ...data,
            data_version: version,
            report_meta: report?.meta || null,
            catalog_device_count: (catalogData.devices || []).length,
            catalog_signature: (catalogData.labs || []).map(item => `${item.lab_id || ''}:${item.lab_name || ''}`).join(',')
        }
    };
}

function applyDashboardData(data) {
    sessions = data.sessions || [];
    deviceCatalog = data.deviceCatalog;
    technicianCatalog = data.technicians || [];
    if (data.assignmentsRequested && data.assignmentsAvailable) {
        trainingAssignments = data.assignments || [];
        classMemberships = data.classMemberships || [];
        state.assignmentsLoaded = true;
    }
    if (data.report !== undefined) {
        dashboardReport = mergeDashboardReportSection(dashboardReport, data.report);
        if (activeDashboardView === 'overview') {
            dashboardReportsByView.overview = dashboardReport;
        } else if (activeDashboardView === 'analytics') {
            dashboardReportsByView.analytics = dashboardReport;
        }
    }
    state.dashboardReportStatus = data.reportStatus || (dashboardReport ? 'ready' : 'unavailable');
    state.sessionHistoryDays = data.sessionHistoryDays;
    state.sessionHistoryFrom = data.sessionHistoryFrom;
    state.sessionHistoryTo = data.sessionHistoryTo;
    state.sessionHistoryHasMore = Boolean(data.sessionHistoryHasMore);
    state.sessionHistoryLoaded = Boolean(data.sessionHistoryLoaded);
    technicianCatalogAuthoritative = Boolean(data.techniciansAuthoritative) || technicianCatalogAuthoritative;
    state.technicianCatalogLoaded = Boolean(data.technicianCatalogLoaded);
    state.dashboardDataLoaded = true;
    normalizeSessionDeviceNames();
    rebuildTechnicianIndex();
    rebuildLearnerNameMap();
}

function normalizeSessionDeviceNames() {
    if (!deviceCatalog.length || !sessions.length) return;
    const deviceIdToName = new Map();
    deviceCatalog.forEach(d => {
        if (d.device_id) deviceIdToName.set(String(d.device_id).toLowerCase(), d.device || d.device_name);
    });
    const fallbackMap = new Map();
    const canonicalNames = deviceCatalog.map(d => d.device || d.device_name).filter(Boolean);
    canonicalNames.forEach(name => { fallbackMap.set(name.toLowerCase(), name); });
    const junkPatterns = ['hệ thống lab', 'router mikrotik', 'internet hub', 'ont'];
    sessions.forEach(s => {
        if (s.deviceId) {
            const canonical = deviceIdToName.get(String(s.deviceId).toLowerCase());
            if (canonical) { s.device = canonical; return; }
        }
        const lower = (s.device || '').toLowerCase().trim();
        if (!lower || lower === 'n/a' || junkPatterns.some(p => lower.includes(p))) {
            const matched = canonicalNames.find(c => lower.includes(c.toLowerCase()));
            if (matched) { s.device = matched; return; }
        }
        const directMatch = fallbackMap.get(lower);
        if (directMatch) s.device = directMatch;
    });
}

function getCanonicalDeviceList() {
    if (deviceCatalog.length) {
        return deviceCatalog.map(d => d.device || d.device_name).filter(Boolean).sort();
    }
    return [...new Set(sessions.map(item => item.device))].sort();
}

function isSuccessfulSession(item) {
    return (item?.mode === 'Thực hành' || item?.mode === 'practice') && item?.isPassed === true;
}

function hasCompleteAttemptEvidence(item) {
    return item?.attemptSequenceComplete !== false;
}

function isRateEligiblePracticeSession(item) {
    return hasCompleteAttemptEvidence(item) && item?.isPassed !== null && item?.isPassed !== undefined;
}

function isHistoricalPassSession(item) {
    return isPracticeSession(item)
        && item?.isPassed === true
        && item?.attemptSequenceComplete === false
        && (item?.historicalPass === true || String(item?.seedBatch || '').startsWith('firebase-v1-'));
}

function isRecordedPracticeSession(item) {
    return isRateEligiblePracticeSession(item) || isHistoricalPassSession(item);
}

function isCompletionEvidenceSession(item) {
    return isSuccessfulSession(item) && isRecordedPracticeSession(item);
}

function getCanonicalLabList() {
    if (deviceCatalog.length) {
        return [...new Set(deviceCatalog.flatMap(device => device.labs || []).filter(Boolean))]
            .sort((a, b) => a.localeCompare(b, 'vi'));
    }
    return [...new Set(sessions.map(item => item.lab).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, 'vi'));
}

function getLearnerFilterIdentities() {
    const source = activeDashboardView === 'technicians'
        ? (state.technicianFilterCatalogLoaded
            ? technicianFilterCatalog.map(item => item.email)
            : state.technicianCatalogLoaded
            ? technicianCatalog.filter(item => !item.isTerminated).map(item => item.email)
            : technicianSummaries.map(item => item.learner))
        : sessions.map(item => item.learner);
    return [...new Set(source.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi'));
}

function getLearnerFilterRegions() {
    const source = activeDashboardView === 'technicians'
        ? REGION_FILTER_OPTIONS
        : sessions.map(item => item.region);
    return [...new Set(source.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi'));
}

function mergeUntouchedFilterSets(allKtvs, allDevices, allLabs, allRegions) {
    if (!state.realtimeKtvsTouched) state.realtimeSelectedKtvs = new Set(allKtvs);
    if (!state.learnerKtvsTouched) state.learnerSelectedKtvs = new Set(allKtvs);
    if (!state.learnerEmailsTouched) state.learnerSelectedEmails = new Set(allKtvs);
    if (!state.learnerRegionsTouched) state.learnerSelectedRegions = new Set(allRegions);
    if (!state.learnerDevicesTouched) state.learnerSelectedDevices = new Set(allDevices);
    if (!state.learnerLabsTouched) state.learnerSelectedLabs = new Set(allLabs);
    if (!state.realtimeDevicesTouched) state.realtimeSelectedDevices = new Set(allDevices);
    if (!state.realtimeLabsTouched) state.realtimeSelectedLabs = new Set(allLabs);
}

function filterSelectionDiffersFromUniverse(selectedSet, values) {
    if (!(selectedSet instanceof Set)) return false;
    const universe = [...new Set((values || []).filter(Boolean))];
    return selectedSet.size !== universe.length || universe.some(value => !selectedSet.has(value));
}

function mergeDefaultClassLearners() {
    const defaultClass = state.instructorClasses.find(item => item.id === 'class-default');
    if (!defaultClass) return;
    const learners = getInstructorLearners();
    if (!learners.length) return;
    const merged = [...new Set([...(defaultClass.members || []), ...learners])].sort((a, b) => a.localeCompare(b, 'vi'));
    if (merged.length !== defaultClass.members.length) {
        defaultClass.members = merged;
        saveInstructorClasses();
    }
}

function refreshFilterOptionLists() {
    const allKtvs = getLearnerFilterIdentities();
    const allDevices = getCanonicalDeviceList();
    const allLabs = getCanonicalLabList();
    const allRegions = getLearnerFilterRegions();
    const universes = state.popoverUniverses;
    if (universes) {
        universes.allKtvs.splice(0, universes.allKtvs.length, ...allKtvs);
        universes.allDevices.splice(0, universes.allDevices.length, ...allDevices);
        universes.allLabs.splice(0, universes.allLabs.length, ...allLabs);
        universes.allRegions.splice(0, universes.allRegions.length, ...allRegions);
    }
    populatePopoverOptions('realtimeKtvOptions', allKtvs, state.realtimeSelectedKtvs, () => {
        state.realtimeKtvsTouched = filterSelectionDiffersFromUniverse(state.realtimeSelectedKtvs, allKtvs);
    }, state.realtimeSearchKtv, getLearnerName);
    populatePopoverOptions('realtimeDeviceOptions', allDevices, state.realtimeSelectedDevices, () => {
        state.realtimeDevicesTouched = filterSelectionDiffersFromUniverse(state.realtimeSelectedDevices, allDevices);
    }, state.realtimeSearchDevice);
    populatePopoverOptions('realtimeLabOptions', allLabs, state.realtimeSelectedLabs, () => {
        state.realtimeLabsTouched = filterSelectionDiffersFromUniverse(state.realtimeSelectedLabs, allLabs);
    }, state.realtimeSearchLab);
    populatePopoverOptions('learnerKtvOptions', allKtvs, state.learnerSelectedKtvs, () => {
        state.learnerKtvsTouched = filterSelectionDiffersFromUniverse(state.learnerSelectedKtvs, allKtvs);
    }, state.learnerSearchKtv, getLearnerName);
    populatePopoverOptions('learnerEmailOptions', allKtvs, state.learnerSelectedEmails, () => {
        state.learnerEmailsTouched = filterSelectionDiffersFromUniverse(state.learnerSelectedEmails, allKtvs);
    });
    populatePopoverOptions('learnerRegionOptions', allRegions, state.learnerSelectedRegions, () => {
        state.learnerRegionsTouched = filterSelectionDiffersFromUniverse(state.learnerSelectedRegions, allRegions);
    });
    populatePopoverOptions('learnerDeviceOptions', allDevices, state.learnerSelectedDevices, () => {
        state.learnerDevicesTouched = filterSelectionDiffersFromUniverse(state.learnerSelectedDevices, allDevices);
    });
    populatePopoverOptions('learnerLabOptions', allLabs, state.learnerSelectedLabs, () => {
        state.learnerLabsTouched = filterSelectionDiffersFromUniverse(state.learnerSelectedLabs, allLabs);
    });
}

const DASHBOARD_REFRESH_DEADLINE_MS = 60_000;
let dashboardRefreshRunId = 0;

// Per-tab freshness: switching to a tab whose data is stale (>5 min old, or
// loaded under an older server data_version) shows existing data immediately
// and revalidates only that tab in the background.
const DASHBOARD_VIEW_STALE_MS = 5 * 60 * 1000;
const dashboardViewFreshness = new Map();

function markViewLoaded(viewName = activeDashboardView, version = lastDashboardVersion) {
    dashboardViewFreshness.set(viewName, {
        loadedAt: Date.now(),
        version: String(version || lastDashboardVersion || '')
    });
}

function isDashboardViewStale(viewName = activeDashboardView) {
    const entry = dashboardViewFreshness.get(viewName);
    if (!entry || !entry.loadedAt) return false;
    if (Date.now() - entry.loadedAt > DASHBOARD_VIEW_STALE_MS) return true;
    if (viewName !== 'roster' && viewName !== 'classes') {
        return Boolean(lastDashboardVersion && entry.version && entry.version !== lastDashboardVersion);
    }
    return false;
}

function isDashboardViewBusy(viewName = activeDashboardView) {
    if (viewName === 'classes') return Boolean(trainingClassesRequest);
    if (viewName === 'roster') return !state.rosterLoaded;
    if (dashboardRefreshInFlight || dashboardLoadRequest) return true;
    if (viewName === 'overview' || viewName === 'analytics') {
        return state.dashboardReportStatus === 'loading' && dashboardReportLoadingView === viewName;
    }
    if (viewName === 'class_matrix' || viewName === 'instructors') {
        return Boolean(trainingAssignmentsRequest)
            || Boolean(technicianCatalogRequest)
            || Boolean(dashboardSessionsRequest)
            || Boolean(state.assignmentsLoading)
            || Boolean(state.technicianCatalogLoading);
    }
    if (viewName === 'technicians') {
        return Boolean(technicianSummaryRequest) || Boolean(state.technicianSummaryLoading);
    }
    return false;
}

function revalidateStaleDashboardView(viewName = activeDashboardView) {
    if (!state.isAdmin) return;
    const isManagementView = viewName === 'roster' || viewName === 'classes';
    if (!isManagementView && !state.dashboardDataLoaded) return;
    if (!isDashboardViewStale(viewName) || isDashboardViewBusy(viewName)) return;
    const entry = dashboardViewFreshness.get(viewName);
    // Stamp immediately so rapid tab toggling does not re-queue duplicate requests;
    // reset on failure so the next visit can retry.
    if (entry) entry.loadedAt = Date.now();
    const run = viewName === 'classes'
        ? loadTrainingClasses()
        : (viewName === 'roster'
            ? loadRosterList()
            : refreshDashboardData({ force: false, announce: false, tabRevalidate: true }));
    void Promise.resolve(run)
        .then(succeeded => {
            if (succeeded === false && entry) entry.loadedAt = 0;
        })
        .catch(error => {
            if (entry) entry.loadedAt = 0;
            console.warn('Không tự làm mới được tab.', error);
        });
}

// Watchdog wrapper: a refresh that exceeds the deadline releases the button
// and in-flight lock so the dashboard never stays stuck on "Đang làm mới".
async function refreshDashboardData(options = {}) {
    if (activeDashboardView === 'roster' && !options.force) return false;
    if (dashboardRefreshInFlight || (document.hidden && !options.force)) return false;
    const runId = ++dashboardRefreshRunId;
    let timerId = 0;
    const deadline = new Promise(resolve => {
        timerId = window.setTimeout(() => resolve('timeout'), DASHBOARD_REFRESH_DEADLINE_MS);
    });
    try {
        const result = await Promise.race([refreshDashboardDataCore(options, runId), deadline]);
        if (result !== 'timeout') return result;
        dashboardRefreshRunId += 1; // invalidate the abandoned run's cleanup
        dashboardRefreshInFlight = false;
        refreshButtonBusyCount = 0;
        setRefreshButtonBusy(false);
        console.warn('Làm mới dashboard quá thời gian; giải phóng nút và giữ dữ liệu gần nhất.');
        setDashboardSyncState('stale', state.lastSuccessfulRefreshAt
            ? formatDashboardSyncDetail(state.lastSuccessfulRefreshAt)
            : 'Máy chủ phản hồi chậm');
        if (options.announce) showToast('Làm mới quá lâu. Dashboard vẫn giữ bản gần nhất, vui lòng thử lại.', 'error');
        return false;
    } finally {
        window.clearTimeout(timerId);
    }
}

async function refreshDashboardDataCore({ force = false, announce = false, tabRevalidate = false } = {}, runId = 0) {
    if (activeDashboardView === 'roster' && !force) return false;
    if (dashboardRefreshInFlight || (document.hidden && !force)) return false;
    dashboardRefreshInFlight = true;
    setRefreshButtonBusy(true);
    setDashboardSyncState('syncing', 'Đang kiểm tra dữ liệu mới nhất');
    try {
        // Manual refresh and stale tab revalidation ask for the version plus the
        // active tab's data in one batch, applying caches only after checking
        // whether the server version changed.
        const useViewBundle = (announce || tabRevalidate) && !force;
        let bundle = null;
        if (useViewBundle) {
            try {
                bundle = await fetchViewRefreshBundle(activeDashboardView);
            } catch (error) {
                console.warn('Làm mới gộp không khả dụng; dùng từng yêu cầu riêng.', error);
            }
        }
        let version = bundle ? bundle.version : '';
        if (!bundle) {
            try {
                version = await fetchDashboardVersion();
            } catch (error) {
                console.warn('Không đọc được phiên bản dashboard; tiếp tục đồng bộ dữ liệu chính.', error);
            }
        }
        const versionChanged = version !== '' && version !== lastDashboardVersion;
        // A manual refresh or tab revalidation refreshes only the tab being viewed.
        // Shared data (catalog, regions, sessions) reloads only when the server
        // reports a newer data version; an unreachable version endpoint must not
        // trigger the expensive full sync.
        const versionUnchanged = version !== '' && version === lastDashboardVersion;
        const viewOnlyRefresh = !force && (versionUnchanged || (useViewBundle && version === ''));
        if (force || versionChanged) {
            dashboardReportCache.clear();
            // Views that reload assignments right after this keep the previous
            // data on screen; clearing the flag would blank the class matrix
            // (and leave it empty permanently if the reload fails).
            if (!['instructors', 'class_matrix', 'analytics'].includes(activeDashboardView)) {
                state.assignmentsLoaded = false;
            }
        } else if (useViewBundle && !bundle) {
            invalidateActiveViewReportCache(activeDashboardView);
        }
        if (force || versionChanged) {
            clearDashboardCatalogCache();
            technicianFilterCatalog = [];
            state.technicianFilterCatalogLoaded = false;
            state.technicianCatalogLoaded = false;
            state.classCatalogLoaded = false;
        }
        if (bundle) applyViewRefreshBundle(bundle);
        if (viewOnlyRefresh) {
            const activeViewRefresh = await refreshActiveDashboardView();
            if (activeViewRefresh.succeeded) markViewLoaded(activeDashboardView, version || lastDashboardVersion);
            state.lastSuccessfulRefreshAt = new Date();
            setDashboardSyncState(activeViewRefresh.succeeded ? 'ready' : 'stale');
            if (announce) {
                showToast(
                    activeViewRefresh.succeeded
                        ? (activeViewRefresh.attempted
                            ? 'Đã làm mới dữ liệu của mục đang xem.'
                            : 'Dữ liệu dashboard đã là phiên bản mới nhất.')
                        : 'Một phần dữ liệu chưa thể làm mới. Dashboard vẫn giữ bản gần nhất.',
                    activeViewRefresh.succeeded ? 'success' : 'error'
                );
            }
            return activeViewRefresh.succeeded;
        }
        const data = await fetchDashboardData(version);
        const previousReportStatus = state.dashboardReportStatus;
        state.dashboardReportStatus = data.reportStatus || (data.report ? 'ready' : 'unavailable');
        const signature = buildDashboardSignature(data.raw);
        if (!force && signature === lastDashboardSignature) {
            const effectiveVersion = data.version || version;
            if (effectiveVersion) lastDashboardVersion = effectiveVersion;
            // Version endpoint was unavailable or unchanged-signature: a manual
            // refresh or tab revalidation must still reload the active view.
            const activeViewRefresh = (announce || tabRevalidate)
                ? await refreshActiveDashboardView()
                : { attempted: false, succeeded: true };
            if (activeViewRefresh.succeeded) markViewLoaded(activeDashboardView, lastDashboardVersion);
            state.lastSuccessfulRefreshAt = new Date();
            setDashboardSyncState(activeViewRefresh.succeeded ? 'ready' : 'stale');
            if (previousReportStatus !== state.dashboardReportStatus) renderAll();
            if (announce) {
                showToast(
                    activeViewRefresh.succeeded
                        ? (activeViewRefresh.attempted ? 'Đã làm mới dữ liệu của mục đang xem.' : 'Dữ liệu dashboard đã là phiên bản mới nhất.')
                        : 'Một phần dữ liệu chưa thể làm mới. Dashboard vẫn giữ bản gần nhất.',
                    activeViewRefresh.succeeded ? 'success' : 'error'
                );
            }
            return activeViewRefresh.succeeded;
        }
        lastDashboardSignature = signature;
        lastDashboardVersion = data.version || version;
        applyDashboardData(data);
        let techniciansRefreshed = true;
        if (activeDashboardView === 'technicians') {
            const summaryOk = await reloadTechnicianSummaries();
            const historyOk = state.selectedLearnerPersonId
                ? await loadSelectedTechnicianHistory()
                : true;
            techniciansRefreshed = summaryOk !== false && historyOk !== false;
        }
        let assignmentsRefreshed = true;
        if (['instructors', 'class_matrix', 'analytics'].includes(activeDashboardView)) {
            try {
                await ensureTrainingAssignmentsLoaded({ force: true });
            } catch (error) {
                assignmentsRefreshed = false;
                console.warn('Không làm mới được dữ liệu phân lớp; giữ bản gần nhất.', error);
            }
        }
        const allKtvs = getLearnerFilterIdentities();
        const allDevices = getCanonicalDeviceList();
        const allLabs = getCanonicalLabList();
        const allRegions = getLearnerFilterRegions();
        mergeUntouchedFilterSets(allKtvs, allDevices, allLabs, allRegions);
        refreshFilterOptionLists();
        mergeDefaultClassLearners();
        renderAll();
        const reportDetailsReady = activeDashboardView === 'overview'
            ? await reloadDashboardReportDetails(dashboardReportRequestSequence, 'overview')
            : true;
        const allReady = reportDetailsReady && assignmentsRefreshed && techniciansRefreshed;
        if (allReady) markViewLoaded(activeDashboardView, lastDashboardVersion);
        state.lastSuccessfulRefreshAt = new Date();
        if (!reportDetailsReady) state.dashboardReportStatus = 'stale';
        setDashboardSyncState(allReady ? 'ready' : 'stale');
        if (announce) {
            showToast(
                allReady
                    ? 'Dashboard đã được cập nhật với dữ liệu mới nhất.'
                    : 'Dữ liệu chính đã cập nhật, nhưng một phần dữ liệu chưa tải xong.',
                allReady ? 'success' : 'error'
            );
        }
        return allReady;
    } catch (error) {
        console.warn('Đồng bộ dashboard thất bại; giữ dữ liệu gần nhất.', error);
        setDashboardSyncState(navigator.onLine ? 'stale' : 'offline', state.lastSuccessfulRefreshAt
            ? formatDashboardSyncDetail(state.lastSuccessfulRefreshAt)
            : 'Không thể kết nối tới máy chủ');
        if (announce) showToast('Không thể làm mới dữ liệu. Dashboard vẫn giữ bản gần nhất.', 'error');
        return false;
    } finally {
        clearPrimedRefreshPayloads();
        if (runId === dashboardRefreshRunId) {
            dashboardRefreshInFlight = false;
            setRefreshButtonBusy(false);
        }
    }
}

async function loadDashboardFromApi() {
    if (dashboardLoadRequest) return dashboardLoadRequest;
    dashboardLoadRequest = (async () => {
        setDashboardLoading(!state.dashboardDataLoaded, 'Đang đồng bộ dữ liệu dashboard...');
        setDashboardSyncState('syncing', 'Đang tải dữ liệu vận hành');
        try {
            setDataSourceLabel('Đang đồng bộ dữ liệu vận hành');
            renderAll();

            const data = await fetchDashboardData();
            lastDashboardSignature = buildDashboardSignature(data.raw);
            lastDashboardVersion = data.version || '';
            applyDashboardData(data);

            state.selectedLearner = '';
            state.learnerTablePage = 1;
            state.learnerDetailPage = 1;
            state.lastSuccessfulRefreshAt = new Date();
            setDataSourceLabel('Dữ liệu vận hành đã đồng bộ');
            setDashboardSyncState('ready');
            if (activeDashboardView === 'overview') markViewLoaded('overview');
            mergeUntouchedFilterSets(
                [...new Set(sessions.map(item => item.learner))].sort(),
                getCanonicalDeviceList(),
                getCanonicalLabList(),
                [...new Set(sessions.map(item => item.region))].sort((a, b) => a.localeCompare(b, 'vi'))
            );
            initFilters();
            initPopovers();
            if (activeDashboardView === 'overview') {
                state.dashboardReportDetailsLoading = true;
            }
            renderAll();
            if (activeDashboardView === 'overview') {
                void reloadDashboardReportDetails(dashboardReportRequestSequence, 'overview');
            }
            return true;
        } catch (error) {
            console.warn('Không kết nối được dữ liệu dashboard.', error);
            if (!state.dashboardDataLoaded) {
                sessions = [];
                deviceCatalog = [];
                technicianCatalog = [];
                trainingAssignments = [];
                dashboardReport = null;
                state.dashboardReportStatus = 'unavailable';
                technicianCatalogAuthoritative = false;
                rebuildTechnicianIndex();
                rebuildLearnerNameMap();
            }
            setDataSourceLabel('Không thể đồng bộ dữ liệu');
            setDashboardSyncState(navigator.onLine ? 'stale' : 'offline', 'Không thể kết nối tới máy chủ');
            initFilters();
            initPopovers();
            renderAll();
            return false;
        } finally {
            setDashboardLoading(false);
            dashboardLoadRequest = null;
        }
    })();
    return dashboardLoadRequest;
}

async function fetchDashboardSessionUser() {
    const response = await fetchWithTimeout(`${API_BASE_URL}/auth/session`, {
        cache: 'no-store',
        credentials: 'same-origin'
    }, 15_000);
    if (!response.ok) {
        const error = new Error(`Dashboard session API returned HTTP ${response.status}`);
        error.status = response.status;
        throw error;
    }
    const user = (await response.json().catch(() => null))?.user || null;
    if (user) markDashboardSessionHeartbeatSuccess();
    return user;
}

function markDashboardSessionHeartbeatSuccess() {
    try {
        localStorage.setItem(SESSION_HEARTBEAT_LAST_SUCCESS_KEY, String(Date.now()));
    } catch (error) {
        console.debug('Không thể chia sẻ thời điểm heartbeat giữa các tab.', error);
    }
}

function dashboardSessionHeartbeatDue() {
    try {
        const lastSuccess = Number(localStorage.getItem(SESSION_HEARTBEAT_LAST_SUCCESS_KEY) || 0);
        return !Number.isFinite(lastSuccess)
            || Date.now() - lastSuccess >= DASHBOARD_SESSION_HEARTBEAT_INTERVAL_MS;
    } catch (error) {
        return true;
    }
}

function claimDashboardSessionHeartbeatLease() {
    if (!dashboardSessionHeartbeatDue()) return false;
    try {
        const now = Date.now();
        const current = JSON.parse(localStorage.getItem(SESSION_HEARTBEAT_LEASE_KEY) || 'null');
        if (current?.owner !== dashboardSessionHeartbeatOwner && Number(current?.expiresAt) > now) {
            return false;
        }
        localStorage.setItem(SESSION_HEARTBEAT_LEASE_KEY, JSON.stringify({
            owner: dashboardSessionHeartbeatOwner,
            expiresAt: now + SESSION_HEARTBEAT_LEASE_MS
        }));
        return JSON.parse(localStorage.getItem(SESSION_HEARTBEAT_LEASE_KEY) || 'null')?.owner
            === dashboardSessionHeartbeatOwner;
    } catch (error) {
        return true;
    }
}

function releaseDashboardSessionHeartbeatLease() {
    try {
        const current = JSON.parse(localStorage.getItem(SESSION_HEARTBEAT_LEASE_KEY) || 'null');
        if (current?.owner === dashboardSessionHeartbeatOwner) {
            localStorage.removeItem(SESSION_HEARTBEAT_LEASE_KEY);
        }
    } catch (error) {
        // A short lease expiry remains the fallback when storage is unavailable.
    }
}

function stopDashboardSessionHeartbeat() {
    if (dashboardSessionHeartbeatInterval) {
        clearInterval(dashboardSessionHeartbeatInterval);
        dashboardSessionHeartbeatInterval = null;
    }
    releaseDashboardSessionHeartbeatLease();
}

function redirectAfterDashboardSessionExpiry() {
    stopDashboardSessionHeartbeat();
    state.currentUser = null;
    window.location.replace(`${window.location.origin}/`);
}

async function refreshDashboardSessionHeartbeat() {
    if (document.visibilityState === 'hidden' || !state.currentUser) return false;
    if (dashboardSessionHeartbeatRequest) return dashboardSessionHeartbeatRequest;
    if (!claimDashboardSessionHeartbeatLease()) return false;

    dashboardSessionHeartbeatRequest = (async () => {
        try {
            const user = await fetchDashboardSessionUser();
            const role = String(user?.role || '').toUpperCase();
            const isAdmin = Boolean(user && (user.isAdmin ?? user.is_admin ?? user.permissions?.admin ?? ['ADMIN', 'DEV'].includes(role)));
            if (!isAdmin) {
                redirectAfterDashboardSessionExpiry();
                return false;
            }
            state.currentUser = user;
            return true;
        } catch (error) {
            if (error?.status === 401 || error?.status === 403) {
                redirectAfterDashboardSessionExpiry();
                return false;
            }
            console.warn('Chưa thể gia hạn phiên dashboard; sẽ thử lại.', error);
            return false;
        } finally {
            dashboardSessionHeartbeatRequest = null;
            releaseDashboardSessionHeartbeatLease();
        }
    })();
    return dashboardSessionHeartbeatRequest;
}

function startDashboardSessionHeartbeat() {
    if (!dashboardSessionHeartbeatInterval) {
        dashboardSessionHeartbeatInterval = setInterval(
            refreshDashboardSessionHeartbeat,
            DASHBOARD_SESSION_HEARTBEAT_INTERVAL_MS
        );
    }
    if (document.body.dataset.dashboardSessionHeartbeatBound === 'true') return;
    document.body.dataset.dashboardSessionHeartbeatBound = 'true';
    window.addEventListener('focus', refreshDashboardSessionHeartbeat);
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') refreshDashboardSessionHeartbeat();
    });
}

async function guardDashboardAdmin() {
    let user;
    try {
        user = await fetchDashboardSessionUser();
    } catch (error) {
        if (error?.status === 401 || error?.status === 403) {
            redirectAfterDashboardSessionExpiry();
            return false;
        }
        console.warn('Không thể xác minh phiên quản trị.', error);
        setDataSourceLabel('Không thể xác minh phiên quản trị. Vui lòng thử lại.');
        setDashboardSyncState(navigator.onLine ? 'stale' : 'offline', 'Máy chủ xác thực tạm thời không phản hồi');
        setDashboardLoading(false);
        return false;
    }
    const role = String(user?.role || '').toUpperCase();
    const perms = user?.permissions || {};
    const isAdmin = Boolean(user && (user.isAdmin ?? user.is_admin ?? perms.admin));
    if (!isAdmin) {
        redirectAfterDashboardSessionExpiry();
        return false;
    }
    state.currentUser = user;
    state.isAdmin = true;
    state.permissions = perms;
    state.scopeSummary = user.scope_summary || user.scopeSummary || null;
    state.isDeveloper = Boolean(perms.manageDatabase || role === 'SUPER_ADMIN' || role === 'DEV');
    window.__ftcCanManageDatabase = state.isDeveloper;
    state.canExportReports = Boolean(
        user.canExportReports
        ?? user.can_export_reports
        ?? perms.exportReports
        ?? perms.export_reports
    );
    window.dispatchEvent(new CustomEvent('ftc:rbac-ready', {
        detail: {
            manageDatabase: state.isDeveloper,
            role,
            permissions: state.permissions,
            scopeSummary: state.scopeSummary,
        },
    }));
    applyReportExportPermission();
    applyDeveloperNoticeVisibility();
    applyRolePermissionsUI();
    startDashboardSessionHeartbeat();
    return true;
}

function isBranchScopedRole() {
    const scope = String(state.scopeSummary?.data_scope || state.currentUser?.data_scope || '').trim().toUpperCase();
    return scope === 'BRANCH';
}

function applyBranchScopeViewCopy() {
    const branchScoped = isBranchScopedRole();
    const overviewUsageEyebrow = document.querySelector('#overview .region-usage-header .detail-report-eyebrow');
    if (overviewUsageEyebrow) {
        overviewUsageEyebrow.textContent = branchScoped ? 'Kết quả theo chi nhánh' : 'Kết quả theo khu vực';
    }
    const usageFormula = document.getElementById('regionUsageFormula');
    if (usageFormula) {
        usageFormula.textContent = branchScoped
            ? 'Số KTV có ít nhất 1 lượt thực hành đạt / tổng số KTV của chi nhánh đó có trong database.'
            : 'Số KTV có ít nhất 1 lượt thực hành đạt / tổng số KTV của khu vực đó có trong database.';
    }
    const usageYear = document.getElementById('regionUsageYear');
    if (usageYear) {
        usageYear.setAttribute('aria-label', branchScoped ? 'Chọn năm cho biểu đồ tỷ lệ theo chi nhánh' : 'Chọn năm cho biểu đồ tỷ lệ theo khu vực');
    }
    const usageWrap = document.querySelector('#overview .region-usage-chart-wrap');
    if (usageWrap) {
        usageWrap.setAttribute('aria-label', branchScoped
            ? 'Biểu đồ đường tỷ lệ KTV thực hành đạt theo chi nhánh, có thể cuộn ngang'
            : 'Biểu đồ đường tỷ lệ KTV thực hành đạt theo khu vực, có thể cuộn ngang');
    }
    const usageLegend = document.getElementById('regionUsageLegend');
    if (usageLegend) {
        usageLegend.setAttribute('aria-label', branchScoped ? 'Chú thích chi nhánh' : 'Chú thích khu vực');
    }
    const usageNote = document.getElementById('regionUsageNote');
    if (usageNote) {
        usageNote.textContent = branchScoped
            ? 'Chọn tên chi nhánh để mở xu hướng lượt thực hành theo tháng tương ứng.'
            : 'Chọn tên khu vực để mở xu hướng lượt thực hành theo tháng tương ứng.';
    }
    const raceTitle = document.getElementById('regionRaceTitle');
    if (raceTitle) {
        raceTitle.textContent = branchScoped ? 'Biểu đồ thi đua giữa các chi nhánh' : 'Biểu đồ thi đua giữa các khu vực';
    }
    const raceReset = document.getElementById('overviewRegionReset');
    if (raceReset) {
        raceReset.textContent = branchScoped ? 'Tất cả chi nhánh' : 'Tất cả khu vực';
    }
    const raceSort = document.getElementById('regionRaceSort');
    if (raceSort) {
        raceSort.setAttribute('aria-label', branchScoped ? 'Sắp xếp chi nhánh' : 'Sắp xếp khu vực');
        const optAsc = raceSort.querySelector('option[value="name_asc"]');
        const optDesc = raceSort.querySelector('option[value="name_desc"]');
        if (optAsc) optAsc.textContent = branchScoped ? 'Chi nhánh: A → Z' : 'Khu vực: A → Z';
        if (optDesc) optDesc.textContent = branchScoped ? 'Chi nhánh: Z → A' : 'Khu vực: Z → A';
    }
    const raceNote = document.getElementById('regionRaceNote');
    if (raceNote) {
        raceNote.textContent = branchScoped
            ? 'Bấm một chi nhánh để xem chi tiết theo tháng.'
            : 'Bấm một khu vực để xem chi tiết theo tháng.';
    }
    const analyticsTabText = document.querySelector('#analytics [data-matrix-tab-target="analytics"] span');
    if (analyticsTabText) {
        analyticsTabText.textContent = branchScoped ? 'Theo chi nhánh' : 'Theo khu vực';
    }
    const analyticsHeaderTitle = document.querySelector('#analytics .detail-report-header h2');
    if (analyticsHeaderTitle) {
        analyticsHeaderTitle.textContent = branchScoped ? 'Kết quả thực hành theo chi nhánh' : 'Kết quả thực hành theo khu vực';
    }
    const regionsStatLabel = document.getElementById('detailReportRegions')?.previousElementSibling;
    if (regionsStatLabel) {
        regionsStatLabel.textContent = branchScoped ? 'Chi nhánh' : 'Khu vực';
    }
    const detailReportSummary = document.querySelector('#analytics .detail-report-summary');
    if (detailReportSummary) {
        detailReportSummary.hidden = branchScoped;
    }
    const matrixHeader = document.querySelector('#analytics .detail-report-table-card:first-of-type .detail-report-table-header > div');
    if (matrixHeader) {
        const h3 = matrixHeader.querySelector('h3');
        const sub = matrixHeader.querySelector('span');
        if (h3) h3.textContent = branchScoped ? 'Tiến độ theo chi nhánh' : 'Tiến độ theo khu vực / chi nhánh';
        if (sub) {
            sub.textContent = branchScoped
                ? 'Mỗi ô hiển thị số KTV hoàn thành / tổng số KTV đang hoạt động của chi nhánh theo từng bài lab.'
                : 'Mỗi ô hiển thị số KTV hoàn thành / tổng số KTV đang hoạt động của khu vực theo từng bài lab.';
        }
    }
    const learnerRegionBtn = document.querySelector('#learnerRegionPopoverWrapper .popover-trigger-btn');
    if (learnerRegionBtn) {
        learnerRegionBtn.textContent = branchScoped ? 'Chi nhánh' : 'Khu vực / CN';
        learnerRegionBtn.setAttribute('aria-label', branchScoped ? 'Lọc theo chi nhánh' : 'Lọc theo khu vực');
    }
    const exportRegionOpt = document.querySelector('#reportExportOptions [data-report-option="region"]');
    if (exportRegionOpt) {
        const strong = exportRegionOpt.querySelector('strong');
        const small = exportRegionOpt.querySelector('small');
        if (strong) strong.textContent = branchScoped ? 'Kết quả theo chi nhánh' : 'Kết quả theo khu vực';
        if (small) {
            small.textContent = branchScoped
                ? 'Tiến độ theo chi nhánh, thiết bị và bài lab.'
                : 'Tiến độ theo khu vực, thiết bị và bài lab.';
        }
    }
    if (activeDashboardView === 'analytics') {
        const pageTitle = document.getElementById('pageTitle');
        const nextTitle = branchScoped ? 'Báo cáo theo chi nhánh' : 'Báo cáo theo khu vực';
        if (pageTitle) pageTitle.textContent = nextTitle;
        document.title = `${nextTitle} | FTC`;
    }
}

function applyRolePermissionsUI() {
    const perms = state.permissions || {};
    const user = state.currentUser || {};
    const roleLabelEl = document.getElementById('rbacRoleLabel');
    const scopeLabelEl = document.getElementById('rbacScopeLabel');
    const badgeEl = document.getElementById('rbacScopeBadge');
    if (badgeEl && roleLabelEl && scopeLabelEl) {
        const roleText = user.roleName || user.role_name || user.role || 'Admin';
        const fullScopeText = state.scopeSummary?.label || user.data_scope || 'Phạm vi quản trị';
        roleLabelEl.textContent = roleText;
        scopeLabelEl.textContent = fullScopeText.startsWith('Toàn quốc (') ? 'Toàn quốc' : fullScopeText;
        badgeEl.title = `${roleText} · ${fullScopeText}`;
        badgeEl.hidden = false;
    }

    const systemWidget = document.getElementById('systemUsageWidget');
    if (systemWidget) {
        systemWidget.hidden = !state.isDeveloper;
    }

    const canCreateRoster = Boolean(perms.createRoster);
    const rosterImportTab = document.getElementById('rosterImportTab');
    const rosterHistoryTab = document.getElementById('rosterHistoryTab');
    const rosterImportPanel = document.getElementById('rosterImportPanel');
    const rosterHistoryPanel = document.getElementById('rosterHistoryPanel');
    if (rosterImportTab) rosterImportTab.hidden = !canCreateRoster;
    if (rosterHistoryTab) rosterHistoryTab.hidden = !canCreateRoster;
    if (!canCreateRoster) {
        if (rosterImportPanel) rosterImportPanel.hidden = true;
        if (rosterHistoryPanel) rosterHistoryPanel.hidden = true;
        if (state.rosterTab && state.rosterTab !== 'list' && typeof activateRosterTab === 'function') {
            activateRosterTab('list');
        }
    }

    const canCreateClasses = Boolean(perms.createClasses);
    const classCreateTab = document.querySelector('[data-class-tab="create"]');
    if (classCreateTab && !state.classEditingId) {
        classCreateTab.hidden = !canCreateClasses;
    }

    const canViewDirectory = Boolean(perms.viewDirectory);
    const canEditDirectory = Boolean(perms.editDirectory);
    const dirNavLink = document.getElementById('sidebarDirectoryLink');
    if (dirNavLink) dirNavLink.hidden = !canViewDirectory;
    const dirGoImportBtn = document.getElementById('directoryGoImportBtn');
    const dirAddBtn = document.getElementById('directoryAddBtn');
    const dirActionsHeader = document.getElementById('directoryActionsHeader');
    if (dirGoImportBtn) dirGoImportBtn.hidden = !canEditDirectory;
    if (dirAddBtn) dirAddBtn.hidden = !canEditDirectory;
    if (dirActionsHeader) dirActionsHeader.hidden = !canEditDirectory;
    const rosterDirShortcut = document.getElementById('rosterDirImportShortcut');
    if (rosterDirShortcut) rosterDirShortcut.hidden = !canEditDirectory;
    state.directoryCanEdit = canEditDirectory;
    if (!canViewDirectory && activeDashboardView === 'directory') {
        switchDashboardView('overview', { updateHistory: true, focusHeading: false });
    } else if (activeDashboardView === 'directory' && typeof renderDirectoryTable === 'function') {
        renderDirectoryTable();
    }

    applyBranchScopeViewCopy();
}

function setDeveloperDiagnosticNotice(element, message = '') {
    if (!element) return;
    const visible = state.isDeveloper && Boolean(message);
    element.hidden = !visible;
    element.textContent = visible ? message : '';
}

function applyDeveloperNoticeVisibility() {
    document.querySelectorAll('[data-dev-only-notice]').forEach(element => {
        if (!state.isDeveloper) {
            element.hidden = true;
            element.replaceChildren();
        }
    });
}

function applyReportExportPermission() {
    const button = document.getElementById('exportBtn');
    if (!button) return;
    button.hidden = !state.canExportReports;
    button.disabled = !state.canExportReports;
    button.setAttribute('aria-hidden', state.canExportReports ? 'false' : 'true');
}

function ensureReportExportAllowed() {
    if (state.canExportReports) return true;
    showToast('Tài khoản hiện tại không có quyền xuất báo cáo Excel.', 'error');
    return false;
}

function notifyDashboardInitialReady() {
    if (window.__ftcDashboardInitialReady) return;
    window.__ftcDashboardInitialReady = true;
    window.dispatchEvent(new CustomEvent('ftc:dashboard-initial-ready'));
}

async function loadInitialDashboardData() {
    try {
        if (!(await guardDashboardAdmin())) return;
        if (activeDashboardView === 'roster') {
            setDataSourceLabel('Hồ sơ KTV từ cơ sở dữ liệu');
            await loadRosterList();
            setDashboardLoading(false);
            return;
        }
        if (activeDashboardView === 'classes') {
            setDataSourceLabel('Lớp học và bài giao từ cơ sở dữ liệu');
            await loadTrainingClasses();
            setDashboardLoading(false);
            return;
        }
        if (activeDashboardView === 'directory') {
            if (!state.permissions?.viewDirectory) {
                switchDashboardView('overview', { updateHistory: true, focusHeading: false });
            } else {
                setDataSourceLabel('Danh bạ Admin Chi nhánh / SOC');
                await loadDirectoryList();
                setDashboardLoading(false);
                return;
            }
        }
        await loadDashboardFromApi();

        if (activeDashboardView === 'technicians') {
            await ensureTechnicianSummariesLoaded().catch(error => {
                console.warn('Không tải được danh sách KTV tổng hợp.', error);
                showToast('Chưa thể tải danh sách KTV.', 'error');
            });
            const requestedLearner = new URLSearchParams(window.location.search).get('learner');
            if (requestedLearner) {
                const normalizedTarget = requestedLearner.trim().toLowerCase();
                const matchedSummary = technicianSummaries.find(item => (
                    item.learner.toLowerCase() === normalizedTarget
                    || item.personId.toLowerCase() === normalizedTarget
                ));
                if (matchedSummary) {
                    openTechnicianSummary(matchedSummary);
                } else if (sessions.some(item => item.learner === requestedLearner)) {
                    state.selectedLearner = requestedLearner;
                    state.learnerDetailPage = 1;
                    renderAll();
                }
            }
            return;
        }

        if (['instructors', 'class_matrix', 'analytics'].includes(activeDashboardView) && !state.assignmentsLoaded) {
            void ensureTrainingAssignmentsLoaded().catch(error => {
                console.warn('Không đồng bộ được tiến độ lớp.', error);
                showToast('Chưa thể đồng bộ dữ liệu tiến độ lớp.', 'error');
            });
        }
        if (dashboardViewNeedsTechnicianCatalog() && !state.technicianCatalogLoaded) {
            void ensureDashboardTechnicianCatalogLoaded().catch(error => {
                console.warn('Không tải được danh mục KTV.', error);
                showToast('Chưa thể tải danh mục KTV.', 'error');
            });
        }
    } finally {
        notifyDashboardInitialReady();
    }
}

function initFilters() {
    if (state.filtersBound) return;
    state.filtersBound = true;

}

let suppressFilterRender = false;
let deferredFilterCallback = null;
let headerFilterSequence = 0;

function getHeaderFilterDropdown(wrapper) {
    return wrapper?._floatingDropdown
        || wrapper?._headerFilterDropdown
        || wrapper?.querySelector('.popover-dropdown');
}

function snapshotHeaderFilterDraft(wrapper) {
    const dropdown = getHeaderFilterDropdown(wrapper);
    if (!dropdown) return;
    wrapper._headerFilterSnapshot = new Map(
        [...dropdown.querySelectorAll('.popover-option input[type="checkbox"]')]
            .map(checkbox => [checkbox, checkbox.checked])
    );
    wrapper._headerFilterDirty = false;
}

function restoreHeaderFilterDraft(wrapper) {
    if (!wrapper?._headerFilterSnapshot || !wrapper._headerFilterDirty) return;
    wrapper._headerFilterSnapshot.forEach((checked, checkbox) => {
        if (checkbox.isConnected) checkbox.checked = checked;
    });
    wrapper._headerFilterDirty = false;
}

function closeHeaderFilterPopover(wrapper, { restoreFocus = false, discardDraft = true } = {}) {
    if (!wrapper) return;
    const trigger = wrapper.querySelector('.popover-trigger-btn, .select-popover-btn, .compact-trigger');
    const dropdown = getHeaderFilterDropdown(wrapper);
    if (discardDraft) restoreHeaderFilterDraft(wrapper);
    wrapper.classList.remove('open');
    dropdown?.classList.remove('open');
    trigger?.setAttribute('aria-expanded', 'false');
    if (restoreFocus) trigger?.focus();
}

function openHeaderFilterPopover(wrapper) {
    if (!wrapper) return;
    document.querySelectorAll('.header-filter-popover.open').forEach(openWrapper => {
        if (openWrapper !== wrapper) closeHeaderFilterPopover(openWrapper);
    });
    snapshotHeaderFilterDraft(wrapper);
    wrapper.classList.add('open');
    positionHeaderFilterDropdown(wrapper, true);
    const dropdown = getHeaderFilterDropdown(wrapper);
    window.requestAnimationFrame(() => {
        const target = dropdown?.querySelector('.header-filter-search, input:not([disabled]), button:not([disabled])');
        target?.focus();
    });
}

function enhanceHeaderFilterPopovers(root = document) {
    root.querySelectorAll('thead .popover-filter-wrapper').forEach(wrapper => {
        if (wrapper.closest('#rosterListPanel')) return;
        if (wrapper.classList.contains('ktv-header-filter')) return;
        const trigger = wrapper.querySelector('.popover-trigger-btn');
        const dropdown = wrapper.querySelector('.popover-dropdown');
        if (!trigger || !dropdown || dropdown.dataset.headerFilterEnhanced === 'true') return;

        dropdown.dataset.headerFilterEnhanced = 'true';
        dropdown.classList.add('header-filter-menu');
        wrapper.classList.add('header-filter-popover');
        wrapper._headerFilterDropdown = dropdown;
        if (!dropdown.id) dropdown.id = `headerFilterMenu${++headerFilterSequence}`;
        dropdown.setAttribute('role', 'dialog');
        dropdown.setAttribute('aria-modal', 'false');
        dropdown.setAttribute('aria-label', `Bộ lọc ${trigger.textContent.trim() || 'bảng dữ liệu'}`);
        trigger.setAttribute('aria-haspopup', 'dialog');
        trigger.setAttribute('aria-expanded', 'false');
        trigger.setAttribute('aria-controls', dropdown.id);

        const commandRow = document.createElement('div');
        commandRow.className = 'header-filter-command-row';
        commandRow.innerHTML = `
            <button type="button" data-filter-command="all">Chọn tất cả</button>
            <button type="button" data-filter-command="none">Bỏ chọn</button>
        `;
        dropdown.prepend(commandRow);

        let searchInput = dropdown.querySelector('.popover-search');
        if (!searchInput) {
            searchInput = document.createElement('input');
            searchInput.type = 'text';
            searchInput.className = 'popover-search header-filter-search';
            searchInput.placeholder = 'Tìm giá trị...';
            commandRow.insertAdjacentElement('afterend', searchInput);
        }
        searchInput.setAttribute('aria-label', `Tìm trong ${dropdown.getAttribute('aria-label').toLocaleLowerCase('vi')}`);

        searchInput.addEventListener('input', event => {
            event.stopImmediatePropagation();
            const keyword = searchInput.value.trim().toLocaleLowerCase('vi');
            dropdown.querySelectorAll('.popover-option').forEach(option => {
                option.hidden = keyword && !option.textContent.toLocaleLowerCase('vi').includes(keyword);
            });
        }, { capture: true });

        dropdown.addEventListener('change', event => {
            if (dropdown._committingFilterDraft || !event.target.matches('.popover-option input[type="checkbox"]')) return;
            event.stopImmediatePropagation();
            wrapper._headerFilterDirty = true;
        }, { capture: true });

        const updateVisibleCheckboxes = (checked) => {
            const checkboxes = [...dropdown.querySelectorAll('.popover-option:not([hidden]) input[type="checkbox"]')];
            checkboxes.forEach(checkbox => {
                checkbox.checked = checked;
            });
            wrapper._headerFilterDirty = true;
        };

        commandRow.querySelector('[data-filter-command="all"]')?.addEventListener('click', () => updateVisibleCheckboxes(true));
        commandRow.querySelector('[data-filter-command="none"]')?.addEventListener('click', () => updateVisibleCheckboxes(false));

        let footer = dropdown.querySelector('.popover-footer');
        if (!footer) {
            footer = document.createElement('div');
            footer.className = 'popover-footer';
            dropdown.appendChild(footer);
        }
        footer.classList.add('header-filter-footer');
        footer.querySelectorAll('.popover-btn-clear').forEach(clearButton => {
            clearButton.addEventListener('click', event => {
                event.preventDefault();
                event.stopImmediatePropagation();
                searchInput.value = '';
                dropdown.querySelectorAll('.popover-option').forEach(option => { option.hidden = false; });
                dropdown.querySelectorAll('.popover-option input[type="checkbox"]').forEach(checkbox => {
                    checkbox.checked = true;
                });
                wrapper._headerFilterDirty = true;
            }, { capture: true });
        });
        const applyButton = document.createElement('button');
        applyButton.type = 'button';
        applyButton.className = 'header-filter-apply';
        applyButton.textContent = 'Áp dụng';
        applyButton.addEventListener('click', () => {
            const snapshot = wrapper._headerFilterSnapshot || new Map();
            const changedCheckboxes = [...dropdown.querySelectorAll('.popover-option input[type="checkbox"]')]
                .filter(checkbox => snapshot.get(checkbox) !== checkbox.checked);
            suppressFilterRender = true;
            deferredFilterCallback = null;
            dropdown._committingFilterDraft = true;
            try {
                changedCheckboxes.forEach(checkbox => {
                    checkbox.dispatchEvent(new Event('change', { bubbles: true }));
                });
            } finally {
                dropdown._committingFilterDraft = false;
                suppressFilterRender = false;
            }
            const callback = deferredFilterCallback;
            deferredFilterCallback = null;
            snapshotHeaderFilterDraft(wrapper);
            closeHeaderFilterPopover(wrapper, { restoreFocus: true, discardDraft: false });
            state.realtimePage = 1;
            state.learnerTablePage = 1;
            state.learnerDetailPage = 1;
            const callbackHandledRender = callback ? callback() === true : false;
            if (!callbackHandledRender) renderAll();
        });
        footer.appendChild(applyButton);
        dropdown.addEventListener('keydown', event => {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                closeHeaderFilterPopover(wrapper, { restoreFocus: true });
                return;
            }
            trapDialogFocus(event, dropdown);
        });
    });
}

function positionHeaderFilterDropdown(wrapper, shouldOpen) {
    const trigger = wrapper.querySelector('.popover-trigger-btn, .select-popover-btn, .compact-trigger');
    const dropdown = wrapper._floatingDropdown
        || wrapper._headerFilterDropdown
        || wrapper.querySelector('.popover-dropdown');
    if (!trigger || !dropdown) return;
    wrapper._floatingDropdown = dropdown;

    if (!shouldOpen) {
        dropdown.classList.remove('open');
        trigger.setAttribute('aria-expanded', 'false');
        return;
    }

    const rect = trigger.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > window.innerHeight) {
        wrapper.classList.remove('open');
        dropdown.classList.remove('open');
        trigger.setAttribute('aria-expanded', 'false');
        return;
    }

    dropdown.classList.add('header-filter-floating', 'open');
    dropdown.style.visibility = 'hidden';
    if (dropdown.parentElement !== document.body) document.body.appendChild(dropdown);

    const dropdownRect = dropdown.getBoundingClientRect();
    const panelWidth = dropdownRect.width || 318;
    const panelHeight = dropdownRect.height || 320;
    const left = Math.max(12, Math.min(window.innerWidth - panelWidth - 12, rect.left));
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const openAbove = spaceBelow < panelHeight && rect.top > panelHeight + 12;
    const top = openAbove ? rect.top - panelHeight - 7 : rect.bottom + 7;

    dropdown.style.left = `${left}px`;
    dropdown.style.top = `${Math.max(12, Math.min(window.innerHeight - panelHeight - 12, top))}px`;
    dropdown.style.visibility = 'visible';
    trigger.setAttribute('aria-expanded', 'true');
}

let floatingFilterFrame = 0;
function refreshOpenFilterDropdowns() {
    if (floatingFilterFrame) return;
    floatingFilterFrame = requestAnimationFrame(() => {
        floatingFilterFrame = 0;
        document.querySelectorAll('.popover-filter-wrapper.open').forEach(wrapper => {
            positionHeaderFilterDropdown(wrapper, true);
        });
    });
}

window.addEventListener('resize', refreshOpenFilterDropdowns, { passive: true });
window.addEventListener('scroll', (event) => {
    const target = event.target;
    if (target instanceof Element && target.closest('.popover-dropdown.open')) return;
    refreshOpenFilterDropdowns();
}, { capture: true, passive: true });

function initPopovers() {
    if (state.popoversInitialized) {
        refreshFilterOptionLists();
        return;
    }
    state.popoversInitialized = true;
    const allKtvs = getLearnerFilterIdentities();
    const allDevices = getCanonicalDeviceList();
    const allLabs = getCanonicalLabList();
    const allRegions = getLearnerFilterRegions();
    state.popoverUniverses = { allKtvs, allDevices, allLabs, allRegions };
    let learnerSearchTimer = null;
    let detailDeviceSearchTimer = null;
    let detailLabSearchTimer = null;

    // Fill sets with all items by default on initial load
    if (state.realtimeSelectedKtvs.size === 0 && !state.realtimeKtvsTouched) {
        state.realtimeSelectedKtvs = new Set(allKtvs);
    }
    if (state.realtimeSelectedLabs.size === 0 && !state.realtimeLabsTouched) {
        state.realtimeSelectedLabs = new Set(allLabs);
    }
    if (state.learnerSelectedKtvs.size === 0 && !state.learnerKtvsTouched) {
        state.learnerSelectedKtvs = new Set(allKtvs);
    }
    if (state.learnerSelectedEmails.size === 0 && !state.learnerEmailsTouched) {
        state.learnerSelectedEmails = new Set(allKtvs);
    }
    if (state.learnerSelectedRegions.size === 0 && !state.learnerRegionsTouched) {
        state.learnerSelectedRegions = new Set(allRegions);
    }
    if (state.learnerSelectedDevices.size === 0 && !state.learnerDevicesTouched) {
        state.learnerSelectedDevices = new Set(allDevices);
    }
    if (state.learnerSelectedLabs.size === 0 && !state.learnerLabsTouched) {
        state.learnerSelectedLabs = new Set(allLabs);
    }
    if (state.realtimeSelectedDevices.size === 0 && !state.realtimeDevicesTouched) {
        state.realtimeSelectedDevices = new Set(allDevices);
    }
    // 1. Realtime KTV Popover
    populatePopoverOptions('realtimeKtvOptions', allKtvs, state.realtimeSelectedKtvs, () => {
        state.realtimeKtvsTouched = filterSelectionDiffersFromUniverse(state.realtimeSelectedKtvs, allKtvs);
    }, state.realtimeSearchKtv, getLearnerName);
    document.getElementById('realtimeKtvSearch')?.addEventListener('input', (e) => {
        state.realtimeSearchKtv = e.target.value;
        populatePopoverOptions('realtimeKtvOptions', allKtvs, state.realtimeSelectedKtvs, () => {
            state.realtimeKtvsTouched = filterSelectionDiffersFromUniverse(state.realtimeSelectedKtvs, allKtvs);
        }, state.realtimeSearchKtv, getLearnerName);
    });
    document.getElementById('realtimeKtvClear')?.addEventListener('click', (e) => {
        e.stopPropagation();
        state.realtimeSelectedKtvs = new Set(allKtvs);
        state.realtimeKtvsTouched = false;
        state.realtimeSearchKtv = '';
        const searchInput = document.getElementById('realtimeKtvSearch');
        if (searchInput) searchInput.value = '';
        populatePopoverOptions('realtimeKtvOptions', allKtvs, state.realtimeSelectedKtvs, () => {
            state.realtimeKtvsTouched = filterSelectionDiffersFromUniverse(state.realtimeSelectedKtvs, allKtvs);
        }, undefined, getLearnerName);
        renderAll();
    });

    // 2. Realtime Mode Popover
    document.querySelectorAll('#realtimeModeOptions input[type="checkbox"]').forEach(chk => {
        chk.addEventListener('change', () => {
            if (chk.checked) {
                state.realtimeSelectedModes.add(chk.value);
            } else {
                state.realtimeSelectedModes.delete(chk.value);
            }
            state.realtimePage = 1;
            if (!suppressFilterRender) renderAll();
        });
    });
    document.getElementById('realtimeModeClear')?.addEventListener('click', (e) => {
        e.stopPropagation();
        state.realtimeSelectedModes = new Set(['Thực hành', 'Hướng dẫn']);
        document.querySelectorAll('#realtimeModeOptions input[type="checkbox"]').forEach(chk => chk.checked = true);
        renderAll();
    });

    // 3. Realtime Device Popover
    populatePopoverOptions('realtimeDeviceOptions', allDevices, state.realtimeSelectedDevices, () => {
        state.realtimeDevicesTouched = filterSelectionDiffersFromUniverse(state.realtimeSelectedDevices, allDevices);
    }, state.realtimeSearchDevice);
    document.getElementById('realtimeDeviceSearch')?.addEventListener('input', (e) => {
        state.realtimeSearchDevice = e.target.value;
        populatePopoverOptions('realtimeDeviceOptions', allDevices, state.realtimeSelectedDevices, () => {
            state.realtimeDevicesTouched = filterSelectionDiffersFromUniverse(state.realtimeSelectedDevices, allDevices);
        }, state.realtimeSearchDevice);
    });
    document.getElementById('realtimeDeviceClear')?.addEventListener('click', (e) => {
        e.stopPropagation();
        state.realtimeSelectedDevices = new Set(allDevices);
        state.realtimeDevicesTouched = false;
        state.realtimeSearchDevice = '';
        const searchInput = document.getElementById('realtimeDeviceSearch');
        if (searchInput) searchInput.value = '';
        populatePopoverOptions('realtimeDeviceOptions', allDevices, state.realtimeSelectedDevices, () => {
            state.realtimeDevicesTouched = filterSelectionDiffersFromUniverse(state.realtimeSelectedDevices, allDevices);
        });
        renderAll();
    });

    // 4. Realtime Lab Popover
    populatePopoverOptions('realtimeLabOptions', allLabs, state.realtimeSelectedLabs, () => {
        state.realtimeLabsTouched = filterSelectionDiffersFromUniverse(state.realtimeSelectedLabs, allLabs);
    }, state.realtimeSearchLab);
    document.getElementById('realtimeLabClear')?.addEventListener('click', (e) => {
        e.stopPropagation();
        state.realtimeSelectedLabs = new Set(allLabs);
        state.realtimeLabsTouched = false;
        state.realtimeSearchLab = '';
        const searchInput = document.querySelector('#realtimeLabDropdown .header-filter-search');
        if (searchInput) searchInput.value = '';
        populatePopoverOptions('realtimeLabOptions', allLabs, state.realtimeSelectedLabs, () => {
            state.realtimeLabsTouched = filterSelectionDiffersFromUniverse(state.realtimeSelectedLabs, allLabs);
        });
        renderAll();
    });

    // 5. Realtime Status Popover
    document.querySelectorAll('#realtimeStatusOptions input[type="checkbox"]').forEach(chk => {
        chk.addEventListener('change', () => {
            if (chk.checked) {
                state.realtimeSelectedStatuses.add(chk.value);
            } else {
                state.realtimeSelectedStatuses.delete(chk.value);
            }
            state.realtimePage = 1;
            if (!suppressFilterRender) renderAll();
        });
    });
    document.getElementById('realtimeStatusClear')?.addEventListener('click', (e) => {
        e.stopPropagation();
        state.realtimeSelectedStatuses = new Set(['Đạt', 'Chưa đạt', 'Chưa có kết quả', 'Không đánh giá']);
        document.querySelectorAll('#realtimeStatusOptions input[type="checkbox"]').forEach(chk => chk.checked = true);
        renderAll();
    });

    // 5. Learner table header filters
    populatePopoverOptions('learnerKtvOptions', allKtvs, state.learnerSelectedKtvs, () => {
        state.learnerKtvsTouched = filterSelectionDiffersFromUniverse(state.learnerSelectedKtvs, allKtvs);
        updatePopoverTriggerLabels();
    }, state.learnerSearchKtv, getLearnerName);
    populatePopoverOptions('learnerEmailOptions', allKtvs, state.learnerSelectedEmails, () => {
        state.learnerEmailsTouched = filterSelectionDiffersFromUniverse(state.learnerSelectedEmails, allKtvs);
        updatePopoverTriggerLabels();
    });
    populatePopoverOptions('learnerRegionOptions', allRegions, state.learnerSelectedRegions, () => {
        state.learnerRegionsTouched = filterSelectionDiffersFromUniverse(state.learnerSelectedRegions, allRegions);
        updatePopoverTriggerLabels();
    });
    populatePopoverOptions('learnerDeviceOptions', allDevices, state.learnerSelectedDevices, () => {
        state.learnerDevicesTouched = filterSelectionDiffersFromUniverse(state.learnerSelectedDevices, allDevices);
        updatePopoverTriggerLabels();
    });
    populatePopoverOptions('learnerLabOptions', allLabs, state.learnerSelectedLabs, () => {
        state.learnerLabsTouched = filterSelectionDiffersFromUniverse(state.learnerSelectedLabs, allLabs);
        updatePopoverTriggerLabels();
    });
    ['learnerKtvPopoverWrapper', 'learnerEmailPopoverWrapper'].forEach(wrapperId => {
        document.querySelector(`#${wrapperId} .popover-trigger-btn`)?.addEventListener('click', async event => {
            if (activeDashboardView !== 'technicians'
                || state.technicianFilterCatalogLoaded) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            const trigger = event.currentTarget;
            trigger.disabled = true;
            trigger.setAttribute('aria-busy', 'true');
            try {
                await ensureDashboardTechnicianFilterCatalogLoaded();
                trigger.disabled = false;
                trigger.removeAttribute('aria-busy');
                trigger.click();
            } catch (error) {
                console.warn('Không tải được danh mục KTV cho bộ lọc.', error);
                showToast('Chưa thể tải đầy đủ danh sách KTV để lọc.', 'error');
            } finally {
                trigger.disabled = false;
                trigger.removeAttribute('aria-busy');
            }
        }, { capture: true });
    });
    document.getElementById('learnerKtvSearch')?.addEventListener('input', (e) => {
        state.learnerSearchKtv = e.target.value;
        state.learnerTablePage = 1;
        window.clearTimeout(learnerSearchTimer);
        learnerSearchTimer = window.setTimeout(() => {
            if (activeDashboardView === 'technicians') void reloadTechnicianSummaries({ resetPage: true });
            else renderAll();
        }, 250);
    });
    const repopulateLearnerFilters = () => {
        populatePopoverOptions('learnerKtvOptions', allKtvs, state.learnerSelectedKtvs, () => {
            state.learnerKtvsTouched = filterSelectionDiffersFromUniverse(state.learnerSelectedKtvs, allKtvs);
        }, undefined, getLearnerName);
        populatePopoverOptions('learnerEmailOptions', allKtvs, state.learnerSelectedEmails, () => {
            state.learnerEmailsTouched = filterSelectionDiffersFromUniverse(state.learnerSelectedEmails, allKtvs);
        });
        populatePopoverOptions('learnerRegionOptions', allRegions, state.learnerSelectedRegions, () => {
            state.learnerRegionsTouched = filterSelectionDiffersFromUniverse(state.learnerSelectedRegions, allRegions);
        });
        populatePopoverOptions('learnerDeviceOptions', allDevices, state.learnerSelectedDevices, () => {
            state.learnerDevicesTouched = filterSelectionDiffersFromUniverse(state.learnerSelectedDevices, allDevices);
        });
        populatePopoverOptions('learnerLabOptions', allLabs, state.learnerSelectedLabs, () => {
            state.learnerLabsTouched = filterSelectionDiffersFromUniverse(state.learnerSelectedLabs, allLabs);
        });
    };
    const clearHeaderSearch = (wrapperId) => {
        const searchInput = document.querySelector(`#${wrapperId} .header-filter-search`)
            || document.getElementById(wrapperId)?._floatingDropdown?.querySelector('.header-filter-search');
        if (searchInput) searchInput.value = '';
    };
    const refreshLearnerTable = () => {
        if (activeDashboardView === 'technicians') void reloadTechnicianSummaries({ resetPage: true });
        else renderAll();
    };
    const resetLearnerFilters = () => {
        state.learnerSelectedKtvs = new Set(allKtvs);
        state.learnerSelectedEmails = new Set(allKtvs);
        state.learnerSelectedRegions = new Set(allRegions);
        state.learnerSelectedDevices = new Set(allDevices);
        state.learnerSelectedLabs = new Set(allLabs);
        state.learnerKtvsTouched = false;
        state.learnerEmailsTouched = false;
        state.learnerRegionsTouched = false;
        state.learnerDevicesTouched = false;
        state.learnerLabsTouched = false;
        state.learnerSearchKtv = '';
        state.learnerTablePage = 1;
        const searchInput = document.getElementById('learnerKtvSearch');
        if (searchInput) searchInput.value = '';
        clearHeaderSearch('learnerKtvPopoverWrapper');
        clearHeaderSearch('learnerEmailPopoverWrapper');
        clearHeaderSearch('learnerRegionPopoverWrapper');
        clearHeaderSearch('learnerDevicePopoverWrapper');
        clearHeaderSearch('learnerLabPopoverWrapper');
        repopulateLearnerFilters();
        refreshLearnerTable();
    };
    document.getElementById('learnerKtvClear')?.addEventListener('click', (e) => {
        e.stopPropagation();
        state.learnerSelectedKtvs = new Set(allKtvs);
        state.learnerKtvsTouched = false;
        clearHeaderSearch('learnerKtvPopoverWrapper');
        repopulateLearnerFilters();
        refreshLearnerTable();
    });
    document.getElementById('learnerEmailClear')?.addEventListener('click', (e) => {
        e.stopPropagation();
        state.learnerSelectedEmails = new Set(allKtvs);
        state.learnerEmailsTouched = false;
        clearHeaderSearch('learnerEmailPopoverWrapper');
        repopulateLearnerFilters();
        refreshLearnerTable();
    });
    document.getElementById('learnerRegionClear')?.addEventListener('click', (e) => {
        e.stopPropagation();
        state.learnerSelectedRegions = new Set(allRegions);
        state.learnerRegionsTouched = false;
        clearHeaderSearch('learnerRegionPopoverWrapper');
        repopulateLearnerFilters();
        refreshLearnerTable();
    });
    document.getElementById('learnerDeviceClear')?.addEventListener('click', (e) => {
        e.stopPropagation();
        state.learnerSelectedDevices = new Set(allDevices);
        state.learnerDevicesTouched = false;
        clearHeaderSearch('learnerDevicePopoverWrapper');
        repopulateLearnerFilters();
        refreshLearnerTable();
    });
    document.getElementById('learnerLabClear')?.addEventListener('click', (e) => {
        e.stopPropagation();
        state.learnerSelectedLabs = new Set(allLabs);
        state.learnerLabsTouched = false;
        clearHeaderSearch('learnerLabPopoverWrapper');
        repopulateLearnerFilters();
        refreshLearnerTable();
    });
    document.getElementById('learnerFilterReset')?.addEventListener('click', resetLearnerFilters);

    // 6. Learner Detail Mode Popover
    document.querySelectorAll('#detailModeOptions input[type="checkbox"]').forEach(chk => {
        chk.addEventListener('change', () => {
            if (chk.checked) {
                state.detailSelectedModes.add(chk.value);
            } else {
                state.detailSelectedModes.delete(chk.value);
            }
            state.learnerDetailPage = 1;
            if (!suppressFilterRender) renderAll();
        });
    });
    document.getElementById('detailModeClear')?.addEventListener('click', (e) => {
        e.stopPropagation();
        state.detailSelectedModes = new Set(['Thực hành', 'Hướng dẫn']);
        document.querySelectorAll('#detailModeOptions input[type="checkbox"]').forEach(chk => chk.checked = true);
        renderAll();
    });

    // 7. Learner Detail Device Search
    document.getElementById('detailDeviceSearch')?.addEventListener('input', (e) => {
        state.detailSearchDevice = e.target.value;
        window.clearTimeout(detailDeviceSearchTimer);
        detailDeviceSearchTimer = window.setTimeout(renderAll, 180);
    });
    document.getElementById('detailDeviceClear')?.addEventListener('click', (e) => {
        e.stopPropagation();
        state.detailDevicesTouched = false;
        state.detailSelectedDevices.clear();
        state.detailSearchDevice = '';
        const searchInput = document.getElementById('detailDeviceSearch');
        if (searchInput) searchInput.value = '';
        renderAll();
    });

    // 8. Learner Detail Lab Search
    document.getElementById('detailLabSearch')?.addEventListener('input', (e) => {
        state.detailSearchLab = e.target.value;
        window.clearTimeout(detailLabSearchTimer);
        detailLabSearchTimer = window.setTimeout(renderAll, 180);
    });
    document.getElementById('detailLabClear')?.addEventListener('click', (e) => {
        e.stopPropagation();
        state.detailLabsTouched = false;
        state.detailSelectedLabs.clear();
        state.detailSearchLab = '';
        const searchInput = document.getElementById('detailLabSearch');
        if (searchInput) searchInput.value = '';
        renderAll();
    });

    // 9. Learner Detail Status Popover
    document.querySelectorAll('#detailStatusOptions input[type="checkbox"]').forEach(chk => {
        chk.addEventListener('change', () => {
            if (chk.checked) {
                state.detailSelectedStatuses.add(chk.value);
            } else {
                state.detailSelectedStatuses.delete(chk.value);
            }
            state.learnerDetailPage = 1;
            if (!suppressFilterRender) renderAll();
        });
    });
    document.getElementById('detailStatusClear')?.addEventListener('click', (e) => {
        e.stopPropagation();
        state.detailSelectedStatuses = new Set(['Đạt', 'Chưa đạt', 'Chưa có kết quả', 'Không đánh giá']);
        document.querySelectorAll('#detailStatusOptions input[type="checkbox"]').forEach(chk => chk.checked = true);
        renderAll();
    });

    // Bind triggers toggle
    document.querySelectorAll('.popover-filter-wrapper').forEach(wrapper => {
        const btn = wrapper.querySelector('.popover-trigger-btn, .select-popover-btn, .compact-trigger');
        btn?.addEventListener('click', (e) => {
            e.stopPropagation();
            const isOpen = wrapper.classList.contains('open');
            document.querySelectorAll('.popover-filter-wrapper').forEach(w => {
                if (w.classList.contains('header-filter-popover')) closeHeaderFilterPopover(w);
                else {
                    w.classList.remove('open');
                    w.querySelector('.popover-trigger-btn')?.setAttribute('aria-expanded', 'false');
                    positionHeaderFilterDropdown(w, false);
                }
            });
            if (!isOpen) {
                if (wrapper.classList.contains('header-filter-popover')) openHeaderFilterPopover(wrapper);
                else {
                    wrapper.classList.add('open');
                    btn.setAttribute('aria-expanded', 'true');
                    positionHeaderFilterDropdown(wrapper, true);
                }
            }
        });
        wrapper.querySelector('.popover-dropdown')?.addEventListener('click', (e) => {
            e.stopPropagation();
        });
    });

    document.addEventListener('click', () => {
        document.querySelectorAll('.popover-filter-wrapper').forEach(w => {
            if (w.classList.contains('header-filter-popover')) closeHeaderFilterPopover(w);
            else {
                w.classList.remove('open');
                w.querySelector('.popover-trigger-btn')?.setAttribute('aria-expanded', 'false');
                positionHeaderFilterDropdown(w, false);
            }
        });
    });

    enhanceHeaderFilterPopovers();
}

function renderRealtimeSubmissions(dateSessions) {
    const tbody = document.getElementById('realtimeSubmissionsBody');
    const meta = document.getElementById('realtimeSubmissionsMeta');
    const badge = document.getElementById('realtimeSubmissionBadge');
    if (!tbody) return;

    let filtered = dateSessions.filter(item => item.status !== 'Chưa thực hiện');

    // Filter by KTV popover
    filtered = filtered.filter(item => state.realtimeSelectedKtvs.has(item.learner));
    // Filter by Mode popover
    filtered = filtered.filter(item => state.realtimeSelectedModes.has(item.mode || 'Thực hành'));
    // Filter by Device popover
    filtered = filtered.filter(item => state.realtimeSelectedDevices.has(item.device));
    // Filter by Lab popover
    filtered = filtered.filter(item => state.realtimeSelectedLabs.has(item.lab));
    // Filter by Status popover
    filtered = filtered.filter(item => state.realtimeSelectedStatuses.has(item.status));

    // Sort by Date & Time
    filtered.sort((a, b) => {
        const timeA = parseDate(a.date).getTime() + (a.time ? parseTimeMs(a.time) : 0);
        const timeB = parseDate(b.date).getTime() + (b.time ? parseTimeMs(b.time) : 0);
        return state.realtimeTimeSortDir === 'asc' ? timeA - timeB : timeB - timeA;
    });

    if (badge) badge.textContent = `${filtered.length} bài nộp`;

    if (!filtered.length) {
        tbody.innerHTML = '<tr><td colspan="6" class="empty">Không có bài nộp nào phù hợp với bộ lọc.</td></tr>';
        if (meta) meta.innerHTML = '';
        return;
    }

    const pageSize = 5;
    const pageData = getPageSlice(filtered, state.realtimePage, pageSize);
    state.realtimePage = pageData.currentPage;

    tbody.innerHTML = pageData.rows.map(item => `
        <tr>
            <td><strong>${escapeHTML(formatDateTime(item.date, item.time))}</strong></td>
            <td><div class="learner-link" title="${escapeHTML(item.learner)}">${escapeHTML(getLearnerName(item.learner))}</div></td>
            <td><span class="mode-pill ${item.mode === 'Hướng dẫn' ? 'mode-guide' : 'mode-practice'}">${escapeHTML(item.mode || 'Thực hành')}</span></td>
            <td>${escapeHTML(item.device)}</td>
            <td>${escapeHTML(item.lab)}</td>
            <td><span class="status-pill ${getStatusClass(item.status)}">${escapeHTML(item.status)}</span></td>
        </tr>
    `).join('');

    if (meta) {
        meta.innerHTML = `
            <span>Hiển thị ${pageData.start + 1}-${pageData.end} / ${pageData.totalRows} bài nộp</span>
            <span class="table-page-controls">
                <button type="button" class="table-page-btn" data-realtime-page="prev" ${pageData.currentPage <= 1 ? 'disabled' : ''}>Trước</button>
                <span>Trang ${pageData.currentPage}/${pageData.totalPages}</span>
                <button type="button" class="table-page-btn" data-realtime-page="next" ${pageData.currentPage >= pageData.totalPages ? 'disabled' : ''}>Sau</button>
            </span>
        `;
        meta.querySelectorAll('[data-realtime-page]').forEach(button => {
            button.addEventListener('click', (event) => {
                event.stopPropagation();
                const action = button.dataset.realtimePage;
                state.realtimePage += action === 'next' ? 1 : -1;
                renderAll();
            });
        });
    }
}

function parseTimeMs(timeStr) {
    if (!timeStr) return 0;
    const parts = timeStr.split(':').map(Number);
    if (parts.length < 2 || parts.some(isNaN)) return 0;
    return (parts[0] * 3600 + parts[1] * 60) * 1000;
}


function getInstructorLearners() {
    const rosterLearners = technicianCatalog
        .filter(item => !item.isTerminated && item.email)
        .map(item => item.email);
    return [...new Set([...rosterLearners, ...sessions.map(item => item.learner).filter(Boolean)])]
        .sort((a, b) => a.localeCompare(b, 'vi'));
}

function getDatabaseInstructorClasses() {
    const classes = new Map();
    if (state.assignmentsLoaded) {
        const rosterSource = classMemberships.length ? classMemberships : trainingAssignments;
        rosterSource.forEach(item => {
            if (!item.classCode || !item.learner) return;
            if (!classes.has(item.classCode)) {
                classes.set(item.classCode, {
                    code: item.classCode,
                    name: item.className || item.classCode,
                    members: []
                });
            }
            classes.get(item.classCode).members.push(item.learner);
        });
    } else {
    technicianCatalog
        .filter(item => !item.isTerminated && item.email)
        .forEach(item => {
            const classCode = item.classCode || '';
            const key = classCode || '__unassigned__';
            if (!classes.has(key)) {
                classes.set(key, {
                    code: classCode,
                    name: item.className || classCode || 'Chưa xếp lớp',
                    members: []
                });
            }
            classes.get(key).members.push(item.email);
        });
    }
    return [...classes.entries()]
        .sort(([, left], [, right]) => left.name.localeCompare(right.name, 'vi'))
        .map(([key, item]) => ({
            id: `db-class-${key}`,
            code: item.code,
            name: item.name,
            members: [...new Set(item.members)].sort((a, b) => a.localeCompare(b, 'vi')),
            source: 'database'
        }));
}

function normalizeInstructorSearchText(value) {
    return String(value || '')
        .trim()
        .toLocaleLowerCase('vi')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd');
}

function getInstructorLabNumber(label) {
    const match = String(label || '').match(/(?:^|\s)bài\s*0*(\d+)/i);
    return match ? Number(match[1]) : Number.POSITIVE_INFINITY;
}

function compareInstructorLabels(left, right) {
    const leftNumber = getInstructorLabNumber(left);
    const rightNumber = getInstructorLabNumber(right);
    if (leftNumber !== rightNumber) return leftNumber - rightNumber;
    return String(left || '').localeCompare(String(right || ''), 'vi', { numeric: true, sensitivity: 'base' });
}

function sortInstructorDeviceGroups(groups) {
    const deviceOrder = new Map();
    const labOrderByDevice = new Map();
    deviceCatalog.forEach((item, deviceIndex) => {
        const deviceName = item.device || item.device_name || item.model || '';
        if (!deviceName || deviceOrder.has(deviceName)) return;
        deviceOrder.set(deviceName, deviceIndex);
        labOrderByDevice.set(deviceName, new Map((item.labs || []).map((lab, labIndex) => [lab, labIndex])));
    });

    const rank = (map, key) => map?.has(key) ? map.get(key) : Number.POSITIVE_INFINITY;
    return groups
        .map(group => {
            const labOrder = labOrderByDevice.get(group.device);
            const labs = [...group.labs].sort((left, right) => {
                const leftRank = rank(labOrder, left);
                const rightRank = rank(labOrder, right);
                if (leftRank !== rightRank) return leftRank - rightRank;
                return compareInstructorLabels(left, right);
            });
            return { ...group, labs };
        })
        .sort((left, right) => {
            const leftRank = rank(deviceOrder, left.device);
            const rightRank = rank(deviceOrder, right.device);
            if (leftRank !== rightRank) return leftRank - rightRank;
            return left.device.localeCompare(right.device, 'vi', { numeric: true, sensitivity: 'base' });
        });
}

function getInstructorDeviceGroups(selectedClass = null, { includeAllActive = false } = {}) {
    const groups = [];
    const groupMap = new Map();
    const ensureGroup = (deviceName) => {
        const name = deviceName || 'Thiết bị chưa xác định';
        if (!groupMap.has(name)) {
            const group = { device: name, labs: [] };
            groupMap.set(name, group);
            groups.push(group);
        }
        return groupMap.get(name);
    };

    if (state.assignmentsLoaded && !includeAllActive) {
        const members = new Set(selectedClass?.members || []);
        trainingAssignments
            .filter(item => !selectedClass || (item.classCode === selectedClass.code && members.has(item.learner)))
            .forEach(item => {
                const group = ensureGroup(item.device);
                if (item.lab && !group.labs.includes(item.lab)) group.labs.push(item.lab);
            });
        return sortInstructorDeviceGroups(groups.filter(group => group.labs.length));
    }

    // dashboard/all only exposes active devices and active labs. The KTV-by-class
    // report requests this complete catalog regardless of class assignments.
    deviceCatalog.forEach(item => {
        const group = ensureGroup(item.device || item.device_name || item.model);
        (item.labs || []).forEach(lab => {
            if (lab && !group.labs.includes(lab)) group.labs.push(lab);
        });
    });
    if (groups.length) return sortInstructorDeviceGroups(groups);

    // Compatibility fallback for an installation whose catalog tables have not
    // been initialized yet.
    sessions.forEach(item => {
        const group = ensureGroup(item.device);
        if (item.lab && !group.labs.includes(item.lab)) group.labs.push(item.lab);
    });
    return sortInstructorDeviceGroups(groups.filter(group => group.labs.length));
}

function saveInstructorClasses() {
    // Class membership is authoritative in the employee database. Never persist
    // a competing roster in browser storage.
}

const searchableFilterSelectIds = [
    'instructorClassSelect',
    'instructorDeviceSelect',
    'instructorCompletionFilter',
    'rosterEmployeeIdFilter',
    'rosterNameFilter',
    'rosterEmailFilter',
    'rosterJobTitleFilter',
    'rosterRegionFilter',
    'rosterBranchFilter',
    'rosterClassFilter',
    'rosterStatusFilter',
    'rosterKtvScopeFilter',
    'rosterEditRegionId',
    'rosterEditTerminated',
    'classCodeFilter',
    'classNameFilter',
    'classStatusFilter',
    'directoryBranchFilter',
    'directoryStatusFilter',
    'directorySourceFilter',
    'directoryEditBranchCode',
    'directoryEditIsActive',
    'branchReportPeriodType',
    'branchReportPeriodValue',
    'branchReportYear',
    'regionUsageYear',
    'regionRaceSort',
    'overviewYearSelect',
    'overviewWeekSelect',
    'dateRangeMonthSelect',
    'dateRangeYearSelect',
    'hourlyMonthSelect',
    'hourlyYearSelect',
];

const multiSelectFilterIds = new Set([
    'instructorDeviceSelect',
    'rosterEmployeeIdFilter',
    'rosterNameFilter',
    'rosterEmailFilter',
    'rosterJobTitleFilter',
    'rosterRegionFilter',
    'rosterBranchFilter',
    'rosterClassFilter',
    'rosterStatusFilter',
    'classCodeFilter',
    'classNameFilter',
    'classStatusFilter'
]);

const TABLE_COLUMN_WIDTH_STORAGE_KEY = 'ftc-dashboard-column-widths-v2';
const TABLE_COLUMN_MIN_WIDTH = 34;
const TABLE_SIMPLE_COLUMN_MIN_WIDTH = 72;
const TABLE_COLUMN_MAX_WIDTH = 640;

function getDashboardTableKey(table) {
    if (table.id) return `id:${table.id}`;
    const scope = table.closest('[data-page-view], [id]');
    const scopeName = scope?.dataset?.pageView || scope?.id || 'dashboard';
    const scopeTables = [...(scope || document).querySelectorAll('table')];
    return `${scopeName}:table-${Math.max(0, scopeTables.indexOf(table))}`;
}

function normalizeClassMemberships(apiMemberships = []) {
    return apiMemberships
        .map(item => ({
            learner: String(item.email || item.learner || '').trim().toLowerCase(),
            classCode: item.class_code || item.classCode || '',
            className: item.class_name || item.className || item.class_code || item.classCode || ''
        }))
        .filter(item => item.learner && item.classCode);
}

function readDashboardColumnWidths() {
    try {
        const parsed = JSON.parse(window.localStorage.getItem(TABLE_COLUMN_WIDTH_STORAGE_KEY) || '{}');
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (error) {
        return {};
    }
}

function writeDashboardColumnWidth(table, columnIndex, width) {
    try {
        const allWidths = readDashboardColumnWidths();
        const tableKey = getDashboardTableKey(table);
        if (!allWidths[tableKey]) allWidths[tableKey] = {};
        if (width === null) delete allWidths[tableKey][columnIndex];
        else allWidths[tableKey][columnIndex] = width;
        if (!Object.keys(allWidths[tableKey]).length) delete allWidths[tableKey];
        window.localStorage.setItem(TABLE_COLUMN_WIDTH_STORAGE_KEY, JSON.stringify(allWidths));
    } catch (error) {
        // Resizing remains available when browser storage is disabled.
    }
}

function clearDashboardStoredColumnWidths(table) {
    try {
        const allWidths = readDashboardColumnWidths();
        delete allWidths[getDashboardTableKey(table)];
        window.localStorage.setItem(TABLE_COLUMN_WIDTH_STORAGE_KEY, JSON.stringify(allWidths));
    } catch (error) {
        // Resetting the current layout must still work when browser storage is disabled.
    }
}

function getTableCellPlacements(table) {
    const grid = [];
    const placements = new Map();
    [...table.rows].forEach((row, rowIndex) => {
        if (!grid[rowIndex]) grid[rowIndex] = [];
        let columnIndex = 0;
        [...row.cells].forEach(cell => {
            while (grid[rowIndex][columnIndex]) columnIndex += 1;
            const columnSpan = Math.max(1, cell.colSpan || 1);
            const rowSpan = Math.max(1, cell.rowSpan || 1);
            placements.set(cell, { columnIndex, columnSpan });
            for (let rowOffset = 0; rowOffset < rowSpan; rowOffset += 1) {
                if (!grid[rowIndex + rowOffset]) grid[rowIndex + rowOffset] = [];
                for (let columnOffset = 0; columnOffset < columnSpan; columnOffset += 1) {
                    grid[rowIndex + rowOffset][columnIndex + columnOffset] = cell;
                }
            }
            columnIndex += columnSpan;
        });
    });
    return placements;
}

function getTableLeafCount(placements) {
    return Math.max(0, ...[...placements.values()].map(item => item.columnIndex + item.columnSpan));
}

function getDashboardColumnResizeMode(table) {
    const mode = table?.dataset?.resizableColumns || '';
    return mode === 'colgroup' || mode === 'legacy' ? mode : '';
}

function getDashboardHeaderByColumn(table, placements = getTableCellPlacements(table)) {
    const headerByColumn = new Map();
    [...(table.tHead?.querySelectorAll('th') || [])].forEach(header => {
        const placement = placements.get(header);
        if (placement?.columnSpan === 1) headerByColumn.set(placement.columnIndex, header);
    });
    return headerByColumn;
}

function getDashboardColumnMinWidth(table, columnIndex, header = null) {
    if (getDashboardColumnResizeMode(table) !== 'colgroup') return TABLE_COLUMN_MIN_WIDTH;
    const configured = Number(header?.dataset?.resizeMinWidth);
    if (Number.isFinite(configured) && configured > 0) return configured;
    if (columnIndex === 0) return 120;
    if (header?.querySelector('.popover-filter-wrapper, .sort-button, .admin-header-filter')) return 110;
    return TABLE_SIMPLE_COLUMN_MIN_WIDTH;
}

function normalizeDashboardColumnWidth(table, columnIndex, width, header = null) {
    const minimumWidth = getDashboardColumnMinWidth(table, columnIndex, header);
    return Math.max(minimumWidth, Math.min(TABLE_COLUMN_MAX_WIDTH, Math.round(width)));
}

function getDashboardColgroup(table, leafCount) {
    let colgroup = table.querySelector(':scope > colgroup[data-dashboard-column-model]');
    if (colgroup && colgroup.children.length !== leafCount) {
        colgroup.remove();
        colgroup = null;
    }
    if (!colgroup) {
        colgroup = document.createElement('colgroup');
        colgroup.dataset.dashboardColumnModel = 'true';
        for (let index = 0; index < leafCount; index += 1) colgroup.appendChild(document.createElement('col'));
        table.insertBefore(colgroup, table.tHead || table.tBodies[0] || null);
    }
    return colgroup;
}

function syncDashboardColgroupTableWidth(table, colgroup) {
    const totalWidth = [...colgroup.children].reduce((total, col) => {
        const width = Number.parseFloat(col.style.width);
        return total + (Number.isFinite(width) ? width : 0);
    }, 0);
    if (totalWidth > 0) table.style.setProperty('--resizable-table-width', `${Math.round(totalWidth)}px`);
}

function ensureDashboardColgroupLayout(table, placements = getTableCellPlacements(table)) {
    const leafCount = getTableLeafCount(placements);
    if (!leafCount) return null;
    const headerByColumn = getDashboardHeaderByColumn(table, placements);
    const storedWidths = readDashboardColumnWidths()[getDashboardTableKey(table)] || {};
    const colgroup = getDashboardColgroup(table, leafCount);
    [...colgroup.children].forEach((col, columnIndex) => {
        if (col.style.width) return;
        const storedWidth = Number(storedWidths[columnIndex]);
        const measuredWidth = headerByColumn.get(columnIndex)?.getBoundingClientRect().width || 0;
        const fallbackWidth = columnIndex === 0 ? 160 : 130;
        const width = Number.isFinite(storedWidth) && storedWidth > 0
            ? storedWidth
            : (measuredWidth > 0 ? measuredWidth : fallbackWidth);
        const normalizedWidth = normalizeDashboardColumnWidth(table, columnIndex, width, headerByColumn.get(columnIndex));
        col.style.width = `${normalizedWidth}px`;
    });
    table.classList.add('column-widths-fixed');
    syncDashboardColgroupTableWidth(table, colgroup);
    return colgroup;
}

function clearDashboardColgroupLayout(table) {
    table.querySelector(':scope > colgroup[data-dashboard-column-model]')?.remove();
    table.classList.remove('column-widths-fixed');
    table.style.removeProperty('--resizable-table-width');
}

function getColumnWidthVariable(table, columnIndex, leafCount) {
    if (table.matches('.class-matrix-table')) {
        if (columnIndex === 0) return '--ktv-stt-width';
        if (columnIndex === 1) return '--ktv-code-width';
        if (columnIndex === 2) return '--ktv-info-width';
        if (columnIndex === leafCount - 2) return '--ktv-total-width';
        if (columnIndex === leafCount - 1) return '--ktv-rate-width';
        return '';
    }
    if (table.matches('.instructor-progress-table')) {
        if (columnIndex === 0) return '--instructor-index-width';
        if (columnIndex === 1) return '--instructor-email-width';
        if (columnIndex === leafCount - 2) return '--instructor-total-width';
        if (columnIndex === leafCount - 1) return '--instructor-rate-width';
    }
    return '';
}

function applyDashboardColumnWidth(table, columnIndex, width) {
    const placements = getTableCellPlacements(table);
    const header = getDashboardHeaderByColumn(table, placements).get(columnIndex);
    const normalizedWidth = normalizeDashboardColumnWidth(table, columnIndex, width, header);
    if (getDashboardColumnResizeMode(table) === 'colgroup') {
        const colgroup = ensureDashboardColgroupLayout(table, placements);
        const column = colgroup?.children[columnIndex];
        if (column) {
            column.style.width = `${normalizedWidth}px`;
            syncDashboardColgroupTableWidth(table, colgroup);
        }
        return normalizedWidth;
    }
    placements.forEach((placement, cell) => {
        if (placement.columnIndex !== columnIndex || placement.columnSpan !== 1) return;
        cell.style.setProperty('width', `${normalizedWidth}px`, 'important');
        cell.style.setProperty('min-width', `${normalizedWidth}px`, 'important');
        cell.style.setProperty('max-width', `${normalizedWidth}px`, 'important');
    });
    const variable = getColumnWidthVariable(table, columnIndex, getTableLeafCount(placements));
    if (variable) table.style.setProperty(variable, `${normalizedWidth}px`);
    return normalizedWidth;
}

function resetDashboardColumnWidth(table, columnIndex) {
    if (getDashboardColumnResizeMode(table) === 'colgroup') {
        writeDashboardColumnWidth(table, columnIndex, null);
        clearDashboardColgroupLayout(table);
        window.requestAnimationFrame(() => syncDashboardTableColumnResizers(table));
        return;
    }
    const placements = getTableCellPlacements(table);
    placements.forEach((placement, cell) => {
        if (placement.columnIndex !== columnIndex || placement.columnSpan !== 1) return;
        cell.style.removeProperty('width');
        cell.style.removeProperty('min-width');
        cell.style.removeProperty('max-width');
    });
    const variable = getColumnWidthVariable(table, columnIndex, getTableLeafCount(placements));
    if (variable) table.style.removeProperty(variable);
    writeDashboardColumnWidth(table, columnIndex, null);
}

function resetDashboardTableColumnWidths(table) {
    if (!table) return;
    clearDashboardStoredColumnWidths(table);
    if (getDashboardColumnResizeMode(table) === 'colgroup') {
        clearDashboardColgroupLayout(table);
        return;
    }
    const placements = getTableCellPlacements(table);
    const headerByColumn = getDashboardHeaderByColumn(table, placements);
    headerByColumn.forEach((_header, columnIndex) => resetDashboardColumnWidth(table, columnIndex));
}

function startDashboardColumnResize(event, table, header, columnIndex) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    let startWidth = header.getBoundingClientRect().width;
    const pointerId = event.pointerId;
    document.body.classList.add('table-column-resizing');
    event.currentTarget.setPointerCapture?.(pointerId);

    // Cache the resize target once on drag start to prevent layout thrashing on move.
    const placements = getTableCellPlacements(table);
    const resizeMode = getDashboardColumnResizeMode(table);
    const colgroup = resizeMode === 'colgroup' ? ensureDashboardColgroupLayout(table, placements) : null;
    const targetColumn = colgroup?.children[columnIndex] || null;
    const colgroupWidth = Number.parseFloat(targetColumn?.style.width || '');
    if (Number.isFinite(colgroupWidth)) startWidth = colgroupWidth;
    const targetCells = [];
    if (resizeMode !== 'colgroup') {
        placements.forEach((placement, cell) => {
            if (placement.columnIndex === columnIndex && placement.columnSpan === 1) targetCells.push(cell);
        });
    }
    const leafCount = getTableLeafCount(placements);
    const variable = resizeMode === 'legacy' ? getColumnWidthVariable(table, columnIndex, leafCount) : '';
    let currentWidth = startWidth;

    const move = moveEvent => {
        if (moveEvent.pointerId === pointerId) {
            const rawWidth = startWidth + moveEvent.clientX - startX;
            currentWidth = normalizeDashboardColumnWidth(table, columnIndex, rawWidth, header);
            if (targetColumn) {
                targetColumn.style.width = `${currentWidth}px`;
                syncDashboardColgroupTableWidth(table, colgroup);
            } else {
                targetCells.forEach(cell => {
                    cell.style.setProperty('width', `${currentWidth}px`, 'important');
                    cell.style.setProperty('min-width', `${currentWidth}px`, 'important');
                    cell.style.setProperty('max-width', `${currentWidth}px`, 'important');
                });
                if (variable) table.style.setProperty(variable, `${currentWidth}px`);
            }
        }
    };
    const finish = endEvent => {
        if (endEvent.pointerId !== pointerId) return;
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', finish);
        document.removeEventListener('pointercancel', finish);
        document.body.classList.remove('table-column-resizing');
        writeDashboardColumnWidth(table, columnIndex, currentWidth);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', finish);
    document.addEventListener('pointercancel', finish);
}

function syncDashboardTableColumnResizers(table) {
    if (!table.tHead || (table.offsetParent === null && table.getClientRects().length === 0)) return;
    const resizeMode = getDashboardColumnResizeMode(table);
    if (!resizeMode) return;
    const placements = getTableCellPlacements(table);
    const headerByColumn = getDashboardHeaderByColumn(table, placements);
    const storedWidths = readDashboardColumnWidths()[getDashboardTableKey(table)] || {};
    headerByColumn.forEach((header, columnIndex) => {
        header.classList.add('column-resizable');
        header.dataset.resizeColumnIndex = String(columnIndex);
        let handle = [...header.children].find(child => child.matches?.('.column-resize-handle'));
        if (!handle) {
            const label = header.textContent.replace(/\s+/g, ' ').trim() || `cột ${columnIndex + 1}`;
            handle = document.createElement('button');
            handle.type = 'button';
            handle.className = 'column-resize-handle';
            handle.setAttribute('aria-label', `Điều chỉnh độ rộng cột ${label}`);
            handle.title = 'Kéo để đổi độ rộng; nhấp đúp để đặt lại';
            handle.addEventListener('pointerdown', event => startDashboardColumnResize(event, table, header, columnIndex));
            handle.addEventListener('dblclick', event => {
                event.preventDefault();
                event.stopPropagation();
                resetDashboardColumnWidth(table, columnIndex);
            });
            handle.addEventListener('keydown', event => {
                if (!['ArrowLeft', 'ArrowRight', 'Home'].includes(event.key)) return;
                event.preventDefault();
                event.stopPropagation();
                if (event.key === 'Home') {
                    resetDashboardColumnWidth(table, columnIndex);
                    return;
                }
                const step = event.shiftKey ? 32 : 12;
                const direction = event.key === 'ArrowRight' ? 1 : -1;
                const width = applyDashboardColumnWidth(table, columnIndex, header.getBoundingClientRect().width + step * direction);
                writeDashboardColumnWidth(table, columnIndex, width);
            });
            header.appendChild(handle);
        }
        const storedWidth = Number(storedWidths[columnIndex]);
        if (Number.isFinite(storedWidth) && table.getClientRects().length > 0) {
            applyDashboardColumnWidth(table, columnIndex, storedWidth);
        }
    });
}

function enhanceDashboardTables(root = document) {
    const tables = new Set();
    if (root.matches?.('table')) {
        tables.add(root);
    } else {
        (root.querySelectorAll?.('table') || []).forEach(table => tables.add(table));
        const ancestor = root.closest?.('table');
        if (ancestor) tables.add(ancestor);
    }
    tables.forEach(table => {
        // Re-running the resizer sync on every pass re-attaches handles and re-applies
        // stored widths after the header/body are re-rendered by filtering or sorting.
        syncDashboardTableColumnResizers(table);
        if (table.dataset.unifiedTable === 'true') return;
        table.dataset.unifiedTable = 'true';
        // The class matrix owns fixed/sticky column widths. Applying the generic
        // table rules here expands STT and breaks sticky offsets while scrolling.
        if (!table.matches('.class-matrix-table')) table.classList.add('unified-data-table');

        const existingScroll = table.closest(
            '.unified-table-scroll, .detail-report-scroll, .instructor-progress-scroll, .roster-table-wrapper, .learner-history'
        );
        if (existingScroll) {
            existingScroll.classList.add('unified-table-scroll');
            return;
        }

        const wrapper = document.createElement('div');
        wrapper.className = 'unified-table-scroll';
        wrapper.tabIndex = 0;
        wrapper.setAttribute('role', 'region');
        wrapper.setAttribute('aria-label', table.getAttribute('aria-label') || 'Bảng dữ liệu có thể cuộn ngang');
        table.before(wrapper);
        wrapper.appendChild(table);
    });
}

function enhanceSearchableFilterSelect(select) {
    if (!select || select.dataset.searchableEnhanced === 'true') return;
    select.dataset.searchableEnhanced = 'true';
    select.classList.add('searchable-select-source');
    const isMultiple = multiSelectFilterIds.has(select.id);
    const isHeaderFilter = Boolean(select.closest('.admin-header-filter'));
    const isCompactSelect = Boolean(
        select.closest('.branch-report-period-controls, .overview-month-panel, .date-range-header, .hourly-date-header, .region-usage-year-field, .region-race-controls')
        || ['branchReportPeriodType', 'branchReportPeriodValue', 'branchReportYear', 'regionUsageYear', 'overviewYearSelect', 'dateRangeMonthSelect', 'dateRangeYearSelect', 'hourlyMonthSelect', 'hourlyYearSelect'].includes(select.id)
    );

    const wrapper = document.createElement('div');
    wrapper.className = `searchable-select${isMultiple ? ' searchable-select-multiple' : ''}${isCompactSelect ? ' searchable-select-compact' : ''}`;
    if (isHeaderFilter) wrapper.classList.add('admin-header-searchable-select');
    if (select.id) wrapper.dataset.forSelect = select.id;
    wrapper.innerHTML = `
        <button type="button" class="searchable-select-trigger" aria-haspopup="listbox" aria-expanded="false">
            <span class="searchable-select-value"></span>
            <span class="searchable-select-chevron" aria-hidden="true"></span>
        </button>
        <div class="searchable-select-popover unified-searchable-popover" role="dialog" hidden>
            ${isMultiple ? `
                <div class="searchable-select-command-row">
                    <button type="button" data-select-command="all">Chọn tất cả</button>
                    <button type="button" data-select-command="none">Bỏ chọn</button>
                </div>
            ` : ''}
            <label class="searchable-select-search-wrap">
                <span class="sr-only">Tìm giá trị</span>
                <input type="search" class="searchable-select-search" placeholder="Tìm giá trị..." autocomplete="off">
            </label>
            <div class="searchable-select-options" role="listbox"${isMultiple ? ' aria-multiselectable="true"' : ''}></div>
            <div class="searchable-select-empty" hidden>Không tìm thấy giá trị phù hợp</div>
            ${isMultiple ? `
                <div class="searchable-select-footer">
                    <button type="button" class="searchable-select-clear">Xóa lọc</button>
                    <button type="button" class="searchable-select-apply">Áp dụng</button>
                </div>
            ` : ''}
        </div>
    `;
    select.insertAdjacentElement('afterend', wrapper);

    const trigger = wrapper.querySelector('.searchable-select-trigger');
    const valueNode = wrapper.querySelector('.searchable-select-value');
    const popover = wrapper.querySelector('.searchable-select-popover');
    const searchWrap = wrapper.querySelector('.searchable-select-search-wrap');
    const search = wrapper.querySelector('.searchable-select-search');
    const optionsNode = wrapper.querySelector('.searchable-select-options');
    const emptyNode = wrapper.querySelector('.searchable-select-empty');
    const label = select.getAttribute('aria-label') || 'Chọn giá trị';
    let draftValues = new Set();
    wrapper._searchablePopover = popover;
    if (select.id) popover.dataset.forSelect = select.id;
    trigger.setAttribute('aria-label', label);

    if (isHeaderFilter) {
        popover.classList.add('admin-header-searchable-popover');
    }
    popover.classList.toggle('is-compact-popover', isCompactSelect && !isMultiple);
    document.body.appendChild(popover);

    const positionPopover = () => {
        if (popover.hidden) return;
        const rect = trigger.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) {
            close();
            return;
        }
        const minWidth = isHeaderFilter ? 280 : (isCompactSelect ? Math.max(136, rect.width) : Math.max(210, rect.width));
        const width = Math.min(340, Math.max(minWidth, rect.width), window.innerWidth - 24);
        popover.style.width = `${width}px`;
        const measuredHeight = Math.min(380, popover.getBoundingClientRect().height || 260);
        const alignRight = rect.right > window.innerWidth - 160 && rect.right - width >= 12;
        const rawLeft = alignRight ? (rect.right - width) : rect.left;
        const left = Math.max(12, Math.min(window.innerWidth - width - 12, rawLeft));
        const spaceBelow = window.innerHeight - rect.bottom - 12;
        const spaceAbove = rect.top - 12;
        const openAbove = spaceBelow < measuredHeight && spaceAbove > spaceBelow;
        const top = openAbove ? Math.max(12, rect.top - measuredHeight - 6) : Math.min(window.innerHeight - measuredHeight - 12, rect.bottom + 6);
        popover.style.left = `${left}px`;
        popover.style.top = `${top}px`;
    };

    const close = ({ restoreFocus = false } = {}) => {
        wrapper.classList.remove('open');
        trigger.setAttribute('aria-expanded', 'false');
        popover.hidden = true;
        if (restoreFocus) trigger.focus();
    };

    const getAvailableOptions = () => [...select.options].filter(option => option.value && !option.disabled);

    const renderMultipleOptions = () => {
        const availableOptions = getAvailableOptions();
        const validValues = new Set(availableOptions.map(option => option.value));
        draftValues = new Set([...draftValues].filter(value => validValues.has(value)));
        optionsNode.innerHTML = '';

        const allLabel = select.options[0]?.textContent?.trim() || 'Tất cả giá trị';
        const allOption = document.createElement('label');
        allOption.className = 'searchable-select-option searchable-select-check-option searchable-select-all-option';
        allOption.dataset.searchText = allLabel.toLocaleLowerCase('vi');
        allOption.innerHTML = `<input type="checkbox"><span>${escapeHTML(allLabel)}</span>`;
        const allCheckbox = allOption.querySelector('input');
        allCheckbox.checked = availableOptions.length > 0 && draftValues.size === availableOptions.length;
        allCheckbox.indeterminate = draftValues.size > 0 && draftValues.size < availableOptions.length;
        allCheckbox.addEventListener('change', () => {
            draftValues = allCheckbox.checked
                ? new Set(availableOptions.map(option => option.value))
                : new Set();
            renderMultipleOptions();
            search.dispatchEvent(new Event('input'));
        });
        optionsNode.appendChild(allOption);

        availableOptions.forEach(option => {
            const optionLabel = document.createElement('label');
            optionLabel.className = 'searchable-select-option searchable-select-check-option';
            optionLabel.dataset.value = option.value;
            optionLabel.dataset.searchText = option.textContent.toLocaleLowerCase('vi');
            optionLabel.innerHTML = `<input type="checkbox"><span>${escapeHTML(option.textContent)}</span>`;
            const checkbox = optionLabel.querySelector('input');
            checkbox.checked = draftValues.has(option.value);
            checkbox.addEventListener('change', () => {
                if (checkbox.checked) draftValues.add(option.value);
                else draftValues.delete(option.value);
                renderMultipleOptions();
                search.dispatchEvent(new Event('input'));
            });
            optionsNode.appendChild(optionLabel);
        });
    };

    const sync = () => {
        trigger.disabled = select.disabled;
        const availableOptions = getAvailableOptions();
        if (isMultiple) {
            const availableValues = new Set(availableOptions.map(option => option.value));
            const appliedValues = Array.isArray(select._selectedValues)
                ? select._selectedValues.filter(value => availableValues.has(value))
                : availableOptions.map(option => option.value);
            draftValues = new Set(appliedValues);
            if (appliedValues.length === availableOptions.length && availableOptions.length) {
                valueNode.textContent = select.options[0]?.textContent?.trim() || 'Tất cả giá trị';
            } else if (appliedValues.length === 1) {
                valueNode.textContent = availableOptions.find(option => option.value === appliedValues[0])?.textContent || label;
            } else {
                valueNode.textContent = `${appliedValues.length} giá trị`;
            }
            renderMultipleOptions();
            search.dispatchEvent(new Event('input'));
            return;
        }

        const selected = select.options[select.selectedIndex];
        valueNode.textContent = selected?.textContent?.trim() || label;
        const showSearch = !isCompactSelect && select.options.length > 7;
        if (searchWrap) searchWrap.hidden = !showSearch;
        optionsNode.innerHTML = '';
        [...select.options].forEach(option => {
            const optionButton = document.createElement('button');
            optionButton.type = 'button';
            optionButton.className = 'searchable-select-option';
            optionButton.dataset.value = option.value;
            optionButton.dataset.searchText = option.textContent.toLocaleLowerCase('vi');
            optionButton.innerHTML = `<span class="searchable-select-option-label">${escapeHTML(option.textContent)}</span><span class="searchable-select-option-check" aria-hidden="true">✓</span>`;
            optionButton.disabled = option.disabled;
            optionButton.setAttribute('role', 'option');
            optionButton.setAttribute('aria-selected', String(option.selected));
            if (option.selected) optionButton.classList.add('selected');
            optionButton.addEventListener('click', event => {
                event.stopPropagation();
                select.value = option.value;
                select.dispatchEvent(new Event('change', { bubbles: true }));
                sync();
                close({ restoreFocus: true });
            });
            optionsNode.appendChild(optionButton);
        });
        if (showSearch) search.dispatchEvent(new Event('input'));
    };

    const selectAllVisible = checked => {
        const visibleValues = [...optionsNode.querySelectorAll('.searchable-select-check-option[data-value]:not([hidden])')]
            .map(option => option.dataset.value);
        visibleValues.forEach(value => {
            if (checked) draftValues.add(value);
            else draftValues.delete(value);
        });
        renderMultipleOptions();
        search.dispatchEvent(new Event('input'));
    };

    // Header filter popovers are reparented to document.body above, so their
    // command/clear/apply buttons must be queried from the popover itself.
    popover.querySelector('[data-select-command="all"]')?.addEventListener('click', () => selectAllVisible(true));
    popover.querySelector('[data-select-command="none"]')?.addEventListener('click', () => selectAllVisible(false));
    popover.querySelector('.searchable-select-clear')?.addEventListener('click', () => {
        draftValues = new Set(getAvailableOptions().map(option => option.value));
        search.value = '';
        renderMultipleOptions();
        search.dispatchEvent(new Event('input'));
    });
    popover.querySelector('.searchable-select-apply')?.addEventListener('click', () => {
        select._selectedValues = [...draftValues];
        select.value = select._selectedValues[0] || '';
        select.dispatchEvent(new Event('change', { bubbles: true }));
        sync();
        close({ restoreFocus: true });
    });

    trigger.addEventListener('click', event => {
        event.stopPropagation();
        const shouldOpen = !wrapper.classList.contains('open');
        document.querySelectorAll('.searchable-select.open').forEach(openSelect => {
            if (openSelect !== wrapper) {
                openSelect.classList.remove('open');
                openSelect.querySelector('.searchable-select-trigger')?.setAttribute('aria-expanded', 'false');
                const openPopover = openSelect._searchablePopover || openSelect.querySelector('.searchable-select-popover');
                if (openPopover) openPopover.hidden = true;
            }
        });
        if (!shouldOpen) {
            close();
            return;
        }
        sync();
        wrapper.classList.add('open');
        trigger.setAttribute('aria-expanded', 'true');
        popover.hidden = false;
        search.value = '';
        if (searchWrap && !searchWrap.hidden) {
            search.dispatchEvent(new Event('input'));
        } else {
            optionsNode.querySelectorAll('.searchable-select-option').forEach(opt => { opt.hidden = false; });
            emptyNode.hidden = optionsNode.children.length > 0;
        }
        positionPopover();
        window.requestAnimationFrame(() => {
            positionPopover();
            if (searchWrap && !searchWrap.hidden) {
                search.focus({ preventScroll: true });
            } else {
                const targetOpt = optionsNode.querySelector('.searchable-select-option.selected')
                    || optionsNode.querySelector('.searchable-select-option:not([disabled])');
                targetOpt?.focus({ preventScroll: true });
            }
        });
    });

    search.addEventListener('input', () => {
        const keyword = search.value.trim().toLocaleLowerCase('vi');
        let visibleCount = 0;
        optionsNode.querySelectorAll('.searchable-select-option').forEach(option => {
            const searchText = option.dataset.searchText || option.textContent.toLocaleLowerCase('vi');
            const matches = !keyword || searchText.includes(keyword);
            option.hidden = !matches;
            if (matches) visibleCount += 1;
        });
        emptyNode.hidden = visibleCount !== 0;
    });
    popover.addEventListener('click', event => event.stopPropagation());
    popover.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            event.preventDefault();
            close({ restoreFocus: true });
            return;
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            const items = [...optionsNode.querySelectorAll('.searchable-select-option:not([hidden]):not([disabled])')];
            if (!items.length) return;
            const currentIdx = items.indexOf(document.activeElement);
            const nextIdx = event.key === 'ArrowDown'
                ? (currentIdx + 1) % items.length
                : (currentIdx - 1 + items.length) % items.length;
            items[nextIdx]?.focus();
        }
    });
    const valueDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
    if (valueDesc?.get && valueDesc?.set) {
        Object.defineProperty(select, 'value', {
            configurable: true,
            get() {
                return valueDesc.get.call(this);
            },
            set(nextValue) {
                valueDesc.set.call(this, nextValue);
                sync();
            },
        });
    }
    const idxDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex');
    if (idxDesc?.get && idxDesc?.set) {
        Object.defineProperty(select, 'selectedIndex', {
            configurable: true,
            get() {
                return idxDesc.get.call(this);
            },
            set(nextIdx) {
                idxDesc.set.call(this, nextIdx);
                sync();
            },
        });
    }
    select.addEventListener('change', sync);
    select.addEventListener('searchable-sync', sync);
    new MutationObserver(sync).observe(select, { childList: true, subtree: true, attributes: true });
    let popoverPositionRaf = 0;
    const schedulePosition = () => {
        if (popover.hidden || popoverPositionRaf) return;
        popoverPositionRaf = requestAnimationFrame(() => {
            popoverPositionRaf = 0;
            positionPopover();
        });
    };
    window.addEventListener('resize', schedulePosition, { passive: true });
    window.addEventListener('scroll', schedulePosition, { capture: true, passive: true });
    sync();
}

function initUnifiedDashboardControls() {
    enhanceDashboardTables();
    searchableFilterSelectIds.forEach(id => enhanceSearchableFilterSelect(document.getElementById(id)));
    document.querySelectorAll('#appPage select:not(.searchable-select-source), .sub-modal-backdrop select:not(.searchable-select-source), .report-export-backdrop select:not(.searchable-select-source)')
        .forEach(select => enhanceSearchableFilterSelect(select));
    document.getElementById('learnerColumnWidthReset')?.addEventListener('click', () => {
        resetDashboardTableColumnWidths(document.getElementById('technicianSessionsTable'));
        showToast('Đã đặt lại độ rộng các cột.', 'success');
    });

    const observer = new MutationObserver(mutations => {
        mutations.forEach(mutation => mutation.addedNodes.forEach(node => {
            if (node.nodeType === Node.ELEMENT_NODE) {
                if (node.matches?.('.column-resize-handle, thead, tbody, tr, td, th')
                    || node.closest?.('.column-resize-handle, thead, tbody, tr, td, th')) {
                    return;
                }
                if (node.matches?.('table') || node.querySelector?.('table')) {
                    enhanceDashboardTables(node);
                }
            }
        }));
    });
    observer.observe(document.querySelector('.main-content') || document.body, { childList: true, subtree: true });

    document.addEventListener('click', event => {
        if (event.target?.closest?.('.searchable-select-popover')) return;
        const activeTriggerWrapper = event.target?.closest?.('.searchable-select');
        document.querySelectorAll('.searchable-select.open').forEach(wrapper => {
            if (wrapper === activeTriggerWrapper) return;
            wrapper.classList.remove('open');
            wrapper.querySelector('.searchable-select-trigger')?.setAttribute('aria-expanded', 'false');
            const popover = wrapper._searchablePopover || wrapper.querySelector('.searchable-select-popover');
            if (popover) popover.hidden = true;
        });
    }, true);
}

function initializeInstructorClasses() {
    const databaseClasses = getDatabaseInstructorClasses();
    state.instructorClasses = (state.assignmentsLoaded || technicianCatalogAuthoritative) ? databaseClasses : [];
    state.instructorClassesLoaded = true;

    if (!state.instructorClasses.some(item => item.id === state.instructorActiveClassId)) {
        state.instructorActiveClassId = state.instructorClasses[0]?.id || '';
    }
}

function getInstructorClassProgress(selectedClass, selectedGroups) {
    if (state.assignmentsLoaded) {
        const selectedMembers = new Set(selectedClass?.members || []);
        const assignmentByLearnerLab = new Map();
        const eligiblePassedCells = new Set();
        sessions.forEach(session => {
            if (!isCompletionEvidenceSession(session)) return;
            (session.assignmentClassCodes || []).forEach(classCode => {
                eligiblePassedCells.add(`${classCode}\u001f${session.learner}\u001f${session.device}\u001f${session.lab}`);
            });
        });
        trainingAssignments
            .filter(item => item.classCode === selectedClass?.code && selectedMembers.has(item.learner))
            .forEach(item => assignmentByLearnerLab.set(`${item.learner}\u001f${item.device}\u001f${item.lab}`, item));
        return (selectedClass?.members || []).map(learner => {
            const deviceResults = selectedGroups.map(group => {
                const labResults = group.labs.map(lab => {
                    const assignment = assignmentByLearnerLab.get(`${learner}\u001f${group.device}\u001f${lab}`);
                    const completionKey = `${selectedClass?.code}\u001f${learner}\u001f${group.device}\u001f${lab}`;
                    return { lab, assigned: Boolean(assignment), completed: Boolean(assignment && (assignment.completed || eligiblePassedCells.has(completionKey))) };
                });
                const assignedResults = labResults.filter(item => item.assigned);
                const completed = assignedResults.filter(item => item.completed).length;
                const total = assignedResults.length;
                return { device: group.device, labResults, completed, total, rate: total ? Math.round((completed / total) * 100) : null };
            });
            const completed = deviceResults.reduce((sum, item) => sum + item.completed, 0);
            const total = deviceResults.reduce((sum, item) => sum + item.total, 0);
            return { learner, deviceResults, completed, total, rate: total ? Math.round((completed / total) * 100) : null };
        });
    }
    const rowsByLearner = new Map();
    sessions.forEach(item => {
        if (item.mode === 'Hướng dẫn') return;
        if (!rowsByLearner.has(item.learner)) rowsByLearner.set(item.learner, []);
        rowsByLearner.get(item.learner).push(item);
    });

    return (selectedClass?.members || []).map(learner => {
        const learnerSessions = rowsByLearner.get(learner) || [];
        const deviceResults = selectedGroups.map(group => {
            const completedLabs = new Set(
                learnerSessions
                    .filter(item => item.device === group.device && isCompletionEvidenceSession(item))
                    .map(item => item.lab)
            );
            const labResults = group.labs.map(lab => ({ lab, completed: completedLabs.has(lab) }));
            const completed = labResults.filter(item => item.completed).length;
            const total = group.labs.length;
            return { device: group.device, labResults, completed, total, rate: total ? Math.round((completed / total) * 100) : 0 };
        });
        const completed = deviceResults.reduce((sum, item) => sum + item.completed, 0);
        const total = deviceResults.reduce((sum, item) => sum + item.total, 0);
        return {
            learner,
            deviceResults,
            completed,
            total,
            rate: total ? Math.round((completed / total) * 100) : 0
        };
    });
}

function getInstructorLabCellClass(completed, assigned = true) {
    if (!assigned) return 'instructor-progress-unassigned';
    return completed ? 'instructor-progress-complete' : 'instructor-progress-pending';
}

function getInstructorRateClass(rate) {
    if (rate >= 80) return 'instructor-rate-high';
    if (rate >= 50) return 'instructor-rate-medium';
    return 'instructor-rate-low';
}

function getInstructorCompletionStatus(row) {
    if (!row.total || row.rate === null) return 'unassigned';
    if (row.completed >= row.total) return 'completed';
    if (row.completed > 0) return 'in_progress';
    return 'not_started';
}

function filterInstructorProgressRows(rows) {
    const search = normalizeInstructorSearchText(state.instructorSearchKtv);
    return rows
        .filter(row => {
            const technician = technicianByIdentity.get(String(row.learner || '').trim().toLowerCase());
            const searchable = normalizeInstructorSearchText([
                getLearnerName(row.learner),
                row.learner,
                technician?.employeeId
            ].filter(Boolean).join(' '));
            const matchesSearch = !search || searchable.includes(search);
            const status = getInstructorCompletionStatus(row);
            const matchesStatus = state.instructorCompletionFilter === 'all' || status === state.instructorCompletionFilter;
            return matchesSearch && matchesStatus;
        })
        .sort((left, right) => {
            const byName = getLearnerName(left.learner).localeCompare(getLearnerName(right.learner), 'vi', { numeric: true, sensitivity: 'base' });
            return byName || left.learner.localeCompare(right.learner, 'vi', { numeric: true, sensitivity: 'base' });
        });
}

function renderInstructorLabHeader(label) {
    const text = String(label || '');
    const match = text.match(/^(Bài\s*\d+)\s*[:.\-–]?\s*(.*)$/i);
    if (!match) return `<span class="instructor-lab-name">${escapeHTML(text)}</span>`;
    return `
        <span class="instructor-lab-order">${escapeHTML(match[1])}</span>
        ${match[2] ? `<span class="instructor-lab-name">${escapeHTML(match[2])}</span>` : ''}
    `;
}

function renderInstructorLearner(learner) {
    const name = getLearnerName(learner);
    const technician = technicianByIdentity.get(String(learner || '').trim().toLowerCase());
    const showEmail = normalizeInstructorSearchText(name) !== normalizeInstructorSearchText(learner);
    return `
        <span class="instructor-progress-learner-name">${escapeHTML(name)}</span>
        ${showEmail ? `<span class="instructor-progress-learner-email">${escapeHTML(learner)}</span>` : ''}
        ${technician?.employeeId ? `<span class="instructor-progress-learner-id">Mã NV: ${escapeHTML(technician.employeeId)}</span>` : ''}
    `;
}

function renderInstructorClassProgress() {
    const classSelect = document.getElementById('instructorClassSelect');
    const deviceSelect = document.getElementById('instructorDeviceSelect');
    const head = document.getElementById('instructorProgressHead');
    const body = document.getElementById('instructorProgressBody');
    const foot = document.getElementById('instructorProgressFoot');
    const summary = document.getElementById('instructorProgressSummary');
    const scroll = document.getElementById('instructorProgressScroll');
    const scrollHint = document.getElementById('instructorProgressScrollHint');
    const empty = document.getElementById('instructorProgressEmpty');
    const searchInput = document.getElementById('instructorKtvSearch');
    const completionFilter = document.getElementById('instructorCompletionFilter');
    const filterReset = document.getElementById('instructorProgressFilterReset');
    const filterMeta = document.getElementById('instructorProgressFilterMeta');
    if (!classSelect || !deviceSelect || !head || !body || !foot || !summary || !scroll || !empty) return;

    if (searchInput && searchInput.value !== state.instructorSearchKtv) searchInput.value = state.instructorSearchKtv;
    if (completionFilter) completionFilter.value = state.instructorCompletionFilter;

    initializeInstructorClasses();
    if (state.instructorActiveClassId && !state.instructorClasses.some(item => item.id === state.instructorActiveClassId)) {
        state.instructorActiveClassId = state.instructorClasses[0]?.id || '';
    }

    classSelect.innerHTML = state.instructorClasses.length
        ? state.instructorClasses.map(item => `<option value="${escapeHTML(item.id)}">${escapeHTML(item.name)} · ${item.members.length} KTV</option>`).join('')
        : '<option value="">Chưa có lớp học</option>';
    classSelect.value = state.instructorActiveClassId;
    classSelect.disabled = !state.instructorClasses.length;

    const selectedClass = state.instructorClasses.find(item => item.id === state.instructorActiveClassId);
    if (searchInput) searchInput.disabled = !selectedClass;
    if (completionFilter) completionFilter.disabled = !selectedClass;
    const allGroups = getInstructorDeviceGroups(selectedClass);
    const availableDevices = allGroups.map(item => item.device);
    if (state.instructorSelectedDevices === null) state.instructorSelectedDevices = [...availableDevices];
    state.instructorSelectedDevices = state.instructorSelectedDevices.filter(device => availableDevices.includes(device));
    deviceSelect.innerHTML = '<option value="">Tất cả thiết bị</option>' + allGroups
        .map(item => `<option value="${escapeHTML(item.device)}">${escapeHTML(item.device)}</option>`)
        .join('');
    deviceSelect._selectedValues = [...state.instructorSelectedDevices];
    deviceSelect.value = state.instructorSelectedDevices[0] || '';

    const deleteButton = document.getElementById('instructorClassDelete');
    if (deleteButton) deleteButton.disabled = !state.instructorClasses.length || selectedClass?.source === 'database';

    if (!selectedClass) {
        head.innerHTML = '';
        body.innerHTML = '';
        foot.innerHTML = '';
        summary.innerHTML = '';
        if (filterMeta) filterMeta.textContent = '';
        if (filterReset) filterReset.hidden = true;
        scroll.hidden = true;
        if (scrollHint) scrollHint.hidden = true;
        empty.hidden = false;
        empty.textContent = technicianCatalogAuthoritative
            ? 'Chưa có lớp học trong hồ sơ nhân viên trên cơ sở dữ liệu.'
            : 'Chưa có lớp học.';
        return;
    }

    const selectedGroups = allGroups.filter(item => state.instructorSelectedDevices.includes(item.device));
    const allProgressRows = getInstructorClassProgress(selectedClass, selectedGroups);
    const progressRows = filterInstructorProgressRows(allProgressRows);
    const completed = progressRows.reduce((sum, item) => sum + item.completed, 0);
    const total = progressRows.reduce((sum, item) => sum + item.total, 0);
    const rate = total ? Math.round((completed / total) * 100) : null;

    const columns = selectedGroups.flatMap((group, groupIndex) => group.labs.map((lab, labIndex) => ({
        device: group.device,
        lab,
        groupIndex,
        isFirst: labIndex === 0
    })));

    const deviceFilterActive = filterSelectionDiffersFromUniverse(
        new Set(state.instructorSelectedDevices),
        availableDevices
    );
    const filtersActive = Boolean(state.instructorSearchKtv.trim())
        || state.instructorCompletionFilter !== 'all'
        || deviceFilterActive;
    if (filterReset) filterReset.hidden = !filtersActive;
    if (filterMeta) {
        filterMeta.textContent = filtersActive
            ? `Đang hiển thị ${progressRows.length}/${allProgressRows.length} KTV`
            : `${allProgressRows.length} KTV trong lớp`;
    }

    summary.innerHTML = `
        <span class="instructor-summary-chip"><strong>${progressRows.length}${filtersActive ? `/${allProgressRows.length}` : ''}</strong> KTV</span>
        <span class="instructor-summary-chip"><strong>${selectedGroups.length}</strong> thiết bị</span>
        <span class="instructor-summary-chip"><strong>${columns.length}</strong> bài lab</span>
        <span class="instructor-summary-chip"><strong>${completed}/${total}</strong> bài đạt</span>
        <span class="instructor-summary-chip"><strong>${rate === null ? '—' : `${rate}%`}</strong> hoàn thành</span>
    `;

    head.innerHTML = `
        <tr class="instructor-progress-group-row">
            <th class="instructor-progress-index" rowspan="2" scope="col">STT</th>
            <th class="instructor-progress-email" rowspan="2" scope="col">KTV</th>
            ${selectedGroups.map((group, index) => `
                <th class="instructor-progress-device instructor-progress-group instructor-progress-tone-${index % 5}" colspan="${group.labs.length}" scope="colgroup">
                    ${escapeHTML(group.device)}
                    <span>${group.labs.length} bài lab</span>
                </th>
            `).join('')}
            <th class="instructor-progress-total" rowspan="2" scope="col">Đã đạt</th>
            <th class="instructor-progress-rate" rowspan="2" scope="col">Tỷ lệ</th>
        </tr>
        <tr class="instructor-progress-lab-row">
            ${columns.map(column => `
                <th class="instructor-progress-lab instructor-progress-lab-tone-${column.groupIndex % 5} ${column.isFirst ? 'group-start' : ''}" scope="col" title="${escapeHTML(`${column.device} • ${column.lab}`)}">${renderInstructorLabHeader(column.lab)}</th>
            `).join('')}
        </tr>
    `;
    body.innerHTML = progressRows.length ? progressRows.map((row, index) => `
        <tr>
            <td class="instructor-progress-index">${index + 1}</td>
            <th class="instructor-progress-email" scope="row" title="${escapeHTML(row.learner)}">${renderInstructorLearner(row.learner)}</th>
            ${row.deviceResults.flatMap(item => item.labResults.map(lab => `
                <td class="instructor-progress-lab instructor-lab-cell ${getInstructorLabCellClass(lab.completed, lab.assigned !== false)}" title="${escapeHTML(`${item.device} • ${lab.lab}: ${lab.assigned === false ? 'Chưa phân công' : (lab.completed ? 'Đã đạt' : 'Chưa đạt')}`)}">
                    ${lab.assigned === false ? '—' : (lab.completed ? '✓' : '○')}
                </td>
            `)).join('')}
            <td class="instructor-progress-total">${row.completed}/${row.total}</td>
            <td class="instructor-progress-rate ${getInstructorRateClass(row.rate || 0)}">${row.rate === null ? '—' : `${row.rate}%`}</td>
        </tr>
    `).join('') : `
        <tr>
            <td class="instructor-progress-filter-empty" colspan="${columns.length + 4}">
                Không có KTV phù hợp với tìm kiếm hoặc trạng thái đã chọn.
            </td>
        </tr>
    `;

    if (progressRows.length) {
        const columnTotals = columns.map((column, columnIndex) => progressRows.reduce((result, row) => {
            const lab = row.deviceResults.flatMap(item => item.labResults)[columnIndex];
            if (lab && lab.assigned !== false) result.assigned++;
            if (lab?.completed) result.completed++;
            return result;
        }, { assigned: 0, completed: 0 }));
        foot.innerHTML = `
            <tr>
                <th class="instructor-progress-index instructor-progress-grand-index" scope="row">Σ</th>
                <th class="instructor-progress-email instructor-progress-grand-label" scope="row">Tổng ${progressRows.length} KTV</th>
                ${columnTotals.map((item, index) => {
                    const columnRate = item.assigned ? Math.round((item.completed / item.assigned) * 100) : null;
                    return `
                        <td class="instructor-progress-lab instructor-progress-column-total ${columns[index].isFirst ? 'group-start' : ''}" title="${escapeHTML(`${columns[index].device} • ${columns[index].lab}: ${item.completed}/${item.assigned} KTV hoàn thành`)}">
                            <strong>${item.assigned ? `${item.completed}/${item.assigned}` : '—'}</strong>
                            ${columnRate === null ? '' : `<small>${columnRate}%</small>`}
                        </td>
                    `;
                }).join('')}
                <td class="instructor-progress-total">${completed}/${total}</td>
                <td class="instructor-progress-rate ${getInstructorRateClass(rate || 0)}">${rate === null ? '—' : `${rate}%`}</td>
            </tr>
        `;
    } else {
        foot.innerHTML = '';
    }

    scroll.hidden = false;
    if (scrollHint) scrollHint.hidden = false;
    empty.hidden = true;
}

function setInstructorFeedback(message, type = '') {
    const feedback = document.getElementById('instructorClassFeedback');
    if (!feedback) return;
    feedback.textContent = message;
    feedback.className = `instructor-class-feedback${type ? ` is-${type}` : ''}`;
}

function createInstructorClass() {
    const input = document.getElementById('instructorClassName');
    const name = input?.value.trim() || '';
    if (!name) {
        setInstructorFeedback('Vui lòng nhập tên lớp trước khi tạo.', 'error');
        input?.focus();
        return;
    }
    if (state.instructorClasses.some(item => item.name.toLowerCase() === name.toLowerCase())) {
        setInstructorFeedback('Tên lớp đã tồn tại. Vui lòng chọn tên khác.', 'error');
        return;
    }
    const members = state.instructorImportMembers.length ? state.instructorImportMembers : getInstructorLearners();
    if (!members.length) {
        setInstructorFeedback('Không có KTV để thêm vào lớp.', 'error');
        return;
    }
    const newClass = { id: `class-${Date.now()}`, name, members: [...new Set(members)] };
    state.instructorClasses.push(newClass);
    state.instructorActiveClassId = newClass.id;
    state.instructorImportMembers = [];
    state.instructorImportFileName = '';
    if (input) input.value = '';
    const fileInput = document.getElementById('instructorClassFile');
    if (fileInput) fileInput.value = '';
    saveInstructorClasses();
    setInstructorFeedback(`Đã tạo lớp “${name}” với ${newClass.members.length} KTV.`, 'success');
    renderInstructorClassProgress();
}

function parseInstructorCsv(text) {
    const emails = String(text || '').match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [];
    return [...new Set(emails.map(item => item.trim().toLowerCase()))];
}

async function handleInstructorClassFile(file) {
    if (!file) return;
    state.instructorImportFileName = file.name;
    const extension = file.name.split('.').pop()?.toLowerCase();
    if (!['csv', 'txt'].includes(extension)) {
        state.instructorImportMembers = [];
        setInstructorFeedback('Bản dashboard hiện đọc trực tiếp file CSV. Với Excel, hãy lưu thành CSV trước khi nhập.', 'error');
        return;
    }
    try {
        const emails = parseInstructorCsv(await file.text());
        state.instructorImportMembers = emails;
        if (!emails.length) {
            setInstructorFeedback(`Không tìm thấy email hợp lệ trong “${file.name}”.`, 'error');
            return;
        }
        setInstructorFeedback(`Đã đọc ${emails.length} email từ “${file.name}”. Nhập tên lớp và chọn “Tạo lớp”.`, 'success');
    } catch (error) {
        state.instructorImportMembers = [];
        setInstructorFeedback('Không thể đọc file đã chọn. Vui lòng kiểm tra lại định dạng CSV.', 'error');
    }
}

function initInstructorWorkspace() {
    if (state.instructorWorkspaceBound) return;
    state.instructorWorkspaceBound = true;
    document.getElementById('instructorClassFileButton')?.addEventListener('click', () => {
        document.getElementById('instructorClassFile')?.click();
    });
    document.getElementById('instructorClassFile')?.addEventListener('change', event => {
        handleInstructorClassFile(event.target.files?.[0]);
    });
    document.getElementById('instructorClassCreate')?.addEventListener('click', createInstructorClass);
    document.getElementById('instructorClassName')?.addEventListener('keydown', event => {
        if (event.key === 'Enter') createInstructorClass();
    });
    document.getElementById('instructorClassSelect')?.addEventListener('change', event => {
        state.instructorActiveClassId = event.target.value;
        renderInstructorClassProgress();
    });
    document.getElementById('instructorDeviceSelect')?.addEventListener('change', event => {
        state.instructorSelectedDevices = [...(event.target._selectedValues || [])];
        renderInstructorClassProgress();
    });
    document.getElementById('instructorKtvSearch')?.addEventListener('input', event => {
        state.instructorSearchKtv = event.target.value;
        window.clearTimeout(instructorSearchTimer);
        instructorSearchTimer = window.setTimeout(renderInstructorClassProgress, 160);
    });
    document.getElementById('instructorCompletionFilter')?.addEventListener('change', event => {
        state.instructorCompletionFilter = event.target.value;
        renderInstructorClassProgress();
    });
    document.getElementById('instructorProgressFilterReset')?.addEventListener('click', () => {
        state.instructorSearchKtv = '';
        state.instructorCompletionFilter = 'all';
        const selectedClass = state.instructorClasses.find(item => item.id === state.instructorActiveClassId);
        state.instructorSelectedDevices = getInstructorDeviceGroups(selectedClass).map(item => item.device);
        renderInstructorClassProgress();
        document.getElementById('instructorKtvSearch')?.focus();
    });
    document.getElementById('instructorClassDelete')?.addEventListener('click', async () => {
        const selectedClass = state.instructorClasses.find(item => item.id === state.instructorActiveClassId);
        if (!selectedClass) return;
        const confirmed = await showConfirmDialog({
            title: 'Xóa lớp thực hành',
            message: `Bạn có chắc muốn xóa lớp “${selectedClass.name}”?`,
            confirmText: 'Xóa lớp',
            tone: 'danger',
        });
        if (!confirmed) return;
        state.instructorClasses = state.instructorClasses.filter(item => item.id !== selectedClass.id);
        state.instructorActiveClassId = state.instructorClasses[0]?.id || '';
        saveInstructorClasses();
        setInstructorFeedback(`Đã xóa lớp “${selectedClass.name}”.`, 'success');
        renderInstructorClassProgress();
    });
}

/* ============================================================
   Báo cáo Ma trận Thực hành KTV theo Lớp học
   ============================================================ */

function getClassMatrixData() {
    initializeInstructorClasses();

    let classes = state.instructorClasses || [];
    if (!classes.length) classes = getDatabaseInstructorClasses();
    const allClassLearners = state.assignmentsLoaded
        ? [...new Set(classes.flatMap(item => item.members || []))]
        : getInstructorLearners();

    if (!state.classMatrixSelectedClass) state.classMatrixSelectedClass = 'all';

    let selectedClass = classes.find(c => c.id === state.classMatrixSelectedClass) || null;
    if (!selectedClass && state.classMatrixSelectedClass !== 'all' && classes.length) {
        selectedClass = classes[0];
        state.classMatrixSelectedClass = selectedClass.id;
    }
    const learners = selectedClass ? (selectedClass.members || []) : allClassLearners;

    // A class drill-down must follow its current assignment scope. The overview
    // still needs the active catalog so it can aggregate every class/device.
    const allGroups = selectedClass
        ? getInstructorDeviceGroups(selectedClass)
        : getInstructorDeviceGroups(null, { includeAllActive: true });
    const availableDevices = allGroups.map(group => group.device);
    const selectedDeviceNames = state.classMatrixSelectedDevices === null
        ? [...availableDevices]
        : state.classMatrixSelectedDevices.filter(device => availableDevices.includes(device));
    if (state.classMatrixSelectedDevices !== null) state.classMatrixSelectedDevices = selectedDeviceNames;
    const selectedGroups = allGroups.filter(group =>
        selectedDeviceNames.includes(group.device) && group.labs.length
    );

    const columns = selectedGroups.flatMap((group, groupIndex) => (group.labs || []).map((lab, labIndex) => ({
        device: group.device,
        lab,
        groupIndex,
        isFirst: labIndex === 0,
        isLast: labIndex === group.labs.length - 1
    })));
    const mappedLearners = learners.map(email => {
        const tech = technicianByIdentity.get(String(email).toLowerCase());
        const name = tech?.displayName || getLearnerName(email) || email;
        const code = tech?.employeeId || '';
        const region = tech?.dashboardRegion || getLearnerRegion(email) || '';
        const classCode = tech?.classCode || selectedClass?.code || '';
        const className = tech?.className || selectedClass?.name || '';
        return { email, tech, name, code, region, classCode, className };
    });

    const availableKtvIds = new Set(mappedLearners.map(learner => learner.email));
    if (state.classMatrixSelectedKtvs instanceof Set) {
        state.classMatrixSelectedKtvs = new Set(
            [...state.classMatrixSelectedKtvs].filter(email => availableKtvIds.has(email))
        );
    }
    const searchedLearners = state.classMatrixSelectedKtvs === null
        ? mappedLearners
        : mappedLearners.filter(learner => state.classMatrixSelectedKtvs.has(learner.email));

    const sessionsByCell = new Map();
    const completedAssignmentCells = new Set();
    sessions.forEach(s => {
        if (s.mode !== 'Thực hành' && s.mode !== 'practice') return;
        const learnerKey = String(s.learner || '').toLowerCase();
        const cellKey = `${learnerKey}\u001f${s.device}\u001f${s.lab}`;
        if (!sessionsByCell.has(cellKey)) sessionsByCell.set(cellKey, []);
        sessionsByCell.get(cellKey).push(s);
        if (isCompletionEvidenceSession(s)) {
            (s.assignmentClassCodes || []).forEach(classCode => {
                completedAssignmentCells.add(`${classCode}\u001f${cellKey}`);
            });
        }
    });
    const classSessionsForCell = (classCode, learner, device, lab) => (
        sessionsByCell.get(`${String(learner).toLowerCase()}\u001f${device}\u001f${lab}`) || []
    ).filter(session => session.assignmentClassCodes.includes(classCode));
    const assignmentHasCompletionEvidence = assignment => Boolean(assignment?.completed) || completedAssignmentCells.has(
        `${assignment.classCode}\u001f${String(assignment.learner).toLowerCase()}\u001f${assignment.device}\u001f${assignment.lab}`
    );

    const activeDeviceNames = new Set(allGroups.map(group => group.device));
    const assignmentsByClass = new Map();
    const assignmentByCell = new Map();
    trainingAssignments.forEach(assignment => {
        if (!assignment.classCode || !activeDeviceNames.has(assignment.device)) return;
        if (!assignmentsByClass.has(assignment.classCode)) assignmentsByClass.set(assignment.classCode, []);
        assignmentsByClass.get(assignment.classCode).push(assignment);
        assignmentByCell.set(
            `${assignment.classCode}\u001f${String(assignment.learner).toLowerCase()}\u001f${assignment.device}\u001f${assignment.lab}`,
            assignment
        );
    });

    const selectedClassAssignments = selectedClass ? (assignmentsByClass.get(selectedClass.code) || []) : [];
    const selectedAssignmentsByLearner = new Map();
    selectedClassAssignments.forEach(assignment => {
        const learner = String(assignment.learner).toLowerCase();
        if (!selectedAssignmentsByLearner.has(learner)) selectedAssignmentsByLearner.set(learner, new Map());
        selectedAssignmentsByLearner.get(learner).set(`${assignment.device}\u001f${assignment.lab}`, assignment);
    });

    const candidateRows = searchedLearners.map(l => {
        const learnerKey = l.email.toLowerCase();
        let ktvCompleted = 0;
        let ktvAssigned = 0;
        let ktvAttempts = 0;

        const cells = columns.map(col => {
            const labSessions = selectedClass
                ? classSessionsForCell(selectedClass.code, learnerKey, col.device, col.lab)
                : [];
            const rateEligibleSessions = labSessions.filter(isRateEligiblePracticeSession);
            const assignment = selectedClass
                ? assignmentByCell.get(`${selectedClass.code}\u001f${learnerKey}\u001f${col.device}\u001f${col.lab}`)
                : null;
            const hasLifetimeCounts = assignment?.lifetimeAttemptCount !== null
                && assignment?.lifetimeAttemptCount !== undefined;
            const attempts = hasLifetimeCounts
                ? assignment.lifetimeAttemptCount
                : rateEligibleSessions.length;
            const passCount = hasLifetimeCounts
                ? assignment.lifetimePassCount
                : rateEligibleSessions.filter(session => session.isPassed === true).length;
            const isAssigned = Boolean(assignment);
            const historicalPassCount = hasLifetimeCounts
                ? assignment.lifetimeHistoricalPassCount
                : (Number(assignment?.historicalPassCount) || 0);
            const recordedAttempts = attempts + historicalPassCount;
            const assignmentCompleted = Boolean(assignment && assignmentHasCompletionEvidence(assignment));
            if (isAssigned) ktvAssigned += 1;
            if (assignmentCompleted) ktvCompleted += 1;
            ktvAttempts += recordedAttempts;

            return {
                device: col.device,
                lab: col.lab,
                assigned: isAssigned,
                completed: assignmentCompleted,
                attempts,
                passCount,
                historicalPassCount,
                recordedAttempts,
                lastSession: labSessions[labSessions.length - 1] || null
            };
        });

        const rate = ktvAssigned > 0 ? Math.round((ktvCompleted / ktvAssigned) * 100) : null;
        const allAssignments = [...(selectedAssignmentsByLearner.get(learnerKey)?.values() || [])];
        const allAssignedCount = allAssignments.length;
        const allCompletedCount = allAssignments.filter(assignmentHasCompletionEvidence).length;

        return {
            ...l,
            cells,
            completed: ktvCompleted,
            assigned: ktvAssigned,
            allCompleted: allCompletedCount,
            allAssigned: allAssignedCount,
            fullyCompleted: allAssignedCount > 0 && allCompletedCount === allAssignedCount,
            attempts: ktvAttempts,
            rate,
            progressKey: `${ktvCompleted}/${ktvAssigned}`
        };
    });

    const progressOptions = [...new Map(candidateRows.map(row => [row.progressKey, {
        value: row.progressKey,
        completed: row.completed,
        assigned: row.assigned
    }])).values()].sort((left, right) =>
        right.completed - left.completed || right.assigned - left.assigned
    );
    const validProgressValues = new Set(progressOptions.map(option => option.value));
    if (state.classMatrixProgressFilter instanceof Set) {
        state.classMatrixProgressFilter = new Set(
            [...state.classMatrixProgressFilter].filter(value => validProgressValues.has(value))
        );
    }
    let rows = state.classMatrixProgressFilter === null
        ? candidateRows
        : candidateRows.filter(row => state.classMatrixProgressFilter.has(row.progressKey));

    const sortKey = state.classMatrixPersonnelSort;
    const sortDir = state.classMatrixPersonnelSortDirection === 'asc' ? 1 : -1;
    const sortByRate = sortKey === 'completion_rate_asc';
    rows = [...rows].sort((left, right) => {
        let cmp;
        if (sortByRate) {
            cmp = (left.rate ?? -1) - (right.rate ?? -1);
        } else if (sortKey === 'code_asc') {
            cmp = formatClassEmployeeId(left.code).localeCompare(formatClassEmployeeId(right.code), 'vi', { numeric: true });
        } else {
            cmp = left.name.localeCompare(right.name, 'vi');
        }
        if (cmp === 0) cmp = left.name.localeCompare(right.name, 'vi');
        return cmp * sortDir;
    });

    const labStats = new Map(columns.map(col => [
        `${col.device}\u001f${col.lab}`,
        { assigned: 0, completed: 0, passes: 0, attempts: 0, historicalPasses: 0, recordedAttempts: 0 }
    ]));
    rows.forEach(row => row.cells.forEach(cell => {
        const stat = labStats.get(`${cell.device}\u001f${cell.lab}`);
        if (!stat) return;
        if (cell.assigned) stat.assigned += 1;
        if (cell.completed) stat.completed += 1;
        stat.passes += cell.passCount;
        stat.attempts += cell.attempts;
        stat.historicalPasses += cell.historicalPassCount;
        stat.recordedAttempts += cell.recordedAttempts;
    }));

    const totalClassAttempts = rows.reduce((sum, row) => sum + row.attempts, 0);
    const totalAssignedAll = rows.reduce((s, r) => s + r.assigned, 0);
    const totalCompletedAll = rows.reduce((s, r) => s + r.completed, 0);
    const assignmentCompletionRate = totalAssignedAll
        ? Math.round((totalCompletedAll / totalAssignedAll) * 100)
        : 0;
    const fullyCompletedPeople = rows.filter(row => row.fullyCompleted).length;
    let overallRate = rows.length ? Math.round((fullyCompletedPeople / rows.length) * 100) : 0;

    const availableClassIds = new Set(classes.map(item => item.id));
    if (state.classOverviewSelectedClasses instanceof Set) {
        state.classOverviewSelectedClasses = new Set(
            [...state.classOverviewSelectedClasses].filter(classId => availableClassIds.has(classId))
        );
    }
    let summaryRows = classes
        .filter(item => state.classOverviewSelectedClasses === null || state.classOverviewSelectedClasses.has(item.id))
        .map(item => {
            const members = [...new Set(item.members || [])];
            const classAssignments = assignmentsByClass.get(item.code) || [];
            const progressByMember = new Map(members.map(email => [String(email).toLowerCase(), new Map()]));
            classAssignments.forEach(assignment => {
                const learner = String(assignment.learner).toLowerCase();
                if (!progressByMember.has(learner)) return;
                progressByMember.get(learner).set(`${assignment.device}\u001f${assignment.lab}`, assignment);
            });
            const fullyCompletedCount = [...progressByMember.values()].filter(progress => {
                const assignments = [...progress.values()];
                return assignments.length > 0 && assignments.every(assignmentHasCompletionEvidence);
            }).length;
            const assignedDevices = new Set(classAssignments.map(assignment => assignment.device));
            const attempts = classAssignments.reduce((sum, assignment) => {
                const gradedAttempts = assignment.lifetimeAttemptCount === null
                    ? 0
                    : assignment.lifetimeAttemptCount;
                const historicalPasses = assignment.lifetimeHistoricalPassCount === null
                    ? assignment.historicalPassCount
                    : assignment.lifetimeHistoricalPassCount;
                return sum + gradedAttempts + historicalPasses;
            }, 0);
            return {
                ...item,
                memberCount: members.length,
                deviceCount: assignedDevices.size,
                fullyCompletedCount,
                attempts,
                rate: members.length ? Math.round((fullyCompletedCount / members.length) * 100) : null
            };
        });
    const overviewSortKey = state.classOverviewSort;
    const overviewSortDirection = state.classOverviewSortDirection === 'asc' ? 1 : -1;
    summaryRows = [...summaryRows].sort((left, right) => {
        if (overviewSortKey === 'name') return left.name.localeCompare(right.name, 'vi') * overviewSortDirection;
        const leftValue = Number(left[overviewSortKey]) || 0;
        const rightValue = Number(right[overviewSortKey]) || 0;
        return (leftValue - rightValue) * overviewSortDirection || left.name.localeCompare(right.name, 'vi');
    });

    const scopedClasses = selectedClass ? [selectedClass] : classes;
    const scopedMembers = selectedClass
        ? rows.map(row => String(row.email).toLowerCase())
        : [...new Set(scopedClasses.flatMap(item => item.members || []).map(email => String(email).toLowerCase()))];
    const scopedClassCodes = new Set(scopedClasses.map(item => item.code));
    const scopedAssignments = [...assignmentsByClass.entries()]
        .filter(([classCode]) => scopedClassCodes.has(classCode))
        .flatMap(([, classAssignments]) => classAssignments);
    const deviceStats = allGroups.map(group => {
        const deviceAssignments = scopedAssignments.filter(assignment => assignment.device === group.device);
        const progressByMember = new Map(scopedMembers.map(email => [email, []]));
        deviceAssignments.forEach(assignment => {
            const learnerAssignments = progressByMember.get(String(assignment.learner).toLowerCase());
            if (learnerAssignments) learnerAssignments.push(assignment);
        });
        const completedPeople = [...progressByMember.values()].filter(assignments =>
            assignments.length > 0 && assignments.every(assignmentHasCompletionEvidence)
        ).length;
        return {
            device: group.device,
            assignedLabs: new Set(deviceAssignments.map(assignment => assignment.lab)).size,
            completedPeople,
            totalPeople: progressByMember.size
        };
    });

    if (!selectedClass) {
        const totalPeople = summaryRows.reduce((sum, row) => sum + row.memberCount, 0);
        const completedPeople = summaryRows.reduce((sum, row) => sum + row.fullyCompletedCount, 0);
        overallRate = totalPeople ? Math.round((completedPeople / totalPeople) * 100) : 0;
    }

    return {
        classes,
        selectedClass,
        allGroups,
        selectedGroups,
        selectedDeviceNames,
        columns,
        ktvOptions: mappedLearners,
        rows,
        filteredCount: rows.length,
        totalKtv: mappedLearners.length,
        allLearnersCount: allClassLearners.length,
        totalSessions: totalClassAttempts,
        totalAssignedAll,
        totalCompletedAll,
        assignmentCompletionRate,
        overallRate,
        fullyCompletedPeople,
        labStats,
        progressOptions,
        deviceStats,
        summaryRows,
        isOverview: state.classMatrixSelectedClass === 'all'
    };
}

function selectClassMatrixClass(classId) {
    state.classMatrixKtvSearch = '';
    state.classMatrixSelectedKtvs = null;
    state.classMatrixProgressFilter = null;
    state.classMatrixSelectedClass = classId;
    state.classMatrixSelectedDevices = null;
    renderClassMatrixReport();
    if (classId !== 'all') focusClassMatrixDetail();
}

function focusClassMatrixDetail() {
    window.requestAnimationFrame(() => {
        const card = document.getElementById('classDetailCard');
        const title = document.getElementById('classMatrixTableTitle');
        if (!card || card.hidden) return;
        title?.focus({ preventScroll: true });
        const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        card.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    });
}

function focusClassMatrixTable() {
    window.requestAnimationFrame(() => {
        const tableScroll = document.getElementById('classMatrixScroll');
        if (!tableScroll || tableScroll.hidden) return;
        const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        tableScroll.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
        tableScroll.focus({ preventScroll: true });
    });
}

function formatClassEmployeeId(value) {
    const code = String(value || '').trim();
    if (/^\d+$/.test(code)) return code.padStart(8, '0').slice(-8);
    return code.slice(0, 8);
}

function getClassRateLevel(rate) {
    if (rate === null || rate === undefined) return 'zero';
    if (rate >= 80) return 'high';
    if (rate >= 50) return 'medium';
    return 'low';
}

function renderClassOverview(data) {
    const head = document.getElementById('classOverviewHead');
    const body = document.getElementById('classOverviewBody');
    const foot = document.getElementById('classOverviewFoot');
    const scroll = document.getElementById('classOverviewScroll');
    const empty = document.getElementById('classOverviewEmpty');
    if (!head || !body || !foot) return;

    const classFilterSearch = state.classOverviewSearch.trim().toLocaleLowerCase('vi');
    const selectedClassIds = state.classOverviewSelectedClasses;
    const classFilterOptions = [...data.classes]
        .sort((left, right) => left.name.localeCompare(right.name, 'vi'))
        .map(item => {
            const searchText = `${item.name} ${item.code || ''}`.toLocaleLowerCase('vi');
            return `<label class="popover-option" ${classFilterSearch && !searchText.includes(classFilterSearch) ? 'hidden' : ''}>
                <input type="checkbox" value="${escapeHTML(item.id)}" ${selectedClassIds === null || selectedClassIds.has(item.id) ? 'checked' : ''}>
                <span><strong>${escapeHTML(item.name)}</strong>${item.code ? `<small>${escapeHTML(item.code)}</small>` : ''}</span>
            </label>`;
        }).join('');

    const sortHeader = (label, key) => {
        const active = state.classOverviewSort === key;
        const mark = active ? (state.classOverviewSortDirection === 'asc' ? '↑' : '↓') : '↕';
        return `<button type="button" class="class-overview-sort ${active ? 'is-sorted' : ''}" data-class-overview-sort="${key}">
            ${label}<span aria-hidden="true">${mark}</span>
        </button>`;
    };
    head.innerHTML = `<tr>
        <th scope="col" aria-sort="${state.classOverviewSort === 'name' ? (state.classOverviewSortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}">
            <div class="class-overview-head-wrap">
                ${sortHeader('Lớp học', 'name')}
                <div class="ktv-header-filter ${state.classOverviewSelectedClasses !== null ? 'has-value' : ''}" id="classOverviewFilterWrapper">
                    <button type="button" class="popover-trigger-btn" id="classOverviewFilterTrigger" aria-label="Lọc theo tên hoặc mã lớp" aria-expanded="false"></button>
                    <div class="popover-dropdown header-filter-menu class-column-filter" role="dialog" aria-label="Lọc lớp học">
                        <div class="header-filter-command-row">
                            <button type="button" id="classOverviewFilterAll">Chọn tất cả</button>
                            <button type="button" id="classOverviewFilterNone">Bỏ chọn</button>
                        </div>
                        <input type="search" class="popover-search" id="classOverviewFilterInput" value="${escapeHTML(state.classOverviewSearch)}" placeholder="Tìm tên hoặc mã lớp..." autocomplete="off" aria-label="Tìm lớp học">
                        <div class="popover-options class-checklist-options" id="classOverviewFilterOptions">${classFilterOptions || '<span class="popover-empty">Chưa có lớp học.</span>'}</div>
                        <div class="popover-footer header-filter-footer">
                            <button type="button" class="popover-btn-clear" id="classOverviewFilterClear">Xóa lọc</button>
                            <button type="button" class="popover-btn-apply header-filter-apply" id="classOverviewFilterApply">Áp dụng</button>
                        </div>
                    </div>
                </div>
            </div>
        </th>
        <th scope="col">${sortHeader('Số KTV', 'memberCount')}</th>
        <th scope="col">${sortHeader('Thiết bị đã giao', 'deviceCount')}</th>
        <th scope="col">${sortHeader('Lượt thực hành ghi nhận', 'attempts')}</th>
        <th scope="col">${sortHeader('KTV hoàn thành', 'fullyCompletedCount')}</th>
        <th scope="col">${sortHeader('Tỷ lệ hoàn thành', 'rate')}</th>
        <th scope="col"><span class="sr-only">Thao tác</span></th>
    </tr>`;
    bindClassOverviewControls();

    const legend = document.getElementById('classOverviewLegend');

    body.innerHTML = data.summaryRows.map(row => {
        const isSelected = row.id === state.classMatrixSelectedClass;
        return `<tr class="class-overview-row ${isSelected ? 'is-selected' : ''}" data-class-id="${escapeHTML(row.id)}">
            <th class="class-overview-name-cell" scope="row">
                <button type="button" class="class-overview-link class-overview-open" data-class-id="${escapeHTML(row.id)}" ${isSelected ? 'aria-current="true"' : ''}>
                    <strong>${escapeHTML(row.name)}</strong>
                    <span>${escapeHTML(row.code || 'Chưa có mã lớp')}</span>
                </button>
            </th>
            <td class="class-overview-number">${formatNumber.format(row.memberCount)}</td>
            <td class="class-overview-number">${formatNumber.format(row.deviceCount)}</td>
            <td class="class-overview-number">${formatNumber.format(row.attempts)}</td>
            <td class="class-overview-achieved">
                <button type="button" class="class-overview-completion class-overview-open" data-class-id="${escapeHTML(row.id)}" aria-label="Xem ${row.fullyCompletedCount} trên ${row.memberCount} KTV hoàn thành lớp ${escapeHTML(row.name)}">
                    <strong>${row.fullyCompletedCount}/${row.memberCount}</strong><span>KTV</span>
                </button>
            </td>
            <td class="class-overview-progress-cell">
                <div class="class-overview-progress is-${getClassRateLevel(row.rate)}" title="${escapeHTML(`${row.fullyCompletedCount}/${row.memberCount} KTV hoàn thành tất cả bài được giao`)}">
                    <div class="class-overview-progress-track" aria-hidden="true"><span style="width:${row.rate || 0}%"></span></div>
                    <strong>${row.rate === null ? '—' : `${row.rate}%`}</strong>
                </div>
            </td>
            <td class="class-overview-action-cell">
                <button type="button" class="class-overview-action class-overview-open" data-class-id="${escapeHTML(row.id)}" ${isSelected ? 'aria-current="true"' : ''}>
                    ${isSelected ? 'Đang xem' : 'Xem chi tiết'}<span aria-hidden="true">→</span>
                </button>
            </td>
        </tr>`;
    }).join('');

    const classPeople = data.summaryRows.reduce((sum, row) => sum + row.memberCount, 0);
    const assignedDeviceCount = data.summaryRows.reduce((sum, row) => sum + row.deviceCount, 0);
    const totalAttempts = data.summaryRows.reduce((sum, row) => sum + row.attempts, 0);
    const completedPeople = data.summaryRows.reduce((sum, row) => sum + row.fullyCompletedCount, 0);
    const overallRate = classPeople ? Math.round((completedPeople / classPeople) * 100) : null;
    foot.innerHTML = `<tr>
        <th scope="row">Tổng</th>
        <td>${formatNumber.format(classPeople)}</td>
        <td>${formatNumber.format(assignedDeviceCount)}</td>
        <td>${formatNumber.format(totalAttempts)}</td>
        <td><strong>${completedPeople}/${classPeople}</strong></td>
        <td class="class-overview-rate-total is-${getClassRateLevel(overallRate)}"><strong>${overallRate === null ? '—' : `${overallRate}%`}</strong></td>
        <td></td>
    </tr>`;

    const hasRows = data.summaryRows.length > 0;
    const isClassLoading = !hasRows && (state.assignmentsLoading || state.technicianCatalogLoading) && !state.assignmentsLoaded;
    if (scroll) scroll.hidden = !hasRows;
    if (legend) legend.hidden = !hasRows;
    if (empty) {
        empty.hidden = hasRows;
        empty.textContent = isClassLoading
            ? 'Đang tải danh sách và tiến độ các lớp…'
            : (state.classOverviewSelectedClasses !== null
                ? 'Không có lớp nào thuộc bộ lọc đã chọn.'
                : 'Chưa có lớp học để tổng hợp.');
    }
    body.querySelectorAll('.class-overview-open').forEach(element => {
        element.addEventListener('click', () => {
            selectClassMatrixClass(element.dataset.classId);
        });
    });
}

function snapshotClassHeaderFilterDraft(wrapper) {
    const dropdown = wrapper?._floatingDropdown || wrapper?.querySelector('.popover-dropdown');
    if (!dropdown) return;
    wrapper._classFilterSnapshot = new Map(
        [...dropdown.querySelectorAll('input[type="checkbox"]')]
            .map(checkbox => [checkbox, checkbox.checked])
    );
}

function restoreClassHeaderFilterDraft(wrapper) {
    if (!wrapper?._classFilterSnapshot) return;
    wrapper._classFilterSnapshot.forEach((checked, checkbox) => {
        if (checkbox.isConnected) checkbox.checked = checked;
    });
    wrapper._classFilterSnapshot = null;
}

function closeClassHeaderPopovers(except = null) {
    document.querySelectorAll('#classMatrix .ktv-header-filter.open').forEach(wrapper => {
        if (wrapper === except) return;
        const dropdown = wrapper._floatingDropdown || wrapper.querySelector('.popover-dropdown');
        restoreClassHeaderFilterDraft(wrapper);
        wrapper.classList.remove('open');
        wrapper.querySelector('[aria-expanded]')?.setAttribute('aria-expanded', 'false');
        dropdown?.classList.remove('open', 'class-header-filter-floating');
        dropdown?.removeAttribute('style');
        if (dropdown && wrapper.isConnected && dropdown.parentElement !== wrapper) wrapper.appendChild(dropdown);
    });
}

function positionClassHeaderPopover(wrapper, trigger) {
    const dropdown = wrapper?._floatingDropdown || wrapper?.querySelector('.popover-dropdown');
    if (!dropdown || !trigger) return;
    wrapper._floatingDropdown = dropdown;
    const triggerRect = trigger.getBoundingClientRect();
    if (triggerRect.bottom < 0 || triggerRect.top > window.innerHeight) {
        closeClassHeaderPopovers();
        return;
    }
    dropdown.classList.add('class-header-filter-floating', 'open');
    dropdown.style.visibility = 'hidden';
    if (dropdown.parentElement !== document.body) document.body.appendChild(dropdown);
    const dropdownRect = dropdown.getBoundingClientRect();
    const width = dropdownRect.width || 230;
    const height = dropdownRect.height || 180;
    const left = Math.max(8, Math.min(triggerRect.left, window.innerWidth - width - 8));
    const below = triggerRect.bottom + 6;
    const top = below + height <= window.innerHeight - 8
        ? below
        : Math.max(8, triggerRect.top - height - 6);
    dropdown.style.left = `${left}px`;
    dropdown.style.top = `${top}px`;
    dropdown.style.visibility = 'visible';
}

function toggleClassHeaderPopover(wrapper, trigger) {
    const shouldOpen = !wrapper.classList.contains('open');
    closeClassHeaderPopovers(shouldOpen ? wrapper : null);
    wrapper.classList.toggle('open', shouldOpen);
    trigger.setAttribute('aria-expanded', String(shouldOpen));
    if (shouldOpen) {
        snapshotClassHeaderFilterDraft(wrapper);
        positionClassHeaderPopover(wrapper, trigger);
        const dropdown = wrapper._floatingDropdown;
        window.requestAnimationFrame(() => dropdown?.querySelector('input, [role="menuitem"]')?.focus({ preventScroll: true }));
    }
}

function ensureClassPopoverDismissal() {
    if (window._classPopoverDismissalBound) return;
    window._classPopoverDismissalBound = true;
    document.addEventListener('click', event => {
        document.querySelectorAll('#classMatrix .ktv-header-filter.open').forEach(wrapper => {
            if (!wrapper.contains(event.target)) closeClassHeaderPopovers();
        });
    });
    let classPopoverRaf = 0;
    const refreshOpenPopover = event => {
        if (event?.target instanceof Element && event.target.closest('.class-header-filter-floating')) return;
        if (classPopoverRaf) return;
        classPopoverRaf = requestAnimationFrame(() => {
            classPopoverRaf = 0;
            document.querySelectorAll('#classMatrix .ktv-header-filter.open').forEach(wrapper => {
                const trigger = wrapper.querySelector('[aria-expanded]');
                if (trigger) positionClassHeaderPopover(wrapper, trigger);
            });
        });
    };
    window.addEventListener('resize', refreshOpenPopover, { passive: true });
    document.addEventListener('scroll', refreshOpenPopover, { capture: true, passive: true });
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape') closeClassHeaderPopovers();
    });
}

function bindClassChecklistFilter({
    wrapperId,
    triggerId,
    inputId,
    optionsId,
    applyId,
    clearId,
    selectAllId,
    selectNoneId,
    selectionStateKey,
    searchStateKey
}) {
    const wrapper = document.getElementById(wrapperId);
    const trigger = document.getElementById(triggerId);
    const input = document.getElementById(inputId);
    const options = document.getElementById(optionsId);
    const apply = document.getElementById(applyId);
    const clear = document.getElementById(clearId);
    const selectAll = document.getElementById(selectAllId);
    const selectNone = document.getElementById(selectNoneId);
    if (!wrapper || !trigger || !input || !options) return;
    ensureClassPopoverDismissal();
    trigger.addEventListener('click', event => {
        event.stopPropagation();
        if (!wrapper.classList.contains('open')) syncChecklistDraft();
        toggleClassHeaderPopover(wrapper, trigger);
    });
    wrapper.querySelector('.popover-dropdown')?.addEventListener('click', event => event.stopPropagation());
    const filterVisibleOptions = () => {
        const keyword = input.value.trim().toLocaleLowerCase('vi');
        options.querySelectorAll('.popover-option').forEach(option => {
            option.hidden = Boolean(keyword && !option.textContent.toLocaleLowerCase('vi').includes(keyword));
        });
    };
    input.addEventListener('input', () => {
        filterVisibleOptions();
    });
    const syncChecklistDraft = () => {
        const selectedValues = state[selectionStateKey];
        input.value = state[searchStateKey] || '';
        options.querySelectorAll('input[type="checkbox"]').forEach(checkbox => {
            checkbox.checked = selectedValues === null || selectedValues.has(checkbox.value);
        });
        filterVisibleOptions();
    };
    const setVisibleOptions = checked => {
        options.querySelectorAll('.popover-option:not([hidden]) input[type="checkbox"]').forEach(checkbox => {
            checkbox.checked = checked;
        });
    };
    selectAll?.addEventListener('click', () => setVisibleOptions(true));
    selectNone?.addEventListener('click', () => setVisibleOptions(false));
    const applyFilter = () => {
        const checkboxes = [...options.querySelectorAll('input[type="checkbox"]')];
        const checkedValues = checkboxes.filter(checkbox => checkbox.checked).map(checkbox => checkbox.value);
        state[selectionStateKey] = checkedValues.length === checkboxes.length
            ? null
            : new Set(checkedValues);
        state[searchStateKey] = input.value;
        closeClassHeaderPopovers();
        renderClassMatrixReport();
    };
    apply?.addEventListener('click', applyFilter);
    input.addEventListener('keydown', event => {
        if (event.key === 'Enter') {
            event.preventDefault();
            applyFilter();
        }
    });
    clear?.addEventListener('click', event => {
        event.preventDefault();
        input.value = '';
        options.querySelectorAll('.popover-option').forEach(option => { option.hidden = false; });
        options.querySelectorAll('input[type="checkbox"]').forEach(checkbox => { checkbox.checked = true; });
        input.focus({ preventScroll: true });
    });
}

function bindClassOverviewControls() {
    document.querySelectorAll('[data-class-overview-sort]').forEach(button => {
        const active = state.classOverviewSort === button.dataset.classOverviewSort;
        button.closest('th')?.setAttribute('aria-sort', active
            ? (state.classOverviewSortDirection === 'asc' ? 'ascending' : 'descending')
            : 'none');
        button.addEventListener('click', () => {
            const key = button.dataset.classOverviewSort;
            if (state.classOverviewSort === key) {
                state.classOverviewSortDirection = state.classOverviewSortDirection === 'asc' ? 'desc' : 'asc';
            } else {
                state.classOverviewSort = key;
                state.classOverviewSortDirection = key === 'name' ? 'asc' : 'desc';
            }
            renderClassMatrixReport();
        });
    });
    bindClassChecklistFilter({
        wrapperId: 'classOverviewFilterWrapper',
        triggerId: 'classOverviewFilterTrigger',
        inputId: 'classOverviewFilterInput',
        optionsId: 'classOverviewFilterOptions',
        applyId: 'classOverviewFilterApply',
        clearId: 'classOverviewFilterClear',
        selectAllId: 'classOverviewFilterAll',
        selectNoneId: 'classOverviewFilterNone',
        selectionStateKey: 'classOverviewSelectedClasses',
        searchStateKey: 'classOverviewSearch'
    });
}

function bindClassKtvFilterMenu() {
    bindClassChecklistFilter({
        wrapperId: 'classKtvFilterWrapper',
        triggerId: 'classKtvFilterTrigger',
        inputId: 'classKtvFilterInput',
        optionsId: 'classKtvFilterOptions',
        applyId: 'classKtvFilterApply',
        clearId: 'classKtvFilterClear',
        selectAllId: 'classKtvFilterAll',
        selectNoneId: 'classKtvFilterNone',
        selectionStateKey: 'classMatrixSelectedKtvs',
        searchStateKey: 'classMatrixKtvSearch'
    });
}

function renderClassMatrixReport() {
    closeClassHeaderPopovers();
    const head = document.getElementById('classMatrixHead');
    const body = document.getElementById('classMatrixBody');
    const foot = document.getElementById('classMatrixFoot');
    const emptyEl = document.getElementById('classMatrixEmpty');
    const scrollEl = document.getElementById('classMatrixScroll');
    const overviewCard = document.getElementById('classOverviewCard');
    const detailCard = document.getElementById('classDetailCard');
    const deviceProgressList = document.getElementById('classDeviceProgressList');
    if (!head || !body || !foot) return;

    const data = getClassMatrixData();
    if (overviewCard) overviewCard.hidden = false;
    if (detailCard) detailCard.hidden = data.isOverview;

    const deviceStatSearch = document.getElementById('classDeviceStatSearch');
    if (deviceStatSearch && deviceStatSearch.value !== state.classMatrixDeviceStatSearch) {
        deviceStatSearch.value = state.classMatrixDeviceStatSearch;
    }
    const deviceSortLabels = {
        completed_desc: 'Hoàn thành nhiều nhất',
        rate_desc: 'Tỷ lệ cao nhất',
        name_asc: 'Tên thiết bị A–Z'
    };
    const deviceSortLabel = document.getElementById('classDeviceStatSortLabel');
    if (deviceSortLabel) deviceSortLabel.textContent = deviceSortLabels[state.classMatrixDeviceStatSort] || deviceSortLabels.completed_desc;
    document.querySelectorAll('[data-device-stat-sort]').forEach(option => {
        option.classList.toggle('is-selected', option.dataset.deviceStatSort === state.classMatrixDeviceStatSort);
    });
    const deviceReset = document.getElementById('classDeviceReset');
    if (deviceReset) deviceReset.hidden = data.selectedDeviceNames.length === data.allGroups.length;

    const isClassMatrixLoading = !state.assignmentsLoaded
        && (state.assignmentsLoading || state.technicianCatalogLoading);
    if (deviceProgressList) {
        const deviceSearch = state.classMatrixDeviceStatSearch.trim().toLocaleLowerCase('vi');
        const visibleDeviceStats = data.deviceStats
            .filter(item => item.assignedLabs > 0 && (!deviceSearch || item.device.toLocaleLowerCase('vi').includes(deviceSearch)))
            .sort((left, right) => {
                if (state.classMatrixDeviceStatSort === 'name_asc') return left.device.localeCompare(right.device, 'vi');
                if (state.classMatrixDeviceStatSort === 'rate_desc') {
                    const leftRate = left.totalPeople ? left.completedPeople / left.totalPeople : -1;
                    const rightRate = right.totalPeople ? right.completedPeople / right.totalPeople : -1;
                    return rightRate - leftRate || left.device.localeCompare(right.device, 'vi');
                }
                return right.completedPeople - left.completedPeople || left.device.localeCompare(right.device, 'vi');
            });
        deviceProgressList.innerHTML = visibleDeviceStats.map(item => `
            <button type="button" class="class-device-progress-item ${data.selectedDeviceNames.length === 1 && data.selectedDeviceNames[0] === item.device ? 'is-selected' : ''}"
                data-class-device-stat="${escapeHTML(item.device)}" ${data.isOverview ? 'disabled' : ''}
                aria-label="${escapeHTML(`${item.device}: ${item.completedPeople} trên ${item.totalPeople} KTV hoàn thành. ${data.isOverview ? 'Chọn lớp trước khi xem chi tiết.' : 'Lọc bảng nhân sự theo thiết bị này.'}`)}"
                title="${escapeHTML(`${item.completedPeople}/${item.totalPeople} KTV hoàn thành toàn bộ ${item.assignedLabs} bài được giao trên ${item.device}`)}">
                <span>${escapeHTML(item.device)}</span>
                <strong>${item.completedPeople}/${item.totalPeople}</strong>
                <small>${item.assignedLabs} bài được giao</small>
            </button>
        `).join('') || (isClassMatrixLoading
            ? '<span class="class-device-progress-empty">Đang tải dữ liệu thiết bị theo lớp…</span>'
            : '<span class="class-device-progress-empty">Không có thiết bị phù hợp trong phạm vi lớp.</span>');
        deviceProgressList.querySelectorAll('[data-class-device-stat]').forEach(button => {
            button.addEventListener('click', () => {
                const device = button.dataset.classDeviceStat;
                state.classMatrixSelectedDevices = [device];
                renderClassMatrixReport();
                focusClassMatrixTable();
            });
        });
    }

    // Update the two interactive completion insights.
    const setEl = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.textContent = val;
    };
    const personnelTotal = data.isOverview
        ? data.summaryRows.reduce((sum, row) => sum + row.memberCount, 0)
        : data.filteredCount;
    const personnelCompleted = data.isOverview
        ? data.summaryRows.reduce((sum, row) => sum + row.fullyCompletedCount, 0)
        : data.fullyCompletedPeople;
    const personnelRate = personnelTotal ? Math.round((personnelCompleted / personnelTotal) * 100) : 0;
    setEl('classPersonnelCompleted', isClassMatrixLoading && !personnelTotal ? '…' : `${personnelCompleted}/${personnelTotal}`);
    setEl('classPersonnelRate', isClassMatrixLoading && !personnelTotal ? '…' : `${personnelRate}%`);
    setEl('classPersonnelScope', isClassMatrixLoading && !personnelTotal ? 'Đang tải dữ liệu lớp…' : (data.selectedClass?.name || 'Tất cả lớp'));
    const personnelSummary = document.getElementById('classPersonnelSummaryOpen');
    if (personnelSummary) personnelSummary.setAttribute(
        'aria-label',
        `${personnelCompleted} trên ${personnelTotal} KTV hoàn thành tất cả bài được giao. ${data.isOverview ? 'Chuyển đến bảng chọn lớp.' : 'Xem chi tiết nhân sự.'}`
    );
    const personnelProgress = document.getElementById('classPersonnelProgress');
    if (personnelProgress) personnelProgress.style.width = `${personnelRate}%`;
    renderClassOverview(data);
    if (data.isOverview) return;

    // Title
    const titleEl = document.getElementById('classMatrixTableTitle');
    if (titleEl) {
        const className = data.selectedClass?.name || 'Tất cả lớp học';
        titleEl.textContent = `Chi tiết lớp — ${className}`;
    }

    if (!data.totalKtv) {
        head.innerHTML = '';
        body.innerHTML = '';
        foot.innerHTML = '';
        if (scrollEl) scrollEl.hidden = true;
        if (emptyEl) {
            emptyEl.hidden = false;
            emptyEl.textContent = 'Chưa có KTV trong lớp này.';
        }
        return;
    }

    if (scrollEl) scrollEl.hidden = false;
    if (emptyEl) {
        emptyEl.hidden = data.rows.length > 0;
        emptyEl.textContent = state.classMatrixSelectedKtvs !== null
            ? 'Không có KTV nào thuộc bộ lọc đã chọn.'
            : state.classMatrixProgressFilter !== null
            ? 'Không có nhân sự phù hợp với mức tiến độ đã chọn.'
            : 'Không có dữ liệu phù hợp.';
    }

    const ktvFilterSearch = state.classMatrixKtvSearch.trim().toLocaleLowerCase('vi');
    const selectedKtvIds = state.classMatrixSelectedKtvs;
    const ktvFilterOptions = [...data.ktvOptions]
        .sort((left, right) => left.name.localeCompare(right.name, 'vi'))
        .map(learner => {
            const searchText = `${learner.name} ${learner.email} ${learner.code || ''}`.toLocaleLowerCase('vi');
            return `<label class="popover-option" ${ktvFilterSearch && !searchText.includes(ktvFilterSearch) ? 'hidden' : ''}>
                <input type="checkbox" value="${escapeHTML(learner.email)}" ${selectedKtvIds === null || selectedKtvIds.has(learner.email) ? 'checked' : ''}>
                <span><strong>${escapeHTML(learner.name)}</strong><small>${escapeHTML(formatClassEmployeeId(learner.code) || learner.email)}</small></span>
            </label>`;
        }).join('');

    // Render thead
    head.innerHTML = `
        <tr class="report-device-header-row">
            <th class="ktv-stt-head" scope="col" rowspan="2">STT</th>
            <th class="ktv-code-head" scope="col" rowspan="2">Mã NV</th>
            <th class="ktv-info-head" scope="col" rowspan="2">
                <div class="class-overview-head-wrap">
                    <span class="ktv-header-label">Kỹ thuật viên</span>
                    <div class="ktv-header-filter ${state.classMatrixSelectedKtvs !== null ? 'has-value' : ''}" id="classKtvFilterWrapper">
                        <button type="button" class="popover-trigger-btn" id="classKtvFilterTrigger"
                            aria-label="Lọc kỹ thuật viên theo tên, email hoặc mã nhân viên" aria-expanded="false"></button>
                        <div class="popover-dropdown header-filter-menu class-column-filter" role="dialog" aria-label="Lọc kỹ thuật viên">
                            <div class="header-filter-command-row">
                                <button type="button" id="classKtvFilterAll">Chọn tất cả</button>
                                <button type="button" id="classKtvFilterNone">Bỏ chọn</button>
                            </div>
                            <input type="search" class="popover-search" id="classKtvFilterInput"
                                value="${escapeHTML(state.classMatrixKtvSearch)}" placeholder="Tìm tên, email hoặc mã NV..." autocomplete="off" aria-label="Tìm kỹ thuật viên">
                            <div class="popover-options class-checklist-options" id="classKtvFilterOptions">${ktvFilterOptions || '<span class="popover-empty">Chưa có KTV.</span>'}</div>
                            <div class="popover-footer header-filter-footer">
                                <button type="button" class="popover-btn-clear" id="classKtvFilterClear">Xóa lọc</button>
                                <button type="button" class="popover-btn-apply header-filter-apply" id="classKtvFilterApply">Áp dụng</button>
                            </div>
                        </div>
                    </div>
                </div>
            </th>
            ${data.selectedGroups.map((group, index) => `
                <th class="report-device-group report-device-tone-${index % 5}" scope="colgroup" colspan="${(group.labs || []).length}">
                    ${escapeHTML(group.device)}
                    <span>${(group.labs || []).length} bài lab</span>
                </th>
            `).join('')}
            <th class="ktv-total-head" scope="col" rowspan="2">
                <div class="ktv-total-header-wrap">
                    <span class="ktv-header-label">Bài đạt / được giao</span>
                    <div class="popover-filter-wrapper ktv-header-filter ${state.classMatrixProgressFilter !== null ? 'has-value' : ''}" id="classProgressFilterWrapper">
                        <button type="button" class="popover-trigger-btn" id="classProgressFilterTrigger"
                            aria-label="Lọc theo tiến độ nhân sự" aria-haspopup="dialog" aria-expanded="false"></button>
                        <div class="popover-dropdown header-filter-menu" id="classProgressFilterDropdown">
                            <div class="header-filter-command-row">
                                <button type="button" id="classProgressFilterAll">Chọn tất cả</button>
                                <button type="button" id="classProgressFilterNone">Bỏ chọn</button>
                            </div>
                            <div class="popover-options ktv-filter-options" id="classProgressFilterOptions"></div>
                            <div class="popover-footer header-filter-footer">
                                <button type="button" class="popover-btn-clear" id="classProgressFilterClear">Xóa lọc</button>
                                <button type="button" class="header-filter-apply" id="classProgressFilterApply">Áp dụng</button>
                            </div>
                        </div>
                    </div>
                </div>
            </th>
            <th class="ktv-rate-head" scope="col" rowspan="2">
                <button type="button" class="ktv-header-sort" id="classMatrixRateSort"
                    data-matrix-sort="completion_rate_asc" aria-sort="none">
                    Tỷ lệ <span class="sort-mark"></span>
                </button>
            </th>
        </tr>
        <tr class="report-lab-header-row">
            ${data.columns.map(col => `
                <th class="report-lab-head report-device-tone-${col.groupIndex % 5} ${col.isFirst ? 'group-start' : ''} ${col.isLast ? 'group-end' : ''}" scope="col" title="${escapeHTML(`${col.device} • ${col.lab}`)}">
                    ${escapeHTML(col.lab)}
                </th>
            `).join('')}
        </tr>
    `;

    renderClassMatrixSortMarks();
    renderClassProgressFilterMenu(data);

    // Render tbody
    body.innerHTML = data.rows.map((row, index) => {
        const rateClass = row.rate === null ? 'report-cell-zero' : (row.rate >= 80 ? 'report-cell-high' : (row.rate >= 50 ? 'report-cell-medium' : 'report-cell-low'));
        return `
            <tr>
                <td class="ktv-stt-cell">${index + 1}</td>
                <td class="ktv-code-cell" title="${escapeHTML(row.code || 'Chưa có mã nhân viên')}">${escapeHTML(formatClassEmployeeId(row.code) || '—')}</td>
                <th class="ktv-info-cell" scope="row" title="${escapeHTML(`${row.name} (${row.email})`)}">
                    <div class="ktv-info-wrap">
                        <div class="ktv-info-top">
                            <span class="ktv-info-name">${escapeHTML(row.name)}</span>
                            ${row.region ? `<span class="ktv-info-badge">${escapeHTML(row.region)}</span>` : ''}
                        </div>
                        <div class="ktv-info-meta">
                            <span>${escapeHTML(row.email)}</span>
                        </div>
                    </div>
                </th>
                ${row.cells.map(cell => {
                    const passRate = cell.attempts ? Math.round((cell.passCount / cell.attempts) * 100) : null;
                    const cellClass = passRate === null
                        ? (cell.historicalPassCount > 0 ? 'report-cell-high' : 'report-cell-zero')
                        : (passRate >= 80 ? 'report-cell-high' : (passRate >= 50 ? 'report-cell-medium' : 'report-cell-low'));
                    const tooltip = `${row.name} • ${cell.device} • ${cell.lab}: ${cell.passCount}/${cell.attempts} lượt đạt${passRate === null ? '' : ` • ${passRate}%`}${cell.historicalPassCount ? ` • ${cell.historicalPassCount} lượt đạt lịch sử` : ''}`;
                    const rateDetail = passRate === null
                        ? (cell.historicalPassCount ? `${cell.historicalPassCount} lịch sử` : '&nbsp;')
                        : `${passRate}%${cell.historicalPassCount ? ` · ${cell.historicalPassCount} lịch sử` : ''}`;
                    return `<td class="report-metric-cell ${cellClass}" title="${escapeHTML(tooltip)}"><strong>${cell.passCount}/${cell.attempts}</strong><span class="report-metric-rate" ${passRate === null && !cell.historicalPassCount ? 'aria-hidden="true"' : ''}>${rateDetail}</span></td>`;
                }).join('')}
                <td class="ktv-total-cell ${rateClass}">
                    <strong>${row.completed}/${row.assigned}</strong>
                </td>
                <td class="ktv-rate-cell ${rateClass}">
                    ${row.rate === null ? '—' : `${row.rate}%`}
                </td>
            </tr>
        `;
    }).join('');

    // Render tfoot
    foot.innerHTML = `
        <tr>
            <td class="ktv-footer-stt" aria-hidden="true"></td>
            <td class="ktv-footer-code" aria-hidden="true"></td>
            <th class="ktv-footer-label" scope="row">Tổng</th>
            ${data.columns.map(col => {
                const colKey = `${col.device}\u001f${col.lab}`;
                const stat = data.labStats.get(colKey) || { assigned: 0, completed: 0, attempts: 0, recordedAttempts: 0, historicalPasses: 0 };
                const rate = stat.assigned > 0 ? Math.round((stat.completed / stat.assigned) * 100) : null;
                const cellClass = rate === null ? 'report-cell-zero' : (rate >= 80 ? 'report-cell-high' : (rate >= 50 ? 'report-cell-medium' : 'report-cell-low'));
                const tooltip = `${stat.completed}/${stat.assigned} KTV được giao đã hoàn thành • ${stat.recordedAttempts} lượt thực hành ghi nhận${stat.historicalPasses ? `, gồm ${stat.historicalPasses} lượt đạt lịch sử` : ''}`;
                return `
                    <td class="report-metric-cell ${cellClass} ${col.isFirst ? 'group-start' : ''}" title="${escapeHTML(tooltip)}">
                        <strong>${stat.completed}/${stat.assigned}</strong>
                        <span class="report-metric-rate" ${rate === null ? 'aria-hidden="true"' : ''}>${rate === null ? '&nbsp;' : `${rate}%`}</span>
                    </td>
                `;
            }).join('')}
            <td class="ktv-footer-total report-row-total">
                <strong>${data.totalCompletedAll}/${data.totalAssignedAll}</strong>
            </td>
            <td class="ktv-footer-rate report-grand-total">
                <strong>${data.assignmentCompletionRate}%</strong>
            </td>
        </tr>
    `;

    // Bind horizontal wheel scroll
    if (scrollEl && scrollEl.dataset.wheelBound !== 'true') {
        scrollEl.dataset.wheelBound = 'true';
        scrollEl.addEventListener('wheel', (event) => {
            if (!event.shiftKey || Math.abs(event.deltaY) < Math.abs(event.deltaX)) return;
            event.preventDefault();
            scrollEl.scrollLeft += event.deltaY;
        }, { passive: false });
    }

    bindClassMatrixSortButtons();
    bindClassKtvFilterMenu();
    bindClassProgressFilterMenu();
}

function renderClassMatrixSortMarks() {
    document.querySelectorAll('#classMatrix .ktv-header-sort').forEach(button => {
        const mark = button.querySelector('.sort-mark');
        const header = button.closest('th');
        const isActive = state.classMatrixPersonnelSort === button.dataset.matrixSort;
        mark.textContent = isActive ? (state.classMatrixPersonnelSortDirection === 'asc' ? '↑' : '↓') : '↕';
        button.classList.toggle('is-sorted', isActive);
        if (header) header.setAttribute('aria-sort', isActive ? (state.classMatrixPersonnelSortDirection === 'asc' ? 'ascending' : 'descending') : 'none');
    });
}

function renderClassProgressFilterMenu(data) {
    const optionsEl = document.getElementById('classProgressFilterOptions');
    if (!optionsEl) return;
    const options = (data.progressOptions || [])
        .map(o => ({ value: o.value, label: `${o.completed}/${o.assigned} bài hoàn thành` }));
    const selectedValues = state.classMatrixProgressFilter;
    optionsEl.innerHTML = options.map(option => `
        <label class="popover-option">
            <input type="checkbox" value="${escapeHTML(option.value)}" ${selectedValues === null || selectedValues.has(option.value) ? 'checked' : ''}>
            ${escapeHTML(option.label)}
        </label>
    `).join('') || '<span class="popover-empty">Chưa có mức tiến độ để lọc.</span>';
}

function bindClassMatrixSortButtons() {
    document.querySelectorAll('#classMatrix .ktv-header-sort').forEach(button => {
        if (button.dataset.matrixSortBound === 'true') return;
        button.dataset.matrixSortBound = 'true';
        button.addEventListener('click', () => bindClassMatrixSortButtonClick(button));
    });
}

function bindClassMatrixSortButtonClick(button) {
    const target = button.dataset.matrixSort;
    if (state.classMatrixPersonnelSort === target) {
        state.classMatrixPersonnelSortDirection = state.classMatrixPersonnelSortDirection === 'asc' ? 'desc' : 'asc';
    } else {
        state.classMatrixPersonnelSort = target;
        state.classMatrixPersonnelSortDirection = target === 'completion_rate_asc' ? 'desc' : 'asc';
    }
    renderClassMatrixReport();
}

function bindClassProgressFilterMenu() {
    if (!document.getElementById('classProgressFilterWrapper')) return;
    const wrapper = document.querySelector('#classProgressFilterWrapper');
    const trigger = document.getElementById('classProgressFilterTrigger');
    const optionsEl = document.getElementById('classProgressFilterOptions');
    const clearBtn = document.getElementById('classProgressFilterClear');
    const applyBtn = document.getElementById('classProgressFilterApply');
    const selectAllBtn = document.getElementById('classProgressFilterAll');
    const selectNoneBtn = document.getElementById('classProgressFilterNone');
    if (!wrapper || !trigger) return;
    ensureClassPopoverDismissal();
    if (wrapper.dataset.ktvFilterBound === 'true') return;
    wrapper.dataset.ktvFilterBound = 'true';

    trigger.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleClassHeaderPopover(wrapper, trigger);
    });
    wrapper.querySelector('.popover-dropdown')?.addEventListener('click', event => event.stopPropagation());
    const setAllOptions = checked => {
        optionsEl?.querySelectorAll('input[type="checkbox"]').forEach(checkbox => {
            checkbox.checked = checked;
        });
    };
    selectAllBtn?.addEventListener('click', () => setAllOptions(true));
    selectNoneBtn?.addEventListener('click', () => setAllOptions(false));
    clearBtn?.addEventListener('click', (e) => {
        e.preventDefault();
        setAllOptions(true);
    });
    applyBtn?.addEventListener('click', () => {
        const checkboxes = [...(optionsEl?.querySelectorAll('input[type="checkbox"]') || [])];
        const checkedValues = checkboxes.filter(checkbox => checkbox.checked).map(checkbox => checkbox.value);
        state.classMatrixProgressFilter = checkedValues.length === checkboxes.length
            ? null
            : new Set(checkedValues);
        closeClassHeaderPopovers();
        renderClassMatrixReport();
    });
}

function bindClassDeviceStatSortMenu() {
    const wrapper = document.getElementById('classDeviceStatSortWrapper');
    const trigger = document.getElementById('classDeviceStatSortTrigger');
    if (!wrapper || !trigger) return;
    ensureClassPopoverDismissal();
    trigger.addEventListener('click', event => {
        event.stopPropagation();
        toggleClassHeaderPopover(wrapper, trigger);
    });
    wrapper.querySelector('.popover-dropdown')?.addEventListener('click', event => event.stopPropagation());
    wrapper.querySelectorAll('[data-device-stat-sort]').forEach(option => {
        option.addEventListener('click', () => {
            state.classMatrixDeviceStatSort = option.dataset.deviceStatSort;
            closeClassHeaderPopovers();
            renderClassMatrixReport();
        });
    });
}

function initClassMatrix() {
    document.getElementById('classOverviewBack')?.addEventListener('click', () => {
        selectClassMatrixClass('all');
    });
    document.getElementById('classPersonnelSummaryOpen')?.addEventListener('click', () => {
        if (state.classMatrixSelectedClass === 'all') {
            const overview = document.getElementById('classOverviewCard');
            overview?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            overview?.querySelector('.class-overview-open')?.focus({ preventScroll: true });
            return;
        }
        focusClassMatrixTable();
    });
    document.getElementById('classDeviceStatSearch')?.addEventListener('input', (e) => {
        state.classMatrixDeviceStatSearch = e.target.value;
        renderClassMatrixReport();
    });
    document.getElementById('classDeviceReset')?.addEventListener('click', () => {
        state.classMatrixSelectedDevices = null;
        renderClassMatrixReport();
    });
    bindClassDeviceStatSortMenu();
    // Matrix view toggle buttons (tab switch between Region matrix & KTV Class matrix)
    document.querySelectorAll('[data-matrix-tab-target]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            const target = btn.dataset.matrixTabTarget;
            switchDashboardView(target);
        });
    });
}

function renderAll() {
    const dateSessions = getDateFilteredSessions();

    if (activeDashboardView === 'overview') {
        renderKpis();
        renderRegionUsageChart();
        renderOverviewMonthlyTrend(sessions);
        updateRangeText(dateSessions);
    } else if (activeDashboardView === 'instructors') {
        renderInstructorClassProgress();
        renderRealtimeSubmissions(dateSessions);
        updateRangeText(dateSessions);
    } else if (activeDashboardView === 'analytics') {
        renderDetailedReport(dateSessions.filter(item => item.mode === 'Thực hành'));
    } else if (activeDashboardView === 'class_matrix') {
        renderClassMatrixReport();
    } else if (activeDashboardView === 'technicians') {
        renderSessions(sessions);
        renderLearnerDetail(sessions);
        updatePopoverTriggerLabels();
        updateRangeText(dateSessions);
    }
    renderSortMarks();
    enhanceHeaderFilterPopovers();
}

function updatePopoverTriggerLabels() {
    const allKtvs = getLearnerFilterIdentities();
    const allDevices = getCanonicalDeviceList();
    const allLabs = getCanonicalLabList();
    const allRegions = getLearnerFilterRegions();
    const learnerReset = document.getElementById('learnerFilterReset');
    const selectedLearners = state.learnerSelectedKtvs.size;
    const ktvFiltered = state.learnerKtvsTouched || selectedLearners !== allKtvs.length;
    const emailFiltered = state.learnerEmailsTouched || state.learnerSelectedEmails.size !== allKtvs.length;
    const regionFiltered = state.learnerRegionsTouched || state.learnerSelectedRegions.size !== allRegions.length;
    const deviceFiltered = state.learnerDevicesTouched || state.learnerSelectedDevices.size !== allDevices.length;
    const labFiltered = state.learnerLabsTouched || state.learnerSelectedLabs.size !== allLabs.length;
    document.getElementById('learnerKtvPopoverWrapper')?.classList.toggle('has-filter', ktvFiltered);
    document.getElementById('learnerEmailPopoverWrapper')?.classList.toggle('has-filter', emailFiltered);
    document.getElementById('learnerRegionPopoverWrapper')?.classList.toggle('has-filter', regionFiltered);
    document.getElementById('learnerDevicePopoverWrapper')?.classList.toggle('has-filter', deviceFiltered);
    document.getElementById('learnerLabPopoverWrapper')?.classList.toggle('has-filter', labFiltered);
    if (learnerReset) learnerReset.hidden = !ktvFiltered && !emailFiltered && !regionFiltered && !deviceFiltered && !labFiltered && !state.learnerSearchKtv.trim();

}

function initSort() {
    document.querySelectorAll([
        '.sort-button[data-table="realtime"]',
        '.sort-button[data-table="sessions"]',
        '#detailTimeSort',
        '#detailDurationSort'
    ].join(', ')).forEach(button => {
        button.addEventListener('click', () => {
            if (button.id === 'realtimeTimeSort') {
                state.realtimeTimeSortDir = state.realtimeTimeSortDir === 'asc' ? 'desc' : 'asc';
                state.realtimePage = 1;
                renderAll();
                return;
            }
            if (button.id === 'detailTimeSort') {
                state.detailSortKey = 'time';
                state.detailTimeSortDir = state.detailTimeSortDir === 'asc' ? 'desc' : 'asc';
                state.learnerDetailPage = 1;
                renderAll();
                return;
            }
            if (button.id === 'detailDurationSort') {
                state.detailSortKey = 'duration';
                state.detailDurationSortDir = state.detailDurationSortDir === 'asc' ? 'desc' : 'asc';
                state.learnerDetailPage = 1;
                renderAll();
                return;
            }
            const sortState = state.sessionsSort;
            if (sortState.key === button.dataset.key) {
                sortState.direction = sortState.direction === 'asc' ? 'desc' : 'asc';
            } else {
                sortState.key = button.dataset.key;
                sortState.direction = ['total', 'lastDateTimeMs'].includes(button.dataset.key) ? 'desc' : 'asc';
            }
            if (button.dataset.table === 'sessions') state.learnerTablePage = 1;
            if (button.dataset.table === 'sessions' && activeDashboardView === 'technicians') {
                void reloadTechnicianSummaries({ resetPage: true });
            } else {
                renderAll();
            }
        });
    });
}

function populateCalendarSelects() {
    const monthSelect = document.getElementById('dateRangeMonthSelect');
    const yearSelect = document.getElementById('dateRangeYearSelect');
    if (monthSelect) {
        monthSelect.innerHTML = Array.from({ length: 12 }, (_, index) => `<option value="${index}">Tháng ${index + 1}</option>`).join('');
    }
    if (yearSelect) {
        const y = new Date().getFullYear();
        yearSelect.innerHTML = [y - 1, y, y + 1].map(year => `<option value="${year}">${year}</option>`).join('');
    }
}

function renderCalendar() {
    const monthSelect = document.getElementById('dateRangeMonthSelect');
    const yearSelect = document.getElementById('dateRangeYearSelect');
    const startText = document.getElementById('dateRangeStartText');
    const endText = document.getElementById('dateRangeEndText');

    const month = state.calendarMonth.getMonth();
    const year = state.calendarMonth.getFullYear();

    if (monthSelect) monthSelect.value = month;
    if (yearSelect) yearSelect.value = year;
    if (startText) startText.textContent = formatDate(state.tempStartDate);
    if (endText) endText.textContent = formatDate(state.tempEndDate);

    const firstOfMonth = new Date(year, month, 1);
    const mondayOffset = (firstOfMonth.getDay() + 6) % 7;
    const gridStart = new Date(year, month, 1 - mondayOffset);
    const days = [];
    for (let i = 0; i < 42; i += 1) {
        const day = new Date(gridStart);
        day.setDate(gridStart.getDate() + i);
        const key = toDateKey(day);
        const selectedStart = state.tempStartDate ? parseDate(state.tempStartDate) : null;
        const selectedEnd = state.tempEndDate ? parseDate(state.tempEndDate) : null;
        const inRange = selectedStart && selectedEnd && day >= selectedStart && day <= selectedEnd;
        const isSelected = sameDay(day, selectedStart) || sameDay(day, selectedEnd);
        days.push(`
            <button type="button" class="date-day ${day.getMonth() !== month ? 'outside' : ''} ${inRange ? 'in-range' : ''} ${isSelected ? 'selected' : ''}" data-date="${key}">
                ${day.getDate()}
            </button>
        `);
    }
    const daysContainer = document.getElementById('dateRangeDays');
    if (daysContainer) {
        daysContainer.innerHTML = days.join('');
        daysContainer.querySelectorAll('.date-day').forEach(button => {
            button.addEventListener('click', () => {
                const selected = button.dataset.date;
                if (!state.tempStartDate || (state.tempStartDate && state.tempEndDate)) {
                    state.tempStartDate = selected;
                    state.tempEndDate = '';
                } else if (parseDate(selected) < parseDate(state.tempStartDate)) {
                    state.tempEndDate = state.tempStartDate;
                    state.tempStartDate = selected;
                } else {
                    state.tempEndDate = selected;
                }
                renderCalendar();
            });
        });
    }
}

function initDateRangePicker() {
    const monthInput = document.getElementById('overviewMonthSelect');
    if (monthInput) {
        const today = new Date();
        const trigger = document.getElementById('overviewMonthTrigger');
        const label = document.getElementById('overviewMonthLabel');
        const panel = document.getElementById('overviewMonthPanel');
        const periodTabMonth = document.getElementById('overviewPeriodTabMonth');
        const periodTabWeek = document.getElementById('overviewPeriodTabWeek');
        const monthModePane = document.getElementById('overviewMonthModePane');
        const weekModePane = document.getElementById('overviewWeekModePane');
        const weekPresetsContainer = document.getElementById('overviewWeekPresets');
        const weekCustomPanel = document.getElementById('overviewWeekCustomPanel');
        const weekCalPrev = document.getElementById('overviewWeekCalPrev');
        const weekCalNext = document.getElementById('overviewWeekCalNext');
        const weekCalTitle = document.getElementById('overviewWeekCalTitle');
        const weekCalDays = document.getElementById('overviewWeekCalDays');
        const weekSummary = document.getElementById('overviewWeekSummary');
        const weekApplyButton = document.getElementById('overviewWeekApply');
        const weekCancelButton = document.getElementById('overviewWeekCancel');
        const weekThisWeekButton = document.getElementById('overviewWeekThisWeek');
        const periodTabDay = document.getElementById('overviewPeriodTabDay');
        const dayModePane = document.getElementById('overviewDayModePane');
        const dayPresetsContainer = document.getElementById('overviewDayPresets');
        const dayFromInput = document.getElementById('overviewDayFrom');
        const dayToInput = document.getElementById('overviewDayTo');
        const daySummary = document.getElementById('overviewDaySummary');
        const dayApplyButton = document.getElementById('overviewDayApply');
        const dayCancelButton = document.getElementById('overviewDayCancel');
        const yearSelect = document.getElementById('overviewYearSelect');
        const monthGrid = document.getElementById('overviewMonthGrid');
        const summary = document.getElementById('overviewMonthSummary');
        const currentMonthButton = document.getElementById('overviewMonthToday');
        const applyButton = document.getElementById('overviewMonthApply');
        const cancelButton = document.getElementById('overviewMonthCancel');

        let draftStartMonth = String(state.overviewStartDate || state.startDate || '').slice(0, 7);
        let draftEndMonth = String(state.overviewEndDate || state.endDate || state.startDate || '').slice(0, 7);
        let draftSelectionStarted = false;
        let draftPeriodMode = state.overviewPeriodMode === 'day'
            ? 'day'
            : ((state.overviewViewMode === 'week' || state.overviewPeriodMode === 'week') ? 'week' : 'month');
        let draftWeekStart = state.selectedWeekMonday || formatDateISO(getMondayOfWeek(today));
        let weekCalendarCursor = new Date(today.getFullYear(), today.getMonth(), 1);
        let draftDayFrom = '';
        let draftDayTo = '';

        if (panel) {
            panel.classList.add('portal');
            document.body.appendChild(panel);
        }

        const monthKey = (year, monthIndex) => `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
        const formatMonthKey = value => {
            const match = /^(\d{4})-(\d{2})$/.exec(value || '');
            return match ? `${match[2]}/${match[1]}` : '—';
        };
        const normalizeMonthRange = (start, end) => (
            start <= end ? [start, end] : [end, start]
        );
        const offsetMonthKey = (value, offset) => {
            const bounds = getMonthBounds(value);
            if (!bounds) return value;
            const shifted = new Date(bounds.year, bounds.monthIndex + offset, 1);
            return monthKey(shifted.getFullYear(), shifted.getMonth());
        };
        const selectedMonthCount = () => {
            const start = getMonthBounds(draftStartMonth);
            const end = getMonthBounds(draftEndMonth);
            if (!start || !end) return 0;
            return ((end.year - start.year) * 12) + end.monthIndex - start.monthIndex + 1;
        };

        const updateCommittedLabel = () => {
            const activeStart = state.overviewStartDate || state.startDate;
            const activeEnd = state.overviewEndDate || state.endDate || state.startDate;
            if (state.overviewPeriodMode === 'day') {
                const dayStart = formatDayFull(activeStart);
                const dayEnd = formatDayFull(activeEnd);
                if (label) label.textContent = activeStart === activeEnd ? dayStart : `${dayStart} – ${dayEnd}`;
                monthInput.value = `day:${activeStart}:${activeEnd}`;
                return;
            }
            if ((state.overviewViewMode === 'week' || state.overviewPeriodMode === 'week') && isFullCalendarWeek(activeStart, activeEnd)) {
                const sDate = parseDate(activeStart);
                const eDate = parseDate(activeEnd);
                const sStr = `${String(sDate.getDate()).padStart(2, '0')}/${String(sDate.getMonth() + 1).padStart(2, '0')}`;
                const eStr = `${String(eDate.getDate()).padStart(2, '0')}/${String(eDate.getMonth() + 1).padStart(2, '0')}`;
                const weekLabel = `${sStr} – ${eStr}`;
                if (label) label.textContent = weekLabel;
                monthInput.value = `week:${activeStart}:${activeEnd}`;
                return;
            }
            const start = String(activeStart || '').slice(0, 7);
            const end = String(activeEnd || '').slice(0, 7);
            if (label) label.textContent = start === end
                ? formatMonthKey(start)
                : `${formatMonthKey(start)} – ${formatMonthKey(end)}`;
            monthInput.value = start === end ? start : `${start}:${end}`;
        };

        const updateDraftSummary = () => {
            if (!summary) return;
            const count = selectedMonthCount();
            summary.textContent = count <= 1
                ? `Đã chọn tháng ${formatMonthKey(draftStartMonth)}. Chọn thêm tháng hoặc bấm Áp dụng.`
                : `Đã chọn ${count} tháng liên tiếp: ${formatMonthKey(draftStartMonth)} – ${formatMonthKey(draftEndMonth)}.`;
        };

        const positionMonthPanel = () => {
            if (!trigger || !panel) return;
            const rect = trigger.getBoundingClientRect();
            const panelWidth = panel.offsetWidth || 330;
            const left = Math.max(12, Math.min(window.innerWidth - panelWidth - 12, rect.right - panelWidth));
            panel.style.top = `${rect.bottom + 12}px`;
            panel.style.left = `${left}px`;
        };

        const setPeriodTabMode = (mode) => {
            draftPeriodMode = mode === 'week' ? 'week' : (mode === 'day' ? 'day' : 'month');
            const isMonth = draftPeriodMode === 'month';
            const isWeek = draftPeriodMode === 'week';
            const isDay = draftPeriodMode === 'day';
            periodTabMonth?.classList.toggle('active', isMonth);
            periodTabMonth?.setAttribute('aria-selected', String(isMonth));
            periodTabWeek?.classList.toggle('active', isWeek);
            periodTabWeek?.setAttribute('aria-selected', String(isWeek));
            periodTabDay?.classList.toggle('active', isDay);
            periodTabDay?.setAttribute('aria-selected', String(isDay));
            if (monthModePane) monthModePane.hidden = !isMonth;
            if (weekModePane) weekModePane.hidden = !isWeek;
            if (dayModePane) dayModePane.hidden = !isDay;
            if (isMonth) {
                renderMonthGrid(Number(yearSelect?.value) || today.getFullYear());
            }
            if (isDay) {
                renderDayModePane();
            }
            if (isWeek) {
                if (!draftWeekStart) {
                    draftWeekStart = state.selectedWeekMonday || formatDateISO(getMondayOfWeek(today));
                }
                const sD = parseDate(draftWeekStart);
                if (!isNaN(sD.getTime())) {
                    weekCalendarCursor = new Date(sD.getFullYear(), sD.getMonth(), 1);
                }
                renderWeekModePane();
            }
            if (panel?.classList.contains('open')) {
                positionMonthPanel();
            }
        };

        const applySelectedRange = (startMonth, endMonth, closePanel = true) => {
            const [normalizedStart, normalizedEnd] = normalizeMonthRange(startMonth, endMonth);
            const startBounds = getMonthBounds(normalizedStart);
            const endBounds = getMonthBounds(normalizedEnd);
            if (!startBounds || !endBounds) return;
            state.overviewPeriodMode = 'month';
            state.overviewViewMode = 'month';
            state.selectedWeekMonday = '';
            draftPeriodMode = 'month';
            draftStartMonth = normalizedStart;
            draftEndMonth = normalizedEnd;
            draftSelectionStarted = false;
            // Contract compatibility: state.startDate = startBounds.start; state.endDate = endBounds.end;
            state.overviewStartDate = startBounds.start;
            state.overviewEndDate = endBounds.end;
            state.regionUsageYear = startBounds.year;
            state.dashboardReportStatus = 'loading';
            updateCommittedLabel();
            updateDraftSummary();
            syncOverviewPeriodCopy();
            if (yearSelect) yearSelect.value = String(startBounds.year);
            if (closePanel) {
                panel?.classList.remove('open');
                trigger?.setAttribute('aria-expanded', 'false');
                trigger?.focus();
            }
            renderMonthGrid(Number(yearSelect?.value) || startBounds.year);
            if (closePanel) {
                reloadDashboardReport('overview');
            }
        };

        const applySelectedWeek = (weekStartValue, closePanel = true) => {
            const bounds = getWeekBounds(weekStartValue);
            if (!bounds) return;
            state.overviewPeriodMode = 'week';
            state.overviewViewMode = 'week';
            draftPeriodMode = 'week';
            // Contract compatibility: state.startDate = bounds.start; state.endDate = bounds.end;
            state.overviewStartDate = bounds.start;
            state.overviewEndDate = bounds.end;
            state.selectedWeekMonday = bounds.start;
            weekCalendarCursor = new Date(bounds.monday.getFullYear(), bounds.monday.getMonth(), 1);
            state.regionUsageYear = bounds.year;
            state.dashboardReportStatus = 'loading';
            updateCommittedLabel();
            syncOverviewPeriodCopy();
            renderWeekModePane();
            if (closePanel) {
                panel?.classList.remove('open');
                trigger?.setAttribute('aria-expanded', 'false');
                trigger?.focus();
            }
            reloadDashboardReport('overview');
        };

        // ── Lọc theo ngày: chọn từ ngày … đến ngày … ─────────────────
        const MAX_DAY_RANGE = 366;
        const isDateKey = value => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));
        const todayKeyNow = () => toDateKey(new Date());
        const shiftDateKey = (key, offsetDays) => {
            const base = parseDate(key);
            return toDateKey(new Date(base.getFullYear(), base.getMonth(), base.getDate() + offsetDays));
        };
        const countDaysInclusive = (fromKey, toKey) => (
            Math.round((parseDate(toKey).getTime() - parseDate(fromKey).getTime()) / 86400000) + 1
        );
        const validateDayDraft = () => {
            if (!isDateKey(draftDayFrom) || !isDateKey(draftDayTo)) {
                return { valid: false, message: 'Chọn đủ "Từ ngày" và "Đến ngày".' };
            }
            if (draftDayFrom > draftDayTo) {
                return { valid: false, message: '"Từ ngày" không được sau "Đến ngày".' };
            }
            if (draftDayTo > todayKeyNow()) {
                return { valid: false, message: 'Không thể chọn ngày trong tương lai.' };
            }
            const count = countDaysInclusive(draftDayFrom, draftDayTo);
            if (count > MAX_DAY_RANGE) {
                return { valid: false, message: `Khoảng ngày tối đa ${MAX_DAY_RANGE} ngày (đang chọn ${count} ngày).` };
            }
            return { valid: true, count };
        };

        const renderDayModePane = () => {
            const todayKey = todayKeyNow();
            if (dayFromInput) {
                dayFromInput.value = draftDayFrom || '';
                dayFromInput.max = draftDayTo && draftDayTo < todayKey ? draftDayTo : todayKey;
            }
            if (dayToInput) {
                dayToInput.value = draftDayTo || '';
                dayToInput.max = todayKey;
                if (draftDayFrom) dayToInput.min = draftDayFrom;
                else dayToInput.removeAttribute('min');
            }
            const result = validateDayDraft();
            if (daySummary) {
                daySummary.textContent = result.valid
                    ? `Đã chọn: từ ${formatDayFull(draftDayFrom)} đến ${formatDayFull(draftDayTo)} (${result.count} ngày). Bấm Áp dụng để xem.`
                    : result.message;
                daySummary.classList.toggle('is-error', !result.valid && Boolean(draftDayFrom || draftDayTo));
            }
            if (dayApplyButton) dayApplyButton.disabled = !result.valid;
            dayPresetsContainer?.querySelectorAll('[data-day-preset]').forEach(button => {
                const preset = button.dataset.dayPreset;
                const days = preset === 'today' ? 1 : Number(preset);
                const isActive = result.valid && draftDayTo === todayKey
                    && draftDayFrom === shiftDateKey(todayKey, -(days - 1));
                button.classList.toggle('selected', isActive);
                button.setAttribute('aria-pressed', String(isActive));
            });
        };

        const seedDayDraftFromState = () => {
            const todayKey = todayKeyNow();
            const activeStart = state.overviewStartDate || state.startDate;
            const activeEnd = state.overviewEndDate || state.endDate || activeStart;
            if (isDateKey(activeStart) && isDateKey(activeEnd)) {
                draftDayFrom = activeStart;
                draftDayTo = activeEnd > todayKey ? todayKey : activeEnd;
                if (draftDayFrom > draftDayTo) draftDayFrom = draftDayTo;
            } else {
                draftDayTo = todayKey;
                draftDayFrom = shiftDateKey(todayKey, -6);
            }
        };

        const applySelectedDay = (closePanel = true) => {
            const result = validateDayDraft();
            if (!result.valid) {
                renderDayModePane();
                return;
            }
            state.overviewPeriodMode = 'day';
            state.overviewViewMode = 'day';
            state.selectedWeekMonday = '';
            draftPeriodMode = 'day';
            state.overviewStartDate = draftDayFrom;
            state.overviewEndDate = draftDayTo;
            state.regionUsageYear = parseDate(draftDayFrom).getFullYear();
            state.dashboardReportStatus = 'loading';
            updateCommittedLabel();
            syncOverviewPeriodCopy();
            renderMonthGrid(Number(yearSelect?.value) || state.regionUsageYear);
            if (closePanel) {
                panel?.classList.remove('open');
                trigger?.setAttribute('aria-expanded', 'false');
                trigger?.focus();
            }
            reloadDashboardReport('overview');
        };

        const getWeeksForMonth = (cursorDate) => {
            const year = cursorDate.getFullYear();
            const month = cursorDate.getMonth();
            const firstOfMonth = new Date(year, month, 1);
            const lastOfMonth = new Date(year, month + 1, 0);

            const firstMonday = getMondayOfWeek(firstOfMonth);
            const weeks = [];
            let currentMonday = new Date(firstMonday);

            while (currentMonday <= lastOfMonth || (weeks.length === 0)) {
                const weekBounds = getWeekBounds(currentMonday);
                const weekNum = getISOWeekNumber(weekBounds.monday);
                const rangeLabel = formatWeekRangeLabel(weekBounds.start, weekBounds.end, year);
                weeks.push({
                    monday: weekBounds.monday,
                    sunday: weekBounds.sunday,
                    start: weekBounds.start,
                    end: weekBounds.end,
                    weekNum,
                    rangeLabel,
                    displayTitle: `Tuần ${weekNum} (từ ${rangeLabel})`
                });
                currentMonday = new Date(currentMonday.getTime() + 7 * 86400000);
                if (weeks.length >= 6) break;
            }
            return weeks;
        };

        const renderWeekCalendar = () => {
            if (!weekCalDays) return;
            const year = weekCalendarCursor.getFullYear();
            const month = weekCalendarCursor.getMonth();
            const currentWeekBounds = getWeekBounds(today);
            const isNextDisabled = currentWeekBounds && new Date(year, month + 1, 1) > currentWeekBounds.sunday;
            if (weekCalNext) weekCalNext.disabled = Boolean(isNextDisabled);

            const firstOfMonth = new Date(year, month, 1);
            const mondayOffset = (firstOfMonth.getDay() + 6) % 7;
            const gridStart = new Date(year, month, 1 - mondayOffset);

            const cells = [];
            for (let i = 0; i < 42; i += 1) {
                const day = new Date(gridStart);
                day.setDate(gridStart.getDate() + i);
                const dayKey = toDateKey(day);
                const dayWeek = getWeekBounds(day);
                const isFutureWeek = Boolean(currentWeekBounds && dayWeek && dayWeek.monday > currentWeekBounds.monday);
                const isSelectedWeek = Boolean(draftWeekStart && dayWeek && dayWeek.start === draftWeekStart);
                const isWeekStart = i % 7 === 0;
                const isWeekEnd = i % 7 === 6;
                const classes = [
                    'overview-week-day',
                    day.getMonth() !== month ? 'outside' : '',
                    isSelectedWeek ? 'in-selected-week' : '',
                    isSelectedWeek && isWeekStart ? 'week-start' : '',
                    isSelectedWeek && isWeekEnd ? 'week-end' : ''
                ].filter(Boolean).join(' ');
                const weekLabel = dayWeek ? formatWeekRangeLabel(dayWeek.start, dayWeek.end, today.getFullYear()) : '';
                cells.push(
                    `<button type="button" class="${classes}" data-date="${dayKey}" data-week-start="${dayWeek?.start || ''}" aria-label="Tuần ${weekLabel}, ngày ${day.getDate()}/${day.getMonth() + 1}/${day.getFullYear()}" aria-pressed="${isSelectedWeek ? 'true' : 'false'}" ${isFutureWeek ? 'disabled' : ''}>${day.getDate()}</button>`
                );
            }
            weekCalDays.innerHTML = cells.join('');

            const setHoverWeek = (weekStart) => {
                weekCalDays.querySelectorAll('.overview-week-day').forEach(btn => {
                    btn.classList.toggle('is-week-hover', Boolean(weekStart) && btn.dataset.weekStart === weekStart && !btn.disabled);
                });
            };

            weekCalDays.querySelectorAll('.overview-week-day:not(:disabled)').forEach(btn => {
                btn.addEventListener('mouseenter', () => setHoverWeek(btn.dataset.weekStart));
                btn.addEventListener('mouseleave', () => setHoverWeek(''));
                btn.addEventListener('focus', () => setHoverWeek(btn.dataset.weekStart));
                btn.addEventListener('blur', () => setHoverWeek(''));
                btn.addEventListener('click', () => {
                    if (btn.dataset.weekStart) {
                        draftWeekStart = btn.dataset.weekStart;
                        renderWeekModePane();
                    }
                });
            });
        };

        const renderWeekModePane = () => {
            if (!weekPresetsContainer) return;
            const thisWeek = getWeekBounds(today);
            const lastWeek = getWeekBounds(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 7));
            const twoWeeksAgo = getWeekBounds(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 14));
            const activeStart = draftWeekStart || state.overviewStartDate || state.startDate;
            const activeEnd = draftWeekStart ? getWeekBounds(draftWeekStart).end : (state.overviewEndDate || state.endDate);
            const isWeekActive = draftPeriodMode === 'week' && isFullCalendarWeek(activeStart, activeEnd);
            const activeOffset = isWeekActive ? getRelativeWeekOffset(activeStart, activeEnd, today) : null;
            const isCustomWeekSelected = isWeekActive && (activeOffset === null || activeOffset > 2 || activeOffset < 0);

            const presets = [
                { offset: 0, title: 'Tuần này', bounds: thisWeek },
                { offset: 1, title: 'Tuần trước', bounds: lastWeek },
                { offset: 2, title: '2 tuần trước', bounds: twoWeeksAgo }
            ];

            const presetButtonsHtml = presets.map(preset => {
                const rangeText = formatWeekRangeLabel(preset.bounds.start, preset.bounds.end, today.getFullYear());
                const isSelected = isWeekActive && activeOffset === preset.offset;
                return `
                    <button type="button" class="overview-week-preset-option ${isSelected ? 'selected' : ''}"
                        data-week-preset="${preset.offset}" data-week-start="${preset.bounds.start}"
                        aria-pressed="${isSelected ? 'true' : 'false'}">
                        <span class="overview-week-preset-name">${preset.title}</span>
                        <span class="overview-week-preset-dates">(${rangeText})</span>
                    </button>
                `;
            }).join('');

            const monthWeeks = getWeeksForMonth(weekCalendarCursor);
            const monthWeeksHtml = monthWeeks.map(item => {
                const isSelected = draftWeekStart === item.start;
                return `
                    <button type="button" class="overview-week-preset-option ${isSelected ? 'selected' : ''}"
                        data-week-start="${item.start}" aria-pressed="${isSelected ? 'true' : 'false'}">
                        <span class="overview-week-preset-name">Tuần ${item.weekNum}</span>
                        <span class="overview-week-preset-dates">(từ ${item.rangeLabel})</span>
                    </button>
                `;
            }).join('');

            const customRangeHint = isCustomWeekSelected
                ? `(${formatWeekRangeLabel(activeStart, activeEnd, today.getFullYear())})`
                : 'Mở lịch chọn tuần bất kỳ';

            weekPresetsContainer.innerHTML = `
                ${presetButtonsHtml}
                <button type="button" class="overview-week-preset-option overview-week-custom-option ${isCustomWeekSelected ? 'selected' : ''}"
                    id="overviewWeekCustomBtn" data-week-custom="true"
                    aria-expanded="true" aria-controls="overviewWeekCustomPanel">
                    <span class="overview-week-preset-name">Chọn tuần khác...</span>
                    <span class="overview-week-preset-dates">${customRangeHint}</span>
                </button>
                ${monthWeeksHtml}
            `;

            weekPresetsContainer.querySelectorAll('.overview-week-preset-option[data-week-start]').forEach(button => {
                button.addEventListener('click', () => {
                    draftWeekStart = button.dataset.weekStart;
                    const d = parseDate(draftWeekStart);
                    if (!isNaN(d.getTime())) {
                        weekCalendarCursor = new Date(d.getFullYear(), d.getMonth(), 1);
                    }
                    renderWeekModePane();
                });
            });

            weekPresetsContainer.querySelector('[data-week-custom="true"]')?.addEventListener('click', () => {
                renderWeekModePane();
            });

            const year = weekCalendarCursor.getFullYear();
            const month = weekCalendarCursor.getMonth();
            if (weekCalTitle) {
                weekCalTitle.textContent = `Tháng ${String(month + 1).padStart(2, '0')}/${year}`;
            }

            renderWeekCalendar();

            if (weekSummary && draftWeekStart) {
                const draftBounds = getWeekBounds(draftWeekStart);
                const sDate = parseDate(draftBounds.start);
                const eDate = parseDate(draftBounds.end);
                const sStr = `${String(sDate.getDate()).padStart(2, '0')}/${String(sDate.getMonth() + 1).padStart(2, '0')}/${sDate.getFullYear()}`;
                const eStr = `${String(eDate.getDate()).padStart(2, '0')}/${String(eDate.getMonth() + 1).padStart(2, '0')}/${eDate.getFullYear()}`;
                const wNum = getISOWeekNumber(sDate);
                weekSummary.textContent = `Đã chọn: Từ ${sStr} đến ${eStr} (Tuần ${wNum}). Bấm Áp dụng để xem.`;
            } else if (weekSummary) {
                weekSummary.textContent = isWeekActive
                    ? `Đang xem: ${getRelativeWeekDisplayLabel(activeStart, activeEnd, { referenceDate: today })}.`
                    : 'Chọn nhanh Tuần này, Tuần trước hoặc mở lịch để xem theo tuần.';
            }
        };

        const renderMonthGrid = (year = Number(yearSelect?.value) || today.getFullYear()) => {
            if (!monthGrid) return;
            const isMonthActive = draftPeriodMode === 'month';
            monthGrid.innerHTML = Array.from({ length: 12 }, (_, monthIndex) => {
                const key = monthKey(year, monthIndex);
                const isFuture = year > today.getFullYear()
                    || (year === today.getFullYear() && monthIndex > today.getMonth());
                const isInRange = isMonthActive && key >= draftStartMonth && key <= draftEndMonth;
                const isStart = isMonthActive && key === draftStartMonth;
                const isEnd = isMonthActive && key === draftEndMonth;
                const classes = [
                    'overview-month-option',
                    isInRange ? 'in-range' : '',
                    isStart || isEnd ? 'selected' : '',
                    isStart ? 'range-start' : '',
                    isEnd ? 'range-end' : ''
                ].filter(Boolean).join(' ');
                return `<button type="button" class="${classes}" data-report-month="${monthIndex}" data-month-key="${key}" aria-label="Tháng ${monthIndex + 1} năm ${year}" aria-pressed="${isInRange ? 'true' : 'false'}" ${isFuture ? 'disabled' : ''}>Th ${monthIndex + 1}</button>`;
            }).join('');
            monthGrid.querySelectorAll('[data-report-month]').forEach(button => {
                button.addEventListener('click', () => {
                    const selectedMonth = button.dataset.monthKey;
                    if (!draftSelectionStarted) {
                        draftStartMonth = selectedMonth;
                        draftEndMonth = selectedMonth;
                        draftSelectionStarted = true;
                    } else if (selectedMonth < draftStartMonth) {
                        draftStartMonth = selectedMonth;
                    } else if (selectedMonth > draftEndMonth) {
                        draftEndMonth = selectedMonth;
                    } else if (draftStartMonth !== draftEndMonth && selectedMonth === draftStartMonth) {
                        draftStartMonth = offsetMonthKey(draftStartMonth, 1);
                    } else if (draftStartMonth !== draftEndMonth && selectedMonth === draftEndMonth) {
                        draftEndMonth = offsetMonthKey(draftEndMonth, -1);
                    } else {
                        draftStartMonth = selectedMonth;
                        draftEndMonth = selectedMonth;
                    }
                    renderMonthGrid(year);
                    updateDraftSummary();
                    monthGrid.querySelector(`[data-month-key="${selectedMonth}"]`)?.focus();
                });
            });
            updateDraftSummary();
        };

        if (yearSelect) {
            yearSelect.innerHTML = Array.from({ length: 11 }, (_, index) => today.getFullYear() - 10 + index)
                .map(year => `<option value="${year}">${year}</option>`)
                .join('');
            yearSelect.value = String(today.getFullYear());
            yearSelect.addEventListener('change', () => renderMonthGrid(Number(yearSelect.value)));
        }

        periodTabMonth?.addEventListener('click', () => setPeriodTabMode('month'));
        periodTabWeek?.addEventListener('click', () => setPeriodTabMode('week'));
        periodTabDay?.addEventListener('click', () => {
            if (!draftDayFrom || !draftDayTo) seedDayDraftFromState();
            setPeriodTabMode('day');
        });
        dayFromInput?.addEventListener('change', () => {
            draftDayFrom = dayFromInput.value;
            renderDayModePane();
        });
        dayToInput?.addEventListener('change', () => {
            draftDayTo = dayToInput.value;
            renderDayModePane();
        });
        dayPresetsContainer?.querySelectorAll('[data-day-preset]').forEach(button => {
            button.addEventListener('click', () => {
                const preset = button.dataset.dayPreset;
                const days = preset === 'today' ? 1 : Number(preset);
                draftDayTo = todayKeyNow();
                draftDayFrom = shiftDateKey(draftDayTo, -(days - 1));
                renderDayModePane();
            });
        });
        dayApplyButton?.addEventListener('click', () => applySelectedDay(true));
        dayCancelButton?.addEventListener('click', () => {
            panel?.classList.remove('open');
            trigger?.setAttribute('aria-expanded', 'false');
            trigger?.focus();
        });
        weekCalPrev?.addEventListener('click', () => {
            weekCalendarCursor = new Date(weekCalendarCursor.getFullYear(), weekCalendarCursor.getMonth() - 1, 1);
            renderWeekModePane();
        });
        weekCalNext?.addEventListener('click', () => {
            weekCalendarCursor = new Date(weekCalendarCursor.getFullYear(), weekCalendarCursor.getMonth() + 1, 1);
            renderWeekModePane();
        });

        trigger?.addEventListener('click', (event) => {
            event.stopPropagation();
            const willOpen = !panel?.classList.contains('open');
            panel?.classList.toggle('open', willOpen);
            trigger.setAttribute('aria-expanded', String(willOpen));
            if (willOpen) {
                draftStartMonth = String(state.overviewStartDate || state.startDate || '').slice(0, 7);
                draftEndMonth = String(state.overviewEndDate || state.endDate || state.startDate || '').slice(0, 7);
                draftSelectionStarted = false;
                if (yearSelect) yearSelect.value = draftStartMonth.slice(0, 4);
                const activeStart = state.overviewStartDate || state.startDate;
                const activeEnd = state.overviewEndDate || state.endDate;
                const activeMode = state.overviewPeriodMode === 'day'
                    ? 'day'
                    : ((state.overviewViewMode === 'week' || state.overviewPeriodMode === 'week') ? 'week' : 'month');
                seedDayDraftFromState();
                draftWeekStart = state.selectedWeekMonday || (activeMode === 'week' ? activeStart : formatDateISO(getMondayOfWeek(today)));
                if (draftWeekStart) {
                    const startD = parseDate(draftWeekStart);
                    weekCalendarCursor = new Date(startD.getFullYear(), startD.getMonth(), 1);
                }
                setPeriodTabMode(activeMode);
                renderMonthGrid(Number(yearSelect?.value) || today.getFullYear());
                positionMonthPanel();
                window.requestAnimationFrame(() => {
                    if (activeMode === 'day') {
                        (dayFromInput || periodTabDay)?.focus();
                        return;
                    }
                    if (activeMode === 'week') {
                        const selectedPreset = weekPresetsContainer?.querySelector('.overview-week-preset-option.selected')
                            || weekPresetsContainer?.querySelector('.overview-week-preset-option');
                        if (selectedPreset) selectedPreset.focus();
                        else periodTabWeek?.focus();
                        return;
                    }
                    const selectedMonth = monthGrid?.querySelector('[aria-pressed="true"]');
                    if (selectedMonth) selectedMonth.focus();
                    else yearSelect?.focus();
                });
            }
        });
        panel?.addEventListener('click', event => event.stopPropagation());
        panel?.addEventListener('keydown', event => {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                panel.classList.remove('open');
                trigger?.setAttribute('aria-expanded', 'false');
                trigger?.focus();
                return;
            }
            trapDialogFocus(event, panel);
        });

        currentMonthButton?.addEventListener('click', () => {
            const current = monthKey(today.getFullYear(), today.getMonth());
            applySelectedRange(current, current);
        });
        applyButton?.addEventListener('click', () => applySelectedRange(draftStartMonth, draftEndMonth));
        cancelButton?.addEventListener('click', () => {
            panel?.classList.remove('open');
            trigger?.setAttribute('aria-expanded', 'false');
            trigger?.focus();
        });

        weekThisWeekButton?.addEventListener('click', () => {
            const thisWeek = getWeekBounds(today);
            draftWeekStart = thisWeek.start;
            weekCalendarCursor = new Date(thisWeek.monday.getFullYear(), thisWeek.monday.getMonth(), 1);
            renderWeekModePane();
        });
        weekApplyButton?.addEventListener('click', () => {
            if (draftWeekStart) {
                applySelectedWeek(draftWeekStart, true);
            }
        });
        weekCancelButton?.addEventListener('click', () => {
            panel?.classList.remove('open');
            trigger?.setAttribute('aria-expanded', 'false');
            trigger?.focus();
        });

        document.addEventListener('click', () => {
            panel?.classList.remove('open');
            trigger?.setAttribute('aria-expanded', 'false');
        });
        document.addEventListener('keydown', event => {
            if (event.key === 'Escape' && panel?.classList.contains('open')) {
                event.preventDefault();
                panel?.classList.remove('open');
                trigger?.setAttribute('aria-expanded', 'false');
                trigger?.focus();
            }
        });
        window.addEventListener('resize', () => {
            if (panel?.classList.contains('open')) positionMonthPanel();
        });
        window.addEventListener('scroll', () => {
            if (panel?.classList.contains('open')) positionMonthPanel();
        }, true);

        const current = monthKey(today.getFullYear(), today.getMonth());
        applySelectedRange(current, current, false);
        initOverviewViewMode();
        return;
    }
    populateCalendarSelects();
    renderCalendar();
    const picker = document.getElementById('dateRangePicker');
    const panel = document.getElementById('dateRangePanel');

    document.getElementById('dateRangeTrigger')?.addEventListener('click', (event) => {
        event.stopPropagation();
        state.tempStartDate = state.startDate;
        state.tempEndDate = state.endDate;
        renderCalendar();
        picker?.classList.toggle('open');
    });

    panel?.addEventListener('click', (event) => {
        event.stopPropagation();
    });

    document.getElementById('dateRangePrev')?.addEventListener('click', (e) => {
        e.stopPropagation();
        state.calendarMonth.setMonth(state.calendarMonth.getMonth() - 1);
        renderCalendar();
    });

    document.getElementById('dateRangeNext')?.addEventListener('click', (e) => {
        e.stopPropagation();
        state.calendarMonth.setMonth(state.calendarMonth.getMonth() + 1);
        renderCalendar();
    });

    document.getElementById('dateRangeMonthSelect')?.addEventListener('change', (event) => {
        state.calendarMonth.setMonth(Number(event.target.value));
        renderCalendar();
    });

    document.getElementById('dateRangeYearSelect')?.addEventListener('change', (event) => {
        state.calendarMonth.setFullYear(Number(event.target.value));
        renderCalendar();
    });

    document.getElementById('dateRangeApply')?.addEventListener('click', (e) => {
        e.stopPropagation();
        state.startDate = state.tempStartDate;
        state.endDate = state.tempEndDate || state.tempStartDate;
        if (state.startDate) state.regionUsageYear = parseDate(state.startDate).getFullYear();
        if (dashboardViewNeedsReport()) state.dashboardReportStatus = 'loading';
        state.learnerTablePage = 1;
        state.learnerDetailPage = 1;
        state.realtimePage = 1;
        if (state.selectedLearner) hideLearnerDetail();
        picker?.classList.remove('open');
        renderAll();
        reloadDashboardSelectedRange();
    });

    document.getElementById('dateRangeClear')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const nowClear = new Date();
        const first = new Date(nowClear.getFullYear(), nowClear.getMonth(), 1);
        const last = new Date(nowClear.getFullYear(), nowClear.getMonth() + 1, 0);
        state.tempStartDate = fmtDate(first);
        state.tempEndDate = fmtDate(last);
        state.startDate = fmtDate(first);
        state.endDate = fmtDate(last);
        state.regionUsageYear = nowClear.getFullYear();
        if (dashboardViewNeedsReport()) state.dashboardReportStatus = 'loading';
        state.learnerTablePage = 1;
        state.learnerDetailPage = 1;
        state.realtimePage = 1;
        picker?.classList.remove('open');
        renderCalendar();
        renderAll();
        reloadDashboardSelectedRange();
    });

    document.addEventListener('click', (event) => {
        if (picker && !picker.contains(event.target) && !event.target.closest?.('.searchable-select-popover')) {
            picker.classList.remove('open');
        }
    });
}

function initBranchReportPeriodFilter() {
    const typeSelect = document.getElementById('branchReportPeriodType');
    const valueSelect = document.getElementById('branchReportPeriodValue');
    const yearSelect = document.getElementById('branchReportYear');
    const applyButton = document.getElementById('branchReportPeriodApply');
    if (!typeSelect || !valueSelect || !yearSelect || !applyButton) return;

    yearSelect.replaceChildren(...Array.from({ length: 11 }, (_, index) => {
        const year = now.getFullYear() - index;
        return new Option(String(year), String(year));
    }));
    yearSelect.value = String(state.branchReportYear);

    let renderedType = state.branchReportPeriodType;
    const renderPeriodOptions = () => {
        const isQuarter = typeSelect.value === 'quarter';
        const optionCount = isQuarter ? 4 : 12;
        const previousValue = Number(valueSelect.value) || 1;
        const convertedValue = renderedType === typeSelect.value
            ? previousValue
            : (isQuarter ? Math.ceil(previousValue / 3) : ((previousValue - 1) * 3) + 1);
        const currentValue = Math.min(optionCount, Math.max(1, convertedValue));
        const selectedYear = Number(yearSelect.value) || now.getFullYear();
        const currentPeriodValue = isQuarter ? Math.floor(now.getMonth() / 3) + 1 : now.getMonth() + 1;
        valueSelect.replaceChildren(...Array.from({ length: optionCount }, (_, index) => {
            const value = index + 1;
            const option = new Option(isQuarter ? `Quý ${value}` : `Tháng ${value}`, String(value));
            option.disabled = selectedYear === now.getFullYear() && value > currentPeriodValue;
            return option;
        }));
        valueSelect.value = String(Math.min(currentValue, selectedYear === now.getFullYear() ? currentPeriodValue : optionCount));
        valueSelect.setAttribute('aria-label', isQuarter ? 'Chọn quý báo cáo' : 'Chọn tháng báo cáo');
        renderedType = typeSelect.value;
    };

    typeSelect.value = state.branchReportPeriodType;
    renderPeriodOptions();
    valueSelect.value = String(state.branchReportPeriodValue);
    typeSelect.addEventListener('change', renderPeriodOptions);
    yearSelect.addEventListener('change', renderPeriodOptions);
    applyButton.addEventListener('click', () => {
        state.branchReportPeriodType = typeSelect.value === 'quarter' ? 'quarter' : 'month';
        state.branchReportPeriodValue = Number(valueSelect.value) || 1;
        state.branchReportYear = Number(yearSelect.value) || now.getFullYear();
        state.branchMatrixRegionCode = '';
        state.branchMatrixUnitCode = '';
        state.dashboardReportStatus = 'loading';
        const periodLabel = document.getElementById('detailReportPeriod');
        if (periodLabel) periodLabel.textContent = getBranchReportPeriods().currentLabel;
        renderAll();
        if (state.dashboardDataLoaded && activeDashboardView === 'analytics') void reloadDashboardReport();
    });
}

const REPORT_EXPORT_TEMPLATE_VERSION = 'FTC-XLSX-1.0';
const REPORT_EXPORT_MAX_ACTIVITY_ROWS = 10000;
const REPORT_EXPORT_MAX_DEVICE_DAYS = 366;
const REPORT_EXPORT_DEFAULT_BY_VIEW = {
    overview: 'activity',
    technicians: 'activity',
    analytics: 'region',
    instructors: 'class_matrix',
    class_matrix: 'class_matrix',
    roster: 'roster'
};

const reportDeviceExportState = {
    optionsLoaded: false,
    optionsLoading: false,
    optionsScopeKey: '',
    optionsError: '',
    devices: [],
    canFilterRegion: false,
    regionFilters: [],
    deviceId: '',
    from: '',
    to: '',
    regionFilter: '',
    preview: null,
    previewLoading: false,
    previewError: '',
    previewAbortController: null,
    previewTimer: null
};

function getReportExportScopeKey() {
    return `${state.currentUser?.role || ''}|${state.scopeSummary?.label || ''}`;
}

function getDefaultDeviceExportDates() {
    const today = new Date();
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6);
    return {
        from: toDateKey(start),
        to: toDateKey(today)
    };
}

function computeReportDatePreset(preset) {
    const today = new Date();
    const y = today.getFullYear();
    const m = today.getMonth();
    const d = today.getDate();
    if (preset === 'today') {
        const key = toDateKey(today);
        return { from: key, to: key };
    }
    if (preset === '3d') {
        return { from: toDateKey(new Date(y, m, d - 2)), to: toDateKey(today) };
    }
    if (preset === '7d') {
        return { from: toDateKey(new Date(y, m, d - 6)), to: toDateKey(today) };
    }
    if (preset === 'this_month') {
        return { from: toDateKey(new Date(y, m, 1)), to: toDateKey(today) };
    }
    if (preset === 'last_month') {
        return { from: toDateKey(new Date(y, m - 1, 1)), to: toDateKey(new Date(y, m, 0)) };
    }
    return getDefaultDeviceExportDates();
}

function syncReportExportPresetButtons() {
    document.querySelectorAll('.report-export-preset-btn').forEach(button => {
        const range = computeReportDatePreset(button.dataset.exportPreset);
        const active = reportDeviceExportState.from === range.from && reportDeviceExportState.to === range.to;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
}

function formatViDateFromKey(dateKey) {
    const match = String(dateKey || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return match ? `${match[3]}/${match[2]}/${match[1]}` : (dateKey || '—');
}

function getSelectedDeviceOption() {
    return reportDeviceExportState.devices.find(item => item.device_id === reportDeviceExportState.deviceId) || null;
}

function getSelectedRegionFilterOption() {
    return reportDeviceExportState.regionFilters.find(item => item.value === reportDeviceExportState.regionFilter) || null;
}

function validateDeviceResultsSelection() {
    const { deviceId, from, to } = reportDeviceExportState;
    if (reportDeviceExportState.optionsLoading) {
        return { valid: false, message: 'Đang tải danh sách thiết bị…' };
    }
    if (reportDeviceExportState.optionsError) {
        return { valid: false, message: reportDeviceExportState.optionsError };
    }
    if (!deviceId) {
        return { valid: false, message: 'Vui lòng chọn thiết bị.' };
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
        return { valid: false, message: 'Vui lòng chọn đầy đủ ngày bắt đầu và ngày kết thúc.' };
    }
    if (from > to) {
        return { valid: false, message: 'Ngày bắt đầu không được lớn hơn ngày kết thúc.' };
    }
    const startMs = Date.parse(`${from}T00:00:00Z`);
    const endMs = Date.parse(`${to}T00:00:00Z`);
    const days = Math.floor((endMs - startMs) / 86400000) + 1;
    if (!Number.isFinite(days) || days > REPORT_EXPORT_MAX_DEVICE_DAYS) {
        return { valid: false, message: `Khoảng thời gian xuất tối đa là ${REPORT_EXPORT_MAX_DEVICE_DAYS} ngày.` };
    }
    return { valid: true, days };
}

function buildDeviceResultsFilename(deviceName, from, to) {
    const slug = normalizeReportFilenamePart(deviceName || 'Thiet_bi', 'Thiet_bi').slice(0, 48);
    return `FTC_Ket_qua_${slug}_${from}_den_${to}.xlsx`;
}

function getDefaultReportExportType() {
    return REPORT_EXPORT_DEFAULT_BY_VIEW[activeDashboardView] || 'activity';
}

function normalizeReportFilenamePart(value, fallback = 'bao_cao') {
    const normalized = String(value || '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .replace(/_+/g, '_')
        .slice(0, 72);
    return normalized || fallback;
}

function buildReportFilename(prefix, scope = '') {
    const timestamp = new Date();
    const timePart = `${String(timestamp.getHours()).padStart(2, '0')}${String(timestamp.getMinutes()).padStart(2, '0')}`;
    const safePrefix = normalizeReportFilenamePart(prefix, 'FTC_Bao_cao');
    const safeScope = scope ? `_${normalizeReportFilenamePart(scope, '')}` : '';
    return `${safePrefix}${safeScope}_${fmtDate(timestamp)}_${timePart}.xlsx`;
}

function triggerReportDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function buildReportExportPayload(type, descriptor) {
    const base = {
        type,
        version: REPORT_EXPORT_TEMPLATE_VERSION,
        filename: descriptor.filename,
        period: descriptor.period,
        scope: descriptor.scope
    };
    if (type === 'roster') {
        return {
            ...base,
            filters: {
                ktv_scope: state.rosterKtvScope || 'reportable',
                status: getRosterStatusRequestValues(),
                ...state.rosterColumnFilters
            }
        };
    }
    if (type === 'device_results') {
        const validation = validateDeviceResultsSelection();
        if (!validation.valid) {
            throw new Error(validation.message);
        }
        return {
            ...base,
            device_id: reportDeviceExportState.deviceId,
            from: reportDeviceExportState.from,
            to: reportDeviceExportState.to,
            region_filter: reportDeviceExportState.canFilterRegion ? reportDeviceExportState.regionFilter : ''
        };
    }
    if (!Array.isArray(descriptor.rows) || !descriptor.rows.length) {
        throw new Error('Không có dữ liệu phù hợp để xuất báo cáo.');
    }
    if (type === 'activity' && descriptor.rows.length > REPORT_EXPORT_MAX_ACTIVITY_ROWS) {
        throw new Error(`Báo cáo vượt giới hạn ${formatNumber.format(REPORT_EXPORT_MAX_ACTIVITY_ROWS)} dòng/lần xuất. Vui lòng thu hẹp khoảng ngày hoặc bộ lọc.`);
    }
    if (!Array.isArray(descriptor.headers) || !descriptor.headers.length) {
        throw new Error('Báo cáo chưa có cột dữ liệu để xuất.');
    }
    return {
        ...base,
        metadata: descriptor.metadata || [],
        headers: descriptor.headers,
        columnTypes: descriptor.columnTypes || descriptor.headers.map(() => 'text'),
        rows: descriptor.rows
    };
}

async function downloadXlsxReport(type, descriptor) {
    let response;
    try {
        response = await fetchWithTimeout(`${API_BASE_URL}/reports/export`, {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
                'Accept': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(buildReportExportPayload(type, descriptor))
        }, 65_000);
    } catch (error) {
        if (error?.name === 'AbortError') {
            throw new Error('Yêu cầu xuất file quá thời gian chờ. Vui lòng thử thu hẹp khoảng thời gian và thử lại.');
        }
        throw error;
    }
    if (!response.ok) throw new Error(await getReportResponseError(response));

    const blob = await response.blob();
    if (!blob.size) throw new Error('Máy chủ trả về file Excel rỗng.');
    const signature = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
    if (signature.length !== 4 || signature[0] !== 0x50 || signature[1] !== 0x4B
        || signature[2] !== 0x03 || signature[3] !== 0x04) {
        throw new Error('File tải về không phải là workbook Excel hợp lệ.');
    }

    const filename = getResponseDownloadFilename(response, descriptor.filename);
    triggerReportDownload(blob, filename);
    return filename;
}

function getTechnicianFilteredExportRows(sourceRows = sessions) {
    let rows = [...sourceRows];
    const applySetFilter = (set, touched, getValue) => {
        if (!touched && !set.size) return;
        rows = rows.filter(item => set.has(getValue(item)));
    };
    applySetFilter(state.learnerSelectedKtvs, state.learnerKtvsTouched, item => item.learner);
    applySetFilter(state.learnerSelectedEmails, state.learnerEmailsTouched, item => item.learner);
    applySetFilter(state.learnerSelectedRegions, state.learnerRegionsTouched, item => item.region);
    applySetFilter(state.learnerSelectedDevices, state.learnerDevicesTouched, item => item.device);
    applySetFilter(state.learnerSelectedLabs, state.learnerLabsTouched, item => item.lab);
    const keyword = state.learnerSearchKtv.trim().toLocaleLowerCase('vi');
    if (keyword) {
        rows = rows.filter(item => `${getLearnerName(item.learner)} ${item.learner}`.toLocaleLowerCase('vi').includes(keyword));
    }
    return rows;
}

function buildActivityReportDescriptor() {
    const sourceRows = activeDashboardView === 'technicians'
        ? getTechnicianFilteredExportRows(technicianExportSessions || sessions)
        : getDateFilteredSessions();
    const orderedRows = [...sourceRows].sort((left, right) => sessionTimestampMs(right) - sessionTimestampMs(left));
    const period = getRangeLabel();
    const scope = activeDashboardView === 'technicians'
        ? 'Các bộ lọc đang áp dụng tại trang Thống kê kỹ thuật viên'
        : 'Tất cả phiên hoạt động trong kỳ đã chọn';
    const exceedsRowLimit = orderedRows.length > REPORT_EXPORT_MAX_ACTIVITY_ROWS;
    return {
        type: 'activity',
        title: 'FTC - BÁO CÁO CHI TIẾT HOẠT ĐỘNG KTV',
        period,
        scope,
        filename: buildReportFilename('FTC_Chi_tiet_hoat_dong_KTV'),
        countLabel: exceedsRowLimit
            ? `${formatNumber.format(orderedRows.length)} phiên (vượt giới hạn ${formatNumber.format(REPORT_EXPORT_MAX_ACTIVITY_ROWS)} dòng)`
            : `${formatNumber.format(orderedRows.length)} phiên hoạt động`,
        available: orderedRows.length > 0 && !exceedsRowLimit,
        exceedsRowLimit,
        metadata: [
            ['Quy ước thời lượng', 'Giây và định dạng đọc nhanh'],
            ['Thứ tự dữ liệu', 'Mới nhất đến cũ nhất']
        ],
        headers: [
            'STT', 'Ngày', 'Giờ', 'Mã phiên', 'Mã NV', 'Họ và tên', 'Email', 'Vị trí',
            'Khu vực / Chi nhánh', 'Chi nhánh', 'Đơn vị', 'Lớp', 'Thiết bị', 'Bài lab', 'Kỹ năng',
            'Chế độ', 'Kết quả', 'Hoàn thành lần đầu', 'Thời lượng (giây)',
            'Thời lượng', 'Hành động cuối'
        ],
        columnTypes: [
            'integer', 'date', 'time', 'text', 'text', 'text', 'text', 'text',
            'text', 'text', 'text', 'text', 'text', 'text', 'text', 'text',
            'text', 'text', 'integer', 'text', 'text'
        ],
        rows: orderedRows.map((row, index) => {
            const technician = technicianByIdentity.get(String(row.learner || '').trim().toLowerCase())
                || technicianByIdentity.get(String(row.technicianId || '').trim().toLowerCase());
            const email = technician?.email || (String(row.learner || '').includes('@') ? row.learner : '');
            return [
                index + 1,
                row.date || '',
                row.time || '',
                row.sessionId || '',
                technician?.employeeId || row.technicianId || '',
                technician?.displayName || row.technicianName || getLearnerName(row.learner),
                email,
                technician?.jobTitle || row.jobTitle || '',
                technician?.dashboardRegion || row.region || '',
                technician?.branchName || row.branchName || '',
                technician?.unitName || row.unitName || row.unitCode || '',
                technician?.className || technician?.classCode || row.classCode || '',
                row.device || '',
                row.lab || '',
                row.skill || '',
                row.mode || '',
                row.status || 'Chưa có kết quả',
                row.firstTry === true ? 'Có' : (row.firstTry === false ? 'Không' : ''),
                row.duration ?? '',
                row.duration === null || row.duration === undefined ? '' : formatDuration(row.duration),
                row.lastAction || ''
            ];
        })
    };
}

function formatAuthoritativeRegionMetric(cell = {}) {
    const population = Number(cell.population_count) || 0;
    if (!population) return '—';
    const completed = Number(cell.completed_count) || 0;
    const eligibleAttempts = Number(cell.rate_eligible_attempt_count ?? cell.attempt_count) || 0;
    const recordedPractices = Number(cell.recorded_practice_count) || eligibleAttempts;
    const historicalPasses = Number(cell.historical_pass_count) || 0;
    const rate = cell.completion_rate === null || cell.completion_rate === undefined
        ? Math.round((completed / population) * 100)
        : Number(cell.completion_rate);
    return `${completed}/${population} (${rate}%) · ${recordedPractices} lượt ghi nhận${historicalPasses ? ` (${historicalPasses} lịch sử)` : ''}`;
}

function buildAuthoritativeRegionReportDescriptor(matrix) {
    const branchScoped = isBranchScopedRole();
    const unitNoun = branchScoped ? 'chi nhánh' : 'khu vực';
    const groups = matrix.device_groups || [];
    const columns = groups.flatMap(group => (group.labs || []).map(lab => ({
        device: group.device?.name || group.device?.device_name || group.device_name || '',
        lab: lab.name || lab.lab_name || '',
        labId: lab.lab_id || ''
    })));
    const rows = (matrix.rows || []).map((row, index) => {
        const region = row.region || {};
        const regionName = region.name || region.region_name || region.code || region.region_code || '';
        const location = regionName;
        return [
            index + 1,
            location,
            ...columns.map(column => formatAuthoritativeRegionMetric(row.cells?.[column.labId])),
            formatAuthoritativeRegionMetric(row.total)
        ];
    });
    return {
        type: 'region',
        title: 'FTC - BÁO CÁO TIẾN ĐỘ THỰC HÀNH THEO CHI NHÁNH',
        period: dashboardReport?.meta?.period?.label || getRangeLabel(),
        scope: `Kết quả theo ${unitNoun}, thiết bị và bài lab`,
        filename: buildReportFilename('FTC_Tien_do_theo_chi_nhanh'),
        countLabel: `${formatNumber.format(rows.length)} ${unitNoun} · ${formatNumber.format(columns.length)} bài lab`,
        available: rows.length > 0 && columns.length > 0,
        metadata: [
            ['Phạm vi', `Toàn bộ KTV đang hoạt động theo ${unitNoun} hiện tại; không yêu cầu assignment`],
            ['Quy ước ô dữ liệu', 'KTV đạt/tổng KTV (tỷ lệ) · lượt ghi nhận; lịch sử không tính vào tỷ lệ đạt']
        ],
        headers: ['STT', branchScoped ? 'Chi nhánh' : 'Khu vực / Chi nhánh', ...columns.map(column => `${column.device} - ${column.lab}`), branchScoped ? 'Tổng chi nhánh' : 'Tổng khu vực'],
        columnTypes: ['integer', 'text', ...columns.map(() => 'text'), 'text'],
        rows
    };
}

function buildRegionReportDescriptor() {
    if (dashboardReport?.matrix && dashboardReportMatchesSelectedPeriod()) {
        return buildAuthoritativeRegionReportDescriptor(dashboardReport.matrix);
    }
    const unitNoun = isBranchScopedRole() ? 'chi nhánh' : 'khu vực';
    return {
        type: 'region',
        title: 'FTC - BÁO CÁO TIẾN ĐỘ THỰC HÀNH THEO CHI NHÁNH',
        period: getRangeLabel(),
        scope: `Không tải được dữ liệu KTV và phiên thực hành theo ${unitNoun}`,
        filename: buildReportFilename('FTC_Tien_do_theo_chi_nhanh'),
        countLabel: 'Chưa thể lập báo cáo chính xác',
        available: false,
        metadata: [['Trạng thái', 'Không xuất tỷ lệ khi không tải được danh mục KTV đang hoạt động']],
        headers: [],
        columnTypes: [],
        rows: []
    };
}

function buildClassMatrixReportDescriptor() {
    const data = getClassMatrixData();
    const classLabel = data.selectedClass?.name || (state.classMatrixSelectedClass === 'all' ? 'Tất cả lớp' : 'Chưa xếp lớp');
    const deviceLabel = data.selectedGroups.length === data.allGroups.length
        ? 'Tất cả thiết bị'
        : (data.selectedGroups.map(group => group.device).join(', ') || 'Không chọn thiết bị');
    const filterLabel = data.isOverview && state.classOverviewSelectedClasses !== null
        ? ` · Đã lọc ${data.summaryRows.length}/${data.classes.length} lớp`
        : (!data.isOverview && state.classMatrixSelectedKtvs !== null
            ? ` · Đã lọc ${state.classMatrixSelectedKtvs.size}/${data.totalKtv} KTV`
            : '');
    const scope = `${classLabel} · ${deviceLabel}${filterLabel}`;
    if (data.isOverview) {
        return {
            type: 'class_matrix',
            title: 'FTC - BÁO CÁO TỔNG HỢP TẤT CẢ LỚP',
            period: 'Dữ liệu lũy kế',
            scope,
            filename: buildReportFilename('FTC_Tong_hop_tat_ca_lop'),
            countLabel: `${formatNumber.format(data.summaryRows.length)} lớp`,
            available: data.summaryRows.length > 0,
            metadata: [
                ['Thiết bị', deviceLabel],
                ['KTV hoàn thành', 'KTV hoàn thành tất cả bài lab được giao'],
                ['Tỷ lệ hoàn thành', 'KTV hoàn thành tất cả bài được giao / Tổng KTV của lớp']
            ],
            headers: ['STT', 'Mã lớp', 'Tên lớp', 'Số KTV', 'Thiết bị đã giao', 'Lượt thực hành ghi nhận', 'KTV hoàn thành', 'Tỷ lệ hoàn thành'],
            columnTypes: ['integer', 'text', 'text', 'integer', 'integer', 'integer', 'text', 'percent'],
            rows: data.summaryRows.map((row, index) => [
                index + 1,
                row.code || '',
                row.name || '',
                row.memberCount,
                row.deviceCount,
                row.attempts,
                `${row.fullyCompletedCount}/${row.memberCount}`,
                row.rate === null ? '' : row.rate / 100
            ])
        };
    }
    return {
        type: 'class_matrix',
        title: 'FTC - BÁO CÁO TIẾN ĐỘ KTV THEO LỚP',
        period: 'Dữ liệu lũy kế',
        scope,
        filename: buildReportFilename('FTC_Tien_do_KTV_theo_lop', classLabel),
        countLabel: `${formatNumber.format(data.rows.length)} KTV · ${formatNumber.format(data.columns.length)} bài lab`,
        available: data.rows.length > 0 && data.columns.length > 0,
        metadata: [
            ['Lớp học', classLabel],
            ['Thiết bị', deviceLabel],
            ['Tiến độ tổng', `${data.totalCompletedAll}/${data.totalAssignedAll} (${data.assignmentCompletionRate}%)`],
            ['Tổng lượt thực hành ghi nhận', data.totalSessions],
            ['Quy ước ô dữ liệu', 'Lượt đạt / lượt thực hành; kết quả lịch sử hiển thị riêng']
        ],
        headers: [
            'STT', 'Mã NV', 'Họ và tên', 'Email', 'Khu vực / Chi nhánh', 'Lớp học',
            ...data.columns.map(column => `${column.device} - ${column.lab}`),
            'Bài đã đạt', 'Bài trong phạm vi', 'Tỷ lệ hoàn thành (%)', 'Lượt thực hành ghi nhận'
        ],
        columnTypes: [
            'integer', 'text', 'text', 'text', 'text', 'text',
            ...data.columns.map(() => 'text'),
            'integer', 'integer', 'percent', 'integer'
        ],
        rows: data.rows.map((row, index) => [
            index + 1,
            row.code || '',
            row.name || '',
            row.email || '',
            row.region || '',
            row.className || row.classCode || classLabel,
            ...row.cells.map(cell => `${cell.passCount}/${cell.attempts}${cell.historicalPassCount ? ` (+${cell.historicalPassCount} lịch sử)` : ''}`),
            row.completed,
            row.assigned,
            row.rate === null || row.rate === undefined ? '' : row.rate / 100,
            row.attempts
        ])
    };
}

function getRosterExportScope() {
    const ktvScopeLabels = {
        reportable: 'KTV báo cáo',
        non_reportable: 'Nhân sự FTEL khối ngoài / Hạ tầng',
        all: 'Tất cả nhân sự'
    };
    const ktvScopeLabel = ktvScopeLabels[state.rosterKtvScope || 'reportable'] || ktvScopeLabels.reportable;
    const statusLabels = { active: 'Đang công tác', terminated: 'Đã nghỉ', all: 'Tất cả trạng thái' };
    const selectedStatuses = state.rosterStatusFilter;
    const status = !Array.isArray(selectedStatuses)
        ? statusLabels.all
        : (selectedStatuses.length
            ? selectedStatuses.map(value => statusLabels[value] || value).join(', ')
            : 'Không chọn trạng thái nào');
    const filterLabels = {
        employeeId: 'Mã NV',
        name: 'Họ tên',
        email: 'Email',
        jobTitle: 'Vị trí',
        region: 'Khu vực',
        branch: 'Chi nhánh',
        className: 'Lớp'
    };
    const activeFilters = Object.entries(state.rosterColumnFilters)
        .filter(([, value]) => Array.isArray(value))
        .map(([key, value]) => `${filterLabels[key]}: ${value.length ? value.join(', ') : 'Không chọn giá trị nào'}`);
    return [ktvScopeLabel, status, ...activeFilters].join(' · ');
}

function getDeviceResultsReportPreview() {
    const device = getSelectedDeviceOption();
    const regionOpt = getSelectedRegionFilterOption();
    const validation = validateDeviceResultsSelection();
    const period = (reportDeviceExportState.from && reportDeviceExportState.to)
        ? `${formatViDateFromKey(reportDeviceExportState.from)} – ${formatViDateFromKey(reportDeviceExportState.to)}`
        : '—';
    const scopeParts = [];
    if (device) scopeParts.push(`Thiết bị: ${device.device_name}`);
    if (reportDeviceExportState.canFilterRegion) {
        scopeParts.push(regionOpt?.label || 'Tất cả trong phạm vi');
    } else {
        scopeParts.push(state.scopeSummary?.label || 'Phạm vi được gán');
    }
    const filename = (device && reportDeviceExportState.from && reportDeviceExportState.to)
        ? buildDeviceResultsFilename(device.device_name, reportDeviceExportState.from, reportDeviceExportState.to)
        : 'FTC_Ket_qua_lam_bai_theo_thiet_bi.xlsx';

    let countLabel = '—';
    let available = false;
    if (!validation.valid) {
        countLabel = validation.message;
    } else if (reportDeviceExportState.previewLoading) {
        countLabel = 'Đang kiểm tra số liệu…';
    } else if (reportDeviceExportState.previewError) {
        countLabel = reportDeviceExportState.previewError;
    } else if (reportDeviceExportState.preview) {
        const p = reportDeviceExportState.preview;
        if (p.ktv_count > 0) {
            countLabel = `${formatNumber.format(p.ktv_count)} KTV · ${formatNumber.format(p.lab_count)} bài lab (${formatNumber.format(p.completed_ktv_count)} đạt đủ bài)`;
            available = true;
        } else {
            countLabel = '0 KTV có lượt thực hành phù hợp';
            available = false;
        }
    }

    return {
        type: 'device_results',
        period,
        scope: scopeParts.join(' · ') || '—',
        filename,
        countLabel,
        available
    };
}

function getRosterReportPreview() {
    return {
        type: 'roster',
        period: 'Tại thời điểm xuất',
        scope: getRosterExportScope(),
        filename: buildReportFilename('FTC_Danh_sach_KTV'),
        countLabel: state.rosterLoaded ? `${formatNumber.format(state.rosterTotal)} hồ sơ KTV` : 'Toàn bộ kết quả phù hợp',
        available: true
    };
}

async function fetchTechnicianSessionsForExport() {
    const periods = getKpiComparisonPeriods();
    const collected = [];
    let cursor = '';
    for (let page = 0; page < 100; page += 1) {
        const query = new URLSearchParams({
            from: periods.currentStart,
            to: periods.currentEnd,
            limit: '500',
            include_assignments: '0',
            include_sessions: '1'
        });
        if (cursor) query.set('cursor', cursor);
        const response = await fetchWithTimeout(`${API_BASE_URL}/dashboard/all?${query}`, {}, 25_000);
        if (!response.ok) throw new Error(`API dữ liệu xuất báo cáo trả về HTTP ${response.status}`);
        const data = (await response.json()).data || {};
        collected.push(...mapApiSessions(data.sessions || []).filter(item => (
            !isPracticeSession(item) || isRecordedPracticeSession(item)
        )));
        if (data.session_page?.has_more !== true) return collected;
        cursor = String(data.session_page?.next_cursor || '');
        if (!cursor) break;
    }
    throw new Error('Báo cáo vượt 50.000 phiên. Vui lòng chọn khoảng ngày ngắn hơn.');
}

function getReportExportPreview(type) {
    if (type === 'device_results') return getDeviceResultsReportPreview();
    if (type === 'region') return buildRegionReportDescriptor();
    if (type === 'class_matrix') return buildClassMatrixReportDescriptor();
    if (type === 'roster') return getRosterReportPreview();
    if (activeDashboardView === 'technicians' && technicianExportSessions === null) {
        return {
            type: 'activity',
            period: getRangeLabel(),
            scope: 'Các bộ lọc đang áp dụng tại trang Thống kê kỹ thuật viên',
            filename: buildReportFilename('FTC_Chi_tiet_hoat_dong_KTV'),
            countLabel: `${formatNumber.format(state.technicianSummarySessionTotal)} phiên trước bộ lọc chi tiết`,
            available: state.technicianSummaryLoaded && state.technicianSummarySessionTotal > 0
        };
    }
    return buildActivityReportDescriptor();
}

function populateDeviceExportSelectControls() {
    const deviceSelect = document.getElementById('reportExportDeviceSelect');
    const regionWrap = document.getElementById('reportExportRegionWrap');
    const regionSelect = document.getElementById('reportExportRegionSelect');
    const fromInput = document.getElementById('reportExportDateFrom');
    const toInput = document.getElementById('reportExportDateTo');

    if (deviceSelect) {
        if (!reportDeviceExportState.devices.length) {
            deviceSelect.replaceChildren(new Option('Không có thiết bị đang hoạt động', ''));
        } else {
            deviceSelect.replaceChildren(...reportDeviceExportState.devices.map(device => (
                new Option(`${device.device_name} (${device.active_lab_count} bài lab)`, device.device_id)
            )));
            deviceSelect.value = reportDeviceExportState.deviceId || reportDeviceExportState.devices[0].device_id;
        }
        deviceSelect.dispatchEvent(new Event('searchable-sync'));
    }

    if (regionWrap && regionSelect) {
        regionWrap.hidden = !reportDeviceExportState.canFilterRegion;
        if (reportDeviceExportState.canFilterRegion) {
            regionSelect.replaceChildren(...reportDeviceExportState.regionFilters.map(item => (
                new Option(item.label, item.value)
            )));
            regionSelect.value = reportDeviceExportState.regionFilter || '';
            regionSelect.dispatchEvent(new Event('searchable-sync'));
        }
    }

    if (fromInput) fromInput.value = reportDeviceExportState.from;
    if (toInput) toInput.value = reportDeviceExportState.to;
    syncReportExportPresetButtons();
}

async function ensureDeviceResultsOptionsLoaded({ force = false } = {}) {
    const scopeKey = getReportExportScopeKey();
    if (!force && reportDeviceExportState.optionsLoaded && reportDeviceExportState.optionsScopeKey === scopeKey) {
        populateDeviceExportSelectControls();
        return;
    }
    if (reportDeviceExportState.optionsLoading) return;

    reportDeviceExportState.optionsLoading = true;
    reportDeviceExportState.optionsError = '';
    if (!reportDeviceExportState.from || !reportDeviceExportState.to) {
        const defaults = getDefaultDeviceExportDates();
        reportDeviceExportState.from = defaults.from;
        reportDeviceExportState.to = defaults.to;
    }
    updateReportExportDialog();

    try {
        const response = await fetchWithTimeout(`${API_BASE_URL}/reports/device-results-options`, {}, 20_000);
        if (!response.ok) throw new Error(await getReportResponseError(response));
        const payload = await response.json();
        const data = payload?.data || {};
        const devices = Array.isArray(data.devices) ? data.devices : [];
        const regionFilters = Array.isArray(data.region_filters) ? data.region_filters : [];
        reportDeviceExportState.devices = devices;
        reportDeviceExportState.canFilterRegion = Boolean(data.can_filter_region);
        reportDeviceExportState.regionFilters = regionFilters;
        reportDeviceExportState.optionsLoaded = true;
        reportDeviceExportState.optionsScopeKey = scopeKey;

        if (!devices.some(d => d.device_id === reportDeviceExportState.deviceId)) {
            const preferred = devices.find(d => d.device_id === 'DEV_AX3000CV2') || devices[0];
            reportDeviceExportState.deviceId = preferred ? preferred.device_id : '';
        }
        if (!reportDeviceExportState.canFilterRegion || !regionFilters.some(r => r.value === reportDeviceExportState.regionFilter)) {
            reportDeviceExportState.regionFilter = '';
        }
        populateDeviceExportSelectControls();
    } catch (error) {
        reportDeviceExportState.optionsError = error?.message || 'Không tải được danh sách thiết bị.';
        if (getSelectedReportExportType() === 'device_results') {
            setReportExportStatus(reportDeviceExportState.optionsError, 'error');
        }
    } finally {
        reportDeviceExportState.optionsLoading = false;
        updateReportExportDialog();
    }
}

function scheduleDeviceResultsPreview({ immediate = false } = {}) {
    if (reportDeviceExportState.previewTimer) {
        window.clearTimeout(reportDeviceExportState.previewTimer);
        reportDeviceExportState.previewTimer = null;
    }
    if (reportDeviceExportState.previewAbortController) {
        reportDeviceExportState.previewAbortController.abort();
        reportDeviceExportState.previewAbortController = null;
    }
    reportDeviceExportState.previewError = '';
    reportDeviceExportState.preview = null;

    const validation = validateDeviceResultsSelection();
    if (!validation.valid) {
        reportDeviceExportState.previewLoading = false;
        if (getSelectedReportExportType() === 'device_results' && !reportDeviceExportState.optionsLoading) {
            setReportExportStatus(validation.message, 'error');
        }
        updateReportExportDialog();
        return;
    }

    reportDeviceExportState.previewLoading = true;
    if (getSelectedReportExportType() === 'device_results') {
        setReportExportStatus('Đang kiểm tra số lượng KTV và lượt thực hành…', 'info');
    }
    updateReportExportDialog();

    const runPreview = async () => {
        const controller = new AbortController();
        reportDeviceExportState.previewAbortController = controller;
        const query = new URLSearchParams({
            device_id: reportDeviceExportState.deviceId,
            from: reportDeviceExportState.from,
            to: reportDeviceExportState.to
        });
        if (reportDeviceExportState.canFilterRegion && reportDeviceExportState.regionFilter) {
            query.set('region_filter', reportDeviceExportState.regionFilter);
        }
        try {
            const response = await fetch(`${API_BASE_URL}/reports/device-results-preview?${query}`, {
                credentials: 'same-origin',
                signal: controller.signal
            });
            if (!response.ok) throw new Error(await getReportResponseError(response));
            const payload = await response.json();
            if (controller.signal.aborted) return;
            reportDeviceExportState.preview = payload?.data || null;
            reportDeviceExportState.previewError = '';
            if (getSelectedReportExportType() === 'device_results') {
                if (reportDeviceExportState.preview?.ktv_count > 0) {
                    setReportExportStatus();
                } else {
                    setReportExportStatus('Không có KTV nào thực hành thiết bị này trong khoảng ngày đã chọn.', 'info');
                }
            }
        } catch (error) {
            if (error?.name === 'AbortError') return;
            reportDeviceExportState.previewError = error?.message || 'Không kiểm tra được dữ liệu xem trước.';
            if (getSelectedReportExportType() === 'device_results') {
                setReportExportStatus(reportDeviceExportState.previewError, 'error');
            }
        } finally {
            if (reportDeviceExportState.previewAbortController === controller) {
                reportDeviceExportState.previewAbortController = null;
                reportDeviceExportState.previewLoading = false;
                updateReportExportDialog();
            }
        }
    };

    if (immediate) {
        void runPreview();
    } else {
        reportDeviceExportState.previewTimer = window.setTimeout(() => {
            reportDeviceExportState.previewTimer = null;
            void runPreview();
        }, 220);
    }
}

function ensureReportExportTypeReady(type) {
    if (type === 'region' && (!dashboardReport?.matrix || !dashboardReportMatchesSelectedPeriod())) {
        const regionNoun = isBranchScopedRole() ? 'chi nhánh' : 'khu vực';
        setReportExportStatus(`Đang tải bảng tổng hợp theo ${regionNoun}…`, 'info');
        ensureRegionMatrixForExport()
            .then(() => {
                if (getSelectedReportExportType() === 'region') {
                    setReportExportStatus();
                    updateReportExportDialog();
                }
            })
            .catch(error => {
                console.warn(`Không tải được bảng tổng hợp ${regionNoun} để xem trước xuất báo cáo.`, error);
                if (getSelectedReportExportType() === 'region') {
                    setReportExportStatus(`Không tải được dữ liệu theo ${regionNoun} cho kỳ đã chọn.`, 'error');
                }
            });
        return;
    }
    if (type === 'class_matrix' && !state.assignmentsLoaded) {
        setReportExportStatus('Đang tải dữ liệu phân lớp để lập báo cáo…', 'info');
        ensureTrainingAssignmentsLoaded()
            .then(() => {
                if (getSelectedReportExportType() === 'class_matrix') {
                    setReportExportStatus();
                    updateReportExportDialog();
                }
            })
            .catch(error => {
                console.warn('Không tải được dữ liệu lớp để xem trước xuất báo cáo.', error);
                if (getSelectedReportExportType() === 'class_matrix') {
                    setReportExportStatus(error?.message || 'Không tải được dữ liệu lớp.', 'error');
                }
            });
        return;
    }
    if (type === 'device_results') {
        ensureDeviceResultsOptionsLoaded()
            .then(() => {
                if (getSelectedReportExportType() === 'device_results') {
                    scheduleDeviceResultsPreview({ immediate: true });
                }
            });
    }
}

let trainingAssignmentsRequest = null;
async function ensureTrainingAssignmentsLoaded({ force = false } = {}) {
    if (state.assignmentsLoaded && !force) return trainingAssignments;
    if (trainingAssignmentsRequest) return trainingAssignmentsRequest;
    state.assignmentsLoading = true;
    if (activeDashboardView === 'class_matrix' || activeDashboardView === 'instructors') renderAll();
    trainingAssignmentsRequest = (async () => {
    // The shared endpoint still requires a valid range, but assignment progress
    // and compact counters are cumulative and intentionally ignore overview dates.
    const requestDate = toDateKey(new Date());
    let data;
    if (primedRefreshPayloads.assignments) {
        data = primedRefreshPayloads.assignments;
        primedRefreshPayloads.assignments = null;
    } else {
        const query = new URLSearchParams({
            from: requestDate,
            to: requestDate,
            limit: '50',
            include_sessions: '0',
            include_assignments: '1'
        });
        const response = await fetchWithTimeout(`${API_BASE_URL}/dashboard/all?${query}`, {}, 30_000);
        if (!response.ok) throw new Error(`API tiến độ lớp trả về HTTP ${response.status}`);
        const payload = await readResponseJson(response);
        data = payload.data || {};
    }
    if (data.assignments_available !== true) {
        throw new Error('Dữ liệu phân lớp hiện không khả dụng.');
    }
    trainingAssignments = normalizeTrainingAssignments(data.assignments || []);
    classMemberships = normalizeClassMemberships(data.class_memberships || []);
    state.assignmentsLoaded = true;
    if (activeDashboardView === 'class_matrix' || activeDashboardView === 'instructors') {
        markViewLoaded(activeDashboardView);
    }
    initializeInstructorClasses();
    if (['instructors', 'class_matrix', 'analytics', 'technicians'].includes(activeDashboardView)) renderAll();
        return trainingAssignments;
    })().finally(() => {
        trainingAssignmentsRequest = null;
        state.assignmentsLoading = false;
        if (activeDashboardView === 'class_matrix' || activeDashboardView === 'instructors') renderAll();
    });
    return trainingAssignmentsRequest;
}

async function ensureRegionMatrixForExport() {
    if (dashboardReport?.matrix && dashboardReportMatchesSelectedPeriod()) {
        return dashboardReport.matrix;
    }
    const report = await fetchDashboardReport(dashboardReportQuery('matrix', activeDashboardView));
    if (report) {
        dashboardReportsByView[activeDashboardView] = mergeDashboardReportSection(
            dashboardReportsByView[activeDashboardView] || null,
            report
        );
        dashboardReport = dashboardReportsByView[activeDashboardView];
    }
    return dashboardReport?.matrix || null;
}

async function refreshAssignmentsForClassExport() {
    return ensureTrainingAssignmentsLoaded({ force: true });
}

function getResponseDownloadFilename(response, fallback) {
    const disposition = response.headers.get('Content-Disposition') || '';
    const utf8Match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
    if (utf8Match) {
        try { return decodeURIComponent(utf8Match[1]); } catch (error) { /* use fallback below */ }
    }
    const plainMatch = disposition.match(/filename="?([^";]+)"?/i);
    return plainMatch?.[1] || fallback;
}

async function getReportResponseError(response) {
    const payload = await response.clone().json().catch(() => null);
    return payload?.error?.message || payload?.message || `Yêu cầu xuất báo cáo thất bại (HTTP ${response.status}).`;
}

function getSelectedReportExportType() {
    return document.querySelector('input[name="reportExportType"]:checked')?.value || getDefaultReportExportType();
}

function setReportExportStatus(message = '', type = 'info') {
    const status = document.getElementById('reportExportStatus');
    if (!status) return;
    status.hidden = !message;
    status.textContent = message;
    status.classList.toggle('is-error', type === 'error');
    status.classList.toggle('is-info', type === 'info');
}

function setReportExportBusy(busy) {
    reportExportBusy = busy;
    const download = document.getElementById('reportExportDownload');
    const close = document.getElementById('reportExportClose');
    const cancel = document.getElementById('reportExportCancel');
    document.querySelectorAll('input[name="reportExportType"]').forEach(input => { input.disabled = busy; });
    document.querySelectorAll('.report-export-option').forEach(option => option.classList.toggle('is-disabled', busy));
    document.querySelectorAll('#reportExportDeviceFilters input, #reportExportDeviceFilters select, #reportExportDeviceFilters button')
        .forEach(control => { control.disabled = busy; });
    if (download) {
        download.disabled = busy;
        download.classList.toggle('is-busy', busy);
        const label = download.querySelector('span');
        if (label) label.textContent = busy ? 'Đang tạo file…' : 'Tải báo cáo';
    }
    if (close) close.disabled = busy;
    if (cancel) cancel.disabled = busy;
}

function updateReportExportDialog() {
    const type = getSelectedReportExportType();
    document.querySelectorAll('.report-export-option').forEach(option => {
        option.classList.toggle('is-selected', option.dataset.reportOption === type);
    });
    const devicePanel = document.getElementById('reportExportDeviceFilters');
    if (devicePanel) devicePanel.hidden = (type !== 'device_results');
    let preview;
    try {
        preview = getReportExportPreview(type);
    } catch (error) {
        preview = { period: '—', scope: 'Không thể đọc bộ lọc hiện tại', countLabel: 'Không có dữ liệu', filename: 'FTC_Bao_cao.xlsx', available: false };
    }
    const values = {
        reportExportPeriod: preview.period,
        reportExportScope: preview.scope,
        reportExportCount: preview.countLabel,
        reportExportFilename: preview.filename
    };
    Object.entries(values).forEach(([id, value]) => {
        const element = document.getElementById(id);
        if (element) {
            element.textContent = value || '—';
            element.title = value || '';
        }
    });
    if (type === 'activity' && preview.exceedsRowLimit && !reportExportBusy) {
        setReportExportStatus(
            `Dữ liệu có ${preview.countLabel}. Vui lòng thu hẹp khoảng ngày hoặc bộ lọc để xuất báo cáo.`,
            'error'
        );
    }
    const download = document.getElementById('reportExportDownload');
    if (download && !reportExportBusy) download.disabled = preview.available === false;
}

function openReportExportDialog() {
    if (!ensureReportExportAllowed()) return;
    const backdrop = document.getElementById('reportExportBackdrop');
    if (!backdrop) return;
    reportExportReturnFocus = document.activeElement;
    const defaultType = getDefaultReportExportType();
    const input = document.querySelector(`input[name="reportExportType"][value="${defaultType}"]`)
        || document.querySelector('input[name="reportExportType"]');
    if (input) input.checked = true;
    if (reportDeviceExportState.optionsScopeKey && reportDeviceExportState.optionsScopeKey !== getReportExportScopeKey()) {
        reportDeviceExportState.optionsLoaded = false;
        reportDeviceExportState.optionsScopeKey = '';
        reportDeviceExportState.preview = null;
    }
    setReportExportStatus();
    setReportExportBusy(false);
    updateReportExportDialog();
    backdrop.hidden = false;
    backdrop.setAttribute('aria-hidden', 'false');
    document.body.classList.add('report-export-open');
    ensureReportExportTypeReady(getSelectedReportExportType());
    window.setTimeout(() => document.getElementById('reportExportClose')?.focus(), 0);
}

function closeReportExportDialog() {
    if (reportExportBusy) return;
    if (reportDeviceExportState.previewTimer) {
        window.clearTimeout(reportDeviceExportState.previewTimer);
        reportDeviceExportState.previewTimer = null;
    }
    if (reportDeviceExportState.previewAbortController) {
        reportDeviceExportState.previewAbortController.abort();
        reportDeviceExportState.previewAbortController = null;
    }
    const backdrop = document.getElementById('reportExportBackdrop');
    if (!backdrop || backdrop.hidden) return;
    backdrop.hidden = true;
    backdrop.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('report-export-open');
    if (reportExportReturnFocus instanceof HTMLElement) reportExportReturnFocus.focus();
    reportExportReturnFocus = null;
}

async function handleReportExportDownload() {
    if (reportExportBusy || !ensureReportExportAllowed()) return;
    const type = getSelectedReportExportType();
    setReportExportBusy(true);
    const exportNoun = isBranchScopedRole() ? 'chi nhánh' : 'khu vực';
    setReportExportStatus(
        type === 'class_matrix'
            ? 'Đang đồng bộ dữ liệu lớp mới nhất…'
            : (type === 'region'
                ? `Đang đồng bộ báo cáo ${exportNoun}…`
                : (type === 'device_results' ? 'Đang tạo báo cáo kết quả làm bài theo thiết bị…' : 'Đang chuẩn bị file báo cáo…')),
        'info'
    );
    try {
        if (type === 'class_matrix') await refreshAssignmentsForClassExport();
        if (type === 'region') await ensureRegionMatrixForExport();
        if (type === 'activity' && activeDashboardView === 'technicians') {
            setReportExportStatus('Đang tải các trang dữ liệu chi tiết để xuất báo cáo…', 'info');
            technicianExportSessions = await fetchTechnicianSessionsForExport();
        }
        const descriptor = getReportExportPreview(type);
        const filename = await downloadXlsxReport(type, descriptor);
        setReportExportStatus(`Đã tạo “${filename}”. Trình duyệt đang tải file xuống.`, 'success');
    } catch (error) {
        console.error('Không thể xuất báo cáo.', error);
        setReportExportStatus(error?.message || 'Không thể tạo báo cáo. Vui lòng thử lại.', 'error');
    } finally {
        technicianExportSessions = null;
        setReportExportBusy(false);
        updateReportExportDialog();
    }
}

function initReportExport() {
    document.getElementById('exportBtn')?.addEventListener('click', openReportExportDialog);
    document.getElementById('reportExportClose')?.addEventListener('click', closeReportExportDialog);
    document.getElementById('reportExportCancel')?.addEventListener('click', closeReportExportDialog);
    document.getElementById('reportExportDownload')?.addEventListener('click', handleReportExportDownload);
    document.querySelectorAll('input[name="reportExportType"]').forEach(input => {
        input.addEventListener('change', () => {
            setReportExportStatus();
            updateReportExportDialog();
            if (input.checked) ensureReportExportTypeReady(input.value);
        });
    });

    document.getElementById('reportExportDeviceSelect')?.addEventListener('change', event => {
        reportDeviceExportState.deviceId = event.target.value || '';
        scheduleDeviceResultsPreview({ immediate: true });
    });
    document.getElementById('reportExportRegionSelect')?.addEventListener('change', event => {
        reportDeviceExportState.regionFilter = event.target.value || '';
        scheduleDeviceResultsPreview({ immediate: true });
    });
    document.getElementById('reportExportDateFrom')?.addEventListener('change', event => {
        reportDeviceExportState.from = event.target.value || '';
        syncReportExportPresetButtons();
        scheduleDeviceResultsPreview();
    });
    document.getElementById('reportExportDateTo')?.addEventListener('change', event => {
        reportDeviceExportState.to = event.target.value || '';
        syncReportExportPresetButtons();
        scheduleDeviceResultsPreview();
    });
    document.querySelectorAll('.report-export-preset-btn').forEach(button => {
        button.addEventListener('click', () => {
            const range = computeReportDatePreset(button.dataset.exportPreset);
            reportDeviceExportState.from = range.from;
            reportDeviceExportState.to = range.to;
            const fromInput = document.getElementById('reportExportDateFrom');
            const toInput = document.getElementById('reportExportDateTo');
            if (fromInput) fromInput.value = range.from;
            if (toInput) toInput.value = range.to;
            syncReportExportPresetButtons();
            scheduleDeviceResultsPreview({ immediate: true });
        });
    });

    document.getElementById('reportExportBackdrop')?.addEventListener('click', event => {
        if (event.target === event.currentTarget) closeReportExportDialog();
    });
    document.addEventListener('keydown', event => {
        const backdrop = document.getElementById('reportExportBackdrop');
        if (backdrop?.hidden) return;
        if (event.key === 'Escape') {
            const openSelect = document.querySelector('.searchable-select.open');
            if (openSelect) {
                event.preventDefault();
                openSelect.classList.remove('open');
                const trigger = openSelect.querySelector('.searchable-select-trigger');
                trigger?.setAttribute('aria-expanded', 'false');
                const popover = openSelect._searchablePopover || openSelect.querySelector('.searchable-select-popover');
                if (popover) popover.hidden = true;
                trigger?.focus();
                return;
            }
            event.preventDefault();
            closeReportExportDialog();
            return;
        }
        trapDialogFocus(event, backdrop.querySelector('.report-export-dialog'));
    });
}

const DONUT_COLORS = ['#e43f86', '#7953c7', '#39b8da', '#f5a623', '#3dcc72', '#a55bb5'];

function renderDeviceDonutChart(rows) {
    const donutContainer = document.getElementById('learnerDeviceDonut');
    const legendContainer = document.getElementById('learnerDeviceLegend');
    if (!donutContainer || !legendContainer) return;

    const practiceRows = rows.filter(isRecordedPracticeSession);
    const items = aggregateBy(practiceRows, 'device').sort((a, b) => b.sessions - a.sessions);
    const totalSessions = practiceRows.length;

    if (!items.length || !totalSessions) {
        donutContainer.innerHTML = '<div class="empty">Không có dữ liệu.</div>';
        legendContainer.innerHTML = '';
        return;
    }

    const R = 60;
    const C = 2 * Math.PI * R;
    let accumulatedOffset = 0;

    const svgPaths = items.map((item, index) => {
        const color = DONUT_COLORS[index % DONUT_COLORS.length];
        const percent = item.sessions / totalSessions;
        const dashArray = `${percent * C} ${C - percent * C}`;
        const strokeOffset = -accumulatedOffset;
        accumulatedOffset += percent * C;

        return `
            <circle class="donut-segment"
                cx="80" cy="80" r="${R}"
                fill="none"
                stroke="${color}"
                stroke-width="18"
                stroke-dasharray="${dashArray}"
                stroke-dashoffset="${strokeOffset}"
                data-device="${escapeHTML(item.name)}"
                data-sessions="${item.sessions}"
                data-percent="${Math.round(percent * 100)}%"
            />
        `;
    }).join('');

    donutContainer.innerHTML = `
        <svg viewBox="0 0 160 160" aria-hidden="true" focusable="false">
            ${svgPaths}
        </svg>
        <div class="donut-center-text">
            <span class="donut-center-val">${totalSessions}</span>
            <span class="donut-center-lbl">bài đã làm</span>
        </div>
    `;

    legendContainer.innerHTML = items.map((item, index) => {
        const color = DONUT_COLORS[index % DONUT_COLORS.length];
        const percent = Math.round((item.sessions / totalSessions) * 100);
        return `
            <button type="button" class="legend-item" data-device="${escapeHTML(item.name)}" title="Mở chi tiết bài làm">
                <div class="legend-label-group">
                    <span class="legend-dot" style="background: ${color};"></span>
                    <span class="legend-name">${escapeHTML(item.name)}</span>
                </div>
                <span class="legend-val">${item.sessions} bài (${percent}%)</span>
            </button>
        `;
    }).join('');

    const tooltip = document.getElementById('donutTooltip');
    const updateTooltip = (e, text) => {
        if (!tooltip) return;
        tooltip.textContent = text;
        tooltip.style.display = 'block';
        tooltip.style.left = `${e.clientX}px`;
        tooltip.style.top = `${e.clientY}px`;
    };
    const hideTooltip = () => {
        if (tooltip) tooltip.style.display = 'none';
    };

    donutContainer.querySelectorAll('.donut-segment').forEach(seg => {
        const device = seg.dataset.device;
        const sessionsCount = seg.dataset.sessions;
        const pct = seg.dataset.percent;
        seg.addEventListener('mousemove', (e) => updateTooltip(e, `${device}: ${sessionsCount} bài đã làm (${pct})`));
        seg.addEventListener('mouseleave', hideTooltip);
        seg.addEventListener('click', () => {
            hideTooltip();
            openDeviceSubModal(device, practiceRows);
        });
    });

    legendContainer.querySelectorAll('.legend-item').forEach(item => {
        const device = item.dataset.device;
        item.addEventListener('click', () => openDeviceSubModal(device, practiceRows));
    });
}

let currentSubModalData = {
    deviceName: '',
    allLabsList: [],
    activeFilter: 'all'
};

function openDeviceSubModal(deviceName, rows) {
    const modal = document.getElementById('deviceSubModal');
    const title = document.getElementById('subModalDeviceTitle');
    const subtitle = document.getElementById('subModalDeviceSubtitle');
    if (!modal) return;

    deviceSubModalReturnFocus = document.activeElement;
    const catalogItem = deviceCatalog.find(d => d.device === deviceName || d.device_name === deviceName || d.model === deviceName);
    const assignedLabs = catalogItem?.labs || [];
    const deviceSessions = rows.filter(item => item.device === deviceName);

    const labMap = new Map();

    assignedLabs.forEach(labName => {
        labMap.set(labName, {
            labName,
            sessions: []
        });
    });

    deviceSessions.forEach(session => {
        if (!labMap.has(session.lab)) {
            labMap.set(session.lab, {
                labName: session.lab,
                sessions: []
            });
        }
        const entry = labMap.get(session.lab);
        entry.sessions.push(session);
    });

    const allLabsList = [...labMap.values()].map(entry => {
        const guideCount = entry.sessions.filter(s => s.mode === 'Hướng dẫn').length;
        const practiceCount = entry.sessions.filter(s => s.mode === 'Thực hành').length;
        const totalCount = entry.sessions.length;

        let modeText = '';
        if (guideCount > 0 && practiceCount > 0) {
            modeText = `${guideCount} lần Hướng dẫn, ${practiceCount} lần Thực hành`;
        } else if (guideCount > 0) {
            modeText = `${guideCount} lần Hướng dẫn`;
        } else if (practiceCount > 0) {
            modeText = `${practiceCount} lần Thực hành`;
        } else {
            modeText = 'Chưa làm';
        }

        // Tính thứ tự lượt thực hành đạt chuẩn hoàn thành
        const sortedSessions = [...entry.sessions].sort((a, b) => {
            const timeA = parseDate(a.date).getTime() + (a.time ? parseTimeMs(a.time) : 0);
            const timeB = parseDate(b.date).getTime() + (b.time ? parseTimeMs(b.time) : 0);
            return timeA - timeB;
        });
        const practiceSessions = sortedSessions.filter(s => s.mode === 'Thực hành');
        const passIndex = practiceSessions.findIndex(isSuccessfulSession);
        const firstPassSession = passIndex !== -1 ? practiceSessions[passIndex] : null;
        const firstPassAttemptNo = firstPassSession
            ? (Number(firstPassSession.practiceAttemptNo) || passIndex + 1)
            : null;

        if (!totalCount) {
            return {
                ...entry,
                statusCategory: 'not_started',
                statusLabel: 'Chưa làm',
                badgeClass: 'status-notstarted',
                totalCount: 0,
                guideCount: 0,
                practiceCount: 0,
                firstPassAttemptNo: null,
                modeText: 'Chưa làm',
                lastDateTimeStr: 'N/A',
                lastDuration: '0 giây'
            };
        }
        const latest = [...entry.sessions].sort((a, b) => parseDate(b.date) - parseDate(a.date))[0];
        const isDone = entry.sessions.some(isSuccessfulSession);
        const hasUngradedCompletion = entry.sessions.some(session => session.status === 'Chưa có kết quả');
        const statusCategory = isDone ? 'done' : 'pending';
        const statusLabel = isDone ? 'Đã đạt' : (hasUngradedCompletion ? 'Chưa có kết quả' : 'Chưa đạt');
        const badgeClass = getStatusClass(statusLabel);
        const lastDateTimeStr = formatDateTime(latest.date, latest.time);
        const lastDuration = formatDuration(latest.duration);

        return {
            ...entry,
            latestSession: latest,
            statusCategory,
            statusLabel,
            badgeClass,
            totalCount,
            guideCount,
            practiceCount,
            firstPassAttemptNo,
            hasUngradedCompletion,
            modeText,
            lastDateTimeStr,
            lastDuration
        };
    });

    const totalLabsCount = allLabsList.length;
    const doneCount = allLabsList.filter(item => item.statusCategory === 'done').length;
    const pendingCount = allLabsList.filter(item => item.statusCategory === 'pending').length;
    const notStartedCount = allLabsList.filter(item => item.statusCategory === 'not_started').length;

    if (title) title.textContent = `Thiết bị — ${deviceName}`;
    if (subtitle) subtitle.textContent = `${totalLabsCount} bài lab trong quy trình của thiết bị ${deviceName}`;

    const totalLabsEl = document.getElementById('subModalTotalLabs');
    const completedCountEl = document.getElementById('subModalCompletedCount');
    const uncompletedCountEl = document.getElementById('subModalUncompletedCount');
    const unattemptedCountEl = document.getElementById('subModalUnattemptedCount');

    if (totalLabsEl) totalLabsEl.textContent = `${totalLabsCount} bài`;
    if (completedCountEl) completedCountEl.textContent = `${doneCount} bài`;
    if (uncompletedCountEl) uncompletedCountEl.textContent = `${pendingCount} bài`;
    if (unattemptedCountEl) unattemptedCountEl.textContent = `${notStartedCount} bài`;

    const cntAll = document.getElementById('cntAll');
    const cntDone = document.getElementById('cntDone');
    const cntPending = document.getElementById('cntPending');
    const cntNotStarted = document.getElementById('cntNotStarted');

    if (cntAll) cntAll.textContent = totalLabsCount;
    if (cntDone) cntDone.textContent = doneCount;
    if (cntPending) cntPending.textContent = pendingCount;
    if (cntNotStarted) cntNotStarted.textContent = notStartedCount;

    currentSubModalData = {
        deviceName,
        allLabsList,
        activeFilter: 'all'
    };

    document.querySelectorAll('.sub-filter-btn').forEach(btn => {
        const isActive = btn.dataset.subFilter === 'all';
        btn.classList.toggle('active', isActive);
        btn.setAttribute('aria-pressed', String(isActive));
    });

    renderSubModalLabList('all');

    modal.classList.add('visible');
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
    window.setTimeout(() => document.getElementById('subModalClose')?.focus(), 0);
}

function closeDeviceSubModal() {
    const modal = document.getElementById('deviceSubModal');
    if (!modal?.classList.contains('visible')) return;
    modal.classList.remove('visible');
    modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
    currentSubModalData = { deviceName: '', allLabsList: [], activeFilter: 'all' };
    document.getElementById('subModalLabList')?.replaceChildren();
    if (deviceSubModalReturnFocus instanceof HTMLElement) deviceSubModalReturnFocus.focus();
    deviceSubModalReturnFocus = null;
}

function renderSubModalLabList(filter) {
    const listEl = document.getElementById('subModalLabList');
    if (!listEl) return;

    let filtered = currentSubModalData.allLabsList || [];
    if (filter === 'done') {
        filtered = filtered.filter(item => item.statusCategory === 'done');
    } else if (filter === 'pending') {
        filtered = filtered.filter(item => item.statusCategory === 'pending');
    } else if (filter === 'not_started') {
        filtered = filtered.filter(item => item.statusCategory === 'not_started');
    }

    if (!filtered.length) {
        listEl.innerHTML = '<div class="empty">Không có bài lab nào phù hợp với bộ lọc.</div>';
        return;
    }

    listEl.innerHTML = filtered.map(item => {
        if (item.statusCategory === 'not_started') {
            return `
                <div class="sub-modal-item">
                    <div class="sub-modal-item-top">
                        <div class="sub-modal-item-title">${escapeHTML(item.labName)}</div>
                        <span class="status-pill status-notstarted">Chưa làm</span>
                    </div>
                    <div class="sub-modal-item-grid2x2">
                        <div class="sub-modal-cell">Gần nhất: <strong>Chưa làm</strong></div>
                        <div class="sub-modal-cell">Kết quả: <strong>Chưa có phiên làm bài</strong></div>
                        <div class="sub-modal-cell">Thực hành: <strong>0 lượt</strong></div>
                        <div class="sub-modal-cell">Hướng dẫn: <strong>0 lượt</strong></div>
                    </div>
                </div>
            `;
        }
        if (item.statusCategory === 'done') {
            const passDetail = item.firstPassAttemptNo === 1 
                ? 'Đạt ngay lần thực hành 1' 
                : (item.firstPassAttemptNo > 1 ? `Đạt ở lần thực hành thứ ${item.firstPassAttemptNo}` : 'Đã đạt');
            return `
                <div class="sub-modal-item">
                    <div class="sub-modal-item-top">
                        <div class="sub-modal-item-title">${escapeHTML(item.labName)}</div>
                        <span class="status-pill ${item.badgeClass}">${escapeHTML(item.statusLabel)}</span>
                    </div>
                    <div class="sub-modal-item-grid2x2">
                        <div class="sub-modal-cell">Gần nhất: <strong>${escapeHTML(item.lastDateTimeStr)}</strong> (${item.lastDuration})</div>
                        <div class="sub-modal-cell">Kết quả: <strong>${passDetail}</strong></div>
                        <div class="sub-modal-cell">Thực hành: <strong>${item.practiceCount} lượt</strong></div>
                        <div class="sub-modal-cell">Hướng dẫn: <strong>${item.guideCount} lượt</strong></div>
                    </div>
                </div>
            `;
        }
        return `
            <div class="sub-modal-item">
                <div class="sub-modal-item-top">
                    <div class="sub-modal-item-title">${escapeHTML(item.labName)}</div>
                    <span class="status-pill ${item.badgeClass}">${escapeHTML(item.statusLabel)}</span>
                </div>
                <div class="sub-modal-item-grid2x2">
                    <div class="sub-modal-cell">Gần nhất: <strong>${escapeHTML(item.lastDateTimeStr)}</strong> (${item.lastDuration})</div>
                    <div class="sub-modal-cell">Kết quả: <strong>${item.hasUngradedCompletion ? 'Đã nộp, chưa có kết quả chấm' : `Chưa đạt sau ${item.practiceCount} lượt thực hành`}</strong></div>
                    <div class="sub-modal-cell">Thực hành: <strong>${item.practiceCount} lượt</strong></div>
                    <div class="sub-modal-cell">Hướng dẫn: <strong>${item.guideCount} lượt</strong></div>
                </div>
            </div>
        `;
    }).join('');
}

function initSubModalEvents() {
    const modal = document.getElementById('deviceSubModal');
    const closeBtn = document.getElementById('subModalClose');
    if (closeBtn) {
        closeBtn.addEventListener('click', closeDeviceSubModal);
    }

    document.querySelectorAll('.sub-filter-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.sub-filter-btn').forEach(b => {
                b.classList.remove('active');
                b.setAttribute('aria-pressed', 'false');
            });
            btn.classList.add('active');
            btn.setAttribute('aria-pressed', 'true');
            const filter = btn.dataset.subFilter;
            renderSubModalLabList(filter);
        });
    });

    document.addEventListener('keydown', (event) => {
        if (!modal?.classList.contains('visible')) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            closeDeviceSubModal();
            return;
        }
        trapDialogFocus(event, modal.querySelector('.sub-modal-card'));
    });
    modal?.addEventListener('click', (event) => {
        if (event.target === modal) {
            event.stopPropagation();
            closeDeviceSubModal();
        }
    });
}

function initEvents() {
    els.learnerDetailClose?.addEventListener('click', () => {
        hideLearnerDetail();
        renderAll();
    });

    document.addEventListener('keydown', (event) => {
        if (event.defaultPrevented || !document.body.classList.contains('detail-open')) return;
        if (document.getElementById('deviceSubModal')?.classList.contains('visible')) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            hideLearnerDetail();
            renderAll();
            return;
        }
        trapDialogFocus(event, els.learnerDetailCard);
    });

    document.addEventListener('click', (event) => {
        if (!document.body.classList.contains('detail-open')) return;
        const path = event.composedPath();
        const insideCard = path.some(el => el.classList?.contains('learner-detail-card') || el.classList?.contains('sub-modal-backdrop') || el.classList?.contains('sub-modal-card') || el.getAttribute?.('data-learner') || el.getAttribute?.('data-open-technician'));
        if (insideCard) return;
        hideLearnerDetail();
        renderAll();
    });
}

function populatePopoverOptions(containerId, values, selectedSet, onCheckChange, searchVal = '', labelFn = null) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const labelOf = (val) => (labelFn ? labelFn(val) : val);
    const filteredValues = searchVal
        ? values.filter(v => String(labelOf(v)).toLowerCase().includes(searchVal.toLowerCase()))
        : values;

    if (!filteredValues.length) {
        container.innerHTML = '<div class="popover-empty">Không tìm thấy giá trị phù hợp.</div>';
        return;
    }

    container.innerHTML = filteredValues.map(val => {
        const checked = selectedSet.has(val) ? 'checked' : '';
        return `
            <label class="popover-option">
                <input type="checkbox" value="${escapeHTML(val)}" ${checked}>
                <span>${escapeHTML(labelOf(val))}</span>
            </label>
        `;
    }).join('');

    container.querySelectorAll('input[type="checkbox"]').forEach(checkbox => {
        checkbox.addEventListener('change', (e) => {
            if (e.target.checked) {
                selectedSet.add(e.target.value);
            } else {
                selectedSet.delete(e.target.value);
            }
            const filtersTechnicianSummary = activeDashboardView === 'technicians'
                && ['learnerKtvOptions', 'learnerEmailOptions', 'learnerRegionOptions', 'learnerDeviceOptions', 'learnerLabOptions'].includes(containerId);
            const commitFilterChange = () => {
                if (typeof onCheckChange === 'function') onCheckChange();
                state.realtimePage = 1;
                state.learnerTablePage = 1;
                state.learnerDetailPage = 1;
                if (filtersTechnicianSummary) {
                    void reloadTechnicianSummaries({ resetPage: true });
                } else {
                    renderAll();
                }
                return true;
            };
            if (suppressFilterRender) {
                // Header filters stage many checkbox changes and commit them once.
                // Preserve the server reload that would normally happen per change.
                deferredFilterCallback = commitFilterChange;
            } else {
                commitFilterChange();
            }
        });
    });
}

function filterSessionsByDate(startStr, endStr) {
    return sessions.filter(item => {
        if (!item.date) return false;
        const date = parseDate(item.date);
        if (isNaN(date.getTime()) || date.getTime() === 0) return false;

        if (startStr) {
            const start = parseDate(startStr);
            start.setHours(0, 0, 0, 0);
            if (date < start) return false;
        }

        if (endStr) {
            const end = parseDate(endStr);
            end.setHours(23, 59, 59, 999);
            if (date > end) return false;
        }

        return true;
    });
}

const DASHBOARD_VIEWS = {
    overview: {
        eyebrow: 'Tổng quan',
        title: 'Tổng quan thực hành KTV',
        subtitle: 'Trong tháng báo cáo đã chọn'
    },
    instructors: {
        eyebrow: 'Đào tạo',
        title: 'Theo dõi lớp học',
        subtitle: 'Tiến độ lũy kế; bài nộp trong kỳ báo cáo'
    },
    analytics: {
        eyebrow: 'Báo cáo vận hành',
        title: 'Báo cáo theo khu vực',
        subtitle: 'Phát sinh trong tháng/quý đã chọn; hoàn thành lũy kế đến cuối khoảng lọc'
    },
    class_matrix: {
        eyebrow: 'Báo cáo đào tạo',
        title: 'Báo cáo KTV theo lớp',
        subtitle: 'Tiến độ lũy kế của từng KTV trong lớp'
    },
    technicians: {
        eyebrow: 'Tra cứu',
        title: 'Tra cứu KTV',
        subtitle: 'Lịch sử, thiết bị và kết quả của từng KTV trong khoảng ngày đã chọn'
    },
    roster: {
        eyebrow: 'Quản trị nhân sự',
        title: 'Quản lý nhân sự',
        subtitle: 'Dữ liệu hồ sơ hiện tại; cập nhật danh sách từ Excel'
    },
    classes: {
        eyebrow: 'Quản trị đào tạo',
        title: 'Quản lý lớp',
        subtitle: 'Dữ liệu lớp hiện tại; chọn KTV và giao thiết bị'
    },
    directory: {
        eyebrow: 'Quản trị phân quyền',
        title: 'Danh bạ Admin Chi nhánh',
        subtitle: 'Quản lý danh sách nhân sự phân quyền Admin Chi nhánh / SOC và đồng bộ từ Excel'
    },
};

let activeDashboardView = 'overview';

function switchDashboardView(viewName, { updateHistory = true, focusHeading = true } = {}) {
    if (!Object.hasOwn(DASHBOARD_VIEWS, viewName)) return;
    if (viewName === 'directory' && state.currentUser && !state.permissions?.viewDirectory) {
        viewName = 'overview';
    }
    document.querySelectorAll('.header-filter-popover.open').forEach(wrapper => closeHeaderFilterPopover(wrapper));
    activeDashboardView = viewName;
    document.body.dataset.dashboardView = activeDashboardView;
    if (updateHistory) {
        const url = new URL(window.location.href);
        if (url.searchParams.get('view') !== viewName) {
            url.searchParams.set('view', viewName);
            window.history.pushState({}, '', url.toString());
        }
    }

    const masterContainer = document.querySelector('.dashboard-master-container');
    const masterViews = new Set(['overview', 'instructors', 'analytics', 'class_matrix']);
    if (masterContainer) masterContainer.hidden = !masterViews.has(activeDashboardView);

    document.querySelectorAll('.dashboard-page-view').forEach(section => {
        section.hidden = section.dataset.pageView !== activeDashboardView;
    });

    const viewCopy = DASHBOARD_VIEWS[activeDashboardView];
    const effectiveTitle = activeDashboardView === 'analytics' && isBranchScopedRole()
        ? 'Báo cáo theo chi nhánh'
        : viewCopy.title;
    const eyebrow = document.getElementById('pageEyebrow');
    const title = document.getElementById('pageTitle');
    const subtitle = document.getElementById('pageSubtitle');
    if (eyebrow) eyebrow.textContent = viewCopy.eyebrow;
    if (title) title.textContent = effectiveTitle;
    if (subtitle) subtitle.textContent = viewCopy.subtitle;
    document.title = `${effectiveTitle} | FTC`;

    document.querySelectorAll('.sidebar-link[data-dashboard-view]').forEach(link => {
        const isActive = link.dataset.dashboardView === activeDashboardView;
        link.classList.toggle('active', isActive);
        if (isActive) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
    });

    // Update matrix tab toggle buttons active state
    document.querySelectorAll('[data-matrix-tab-target]').forEach(btn => {
        const isActive = btn.dataset.matrixTabTarget === activeDashboardView;
        btn.classList.toggle('active', isActive);
        btn.setAttribute('aria-pressed', String(isActive));
    });

    if (activeDashboardView === 'overview' || activeDashboardView === 'analytics') {
        dashboardReport = dashboardReportsByView[activeDashboardView] || null;
    }
    const reportMissingForView = dashboardViewNeedsReport()
        && (!dashboardReport
            || !dashboardReportMatchesSelectedPeriod()
            || (activeDashboardView === 'analytics' && (!dashboardReport?.matrix || dashboardReport?.meta?.includes_branch_drilldown !== true))
            || (activeDashboardView === 'overview' && !dashboardReport?.summary));
    if (!reportMissingForView
        && state.dashboardReportStatus === 'loading'
        && dashboardReportLoadingView !== activeDashboardView) {
        state.dashboardReportStatus = 'ready';
        state.dashboardReportDetailsLoading = false;
    }
    const shouldReloadReport = state.dashboardDataLoaded
        && reportMissingForView
        && !(state.dashboardReportStatus === 'loading' && dashboardReportLoadingView === activeDashboardView);
    if (shouldReloadReport) {
        reloadDashboardReport();
    } else {
        renderAll();
    }
    if (activeDashboardView === 'roster') {
        setDataSourceLabel('Hồ sơ KTV từ cơ sở dữ liệu');
        if (!state.rosterLoaded) loadRosterList();
    } else if (activeDashboardView === 'classes') {
        setDataSourceLabel('Lớp học và bài giao từ cơ sở dữ liệu');
        if (state.classLoaded) renderTrainingClasses();
        else loadTrainingClasses();
    } else if (activeDashboardView === 'directory') {
        setDataSourceLabel('Danh bạ Admin Chi nhánh / SOC');
        if (state.directoryLoaded) {
            renderDirectorySummary();
            renderDirectoryTable();
            renderDirectoryPagination();
        } else {
            loadDirectoryList();
        }
    } else if (state.isAdmin) {
        setDataSourceLabel(state.dashboardDataLoaded ? 'Dữ liệu vận hành đã đồng bộ' : 'Đang đồng bộ dữ liệu vận hành');
        if (!state.dashboardDataLoaded) {
            loadDashboardFromApi().then(() => {
                if (dashboardViewNeedsTechnicianCatalog()) {
                    ensureDashboardTechnicianCatalogLoaded().catch(error => {
                        console.warn('Không tải được danh mục KTV.', error);
                        showToast('Chưa thể tải danh mục KTV.', 'error');
                    });
                }
                if (activeDashboardView === 'technicians') {
                    ensureTechnicianSummariesLoaded().catch(error => {
                        console.warn('Không tải được danh sách KTV tổng hợp.', error);
                        showToast('Chưa thể tải danh sách KTV.', 'error');
                    });
                }
                if (['instructors', 'class_matrix', 'analytics'].includes(activeDashboardView) && !state.assignmentsLoaded) {
                    ensureTrainingAssignmentsLoaded().catch(error => {
                        console.warn('Không đồng bộ được tiến độ lớp.', error);
                        showToast('Chưa thể đồng bộ dữ liệu tiến độ lớp.', 'error');
                    });
                }
            });
        } else if (['instructors', 'class_matrix', 'analytics'].includes(activeDashboardView) && !state.assignmentsLoaded) {
            ensureTrainingAssignmentsLoaded().catch(error => {
                console.warn('Không đồng bộ được tiến độ lớp.', error);
                showToast('Chưa thể đồng bộ dữ liệu tiến độ lớp.', 'error');
            });
        }
    }
    if (state.isAdmin && state.dashboardDataLoaded && dashboardViewNeedsSessions()) {
        ensureDashboardSessionsLoaded().catch(error => {
            console.warn('Không tải được dữ liệu phiên theo màn hình.', error);
            showToast('Chưa thể tải dữ liệu phiên chi tiết.', 'error');
        });
    }
    if (state.isAdmin && state.dashboardDataLoaded && activeDashboardView === 'technicians') {
        ensureTechnicianSummariesLoaded().catch(error => {
            console.warn('Không tải được danh sách KTV tổng hợp.', error);
            showToast('Chưa thể tải danh sách KTV.', 'error');
        });
    }
    if (state.isAdmin && state.dashboardDataLoaded && dashboardViewNeedsTechnicianCatalog()) {
        ensureDashboardTechnicianCatalogLoaded().catch(error => {
            console.warn('Không tải được danh mục KTV.', error);
            showToast('Chưa thể tải danh mục KTV.', 'error');
        });
    }
    window.requestAnimationFrame(() => {
        const activeView = document.querySelector(`.dashboard-page-view[data-page-view="${activeDashboardView}"]`);
        if (activeView) enhanceDashboardTables(activeView);
        if (focusHeading) document.getElementById('pageTitle')?.focus({ preventScroll: true });
    });
    revalidateStaleDashboardView(activeDashboardView);
}

function initDashboardViewRouting() {
    let requestedView = new URLSearchParams(window.location.search).get('view') || 'overview';
    if (requestedView === 'instructors') requestedView = 'class_matrix';
    activeDashboardView = Object.hasOwn(DASHBOARD_VIEWS, requestedView) ? requestedView : 'overview';
    document.body.dataset.dashboardView = activeDashboardView;

    const masterContainer = document.querySelector('.dashboard-master-container');
    const masterViews = new Set(['overview', 'analytics', 'class_matrix']);
    if (masterContainer) masterContainer.hidden = !masterViews.has(activeDashboardView);

    document.querySelectorAll('.dashboard-page-view').forEach(section => {
        section.hidden = section.dataset.pageView !== activeDashboardView;
    });

    const viewCopy = DASHBOARD_VIEWS[activeDashboardView];
    const effectiveTitle = activeDashboardView === 'analytics' && isBranchScopedRole()
        ? 'Báo cáo theo chi nhánh'
        : viewCopy.title;
    const eyebrow = document.getElementById('pageEyebrow');
    const title = document.getElementById('pageTitle');
    const subtitle = document.getElementById('pageSubtitle');
    if (eyebrow) eyebrow.textContent = viewCopy.eyebrow;
    if (title) title.textContent = effectiveTitle;
    if (subtitle) subtitle.textContent = viewCopy.subtitle;
    document.title = `${effectiveTitle} | FTC`;

    document.querySelectorAll('.sidebar-link[data-dashboard-view]').forEach(link => {
        const isActive = link.dataset.dashboardView === activeDashboardView;
        link.classList.toggle('active', isActive);
        if (isActive) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');

        link.addEventListener('click', (e) => {
            e.preventDefault();
            const view = link.dataset.dashboardView;
            if (view) switchDashboardView(view);
        });
    });

    document.querySelectorAll('[data-matrix-tab-target]').forEach(btn => {
        const isActive = btn.dataset.matrixTabTarget === activeDashboardView;
        btn.classList.toggle('active', isActive);
        btn.setAttribute('aria-pressed', String(isActive));
    });

    window.addEventListener('popstate', () => {
        const currentView = new URLSearchParams(window.location.search).get('view') || 'overview';
        if (Object.hasOwn(DASHBOARD_VIEWS, currentView) && currentView !== activeDashboardView) {
            switchDashboardView(currentView, { updateHistory: false, focusHeading: true });
        }
    });
}

function initSidebarNavigation() {
    const page = document.getElementById('appPage');
    const toggle = document.getElementById('sidebarToggle');

    const prefersCollapsed = safeStorageGet('ftc-dashboard-sidebar-collapsed') === 'true';
    if (prefersCollapsed && window.matchMedia('(min-width: 961px)').matches) {
        page?.classList.add('sidebar-collapsed');
        toggle?.setAttribute('aria-expanded', 'false');
        toggle?.setAttribute('aria-label', 'Mở rộng thanh điều hướng');
    }

    toggle?.addEventListener('click', () => {
        const collapsed = page?.classList.toggle('sidebar-collapsed') || false;
        toggle.setAttribute('aria-expanded', String(!collapsed));
        toggle.setAttribute('aria-label', collapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng');
        safeStorageSet('ftc-dashboard-sidebar-collapsed', String(collapsed));
    });
}

async function refreshManagementDashboardView(viewName) {
    setRefreshButtonBusy(true);
    let timerId = 0;
    let timedOut = false;
    const deadline = new Promise(resolve => {
        timerId = window.setTimeout(() => {
            timedOut = true;
            resolve('timeout');
        }, DASHBOARD_REFRESH_DEADLINE_MS);
    });
    const run = (async () => {
        if (viewName === 'classes') {
            setDashboardSyncState('syncing', 'Đang làm mới danh sách lớp');
            const succeeded = await loadTrainingClasses();
            if (timedOut) return false;
            if (succeeded) state.lastSuccessfulRefreshAt = new Date();
            setDashboardSyncState(succeeded ? 'ready' : 'stale');
            showToast(succeeded ? 'Danh sách lớp đã được cập nhật.' : 'Không thể làm mới danh sách lớp.', succeeded ? 'success' : 'error');
            return succeeded;
        }
        if (viewName === 'roster') {
            setDashboardSyncState('syncing', 'Đang làm mới danh sách KTV');
            const requests = [loadRosterList()];
            if (state.rosterTab === 'history') requests.push(loadRosterHistory());
            const results = await Promise.all(requests);
            if (timedOut) return false;
            const succeeded = results.every(Boolean);
            if (succeeded) state.lastSuccessfulRefreshAt = new Date();
            setDashboardSyncState(succeeded ? 'ready' : 'stale');
            showToast(succeeded ? 'Danh sách KTV đã được cập nhật.' : 'Không thể làm mới toàn bộ dữ liệu KTV.', succeeded ? 'success' : 'error');
            return succeeded;
        }
        if (viewName === 'directory') {
            setDashboardSyncState('syncing', 'Đang làm mới Danh bạ Admin Chi nhánh');
            const succeeded = await loadDirectoryList();
            if (timedOut) return false;
            if (succeeded) state.lastSuccessfulRefreshAt = new Date();
            setDashboardSyncState(succeeded ? 'ready' : 'stale');
            showToast(succeeded ? 'Danh bạ Admin Chi nhánh đã được cập nhật.' : 'Không thể làm mới Danh bạ Admin Chi nhánh.', succeeded ? 'success' : 'error');
            return succeeded;
        }
        return false;
    })();
    try {
        const result = await Promise.race([run, deadline]);
        if (result !== 'timeout') return result;
        refreshButtonBusyCount = 0;
        setRefreshButtonBusy(false);
        setDashboardSyncState('stale', state.lastSuccessfulRefreshAt
            ? formatDashboardSyncDetail(state.lastSuccessfulRefreshAt)
            : 'Máy chủ phản hồi chậm');
        showToast('Làm mới quá lâu. Dashboard vẫn giữ bản gần nhất, vui lòng thử lại.', 'error');
        return false;
    } finally {
        window.clearTimeout(timerId);
        if (!timedOut) setRefreshButtonBusy(false);
    }
}

function initDashboardExperience() {
    const refreshButton = document.getElementById('refreshDashboardBtn');
    refreshButton?.addEventListener('click', async () => {
        if (refreshButton.disabled || refreshButton.getAttribute('aria-busy') === 'true') return;
        try {
            if (activeDashboardView === 'classes' || activeDashboardView === 'roster' || activeDashboardView === 'directory') {
                await refreshManagementDashboardView(activeDashboardView);
                return;
            }
            if (!state.dashboardDataLoaded) {
                setRefreshButtonBusy(true);
                try {
                    const succeeded = await loadDashboardFromApi();
                    showToast(succeeded ? 'Dashboard đã được cập nhật.' : 'Không thể tải dữ liệu dashboard.', succeeded ? 'success' : 'error');
                } finally {
                    setRefreshButtonBusy(false);
                }
                return;
            }
            await refreshDashboardData({ force: false, announce: true });
        } catch (error) {
            console.warn('Làm mới dashboard thất bại.', error);
            showToast('Không thể làm mới dữ liệu. Vui lòng thử lại.', 'error');
        }
    });

    window.addEventListener('offline', () => {
        setDashboardSyncState('offline', state.lastSuccessfulRefreshAt
            ? formatDashboardSyncDetail(state.lastSuccessfulRefreshAt)
            : 'Thiết bị đang ngoại tuyến');
    });
    window.addEventListener('online', async () => {
        setDashboardSyncState('syncing', 'Đã có kết nối, đang kiểm tra dữ liệu mới');
        if (activeDashboardView === 'roster') await loadRosterList();
        else if (activeDashboardView === 'classes') await loadTrainingClasses();
        else if (state.dashboardDataLoaded) await refreshDashboardData();
        else if (state.isAdmin) await loadDashboardFromApi();
    });
}

/* ============================================================
   Roster (Quản lý KTV) — Admin
   ============================================================ */

function updateManagementSortIndicators(selector, activeKey, direction, dataKey) {
    document.querySelectorAll(selector).forEach(button => {
        const isSorted = button.dataset[dataKey] === activeKey;
        const mark = button.querySelector('.sort-mark');
        button.classList.toggle('is-sorted', isSorted);
        button.closest('th')?.setAttribute('aria-sort', isSorted
            ? (direction === 'asc' ? 'ascending' : 'descending')
            : 'none');
        if (mark) mark.textContent = isSorted ? (direction === 'asc' ? '↑' : '↓') : '↕';
    });
}

function activateRosterTab(tabName, { focus = false } = {}) {
    state.rosterTab = tabName;
    const tabs = [...document.querySelectorAll('[data-roster-tab]')];
    tabs.forEach(tab => {
        const isActive = tab.dataset.rosterTab === tabName;
        tab.classList.toggle('active', isActive);
        tab.setAttribute('aria-selected', String(isActive));
        tab.tabIndex = isActive ? 0 : -1;
        if (isActive && focus) tab.focus();
    });
    const panels = {
        list: document.getElementById('rosterListPanel'),
        import: document.getElementById('rosterImportPanel'),
        history: document.getElementById('rosterHistoryPanel')
    };
    Object.entries(panels).forEach(([name, panel]) => {
        if (panel) panel.hidden = name !== tabName;
    });
    if (tabName === 'list' && !state.rosterLoaded) loadRosterList();
    if (tabName === 'history' && !state.rosterHistoryLoaded) loadRosterHistory();
}

const rosterColumnFilterConfig = [
    { id: 'rosterEmployeeIdFilter', key: 'employeeId', facet: 'employeeIds', allLabel: 'Tất cả mã NV' },
    { id: 'rosterNameFilter', key: 'name', facet: 'names', allLabel: 'Tất cả họ tên' },
    { id: 'rosterEmailFilter', key: 'email', facet: 'emails', allLabel: 'Tất cả email' },
    { id: 'rosterJobTitleFilter', key: 'jobTitle', facet: 'jobTitles', allLabel: 'Tất cả vị trí' },
    { id: 'rosterRegionFilter', key: 'region', facet: 'regions', allLabel: 'Tất cả khu vực' },
    { id: 'rosterBranchFilter', key: 'branch', facet: 'branches', allLabel: 'Tất cả chi nhánh' },
    { id: 'rosterClassFilter', key: 'className', facet: 'classes', allLabel: 'Tất cả lớp' }
];

function getAdminFilterSelection(select) {
    if (!select) return null;
    const availableValues = [...select.options].filter(option => option.value && !option.disabled).map(option => option.value);
    const selectedValues = Array.isArray(select._selectedValues)
        ? select._selectedValues.filter(value => availableValues.includes(value))
        : (select.value && select.value !== 'all' ? [select.value] : availableValues);
    return selectedValues.length === availableValues.length ? null : selectedValues;
}

function updateAdminHeaderFilterState(select) {
    const wrapper = select?.closest('.admin-header-filter');
    if (!wrapper || !select) return;
    const selectedValues = getAdminFilterSelection(select);
    const isActive = Array.isArray(selectedValues);
    wrapper.classList.toggle('has-value', isActive);
    wrapper.title = isActive
        ? `${select.getAttribute('aria-label')}: ${selectedValues.length ? selectedValues.join(', ') : 'Không chọn giá trị nào'}`
        : (select.getAttribute('aria-label') || 'Lọc dữ liệu');
}

function populateAdminFilterSelect(id, values, allLabel, selectedValue = null) {
    const select = document.getElementById(id);
    if (!select) return;
    const normalizedValues = [...new Set((values || []).map(value => String(value || '').trim()).filter(Boolean))]
        .sort((left, right) => left.localeCompare(right, 'vi', { numeric: true, sensitivity: 'base' }));
    select.replaceChildren(new Option(allLabel, ''));
    normalizedValues.forEach(value => select.add(new Option(value, value)));
    const requestedValues = Array.isArray(selectedValue)
        ? selectedValue
        : (selectedValue && selectedValue !== 'all' ? [selectedValue] : normalizedValues);
    select._selectedValues = requestedValues.filter(value => normalizedValues.includes(value));
    select.value = select._selectedValues[0] || '';
    select.dispatchEvent(new Event('searchable-sync'));
    updateAdminHeaderFilterState(select);
}

function syncStaticAdminFilterSelect(id, selectedValue = null) {
    const select = document.getElementById(id);
    if (!select) return;
    const availableValues = [...select.options].filter(option => option.value && !option.disabled).map(option => option.value);
    const requestedValues = Array.isArray(selectedValue) ? selectedValue : availableValues;
    select._selectedValues = requestedValues.filter(value => availableValues.includes(value));
    select.value = select._selectedValues[0] || '';
    select.dispatchEvent(new Event('searchable-sync'));
    updateAdminHeaderFilterState(select);
}

function renderRosterFilterFacets() {
    const renderToken = ++state.rosterFacetRenderToken;
    let index = 0;
    const renderNext = () => {
        if (renderToken !== state.rosterFacetRenderToken) return;
        const config = rosterColumnFilterConfig[index++];
        if (!config) {
            syncStaticAdminFilterSelect('rosterStatusFilter', state.rosterStatusFilter);
            return;
        }
        populateAdminFilterSelect(
            config.id,
            state.rosterFilterFacets[config.facet],
            config.allLabel,
            state.rosterColumnFilters[config.key]
        );
        window.requestAnimationFrame(renderNext);
    };
    renderNext();
}

const EMPTY_FILTER_SENTINEL = '__FTC_NONE_SELECTED__';
const ROSTER_STATUS_VALUES = ['active', 'terminated'];

// `getAdminFilterSelection` returns null when every status is selected. An empty
// status param makes the API fall back to its 'active' default, so "Tất cả trạng
// thái" must be sent as the explicit list of statuses instead.
function getRosterStatusRequestValues() {
    return Array.isArray(state.rosterStatusFilter) ? state.rosterStatusFilter : ROSTER_STATUS_VALUES;
}

function appendFilterSelection(params, key, selection) {
    if (!Array.isArray(selection)) return;
    const values = selection.length ? selection : [EMPTY_FILTER_SENTINEL];
    values.forEach(value => params.append(`${key}[]`, value));
}

function appendRosterFilters(params) {
    params.set('ktv_scope', state.rosterKtvScope || 'reportable');
    appendFilterSelection(params, 'status', getRosterStatusRequestValues());
    Object.entries(state.rosterColumnFilters).forEach(([key, value]) => {
        appendFilterSelection(params, key, value);
    });
    return params;
}

function initRoster() {
    if (state.rosterInitialized) return;
    state.rosterInitialized = true;

    document.querySelectorAll('[data-roster-tab]').forEach(btn => {
        btn.addEventListener('click', () => activateRosterTab(btn.dataset.rosterTab));
        btn.addEventListener('keydown', event => {
            const tabs = [...document.querySelectorAll('[data-roster-tab]')];
            const currentIndex = tabs.indexOf(btn);
            let nextIndex = currentIndex;
            if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % tabs.length;
            else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
            else if (event.key === 'Home') nextIndex = 0;
            else if (event.key === 'End') nextIndex = tabs.length - 1;
            else return;
            event.preventDefault();
            activateRosterTab(tabs[nextIndex].dataset.rosterTab, { focus: true });
        });
    });

    document.getElementById('rosterKtvScopeFilter')?.addEventListener('change', e => {
        state.rosterKtvScope = e.target.value || 'reportable';
        state.rosterPage = 1;
        state.rosterMetaLoaded = false;
        Object.keys(state.rosterColumnFilters).forEach(key => {
            state.rosterColumnFilters[key] = null;
        });
        loadRosterList();
    });

    document.getElementById('rosterStatusFilter')?.addEventListener('change', e => {
        state.rosterStatusFilter = getAdminFilterSelection(e.target);
        updateAdminHeaderFilterState(e.target);
        state.rosterPage = 1;
        loadRosterList();
    });

    rosterColumnFilterConfig.forEach(config => {
        document.getElementById(config.id)?.addEventListener('change', event => {
            state.rosterColumnFilters[config.key] = getAdminFilterSelection(event.target);
            updateAdminHeaderFilterState(event.target);
            state.rosterPage = 1;
            loadRosterList();
        });
    });

    const uploadZone = document.getElementById('rosterUploadZone');
    const fileInput = document.getElementById('rosterFileInput');
    if (uploadZone && fileInput) {
        uploadZone.addEventListener('dragover', e => { e.preventDefault(); uploadZone.classList.add('dragover'); });
        uploadZone.addEventListener('dragleave', () => uploadZone.classList.remove('dragover'));
        uploadZone.addEventListener('drop', e => {
            e.preventDefault();
            uploadZone.classList.remove('dragover');
            const file = e.dataTransfer?.files?.[0];
            if (file) handleRosterFile(file);
        });
        document.getElementById('rosterFileBtn')?.addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', () => {
            if (fileInput.files?.[0]) handleRosterFile(fileInput.files[0]);
        });
    }

    document.getElementById('rosterConfirmImportBtn')?.addEventListener('click', confirmRosterImport);
    document.getElementById('rosterCancelImportBtn')?.addEventListener('click', cancelRosterImport);

    document.getElementById('rosterEditClose')?.addEventListener('click', closeRosterEdit);
    document.getElementById('rosterEditCancelBtn')?.addEventListener('click', closeRosterEdit);
    document.getElementById('rosterEditBackdrop')?.addEventListener('click', e => {
        if (e.target === e.currentTarget) closeRosterEdit();
    });
    document.getElementById('rosterEditBackdrop')?.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            event.preventDefault();
            closeRosterEdit();
            return;
        }
        trapDialogFocus(event, document.getElementById('rosterEditDialog'));
    });
    document.getElementById('rosterEditForm')?.addEventListener('submit', submitRosterEdit);
    document.getElementById('rosterEditRegionId')?.addEventListener('change', updateRosterEditBranch);

    document.getElementById('rosterTableBody')?.addEventListener('click', e => {
        if (e.target.closest('[data-roster-retry]')) {
            loadRosterList();
            return;
        }
        const delBtn = e.target.closest('[data-delete-employee-id]');
        if (delBtn?.dataset.deleteEmployeeId) {
            deleteRosterMember(delBtn.dataset.deleteEmployeeId, delBtn);
            return;
        }
        const btn = e.target.closest('.roster-edit-btn');
        if (btn?.dataset.employeeId) openRosterEdit(btn.dataset.employeeId);
    });

    document.getElementById('rosterPagination')?.addEventListener('click', e => {
        const btn = e.target.closest('.roster-page-btn');
        if (btn && !btn.disabled && btn.dataset.page) rosterGoPage(Number(btn.dataset.page));
    });
}

function rosterFilterQuerystring() {
    return appendRosterFilters(new URLSearchParams()).toString();
}

async function loadRosterList() {
    const requestSequence = ++state.rosterRequestSequence;
    state.rosterLoaded = false;
    const tbody = document.getElementById('rosterTableBody');
    const preserveVisibleRows = Boolean(state.rosterItems.length && tbody?.children.length);
    if (tbody) {
        tbody.setAttribute('aria-busy', 'true');
        tbody.classList.toggle('is-refreshing', preserveVisibleRows);
        if (!preserveVisibleRows) {
            tbody.innerHTML = '<tr class="table-loading-row"><td colspan="9"><div class="table-state"><span class="table-state-spinner" aria-hidden="true"></span><span>Đang tải danh sách KTV…</span></div></td></tr>';
        }
    }
    document.querySelectorAll('#rosterPagination .roster-page-btn').forEach(button => { button.disabled = true; });
    if (activeDashboardView === 'roster') setDashboardSyncState('syncing', 'Đang tải hồ sơ KTV');
    try {
        const params = appendRosterFilters(new URLSearchParams());
        params.set('page', String(state.rosterPage));
        params.set('include_meta', '0');
        const resp = await fetchWithTimeout(`${API_BASE_URL}/roster/list?${params}`, {}, 25_000);
        if (!resp.ok) {
            let detail = '';
            try {
                const body = await resp.json();
                detail = body?.error?.message || body?.message || resp.statusText || '';
            } catch (_e) { /* ignore */ }
            const err = new Error(`Failed to load roster: HTTP ${resp.status}`);
            err.status = resp.status;
            err.serverMessage = detail;
            throw err;
        }
        const json = await readResponseJson(resp);
        if (requestSequence !== state.rosterRequestSequence) return false;
        const data = json.data || {};
        state.rosterItems = data.items || [];
        state.rosterTotal = data.total || 0;
        state.rosterLoaded = true;
        renderRosterList();
        void loadRosterMeta();
        markViewLoaded('roster');
        if (activeDashboardView === 'roster') {
            state.lastSuccessfulRefreshAt = new Date();
            setDashboardSyncState('ready');
        }
        return true;
    } catch (err) {
        if (requestSequence !== state.rosterRequestSequence) return false;
        console.error('loadRosterList error:', err);
        const status = err?.status;
        const hint = status === 401 || status === 403
            ? 'Bạn không có quyền xem danh sách KTV.'
            : (status === 500 ? 'Máy chủ báo lỗi khi xử lý yêu cầu.' : 'Vui lòng kiểm tra kết nối và thử lại.');
        if (tbody && !preserveVisibleRows) {
            tbody.innerHTML = `<tr><td colspan="9"><div class="table-state is-error"><strong>Không tải được danh sách KTV</strong><span>${escapeHTML(hint)}${status ? ` (HTTP ${status})` : ''}</span><button type="button" class="button secondary" data-roster-retry>Thử lại</button></div></td></tr>`;
        } else if (preserveVisibleRows) {
            showToast(`${hint}${status ? ` (HTTP ${status})` : ''}`, 'error');
        }
        if (activeDashboardView === 'roster') setDashboardSyncState(navigator.onLine ? 'stale' : 'offline', 'Không thể tải hồ sơ KTV');
        return false;
    } finally {
        if (requestSequence === state.rosterRequestSequence) {
            tbody?.removeAttribute('aria-busy');
            tbody?.classList.remove('is-refreshing');
        }
    }
}

async function loadRosterMeta(force = false) {
    if (state.rosterMetaLoaded && !force) return true;
    if (state.rosterMetaRequest && !force) return state.rosterMetaRequest;

    const request = (async () => {
        try {
            const metaParams = new URLSearchParams();
            metaParams.set('ktv_scope', state.rosterKtvScope || 'reportable');
            const response = await fetchWithTimeout(`${API_BASE_URL}/roster/meta?${metaParams}`, {}, 25_000);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const json = await response.json();
            const data = json.data || {};
            state.rosterStats = data.stats || null;
            state.rosterFilterFacets = data.facets || state.rosterFilterFacets;
            state.rosterMetaLoaded = true;
            renderRosterFilterFacets();
            return true;
        } catch (error) {
            console.error('loadRosterMeta error:', error);
            return false;
        } finally {
            if (state.rosterMetaRequest === request) state.rosterMetaRequest = null;
        }
    })();
    state.rosterMetaRequest = request;
    return request;
}

async function loadRosterRegions() {
    if (state.rosterRegionsLoaded) return;
    const query = lastDashboardVersion ? `?v=${encodeURIComponent(lastDashboardVersion)}` : '';
    const resp = await fetchWithTimeout(`${API_BASE_URL}/roster/regions${query}`, { cache: 'force-cache' }, 25_000);
    if (!resp.ok) throw new Error('Không tải được danh mục khu vực.');
    const json = await resp.json();
    state.rosterRegions = json.data?.items || [];
    state.rosterRegionsLoaded = true;
}

function renderRosterRegionOptions(selectedRegionId = '') {
    const select = document.getElementById('rosterEditRegionId');
    if (!select) return;
    const options = state.rosterRegions.map(region => {
        const id = region.unit_id || region.unitId || '';
        const name = region.region_name || region.regionName || region.region_code || region.regionCode || '';
        const branch = region.unit_name || region.unitName || region.branch_name || region.branchName || 'Chưa có chi nhánh';
        const code = region.region_code || region.regionCode || '';
        const label = `${branch} · ${name}${code ? ` (${code})` : ''}`;
        return `<option value="${escapeHTML(id)}">${escapeHTML(label)}</option>`;
    }).join('');
    select.innerHTML = '<option value="">FTC</option>' + options;
    select.value = selectedRegionId || '';
}

function updateRosterEditBranch() {
    const unitId = document.getElementById('rosterEditRegionId')?.value || '';
    const region = state.rosterRegions.find(item => (item.unit_id || item.unitId) === unitId);
    const branchInput = document.getElementById('rosterEditBranchName');
    const unitCodeInput = document.getElementById('rosterEditUnitCode');
    const unitNameInput = document.getElementById('rosterEditUnitName');
    if (branchInput) branchInput.value = region?.unit_name || region?.unitName || region?.branch_name || region?.branchName || '';
    if (unitCodeInput) unitCodeInput.value = region?.unit_code || region?.unitCode || '';
    if (unitNameInput) unitNameInput.value = region?.unit_name || region?.unitName || '';
}

function renderRosterList() {
    renderRosterTableBody();
    renderRosterPagination();
}

function renderRosterTableBody() {
    const tbody = document.getElementById('rosterTableBody');
    if (!tbody) return;
    if (!state.rosterItems.length) {
        tbody.innerHTML = '<tr><td colspan="9"><div class="table-state"><strong>Không tìm thấy hồ sơ KTV</strong><span>Hãy thử thay đổi các bộ lọc ở tiêu đề cột.</span></div></td></tr>';
        return;
    }
    const canEdit = Boolean(state.permissions?.editRoster);
    const canDelete = Boolean(state.permissions?.deleteRoster);
    tbody.innerHTML = state.rosterItems.map(item => {
        const terminated = item.is_terminated || item.isTerminated;
        const isNonReportable = item.is_reportable_ktv === false || item.isReportableKtv === false;
        const nonReportablePill = isNonReportable ? ' <span class="badge-non-reportable" title="Lưu hồ sơ FTEL nhưng không tính vào mẫu số báo cáo KTV">Khối ngoài</span>' : '';
        const badge = (terminated ? '<span class="badge-terminated">Đã nghỉ</span>' : '<span class="badge-active">Đang công tác</span>') + nonReportablePill;
        const rawEmployeeId = item.employee_id || item.employeeId || '';
        const eid = escapeHTML(rawEmployeeId);
        const employeeCell = eid || '<span title="Có thể bổ sung qua lần import hồ sơ nhân sự sau">Chưa cập nhật</span>';
        const region = escapeHTML(item.region_name || item.regionName || item.dashboard_region || item.dashboardRegion || 'FTC');
        const branch = escapeHTML(item.branch_name || item.branchName || '—');
        let actionHtml = '<span class="rbac-readonly-badge" title="Role hiện tại chỉ được xem danh sách KTV">Chỉ xem</span>';
        if (canEdit || canDelete) {
            const buttons = [];
            if (canEdit) {
                buttons.push(rawEmployeeId
                    ? `<button type="button" class="button secondary roster-edit-btn" data-employee-id="${eid}" aria-label="Sửa hồ sơ ${escapeHTML(item.display_name || item.displayName || rawEmployeeId)}">Sửa</button>`
                    : '<button type="button" class="button secondary roster-edit-btn" title="Bổ sung mã nhân viên bằng chức năng import hồ sơ" disabled>Chờ MNV</button>');
            }
            if (canDelete && rawEmployeeId && !terminated) {
                buttons.push(`<button type="button" class="button secondary danger-ghost roster-delete-btn" data-delete-employee-id="${eid}" aria-label="Xóa KTV ${escapeHTML(item.display_name || item.displayName || rawEmployeeId)}">Xóa</button>`);
            }
            actionHtml = buttons.length ? `<div class="table-action-group">${buttons.join('')}</div>` : '<span class="rbac-readonly-badge">Chỉ xem</span>';
        }
        return `<tr>
            <td>${employeeCell}</td>
            <td>${escapeHTML(item.display_name || item.displayName || '')}</td>
            <td>${escapeHTML(item.email || '')}</td>
            <td>${escapeHTML(item.job_title || item.jobTitle || '')}</td>
            <td>${region}</td>
            <td>${branch}</td>
            <td>${escapeHTML(item.class_name || item.className || 'Chưa xếp lớp')}</td>
            <td>${badge}</td>
            <td>${actionHtml}</td>
        </tr>`;
    }).join('');
}

let activeConfirmResolver = null;
let confirmDialogReturnFocus = null;

function showConfirmDialog({
    title = 'Xác nhận thao tác',
    message = '',
    detail = '',
    confirmText = 'Xác nhận',
    cancelText = 'Hủy',
    tone = 'primary',
} = {}) {
    const backdrop = document.getElementById('confirmActionBackdrop');
    const dialog = document.getElementById('confirmActionDialog');
    const iconEl = document.getElementById('confirmActionIcon');
    const titleEl = document.getElementById('confirmActionTitle');
    const msgEl = document.getElementById('confirmActionMessage');
    const detailEl = document.getElementById('confirmActionDetail');
    const cancelBtn = document.getElementById('confirmActionCancelBtn');
    const confirmBtn = document.getElementById('confirmActionConfirmBtn');
    if (!backdrop || !dialog || !cancelBtn || !confirmBtn) {
        return Promise.resolve(false);
    }

    if (typeof activeConfirmResolver === 'function') {
        activeConfirmResolver(false);
        activeConfirmResolver = null;
    }

    const safeTone = (tone === 'danger' || tone === 'warning') ? tone : 'primary';
    if (titleEl) titleEl.textContent = title;
    if (msgEl) msgEl.textContent = message;
    if (detailEl) {
        detailEl.textContent = detail;
        detailEl.hidden = !detail;
    }
    cancelBtn.textContent = cancelText;
    confirmBtn.textContent = confirmText;
    confirmBtn.classList.remove('is-danger', 'is-warning');
    if (safeTone === 'danger' || safeTone === 'warning') {
        confirmBtn.classList.add(`is-${safeTone}`);
    }
    if (iconEl) {
        iconEl.className = `confirm-modal-icon is-${safeTone}`;
        iconEl.innerHTML = safeTone === 'danger'
            ? '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>'
            : safeTone === 'warning'
                ? '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>'
                : '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>';
    }

    confirmDialogReturnFocus = document.activeElement;
    backdrop.hidden = false;
    backdrop.classList.add('visible');
    backdrop.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');

    return new Promise(resolve => {
        const finish = result => {
            backdrop.removeEventListener('click', onBackdropClick);
            backdrop.removeEventListener('keydown', onKeyDown);
            cancelBtn.removeEventListener('click', onCancel);
            confirmBtn.removeEventListener('click', onConfirm);
            backdrop.hidden = true;
            backdrop.classList.remove('visible');
            backdrop.setAttribute('aria-hidden', 'true');
            if (!document.querySelector('.sub-modal-backdrop.visible')) {
                document.body.classList.remove('modal-open');
            }
            activeConfirmResolver = null;
            if (confirmDialogReturnFocus instanceof HTMLElement) {
                confirmDialogReturnFocus.focus();
            }
            confirmDialogReturnFocus = null;
            resolve(Boolean(result));
        };
        const onCancel = () => finish(false);
        const onConfirm = () => finish(true);
        const onBackdropClick = event => {
            if (event.target === backdrop) finish(false);
        };
        const onKeyDown = event => {
            if (event.key === 'Escape') {
                event.preventDefault();
                finish(false);
                return;
            }
            trapDialogFocus(event, dialog);
        };
        activeConfirmResolver = finish;
        backdrop.addEventListener('click', onBackdropClick);
        backdrop.addEventListener('keydown', onKeyDown);
        cancelBtn.addEventListener('click', onCancel);
        confirmBtn.addEventListener('click', onConfirm);
        window.setTimeout(() => (safeTone === 'danger' ? cancelBtn : confirmBtn).focus(), 0);
    });
}

function buildPaginationButtonsHtml(currentPage, totalPages, extraBtnClass = '') {
    const cls = ['roster-page-btn', extraBtnClass].filter(Boolean).join(' ');
    const safeTotal = Math.max(1, Number(totalPages) || 1);
    const safeCurrent = Math.min(safeTotal, Math.max(1, Number(currentPage) || 1));

    const pages = [];
    if (safeTotal <= 7) {
        for (let i = 1; i <= safeTotal; i++) pages.push(i);
    } else {
        pages.push(1);
        const start = Math.max(2, safeCurrent - 1);
        const end = Math.min(safeTotal - 1, safeCurrent + 1);
        if (start > 2) pages.push('...');
        for (let i = start; i <= end; i++) pages.push(i);
        if (end < safeTotal - 1) pages.push('...');
        pages.push(safeTotal);
    }

    const numButtons = pages.map(p => {
        if (p === '...') return '<span class="roster-page-ellipsis" aria-hidden="true">…</span>';
        const isCurrent = p === safeCurrent;
        return `<button type="button" class="${cls}${isCurrent ? ' is-current' : ''}" data-page="${p}" aria-label="Trang ${p}"${isCurrent ? ' aria-current="page" disabled' : ''}>${p}</button>`;
    }).join('');

    return `
        <button type="button" class="${cls}" data-page="${safeCurrent - 1}" aria-label="Trang trước"${safeCurrent <= 1 ? ' disabled' : ''}>Trước</button>
        ${numButtons}
        <button type="button" class="${cls}" data-page="${safeCurrent + 1}" aria-label="Trang sau"${safeCurrent >= safeTotal ? ' disabled' : ''}>Sau</button>
    `;
}

async function deleteRosterMember(employeeId, triggerBtn = null) {
    if (!state.permissions?.deleteRoster) {
        showToast('Tài khoản hiện tại không có quyền xóa KTV.', 'error');
        return;
    }
    const item = state.rosterItems.find(i => (i.employee_id || i.employeeId) === employeeId);
    const nameLabel = item?.display_name || item?.displayName || employeeId;
    const confirmed = await showConfirmDialog({
        title: 'Đánh dấu KTV đã nghỉ',
        message: `Xác nhận đánh dấu đã nghỉ (xóa mềm) KTV “${nameLabel}” (${employeeId})?`,
        detail: 'Lịch sử phiên thực hành cũ của KTV vẫn được giữ nguyên.',
        confirmText: 'Xác nhận nghỉ',
        tone: 'danger',
    });
    if (!confirmed) {
        return;
    }
    if (triggerBtn) triggerBtn.disabled = true;
    try {
        const resp = await fetch(`${API_BASE_URL}/roster/${encodeURIComponent(employeeId)}`, {
            method: 'DELETE',
            headers: { 'Accept': 'application/json' },
        });
        if (!resp.ok) {
            const err = await resp.json().catch(() => ({}));
            showToast(err.error?.message || 'Xóa KTV thất bại.', 'error');
            return;
        }
        state.rosterLoaded = false;
        state.rosterMetaLoaded = false;
        await Promise.allSettled([
            loadRosterList(),
            refreshDashboardData({ force: true }),
        ]);
        showToast(`Đã đánh dấu nghỉ (xóa mềm) KTV ${nameLabel}.`, 'success');
    } catch (err) {
        showToast(`Không thể xóa KTV: ${err.message}`, 'error');
    } finally {
        if (triggerBtn) triggerBtn.disabled = false;
    }
}

function renderRosterPagination() {
    const el = document.getElementById('rosterPagination');
    if (!el) return;
    const totalPages = Math.max(1, Math.ceil(state.rosterTotal / 50));
    el.innerHTML = `
        <span>Trang ${state.rosterPage} / ${totalPages} — ${formatNumber.format(state.rosterTotal)} kết quả</span>
        <div class="roster-pagination-btns">${buildPaginationButtonsHtml(state.rosterPage, totalPages)}</div>
    `;
}

function rosterGoPage(page) {
    state.rosterPage = page;
    loadRosterList();
}

/* --- Import --- */

const rosterAuditFieldLabels = {
    email: 'Email',
    display_name: 'Họ tên',
    role: 'Vai trò',
    employee_id: 'Mã NV',
    job_title: 'Vị trí',
    class_code: 'Mã lớp',
    unit_id: 'Đơn vị',
    unit_code: 'Mã đơn vị',
    unit_name: 'Tên đơn vị',
    region_code: 'Mã khu vực',
    dashboard_region: 'Khu vực dashboard',
    region_id: 'Vùng',
    employee_source: 'Nguồn hồ sơ',
    employee_seed_batch: 'Đợt đồng bộ',
    is_terminated: 'Trạng thái nghỉ việc',
    termination_date: 'Ngày nghỉ việc',
    termination_reason: 'Lý do nghỉ việc'
};

function rosterAuditValue(value) {
    if (value === null || value === undefined || value === '') return 'Trống';
    if (value === true) return 'Có';
    if (value === false) return 'Không';
    return String(value);
}

function renderRosterFieldChanges(fields) {
    const entries = Object.entries(fields || {});
    if (!entries.length) return '';
    return `<ul>${entries.map(([field, values]) => {
        const label = rosterAuditFieldLabels[field] || field;
        const from = rosterAuditValue(values?.from);
        const to = rosterAuditValue(values?.to);
        return `<li><strong>${escapeHTML(label)}:</strong> ${escapeHTML(from)} → ${escapeHTML(to)}</li>`;
    }).join('')}</ul>`;
}

function handleRosterFile(file) {
    if (!file.name.toLowerCase().endsWith('.xlsx')) {
        showToast('Vui lòng chọn đúng file Excel định dạng .xlsx.', 'error');
        return;
    }
    state.rosterImportFile = file;
    state.rosterPreviewData = null;
    const info = document.getElementById('rosterFileInfo');
    if (info) {
        info.hidden = false;
        info.textContent = `${file.name} (${(file.size / 1024).toFixed(1)} KB)`;
    }
    document.getElementById('rosterPreview').hidden = true;
    document.getElementById('rosterImportResult').hidden = true;
    document.getElementById('rosterImportActions').hidden = false;
    const importButton = document.getElementById('rosterConfirmImportBtn');
    if (importButton) {
        importButton.disabled = true;
        importButton.textContent = 'Đang kiểm tra file...';
    }
    doRosterPreview(file);
}

async function doRosterPreview(file) {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('dry_run', 'true');
    try {
        const resp = await fetch(`${API_BASE_URL}/roster/import`, { method: 'POST', body: formData });
        const json = await resp.json().catch(() => ({}));
        if (!resp.ok) throw new Error(json.error?.message || `Kiểm tra file thất bại (HTTP ${resp.status})`);
        if (state.rosterImportFile !== file) return;
        const data = json.data || {};
        state.rosterPreviewData = data;
        if (Number(data.error_count || data.errorCount || 0) > 0) state.rosterHistoryLoaded = false;
        renderRosterPreview(data);
        const importButton = document.getElementById('rosterConfirmImportBtn');
        if (importButton) {
            const importType = String(data.import_type || data.importType || 'hr_roster');
            const rowCount = importType === 'branch_directory'
                ? Number(data.valid_rows || data.validRows || 0)
                : Number(data.totalRows || data.total_rows || 0);
            const canImport = data.canImport !== false
                && data.can_import !== false
                && rowCount > 0
                && Number(data.error_count || data.errorCount || 0) === 0;
            importButton.disabled = !canImport;
            importButton.textContent = !canImport
                ? 'File chưa hợp lệ'
                : (importType === 'branch_directory' ? 'Nhập Danh bạ Admin CN' : 'Nhập danh sách nhân sự');
        }
    } catch (err) {
        if (state.rosterImportFile !== file) return;
        state.rosterPreviewData = null;
        state.rosterHistoryLoaded = false;
        console.error('Roster preview error:', err);
        renderRosterPreviewFailure(err.message || String(err));
        const importButton = document.getElementById('rosterConfirmImportBtn');
        if (importButton) {
            importButton.disabled = true;
            importButton.textContent = 'Không thể nhập';
        }
    }
}

function renderRosterPreviewFailure(message) {
    const container = document.getElementById('rosterPreview');
    if (!container) return;
    container.hidden = false;

    document.getElementById('rosterPreviewStats')?.replaceChildren();
    document.getElementById('rosterPreviewChanges')?.replaceChildren();
    const errorsEl = document.getElementById('rosterPreviewErrors');
    if (errorsEl) {
        errorsEl.hidden = false;
        errorsEl.classList.add('is-visible');
        errorsEl.innerHTML = `<h4>Không thể đọc file</h4><p>${escapeHTML(message)}</p>`;
    }
}

function renderRosterPreview(data) {
    const container = document.getElementById('rosterPreview');
    if (!container) return;
    container.hidden = false;

    const importType = String(data.import_type || data.importType || 'hr_roster');
    const isDirectoryFile = importType === 'branch_directory';

    const statsEl = document.getElementById('rosterPreviewStats');
    if (statsEl) {
        if (isDirectoryFile) {
            statsEl.innerHTML = `
                <span class="roster-preview-stat stat-update">Nhận diện: File Danh bạ Admin CN</span>
                <span class="roster-preview-stat">Hợp lệ: ${data.valid_rows || 0} / ${data.total_rows || 0}</span>
                <span class="roster-preview-stat stat-insert">Thêm mới: ${data.inserted || 0}</span>
                <span class="roster-preview-stat stat-update">Cập nhật: ${data.updated || 0}</span>
                <span class="roster-preview-stat">Không đổi: ${data.unchanged || 0}</span>
                <span class="roster-preview-stat stat-terminate">Ngừng hoạt động: ${data.inactive_rows || 0}</span>
                <span class="roster-preview-stat stat-reactivate">Bỏ qua (HO/TINPNC/Test): ${data.skipped_excluded || 0}</span>
                <span class="roster-preview-stat">Gộp trùng: ${data.deduplicated || 0}</span>
                <span class="roster-preview-stat stat-error">Lỗi: ${data.error_count || 0}</span>
            `;
        } else {
            const activeRows = Number(data.activeRows || data.active_rows || 0);
            const scannedRows = Number(data.scannedRows || data.scanned_rows || activeRows);
            const skippedRows = Number(data.skippedRows || data.skipped_rows || 0);
            const reportableKtvRows = Number(data.reportableKtvRows ?? data.reportable_ktv_rows ?? data.ktvRows ?? data.ktv_rows ?? 0);
            const nonReportableRows = Number(data.nonReportableFtelRows ?? data.non_reportable_ftel_rows ?? 0);
            const branchAdminRows = Number(data.branchAdminRows || data.branch_admin_rows || 0);
            const hasClassCodeColumn = data.hasClassCodeColumn !== false && data.has_class_code_column !== false;
            const promotedCount = Number(data.promoted_to_branch_admin || data.promotedToBranchAdmin || 0);
            const demotedCount = Number(data.demoted_to_ktv || data.demotedToKtv || 0);
            const dirSyncedCount = Number(data.directory_synced || data.directorySynced || 0);
            const protectedCount = Number(data.protected_privileged || data.protectedPrivileged || 0);
            const ktvTerminationSkipped = Boolean(data.ktv_termination_skipped || data.ktvTerminationSkipped);
            const modeLabel = nonReportableRows > 0
                ? `Quét ${formatNumber.format(scannedRows)} dòng → Lưu ${formatNumber.format(activeRows)} (KTV báo cáo: ${formatNumber.format(reportableKtvRows)} · Khối ngoài không tính mẫu số: ${formatNumber.format(nonReportableRows)} · Admin CN: ${formatNumber.format(branchAdminRows)})`
                : (skippedRows > 0
                    ? `Quét file tổng: ${formatNumber.format(scannedRows)} dòng → Giữ lại: ${formatNumber.format(activeRows)} (KTV: ${formatNumber.format(reportableKtvRows)}, Admin CN: ${formatNumber.format(branchAdminRows)})`
                    : (branchAdminRows > 0
                        ? `Đồng bộ danh sách HR: ${formatNumber.format(activeRows)} nhân sự (KTV: ${formatNumber.format(reportableKtvRows)}, Admin CN: ${formatNumber.format(branchAdminRows)})`
                        : `Đồng bộ danh sách HR: ${formatNumber.format(activeRows)} nhân sự`));
            statsEl.innerHTML = `
                <span class="roster-preview-stat">${escapeHTML(modeLabel)}</span>
                ${ktvTerminationSkipped ? '<span class="roster-preview-stat stat-insert">Chế độ chỉ cập nhật Admin CN — giữ nguyên toàn bộ KTV hiện có</span>' : ''}
                ${skippedRows > 0 ? `<span class="roster-preview-stat stat-reactivate">Bỏ qua (trống email/ngoài phạm vi): ${formatNumber.format(skippedRows)}</span>` : ''}
                ${!hasClassCodeColumn ? '<span class="roster-preview-stat">Giữ nguyên lớp hiện tại (file không có cột Ghi chú xếp lớp)</span>' : ''}
                <span class="roster-preview-stat stat-insert">Thêm mới: ${formatNumber.format(data.inserted || 0)}</span>
                <span class="roster-preview-stat stat-update">Cập nhật: ${formatNumber.format(data.updated || 0)}</span>
                <span class="roster-preview-stat">Không đổi: ${formatNumber.format(data.unchanged || 0)}</span>
                ${ktvTerminationSkipped ? '' : `<span class="roster-preview-stat stat-terminate">Nghỉ việc: ${formatNumber.format(data.terminated || 0)}</span>`}
                <span class="roster-preview-stat stat-reactivate">Khôi phục: ${formatNumber.format(data.reactivated || 0)}</span>
                ${promotedCount > 0 ? `<span class="roster-preview-stat stat-insert">Cấp Admin CN: ${formatNumber.format(promotedCount)}</span>` : ''}
                ${demotedCount > 0 ? `<span class="roster-preview-stat stat-reactivate">Hạ về KTV: ${formatNumber.format(demotedCount)}</span>` : ''}
                ${dirSyncedCount > 0 ? `<span class="roster-preview-stat stat-update">Đồng bộ Danh bạ: ${formatNumber.format(dirSyncedCount)}</span>` : ''}
                ${protectedCount > 0 ? `<span class="roster-preview-stat">Giữ nguyên quyền đã có: ${formatNumber.format(protectedCount)}</span>` : ''}
                <span class="roster-preview-stat stat-error">Lỗi: ${formatNumber.format(data.error_count || data.errorCount || 0)}</span>
            `;
        }
    }

    const errorsEl = document.getElementById('rosterPreviewErrors');
    if (errorsEl) {
        const errors = data.errors || [];
        errorsEl.classList.toggle('is-visible', errors.length > 0);
        if (errors.length) {
            errorsEl.hidden = false;
            errorsEl.innerHTML = `<h4>Lỗi (${errors.length})</h4><ul>${errors.map(e => {
                const location = e.sheet
                    ? `Sheet ${escapeHTML(e.sheet)}, dòng ${escapeHTML(e.row || '?')}`
                    : `Dòng ${escapeHTML(e.row || '?')}`;
                return `<li>${location}: ${escapeHTML(e.message || '')}</li>`;
            }).join('')}</ul>`;
        } else {
            errorsEl.hidden = true;
        }
    }

    const changesEl = document.getElementById('rosterPreviewChanges');
    if (changesEl) {
        let html = '';
        const changes = data.changes || {};
        if (isDirectoryFile) {
            [['inserted', 'Thêm mới vào Danh bạ', 'stat-insert'], ['updated', 'Cập nhật Danh bạ', 'stat-update'], ['deactivated', 'Tắt hoạt động', 'stat-terminate']].forEach(([key, label, cls]) => {
                const items = changes[key] || [];
                if (!items.length) return;
                html += `<div class="roster-change-group"><h4 class="roster-preview-stat ${cls}">${label} (${items.length})</h4><table><thead><tr><th>Mã</th><th>Chi nhánh</th><th>Họ tên</th><th>Chức vụ</th><th>Email</th><th>Trạng thái</th></tr></thead><tbody>${items.map(i => `<tr><td>${escapeHTML(i.external_id || '—')}</td><td>${escapeHTML(i.branch_code || '')}</td><td>${escapeHTML(i.full_name || '')}</td><td>${escapeHTML(i.job_title || '')}</td><td>${escapeHTML(i.email || '')}</td><td>${i.is_active ? 'Đang hoạt động' : 'Ngừng hoạt động'}</td></tr>`).join('')}</tbody></table></div>`;
            });
            const skipped = data.skipped_details || [];
            if (skipped.length) {
                html += `<div class="roster-change-group"><h4 class="roster-preview-stat stat-reactivate">Bỏ qua tự động (${data.skipped_excluded || skipped.length})</h4><table><thead><tr><th>Dòng</th><th>Mã vùng</th><th>Họ tên</th><th>Email</th><th>Lý do</th></tr></thead><tbody>${skipped.map(s => `<tr><td>${escapeHTML(s.row || '')}</td><td>${escapeHTML(s.branch_code || '')}</td><td>${escapeHTML(s.full_name || '')}</td><td>${escapeHTML(s.email || '')}</td><td>${escapeHTML(s.reason || '')}</td></tr>`).join('')}</tbody></table></div>`;
            }
        } else {
            const filterSummary = data.filterSummary || data.filter_summary || {};
            const skippedTotal = Number(filterSummary.skipped_rows || data.skippedRows || data.skipped_rows || 0);
            const nonReportableRows = Number(filterSummary.non_reportable_ftel_rows ?? data.nonReportableFtelRows ?? data.non_reportable_ftel_rows ?? 0);
            const acceptedKtvTitles = Array.isArray(filterSummary.accepted_ktv_titles) ? filterSummary.accepted_ktv_titles : [];
            const acceptedAdminTitles = Array.isArray(filterSummary.accepted_admin_titles) ? filterSummary.accepted_admin_titles : [];
            const skippedGroups = Array.isArray(filterSummary.skipped_groups) ? filterSummary.skipped_groups : [];
            const acceptedRowsHtml = [
                ...acceptedAdminTitles.map(item => `<tr><td><span class="roster-preview-stat stat-insert">Admin Chi nhánh</span></td><td>${escapeHTML(item.title || '')}</td><td class="roster-col-count">${formatNumber.format(Number(item.count || 0))}</td></tr>`),
                ...acceptedKtvTitles.map(item => `<tr><td><span class="roster-preview-stat stat-update">KTV báo cáo</span></td><td>${escapeHTML(item.title || '')}</td><td class="roster-col-count">${formatNumber.format(Number(item.count || 0))}</td></tr>`),
                ...(nonReportableRows > 0 ? [`<tr><td><span class="badge-non-reportable">Khối ngoài</span></td><td>Nhân sự FTEL khối ngoài / Hạ tầng (không tính mẫu số)</td><td class="roster-col-count">${formatNumber.format(nonReportableRows)}</td></tr>`] : [])
            ].join('');
            if (skippedTotal > 0 || nonReportableRows > 0 || (acceptedKtvTitles.length + acceptedAdminTitles.length) > 1) {
                html += `<div class="roster-change-group"><h4 class="roster-preview-stat stat-update">Đối soát lọc tự động theo Khối &amp; Chức danh</h4>`;
                if (acceptedRowsHtml) {
                    const activeTotal = Number(data.activeRows || data.active_rows || 0);
                    html += `<table><thead><tr><th colspan="3">Nhân sự được lưu (${formatNumber.format(activeTotal)})</th></tr><tr><th>Vai trò dự kiến</th><th>Chức danh (Job Title)</th><th class="roster-col-count">Số lượng</th></tr></thead><tbody>${acceptedRowsHtml}</tbody></table>`;
                }
                if (skippedTotal > 0 && skippedGroups.length) {
                    html += `<table style="margin-top:10px"><thead><tr><th colspan="3">Dòng ngoài phạm vi đã tự động bỏ qua (${formatNumber.format(skippedTotal)})</th></tr><tr><th>Nhóm lý do</th><th>Khối / Đơn vị / Chức danh</th><th class="roster-col-count">Số lượng</th></tr></thead><tbody>${skippedGroups.map(g => `<tr><td>${escapeHTML(g.label || g.category || '')}</td><td>${escapeHTML(g.key || '')}</td><td class="roster-col-count">${formatNumber.format(Number(g.count || 0))}</td></tr>`).join('')}</tbody></table>`;
                }
                html += '</div>';
            }
            [['inserted', 'Thêm mới', 'stat-insert'], ['updated', 'Cập nhật', 'stat-update'], ['terminated', 'Nghỉ việc', 'stat-terminate'], ['reactivated', 'Khôi phục', 'stat-reactivate'], ['promoted_to_branch_admin', 'Cấp quyền Admin Chi nhánh', 'stat-insert'], ['demoted_to_ktv', 'Hạ về KTV', 'stat-reactivate'], ['protected_privileged', 'Giữ nguyên quyền đã có', '']].forEach(([key, label, cls]) => {
                const items = changes[key] || [];
                if (!items.length) return;
                const totalForKey = Math.max(items.length, Number(data[key] || 0));
                const displayItems = items.slice(0, 200);
                const truncatedNote = totalForKey > displayItems.length ? ` — Hiển thị ${displayItems.length} / ${formatNumber.format(totalForKey)} dòng` : '';
                html += `<div class="roster-change-group"><h4 class="roster-preview-stat ${cls}">${label} (${formatNumber.format(totalForKey)})${escapeHTML(truncatedNote)}</h4><table><thead><tr><th>Mã NV</th><th>Tên</th><th>Email</th><th>Khu vực</th><th>Chi nhánh</th><th>Thông tin thay đổi</th></tr></thead><tbody>${displayItems.map(i => `<tr><td>${escapeHTML(i.employee_id || '')}</td><td>${escapeHTML(i.display_name || '')}</td><td>${escapeHTML(i.email || '')}</td><td>${escapeHTML(i.region || '')}</td><td>${escapeHTML(i.branch || '')}</td><td>${renderRosterFieldChanges(i.fields)}</td></tr>`).join('')}</tbody></table></div>`;
            });
        }
        changesEl.innerHTML = html || '<p class="roster-preview-empty">Không có thay đổi nào.</p>';
    }
}

async function confirmRosterImport() {
    if (state.rosterImportBusy || !state.rosterImportFile) return;
    const data = state.rosterPreviewData;
    if (!data) {
        showToast('Vui lòng đợi hệ thống kiểm tra file xong trước khi nhập.', 'info');
        return;
    }
    if ((data.error_count || data.errorCount || 0) > 0) {
        showToast('File còn lỗi dữ liệu. Vui lòng sửa các dòng được đánh dấu trước khi nhập.', 'error');
        return;
    }
    const importType = String(data.import_type || data.importType || 'hr_roster');
    const isDirectoryFile = importType === 'branch_directory';
    const validCount = isDirectoryFile
        ? Number(data.valid_rows || data.validRows || 0)
        : Number(data.totalRows || data.total_rows || 0);
    if (data.canImport === false || data.can_import === false || validCount <= 0) {
        showToast('File không có dòng hợp lệ để nhập.', 'error');
        return;
    }
    const terminationCount = isDirectoryFile ? 0 : Number(data.terminated || 0);
    if (terminationCount > 0) {
        const confirmed = await showConfirmDialog({
            title: 'Xác nhận cập nhật trạng thái nghỉ việc',
            message: `${terminationCount} KTV không còn trong danh sách đầy đủ sẽ được đánh dấu Đã nghỉ.`,
            detail: 'Các nhân sự này sẽ được đánh dấu Đã nghỉ nhưng lịch sử thực hành cũ vẫn được bảo toàn.',
            confirmText: 'Tiếp tục nhập',
            tone: 'warning',
        });
        if (!confirmed) return;
    }
    state.rosterImportBusy = true;
    let importSucceeded = false;
    const btn = document.getElementById('rosterConfirmImportBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Đang nhập...'; }

    const formData = new FormData();
    formData.append('file', state.rosterImportFile);
    if (data.batch_id || data.batchId) formData.append('batch_id', data.batch_id || data.batchId);
    if (terminationCount > 0) formData.append('confirm_termination', 'true');
    try {
        const resp = await fetch(`${API_BASE_URL}/roster/import`, { method: 'POST', body: formData });
        const json = await resp.json();
        if (!resp.ok) {
            const errData = json.error || {};
            showRosterResult(errData.message || 'Nhập dữ liệu thất bại.', false, errData.details);
        } else {
            const result = json.data || {};
            importSucceeded = true;
            const resType = String(result.import_type || result.importType || importType);
            if (resType === 'branch_directory') {
                showRosterResult(
                    `Đã đồng bộ Danh bạ Admin Chi nhánh: thêm mới ${result.inserted || 0}, cập nhật ${result.updated || 0}, giữ nguyên ${result.unchanged || 0}, bỏ qua ${result.skipped_excluded || 0} dòng HO/TINPNC/Test.`,
                    true
                );
                state.directoryLoaded = false;
                await loadDirectoryList().catch(() => {});
            } else {
                const batchId = result.batch_id || result.batchId || '';
                const promotedSummary = Number(result.promoted_to_branch_admin || result.promotedToBranchAdmin || 0);
                const demotedSummary = Number(result.demoted_to_ktv || result.demotedToKtv || 0);
                const skippedSummary = Number(result.skipped_rows || result.skippedRows || 0);
                const roleSyncNote = (promotedSummary > 0 || demotedSummary > 0)
                    ? ` Phân quyền Admin CN: +${promotedSummary} / hạ KTV: ${demotedSummary}.`
                    : '';
                const skippedNote = skippedSummary > 0
                    ? `, tự động lọc bỏ ${skippedSummary} dòng ngoài phạm vi`
                    : '';
                showRosterResult(
                    `Đã thêm ${result.inserted || 0}, cập nhật ${result.updated || 0}, giữ nguyên ${result.unchanged || 0}, đánh dấu nghỉ ${result.terminated || 0} và khôi phục ${result.reactivated || 0} nhân sự${skippedNote}.${roleSyncNote}${batchId ? ` Mã đợt: ${batchId}.` : ''}`,
                    true
                );
                state.rosterLoaded = false;
                state.rosterMetaLoaded = false;
                state.rosterHistoryLoaded = false;
                state.directoryLoaded = false;
                await Promise.allSettled([
                    loadRosterList(),
                    loadRosterHistory(),
                    refreshDashboardData({ force: true })
                ]);
            }
        }
    } catch (err) {
        showRosterResult('Lỗi khi nhập dữ liệu: ' + err.message, false);
    } finally {
        state.rosterImportBusy = false;
        if (btn) {
            btn.disabled = importSucceeded;
            btn.textContent = importSucceeded ? 'Đã nhập' : (isDirectoryFile ? 'Nhập Danh bạ Admin CN' : 'Nhập danh sách nhân sự');
        }
        if (importSucceeded) {
            state.rosterImportFile = null;
            const fileInput = document.getElementById('rosterFileInput');
            if (fileInput) fileInput.value = '';
        }
    }
}

function showRosterResult(message, success, details) {
    const el = document.getElementById('rosterImportResult');
    if (!el) return;
    el.hidden = false;
    el.className = 'roster-import-result ' + (success ? 'result-success' : 'result-error');
    el.setAttribute('role', success ? 'status' : 'alert');
    el.setAttribute('aria-live', success ? 'polite' : 'assertive');

    const title = success ? 'Nhập dữ liệu thành công' : 'Nhập dữ liệu không thành công';
    const icon = success ? '✓' : '!';
    let html = `
        <div class="roster-import-result-icon" aria-hidden="true">${icon}</div>
        <div class="roster-import-result-content">
            <h3>${title}</h3>
            <p>${escapeHTML(message)}</p>
    `;
    if (details && details.length) {
        html += '<ul class="roster-import-result-details">';
        details.forEach(d => { html += `<li>${escapeHTML(d.message || d)}</li>`; });
        html += '</ul>';
    }
    if (success) {
        html += '<p class="roster-import-result-hint">Kiểm tra lại tại Danh sách KTV hoặc Lịch sử nhập.</p>';
    }
    html += '</div>';
    el.innerHTML = html;

    window.requestAnimationFrame(() => {
        const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        el.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
        el.focus({ preventScroll: true });
    });
}

function cancelRosterImport() {
    state.rosterImportFile = null;
    state.rosterPreviewData = null;
    const info = document.getElementById('rosterFileInfo');
    if (info) info.hidden = true;
    document.getElementById('rosterPreview').hidden = true;
    document.getElementById('rosterImportResult').hidden = true;
    document.getElementById('rosterImportActions').hidden = true;
    document.getElementById('rosterFileInput').value = '';
    const importButton = document.getElementById('rosterConfirmImportBtn');
    if (importButton) {
        importButton.disabled = true;
        importButton.textContent = 'Nhập danh sách KTV';
    }
}

/* --- History --- */

async function loadRosterHistory() {
    const requestSequence = ++state.rosterHistoryRequestSequence;
    const tbody = document.getElementById('rosterHistoryBody');
    const emptyEl = document.getElementById('rosterHistoryEmpty');
    tbody?.setAttribute('aria-busy', 'true');
    if (emptyEl) {
        emptyEl.hidden = false;
        emptyEl.innerHTML = '<span class="table-state-spinner" aria-hidden="true"></span><span>Đang tải lịch sử nhập…</span>';
    }
    try {
        const resp = await fetchWithTimeout(`${API_BASE_URL}/roster/history`, {}, 25_000);
        if (!resp.ok) throw new Error('Failed to load history');
        const json = await resp.json();
        if (requestSequence !== state.rosterHistoryRequestSequence) return false;
        state.rosterHistoryItems = (json.data || {}).items || [];
        state.rosterHistoryLoaded = true;
        renderRosterHistory();
        return true;
    } catch (err) {
        if (requestSequence !== state.rosterHistoryRequestSequence) return false;
        console.error('loadRosterHistory error:', err);
        if (tbody) tbody.innerHTML = '';
        if (emptyEl) {
            emptyEl.hidden = false;
            emptyEl.innerHTML = '<strong>Không tải được lịch sử nhập</strong><button type="button" class="button secondary" data-roster-history-retry>Thử lại</button>';
            emptyEl.querySelector('[data-roster-history-retry]')?.addEventListener('click', loadRosterHistory, { once: true });
        }
        return false;
    } finally {
        if (requestSequence === state.rosterHistoryRequestSequence) tbody?.removeAttribute('aria-busy');
    }
}

function renderRosterHistory() {
    const tbody = document.getElementById('rosterHistoryBody');
    const emptyEl = document.getElementById('rosterHistoryEmpty');
    if (!tbody) return;
    if (!state.rosterHistoryItems.length) {
        tbody.innerHTML = '';
        if (emptyEl) {
            emptyEl.hidden = false;
            emptyEl.textContent = 'Chưa có lịch sử nhập nào.';
        }
        return;
    }
    if (emptyEl) emptyEl.hidden = true;
    tbody.innerHTML = state.rosterHistoryItems.map(item => {
        const dt = item.importedAt || item.imported_at;
        const dateStr = dt ? new Date(dt).toLocaleString('vi-VN') : '-';
        const failed = item.status === 'failed';
        const errors = item.errors || [];
        const changes = item.changes || {};
        let detailsHtml = '';
        if (failed) {
            detailsHtml = `<ul>${errors.map(error => {
                const location = error.sheet
                    ? `Sheet ${error.sheet}, dòng ${error.row || '?'}`
                    : (error.row ? `Dòng ${error.row}` : (error.stage || 'Import'));
                return `<li><strong>${escapeHTML(location)}:</strong> ${escapeHTML(error.message || '')}</li>`;
            }).join('')}</ul>`;
        } else {
            const groups = [['inserted', 'Thêm mới'], ['updated', 'Cập nhật'], ['terminated', 'Nghỉ việc'], ['reactivated', 'Khôi phục']];
            detailsHtml = groups.map(([key, label]) => {
                const entries = changes[key] || [];
                if (!entries.length) return '';
                return `<div><strong>${label} (${entries.length})</strong>${entries.map(entry => `<div><code>${escapeHTML(entry.employee_id || '')}</code> ${escapeHTML(entry.display_name || '')}${renderRosterFieldChanges(entry.fields)}</div>`).join('')}</div>`;
            }).join('');
        }
        const detailCell = detailsHtml
            ? `<details><summary>Xem chi tiết</summary>${detailsHtml}</details>`
            : '—';
        return `<tr>
            <td><code>${escapeHTML(item.batchId || item.batch_id || '')}</code></td>
            <td>${escapeHTML(item.fileName || item.file_name || '')}</td>
            <td>${escapeHTML(item.importedByName || item.imported_by_name || item.importedByEmail || '-')}</td>
            <td><strong>${failed ? 'Thất bại' : 'Thành công'}</strong></td>
            <td>${formatNumber.format(Number(item.totalRows || item.total_rows || 0))}</td>
            <td class="roster-value-success">${formatNumber.format(Number(item.inserted || 0))}</td>
            <td class="roster-value-info">${formatNumber.format(Number(item.updated || 0))}</td>
            <td>${formatNumber.format(Number(item.unchanged || 0))}</td>
            <td class="roster-value-danger">${formatNumber.format(Number(item.terminated || 0))}</td>
            <td class="roster-value-warning">${formatNumber.format(Number(item.reactivated || 0))}</td>
            <td>${formatNumber.format(Number(item.errorCount || item.error_count || 0))}</td>
            <td>${detailCell}</td>
            <td>${dateStr}</td>
        </tr>`;
    }).join('');
}

/* --- Edit KTV --- */

async function openRosterEdit(employeeId) {
    const item = state.rosterItems.find(i => (i.employee_id || i.employeeId) === employeeId);
    if (!item) return;
    try {
        await loadRosterRegions();
    } catch (err) {
        showToast(err.message || 'Không tải được danh mục khu vực.', 'error');
        return;
    }
    rosterEditReturnFocus = document.activeElement;
    state.rosterEditEmployeeId = employeeId;
    document.getElementById('rosterEditSubtitle').textContent = employeeId + ' — ' + (item.display_name || item.displayName || '');
    document.getElementById('rosterEditEmployeeId').value = employeeId;
    document.getElementById('rosterEditDisplayName').value = item.display_name || item.displayName || '';
    document.getElementById('rosterEditEmail').value = item.email || '';
    document.getElementById('rosterEditJobTitle').value = item.job_title || item.jobTitle || '';
    renderRosterRegionOptions(item.unit_id || item.unitId || '');
    updateRosterEditBranch();
    document.getElementById('rosterEditUnitCode').value = item.unit_code || item.unitCode || '';
    document.getElementById('rosterEditUnitName').value = item.unit_name || item.unitName || '';
    document.getElementById('rosterEditClassCode').value = item.class_code || item.classCode || '';
    document.getElementById('rosterEditTerminated').value = (item.is_terminated || item.isTerminated) ? '1' : '0';
    const backdrop = document.getElementById('rosterEditBackdrop');
    if (backdrop) {
        backdrop.hidden = false;
        backdrop.classList.add('visible');
        backdrop.setAttribute('aria-hidden', 'false');
        const bodyEl = backdrop.querySelector('.sub-modal-body');
        if (bodyEl) bodyEl.scrollTop = 0;
        document.body.classList.add('modal-open');
        window.setTimeout(() => document.getElementById('rosterEditDisplayName')?.focus(), 0);
    }
}

function closeRosterEdit() {
    const backdrop = document.getElementById('rosterEditBackdrop');
    if (backdrop) { backdrop.hidden = true; backdrop.classList.remove('visible'); backdrop.setAttribute('aria-hidden', 'true'); }
    document.body.classList.remove('modal-open');
    state.rosterEditEmployeeId = '';
    if (rosterEditReturnFocus instanceof HTMLElement) rosterEditReturnFocus.focus();
    rosterEditReturnFocus = null;
}

async function submitRosterEdit(e) {
    e.preventDefault();
    const employeeId = state.rosterEditEmployeeId;
    if (!employeeId) return;
    const payload = {
        display_name: document.getElementById('rosterEditDisplayName').value.trim(),
        email: document.getElementById('rosterEditEmail').value.trim(),
        job_title: document.getElementById('rosterEditJobTitle').value.trim() || null,
        unit_id: document.getElementById('rosterEditRegionId').value || null,
        class_code: document.getElementById('rosterEditClassCode').value.trim() || null,
        is_terminated: document.getElementById('rosterEditTerminated').value === '1',
    };
    try {
        const resp = await fetch(`${API_BASE_URL}/roster/${encodeURIComponent(employeeId)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        if (!resp.ok) {
            const err = await resp.json().catch(() => ({}));
            showToast(err.error?.message || 'Cập nhật hồ sơ thất bại.', 'error');
            return;
        }
        closeRosterEdit();
        state.rosterLoaded = false;
        state.rosterMetaLoaded = false;
        await Promise.allSettled([
            loadRosterList(),
            refreshDashboardData({ force: true })
        ]);
        showToast('Đã cập nhật hồ sơ KTV.', 'success');
    } catch (err) {
        showToast(`Không thể cập nhật hồ sơ: ${err.message}`, 'error');
    }
}

/* ============================================================
   Danh bạ Admin Chi nhánh / SOC — SuperAdmin / Admin / Admin FTC (read-only)
   ============================================================ */

let directoryEditReturnFocus = null;
let directorySearchTimer = 0;

function initDirectory() {
    if (state.directoryInitialized) return;
    state.directoryInitialized = true;

    const searchEl = document.getElementById('directorySearchInput');
    searchEl?.addEventListener('input', () => {
        window.clearTimeout(directorySearchTimer);
        directorySearchTimer = window.setTimeout(() => {
            state.directorySearch = searchEl.value.trim();
            state.directoryPage = 1;
            loadDirectoryList();
        }, 250);
    });

    document.getElementById('directoryBranchFilter')?.addEventListener('change', e => {
        state.directoryBranchFilter = e.target.value || '';
        state.directoryPage = 1;
        loadDirectoryList();
    });
    document.getElementById('directoryStatusFilter')?.addEventListener('change', e => {
        state.directoryStatusFilter = e.target.value || '';
        state.directoryPage = 1;
        loadDirectoryList();
    });
    document.getElementById('directorySourceFilter')?.addEventListener('change', e => {
        state.directorySourceFilter = e.target.value || '';
        state.directoryPage = 1;
        loadDirectoryList();
    });

    document.getElementById('directoryGoImportBtn')?.addEventListener('click', openDirectoryImportModal);
    document.getElementById('rosterOpenDirImportBtn')?.addEventListener('click', openDirectoryImportModal);
    document.getElementById('directoryImportClose')?.addEventListener('click', closeDirectoryImportModal);
    document.getElementById('directoryImportCancelBtn')?.addEventListener('click', closeDirectoryImportModal);
    document.getElementById('directoryImportBackdrop')?.addEventListener('click', e => {
        if (e.target === e.currentTarget) closeDirectoryImportModal();
    });
    document.getElementById('directoryImportBackdrop')?.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            event.preventDefault();
            closeDirectoryImportModal();
            return;
        }
        trapDialogFocus(event, document.getElementById('directoryImportDialog'));
    });
    const dirUploadZone = document.getElementById('directoryUploadZone');
    const dirFileInput = document.getElementById('directoryFileInput');
    if (dirUploadZone && dirFileInput) {
        dirUploadZone.addEventListener('dragover', e => {
            e.preventDefault();
            dirUploadZone.classList.add('dragover');
        });
        dirUploadZone.addEventListener('dragleave', () => dirUploadZone.classList.remove('dragover'));
        dirUploadZone.addEventListener('drop', e => {
            e.preventDefault();
            dirUploadZone.classList.remove('dragover');
            const file = e.dataTransfer?.files?.[0];
            if (file) handleDirectoryImportFile(file);
        });
        document.getElementById('directoryFileBtn')?.addEventListener('click', () => dirFileInput.click());
        dirFileInput.addEventListener('change', () => {
            if (dirFileInput.files?.[0]) handleDirectoryImportFile(dirFileInput.files[0]);
        });
    }
    document.getElementById('directoryConfirmImportBtn')?.addEventListener('click', confirmDirectoryImport);
    document.getElementById('directoryAddBtn')?.addEventListener('click', () => openDirectoryModal(null));
    document.getElementById('directoryEditClose')?.addEventListener('click', closeDirectoryModal);
    document.getElementById('directoryEditCancelBtn')?.addEventListener('click', closeDirectoryModal);
    document.getElementById('directoryEditBackdrop')?.addEventListener('click', e => {
        if (e.target === e.currentTarget) closeDirectoryModal();
    });
    document.getElementById('directoryEditBackdrop')?.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            event.preventDefault();
            closeDirectoryModal();
            return;
        }
        trapDialogFocus(event, document.getElementById('directoryEditDialog'));
    });
    document.getElementById('directoryEditForm')?.addEventListener('submit', submitDirectoryForm);

    document.getElementById('directoryTableBody')?.addEventListener('click', e => {
        const editBtn = e.target.closest('.directory-edit-btn');
        if (editBtn) {
            const id = editBtn.dataset.directoryId || '';
            const item = state.directoryItems.find(x => x.directory_id === id);
            if (item) openDirectoryModal(item);
            return;
        }
        const toggleBtn = e.target.closest('.directory-toggle-btn');
        if (toggleBtn) {
            const id = toggleBtn.dataset.directoryId || '';
            const item = state.directoryItems.find(x => x.directory_id === id);
            if (item) toggleDirectoryEntryActive(item, toggleBtn);
            return;
        }
        const delBtn = e.target.closest('.directory-delete-btn');
        if (delBtn) {
            const id = delBtn.dataset.directoryId || '';
            const item = state.directoryItems.find(x => x.directory_id === id);
            if (item) deleteDirectoryEntry(item, delBtn);
        }
    });

    document.getElementById('directoryPagination')?.addEventListener('click', e => {
        const btn = e.target.closest('.directory-page-btn');
        if (!btn || btn.disabled) return;
        const page = Number(btn.dataset.page || 1);
        if (page >= 1) {
            state.directoryPage = page;
            loadDirectoryList();
        }
    });
}

async function loadDirectoryList() {
    if (!state.permissions?.viewDirectory) return false;
    const seq = ++state.directoryRequestSequence;
    const tbody = document.getElementById('directoryTableBody');
    const emptyEl = document.getElementById('directoryEmpty');
    if (tbody && !state.directoryLoaded) {
        const colSpan = state.permissions?.editDirectory ? 8 : 7;
        tbody.innerHTML = `<tr><td colspan="${colSpan}"><div class="table-state"><div class="table-state-spinner" aria-hidden="true"></div><strong>Đang tải Danh bạ Admin Chi nhánh...</strong></div></td></tr>`;
    }
    const params = new URLSearchParams({
        page: String(state.directoryPage || 1),
        pageSize: String(state.directoryPageSize || 50),
    });
    if (state.directorySearch) params.set('q', state.directorySearch);
    if (state.directoryBranchFilter) params.set('branch', state.directoryBranchFilter);
    if (state.directoryStatusFilter) params.set('status', state.directoryStatusFilter);
    if (state.directorySourceFilter) params.set('source', state.directorySourceFilter);

    try {
        const resp = await fetchWithTimeout(`${API_BASE_URL}/directory/list?${params.toString()}`, { credentials: 'include' }, 25_000);
        const json = await resp.json().catch(() => ({}));
        if (seq !== state.directoryRequestSequence) return false;
        if (!resp.ok) {
            throw new Error(json.error?.message || `HTTP ${resp.status}`);
        }
        const data = json.data || {};
        state.directoryItems = data.items || [];
        state.directoryTotal = Number(data.total || 0);
        state.directoryStats = data.stats || { total: 0, active: 0, inactive: 0, branch_count: 0 };
        state.directoryBranches = data.branches || [];
        state.directoryStorageMode = data.storage_mode || 'postgres';
        state.directoryCanEdit = Boolean(data.can_edit ?? state.permissions?.editDirectory);
        state.directoryLoaded = true;

        renderDirectoryStorageNotice();
        renderDirectorySummary();
        renderDirectoryBranchOptions();
        renderDirectoryTable();
        renderDirectoryPagination();
        markViewLoaded('directory');
        return true;
    } catch (err) {
        if (seq !== state.directoryRequestSequence) return false;
        console.error('loadDirectoryList error:', err);
        if (tbody) tbody.innerHTML = '';
        if (emptyEl) {
            emptyEl.hidden = false;
            emptyEl.textContent = err.message || 'Không tải được Danh bạ Admin Chi nhánh.';
        }
        return false;
    }
}

function renderDirectoryStorageNotice() {
    const notice = document.getElementById('directoryStorageNotice');
    if (!notice) return;
    if (state.directoryStorageMode === 'local_preview') {
        notice.hidden = false;
        notice.textContent = 'Chế độ xem trước local: dữ liệu Danh bạ đang được lưu tạm tại file local (temp/local_branch_admin_directory.json) để không ảnh hưởng CSDL Neon cho đến khi chạy migration 073.';
    } else {
        notice.hidden = true;
        notice.textContent = '';
    }
}

function renderDirectorySummary() {
    const stats = state.directoryStats || {};
    const set = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.textContent = formatNumber.format(Number(val || 0));
    };
    set('directoryStatTotal', stats.total);
    set('directoryStatActive', stats.active);
    set('directoryStatInactive', stats.inactive);
    set('directoryStatBranches', stats.branch_count);
}

function renderDirectoryBranchOptions() {
    const filterSel = document.getElementById('directoryBranchFilter');
    if (filterSel) {
        const prev = state.directoryBranchFilter || '';
        const opts = (state.directoryBranches || []).map(b =>
            `<option value="${escapeHTML(b.branch_code)}">${escapeHTML(b.branch_code)} — ${escapeHTML(b.region_name || '')}</option>`
        ).join('');
        filterSel.innerHTML = '<option value="">Tất cả chi nhánh</option>' + opts;
        filterSel.value = prev;
    }
    const modalSel = document.getElementById('directoryEditBranchCode');
    if (modalSel) {
        const prev = modalSel.value || '';
        const opts = (state.directoryBranches || []).map(b =>
            `<option value="${escapeHTML(b.branch_code)}">${escapeHTML(b.label || b.branch_code)}</option>`
        ).join('');
        modalSel.innerHTML = '<option value="">-- Chọn chi nhánh --</option>' + opts;
        if (prev) modalSel.value = prev;
    }
}

function directorySourceBadge(source) {
    if (source === 'roster_import') return '<span class="directory-source-badge is-roster">Đồng bộ HR</span>';
    if (source === 'manual') return '<span class="directory-source-badge is-manual">Thêm/Sửa tay</span>';
    return '<span class="directory-source-badge">Nhập từ Danh bạ</span>';
}

function renderDirectoryTable() {
    const tbody = document.getElementById('directoryTableBody');
    const emptyEl = document.getElementById('directoryEmpty');
    if (!tbody) return;
    const canEdit = Boolean(state.permissions?.editDirectory);
    const colSpan = canEdit ? 8 : 7;
    if (!state.directoryItems.length) {
        tbody.innerHTML = '';
        if (emptyEl) {
            emptyEl.hidden = false;
            emptyEl.textContent = state.directorySearch || state.directoryBranchFilter || state.directoryStatusFilter || state.directorySourceFilter
                ? 'Không có nhân sự nào khớp bộ lọc đã chọn.'
                : 'Chưa có dữ liệu Danh bạ Admin Chi nhánh.';
        }
        return;
    }
    if (emptyEl) emptyEl.hidden = true;
    tbody.innerHTML = state.directoryItems.map(item => {
        const id = escapeHTML(item.directory_id || '');
        const active = Boolean(item.is_active);
        const statusBadge = active
            ? '<span class="badge-active">Đang hoạt động</span>'
            : '<span class="badge-terminated">Ngừng hoạt động</span>';
        const toggleLabel = active ? 'Tắt' : 'Bật';
        const actionsCell = canEdit
            ? `<td><div class="table-action-group">
                    <button type="button" class="button secondary directory-edit-btn" data-directory-id="${id}">Sửa</button>
                    <button type="button" class="button secondary directory-toggle-btn" data-directory-id="${id}">${toggleLabel}</button>
                    <button type="button" class="button secondary danger-ghost directory-delete-btn" data-directory-id="${id}">Xóa</button>
               </div></td>`
            : '';
        const emailEsc = escapeHTML(item.email || '');
        const jobTitleEsc = escapeHTML(item.job_title || '—');
        return `<tr>
            <td>${escapeHTML(item.external_id || '—')}</td>
            <td><strong>${escapeHTML(item.branch_code || '')}</strong></td>
            <td>${escapeHTML(item.full_name || '')}</td>
            <td title="${jobTitleEsc}">${jobTitleEsc}</td>
            <td title="${emailEsc}">${emailEsc}</td>
            <td>${directorySourceBadge(item.source)}</td>
            <td>${statusBadge}</td>
            ${actionsCell}
        </tr>`;
    }).join('');
    const headerActions = document.getElementById('directoryActionsHeader');
    if (headerActions) headerActions.hidden = !canEdit;
    const tableEl = document.getElementById('directoryTable');
    if (tableEl) tableEl.dataset.colSpan = String(colSpan);
}

function renderDirectoryPagination() {
    const el = document.getElementById('directoryPagination');
    if (!el) return;
    const pageSize = state.directoryPageSize || 50;
    const totalPages = Math.max(1, Math.ceil((state.directoryTotal || 0) / pageSize));
    el.innerHTML = `
        <span>Trang ${state.directoryPage} / ${totalPages} — ${formatNumber.format(state.directoryTotal || 0)} nhân sự</span>
        <div class="roster-pagination-btns">${buildPaginationButtonsHtml(state.directoryPage, totalPages, 'directory-page-btn')}</div>
    `;
}

function openDirectoryModal(item = null) {
    if (!state.permissions?.editDirectory) {
        showToast('Role hiện tại chỉ được xem Danh bạ Admin Chi nhánh.', 'error');
        return;
    }
    directoryEditReturnFocus = document.activeElement;
    renderDirectoryBranchOptions();
    state.directoryEditId = item?.directory_id || '';
    document.getElementById('directoryEditId').value = state.directoryEditId;
    document.getElementById('directoryEditTitle').textContent = item ? 'Sửa nhân sự Admin Chi nhánh' : 'Thêm nhân sự Admin Chi nhánh';
    document.getElementById('directoryEditSubtitle').textContent = item ? `${item.full_name} · ${item.branch_code}` : 'Nhân sự sẽ tự động được đồng bộ phạm vi chi nhánh';
    const branchSelect = document.getElementById('directoryEditBranchCode');
    const activeSelect = document.getElementById('directoryEditIsActive');
    if (branchSelect) {
        branchSelect.value = item?.branch_code || '';
        branchSelect.dispatchEvent(new Event('searchable-sync'));
    }
    document.getElementById('directoryEditFullName').value = item?.full_name || '';
    document.getElementById('directoryEditEmail').value = item?.email || '';
    document.getElementById('directoryEditJobTitle').value = item?.job_title || '';
    document.getElementById('directoryEditExternalId').value = item?.external_id || '';
    if (activeSelect) {
        activeSelect.value = (item ? item.is_active : true) ? '1' : '0';
        activeSelect.dispatchEvent(new Event('searchable-sync'));
    }

    const backdrop = document.getElementById('directoryEditBackdrop');
    if (backdrop) {
        backdrop.hidden = false;
        backdrop.classList.add('visible');
        backdrop.setAttribute('aria-hidden', 'false');
        const bodyEl = backdrop.querySelector('.sub-modal-body');
        if (bodyEl) bodyEl.scrollTop = 0;
        document.body.classList.add('modal-open');
        window.setTimeout(() => {
            const branchTrigger = document.querySelector('#directoryEditDialog [data-for-select="directoryEditBranchCode"] .searchable-select-trigger');
            if (branchTrigger instanceof HTMLElement) {
                branchTrigger.focus();
            } else {
                document.getElementById('directoryEditFullName')?.focus();
            }
        }, 0);
    }
}

function closeDirectoryModal() {
    const backdrop = document.getElementById('directoryEditBackdrop');
    if (backdrop) {
        backdrop.hidden = true;
        backdrop.classList.remove('visible');
        backdrop.setAttribute('aria-hidden', 'true');
    }
    if (!document.querySelector('.sub-modal-backdrop.visible')) {
        document.body.classList.remove('modal-open');
    }
    state.directoryEditId = '';
    if (directoryEditReturnFocus instanceof HTMLElement) directoryEditReturnFocus.focus();
    directoryEditReturnFocus = null;
}

let directoryImportReturnFocus = null;

function resetDirectoryImportModal() {
    state.directoryImportFile = null;
    state.directoryPreviewData = null;
    state.directoryImportBusy = false;
    const fileInput = document.getElementById('directoryFileInput');
    if (fileInput) fileInput.value = '';
    const infoEl = document.getElementById('directoryFileInfo');
    if (infoEl) {
        infoEl.hidden = true;
        infoEl.textContent = '';
    }
    const resultEl = document.getElementById('directoryImportResult');
    if (resultEl) {
        resultEl.hidden = true;
        resultEl.textContent = '';
        resultEl.classList.remove('is-success', 'is-error');
    }
    const previewEl = document.getElementById('directoryPreview');
    if (previewEl) previewEl.hidden = true;
    document.getElementById('directoryPreviewStats')?.replaceChildren();
    document.getElementById('directoryPreviewChanges')?.replaceChildren();
    const errEl = document.getElementById('directoryPreviewErrors');
    if (errEl) {
        errEl.hidden = true;
        errEl.classList.remove('is-visible');
        errEl.replaceChildren();
    }
    const confirmBtn = document.getElementById('directoryConfirmImportBtn');
    if (confirmBtn) {
        confirmBtn.disabled = true;
        confirmBtn.textContent = 'Xác nhận nhập Danh bạ';
    }
}

function openDirectoryImportModal() {
    if (!state.permissions?.editDirectory) {
        showToast('Role hiện tại chỉ được xem Danh bạ Admin Chi nhánh.', 'error');
        return;
    }
    directoryImportReturnFocus = document.activeElement;
    resetDirectoryImportModal();
    const backdrop = document.getElementById('directoryImportBackdrop');
    if (backdrop) {
        backdrop.hidden = false;
        backdrop.classList.add('visible');
        backdrop.setAttribute('aria-hidden', 'false');
        const bodyEl = backdrop.querySelector('.directory-import-body');
        if (bodyEl) bodyEl.scrollTop = 0;
        document.body.classList.add('modal-open');
        window.setTimeout(() => document.getElementById('directoryFileBtn')?.focus(), 0);
    }
}

function closeDirectoryImportModal() {
    if (state.directoryImportBusy) return;
    const backdrop = document.getElementById('directoryImportBackdrop');
    if (backdrop) {
        backdrop.hidden = true;
        backdrop.classList.remove('visible');
        backdrop.setAttribute('aria-hidden', 'true');
    }
    if (!document.querySelector('.sub-modal-backdrop.visible')) {
        document.body.classList.remove('modal-open');
    }
    resetDirectoryImportModal();
    if (directoryImportReturnFocus instanceof HTMLElement) directoryImportReturnFocus.focus();
    directoryImportReturnFocus = null;
}

function renderDirectoryImportPreview(data) {
    const previewEl = document.getElementById('directoryPreview');
    if (!previewEl) return;
    previewEl.hidden = false;

    const statsEl = document.getElementById('directoryPreviewStats');
    if (statsEl) {
        statsEl.innerHTML = `
            <span class="roster-preview-stat stat-insert">An toàn · Không đụng tới KTV</span>
            <span class="roster-preview-stat">Hợp lệ: ${data.valid_rows || 0} / ${data.total_rows || 0}</span>
            <span class="roster-preview-stat stat-insert">Thêm mới: ${data.inserted || 0}</span>
            <span class="roster-preview-stat stat-update">Cập nhật: ${data.updated || 0}</span>
            <span class="roster-preview-stat">Không đổi: ${data.unchanged || 0}</span>
            <span class="roster-preview-stat stat-terminate">Ngừng hoạt động: ${data.inactive_rows || 0}</span>
            <span class="roster-preview-stat stat-reactivate">Bỏ qua (HO/TINPNC/Test): ${data.skipped_excluded || 0}</span>
            <span class="roster-preview-stat">Gộp trùng: ${data.deduplicated || 0}</span>
            <span class="roster-preview-stat stat-error">Lỗi: ${data.error_count || 0}</span>
        `;
    }

    const errors = data.errors || [];
    const errorsEl = document.getElementById('directoryPreviewErrors');
    if (errorsEl) {
        errorsEl.classList.toggle('is-visible', errors.length > 0);
        if (errors.length) {
            errorsEl.hidden = false;
            errorsEl.innerHTML = `<h4>Lỗi (${errors.length})</h4><ul>${errors.map(e => `<li>Dòng ${escapeHTML(e.row || '?')}: ${escapeHTML(e.message || '')}</li>`).join('')}</ul>`;
        } else {
            errorsEl.hidden = true;
            errorsEl.replaceChildren();
        }
    }

    const changesEl = document.getElementById('directoryPreviewChanges');
    if (changesEl) {
        let html = '';
        const changes = data.changes || {};
        [['inserted', 'Thêm mới vào Danh bạ', 'stat-insert'], ['updated', 'Cập nhật Danh bạ', 'stat-update'], ['deactivated', 'Tắt hoạt động', 'stat-terminate']].forEach(([key, label, cls]) => {
            const items = changes[key] || [];
            if (!items.length) return;
            html += `<div class="roster-change-group"><h4 class="roster-preview-stat ${cls}">${label} (${items.length})</h4><table><thead><tr><th>Mã</th><th>Chi nhánh</th><th>Họ tên</th><th>Chức vụ</th><th>Email</th><th>Trạng thái</th></tr></thead><tbody>${items.map(i => `<tr><td>${escapeHTML(i.external_id || '—')}</td><td>${escapeHTML(i.branch_code || '')}</td><td>${escapeHTML(i.full_name || '')}</td><td>${escapeHTML(i.job_title || '')}</td><td>${escapeHTML(i.email || '')}</td><td>${i.is_active ? 'Đang hoạt động' : 'Ngừng hoạt động'}</td></tr>`).join('')}</tbody></table></div>`;
        });
        const skipped = data.skipped_details || [];
        if (skipped.length) {
            html += `<div class="roster-change-group"><h4 class="roster-preview-stat stat-reactivate">Bỏ qua tự động (${data.skipped_excluded || skipped.length})</h4><table><thead><tr><th>Dòng</th><th>Mã vùng</th><th>Họ tên</th><th>Email</th><th>Lý do</th></tr></thead><tbody>${skipped.map(s => `<tr><td>${escapeHTML(s.row || '')}</td><td>${escapeHTML(s.branch_code || '')}</td><td>${escapeHTML(s.full_name || '')}</td><td>${escapeHTML(s.email || '')}</td><td>${escapeHTML(s.reason || '')}</td></tr>`).join('')}</tbody></table></div>`;
        }
        changesEl.innerHTML = html || '<p class="roster-preview-empty">Không có thay đổi mới nào so với Danh bạ hiện tại.</p>';
    }
}

async function handleDirectoryImportFile(file) {
    if (!file.name.toLowerCase().endsWith('.xlsx')) {
        showToast('Vui lòng chọn đúng file Excel định dạng .xlsx.', 'error');
        return;
    }
    state.directoryImportFile = file;
    state.directoryPreviewData = null;
    const infoEl = document.getElementById('directoryFileInfo');
    if (infoEl) {
        infoEl.hidden = false;
        infoEl.textContent = `Đã chọn: ${file.name} (${(file.size / 1024).toFixed(1)} KB)`;
    }
    const resultEl = document.getElementById('directoryImportResult');
    if (resultEl) {
        resultEl.hidden = true;
        resultEl.textContent = '';
    }
    const confirmBtn = document.getElementById('directoryConfirmImportBtn');
    if (confirmBtn) {
        confirmBtn.disabled = true;
        confirmBtn.textContent = 'Đang kiểm tra file...';
    }

    try {
        const formData = new FormData();
        formData.append('file', file);
        const resp = await fetchWithTimeout(`${API_BASE_URL}/directory/import?dry_run=1`, {
            method: 'POST',
            credentials: 'include',
            body: formData,
        }, 60_000);
        const json = await resp.json().catch(() => ({}));
        if (!resp.ok) {
            throw new Error(json.error?.message || `HTTP ${resp.status}`);
        }
        const data = json.data || {};
        state.directoryPreviewData = data;
        renderDirectoryImportPreview(data);
        const canImport = Boolean(data.can_import ?? data.canImport ?? ((data.error_count || 0) === 0 && (data.valid_rows || 0) > 0));
        if (confirmBtn) {
            confirmBtn.disabled = !canImport;
            confirmBtn.textContent = canImport ? 'Xác nhận nhập Danh bạ' : 'Không thể nhập (có lỗi)';
        }
    } catch (err) {
        state.directoryPreviewData = null;
        const previewEl = document.getElementById('directoryPreview');
        if (previewEl) previewEl.hidden = false;
        document.getElementById('directoryPreviewStats')?.replaceChildren();
        document.getElementById('directoryPreviewChanges')?.replaceChildren();
        const errEl = document.getElementById('directoryPreviewErrors');
        if (errEl) {
            errEl.hidden = false;
            errEl.classList.add('is-visible');
            errEl.innerHTML = `<h4>Không thể đọc file Danh bạ</h4><p>${escapeHTML(err.message || String(err))}</p>`;
        }
        if (confirmBtn) {
            confirmBtn.disabled = true;
            confirmBtn.textContent = 'Không thể nhập';
        }
    }
}

async function confirmDirectoryImport() {
    if (state.directoryImportBusy || !state.directoryImportFile || !state.directoryPreviewData) return;
    const data = state.directoryPreviewData;
    if ((data.error_count || 0) > 0 || (data.valid_rows || 0) === 0) {
        showToast('File Danh bạ có lỗi dữ liệu hoặc không có dòng hợp lệ.', 'error');
        return;
    }
    state.directoryImportBusy = true;
    const confirmBtn = document.getElementById('directoryConfirmImportBtn');
    const resultEl = document.getElementById('directoryImportResult');
    if (confirmBtn) {
        confirmBtn.disabled = true;
        confirmBtn.textContent = 'Đang nhập...';
    }
    try {
        const formData = new FormData();
        formData.append('file', state.directoryImportFile);
        const resp = await fetchWithTimeout(`${API_BASE_URL}/directory/import`, {
            method: 'POST',
            credentials: 'include',
            body: formData,
        }, 90_000);
        const json = await resp.json().catch(() => ({}));
        if (!resp.ok) {
            throw new Error(json.error?.message || `HTTP ${resp.status}`);
        }
        const res = json.data || {};
        const summary = `Đã cập nhật Danh bạ Admin Chi nhánh: thêm mới ${res.inserted || 0}, cập nhật ${res.updated || 0}, giữ nguyên ${res.unchanged || 0}.`;
        if (resultEl) {
            resultEl.hidden = false;
            resultEl.classList.remove('is-error');
            resultEl.classList.add('is-success');
            resultEl.textContent = summary;
        }
        showToast(summary, 'success');
        if (confirmBtn) confirmBtn.textContent = 'Đã nhập xong';
        state.directoryLoaded = false;
        state.directoryPage = 1;
        await Promise.allSettled([
            loadDirectoryList(),
            refreshDashboardData({ force: true }),
        ]);
    } catch (err) {
        const msg = err.message || 'Nhập Danh bạ thất bại.';
        if (resultEl) {
            resultEl.hidden = false;
            resultEl.classList.remove('is-success');
            resultEl.classList.add('is-error');
            resultEl.textContent = msg;
        }
        showToast(msg, 'error');
        if (confirmBtn) {
            confirmBtn.disabled = false;
            confirmBtn.textContent = 'Xác nhận nhập Danh bạ';
        }
    } finally {
        state.directoryImportBusy = false;
    }
}

async function submitDirectoryForm(e) {
    e.preventDefault();
    if (!state.permissions?.editDirectory) return;
    const id = state.directoryEditId;
    const payload = {
        branch_code: document.getElementById('directoryEditBranchCode').value.trim(),
        full_name: document.getElementById('directoryEditFullName').value.trim(),
        email: document.getElementById('directoryEditEmail').value.trim(),
        job_title: document.getElementById('directoryEditJobTitle').value.trim() || null,
        external_id: document.getElementById('directoryEditExternalId').value.trim() || null,
        is_active: document.getElementById('directoryEditIsActive').value === '1',
    };
    const saveBtn = document.getElementById('directoryEditSaveBtn');
    if (saveBtn) saveBtn.disabled = true;
    try {
        const url = id ? `${API_BASE_URL}/directory/${encodeURIComponent(id)}` : `${API_BASE_URL}/directory`;
        const method = id ? 'PATCH' : 'POST';
        const resp = await fetchWithTimeout(url, {
            method,
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        }, 25_000);
        const json = await resp.json().catch(() => ({}));
        if (!resp.ok) {
            showToast(json.error?.message || 'Lưu danh bạ thất bại.', 'error');
            return;
        }
        closeDirectoryModal();
        await loadDirectoryList();
        showToast(id ? 'Đã cập nhật nhân sự trong Danh bạ.' : 'Đã thêm nhân sự vào Danh bạ.', 'success');
    } catch (err) {
        showToast(`Lỗi lưu danh bạ: ${err.message}`, 'error');
    } finally {
        if (saveBtn) saveBtn.disabled = false;
    }
}

async function toggleDirectoryEntryActive(item, btn = null) {
    if (!state.permissions?.editDirectory) return;
    const nextActive = !item.is_active;
    if (btn) btn.disabled = true;
    try {
        const resp = await fetchWithTimeout(`${API_BASE_URL}/directory/${encodeURIComponent(item.directory_id)}`, {
            method: 'PATCH',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ is_active: nextActive }),
        }, 25_000);
        const json = await resp.json().catch(() => ({}));
        if (!resp.ok) {
            showToast(json.error?.message || 'Không thể cập nhật trạng thái.', 'error');
            return;
        }
        await loadDirectoryList();
        showToast(`${nextActive ? 'Đã bật' : 'Đã tắt'} quyền Admin CN cho ${item.full_name}.`, 'success');
    } catch (err) {
        showToast(`Lỗi cập nhật trạng thái: ${err.message}`, 'error');
    } finally {
        if (btn) btn.disabled = false;
    }
}

async function deleteDirectoryEntry(item, btn = null) {
    if (!state.permissions?.editDirectory) return;
    const confirmed = await showConfirmDialog({
        title: 'Xóa nhân sự khỏi Danh bạ',
        message: `Xác nhận xóa “${item.full_name}” (${item.email} · ${item.branch_code}) khỏi Danh bạ Admin Chi nhánh?`,
        detail: 'Quyền Admin Chi nhánh của tài khoản này sẽ được đồng bộ lại sau khi xóa.',
        confirmText: 'Xóa nhân sự',
        tone: 'danger',
    });
    if (!confirmed) {
        return;
    }
    if (btn) btn.disabled = true;
    try {
        const resp = await fetchWithTimeout(`${API_BASE_URL}/directory/${encodeURIComponent(item.directory_id)}`, {
            method: 'DELETE',
            credentials: 'include',
            headers: { 'Accept': 'application/json' },
        }, 25_000);
        const json = await resp.json().catch(() => ({}));
        if (!resp.ok) {
            showToast(json.error?.message || 'Xóa nhân sự thất bại.', 'error');
            return;
        }
        await loadDirectoryList();
        showToast(`Đã xóa ${item.full_name} khỏi Danh bạ.`, 'success');
    } catch (err) {
        showToast(`Lỗi xóa nhân sự: ${err.message}`, 'error');
    } finally {
        if (btn) btn.disabled = false;
    }
}

/* ============================================================
   Training classes and assignments — Admin
   ============================================================ */

function activateClassTab(tabName) {
    state.classTab = tabName;
    document.querySelectorAll('[data-class-tab]').forEach(button => {
        const active = button.dataset.classTab === tabName;
        button.classList.toggle('active', active);
        button.setAttribute('aria-selected', String(active));
        button.tabIndex = active ? 0 : -1;
    });
    const panels = {
        list: document.getElementById('classListPanel'),
        create: document.getElementById('classCreatePanel')
    };
    Object.entries(panels).forEach(([name, panel]) => {
        if (panel) panel.hidden = name !== tabName;
    });
    if (tabName === 'list') {
        if (state.classLoaded) renderTrainingClasses();
        else loadTrainingClasses();
    }
    if (tabName === 'create') loadTrainingClassCatalog();
}

function classDateLabel(value) {
    if (!value) return 'Không giới hạn';
    const parts = String(value).slice(0, 10).split('-');
    return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : value;
}

function classStatusLabel(status) {
    return ({ planned: 'Sắp hiệu lực', active: 'Đang hiệu lực', completed: 'Đã kết thúc', archived: 'Đã lưu trữ' })[status] || status;
}

function sortedTrainingClasses(items) {
    const valueFor = (item, key) => ({
        startDate: item.start_date || '',
        members: Number(item.member_count || 0),
        devices: Number(item.device_count || 0)
    })[key];
    const direction = state.classSortDirection === 'asc' ? 1 : -1;
    const matchesFilter = (selection, value) => !Array.isArray(selection) || selection.includes(String(value || ''));
    const filteredItems = items.filter(item => (
        matchesFilter(state.classCodeFilter, item.class_code)
        && matchesFilter(state.classNameFilter, item.class_name)
        && matchesFilter(state.classStatusFilter, item.status)
    ));
    return [...filteredItems].sort((left, right) => {
        const leftValue = valueFor(left, state.classSortKey);
        const rightValue = valueFor(right, state.classSortKey);
        const compared = typeof leftValue === 'number' && typeof rightValue === 'number'
            ? leftValue - rightValue
            : String(leftValue).localeCompare(String(rightValue), 'vi', { numeric: true, sensitivity: 'base' });
        return compared === 0
            ? String(left.class_code || '').localeCompare(String(right.class_code || ''), 'vi', { numeric: true })
            : compared * direction;
    });
}

let trainingClassesRequest = null;
async function loadTrainingClasses() {
    if (trainingClassesRequest) return trainingClassesRequest;
    const body = document.getElementById('classTableBody');
    if (body && !state.classLoaded) body.innerHTML = '<tr><td colspan="7">Đang tải danh sách lớp...</td></tr>';
    trainingClassesRequest = (async () => {
    try {
        const response = await fetchWithTimeout(`${API_BASE_URL}/classes`, { credentials: 'include' }, 25_000);
        const json = await readResponseJson(response).catch(() => ({}));
        if (!response.ok) throw new Error(json.error?.message || `HTTP ${response.status}`);
        state.classItems = json.items || [];
        state.classLoaded = true;
        renderTrainingClasses();
        markViewLoaded('classes');
        return true;
    } catch (error) {
        console.error('Class list error:', error);
        if (body && !state.classLoaded) {
            body.innerHTML = `<tr><td colspan="7">${escapeHTML(error.message || 'Không thể tải danh sách lớp.')}</td></tr>`;
        }
        return false;
    } finally {
        trainingClassesRequest = null;
    }
    })();
    return trainingClassesRequest;
}

function renderTrainingClasses() {
    const body = document.getElementById('classTableBody');
    const empty = document.getElementById('classListEmpty');
    if (!body) return;
    const allItems = state.classItems || [];
    populateAdminFilterSelect(
        'classCodeFilter',
        allItems.map(item => item.class_code),
        'Tất cả mã lớp',
        state.classCodeFilter
    );
    populateAdminFilterSelect(
        'classNameFilter',
        allItems.map(item => item.class_name),
        'Tất cả tên lớp',
        state.classNameFilter
    );
    const items = sortedTrainingClasses(allItems);
    updateManagementSortIndicators('[data-class-sort]', state.classSortKey, state.classSortDirection, 'classSort');
    syncStaticAdminFilterSelect('classStatusFilter', state.classStatusFilter);
    body.innerHTML = items.map(item => {
        const canManage = item.can_manage !== false && Boolean(state.permissions?.editClasses);
        const canDelete = Boolean(item.can_delete && state.permissions?.deleteClasses);
        const readonlyReason = escapeHTML(
            item.readonly_reason || 'Lớp cấp toàn quốc / FTC hoặc ngoài phạm vi đơn vị — chỉ được xem tiến độ.'
        );
        let actionHtml;
        if (canManage) {
            const buttons = [
                `<button type="button" class="button secondary class-edit-btn" data-edit-class-id="${escapeHTML(item.class_id || '')}" aria-label="Chỉnh sửa lớp ${escapeHTML(item.class_code || '')}">Sửa</button>`,
            ];
            if (canDelete) {
                buttons.push(
                    `<button type="button" class="button secondary danger-ghost class-delete-btn" data-delete-class-id="${escapeHTML(item.class_id || '')}" data-delete-class-code="${escapeHTML(item.class_code || '')}" aria-label="Xóa lớp ${escapeHTML(item.class_code || '')}">Xóa</button>`
                );
            }
            actionHtml = `<div class="table-action-group">${buttons.join('')}</div>`;
        } else {
            actionHtml = `<span class="rbac-readonly-badge" title="${readonlyReason}">Chỉ xem</span>`;
        }
        return `
        <tr>
            <td><strong>${escapeHTML(item.class_code || '')}</strong></td>
            <td>${escapeHTML(item.class_name || '')}</td>
            <td>${escapeHTML(classDateLabel(item.start_date))}</td>
            <td>${escapeHTML(classStatusLabel(item.status || ''))}</td>
            <td>${Number(item.member_count || 0)}</td>
            <td>${Number(item.device_count || 0)}</td>
            <td>${actionHtml}</td>
        </tr>
    `;
    }).join('');
    if (empty) {
        empty.textContent = !Array.isArray(state.classStatusFilter)
            && !Array.isArray(state.classCodeFilter)
            && !Array.isArray(state.classNameFilter)
            ? 'Chưa có lớp học nào.'
            : 'Không có lớp học phù hợp với bộ lọc đã chọn.';
        empty.hidden = items.length > 0;
    }
}

async function deleteTrainingClass(classId, classCode = '', triggerBtn = null) {
    if (!state.permissions?.deleteClasses) {
        showToast('Tài khoản hiện tại không có quyền xóa lớp đào tạo.', 'error');
        return;
    }
    const label = classCode ? `${classCode}` : classId;
    const confirmed = await showConfirmDialog({
        title: 'Xóa mềm lớp đào tạo',
        message: `Bạn có chắc chắn muốn xóa mềm lớp ${label}?`,
        detail: 'Lớp sẽ ẩn khỏi danh sách & báo cáo, phân công bài học đang mở sẽ được đóng lại, lịch sử phiên thực hành cũ của KTV vẫn được giữ nguyên.',
        confirmText: 'Xóa lớp',
        tone: 'danger',
    });
    if (!confirmed) {
        return;
    }
    if (triggerBtn) triggerBtn.disabled = true;
    try {
        const resp = await fetchWithTimeout(`${API_BASE_URL}/classes/${encodeURIComponent(classId)}`, {
            method: 'DELETE',
            credentials: 'include',
            headers: { 'Accept': 'application/json' },
        }, 25_000);
        const json = await resp.json().catch(() => ({}));
        if (!resp.ok) {
            throw new Error(json.error?.message || `HTTP ${resp.status}`);
        }
        state.classLoaded = false;
        state.rosterLoaded = false;
        await Promise.allSettled([
            loadTrainingClasses(),
            loadRosterList(),
            refreshDashboardData({ force: true }),
            ensureTrainingAssignmentsLoaded({ force: true }),
        ]);
        showToast(`Đã xóa mềm lớp ${label}.`, 'success');
    } finally {
        if (triggerBtn) triggerBtn.disabled = false;
    }
}

function resetTrainingClassForm() {
    state.classEditingId = '';
    state.classEditingUpdatedAt = '';
    state.classSelectedMembers.clear();
    state.classPendingMembers.clear();
    state.classSelectedDevices.clear();
    document.getElementById('classCreateForm')?.reset();
    const from = document.getElementById('classValidFrom');
    if (from) { from.disabled = false; from.removeAttribute('title'); }
    const title = document.getElementById('classFormTitle');
    const submit = document.getElementById('classCreateBtn');
    const cancel = document.getElementById('classEditCancelBtn');
    const tab = document.querySelector('[data-class-tab="create"]');
    if (title) title.textContent = 'Đăng ký lớp mới';
    if (submit) submit.textContent = 'Tạo lớp và giao bài';
    if (cancel) cancel.hidden = true;
    if (tab) tab.textContent = 'Đăng ký lớp mới';
    const info = document.getElementById('classMemberFileInfo');
    if (info) { info.hidden = true; info.classList.remove('is-error'); info.textContent = ''; }
    const fileInput = document.getElementById('classMemberFileInput');
    if (fileInput) fileInput.value = '';
    updateTrainingClassSummary();
}

async function openTrainingClassEditor(classId, triggerButton = null) {
    if (!classId || classEditorOpenInFlight) return;
    classEditorOpenInFlight = true;
    const previousText = triggerButton?.textContent || '';
    if (triggerButton) {
        triggerButton.disabled = true;
        triggerButton.setAttribute('aria-busy', 'true');
        triggerButton.textContent = 'Đang mở…';
    }
    try {
    const [catalogLoaded, response] = await Promise.all([
        loadTrainingClassCatalog(),
        fetchWithTimeout(`${API_BASE_URL}/classes/${encodeURIComponent(classId)}`, { credentials: 'include' }, 25_000)
    ]);
    const json = await response.json().catch(() => ({}));
    if (!catalogLoaded || !response.ok) {
        throw new Error(json.error?.message || `Không thể tải lớp (HTTP ${response.status})`);
    }
    const item = json.item || {};
    state.classEditingId = String(item.class_id || classId);
    state.classEditingUpdatedAt = String(item.updated_at || '');
    state.classPendingMembers.clear();
    const availableMemberIds = new Set(
        (state.classCatalog.members || []).map(member => String(member.user_id || '')).filter(Boolean)
    );
    state.classSelectedMembers = new Set(
        (item.members || [])
            .map(member => String(member.user_id || ''))
            .filter(userId => userId && availableMemberIds.has(userId))
    );
    const unavailableMemberCount = Math.max(0, (item.members || []).length - state.classSelectedMembers.size);
    state.classSelectedDevices = new Set((item.devices || []).map(device => String(device.device_id || '')).filter(Boolean));
    const name = document.getElementById('className');
    const from = document.getElementById('classValidFrom');
    if (name) name.value = item.class_name || '';
    if (from) from.value = String(item.start_date || '').slice(0, 10);
    if (from) {
        from.disabled = String(item.start_date || '').slice(0, 10) <= toDateKey(new Date());
        if (from.disabled) from.title = 'Không thể đổi ngày bắt đầu sau khi lớp đã có hiệu lực.';
        else from.removeAttribute('title');
    }
    const title = document.getElementById('classFormTitle');
    const submit = document.getElementById('classCreateBtn');
    const cancel = document.getElementById('classEditCancelBtn');
    const tab = document.querySelector('[data-class-tab="create"]');
    if (title) title.textContent = `Chỉnh sửa lớp ${item.class_code || ''}`;
    if (submit) submit.textContent = 'Lưu thay đổi';
    if (cancel) cancel.hidden = false;
    if (tab) tab.textContent = 'Chỉnh sửa lớp';
    updateTrainingClassSummary();
    activateClassTab('create');
    if (unavailableMemberCount) {
        showToast(`${unavailableMemberCount} KTV đã ngừng hoạt động không được đưa vào danh sách chỉnh sửa.`, 'info');
    }
    window.setTimeout(() => name?.focus(), 0);
    } finally {
        classEditorOpenInFlight = false;
        if (triggerButton) {
            triggerButton.disabled = false;
            triggerButton.removeAttribute('aria-busy');
            if (previousText) triggerButton.textContent = previousText;
        }
    }
}

let classConfigModalReturnFocus = null;

async function loadTrainingClassCatalog() {
    if (state.classCatalogLoaded) {
        return true;
    }
    try {
        const response = await fetchWithTimeout(`${API_BASE_URL}/classes/catalog`, { credentials: 'include' }, 25_000);
        const json = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(json.error?.message || `HTTP ${response.status}`);
        state.classCatalog = json.data || { members: [], devices: [] };
        state.classCatalogLoaded = true;
        return true;
    } catch (error) {
        showToast(`Không thể tải danh mục tạo lớp: ${error.message}`, 'error');
        return false;
    }
}

function classDraftIsValid() {
    const name = document.getElementById('className')?.value.trim() || '';
    const validFrom = document.getElementById('classValidFrom')?.value || '';
    return name.length > 0 && name.length <= 200 && validFrom !== '';
}

function updateTrainingClassSummary() {
    const totalMembers = state.classSelectedMembers.size + state.classPendingMembers.size;
    const totalDevices = state.classSelectedDevices.size;

    const summaryMemberCount = document.getElementById('classSummaryMemberCount');
    const summaryMemberSub = document.getElementById('classSummaryMemberSub');
    const summaryDeviceCount = document.getElementById('classSummaryDeviceCount');
    const summaryDeviceSub = document.getElementById('classSummaryDeviceSub');

    if (summaryMemberCount) {
        summaryMemberCount.textContent = `${totalMembers} KTV`;
    }
    if (summaryMemberSub) {
        if (totalMembers === 0) {
            summaryMemberSub.textContent = 'Chưa chọn KTV nào';
        } else {
            const parts = [];
            if (state.classSelectedMembers.size > 0) parts.push(`${state.classSelectedMembers.size} KTV có sẵn`);
            if (state.classPendingMembers.size > 0) parts.push(`${state.classPendingMembers.size} KTV mới từ file`);
            summaryMemberSub.textContent = parts.join(' · ');
        }
    }

    if (summaryDeviceCount) {
        summaryDeviceCount.textContent = `${totalDevices} thiết bị`;
    }
    if (summaryDeviceSub) {
        summaryDeviceSub.textContent = totalDevices === 0 ? 'Chưa chọn thiết bị nào' : `Đã chọn ${totalDevices} thiết bị đào tạo`;
    }

    const modalMemberCount = document.getElementById('classModalMemberCount');
    const modalDeviceCount = document.getElementById('classModalDeviceCount');
    if (modalMemberCount) modalMemberCount.textContent = String(totalMembers);
    if (modalDeviceCount) modalDeviceCount.textContent = String(totalDevices);
}

async function openClassConfigModal() {
    await loadTrainingClassCatalog();
    renderClassModalMembers();
    renderClassModalDevices();
    updateTrainingClassSummary();

    const modal = document.getElementById('classConfigModal');
    if (!modal) return;
    classConfigModalReturnFocus = document.activeElement;
    modal.hidden = false;
    modal.classList.add('visible');
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');

    const searchInput = document.getElementById('classKtvSearchInput');
    if (searchInput) {
        searchInput.value = '';
        const dropdown = document.getElementById('classKtvSearchDropdown');
        if (dropdown) dropdown.hidden = true;
        window.setTimeout(() => searchInput.focus(), 50);
    }
}

function closeClassConfigModal() {
    const modal = document.getElementById('classConfigModal');
    if (!modal) return;
    modal.hidden = true;
    modal.classList.remove('visible');
    modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
    updateTrainingClassSummary();
    if (classConfigModalReturnFocus instanceof HTMLElement) classConfigModalReturnFocus.focus();
    classConfigModalReturnFocus = null;
}

function renderClassModalMembers() {
    const listEl = document.getElementById('classSelectedMembersList');
    const emptyEl = document.getElementById('classSelectedMembersEmpty');
    if (!listEl) return;

    const existingMembers = (state.classCatalog.members || []).filter(member =>
        state.classSelectedMembers.has(String(member.user_id || ''))
    );
    const pendingMembers = [...state.classPendingMembers.values()];
    const totalCount = existingMembers.length + pendingMembers.length;

    if (emptyEl) emptyEl.hidden = totalCount > 0;

    let html = '';

    existingMembers.forEach(member => {
        const id = String(member.user_id || '');
        html += `
            <div class="class-member-row">
                <div class="class-member-row-info">
                    <div class="class-member-row-name-wrap">
                        <span class="class-member-row-name">${escapeHTML(member.display_name || member.email || 'KTV')}</span>
                        <span class="badge-member badge-existing">Đã có</span>
                    </div>
                    <span class="class-member-row-sub">${escapeHTML(member.employee_id || '—')} · ${escapeHTML(member.email || '')}</span>
                </div>
                <button type="button" class="class-member-remove-btn" data-remove-existing-member="${escapeHTML(id)}" title="Xóa khỏi lớp" aria-label="Xóa ${escapeHTML(member.display_name || 'KTV')}">×</button>
            </div>
        `;
    });

    pendingMembers.forEach(member => {
        const empId = String(member.employee_id || '');
        html += `
            <div class="class-member-row">
                <div class="class-member-row-info">
                    <div class="class-member-row-name-wrap">
                        <span class="class-member-row-name">${escapeHTML(member.display_name || member.email || 'KTV mới')}</span>
                        <span class="badge-member badge-pending">KTV mới (từ file)</span>
                    </div>
                    <span class="class-member-row-sub">${escapeHTML(member.employee_id || '—')} · ${escapeHTML(member.email || '')}</span>
                </div>
                <button type="button" class="class-member-remove-btn" data-remove-pending-member="${escapeHTML(empId)}" title="Xóa khỏi lớp" aria-label="Xóa ${escapeHTML(member.display_name || 'KTV mới')}">×</button>
            </div>
        `;
    });

    listEl.innerHTML = html;
}

function renderClassModalDevices() {
    const listEl = document.getElementById('classModalDeviceList');
    if (!listEl) return;

    const devices = state.classCatalog.devices || [];
    if (devices.length === 0) {
        listEl.innerHTML = '<p class="class-selected-members-empty">Chưa có thiết bị nào trong danh mục.</p>';
        return;
    }

    listEl.innerHTML = devices.map(device => {
        const id = String(device.device_id || '');
        const isChecked = state.classSelectedDevices.has(id);
        return `
            <label class="class-device-item">
                <input type="checkbox" data-modal-device="${escapeHTML(id)}" ${isChecked ? 'checked' : ''}>
                <div class="class-device-item-info">
                    <strong>${escapeHTML(device.device_name || id)}</strong>
                    <small>${escapeHTML(id)}${device.model ? ` · ${escapeHTML(device.model)}` : ''}</small>
                </div>
            </label>
        `;
    }).join('');
}

function handleKtvSearchInput(event) {
    const query = (event.target.value || '').trim().toLowerCase();
    const dropdown = document.getElementById('classKtvSearchDropdown');
    if (!dropdown) return;

    if (!query) {
        dropdown.hidden = true;
        dropdown.innerHTML = '';
        return;
    }

    const allMembers = state.classCatalog.members || [];
    const filtered = allMembers.filter(member => {
        const id = String(member.user_id || '');
        if (state.classSelectedMembers.has(id)) return false;
        const empId = String(member.employee_id || '').toLowerCase();
        const name = String(member.display_name || '').toLowerCase();
        const email = String(member.email || '').toLowerCase();
        return empId.includes(query) || name.includes(query) || email.includes(query);
    });

    const top5 = filtered.slice(0, 5);

    if (top5.length === 0) {
        dropdown.innerHTML = '<div class="class-ktv-dropdown-empty">Không tìm thấy KTV phù hợp.</div>';
        dropdown.hidden = false;
        return;
    }

    dropdown.innerHTML = top5.map(member => {
        const id = String(member.user_id || '');
        return `
            <div class="class-ktv-dropdown-item" data-add-ktv-id="${escapeHTML(id)}" tabindex="0" role="button">
                <div class="class-ktv-item-left">
                    <span class="class-ktv-item-name">${escapeHTML(member.display_name || member.email || 'KTV')}</span>
                    <span class="class-ktv-item-sub">${escapeHTML(member.employee_id || '—')} · ${escapeHTML(member.email || '')}</span>
                </div>
                <span class="class-ktv-item-add">+ Thêm</span>
            </div>
        `;
    }).join('');

    dropdown.hidden = false;
}

function addKtvToClass(userId) {
    if (!userId) return;
    state.classSelectedMembers.add(userId);
    renderClassModalMembers();
    updateTrainingClassSummary();

    const searchInput = document.getElementById('classKtvSearchInput');
    const dropdown = document.getElementById('classKtvSearchDropdown');
    if (searchInput) {
        searchInput.value = '';
        searchInput.focus();
    }
    if (dropdown) {
        dropdown.hidden = true;
        dropdown.innerHTML = '';
    }
}

function renderClassMemberImportErrors(info, file, errors) {
    if (!info) return;
    const allErrors = Array.isArray(errors) ? errors : [];
    const visibleErrors = allErrors.slice(0, 100);
    const items = visibleErrors.map(error => {
        const sheet = String(error?.sheet || '').trim();
        const row = error?.row;
        let location = 'Không xác định vị trí';
        if (sheet && row) location = `Sheet ${sheet}, dòng ${row}`;
        else if (row) location = `Dòng ${row}`;
        else if (sheet) location = `Sheet ${sheet}`;
        return `<li><strong>${escapeHTML(location)}</strong>: ${escapeHTML(error?.message || 'Dữ liệu không hợp lệ')}</li>`;
    }).join('');
    const remaining = allErrors.length - visibleErrors.length;
    const remainingNote = remaining > 0
        ? `<p class="upload-file-errors-more">Còn ${remaining} lỗi khác. Hãy sửa các lỗi đang hiển thị rồi tải lại file.</p>`
        : '';
    info.hidden = false;
    info.classList.add('is-error');
    info.innerHTML = `
        <strong>${escapeHTML(file.name)} — ${allErrors.length} lỗi, chưa nạp KTV nào</strong>
        <ol class="upload-file-errors">${items}</ol>
        ${remainingNote}
    `;
}

async function previewClassMembers(file) {
    if (!classDraftIsValid()) {
        showToast('Nhập tên lớp và ngày hiệu lực hợp lệ trước khi chọn file KTV.', 'error');
        return;
    }
    if (!file?.name?.toLowerCase().endsWith('.xlsx')) {
        showToast('Vui lòng chọn file KTV định dạng .xlsx.', 'error');
        return;
    }
    if (file.size > 8 * 1024 * 1024) {
        showToast('File KTV không được vượt quá 8 MB.', 'error');
        return;
    }
    state.classMemberImportFile = file;
    state.classMemberImportBusy = true;
    const info = document.getElementById('classMemberFileInfo');
    if (info) {
        info.hidden = false;
        info.classList.remove('is-error');
        info.textContent = `${file.name} (${(file.size / 1024).toFixed(1)} KB) — đang kiểm tra...`;
    }
    const form = new FormData();
    form.append('file', file);
    form.append('class_name', document.getElementById('className')?.value.trim() || '');
    form.append('valid_from', document.getElementById('classValidFrom')?.value || '');
    try {
        const response = await fetch(`${API_BASE_URL}/classes/members/preview`, { method: 'POST', credentials: 'include', body: form });
        const json = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(json.error?.message || `HTTP ${response.status}`);
        const data = json.data || {};
        if (data.errors && data.errors.length > 0) {
            renderClassMemberImportErrors(info, file, data.errors);
            showToast(`File KTV có ${data.errors.length} lỗi. Xem chi tiết theo dòng bên dưới.`, 'error');
            return;
        }
        (data.members || []).forEach(member => {
            if (member.action === 'create') {
                state.classPendingMembers.set(String(member.employee_id || ''), {
                    employee_id: member.employee_id,
                    display_name: member.display_name,
                    email: member.email,
                });
            } else if (member.user_id) {
                state.classSelectedMembers.add(String(member.user_id));
            }
        });
        const total = (data.members || []).length;
        if (info) {
            info.classList.remove('is-error');
            info.textContent = `${file.name} (${(file.size / 1024).toFixed(1)} KB) — Đã nạp ${total} KTV`;
        }
        showToast(`Đã đọc thành công ${total} KTV từ file. Hãy kiểm tra thành viên và chọn thiết bị.`, 'success');
        await openClassConfigModal();
    } catch (error) {
        if (info) {
            info.classList.add('is-error');
            info.textContent = `${file.name} — không đọc được file. Hãy thử lại.`;
        }
        showToast(`Không thể đọc file KTV: ${error.message}`, 'error');
    } finally {
        state.classMemberImportBusy = false;
        updateTrainingClassSummary();
    }
}

async function submitTrainingClass(event) {
    event.preventDefault();
    const name = document.getElementById('className')?.value.trim() || '';
    const validFrom = document.getElementById('classValidFrom')?.value || '';
    const editing = Boolean(state.classEditingId);
    const totalMembers = state.classSelectedMembers.size + state.classPendingMembers.size;
    const totalDevices = state.classSelectedDevices.size;

    if (!name || !validFrom) {
        showToast('Vui lòng nhập tên lớp và ngày hiệu lực.', 'error');
        return;
    }
    if (!totalMembers) {
        showToast('Vui lòng thêm ít nhất một KTV vào lớp (qua tìm kiếm hoặc chọn file KTV).', 'error');
        return;
    }
    if (!totalDevices) {
        showToast('Vui lòng chọn ít nhất một thiết bị được giao cho lớp.', 'error');
        return;
    }
    const button = document.getElementById('classCreateBtn');
    if (button) { button.disabled = true; button.textContent = editing ? 'Đang lưu...' : 'Đang tạo lớp...'; }
    try {
        const endpoint = editing
            ? `${API_BASE_URL}/classes/${encodeURIComponent(state.classEditingId)}`
            : `${API_BASE_URL}/classes`;
        const response = await fetch(endpoint, {
            method: editing ? 'PATCH' : 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                className: name,
                validFrom,
                memberUserIds: [...state.classSelectedMembers],
                memberImports: [...state.classPendingMembers.values()],
                deviceIds: [...state.classSelectedDevices],
                ...(editing ? { expectedUpdatedAt: state.classEditingUpdatedAt } : {})
            })
        });
        const json = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(json.error?.message || `HTTP ${response.status}`);
        const code = json.item?.class_code || '';
        showToast(editing ? `Đã cập nhật lớp ${code}.` : `Đã tạo lớp ${code} và giao bài thành công.`, 'success');
        resetTrainingClassForm();
        state.classLoaded = false;
        state.rosterMetaLoaded = false;
        await loadTrainingClasses();
        await Promise.allSettled([
            loadRosterList(),
            refreshDashboardData({ force: true }),
            ensureTrainingAssignmentsLoaded({ force: true })
        ]);
        activateClassTab('list');
    } catch (error) {
        showToast(`${editing ? 'Không thể cập nhật lớp' : 'Không thể tạo lớp'}: ${error.message}`, 'error');
    } finally {
        if (button) {
            button.disabled = false;
            button.textContent = state.classEditingId ? 'Lưu thay đổi' : 'Tạo lớp và giao bài';
        }
    }
}

function initTrainingClasses() {
    if (state.classInitialized) return;
    state.classInitialized = true;
    document.querySelectorAll('[data-class-tab]').forEach(button => button.addEventListener('click', () => {
        if (button.dataset.classTab === 'create' && state.classTab !== 'create') resetTrainingClassForm();
        activateClassTab(button.dataset.classTab);
    }));

    document.querySelectorAll('[data-class-sort]').forEach(button => {
        button.addEventListener('click', () => {
            const key = button.dataset.classSort;
            state.classSortDirection = state.classSortKey === key && state.classSortDirection === 'asc'
                ? 'desc'
                : 'asc';
            state.classSortKey = key;
            renderTrainingClasses();
        });
    });
    updateManagementSortIndicators('[data-class-sort]', state.classSortKey, state.classSortDirection, 'classSort');

    document.getElementById('classStatusFilter')?.addEventListener('change', event => {
        state.classStatusFilter = getAdminFilterSelection(event.target);
        updateAdminHeaderFilterState(event.target);
        renderTrainingClasses();
    });
    [
        ['classCodeFilter', 'classCodeFilter'],
        ['classNameFilter', 'classNameFilter']
    ].forEach(([id, stateKey]) => {
        document.getElementById(id)?.addEventListener('change', event => {
            state[stateKey] = getAdminFilterSelection(event.target);
            updateAdminHeaderFilterState(event.target);
            renderTrainingClasses();
        });
    });

    document.getElementById('classTableBody')?.addEventListener('click', event => {
        const delBtn = event.target.closest('[data-delete-class-id]');
        if (delBtn?.dataset.deleteClassId) {
            deleteTrainingClass(delBtn.dataset.deleteClassId, delBtn.dataset.deleteClassCode || '', delBtn).catch(error => {
                showToast(`Không thể xóa lớp: ${error.message}`, 'error');
            });
            return;
        }
        const button = event.target.closest('[data-edit-class-id]');
        if (!button) return;
        openTrainingClassEditor(button.dataset.editClassId, button).catch(error => {
            showToast(`Không thể mở lớp để chỉnh sửa: ${error.message}`, 'error');
        });
    });

    document.getElementById('classEditCancelBtn')?.addEventListener('click', () => {
        resetTrainingClassForm();
        activateClassTab('list');
    });

    document.getElementById('classOpenConfigModalBtn')?.addEventListener('click', () => {
        openClassConfigModal();
    });
    document.getElementById('classSummaryEditBtn')?.addEventListener('click', () => {
        openClassConfigModal();
    });

    document.getElementById('classConfigModalClose')?.addEventListener('click', closeClassConfigModal);
    document.getElementById('classConfigModalCancelBtn')?.addEventListener('click', closeClassConfigModal);
    document.getElementById('classConfigModalSaveBtn')?.addEventListener('click', closeClassConfigModal);

    document.getElementById('classConfigModal')?.addEventListener('click', event => {
        if (event.target === document.getElementById('classConfigModal')) {
            closeClassConfigModal();
        }
    });

    const ktvSearchInput = document.getElementById('classKtvSearchInput');
    ktvSearchInput?.addEventListener('input', handleKtvSearchInput);

    document.getElementById('classKtvSearchDropdown')?.addEventListener('click', event => {
        const item = event.target.closest('[data-add-ktv-id]');
        if (item) {
            addKtvToClass(item.dataset.addKtvId);
        }
    });

    document.addEventListener('click', event => {
        const searchBox = event.target.closest('.class-ktv-search-box');
        if (!searchBox) {
            const dropdown = document.getElementById('classKtvSearchDropdown');
            if (dropdown) dropdown.hidden = true;
        }
    });

    document.getElementById('classSelectedMembersList')?.addEventListener('click', event => {
        const removeExisting = event.target.closest('[data-remove-existing-member]');
        if (removeExisting) {
            const id = removeExisting.dataset.removeExistingMember;
            state.classSelectedMembers.delete(id);
            renderClassModalMembers();
            updateTrainingClassSummary();
            return;
        }
        const removePending = event.target.closest('[data-remove-pending-member]');
        if (removePending) {
            const empId = removePending.dataset.removePendingMember;
            state.classPendingMembers.delete(empId);
            renderClassModalMembers();
            updateTrainingClassSummary();
        }
    });

    document.getElementById('classModalClearMembersBtn')?.addEventListener('click', () => {
        state.classSelectedMembers.clear();
        state.classPendingMembers.clear();
        renderClassModalMembers();
        updateTrainingClassSummary();
    });

    document.getElementById('classModalDeviceList')?.addEventListener('change', event => {
        const id = event.target?.dataset?.modalDevice;
        if (!id) return;
        if (event.target.checked) {
            state.classSelectedDevices.add(id);
        } else {
            state.classSelectedDevices.delete(id);
        }
        updateTrainingClassSummary();
    });

    document.getElementById('classModalSelectAllDevicesBtn')?.addEventListener('click', () => {
        (state.classCatalog.devices || []).forEach(d => {
            if (d.device_id) state.classSelectedDevices.add(String(d.device_id));
        });
        renderClassModalDevices();
        updateTrainingClassSummary();
    });
    document.getElementById('classModalDeselectAllDevicesBtn')?.addEventListener('click', () => {
        state.classSelectedDevices.clear();
        renderClassModalDevices();
        updateTrainingClassSummary();
    });

    document.getElementById('classCreateForm')?.addEventListener('submit', submitTrainingClass);

    const memberFileInput = document.getElementById('classMemberFileInput');
    document.getElementById('classMemberFileBtn')?.addEventListener('click', () => {
        if (!classDraftIsValid()) {
            document.getElementById('classCreateForm')?.reportValidity();
            showToast('Hãy nhập tên lớp và ngày hiệu lực trước khi chọn file KTV.', 'error');
            return;
        }
        memberFileInput?.click();
    });
    memberFileInput?.addEventListener('change', () => {
        if (memberFileInput.files?.[0]) previewClassMembers(memberFileInput.files[0]);
    });

    updateTrainingClassSummary();
}


// ── Theme Manager (Light, Dark, System) ──────────────────────────
function initThemeManager() {
    const THEME_STORAGE_KEY = 'ftc_dashboard_theme';
    const VALID_THEME_SETTINGS = new Set(['light', 'dark', 'system']);
    const THEME_COLORS = { light: '#f3f6fb', dark: '#111a2e' };
    const switcher = document.getElementById('themeSwitcher');
    const themeColorMeta = document.querySelector('meta[name="theme-color"]');
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    let currentSetting = 'system';

    function normalizeThemeSetting(value) {
        return VALID_THEME_SETTINGS.has(value) ? value : 'system';
    }

    function getSavedThemeSetting() {
        try {
            return normalizeThemeSetting(localStorage.getItem(THEME_STORAGE_KEY));
        } catch (e) {
            return 'system';
        }
    }

    function applyTheme(requestedSetting, { persist = false } = {}) {
        const setting = normalizeThemeSetting(requestedSetting);
        const prefersDark = mediaQuery.matches;
        const resolvedTheme = setting === 'system' ? (prefersDark ? 'dark' : 'light') : setting;
        currentSetting = setting;

        document.documentElement.dataset.theme = resolvedTheme;
        document.documentElement.dataset.themeSetting = setting;
        document.documentElement.style.colorScheme = resolvedTheme;
        if (themeColorMeta) themeColorMeta.content = THEME_COLORS[resolvedTheme];

        if (persist) {
            try {
                localStorage.setItem(THEME_STORAGE_KEY, setting);
            } catch (e) { /* Keep the selected theme for this page session. */ }
        }

        if (switcher) {
            switcher.querySelectorAll('.theme-btn').forEach(btn => {
                const val = btn.getAttribute('data-theme-value');
                const isActive = val === setting;
                btn.classList.toggle('active', isActive);
                btn.setAttribute('aria-pressed', String(isActive));
            });
        }

        window.dispatchEvent(new CustomEvent('ftc:themechange', {
            detail: { setting, resolvedTheme }
        }));
    }

    applyTheme(getSavedThemeSetting());

    if (switcher) {
        switcher.querySelectorAll('.theme-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const targetTheme = btn.getAttribute('data-theme-value');
                if (VALID_THEME_SETTINGS.has(targetTheme)) {
                    applyTheme(targetTheme, { persist: true });
                }
            });
        });
    }

    const handleSystemThemeChange = () => {
        if (currentSetting === 'system') applyTheme('system');
    };

    try {
        mediaQuery.addEventListener('change', handleSystemThemeChange);
    } catch (e) {
        if (typeof mediaQuery.addListener === 'function') {
            mediaQuery.addListener(handleSystemThemeChange);
        }
    }

    window.addEventListener('storage', event => {
        if (event.key === THEME_STORAGE_KEY) {
            applyTheme(normalizeThemeSetting(event.newValue));
        }
    });
}

document.addEventListener('DOMContentLoaded', () => {
    initThemeManager();
    initDashboardViewRouting();
    initSidebarNavigation();
    initDashboardExperience();
    initFilters();
    initSort();
    initDateRangePicker();
    initBranchReportPeriodFilter();
    initHourlyDatePicker();
    initReportExport();
    initInstructorWorkspace();
    initClassMatrix();
    initRegionUsageChart();
    initRoster();
    initDirectory();
    initTrainingClasses();
    initUnifiedDashboardControls();
    initEvents();
    initSubModalEvents();
    loadInitialDashboardData();
});
