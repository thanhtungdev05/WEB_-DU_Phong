/**
 * app.js — Network Simulator Portal Logic
 */

(function () {
  'use strict';

  // Đảm bảo các router dùng frameset đọc được thông tin quyền người dùng trên window.top
  window._IS_FTC_PORTAL = true;
  window.XCurrentUser = 2;
  window.XWebTimeout = 86400; // 24 giờ cho môi trường phòng lab thực hành
  window.WebProject = 'general';
  window.num_lan = 4;
  window.num_wifi = 4;
  window.num_5g_wifi = 4;
  window.num_usb = 1;
  window.WebPotsNumber = 0;
  window.XHasWifi = 1;
  window.XHas80211acWifi = 1;
  window.CurMainMenu = 0;
  window.CurSubMenu = 'devinfo';

  // Đảm bảo định danh phiên KTV độc lập theo từng trình duyệt, chống đụng độ NAT IP trong phòng đào tạo
  // và giữ bền vững qua 3 tầng (sessionStorage + localStorage + Cookie 24h) khi chuyển sóng 4G/5G hoặc reload tab di động
  function getKtvClientId() {
    let cid = (typeof window !== 'undefined' && window._ktvClientId) ? String(window._ktvClientId) : '';
    try {
      if (!cid) { try { cid = sessionStorage.getItem('ktv_client_id') || ''; } catch (_) { } }
      if (!cid) { try { cid = localStorage.getItem('ktv_client_id') || ''; } catch (_) { } }
      if (!cid && typeof document !== 'undefined' && document.cookie) {
        const match = document.cookie.match(/(?:^|;\s*)ktv_client_id=([^;]+)/);
        if (match) cid = match[1];
      }
      if (!cid) {
        cid = 'ktv_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 10);
      }
      if (typeof window !== 'undefined') {
        window._ktvClientId = cid;
      }
      try { sessionStorage.setItem('ktv_client_id', cid); } catch (_) { }
      try { localStorage.setItem('ktv_client_id', cid); } catch (_) { }
      if (!window._serverManagedKtvId && typeof document !== 'undefined') {
        try { document.cookie = 'ktv_client_id=' + cid + '; Max-Age=86400; Path=/; SameSite=Lax'; } catch (_) { }
      }
    } catch (e) {
      if (!cid) cid = 'ktv_' + Date.now().toString(36);
      if (typeof window !== 'undefined') window._ktvClientId = cid;
    }
    return cid;
  }
  function applyServerKtvId(serverKtvId) {
    const cleaned = String(serverKtvId || '').trim();
    if (!cleaned) return;
    if (typeof window !== 'undefined') {
      window._serverManagedKtvId = true;
      window._ktvClientId = cleaned;
    }
    try { sessionStorage.setItem('ktv_client_id', cleaned); } catch (_) { }
    try { localStorage.setItem('ktv_client_id', cleaned); } catch (_) { }
  }
  window.getKtvClientId = getKtvClientId;

  let _meshGrantsByLab = Object.create(null);
  let _meshGrantsLoaded = false;
  let _meshGrantsPromise = null;

  function isSuperAdminUser(user) {
    if (!user) return false;
    const role = String(user.role || '').toUpperCase();
    return Boolean(user.manage_database || user.permissions?.manageDatabase || role === 'SUPER_ADMIN' || role === 'DEV');
  }

  function clearMeshClientState() {
    _meshGrantsByLab = Object.create(null);
    _meshGrantsLoaded = false;
    _meshGrantsPromise = null;
    try {
      window._serverManagedKtvId = false;
      window._ktvClientId = '';
    } catch (_) { }
    try {
      sessionStorage.removeItem('ktv_client_id');
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const key = sessionStorage.key(i);
        if (key && key.startsWith('ftc_mesh_grant:')) {
          sessionStorage.removeItem(key);
        }
      }
    } catch (_) { }
    try { localStorage.removeItem('ktv_client_id'); } catch (_) { }
  }

  function isMeshGrantExpired(token) {
    const raw = String(token || '').trim();
    if (!raw) return true;
    const dot = raw.indexOf('.');
    if (dot <= 0) return true;
    try {
      let b64 = raw.slice(0, dot).replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      const payload = JSON.parse(atob(b64));
      if (!payload || typeof payload.exp !== 'number') return false;
      return (Date.now() / 1000) >= (payload.exp - 60);
    } catch (_) {
      return false;
    }
  }

  function preloadMeshLabGrants() {
    if (_meshGrantsPromise) return _meshGrantsPromise;
    _meshGrantsPromise = fetch('/api/index.php/learning/mesh-grant', {
      credentials: 'include',
      cache: 'no-store'
    })
      .then(function (res) {
        if (!res || !res.ok) return null;
        return res.json().then(function (payload) {
          if (payload && payload.ktv_id) applyServerKtvId(payload.ktv_id);
          if (payload && payload.grants && typeof payload.grants === 'object') {
            _meshGrantsByLab = Object.create(null);
            Object.keys(payload.grants).forEach(function (lid) {
              if (payload.grants[lid]) _meshGrantsByLab[lid] = String(payload.grants[lid]);
            });
            _meshGrantsLoaded = true;
          }
          return _meshGrantsByLab;
        });
      })
      .catch(function () { return _meshGrantsByLab; })
      .finally(function () {
        _meshGrantsPromise = null;
      });
    return _meshGrantsPromise;
  }

  function ensureMeshLessonGrant(labId, forceRefresh = false) {
    const lid = String(labId || '').trim();
    if (!lid) return Promise.resolve('');
    const existing = _meshGrantsByLab[lid];
    if (!forceRefresh && existing && !isMeshGrantExpired(existing)) return Promise.resolve(existing);
    delete _meshGrantsByLab[lid];
    return fetch('/api/index.php/learning/mesh-grant?lab_id=' + encodeURIComponent(lid), {
      credentials: 'include',
      cache: 'no-store'
    })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (payload) {
        if (payload && payload.ktv_id) applyServerKtvId(payload.ktv_id);
        const token = (payload && payload.grant) ? String(payload.grant) : '';
        if (token) _meshGrantsByLab[lid] = token;
        return token;
      })
      .catch(function () { return ''; });
  }
  if (typeof window !== 'undefined') {
    window._ftcRefreshMeshGrant = function (labId) {
      return ensureMeshLessonGrant(labId || currentLessonId, true);
    };
  }

  // ── State ────────────────────────────────────────────────────────
  let currentDeviceId = null;
  let currentLessonId = null;
  let currentMenuSection = 'device'; // 'device' (Cấu hình thiết bị) | 'applied' (Bài học vận dụng)
  let currentAppliedTopic = 'mesh';  // 'mesh' | 'dhcp' | 'bridge' | 'static'
  let _currentLesson = null;  // lesson object hiện tại (dùng cho clearFields)
  let currentMode = 'guide'; // 'guide' (có popups) hoặc 'practice' (không có popups)
  let guideSyncInterval = null;
  let _activeFrameLoadToken = 0;
  let _activeFrameTimeoutId = null;

  // ── Tracking State ───────────────────────────────────────────────
  // Lưu thông tin phiên thực hành hiện tại để gửi Tracking API khi kết thúc
  let _trackingSession = null; // { device, lesson, mode, startedAt }
  let _currentUser = null;    // { technician_id, name, email } — lấy từ API auth/session
  let _lastTrackingPayload = null; // Giữ nguyên payload/idempotency key khi retry lỗi mạng
  let _catalogDeviceIds = new Set();
  let _catalogLabIds = new Set();
  let _catalogLabNames = new Map();
  let _catalogLabOrder = new Map();
  let _guestGuideMode = false;
  let databaseAvailabilityRequest = null;
  let _lastVisibleDevices = [];

  function escapeHTML(str) {
    if (!str) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function isMobileOrTouch() {
    try {
      const hasTouch = Boolean(
        (typeof window !== 'undefined' && 'ontouchstart' in window) ||
        (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0)
      );
      const minDim = (typeof window !== 'undefined' && window.screen && typeof window.screen.width === 'number')
        ? Math.min(window.screen.width, window.screen.height)
        : (typeof window !== 'undefined' && typeof window.innerWidth === 'number' ? window.innerWidth : 0);
      const isCompactScreen = minDim > 0 && minDim <= 1180;
      const isNarrowWidth = typeof window !== 'undefined' && typeof window.innerWidth === 'number' && window.innerWidth <= 900;
      return Boolean((hasTouch && isCompactScreen) || isNarrowWidth);
    } catch (_) {
      return false;
    }
  }

  function detectMobilePlatform() {
    try {
      const ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? String(navigator.userAgent) : '';
      const platform = (typeof navigator !== 'undefined' && navigator.platform) ? String(navigator.platform) : '';
      const maxTouch = (typeof navigator !== 'undefined' && typeof navigator.maxTouchPoints === 'number') ? navigator.maxTouchPoints : 0;
      const isIOS = /iPad|iPhone|iPod/i.test(ua) || (platform === 'MacIntel' && maxTouch > 1);
      const isAndroid = /Android/i.test(ua);
      const innerW = (typeof window !== 'undefined' && typeof window.innerWidth === 'number') ? window.innerWidth : 0;
      const isTablet = Boolean(
        (isIOS && (/iPad/i.test(ua) || (platform === 'MacIntel' && maxTouch > 1))) ||
        (maxTouch > 0 && innerW >= 768 && innerW <= 1366)
      );
      const isMobile = isMobileOrTouch() || isIOS || isAndroid;
      return { isMobile, isTablet, isIOS, isAndroid };
    } catch (_) {
      return { isMobile: false, isTablet: false, isIOS: false, isAndroid: false };
    }
  }

  let _wasMeshLabViewport = false;
  let _unexpectedBlankRecoverCount = 0;
  let _resetVisualViewportBaselineFn = null;

  function syncPortalViewportForMeshLab(isMeshLab) {
    try {
      const vp = document.querySelector('meta[name="viewport"]');
      if (!vp) return;
      if (isMeshLab && isMobileOrTouch()) {
        _wasMeshLabViewport = true;
        vp.setAttribute('content', 'width=device-width, initial-scale=1.0, maximum-scale=5.0, viewport-fit=cover');
        if (typeof _resetVisualViewportBaselineFn === 'function') {
          _resetVisualViewportBaselineFn();
          if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
            window.requestAnimationFrame(_resetVisualViewportBaselineFn);
          } else {
            setTimeout(_resetVisualViewportBaselineFn, 0);
          }
        }
      } else if (_wasMeshLabViewport) {
        _wasMeshLabViewport = false;
        vp.setAttribute('content', 'width=1280, initial-scale=0.1, user-scalable=yes');
        if (typeof _resetVisualViewportBaselineFn === 'function') {
          _resetVisualViewportBaselineFn();
        }
        const finalizeViewport = function () {
          try {
            vp.setAttribute('content', 'width=1280, user-scalable=yes');
            if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
              window.scrollTo(0, 0);
            }
            if (typeof _resetVisualViewportBaselineFn === 'function') {
              _resetVisualViewportBaselineFn();
            }
          } catch (_) { }
        };
        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
          window.requestAnimationFrame(finalizeViewport);
        } else {
          setTimeout(finalizeViewport, 0);
        }
      } else {
        vp.setAttribute('content', 'width=1280, user-scalable=yes');
      }
    } catch (_) { }
  }

  function syncMobilePlatformClasses() {
    try {
      const { isMobile, isTablet, isIOS, isAndroid } = detectMobilePlatform();
      const root = typeof document !== 'undefined' ? document.documentElement : null;
      if (root && root.classList) {
        root.classList.toggle('mobile-device-mode', Boolean(isMobile));
        root.classList.toggle('tablet-device-mode', Boolean(isTablet));
        root.classList.toggle('platform-ios', Boolean(isIOS));
        root.classList.toggle('platform-android', Boolean(isAndroid));
      }
      if (typeof document !== 'undefined' && document.body && document.body.classList) {
        document.body.classList.toggle('mobile-device-mode', Boolean(isMobile));
        document.body.classList.toggle('tablet-device-mode', Boolean(isTablet));
        document.body.classList.toggle('platform-ios', Boolean(isIOS));
        document.body.classList.toggle('platform-android', Boolean(isAndroid));
      }
    } catch (_) { }
  }

  function ensureMobileScrollAndTouchSupport(doc) {
    if (!doc) return;
    try {
      // Giữ nguyên bố cục flex cố định và cảm ứng kéo thả trên bàn vẽ Mesh Studio (#net-canvas)
      if (doc.getElementById && doc.getElementById('net-canvas')) return;
      const { isMobile } = detectMobilePlatform();
      if (!isMobile) return;

      const frames = doc.querySelectorAll ? doc.querySelectorAll('frame') : [];
      if (frames && frames.length > 0) {
        frames.forEach(frame => {
          const fname = String(frame.name || frame.id || '').toLowerCase();
          if (fname === 'main' || fname === 'menu' || fname === 'nav' || !fname) {
            if (frame.getAttribute('scrolling') === 'no') {
              frame.setAttribute('scrolling', 'auto');
            }
            if (frame.style) {
              frame.style.overflow = 'auto';
              frame.style.webkitOverflowScrolling = 'touch';
            }
          }
        });
        return;
      }

      if (!doc.getElementById('ftc-mobile-scroll-style') && (doc.head || doc.documentElement)) {
        const styleEl = doc.createElement('style');
        styleEl.id = 'ftc-mobile-scroll-style';
        styleEl.textContent = `
          html, body {
            overflow-x: auto !important;
            overflow-y: auto !important;
            -webkit-overflow-scrolling: touch !important;
            overscroll-behavior: auto !important;
            touch-action: pan-x pan-y pinch-zoom !important;
          }
          #wrapper, #main_content, #page_content, #content, .main-content, .content-area, .el-scrollbar__wrap {
            -webkit-overflow-scrolling: touch !important;
            overscroll-behavior: auto !important;
            touch-action: pan-x pan-y pinch-zoom !important;
          }
          ::-webkit-scrollbar {
            width: 7px;
            height: 7px;
          }
          ::-webkit-scrollbar-track {
            background: rgba(0, 0, 0, 0.04);
          }
          ::-webkit-scrollbar-thumb {
            background: rgba(100, 116, 139, 0.5);
            border-radius: 4px;
          }
        `;
        (doc.head || doc.documentElement).appendChild(styleEl);
      }
    } catch (_) { }
  }

  // ── Practice Timer State ────────────────────────────────────────
  let _practiceTimerInterval = null; // setInterval ID cho đồng hồ realtime
  let _practiceStartTime = null;     // Date object lúc bắt đầu thực hành
  let _lastSubmitDurationSec = 0;    // Thời gian khi nộp bài (dùng cho tracking)
  let _lastEvalResult = null;        // Kết quả chấm điểm gần nhất (dùng cho nút modal)

  // ── DOM Refs ─────────────────────────────────────────────────────
  const sidebar = document.getElementById('sidebar');
  const btnCollapse = document.getElementById('btn-collapse');
  const menuTabDevice = document.getElementById('menu-tab-device');
  const menuTabApplied = document.getElementById('menu-tab-applied');
  const deviceSelectorWrap = document.getElementById('device-selector-wrap');
  const appliedSelectorWrap = document.getElementById('applied-selector-wrap');
  const deviceSelect = document.getElementById('device-select');
  const appliedTopicSelect = document.getElementById('applied-topic-select');
  const navList = document.getElementById('nav-list');
  const breadcrumb = document.getElementById('breadcrumb');
  const statusText = document.getElementById('status-text');
  const heroScreen = document.getElementById('hero-screen');
  const sidebarLogoHome = document.getElementById('sidebar-logo-home');
  const lessonScreen = document.getElementById('lesson-screen');
  const loadingOverlay = document.getElementById('loading-overlay');

  // Lesson card elements
  const lcTitle = document.getElementById('lc-title');
  const lcSubtitle = document.getElementById('lc-subtitle');
  const lcInstr = document.getElementById('lc-instructions');
  const btnGuide = document.getElementById('btn-guide');
  const btnPrac = document.getElementById('btn-practice');

  // Practice screen elements
  const practiceScreen = document.getElementById('practice-screen');
  const deviceIframe = document.getElementById('device-iframe');
  const iframeLoading = document.getElementById('iframe-loading');
  const iframeLoadingText = document.getElementById('iframe-loading-text');
  const iframeLoadingSub = document.getElementById('iframe-loading-sub');
  const iframeLoadingActions = document.getElementById('iframe-loading-actions');
  const btnRetryIframe = document.getElementById('btn-retry-iframe');
  const btnDismissIframeLoading = document.getElementById('btn-dismiss-iframe-loading');
  let _iframeRetryUrl = '';
  let _iframeRetrySimId = '';
  let _iframeRetryDeviceId = '';
  let _iframeSlowRetryCount = 0;

  const _reportedClientErrors = new Set();
  const CLIENT_ERROR_MAX_PER_SESSION = 8;

  function reportPortalClientError(category, details) {
    try {
      if (!category || _reportedClientErrors.size >= CLIENT_ERROR_MAX_PER_SESSION) return;
      const d = details || {};
      const dedupKey = String(category) + '|' + String(d.device_id || '') + '|' + String(d.lesson_id || '') + '|' + String(d.http_status || '') + '|' + String(d.reason || '').slice(0, 60);
      if (_reportedClientErrors.has(dedupKey)) return;
      _reportedClientErrors.add(dedupKey);
      const vp = (typeof window !== 'undefined' && window.innerWidth && window.innerHeight)
        ? `${window.innerWidth}x${window.innerHeight}`
        : '';
      const payload = {
        category: String(category),
        ktv_client_id: (typeof getKtvClientId === 'function') ? getKtvClientId() : '',
        device_id: String(d.device_id || currentDeviceId || '').slice(0, 64),
        lesson_id: String(d.lesson_id || currentLessonId || '').slice(0, 64),
        viewport: vp.slice(0, 32),
        path: String(d.path || (typeof window !== 'undefined' && window.location ? window.location.pathname : '')).slice(0, 160),
        http_status: typeof d.http_status === 'number' ? d.http_status : null,
        reason: String(d.reason || '').slice(0, 220)
      };
      if (typeof fetch === 'function') {
        fetch('/api/index.php/tracking/client-error', {
          method: 'POST',
          credentials: 'include',
          keepalive: true,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        }).catch(function () { });
      }
    } catch (_) { }
  }

  function resetIframeLoadingState() {
    if (window._iframeLoadingTimeout) {
      clearTimeout(window._iframeLoadingTimeout);
      window._iframeLoadingTimeout = null;
    }
    if (iframeLoading) iframeLoading.classList.remove('is-slow');
    if (iframeLoadingText) iframeLoadingText.textContent = 'Đang tải giao diện thiết bị...';
    if (iframeLoadingSub) iframeLoadingSub.textContent = 'Chú cáo kỹ thuật viên đang khởi tạo phiên thực hành';
    if (iframeLoadingActions) iframeLoadingActions.style.display = 'none';
  }

  function replaceDeviceIframeLocation(targetUrl) {
    if (!deviceIframe || !targetUrl) return;
    try {
      const cw = deviceIframe.contentWindow;
      if (cw && cw.location && typeof cw.location.replace === 'function') {
        cw.location.replace(targetUrl);
        return;
      }
    } catch (_) { }
    deviceIframe.src = targetUrl;
  }

  function clearDeviceIframeToBlank() {
    if (!deviceIframe) return;
    const prevPhase = deviceIframe.dataset.loadingPhase;
    deviceIframe.dataset.loadingPhase = 'blank';
    let curHref = '';
    try {
      curHref = (deviceIframe.contentWindow && deviceIframe.contentWindow.location && deviceIframe.contentWindow.location.href) || '';
    } catch (_) { }
    const curSrc = (deviceIframe.getAttribute && deviceIframe.getAttribute('src')) || deviceIframe.src || '';
    if (prevPhase !== 'target' && curHref === 'about:blank' && (!curSrc || curSrc === 'about:blank')) return;
    replaceDeviceIframeLocation('about:blank');
  }

  function navigateDeviceIframeTarget(rawUrl, simId) {
    if (!deviceIframe || !rawUrl) return;
    if (simId) document.cookie = 'current_sim=' + simId + ';path=/;SameSite=Lax';
    const urlObj = new URL(rawUrl, window.location.origin);
    urlObj.searchParams.set('_t', Date.now());
    urlObj.searchParams.set('_ktv', getKtvClientId());
    deviceIframe.dataset.loadingPhase = 'target';
    replaceDeviceIframeLocation(urlObj.toString());
  }

  function recoverUnexpectedBlankDeviceIframe() {
    try {
      if (!deviceIframe || !practiceScreen || !practiceScreen.classList || !practiceScreen.classList.contains('visible')) {
        return false;
      }
      if (deviceIframe.dataset.loadingPhase === 'blank') return false;
      let loadedHref = '';
      try {
        loadedHref = (deviceIframe.contentWindow && deviceIframe.contentWindow.location && deviceIframe.contentWindow.location.href) || '';
      } catch (_) { }
      if (loadedHref !== 'about:blank') return false;
      if (_iframeRetryUrl && _unexpectedBlankRecoverCount < 2) {
        _unexpectedBlankRecoverCount += 1;
        reportPortalClientError('iframe_blank', {
          device_id: currentDeviceId,
          lesson_id: currentLessonId,
          path: _iframeRetryUrl,
          reason: 'unexpected_about_blank_history_recover'
        });
        if (iframeLoading) iframeLoading.classList.remove('hidden');
        if (iframeLoadingText) iframeLoadingText.textContent = 'Đang khôi phục giao diện thiết bị...';
        if (iframeLoadingSub) iframeLoadingSub.textContent = 'Phát hiện khung thiết bị vừa lùi về trang trống, đang tự động nạp lại...';
        navigateDeviceIframeTarget(_iframeRetryUrl, _iframeRetrySimId);
        return true;
      }
    } catch (_) { }
    return false;
  }

  function showIframeSlowLoading(autoRetrying) {
    if (!iframeLoading) return;
    iframeLoading.classList.add('is-slow');
    if (iframeLoadingText) iframeLoadingText.textContent = 'Thiết bị đang tải chậm, đang thử tải lại...';
    if (iframeLoadingSub) {
      iframeLoadingSub.textContent = autoRetrying
        ? 'Đang tự động kết nối lại khung thiết bị (giữ nguyên tiến độ bài học)...'
        : 'Kết nối vẫn chậm. Bạn có thể bấm "Tải lại khung thiết bị" để thử lại ngay.';
    }
    if (iframeLoadingActions) iframeLoadingActions.style.display = 'flex';
  }

  function handleIframeSlowTimeout() {
    if (!iframeLoading || iframeLoading.classList.contains('hidden')) return;
    if (_iframeRetryDeviceId && currentDeviceId !== _iframeRetryDeviceId) return;
    const canAutoRetry = _iframeSlowRetryCount < 1 && Boolean(_iframeRetryUrl);
    showIframeSlowLoading(canAutoRetry);
    reportPortalClientError('iframe_slow', {
      device_id: currentDeviceId,
      lesson_id: currentLessonId,
      path: _iframeRetryUrl,
      reason: canAutoRetry ? 'iframe_slow_8s_autoretry' : 'iframe_slow_after_retry'
    });
    console.warn('[Iframe] Tải chậm >8s: chuyển chú cáo sang trạng thái tải chậm' + (canAutoRetry ? ' và tự tải lại khung.' : '.'));
    if (canAutoRetry) {
      _iframeSlowRetryCount += 1;
      const expectedToken = _activeFrameLoadToken;
      navigateDeviceIframeTarget(_iframeRetryUrl, _iframeRetrySimId);
      window._iframeLoadingTimeout = setTimeout(function () {
        if (expectedToken !== _activeFrameLoadToken) return;
        if (!iframeLoading || iframeLoading.classList.contains('hidden')) return;
        showIframeSlowLoading(false);
      }, 12000);
    }
  }

  function retryCurrentDeviceIframe() {
    if (!_iframeRetryUrl || !deviceIframe) return;
    if (_iframeRetryDeviceId && currentDeviceId !== _iframeRetryDeviceId) return;
    resetIframeLoadingState();
    _iframeSlowRetryCount = 0;
    if (iframeLoading) iframeLoading.classList.remove('hidden');
    if (iframeLoadingText) iframeLoadingText.textContent = 'Đang tải lại giao diện thiết bị...';
    if (iframeLoadingSub) iframeLoadingSub.textContent = 'Chú cáo kỹ thuật viên đang kết nối lại thiết bị...';
    const expectedToken = _activeFrameLoadToken;
    window._iframeLoadingTimeout = setTimeout(function () {
      if (expectedToken !== _activeFrameLoadToken) return;
      handleIframeSlowTimeout();
    }, 8000);
    navigateDeviceIframeTarget(_iframeRetryUrl, _iframeRetrySimId);
  }
  const btnBackLesson = document.getElementById('btn-back-lesson');
  const btnOpenNewTab = document.getElementById('btn-open-new-tab');
  const btnSubmitLab = document.getElementById('btn-submit-lab');
  const practiceTimer = document.getElementById('practice-timer');
  const serverWarning = document.getElementById('server-warning');
  const practiceModeLabel = document.getElementById('practice-mode-label');
  const practiceLessonTitle = document.getElementById('practice-lesson-title');

  // Practice Floating Bubble elements (Messenger Style)
  const practiceBubbleContainer = document.getElementById('practice-bubble-container');
  const practiceBubbleHead = document.getElementById('practice-bubble-head');
  const practiceBubbleCard = document.getElementById('practice-bubble-card');
  const practiceBubbleLessonTitle = document.getElementById('practice-bubble-lesson-title');
  const practiceBubbleContent = document.getElementById('practice-bubble-content');
  const practiceBubbleBtnMin = document.getElementById('practice-bubble-btn-min');
  const practiceBubbleBtnClose = document.getElementById('practice-bubble-btn-close');
  const practiceBubbleDragHandle = document.getElementById('practice-bubble-drag-handle');

  // Grading Modal elements
  const gradingModal = document.getElementById('grading-modal');
  const gradingBackdrop = document.getElementById('grading-backdrop');
  const btnModalRetry = document.getElementById('btn-modal-retry');
  const btnModalClose = document.getElementById('btn-modal-close');
  const gmIcon = document.getElementById('gm-icon');
  const gmTitle = document.getElementById('gm-title');
  const gmSubtitle = document.getElementById('gm-subtitle');
  const gmMetaDevice = document.getElementById('gm-meta-device');
  const gmMetaLesson = document.getElementById('gm-meta-lesson');
  const gmMetaMode = document.getElementById('gm-meta-mode');
  const gmMetaTime = document.getElementById('gm-meta-time');
  const gmStatusBox = document.getElementById('gm-status-box');
  const gmStatusTitle = document.getElementById('gm-status-title');
  const gmStatusDesc = document.getElementById('gm-status-desc');
  const gmChecklistBody = document.getElementById('gm-checklist-body');
  const gmSaveStatus = document.getElementById('gm-save-status');

  // Đảm bảo xóa bỏ cache tỷ lệ zoom cũ để mặc định luôn là 100%
  try { localStorage.removeItem('ftc_mesh_zoom'); } catch (_) {}

  // Track current iframe URL
  let currentIframeUrl = '';
  let trackingSaveInFlight = false;
  let _trackingLastAuthCheckAt = 0;
  const TRACKING_AUTH_FRESH_MS = 10 * 60 * 1000;
  let currentUserRequest = null;
  let sessionHeartbeatInterval = null;
  const SESSION_HEARTBEAT_INTERVAL_MS = 20 * 60 * 1000;
  const SESSION_HEARTBEAT_LAST_SUCCESS_KEY = 'ftc-session-heartbeat-last-success-v1';
  const SESSION_HEARTBEAT_LEASE_KEY = 'ftc-session-heartbeat-lease-v1';
  const SESSION_HEARTBEAT_LEASE_MS = 30 * 1000;
  const sessionHeartbeatOwner = globalThis.crypto?.randomUUID?.()
    || `portal-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  function fetchWithTimeout(url, options, timeoutMs) {
    const timeout = typeof timeoutMs === 'number' ? timeoutMs : 3000;
    if (typeof AbortController === 'undefined') {
      return fetch(url, options);
    }
    const controller = new AbortController();
    const timer = setTimeout(function () {
      controller.abort();
    }, timeout);
    const mergedOptions = Object.assign({}, options || {}, { signal: controller.signal });
    return fetch(url, mergedOptions).finally(function () {
      clearTimeout(timer);
    });
  }
  window.fetchWithTimeout = fetchWithTimeout;

  function computeRetryDelayMs(attempt, retryOptions) {
    const opts = retryOptions || {};
    const baseMs = typeof opts.baseDelayMs === 'number' ? opts.baseDelayMs : 350;
    const jitterMs = typeof opts.jitterMs === 'number' ? opts.jitterMs : 200;
    const maxDelayMs = typeof opts.maxDelayMs === 'number' ? opts.maxDelayMs : 8000;
    const growth = opts.exponential
      ? baseMs * Math.pow(2, Math.max(0, attempt - 1))
      : attempt * baseMs;
    return Math.min(maxDelayMs, Math.round(growth + Math.random() * jitterMs));
  }

  // Tự động thử lại có độ trễ ngẫu nhiên (jitter) khi mạng di động 4G/5G chuyển trạm hoặc máy chủ cao điểm tạm thời
  function fetchWithRetry(url, options, timeoutMs, maxRetries, retryOptions) {
    const retries = typeof maxRetries === 'number' ? maxRetries : 2;
    const timeout = typeof timeoutMs === 'number' ? timeoutMs : 6000;
    const opts = retryOptions || {};
    let attempt = 0;
    function shouldRetryStatus(status) {
      if (status === 408 || status === 429 || status === 502 || status === 503 || status === 504) {
        return true;
      }
      return Boolean(opts.retry500 && status === 500);
    }
    function execute() {
      attempt += 1;
      return fetchWithTimeout(url, options, timeout).then(function (response) {
        if (shouldRetryStatus(response.status) && attempt <= retries) {
          const delayMs = computeRetryDelayMs(attempt, opts);
          return new Promise(function (resolve) {
            setTimeout(resolve, delayMs);
          }).then(execute);
        }
        return response;
      }).catch(function (error) {
        if (attempt <= retries) {
          const delayMs = computeRetryDelayMs(attempt, opts);
          return new Promise(function (resolve) {
            setTimeout(resolve, delayMs);
          }).then(execute);
        }
        throw error;
      });
    }
    return execute();
  }
  window.fetchWithRetry = fetchWithRetry;

  // Giải phóng triệt để DOM/JS trong iframe thiết bị khi rời màn hình thực hành để chống tràn RAM (OOM Tab Crash) trên điện thoại
  function releaseSimulatorIframeMemory() {
    if (!deviceIframe) return;
    try {
      const allDocs = getAllAccessibleDocuments(deviceIframe.contentWindow);
      allDocs.forEach(function (doc) {
        try {
          if (doc._ftcGuideBurstSyncTimer) {
            clearInterval(doc._ftcGuideBurstSyncTimer);
            doc._ftcGuideBurstSyncTimer = null;
          }
          if (doc.body) {
            doc.body.innerHTML = '';
          }
        } catch (_) { }
      });
    } catch (_) { }
    try {
      clearDeviceIframeToBlank();
    } catch (_) { }
  }
  window.releaseSimulatorIframeMemory = releaseSimulatorIframeMemory;

  // Đồng bộ chiều cao thực tế khi bàn phím ảo (Virtual Keyboard) bật lên trên di động & tự động hồi phục khi chuyển mạng 4G/5G
  function setupMobileViewportAndNetworkResilience() {
    try {
      syncMobilePlatformClasses();
      const mainEl = document.getElementById('main');
      if (mainEl && typeof mainEl.addEventListener === 'function') {
        const dismissSidebarOnMobile = function (e) {
          const isMobileDrawer = (window.innerWidth <= 900) || (typeof isMobileOrTouch === 'function' && isMobileOrTouch());
          if (isMobileDrawer && sidebar && sidebar.classList && !sidebar.classList.contains('collapsed')) {
            const toggleBtn = e && e.target && e.target.closest ? e.target.closest('.topbar-toggle-btn') : null;
            if (!toggleBtn) sidebar.classList.add('collapsed');
          }
        };
        mainEl.addEventListener('click', dismissSidebarOnMobile);
        mainEl.addEventListener('touchstart', dismissSidebarOnMobile, { passive: true });
      }

      let baselineHeight = typeof window.innerHeight === 'number' ? window.innerHeight : 0;
      let lastLayoutWidth = typeof window.innerWidth === 'number' ? window.innerWidth : 0;
      let _vvRafId = null;
      const syncVisualViewport = function () {
        if (_vvRafId) return;
        _vvRafId = requestAnimationFrame(() => {
          _vvRafId = null;
          try {
            syncMobilePlatformClasses();
            const vv = window.visualViewport;
            const currentH = vv && typeof vv.height === 'number' ? Math.round(vv.height) : (typeof window.innerHeight === 'number' ? window.innerHeight : 0);
            if (!currentH) return;

            const currentScale = (vv && typeof vv.scale === 'number') ? vv.scale : 1;
            const isZooming = currentScale > 1.05;
            const layoutW = typeof window.innerWidth === 'number' ? window.innerWidth : lastLayoutWidth;
            if (layoutW && lastLayoutWidth && Math.abs(layoutW - lastLayoutWidth) > 80) {
              baselineHeight = currentH;
            }
            if (layoutW) lastLayoutWidth = layoutW;

            if (!isZooming && currentH > baselineHeight) baselineHeight = currentH;
            const layoutH = typeof window.innerHeight === 'number' ? window.innerHeight : baselineHeight;
            const heightDrop = Math.max(layoutH - currentH, baselineHeight - currentH);
            const isTouchMobile = isMobileOrTouch();
            const isKeyboardOpen = Boolean(!isZooming && isTouchMobile && (heightDrop > 130 || (currentH < 440 && layoutH > 500)));
            if (document.body && document.body.classList) {
              if (isKeyboardOpen) {
                document.body.classList.add('keyboard-open');
              } else {
                document.body.classList.remove('keyboard-open');
              }
            }

            if (practiceBubbleContainer && practiceBubbleContainer.style.display !== 'none' &&
                practiceBubbleContainer.style.left && practiceBubbleContainer.style.left !== 'auto') {
              const curLeft = parseFloat(practiceBubbleContainer.style.left);
              const curTop = parseFloat(practiceBubbleContainer.style.top);
              const contW = practiceBubbleContainer.offsetWidth || 56;
              const contH = practiceBubbleContainer.offsetHeight || 56;
              const maxW = typeof window.innerWidth === 'number' ? window.innerWidth : 1280;
              if (!isNaN(curLeft)) {
                practiceBubbleContainer.style.left = `${Math.max(8, Math.min(maxW - contW - 8, curLeft))}px`;
              }
              if (!isNaN(curTop)) {
                practiceBubbleContainer.style.top = `${Math.max(8, Math.min(layoutH - contH - 8, curTop))}px`;
              }
            }
          } catch (_) { }
        });
      };

      if (window.visualViewport && typeof window.visualViewport.addEventListener === 'function') {
        window.visualViewport.addEventListener('resize', syncVisualViewport, { passive: true });
      }
      window.addEventListener('resize', syncVisualViewport, { passive: true });
      window.addEventListener('orientationchange', function () {
        baselineHeight = 0;
        lastLayoutWidth = typeof window.innerWidth === 'number' ? window.innerWidth : 0;
        setTimeout(syncVisualViewport, 150);
      });
      _resetVisualViewportBaselineFn = function () {
        baselineHeight = 0;
        lastLayoutWidth = typeof window.innerWidth === 'number' ? window.innerWidth : 0;
        if (document.body && document.body.classList) {
          document.body.classList.remove('keyboard-open');
        }
        syncVisualViewport();
      };
      syncVisualViewport();

      window.addEventListener('offline', function () {
        if (statusText) {
          statusText.textContent = 'Mất sóng 4G/5G · Đang giữ phiên...';
        }
      });

      window.addEventListener('online', function () {
        getKtvClientId();
        if (statusText) {
          statusText.textContent = _guestGuideMode ? 'Guest Guide Mode · Không lưu tiến độ' : 'Đã kết nối lại 4G/5G';
        }
        if (_lastTrackingPayload && _trackingSession && !_trackingSession.finalized && !trackingSaveInFlight && gradingModal && gradingModal.style.display === 'flex') {
          sendTrackingTimer(_lastEvalResult, _lastSubmitDurationSec, _lastTrackingPayload);
        }
      });
    } catch (_) { }
  }

  function normalizeDeviceId(id) {
    if (!id) return '';
    const clean = String(id).trim().replace(/^DEV_/i, '').toLowerCase();
    if (clean === 'ax3000cv2') return 'ax3000c';
    return clean;
  }

  function normalizeLabId(id) {
    if (!id) return '';
    let clean = String(id).trim().toLowerCase();
    clean = clean.replace(/^lab_ax3000c_(\d+)/i, 'lab_ax3000cv2_$1');
    return clean;
  }

  function isSimulatorLoginDocument(doc) {
    if (!doc || !doc.querySelector) return false;
    try {
      // Some firmware login shells keep a configuration-looking #/home hash.
      // The credential controls in the rendered DOM are therefore authoritative.
      if (doc.querySelector('#Frm_Username, #Frm_Password, #luci_username, #luci_password, form#fLogin, .login-fpt, form[action*="login"]')) {
        return true;
      }
      const href = (doc.location && doc.location.href ? doc.location.href : '').toLowerCase();
      const hash = (doc.location && doc.location.hash ? doc.location.hash : '').toLowerCase();
      const isMainPage = hash.includes('#/home') || hash.includes('#/network') || hash.includes('#/system') || hash.includes('#/status') || hash.includes('#/device');
      return !isMainPage && (href.includes('login') || hash.includes('login'));
    } catch (error) {
      return false;
    }
  }

  function databaseDeviceToPortalId(device) {
    const rawId = typeof device === 'string' ? device : (device.device_id || device.id || '');
    return normalizeDeviceId(rawId);
  }

  function isNoConfigDevice() {
    if (currentDeviceId === 'be15000' || currentDeviceId === 'ONT_be15000') return true;
    if (_currentLesson && _currentLesson.noConfig === true) return true;
    const dev = DEVICES.find(d => d.id === currentDeviceId);
    if (dev && dev.noConfig === true) return true;
    return false;
  }

  function getActiveSimValidationWarning(doc) {
    if (!doc || typeof doc.querySelector !== 'function') return '';
    try {
      const warnEl = doc.querySelector('.panel.warn, #Sky_panel.panel-waring, .panel-waring');
      if (!warnEl) return '';
      if (warnEl.style && warnEl.style.display === 'none') return '';
      const txt = (warnEl.textContent || '').trim();
      return txt || 'Cấu hình không hợp lệ trên thiết bị';
    } catch (e) {
      return '';
    }
  }

  function centerAx3000sPanelsInViewport(doc, opts) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return;
    try {
      const panels = doc.querySelectorAll('.panel');
      if (!panels || panels.length === 0) return;

      const iframe = (typeof deviceIframe !== 'undefined' && deviceIframe)
        ? deviceIframe
        : (typeof document !== 'undefined' && document.getElementById ? document.getElementById('device-iframe') : null);
      if (!iframe || typeof iframe.getBoundingClientRect !== 'function') return;

      const iframeRect = iframe.getBoundingClientRect();
      if (!iframeRect || iframeRect.height <= 0 || iframeRect.width <= 0) return;

      const iframeWrap = (iframe.closest ? iframe.closest('.iframe-wrap') : null) || iframe.parentElement;
      const wrapRect = (iframeWrap && typeof iframeWrap.getBoundingClientRect === 'function')
        ? iframeWrap.getBoundingClientRect()
        : iframeRect;

      const winH = (typeof window !== 'undefined' && window.innerHeight) ? window.innerHeight : wrapRect.bottom;
      const winW = (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : wrapRect.right;

      const clipTop = Math.max(wrapRect.top, 0);
      const clipBottom = Math.min(wrapRect.bottom, winH);
      const clipLeft = Math.max(wrapRect.left, 0);
      const clipRight = Math.min(wrapRect.right, winW);

      const visTop = Math.max(0, clipTop - iframeRect.top);
      const visBottom = Math.min(iframeRect.height, clipBottom - iframeRect.top);
      const visLeft = Math.max(0, clipLeft - iframeRect.left);
      const visRight = Math.min(iframeRect.width, clipRight - iframeRect.left);

      const visH = Math.max(0, visBottom - visTop);
      const visW = Math.max(0, visRight - visLeft);
      if (visH <= 0 || visW <= 0) return;

      const backimgs = doc.querySelectorAll('.backimg');
      for (let i = 0; i < backimgs.length; i++) {
        const bg = backimgs[i];
        if (bg && bg.style && typeof bg.style.setProperty === 'function') {
          bg.style.setProperty('z-index', '2147483645', 'important');
        }
      }

      for (let i = 0; i < panels.length; i++) {
        const panelEl = panels[i];
        if (!panelEl || !panelEl.style) continue;
        const isWarn = Boolean(panelEl.classList && panelEl.classList.contains('warn'));
        const forceShowWarn = Boolean(opts && opts.forceShowWarn && isWarn);
        if (!forceShowWarn && panelEl.style.display === 'none') continue;

        if (forceShowWarn) {
          panelEl.style.setProperty('display', 'block', 'important');
          panelEl.style.setProperty('opacity', '1', 'important');
          panelEl.style.setProperty('visibility', 'visible', 'important');
        }

        const panelH = panelEl.offsetHeight || 110;
        const panelW = panelEl.offsetWidth || 320;

        const maxTopInIframe = Math.max(12, iframeRect.height - panelH - 12);
        let targetTop;
        if (panelH + 24 <= visH) {
          const idealTop = visTop + (visH - panelH) / 2;
          targetTop = Math.max(visTop + 12, Math.min(visBottom - panelH - 12, idealTop));
        } else {
          targetTop = visTop + 12;
        }
        targetTop = Math.max(12, Math.min(maxTopInIframe, targetTop));

        panelEl.style.setProperty('position', 'fixed', 'important');
        panelEl.style.setProperty('top', Math.round(targetTop) + 'px', 'important');
        panelEl.style.setProperty('bottom', 'auto', 'important');
        panelEl.style.setProperty('z-index', '2147483647', 'important');

        if (iframeRect.width > visW + 4) {
          const maxLeftInIframe = Math.max(12, iframeRect.width - panelW - 12);
          let targetLeft;
          if (panelW + 24 <= visW) {
            const idealLeft = visLeft + (visW - panelW) / 2;
            targetLeft = Math.max(visLeft + 12, Math.min(visRight - panelW - 12, idealLeft));
          } else {
            targetLeft = visLeft + 12;
          }
          targetLeft = Math.max(12, Math.min(maxLeftInIframe, targetLeft));
          panelEl.style.setProperty('left', Math.round(targetLeft) + 'px', 'important');
          panelEl.style.setProperty('right', 'auto', 'important');
          panelEl.style.setProperty('margin-left', '0', 'important');
          panelEl.style.setProperty('margin-right', '0', 'important');
        } else {
          panelEl.style.removeProperty('left');
          panelEl.style.removeProperty('right');
          panelEl.style.removeProperty('margin-left');
          panelEl.style.removeProperty('margin-right');
        }
      }
    } catch (_) { }
  }

  function ensureAx3000sWarnHook(doc) {
    if (!doc) return;
    if (typeof currentDeviceId === 'undefined' || (currentDeviceId !== 'ax3000s' && currentDeviceId !== 'ax3000s_ap')) {
      return;
    }
    try {
      const simWin = doc.defaultView || doc.parentWindow;
      const origWarnShow = simWin && simWin.warninfo_show;
      if (typeof origWarnShow === 'function' && !origWarnShow._ftcWrapped) {
        const wrappedWarnShow = function (msg) {
          doc._ftcIsSaved = false;
          doc._ftc2gSaved = false;
          doc._ftcSaveRejected = true;
          doc._ftcLastValidationError = String(msg || '').trim() || 'Cấu hình không hợp lệ trên thiết bị';
          if (typeof currentLessonId !== 'undefined' && (currentLessonId === 'LAB_AX3000S_02' || currentLessonId === 'LAB_AX3000S_AP_02')) {
            if (typeof window !== 'undefined') window._ftc2gSaved = false;
          }
          try {
            if (typeof doc.querySelectorAll === 'function') {
              const staleWarns = doc.querySelectorAll('.panel.warn');
              for (let i = 0; i < staleWarns.length; i++) {
                const w = staleWarns[i];
                if (w && w.remove) w.remove();
                else if (w && w.parentNode) w.parentNode.removeChild(w);
              }
              if (typeof doc.querySelector !== 'function' || !doc.querySelector('.panel:not(.warn)')) {
                const staleBgs = doc.querySelectorAll('.backimg');
                for (let i = 0; i < staleBgs.length; i++) {
                  const bg = staleBgs[i];
                  if (bg && bg.remove) bg.remove();
                  else if (bg && bg.parentNode) bg.parentNode.removeChild(bg);
                }
              }
            }
          } catch (_) { }
          const res = origWarnShow.apply(simWin, arguments);
          try {
            if (simWin.$) {
              simWin.$('.panel.warn').stop(true, true).show();
            }
          } catch (_) { }
          centerAx3000sPanelsInViewport(doc, { forceShowWarn: true });
          const raf = (typeof requestAnimationFrame === 'function')
            ? requestAnimationFrame
            : (simWin && typeof simWin.requestAnimationFrame === 'function' ? simWin.requestAnimationFrame.bind(simWin) : null);
          if (raf) {
            raf(function () {
              centerAx3000sPanelsInViewport(doc, { forceShowWarn: true });
            });
          }
          setTimeout(function () {
            centerAx3000sPanelsInViewport(doc, { forceShowWarn: true });
          }, 60);
          return res;
        };
        wrappedWarnShow._ftcWrapped = true;
        wrappedWarnShow._ftcOrig = origWarnShow;
        simWin.warninfo_show = wrappedWarnShow;
        if (typeof window !== 'undefined' && window.warninfo_show === origWarnShow) {
          window.warninfo_show = wrappedWarnShow;
        }
      } else if (typeof origWarnShow === 'function' && origWarnShow._ftcWrapped && origWarnShow._ftcOrig &&
                 typeof window !== 'undefined' && window.warninfo_show === origWarnShow._ftcOrig) {
        window.warninfo_show = origWarnShow;
      }
    } catch (_) { }
  }

  function isSaveRequiredDevice(deviceId) {
    if (!deviceId) return false;
    const id = String(deviceId).trim().toLowerCase();
    return id === 'ax3000c' || id === 'ax3000hv2' || id === 'ax3000s' || id === 'ax3000s_ap' ||
           id === 'ax3000gzv3' ||
           id === 'ont_be6500c' || id === 'be6500c' || id === 'be12000' || id === 'ax1800gz' ||
           id === 'vigor2927' || id === 'mikrotik_hexs' || id === 'ac1000cv2';
  }

  const DEVICE_DROPDOWN_GROUPS = [
    { label: 'Wi-Fi 7 (ONT & AP)', ids: ['be12000', 'be15000', 'ont_be6500c', 'be6500c'] },
    { label: 'Wi-Fi 6 (ONT & AP)', ids: ['ax3000gz', 'ax3000gz_v2', 'ax3000gzv3', 'ax3000hv2', 'ax3000s', 'ax3000s_ap', 'ax1800gz', 'ax3000c'] },
    { label: 'Wi-Fi 5 (ONT)', ids: ['ac1000f', 'ac1000hi', 'ac1000z', 'ac1000cv2'] },
    { label: 'Router Doanh nghiệp (SMB)', ids: ['vigor2927', 'mikrotik_hexs'] }
  ];

  const APPLIED_TOPIC_META = {
    mesh: {
      id: 'mesh',
      label: '📶 Cấu hình Mesh Wi-Fi',
      navTitle: 'Cấu hình Mesh Wi-Fi',
      categoryHeading: 'CẤU HÌNH MESH WI-FI',
      badge: 'Mesh'
    },
    dhcp: {
      id: 'dhcp',
      label: '🌐 Cấu hình DHCP (Router nhánh)',
      navTitle: 'Cấu hình DHCP',
      categoryHeading: 'CẤU HÌNH DHCP',
      badge: 'DHCP'
    },
    bridge: {
      id: 'bridge',
      label: '🌉 Cấu hình Bridge (AP)',
      navTitle: 'Cấu hình Bridge',
      categoryHeading: 'CẤU HÌNH BRIDGE',
      badge: 'Bridge'
    },
    static: {
      id: 'static',
      label: '📌 Cấu hình IP Tĩnh (Static)',
      navTitle: 'Cấu hình Static',
      categoryHeading: 'CẤU HÌNH STATIC',
      badge: 'Static'
    },
    applied: {
      id: 'applied',
      label: '⚡ Bài học vận dụng khác',
      navTitle: 'Vận dụng tổng hợp',
      categoryHeading: 'BÀI HỌC VẬN DỤNG',
      badge: 'Lab'
    }
  };

  function isAppliedLesson(lesson) {
    return Boolean(lesson && (lesson.section === 'applied' || lesson.isMeshTopologyLab));
  }

  function getLessonAppliedTopic(lesson) {
    if (!lesson) return 'mesh';
    const raw = String(lesson.appliedTopic || '').trim().toLowerCase();
    if (raw) return raw;
    return lesson.isMeshTopologyLab ? 'mesh' : 'applied';
  }

  function getAppliedTopicMeta(topicId) {
    const key = String(topicId || 'mesh').trim().toLowerCase();
    return APPLIED_TOPIC_META[key] || APPLIED_TOPIC_META.applied;
  }

  function canUserAccessMeshLab(user) {
    if (!user || _guestGuideMode) return false;
    const role = String(user.role || '').toUpperCase();
    return Boolean(
      user.manage_database
      || user.permissions?.manageDatabase
      || role === 'SUPER_ADMIN'
      || role === 'ADMIN'
      || role === 'ADMIN_FTC'
      || role === 'DEV'
    );
  }

  function getAllowedLessonsForDevice(device, sectionFilter = 'all') {
    if (!device || !Array.isArray(device.categories)) return [];
    const seen = new Set();
    const list = [];
    const allowMesh = canUserAccessMeshLab(_currentUser);
    device.categories.forEach(category => {
      (category.lessons || []).forEach(lesson => {
        if (lesson && lesson.isMeshTopologyLab && !allowMesh) return;
        const normLab = normalizeLabId(lesson && lesson.id);
        if (!normLab || !_catalogLabIds.has(normLab) || seen.has(normLab)) return;
        const applied = isAppliedLesson(lesson);
        if (sectionFilter === 'device' && applied) return;
        if (sectionFilter === 'applied' && !applied) return;
        seen.add(normLab);
        list.push(lesson);
      });
    });
    return list.sort((left, right) => (_catalogLabOrder.get(normalizeLabId(left.id)) ?? Number.MAX_SAFE_INTEGER)
      - (_catalogLabOrder.get(normalizeLabId(right.id)) ?? Number.MAX_SAFE_INTEGER));
  }

  function getVisibleAppliedEntries(topicFilter = null) {
    const sourceDevices = (_lastVisibleDevices && _lastVisibleDevices.length > 0) ? _lastVisibleDevices : DEVICES;
    const seenLabs = new Set();
    const entries = [];
    sourceDevices.forEach(device => {
      const appliedLessons = getAllowedLessonsForDevice(device, 'applied');
      appliedLessons.forEach(lesson => {
        const normLab = normalizeLabId(lesson.id);
        if (!normLab || seenLabs.has(normLab)) return;
        const topic = getLessonAppliedTopic(lesson);
        if (topicFilter && topic !== topicFilter) return;
        seenLabs.add(normLab);
        entries.push({ device, lesson, topic });
      });
    });
    return entries;
  }

  function getAppliedNavShortLabel(lesson, device) {
    if (!lesson) return '';
    if (lesson.appliedLabel) return String(lesson.appliedLabel).trim();
    const raw = String(lesson.shortTitle || lesson.displayTitle || lesson.title || lesson.id || '').trim();
    const cleaned = raw
      .replace(/^Bài\s*\d+\s*[-—:]\s*/iu, '')
      .replace(/^Cấu hình\s+Mesh\s+/iu, '')
      .replace(/\s+với\s+/giu, ' ↔ ')
      .trim();
    if (cleaned) return cleaned;
    return device ? `${device.name} — ${lesson.id}` : String(lesson.id || '');
  }

  function getAppliedNavBadge(lesson, topicId) {
    if (lesson && lesson.appliedBadge) return String(lesson.appliedBadge).trim();
    return getAppliedTopicMeta(topicId).badge;
  }

  function syncDeviceSelectPromptState(isNeedsSelection) {
    if (!deviceSelect || !deviceSelect.classList) return;
    deviceSelect.classList.toggle('needs-selection', Boolean(isNeedsSelection));
  }

  function renderSidebarPickDeviceHint() {
    if (!navList) return;
    const hasAppliedEntries = getVisibleAppliedEntries(null).length > 0;
    navList.innerHTML = `
      <div class="sidebar-pick-hint">
        <div class="sidebar-pick-icon" aria-hidden="true">☝️</div>
        <div class="sidebar-pick-title">Chưa chọn thiết bị giả lập</div>
        <div class="sidebar-pick-desc">Bấm nút nổi màu xanh ở trên để chọn đúng model ONT / Router cần cấu hình.</div>
        ${hasAppliedEntries ? '<button type="button" class="sidebar-pick-mesh-btn" id="btn-pick-hint-mesh">🕸️ Hoặc mở Bài học vận dụng</button>' : ''}
      </div>`;
    if (hasAppliedEntries) {
      const meshBtn = typeof navList.querySelector === 'function'
        ? (navList.querySelector('#btn-pick-hint-mesh') || navList.querySelector('.sidebar-pick-mesh-btn'))
        : null;
      if (meshBtn && typeof meshBtn.addEventListener === 'function') {
        meshBtn.addEventListener('click', () => switchMenuSection('applied', 'mesh'));
      }
    }
  }

  function populateDeviceDropdown(devices) {
    if (!deviceSelect) return;
    deviceSelect.replaceChildren();
    if (!Array.isArray(devices) || devices.length === 0) {
      syncDeviceSelectPromptState(false);
      deviceSelect.disabled = true;
      return;
    }

    if (typeof document.createElement === 'function') {
      const promptOpt = document.createElement('option');
      promptOpt.value = '';
      promptOpt.textContent = '👉 HÃY CHỌN THIẾT BỊ GIẢ LẬP:';
      promptOpt.hidden = true;
      deviceSelect.appendChild(promptOpt);
    }

    const groupBucket = new Map();
    DEVICE_DROPDOWN_GROUPS.forEach(group => {
      groupBucket.set(group.label, []);
    });
    const otherBucket = [];
    const deviceGroupMap = new Map();
    DEVICE_DROPDOWN_GROUPS.forEach(group => {
      group.ids.forEach((id, orderIdx) => {
        deviceGroupMap.set(id, { label: group.label, order: orderIdx });
      });
    });

    devices.forEach(device => {
      const normId = normalizeDeviceId(device.id);
      const info = deviceGroupMap.get(normId);
      if (info) {
        groupBucket.get(info.label).push({ device, order: info.order });
      } else {
        otherBucket.push(device);
      }
    });

    if (typeof document.createElement === 'function') {
      let appendedGroups = 0;
      DEVICE_DROPDOWN_GROUPS.forEach(group => {
        const items = groupBucket.get(group.label) || [];
        if (!items.length) return;
        items.sort((a, b) => a.order - b.order);
        const optgroup = document.createElement('optgroup');
        optgroup.label = group.label;
        items.forEach(({ device }) => {
          const opt = document.createElement('option');
          opt.value = device.id;
          opt.textContent = device.name;
          optgroup.appendChild(opt);
        });
        deviceSelect.appendChild(optgroup);
        appendedGroups += 1;
      });
      if (otherBucket.length > 0) {
        if (appendedGroups > 0) {
          const optgroup = document.createElement('optgroup');
          optgroup.label = 'Thiết bị khác';
          otherBucket.forEach(device => {
            const opt = document.createElement('option');
            opt.value = device.id;
            opt.textContent = device.name;
            optgroup.appendChild(opt);
          });
          deviceSelect.appendChild(optgroup);
        } else {
          otherBucket.forEach(device => {
            const opt = document.createElement('option');
            opt.value = device.id;
            opt.textContent = device.name;
            deviceSelect.appendChild(opt);
          });
        }
      }
    } else {
      devices.forEach(device => {
        const opt = document.createElement('option');
        opt.value = device.id;
        opt.textContent = device.name;
        deviceSelect.appendChild(opt);
      });
    }
    deviceSelect.disabled = devices.length === 0;
  }

  function populateAppliedTopicDropdown() {
    if (!appliedTopicSelect) return;
    const allEntries = getVisibleAppliedEntries(null);
    const countsByTopic = new Map();
    allEntries.forEach(entry => {
      countsByTopic.set(entry.topic, (countsByTopic.get(entry.topic) || 0) + 1);
    });

    appliedTopicSelect.replaceChildren();
    const orderedTopics = ['mesh', 'dhcp', 'bridge', 'static', 'applied'];
    const availableTopics = [];
    orderedTopics.forEach(topicId => {
      const count = countsByTopic.get(topicId) || 0;
      if (count <= 0) return;
      availableTopics.push(topicId);
      const meta = getAppliedTopicMeta(topicId);
      const opt = document.createElement('option');
      opt.value = topicId;
      opt.textContent = `${meta.label} (${count})`;
      appliedTopicSelect.appendChild(opt);
    });

    if (availableTopics.length === 0) {
      const emptyOpt = document.createElement('option');
      emptyOpt.value = 'mesh';
      emptyOpt.textContent = 'Chưa có bài học vận dụng';
      appliedTopicSelect.appendChild(emptyOpt);
      appliedTopicSelect.disabled = true;
      if (menuTabApplied) {
        menuTabApplied.hidden = true;
        if (menuTabApplied.style) menuTabApplied.style.display = 'none';
      }
      return;
    }

    if (menuTabApplied) {
      menuTabApplied.hidden = false;
      if (menuTabApplied.style) menuTabApplied.style.display = '';
    }
    if (!availableTopics.includes(currentAppliedTopic)) {
      currentAppliedTopic = availableTopics[0];
    }
    appliedTopicSelect.value = currentAppliedTopic;
    appliedTopicSelect.disabled = false;
  }

  function syncMenuSectionUi(sectionKey, topicKey = null) {
    const hasAppliedEntries = getVisibleAppliedEntries(null).length > 0;
    const resolvedSection = (sectionKey === 'applied' && hasAppliedEntries) ? 'applied' : 'device';
    currentMenuSection = resolvedSection;
    if (topicKey) {
      currentAppliedTopic = String(topicKey).trim().toLowerCase();
    }

    if (menuTabDevice) {
      const active = resolvedSection === 'device';
      menuTabDevice.classList.toggle('active', active);
      menuTabDevice.setAttribute('aria-selected', active ? 'true' : 'false');
    }
    if (menuTabApplied) {
      menuTabApplied.hidden = !hasAppliedEntries;
      if (menuTabApplied.style) menuTabApplied.style.display = hasAppliedEntries ? '' : 'none';
      const active = resolvedSection === 'applied';
      menuTabApplied.classList.toggle('active', active);
      menuTabApplied.setAttribute('aria-selected', active ? 'true' : 'false');
    }
    if (deviceSelectorWrap) {
      deviceSelectorWrap.hidden = resolvedSection !== 'device';
    }
    if (appliedSelectorWrap) {
      appliedSelectorWrap.hidden = resolvedSection !== 'applied';
    }
    if (appliedTopicSelect && currentAppliedTopic) {
      const hasOpt = Array.from(appliedTopicSelect.options || []).some(o => o.value === currentAppliedTopic);
      if (hasOpt) appliedTopicSelect.value = currentAppliedTopic;
    }
  }

  function switchMenuSection(nextSection, nextTopic = null) {
    const resolvedSection = nextSection === 'applied' ? 'applied' : 'device';
    const topicChanged = Boolean(nextTopic && nextTopic !== currentAppliedTopic);
    if (resolvedSection === currentMenuSection && !topicChanged) {
      return;
    }
    if (!confirmLeavePracticeSession()) {
      if (appliedTopicSelect) appliedTopicSelect.value = currentAppliedTopic;
      return;
    }
    if (practiceScreen && practiceScreen.classList.contains('visible')) {
      backToLesson();
    }

    syncMenuSectionUi(resolvedSection, nextTopic);

    if (resolvedSection === 'applied') {
      const entries = getVisibleAppliedEntries(currentAppliedTopic);
      const currentEntry = entries.find(e => normalizeLabId(e.lesson.id) === normalizeLabId(currentLessonId));
      if (currentEntry) {
        renderNavList(currentEntry.device);
        const itemEl = navList ? navList.querySelector(`[data-lesson-id="${currentEntry.lesson.id}"]`) : null;
        if (itemEl) itemEl.classList.add('active');
        return;
      }
      renderAppliedNavList(currentAppliedTopic);
      if (entries.length > 0) {
        const firstEntry = entries[0];
        const firstItem = navList ? navList.querySelector(`[data-lesson-id="${firstEntry.lesson.id}"]`) : null;
        selectLesson(firstEntry.device, firstEntry.lesson, firstItem);
      } else {
        showHero();
        setBreadcrumb(['Bài học vận dụng', getAppliedTopicMeta(currentAppliedTopic).navTitle]);
      }
      return;
    }

    const visiblePool = (_lastVisibleDevices && _lastVisibleDevices.length > 0) ? _lastVisibleDevices : DEVICES;
    let targetDevice = currentDeviceId
      ? visiblePool.find(d => normalizeDeviceId(d.id) === normalizeDeviceId(currentDeviceId))
      : null;
    if (!targetDevice && deviceSelect && deviceSelect.value) {
      targetDevice = visiblePool.find(d => normalizeDeviceId(d.id) === normalizeDeviceId(deviceSelect.value));
    }
    if (targetDevice && getAllowedLessonsForDevice(targetDevice, 'device').length === 0) {
      targetDevice = visiblePool.find(d => getAllowedLessonsForDevice(d, 'device').length > 0) || targetDevice;
    }
    if (targetDevice) {
      selectDevice(targetDevice.id);
    } else if (visiblePool.length > 0) {
      currentDeviceId = null;
      currentLessonId = null;
      if (deviceSelect) deviceSelect.value = '';
      syncDeviceSelectPromptState(true);
      renderSidebarPickDeviceHint();
      showHero();
      setBreadcrumb(['Trang chủ', 'HÃY CHỌN THIẾT BỊ GIẢ LẬP']);
    } else {
      showHero();
      setBreadcrumb(['Chưa có bài luyện tập']);
    }
  }

  function synchronizePortalCatalog(catalogDevices) {
    _catalogLabNames = new Map();
    _catalogLabOrder = new Map();
    catalogDevices.forEach(function (device) {
      (Array.isArray(device.labs) ? device.labs : []).forEach(function (lab, index) {
        const labId = normalizeLabId(lab.lab_id);
        const labName = String(lab.lab_name || '').trim();
        if (labId && labName) _catalogLabNames.set(labId, labName);
        if (labId) _catalogLabOrder.set(labId, index);
      });
    });
    const moduleLabIds = new Set();
    DEVICES.forEach(function (device) {
      (device.categories || []).forEach(function (category) {
        (category.lessons || []).forEach(function (lesson) {
          const lessonId = normalizeLabId(lesson.id);
          moduleLabIds.add(lessonId);
          const catalogName = _catalogLabNames.get(lessonId);
          if (catalogName) lesson.title = catalogName;
        });
      });
    });
    _catalogLabNames.forEach(function (_name, labId) {
      if (!moduleLabIds.has(labId)) {
        console.warn(`[Catalog] Bài lab ${labId} đang hoạt động nhưng chưa có module portal.`);
      }
    });
    return _catalogLabNames;
  }

  function buildVisibleCatalogDevices(catalogDevices) {
    const registry = new Map(DEVICES.map(function (device) {
      return [normalizeDeviceId(device.id), device];
    }));
    const visibleDevices = [];

    catalogDevices.forEach(function (catalogDevice) {
      const catalogId = databaseDeviceToPortalId(catalogDevice);
      const device = registry.get(catalogId);
      if (!device) {
        console.warn(`[Catalog] Thiết bị ${catalogDevice.device_id || catalogId} đang hoạt động nhưng chưa có module portal.`);
        return;
      }
      const catalogName = String(catalogDevice.device_name || '').trim();
      if (catalogName) device.name = catalogName;
      visibleDevices.push(device);
    });
    return visibleDevices;
  }

  function returnToLandingHero() {
    if (!confirmLeavePracticeSession()) return;
    if (practiceScreen && practiceScreen.classList && practiceScreen.classList.contains('visible')) {
      backToLesson();
    }
    currentLessonId = null;
    if (navList && typeof navList.querySelectorAll === 'function') {
      navList.querySelectorAll('.nav-item.active').forEach(el => el.classList.remove('active'));
    }
    showHero();
    setBreadcrumb(['Trang chủ', 'HÃY CHỌN THIẾT BỊ GIẢ LẬP']);
  }

  function buildSidebarEmptyFoxHtml() {
    const gmImg = (typeof document !== 'undefined' && typeof document.querySelector === 'function')
      ? document.querySelector('#gm-fox-mascot img')
      : null;
    const rawSrc = (gmImg && typeof gmImg.getAttribute === 'function' && gmImg.getAttribute('src')) || 'assets/fox-grading-sprite.png';
    const safeSrc = typeof escapeHTML === 'function' ? escapeHTML(rawSrc) : rawSrc;
    return `<div class="empty-fox-sad-wrap" aria-hidden="true"><img class="empty-fox-sad-img" src="${safeSrc}" alt="" decoding="async"></div>`;
  }

  function createSidebarEmptyFoxElement() {
    const gmImg = (typeof document !== 'undefined' && typeof document.querySelector === 'function')
      ? document.querySelector('#gm-fox-mascot img')
      : null;
    const rawSrc = (gmImg && typeof gmImg.getAttribute === 'function' && gmImg.getAttribute('src')) || 'assets/fox-grading-sprite.png';
    const wrap = document.createElement('div');
    wrap.className = 'empty-fox-sad-wrap';
    wrap.setAttribute('aria-hidden', 'true');
    const img = document.createElement('img');
    img.className = 'empty-fox-sad-img';
    img.src = rawSrc;
    img.alt = '';
    wrap.appendChild(img);
    return wrap;
  }
  function selectInitialCatalogDevice(visibleDevices) {

    const urlParams = new URLSearchParams(window.location.search);
    const reqDevice = urlParams.get('device');
    const reqLab = urlParams.get('lab');
    const reqMode = urlParams.get('mode');
    const hasExplicitTarget = Boolean(reqDevice || reqLab);

    let initialDev = null;
    if (reqDevice) {
      const normReq = normalizeDeviceId(reqDevice);
      initialDev = visibleDevices.find(function (device) {
        return normalizeDeviceId(device.id) === normReq;
      });
    }
    if (!initialDev && reqLab) {
      const normReqLab = normalizeLabId(reqLab);
      const ownerMatch = visibleDevices.find(function (device) {
        return (device.categories || []).some(function (cat) {
          return (cat.lessons || []).some(function (les) {
            return normalizeLabId(les.id) === normReqLab;
          });
        });
      });
      if (ownerMatch) initialDev = ownerMatch;
    }
    if (!initialDev && currentDeviceId) {
      const normCurrent = normalizeDeviceId(currentDeviceId);
      initialDev = visibleDevices.find(function (device) {
        return normalizeDeviceId(device.id) === normCurrent;
      });
      if (initialDev && practiceScreen && practiceScreen.classList.contains('visible')) {
        deviceSelect.value = initialDev.id;
        return;
      }
      if (initialDev && lessonScreen && lessonScreen.classList.contains('visible')) {
        selectDevice(initialDev.id, reqLab, reqMode);
        return;
      }
    }
    if (hasExplicitTarget && initialDev) {
      selectDevice(initialDev.id, reqLab, reqMode);
      return;
    }
    if (visibleDevices.length > 0) {
      if (initialDev) {
        currentDeviceId = initialDev.id;
        currentLessonId = null;
        if (deviceSelect) deviceSelect.value = initialDev.id;
        syncDeviceSelectPromptState(false);
        syncMenuSectionUi('device');
        renderNavList(initialDev);
        showHero();
        setBreadcrumb(['Trang chủ', 'HÃY CHỌN THIẾT BỊ GIẢ LẬP']);
        return;
      }
      currentDeviceId = null;
      currentLessonId = null;
      if (deviceSelect) deviceSelect.value = '';
      syncDeviceSelectPromptState(true);
      syncMenuSectionUi('device');
      renderSidebarPickDeviceHint();
      showHero();
      setBreadcrumb(['Trang chủ', 'HÃY CHỌN THIẾT BỊ GIẢ LẬP']);
      return;
    }
    currentDeviceId = null;
    navList.innerHTML = `<div class="empty-state">${buildSidebarEmptyFoxHtml()}<p>Chưa có thiết bị luyện tập đang hoạt động.</p></div>`;
    showHero();
    setBreadcrumb(['Chưa có bài luyện tập']);
  }

  function loadStaticGuestGuideCatalog() {
    _catalogDeviceIds = new Set();
    _catalogLabIds = new Set();
    _catalogLabNames = new Map();
    _catalogLabOrder = new Map();

    DEVICES.forEach(function (device) {
      _catalogDeviceIds.add(normalizeDeviceId(device.id));
      let deviceLabOrder = 0;
      (device.categories || []).forEach(function (category) {
        (category.lessons || []).forEach(function (lesson) {
          if (lesson && lesson.isMeshTopologyLab) return;
          const labId = normalizeLabId(lesson.id);
          if (!labId) return;
          _catalogLabIds.add(labId);
          _catalogLabNames.set(labId, String(lesson.title || lesson.id || ''));
          _catalogLabOrder.set(labId, deviceLabOrder++);
        });
      });
    });

    const visibleDevices = DEVICES.slice();
    _lastVisibleDevices = visibleDevices;
    populateDeviceDropdown(visibleDevices);
    populateAppliedTopicDropdown();
    syncMenuSectionUi('device');
    selectInitialCatalogDevice(visibleDevices);
  }

  function catalogCacheKey() {
    const fingerprint = String((window.CATALOG_FINGERPRINT || '')).trim();
    return /^[a-f0-9]{8,64}$/.test(fingerprint) ? fingerprint : 'no-version';
  }

  let _catalogPrefetchPromise = null;

  function startLearningCatalogPrefetch() {
    if (_catalogPrefetchPromise) return _catalogPrefetchPromise;
    const url = '/api/index.php/learning/catalog?v=' + catalogCacheKey();
    _catalogPrefetchPromise = fetchWithRetry(url, { credentials: 'include' }, 10000, 2, { exponential: true, baseDelayMs: 500, retry500: true })
      .then(function (response) {
        if (!response.ok) {
          const err = new Error('Không thể tải danh sách bài luyện tập.');
          err.status = response.status;
          throw err;
        }
        return response.json();
      })
      .catch(function (err) {
        _catalogPrefetchPromise = null;
        throw err;
      });
    // Prevent unhandled rejection when unauthenticated users redirect to login.
    _catalogPrefetchPromise.catch(function () {});
    return _catalogPrefetchPromise;
  }

  function loadLearningCatalog() {
    const url = '/api/index.php/learning/catalog?v=' + catalogCacheKey();
    const requestPromise = _catalogPrefetchPromise
      ? _catalogPrefetchPromise
      : fetchWithRetry(url, { credentials: 'include' }, 10000, 2, { exponential: true, baseDelayMs: 500, retry500: true })
          .then(function (response) {
            if (!response.ok) {
              const err = new Error('Không thể tải danh sách bài luyện tập.');
              err.status = response.status;
              throw err;
            }
            return response.json();
          });
    _catalogPrefetchPromise = null;
    return requestPromise
      .then(function (data) {
        const catalogDevices = Array.isArray(data.devices) ? data.devices : [];
        _catalogDeviceIds = new Set(catalogDevices.map(databaseDeviceToPortalId));
        _catalogLabIds = new Set(synchronizePortalCatalog(catalogDevices).keys());
        const visibleDevices = buildVisibleCatalogDevices(catalogDevices);
        _lastVisibleDevices = visibleDevices;
        populateDeviceDropdown(visibleDevices);
        populateAppliedTopicDropdown();
        syncMenuSectionUi(currentMenuSection, currentAppliedTopic);
        selectInitialCatalogDevice(visibleDevices);
      });
  }

  // ── Init ─────────────────────────────────────────────────────────
  function init() {
    if (typeof DEVICES === 'undefined' || !Array.isArray(DEVICES) || DEVICES.length === 0) {
      try {
        if (typeof sessionStorage !== 'undefined' && !sessionStorage.getItem('ftc_bundle_recover')) {
          reportPortalClientError('bundle_missing', { reason: 'window.DEVICES missing at init' });
          sessionStorage.setItem('ftc_bundle_recover', '1');
          window.location.replace('/portal.html?_v=' + Date.now());
          return;
        }
      } catch (_) { }
      if (deviceSelect) {
        const errOpt = document.createElement('option');
        errOpt.textContent = 'Lỗi nạp dữ liệu thiết bị';
        deviceSelect.replaceChildren(errOpt);
        deviceSelect.disabled = true;
      }
      if (navList) {
        navList.innerHTML = `<div class="empty-state">${buildSidebarEmptyFoxHtml()}<p>Không tải được dữ liệu thiết bị. Vui lòng bấm F5 để tải lại trang.</p><div class="nav-f5-actions"><button type="button" id="btn-empty-f5-reload" class="nav-f5-reload-btn">🔄 Bấm F5 tải lại trang</button></div></div>`;
        const emptyF5Btn = document.getElementById('btn-empty-f5-reload');
        if (emptyF5Btn) {
          emptyF5Btn.addEventListener('click', () => {
            if (window.location && typeof window.location.reload === 'function') window.location.reload();
          });
        }
      }
      return;
    }
    try {
      if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem('ftc_bundle_recover');
    } catch (_) { }
    try {
      // Leave initial empty-document state before pushing portal history so location.replace inside
      // #device-iframe never mutates earlier Hero/Lesson session history entries in Chromium.
      if (deviceIframe && deviceIframe.contentDocument && typeof deviceIframe.contentDocument.open === 'function') {
        deviceIframe.contentDocument.open();
        deviceIframe.contentDocument.write('');
        deviceIframe.contentDocument.close();
      }
    } catch (_) { }
    syncPortalHistory('hero', 'replace');
    if (!window._ftcClientTelemetryBound && typeof window.addEventListener === 'function') {
      window._ftcClientTelemetryBound = true;
      window.addEventListener('error', function (ev) {
        try {
          const fname = String((ev && ev.filename) || '');
          const msg = String((ev && ev.message) || '');
          if (!msg || fname.indexOf('content.js') !== -1 || fname.indexOf('extension') !== -1 || msg.indexOf('useCache') !== -1) return;
          reportPortalClientError('js_error', { path: fname, reason: msg });
        } catch (_) { }
      });
      window.addEventListener('unhandledrejection', function (ev) {
        try {
          const r = ev && ev.reason;
          const msg = (r && (r.stack || r.message)) ? String(r.stack || r.message) : String(r || '');
          if (!msg || msg.indexOf('useCache') !== -1 || msg.indexOf('content.js') !== -1 || msg.indexOf('extension') !== -1) return;
          reportPortalClientError('unhandled_rejection', { reason: msg });
        } catch (_) { }
      });
    }
    const loadingOption = document.createElement('option');
    loadingOption.textContent = 'Đang tải bài luyện tập...';
    deviceSelect.replaceChildren(loadingOption);
    deviceSelect.disabled = true;
    if (appliedTopicSelect) {
      const appliedLoadOpt = document.createElement('option');
      appliedLoadOpt.textContent = 'Đang tải chuyên đề...';
      appliedTopicSelect.replaceChildren(appliedLoadOpt);
      appliedTopicSelect.disabled = true;
    }

    // Bind events
    if (menuTabDevice) {
      menuTabDevice.addEventListener('click', () => switchMenuSection('device'));
    }
    if (menuTabApplied) {
      menuTabApplied.addEventListener('click', () => switchMenuSection('applied'));
    }
    if (appliedTopicSelect) {
      appliedTopicSelect.addEventListener('change', () => {
        switchMenuSection('applied', appliedTopicSelect.value);
      });
    }
    if (sidebarLogoHome) {
      sidebarLogoHome.addEventListener('click', returnToLandingHero);
      sidebarLogoHome.addEventListener('keydown', ev => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          returnToLandingHero();
        }
      });
    }
    deviceSelect.addEventListener('change', () => {
      if (!deviceSelect.value) return;
      if (!confirmLeavePracticeSession()) {
        deviceSelect.value = currentDeviceId || '';
        syncDeviceSelectPromptState(!currentDeviceId);
        return;
      }
      if (practiceScreen && practiceScreen.classList.contains('visible')) {
        backToLesson();
      }
      syncMenuSectionUi('device');
      selectDevice(deviceSelect.value);
    });
    btnCollapse.addEventListener('click', toggleSidebar);
    setupMobileViewportAndNetworkResilience();

    // Practice screen events
    if (btnBackLesson) {
      btnBackLesson.addEventListener('click', () => {
        if (!confirmLeavePracticeSession()) return;
        backToLesson();
      });
    }
    window.addEventListener('beforeunload', (e) => {
      if (trackingSaveInFlight || (practiceScreen && practiceScreen.classList.contains('visible') &&
          currentMode === 'practice' &&
          _trackingSession && !_trackingSession.finalized)) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
    window.addEventListener('pageshow', () => {
      setTimeout(recoverUnexpectedBlankDeviceIframe, 50);
    });
    if (!window._ftcPortalPopstateBound) {
      window._ftcPortalPopstateBound = true;
      window.addEventListener('popstate', handlePortalPopstate);
    }
    if (btnRetryIframe) {
      btnRetryIframe.addEventListener('click', () => {
        retryCurrentDeviceIframe();
      });
    }
    if (btnDismissIframeLoading) {
      btnDismissIframeLoading.addEventListener('click', () => {
        resetIframeLoadingState();
        if (iframeLoading) iframeLoading.classList.add('hidden');
      });
    }
    const triggerPortalF5Reload = (forceDirect = false) => {
      const stillLoadingIframe = Boolean(iframeLoading && iframeLoading.classList && !iframeLoading.classList.contains('hidden'));
      if (!forceDirect && !stillLoadingIframe && practiceScreen && practiceScreen.classList && practiceScreen.classList.contains('visible')) {
        if (!confirmLeavePracticeSession()) return;
      }
      if (window.location && typeof window.location.reload === 'function') {
        window.location.reload();
      }
    };
    const btnFoxF5Reload = document.getElementById('btn-fox-f5-reload');
    if (btnFoxF5Reload) {
      btnFoxF5Reload.addEventListener('click', () => triggerPortalF5Reload(true));
    }
    const btnOverlayF5Reload = document.getElementById('btn-overlay-f5-reload');
    if (btnOverlayF5Reload) {
      btnOverlayF5Reload.addEventListener('click', () => triggerPortalF5Reload(true));
    }
    const btnSidebarF5Reload = document.getElementById('btn-sidebar-f5-reload');
    if (btnSidebarF5Reload) {
      btnSidebarF5Reload.addEventListener('click', () => triggerPortalF5Reload(false));
    }
    if (btnOpenNewTab) btnOpenNewTab.addEventListener('click', () => {
      if (currentIframeUrl) window.open(currentIframeUrl, '_blank', 'noopener');
    });
    if (btnSubmitLab) btnSubmitLab.addEventListener('click', submitLab);
    initPracticeBubbleEvents();
    const btnGuideErrors = document.getElementById('btn-guide-errors');
    if (btnGuideErrors) {
      btnGuideErrors.addEventListener('click', () => {
        const device = DEVICES.find(d => d.id === currentDeviceId);
        const lesson = getCurrentLesson();
        if (device && lesson) {
          const evalResult = evaluateLesson(device, lesson);

          // Lấy thời gian thực để hiển thị trên bảng báo lỗi
          let elapsed = 0;
          if (typeof _practiceStartTime !== 'undefined' && _practiceStartTime) {
            elapsed = Math.floor((new Date() - _practiceStartTime) / 1000);
          }

          // Show modal but don't record to DB (since it's Guide mode preview)
          showGradingModal(evalResult, device, lesson, currentMode, elapsed);
        }
      });
    }

    // ── Grading Modal Events ──────────────────────────────────────────

    // 1. Click backdrop (viền đen ngoài bảng điểm)
    if (gradingBackdrop) gradingBackdrop.addEventListener('click', () => {
      if (trackingSaveInFlight) return;
      // KHÓA màn hình nếu CHƯA ĐẠT ở chế độ Thực hành (khi đã thực sự nộp bài chính thức)
      if (_lastEvalResult && !_lastEvalResult.passed && currentMode === 'practice') return;

      // Nếu ĐẠT: Đóng và quay về danh sách bài học
      if (_lastEvalResult && _lastEvalResult.passed) {
        hideGradingModal();
        backToLesson();
      } else {
        // Nếu CHƯA ĐẠT hoặc xem lỗi sai: Ẩn bảng để KTV tự sửa lỗi
        hideGradingModal();
      }
    });

    // 2. Nút "Quay lại làm từ đầu" / "Đóng & Sửa lỗi" (Hiển thị khi CHƯA ĐẠT)
    if (btnModalRetry) btnModalRetry.addEventListener('click', () => {
      if (currentMode === 'guide' || !_lastEvalResult) {
        // Chế độ Hướng dẫn hoặc khi xem lỗi sai: Đóng bảng để KTV thao tác tiếp, giữ nguyên giao diện thiết bị
        hideGradingModal();
      } else {
        // Chế độ Thực hành (sau khi nộp bài thất bại): Reset toàn bộ, đuổi ra ngoài danh sách bài học
        hideGradingModal();
        backToLesson();
      }
    });

    // 3. Nút "Hoàn tất & Quay lại" (Hiển thị khi ĐẠT)
    if (btnModalClose) btnModalClose.addEventListener('click', () => {
      hideGradingModal();
      backToLesson();
    });

    // Handle messages from simulator frames
    window.addEventListener('message', function (event) {
      if (event.data && event.data.type === 'REQUEST_GUIDE_POPUPS') {
        if (currentMode === 'guide') {
          applyGuidePopups();
        } else {
          clearGuidePopups();
        }
      }
      // Nhận tín hiệu Save thành công từ simulator AX3000H v2 (qua postMessage cross-origin)
      if (event.data && event.data.type === 'FTC_SAVE_SUCCESS') {
        window._hasClickedSaveInGuide = true;
        if (event.data.data && event.data.data.meshSaved) {
          window._hv2MeshStep1Saved = true;
        }
        if (event.data.isFreshSave !== false && event.data.data && typeof event.data.data === 'object') {
          const d = event.data.data;
          const sp = String(d.savedPage || '');
          if (sp.includes('home_wan') && d.pppoeUser === 'sgfdl-210208-218' && d.pppoePass === 'fpt12345') {
            window._hv2WanStep2Saved = true;
          }
          if (sp.includes('wifi_basic') && d.ssid === 'FPT Telecom' && d.password === 'fpt12345' && (!d.ssid5g || d.ssid5g === 'FPT Telecom') && (!d.password5g || d.password5g === 'fpt12345')) {
            window._ftcWifiStep2Saved = true;
          }
        }
        try {
          if (_currentLesson && _currentLesson.isMeshTopologyLab && !event.data._forwardedFromPortal && deviceIframe && deviceIframe.contentWindow && event.source !== deviceIframe.contentWindow) {
            deviceIframe.contentWindow.postMessage(Object.assign({}, event.data, { _forwardedFromPortal: true }), window.location.origin);
          }
        } catch (_) {}
        if (currentMode === 'guide') {
          setTimeout(applyGuidePopups, 60);
          setTimeout(applyGuidePopups, 220);
          setTimeout(applyGuidePopups, 450);
        }
        // Delay nhỏ để frame đã load xong và đặt document._ftcIsSaved = true trước khi đọc
        setTimeout(function () {
          try {
            const allDocs = getAllAccessibleDocuments(deviceIframe.contentWindow);
            let savedWin = null;
            for (const doc of allDocs) {
              if (doc._ftcIsSaved || (doc.location && doc.location.search && doc.location.search.includes('save_success=1'))) {
                doc._ftcIsSaved = true;
                savedWin = doc.defaultView || doc.parentWindow;
                break;
              }
            }
            // Nếu không tìm thấy frame cụ thể, dùng contentWindow của iframe
            if (!savedWin) savedWin = deviceIframe.contentWindow;
            if (typeof window.onSimulatorSave === 'function') {
              window.onSimulatorSave(savedWin);
            }
          } catch (e) { }
        }, 50);
      }

    });

    // When iframe loads, trigger popups if in guide mode + clear fields
    deviceIframe.addEventListener('load', () => {
      let loadedHref = '';
      try {
        loadedHref = (deviceIframe.contentWindow && deviceIframe.contentWindow.location && deviceIframe.contentWindow.location.href) || '';
      } catch (_) { }
      if (deviceIframe.dataset.loadingPhase === 'blank') {
        return;
      }
      if (loadedHref === 'about:blank') {
        recoverUnexpectedBlankDeviceIframe();
        return;
      }
      if (window._iframeLoadingTimeout) {
        clearTimeout(window._iframeLoadingTimeout);
        window._iframeLoadingTimeout = null;
      }
      resetIframeLoadingState();
      iframeLoading.classList.add('hidden');
      try {
        syncMobilePlatformClasses();
        const loadedDocs = getAllAccessibleDocuments(deviceIframe.contentWindow);
        loadedDocs.forEach(doc => {
          ensureMobileScrollAndTouchSupport(doc);
          ensureAx3000sWarnHook(doc);
        });
      } catch (_) { }
      if (currentMode === 'guide') {
        setTimeout(applyGuidePopups, 100);
        setTimeout(applyGuidePopups, 350);
        setTimeout(applyGuidePopups, 800);
        setTimeout(applyGuidePopups, 1500);
      } else {
        clearGuidePopups();
      }
      // Xóa trắng các field được khai báo trong clearFields của bài học
      setTimeout(clearLessonFields, 300);
      setTimeout(clearLessonFields, 900);

      // Gọi hook phục hồi dữ liệu nếu bài học có định nghĩa
      if (_currentLesson && typeof _currentLesson.onSimLoad === 'function') {
        setTimeout(() => { _currentLesson.onSimLoad(deviceIframe.contentWindow); }, 400);
        setTimeout(() => { _currentLesson.onSimLoad(deviceIframe.contentWindow); }, 1000);
      }

    });

    // ── Hiệu ứng phản hồi thị giác khi bấm Apply / Save (Screen & Button Flash) ──
    function triggerSaveFlashEffect(targetDoc, triggerBtn) {
      const now = Date.now();
      if (window._lastSaveFlashTime && (now - window._lastSaveFlashTime < 500)) return;
      window._lastSaveFlashTime = now;

      try {
        const iframe = (typeof deviceIframe !== 'undefined' && deviceIframe) ? deviceIframe : document.getElementById('device-iframe');
        // 1. Nháy toàn bộ khung thiết bị deviceIframe 1 lần (100% -> 35% -> 100%)
        if (iframe) {
          iframe.style.transition = 'opacity 0.12s ease-in-out';
          iframe.style.opacity = '0.35';
          setTimeout(function () {
            if (iframe) {
              iframe.style.opacity = '1';
              setTimeout(function () {
                if (iframe) iframe.style.transition = '';
              }, 150);
            }
          }, 120);
        }

        // 2. Nháy nội dung bên trong document con nếu có
        if (targetDoc && targetDoc.body && targetDoc.body !== document.body) {
          targetDoc.body.style.transition = 'opacity 0.12s ease-in-out';
          targetDoc.body.style.opacity = '0.35';
          setTimeout(function () {
            if (targetDoc && targetDoc.body) {
              targetDoc.body.style.opacity = '1';
              setTimeout(function () {
                if (targetDoc && targetDoc.body) targetDoc.body.style.transition = '';
              }, 150);
            }
          }, 120);
        }

        // 3. Phản hồi lún nhẹ và bừng sáng trên nút bấm
        if (triggerBtn) {
          triggerBtn.style.transition = 'transform 0.12s ease, filter 0.12s ease, box-shadow 0.12s ease';
          triggerBtn.style.transform = 'scale(0.95)';
          triggerBtn.style.filter = 'brightness(1.25)';
          triggerBtn.style.boxShadow = '0 0 10px rgba(16, 185, 129, 0.6)';
          setTimeout(function () {
            triggerBtn.style.transform = '';
            triggerBtn.style.filter = '';
            triggerBtn.style.boxShadow = '';
            setTimeout(function () {
              triggerBtn.style.transition = '';
            }, 150);
          }, 200);
        }
      } catch (e) { }
    }
    window.triggerSaveFlashEffect = triggerSaveFlashEffect;

    if (!window._ftcAx3000sPanelScrollBound) {
      window._ftcAx3000sPanelScrollBound = true;
      const syncAx3000sPanels = function () {
        if (currentDeviceId !== 'ax3000s' && currentDeviceId !== 'ax3000s_ap') return;
        if (!practiceScreen || !practiceScreen.classList || !practiceScreen.classList.contains('visible')) return;
        if (!deviceIframe || !deviceIframe.contentWindow) return;
        try {
          const allDocs = getAllAccessibleDocuments(deviceIframe.contentWindow);
          allDocs.forEach(doc => {
            if (doc && doc.querySelector && doc.querySelector('.panel')) {
              centerAx3000sPanelsInViewport(doc);
            }
          });
        } catch (_) { }
      };
      const iframeWrapEl = deviceIframe && deviceIframe.closest
        ? deviceIframe.closest('.iframe-wrap')
        : document.querySelector('.iframe-wrap');
      if (iframeWrapEl && typeof iframeWrapEl.addEventListener === 'function') {
        iframeWrapEl.addEventListener('scroll', syncAx3000sPanels, { passive: true });
      }
      if (typeof window.addEventListener === 'function') {
        window.addEventListener('resize', syncAx3000sPanels, { passive: true });
      }
    }

    // Periodic sync interval while practice screen is active
    if (!guideSyncInterval) {
      guideSyncInterval = setInterval(() => {
        if (practiceScreen.classList.contains('visible')) {
          // Ưu tiên 100% CPU cho thao tác chạm kéo thiết bị trên bàn vẽ Mesh (tránh khựng khung hình)
          try {
            if (deviceIframe && deviceIframe.contentWindow && deviceIframe.contentWindow._isMeshTouchDragging) {
              return;
            }
          } catch (_) { }

          // Tránh giật đơ khi KTV đang phóng to màn hình thiết bị trên mobile
          const vv = window.visualViewport;
          const isZoomingMobile = Boolean(vv && typeof vv.scale === 'number' && vv.scale > 1.05 && ('ontouchstart' in window));
          if (isZoomingMobile && window._ftcLastPinchSync && (Date.now() - window._ftcLastPinchSync < 1200)) {
            return;
          }
          if (isZoomingMobile) {
            window._ftcLastPinchSync = Date.now();
          }

          // Xóa trắng trường của bài học cho cả Hướng dẫn và Thực hành khi load trang mới
          clearLessonFields();

          if (currentMode === 'guide') {
            applyGuidePopups();
          }

          // Theo dõi sự kiện click vào nút Save/Apply trong iframe (chạy cho cả Hướng dẫn và Thực hành)
          try {
            const allDocs = getAllAccessibleDocuments(deviceIframe.contentWindow);
            allDocs.forEach(doc => {
              if (!doc._ftcGuideInputLiveSyncBound) {
                doc._ftcGuideInputLiveSyncBound = true;
                const onLiveInputOrChange = function () {
                  if (currentMode === 'guide') {
                    applyGuidePopups();
                  }
                };
                doc.addEventListener('input', onLiveInputOrChange, true);
                doc.addEventListener('change', onLiveInputOrChange, true);

                const docWin = doc.defaultView || doc.parentWindow;
                if (docWin && !docWin._ftcGuideRouteSyncBound) {
                  docWin._ftcGuideRouteSyncBound = true;
                  const onRouteChanged = function () {
                    if (currentMode === 'guide') {
                      setTimeout(applyGuidePopups, 50);
                    }
                  };
                  docWin.addEventListener('hashchange', onRouteChanged);
                  docWin.addEventListener('popstate', onRouteChanged);
                }
              }

              // AX3000GZ V2 / AC1000Z / AX3000S / AX3000GZV3 tải panel/modal động sau khi trang load.
              // Đồng bộ dày ngay sau click để xóa field trong modal và cập nhật tooltip kịp thời.
              const isAx3000gzV2 = currentDeviceId === 'ONT_ax3000gz_v2' || currentDeviceId === 'ax3000gz_v2' ||
                currentDeviceId === 'ac1000z' || currentDeviceId === 'ONT_ac1000z' ||
                currentDeviceId === 'ax3000s' || currentDeviceId === 'ONT_ax3000s';
              const isAx3000gzV3 = currentDeviceId === 'ax3000gzv3';
              if ((isAx3000gzV2 || isAx3000gzV3) && !doc._ftcGuideBurstSyncBound) {
                doc._ftcGuideBurstSyncBound = true;
                doc.addEventListener('click', function () {
                  if (isAx3000gzV3) {
                    setTimeout(clearLessonFields, 20);
                    setTimeout(clearLessonFields, 150);
                  }
                  if (currentMode !== 'guide') return;
                  if (doc._ftcGuideBurstSyncTimer) {
                    clearInterval(doc._ftcGuideBurstSyncTimer);
                  }
                  let refreshCount = 0;
                  setTimeout(applyGuidePopups, 0);
                  doc._ftcGuideBurstSyncTimer = setInterval(function () {
                    if (isAx3000gzV3) clearLessonFields();
                    applyGuidePopups();
                    refreshCount += 1;
                    if (refreshCount >= 25) {
                      clearInterval(doc._ftcGuideBurstSyncTimer);
                      doc._ftcGuideBurstSyncTimer = null;
                    }
                  }, 100);
                }, true);
              }

              // Liên tục Tắt gợi ý mật khẩu/tự động điền (Autocomplete/Saved Info) bằng phương pháp mạnh (readonly hack)
              try {
                const skipAutofillHack = (currentDeviceId === 'ONT_be6500c' || currentDeviceId === 'be6500c' ||
                    currentDeviceId === 'ONT_be12000' || currentDeviceId === 'be12000' ||
                    currentDeviceId === 'ONT_ax1800gz' || currentDeviceId === 'ax1800gz' ||
                    currentDeviceId === 'ONT_be15000' || currentDeviceId === 'be15000' ||
                    currentDeviceId === 'ONT_ax3000gz_v2' || currentDeviceId === 'ax3000gz_v2' ||
                    currentDeviceId === 'ax3000c' || currentDeviceId === 'ONT_ax3000c' || currentDeviceId === 'sim_ax3000c' ||
                    currentDeviceId === 'ac1000z' || currentDeviceId === 'ONT_ac1000z');
                if (!skipAutofillHack) {
                  doc.querySelectorAll('form:not([data-autofill-disabled]), input:not([data-autofill-disabled])').forEach(el => {
                    el.setAttribute('data-autofill-disabled', 'true');
                    if (el.tagName === 'FORM') {
                      el.setAttribute('autocomplete', 'off');
                    } else if (el.tagName === 'INPUT') {
                      el.setAttribute('autocomplete', el.type === 'password' ? 'new-password' : 'off'); // Chuẩn chung & mật khẩu mới
                      el.setAttribute('data-lpignore', 'true'); // Chặn LastPass
                      el.setAttribute('data-form-type', 'other');
                      el.setAttribute('autocapitalize', 'none');
                      el.setAttribute('spellcheck', 'false');

                      // Bỏ qua các ô vốn dĩ đã bị khóa (readonly / disabled) từ mã HTML gốc
                      if (el.hasAttribute('readonly') || el.hasAttribute('disabled')) {
                        return;
                      }

                      // Cài cắm cạm bẫy readonly: Edge/Chrome sẽ không hiện popup Saved Info trên ô readonly.
                      // Khi người dùng thực sự bấm vào hoặc tab vào, ta mới gỡ readonly ra.
                      el.setAttribute('readonly', 'readonly');

                      const removeReadonly = function () {
                        if (el.hasAttribute('readonly')) {
                          el.removeAttribute('readonly');
                        }
                      };

                      el.addEventListener('focus', removeReadonly);
                      el.addEventListener('click', removeReadonly);
                      el.addEventListener('mousedown', removeReadonly);

                      // Khôi phục readonly khi rời chuột/focus để đảm bảo chặn triệt để
                      el.addEventListener('blur', function () {
                        if (el.value === '') {
                          el.setAttribute('readonly', 'readonly');
                        }
                      });
                    }
                  });
                }
              } catch (e) { }

              if (isAx3000gzV2) {
                prepareAx3000gzV2Autofill(doc, isSimulatorLoginDocument(doc));
              }

              // Hỗ trợ cuộn ngang/dọc mượt trên iPhone (iOS) & Android và chống khóa cuộn khi bàn phím ảo bật lên
              ensureMobileScrollAndTouchSupport(doc);
              if (!doc._ftcMobileFocusBound) {
                doc._ftcMobileFocusBound = true;
                doc.addEventListener('focusin', function (e) {
                  try {
                    const el = e && e.target;
                    if (!el || (el.tagName !== 'INPUT' && el.tagName !== 'SELECT' && el.tagName !== 'TEXTAREA')) return;
                    const isTouchMobile = isMobileOrTouch();
                    if (!isTouchMobile) return;
                    setTimeout(function () {
                      try {
                        if (typeof el.scrollIntoView === 'function') {
                          el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
                        }
                      } catch (_) { }
                    }, 180);
                  } catch (_) { }
                }, true);
              }

              if (currentDeviceId === 'ax3000s' || currentDeviceId === 'ax3000s_ap') {
                ensureAx3000sWarnHook(doc);
                try {
                  if (doc.querySelector && doc.querySelector('.panel')) {
                    centerAx3000sPanelsInViewport(doc);
                  }
                } catch (_) { }
              }

              if (!doc._ftcSaveListenerAttached) {

                // Ràng buộc đăng nhập thiết bị bắt buộc nhập admin / admin
                // Lưu ý: Với SPA như AX3000CV2 (Vue Router hash mode), doc không reload khi chuyển từ #/login sang #/home,
                // nên phải kiểm tra trạng thái trang đăng nhập động tại thời điểm sự kiện.
                const isDynamicLoginState = function () {
                  const locNow = (doc.location && doc.location.href) ? doc.location.href.toLowerCase() : '';
                  const hshNow = (doc.location && doc.location.hash) ? doc.location.hash.toLowerCase() : '';
                  const isMainNow = hshNow.includes('#/home') || hshNow.includes('#/network') || hshNow.includes('#/system') || hshNow.includes('#/status') || hshNow.includes('#/device');
                  return !isMainNow && (locNow.includes('login') || hshNow.includes('login') || Boolean(doc.querySelector('.login-fpt, form[action*="login"], form#fLogin, #luci_username, #luci_password, #Frm_Username, #Frm_Password, #login, form#login')));
                };
                const isLogin = isDynamicLoginState();

                if (isLogin) {
                  // Xóa trắng ô đăng nhập một lần khi tải trang đăng nhập (tránh cache trình duyệt và hardcode)
                  if (!doc._ftcLoginInputsCleared) {
                    doc._ftcLoginInputsCleared = true;
                    doc.querySelectorAll('input').forEach(inp => {
                      if ((inp.type === 'text' || inp.type === 'password' || !inp.type) && inp.id !== 'LoginId' && inp.type !== 'submit' && inp.type !== 'button' && inp !== doc.activeElement && !inp._ftcUserModified && !hasCurrentAttemptInteraction(inp)) {
                        inp.value = '';
                        if (inp.defaultValue) inp.defaultValue = '';
                      }
                    });
                  }
                  const checkLoginFields = function (e, triggerEl) {
                    // Cố gắng tìm các ô nhập liệu user/pass trên trang (lấy mọi input không bị ẩn)
                    const inputs = Array.from(doc.querySelectorAll('input')).filter(i => i.type !== 'hidden' && i.style.display !== 'none' && !i.disabled);
                    let isOk = false;

                    let hasAdminPass = false;
                    let hasAdminUser = false;
                    let hasPasswordType = false;

                    inputs.forEach(i => {
                      if (i.type === 'password') {
                        hasPasswordType = true;
                        if (i.value.trim() === 'admin') hasAdminPass = true;
                      } else if (i.tagName === 'INPUT' && (i.type === 'text' || !i.type)) {
                        if (i.value.trim() === 'admin') hasAdminUser = true;
                      }
                    });

                    // Xác định hợp lệ:
                    if (hasPasswordType) {
                      if (inputs.length > 1) {
                        if (hasAdminPass && hasAdminUser) isOk = true;
                      } else {
                        if (hasAdminPass) isOk = true;
                      }
                    } else {
                      if (inputs.length >= 2 && inputs[0].value.trim() === 'admin' && inputs[1].value.trim() === 'admin') {
                        isOk = true;
                      } else if (inputs.length === 1 && inputs[0].value.trim() === 'admin') {
                        isOk = true;
                      }
                    }

                    if (!isOk && inputs.length > 0) {
                      e.preventDefault();
                      e.stopPropagation();
                      e.stopImmediatePropagation();
                      alert("Tên đăng nhập hoặc mật khẩu không chính xác! (Gợi ý: admin / admin)");
                      return false;
                    }
                    return true;
                  };

                  doc.addEventListener('click', function (e) {
                    if (!isDynamicLoginState()) return;
                    let el = e.target;
                    // Bỏ qua nếu click vào các ô nhập liệu văn bản/mật khẩu
                    if (el && el.tagName === 'INPUT' && el.type !== 'submit' && el.type !== 'button') {
                      return;
                    }

                    while (el && el !== doc && el !== doc.body) {
                      // Dừng nếu duyệt lên tới form/table/container lớn
                      if (el.tagName === 'FORM' || el.tagName === 'TABLE' || el.tagName === 'BODY' || el.tagName === 'HTML') {
                        break;
                      }

                      const txt = (el.value || el.textContent || el.innerText || '').toLowerCase().trim();
                      const cls = (el.className && typeof el.className === 'string') ? el.className.toLowerCase() : '';
                      const id = (el.id || '').toLowerCase();
                      const isSubmitInput = el.tagName === 'INPUT' && (el.type === 'submit' || el.type === 'button') &&
                        (txt.includes('login') || txt.includes('log in') || txt.includes('đăng nhập') || id.includes('login') || cls.includes('login') || cls.includes('submit'));
                      const isButton = (el.tagName === 'BUTTON' || el.tagName === 'A' || el.tagName === 'SPAN') &&
                        (txt.includes('login') || txt.includes('log in') || txt.includes('đăng nhập') || id.includes('login') || cls.includes('login') || cls.includes('btn-primary') || cls.includes('submit'));

                      if (isSubmitInput || isButton) {
                        if (!checkLoginFields(e, el)) return false;
                        break;
                      }
                      el = el.parentNode;
                    }
                  }, true);

                  doc.addEventListener('keydown', function (e) {
                    if (!isDynamicLoginState()) return;
                    if (e.key === 'Enter' || e.keyCode === 13) {
                      if (!checkLoginFields(e, e.target)) return false;
                    }
                  }, true);
                }

                // Bắt trước thao tác bấm nút Save/Apply ngay từ pointerdown/mousedown để tránh blur/change của input xóa cờ
                const markSaveInteraction = function (e) {
                  // Trang đăng nhập không có thao tác lưu cấu hình: không coi nút
                  // Login (input type=submit) là Save/Apply.
                  if (isDynamicLoginState()) return;
                  let el = e.target;
                  if (el && (el.id === 'LoginId' || (el.value || '').trim().toLowerCase() === 'login')) return;
                  while (el && el !== doc) {
                    const laNutLuuMikrotik = (currentDeviceId === 'mikrotik_hexs') && (function () {
                      try {
                        const anchor = (el.tagName === 'A') ? el : (el.closest ? el.closest('a') : null);
                        if (!anchor) return false;
                        const text = (anchor.textContent || '').trim().toLowerCase();
                        return text === 'ok' || text === 'apply';
                      } catch (error) { return false; }
                    })();
                    const laNutLuuAc1000cv2 = (currentDeviceId === 'ac1000cv2' || currentDeviceId === 'sim_ac1000cv2') && (function () {
                      try {
                        const anchor = (el.tagName === 'A') ? el : (el.closest ? el.closest('a') : null);
                        if (!anchor) return false;
                        if (anchor.id && (anchor.id === 'btn_apply' || anchor.id.startsWith('btn_apply'))) return true;
                        const text = (anchor.textContent || '').trim().toLowerCase();
                        return text === 'apply' || text === 'save' || text === 'add';
                      } catch (error) { return false; }
                    })();
                    if (el.tagName === 'INPUT' || el.tagName === 'BUTTON' ||
                        (el.getAttribute && el.getAttribute('role') === 'button') || laNutLuuMikrotik || laNutLuuAc1000cv2) {
                      const btnVal = (el.value || el.textContent || '').trim().toLowerCase();
                      const isSaveOrApply = laNutLuuMikrotik ||
                        laNutLuuAc1000cv2 ||
                        (el.id && el.id.toLowerCase().includes('btn_apply')) ||
                        btnVal.includes('save') ||
                        btnVal.includes('apply') || 
                        btnVal.includes('submit') || 
                        btnVal.includes('lưu') || 
                        ((currentDeviceId === 'vigor2927') && (btnVal === 'ok' || el.name === 'submit')) ||
                        ((currentLessonId === 'ONT_be6500c-bai6' || currentLessonId === 'be6500c-bai6' || currentLessonId === 'be6500c-bai5' || currentLessonId === 'LAB_AC1000F_06' || currentLessonId === 'LAB_AC1000HI_06' || currentLessonId === 'ac1000cv2-bai6' || currentLessonId === 'LAB_AC1000CV2_06') && (btnVal === 'add' || el.name === 'AddBtn' || el.name === 'Add1')) ||
                        (el.type === 'submit' && el.tagName === 'INPUT');
                      if (isSaveOrApply) {
                        doc._ftcLastSaveInteraction = Date.now();
                        if (laNutLuuMikrotik) {
                          const anchor = (el.tagName === 'A') ? el : (el.closest ? el.closest('a') : null);
                          const text = (anchor ? anchor.textContent : (el.value || el.textContent || '')).trim().toLowerCase();
                          const isApplyOnly = (text === 'apply');
                          if (isApplyOnly) {
                            window._ftcMkApplyOnly = true;
                            doc._ftcIsSaved = false;
                          } else {
                            window._ftcMkApplyOnly = false;
                            doc._ftcIsSaved = true;
                            window._hasClickedSaveInGuide = true;
                          }
                          try {
                            if (typeof window.onSimulatorSave === 'function') {
                              window.onSimulatorSave(doc.defaultView || doc.parentWindow);
                            }
                          } catch (ex) { }
                        }
                        // Lưu giữ giá trị password thực tế trước khi router (như ZTE BE12000) mask thành tabs
                        try {
                          doc.querySelectorAll('input[type="password"], .SpecialPassword, #Password, input[id*="Password"], input[id*="Passwd"]').forEach(function (inp) {
                            const v = inp.value;
                            if (typeof v === 'string' && v.replace(/[\t\s]/g, '') !== '') {
                              inp._ftcRealValue = v;
                              inp.dataset.ftcRealValue = v;
                            }
                          });
                        } catch (err) { }
                        break;
                      }
                    }
                    el = el.parentNode;
                  }
                };
                doc.addEventListener('pointerdown', markSaveInteraction, true);
                doc.addEventListener('mousedown', markSaveInteraction, true);

                // Sự kiện click nút Save/Apply
                doc.addEventListener('click', function (e) {
                  // Trang đăng nhập không có thao tác lưu cấu hình: nếu không bỏ qua,
                  // nút Login (input type=submit) sẽ đặt cờ _hasClickedSaveInGuide
                  // và ở chế độ Hướng dẫn sẽ hiện "Xem lỗi sai" khi chưa cấu hình gì.
                  if (isDynamicLoginState()) return;
                  let el = e.target;
                  if (el && (el.id === 'LoginId' || (el.value || '').trim().toLowerCase() === 'login')) return;
                  while (el && el !== doc) {
                    const laNutLuuMikrotik = (currentDeviceId === 'mikrotik_hexs') && (function () {
                      try {
                        const anchor = (el.tagName === 'A') ? el : (el.closest ? el.closest('a') : null);
                        if (!anchor) return false;
                        const text = (anchor.textContent || '').trim().toLowerCase();
                        return text === 'ok' || text === 'apply';
                      } catch (error) { return false; }
                    })();
                    const laNutLuuAc1000cv2 = (currentDeviceId === 'ac1000cv2' || currentDeviceId === 'sim_ac1000cv2') && (function () {
                      try {
                        const anchor = (el.tagName === 'A') ? el : (el.closest ? el.closest('a') : null);
                        if (!anchor) return false;
                        if (anchor.id && (anchor.id === 'btn_apply' || anchor.id.startsWith('btn_apply'))) return true;
                        const text = (anchor.textContent || '').trim().toLowerCase();
                        return text === 'apply' || text === 'save' || text === 'add';
                      } catch (error) { return false; }
                    })();
                    if (el.tagName === 'INPUT' || el.tagName === 'BUTTON' || laNutLuuMikrotik || laNutLuuAc1000cv2) {
                      const btnVal = (el.value || el.textContent || '').trim().toLowerCase();
                      const isOntBai6 = (currentLessonId === 'ONT_be6500c-bai6' || currentLessonId === 'be6500c-bai6' || currentLessonId === 'be6500c-bai5');
                      const isPortFwdAdd = (currentLessonId === 'LAB_AC1000F_06' || currentLessonId === 'LAB_AC1000HI_06' || currentLessonId === 'ac1000cv2-bai6' || currentLessonId === 'LAB_AC1000CV2_06');

                      // Nút "Add New" trên thanh công cụ dùng để mở modal thêm mới, KHÔNG phải nút lưu cấu hình
                      const isAddNewBtn = btnVal === 'add new' || el.classList.contains('sim-them') || (isOntBai6 && btnVal === 'add' && !el.closest('.MuiDialog-root, .MuiPaper-root') && !el.classList.contains('dlg-luu'));

                      const isExcludedAction = isAddNewBtn ||
                        (btnVal === 'add' && !isOntBai6 && !isPortFwdAdd) ||
                        btnVal === 'delete' || btnVal === 'undo' || btnVal === 'cancel' || btnVal === 'reset';

                      if (currentDeviceId === 'vigor2927') {
                        const href = (el.getAttribute && el.getAttribute('href') || '').toLowerCase();
                        const onclick = (el.getAttribute && el.getAttribute('onclick') || '').toLowerCase();
                        if (btnVal.includes('details page') || (el.name && el.name.toLowerCase().startsWith('btndtpage')) ||
                            href.includes('gotodetailset') || onclick.includes('gotodetailset') ||
                            href.includes('fid=2117') || onclick.includes('fid=2117') ||
                            href.includes('fid=4041') || onclick.includes('fid=4041')) {
                          doc._ftcIsClickingDetailsPage = true;
                          doc._ftcIsSaved = false;
                          window._hasClickedSaveInGuide = false;
                          return;
                        }
                      }

                      if (!isExcludedAction) {
                        const isVigorOk = (currentDeviceId === 'vigor2927') &&
                          (btnVal === 'ok' || el.id === 'btn-pppoe-ok' || el.id === 'btn-ipbmac-ok' ||
                           (el.name && el.name.toLowerCase() === 'btnok') || el.name === 'submit');
                        const isAx3000sApply = (el.id === 'button_apply') ||
                          (el.name && el.name.toLowerCase() === 'button_apply') ||
                          (el.classList && el.classList.contains('btn-apply'));
                        const isSaveOrApply = laNutLuuMikrotik ||
                          laNutLuuAc1000cv2 ||
                          isAx3000sApply ||
                          (el.id && el.id.toLowerCase().includes('btn_apply')) ||
                          btnVal.includes('save') ||
                          btnVal.includes('apply') || 
                          btnVal.includes('submit') || 
                          btnVal.includes('lưu') || 
                          btnVal.includes('áp dụng') ||
                          isVigorOk ||
                          (isOntBai6 && (el.classList.contains('dlg-luu') || el.closest('.MuiDialogActions-root') || btnVal === 'add')) ||
                          (isPortFwdAdd && (btnVal === 'add' || el.name === 'AddBtn' || el.name === 'Add1')) ||
                          (el.type === 'submit' && el.tagName === 'INPUT');

                        if (isSaveOrApply) {
                          const isAx3000sFamily = (currentDeviceId === 'ax3000s' || currentDeviceId === 'ax3000s_ap');
                          const isAx3000sBai2_2g = (currentLessonId === 'LAB_AX3000S_02' || currentLessonId === 'LAB_AX3000S_AP_02') && 
                            (
                              Boolean(doc.querySelector && (doc.querySelector('[id="11n_BandWidth"]') || doc.getElementById('11n_BandWidth') || (function(){ try { return doc.querySelector('#11n_BandWidth'); } catch(e){ return null; } })())) ||
                              (doc.location && ((doc.location.href && doc.location.href.toLowerCase().includes('wlanbasicsetting2g')) || (doc.location.hash && doc.location.hash.toLowerCase().includes('wlanbasicsetting2g')))) ||
                              (doc.defaultView && doc.defaultView.location && doc.defaultView.location.hash && doc.defaultView.location.hash.toLowerCase().includes('wlanbasicsetting2g')) ||
                              Boolean(doc.querySelector && doc.querySelector('.skpage-title') && doc.querySelector('.skpage-title').textContent.includes('2.4G'))
                            );

                          doc._ftcLastSaveInteraction = Date.now();
                          const mkAnchor = (el.tagName === 'A') ? el : (el.closest ? el.closest('a') : null);
                          const mkText = (mkAnchor ? mkAnchor.textContent : (el.value || el.textContent || '')).trim().toLowerCase();
                          const isMkApplyOnly = (currentDeviceId === 'mikrotik_hexs') && (mkText === 'apply');

                          if (isAx3000sFamily) {
                            doc._ftcSaveRejected = false;
                            doc._ftcLastValidationError = '';
                          } else if (isAx3000gzV3) {
                            const modalScope = (el.closest && el.closest('.cbi-modal')) || doc.querySelector('#view') || doc;
                            const invalidEl = modalScope && modalScope.querySelector ? modalScope.querySelector('input.cbi-input-invalid, select.cbi-input-invalid') : null;
                            if (invalidEl) {
                              doc._ftcSaveRejected = true;
                              doc._ftcLastValidationError = 'Thông số nhập không hợp lệ theo kiểm tra của thiết bị.';
                              doc._ftcIsSaved = false;
                            } else {
                              doc._ftcSaveRejected = false;
                              doc._ftcLastValidationError = '';
                              doc._ftcIsSaved = true;
                              window._hasClickedSaveInGuide = true;
                            }
                          } else if (isMkApplyOnly) {
                            const isGuideApplyOnly = (currentMode === 'guide');
                            window._ftcMkApplyOnly = isGuideApplyOnly;
                            doc._ftcIsSaved = !isGuideApplyOnly;
                          } else {
                            if (currentDeviceId === 'mikrotik_hexs') {
                              window._ftcMkApplyOnly = false;
                            }
                            doc._ftcIsSaved = true;
                            window._hasClickedSaveInGuide = true;
                          }

                          if (isAx3000gzV2 && e.isTrusted && _trackingSession && _trackingSession.attemptId) {
                            _trackingSession.lastSavedAt = Date.now();
                            _trackingSession.savedAttemptId = _trackingSession.attemptId;
                            doc._ftcSavedAttemptId = _trackingSession.attemptId;
                          }
                          if (isAx3000gzV2 || isAx3000gzV3) {
                            try {
                              if (typeof window.onSimulatorSave === 'function') {
                                window.onSimulatorSave(doc.defaultView || doc.parentWindow);
                              }
                            } catch (ex) { console.warn('[FTC] onSimulatorSave sync error:', ex); }
                          }
                          if (currentDeviceId === 'mikrotik_hexs') {
                            window._ftcMkChanTooltip = true;
                            setTimeout(function () { window._ftcMkChanTooltip = false; }, 200);
                            try {
                              if (typeof window.onSimulatorSave === 'function') {
                                window.onSimulatorSave(doc.defaultView || doc.parentWindow);
                              }
                            } catch (ex) { console.warn('[FTC] mikrotik onSimulatorSave sync error:', ex); }
                          }
                          if (isAx3000sBai2_2g && !isAx3000sFamily) {
                            doc._ftc2gSaved = true;
                            window._ftc2gSaved = true;
                            // Snapshot các giá trị 2.4G vào session cache ngay thời điểm click Save
                            try {
                              const ssidEl = doc.querySelector('#Txt_SSID, input[name="Txt_SSID"]');
                              const keyEl = doc.querySelector('#Pwd_WpaPsk, input[name="Pwd_WpaPsk"]');
                              const bwEl = doc.querySelector('#Sel_BandWidth, select[name="Sel_BandWidth"]');
                              if (!window._sessionRuleCache) window._sessionRuleCache = {};
                              if (currentLessonId === 'LAB_AX3000S_AP_02') {
                                window._sessionRuleCacheScope = 'ax3000s_ap:LAB_AX3000S_AP_02';
                              } else {
                                window._sessionRuleCacheScope = 'ax3000s:LAB_AX3000S_02';
                              }
                              if (ssidEl) {
                                const sVal = (ssidEl.value || '').trim();
                                window._sessionRuleCache['wifi_ssid'] = { actualValue: sVal, isSaved: true, isMatch: (sVal === 'FPT Telecom') };
                              }
                              if (keyEl) {
                                const kVal = (keyEl.value || '').trim();
                                window._sessionRuleCache['wifi_key'] = { actualValue: kVal, isSaved: true, isMatch: (kVal === '19006600') };
                              }
                              if (bwEl) {
                                const bVal = (bwEl.value || '').trim();
                                window._sessionRuleCache['wifi_bw'] = { actualValue: bVal, isSaved: true, isMatch: (bVal === '20Mhz') };
                              }
                            } catch (e) { }

                            let statusMsg = doc.getElementById('ftc-ax3000s-save-status');
                            if (!statusMsg) {
                              statusMsg = doc.createElement('span');
                              statusMsg.id = 'ftc-ax3000s-save-status';
                              statusMsg.style.cssText = 'color:#15803d;font-weight:bold;font-size:13px;margin-left:12px;vertical-align:middle;';
                              if (el.parentNode) el.parentNode.insertBefore(statusMsg, el.nextSibling);
                            }
                            statusMsg.textContent = ' Đã lưu cấu hình Wi-Fi 2.4G thành công!';
                            setTimeout(function () { if (statusMsg) statusMsg.textContent = ''; }, 3500);
                          }
                          // Lưu giữ giá trị password thực tế trước khi router (như ZTE BE12000) mask thành tabs
                          try {
                            doc.querySelectorAll('input[type="password"], .SpecialPassword, #Password, input[id*="Password"], input[id*="Passwd"]').forEach(function (inp) {
                              const v = inp.value;
                              if (typeof v === 'string' && v.replace(/[\t\s]/g, '') !== '') {
                                inp._ftcRealValue = v;
                                inp.dataset.ftcRealValue = v;
                              }
                            });
                          } catch (err) { }
                          if (!isAx3000sFamily) {
                            triggerSaveFlashEffect(doc, el);
                          }

                          if (currentDeviceId === 'ac1000cv2' || currentDeviceId === 'sim_ac1000cv2') {
                            try {
                              const anchor = (el.tagName === 'A') ? el : (el.closest ? el.closest('a') : null);
                              if (anchor && e && e.preventDefault) e.preventDefault();
                              if (!window._sessionRuleCache) window._sessionRuleCache = {};
                              const cacheKey = `ac1000cv2:${currentLessonId || 'ac1000cv2-bai1'}`;
                              window._sessionRuleCacheScope = cacheKey;
                              if (_trackingSession && !_trackingSession.ruleCache) _trackingSession.ruleCache = {};

                              const pPath = (doc.location && doc.location.pathname) ? doc.location.pathname.toLowerCase() : '';

                              // Bài 1: WAN PPPoE
                              const userEl = doc.querySelector('#ppp_user, input[name="ppp_user"]');
                              const passEl = doc.querySelector('#ppp_pass, input[name="ppp_pass"]');
                              if (userEl) {
                                const uVal = (userEl.value || '').trim();
                                window._sessionRuleCache['ppp_user'] = {
                                  actualValue: uVal,
                                  isSaved: true,
                                  isMatch: (uVal === 'sgfdl-210208-218')
                                };
                                if (_trackingSession) _trackingSession.ruleCache['ppp_user'] = window._sessionRuleCache['ppp_user'];
                              }
                              if (passEl) {
                                const pVal = (passEl.value || '').trim();
                                window._sessionRuleCache['ppp_pass'] = {
                                  actualValue: pVal,
                                  isSaved: true,
                                  isMatch: (pVal === 'fpt12345')
                                };
                                if (_trackingSession) _trackingSession.ruleCache['ppp_pass'] = window._sessionRuleCache['ppp_pass'];
                              }

                              // Bài 2: Wi-Fi 2.4G & 5G
                              const ssidEl = doc.querySelector('#ssid_network_name, input[name="ssid_network_name"]');
                              const keyEl = doc.querySelector('#security_wpa_key, input[name="security_wpa_key"]');
                              const sListEl = doc.querySelector('#ssid_list, select[name="ssid_list"]');
                              const modeEl = doc.querySelector('#select_security_mode, select[name="select_security_mode"], #security_mode, select[name="security_mode"]');

                              if (pPath.includes('wifi5ssid') && ssidEl) {
                                const sVal = (ssidEl.value || '').trim();
                                window._sessionRuleCache['wifi5_ssid'] = {
                                  actualValue: sVal,
                                  isSaved: true,
                                  isMatch: (sVal === 'FPT Telecom')
                                };
                                if (_trackingSession) _trackingSession.ruleCache['wifi5_ssid'] = window._sessionRuleCache['wifi5_ssid'];

                                const oos5 = {
                                  ssid_idx: (sListEl && sListEl.value && sListEl.value !== '0' && sListEl.value !== 'SSID 1') ? String(sListEl.value).trim() : null,
                                  isSaved: true
                                };
                                window._sessionRuleCache['wifi5_out_of_scope'] = oos5;
                                if (_trackingSession) _trackingSession.ruleCache['wifi5_out_of_scope'] = oos5;
                              } else if (pPath.includes('wifissid') && ssidEl) {
                                const sVal = (ssidEl.value || '').trim();
                                window._sessionRuleCache['wifi24_ssid'] = {
                                  actualValue: sVal,
                                  isSaved: true,
                                  isMatch: (sVal === 'FPT Telecom')
                                };
                                if (_trackingSession) _trackingSession.ruleCache['wifi24_ssid'] = window._sessionRuleCache['wifi24_ssid'];

                                const oos24 = {
                                  ssid_idx: (sListEl && sListEl.value && sListEl.value !== '0' && sListEl.value !== 'SSID 1') ? String(sListEl.value).trim() : null,
                                  isSaved: true
                                };
                                window._sessionRuleCache['wifi24_out_of_scope'] = oos24;
                                if (_trackingSession) _trackingSession.ruleCache['wifi24_out_of_scope'] = oos24;
                              }

                              if (pPath.includes('wifi5secu')) {
                                const modeVal = modeEl ? (modeEl.value || '').trim() : '';
                                const modeText = modeEl && modeEl.options && modeEl.selectedIndex >= 0 ? modeEl.options[modeEl.selectedIndex].text : modeVal;
                                const isUnsafe = (modeVal === '4' || modeVal === '5' || /open|wep/i.test(modeText));
                                const sec5 = {
                                  modeVal: modeVal,
                                  modeText: modeText,
                                  isUnsafe: isUnsafe,
                                  isSaved: true
                                };
                                window._sessionRuleCache['wifi5_sec_mode'] = sec5;
                                if (_trackingSession) _trackingSession.ruleCache['wifi5_sec_mode'] = sec5;

                                const kVal = keyEl ? (keyEl.value || '').trim() : '';
                                const finalKeyVal = isUnsafe ? '' : kVal;
                                window._sessionRuleCache['wifi5_key'] = {
                                  actualValue: finalKeyVal,
                                  isSaved: true,
                                  isMatch: (!isUnsafe && finalKeyVal === '19006600')
                                };
                                if (_trackingSession) _trackingSession.ruleCache['wifi5_key'] = window._sessionRuleCache['wifi5_key'];
                                window._ftcAc1000cv2FinalApplyClicked = true;
                              } else if (pPath.includes('wifisecu')) {
                                const modeVal = modeEl ? (modeEl.value || '').trim() : '';
                                const modeText = modeEl && modeEl.options && modeEl.selectedIndex >= 0 ? modeEl.options[modeEl.selectedIndex].text : modeVal;
                                const isUnsafe = (modeVal === '4' || modeVal === '5' || /open|wep/i.test(modeText));
                                const sec24 = {
                                  modeVal: modeVal,
                                  modeText: modeText,
                                  isUnsafe: isUnsafe,
                                  isSaved: true
                                };
                                window._sessionRuleCache['wifi24_sec_mode'] = sec24;
                                if (_trackingSession) _trackingSession.ruleCache['wifi24_sec_mode'] = sec24;

                                const kVal = keyEl ? (keyEl.value || '').trim() : '';
                                const finalKeyVal = isUnsafe ? '' : kVal;
                                window._sessionRuleCache['wifi24_key'] = {
                                  actualValue: finalKeyVal,
                                  isSaved: true,
                                  isMatch: (!isUnsafe && finalKeyVal === '19006600')
                                };
                                if (_trackingSession) _trackingSession.ruleCache['wifi24_key'] = window._sessionRuleCache['wifi24_key'];
                              }

                              // Bài 3: Wi-Fi phụ (IoT / Khách)
                              const isBai3 = (currentLessonId === 'ac1000cv2-bai3' || currentLessonId === 'LAB_AC1000CV2_03');
                              if (isBai3) {
                                const sListEl = doc.querySelector('#ssid_list, select[name="ssid_list"]');
                                const sListVal = sListEl ? String(sListEl.value).trim() : '';
                                if (pPath.includes('wifissid')) {
                                  if (sListEl) {
                                    window._sessionRuleCache['wifi_iot_index'] = {
                                      actualValue: sListVal,
                                      isSaved: true,
                                      isMatch: (sListVal === '1' || sListVal === 'SSID 2')
                                    };
                                    if (_trackingSession) _trackingSession.ruleCache['wifi_iot_index'] = window._sessionRuleCache['wifi_iot_index'];
                                  }
                                  const enEl = doc.querySelector('#ssid_enable, input[name="ssid_state"][value="1"]');
                                  const isEn = Boolean(enEl && enEl.checked);
                                  window._sessionRuleCache['wifi_iot_enable'] = {
                                    actualValue: isEn ? '1' : '0',
                                    isSaved: true,
                                    isMatch: isEn
                                  };
                                  if (_trackingSession) _trackingSession.ruleCache['wifi_iot_enable'] = window._sessionRuleCache['wifi_iot_enable'];

                                  if (ssidEl) {
                                    const sVal = (ssidEl.value || '').trim();
                                    window._sessionRuleCache['wifi_iot_ssid'] = {
                                      actualValue: sVal,
                                      isSaved: true,
                                      isMatch: (sVal === 'FPT Telecom-IoT')
                                    };
                                    if (_trackingSession) _trackingSession.ruleCache['wifi_iot_ssid'] = window._sessionRuleCache['wifi_iot_ssid'];
                                  }
                                } else if (pPath.includes('wifisecu')) {
                                  if (sListEl && sListVal === '1') {
                                    window._sessionRuleCache['wifi_iot_index'] = {
                                      actualValue: sListVal,
                                      isSaved: true,
                                      isMatch: true
                                    };
                                    if (_trackingSession) _trackingSession.ruleCache['wifi_iot_index'] = window._sessionRuleCache['wifi_iot_index'];
                                  }
                                  if (keyEl) {
                                    const kVal = (keyEl.value || '').trim();
                                    window._sessionRuleCache['wifi_iot_key'] = {
                                      actualValue: kVal,
                                      isSaved: true,
                                      isMatch: (kVal === 'fpt12345' || kVal === '19006600')
                                    };
                                    if (_trackingSession) _trackingSession.ruleCache['wifi_iot_key'] = window._sessionRuleCache['wifi_iot_key'];
                                    window._ftcAc1000cv2FinalApplyClicked = true;
                                  }
                                }
                              }

                              // Bài 4: Cấu hình DNS thủ công (LAN)
                              const isBai4 = (currentLessonId === 'ac1000cv2-bai4' || currentLessonId === 'LAB_AC1000CV2_04') || pPath.includes('lan');
                              if (isBai4 && pPath.includes('lan')) {
                                const ovwrt0 = doc.querySelector('#dns_ovwrt0, input[name="dns_overwrite"][value="1"]');
                                const isOvwrt = Boolean(ovwrt0 && ovwrt0.checked);
                                window._sessionRuleCache['dns_overwrite'] = {
                                  actualValue: isOvwrt ? '1' : '0',
                                  isSaved: true,
                                  isMatch: isOvwrt
                                };
                                if (_trackingSession) _trackingSession.ruleCache['dns_overwrite'] = window._sessionRuleCache['dns_overwrite'];

                                const p1El = doc.querySelector('#dns_primary, input[name="dns_primary"]');
                                if (p1El) {
                                  const p1Val = (p1El.value || '').trim();
                                  window._sessionRuleCache['dns_primary'] = {
                                    actualValue: p1Val,
                                    isSaved: true,
                                    isMatch: (p1Val === '8.8.8.8')
                                  };
                                  if (_trackingSession) _trackingSession.ruleCache['dns_primary'] = window._sessionRuleCache['dns_primary'];
                                }

                                const p2El = doc.querySelector('#dns_secondary, input[name="dns_secondary"]');
                                if (p2El) {
                                  const p2Val = (p2El.value || '').trim();
                                  window._sessionRuleCache['dns_secondary'] = {
                                    actualValue: p2Val,
                                    isSaved: true,
                                    isMatch: (p2Val === '8.8.4.4')
                                  };
                                  if (_trackingSession) _trackingSession.ruleCache['dns_secondary'] = window._sessionRuleCache['dns_secondary'];
                                }
                              }

                              // Bài 5: Cấu hình địa chỉ mạng LAN & DHCP
                              const isBai5 = (currentLessonId === 'ac1000cv2-bai5' || currentLessonId === 'LAB_AC1000CV2_05');
                              if (isBai5 && pPath.includes('lan')) {
                                const lanIpEl = doc.querySelector('#lan_ip, input[name="lan_ip"]');
                                if (lanIpEl) {
                                  const lanIpVal = (lanIpEl.value || '').trim();
                                  window._sessionRuleCache['lan_ip'] = {
                                    actualValue: lanIpVal,
                                    isSaved: true,
                                    isMatch: (lanIpVal === '192.168.10.1' || lanIpVal === '192.168.1.1')
                                  };
                                  if (_trackingSession) _trackingSession.ruleCache['lan_ip'] = window._sessionRuleCache['lan_ip'];
                                }

                                const lanMaskEl = doc.querySelector('#lan_mask, input[name="lan_mask"]');
                                if (lanMaskEl) {
                                  const lanMaskVal = (lanMaskEl.value || '').trim();
                                  window._sessionRuleCache['lan_mask'] = {
                                    actualValue: lanMaskVal,
                                    isSaved: true,
                                    isMatch: (lanMaskVal === '255.255.255.0')
                                  };
                                  if (_trackingSession) _trackingSession.ruleCache['lan_mask'] = window._sessionRuleCache['lan_mask'];
                                }

                                const dhcpEnEl = doc.querySelector('#dhcp_enable0, input[name="dhcp_enable"][value="1"]');
                                const isDhcpEn = Boolean(dhcpEnEl && dhcpEnEl.checked);
                                window._sessionRuleCache['dhcp_enable'] = {
                                  actualValue: isDhcpEn ? '1' : '0',
                                  isSaved: true,
                                  isMatch: isDhcpEn
                                };
                                if (_trackingSession) _trackingSession.ruleCache['dhcp_enable'] = window._sessionRuleCache['dhcp_enable'];

                                const startIpEl = doc.querySelector('#start_ip, #startip, input[name="start_ip"], input[name="startip"]');
                                if (startIpEl) {
                                  const startIpVal = (startIpEl.value || '').trim();
                                  window._sessionRuleCache['dhcp_start'] = {
                                    actualValue: startIpVal,
                                    isSaved: true,
                                    isMatch: (startIpVal === '192.168.10.2' || startIpVal === '192.168.1.2')
                                  };
                                  if (_trackingSession) _trackingSession.ruleCache['dhcp_start'] = window._sessionRuleCache['dhcp_start'];
                                }

                                const endIpEl = doc.querySelector('#end_ip, #endip, input[name="end_ip"], input[name="endip"]');
                                if (endIpEl) {
                                  const endIpVal = (endIpEl.value || '').trim();
                                  window._sessionRuleCache['dhcp_end'] = {
                                    actualValue: endIpVal,
                                    isSaved: true,
                                    isMatch: (endIpVal === '192.168.10.254' || endIpVal === '192.168.1.254')
                                  };
                                  if (_trackingSession) _trackingSession.ruleCache['dhcp_end'] = window._sessionRuleCache['dhcp_end'];
                                }
                              }
                            } catch (e) { }

                            let statusMsg = doc.getElementById('ftc-ac1000cv2-save-status');
                            if (!statusMsg) {
                              statusMsg = doc.createElement('span');
                              statusMsg.id = 'ftc-ac1000cv2-save-status';
                              statusMsg.style.cssText = 'color:#15803d;font-weight:bold;font-size:13px;margin-left:12px;vertical-align:middle;';
                              if (el.parentNode) el.parentNode.insertBefore(statusMsg, el.nextSibling);
                            }
                            statusMsg.textContent = ' Đã lưu cấu hình thành công!';
                            setTimeout(function () { if (statusMsg) statusMsg.textContent = ''; }, 3500);
                          }

                          if (currentDeviceId === 'vigor2927') {
                            let statusMsg = doc.getElementById('ftc-save-status');
                            if (!statusMsg) {
                              statusMsg = doc.createElement('span');
                              statusMsg.id = 'ftc-save-status';
                              statusMsg.style.cssText = 'color:#15803d;font-weight:bold;font-size:13px;margin-left:12px;vertical-align:middle;';
                              if (el.parentNode) el.parentNode.insertBefore(statusMsg, el.nextSibling);
                            }
                            statusMsg.textContent = ' Đã lưu cấu hình thành công!';
                            setTimeout(function () { if (statusMsg) statusMsg.textContent = ''; }, 3000);
                          }

                          if (isAx3000sFamily) {
                            setTimeout(function () {
                              const warnMsg = getActiveSimValidationWarning(doc);
                              if (warnMsg || doc._ftcSaveRejected) {
                                doc._ftcIsSaved = false;
                                doc._ftc2gSaved = false;
                                doc._ftcSaveRejected = true;
                                doc._ftcLastValidationError = warnMsg || doc._ftcLastValidationError || 'Cấu hình không hợp lệ trên thiết bị';
                                if (isAx3000sBai2_2g) {
                                  window._ftc2gSaved = false;
                                }
                                centerAx3000sPanelsInViewport(doc, { forceShowWarn: true });
                                window._hasClickedSaveInGuide = true;
                              } else {
                                doc._ftcIsSaved = true;
                                doc._ftcSaveRejected = false;
                                doc._ftcLastValidationError = '';
                                window._hasClickedSaveInGuide = true;
                                if (isAx3000sBai2_2g) {
                                  doc._ftc2gSaved = true;
                                  window._ftc2gSaved = true;
                                  // Snapshot các giá trị 2.4G vào session cache ngay thời điểm click Save
                                  try {
                                    const ssidEl = doc.querySelector('#Txt_SSID, input[name="Txt_SSID"]');
                                    const keyEl = doc.querySelector('#Pwd_WpaPsk, input[name="Pwd_WpaPsk"]');
                                    const bwEl = doc.querySelector('#Sel_BandWidth, select[name="Sel_BandWidth"]');
                                    if (!window._sessionRuleCache) window._sessionRuleCache = {};
                                    if (currentLessonId === 'LAB_AX3000S_AP_02') {
                                      window._sessionRuleCacheScope = 'ax3000s_ap:LAB_AX3000S_AP_02';
                                    } else {
                                      window._sessionRuleCacheScope = 'ax3000s:LAB_AX3000S_02';
                                    }
                                    if (ssidEl) {
                                      const sVal = (ssidEl.value || '').trim();
                                      window._sessionRuleCache['wifi_ssid'] = { actualValue: sVal, isSaved: true, isMatch: (sVal === 'FPT Telecom') };
                                    }
                                    if (keyEl) {
                                      const kVal = (keyEl.value || '').trim();
                                      window._sessionRuleCache['wifi_key'] = { actualValue: kVal, isSaved: true, isMatch: (kVal === '19006600') };
                                    }
                                    if (bwEl) {
                                      const bVal = (bwEl.value || '').trim();
                                      window._sessionRuleCache['wifi_bw'] = { actualValue: bVal, isSaved: true, isMatch: (bVal === '20Mhz') };
                                    }
                                  } catch (e) { }

                                  let statusMsg = doc.getElementById('ftc-ax3000s-save-status');
                                  if (!statusMsg) {
                                    statusMsg = doc.createElement('span');
                                    statusMsg.id = 'ftc-ax3000s-save-status';
                                    statusMsg.style.cssText = 'color:#15803d;font-weight:bold;font-size:13px;margin-left:12px;vertical-align:middle;';
                                    if (el.parentNode) el.parentNode.insertBefore(statusMsg, el.nextSibling);
                                  }
                                  statusMsg.textContent = ' Đã lưu cấu hình Wi-Fi 2.4G thành công!';
                                  setTimeout(function () { if (statusMsg) statusMsg.textContent = ''; }, 3500);
                                }
                                triggerSaveFlashEffect(doc, el);
                              }
                              try { if (typeof window.onSimulatorSave === 'function') window.onSimulatorSave(doc.defaultView || doc.parentWindow); } catch(ex) { console.warn('[FTC] onSimulatorSave error:', ex); }
                            }, 50);
                          } else if (isAx3000gzV3) {
                            // Đã gọi window.onSimulatorSave đồng bộ tại thời điểm click (trước khi modal LuCI tự đóng).
                          } else {
                            window._hasClickedSaveInGuide = true;
                            setTimeout(function () {
                              try { if (typeof window.onSimulatorSave === 'function') window.onSimulatorSave(doc.defaultView || doc.parentWindow); } catch(ex) { console.warn('[FTC] onSimulatorSave error:', ex); }
                            }, (isOntBai6 || isPortFwdAdd) ? 350 : 50);
                          }
                        }
                      }
                    }
                    el = el.parentNode;
                  }
                }, true);

                // AC1000C V2: Chặn submit reload toàn trang, lưu dữ liệu nền và cập nhật session
                if ((currentDeviceId === 'ac1000cv2' || currentDeviceId === 'sim_ac1000cv2') && !doc._ftcAc1000cv2SubmitAttached) {
                  doc.addEventListener('submit', function (event) {
                    const form = event.target;
                    event.preventDefault();
                    doc._ftcIsSaved = true;
                    window._hasClickedSaveInGuide = true;

                    try {
                      if (!window._sessionRuleCache) window._sessionRuleCache = {};
                      const cacheKey = `ac1000cv2:${currentLessonId || 'ac1000cv2-bai1'}`;
                      window._sessionRuleCacheScope = cacheKey;
                      if (_trackingSession && !_trackingSession.ruleCache) _trackingSession.ruleCache = {};

                      const pPath = (doc.location && doc.location.pathname) ? doc.location.pathname.toLowerCase() : '';

                      // Bài 1: WAN PPPoE
                      const userEl = doc.querySelector('#ppp_user, input[name="ppp_user"]');
                      const passEl = doc.querySelector('#ppp_pass, input[name="ppp_pass"]');
                      if (userEl) {
                        const uVal = (userEl.value || '').trim();
                        window._sessionRuleCache['ppp_user'] = {
                          actualValue: uVal,
                          isSaved: true,
                          isMatch: (uVal === 'sgfdl-210208-218')
                        };
                        if (_trackingSession) _trackingSession.ruleCache['ppp_user'] = window._sessionRuleCache['ppp_user'];
                      }
                      if (passEl) {
                        const pVal = (passEl.value || '').trim();
                        window._sessionRuleCache['ppp_pass'] = {
                          actualValue: pVal,
                          isSaved: true,
                          isMatch: (pVal === 'fpt12345')
                        };
                        if (_trackingSession) _trackingSession.ruleCache['ppp_pass'] = window._sessionRuleCache['ppp_pass'];
                      }

                      // Bài 2: Wi-Fi 2.4G & 5G
                      const ssidEl = doc.querySelector('#ssid_network_name, input[name="ssid_network_name"]');
                      const keyEl = doc.querySelector('#security_wpa_key, input[name="security_wpa_key"]');
                      const sListEl = doc.querySelector('#ssid_list, select[name="ssid_list"]');
                      const modeEl = doc.querySelector('#select_security_mode, select[name="select_security_mode"], #security_mode, select[name="security_mode"]');

                      if (pPath.includes('wifi5ssid') && ssidEl) {
                        const sVal = (ssidEl.value || '').trim();
                        window._sessionRuleCache['wifi5_ssid'] = {
                          actualValue: sVal,
                          isSaved: true,
                          isMatch: (sVal === 'FPT Telecom')
                        };
                        if (_trackingSession) _trackingSession.ruleCache['wifi5_ssid'] = window._sessionRuleCache['wifi5_ssid'];

                        const oos5 = {
                          ssid_idx: (sListEl && sListEl.value && sListEl.value !== '0' && sListEl.value !== 'SSID 1') ? String(sListEl.value).trim() : null,
                          isSaved: true
                        };
                        window._sessionRuleCache['wifi5_out_of_scope'] = oos5;
                        if (_trackingSession) _trackingSession.ruleCache['wifi5_out_of_scope'] = oos5;
                      } else if (pPath.includes('wifissid') && ssidEl) {
                        const sVal = (ssidEl.value || '').trim();
                        window._sessionRuleCache['wifi24_ssid'] = {
                          actualValue: sVal,
                          isSaved: true,
                          isMatch: (sVal === 'FPT Telecom')
                        };
                        if (_trackingSession) _trackingSession.ruleCache['wifi24_ssid'] = window._sessionRuleCache['wifi24_ssid'];

                        const oos24 = {
                          ssid_idx: (sListEl && sListEl.value && sListEl.value !== '0' && sListEl.value !== 'SSID 1') ? String(sListEl.value).trim() : null,
                          isSaved: true
                        };
                        window._sessionRuleCache['wifi24_out_of_scope'] = oos24;
                        if (_trackingSession) _trackingSession.ruleCache['wifi24_out_of_scope'] = oos24;
                      }

                      if (pPath.includes('wifi5secu')) {
                        const modeVal = modeEl ? (modeEl.value || '').trim() : '';
                        const modeText = modeEl && modeEl.options && modeEl.selectedIndex >= 0 ? modeEl.options[modeEl.selectedIndex].text : modeVal;
                        const isUnsafe = (modeVal === '4' || modeVal === '5' || /open|wep/i.test(modeText));
                        const sec5 = {
                          modeVal: modeVal,
                          modeText: modeText,
                          isUnsafe: isUnsafe,
                          isSaved: true
                        };
                        window._sessionRuleCache['wifi5_sec_mode'] = sec5;
                        if (_trackingSession) _trackingSession.ruleCache['wifi5_sec_mode'] = sec5;

                        const kVal = keyEl ? (keyEl.value || '').trim() : '';
                        const finalKeyVal = isUnsafe ? '' : kVal;
                        window._sessionRuleCache['wifi5_key'] = {
                          actualValue: finalKeyVal,
                          isSaved: true,
                          isMatch: (!isUnsafe && finalKeyVal === '19006600')
                        };
                        if (_trackingSession) _trackingSession.ruleCache['wifi5_key'] = window._sessionRuleCache['wifi5_key'];
                        window._ftcAc1000cv2FinalApplyClicked = true;
                      } else if (pPath.includes('wifisecu')) {
                        const modeVal = modeEl ? (modeEl.value || '').trim() : '';
                        const modeText = modeEl && modeEl.options && modeEl.selectedIndex >= 0 ? modeEl.options[modeEl.selectedIndex].text : modeVal;
                        const isUnsafe = (modeVal === '4' || modeVal === '5' || /open|wep/i.test(modeText));
                        const sec24 = {
                          modeVal: modeVal,
                          modeText: modeText,
                          isUnsafe: isUnsafe,
                          isSaved: true
                        };
                        window._sessionRuleCache['wifi24_sec_mode'] = sec24;
                        if (_trackingSession) _trackingSession.ruleCache['wifi24_sec_mode'] = sec24;

                        const kVal = keyEl ? (keyEl.value || '').trim() : '';
                        const finalKeyVal = isUnsafe ? '' : kVal;
                        window._sessionRuleCache['wifi24_key'] = {
                          actualValue: finalKeyVal,
                          isSaved: true,
                          isMatch: (!isUnsafe && finalKeyVal === '19006600')
                        };
                        if (_trackingSession) _trackingSession.ruleCache['wifi24_key'] = window._sessionRuleCache['wifi24_key'];
                      }

                      // Bài 3: Wi-Fi phụ (IoT / Khách)
                      const isBai3 = (currentLessonId === 'ac1000cv2-bai3' || currentLessonId === 'LAB_AC1000CV2_03');
                      if (isBai3) {
                        const sListEl = doc.querySelector('#ssid_list, select[name="ssid_list"]');
                        const sListVal = sListEl ? String(sListEl.value).trim() : '';
                        if (pPath.includes('wifissid')) {
                          if (sListEl) {
                            window._sessionRuleCache['wifi_iot_index'] = {
                              actualValue: sListVal,
                              isSaved: true,
                              isMatch: (sListVal === '1' || sListVal === 'SSID 2')
                            };
                            if (_trackingSession) _trackingSession.ruleCache['wifi_iot_index'] = window._sessionRuleCache['wifi_iot_index'];
                          }
                          const enEl = doc.querySelector('#ssid_enable, input[name="ssid_state"][value="1"]');
                          const isEn = Boolean(enEl && enEl.checked);
                          window._sessionRuleCache['wifi_iot_enable'] = {
                            actualValue: isEn ? '1' : '0',
                            isSaved: true,
                            isMatch: isEn
                          };
                          if (_trackingSession) _trackingSession.ruleCache['wifi_iot_enable'] = window._sessionRuleCache['wifi_iot_enable'];

                          if (ssidEl) {
                            const sVal = (ssidEl.value || '').trim();
                            window._sessionRuleCache['wifi_iot_ssid'] = {
                              actualValue: sVal,
                              isSaved: true,
                              isMatch: (sVal === 'FPT Telecom-IoT')
                            };
                            if (_trackingSession) _trackingSession.ruleCache['wifi_iot_ssid'] = window._sessionRuleCache['wifi_iot_ssid'];
                          }
                        } else if (pPath.includes('wifisecu')) {
                          if (sListEl && sListVal === '1') {
                            window._sessionRuleCache['wifi_iot_index'] = {
                              actualValue: sListVal,
                              isSaved: true,
                              isMatch: true
                            };
                            if (_trackingSession) _trackingSession.ruleCache['wifi_iot_index'] = window._sessionRuleCache['wifi_iot_index'];
                          }
                          if (keyEl) {
                            const kVal = (keyEl.value || '').trim();
                            window._sessionRuleCache['wifi_iot_key'] = {
                              actualValue: kVal,
                              isSaved: true,
                              isMatch: (kVal === 'fpt12345' || kVal === '19006600')
                            };
                            if (_trackingSession) _trackingSession.ruleCache['wifi_iot_key'] = window._sessionRuleCache['wifi_iot_key'];
                            window._ftcAc1000cv2FinalApplyClicked = true;
                          }
                        }
                      }

                      // Bài 4: Cấu hình DNS thủ công (LAN)
                      const isBai4 = (currentLessonId === 'ac1000cv2-bai4' || currentLessonId === 'LAB_AC1000CV2_04') || pPath.includes('lan');
                      if (isBai4 && pPath.includes('lan')) {
                        const ovwrt0 = doc.querySelector('#dns_ovwrt0, input[name="dns_overwrite"][value="1"]');
                        const isOvwrt = Boolean(ovwrt0 && ovwrt0.checked);
                        window._sessionRuleCache['dns_overwrite'] = {
                          actualValue: isOvwrt ? '1' : '0',
                          isSaved: true,
                          isMatch: isOvwrt
                        };
                        if (_trackingSession) _trackingSession.ruleCache['dns_overwrite'] = window._sessionRuleCache['dns_overwrite'];

                        const p1El = doc.querySelector('#dns_primary, input[name="dns_primary"]');
                        if (p1El) {
                          const p1Val = (p1El.value || '').trim();
                          window._sessionRuleCache['dns_primary'] = {
                            actualValue: p1Val,
                            isSaved: true,
                            isMatch: (p1Val === '8.8.8.8')
                          };
                          if (_trackingSession) _trackingSession.ruleCache['dns_primary'] = window._sessionRuleCache['dns_primary'];
                        }

                        const p2El = doc.querySelector('#dns_secondary, input[name="dns_secondary"]');
                        if (p2El) {
                          const p2Val = (p2El.value || '').trim();
                          window._sessionRuleCache['dns_secondary'] = {
                            actualValue: p2Val,
                            isSaved: true,
                            isMatch: (p2Val === '8.8.4.4')
                          };
                          if (_trackingSession) _trackingSession.ruleCache['dns_secondary'] = window._sessionRuleCache['dns_secondary'];
                        }
                      }

                      // Bài 5: Cấu hình địa chỉ mạng LAN & DHCP
                      const isBai5 = (currentLessonId === 'ac1000cv2-bai5' || currentLessonId === 'LAB_AC1000CV2_05');
                      if (isBai5 && pPath.includes('lan')) {
                        const lanIpEl = doc.querySelector('#lan_ip, input[name="lan_ip"]');
                        if (lanIpEl) {
                          const lanIpVal = (lanIpEl.value || '').trim();
                          window._sessionRuleCache['lan_ip'] = {
                            actualValue: lanIpVal,
                            isSaved: true,
                            isMatch: (lanIpVal === '192.168.1.1')
                          };
                          if (_trackingSession) _trackingSession.ruleCache['lan_ip'] = window._sessionRuleCache['lan_ip'];
                        }

                        const lanMaskEl = doc.querySelector('#lan_mask, input[name="lan_mask"]');
                        if (lanMaskEl) {
                          const lanMaskVal = (lanMaskEl.value || '').trim();
                          window._sessionRuleCache['lan_mask'] = {
                            actualValue: lanMaskVal,
                            isSaved: true,
                            isMatch: (lanMaskVal === '255.255.255.0')
                          };
                          if (_trackingSession) _trackingSession.ruleCache['lan_mask'] = window._sessionRuleCache['lan_mask'];
                        }

                        const dhcpEnEl = doc.querySelector('#dhcp_enable0, input[name="dhcp_enable"][value="1"]');
                        const isDhcpEn = Boolean(dhcpEnEl && dhcpEnEl.checked);
                        window._sessionRuleCache['dhcp_enable'] = {
                          actualValue: isDhcpEn ? '1' : '0',
                          isSaved: true,
                          isMatch: isDhcpEn
                        };
                        if (_trackingSession) _trackingSession.ruleCache['dhcp_enable'] = window._sessionRuleCache['dhcp_enable'];

                        const startIpEl = doc.querySelector('#start_ip, #startip, input[name="start_ip"], input[name="startip"]');
                        if (startIpEl) {
                          const startIpVal = (startIpEl.value || '').trim();
                          window._sessionRuleCache['dhcp_start'] = {
                            actualValue: startIpVal,
                            isSaved: true,
                            isMatch: (startIpVal === '192.168.1.2')
                          };
                          if (_trackingSession) _trackingSession.ruleCache['dhcp_start'] = window._sessionRuleCache['dhcp_start'];
                        }

                        const endIpEl = doc.querySelector('#end_ip, #endip, input[name="end_ip"], input[name="endip"]');
                        if (endIpEl) {
                          const endIpVal = (endIpEl.value || '').trim();
                          window._sessionRuleCache['dhcp_end'] = {
                            actualValue: endIpVal,
                            isSaved: true,
                            isMatch: (endIpVal === '192.168.1.254')
                          };
                          if (_trackingSession) _trackingSession.ruleCache['dhcp_end'] = window._sessionRuleCache['dhcp_end'];
                        }
                      }
                    } catch (e) { }

                    try {
                      const pName = (doc.getElementById('XWebPageName') && doc.getElementById('XWebPageName').value) || 'wan';
                      const act = form.action || ("/GponForm/" + pName + "_XForm");
                      const formData = new FormData(form);
                      const params = new URLSearchParams();
                      for (const pair of formData.entries()) {
                        params.append(pair[0], pair[1]);
                      }
                      fetch(act, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                        body: params.toString()
                      }).catch(function() {});
                    } catch (e) { }

                    let statusMsg = doc.getElementById('ftc-ac1000cv2-save-status');
                    if (!statusMsg) {
                      statusMsg = doc.createElement('span');
                      statusMsg.id = 'ftc-ac1000cv2-save-status';
                      statusMsg.style.cssText = 'color:#15803d;font-weight:bold;font-size:13px;margin-left:12px;vertical-align:middle;';
                      const applyBtn = doc.getElementById('btn_apply') || doc.getElementById('btn_apply2') || doc.querySelector('.apply_btn') || form.querySelector('button, input[type="submit"]');
                      if (applyBtn && applyBtn.parentNode) applyBtn.parentNode.insertBefore(statusMsg, applyBtn.nextSibling);
                    }
                    if (statusMsg) {
                      statusMsg.textContent = ' Đã lưu cấu hình thành công!';
                      setTimeout(function () { if (statusMsg) statusMsg.textContent = ''; }, 3500);
                    }

                    try {
                      if (typeof window.onSimulatorSave === 'function') {
                        window.onSimulatorSave(doc.defaultView || doc.parentWindow);
                      }
                    } catch (error) { }
                  }, true);
                  doc._ftcAc1000cv2SubmitAttached = true;
                }

                // Vigor2927 dùng nhiều form CGI: giữ điều hướng giữa các trang nhưng chặn reload khi lưu cấu hình.
                if (currentDeviceId === 'vigor2927') {
                  try {
                    const win = doc.defaultView || doc.parentWindow;
                    if (win) {
                      win.confirm = function () { return true; };
                      win.alert = function (message) { console.log('[Vigor Alert]', message); };
                    }
                  } catch (error) { }
                  const isLogin = doc.location && (doc.location.href.includes('weblogin') || doc.location.href.includes('login'));
                  if (!isLogin && !doc._ftcVigorSubmitAttached) {
                    doc.addEventListener('submit', function (event) {
                      const form = event.target;
                      const action = (form && form.action) ? form.action.toLowerCase() : '';
                      if (action.includes('wlogin') || action.includes('login')) return;
                      const fid = form && form.elements && form.elements.fid ? String(form.elements.fid.value) : '';
                      const iAct = form && form.elements && form.elements.iAct ? String(form.elements.iAct.value) : '';
                      if (doc._ftcIsClickingDetailsPage || (fid === '2117' && iAct === '0') || fid === '102' ||
                          (fid === '2087' && iAct === '0') || fid === '4041') {
                        doc._ftcIsClickingDetailsPage = false;
                        doc._ftcIsSaved = false;
                        window._hasClickedSaveInGuide = false;
                        if (form.action && !form.action.includes('/sim_vigor2927/') && form.action.includes('/cgi-bin/')) {
                          form.action = form.action.replace('/cgi-bin/', '/sim_vigor2927/cgi-bin/');
                        }
                        return;
                      }
                      event.preventDefault();
                      window._hasClickedSaveInGuide = true;
                      doc._ftcIsSaved = true;
                      try {
                        const formData = new FormData(form);
                        const params = new URLSearchParams();
                        for (const pair of formData.entries()) {
                          params.append(pair[0], pair[1]);
                        }
                        const act = form.action || "/sim_vigor2927/cgi-bin/enet.cgi";
                        fetch(act, {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                          body: params.toString()
                        }).catch(function() {});
                      } catch (e) { }
                      try {
                        if (typeof window.onSimulatorSave === 'function') {
                          window.onSimulatorSave(doc.defaultView || doc.parentWindow);
                        }
                      } catch (error) { }
                    }, true);
                    doc._ftcVigorSubmitAttached = true;
                  }
                }

                function isEventOnAx3000s2g(e, d) {
                  if (currentLessonId !== 'LAB_AX3000S_02' && currentLessonId !== 'LAB_AX3000S_AP_02') return true;
                  const targetEl = e.target;
                  const isInput2g = Boolean(targetEl && (
                    targetEl.id === 'Txt_SSID' || targetEl.name === 'Txt_SSID' ||
                    targetEl.id === 'Pwd_WpaPsk' || targetEl.name === 'Pwd_WpaPsk' ||
                    targetEl.id === 'Sel_BandWidth' || targetEl.name === 'Sel_BandWidth'
                  ));
                  try {
                    const is5gTarget = Boolean(targetEl.closest && (targetEl.closest('[id="11n_BandWidth5G"]') || (targetEl.closest('.modset') && d.querySelector && d.querySelector('.skpage-title')?.textContent.includes('5G'))));
                    if (is5gTarget) return false;
                    const has5gBlock = Boolean(d.querySelector && (d.querySelector('[id="11n_BandWidth5G"]') || d.getElementById('11n_BandWidth5G')));
                    const has2gBlock = Boolean(d.querySelector && (d.querySelector('[id="11n_BandWidth"]') || d.getElementById('11n_BandWidth')));
                    if (has5gBlock && !has2gBlock) return false;
                  } catch (e) { }
                  const title = d.querySelector && d.querySelector('.skpage-title');
                  if (title && title.textContent.includes('5G')) return false;
                  const hash = (d.defaultView && d.defaultView.location && d.defaultView.location.hash) || '';
                  if (hash.includes('wlanBasicSetting5g')) return false;
                  return true;
                }

                // Đánh dấu người dùng đã chạm vào ô nhập liệu để tránh bị clear tự động
                // Đồng thời hủy bỏ trạng thái "Đã Save" nếu người dùng sửa lại dữ liệu
                const isGenuineAxTextInput = function (e) {
                  if (!isAx3000gzV2 || !e || !e.isTrusted || !e.target) return false;
                  const inputType = String(e.inputType || '');
                  if (inputType === 'insertReplacementText') return false;
                  if (inputType) return /^(insert|delete|history)/.test(inputType);
                  return e.target._ftcAxPhysicalIntentAttemptId === getCurrentAttemptId();
                };

                doc.addEventListener('focusin', function (e) {
                  if (!isAx3000gzV2 || !isLogin || !e.target) return;
                  if (e.target.matches && e.target.matches('#Frm_Username, #Frm_Password') && !hasCurrentAttemptInteraction(e.target)) {
                    e.target.value = '';
                    e.target.removeAttribute('data-ftc-real-value');
                    e.target._ftcRealValue = '';
                  }
                }, true);

                doc.addEventListener('keydown', function (e) {
                  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) {
                    if (isAx3000gzV2) {
                      if (e.isTrusted) {
                        e.target._ftcAxPhysicalIntentAttemptId = getCurrentAttemptId();
                        markCurrentAttemptInteraction(doc, e.target);
                      }
                    } else {
                      e.target._ftcUserModified = true;
                    }
                  }
                  if (e.isTrusted) {
                    doc._ftcSaveRejected = false;
                    doc._ftcLastValidationError = '';
                    if (isEventOnAx3000s2g(e, doc)) {
                      window._hasSuccHintStored = false;
                      window._hasClickedSaveInGuide = false;
                      doc._ftcIsSaved = false;
                      doc._ftc2gSaved = false;
                      window._ftc2gSaved = false;
                    }
                  }
                }, true);
                doc.addEventListener('beforeinput', function (e) {
                  if (isGenuineAxTextInput(e)) {
                    e.target._ftcAxPhysicalIntentAttemptId = getCurrentAttemptId();
                    markCurrentAttemptInteraction(doc, e.target);
                  }
                }, true);
                ['paste', 'drop'].forEach(function (eventName) {
                  doc.addEventListener(eventName, function (e) {
                    if (isAx3000gzV2 && e.isTrusted && e.target) {
                      e.target._ftcAxPhysicalIntentAttemptId = getCurrentAttemptId();
                      markCurrentAttemptInteraction(doc, e.target);
                    }
                  }, true);
                });
                doc.addEventListener('click', function (e) {
                  if (!isAx3000gzV2 || !e.isTrusted || !e.target) return;
                  const targetEl = (e.target.closest && e.target.closest('select')) || e.target;
                  if (targetEl.tagName === 'SELECT' || targetEl.type === 'radio' || targetEl.type === 'checkbox') {
                    markCurrentAttemptInteraction(doc, targetEl);
                  }
                }, true);
                doc.addEventListener('input', function (e) {
                  if (e.target) {
                    const genuineAxInput = isGenuineAxTextInput(e);
                    if (isAx3000gzV2) {
                      if (genuineAxInput) markCurrentAttemptInteraction(doc, e.target);
                    } else {
                      e.target._ftcUserModified = true;
                    }
                    if (e.isTrusted && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) {
                      const val = e.target.value;
                      if (typeof val === 'string' && val.replace(/[\t\s]/g, '') !== '') {
                        e.target._ftcRealValue = val;
                        e.target.dataset.ftcRealValue = val;
                      }
                    }
                  }
                  if (e.isTrusted) {
                    doc._ftcSaveRejected = false;
                    doc._ftcLastValidationError = '';
                    if (isEventOnAx3000s2g(e, doc)) {
                      window._hasSuccHintStored = false;
                      window._hasClickedSaveInGuide = false;
                      doc._ftcIsSaved = false;
                      doc._ftc2gSaved = false;
                      window._ftc2gSaved = false;
                    }
                  }
                }, true);
                doc.addEventListener('change', function (e) {
                  if (e.target) {
                    if (isAx3000gzV2) {
                      const targetEl = (e.target.closest && e.target.closest('select')) || e.target;
                      if (e.isTrusted && (targetEl.tagName === 'SELECT' || targetEl.type === 'radio' || targetEl.type === 'checkbox' || hasCurrentAttemptInteraction(targetEl))) {
                        markCurrentAttemptInteraction(doc, targetEl);
                      }
                    } else {
                      e.target._ftcUserModified = true;
                    }
                    if (e.isTrusted && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) {
                      const val = e.target.value;
                      if (typeof val === 'string' && val.replace(/[\t\s]/g, '') !== '') {
                        e.target._ftcRealValue = val;
                        e.target.dataset.ftcRealValue = val;
                      }
                    }
                  }
                  if (e.isTrusted) {
                    // Nếu đã lưu 2.4G thành công, không hủy cờ lưu khi phát sinh sự kiện change thông thường
                    if ((currentLessonId === 'LAB_AX3000S_02' || currentLessonId === 'LAB_AX3000S_AP_02') && (doc._ftc2gSaved || window._ftc2gSaved)) {
                      return;
                    }
                    // Nếu sự kiện change phát sinh do người dùng vừa click nút Save/Apply (blur khỏi input trong vòng 1.5s), không hủy cờ Save
                    if (doc._ftcLastSaveInteraction && (Date.now() - doc._ftcLastSaveInteraction < 1500)) {
                      return;
                    }
                    doc._ftcSaveRejected = false;
                    doc._ftcLastValidationError = '';
                    if (isEventOnAx3000s2g(e, doc)) {
                      window._hasSuccHintStored = false;
                      window._hasClickedSaveInGuide = false;
                      doc._ftcIsSaved = false;
                      doc._ftc2gSaved = false;
                      window._ftc2gSaved = false;
                    }
                  }
                }, true);

                // Đồng bộ vị trí tooltip tức thì khi cuộn trang
                if (!doc._ftcScrollBound) {
                  doc._ftcScrollBound = true;
                  const win = doc.defaultView || window;
                  if (win) {
                    win.addEventListener('scroll', function () {
                      if (currentMode === 'guide') applyGuidePopups();
                    }, { passive: true });
                  }
                }

                // === BẮT LỖI TƯƠNG TÁC CHÍNH XÁC TUYỆT ĐỐI (Dành riêng cho SPAs) ===
                if (!doc._ftcOriginalValues) doc._ftcOriginalValues = {};

                const captureBeforeEdit = function (e) {
                  if (!e.isTrusted) return; // Chỉ bắt người dùng thật
                  let el = e.target;
                  // Nếu click vào thẻ label bọc input, lấy input bên trong
                  if (el.tagName === 'LABEL') {
                    const input = el.querySelector('input, select, textarea');
                    if (input) el = input;
                  }
                  // Hỗ trợ bắt component Material-UI (MUI) khi click vào container, textfield, radio, checkbox, select
                  if (el.tagName !== 'INPUT' && el.tagName !== 'SELECT' && el.tagName !== 'TEXTAREA') {
                    const muiContainer = el.closest ? el.closest('.MuiInputBase-root, .MuiRadio-root, .MuiSwitch-root, .MuiCheckbox-root, .MuiFormControl-root, label') : null;
                    if (muiContainer) {
                      const nestedInput = muiContainer.querySelector('input, select, textarea');
                      if (nestedInput) el = nestedInput;
                    }
                  }
                  if (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA') {
                    // Bỏ qua các trường thuộc trang hoặc form đăng nhập (login)
                    const loc = (doc.location && doc.location.href) ? doc.location.href.toLowerCase() : '';
                    const hsh = (doc.location && doc.location.hash) ? doc.location.hash.toLowerCase() : '';
                    const isLoginPage = loc.includes('login') || hsh.includes('login');
                    const isLoginField = isLoginPage ||
                      (el.closest && el.closest('.login, .login-fpt, .login-form, .login-box, form[action*="login"], #login, [class*="login"]')) ||
                      el.id === 'username' || el.id === 'password' ||
                      (el.name && (el.name.toLowerCase() === 'username' || el.name.toLowerCase() === 'password')) ||
                      (el.placeholder && (el.placeholder.toLowerCase().includes('username') || el.placeholder.toLowerCase().includes('password')));
                    if (isLoginField) return;

                    const recordOriginal = function (node) {
                      if (!node.dataset.ftcId) node.dataset.ftcId = 'ftc_' + Math.random().toString(36).substr(2, 9);
                      const uid = node.dataset.ftcId;
                      // Lưu lại giá trị của field NGAY TRƯỚC KHI người dùng kịp thay đổi nó
                      if (doc._ftcOriginalValues[uid] !== undefined) return;
                      const currentRaw = (node.type === 'checkbox' || node.type === 'radio') ? node.checked : node.value;
                      // Khi simulator vẽ lại input sau Apply, phần tử mới không còn baseline.
                      // Dùng giá trị gốc đầu tiên của phiên (theo khóa ổn định) thay vì giá trị sai đã lưu.
                      const locationKey = doc.location ? (doc.location.pathname || '') : '';
                      const radioSuffix = node.type === 'radio' ? ('#' + node.value) : '';
                      let hasUniqueName = Boolean(node.name);
                      if (node.name && node.type !== 'radio') {
                        try {
                          hasUniqueName = Array.from(doc.querySelectorAll('input, select, textarea'))
                            .filter(candidate => candidate.name === node.name).length === 1;
                        } catch (err) { }
                      }
                      const stableNames = [
                        node.id ? ('id:' + node.id) : '',
                        hasUniqueName ? ('name:' + node.name + radioSuffix) : ''
                      ].filter(Boolean);
                      const stableKeys = stableNames.map(name => locationKey + '::' + name);
                      if (stableKeys.length > 0 && _trackingSession) {
                        if (!_trackingSession.originalValuesByKey) _trackingSession.originalValuesByKey = {};
                        const existingKey = stableKeys.find(key => _trackingSession.originalValuesByKey[key] !== undefined);
                        const originalRaw = existingKey
                          ? _trackingSession.originalValuesByKey[existingKey]
                          : currentRaw;
                        stableKeys.forEach(key => {
                          if (_trackingSession.originalValuesByKey[key] === undefined) {
                            _trackingSession.originalValuesByKey[key] = originalRaw;
                          }
                        });
                        doc._ftcOriginalValues[uid] = originalRaw;
                      } else {
                        doc._ftcOriginalValues[uid] = currentRaw;
                      }
                    };
                    recordOriginal(el);
                    // Radio: chụp cả nhóm để đổi lại lựa chọn ban đầu không bị tính là thao tác mới
                    if (el.type === 'radio' && el.name) {
                      try {
                        Array.from(doc.querySelectorAll('input[type="radio"]'))
                          .filter(r => r.name === el.name)
                          .forEach(recordOriginal);
                      } catch (err) { }
                    }
                  }
                };

                // Mousedown, Pointerdown và Focusin kích hoạt ngay trước khi giá trị kịp thay đổi
                doc.addEventListener('pointerdown', captureBeforeEdit, true);
                doc.addEventListener('mousedown', captureBeforeEdit, true);
                doc.addEventListener('focusin', captureBeforeEdit, true);
                // =================================================================

                doc._ftcSaveListenerAttached = true;
              }
            });
          } catch (e) { }

          if (currentMode === 'guide') {
            applyGuidePopups();
          } else {
            clearGuidePopups();
          }

          // Tự động kiểm tra hoàn thành để mở nút Nộp bài hoặc hiển thị nút Lỗi sai
          const device = DEVICES.find(d => d.id === currentDeviceId);
          const lesson = getCurrentLesson();
          if (device && lesson) {
            let hasSuccHint = false;
            // Quét tìm thông báo thành công "Your data have been stored!" trên thiết bị
            const allDocs = getAllAccessibleDocuments(deviceIframe.contentWindow);
            if (window._hasSuccHintStored) {
              hasSuccHint = true;
            } else {
              for (const d of allDocs) {
                try {
                  if (d.location && d.location.search && d.location.search.includes('save_success=1')) {
                    if (d._ftcIsSaved !== false) {
                      d._ftcIsSaved = true;
                      window._hasClickedSaveInGuide = true;
                    }
                  }
                  if (d._ftcHasSuccHint) { hasSuccHint = true; break; }
                  const hints = d.querySelectorAll('.succHint');
                  for (const h of hints) {
                    // Bắt buộc thẻ thông báo phải đang thực sự HIỂN THỊ (không bị style display: none)
                    const isVis = (h.offsetWidth > 0 || h.offsetHeight > 0) && h.style.display !== 'none';
                    if (isVis) {
                      const txt = (h.textContent || '').toLowerCase();
                      if (txt.includes('your data') || txt.includes('been stored')) {
                        hasSuccHint = true;
                        d._ftcHasSuccHint = true;
                        break;
                      }
                    }
                  }
                  if (hasSuccHint) break;
                } catch (e) { }
              }
            }

            if (hasSuccHint) {
              window._hasSuccHintStored = true;
              window._hasClickedSaveInGuide = true;
            }

            if (currentDeviceId === 'ax3000gz_v2' || currentDeviceId === 'ONT_ax3000gz_v2' ||
                currentDeviceId === 'ac1000z' || currentDeviceId === 'ONT_ac1000z') {
              hasSuccHint = false;
              window._hasSuccHintStored = false;
            }

            let btnGuideErrors = document.getElementById('btn-guide-errors');

            if (currentMode === 'practice') {
              // ⚡ CHẾ ĐỘ THỰC HÀNH:
              // Bỏ qua evaluateLesson() mỗi 400ms vì không hiển thị lỗi trước khi nộp bài.
              if (btnGuideErrors && btnGuideErrors.style.display !== 'none') {
                btnGuideErrors.style.display = 'none';
              }
              if (btnSubmitLab && (btnSubmitLab.disabled || btnSubmitLab.style.opacity !== '1')) {
                btnSubmitLab.disabled = false;
                btnSubmitLab.style.opacity = '1';
                btnSubmitLab.style.cursor = 'pointer';
                btnSubmitLab.style.animation = 'submitBtnPulse 2.5s ease-in-out infinite';
              }
            } else {
              // 💡 CHẾ ĐỘ HƯỚNG DẪN:
              // Bỏ gọi evaluateLesson() định kỳ trong bài Mesh (tránh Synchronous XHR khóa màn hình; bài Mesh chỉ chấm tươi khi bấm Nộp bài)
              const isMeshTopologyLesson = Boolean(lesson && lesson.isMeshTopologyLab);
              const evalResult = isMeshTopologyLesson ? null : evaluateLesson(device, lesson);
              const noConfig = isNoConfigDevice();
              const trangDangLamSach = evalResult
                ? ((typeof evalResult.trangHienTaiDat === 'boolean')
                  ? evalResult.trangHienTaiDat : evalResult.passed)
                : false;

              const isSaveDone = Boolean((!window._ftcMkApplyOnly && window._hasClickedSaveInGuide) || hasSuccHint || window._hasSuccHintStored);
              // Thiết bị không yêu cầu cấu hình (như BE15000) hoặc ĐÃ BẤM SAVE/APPLY VÀ ĐẠT 100%:
              if (noConfig || (isSaveDone && evalResult && evalResult.passed)) {
                // Nút Nộp bài SÁNG LÊN
                if (btnSubmitLab) {
                  btnSubmitLab.disabled = false;
                  btnSubmitLab.style.opacity = '1';
                  btnSubmitLab.style.cursor = 'pointer';
                  btnSubmitLab.style.animation = 'submitBtnPulse 2.5s infinite';
                }
                // Nút Lỗi sai ẨN ĐI
                if (btnGuideErrors) {
                  btnGuideErrors.style.display = 'none';
                }
              } else if (lesson && lesson.isMeshTopologyLab) {
                // Bài học Mesh 4 bước: Không tự bật cảnh báo lỗi khi đang cấu hình dở; cho phép bấm Nộp bài để chấm và báo lỗi chi tiết từng bước
                if (btnGuideErrors) {
                  btnGuideErrors.style.display = 'none';
                }
                if (btnSubmitLab) {
                  btnSubmitLab.disabled = false;
                  btnSubmitLab.style.opacity = '1';
                  btnSubmitLab.style.cursor = 'pointer';
                  btnSubmitLab.style.animation = 'submitBtnPulse 2.5s infinite';
                }
              } else {
                // Chưa đạt hoặc chưa bấm Save trong Hướng dẫn:
                if (btnGuideErrors) {
                  const isMultiStepIncomplete = Boolean(evalResult && evalResult.daVaoTrangCuoi === false);
                  const hasMissingSteps = (!trangDangLamSach) || (evalResult && !evalResult.passed && !isMultiStepIncomplete);
                  if (isSaveDone && evalResult && hasMissingSteps) {
                    // Đã bấm Save/Apply mà cấu hình SAI: Nút lỗi sai SÁNG LÊN để trợ giúp học tập
                    btnGuideErrors.style.display = 'flex';
                    btnGuideErrors.disabled = false;
                    btnGuideErrors.style.opacity = '1';
                    btnGuideErrors.style.cursor = 'pointer';
                    btnGuideErrors.style.background = '#fee2e2';
                    btnGuideErrors.style.color = '#ef4444';
                    btnGuideErrors.style.borderColor = '#fca5a5';
                    btnGuideErrors.style.boxShadow = '0 0 10px rgba(239, 68, 68, 0.4)';
                  } else {
                    btnGuideErrors.style.display = 'none';
                  }
                }

                // Nút Nộp bài MỜ/TẮT trong Hướng dẫn
                if (btnSubmitLab) {
                  btnSubmitLab.disabled = true;
                  btnSubmitLab.style.opacity = '0.5';
                  btnSubmitLab.style.cursor = 'not-allowed';
                  btnSubmitLab.style.animation = 'none';
                }
              }
            }
          }
        }
      }, 400);
    }

    // Show system ready after short delay
    setTimeout(() => {
      if (statusText) {
        statusText.textContent = _guestGuideMode
          ? 'Guest Guide Mode · Không lưu tiến độ'
          : 'System Ready';
      }
    }, 1200);

    // Tải thông tin người dùng hiện tại từ API để dùng cho Tracking
    fetchCurrentUser();
  }

  function redirectToLogin(errorCode) {
    const isLocalHost = ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname);
    if (isLocalHost) {
      window.location.replace('/api/index.php/dev/bypass?next=' + encodeURIComponent(window.location.origin + '/portal.html'));
    } else {
      const suffix = errorCode ? '?error=' + encodeURIComponent(errorCode) : '';
      window.location.replace('/login/index.html' + suffix);
    }
  }

  function renderUserProfile() {
    const section = document.getElementById('user-profile-section');
    if (!section) return;

    if (_guestGuideMode) {
      section.innerHTML = `
        <div class="auth-container">
          <div class="auth-user-info">
            <div class="auth-avatar">G</div>
            <div class="auth-details">
              <span class="auth-name">Khách</span>
              <span class="auth-role">Hướng dẫn ngoại tuyến · không lưu tiến độ</span>
            </div>
          </div>
        </div>
      `;
    } else if (_currentUser) {
      const initials = (_currentUser.name || 'K').substring(0, 2).toUpperCase();
      const roleLabel = _currentUser.role_name
        || ({ KTV: 'Kỹ thuật viên', ADMIN: 'Quản trị viên', DEV: 'Nhà phát triển' }[_currentUser.role])
        || _currentUser.job_title
        || 'Kỹ thuật viên';
      section.innerHTML = `
        <div class="auth-container">
          <div class="auth-user-info">
            <div class="auth-avatar">${initials}</div>
            <div class="auth-details">
              <span class="auth-name" title="${escapeHTML(_currentUser.name)}">${escapeHTML(_currentUser.name)}</span>
              <span class="auth-role" title="${escapeHTML(roleLabel)}">${escapeHTML(roleLabel)}</span>
            </div>
          </div>
          <button class="btn-auth btn-logout" id="btn-iam-logout" title="Đăng xuất">Đăng xuất</button>
        </div>
      `;
      const btnIamLogout = document.getElementById('btn-iam-logout');
      if (btnIamLogout) {
        btnIamLogout.addEventListener('click', function () {
          clearMeshClientState();
          fetch('/api/index.php/auth/logout', { method: 'POST', credentials: 'include' })
            .finally(function () {
              clearMeshClientState();
              window.location.href = '/login/index.html';
            });
        });
      }
    } else {
      section.innerHTML = `
        <div class="auth-container">
          <button class="btn-auth btn-login" id="btn-iam-login">Đăng nhập IAM</button>
        </div>
      `;
      const btnIamLogin = document.getElementById('btn-iam-login');
      if (btnIamLogin) {
        btnIamLogin.addEventListener('click', function () {
          redirectToLogin();
        });
      }
    }
  }

  // ── Fetch Current User (for Tracking) ───────────────────────────
  /**
   * Lấy thông tin user đang đăng nhập từ API auth/session.
   * Kết quả được cache vào _currentUser để dùng khi gửi Tracking API.
   * Nếu chưa đăng nhập, tự động chuyển hướng về trang login.
   */
  function applyCurrentUser(u) {
    _currentUser = u ? {
      technician_id: u.user_id || u.id || 'UNKNOWN',
      employee_id: u.employee_id || u.employeeId || '',
      name: u.displayName || u.display_name || u.email || 'KTV',
      email: u.email || '',
      role: String(u.role || 'KTV').toUpperCase(),
      role_name: u.roleName || u.role_name || '',
      is_admin: Boolean(u.isAdmin ?? u.is_admin ?? u.permissions?.admin),
      can_export_reports: Boolean(u.canExportReports ?? u.can_export_reports ?? u.permissions?.exportReports),
      manage_database: Boolean(u.permissions?.manageDatabase),
      permissions: u.permissions || null,
      job_title: u.job_title || u.jobTitle || ''
    } : null;
    _trackingLastAuthCheckAt = _currentUser ? Date.now() : 0;
    renderUserProfile();
    const btnMeshLab = document.getElementById('btn-mesh-lab');
    if (btnMeshLab) {
      const canAccessMeshLab = canUserAccessMeshLab(_currentUser);
      btnMeshLab.style.display = canAccessMeshLab ? '' : 'none';
      if (!btnMeshLab.dataset.freshResetBound) {
        btnMeshLab.dataset.freshResetBound = '1';
        btnMeshLab.addEventListener('click', function () {
          clearMeshLabWorkspaceStorageAndBackend(null);
        });
      }
    }
    return _currentUser;
  }

  function clearSimulatorSessionStorage(iframeWin) {
    try {
      const st = iframeWin && iframeWin.sessionStorage;
      if (!st) return;
      const keepKeys = new Set([
        'ktv_client_id',
        'ftc_consumed_iam_state'
      ]);
      const keysToRemove = [];
      for (let i = 0; i < st.length; i++) {
        const k = st.key(i);
        if (k && !keepKeys.has(k)) keysToRemove.push(k);
      }
      keysToRemove.forEach(function (k) { st.removeItem(k); });
    } catch (_) { }
  }

  function requestCurrentUserSession() {
    if (currentUserRequest) return currentUserRequest;
    currentUserRequest = fetchWithRetry('/api/index.php/auth/session', {
      credentials: 'include',
      cache: 'no-store'
    }, 10000, 2, { exponential: true, baseDelayMs: 500, retry500: true })
      .then(function (res) {
        if (res.ok) return res.json();
        return res.json().catch(function () { return {}; }).then(function (payload) {
          const error = new Error(`Không kiểm tra được phiên đăng nhập (HTTP ${res.status}).`);
          error.status = res.status;
          error.code = payload && payload.error ? payload.error.code : '';
          throw error;
        });
      })
      .then(function (data) {
        if (data && data.ktv_id) {
          applyServerKtvId(data.ktv_id);
        }
        const user = applyCurrentUser(data && data.user ? data.user : null);
        if (user) {
          markSessionHeartbeatSuccess();
          scheduleTrackingOutboxFlush();
        }
        return user;
      })
      .finally(function () {
        currentUserRequest = null;
      });
    return currentUserRequest;
  }

  function isDatabaseUnavailableForGuestMode(error) {
    if (error && error.code === 'db-connect-error') return Promise.resolve(true);
    if (databaseAvailabilityRequest) return databaseAvailabilityRequest;

    databaseAvailabilityRequest = fetch('/api/index.php/health', {
      credentials: 'omit',
      cache: 'no-store'
    })
      .then(function (response) {
        return response.json().catch(function () { return {}; }).then(function (payload) {
          return Boolean(payload && payload.error && payload.error.code === 'db-connect-error');
        });
      })
      .catch(function () {
        // A generic API/network failure must not silently become an auth bypass.
        return false;
      })
      .finally(function () {
        databaseAvailabilityRequest = null;
      });
    return databaseAvailabilityRequest;
  }

  function isLocalPortalHost() {
    if (typeof window === 'undefined' || !window.location) return false;
    const h = String(window.location.hostname || '').toLowerCase();
    return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]';
  }

  let _localGuestAuthClearPromise = null;
  function clearStaleLocalGuestAuthCookie() {
    if (!isLocalPortalHost() || typeof fetch !== 'function') return Promise.resolve();
    if (_localGuestAuthClearPromise) return _localGuestAuthClearPromise;
    _localGuestAuthClearPromise = fetch('/api/index.php/auth/logout', {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store'
    }).catch(function () { return null; });
    return _localGuestAuthClearPromise;
  }

  function activateGuestGuideMode() {
    if (_guestGuideMode) return;
    _guestGuideMode = true;
    _currentUser = null;
    if (sessionHeartbeatInterval) {
      clearInterval(sessionHeartbeatInterval);
      sessionHeartbeatInterval = null;
    }
    const btnMeshLab = document.getElementById('btn-mesh-lab');
    if (btnMeshLab) {
      btnMeshLab.style.display = 'none';
    }
    clearStaleLocalGuestAuthCookie();
    renderUserProfile();
    if (statusText) statusText.textContent = 'Guest Guide Mode · Không lưu tiến độ';
    loadStaticGuestGuideCatalog();
  }

  function enterGuestModeOrRedirect(error) {
    return isDatabaseUnavailableForGuestMode(error).then(function (databaseUnavailable) {
      if (databaseUnavailable) {
        activateGuestGuideMode();
        return null;
      }
      const code = error && error.code === 'auth/account-inactive'
        ? 'auth/account-inactive'
        : '';
      redirectToLogin(code);
      return null;
    });
  }

  function markSessionHeartbeatSuccess() {
    try {
      localStorage.setItem(SESSION_HEARTBEAT_LAST_SUCCESS_KEY, String(Date.now()));
    } catch (error) {
      console.debug('[Auth] Không thể chia sẻ thời điểm heartbeat giữa các tab.', error);
    }
  }

  function sessionHeartbeatDue() {
    try {
      const lastSuccess = Number(localStorage.getItem(SESSION_HEARTBEAT_LAST_SUCCESS_KEY) || 0);
      return !Number.isFinite(lastSuccess) || Date.now() - lastSuccess >= SESSION_HEARTBEAT_INTERVAL_MS;
    } catch (error) {
      return true;
    }
  }

  function claimSessionHeartbeatLease() {
    if (!sessionHeartbeatDue()) return false;
    try {
      const now = Date.now();
      const current = JSON.parse(localStorage.getItem(SESSION_HEARTBEAT_LEASE_KEY) || 'null');
      if (current?.owner !== sessionHeartbeatOwner && Number(current?.expiresAt) > now) return false;
      localStorage.setItem(SESSION_HEARTBEAT_LEASE_KEY, JSON.stringify({
        owner: sessionHeartbeatOwner,
        expiresAt: now + SESSION_HEARTBEAT_LEASE_MS
      }));
      return JSON.parse(localStorage.getItem(SESSION_HEARTBEAT_LEASE_KEY) || 'null')?.owner
        === sessionHeartbeatOwner;
    } catch (error) {
      return true;
    }
  }

  function releaseSessionHeartbeatLease() {
    try {
      const current = JSON.parse(localStorage.getItem(SESSION_HEARTBEAT_LEASE_KEY) || 'null');
      if (current?.owner === sessionHeartbeatOwner) localStorage.removeItem(SESSION_HEARTBEAT_LEASE_KEY);
    } catch (error) {
      // A short lease expiry remains the fallback when storage is unavailable.
    }
  }

  function refreshSessionHeartbeat() {
    if (document.visibilityState === 'hidden' || !_currentUser) return;
    if (!claimSessionHeartbeatLease()) return;
    requestCurrentUserSession().then(function (user) {
      if (!user && sessionHeartbeatInterval) {
        clearInterval(sessionHeartbeatInterval);
        sessionHeartbeatInterval = null;
      }
      if (!user && statusText) {
        statusText.textContent = 'Phiên đăng nhập đã hết hạn — vui lòng đăng nhập lại';
      }
    }).catch(function (error) {
      console.warn('[Auth] Chưa thể gia hạn phiên đăng nhập:', error);
    }).finally(function () {
      releaseSessionHeartbeatLease();
    });
  }

  function startSessionHeartbeat() {
    if (!sessionHeartbeatInterval) {
      sessionHeartbeatInterval = setInterval(refreshSessionHeartbeat, SESSION_HEARTBEAT_INTERVAL_MS);
    }
    if (document.body.dataset.sessionHeartbeatBound !== 'true') {
      document.body.dataset.sessionHeartbeatBound = 'true';
      window.addEventListener('focus', refreshSessionHeartbeat);
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible') refreshSessionHeartbeat();
      });
    }
  }

  function loadCatalogWithOfflineFallback() {
    return loadLearningCatalog().catch(function (error) {
      console.warn('[Catalog] Không thể tải danh sách bài luyện tập:', error);
      return isDatabaseUnavailableForGuestMode(error).then(function (databaseUnavailable) {
        if (databaseUnavailable) {
          activateGuestGuideMode();
          return;
        }
        reportPortalClientError(
          (error && error.name === 'AbortError') ? 'api_timeout' : 'api_error',
          {
            path: '/api/index.php/learning/catalog',
            http_status: error && typeof error.status === 'number' ? error.status : null,
            reason: (error && error.message) ? error.message : 'catalog_load_failed'
          }
        );
        _catalogDeviceIds = new Set();
        _catalogLabIds = new Set();
        _catalogLabNames = new Map();
        _catalogLabOrder = new Map();
        currentDeviceId = null;
        populateDeviceDropdown([]);
        const errorState = document.createElement('div');
        errorState.className = 'empty-state';
        errorState.appendChild(createSidebarEmptyFoxElement());
        const message = document.createElement('p');
        message.textContent = 'Không thể tải danh sách bài luyện tập đang hoạt động.';
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'btn btn-secondary';
        retry.textContent = 'Thử lại';
        retry.addEventListener('click', function () {
          retry.disabled = true;
          retry.textContent = 'Đang tải...';
          loadCatalogWithOfflineFallback();
        });
        const reloadPageBtn = document.createElement('button');
        reloadPageBtn.type = 'button';
        reloadPageBtn.className = 'nav-f5-reload-btn';
        reloadPageBtn.textContent = '🔄 Bấm F5';
        reloadPageBtn.addEventListener('click', function () {
          if (window.location && typeof window.location.reload === 'function') window.location.reload();
        });
        const actionWrap = document.createElement('div');
        actionWrap.className = 'nav-f5-actions';
        actionWrap.append(retry, reloadPageBtn);
        errorState.append(message, actionWrap);
        if (deviceSelect) {
          const errOpt = document.createElement('option');
          errOpt.textContent = 'Chưa tải được danh mục thiết bị';
          deviceSelect.replaceChildren(errOpt);
          deviceSelect.disabled = true;
        }
        if (appliedTopicSelect) {
          const appliedErrOpt = document.createElement('option');
          appliedErrOpt.textContent = 'Chưa tải được chuyên đề';
          appliedTopicSelect.replaceChildren(appliedErrOpt);
          appliedTopicSelect.disabled = true;
        }
        navList.replaceChildren(errorState);
        showHero();
        setBreadcrumb(['Chưa tải được danh mục']);
      });
    });
  }

  function fetchCurrentUser() {
    // Fire catalog fetch concurrently with /auth/session to save 1 full RTT on boot.
    startLearningCatalogPrefetch();
    return requestCurrentUserSession()
      .then(function (user) {
        if (!user) {
          _catalogPrefetchPromise = null;
          return enterGuestModeOrRedirect();
        }
        const canViewAdminDashboard = Boolean(
          user && (user.is_admin || user.permissions?.admin || user.permissions?.viewDashboard)
        );
        if (canViewAdminDashboard) {
          const btnDashboard = document.getElementById('btn-dashboard');
          if (btnDashboard) {
            btnDashboard.style.display = '';
            btnDashboard.onclick = function () {
              window.location.href = '/dashboard-authen/';
            };
          }
        }
        const canAccessMeshLab = canUserAccessMeshLab(user);
        const btnMeshLab = document.getElementById('btn-mesh-lab');
        if (btnMeshLab) {
          btnMeshLab.style.display = canAccessMeshLab ? '' : 'none';
        }
        startSessionHeartbeat();
        return Promise.all([
          loadCatalogWithOfflineFallback(),
          canAccessMeshLab ? preloadMeshLabGrants() : Promise.resolve({})
        ]).then(function () {
          return _guestGuideMode ? null : user;
        });
      })
      .catch(function (error) {
        console.warn('[Tracking] Không thể lấy thông tin user từ API:', error);
        // Only an explicit 401/403 means "not signed in". Network errors, timeouts
        // and 5xx must not eject a user who may hold a valid session.
        if (error && (error.status === 401 || error.status === 403)) {
          return enterGuestModeOrRedirect(error);
        }
        return isDatabaseUnavailableForGuestMode(error).then(function (databaseUnavailable) {
          if (databaseUnavailable) {
            activateGuestGuideMode();
            return null;
          }
          reportPortalClientError(
            (error && error.name === 'AbortError') ? 'api_timeout' : 'api_error',
            {
              path: '/api/index.php/auth/session',
              http_status: error && typeof error.status === 'number' ? error.status : null,
              reason: (error && error.message) ? error.message : 'auth_session_failed'
            }
          );
          showSessionCheckError(error);
          return null;
        });
      });
  }

  function showSessionCheckError(error) {
    if (statusText) statusText.textContent = 'Không kiểm tra được phiên đăng nhập';
    const section = document.getElementById('user-profile-section');
    if (!section) return;
    const box = document.createElement('div');
    box.className = 'auth-container';
    box.setAttribute('role', 'alert');
    const text = document.createElement('span');
    text.className = 'auth-role';
    const status = error && error.status ? ` (HTTP ${error.status})` : '';
    text.textContent = `Không kết nối được máy chủ${status}. Bạn vẫn đang đăng nhập.`;
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'btn-auth btn-login';
    retry.textContent = 'Thử lại';
    retry.addEventListener('click', function () {
      retry.disabled = true;
      retry.textContent = 'Đang thử...';
      fetchCurrentUser();
    });
    box.append(text, retry);
    section.replaceChildren(box);
    if (deviceSelect) {
      const errOpt = document.createElement('option');
      errOpt.textContent = 'Chưa kiểm tra được phiên đăng nhập';
      deviceSelect.replaceChildren(errOpt);
      deviceSelect.disabled = true;
    }
    if (appliedTopicSelect) {
      const appliedErrOpt = document.createElement('option');
      appliedErrOpt.textContent = 'Chưa kiểm tra được phiên đăng nhập';
      appliedTopicSelect.replaceChildren(appliedErrOpt);
      appliedTopicSelect.disabled = true;
    }
    if (navList) {
      const navBox = document.createElement('div');
      navBox.className = 'empty-state';
      navBox.appendChild(createSidebarEmptyFoxElement());
      const navMsg = document.createElement('p');
      navMsg.textContent = `Không kết nối được máy chủ${status}. Bấm Thử lại để nạp danh sách bài học.`;
      const navRetry = document.createElement('button');
      navRetry.type = 'button';
      navRetry.className = 'btn btn-secondary';
      navRetry.textContent = 'Thử lại';
      navRetry.addEventListener('click', function () {
        navRetry.disabled = true;
        navRetry.textContent = 'Đang thử...';
        fetchCurrentUser();
      });
      const navReloadBtn = document.createElement('button');
      navReloadBtn.type = 'button';
      navReloadBtn.className = 'nav-f5-reload-btn';
      navReloadBtn.textContent = '🔄 Bấm F5';
      navReloadBtn.addEventListener('click', function () {
        if (window.location && typeof window.location.reload === 'function') window.location.reload();
      });
      const navActions = document.createElement('div');
      navActions.className = 'nav-f5-actions';
      navActions.append(navRetry, navReloadBtn);
      navBox.append(navMsg, navActions);
      navList.replaceChildren(navBox);
    }
  }

  // ── Device Selection ─────────────────────────────────────────────
  function selectDevice(deviceId, targetLabId = null, autoMode = null) {

    const normDevId = normalizeDeviceId(deviceId);
    if (!_catalogDeviceIds.has(normDevId)) return;

    const device = DEVICES.find(d => normalizeDeviceId(d.id) === normDevId);
    if (!device) return;

    _activeFrameLoadToken += 1;
    if (_activeFrameTimeoutId) {
      clearTimeout(_activeFrameTimeoutId);
      _activeFrameTimeoutId = null;
    }
    currentDeviceId = device.id;
    currentLessonId = null;
    window._sessionRuleCache = {};
    window._sessionRuleCacheScope = null;
    window._hasClickedSaveInGuide = false;
    window._hasSuccHintStored = false;
    resetDeviceSession(device.id);

    // Sync dropdown
    if (deviceSelect) deviceSelect.value = device.id;
    syncDeviceSelectPromptState(false);

    // Collect all active lessons of this device to support deep-linking into either
    // standard device configuration or applied/Mesh lessons.
    const allAllowedLessons = getAllowedLessonsForDevice(device, 'all');

    let chosenLesson = null;
    if (targetLabId) {
      const normTarget = normalizeLabId(targetLabId);
      chosenLesson = allAllowedLessons.find(l => {
        const lid = normalizeLabId(l.id);
        return lid === normTarget
          || lid.replace(/^lab_/i, '') === normTarget.replace(/^lab_/i, '')
          || lid.endsWith(normTarget)
          || normTarget.endsWith(lid);
      });
    }
    if (chosenLesson && isAppliedLesson(chosenLesson)) {
      syncMenuSectionUi('applied', getLessonAppliedTopic(chosenLesson));
    } else {
      syncMenuSectionUi('device');
      if (!chosenLesson) {
        const deviceOnlyLessons = allAllowedLessons.filter(l => !isAppliedLesson(l));
        chosenLesson = deviceOnlyLessons[0] || null;
      }
    }

    // Render nav list for the resolved menu section
    renderNavList(device);
    if (chosenLesson) {
      const lessonItem = navList.querySelector(`[data-lesson-id="${chosenLesson.id}"]`) || navList.querySelector('.nav-item');
      selectLesson(device, chosenLesson, lessonItem);
      if (lessonItem && typeof lessonItem.scrollIntoView === 'function') {
        lessonItem.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      if (autoMode === 'practice' && btnPrac) {
        setTimeout(() => btnPrac.click(), 100);
      } else if (autoMode === 'guide' && btnGuide) {
        setTimeout(() => btnGuide.click(), 100);
      }
    } else {
      showHero();
      setBreadcrumb([device.name]);
    }
  }

  // ── Render Nav ───────────────────────────────────────────────────
  function renderAppliedNavList(topicKey) {
    navList.innerHTML = '';
    const resolvedTopic = String(topicKey || currentAppliedTopic || 'mesh').trim().toLowerCase();
    const meta = getAppliedTopicMeta(resolvedTopic);
    const entries = getVisibleAppliedEntries(resolvedTopic);

    if (!entries.length) {
      const emptyBox = document.createElement('div');
      emptyBox.className = 'empty-state';
      emptyBox.innerHTML = `${buildSidebarEmptyFoxHtml()}<p>Chưa có bài học vận dụng đang hoạt động trong chuyên đề này.</p>`;
      const switchBtn = document.createElement('button');
      switchBtn.type = 'button';
      switchBtn.className = 'nav-quick-switch-btn';
      switchBtn.textContent = '🛠️ Về Cấu hình thiết bị';
      switchBtn.addEventListener('click', () => switchMenuSection('device'));
      emptyBox.appendChild(switchBtn);
      navList.appendChild(emptyBox);
      return;
    }

    const catTitle = document.createElement('div');
    catTitle.className = 'nav-category-title';
    catTitle.textContent = `${meta.categoryHeading} (${entries.length})`;
    navList.appendChild(catTitle);

    entries.forEach((entry, idx) => {
      const item = document.createElement('div');
      item.className = 'nav-item nav-item-applied';
      item.dataset.lessonId = entry.lesson.id;
      item.dataset.deviceId = entry.device.id;

      const fullTitle = entry.lesson.displayTitle || entry.lesson.title || entry.lesson.id;
      const shortLabel = getAppliedNavShortLabel(entry.lesson, entry.device);
      const badge = getAppliedNavBadge(entry.lesson, resolvedTopic);

      const numSpan = document.createElement('span');
      numSpan.className = 'nav-num';
      numSpan.textContent = `Bài ${idx + 1}`;

      const labelSpan = document.createElement('span');
      labelSpan.className = 'nav-label';
      labelSpan.title = fullTitle;
      labelSpan.textContent = shortLabel;

      const badgeSpan = document.createElement('span');
      badgeSpan.className = 'nav-applied-badge';
      badgeSpan.textContent = badge;

      item.append(numSpan, labelSpan, badgeSpan);
      item.addEventListener('click', () => {
        if (!confirmLeavePracticeSession()) return;
        if (practiceScreen && practiceScreen.classList.contains('visible')) {
          backToLesson();
        }
        selectLesson(entry.device, entry.lesson, item);
      });
      navList.appendChild(item);
    });
  }

  function renderNavList(device) {
    if (currentMenuSection === 'applied') {
      renderAppliedNavList(currentAppliedTopic);
      return;
    }
    navList.innerHTML = '';

    if (!device || !device.categories || device.categories.length === 0) {
      navList.innerHTML = `
        <div class="empty-state">
          ${buildSidebarEmptyFoxHtml()}
          <p>Chưa có bài học nào<br>cho thiết bị này.</p>
        </div>`;
      return;
    }

    let renderedConfigCount = 0;
    let hasAppliedForDevice = false;

    device.categories.forEach(cat => {
      const activeLessons = (cat.lessons || []).filter(lesson => {
        const normLab = normalizeLabId(lesson.id);
        return _catalogLabIds.has(normLab);
      });
      if (activeLessons.some(isAppliedLesson)) {
        hasAppliedForDevice = true;
      }
      const lessons = activeLessons.filter(lesson => !isAppliedLesson(lesson))
        .sort((left, right) => (_catalogLabOrder.get(normalizeLabId(left.id)) ?? Number.MAX_SAFE_INTEGER)
          - (_catalogLabOrder.get(normalizeLabId(right.id)) ?? Number.MAX_SAFE_INTEGER));
      if (!lessons.length) return;
      renderedConfigCount += lessons.length;

      // Category title
      const catTitle = document.createElement('div');
      catTitle.className = 'nav-category-title';
      catTitle.textContent = (cat.title === 'HỌC TẬP' ? 'CẤU HÌNH THIẾT BỊ' : cat.title);
      navList.appendChild(catTitle);

      // Lessons
      lessons.forEach((lesson, idx) => {
        const item = document.createElement('div');
        item.className = 'nav-item';
        item.dataset.lessonId = lesson.id;

        // Parse "Bài X - " for the number
        const shownTitle = lesson.displayTitle || lesson.title;
        const match = shownTitle.match(/^(Bài\s*\d+)\s*[-—]\s*(.+)$/i);
        const numPart = match ? match[1] : `${idx + 1}`;
        const labelPart = match ? match[2] : shownTitle;

        item.innerHTML = `
          <span class="nav-num">${numPart}</span>
          <span class="nav-label" title="${escapeHTML(shownTitle)}">- ${escapeHTML(labelPart)}</span>`;

        item.addEventListener('click', () => {
          if (!confirmLeavePracticeSession()) return;
          if (practiceScreen && practiceScreen.classList.contains('visible')) {
            backToLesson();
          }
          selectLesson(device, lesson, item);
        });
        navList.appendChild(item);
      });
    });

    if (renderedConfigCount === 0) {
      const emptyBox = document.createElement('div');
      emptyBox.className = 'empty-state';
      emptyBox.innerHTML = `${buildSidebarEmptyFoxHtml()}<p>Thiết bị này chưa có bài cấu hình đơn lẻ.</p>`;
      if (hasAppliedForDevice) {
        const switchBtn = document.createElement('button');
        switchBtn.type = 'button';
        switchBtn.className = 'nav-quick-switch-btn';
        switchBtn.textContent = '🕸️ Mở Bài học vận dụng';
        switchBtn.addEventListener('click', () => switchMenuSection('applied', 'mesh'));
        emptyBox.appendChild(switchBtn);
      }
      navList.appendChild(emptyBox);
    }
  }

  // ── Lesson Selection ─────────────────────────────────────────────
  function selectLesson(device, lesson, itemEl) {
    _activeFrameLoadToken += 1;
    if (_activeFrameTimeoutId) {
      clearTimeout(_activeFrameTimeoutId);
      _activeFrameTimeoutId = null;
    }
    if (device && device.id) {
      currentDeviceId = device.id;
      if (deviceSelect && deviceSelect.value !== device.id) {
        deviceSelect.value = device.id;
      }
      syncDeviceSelectPromptState(false);
    }
    const lessonIsApplied = isAppliedLesson(lesson);
    const targetSection = lessonIsApplied ? 'applied' : 'device';
    const targetTopic = lessonIsApplied ? getLessonAppliedTopic(lesson) : null;
    if (currentMenuSection !== targetSection || (lessonIsApplied && targetTopic && currentAppliedTopic !== targetTopic)) {
      syncMenuSectionUi(targetSection, targetTopic);
      renderNavList(device);
    } else if (navList && !navList.querySelector(`[data-lesson-id="${lesson.id}"]`)) {
      renderNavList(device);
    }
    const resolvedItemEl = itemEl && navList && navList.contains(itemEl)
      ? itemEl
      : (navList ? navList.querySelector(`[data-lesson-id="${lesson.id}"]`) : null);

    currentLessonId = lesson.id;
    window._sessionRuleCache = {};
    window._sessionRuleCacheScope = null;
    window._hasClickedSaveInGuide = false;
    window._hasSuccHintStored = false;
    window._ftc2gSaved = false;
    resetDeviceSession(device.id);

    // Update nav active state
    if (navList) {
      navList.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
    }
    if (resolvedItemEl) resolvedItemEl.classList.add('active');

    // Breadcrumb
    if (lessonIsApplied) {
      const topicMeta = getAppliedTopicMeta(getLessonAppliedTopic(lesson));
      setBreadcrumb(['Bài học vận dụng', topicMeta.navTitle, getAppliedNavShortLabel(lesson, device)]);
    } else {
      setBreadcrumb([device.name, 'Cấu hình thiết bị', lesson.displayTitle || lesson.title]);
    }

    // Render lesson card
    renderLessonCard(lesson, device);

    // Switch view to show lesson card
    showLesson();
  }

  // ── Render Lesson Card ───────────────────────────────────────────
  const LESSON_DIAGRAM_HASHES = {
    'assets/mesh_ax3000cv2_pair_diagram.jpg': '/assets/mesh_ax3000cv2_pair_diagram.jpg?v=5e330828098037dd',
    'assets/mesh_ax3000hv2_cv2_diagram.jpg': '/assets/mesh_ax3000hv2_cv2_diagram.jpg?v=416b064ea73cadc2',
    'assets/mesh_ax3000hv2_ap_ax3000s_diagram.jpg': '/assets/mesh_ax3000hv2_ap_ax3000s_diagram.jpg?v=634274b5bee3f1d4',
    'assets/mesh_be12000_be15000_diagram.jpg': '/assets/mesh_be12000_be15000_diagram.jpg?v=bc2ea4a59d17a1c1',
    'assets/mesh_ont_be6500c_ap_be6500c_diagram.jpg': '/assets/mesh_ont_be6500c_ap_be6500c_diagram.jpg?v=b687cd02e52e9d22',
    'assets/mesh_ax3000s_ap_diagram.jpg': '/assets/mesh_ax3000s_ap_diagram.jpg?v=a77e7a0c950b3d83',
    'assets/mesh_ax3000gzv3_cv2_diagram.jpg': '/assets/mesh_ax3000gzv3_cv2_diagram.jpg?v=2006d6a7d8f836bf',
  };

  function formatLessonInstructionHtml(instr) {
    let renderedInstr = String(instr || '');
    Object.keys(LESSON_DIAGRAM_HASHES).forEach(relPath => {
      const versionedUrl = LESSON_DIAGRAM_HASHES[relPath];
      renderedInstr = renderedInstr.split('/' + relPath + '?v=1').join(versionedUrl);
      renderedInstr = renderedInstr.split(relPath + '?v=1').join(versionedUrl);
    });
    return renderedInstr;
  }

  function appendLessonInstructions(containerEl, instructions) {
    instructions.forEach(instr => {
      const div = document.createElement('div');
      div.className = 'instruction-item';
      div.innerHTML = formatLessonInstructionHtml(instr);
      if (typeof div.querySelectorAll === 'function') {
        div.querySelectorAll('img').forEach(img => {
          img.addEventListener('error', () => {
            if (img.dataset && img.dataset.ftcImgRetried) return;
            if (img.dataset) img.dataset.ftcImgRetried = '1';
            const rawSrc = img.getAttribute('src') || '';
            if (!rawSrc) return;
            const sep = rawSrc.includes('?') ? '&' : '?';
            img.setAttribute('src', rawSrc + sep + '_r=' + Date.now());
          }, { once: true });
        });
      }
      containerEl.appendChild(div);
    });
  }

  function renderLessonCard(lesson, explicitDevice) {
    const shownTitle = lesson.displayTitle || lesson.title;
    lcTitle.textContent = shownTitle.toUpperCase();
    lcSubtitle.textContent = lesson.subtitle || '';

    // Build instruction list
    lcInstr.innerHTML = '';
    appendLessonInstructions(lcInstr, Array.isArray(lesson.instructions) ? lesson.instructions : []);

    const device = explicitDevice || DEVICES.find(d => d.id === currentDeviceId);
    if (device && device.id) {
      currentDeviceId = device.id;
    }


    if (btnGuide) btnGuide.style.display = '';
    if (btnPrac) {
      btnPrac.textContent = 'Thực hành';
      btnPrac.className = 'btn-guide teal';
    }

    function buildLessonLaunchUrl(modeName, grantToken) {
      if (lesson && lesson.isMeshTopologyLab) {
        const baseMeshUrl = lesson.meshPracticeUrl
          || ('/mesh-lab.html?embed=1&lab=' + encodeURIComponent(lesson.id)
              + '&device=' + encodeURIComponent(device.id)
              + '&scenario=' + encodeURIComponent(lesson.meshLabScenario || 'p3_mesh_ax3000cv2'));
        const ktv = getKtvClientId();
        const grant = String(grantToken || _meshGrantsByLab[lesson.id] || '').trim();
        let fullUrl = baseMeshUrl + (baseMeshUrl.includes('?') ? '&' : '?') + 'mode=' + encodeURIComponent(modeName);
        if (ktv) fullUrl += '&_ktv=' + encodeURIComponent(ktv);
        if (grant) fullUrl += '&grant=' + encodeURIComponent(grant);
        return fullUrl + '&_t=' + Date.now();
      }
      return device.loginUrl + (device.loginUrl.includes('?') ? '&' : '?') + 'lab=' + encodeURIComponent(lesson.id) + '&mode=' + encodeURIComponent(modeName) + '&_t=' + Date.now();
    }

    function launchLessonInMode(modeName, modeLabel, enableGuide) {
      if (!device) return;
      currentDeviceId = device.id;
      currentLessonId = lesson.id;
      currentMode = modeName;
      if (lesson && lesson.isMeshTopologyLab && _guestGuideMode && isLocalPortalHost()) {
        clearStaleLocalGuestAuthCookie().then(function () {
          openInFrame(device, lesson, buildLessonLaunchUrl(modeName), modeLabel, enableGuide);
        });
        return;
      }
      openInFrame(device, lesson, buildLessonLaunchUrl(modeName), modeLabel, enableGuide);
    }

    // 💡 Hướng dẫn — mở giao diện thiết bị và BẬT POPUP HƯỚNG DẪN TỪNG BƯỚC
    btnGuide.onclick = () => {
      if (!_currentUser && !_guestGuideMode) {
        redirectToLogin();
        return;
      }
      launchLessonInMode('guide', '💡 Hướng dẫn', true);
    };

    // ⚡ Thực hành — mở trang login của thiết bị và TẮT POPUP (bắt buộc học viên login vào)
    btnPrac.onclick = () => {
      if (!_currentUser && !_guestGuideMode) {
        redirectToLogin();
        return;
      }
      launchLessonInMode('practice', '⚡ Thực hành', false);
    };
  }

  // ── Open In Frame ────────────────────────────────────────────────
  function openInFrame(device, lesson, url, modeLabel, enableGuide) {
    if (!device || !url) return;

    const frameLoadToken = ++_activeFrameLoadToken;
    if (_activeFrameTimeoutId) {
      clearTimeout(_activeFrameTimeoutId);
      _activeFrameTimeoutId = null;
    }
    currentDeviceId = device.id;
    if (lesson && lesson.id) {
      currentLessonId = lesson.id;
    }
    if (deviceSelect && deviceSelect.value !== device.id) {
      deviceSelect.value = device.id;
    }
    currentIframeUrl = url;
    currentMode = enableGuide ? 'guide' : 'practice';

    // Thiết lập cookie current_sim cho Master Dispatcher
    const simId = device.folder || ('sim_' + device.id);
    document.cookie = 'current_sim=' + simId + ';path=/;SameSite=Lax';

    // Update practice topbar info
    if (practiceModeLabel) {
      practiceModeLabel.textContent = modeLabel + ':';
      practiceModeLabel.className = 'practice-badge ' + (enableGuide ? 'guide' : 'practice');
    }
    if (practiceLessonTitle) practiceLessonTitle.textContent = lesson.displayTitle || lesson.title;

    const isMeshLab = Boolean(lesson && lesson.isMeshTopologyLab);
    if (practiceScreen) {
      practiceScreen.classList.toggle('mesh-lab-active', isMeshLab);
    }
    document.body.classList.toggle('mesh-lab-active', isMeshLab);
    syncPortalViewportForMeshLab(isMeshLab);


    // Always hide server warning banner
    if (serverWarning) {
      serverWarning.style.display = 'none';
    }

    const popups = getLessonPopups(device.id, lesson);

    // Save popups to localStorage
    if (enableGuide && popups && popups.length > 0) {
      localStorage.setItem('ftc_guide_popups', JSON.stringify(popups));
      localStorage.setItem('ftc_guide_enabled', '1');
    } else {
      localStorage.setItem('ftc_guide_enabled', '0');
      localStorage.removeItem('ftc_guide_popups');
    }

    // Reset session storage & local storage chống lưu cache các phiên trước cho 3 thiết bị mới và thiết bị cũ
    try {
      localStorage.removeItem('BE12000_state');
      localStorage.removeItem('labStartTime');
      localStorage.removeItem('labStartSession');
      sessionStorage.removeItem('BE12000_session');
      sessionStorage.removeItem('BE12000_loginToken');
      sessionStorage.removeItem('sid');
      sessionStorage.removeItem('be6500c_sid');
      sessionStorage.removeItem('tech_support_sid');
      sessionStorage.removeItem('ftc_ac1000f_wan_PPPUsername');
      sessionStorage.removeItem('ftc_ac1000f_wan_PPPPassword');
      localStorage.removeItem('ftc_sim_wifi24');
      localStorage.removeItem('ftc_sim_wifi5g');
      if (deviceIframe && deviceIframe.contentWindow) {
        clearSimulatorSessionStorage(deviceIframe.contentWindow);
      }
    } catch (e) { }

    // Lưu lesson hiện tại để dùng cho clearFields
    _currentLesson = lesson;
    window._currentLesson = lesson;

    // Reset cờ theo dõi click Save cho phiên hướng dẫn mới
    window._hasClickedSaveInGuide = false;
    window._hasSuccHintStored = false;
    window._hv2MeshStep1Saved = false;
    window._sApMeshStep1Saved = false;
    window._cv2MeshStep1Saved = false;
    window._sMeshStep1Saved = false;
    window._gzv3MeshOnConfirmed = false;
    window._gzv3MeshStep1Saved = false;
    window._be12kMeshOnConfirmed = false;
    window._be12kMeshStep1Saved = false;
    window._be12kWanStep2Saved = false;
    window._be12kWifiStep2Saved = false;
    window._be6500cWanStep2Saved = false;
    window._be6500cWifiStep2Saved = false;
    window._hv2WanStep2Saved = false;
    window._cv2WanStep2Saved = false;
    window._sWanStep2Saved = false;
    window._gzv3WanStep2Saved = false;
    window._gzv3WifiStep2Saved = false;
    window._sWifi2gSaved = false;
    window._sWifi5gSaved = false;
    window._ftcWifiStep2Saved = false;
    window._ftcTopoChecked = false;
    window.__lastGrading4Step = null;

    // ── Ghi nhận thời điểm BẮT ĐẦU phiên thực hành (Tracking) ──
    const targetDevId = (device && device.id) ? device.id : currentDeviceId;
    const targetLabId = (lesson && lesson.id) ? lesson.id : currentLessonId;
    window._sessionRuleCache = {};
    window._sessionRuleCacheScope = `${targetDevId}:${targetLabId}`;
    const attemptId = crypto.randomUUID ? crypto.randomUUID() : ('attempt-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10));
    window._ftcCurrentAttemptId = attemptId;
    window._ftcMkKhoState = null;
    _trackingSession = {
      device: device,
      lesson: lesson,
      mode: enableGuide ? 'Hướng dẫn' : 'Thực hành',
      startedAt: new Date().toISOString(),
      submissionId: attemptId,
      attemptId: attemptId,
      interactedRules: {},
      lastSavedAt: 0,
      savedAttemptId: null,
      ruleCache: {},
      cachedUnexpectedErrors: [],
      activeUnexpectedErrors: {}
    };
    const sessionToReserve = _trackingSession;
    _trackingSession.startSettled = sessionToReserve.mode !== 'Thực hành';
    _trackingSession.startPromise = sessionToReserve.mode === 'Thực hành'
      ? reserveTrackingTimerStart(sessionToReserve)
        .finally(function () { sessionToReserve.startSettled = true; })
      : Promise.resolve(true);
    _lastTrackingPayload = null;

    // ── Khởi động đồng hồ realtime trên toolbar ──
    startPracticeTimer();

    // Reset iframe loading state
    resetIframeLoadingState();
    _iframeSlowRetryCount = 0;
    _unexpectedBlankRecoverCount = 0;
    _iframeRetryUrl = url;
    _iframeRetrySimId = simId;
    _iframeRetryDeviceId = device.id;
    iframeLoading.classList.remove('hidden');
    clearDeviceIframeToBlank();
    if (window._iframeLoadingTimeout) {
      clearTimeout(window._iframeLoadingTimeout);
      window._iframeLoadingTimeout = null;
    }

    // Thiết lập trạng thái ban đầu cho nút Nộp bài và nút Lỗi sai
    const noConfigInit = isNoConfigDevice();
    if (btnSubmitLab) {
      if (currentMode === 'practice' || noConfigInit) {
        btnSubmitLab.disabled = false;
        btnSubmitLab.style.opacity = '1';
        btnSubmitLab.style.cursor = 'pointer';
        btnSubmitLab.style.animation = 'submitBtnPulse 2.5s infinite';
      } else {
        btnSubmitLab.disabled = true;
        btnSubmitLab.style.opacity = '0.5';
        btnSubmitLab.style.cursor = 'not-allowed';
        btnSubmitLab.style.animation = 'none';
      }
    }
    const btnGuideErrorsInit = document.getElementById('btn-guide-errors');
    if (btnGuideErrorsInit) {
      btnGuideErrorsInit.style.display = 'none';
    }
    window._hasClickedSaveInGuide = false;
    window._hasSuccHintStored = false;
    const resetPromise = resetDeviceSession(currentDeviceId);

    // Switch to practice screen
    showPractice();

    if (currentMode === 'practice') {
      showPracticeBubble(lesson);
    } else {
      hidePracticeBubble();
    }

    // Load URL into iframe
    Promise.resolve(resetPromise).then(resetSucceeded => {
      if (frameLoadToken !== _activeFrameLoadToken || currentDeviceId !== device.id) return;
      const requiresVerifiedReset = normalizeDeviceId(currentDeviceId) === 'ax3000gz_v2' || normalizeDeviceId(currentDeviceId) === 'ac1000z';
      if (requiresVerifiedReset && resetSucceeded !== true) {
        resetIframeLoadingState();
      iframeLoading.classList.add('hidden');
        stopPracticeTimer();
        if (btnSubmitLab) btnSubmitLab.disabled = true;
        if (serverWarning) {
          const warningText = serverWarning.querySelector('#server-warning-text');
          if (warningText) {
            const devLabel = normalizeDeviceId(currentDeviceId) === 'ac1000z' ? 'AC1000Z' : 'AX3000GZ V2';
            warningText.textContent = `Không thể khởi tạo phiên ${devLabel} mới. Vui lòng quay lại và thử lại.`;
          }
          serverWarning.style.display = 'flex';
        }
        return;
      }

      if (window._iframeLoadingTimeout) {
        clearTimeout(window._iframeLoadingTimeout);
      }
      window._iframeLoadingTimeout = setTimeout(function () {
        if (iframeLoading && !iframeLoading.classList.contains('hidden')) {
          handleIframeSlowTimeout();
          /* slow-load handled by handleIframeSlowTimeout */
        }
      }, 8000);

      _activeFrameTimeoutId = setTimeout(() => {
        if (frameLoadToken !== _activeFrameLoadToken || currentDeviceId !== device.id) return;
        navigateDeviceIframeTarget(url, simId);
      }, 80);
    }).catch(function (error) {
      if (frameLoadToken !== _activeFrameLoadToken || currentDeviceId !== device.id) return;
      console.warn('[Iframe] Lỗi khi reset phiên trước khi nạp iframe:', error);
      if (window._iframeLoadingTimeout) {
        clearTimeout(window._iframeLoadingTimeout);
      }
      window._iframeLoadingTimeout = setTimeout(function () {
        if (iframeLoading && !iframeLoading.classList.contains('hidden')) {
          handleIframeSlowTimeout();
        }
      }, 8000);
      _activeFrameTimeoutId = setTimeout(() => {
        if (frameLoadToken !== _activeFrameLoadToken || currentDeviceId !== device.id) return;
        navigateDeviceIframeTarget(url, simId);
      }, 80);
    });
  }

  // ── In-App Browser Back History (Hero <-> Lesson <-> Practice) ───
  let _applyingPortalPopstate = false;
  let _portalHistorySeq = 0;
  let _lastPortalHistoryState = null;

  function buildPortalHistoryState(view, deviceId, lessonId) {
    _portalHistorySeq += 1;
    if (view === 'hero') {
      return { _ftcPortalNav: true, view: 'hero', deviceId: null, lessonId: null, seq: _portalHistorySeq };
    }
    return {
      _ftcPortalNav: true,
      view: view,
      deviceId: deviceId || currentDeviceId || null,
      lessonId: lessonId || currentLessonId || null,
      seq: _portalHistorySeq
    };
  }

  function samePortalHistoryContent(a, b) {
    return Boolean(
      a && b && a._ftcPortalNav && b._ftcPortalNav &&
      a.view === b.view &&
      a.deviceId === b.deviceId &&
      a.lessonId === b.lessonId
    );
  }

  function syncPortalHistory(view, mode) {
    if (_applyingPortalPopstate) return;
    try {
      const hist = typeof window !== 'undefined' ? window.history : null;
      if (!hist) return;
      const curState = hist.state;
      const candidate = buildPortalHistoryState(view, currentDeviceId, currentLessonId);
      const targetUrl = (typeof window !== 'undefined' && window.location && window.location.href)
        ? window.location.href
        : undefined;
      if (mode === 'replace' || samePortalHistoryContent(curState, candidate)) {
        if (curState && typeof curState.seq === 'number' && samePortalHistoryContent(curState, candidate)) {
          candidate.seq = curState.seq;
        }
        if (typeof hist.replaceState === 'function') {
          hist.replaceState(candidate, '', targetUrl);
          _lastPortalHistoryState = candidate;
        }
        return;
      }
      if (
        mode === 'replace-from-practice' &&
        curState && curState._ftcPortalNav &&
        curState.view === 'practice' &&
        typeof hist.replaceState === 'function'
      ) {
        hist.replaceState(candidate, '', targetUrl);
        _lastPortalHistoryState = candidate;
        return;
      }
      if (typeof hist.pushState === 'function') {
        hist.pushState(candidate, '', targetUrl);
        _lastPortalHistoryState = candidate;
      }
    } catch (_) { }
  }

  function restorePortalLessonFromHistory(targetDeviceId, targetLessonId) {
    if (typeof DEVICES === 'undefined' || !Array.isArray(DEVICES)) {
      showLesson();
      return;
    }
    const desiredDevId = targetDeviceId || currentDeviceId;
    const normDev = desiredDevId ? normalizeDeviceId(desiredDevId) : '';
    const device = normDev ? DEVICES.find(d => normalizeDeviceId(d.id) === normDev) : null;
    if (!device) {
      showLesson();
      return;
    }
    const desiredLabId = targetLessonId || currentLessonId;
    const normLab = desiredLabId ? normalizeLabId(desiredLabId) : '';
    let foundLesson = null;
    for (const cat of (device.categories || [])) {
      const hit = (cat.lessons || []).find(l => normalizeLabId(l.id) === normLab || l.id === desiredLabId);
      if (hit) { foundLesson = hit; break; }
    }
    if (typeof isAppliedLesson === 'function' && typeof syncMenuSectionUi === 'function' && foundLesson) {
      const targetSec = isAppliedLesson(foundLesson) ? 'applied' : 'device';
      const targetTopic = isAppliedLesson(foundLesson) && typeof getLessonAppliedTopic === 'function'
        ? getLessonAppliedTopic(foundLesson)
        : null;
      syncMenuSectionUi(targetSec, targetTopic);
    }
    if (normalizeDeviceId(currentDeviceId) !== normalizeDeviceId(device.id)) {
      currentDeviceId = device.id;
      if (deviceSelect) deviceSelect.value = device.id;
      if (typeof renderNavList === 'function') renderNavList(device);
    }
    if (foundLesson) {
      const itemEl = navList ? navList.querySelector(`[data-lesson-id="${foundLesson.id}"]`) : null;
      selectLesson(device, foundLesson, itemEl);
    } else {
      showLesson();
    }
  }

  function handlePortalPopstate(event) {
    const state = event && event.state;
    const prevState = _lastPortalHistoryState;
    const isPracticeOpen = Boolean(practiceScreen && practiceScreen.classList && practiceScreen.classList.contains('visible'));

    if (!state || !state._ftcPortalNav) {
      if (isPracticeOpen) {
        setTimeout(recoverUnexpectedBlankDeviceIframe, 50);
      }
      return;
    }

    const isGoingBack = Boolean(prevState && typeof prevState.seq === 'number' && typeof state.seq === 'number' && state.seq < prevState.seq);

    // Clicking Back inside router subpages can emit popstate targeting the active practice entry; keep practice open.
    if (isPracticeOpen && state.view === 'practice' && state.lessonId === currentLessonId) {
      _lastPortalHistoryState = state;
      setTimeout(recoverUnexpectedBlankDeviceIframe, 50);
      return;
    }

    if (isPracticeOpen) {
      if (!confirmLeavePracticeSession()) {
        syncPortalHistory('practice', 'push');
        setTimeout(recoverUnexpectedBlankDeviceIframe, 50);
        return;
      }
      _applyingPortalPopstate = true;
      try {
        backToLesson();
        if (state.view === 'hero') {
          showHero();
          const dev = (typeof DEVICES !== 'undefined' && currentDeviceId)
            ? DEVICES.find(d => normalizeDeviceId(d.id) === normalizeDeviceId(currentDeviceId))
            : null;
          setBreadcrumb(dev ? [dev.name] : ['Trang chủ']);
        } else {
          restorePortalLessonFromHistory(state.deviceId, state.lessonId);
        }
        _lastPortalHistoryState = state;
      } finally {
        _applyingPortalPopstate = false;
      }
      return;
    }

    // Pressing Browser Forward from lesson/hero toward a closed practice entry keeps user safely on its lesson card.
    if (state.view === 'practice') {
      _applyingPortalPopstate = true;
      try {
        restorePortalLessonFromHistory(state.deviceId, state.lessonId);
      } finally {
        _applyingPortalPopstate = false;
      }
      syncPortalHistory('lesson', 'replace');
      return;
    }

    // Skip redundant lesson duplicate left behind when user returned via UI "< Quay lại" and now presses Browser Back.
    if (
      isGoingBack &&
      state.view === 'lesson' &&
      lessonScreen && lessonScreen.classList && lessonScreen.classList.contains('visible') &&
      samePortalHistoryContent(prevState, state)
    ) {
      _lastPortalHistoryState = state;
      setTimeout(() => {
        try {
          if (window.history && typeof window.history.back === 'function') {
            window.history.back();
          }
        } catch (_) { }
      }, 0);
      return;
    }

    _applyingPortalPopstate = true;
    try {
      if (state.view === 'hero') {
        showHero();
        const dev = (typeof DEVICES !== 'undefined' && currentDeviceId)
          ? DEVICES.find(d => normalizeDeviceId(d.id) === normalizeDeviceId(currentDeviceId))
          : null;
        setBreadcrumb(dev ? [dev.name] : ['Trang chủ']);
      } else {
        restorePortalLessonFromHistory(state.deviceId, state.lessonId);
      }
      _lastPortalHistoryState = state;
    } finally {
      _applyingPortalPopstate = false;
    }
  }

  // ── View Switchers ───────────────────────────────────────────────
  function showHero() {
    resetIframeLoadingState();
    if (practiceScreen) practiceScreen.classList.remove('mesh-lab-active');
    document.body.classList.remove('mesh-lab-active');
    syncPortalViewportForMeshLab(false);
    releaseSimulatorIframeMemory();
    heroScreen.style.display = 'flex';
    lessonScreen.classList.remove('visible');
    practiceScreen.classList.remove('visible');
    document.body.classList.remove('practice-screen-active');
    hidePracticeBubble();
    if (sidebar && sidebar.classList) {
      if (window.innerWidth <= 900 || (typeof isMobileOrTouch === 'function' && isMobileOrTouch())) {
        sidebar.classList.add('collapsed');
      } else {
        sidebar.classList.remove('collapsed');
      }
    }
    syncPortalHistory('hero', 'push');
    if (navList && typeof navList.querySelectorAll === 'function') {
      navList.querySelectorAll('.nav-item.active').forEach(el => el.classList.remove('active'));
    }
  }

  function showLesson() {
    resetIframeLoadingState();
    if (practiceScreen) practiceScreen.classList.remove('mesh-lab-active');
    document.body.classList.remove('mesh-lab-active');
    syncPortalViewportForMeshLab(false);
    releaseSimulatorIframeMemory();
    heroScreen.style.display = 'none';
    practiceScreen.classList.remove('visible');
    document.body.classList.remove('practice-screen-active');
    lessonScreen.classList.remove('visible');
    void lessonScreen.offsetWidth;
    lessonScreen.classList.add('visible');
    lessonScreen.scrollTop = 0;
    hidePracticeBubble();
    if (sidebar && sidebar.classList) {
      if (window.innerWidth <= 900) {
        sidebar.classList.add('collapsed');
      } else if (typeof isMobileOrTouch === 'function' && isMobileOrTouch()) {
        sidebar.classList.add('collapsed');
      } else {
        sidebar.classList.remove('collapsed');
      }
    }
    syncPortalHistory('lesson', 'replace-from-practice');
  }

  function showPractice() {
    heroScreen.style.display = 'none';
    lessonScreen.classList.remove('visible');
    practiceScreen.classList.remove('visible');
    void practiceScreen.offsetWidth;
    practiceScreen.classList.add('visible');
    document.body.classList.add('practice-screen-active');
    if (sidebar && sidebar.classList) {
      sidebar.classList.add('collapsed');
    }
    syncPortalHistory('practice', 'push');
  }

  // Trên màn hình điện thoại (<= 640px) hoặc chế độ mobile 1280px, chạm vào vùng nội dung bên phải sẽ tự đóng menu nổi #sidebar
  (function bindMobileSidebarAutoDismiss() {
    const contentEl = document.getElementById('content');
    if (!contentEl || !sidebar) return;
    contentEl.addEventListener('click', function () {
      const isMobileDrawer = (window.innerWidth <= 900) || (typeof isMobileOrTouch === 'function' && isMobileOrTouch());
      if (isMobileDrawer && !sidebar.classList.contains('collapsed')) {
        sidebar.classList.add('collapsed');
      }
    });
  })();

  function isAx3000gzV2Active() {
    return normalizeDeviceId(currentDeviceId) === 'ax3000gz_v2' || normalizeDeviceId(currentDeviceId) === 'ac1000z';
  }

  function getCurrentAttemptId() {
    return _trackingSession && _trackingSession.attemptId
      ? _trackingSession.attemptId
      : null;
  }

  function getAttemptRuleEvidence(ruleId, attemptId, trackingSession) {
    const interactionAt = attemptId && trackingSession && trackingSession.interactedRules
      ? Number(trackingSession.interactedRules[ruleId] || 0)
      : 0;
    return {
      interactionAt: interactionAt,
      savedAfterInteraction: Boolean(
        interactionAt > 0 &&
        trackingSession &&
        trackingSession.savedAttemptId === attemptId &&
        Number(trackingSession.lastSavedAt || 0) >= interactionAt
      )
    };
  }

  function markCurrentAttemptInteraction(doc, element) {
    const attemptId = getCurrentAttemptId();
    if (!isAx3000gzV2Active() || !attemptId || !element) return;

    const now = Date.now();
    element._ftcUserModified = true;
    element._ftcModifiedAttemptId = attemptId;
    element._ftcModifiedAt = now;
    if (!_trackingSession.interactedRules) _trackingSession.interactedRules = {};

    const lesson = getCurrentLesson();
    const rules = lesson && lesson.grading && Array.isArray(lesson.grading.rules)
      ? lesson.grading.rules
      : [];
    rules.forEach(rule => {
      const selector = rule.interactionSelector || rule.selector;
      if (!selector || !doc || !doc.querySelectorAll) return;
      try {
        if (Array.from(doc.querySelectorAll(selector)).includes(element)) {
          _trackingSession.interactedRules[rule.id] = now;
        }
      } catch (error) { }
    });
  }

  function hasCurrentAttemptInteraction(element) {
    const attemptId = getCurrentAttemptId();
    return Boolean(element && attemptId && element._ftcModifiedAttemptId === attemptId);
  }

  // Session-level evidence survives when the simulator re-renders its inputs
  // (e.g. after Apply), where the per-element flag above is lost.
  function hasCurrentAttemptRuleInteraction(doc, element, lesson) {
    const attemptId = getCurrentAttemptId();
    if (!attemptId || !doc || !element || !_trackingSession || !_trackingSession.interactedRules) return false;
    const rules = lesson && lesson.grading && Array.isArray(lesson.grading.rules)
      ? lesson.grading.rules
      : [];
    return rules.some(rule => {
      if (!_trackingSession.interactedRules[rule.id]) return false;
      const selector = rule.interactionSelector || rule.selector;
      if (!selector) return false;
      try {
        return Array.from(doc.querySelectorAll(selector)).includes(element);
      } catch (error) { return false; }
    });
  }

  function prepareAx3000gzV2Autofill(doc, isLoginPage) {
    if (!isAx3000gzV2Active() || !doc || !doc.querySelectorAll) return;
    try {
      doc.querySelectorAll('form').forEach(form => {
        form.setAttribute('autocomplete', 'off');
        form.setAttribute('data-lpignore', 'true');
      });
      doc.querySelectorAll('input').forEach(input => {
        input.setAttribute('data-lpignore', 'true');
        input.setAttribute('data-1p-ignore', 'true');
        input.setAttribute('data-form-type', 'other');
        if (input.type === 'password') {
          input.setAttribute('autocomplete', 'new-password');
        } else if (input.type === 'text') {
          input.setAttribute('autocomplete', 'off');
        }
      });

      if (!isLoginPage) return;
      doc.querySelectorAll('#Frm_Username, #Frm_Password').forEach(input => {
        if (hasCurrentAttemptInteraction(input)) return;
        if (input.value !== '') {
          input.value = '';
          input.removeAttribute('data-ftc-real-value');
          input._ftcRealValue = '';
        }
      });
    } catch (error) { }
  }

  // ── Practice Requirements Floating Bubble (Messenger Style) ──────
  let _practiceBubbleAutoCloseTimer = null;
  let _practiceBubbleDragData = null;

  function initPracticeBubbleEvents() {
    if (!practiceBubbleContainer || !practiceBubbleHead || !practiceBubbleCard) return;

    practiceBubbleHead.addEventListener('click', () => {
      if (_practiceBubbleDragData && _practiceBubbleDragData.hasMoved) return;
      if (_practiceBubbleAutoCloseTimer) {
        clearTimeout(_practiceBubbleAutoCloseTimer);
        _practiceBubbleAutoCloseTimer = null;
      }
      expandPracticeBubble();
    });

    if (practiceBubbleBtnMin) {
      practiceBubbleBtnMin.addEventListener('click', (e) => {
        e.stopPropagation();
        if (_practiceBubbleAutoCloseTimer) {
          clearTimeout(_practiceBubbleAutoCloseTimer);
          _practiceBubbleAutoCloseTimer = null;
        }
        collapsePracticeBubble();
      });
    }

    if (practiceBubbleBtnClose) {
      practiceBubbleBtnClose.addEventListener('click', (e) => {
        e.stopPropagation();
        if (_practiceBubbleAutoCloseTimer) {
          clearTimeout(_practiceBubbleAutoCloseTimer);
          _practiceBubbleAutoCloseTimer = null;
        }
        collapsePracticeBubble();
      });
    }

    practiceBubbleCard.addEventListener('mouseenter', () => {
      if (_practiceBubbleAutoCloseTimer) {
        clearTimeout(_practiceBubbleAutoCloseTimer);
        _practiceBubbleAutoCloseTimer = null;
      }
    });

    setupPracticeBubbleDraggable(practiceBubbleHead);
    if (practiceBubbleDragHandle) {
      setupPracticeBubbleDraggable(practiceBubbleDragHandle);
    }
  }

  function setupPracticeBubbleDraggable(handleEl) {
    if (!handleEl || !practiceBubbleContainer) return;

    const onPointerDown = (e) => {
      if (e.target && e.target.closest && e.target.closest('button')) return;

      const isTouch = e.type.startsWith('touch');
      const point = isTouch ? (e.touches && e.touches[0]) : e;
      if (!point) return;
      const rect = practiceBubbleContainer.getBoundingClientRect();

      _practiceBubbleDragData = {
        startX: point.clientX,
        startY: point.clientY,
        initialLeft: rect.left,
        initialTop: rect.top,
        hasMoved: false
      };

      const onPointerMove = (moveEvt) => {
        if (!_practiceBubbleDragData) return;
        const movePoint = isTouch ? (moveEvt.touches && moveEvt.touches[0]) : moveEvt;
        if (!movePoint) return;
        const dx = movePoint.clientX - _practiceBubbleDragData.startX;
        const dy = movePoint.clientY - _practiceBubbleDragData.startY;

        if (Math.hypot(dx, dy) > 5) {
          _practiceBubbleDragData.hasMoved = true;
          if (_practiceBubbleAutoCloseTimer) {
            clearTimeout(_practiceBubbleAutoCloseTimer);
            _practiceBubbleAutoCloseTimer = null;
          }
        }

        if (_practiceBubbleDragData.hasMoved) {
          if (moveEvt.cancelable) moveEvt.preventDefault();
          const contWidth = practiceBubbleContainer.offsetWidth || 56;
          const contHeight = practiceBubbleContainer.offsetHeight || 56;

          let newLeft = _practiceBubbleDragData.initialLeft + dx;
          let newTop = _practiceBubbleDragData.initialTop + dy;

          newLeft = Math.max(8, Math.min(window.innerWidth - contWidth - 8, newLeft));
          newTop = Math.max(8, Math.min(window.innerHeight - contHeight - 8, newTop));

          practiceBubbleContainer.style.left = `${newLeft}px`;
          practiceBubbleContainer.style.top = `${newTop}px`;
          practiceBubbleContainer.style.right = 'auto';
          practiceBubbleContainer.style.bottom = 'auto';
        }
      };

      const onPointerUp = () => {
        window.removeEventListener(isTouch ? 'touchmove' : 'mousemove', onPointerMove);
        window.removeEventListener(isTouch ? 'touchend' : 'mouseup', onPointerUp);
        if (isTouch) window.removeEventListener('touchcancel', onPointerUp);
        setTimeout(() => {
          if (_practiceBubbleDragData) _practiceBubbleDragData.hasMoved = false;
        }, 50);
      };

      window.addEventListener(isTouch ? 'touchmove' : 'mousemove', onPointerMove, { passive: false });
      window.addEventListener(isTouch ? 'touchend' : 'mouseup', onPointerUp);
      if (isTouch) window.addEventListener('touchcancel', onPointerUp);
    };

    handleEl.addEventListener('mousedown', onPointerDown);
    handleEl.addEventListener('touchstart', onPointerDown, { passive: true });
  }

  function showPracticeBubble(lesson) {
    if (!practiceBubbleContainer || !lesson) return;

    if (practiceBubbleLessonTitle) {
      practiceBubbleLessonTitle.textContent = lesson.displayTitle || lesson.title || 'Yêu cầu thực hành';
    }

    if (practiceBubbleContent) {
      practiceBubbleContent.innerHTML = '';
      if (lesson.instructions && Array.isArray(lesson.instructions) && lesson.instructions.length > 0) {
        if (typeof appendLessonInstructions === 'function') {
          appendLessonInstructions(practiceBubbleContent, lesson.instructions);
        } else {
          lesson.instructions.forEach(instr => {
            const div = document.createElement('div');
            div.className = 'instruction-item';
            div.innerHTML = instr;
            practiceBubbleContent.appendChild(div);
          });
        }
      } else {
        const div = document.createElement('div');
        div.className = 'instruction-item';
        div.textContent = 'Thực hiện cấu hình chuẩn theo yêu cầu bài học.';
        practiceBubbleContent.appendChild(div);
      }
    }

    practiceBubbleContainer.style.display = 'block';

    if (!practiceBubbleContainer.style.left) {
      const isMeshMobile = (typeof isMobileOrTouch === 'function' && isMobileOrTouch()) &&
        document.body && document.body.classList && document.body.classList.contains('mesh-lab-active');
      if (isMeshMobile) {
        practiceBubbleContainer.style.right = '10px';
        practiceBubbleContainer.style.top = '88px';
        practiceBubbleContainer.style.bottom = 'auto';
        practiceBubbleContainer.style.left = 'auto';
      } else {
        practiceBubbleContainer.style.right = '20px';
        practiceBubbleContainer.style.top = '115px';
        practiceBubbleContainer.style.bottom = 'auto';
        practiceBubbleContainer.style.left = 'auto';
      }
    }

    // Mặc định luôn ở trạng thái thu gọn (icon tròn Messenger ở góc) khi vào bài mới
    if (_practiceBubbleAutoCloseTimer) {
      clearTimeout(_practiceBubbleAutoCloseTimer);
      _practiceBubbleAutoCloseTimer = null;
    }
    collapsePracticeBubble();
  }

  function hidePracticeBubble() {
    if (!practiceBubbleContainer) return;
    if (_practiceBubbleAutoCloseTimer) {
      clearTimeout(_practiceBubbleAutoCloseTimer);
      _practiceBubbleAutoCloseTimer = null;
    }
    practiceBubbleContainer.style.display = 'none';
  }

  function expandPracticeBubble() {
    if (!practiceBubbleHead || !practiceBubbleCard) return;
    practiceBubbleHead.style.display = 'none';
    practiceBubbleCard.style.display = 'flex';
  }

  function collapsePracticeBubble() {
    if (!practiceBubbleHead || !practiceBubbleCard) return;
    practiceBubbleCard.style.display = 'none';
    practiceBubbleHead.style.display = 'flex';
    practiceBubbleHead.classList.remove('bubble-entering');
    void practiceBubbleHead.offsetWidth;
    practiceBubbleHead.classList.add('bubble-entering');
  }

  function togglePracticeBubble() {
    if (!practiceBubbleCard) return;
    if (practiceBubbleCard.style.display === 'none') {
      expandPracticeBubble();
    } else {
      collapsePracticeBubble();
    }
  }

  function resetDeviceSession(deviceId) {
    const targetDev = deviceId || currentDeviceId;
    window._hasSuccHintStored = false;
    window._hasClickedSaveInGuide = false;
    window._ftcMkChanTooltip = false;
    window._FTC_MK_BAI1 = null;
    window._FTC_MK_BAI4 = null;
    window._FTC_MK_BAI4_ADDRESSES_SAVED = false;
    window._FTC_MK_BAI4_POOL_SAVED = false;
    window._FTC_MK_BAI4_NETWORKS_SAVED = false;
    if (typeof window.mkBai4Reset === 'function') {
      try { window.mkBai4Reset(); } catch (error) { }
    }
    window._FTC_MK5_BANG_SAVED = false;
    window._FTC_MK5_BANG1_SAVED = false;
    window._FTC_MK5_BANG2_SAVED = false;
    window._FTC_MK5_ROUTE_SAVED = false;
    window._FTC_MK5_ROUTE1_SAVED = false;
    window._FTC_MK5_ROUTE2_SAVED = false;
    window._FTC_MK5_MANGLE_SAVED = false;
    window._FTC_MK5_MANGLE1_SAVED = false;
    window._FTC_MK5_MANGLE2_SAVED = false;
    window._FTC_MK5_DS_BANG = null;
    window._FTC_MK5_DS_TUYEN = null;
    window._FTC_MK5_DS_MANGLE = null;
    if (typeof window.mkBai5Reset === 'function') {
      try { window.mkBai5Reset(); } catch (error) { }
    }
    window._FTC_MK6_NAT_SAVED = false;
    window._FTC_MK6_RULE_PORT_SAVED = false;
    window._FTC_MK6_RULE_HAIRPIN_SAVED = false;
    window._FTC_MK6_CHUP_PORT = null;
    window._FTC_MK6_CHUP_HAIRPIN = null;
    window._FTC_MK6_NAT_LIVE = null;
    window._FTC_MK6_DS_NAT = null;
    if (typeof window.mkBai6Reset === 'function') {
      try { window.mkBai6Reset(); } catch (error) { }
    }
    window._sessionRuleCache = {};
    window._sessionRuleCacheScope = null;
    window._ftc2gSaved = false;

    if (typeof deviceIframe !== 'undefined' && deviceIframe && deviceIframe.contentWindow) {
      clearSimulatorSessionStorage(deviceIframe.contentWindow);
    }

    if (typeof window.vg2927Bai6Reset === 'function') {
      try { window.vg2927Bai6Reset(); } catch (error) { }
    }
    if (typeof window.vg2927Bai8Reset === 'function') {
      try { window.vg2927Bai8Reset(); } catch (error) { }
    }
    window._FTC_VG2927_BAI6 = null;
    window._FTC_VG2927_BAI6_LASTPAGE = null;
    window._FTC_VG2927_BAI6_SCOPE = null;
    window._FTC_VG2927_BAI7 = null;
    window._FTC_VG2927_BAI8 = null;
    window._ftcIsSaved = false;
    window._ftcHasClickedAdd = false;
    window._ftcLastAddFrom = null;
    window._ftcLastAddTo = null;
    window._ftcLastAddMode = null;
    window._ftcLastAddTx = null;
    window._ftcLastAddTxUnit = null;
    window._ftcLastAddRx = null;
    window._ftcLastAddRxUnit = null;
    window._ftcLastAddIp = null;
    window._ftcLastAddMac = null;

    if (!targetDev) return Promise.resolve();

    let simFolder = '';
    let devResetUrl = null;
    if (typeof DEVICES !== 'undefined' && Array.isArray(DEVICES)) {
      const dev = DEVICES.find(d => normalizeDeviceId(d.id) === normalizeDeviceId(targetDev));
      if (dev && dev.folder) simFolder = dev.folder;
      if (dev && dev.resetSessionUrl) devResetUrl = dev.resetSessionUrl;
    }
    if (!simFolder) {
      simFolder = 'sim_' + targetDev;
    }

    const normDev = normalizeDeviceId(targetDev);

    try {
      localStorage.removeItem('ftc_sim_wifi24');
      localStorage.removeItem('ftc_sim_wifi5g');
      localStorage.removeItem('BE12000_state');
      localStorage.removeItem('labStartTime');
      localStorage.removeItem('labStartSession');
      sessionStorage.removeItem('BE12000_session');
      sessionStorage.removeItem('BE12000_loginToken');
      sessionStorage.removeItem('sid');
      sessionStorage.removeItem('be6500c_sid');
      sessionStorage.removeItem('tech_support_sid');
      sessionStorage.removeItem('vg_session');
      sessionStorage.removeItem('vg2927_sid');
      sessionStorage.removeItem('ftc_ac1000f_wan_PPPUsername');
      sessionStorage.removeItem('ftc_ac1000f_wan_PPPPassword');
      const dynamicPrefixes = [normDev, String(targetDev || '').toLowerCase(), String(targetDev || '').toUpperCase(), simFolder.replace(/^sim_/i, '')];
      for (let i = 0; i < dynamicPrefixes.length; i++) {
        const p = dynamicPrefixes[i];
        if (!p) continue;
        localStorage.removeItem(p + '_state');
        localStorage.removeItem(p + '_config');
        sessionStorage.removeItem(p + '_session');
        sessionStorage.removeItem(p + '_sid');
        sessionStorage.removeItem(p + '_loginToken');
        sessionStorage.removeItem(p + '_token');
      }
    } catch (e) { }

    window._inFlightResets = window._inFlightResets || {};
    if (window._inFlightResets[targetDev]) {
      return window._inFlightResets[targetDev];
    }

    const resetEndpoints = new Set(['/' + simFolder + '/api/reset']);
    if (normDev === 'ont_be6500c') {
      resetEndpoints.add('/sim_ONT_be6500c/api/reset');
      resetEndpoints.add('/ont_be6500c/api/reset');
    } else if (normDev === 'be6500c') {
      resetEndpoints.add('/sim_be6500c/api/reset');
      resetEndpoints.add('/sim_ONT_be6500c/api/reset');
    } else if (normDev === 'be12000') {
      resetEndpoints.add('/sim_be12000/api/reset');
    } else if (normDev === 'ax3000s_ap') {
      resetEndpoints.add('/sim_ax3000s_ap/api/reset');
    } else if (normDev === 'ax1800gz') {
      resetEndpoints.add('/sim_ax1800gz/api/reset');
    } else if (normDev === 'be15000') {
      resetEndpoints.add('/sim_be15000/api/reset');
    } else if (normDev === 'vigor2927') {
      resetEndpoints.add('/sim_vigor2927/api/reset');
    } else if (normDev === 'mikrotik_hexs') {
      resetEndpoints.add('/sim_mikrotik_hexs/api/reset');
    }
    if (devResetUrl && normDev !== 'mikrotik_hexs') {
      resetEndpoints.add(devResetUrl);
    }

    const doFetch = (typeof fetchWithTimeout === 'function')
      ? fetchWithTimeout
      : ((typeof window !== 'undefined' && typeof window.fetchWithTimeout === 'function')
          ? window.fetchWithTimeout
          : function (u, o) { return fetch(u, o); });

    const ktvId = (typeof getKtvClientId === 'function' ? getKtvClientId() : '') || 'ktv_default';
    const resetPromises = Array.from(resetEndpoints).map(function (endpoint) {
      const resetUrl = endpoint + '?_t=' + Date.now() + '&_ktv=' + encodeURIComponent(ktvId);
      try {
        return doFetch(resetUrl, {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: {
            'X-FTC-Simulator-Reset': 'current-session',
            'X-KTV-Session-ID': ktvId
          }
        }, 3000).then(function (response) {
          if (response.ok) return true;
          if (response.status === 404 || response.status === 405 || response.status === 501) {
            const methodErr = new Error(`HTTP ${response.status}`);
            methodErr.allowGetFallback = true;
            throw methodErr;
          }
          return false;
        }).catch(function (err) {
          if (!err || !err.allowGetFallback) return false;
          return doFetch(resetUrl, {
            method: 'GET',
            credentials: 'same-origin',
            cache: 'no-store',
            headers: {
              'X-KTV-Session-ID': ktvId
            }
          }, 2500).then(function (response) { return response.ok; }).catch(function () { return false; });
        });
      } catch (error) {
        console.warn(`[Simulator] Không thể gửi yêu cầu đặt lại phiên ${endpoint}:`, error);
        return Promise.resolve(false);
      }
    });

    const requireSuccessfulReset = normDev === 'ax3000gz_v2' || normDev === 'ac1000z';
    const resetExecutionPromise = Promise.all(resetPromises).then(function (results) {
      if (!requireSuccessfulReset) return true;
      return results.some(Boolean);
    }).catch(function () {
      return !requireSuccessfulReset;
    });
    window._inFlightResets[targetDev] = resetExecutionPromise;
    resetExecutionPromise.finally(function () {
      if (window._inFlightResets && window._inFlightResets[targetDev] === resetExecutionPromise) {
        delete window._inFlightResets[targetDev];
      }
    });

    return resetExecutionPromise;
  }

  function confirmLeavePracticeSession() {
    if (practiceScreen && practiceScreen.classList.contains('visible') &&
        currentMode === 'practice' &&
        _trackingSession && !_trackingSession.finalized) {
      return confirm('Bài thực hành chưa được nộp!\nNếu bạn rời đi bây giờ, phiên thực hành sẽ được tính là bỏ dở (chưa đạt).\n\nBạn có chắc chắn muốn rời khỏi bài thực hành không?');
    }
    return true;
  }

  function clearMeshLabWorkspaceStorageAndBackend(lessonRef) {
    try {
      const keysToRemove = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith('fpt_mesh_ws_v1_')) keysToRemove.push(k);
      }
      keysToRemove.forEach((k) => window.localStorage.removeItem(k));
    } catch (_) {}
    try {
      const ktv = (typeof getKtvClientId === 'function') ? getKtvClientId() : '';
      const lid = (lessonRef && lessonRef.id) ? lessonRef.id : currentLessonId;
      const grant = lid && _meshGrantsByLab[lid] ? String(_meshGrantsByLab[lid]).trim() : '';
      const qs = [];
      if (ktv) qs.push('_ktv=' + encodeURIComponent(ktv));
      if (grant) qs.push('grant=' + encodeURIComponent(grant));
      const resetUrl = '/api/mesh-lab/reset' + (qs.length ? '?' + qs.join('&') : '');
      const hdrs = { 'Content-Type': 'application/json' };
      if (grant) hdrs['X-FTC-Mesh-Grant'] = grant;
      fetch(resetUrl, {
        method: 'POST',
        credentials: 'include',
        keepalive: true,
        headers: hdrs,
        body: JSON.stringify({})
      }).catch(function () {});
    } catch (_) {}
  }

  function backToLesson() {
    if (trackingSaveInFlight) return;
    const leavingDevice = DEVICES.find(d => d.id === currentDeviceId);
    const leavingLesson = leavingDevice && Array.isArray(leavingDevice.lessons)
      ? leavingDevice.lessons.find(l => l.id === currentLessonId)
      : null;
    const wasMeshLabActive = Boolean(
      (document.body && document.body.classList.contains('mesh-lab-active')) ||
      (leavingLesson && leavingLesson.isMeshTopologyLab)
    );
    if (practiceScreen) practiceScreen.classList.remove('mesh-lab-active');
    document.body.classList.remove('mesh-lab-active');
    syncPortalViewportForMeshLab(false);
    resetIframeLoadingState();
    if (wasMeshLabActive && deviceIframe && deviceIframe.contentWindow) {
      try {
        deviceIframe.contentWindow._meshLabSuppressAutosave = true;
        if (typeof deviceIframe.contentWindow.cancelMeshWorkspaceAutosave === 'function') {
          deviceIframe.contentWindow.cancelMeshWorkspaceAutosave();
        }
      } catch (_) {}
    }
    _activeFrameLoadToken += 1;
    if (_activeFrameTimeoutId) {
      clearTimeout(_activeFrameTimeoutId);
      _activeFrameTimeoutId = null;
    }
    if (window._iframeLoadingTimeout) {
      clearTimeout(window._iframeLoadingTimeout);
      window._iframeLoadingTimeout = null;
    }
    resetDeviceSession(currentDeviceId);
    // Reset đồng hồ và session tracking
    const sessionToClose = _trackingSession;
    const elapsedSec = stopPracticeTimer();
    if (sessionToClose && sessionToClose.mode === 'Thực hành' && !sessionToClose.finalized) {
      finalizeAbandonedTrackingSession(sessionToClose, elapsedSec);
    }
    resetPracticeTimer();
    _trackingSession = null;
    _lastTrackingPayload = null;
    _lastEvalResult = null;
    _lastSubmitDurationSec = 0;
    window._hasClickedSaveInGuide = false;
    window._hasSuccHintStored = false;
    window._ftcAc1000cv2FinalApplyClicked = false;
    window._sessionRuleCache = null;
    window._sessionRuleCacheScope = null;
    window._FTC_VG2927_BAI8 = null;
    window._FTC_VG2927_BAI7 = null;
    window._ftcIsSaved = false;
    if (typeof window.vg2927Bai8Reset === 'function') {
      try { window.vg2927Bai8Reset(); } catch (e) { }
    }
    if (typeof window.mkBai4Reset === 'function') {
      try { window.mkBai4Reset(); } catch (e) { }
    }
    if (typeof window.mkBai5Reset === 'function') {
      try { window.mkBai5Reset(); } catch (e) { }
    }
    if (typeof window.mkBai6Reset === 'function') {
      try { window.mkBai6Reset(); } catch (e) { }
    }

    releaseSimulatorIframeMemory();
    if (wasMeshLabActive) {
      clearMeshLabWorkspaceStorageAndBackend(leavingLesson);
    }
    currentIframeUrl = '';
    hidePracticeBubble();
    clearGuidePopups();
    showLesson();
  }

  // ── Clear Fields On Load ──────────────────────────────────────────
  /**
   * Xóa trắng các input field được khai báo trong lesson.clearFields[].
   * Chạy sau mỗi lần iframe load hoặc định kỳ để học viên phải tự nhập giá trị.
   */
  function isDhcpLesson(lesson) {
    if (!lesson) return false;
    const str = (
      (lesson.id || '') + ' ' +
      (lesson.title || '') + ' ' +
      (lesson.subtitle || '')
    ).toLowerCase();
    return str.includes('dhcp');
  }

  function clearLessonFields() {
    const activeDevId = typeof currentDeviceId !== 'undefined' ? currentDeviceId : (window.currentDeviceId || '');
    const activeLesId = typeof currentLessonId !== 'undefined' ? currentLessonId : (window.currentLessonId || '');
    const isAx3000gzV2Attempt = String(activeDevId || '').trim().replace(/^DEV_/i, '').toLowerCase() === 'ax3000gz_v2' ||
      String(activeDevId || '').trim().replace(/^DEV_/i, '').toLowerCase() === 'ac1000z';
    const isAc1000cV2MultiStep = (activeDevId === 'ac1000cv2' || activeDevId === 'sim_ac1000cv2') && (
      activeLesId === 'ac1000cv2-bai2' || activeLesId === 'LAB_AC1000CV2_02' ||
      activeLesId === 'ac1000cv2-bai3' || activeLesId === 'LAB_AC1000CV2_03'
    );
    if (window._hasClickedSaveInGuide && activeLesId !== 'LAB_AX3000S_02' && activeLesId !== 'LAB_AX3000S_AP_02' && !isAc1000cV2MultiStep) return;
    if (!_currentLesson) return;

    // NGOẠI LỆ ĐẶC BIỆT: Không xóa trắng các ô của bài DHCP (giữ nguyên dải IP/thông số mặc định có sẵn)
    if (isDhcpLesson(_currentLesson) || (activeLesId && activeLesId.toLowerCase().includes('dhcp'))) return;

    // Nếu lesson có hàm customClear riêng thì chạy hàm đó
    if (typeof _currentLesson.customClear === 'function') {
      try { _currentLesson.customClear(); } catch (e) { console.error(e); }
    }

    try {
      const allDocs = getAllAccessibleDocuments(deviceIframe.contentWindow);
      const isAnyDocSaved = allDocs.some(d => {
        try {
          return Boolean(
            d._ftcIsSaved === true ||
            (d.location && d.location.search && d.location.search.includes('save_success=1')) ||
            (d._ftcLastSaveInteraction && (d._ftcIsSaved === true || (d.location && d.location.search && d.location.search.includes('save_success=1')))) ||
            ((currentLessonId === 'LAB_AX3000S_02' || currentLessonId === 'LAB_AX3000S_AP_02') && (d._ftc2gSaved === true || window._ftc2gSaved === true))
          );
        } catch (e) { return false; }
      });
      if ((isAnyDocSaved || ((currentLessonId === 'LAB_AX3000S_02' || currentLessonId === 'LAB_AX3000S_AP_02') && window._ftc2gSaved === true)) && !isAc1000cV2MultiStep) {
        window._hasClickedSaveInGuide = true;
        allDocs.forEach(d => {
          if (d.location && d.location.search && d.location.search.includes('save_success=1')) {
            d._ftcIsSaved = true;
          }
        });
        return;
      }
    } catch (e) { }

    if (!Array.isArray(_currentLesson.clearFields) || _currentLesson.clearFields.length === 0) return;
    try {
      const allDocs = getAllAccessibleDocuments(deviceIframe.contentWindow);
      allDocs.forEach(doc => {
        if (
          ((currentLessonId === 'LAB_AX3000S_02' || currentLessonId === 'LAB_AX3000S_AP_02') && (doc._ftc2gSaved || window._ftc2gSaved)) ||
          doc._ftcIsSaved === true ||
          (doc.location && doc.location.search && doc.location.search.includes('save_success=1')) ||
          (doc._ftcLastSaveInteraction && (doc._ftcIsSaved || (doc.location && doc.location.search && doc.location.search.includes('save_success=1'))))
        ) {
          return;
        }
        _currentLesson.clearFields.forEach(selector => {
          try {
            doc.querySelectorAll(selector).forEach(el => {
              if (isAx3000gzV2Attempt) {
                if (hasCurrentAttemptInteraction(el) || hasCurrentAttemptRuleInteraction(doc, el, _currentLesson)) return;
              } else if (el.dataset.ftcCleared || el._ftcUserModified) {
                return;
              }
              if (el === doc.activeElement) {
                el.dataset.ftcCleared = 'true';
                return;
              }

              // Bỏ qua việc xóa trường SSID/Mật khẩu trên trang 5G để KTV có thể nhìn thấy dữ liệu phản chiếu từ 2.4G
              const is5GPage = (doc.defaultView && doc.defaultView.location.hash.includes('wlanBasicSetting5g')) ||
                Boolean(doc.querySelector && (doc.querySelector('[id="11n_BandWidth5G"]') || doc.getElementById('11n_BandWidth5G') || (function(){ try { return doc.querySelector('#11n_BandWidth5G'); } catch(e){ return null; } })())) ||
                Boolean(doc.querySelector && doc.querySelector('.skpage-title') && doc.querySelector('.skpage-title').textContent.includes('5G'));
              if (is5GPage && (selector.includes('Txt_SSID') || selector.includes('Pwd_WpaPsk'))) {
                return;
              }

              if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') {
                if (el.type === 'radio' || el.type === 'checkbox') {
                  el.checked = false;
                } else if (el.tagName === 'SELECT') {
                  el.selectedIndex = 0;
                } else {
                  el.value = '';
                }
              } else if (el.classList.contains('item')) {
                el.remove();
              }
              el.dataset.ftcCleared = 'true';
            });
          } catch (e) { }
        });
      });
    } catch (e) { }
  }


  // ── Grading & Evaluation Engine ──────────────────────────────────
  window.ftcLayCheDo = function () { return currentMode; };
  window.mkDongBoTrangThaiKho = function (baiNum) {
    const baiKey = 'bai' + String(baiNum || '').trim();
    const ktvId = (typeof getKtvClientId === 'function' ? getKtvClientId() : '') || 'ktv_default';
    const url = '/sim_mikrotik_hexs/ftc_trang_thai?bai=' + encodeURIComponent(String(baiNum || '')) +
      '&_ktv=' + encodeURIComponent(ktvId) + '&_t=' + Date.now();
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timerId = controller ? setTimeout(function () {
      try { controller.abort(); } catch (e) { }
    }, 1500) : null;
    return fetch(url, {
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller ? controller.signal : undefined
    }).then(function (res) {
      if (!res || !res.ok) return null;
      return res.json();
    }).then(function (data) {
      if (data && data.ok && data[baiKey]) {
        if (!window._ftcMkKhoState || typeof window._ftcMkKhoState !== 'object') {
          window._ftcMkKhoState = {};
        }
        window._ftcMkKhoState[baiKey] = data[baiKey];
        return data[baiKey];
      }
      return null;
    }).catch(function () {
      return null;
    }).finally(function () {
      if (timerId) clearTimeout(timerId);
    });
  };

  function evaluateLesson(device, lesson) {
    if (!lesson) return null;
    const evaluatedLessonId = lesson.id || '';

    const activeLessonId = (lesson && lesson.id) || (typeof currentLessonId !== 'undefined' ? currentLessonId : '');
    const activeDeviceId = (device && device.id) ? device.id : (typeof currentDeviceId !== 'undefined' ? currentDeviceId : '');

    function getLabelForElement(el, doc) {
    if (el.name === 'rdGWIp' || (el.id && el.id.includes('rdGWIp'))) return 'Gateway (Cổng kết nối)';
    const isGenericOptionText = (txt) => {
      if (!txt) return true;
      const low = txt.trim().toLowerCase();
      return low === 'off' || low === 'on' || low === 'enable' || low === 'disable' || low === 'bật' || low === 'tắt';
    };
    if (el.labels && el.labels.length > 0) {
      const ltxt = el.labels[0].textContent.trim().replace(/:$/, '');
      if (!isGenericOptionText(ltxt)) return ltxt;
    }
    if (el.id) {
      const label = doc.querySelector(`label[for="${el.id}"]`);
      if (label) {
        const ltxt = label.textContent.trim().replace(/:$/, '');
        if (!isGenericOptionText(ltxt)) return ltxt;
      }
    }
    const tr = el.closest ? el.closest('tr') : null;
    if (tr) {
      const th = tr.querySelector('th, td.head, td.label, .dt');
      if (th && th !== el.parentElement) return th.textContent.trim().replace(/:$/, '');
      const firstTd = tr.querySelector('td');
      if (firstTd && firstTd !== el.closest('td')) return firstTd.textContent.trim().replace(/:$/, '');
    }
    const dl = el.closest ? el.closest('dl') : null;
    if (dl) {
      const dt = dl.querySelector('dt, .dt');
      if (dt) return dt.textContent.trim().replace(/:$/, '');
    }
    let parent = el.parentElement;
    let depth = 0;
    while (parent && parent !== doc.body && depth < 4) {
      const prev = parent.previousElementSibling;
      if (prev && (prev.tagName === 'LABEL' || prev.className.includes('label') || prev.className.includes('title') || prev.className.includes('dt'))) {
        return prev.textContent.trim().replace(/:$/, '');
      }
      const labelEl = parent.querySelector('label, .label, .dt, .title, .head');
      if (labelEl && labelEl !== el && !labelEl.contains(el)) {
        return labelEl.textContent.trim().replace(/:$/, '');
      }
      parent = parent.parentElement;
      depth++;
    }
    let fallback = el.id || el.name || el.placeholder;
    if (fallback) return fallback.replace(/_/g, ' ');
    return 'Trường ẩn/Không xác định';
  }

  function evaluateAutoBaseline(allDocs, rules, lesson) {
    let unexpectedErrors = [];

    allDocs.forEach(doc => {
      if (doc._ftcOriginalValues) {
        Object.keys(doc._ftcOriginalValues).forEach(uid => {
          const originalValue = doc._ftcOriginalValues[uid];
          const el = doc.querySelector(`[data-ftc-id="${uid}"]`);
          if (el) {
            // Bỏ qua các trường thuộc trang hoặc form đăng nhập router
            const isLoginField = (el.closest && el.closest('.login, .login-fpt, .login-form, .login-box, form[action*="login"], #login, [class*="login"]')) ||
              el.id === 'username' || el.id === 'password' ||
              (el.name && (el.name.toLowerCase() === 'username' || el.name.toLowerCase() === 'password')) ||
              (el.placeholder && (el.placeholder.toLowerCase().includes('username') || el.placeholder.toLowerCase().includes('password'))) ||
              (el.value === 'admin' && (originalValue === '' || originalValue === null || originalValue === undefined));
            if (isLoginField) return;

            // Bỏ qua các trường được cho phép hoặc nằm trong guidePopups (hướng dẫn từng bước của bài học)
            const effectiveLesson = lesson || (typeof _currentLesson !== 'undefined' ? _currentLesson : null);
            const guideList = (effectiveLesson && Array.isArray(effectiveLesson.guidePopups)) ? effectiveLesson.guidePopups : [];
            const allowedSelectors = [
              ...(effectiveLesson && Array.isArray(effectiveLesson.allowedSelectors) ? effectiveLesson.allowedSelectors : []),
              ...(effectiveLesson && effectiveLesson.grading && Array.isArray(effectiveLesson.grading.allowedSelectors) ? effectiveLesson.grading.allowedSelectors : []),
              ...guideList.map(g => g.selector).filter(Boolean)
            ];
            const isAllowedByLesson = allowedSelectors.some(sel => {
              try {
                const matchedList = Array.from(doc.querySelectorAll(sel));
                if (matchedList.includes(el)) return true;
                // Tự động cho phép input đi kèm với component dropdown/select (ví dụ MUI Select)
                return matchedList.some(m => {
                  if (m.contains && m.contains(el)) return true;
                  if (el.name && m.id && m.id.includes(el.name)) return true;
                  if (el.name && m.getAttribute && m.getAttribute('aria-labelledby') && m.getAttribute('aria-labelledby').includes(el.name)) return true;
                  const mParent = m.closest ? m.closest('.MuiFormControl-root, .form-group, tr, td') : null;
                  return mParent && mParent.contains(el);
                });
              } catch (e) { return false; }
            });
            if (isAllowedByLesson) return;

            // Bỏ qua radio/checkbox/select điều khiển bật/tắt chế độ phụ trợ như DNS Relay, DHCP, Wi-Fi IoT / WiFi5 enable, SSID broadcast
            const elIdLower = (el.id || '').toLowerCase();
            const elTypeLower = (el.type || '').toLowerCase();
            const isToggleControl = (elTypeLower === 'radio' || elTypeLower === 'checkbox');
            const isAuxToggle = (el.name && (
              el.name.toLowerCase() === 'dnstyperadio' ||
              el.name.toLowerCase() === 'dhcptyperadio' ||
              el.name.toLowerCase().includes('enable_wifi') ||
              el.name.toLowerCase().includes('wifi5') ||
              el.name.toLowerCase().includes('essid_hide')
            )) ||
            (elIdLower && (
              elIdLower.includes('dnsrelay') ||
              (isToggleControl && elIdLower.includes('dhcp')) ||
              elIdLower.includes('wifi5_enable') ||
              elIdLower.includes('enable_wifi')
            ));
            if (isAuxToggle) return;

            // Kiểm tra xem input này có thuộc về các bước yêu cầu (rules) không?
            const isExpected = (rules || []).some(r => {
              try {
                const selectors = [r.selector, r.interactionSelector].filter(Boolean);
                for (const sel of selectors) {
                  const matchedList = Array.from(doc.querySelectorAll(sel));
                  if (matchedList.includes(el)) return true;
                  if (matchedList.some(m => {
                    if (m.contains && m.contains(el)) return true;
                    if (el.name && m.id && m.id.includes(el.name)) return true;
                    if (el.name && m.getAttribute && m.getAttribute('aria-labelledby') && m.getAttribute('aria-labelledby').includes(el.name)) return true;
                    const mParent = m.closest ? m.closest('.MuiFormControl-root, .form-group, tr, td') : null;
                    return mParent && mParent.contains(el);
                  })) return true;
                }
                return false;
              } catch (e) { return false; }
            });

            // Nếu KHÔNG nằm trong rule, nhưng lại bị sửa giá trị khác gốc
            if (!isExpected) {
              const currentValue = (el.type === 'checkbox' || el.type === 'radio') ? el.checked : el.value;
              const strCurr = String(currentValue === null || currentValue === undefined ? '' : currentValue).trim();
              const strOrig = String(originalValue === null || originalValue === undefined ? '' : originalValue).trim();
              let labelText = getLabelForElement(el, doc);
              const loc = (doc.location && doc.location.pathname) ? (doc.location.pathname + doc.location.search) : '';
              const fieldKey = `${loc}::${el.id || el.name || uid || labelText}`;

              if (strCurr === strOrig) {
                // KTV đã chỉnh lại về đúng giá trị gốc ban đầu: xóa lỗi khỏi activeUnexpectedErrors
                if (_trackingSession && _trackingSession.activeUnexpectedErrors) {
                  delete _trackingSession.activeUnexpectedErrors[fieldKey];
                  delete _trackingSession.activeUnexpectedErrors[labelText];
                  delete _trackingSession.activeUnexpectedErrors[uid];
                  Object.keys(_trackingSession.activeUnexpectedErrors).forEach(k => {
                    if ((el.id && k.endsWith('::' + el.id)) || (el.name && k.endsWith('::' + el.name)) || k.endsWith('::' + uid)) {
                      delete _trackingSession.activeUnexpectedErrors[k];
                    }
                  });
                }
              } else {
                // Bỏ qua đánh giá radio bị tắt để tránh 1 lần click sinh 2 lỗi trùng lặp
                if (el.type === 'radio' && !el.checked) return;

                let formattedOriginal = '';
                let formattedCurrent = '';

                if (el.type === 'checkbox' || el.type === 'radio') {
                  formattedOriginal = (originalValue === true || String(originalValue) === 'true') ? 'Bật/Enable' : 'Tắt/Disable';
                  formattedCurrent = currentValue ? 'Bật/Enable' : 'Tắt/Disable';
                } else if (el.tagName === 'SELECT') {
                  try {
                    let optOrig = el.querySelector(`option[value="${originalValue}"]`);
                    let optCurr = el.querySelector(`option[value="${currentValue}"]`);
                    formattedOriginal = optOrig ? optOrig.textContent.trim() : originalValue;
                    formattedCurrent = optCurr ? optCurr.textContent.trim() : currentValue;
                  } catch (e) {
                    formattedOriginal = originalValue;
                    formattedCurrent = currentValue;
                  }
                } else {
                  formattedOriginal = originalValue || 'Trống';
                  formattedCurrent = currentValue || 'Trống';
                }

                const errObj = {
                  label: labelText,
                  expected: formattedOriginal,
                  actual: formattedCurrent,
                  key: fieldKey,
                  originalValue: originalValue,
                  fieldId: el.id || '',
                  fieldName: el.name || '',
                  fieldType: el.type || '',
                  fieldValue: el.value,
                  locationPath: (doc.location && doc.location.pathname) ? doc.location.pathname : ''
                };

                unexpectedErrors.push(errObj);
                if (_trackingSession) {
                  if (!_trackingSession.activeUnexpectedErrors) _trackingSession.activeUnexpectedErrors = {};
                  _trackingSession.activeUnexpectedErrors[fieldKey] = errObj;
                }
              }
            }
          }
        });
      }
    });

    // Đồng bộ lỗi thao tác thừa theo phiên (giữ nguyên lỗi nếu KTV chuyển trang mà chưa sửa lại)
    if (_trackingSession) {
      if (!_trackingSession.activeUnexpectedErrors) _trackingSession.activeUnexpectedErrors = {};

      // Router pages can replace form controls after Apply. Reconcile saved
      // errors by stable field identity because the new nodes have no ftc id.
      Object.keys(_trackingSession.activeUnexpectedErrors).forEach(errorKey => {
        const err = _trackingSession.activeUnexpectedErrors[errorKey];
        if (!err || (!err.fieldId && !err.fieldName)) return;

        let currentField = null;
        for (const doc of allDocs) {
          try {
            const docPath = (doc.location && doc.location.pathname) ? doc.location.pathname : '';
            if (err.locationPath && docPath && err.locationPath !== docPath) continue;
            const controls = Array.from(doc.querySelectorAll('input, select, textarea'));
            currentField = (err.fieldId && controls.find(node => node.id === err.fieldId)) || null;
            if (!currentField && err.fieldName) {
              const sameNameControls = controls.filter(node =>
                node.name === err.fieldName &&
                (err.fieldType !== 'radio' || String(node.value) === String(err.fieldValue))
              );
              if (sameNameControls.length === 1) currentField = sameNameControls[0];
            }
          } catch (e) { }
          if (currentField) break;
        }

        if (!currentField) return;
        const currentRaw = (currentField.type === 'checkbox' || currentField.type === 'radio')
          ? currentField.checked
          : currentField.value;
        const currentNormalized = String(currentRaw === null || currentRaw === undefined ? '' : currentRaw).trim();
        const originalNormalized = String(err.originalValue === null || err.originalValue === undefined ? '' : err.originalValue).trim();
        if (currentNormalized === originalNormalized) {
          delete _trackingSession.activeUnexpectedErrors[errorKey];
          unexpectedErrors = unexpectedErrors.filter(item => item.key !== errorKey);
        }
      });

      const activeList = Object.values(_trackingSession.activeUnexpectedErrors);
      activeList.forEach(err => {
        if (!unexpectedErrors.some(e => e.label === err.label || (e.key && e.key === err.key))) {
          unexpectedErrors.push(err);
        }
      });
      if (activeList.length === 0) {
        unexpectedErrors = [];
        _trackingSession.cachedUnexpectedErrors = [];
      } else {
        _trackingSession.cachedUnexpectedErrors = unexpectedErrors;
      }
    }

    // Lọc triệt để loại bỏ các trường đăng nhập admin/admin, dnsTypeRadio, dhcpTypeRadio, wifi5/IoT toggle khỏi danh sách lỗi thao tác thừa
    unexpectedErrors = unexpectedErrors.filter(err => {
      const lbl = (err.label || '').toLowerCase();
      const act = (err.actual || '').toLowerCase();
      if ((lbl.includes('username') || lbl.includes('password') || lbl.includes('tài khoản') || lbl.includes('mật khẩu')) && (act === 'admin' || act === '')) {
        return false;
      }
      if (lbl.includes('dns relay') || lbl.includes('dnstyperadio') || lbl.includes('chế độ dns') || lbl.includes('dns mode')) {
        return false;
      }
      if (lbl.includes('dns') && (act === 'manual' || act === 'auto' || act === 'bật/enable' || act === 'tắt/disable')) {
        return false;
      }
      if (lbl === 'dhcp' || lbl === 'dhcp server' || lbl.includes('dhcptyperadio')) {
        return false;
      }
      if (lbl.includes('2.4g wifi') || lbl.includes('5g wifi') || lbl.includes('wifi5') || lbl.includes('wifi 5') || lbl.includes('enable_wifi') || lbl.includes('ssid broadcast')) {
        return false;
      }
      return true;
    });

    if (_trackingSession && _trackingSession.activeUnexpectedErrors) {
      Object.keys(_trackingSession.activeUnexpectedErrors).forEach(k => {
        const err = _trackingSession.activeUnexpectedErrors[k];
        if (!unexpectedErrors.includes(err)) {
          delete _trackingSession.activeUnexpectedErrors[k];
        }
      });
      _trackingSession.cachedUnexpectedErrors = unexpectedErrors;
    }

    return unexpectedErrors;
  }

  if (lesson.grading && typeof lesson.grading.customGrading === 'function') {
      const allDocs = getAllAccessibleDocuments(deviceIframe.contentWindow);
      let customArg = allDocs;
      if (lesson.isMeshTopologyLab && deviceIframe && deviceIframe.contentWindow && typeof deviceIframe.contentWindow.evaluatePortalMeshLessonSync === 'function') {
        customArg = deviceIframe.contentWindow;
      }
      const customResult = lesson.grading.customGrading(customArg);
      if (customResult) {
        if (!lesson.isMeshTopologyLab && Array.isArray(customResult.details)) {
          const effectiveRules = (lesson.grading && Array.isArray(lesson.grading.rules)) ? lesson.grading.rules : [];
          const unexpErrors = effectiveRules.length > 0
            ? evaluateAutoBaseline(allDocs, effectiveRules, lesson)
            : [];
          if (unexpErrors && unexpErrors.length > 0) {
            unexpErrors.forEach(err => {
              const alreadyHas = customResult.details.some(d => d.name && (d.name.includes(err.label) || d.name === err.label));
              if (!alreadyHas) {
                customResult.details.push({
                  id: 'err_unexp_' + (err.label || '').replace(/\s+/g, '_').toLowerCase(),
                  name: 'Thao tác ngoài phạm vi: ' + (err.label || 'Trường không xác định'),
                  expected: err.expected || 'Giữ nguyên',
                  actual: err.actual || 'Đã bị sửa',
                  passed: false,
                  message: 'Cố tình thay đổi thông số "' + (err.label || '') + '" ngoài yêu cầu bài học'
                });
                customResult.passed = false;
                customResult.totalRules = (customResult.totalRules || customResult.details.length) + 1;
                customResult.score = Math.max(0, Math.round(((customResult.passedCount || 0) / customResult.totalRules) * 100));
              }
            });
          }
        }
        return customResult;
      }
    }

    let rules = (lesson.grading && lesson.grading.rules && lesson.grading.rules.length > 0)
      ? lesson.grading.rules
      : [];


    // Loại bỏ hoàn toàn ràng buộc "Chế độ DNS" / "DNS Mode" / "manual" nếu còn sót lại ở bài 4 ONT BE6500C / BE6500C
    if (lesson.id === 'ONT_be6500c-bai4' || lesson.id === 'be6500c-bai4' ||
        ((activeDeviceId === 'ONT_be6500c' || activeDeviceId === 'be6500c') && lesson.id && lesson.id.includes('bai4'))) {
      rules = rules.filter(r => {
        const n = (r.name || '').toLowerCase();
        const id = (r.id || '').toLowerCase();
        const exp = (r.expected || '').toString().toLowerCase();
        return !n.includes('chế độ dns') && !n.includes('dns mode') && id !== 'dns_mode' && exp !== 'manual';
      });
    }

    // Tự động đọc đáp án từ tooltips nếu chưa định nghĩa rules riêng
    if (rules.length === 0) {
      const deviceTooltipsVar = `TOOLTIPS_${device.id.toUpperCase()}`;
      if (window[deviceTooltipsVar] && window[deviceTooltipsVar][lesson.id]) {
        const tooltips = window[deviceTooltipsVar][lesson.id];
        tooltips.forEach(step => {
          if (step.expected !== undefined) {
            rules.push({
              selector: step.selector,
              expected: step.expected,
              type: step.checkType || 'text_exact',
              label: step.text.split(':')[0] || 'Kiểm tra'
            });
          }
        });
      }
    }

    if (rules.length === 0) {
      if (isNoConfigDevice()) {
        return {
          passed: true,
          gradable: true,
          score: 100,
          passedCount: 1,
          totalRules: 1,
          details: [
            {
              id: 'default',
              name: 'Thao tác cấu hình',
              expected: 'Hoàn tất theo yêu cầu đề bài',
              actual: 'Đã hoàn thành',
              passed: true,
              message: 'Đã hoàn thành các bước yêu cầu'
            }
          ]
        };
      }
      return {
        gradable: false,
        passed: false,
        score: 0,
        passedCount: 0,
        totalRules: 0,
        details: []
      };
    }

    const allDocs = getAllAccessibleDocuments(deviceIframe.contentWindow);
    let passedCount = 0;
    const details = [];

    // Kiểm tra xem trên trang có banner "Your data have been stored!" hay không
    let hasStoredNotification = false;
    if (window._hasSuccHintStored) {
      hasStoredNotification = true;
    } else {
      for (const d of allDocs) {
        try {
          if (d._ftcHasSuccHint) { hasStoredNotification = true; break; }
          const hints = d.querySelectorAll('.succHint');
          for (const h of hints) {
            const isVis = (h.offsetWidth > 0 || h.offsetHeight > 0) && h.style.display !== 'none';
            if (isVis) {
              const txt = (h.textContent || '').toLowerCase();
              if (txt.includes('your data') || txt.includes('been stored')) {
                hasStoredNotification = true;
                d._ftcHasSuccHint = true;
                break;
              }
            }
          }
          if (hasStoredNotification) break;
        } catch (e) { }
      }
    }
    const isAx3000gzV2Eval = (device && (device.id === 'ax3000gz_v2' || device.id === 'ONT_ax3000gz_v2' || device.id === 'ac1000z' || device.id === 'ONT_ac1000z')) ||
      currentDeviceId === 'ax3000gz_v2' || currentDeviceId === 'ONT_ax3000gz_v2' || currentDeviceId === 'ac1000z' || currentDeviceId === 'ONT_ac1000z';
    if (isAx3000gzV2Eval) {
      hasStoredNotification = false;
      window._hasSuccHintStored = false;
    }
    if (hasStoredNotification) {
      window._hasSuccHintStored = true;
      window._hasClickedSaveInGuide = true;
    }

    function gradingDisplayValue(rule, value) {
      if (rule.valueLabels && Object.prototype.hasOwnProperty.call(rule.valueLabels, value)) {
        return rule.valueLabels[value];
      }
      return value;
    }

    function getDocValidationWarning(doc) {
      if (!doc || typeof doc.querySelector !== 'function') return '';
      try {
        const warnEl = doc.querySelector('.panel.warn, #Sky_panel.panel-waring, .panel-waring');
        if (!warnEl) return '';
        if (warnEl.style && warnEl.style.display === 'none') return '';
        const txt = (warnEl.textContent || '').trim();
        return txt || 'Cấu hình không hợp lệ trên thiết bị';
      } catch (e) {
        return '';
      }
    }

    let deviceValidationError = '';

    rules.forEach(rule => {
      let actualValue = '';
      let elementFound = false;
      let isSaved = hasStoredNotification;
      let isMatch = false;
      let missingCurrentAttemptInteraction = false;
      let missingCurrentAttemptSave = false;
      let saveRejectedByDevice = false;

      // Khai báo trước vòng lặp: nhánh "fallback về session cache" bên dưới đọc
      // effectiveDeviceId/currentLessonKey, nếu khai báo sau sẽ rơi vào TDZ.
      const effectiveDeviceId = (device && device.id) ? device.id : currentDeviceId;
      const currentLessonKey = `${effectiveDeviceId}:${evaluatedLessonId}`;

      const expectedVal = Array.isArray(rule.expected)
        ? rule.expected.join(' hoặc ')
        : ((rule.trim !== false) ? String(rule.expected).trim() : String(rule.expected));

      // Tìm element trong tất cả accessible frames (hỗ trợ cả các trang có nhiều instances/hàng cấu hình)
      for (const doc of allDocs) {
        try {
          let els = Array.from(doc.querySelectorAll(rule.selector));
          if (els.length > 0) {
            // Cho bài 2 AX3000S / AP AX3000S: Ràng buộc wifi_bw chỉ áp dụng cho băng tần 2.4G,
            // bỏ qua dropdown bandwidth của trang 5G để không bị xung đột với 80Mhz mặc định của 5G.
            if ((evaluatedLessonId === 'LAB_AX3000S_02' || evaluatedLessonId === 'LAB_AX3000S_AP_02') && rule.id === 'wifi_bw') {
              els = els.filter(el => {
                let is5g = false;
                try {
                  if (el.closest && (el.closest('[id="11n_BandWidth5G"]') || (function(){ try { return el.closest('#11n_BandWidth5G'); } catch(e){ return null; } })())) {
                    is5g = true;
                  }
                } catch (e) { }
                try {
                  if (!is5g && el.querySelector && el.querySelector('option[value="80Mhz"]')) {
                    is5g = true;
                  }
                } catch (e) { }
                try {
                  if (!is5g) {
                    const isInside2g = Boolean(el.closest && (el.closest('[id="11n_BandWidth"]') || (function(){ try { return el.closest('#11n_BandWidth'); } catch(e){ return null; } })()));
                    if (!isInside2g) {
                      const has5gBlock = Boolean(doc.querySelector && (doc.querySelector('[id="11n_BandWidth5G"]') || doc.getElementById('11n_BandWidth5G') || (function(){ try { return doc.querySelector('#11n_BandWidth5G'); } catch(e){ return null; } })()));
                      const has5gTitle = Boolean(doc.querySelector && doc.querySelector('.skpage-title') && doc.querySelector('.skpage-title').textContent.includes('5G'));
                      if (has5gBlock || has5gTitle) is5g = true;
                    }
                  }
                } catch (e) { }
                return !is5g;
              });
              if (els.length === 0) continue;
            }

            elementFound = true;
            const activeWarn = getDocValidationWarning(doc);
            if (activeWarn) {
              doc._ftcIsSaved = false;
              doc._ftcSaveRejected = true;
              doc._ftcLastValidationError = activeWarn;
            }
            const isRejectedDoc = Boolean(doc._ftcSaveRejected);
            if (isRejectedDoc) {
              saveRejectedByDevice = true;
              if (!deviceValidationError) {
                deviceValidationError = doc._ftcLastValidationError || activeWarn || 'Cấu hình không hợp lệ trên thiết bị';
              }
            }
            const isDocSaved = !isRejectedDoc && (doc._ftcIsSaved || (doc.location && doc.location.search && doc.location.search.includes('save_success=1') && doc._ftcIsSaved !== false));
            const isSessionSaved = !isRejectedDoc && (window._hasClickedSaveInGuide === true && doc._ftcIsSaved !== false);
            const isAx3000s2gSaved = !isRejectedDoc && (evaluatedLessonId === 'LAB_AX3000S_02' || evaluatedLessonId === 'LAB_AX3000S_AP_02') && Boolean(doc._ftc2gSaved || window._ftc2gSaved);
            if (isDocSaved || isSessionSaved || isAx3000s2gSaved) isSaved = true;

            // Thiết bị ZTE (BE12000...) dùng template ẩn (#template_Internet) + các bản clone có hậu tố
            // (#template_Internet_0, _1...). Bản _0 thường là kết nối có sẵn của nhà máy (internet_tr069,
            // NAT=On, VLAN=Off), còn bản học viên vừa "Create New Item" là bản có hậu tố lớn nhất.
            // Nếu không giới hạn phạm vi, rule sẽ khớp nhầm vào template ẩn hoặc kết nối có sẵn
            // => NAT/VLAN luôn "Đúng" dù học viên cố tình chọn sai.
            const getTplContainer = (el) => {
              try { return (el.closest && el.closest('[id^="template_"]')) || null; } catch (e) { return null; }
            };
            const isInlineHidden = (node) => {
              try {
                if (node.style && node.style.display === 'none') return true;
                const view = node.ownerDocument && node.ownerDocument.defaultView;
                if (view && view.getComputedStyle) return view.getComputedStyle(node).display === 'none';
              } catch (e) { }
              return false;
            };
            const isCloneId = (id) => /_\d+$/.test(String(id || ''));

            // (1) Loại phần tử nằm trong template gốc ẩn (không có hậu tố số)
            const nonTemplateEls = els.filter(el => {
              const tpl = getTplContainer(el);
              if (tpl && !isCloneId(tpl.id) && (tpl.id === 'template_Internet' || isInlineHidden(tpl))) return false;
              return true;
            });
            if (nonTemplateEls.length > 0) els = nonTemplateEls;

            // (2) Nếu phần tử trải trên nhiều bản clone, chỉ chấm bản học viên đang thao tác:
            //     ưu tiên bản đang mở rộng (.ChangeArea hiển thị), sau đó bản có hậu tố lớn nhất (mới tạo nhất).
            const instMap = new Map();
            els.forEach(el => {
              const c = getTplContainer(el);
              if (c && isCloneId(c.id)) {
                if (!instMap.has(c)) instMap.set(c, []);
                instMap.get(c).push(el);
              }
            });
            if (instMap.size > 1) {
              const suffixOf = (c) => parseInt((String(c.id).match(/_(\d+)$/) || [])[1] || '-1', 10);
              const isExpanded = (c) => {
                try {
                  const ca = c.querySelector && c.querySelector('.ChangeArea');
                  return Boolean(ca) && !isInlineHidden(ca);
                } catch (e) { return false; }
              };
              const conts = Array.from(instMap.keys()).filter(c => !isInlineHidden(c));
              const candidates = conts.length > 0 ? conts : Array.from(instMap.keys());
              const expanded = candidates.filter(isExpanded);
              const pool = (expanded.length > 0 ? expanded : candidates).sort((a, b) => suffixOf(b) - suffixOf(a));
              els = instMap.get(pool[0]);
            }

            // Tìm xem có phần tử nào khớp với expectedVal không
            let chosenEl = els[0];
            for (const candEl of els) {
              let candVal = '';
              if (candEl.type === 'checkbox' || candEl.type === 'radio') {
                candVal = candEl.checked ? (candEl.value || 'true') : 'false';
              } else {
                let rawVal = candEl.value !== undefined ? candEl.value : (candEl.textContent || '');
                // Xử lý đặc biệt cho các ô password bị router (như ZTE BE12000) mask thành chuỗi toàn khoảng trắng/tabs "\t\t\t\t\t\t"
                if (candEl.type === 'password' || (candEl.classList && candEl.classList.contains('SpecialPassword')) || (candEl.id && candEl.id.toLowerCase().includes('password'))) {
                  const isMaskedOnly = (typeof rawVal === 'string') && (rawVal.replace(/[\t\s]/g, '') === '');
                  if (isMaskedOnly) {
                    if (candEl._ftcRealValue) {
                      rawVal = candEl._ftcRealValue;
                    } else if (candEl.dataset && candEl.dataset.ftcRealValue) {
                      rawVal = candEl.dataset.ftcRealValue;
                    } else if (candEl.getAttribute && candEl.getAttribute('data-ftc-real-value')) {
                      rawVal = candEl.getAttribute('data-ftc-real-value');
                    }
                  }
                }
                candVal = (rule.trim !== false) ? String(rawVal).trim() : String(rawVal);
              }
              const compVal = (rule.trim !== false) ? String(candVal).trim() : String(candVal);

              let candidateMatch = false;
              if (rule.type === 'text_exact') {
                candidateMatch = compVal === expectedVal;
              } else if (rule.type === 'case_insensitive') {
                candidateMatch = compVal.toLowerCase() === expectedVal.toLowerCase();
              } else if (rule.type === 'contains') {
                candidateMatch = compVal.includes(expectedVal);
              } else if (rule.type === 'any_of') {
                const choices = Array.isArray(rule.expected)
                  ? rule.expected.map(v => String(v).trim())
                  : String(rule.expected).split(',').map(v => v.trim());
                candidateMatch = choices.some(v => compVal === v);
              } else if (rule.type === 'element_exists') {
                candidateMatch = true;
              } else {
                candidateMatch = compVal === expectedVal;
              }

              if (candidateMatch) {
                chosenEl = candEl;
                actualValue = compVal;
                isMatch = true;
                break;
              }
            }

            if (!isMatch) {
              // Nếu chưa khớp, ưu tiên lấy radio/checkbox đang được chọn (checked), hoặc phần tử đã được nhập liệu (khác rỗng), hoặc phần tử cuối
              const activeRadio = els.find(e => (e.type === 'checkbox' || e.type === 'radio') && e.checked);
              const nonEmptyEl = activeRadio || els.find(e => {
                let v = (e.value || '').trim();
                if (v === '' && (e._ftcRealValue || (e.dataset && e.dataset.ftcRealValue))) {
                  v = (e._ftcRealValue || e.dataset.ftcRealValue).trim();
                }
                return v !== '';
              }) || els[els.length - 1];
              if (nonEmptyEl) {
                chosenEl = nonEmptyEl;
                if (chosenEl.type === 'checkbox' || chosenEl.type === 'radio') {
                  actualValue = chosenEl.checked ? (chosenEl.value || 'true') : 'false';
                } else {
                  let rawVal = chosenEl.value !== undefined ? chosenEl.value : (chosenEl.textContent || '');
                  if (chosenEl.type === 'password' || (chosenEl.classList && chosenEl.classList.contains('SpecialPassword')) || (chosenEl.id && chosenEl.id.toLowerCase().includes('password'))) {
                    const isMaskedOnly = (typeof rawVal === 'string') && (rawVal.replace(/[\t\s]/g, '') === '');
                    if (isMaskedOnly) {
                      if (chosenEl._ftcRealValue) {
                        rawVal = chosenEl._ftcRealValue;
                      } else if (chosenEl.dataset && chosenEl.dataset.ftcRealValue) {
                        rawVal = chosenEl.dataset.ftcRealValue;
                      } else if (chosenEl.getAttribute && chosenEl.getAttribute('data-ftc-real-value')) {
                        rawVal = chosenEl.getAttribute('data-ftc-real-value');
                      }
                    }
                  }
                  actualValue = (rule.trim !== false) ? String(rawVal).trim() : String(rawVal);
                }
              }
            }

            // Fallback: nếu giá trị đọc từ input rỗng nhưng trước đó đã lưu thành công vào session cache
            if (!isMatch && (!actualValue || actualValue === '')) {
              const isScopeValid = (window._sessionRuleCacheScope === currentLessonKey) || Boolean(
                window._sessionRuleCacheScope === `${effectiveDeviceId}_${activeLessonId}` ||
                ((effectiveDeviceId === 'ac1000cv2' || effectiveDeviceId === 'sim_ac1000cv2') && window._sessionRuleCacheScope && window._sessionRuleCacheScope.includes('ac1000cv2'))
              );
              const cached = isScopeValid && (
                (_trackingSession && _trackingSession.ruleCache && _trackingSession.ruleCache[rule.id]) ||
                (window._sessionRuleCache && window._sessionRuleCache[rule.id])
              );
              if (cached && cached.actualValue && cached.isMatch) {
                actualValue = cached.actualValue;
                isSaved = true;
                isMatch = true;
              }
            }
            break;
          }
        } catch (e) { }
      }

      // Nếu không tìm thấy element trong các frame hiện hành (do học viên đã chuyển trang khác như LAN, Wi-Fi...)
      // thì kiểm tra xem rule này đã từng được nhập và lưu thành công trong phiên làm việc hiện tại hay chưa (Session Cache)
      if (!elementFound) {
        const isScopeValid = (window._sessionRuleCacheScope === currentLessonKey);
        const cached = isScopeValid && (
          (_trackingSession && _trackingSession.ruleCache && _trackingSession.ruleCache[rule.id]) ||
          (window._sessionRuleCache && window._sessionRuleCache[rule.id])
        );
        if (cached) {
          elementFound = true;
          actualValue = cached.actualValue;
          isSaved = cached.isSaved;
          isMatch = cached.isMatch;
        } else if (evaluatedLessonId === 'LAB_AX3000S_02' || evaluatedLessonId === 'LAB_AX3000S_AP_02') {
          // Fallback cho AX3000S bài 2: nếu đã bấm lưu 2.4G và simulator lưu vào SIM.RADIOS[0]
          for (const d of allDocs) {
            try {
              const sim = (d.defaultView && d.defaultView.SIM) || (window.SIM);
              if (sim && sim.RADIOS && sim.RADIOS[0]) {
                const r = sim.RADIOS[0];
                if (rule.id === 'wifi_bw' && r.bandwidth) {
                  elementFound = true;
                  actualValue = r.bandwidth;
                  isMatch = (r.bandwidth === expectedVal);
                  isSaved = Boolean(window._ftc2gSaved || d._ftc2gSaved || d._ftcIsSaved);
                  break;
                } else if (rule.id === 'wifi_ssid' && r.ssid) {
                  elementFound = true;
                  actualValue = r.ssid;
                  isMatch = (r.ssid === expectedVal);
                  isSaved = Boolean(window._ftc2gSaved || d._ftc2gSaved || d._ftcIsSaved);
                  break;
                } else if (rule.id === 'wifi_key' && r.password) {
                  elementFound = true;
                  actualValue = r.password;
                  isMatch = (r.password === expectedVal);
                  isSaved = Boolean(window._ftc2gSaved || d._ftc2gSaved || d._ftcIsSaved);
                  break;
                }
              }
            } catch (e) { }
          }
        }
      }

      // Nếu thiết bị có thông báo "Your data have been stored!" (BE12000), ghi nhận trạng thái đã lưu
      if (hasStoredNotification) {
        isSaved = true;
      }

      // AX3000GZ V2 is graded only from actions performed in the current attempt.
      // Autofill, simulator defaults, and previous-attempt values are not user work.
      const isAx3000gzV2Rule = String(effectiveDeviceId || '').trim().replace(/^DEV_/i, '').toLowerCase() === 'ax3000gz_v2' ||
        String(effectiveDeviceId || '').trim().replace(/^DEV_/i, '').toLowerCase() === 'ac1000z';
      if (isMatch && isAx3000gzV2Rule && rule.requireInteraction !== false) {
        const currentAttemptId = getCurrentAttemptId();
        const attemptEvidence = getAttemptRuleEvidence(rule.id, currentAttemptId, _trackingSession);

        if (!attemptEvidence.interactionAt) {
          isMatch = false;
          missingCurrentAttemptInteraction = true;
        } else if (!attemptEvidence.savedAfterInteraction) {
          isMatch = false;
          isSaved = false;
          missingCurrentAttemptSave = true;
        }
      }

      const hasSaveForRuleCheck = isSaved || saveRejectedByDevice;
      if (isMatch) {
        // Bắt buộc trang chứa phần tử phải được bấm Save/Apply thành công
        // (Nếu đã bấm Save & Apply nhưng thiết bị từ chối lưu do lỗi validation,
        // vẫn chấm đúng/sai theo giá trị từng tiêu chí và báo lỗi từ chối lưu ở 1 mục riêng.)
        if (isSaveRequiredDevice(effectiveDeviceId) && !hasSaveForRuleCheck) {
          isMatch = false;
        }
      }

      // Cập nhật hoặc đồng bộ bộ nhớ đệm phiên (Session Cache):
      // - Nếu phần tử tìm thấy và đã được lưu thành công: lưu vào cache để dùng khi học viên chuyển trang khác
      // - Nếu phần tử tìm thấy trên trang đang mở nhưng chưa được lưu (bị sửa đổi): xóa khỏi cache để tránh dùng lại giá trị cũ
      if (elementFound) {
        if (isSaved) {
          if (!window._sessionRuleCache || window._sessionRuleCacheScope !== currentLessonKey) {
            window._sessionRuleCache = {};
            window._sessionRuleCacheScope = currentLessonKey;
          }
          window._sessionRuleCache[rule.id] = {
            actualValue: actualValue,
            isSaved: isSaved,
            isMatch: isMatch
          };
          if (_trackingSession) {
            if (!_trackingSession.ruleCache) _trackingSession.ruleCache = {};
            _trackingSession.ruleCache[rule.id] = {
              actualValue: actualValue,
              isSaved: isSaved,
              isMatch: isMatch
            };
          }
        } else {
          const isActuallyInDom = allDocs.some(d => {
            try {
              if ((evaluatedLessonId === 'LAB_AX3000S_02' || evaluatedLessonId === 'LAB_AX3000S_AP_02') && rule.id === 'wifi_bw') {
                const sel = d.querySelector(rule.selector);
                if (!sel) return false;
                let is5g = false;
                try {
                  if (sel.closest && (sel.closest('[id="11n_BandWidth5G"]') || (function(){ try { return sel.closest('#11n_BandWidth5G'); } catch(e){ return null; } })())) {
                    is5g = true;
                  }
                } catch (e) { }
                try {
                  if (!is5g && sel.querySelector && sel.querySelector('option[value="80Mhz"]')) {
                    is5g = true;
                  }
                } catch (e) { }
                try {
                  if (!is5g) {
                    const isInside2g = Boolean(sel.closest && (sel.closest('[id="11n_BandWidth"]') || (function(){ try { return sel.closest('#11n_BandWidth'); } catch(e){ return null; } })()));
                    if (!isInside2g) {
                      const has5gBlock = Boolean(d.querySelector && (d.querySelector('[id="11n_BandWidth5G"]') || d.getElementById('11n_BandWidth5G') || (function(){ try { return d.querySelector('#11n_BandWidth5G'); } catch(e){ return null; } })()));
                      if (has5gBlock) is5g = true;
                    }
                  }
                } catch (e) { }
                return !is5g;
              }
              return d.querySelector(rule.selector) !== null;
            } catch (e) { return false; }
          });
          if (isActuallyInDom) {
            const isAc1000Saved = (effectiveDeviceId === 'ac1000cv2' || effectiveDeviceId === 'sim_ac1000cv2') && window._hasClickedSaveInGuide;
            if (!isAc1000Saved) {
              if (window._sessionRuleCache && window._sessionRuleCacheScope === currentLessonKey) {
                delete window._sessionRuleCache[rule.id];
              }
              if (_trackingSession && _trackingSession.ruleCache) delete _trackingSession.ruleCache[rule.id];
            }
          }
        }
      }

      if (isMatch) {
        passedCount++;
      }

      let msg = '';
      if (isMatch) {
        msg = 'Chính xác';
      } else {
        if (missingCurrentAttemptInteraction) {
          msg = 'Chưa thao tác trường này trong lượt làm hiện tại';
        } else if (missingCurrentAttemptSave) {
          msg = 'Chưa bấm Apply sau khi thay đổi trong lượt làm hiện tại';
        } else if (isSaveRequiredDevice(effectiveDeviceId) && elementFound && !hasSaveForRuleCheck) {
          msg = 'Chưa bấm Save để lưu cấu hình';
        } else {
          msg = `Mong muốn: "${gradingDisplayValue(rule, expectedVal)}", Thực tế: "${gradingDisplayValue(rule, actualValue) || 'Trống'}"`;
        }
      }

      let displayExpected = rule.displayExpected || gradingDisplayValue(rule, expectedVal);
      let displayActual = gradingDisplayValue(rule, actualValue);
      if (rule.selector && rule.selector.includes('dhcpTypeRadio')) {
        if (actualValue === '1' || actualValue === 'true') displayActual = 'Bật/Enable';
        else if (actualValue === '0' || actualValue === 'false') displayActual = 'Tắt/Disable';
        else if (actualValue === '2') displayActual = 'Relay';
      }

      details.push({
        id: rule.id,
        name: rule.name,
        expected: displayExpected,
        actual: (isSaveRequiredDevice(effectiveDeviceId) && elementFound && !hasSaveForRuleCheck) ? `${displayActual} (Chưa lưu)` : (displayActual || '(Chưa nhập / Chưa tìm thấy)'),
        passed: isMatch,
        message: msg
      });
    });

    allDocs.forEach(doc => {
      try {
        const activeWarn = getDocValidationWarning(doc);
        if (activeWarn) {
          doc._ftcIsSaved = false;
          doc._ftcSaveRejected = true;
          doc._ftcLastValidationError = activeWarn;
        }
        if (doc._ftcSaveRejected && !deviceValidationError) {
          deviceValidationError = doc._ftcLastValidationError || activeWarn || 'Cấu hình không hợp lệ trên thiết bị';
        }
      } catch (e) { }
    });

    // === BỘ LỌC AUTO-BASELINE (TÌM THAO TÁC THỪA NGOÀI HƯỚNG DẪN) ===
    let unexpectedErrors = evaluateAutoBaseline(allDocs, rules, lesson);

    // Cập nhật kết quả passed: Chỉ pass khi đủ rule, không có lỗi xác thực thiết bị VÀ không có thao tác ngoài hướng dẫn
    const criteria = rules;
    const hasUnexpected = unexpectedErrors.length > 0;
    const hasDeviceValidationError = Boolean(deviceValidationError);
    const passed = (passedCount === criteria.length) && !hasUnexpected && !hasDeviceValidationError;

    let finalTotalRules = rules.length + unexpectedErrors.length + (hasDeviceValidationError ? 1 : 0);

    if (hasDeviceValidationError) {
      details.push({
        id: 'device_validation_error',
        name: 'Lỗi xác thực trên thiết bị (Chưa lưu được cấu hình)',
        expected: 'Thiết bị lưu cấu hình thành công (không có cảnh báo lỗi)',
        actual: deviceValidationError,
        passed: false,
        message: 'Thiết bị báo lỗi, chưa lưu được cấu hình: ' + deviceValidationError
      });
    }

    // Đẩy TẤT CẢ lỗi thao tác ngoài hướng dẫn vào danh sách details
    unexpectedErrors.forEach(err => {
      details.push({
        id: 'unexpected_change_' + Math.random().toString(36).slice(2),
        name: 'Thao tác ngoài hướng dẫn: ' + err.label,
        expected: err.expected,
        actual: err.actual,
        passed: false,
        message: 'Thao tác ngoài luồng hướng dẫn bài học'
      });
    });
    // ===============================================

    return {
      passed: passed,
      passedCount: passedCount,
      totalRules: finalTotalRules,
      details: details
    };
  }

  let _submitInFlight = false;

  function submitLab() {
    if (_submitInFlight) return;
    const device = DEVICES.find(d => d.id === currentDeviceId);
    const lesson = getCurrentLesson();
    if (!device || !lesson) return;

    // Dừng đồng hồ và lấy thời gian chính xác
    const durationSec = stopPracticeTimer();
    let meshGradePreSynced = false;

    const setSubmitBtnBusy = function (busy) {
      if (!btnSubmitLab) return;
      if (busy) {
        btnSubmitLab.disabled = true;
        if ('textContent' in btnSubmitLab) {
          if (!btnSubmitLab._ftcOrigLabel) {
            btnSubmitLab._ftcOrigLabel = btnSubmitLab.textContent;
          }
          btnSubmitLab.textContent = '⏳ Đang chấm...';
        }
      } else {
        if (currentMode === 'practice') {
          btnSubmitLab.disabled = false;
        }
        if ('textContent' in btnSubmitLab && btnSubmitLab._ftcOrigLabel) {
          btnSubmitLab.textContent = btnSubmitLab._origLabel || btnSubmitLab._ftcOrigLabel;
        }
      }
    };

    const finalizeSubmission = function () {
      _submitInFlight = false;
      setSubmitBtnBusy(false);

      // Chấm điểm (chỉ buộc XHR đồng bộ nếu async syncMeshGradingStateForSubmit chưa nạp kết quả tươi cho lượt nộp này)
      if (typeof window !== 'undefined') window._forceFreshMeshGrade = !meshGradePreSynced;
      let evalResult = null;
      try {
        evalResult = evaluateLesson(device, lesson);
      } finally {
        if (typeof window !== 'undefined') window._forceFreshMeshGrade = false;
      }

      // Lưu kết quả tạm để nút modal dùng khi cần thiết
      _lastEvalResult = evalResult;
      _lastSubmitDurationSec = durationSec;

      if (!evalResult || evalResult.gradable === false) {
        setTrackingSaveStatus('warning', 'Bài thực hành chưa có đủ tiêu chí chấm nên kết quả không được ghi nhận.');
        showGradingModal(evalResult, device, lesson, currentMode, durationSec);
        return;
      }

      // =========================================================================
      // [GỬI TEAM DATA] LƯU Ý VỀ LUỒNG TRACKING API 
      // - Vị trí: Tracking được gọi ngay khi KTV ấn nút "Nộp Bài" (submitLab).
      // - Phân luồng: 
      //   + Chế độ Hướng dẫn (guide): CHỈ gửi log khi ĐẠT 100% (passed = true). 
      //     Các lần KTV nộp thử bị Rớt (FAIL) sẽ bị bỏ qua để tránh rác DB.
      //   + Chế độ Thực hành (practice): LUÔN gửi log (Cả PASS và FAIL) ngay lúc bấm.
      // =========================================================================
      setTrackingSaveStatus('', '');
      if (_guestGuideMode) {
        setTrackingSaveStatus('warning', 'Chế độ khách chỉ chấm tại trình duyệt; kết quả và tiến độ không được lưu.');
        showGradingModal(evalResult, device, lesson, currentMode, durationSec);
        return;
      }
      if (currentMode === 'practice' || (currentMode === 'guide' && evalResult.passed)) {
        // Bắt đầu lưu song song (khóa nút đóng/làm lại cho đến khi lưu xong hoặc vào outbox) và mở bảng điểm ngay lập tức
        const savePromise = sendTrackingTimer(evalResult, durationSec);
        showGradingModal(evalResult, device, lesson, currentMode, durationSec);
        Promise.resolve(savePromise).catch(function () { return false; });
      } else {
        setTrackingSaveStatus('warning', 'Lần thử ở chế độ Hướng dẫn chưa đạt nên không được ghi vào tiến độ.');
        showGradingModal(evalResult, device, lesson, currentMode, durationSec);
      }
    };

    if (
      lesson &&
      lesson.isMeshTopologyLab &&
      deviceIframe &&
      deviceIframe.contentWindow &&
      typeof deviceIframe.contentWindow.syncMeshGradingStateForSubmit === 'function'
    ) {
      _submitInFlight = true;
      setSubmitBtnBusy(true);
      Promise.resolve()
        .then(function () {
          return deviceIframe.contentWindow.syncMeshGradingStateForSubmit(lesson.id);
        })
        .then(function (ok) {
          meshGradePreSynced = Boolean(ok);
        })
        .catch(function (err) {
          console.warn('[Grading] syncMeshGradingStateForSubmit fallback:', err);
        })
        .finally(finalizeSubmission);
      return;
    }

    if (typeof lesson.syncStateForGrading === 'function') {
      _submitInFlight = true;
      setSubmitBtnBusy(true);
      Promise.resolve()
        .then(function () {
          return lesson.syncStateForGrading(device, lesson, currentMode);
        })
        .catch(function (err) {
          console.warn('[Grading] syncStateForGrading fallback:', err);
        })
        .finally(finalizeSubmission);
      return;
    }

    finalizeSubmission();
  }

  function showGradingModal(res, device, lesson, mode, durationSec) {
    if (!gradingModal) return;

    const mins = Math.floor(durationSec / 60);
    const secs = durationSec % 60;
    const timeStr = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

    if (gmMetaDevice) gmMetaDevice.textContent = (device && device.name) ? device.name : 'Thiết bị';
    if (gmMetaLesson) gmMetaLesson.textContent = (lesson && (lesson.displayTitle || lesson.title)) ? (lesson.displayTitle || lesson.title) : 'Bài học';
    if (gmMetaMode) gmMetaMode.textContent = (mode === 'guide' ? '💡 Hướng dẫn' : '⚡ Thực hành');
    if (gmMetaTime) gmMetaTime.textContent = timeStr;

    const gmHeaderEl = typeof document.getElementById === 'function' ? document.getElementById('gm-header') : null;
    const gmFoxMascot = typeof document.getElementById === 'function' ? document.getElementById('gm-fox-mascot') : null;
    if (res.passed) {
      if (gmHeaderEl && gmHeaderEl.classList) {
        gmHeaderEl.classList.add('is-pass');
        gmHeaderEl.classList.remove('is-retry');
      }
      if (gmFoxMascot && gmFoxMascot.classList) {
        gmFoxMascot.classList.add('is-pass');
        gmFoxMascot.classList.remove('is-retry');
      }
      if (gmIcon) gmIcon.textContent = '🎉';
      if (gmTitle) gmTitle.textContent = isNoConfigDevice() ? 'KẾT QUẢ: HOÀN THÀNH' : 'KẾT QUẢ: ĐẠT';
      if (isNoConfigDevice()) {
        const deviceLabel = (device && device.name) ? device.name : 'AP BE15000Z';
        if (gmSubtitle) gmSubtitle.textContent = `Đã ghi nhận khảo sát thiết bị ${deviceLabel} thành công!`;
        if (gmStatusBox) gmStatusBox.className = 'gm-status-box';
        if (gmStatusTitle) gmStatusTitle.textContent = '✔ ĐÃ HOÀN THÀNH XEM THIẾT BỊ';
        if (gmStatusDesc) gmStatusDesc.textContent = `Đã lưu kết quả khảo sát thiết bị ${deviceLabel} vào hệ thống dashboard.`;
      } else {
        if (gmSubtitle) gmSubtitle.textContent = 'Chúc mừng bạn đã cấu hình chính xác bài thực hành!';
        if (gmStatusBox) gmStatusBox.className = 'gm-status-box';
        if (gmStatusTitle) gmStatusTitle.textContent = '✔ ĐẠT TOÀN BỘ TIÊU CHÍ (100%)';
        if (gmStatusDesc) gmStatusDesc.textContent = 'Cấu hình hoàn toàn trùng khớp với thông số kỹ thuật chuẩn của FPT Telecom.';
      }
      // ĐẠT: hiện nút "Hoàn tất", ẩn nút "Quay lại làm từ đầu"
      if (btnModalClose) btnModalClose.style.display = '';
      if (btnModalRetry) btnModalRetry.style.display = 'none';
    } else {
      if (gmHeaderEl && gmHeaderEl.classList) {
        gmHeaderEl.classList.add('is-retry');
        gmHeaderEl.classList.remove('is-pass');
      }
      if (gmFoxMascot && gmFoxMascot.classList) {
        gmFoxMascot.classList.add('is-retry');
        gmFoxMascot.classList.remove('is-pass');
      }
      if (gmIcon) gmIcon.textContent = '⚠️';
      if (gmTitle) gmTitle.textContent = 'KẾT QUẢ: CHƯA ĐẠT';
      if (gmSubtitle) gmSubtitle.textContent = 'Một số thông số cấu hình chưa đúng với yêu cầu đề bài.';
        if (gmStatusBox) gmStatusBox.className = 'gm-status-box failed';
        if (gmStatusTitle) gmStatusTitle.textContent = `✖ CHƯA ĐẠT (${res.passedCount}/${res.totalRules} tiêu chí đúng)`;

        if (mode === 'guide' || !_lastEvalResult) {
          if (gmStatusDesc) gmStatusDesc.textContent = 'Vui lòng kiểm tra lại các lỗi bên dưới, đóng bảng này và sửa lỗi.';
          if (btnModalRetry) {
            btnModalRetry.style.display = '';
            btnModalRetry.innerHTML = '<span>✖ Đóng & Sửa lỗi</span>';
          }
        } else {
          if (gmStatusDesc) gmStatusDesc.textContent = 'Vui lòng quay lại và thực hiện lại bài thực hành từ đầu.';
          if (btnModalRetry) {
            btnModalRetry.style.display = '';
            btnModalRetry.innerHTML = '<span>↩ Quay lại làm từ đầu</span>';
          }
        }
        // CHUA DAT: an nut "Hoan tat", chi giu nut sua loi / lam lai
        if (btnModalClose) btnModalClose.style.display = 'none';
      }

    // Render danh sách checklist — chỉ hiện tiêu chí SAI, giữ header phân biệt phần
    if (gmChecklistBody) {
      gmChecklistBody.innerHTML = '';
      const checklistSection = gmChecklistBody.closest('table, .gm-checklist-wrap, section');

      // Lọc ra các tiêu chí thực sự (bỏ header) bị sai
      const failedRealItems = res.details.filter(item => !item._isHeader && !item.passed);

      if (failedRealItems.length === 0) {
        // Tất cả đúng: ẩn bảng
        if (checklistSection) checklistSection.style.display = 'none';
      } else {
        if (checklistSection) checklistSection.style.display = '';

        // Xác định section nào có lỗi (kể cả hint & item thực)
        const has24GFail = failedRealItems.some(i => i.id.startsWith('2.4G_') || i.id === '_24g_hint');
        const has5GFail = failedRealItems.some(i => i.id.startsWith('5G_') || i.id === '_5g_hint');

        res.details.forEach(item => {
          // Header row: chỉ vẽ nếu section đó có lỗi
          if (item._isHeader) {
            const shouldShow = (item.id === '_header_24g' && has24GFail) ||
              (item.id === '_header_5g' && has5GFail);
            if (!shouldShow) return;
            const tr = document.createElement('tr');
            tr.innerHTML = `
              <td colspan="4" style="background:#1e293b;color:#94a3b8;font-weight:700;
                font-size:11px;letter-spacing:1px;padding:6px 10px;text-align:center;">
                ${escapeHTML(item.name)}
              </td>
            `;
            gmChecklistBody.appendChild(tr);
            return;
          }
          // Hint row (trang chưa mở): hiển thị dạng cảnh báo nổi bật
          if (item.id === '_24g_hint' || item.id === '_5g_hint') {
            const tr = document.createElement('tr');
            tr.innerHTML = `
              <td colspan="4" style="background:#7c2d12;color:#fed7aa;font-size:12px;
                padding:6px 10px;font-style:italic;">
                ⚠ ${escapeHTML(item.expected)}
              </td>
            `;
            gmChecklistBody.appendChild(tr);
            return;
          }
          // Tiêu chí thường: chỉ vẽ nếu sai
          if (item.passed) return;
          const tr = document.createElement('tr');
          tr.innerHTML = `
            <td><strong>${escapeHTML(item.name)}</strong></td>
            <td><code class="gm-code-val">${escapeHTML(item.expected)}</code></td>
            <td><code class="gm-code-val" style="color:#b91c1c; font-weight:700;">${escapeHTML(item.actual)}</code></td>
            <td><span class="gm-badge-fail">✖ Sai</span></td>
          `;
          gmChecklistBody.appendChild(tr);
        });
      }
    }

    gradingModal.style.display = 'flex';
    gradingModal.setAttribute('aria-hidden', 'false');
    window.requestAnimationFrame(() => {
      const target = btnModalClose && btnModalClose.style.display !== 'none' ? btnModalClose : btnModalRetry;
      target?.focus();
    });
  }

  function hideGradingModal() {
    if (gradingModal) {
      gradingModal.style.display = 'none';
      gradingModal.setAttribute('aria-hidden', 'true');
    }
  }

  // ── Tracking API ─────────────────────────────────────────────────
  function reserveTrackingTimerStart(session) {
    if (!session || !_currentUser) return Promise.resolve(false);
    const labId = session.lesson && session.lesson.id
      ? session.lesson.id
      : (session.lesson && session.lesson.title ? session.lesson.title : '');
    return fetchWithRetry('/api/index.php/tracking/timer/start', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        submission_id: session.submissionId,
        lab_id: labId,
        mode: session.mode,
        started_at: session.startedAt
      })
    }, 5000, 1, { exponential: true, baseDelayMs: 400 })
      .then(function (res) {
        if (!res.ok) {
          return res.json().catch(function () { return {}; }).then(function (err) {
            const message = err && err.error && err.error.message
              ? err.error.message
              : `Không khởi tạo được phiên (HTTP ${res.status}).`;
            throw new Error(message);
          });
        }
        return res.json();
      })
      .then(function (data) {
        const item = data && data.item ? data.item : {};
        session.attemptNo = item.practice_attempt_no == null ? null : Number(item.practice_attempt_no);
        session.serverSessionId = item.session_id || '';
        return true;
      })
      .catch(function (err) {
        console.warn('[Tracking] Chưa thể giữ số thứ tự phiên; máy chủ sẽ cấp số khi lưu kết quả:', err);
        return false;
      });
  }

  function finalizeAbandonedTrackingSession(session, durationSec) {
    if (!session || !_currentUser) return Promise.resolve(false);
    const labId = session.lesson && session.lesson.id
      ? session.lesson.id
      : (session.lesson && session.lesson.title ? session.lesson.title : '');
    const user = _currentUser;
    const finish = function () {
      return fetch('/api/index.php/tracking/timer', {
        method: 'POST',
        credentials: 'include',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          submission_id: session.submissionId,
          technician_id: user.technician_id,
          name: user.name,
          email: user.email || undefined,
          lab_id: labId,
          mode: session.mode,
          started_at: session.startedAt,
          finished_at: new Date().toISOString(),
          duration_sec: durationSec || 0,
          status: 'abandoned'
        })
      })
        .then(function (response) {
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          session.finalized = true;
          return true;
        })
        .catch(function (error) {
          console.warn('[Tracking] Không thể ghi nhận phiên đã dừng:', error);
          return false;
        });
    };
    return Promise.resolve(session.startPromise).then(finish);
  }

  /**
   * Gửi thông tin phiên thực hành lên server qua POST /api/index.php/tracking/timer.
   * Được gọi DUY NHẤT 1 LẦN khi KTV bấm nút trên modal kết quả.
   * @param {object|null} evalResult - Kết quả chấm điểm
   * @param {number} durationSec - Thời gian làm bài (giây), lấy từ đồng hồ đã dừng
   */
  function setTrackingSaveStatus(status, message, recoveryAction) {
    if (!gmSaveStatus) return;
    gmSaveStatus.hidden = !message;
    gmSaveStatus.className = `gm-save-status${status ? ` is-${status}` : ''}`;
    gmSaveStatus.replaceChildren();
    if (!message) return;

    const text = document.createElement('span');
    text.textContent = message;
    gmSaveStatus.appendChild(text);
    if (recoveryAction) {
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'gm-save-retry';
      retry.textContent = recoveryAction === 'login' ? 'Đăng nhập lại' : 'Thử lưu lại';
      retry.addEventListener('click', function () {
        if (recoveryAction === 'login') {
          redirectToLogin('session-expired');
          return;
        }
        sendTrackingTimer(_lastEvalResult, _lastSubmitDurationSec, _lastTrackingPayload);
      });
      gmSaveStatus.appendChild(retry);
    }
  }

  function setTrackingActionsDisabled(disabled) {
    [btnModalRetry, btnModalClose].forEach(button => {
      if (button) button.disabled = disabled;
    });
  }

  // ── Tracking outbox: không mất kết quả khi DB/API tạm lỗi ──────────
  const TRACKING_OUTBOX_KEY = 'ftc_tracking_outbox_v1';
  const TRACKING_OUTBOX_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  const TRACKING_OUTBOX_MAX_ITEMS = 20;
  const TRACKING_OUTBOX_FLUSH_MS = 45 * 1000;
  let trackingOutboxFlushing = false;
  let trackingOutboxTimer = null;

  function readTrackingOutbox() {
    try {
      const items = JSON.parse(localStorage.getItem(TRACKING_OUTBOX_KEY) || '[]');
      const now = Date.now();
      return Array.isArray(items)
        ? items.filter(function (item) {
          return item && item.payload && item.payload.submission_id
            && now - Number(item.savedAt || 0) < TRACKING_OUTBOX_TTL_MS;
        })
        : [];
    } catch (error) {
      return [];
    }
  }

  function writeTrackingOutbox(items) {
    try {
      if (items.length) {
        localStorage.setItem(TRACKING_OUTBOX_KEY, JSON.stringify(items.slice(-TRACKING_OUTBOX_MAX_ITEMS)));
      } else {
        localStorage.removeItem(TRACKING_OUTBOX_KEY);
      }
      return true;
    } catch (error) {
      return false;
    }
  }

  function enqueueTrackingResult(payload) {
    if (!payload || !payload.submission_id) return false;
    const items = readTrackingOutbox().filter(function (item) {
      return item.payload.submission_id !== payload.submission_id;
    });
    items.push({ payload: payload, savedAt: Date.now() });
    const saved = writeTrackingOutbox(items);
    if (saved) scheduleTrackingOutboxFlush();
    return saved;
  }

  function removeTrackingOutboxItem(submissionId) {
    const items = readTrackingOutbox();
    const remaining = items.filter(function (item) {
      return item.payload.submission_id !== submissionId;
    });
    if (remaining.length !== items.length) writeTrackingOutbox(remaining);
  }

  function isTransientTrackingError(error) {
    const status = error && error.status;
    return !status || status >= 500 || status === 408 || status === 429;
  }

  function scheduleTrackingOutboxFlush() {
    if (!readTrackingOutbox().length) {
      if (trackingOutboxTimer) {
        clearInterval(trackingOutboxTimer);
        trackingOutboxTimer = null;
      }
      return;
    }
    if (!trackingOutboxTimer) {
      trackingOutboxTimer = setInterval(flushTrackingOutbox, TRACKING_OUTBOX_FLUSH_MS);
    }
    flushTrackingOutbox();
  }

  function flushTrackingOutbox() {
    if (trackingOutboxFlushing || !_currentUser || _guestGuideMode) return Promise.resolve();
    const mine = readTrackingOutbox().filter(function (item) {
      return String(item.payload.technician_id) === String(_currentUser.technician_id);
    });
    if (!mine.length) return Promise.resolve();
    trackingOutboxFlushing = true;

    return mine.reduce(function (chain, item) {
      return chain.then(function (keepGoing) {
        if (!keepGoing) return false;
        return fetch('/api/index.php/tracking/timer', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(item.payload)
        }).then(function (res) {
          if (res.ok) {
            removeTrackingOutboxItem(item.payload.submission_id);
            return true;
          }
          if (res.status === 401) return false; // cần đăng nhập lại; giữ nguyên hàng đợi
          if (res.status >= 500 || res.status === 408 || res.status === 429) return false;
          // Server từ chối vĩnh viễn (400/403/409/422...): bỏ để không lặp vô hạn.
          console.warn('[Tracking] Bỏ kết quả trong hàng đợi do server từ chối:', res.status);
          removeTrackingOutboxItem(item.payload.submission_id);
          return true;
        }).catch(function () {
          return false;
        });
      });
    }, Promise.resolve(true)).then(function () {
      trackingOutboxFlushing = false;
      if (!readTrackingOutbox().length && trackingOutboxTimer) {
        clearInterval(trackingOutboxTimer);
        trackingOutboxTimer = null;
      }
    });
  }

  window.addEventListener('online', flushTrackingOutbox);

  function buildTrackingPayload(session, evalResult, durationSec, retryPayload, user) {
    // Đồng bộ thời gian hoàn thành khớp chính xác với started_at + durationSec, chống lệch do độ trễ mạng/kiểm tra phiên
    const safeDuration = Number.isFinite(Number(durationSec)) ? Math.max(0, Math.round(Number(durationSec))) : 0;
    const startedMs = session.startedAt ? new Date(session.startedAt).getTime() : Date.now();
    const finishedAt = new Date(startedMs + (safeDuration * 1000));
    const deviceName = (session.device && session.device.name) ? session.device.name : (session.device && session.device.id ? session.device.id : 'Unknown');
    const labId = session.lesson && session.lesson.id ? session.lesson.id : (session.lesson && session.lesson.title ? session.lesson.title : 'Unknown');

    const payload = retryPayload ? {
      ...retryPayload,
      started_at: session.startedAt,
      finished_at: finishedAt.toISOString(),
      duration_sec: safeDuration
    } : {
      submission_id: session.submissionId,
      technician_id: user.technician_id,
      name: user.name,
      email: user.email || undefined,
      lab_id: labId,
      mode: session.mode,
      device: deviceName,
      started_at: session.startedAt,
      finished_at: finishedAt.toISOString(),
      duration_sec: safeDuration
    };
    if (!retryPayload && evalResult) {
      payload.status = evalResult.passed ? 'completed' : 'failed';
      payload.is_passed = evalResult.passed;
      payload.grading_details = evalResult.details;
    }
    Object.keys(payload).forEach(function (k) {
      if (payload[k] === undefined) delete payload[k];
    });
    return payload;
  }

  function sendTrackingTimer(evalResult, durationSec, retryPayload = null, authenticationChecked = false) {
    if (_guestGuideMode) return Promise.resolve(false);
    if (!_trackingSession) return; // Chưa có phiên nào được bắt đầu
    const session = _trackingSession;
    if (trackingSaveInFlight) return;
    const authRecentlyVerified = Boolean(
      !authenticationChecked &&
      !retryPayload &&
      _currentUser &&
      _trackingLastAuthCheckAt &&
      (Date.now() - _trackingLastAuthCheckAt < TRACKING_AUTH_FRESH_MS)
    );
    if (session.startPromise && !session.startSettled) {
      trackingSaveInFlight = true;
      setTrackingActionsDisabled(true);
      setTrackingSaveStatus('saving', 'Đang lưu kết quả và cập nhật tiến độ...');
      return Promise.race([
        Promise.resolve(session.startPromise).catch(function () { return false; }),
        new Promise(function (resolve) { setTimeout(resolve, 1200); })
      ]).then(function () {
        trackingSaveInFlight = false;
        return sendTrackingTimer(evalResult, durationSec, retryPayload, authenticationChecked || authRecentlyVerified);
      });
    }
    if (!authenticationChecked && !authRecentlyVerified) {
      trackingSaveInFlight = true;
      setTrackingActionsDisabled(true);
      setTrackingSaveStatus('saving', 'Đang kiểm tra phiên đăng nhập trước khi lưu kết quả...');
      return requestCurrentUserSession()
        .then(function (user) {
          trackingSaveInFlight = false;
          if (!user) {
            setTrackingActionsDisabled(false);
            setTrackingSaveStatus('error', 'Phiên đăng nhập đã hết hạn. Kết quả chưa được lưu; vui lòng đăng nhập lại.', 'login');
            return false;
          }
          return sendTrackingTimer(evalResult, durationSec, retryPayload, true);
        })
        .catch(function (error) {
          trackingSaveInFlight = false;
          setTrackingActionsDisabled(false);
          console.warn('[Tracking] Không thể kiểm tra phiên đăng nhập:', error);
          if (isTransientTrackingError(error) && _currentUser
            && enqueueTrackingResult(buildTrackingPayload(session, evalResult, durationSec, retryPayload, _currentUser))) {
            setTrackingSaveStatus('error', 'Hệ thống đang bận. Kết quả đã được lưu tạm trên máy này và sẽ tự gửi lại; đừng xoá dữ liệu trình duyệt.', 'retry');
            return false;
          }
          setTrackingSaveStatus('error', 'Chưa thể kiểm tra phiên đăng nhập do lỗi kết nối.', 'retry');
          return false;
        });
    }
    if (!_currentUser) {
      setTrackingActionsDisabled(false);
      setTrackingSaveStatus('error', 'Phiên đăng nhập đã hết hạn. Kết quả chưa được lưu; vui lòng đăng nhập lại.', 'login');
      return Promise.resolve(false);
    }
    trackingSaveInFlight = true;
    setTrackingActionsDisabled(true);
    setTrackingSaveStatus('saving', 'Đang lưu kết quả và cập nhật tiến độ...');

    // Thông tin KTV từ phiên đăng nhập; server đối chiếu lại danh tính này.
    const payload = buildTrackingPayload(session, evalResult, durationSec, retryPayload, _currentUser);
    _lastTrackingPayload = payload;

    return fetchWithRetry('/api/index.php/tracking/timer', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }, 6000, 2, {
      exponential: true,
      baseDelayMs: 450,
      jitterMs: 450,
      maxDelayMs: 3500,
      retry500: true
    })
      .then(function (res) {
        if (!res.ok) {
          return res.json().catch(function () { return {}; }).then(function (err) {
            const message = err && err.error && err.error.message
              ? err.error.message
              : `Không lưu được kết quả (HTTP ${res.status}).`;
            const requestError = new Error(message);
            requestError.status = res.status;
            requestError.code = err && err.error ? err.error.code : '';
            throw requestError;
          });
        }
        return res.json().then(function (data) {
          console.info('[Tracking] Đã ghi phiên thực hành & chấm điểm:', data);
          const item = data && data.item ? data.item : {};
          session.finalized = true;
          removeTrackingOutboxItem(payload.submission_id);
          const attemptNote = item.practice_attempt_no
            ? ` Lần thực hành ${item.practice_attempt_no}.`
            : '';
          if (item.normalized_saved === false) {
            setTrackingSaveStatus('success', `Đã lưu kết quả luyện tập.${attemptNote} Bài ngoài phạm vi giao không cộng vào tiến độ lớp.`);
          } else {
            setTrackingSaveStatus('success', item.duplicate
              ? `Kết quả này đã được lưu trước đó.${attemptNote}`
              : `Đã lưu kết quả và cập nhật tiến độ thành công.${attemptNote}`);
          }
        });
      })
      .catch(function (err) {
        console.warn('[Tracking] Không thể gửi dữ liệu tracking:', err);
        if (err.status === 401 || err.code === 'auth/unauthenticated') {
          _trackingLastAuthCheckAt = 0;
          applyCurrentUser(null);
          setTrackingSaveStatus('error', 'Phiên đăng nhập đã hết hạn. Kết quả chưa được lưu; vui lòng đăng nhập lại.', 'login');
        } else {
          if (isTransientTrackingError(err) && enqueueTrackingResult(payload)) {
            setTrackingSaveStatus('error', 'Hệ thống đang bận. Kết quả đã được lưu tạm trên máy này và sẽ tự gửi lại; đừng xoá dữ liệu trình duyệt.', 'retry');
          } else {
            setTrackingSaveStatus('error', `Chưa lưu được kết quả: ${err.message || 'lỗi kết nối.'}`, 'retry');
          }
        }
      })
      .finally(function () {
        trackingSaveInFlight = false;
        setTrackingActionsDisabled(false);
      });
  }

  // ── Practice Timer (Đồng hồ realtime trên toolbar) ──────────────
  /**
   * Bắt đầu đồng hồ đếm thời gian, cập nhật mỗi giây lên #practice-timer.
   */
  function startPracticeTimer() {
    // Dọn interval cũ nếu có
    if (_practiceTimerInterval) clearInterval(_practiceTimerInterval);

    _practiceStartTime = new Date();
    _lastSubmitDurationSec = 0;
    _lastEvalResult = null;

    // Cập nhật text ngay lập tức
    if (practiceTimer) {
      practiceTimer.textContent = '⏱ 00:00';
      practiceTimer.classList.remove('stopped');
      practiceTimer.classList.add('running');
    }

    _practiceTimerInterval = setInterval(function () {
      if (!_practiceStartTime) return;
      const elapsed = Math.floor((new Date() - _practiceStartTime) / 1000);
      const mins = Math.floor(elapsed / 60);
      const secs = elapsed % 60;
      if (practiceTimer) {
        practiceTimer.textContent = '⏱ ' + String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
      }

      // Tự động ngắt phiên nếu quá 60 phút (3600 giây)
      if (elapsed >= 3600) {
        alert("Đã hết thời gian thao tác (60 phút). Phiên làm việc sẽ tự động kết thúc và kết quả bị hủy bỏ.");
        backToLesson();
      }
    }, 1000);
  }

  /**
   * Dừng đồng hồ và trả về số giây đã chạy.
   * @returns {number} Số giây từ lúc bắt đầu đến lúc dừng
   */
  function stopPracticeTimer() {
    if (_practiceTimerInterval) {
      clearInterval(_practiceTimerInterval);
      _practiceTimerInterval = null;
    }

    let durationSec = 0;
    if (_practiceStartTime) {
      durationSec = Math.max(0, Math.floor((new Date() - _practiceStartTime) / 1000));
    }

    // Đổi style đồng hồ sang trạng thái "đã dừng"
    if (practiceTimer) {
      practiceTimer.classList.remove('running');
      practiceTimer.classList.add('stopped');
    }

    return durationSec;
  }

  /**
   * Reset đồng hồ về 00:00 và dọn interval.
   */
  function resetPracticeTimer() {
    if (_practiceTimerInterval) {
      clearInterval(_practiceTimerInterval);
      _practiceTimerInterval = null;
    }
    _practiceStartTime = null;

    if (practiceTimer) {
      practiceTimer.textContent = '⏱ 00:00';
      practiceTimer.classList.remove('running', 'stopped');
    }
  }

  // ── Breadcrumb ───────────────────────────────────────────────────
  function setBreadcrumb(parts) {
    if (!parts || parts.length === 0) {
      breadcrumb.innerHTML = '';
      return;
    }

    if (parts.length === 1) {
      breadcrumb.innerHTML =
        `<span>Đang chọn: <b>${parts[0]}</b></span>` +
        `<span style="color:#9ea7ba"> (Vui lòng chọn chức năng bên trái)</span>`;
      return;
    }

    const items = parts.map((p, i) => {
      if (i === parts.length - 1) {
        return `<span class="bc-active">${p}</span>`;
      }
      return `<span>${p}</span>`;
    });
    breadcrumb.innerHTML = items.join('<span class="bc-sep">></span>');
  }

  // ── Sidebar Toggle ───────────────────────────────────────────────
  function toggleSidebar() {
    sidebar.classList.toggle('collapsed');
  }

  // ── Dashboard Button (admin only) ──────────────────────────────────
  const btnDashboard = document.getElementById('btn-dashboard');
  if (btnDashboard) {
    btnDashboard.addEventListener('click', function () {
      window.location.href = '/dashboard-authen/';
    });
  }

  window.addEventListener('message', function (ev) {
    if (!ev || !ev.data || typeof ev.data !== 'object') return;
    if (ev.data.type === 'FTC_MESH_TOPO_CHECKED') {
      window._ftcTopoChecked = true;
      if (currentMode === 'guide') {
        setTimeout(applyGuidePopups, 30);
        setTimeout(applyGuidePopups, 120);
        setTimeout(applyGuidePopups, 300);
      }
    }
    if (ev.data.type === 'fpt_mesh_fw_saved' || ev.data.type === 'FTC_MESH_LAB_SAVED' || ev.data.type === 'FTC_CANVAS_TOPOLOGY_CHANGED') {
      window._hasClickedSaveInGuide = true;
      if (ev.data.type === 'FTC_MESH_LAB_SAVED') {
        if (ev.data.config && ev.data.config.meshExplicitAgent) {
          window._sApMeshStep1Saved = true;
        }
        if (ev.data.grading) {
          window.__lastGrading4Step = ev.data.grading;
          if (ev.data.grading.primary_mesh_saved) {
            window._hv2MeshStep1Saved = true;
            window._gzv3MeshStep1Saved = true;
          }
          if (ev.data.grading.secondary_mesh_explicit_agent) {
            window._sApMeshStep1Saved = true;
          }
        }
      }
      if (ev.data.type === 'fpt_mesh_fw_saved' && ev.data.url && String(ev.data.url).toLowerCase().includes('mesh_basic_setting')) {
        window._hv2MeshStep1Saved = true;
      }
      if (ev.data.type === 'fpt_mesh_fw_saved' && ev.data.url && String(ev.data.url).toLowerCase().includes('webagent_set_meshenable')) {
        window._gzv3MeshOnConfirmed = true;
        window._gzv3MeshStep1Saved = true;
      }
      if (currentMode === 'guide') {
        setTimeout(applyGuidePopups, 30);
        setTimeout(applyGuidePopups, 120);
        setTimeout(applyGuidePopups, 300);
        setTimeout(applyGuidePopups, 600);
      }
    }
  });

  // ── Step By Step Guide Popups Logic ──────────────────────────────
  function getLessonPopups(deviceId, lesson) {
    return getLessonPopupsForDoc(deviceId, lesson, null);
  }

  function getMeshTopologyGuidePopupsForDoc(deviceId, lesson, doc) {
    if (!doc) return [];

    // TẦNG 0: Document cấp cao nhất của Portal (portal.html)
    if (doc.getElementById && doc.getElementById('btn-submit-lab')) {
      const isTopoChecked = Boolean(window._ftcTopoChecked);
      if (isTopoChecked) {
        return [{
          selector: '#btn-submit-lab',
          text: (lesson.id === 'LAB_BE12000_07' || lesson.id === 'LAB_AX3000HV2_08')
            ? 'Bước 29: Bấm nút "Nộp bài & Chấm điểm" để hoàn tất bài thực hành!'
            : ((lesson.id === 'LAB_AX3000S_07' || lesson.id === 'LAB_AX3000S_08')
              ? 'Bước 28: Bấm nút "Nộp bài & Chấm điểm" để hoàn tất bài thực hành!'
              : ((lesson.id === 'LAB_ONT_BE6500C_07')
                ? 'Bước 23: Bấm nút "Nộp bài & Chấm điểm" để hoàn tất bài thực hành!'
                : 'Bước 24: Bấm nút "Nộp bài & Chấm điểm" để hoàn tất bài thực hành!')),
          position: 'bottom'
        }];
      }
      return [];
    }

    const storeKey = 'TOOLTIPS_' + deviceId.toUpperCase();
    const store = window[storeKey] || {};

    // TẦNG 1: Document của mesh-lab.html (Canvas kéo thả thiết bị & đấu nối dây)
    if (doc.getElementById && (doc.getElementById('net-canvas') || doc.getElementById('topology-canvas'))) {
      const win = doc.defaultView || doc.parentWindow;
      const st = (win && win.studioState) ? win.studioState : null;
      const reqDevs = Array.isArray(lesson.meshRequiredDevices) && lesson.meshRequiredDevices.length >= 2
        ? lesson.meshRequiredDevices
        : ['ax3000c', 'ax3000c'];
      let netNodes = (st && Array.isArray(st.nodes))
        ? st.nodes.filter(n => n && n.category !== 'core' && n.category !== 'client' && n.role !== 'core' && n.catalogKey !== 'olt_cloud' && n.catalogKey !== 'switch_2960')
        : [];
      if (netNodes.length === 0) {
        const domNodes = Array.from(doc.querySelectorAll('.canvas-node:not(.core):not(.client):not(.infra)')).filter(el => {
          const ck = String(el.dataset.catalogKey || '').trim();
          return ck !== 'olt_cloud' && ck !== 'switch_2960';
        });
        if (domNodes.length > 0) {
          netNodes = domNodes.map(el => ({
            id: el.id || el.dataset.nodeId,
            catalogKey: el.dataset.catalogKey || 'ax3000c'
          }));
        }
      }
      const links = (st && Array.isArray(st.links)) ? st.links : [];
      const ciscoWin1 = doc.getElementById('cisco-device-window');
      const ciscoWin2 = doc.getElementById('cisco-device-window-2');
      const win1Open = Boolean(ciscoWin1 && ciscoWin1.style.display === 'flex' && !ciscoWin1.classList.contains('minimized'));
      const win2Open = Boolean(ciscoWin2 && ciscoWin2.style.display === 'flex' && !ciscoWin2.classList.contains('minimized'));
      const netCanvasEl = doc.getElementById('net-canvas');
      const m3dBoardEl = doc.getElementById('mesh-3d-board');
      const is3dBoard = Boolean(
        (st && st.workspaceMode === '3d') ||
        (netCanvasEl && netCanvasEl.classList && netCanvasEl.classList.contains('mode-3d')) ||
        (m3dBoardEl && m3dBoardEl.style && m3dBoardEl.style.display !== 'none' && m3dBoardEl.offsetParent !== null)
      );
      const selectedSheetEl3d = doc.getElementById('m3d-selected-sheet');
      const selectedNodeId3d = (is3dBoard && selectedSheetEl3d && selectedSheetEl3d.style && selectedSheetEl3d.style.display !== 'none')
        ? String(selectedSheetEl3d.dataset.nodeId || '')
        : '';
      const handBannerEl3d = doc.getElementById('m3d-hand-banner');
      const isHandCarrying3d = Boolean(
        is3dBoard && handBannerEl3d && handBannerEl3d.style && handBannerEl3d.style.display !== 'none'
      );
      const makeNodeOpenStep = (targetNode, textStr, extraOffsetY = -22) => {
        if (!targetNode) return [];
        if (is3dBoard) {
          if (selectedNodeId3d === String(targetNode.id)) {
            return [{
              selector: `#m3d-selected-sheet[data-node-id="${targetNode.id}"] [data-m3d-action="openConfig"]`,
              text: `${textStr} — Bấm nút "⚙️ Cấu hình"`,
              position: 'top'
            }];
          }
          return [{
            selector: `.m3d-node-label[data-node-id="${targetNode.id}"]`,
            text: `${textStr} (Chạm thiết bị ➔ bấm ⚙️ Cấu hình)`,
            position: 'top'
          }];
        }
        return [{
          selector: `.canvas-node[data-node-id="${targetNode.id}"]`,
          text: textStr,
          position: 'top',
          offsetY: extraOffsetY
        }];
      };

      const g4Canvas = (win && win.__lastGrading4Step) ? win.__lastGrading4Step : (window.__lastGrading4Step || null);
      const rulesCanvas = (g4Canvas && Array.isArray(g4Canvas.rules)) ? g4Canvas.rules : [];
      const detailsCanvas = (g4Canvas && Array.isArray(g4Canvas.details)) ? g4Canvas.details : [];
      const rStep1Canvas = rulesCanvas.find(r => r.id === 'step1_mesh_mode');
      const rWanIpModeCanvas = detailsCanvas.find(d => d.id === 'step2_wan_ip_mode');
      const rPppUserCanvas = detailsCanvas.find(d => d.id === 'step2_pppoe_user');
      const rPppPassCanvas = detailsCanvas.find(d => d.id === 'step2_pppoe_pass');
      const rWifiSsidCanvas = detailsCanvas.find(d => d.id === 'step2_wifi_ssid');
      const rWifiPassCanvas = detailsCanvas.find(d => d.id === 'step2_wifi_pass');
      const rWiringCanvas = rulesCanvas.find(r => r.id === 'step3_wiring');

      const hv2MeshSavedCanvas = Boolean(window._hv2MeshStep1Saved || (win && win._hv2MeshStep1Saved) || (g4Canvas && g4Canvas.primary_mesh_saved));
      const sMeshSavedCanvas = Boolean(window._sMeshStep1Saved || (win && win._sMeshStep1Saved) || (g4Canvas && g4Canvas.primary_mesh_saved));
      const gzv3MeshSavedCanvas = Boolean(window._gzv3MeshStep1Saved || (win && win._gzv3MeshStep1Saved) || (g4Canvas && g4Canvas.primary_mesh_saved));
      const be12kMeshSavedCanvas = Boolean(window._be12kMeshStep1Saved || (win && win._be12kMeshStep1Saved) || (g4Canvas && g4Canvas.primary_mesh_saved));
      const cv2MeshSavedCanvas = Boolean(window._cv2MeshStep1Saved || (win && win._cv2MeshStep1Saved));
      const sApMeshSavedCanvas = Boolean(window._sApMeshStep1Saved || (win && win._sApMeshStep1Saved) || (g4Canvas && g4Canvas.secondary_mesh_explicit_agent));
      const step1DoneCanvas = (lesson.id === 'LAB_AX3000HV2_07' || lesson.id === 'LAB_AX3000HV2_08')
        ? Boolean(hv2MeshSavedCanvas)
        : ((lesson.id === 'LAB_AX3000S_07' || lesson.id === 'LAB_AX3000S_08')
          ? Boolean(sMeshSavedCanvas || (rStep1Canvas && rStep1Canvas.passed))
          : (lesson.id === 'LAB_AX3000GZV3_07'
            ? Boolean(gzv3MeshSavedCanvas)
            : (lesson.id === 'LAB_BE12000_07'
              ? Boolean(be12kMeshSavedCanvas)
              : (lesson.id === 'LAB_ONT_BE6500C_07'
                ? true
                : Boolean(cv2MeshSavedCanvas || (rStep1Canvas && rStep1Canvas.passed))))));
      const wanSavedCanvas = (lesson.id === 'LAB_AX3000HV2_07' || lesson.id === 'LAB_AX3000HV2_08')
        ? Boolean(window._hv2WanStep2Saved || (win && win._hv2WanStep2Saved) || (rPppUserCanvas && rPppUserCanvas.passed && rPppPassCanvas && rPppPassCanvas.passed))
        : ((lesson.id === 'LAB_AX3000S_07' || lesson.id === 'LAB_AX3000S_08')
          ? Boolean(window._sWanStep2Saved || (win && win._sWanStep2Saved) || (rPppUserCanvas && rPppUserCanvas.passed && rPppPassCanvas && rPppPassCanvas.passed))
          : (lesson.id === 'LAB_AX3000GZV3_07'
            ? Boolean(window._gzv3WanStep2Saved || (win && win._gzv3WanStep2Saved) || (rPppUserCanvas && rPppUserCanvas.passed && rPppPassCanvas && rPppPassCanvas.passed))
            : (lesson.id === 'LAB_BE12000_07'
              ? Boolean(window._be12kWanStep2Saved || (win && win._be12kWanStep2Saved) || (rPppUserCanvas && rPppUserCanvas.passed && rPppPassCanvas && rPppPassCanvas.passed))
              : (lesson.id === 'LAB_ONT_BE6500C_07'
                ? Boolean(window._be6500cWanStep2Saved || (win && win._be6500cWanStep2Saved) || (rPppUserCanvas && rPppUserCanvas.passed && rPppPassCanvas && rPppPassCanvas.passed && (!rWanIpModeCanvas || rWanIpModeCanvas.passed)))
                : Boolean(window._cv2WanStep2Saved || (win && win._cv2WanStep2Saved) || (rPppUserCanvas && rPppUserCanvas.passed && rPppPassCanvas && rPppPassCanvas.passed))))));
      const hasSavedWifiCanvas = Boolean(
        window._ftcWifiStep2Saved ||
        window._gzv3WifiStep2Saved ||
        window._be12kWifiStep2Saved ||
        window._be6500cWifiStep2Saved ||
        (win && (win._ftcWifiStep2Saved || win._gzv3WifiStep2Saved || win._be12kWifiStep2Saved || win._be6500cWifiStep2Saved)) ||
        window._sWifi5gSaved || (win && win._sWifi5gSaved) || (!(lesson.id === 'LAB_AX3000S_07' || lesson.id === 'LAB_AX3000S_08') && rWifiSsidCanvas && rWifiSsidCanvas.passed && rWifiPassCanvas && rWifiPassCanvas.passed)
      );
      const step2DoneCanvas = Boolean(
        wanSavedCanvas &&
        hasSavedWifiCanvas
      );
      const hasLiveLanLinkCanvas = (Array.isArray(links) && Array.isArray(netNodes) && netNodes.length >= 2) && links.some(l => {
        if (!l) return false;
        const idA = String(netNodes[0].id || '');
        const idB = String(netNodes[1].id || '');
        const sId = String(l.srcId || l.from || '');
        const tId = String(l.tgtId || l.to || '');
        const connectsPair = (sId === idA && tId === idB) || (sId === idB && tId === idA);
        if (!connectsPair) return false;
        const sp = String(l.srcPort || l.fromPort || '').toUpperCase();
        const tp = String(l.tgtPort || l.toPort || '').toUpperCase();
        return sp.includes('LAN') && tp.includes('LAN');
      });
      const wiringDoneCanvas = Boolean(
        (rWiringCanvas && rWiringCanvas.passed) ||
        ((lesson.id === 'LAB_AX3000HV2_07' || lesson.id === 'LAB_AX3000HV2_08' || lesson.id === 'LAB_AX3000CV2_07' || lesson.id === 'LAB_AX3000S_07' || lesson.id === 'LAB_AX3000S_08' || lesson.id === 'LAB_AX3000GZV3_07' || lesson.id === 'LAB_BE12000_07' || lesson.id === 'LAB_ONT_BE6500C_07') && hasLiveLanLinkCanvas)
      );

      if (win1Open || win2Open) {
        const activeBtn = win2Open ? doc.getElementById('tab-btn-webgui-2') : doc.getElementById('tab-btn-webgui');
        if (activeBtn && !activeBtn.classList.contains('active')) {
          return [{
            selector: win2Open ? '#tab-btn-webgui-2' : '#tab-btn-webgui',
            text: 'Bấm chọn tab 🌐 Web GUI (Firmware) để cấu hình thiết bị',
            position: 'bottom'
          }];
        }
        if (lesson.id === 'LAB_AX3000HV2_08') {
          const isNarrowDoc = (doc.documentElement && doc.documentElement.clientWidth > 0 && doc.documentElement.clientWidth <= 640);
          const openNodeIdCanvas = (st && ((win2Open && st.activeWindowSlots && st.activeWindowSlots[2]) || (win1Open && st.activeWindowSlots && st.activeWindowSlots[1]) || st.activeDeviceWindowNodeId)) || '';
          const openCanvasNode = netNodes.find(n => n && String(n.id) === String(openNodeIdCanvas)) || null;
          const openIsApSap = Boolean(openCanvasNode && openCanvasNode.catalogKey === 'ax3000s_ap');
          if (openIsApSap && sApMeshSavedCanvas && !wiringDoneCanvas) {
            return [{
              selector: '.btn-back-canvas-embed',
              text: (step1DoneCanvas && step2DoneCanvas)
                ? 'Bước 24: Bấm "⬅ Quay lại Sơ đồ Canvas" để đấu nối cáp LAN ➔ LAN'
                : 'Đã lưu AP AX3000S (Agent)! Bấm "⬅ Quay lại Sơ đồ Canvas" để cấu hình ONT AX3000HV2',
              position: isNarrowDoc ? 'bottom' : 'left'
            }];
          }
          if (!openIsApSap && step1DoneCanvas && step2DoneCanvas && !sApMeshSavedCanvas && !wiringDoneCanvas) {
            return [{
              selector: '.btn-back-canvas-embed',
              text: 'Bước 18: Bấm "⬅ Quay lại Sơ đồ Canvas" để mở AP AX3000S chỉnh tay Agent',
              position: isNarrowDoc ? 'bottom' : 'left'
            }];
          }
          if (!openIsApSap && step1DoneCanvas && step2DoneCanvas && sApMeshSavedCanvas && !wiringDoneCanvas) {
            return [{
              selector: '.btn-back-canvas-embed',
              text: 'Bước 24: Bấm "⬅ Quay lại Sơ đồ Canvas" để đấu nối cáp LAN ➔ LAN',
              position: isNarrowDoc ? 'bottom' : 'left'
            }];
          }
        }
        if ((lesson.id === 'LAB_AX3000HV2_07' || lesson.id === 'LAB_AX3000CV2_07' || lesson.id === 'LAB_AX3000S_07' || lesson.id === 'LAB_AX3000S_08' || lesson.id === 'LAB_AX3000GZV3_07' || lesson.id === 'LAB_BE12000_07' || lesson.id === 'LAB_ONT_BE6500C_07') && step1DoneCanvas && step2DoneCanvas && !wiringDoneCanvas) {
          const isNarrowDoc = (doc.documentElement && doc.documentElement.clientWidth > 0 && doc.documentElement.clientWidth <= 640);
          return [{
            selector: '.btn-back-canvas-embed',
            text: (lesson.id === 'LAB_BE12000_07')
              ? 'Bước 23: Bấm "⬅ Quay lại Sơ đồ Canvas" để đấu nối cáp LAN ➔ LAN'
              : (lesson.id === 'LAB_ONT_BE6500C_07'
                ? 'Bước 15: Bấm "⬅ Quay lại Sơ đồ Canvas" để đấu nối cáp LAN ➔ LAN'
                : ((lesson.id === 'LAB_AX3000S_07' || lesson.id === 'LAB_AX3000S_08')
                  ? 'Bước 22: Bấm "⬅ Sơ đồ Canvas" để quay lại đấu nối cáp'
                  : (lesson.id === 'LAB_AX3000GZV3_07'
                    ? 'Bước 17: Bấm "⬅ Quay lại Sơ đồ Canvas"'
                    : 'Bước 18: Bấm "⬅ Quay lại Sơ đồ Canvas"'))),
            position: isNarrowDoc ? 'bottom' : 'left'
          }];
        }
        const hasPortalSubmitBtn = Boolean(document.getElementById && document.getElementById('btn-submit-lab'));
        if (!hasPortalSubmitBtn && (lesson.id === 'LAB_AX3000HV2_07' || lesson.id === 'LAB_AX3000HV2_08' || lesson.id === 'LAB_AX3000CV2_07' || lesson.id === 'LAB_AX3000S_07' || lesson.id === 'LAB_AX3000S_08' || lesson.id === 'LAB_AX3000GZV3_07' || lesson.id === 'LAB_BE12000_07' || lesson.id === 'LAB_ONT_BE6500C_07') && wiringDoneCanvas && (window._ftcTopoChecked || (win && win._ftcTopoChecked))) {
          const isNarrowDoc = (doc.documentElement && doc.documentElement.clientWidth > 0 && doc.documentElement.clientWidth <= 640);
          return [{
            selector: '.btn-back-canvas-embed',
            text: (lesson.id === 'LAB_BE12000_07' || lesson.id === 'LAB_AX3000HV2_08')
              ? 'Bước 29: Bấm "⬅ Quay lại Sơ đồ Canvas" để nộp bài và chấm điểm'
              : (lesson.id === 'LAB_ONT_BE6500C_07'
                ? 'Bước 23: Bấm "⬅ Quay lại Sơ đồ Canvas" để nộp bài và chấm điểm'
                : ((lesson.id === 'LAB_AX3000S_07' || lesson.id === 'LAB_AX3000S_08')
                  ? 'Bước 28: Bấm "⬅ Sơ đồ Canvas" để quay lại nộp bài và chấm điểm'
                  : 'Bước 24: Bấm "⬅ Sơ đồ Canvas" để quay lại nộp bài và chấm điểm')),
            position: isNarrowDoc ? 'bottom' : 'left'
          }];
        }
        return [];
      }

      // Kiểm tra nếu KTV kéo nhầm thiết bị không thuộc bài học lên Canvas
      const reqCounts = {};
      reqDevs.forEach(k => { reqCounts[k] = (reqCounts[k] || 0) + 1; });
      const seenCounts = {};
      let wrongNode = null;
      for (const n of netNodes) {
        const ck = String(n.catalogKey || '').trim();
        seenCounts[ck] = (seenCounts[ck] || 0) + 1;
        if (!reqCounts[ck] || seenCounts[ck] > reqCounts[ck]) {
          wrongNode = n;
          break;
        }
      }
      if (wrongNode) {
        if (is3dBoard) {
          if (selectedNodeId3d === String(wrongNode.id)) {
            return [{
              selector: `#m3d-selected-sheet[data-node-id="${wrongNode.id}"] [data-m3d-action="deleteNode"]`,
              text: `Sai thiết bị! Bài học này chỉ dùng ${lesson.meshPairLabel || 'cặp thiết bị chuẩn'}. Bấm "🗑️ Xóa"`,
              position: 'top'
            }];
          }
          return [{
            selector: `.m3d-node-label[data-node-id="${wrongNode.id}"]`,
            text: `Sai thiết bị! Bài học này chỉ dùng ${lesson.meshPairLabel || 'cặp thiết bị chuẩn'}. Chạm thiết bị này rồi bấm 🗑️ Xóa`,
            position: 'top'
          }];
        }
        return [{
          selector: `.canvas-node[data-node-id="${wrongNode.id}"]`,
          text: `Sai thiết bị! Bài học này chỉ dùng ${lesson.meshPairLabel || '2 thiết bị AX3000CV2'}. Bấm nút ✕ trên thiết bị này để xóa`,
          position: 'top'
        }];
      }

      if (netNodes.length < 2) {
        const nextIdx = netNodes.length;
        const targetKey = reqDevs[nextIdx] || reqDevs[0] || 'ax3000c';
        const getDragMissingKey = (primKey, secKey) => (nextIdx === 0)
          ? primKey
          : (!netNodes.some(n => n.catalogKey === primKey) ? primKey : secKey);
        const isDockCollapsed = Boolean(doc.body && doc.body.classList && doc.body.classList.contains('mobile-dock-collapsed'));
        const dockBtn = doc.getElementById('mobile-dock-toggle-btn');
        const resolvePaletteStep = (sel, text) => {
          const matchedEl = doc.querySelector(sel);
          if ((isDockCollapsed || (matchedEl && matchedEl.offsetParent === null)) && dockBtn && dockBtn.offsetParent !== null) {
            return [{
              selector: '#mobile-dock-toggle-btn',
              text: `Mở Kệ Thiết Bị để chọn: ${text}`,
              position: 'top'
            }];
          }
          return [{
            selector: sel,
            text,
            position: 'top'
          }];
        };
        if (lesson.id === 'LAB_AX3000S_07' || lesson.id === 'LAB_AX3000S_08') {
          const sSecKey = 'ax3000s_ap';
          const sSecName = 'AP AX3000S';
          const missingKey = getDragMissingKey('ax3000s', sSecKey);
          return resolvePaletteStep(
            `.palette-item[data-device="${missingKey}"], .palette-item[data-key="${missingKey}"]`,
            nextIdx === 0
              ? 'Bước 1: Kéo ONT AX3000S (Controller) lên Canvas'
              : (missingKey === 'ax3000s'
                ? 'Bước 2: Kéo tiếp ONT AX3000S (Controller) lên Canvas'
                : `Bước 2: Kéo tiếp ${sSecName} (Agent) lên Canvas`)
          );
        }
        if (lesson.id === 'LAB_AX3000GZV3_07') {
          const missingKey = getDragMissingKey('ax3000gzv3', 'ax3000c');
          return resolvePaletteStep(
            `.palette-item[data-device="${missingKey}"], .palette-item[data-key="${missingKey}"]`,
            nextIdx === 0
              ? 'Bước 1: Kéo ONT AX3000GZV3 (Controller) lên Canvas'
              : (missingKey === 'ax3000gzv3'
                ? 'Bước 2: Kéo tiếp ONT AX3000GZV3 (Controller) lên Canvas'
                : 'Bước 2: Kéo tiếp AP AX3000CV2 (Agent) lên Canvas')
          );
        }
        if (lesson.id === 'LAB_BE12000_07') {
          const missingKey = getDragMissingKey('be12000', 'be15000');
          return resolvePaletteStep(
            `.palette-item[data-device="${missingKey}"], .palette-item[data-key="${missingKey}"]`,
            nextIdx === 0
              ? 'Bước 1: Kéo ONT BE12000Z (Controller) lên Canvas'
              : (missingKey === 'be12000'
                ? 'Bước 2: Kéo tiếp ONT BE12000Z (Controller) lên Canvas'
                : 'Bước 2: Kéo tiếp AP BE15000Z (Agent) lên Canvas')
          );
        }
        if (lesson.id === 'LAB_ONT_BE6500C_07') {
          const missingKey = getDragMissingKey('ont_be6500c', 'be6500c');
          return resolvePaletteStep(
            `.palette-item[data-device="${missingKey}"], .palette-item[data-key="${missingKey}"]`,
            nextIdx === 0
              ? 'Bước 1: Kéo ONT BE6500C (Controller) lên Canvas'
              : (missingKey === 'ont_be6500c'
                ? 'Bước 2: Kéo tiếp ONT BE6500C (Controller) lên Canvas'
                : 'Bước 2: Kéo tiếp AP BE6500C (Agent) lên Canvas')
          );
        }
        if (lesson.id === 'LAB_AX3000HV2_08') {
          const missingKey = getDragMissingKey('ax3000hv2', 'ax3000s_ap');
          return resolvePaletteStep(
            `.palette-item[data-device="${missingKey}"], .palette-item[data-key="${missingKey}"]`,
            nextIdx === 0
              ? 'Bước 1: Kéo ONT AX3000HV2 (Controller) lên Canvas'
              : (missingKey === 'ax3000hv2'
                ? 'Bước 2: Kéo tiếp ONT AX3000HV2 (Controller) lên Canvas'
                : 'Bước 2: Kéo tiếp AP AX3000S (Agent) lên Canvas')
          );
        }
        if (lesson.id === 'LAB_AX3000HV2_07') {
          const missingKey = getDragMissingKey('ax3000hv2', 'ax3000c');
          return resolvePaletteStep(
            `.palette-item[data-device="${missingKey}"], .palette-item[data-key="${missingKey}"]`,
            nextIdx === 0
              ? 'Bước 1: Kéo ONT AX3000HV2 (Controller) lên Canvas'
              : (missingKey === 'ax3000hv2'
                ? 'Bước 2: Kéo tiếp ONT AX3000HV2 (Controller) lên Canvas'
                : 'Bước 2: Kéo tiếp AP AX3000CV2 (Agent) lên Canvas')
          );
        }
        if (lesson.id === 'LAB_AX3000CV2_07') {
          return resolvePaletteStep(
            `.palette-item[data-device="${targetKey}"], .palette-item[data-key="${targetKey}"]`,
            nextIdx === 0
              ? 'Bước 1: Kéo AX3000CV2 thứ 1 (Controller) lên Canvas'
              : 'Bước 2: Kéo tiếp AX3000CV2 thứ 2 (Agent) lên Canvas'
          );
        }
        return resolvePaletteStep(
          `.palette-item[data-device="${targetKey}"], .palette-item[data-key="${targetKey}"]`,
          nextIdx === 0
            ? 'Kéo thả thiết bị AX3000CV2 thứ 1 (Thiết bị Chính - Controller) từ kệ lên Canvas'
            : 'Kéo thả tiếp thiết bị AX3000CV2 thứ 2 (Thiết bị Phụ - Agent) từ kệ lên Canvas'
        );
      }

      const primaryKeyCanvas = (lesson.id === 'LAB_BE12000_07')
        ? 'be12000'
        : ((lesson.id === 'LAB_ONT_BE6500C_07')
          ? 'ont_be6500c'
          : ((lesson.id === 'LAB_AX3000GZV3_07')
            ? 'ax3000gzv3'
            : ((lesson.id === 'LAB_AX3000S_07' || lesson.id === 'LAB_AX3000S_08')
              ? 'ax3000s'
              : ((lesson.id === 'LAB_AX3000HV2_07' || lesson.id === 'LAB_AX3000HV2_08') ? 'ax3000hv2' : null))));
      const primaryCanvasNode = primaryKeyCanvas
        ? (netNodes.find(n => n && n.catalogKey === primaryKeyCanvas) || netNodes[0])
        : netNodes[0];
      const secondaryCanvasNode = primaryKeyCanvas
        ? (netNodes.find(n => n && n !== primaryCanvasNode) || netNodes[1])
        : netNodes[1];

      if (!step1DoneCanvas || !step2DoneCanvas) {
        if (lesson.id === 'LAB_AX3000CV2_07' || lesson.id === 'LAB_AX3000HV2_07' || lesson.id === 'LAB_AX3000HV2_08' || lesson.id === 'LAB_AX3000S_07' || lesson.id === 'LAB_AX3000S_08' || lesson.id === 'LAB_AX3000GZV3_07' || lesson.id === 'LAB_BE12000_07' || lesson.id === 'LAB_ONT_BE6500C_07') {
          const step3Txt = (lesson.id === 'LAB_BE12000_07')
            ? 'Bước 3: Double-click hoặc bấm ⚙️ Mở trên ONT BE12000Z'
            : (lesson.id === 'LAB_ONT_BE6500C_07'
              ? 'Bước 3: Double-click hoặc bấm ⚙️ Mở trên ONT BE6500C'
              : ((lesson.id === 'LAB_AX3000S_07' || lesson.id === 'LAB_AX3000S_08')
                ? 'Bước 3: Double-click hoặc bấm ⚙️ Mở trên ONT AX3000S'
                : (lesson.id === 'LAB_AX3000GZV3_07'
                  ? 'Bước 3: Double-click hoặc bấm ⚙️ Mở trên ONT AX3000GZV3'
                  : (lesson.id === 'LAB_AX3000HV2_08'
                    ? 'Bước 3: Double-click hoặc bấm ⚙️ Mở trên ONT AX3000HV2'
                    : (lesson.id === 'LAB_AX3000HV2_07'
                      ? 'Bước 3: Double-click hoặc bấm ⚙️ Mở trên ONT AX3000HV2'
                      : 'Bước 3: Double-click hoặc bấm ⚙️ Mở')))));
          return makeNodeOpenStep(primaryCanvasNode, step3Txt);
        }
        return makeNodeOpenStep(netNodes[0], 'Double-click vào Trạm chính AX3000CV2 để bắt đầu Bước 1: Bật EasyMesh và chọn MeshRole = Controller', -12);
      }
      if (lesson.id === 'LAB_AX3000HV2_08' && !sApMeshSavedCanvas && !wiringDoneCanvas) {
        return makeNodeOpenStep(secondaryCanvasNode, 'Bước 19: Double-click hoặc bấm ⚙️ Mở trên AP AX3000S để chỉnh tay Role = Agent');
      }

      const portPopup = doc.getElementById('cpt-port-popup');
      const isPortPopupOpen = Boolean(
        portPopup &&
        portPopup.style &&
        portPopup.style.display !== 'none' &&
        (
          portPopup.style.display === 'block' ||
          portPopup.style.display === 'flex' ||
          (win && typeof win.getComputedStyle === 'function' && win.getComputedStyle(portPopup).display !== 'none') ||
          portPopup.offsetParent !== null
        )
      );
      if (isPortPopupOpen) {
        const isNarrowDoc = (doc.documentElement && doc.documentElement.clientWidth > 0 && doc.documentElement.clientWidth <= 768);
        const targetPortSel = '.cpt-port-popup-item[data-port-id*="LAN1"], .cpt-port-popup-item[data-port-id*="LAN"], .cpt-port-popup-item';
        if (lesson.id === 'LAB_BE12000_07') {
          return [{
            selector: targetPortSel,
            text: (!st || !st.wireStartNodeId)
              ? 'Bước 25: Chọn cổng LAN 1 (10GE) trên ONT BE12000Z'
              : (st.wireStartNodeId === primaryCanvasNode.id
                ? 'Bước 25: Chọn cổng LAN (1GE) trên AP BE15000Z (LAN ➔ LAN)'
                : 'Bước 25: Chọn cổng LAN 1 (10GE) trên ONT BE12000Z'),
            position: isNarrowDoc ? 'top' : 'right'
          }];
        }
        if (lesson.id === 'LAB_ONT_BE6500C_07') {
          return [{
            selector: targetPortSel,
            text: (!st || !st.wireStartNodeId)
              ? 'Bước 17: Chọn cổng LAN 1 (hoặc LAN 2 / LAN 3) trên ONT BE6500C'
              : (st.wireStartNodeId === primaryCanvasNode.id
                ? 'Bước 18: Chọn cổng LAN 1 (1GE) trên AP BE6500C (LAN ➔ LAN)'
                : 'Bước 18: Chọn cổng LAN 1 (hoặc LAN 2 / LAN 3) trên ONT BE6500C'),
            position: isNarrowDoc ? 'top' : 'right'
          }];
        }
        if (lesson.id === 'LAB_AX3000S_07' || lesson.id === 'LAB_AX3000S_08') {
          const sSecName = 'AP AX3000S';
          return [{
            selector: targetPortSel,
            text: (!st || !st.wireStartNodeId)
              ? 'Bước 24: Chọn cổng LAN 1 trên ONT AX3000S'
              : (st.wireStartNodeId === primaryCanvasNode.id
                ? `Bước 25: Chọn cổng LAN 1 trên ${sSecName}`
                : 'Bước 25: Chọn cổng LAN 1 trên ONT AX3000S'),
            position: isNarrowDoc ? 'top' : 'right'
          }];
        }
        if (lesson.id === 'LAB_AX3000GZV3_07') {
          return [{
            selector: targetPortSel,
            text: (!st || !st.wireStartNodeId)
              ? 'Bước 19: Chọn cổng LAN 1 trên ONT AX3000GZV3'
              : (st.wireStartNodeId === primaryCanvasNode.id
                ? 'Bước 20: Chọn cổng LAN 1 trên AP AX3000CV2'
                : 'Bước 20: Chọn cổng LAN 1 trên ONT AX3000GZV3'),
            position: isNarrowDoc ? 'top' : 'right'
          }];
        }
        if (lesson.id === 'LAB_AX3000HV2_08') {
          return [{
            selector: targetPortSel,
            text: (!st || !st.wireStartNodeId)
              ? 'Bước 26: Chọn cổng LAN 1 trên ONT AX3000HV2'
              : (st.wireStartNodeId === primaryCanvasNode.id
                ? 'Bước 27: Chọn cổng LAN 1 trên AP AX3000S'
                : 'Bước 27: Chọn cổng LAN 1 trên ONT AX3000HV2'),
            position: isNarrowDoc ? 'top' : 'right'
          }];
        }
        if (lesson.id === 'LAB_AX3000HV2_07') {
          return [{
            selector: targetPortSel,
            text: (!st || !st.wireStartNodeId)
              ? 'Bước 20: Chọn cổng LAN 1 trên ONT AX3000HV2'
              : (st.wireStartNodeId === primaryCanvasNode.id
                ? 'Bước 21: Chọn cổng LAN 1 trên AP AX3000CV2'
                : 'Bước 21: Chọn cổng LAN 1 trên ONT AX3000HV2'),
            position: isNarrowDoc ? 'top' : 'right'
          }];
        }
        if (lesson.id === 'LAB_AX3000CV2_07') {
          return [{
            selector: targetPortSel,
            text: (!st || !st.wireStartNodeId)
              ? 'Bước 20: Chọn cổng LAN 1 trên Trạm chính'
              : (st.wireStartNodeId === primaryCanvasNode.id
                ? 'Bước 21: Chọn cổng LAN 1 trên Trạm phụ'
                : 'Bước 21: Chọn cổng LAN 1 trên Trạm chính'),
            position: isNarrowDoc ? 'top' : 'right'
          }];
        }
        return [{
          selector: targetPortSel,
          text: 'Bước 3 (Đấu nối cáp Backhaul): Chọn cổng LAN để đấu nối đường trục LAN ➔ LAN',
          position: isNarrowDoc ? 'top' : 'right'
        }];
      }

      if (links.length === 0 || !wiringDoneCanvas) {
        const getWirePortPrompt = (isSecondEnd) => {
          if (lesson.id === 'LAB_BE12000_07') {
            return isSecondEnd
              ? 'Bước 25: Chọn cổng LAN (1GE) trên AP BE15000Z (LAN ➔ LAN)'
              : 'Bước 25: Chọn cổng LAN 1 (10GE) trên ONT BE12000Z';
          }
          if (lesson.id === 'LAB_ONT_BE6500C_07') {
            return isSecondEnd
              ? 'Bước 18: Chọn cổng LAN 1 (1GE) trên AP BE6500C (LAN ➔ LAN)'
              : 'Bước 17: Chọn cổng LAN 1 (hoặc LAN 2 / LAN 3) trên ONT BE6500C';
          }
          if (lesson.id === 'LAB_AX3000S_07' || lesson.id === 'LAB_AX3000S_08') {
            return isSecondEnd
              ? 'Bước 25: Chọn cổng LAN 1 trên AP AX3000S'
              : 'Bước 24: Chọn cổng LAN 1 trên ONT AX3000S';
          }
          if (lesson.id === 'LAB_AX3000GZV3_07') {
            return isSecondEnd
              ? 'Bước 20: Chọn cổng LAN 1 trên AP AX3000CV2'
              : 'Bước 19: Chọn cổng LAN 1 trên ONT AX3000GZV3';
          }
          if (lesson.id === 'LAB_AX3000HV2_08') {
            return isSecondEnd
              ? 'Bước 27: Chọn cổng LAN 1 trên AP AX3000S'
              : 'Bước 26: Chọn cổng LAN 1 trên ONT AX3000HV2';
          }
          if (lesson.id === 'LAB_AX3000HV2_07') {
            return isSecondEnd
              ? 'Bước 21: Chọn cổng LAN 1 trên AP AX3000CV2'
              : 'Bước 20: Chọn cổng LAN 1 trên ONT AX3000HV2';
          }
          if (lesson.id === 'LAB_AX3000CV2_07') {
            return isSecondEnd
              ? 'Bước 21: Chọn cổng LAN 1 trên Trạm phụ'
              : 'Bước 20: Chọn cổng LAN 1 trên Trạm chính';
          }
          return isSecondEnd
            ? 'Bước 3: Chọn cổng LAN 1 (1GE) trên Trạm phụ để nối cáp'
            : 'Bước 3: Chọn cổng LAN 1 (1GE) trên Trạm chính để nối cáp';
        };
        if (is3dBoard) {
          if (isHandCarrying3d) {
            const hasSecTarget = Boolean(doc.querySelector(`#m3d-hand-targets .m3d-hand-chip[data-node-id="${secondaryCanvasNode.id}"]`));
            const destNode = hasSecTarget ? secondaryCanvasNode : primaryCanvasNode;
            return [{
              selector: `#m3d-hand-targets .m3d-hand-chip[data-node-id="${destNode.id}"][data-port-id*="LAN1"], #m3d-hand-targets .m3d-hand-chip[data-node-id="${destNode.id}"][data-port-id*="LAN"], .m3d-port-chip[data-node-id="${destNode.id}"][data-port-id*="LAN1"], .m3d-port-chip[data-node-id="${destNode.id}"][data-port-id*="LAN"], .m3d-node-label[data-node-id="${destNode.id}"]`,
              text: getWirePortPrompt(destNode === secondaryCanvasNode),
              position: 'top'
            }];
          }
          if (selectedNodeId3d === String(primaryCanvasNode.id) || selectedNodeId3d === String(secondaryCanvasNode.id)) {
            const selIsSec = selectedNodeId3d === String(secondaryCanvasNode.id);
            return [{
              selector: `#m3d-device-ports-row .m3d-dev-port-pill[data-node-id="${selectedNodeId3d}"][data-port-id*="LAN1"], #m3d-device-ports-row .m3d-dev-port-pill[data-node-id="${selectedNodeId3d}"][data-port-id*="LAN"], #m3d-selected-sheet[data-node-id="${selectedNodeId3d}"] [data-m3d-action="wireFrom"]`,
              text: getWirePortPrompt(selIsSec),
              position: 'top'
            }];
          }
          return [{
            selector: `.m3d-port-chip[data-node-id="${primaryCanvasNode.id}"][data-port-id*="LAN1"], .m3d-port-chip[data-node-id="${primaryCanvasNode.id}"][data-port-id*="LAN"], .m3d-node-label[data-node-id="${primaryCanvasNode.id}"]`,
            text: `${getWirePortPrompt(false)} (Chạm thiết bị ➔ chọn cổng LAN)`,
            position: 'top'
          }];
        }
        if (!st || st.currentTool !== 'wire') {
          if (lesson.id === 'LAB_AX3000HV2_07' || lesson.id === 'LAB_AX3000HV2_08' || lesson.id === 'LAB_AX3000CV2_07' || lesson.id === 'LAB_AX3000S_07' || lesson.id === 'LAB_AX3000S_08' || lesson.id === 'LAB_AX3000GZV3_07' || lesson.id === 'LAB_BE12000_07' || lesson.id === 'LAB_ONT_BE6500C_07') {
            return [{
              selector: '#cable-btn-ETH_CAT6A, #tool-auto-wire',
              text: (lesson.id === 'LAB_AX3000HV2_08')
                ? 'Bước 25: Bấm chọn "🔌 Nối Cáp Mạng"'
                : ((lesson.id === 'LAB_BE12000_07')
                  ? 'Bước 24: Bấm chọn "🔌 Nối Cáp Mạng"'
                  : (lesson.id === 'LAB_ONT_BE6500C_07'
                    ? 'Bước 16: Bấm chọn "🔌 Nối Cáp Mạng"'
                    : ((lesson.id === 'LAB_AX3000S_07' || lesson.id === 'LAB_AX3000S_08')
                      ? 'Bước 23: Bấm chọn "🔌 Nối Cáp Mạng"'
                      : (lesson.id === 'LAB_AX3000GZV3_07'
                        ? 'Bước 18: Bấm chọn "🔌 Nối Cáp Mạng"'
                        : 'Bước 19: Bấm chọn "🔌 Nối Cáp Mạng"')))),
              position: 'bottom'
            }];
          }
          return [{
            selector: '#cable-btn-ETH_CAT6A, #tool-auto-wire',
            text: 'Bước 3 (Đấu nối cáp Backhaul): Bấm chọn "🔌 Nối Cáp Mạng (LAN/WAN)" để nối dây LAN ➔ LAN giữa Trạm chính và Trạm phụ',
            position: 'bottom'
          }];
        }
        if (!st.wireStartNodeId) {
          if (lesson.id === 'LAB_AX3000HV2_08') {
            return [{
              selector: `.canvas-node[data-node-id="${primaryCanvasNode.id}"]`,
              text: 'Bước 26: Chọn cổng LAN 1 trên ONT AX3000HV2',
              position: 'top'
            }];
          }
          if (lesson.id === 'LAB_AX3000S_07' || lesson.id === 'LAB_AX3000S_08') {
            return [{
              selector: `.canvas-node[data-node-id="${primaryCanvasNode.id}"]`,
              text: 'Bước 24: Chọn cổng LAN 1 trên ONT AX3000S',
              position: 'top'
            }];
          }
          if (lesson.id === 'LAB_AX3000GZV3_07') {
            return [{
              selector: `.canvas-node[data-node-id="${primaryCanvasNode.id}"]`,
              text: 'Bước 19: Chọn cổng LAN 1 trên ONT AX3000GZV3',
              position: 'top'
            }];
          }
          if (lesson.id === 'LAB_BE12000_07') {
            return [{
              selector: `.canvas-node[data-node-id="${primaryCanvasNode.id}"]`,
              text: 'Bước 25: Chọn cổng LAN 1 trên ONT BE12000Z',
              position: 'top'
            }];
          }
          if (lesson.id === 'LAB_ONT_BE6500C_07') {
            return [{
              selector: `.canvas-node[data-node-id="${primaryCanvasNode.id}"]`,
              text: 'Bước 17: Chọn cổng LAN 1 trên ONT BE6500C',
              position: 'top'
            }];
          }
          if (lesson.id === 'LAB_AX3000HV2_07') {
            return [{
              selector: `.canvas-node[data-node-id="${primaryCanvasNode.id}"]`,
              text: 'Bước 20: Chọn cổng LAN 1 trên ONT AX3000HV2',
              position: 'top'
            }];
          }
          if (lesson.id === 'LAB_AX3000CV2_07') {
            return [{
              selector: `.canvas-node[data-node-id="${primaryCanvasNode.id}"]`,
              text: 'Bước 20: Chọn cổng LAN 1 trên Trạm chính',
              position: 'top'
            }];
          }
          return [{
            selector: `.canvas-node[data-node-id="${primaryCanvasNode.id}"]`,
            text: 'Bước 3: Click vào Trạm chính và chọn cổng LAN 1 (1GE)',
            position: 'top'
          }];
        }
        if (lesson.id === 'LAB_AX3000S_07' || lesson.id === 'LAB_AX3000S_08') {
          const targetSecond = (st.wireStartNodeId === primaryCanvasNode.id) ? secondaryCanvasNode : primaryCanvasNode;
          return [{
            selector: `.canvas-node[data-node-id="${targetSecond.id}"]`,
            text: (targetSecond === primaryCanvasNode)
              ? 'Bước 25: Chọn cổng LAN 1 trên ONT AX3000S'
              : 'Bước 25: Chọn cổng LAN 1 trên AP AX3000S',
            position: 'top'
          }];
        }
        if (lesson.id === 'LAB_AX3000GZV3_07') {
          const targetSecond = (st.wireStartNodeId === primaryCanvasNode.id) ? secondaryCanvasNode : primaryCanvasNode;
          return [{
            selector: `.canvas-node[data-node-id="${targetSecond.id}"]`,
            text: (targetSecond === primaryCanvasNode)
              ? 'Bước 20: Chọn cổng LAN 1 trên ONT AX3000GZV3'
              : 'Bước 20: Chọn cổng LAN 1 trên AP AX3000CV2',
            position: 'top'
          }];
        }
        if (lesson.id === 'LAB_BE12000_07') {
          const targetSecond = (st.wireStartNodeId === primaryCanvasNode.id) ? secondaryCanvasNode : primaryCanvasNode;
          return [{
            selector: `.canvas-node[data-node-id="${targetSecond.id}"]`,
            text: (targetSecond === primaryCanvasNode)
              ? 'Bước 25: Chọn cổng LAN 1 trên ONT BE12000Z'
              : 'Bước 25: Chọn cổng LAN trên AP BE15000Z',
            position: 'top'
          }];
        }
        if (lesson.id === 'LAB_ONT_BE6500C_07') {
          const targetSecond = (st.wireStartNodeId === primaryCanvasNode.id) ? secondaryCanvasNode : primaryCanvasNode;
          return [{
            selector: `.canvas-node[data-node-id="${targetSecond.id}"]`,
            text: (targetSecond === primaryCanvasNode)
              ? 'Bước 18: Chọn cổng LAN 1 trên ONT BE6500C'
              : 'Bước 18: Chọn cổng LAN 1 (1GE) trên AP BE6500C',
            position: 'top'
          }];
        }
        if (lesson.id === 'LAB_AX3000HV2_08') {
          const targetSecond = (st.wireStartNodeId === primaryCanvasNode.id) ? secondaryCanvasNode : primaryCanvasNode;
          return [{
            selector: `.canvas-node[data-node-id="${targetSecond.id}"]`,
            text: (targetSecond === primaryCanvasNode)
              ? 'Bước 27: Chọn cổng LAN 1 trên ONT AX3000HV2'
              : 'Bước 27: Chọn cổng LAN 1 trên AP AX3000S',
            position: 'top'
          }];
        }
        if (lesson.id === 'LAB_AX3000HV2_07') {
          const targetSecond = (st.wireStartNodeId === primaryCanvasNode.id) ? secondaryCanvasNode : primaryCanvasNode;
          return [{
            selector: `.canvas-node[data-node-id="${targetSecond.id}"]`,
            text: (targetSecond === primaryCanvasNode)
              ? 'Bước 20: Chọn cổng LAN 1 trên ONT AX3000HV2'
              : 'Bước 21: Chọn cổng LAN 1 trên AP AX3000CV2',
            position: 'top'
          }];
        }
        if (lesson.id === 'LAB_AX3000CV2_07') {
          const targetSecond = (st.wireStartNodeId === primaryCanvasNode.id) ? secondaryCanvasNode : primaryCanvasNode;
          return [{
            selector: `.canvas-node[data-node-id="${targetSecond.id}"]`,
            text: (targetSecond === primaryCanvasNode)
              ? 'Bước 20: Chọn cổng LAN 1 trên Trạm chính'
              : 'Bước 21: Chọn cổng LAN 1 trên Trạm phụ',
            position: 'top'
          }];
        }
        return [{
          selector: `.canvas-node[data-node-id="${secondaryCanvasNode.id}"]`,
          text: 'Bước 3: Click vào Trạm phụ và chọn cổng LAN 1 (1GE)',
          position: 'top'
        }];
      }

      const isThreeMeshLabs = (lesson.id === 'LAB_AX3000CV2_07' || lesson.id === 'LAB_AX3000HV2_07' || lesson.id === 'LAB_AX3000HV2_08' || lesson.id === 'LAB_AX3000S_07' || lesson.id === 'LAB_AX3000S_08' || lesson.id === 'LAB_AX3000GZV3_07' || lesson.id === 'LAB_BE12000_07' || lesson.id === 'LAB_ONT_BE6500C_07');
      if (g4Canvas && g4Canvas.passed && !isThreeMeshLabs) {
        return [];
      }

      const isTopoCheckedCanvas = Boolean(window._ftcTopoChecked || (win && win._ftcTopoChecked));
      if (isTopoCheckedCanvas) {
        const hasPortalSubmitBtn = Boolean(document.getElementById && document.getElementById('btn-submit-lab'));
        if (hasPortalSubmitBtn) {
          return [];
        }
        return [{
          selector: '#btn-grade-lab, .btn-top-grade, .palette-shelf',
          text: (lesson.id === 'LAB_BE12000_07' || lesson.id === 'LAB_AX3000HV2_08')
            ? 'Bước 29: Bấm nút "✓ Chấm Điểm" (hoặc "Nộp bài & Chấm điểm") để hoàn tất bài thực hành!'
            : ((lesson.id === 'LAB_AX3000S_07' || lesson.id === 'LAB_AX3000S_08')
              ? 'Bước 28: Bấm nút "✓ Chấm Điểm" (hoặc "Nộp bài & Chấm điểm") để hoàn tất bài thực hành!'
              : (lesson.id === 'LAB_ONT_BE6500C_07'
                ? 'Bước 23: Bấm nút "✓ Chấm Điểm" (hoặc "Nộp bài & Chấm điểm") để hoàn tất bài thực hành!'
                : 'Bước 24: Bấm nút "✓ Chấm Điểm" (hoặc "Nộp bài & Chấm điểm") để hoàn tất bài thực hành!')),
          position: 'top'
        }];
      }

      if (lesson.id === 'LAB_AX3000HV2_07' || lesson.id === 'LAB_AX3000HV2_08' || lesson.id === 'LAB_AX3000S_07' || lesson.id === 'LAB_AX3000S_08' || lesson.id === 'LAB_AX3000GZV3_07' || lesson.id === 'LAB_BE12000_07' || lesson.id === 'LAB_ONT_BE6500C_07') {
        const reopenTxt = (lesson.id === 'LAB_BE12000_07')
          ? 'Bước 26: Double-click mở lại ONT BE12000Z kiểm tra Topology Mesh'
          : (lesson.id === 'LAB_ONT_BE6500C_07'
            ? 'Bước 19: Double-click mở lại ONT BE6500C kiểm tra Topology Mesh'
            : ((lesson.id === 'LAB_AX3000S_07' || lesson.id === 'LAB_AX3000S_08')
              ? 'Bước 26: Double-click mở lại ONT AX3000S kiểm tra Topology'
              : (lesson.id === 'LAB_AX3000GZV3_07'
                ? 'Bước 21: Double-click mở lại ONT AX3000GZV3 kiểm tra Topology'
                : (lesson.id === 'LAB_AX3000HV2_08'
                  ? 'Bước 28: Double-click mở lại ONT AX3000HV2 kiểm tra Topology'
                  : 'Bước 22: Double-click mở lại ONT AX3000HV2 kiểm tra Topology'))));
        return makeNodeOpenStep(primaryCanvasNode, reopenTxt);
      }

      const defaultTopoTxt = (lesson.id === 'LAB_AX3000CV2_07')
        ? 'Bước 22: Double-click hoặc bấm ⚙️ Mở kiểm tra Topology'
        : 'Bước 4: Double-click vào Trạm chính, kiểm tra mục Status >> Easymesh Topo và bấm "Nộp bài & Chấm điểm"!';
      return makeNodeOpenStep(primaryCanvasNode, defaultTopoTxt);
    }

    // TẦNG 2: Document bên trong iframe Web GUI của thiết bị giả lập (#device-sim-iframe)
    if (lesson.id === 'LAB_BE12000_07') {
      const be15kHref = (doc.location && doc.location.href) ? String(doc.location.href) : '';
      if (be15kHref.includes('/sim_be15000/')) {
        return (store['LAB_BE12000_07_AP'] || [{
          selector: '.btn-back-canvas-embed, #topmenu, body',
          text: 'Thiết bị phụ AP BE15000Z mặc định Mesh Agent (tự đồng bộ khi cắm dây LAN ➔ LAN). Bấm "⬅ Quay lại Sơ đồ Canvas" để cấu hình ONT BE12000Z!',
          position: 'bottom'
        }]);
      }
    }
    if (lesson.id === 'LAB_ONT_BE6500C_07') {
      const be65Href = (doc.location && doc.location.href) ? String(doc.location.href) : '';
      if (be65Href.includes('/sim_be6500c/')) {
        return (store['LAB_ONT_BE6500C_07_AP'] || [{
          selector: '.btn-back-canvas-embed, .css-1nmx4e2, body',
          text: 'Thiết bị phụ AP BE6500C đã mặc định Mesh Agent (tự động đồng bộ khi cắm dây LAN ➔ LAN). Bấm "⬅ Quay lại Sơ đồ Canvas" để cấu hình trên ONT BE6500C!',
          position: 'bottom'
        }]);
      }
    }

    if (isSimulatorLoginDocument(doc)) {
      if (lesson.id === 'LAB_AX3000CV2_07' || lesson.id === 'LAB_AX3000HV2_07' || (lesson && lesson.isMeshTopologyLab)) {
        const uInp = doc.querySelector('.el-form-item[data-ftc-nhan="Username"] input, #Frm_Username, input[name="Frm_Username"], #luci_username, .login-form input[type="text"], input[name="username"], input[type="text"], #username');
        const pInp = doc.querySelector('.el-form-item[data-ftc-nhan="Password"] input, #Frm_Password, input[name="Frm_Password"], #luci_password, .login-form input[type="password"], input[name="password"], input[type="password"], #password');
        if (!doc._ftcLoginStepListenersBound) {
          doc._ftcLoginStepListenersBound = true;
          const notifyLoginInput = () => {
            try {
              if (currentMode === 'guide') setTimeout(applyGuidePopups, 20);
            } catch (_) {}
          };
          if (uInp && typeof uInp.addEventListener === 'function') {
            uInp.addEventListener('input', notifyLoginInput);
            uInp.addEventListener('change', notifyLoginInput);
          }
          if (pInp && typeof pInp.addEventListener === 'function') {
            pInp.addEventListener('input', notifyLoginInput);
            pInp.addEventListener('change', notifyLoginInput);
          }
        }
        const uVal = uInp ? (uInp.value || '').trim() : '';
        const pVal = pInp ? (pInp.value || '').trim() : '';

        if (uVal !== 'admin') {
          return [{
            selector: '.el-form-item[data-ftc-nhan="Username"] input, #Frm_Username, input[name="Frm_Username"], #luci_username, .login-form input[type="text"], input[name="username"], input[type="text"], #username',
            text: 'Nhập Username: admin',
            position: 'right'
          }];
        }
        if (pVal !== 'admin') {
          return [{
            selector: '.el-form-item[data-ftc-nhan="Password"] input, #Frm_Password, input[name="Frm_Password"], #luci_password, .login-form input[type="password"], input[name="password"], input[type="password"], #password',
            text: 'Nhập Password: admin',
            position: 'right'
          }];
        }
        return [{
          selector: '#loadBtn, #LoginId, #Btn_login, .login-form .el-button--primary, .el-button--primary, #login-button, .btn-login, button[type="submit"], input[name="btnsubmit"], input[value="Login"], .button1[value="Login"]',
          text: 'Bấm Login để đăng nhập',
          position: 'right'
        }];
      }

      return [{
        selector: '.el-input[data-ftc-nhan="Username"] input, input[name="username"], input[type="text"], .el-button--primary',
        text: 'Đăng nhập vào Trạm điều khiển Mesh (Tài khoản: admin / Mật khẩu: admin)',
        position: 'right'
      }];
    }

    const hash = (doc.location && doc.location.hash) ? doc.location.hash.toLowerCase() : '';
    const meshWin = (deviceIframe && deviceIframe.contentWindow) ? deviceIframe.contentWindow : null;
    const g4 = (meshWin && meshWin.__lastGrading4Step) ? meshWin.__lastGrading4Step : (window.__lastGrading4Step || null);
    const rules4 = (g4 && Array.isArray(g4.rules)) ? g4.rules : [];
    const details4 = (g4 && Array.isArray(g4.details)) ? g4.details : [];
    const rStep1 = rules4.find(r => r.id === 'step1_mesh_mode');
    const rWanIpMode = details4.find(d => d.id === 'step2_wan_ip_mode');
    const rPppUser = details4.find(d => d.id === 'step2_pppoe_user');
    const rPppPass = details4.find(d => d.id === 'step2_pppoe_pass');
    const rWanProto = details4.find(d => d.id === 'step2_wan_proto');
    const rWifiSep = details4.find(d => d.id === 'step2_wifi_separate');
    const rWifiSsid = details4.find(d => d.id === 'step2_wifi_ssid');
    const rWifiPass = details4.find(d => d.id === 'step2_wifi_pass');
    const rWiring = rules4.find(r => r.id === 'step3_wiring');

    const hv2MeshSaved = Boolean(window._hv2MeshStep1Saved || (meshWin && meshWin._hv2MeshStep1Saved) || (g4 && g4.primary_mesh_saved));
    const sApMeshSaved = Boolean(window._sApMeshStep1Saved || (meshWin && meshWin._sApMeshStep1Saved) || (g4 && g4.secondary_mesh_explicit_agent));
    const sMeshSaved = Boolean(window._sMeshStep1Saved || (meshWin && meshWin._sMeshStep1Saved) || (g4 && g4.primary_mesh_saved));
    const gzv3MeshSaved = Boolean(window._gzv3MeshStep1Saved || (meshWin && meshWin._gzv3MeshStep1Saved) || (g4 && g4.primary_mesh_saved));
    const be12kMeshSaved = Boolean(window._be12kMeshStep1Saved || (meshWin && meshWin._be12kMeshStep1Saved) || (g4 && g4.primary_mesh_saved));
    const cv2MeshSaved = Boolean(window._cv2MeshStep1Saved || (meshWin && meshWin._cv2MeshStep1Saved));
    const step1Done = (lesson.id === 'LAB_AX3000HV2_07' || lesson.id === 'LAB_AX3000HV2_08')
      ? Boolean(hv2MeshSaved)
      : ((lesson.id === 'LAB_AX3000S_07' || lesson.id === 'LAB_AX3000S_08')
        ? Boolean(sMeshSaved || (rStep1 && rStep1.passed))
        : (lesson.id === 'LAB_AX3000GZV3_07'
          ? Boolean(gzv3MeshSaved)
          : (lesson.id === 'LAB_BE12000_07'
            ? Boolean(be12kMeshSaved)
            : (lesson.id === 'LAB_ONT_BE6500C_07'
              ? true
              : Boolean(cv2MeshSaved || (rStep1 && rStep1.passed))))));
    const pppoeDone = (lesson.id === 'LAB_AX3000HV2_07' || lesson.id === 'LAB_AX3000HV2_08')
      ? Boolean(window._hv2WanStep2Saved || (meshWin && meshWin._hv2WanStep2Saved) || (rPppUser && rPppUser.passed && rPppPass && rPppPass.passed))
      : ((lesson.id === 'LAB_AX3000S_07' || lesson.id === 'LAB_AX3000S_08')
        ? Boolean(window._sWanStep2Saved || (meshWin && meshWin._sWanStep2Saved) || (rPppUser && rPppUser.passed && rPppPass && rPppPass.passed))
        : (lesson.id === 'LAB_AX3000GZV3_07'
          ? Boolean(window._gzv3WanStep2Saved || (meshWin && meshWin._gzv3WanStep2Saved) || (rPppUser && rPppUser.passed && rPppPass && rPppPass.passed))
          : (lesson.id === 'LAB_BE12000_07'
            ? Boolean(window._be12kWanStep2Saved || (meshWin && meshWin._be12kWanStep2Saved) || (rPppUser && rPppUser.passed && rPppPass && rPppPass.passed))
            : (lesson.id === 'LAB_ONT_BE6500C_07'
              ? Boolean(window._be6500cWanStep2Saved || (meshWin && meshWin._be6500cWanStep2Saved) || (rPppUser && rPppUser.passed && rPppPass && rPppPass.passed && (!rWanProto || rWanProto.passed) && (!rWanIpMode || rWanIpMode.passed)))
              : Boolean(window._cv2WanStep2Saved || (meshWin && meshWin._cv2WanStep2Saved) || (rPppUser && rPppUser.passed && rPppPass && rPppPass.passed && (!rWanProto || rWanProto.passed)))))));
    const hasSavedWifi = Boolean(
      window._ftcWifiStep2Saved ||
      window._gzv3WifiStep2Saved ||
      window._be12kWifiStep2Saved ||
      window._be6500cWifiStep2Saved ||
      (meshWin && (meshWin._ftcWifiStep2Saved || meshWin._gzv3WifiStep2Saved || meshWin._be12kWifiStep2Saved || meshWin._be6500cWifiStep2Saved)) ||
      (!(lesson.id === 'LAB_AX3000S_07' || lesson.id === 'LAB_AX3000S_08') && doc && doc._ftcWifiSaved) ||
      window._sWifi5gSaved || (meshWin && meshWin._sWifi5gSaved) || (!(lesson.id === 'LAB_AX3000S_07' || lesson.id === 'LAB_AX3000S_08') && rWifiSsid && rWifiSsid.passed && rWifiPass && rWifiPass.passed)
    );
    const wifiDone = Boolean(
      hasSavedWifi &&
      (!rWifiSep || rWifiSep.passed || window._ftcWifiStep2Saved || (meshWin && meshWin._ftcWifiStep2Saved) || (doc && doc._ftcWifiSaved))
    );
    const st2 = (meshWin && meshWin.studioState) ? meshWin.studioState : null;
    const netNodes2 = (st2 && Array.isArray(st2.nodes))
      ? st2.nodes.filter(n => n && n.category !== 'core' && n.category !== 'client' && n.role !== 'core' && n.catalogKey !== 'olt_cloud' && n.catalogKey !== 'switch_2960')
      : [];
    const links2 = (st2 && Array.isArray(st2.links)) ? st2.links : [];
    const hasLiveLanLink2 = (links2.length > 0 && netNodes2.length >= 2) && links2.some(l => {
      if (!l) return false;
      const idA = String(netNodes2[0].id || '');
      const idB = String(netNodes2[1].id || '');
      const sId = String(l.srcId || l.from || '');
      const tId = String(l.tgtId || l.to || '');
      const connectsPair = (sId === idA && tId === idB) || (sId === idB && tId === idA);
      if (!connectsPair) return false;
      const sp = String(l.srcPort || l.fromPort || '').toUpperCase();
      const tp = String(l.tgtPort || l.toPort || '').toUpperCase();
      return sp.includes('LAN') && tp.includes('LAN');
    });
    const wiringDone = Boolean(
      (rWiring && rWiring.passed) ||
      ((lesson.id === 'LAB_AX3000HV2_07' || lesson.id === 'LAB_AX3000HV2_08' || lesson.id === 'LAB_AX3000CV2_07' || lesson.id === 'LAB_AX3000S_07' || lesson.id === 'LAB_AX3000S_08' || lesson.id === 'LAB_AX3000GZV3_07' || lesson.id === 'LAB_BE12000_07' || lesson.id === 'LAB_ONT_BE6500C_07') && hasLiveLanLink2)
    );

    if (lesson.id === 'LAB_AX3000CV2_07') {
      if (!step1Done) {
        if (window.TOOLTIPS_AX3000C && typeof window.TOOLTIPS_AX3000C.getMeshBai7LiveStep === 'function') {
          const liveStep = window.TOOLTIPS_AX3000C.getMeshBai7LiveStep(doc, 'easymesh');
          if (Array.isArray(liveStep)) return liveStep;
        }
        return store['LAB_AX3000CV2_07_STEP1'] || store['LAB_AX3000CV2_07'] || [];
      }

      if (!pppoeDone) {
        if (window.TOOLTIPS_AX3000C && typeof window.TOOLTIPS_AX3000C.getMeshBai7LiveStep === 'function') {
          const liveStep = window.TOOLTIPS_AX3000C.getMeshBai7LiveStep(doc, 'wan');
          if (Array.isArray(liveStep)) return liveStep;
        }
        return store['LAB_AX3000CV2_07_WAN'] || store['LAB_AX3000CV2_01'] || [];
      }

      if (!wifiDone) {
        if (window.TOOLTIPS_AX3000C && typeof window.TOOLTIPS_AX3000C.getMeshBai7LiveStep === 'function') {
          const liveStep = window.TOOLTIPS_AX3000C.getMeshBai7LiveStep(doc, 'wifi');
          if (Array.isArray(liveStep)) return liveStep;
        }
        return store['LAB_AX3000CV2_07_WIFI'] || store['LAB_AX3000CV2_02'] || [];
      }

      if (!wiringDone) {
        return [{
          selector: '.btn-back-canvas-embed',
          text: 'Bước 18: Bấm "⬅ Quay lại Sơ đồ Canvas"',
          position: 'left'
        }];
      }

      if (window.TOOLTIPS_AX3000C && typeof window.TOOLTIPS_AX3000C.getMeshBai7LiveStep === 'function') {
        const liveStep = window.TOOLTIPS_AX3000C.getMeshBai7LiveStep(doc, 'topo');
        if (Array.isArray(liveStep)) return liveStep;
      }
      return store['LAB_AX3000CV2_07_TOPO'] || [];
    }

    if (lesson.id === 'LAB_AX3000HV2_08') {
      const docHrefHv2 = (doc.location && doc.location.href) ? String(doc.location.href) : '';
      const isApSapDoc = Boolean(
        docHrefHv2.includes('/sim_ax3000s_ap/') ||
        (doc.querySelector && (doc.querySelector('#Sky_WLAN') || doc.querySelector('#Frm_DeviceRole') || doc.querySelector('#luci_username')))
      );
      if (isApSapDoc) {
        if (!sApMeshSaved) {
          if (window.TOOLTIPS_AX3000HV2 && typeof window.TOOLTIPS_AX3000HV2.getMeshBai8LiveStep === 'function') {
            const liveAp = window.TOOLTIPS_AX3000HV2.getMeshBai8LiveStep(doc, 'ap_mesh');
            if (Array.isArray(liveAp)) return liveAp;
          }
          return store['LAB_AX3000HV2_08_AP'] || [];
        }
        return [];
      }

      if (!step1Done) {
        if (window.TOOLTIPS_AX3000HV2 && typeof window.TOOLTIPS_AX3000HV2.getMeshBai8LiveStep === 'function') {
          const liveStep = window.TOOLTIPS_AX3000HV2.getMeshBai8LiveStep(doc, 'mesh');
          if (Array.isArray(liveStep)) return liveStep;
        }
        return store['LAB_AX3000HV2_08_STEP1'] || store['LAB_AX3000HV2_08'] || [];
      }

      if (!pppoeDone) {
        if (window.TOOLTIPS_AX3000HV2 && typeof window.TOOLTIPS_AX3000HV2.getMeshBai8LiveStep === 'function') {
          const liveStep = window.TOOLTIPS_AX3000HV2.getMeshBai8LiveStep(doc, 'wan');
          if (Array.isArray(liveStep)) return liveStep;
        }
        return store['LAB_AX3000HV2_08_WAN'] || store['LAB_AX3000HV2_01'] || [];
      }

      if (!wifiDone) {
        if (window.TOOLTIPS_AX3000HV2 && typeof window.TOOLTIPS_AX3000HV2.getMeshBai8LiveStep === 'function') {
          const liveStep = window.TOOLTIPS_AX3000HV2.getMeshBai8LiveStep(doc, 'wifi');
          if (Array.isArray(liveStep)) return liveStep;
        }
        return store['LAB_AX3000HV2_08_WIFI'] || store['LAB_AX3000HV2_02'] || [];
      }

      if (!sApMeshSaved || !wiringDone) {
        return [];
      }

      if (window.TOOLTIPS_AX3000HV2 && typeof window.TOOLTIPS_AX3000HV2.getMeshBai8LiveStep === 'function') {
        const liveStep = window.TOOLTIPS_AX3000HV2.getMeshBai8LiveStep(doc, 'topo');
        if (Array.isArray(liveStep)) return liveStep;
      }
      return store['LAB_AX3000HV2_08_TOPO'] || [];
    }

    if (lesson.id === 'LAB_AX3000HV2_07') {
      // Nếu học viên đang mở Web GUI của thiết bị phụ AP AX3000CV2
      const isApCv2Doc = Boolean(doc.querySelector && (doc.querySelector('[data-ftc-menu]') || doc.querySelector('.el-menu') || doc.querySelector('#pane-hostssid')));
      if (isApCv2Doc) {
        return [{
          selector: '.btn-back-canvas-embed, .el-header, .el-main',
          text: 'Thiết bị phụ AP AX3000CV2 (Mesh Agent). Bấm "⬅ Quay lại Sơ đồ Canvas" để tiếp tục cấu hình ONT chính',
          position: 'bottom'
        }];
      }

      if (!step1Done) {
        if (window.TOOLTIPS_AX3000HV2 && typeof window.TOOLTIPS_AX3000HV2.getMeshBai7LiveStep === 'function') {
          const liveStep = window.TOOLTIPS_AX3000HV2.getMeshBai7LiveStep(doc, 'mesh');
          if (Array.isArray(liveStep)) return liveStep;
        }
        return store['LAB_AX3000HV2_07_STEP1'] || store['LAB_AX3000HV2_07'] || [];
      }

      if (!pppoeDone) {
        if (window.TOOLTIPS_AX3000HV2 && typeof window.TOOLTIPS_AX3000HV2.getMeshBai7LiveStep === 'function') {
          const liveStep = window.TOOLTIPS_AX3000HV2.getMeshBai7LiveStep(doc, 'wan');
          if (Array.isArray(liveStep)) return liveStep;
        }
        return store['LAB_AX3000HV2_07_WAN'] || store['LAB_AX3000HV2_01'] || [];
      }

      if (!wifiDone) {
        if (window.TOOLTIPS_AX3000HV2 && typeof window.TOOLTIPS_AX3000HV2.getMeshBai7LiveStep === 'function') {
          const liveStep = window.TOOLTIPS_AX3000HV2.getMeshBai7LiveStep(doc, 'wifi');
          if (Array.isArray(liveStep)) return liveStep;
        }
        return store['LAB_AX3000HV2_07_WIFI'] || store['LAB_AX3000HV2_02'] || [];
      }

      if (!wiringDone) {
        return [{
          selector: '.btn-back-canvas-embed',
          text: 'Bước 18: Bấm "⬅ Quay lại Sơ đồ Canvas"',
          position: 'left'
        }];
      }

      if (window.TOOLTIPS_AX3000HV2 && typeof window.TOOLTIPS_AX3000HV2.getMeshBai7LiveStep === 'function') {
        const liveStep = window.TOOLTIPS_AX3000HV2.getMeshBai7LiveStep(doc, 'topo');
        if (Array.isArray(liveStep)) return liveStep;
      }
      return store['LAB_AX3000HV2_07_TOPO'] || [];
    }

    if (lesson.id === 'LAB_AX3000S_07' || lesson.id === 'LAB_AX3000S_08') {
      const docHrefStr = (doc.location && doc.location.href) ? String(doc.location.href) : '';
      const isApCv2Doc = Boolean(doc.querySelector && (doc.querySelector('[data-ftc-menu]') || doc.querySelector('.el-menu') || doc.querySelector('#pane-hostssid')));
      const _meshTipEl = (!docHrefStr.includes('/sim_ax3000s/') && doc.getElementById) ? doc.getElementById('ID_MeshAgentTip') : null;
      const isApSApDoc = Boolean(docHrefStr.includes('/sim_ax3000s_ap/') || (_meshTipEl && _meshTipEl.style && _meshTipEl.style.display !== 'none'));
      if (false && isApCv2Doc) {
        return [{
          selector: '.btn-back-canvas-embed, .el-header, .el-main',
          text: 'Thiết bị phụ AP AX3000CV2 (Mesh Agent). Bấm "⬅ Quay lại Sơ đồ Canvas" để tiếp tục cấu hình ONT chính',
          position: 'bottom'
        }];
      }
      if (isApSApDoc) {
        return [{
          selector: '.layer1-menu, #nav-layer1, .pagetittle, .content-detail',
          text: 'Thiết bị phụ AP AX3000S (Mesh Agent mặc định Auto). Bấm "⬅ Sơ đồ Canvas" để tiếp tục cấu hình ONT AX3000S chính',
          position: 'bottom'
        }];
      }

      const liveFn = (lesson.id === 'LAB_AX3000S_08' && window.TOOLTIPS_AX3000S && typeof window.TOOLTIPS_AX3000S.getMeshBai8LiveStep === 'function')
        ? window.TOOLTIPS_AX3000S.getMeshBai8LiveStep
        : (window.TOOLTIPS_AX3000S && window.TOOLTIPS_AX3000S.getMeshBai7LiveStep);

      if (!step1Done) {
        if (typeof liveFn === 'function') {
          const liveStep = liveFn(doc, 'mesh');
          if (Array.isArray(liveStep)) return liveStep;
        }
        return store[lesson.id + '_STEP1'] || store[lesson.id] || [];
      }

      if (!pppoeDone) {
        if (typeof liveFn === 'function') {
          const liveStep = liveFn(doc, 'wan');
          if (Array.isArray(liveStep)) return liveStep;
        }
        return store[lesson.id + '_WAN'] || store['LAB_AX3000S_01'] || [];
      }

      if (!wifiDone) {
        if (typeof liveFn === 'function') {
          const liveStep = liveFn(doc, 'wifi');
          if (Array.isArray(liveStep)) return liveStep;
        }
        return store[lesson.id + '_WIFI'] || store['LAB_AX3000S_02'] || [];
      }

      if (!wiringDone) {
        return [{
          selector: '.btn-back-canvas-embed',
          text: 'Bước 22: Bấm "⬅ Sơ đồ Canvas" để quay lại đấu nối cáp',
          position: 'left'
        }];
      }

      if (typeof liveFn === 'function') {
        const liveStep = liveFn(doc, 'topo');
        if (Array.isArray(liveStep)) return liveStep;
      }
      return store[lesson.id + '_TOPO'] || [];
    }

    if (lesson.id === 'LAB_AX3000GZV3_07') {
      const isApCv2Doc = Boolean(doc.querySelector && (doc.querySelector('[data-ftc-menu]') || doc.querySelector('.el-menu') || doc.querySelector('#pane-hostssid')));
      if (isApCv2Doc) {
        return [{
          selector: '.btn-back-canvas-embed, .el-header, .el-main',
          text: 'Thiết bị phụ AP AX3000CV2 (Mesh Agent). Bấm "⬅ Quay lại Sơ đồ Canvas" để tiếp tục cấu hình ONT AX3000GZV3',
          position: 'bottom'
        }];
      }

      if (!step1Done) {
        if (window.TOOLTIPS_AX3000GZV3 && typeof window.TOOLTIPS_AX3000GZV3.getMeshBai7LiveStep === 'function') {
          const liveStep = window.TOOLTIPS_AX3000GZV3.getMeshBai7LiveStep(doc, 'mesh');
          if (Array.isArray(liveStep)) return liveStep;
        }
        return store['LAB_AX3000GZV3_07_STEP1'] || store['LAB_AX3000GZV3_07'] || [];
      }

      if (!pppoeDone) {
        if (window.TOOLTIPS_AX3000GZV3 && typeof window.TOOLTIPS_AX3000GZV3.getMeshBai7LiveStep === 'function') {
          const liveStep = window.TOOLTIPS_AX3000GZV3.getMeshBai7LiveStep(doc, 'wan');
          if (Array.isArray(liveStep)) return liveStep;
        }
        return store['LAB_AX3000GZV3_07_WAN'] || store['LAB_AX3000GZV3_01'] || [];
      }

      if (!wifiDone) {
        if (window.TOOLTIPS_AX3000GZV3 && typeof window.TOOLTIPS_AX3000GZV3.getMeshBai7LiveStep === 'function') {
          const liveStep = window.TOOLTIPS_AX3000GZV3.getMeshBai7LiveStep(doc, 'wifi');
          if (Array.isArray(liveStep)) return liveStep;
        }
        return store['LAB_AX3000GZV3_07_WIFI'] || store['LAB_AX3000GZV3_02'] || [];
      }

      if (!wiringDone) {
        return [{
          selector: '.btn-back-canvas-embed',
          text: 'Bước 17: Bấm "⬅ Quay lại Sơ đồ Canvas" để đấu nối cáp',
          position: 'left'
        }];
      }

      if (window.TOOLTIPS_AX3000GZV3 && typeof window.TOOLTIPS_AX3000GZV3.getMeshBai7LiveStep === 'function') {
        const liveStep = window.TOOLTIPS_AX3000GZV3.getMeshBai7LiveStep(doc, 'topo');
        if (Array.isArray(liveStep)) return liveStep;
      }
      return store['LAB_AX3000GZV3_07_TOPO'] || [];
    }

    if (lesson.id === 'LAB_BE12000_07') {
      if (!step1Done) {
        if (window.TOOLTIPS_BE12000 && typeof window.TOOLTIPS_BE12000.getMeshBai7LiveStep === 'function') {
          const liveStep = window.TOOLTIPS_BE12000.getMeshBai7LiveStep(doc, 'mesh');
          if (Array.isArray(liveStep)) return liveStep;
        }
        return store['LAB_BE12000_07_STEP1'] || store['LAB_BE12000_07'] || [];
      }

      if (!pppoeDone) {
        if (window.TOOLTIPS_BE12000 && typeof window.TOOLTIPS_BE12000.getMeshBai7LiveStep === 'function') {
          const liveStep = window.TOOLTIPS_BE12000.getMeshBai7LiveStep(doc, 'wan');
          if (Array.isArray(liveStep)) return liveStep;
        }
        return store['LAB_BE12000_07_WAN'] || store['LAB_BE12000_01'] || [];
      }

      if (!wifiDone) {
        if (window.TOOLTIPS_BE12000 && typeof window.TOOLTIPS_BE12000.getMeshBai7LiveStep === 'function') {
          const liveStep = window.TOOLTIPS_BE12000.getMeshBai7LiveStep(doc, 'wifi');
          if (Array.isArray(liveStep)) return liveStep;
        }
        return store['LAB_BE12000_07_WIFI'] || store['LAB_BE12000_02'] || [];
      }

      if (!wiringDone) {
        return [{
          selector: '.btn-back-canvas-embed',
          text: 'Bước 23: Bấm "⬅ Quay lại Sơ đồ Canvas" để đấu nối cáp LAN ➔ LAN',
          position: 'left'
        }];
      }

      if (window.TOOLTIPS_BE12000 && typeof window.TOOLTIPS_BE12000.getMeshBai7LiveStep === 'function') {
        const liveStep = window.TOOLTIPS_BE12000.getMeshBai7LiveStep(doc, 'topo');
        if (Array.isArray(liveStep)) return liveStep;
      }
      return store['LAB_BE12000_07_TOPO'] || [];
    }

    if (lesson.id === 'LAB_ONT_BE6500C_07') {
      if (!pppoeDone) {
        if (window.TOOLTIPS_ONT_BE6500C && typeof window.TOOLTIPS_ONT_BE6500C.getMeshBai7LiveStep === 'function') {
          const liveStep = window.TOOLTIPS_ONT_BE6500C.getMeshBai7LiveStep(doc, 'wan');
          if (Array.isArray(liveStep)) return liveStep;
        }
        return store['LAB_ONT_BE6500C_07_WAN'] || [];
      }

      if (!wifiDone) {
        if (window.TOOLTIPS_ONT_BE6500C && typeof window.TOOLTIPS_ONT_BE6500C.getMeshBai7LiveStep === 'function') {
          const liveStep = window.TOOLTIPS_ONT_BE6500C.getMeshBai7LiveStep(doc, 'wifi');
          if (Array.isArray(liveStep)) return liveStep;
        }
        return store['LAB_ONT_BE6500C_07_WIFI'] || [];
      }

      if (!wiringDone) {
        return [{
          selector: '.btn-back-canvas-embed',
          text: 'Bước 15: Bấm "⬅ Quay lại Sơ đồ Canvas" để đấu nối cáp LAN ➔ LAN',
          position: 'left'
        }];
      }

      if (window.TOOLTIPS_ONT_BE6500C && typeof window.TOOLTIPS_ONT_BE6500C.getMeshBai7LiveStep === 'function') {
        const liveStep = window.TOOLTIPS_ONT_BE6500C.getMeshBai7LiveStep(doc, 'topo');
        if (Array.isArray(liveStep)) return liveStep;
      }
      return store['LAB_ONT_BE6500C_07_TOPO'] || [];
    }

    // Bước 1: Kích hoạt EasyMesh Mode Controller (Trạm điều khiển trung tâm quản lý cụm Mesh)
    if (!step1Done) {
      return store['LAB_AX3000CV2_07_STEP1'] || store['LAB_AX3000CV2_07'] || [];
    }
    // Bước 2.1: Cấu hình Internet PPPoE (Gateway cấp mạng cho toàn cụm Mesh)
    if (!pppoeDone) {
      return store['LAB_AX3000CV2_07_WAN'] || store['LAB_AX3000CV2_01'] || [];
    }
    // Bước 2.2: Cấu hình Wi-Fi Roaming FPT (Profile sóng phát chung cho toàn mạng Mesh)
    if (!wifiDone) {
      return store['LAB_AX3000CV2_07_WIFI'] || store['LAB_AX3000CV2_02'] || [];
    }

    // Nếu KTV chưa cắm cáp Backhaul LAN ➔ LAN:
    if (!wiringDone) {
      return [{
        selector: '.btn-back-canvas-embed',
        text: 'Bước 3 (Đấu nối cáp): Bấm "⬅ Quay lại Sơ đồ Canvas" để cắm cáp mạng LAN ➔ LAN giữa Trạm chính và Trạm phụ',
        position: 'left'
      }];
    }

    // Bước 4: Nghiệm thu Sơ đồ Topology Mesh (Status >> Easymesh Topo)
    if (!hash.includes('status/easymeshtopo') && !hash.includes('status/easymesh')) {
      return (store['LAB_AX3000CV2_07_TOPO'] || []).filter(item => item.page !== 'status/easymeshtopo' && item.page !== 'status/easymesh');
    }
    return (store['LAB_AX3000CV2_07_TOPO'] || []).filter(item => item.page === 'status/easymeshtopo' || item.page === 'status/easymesh');
  }

  function getLessonPopupsForDoc(deviceId, lesson, doc) {
    if (!deviceId || !lesson) return [];

    if (lesson.isMeshTopologyLab && doc) {
      return getMeshTopologyGuidePopupsForDoc(deviceId, lesson, doc);
    }

    const storeKey = 'TOOLTIPS_' + deviceId.toUpperCase();
    const store = window[storeKey];

    const isLoginPage = isSimulatorLoginDocument(doc);

    if (isLoginPage && store && store._common_login && store._common_login.length > 0) {
      return store._common_login;
    }

    // Nếu đã đăng nhập vào trang cấu hình bài học: lấy tooltip từ file bài tương ứng (ví dụ: bai1.js)
    if (store && store[lesson.id]) {
      return store[lesson.id];
    }

    // Fallback nếu dùng getStepByStepPopups hoặc lesson.guidePopups
    if (window.getStepByStepPopups) {
      const steps = window.getStepByStepPopups(deviceId, lesson.id);
      if (steps && steps.length > 0) return steps;
    }
    return lesson.guidePopups || [];
  }

  function broadcastToWindowTree(win, msg) {
    if (!win) return;
    try {
      win.postMessage(msg, '*');
    } catch (e) { }
    try {
      if (win.frames && win.frames.length > 0) {
        for (let i = 0; i < win.frames.length; i++) {
          broadcastToWindowTree(win.frames[i], msg);
        }
      }
    } catch (e) { }
  }

  function clearGuidePopups() {
    localStorage.setItem('ftc_guide_enabled', '0');
    localStorage.removeItem('ftc_guide_popups');

    // PostMessage clear to iframe and all subframes
    try {
      if (deviceIframe && deviceIframe.contentWindow) {
        broadcastToWindowTree(deviceIframe.contentWindow, { type: 'CLEAR_GUIDE_POPUPS' });
      }
    } catch (e) { }

    // Direct DOM cleanup if accessible
    try {
      document.querySelectorAll('.ftc-guide-bubble, .guide-tooltip-bubble, .guide-tooltip').forEach(el => el.remove());
      const allDocs = getAllAccessibleDocuments(deviceIframe.contentWindow);
      allDocs.forEach(doc => {
        doc.querySelectorAll('.ftc-guide-bubble, .guide-tooltip-bubble, .guide-tooltip').forEach(el => el.remove());
        doc.querySelectorAll('.ftc-guide-target-highlight').forEach(el => {
          el.classList.remove('ftc-guide-target-highlight');
        });
      });
    } catch (e) { }
  }

  function getCurrentLesson() {
    if (!currentDeviceId || !currentLessonId) return null;
    if (window._currentLesson && window._currentLesson.id === currentLessonId) {
      return window._currentLesson;
    }

    const device = DEVICES.find(d => d.id === currentDeviceId);
    if (!device || !device.categories) return null;
    for (const category of device.categories) {
      const lesson = (category.lessons || []).find(item => item.id === currentLessonId);
      if (lesson) return lesson;
    }
    return null;
  }

  function applyGuidePopups() {
    const dangChanTooltip = (currentDeviceId === 'mikrotik_hexs')
      ? window._ftcMkChanTooltip
      : false;
    if (currentMode !== 'guide' || dangChanTooltip) {
      clearGuidePopups();
      return;
    }

    const lesson = getCurrentLesson();
    if (!lesson) return;

    // Trong chế độ Hướng dẫn, tooltip luôn luôn hiển thị theo đúng vị trí trỏ về

    // 1. Direct DOM injection cho từng document trong iframe (xử lý linh hoạt login vs bài học)
    try {
      const allDocs = getAllAccessibleDocuments(deviceIframe.contentWindow);
      if (lesson && lesson.isMeshTopologyLab && !allDocs.includes(document)) {
        allDocs.unshift(document);
      }
      allDocs.forEach(doc => {
        try {
          const popups = getLessonPopupsForDoc(currentDeviceId, lesson, doc);
          if (popups && popups.length > 0) {
            if (doc.body) doc.body.classList.add('ftc-guide-active');
            injectGuidePopupsIntoDoc(doc, popups);
            if (!doc._ftcGuideScrollBound) {
              doc._ftcGuideScrollBound = true;
              const scheduleGuideReposition = () => {
                if (doc._ftcGuideScrollRaf) return;
                const rafFn = (typeof requestAnimationFrame === 'function')
                  ? requestAnimationFrame
                  : (cb) => setTimeout(cb, 16);
                doc._ftcGuideScrollRaf = rafFn(() => {
                  doc._ftcGuideScrollRaf = null;
                  if (currentMode === 'guide' && typeof applyGuidePopups === 'function') {
                    applyGuidePopups();
                  }
                });
              };
              if (typeof doc.addEventListener === 'function') {
                doc.addEventListener('scroll', scheduleGuideReposition, { passive: true, capture: true });
              }
              if (doc.defaultView && typeof doc.defaultView.addEventListener === 'function') {
                doc.defaultView.addEventListener('scroll', scheduleGuideReposition, { passive: true });
              }
            }
          } else {
            if (doc.body) doc.body.classList.remove('ftc-guide-active');
            doc.querySelectorAll('.ftc-guide-bubble').forEach(el => el.remove());
            doc.querySelectorAll('.ftc-guide-target-highlight, .ftc-guide-target-halo').forEach(el => {
              el.classList.remove('ftc-guide-target-highlight');
              el.classList.remove('ftc-guide-target-halo');
            });
          }
        } catch (docErr) {
          console.warn('[FTC Guide] Error injecting popups into document:', docErr);
        }
      });
    } catch (e) { }
  }

  function getAllAccessibleDocuments(rootWin) {
    const docs = [];
    function traverse(win) {
      try {
        if (!win || !win.document) return;

        // Nếu frame này bị ẩn khỏi giao diện (chỉ rộng/cao 0px và parent display none), bỏ qua nó (ngoại trừ thẻ frame trong frameset)
        if (win.frameElement && win.frameElement.tagName !== 'FRAME') {
          try {
            const rect = win.frameElement.getBoundingClientRect();
            if (rect.width === 0 && rect.height === 0 && win.frameElement.offsetParent === null) {
              return;
            }
          } catch (e) { }
        }

        if (!docs.includes(win.document)) {
          docs.push(win.document);
        }

        if (win.frames && win.frames.length > 0) {
          for (let i = 0; i < win.frames.length; i++) {
            try {
              if (win.frames[i] && win.frames[i] !== win) {
                traverse(win.frames[i]);
              }
            } catch (e) { }
          }
        }

        try {
          const frameEls = win.document.querySelectorAll('iframe, frame');
          for (let j = 0; j < frameEls.length; j++) {
            try {
              const cWin = frameEls[j].contentWindow;
              if (cWin && cWin !== win && !docs.includes(cWin.document)) {
                traverse(cWin);
              }
            } catch (e) { }
          }
        } catch (e) { }
      } catch (e) { }
    }
    traverse(rootWin);
    return docs;
  }

  function injectGuidePopupsIntoDoc(doc, popups) {
    if (!doc || !doc.body) return;

    // Inject styles
    if (!doc.getElementById('ftc-guide-injected-style')) {
      const styleTag = doc.createElement('style');
      styleTag.id = 'ftc-guide-injected-style';
      styleTag.textContent = `
        .ftc-guide-bubble {
          position: absolute !important;
          z-index: 2147483640 !important;
          background: #ff0000 !important;
          color: #ffffff !important;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif !important;
          font-size: 11px !important;
          font-weight: 700 !important;
          line-height: 1.2 !important;
          padding: 4px 8px !important;
          border-radius: 4px !important;
          border: none !important;
          outline: none !important;
          box-shadow: 0 2px 8px rgba(255, 0, 0, 0.4) !important;
          white-space: nowrap !important;
          pointer-events: none !important;
          user-select: none !important;
          animation: ftcGuidePopIn 0.25s cubic-bezier(0.175, 0.885, 0.32, 1.275) !important;
        }
        .ftc-guide-bubble.ftc-guide-avoid-overlap {
          white-space: nowrap !important;
          font-size: 11px !important;
          padding: 3px 6px !important;
          max-width: none !important;
        }
        @media (max-width: 900px), (max-height: 500px) {
          .ftc-guide-bubble {
            font-size: 9.5px !important;
            padding: 3px 6px !important;
          }
        }
        @media (max-width: 520px) {
          .ftc-guide-bubble {
            max-width: calc(100vw - 14px) !important;
            white-space: normal !important;
            word-break: break-word !important;
          }
        }
        .ftc-guide-bubble::before {
          content: '' !important;
          position: absolute !important;
          width: 0 !important;
          height: 0 !important;
          border-style: solid !important;
        }
        .ftc-guide-bubble.pos-right::before {
          top: 50% !important;
          left: -8px !important;
          transform: translateY(-50%) !important;
          border-width: 6px 8px 6px 0 !important;
          border-color: transparent #ff0000 transparent transparent !important;
        }
        .ftc-guide-bubble.pos-left::before {
          top: 50% !important;
          right: -8px !important;
          transform: translateY(-50%) !important;
          border-width: 6px 0 6px 8px !important;
          border-color: transparent transparent transparent #ff0000 !important;
        }
        .ftc-guide-bubble.pos-bottom::before {
          left: var(--arrow-left, 50%) !important;
          top: -8px !important;
          transform: translateX(-50%) !important;
          border-width: 0 6px 8px 6px !important;
          border-color: transparent transparent #ff0000 transparent !important;
        }
        .ftc-guide-bubble.pos-top::before {
          left: var(--arrow-left, 50%) !important;
          bottom: -8px !important;
          transform: translateX(-50%) !important;
          border-width: 8px 6px 0 6px !important;
          border-color: #ff0000 transparent transparent transparent !important;
        }
        .ftc-guide-target-halo {
          outline: none !important;
          box-shadow: none !important;
        }
        .ftc-guide-active .cpt-hover-card,
        body.ftc-guide-active .cpt-hover-card,
        .ftc-guide-active .m3d-hover-tooltip,
        body.ftc-guide-active .m3d-hover-tooltip {
          display: none !important;
          opacity: 0 !important;
          visibility: hidden !important;
        }
        @keyframes ftcGuidePopIn {
          0% { opacity: 0; transform: scale(0.88) translateY(3px); }
          100% { opacity: 1; transform: scale(1) translateY(0); }
        }
      `;
      (doc.head || doc.documentElement).appendChild(styleTag);
    }

    function findGuideElements(doc, selectorStr) {
      if (!doc || !selectorStr) return [];
      const parts = selectorStr.split(',').map(s => s.trim()).filter(Boolean);
      const results = [];
      for (const sel of parts) {
        try {
          if (sel.startsWith('text:')) {
            const textToFind = sel.slice(5).trim();
            let marker = doc.querySelector(`.ftc-text-marker[data-text="${textToFind}"]`);
            if (marker && marker.offsetParent !== null) {
              results.push(marker);
              continue;
            }
            const walker = doc.createTreeWalker(doc.body || doc, NodeFilter.SHOW_TEXT, null, false);
            let node;
            while ((node = walker.nextNode())) {
              const index = node.nodeValue.indexOf(textToFind);
              if (index !== -1 && node.parentElement && node.parentElement.offsetParent !== null &&
                  !node.parentElement.closest('.ftc-guide-bubble')) {
                const range = doc.createRange();
                range.setStart(node, index);
                range.setEnd(node, index + textToFind.length);
                marker = doc.createElement('span');
                marker.className = 'ftc-text-marker';
                marker.dataset.text = textToFind;
                marker.style.cssText = 'display:inline;padding:0;margin:0;border:none';
                try {
                  range.surroundContents(marker);
                  results.push(marker);
                } catch (error) {
                  results.push(node.parentElement);
                }
                break;
              }
            }
            continue;
          }

          if (!sel.includes(':contains(') && !sel.includes(':has-text(')) {
            try {
              doc.querySelectorAll(sel).forEach(el => results.push(el));
            } catch (error) {
              console.warn('[findGuideElements] Invalid native selector:', sel, error);
            }
            continue;
          }

          // Không tách khoảng trắng nằm bên trong pseudo selector.
          let segments;
          try {
            segments = sel.match(/(?:[^\s(]+|\([^)]*\))+/g) || sel.split(/\s+/).filter(Boolean);
          } catch (error) {
            segments = sel.split(/\s+/).filter(Boolean);
          }
          let currentContexts = [doc.body || doc];

          for (let i = 0; i < segments.length; i++) {
            const seg = segments[i];
            const match = seg.match(/^(.*?):(contains|has-text)\(["']?(.*?)["']?\)(.*)$/);
            let baseSel = seg;
            let textToMatch = null;

            if (match) {
              baseSel = (match[1] || '*') + (match[4] || '');
              textToMatch = match[3].trim().toLowerCase();
            }

            const nextContexts = [];
            for (const ctx of currentContexts) {
              let elements = [];
              try {
                elements = ctx.querySelectorAll(baseSel);
              } catch (error) {
                try { elements = ctx.querySelectorAll('*'); } catch (fallbackError) { }
              }
              elements.forEach(el => {
                if (textToMatch) {
                  const txt = (el.textContent || el.innerText || '').trim().toLowerCase();
                  if (txt.includes(textToMatch)) {
                    nextContexts.push(el);
                  }
                } else {
                  nextContexts.push(el);
                }
              });
            }
            currentContexts = nextContexts;
            if (currentContexts.length === 0) break;
          }

          currentContexts.forEach(el => {
            if (!results.includes(el)) {
              results.push(el);
            }
          });
        } catch (e) {
          console.error("Error in findGuideElements for selector:", sel, e);
        }
      }
      return results;
    }

    function isPageActiveInTree(rootWin, pageName) {
      if (!rootWin || !pageName) return false;
      const pageNames = pageName.toLowerCase().split('|').map(s => s.trim()).filter(Boolean);
      try {
        if (rootWin.oldpath) {
          const op = rootWin.oldpath.toLowerCase();
          if (pageNames.some(p => op.includes(p))) return true;
        }
        const docs = getAllAccessibleDocuments(rootWin);
        for (const d of docs) {
          const h = (d.location && d.location.href) ? d.location.href.toLowerCase() : '';
          const ha = (d.location && d.location.hash) ? d.location.hash.toLowerCase() : '';
          for (const p of pageNames) {
            if (h.includes(p) || ha.includes(p)) return true;
            if (p === 'lan' && (h.includes('dhcp') || ha.includes('dhcp'))) return true;
          }
        }
      } catch (e) { }
      return false;
    }

    const href = (doc && doc.location && doc.location.href) ? doc.location.href.toLowerCase() : '';
    const hash = (doc && doc.location && doc.location.hash) ? doc.location.hash.toLowerCase() : '';
    const topHref = (window.location && window.location.href) ? window.location.href.toLowerCase() : '';
    const fullUrl = href + ' ' + hash + ' ' + topHref;

    // AX3000GZ V2 hiển nhiều bước cùng lúc. Lưu target để bố trí lại
    // sau khi tất cả bubble đã có kích thước thực tế trong DOM.
    const renderedGuides = [];

    // Render popups
    popups.forEach((pop, idx) => {
      // Filter by page / hideOnPage if specified
      const targetPage = pop.page || pop.urlIncludes;
      if (targetPage) {
        const pNames = targetPage.toLowerCase().split('|').map(s => s.trim()).filter(Boolean);
        const active = pNames.some(pName => isPageActiveInTree(deviceIframe.contentWindow, pName) || fullUrl.includes(pName));
        if (!active) {
          const oldBubble = doc.querySelector(`.ftc-guide-bubble[data-guide-index="${idx}"]`);
          if (oldBubble) oldBubble.remove();
          return;
        }
      }
      const hidePage = pop.hideOnPage || pop.hideOnUrlIncludes;
      if (hidePage) {
        const hNames = hidePage.toLowerCase().split('|').map(s => s.trim()).filter(Boolean);
        const hidden = hNames.some(hName => isPageActiveInTree(deviceIframe.contentWindow, hName) || fullUrl.includes(hName));
        if (hidden) {
          const oldBubble = doc.querySelector(`.ftc-guide-bubble[data-guide-index="${idx}"]`);
          if (oldBubble) oldBubble.remove();
          return;
        }
      }

      // Filter by requireSaved (chỉ hiện sau khi đã hoàn thành bấm Lưu / Save)
      if (pop.requireSaved) {
        const allDocs = getAllAccessibleDocuments(deviceIframe.contentWindow);
        const isSaved = Boolean(doc._ftcIsSaved || doc._ftc2gSaved) || 
          allDocs.some(d => Boolean(d._ftcIsSaved || d._ftc2gSaved || (d.location && d.location.search && d.location.search.includes('save_success=1'))));
        if (!isSaved) {
          const oldBubble = doc.querySelector(`.ftc-guide-bubble[data-guide-index="${idx}"]`);
          if (oldBubble) oldBubble.remove();
          return;
        }
      }

      // Filter by hideWhenSaved (ẩn đi sau khi đã bấm Lưu / Save)
      if (pop.hideWhenSaved) {
        const allDocs = getAllAccessibleDocuments(deviceIframe.contentWindow);
        const isSaved = Boolean(doc._ftcIsSaved || doc._ftc2gSaved) || 
          allDocs.some(d => Boolean(d._ftcIsSaved || d._ftc2gSaved || (d.location && d.location.search && d.location.search.includes('save_success=1'))));
        if (isSaved) {
          const oldBubble = doc.querySelector(`.ftc-guide-bubble[data-guide-index="${idx}"]`);
          if (oldBubble) oldBubble.remove();
          return;
        }
      }

      if (typeof pop.condition === 'function') {
        let conditionPassed = true;
        try {
          conditionPassed = pop.condition(doc);
        } catch (error) {
          conditionPassed = false;
        }
        if (!conditionPassed) {
          const oldBubble = doc.querySelector(`.ftc-guide-bubble[data-guide-index="${idx}"]`);
          if (oldBubble) oldBubble.remove();
          return;
        }
      }

      let target = null;
      try {
        const elements = findGuideElements(doc, pop.selector);
        for (let i = 0; i < elements.length; i++) {
          const el = elements[i];
          const r = el.getBoundingClientRect();
          if (r.width > 0 || r.height > 0 || (el.offsetParent !== null && el.offsetParent !== undefined)) {
            target = el;
            break;
          }
        }
        if (!target && elements.length > 0) {
          target = elements[0];
        }
      } catch (e) { }

      if (target) {
        const openModal = Array.from(doc.querySelectorAll('.MuiDialog-root, .MuiModal-root, #modal_overlay, .modal-overlay, .modal_overlay, #modal-overlay')).find(m => {
          if (!m) return false;
          if (m.classList.contains('MuiDialog-root') || m.classList.contains('MuiModal-root')) {
            return m.style.display !== 'none' && (m.offsetWidth > 0 || m.offsetHeight > 0 || (m.getClientRects && m.getClientRects().length > 0));
          }
          if (m.id === 'modal_overlay' && doc.body && doc.body.classList.contains('modal-overlay-active')) {
            return true;
          }
          return m.classList.contains('active') || m.classList.contains('show') || m.style.display === 'flex' || m.style.display === 'block';
        });
        if (openModal && !openModal.contains(target)) {
          target = null;
        }
      }

      if (!target) {
        const oldBubble = doc.querySelector(`.ftc-guide-bubble[data-guide-index="${idx}"]`);
        if (oldBubble) oldBubble.remove();
        return;
      }
      try { target.classList.add('ftc-guide-target-halo'); } catch (_) {}

      const win = doc.defaultView || window;
      const winHInit = win.innerHeight || doc.documentElement.clientHeight || 768;
      if (popups.length === 1 && doc._ftcLastAutoScrolledStepText !== pop.text) {
        doc._ftcLastAutoScrolledStepText = pop.text;
        const rInit = target.getBoundingClientRect();
        const isLargeContainer = rInit.height > winHInit * 0.6;
        if (isLargeContainer) {
          if (rInit.top < 12 || rInit.top > winHInit - 60) {
            try {
              if (typeof target.scrollIntoView === 'function') {
                target.scrollIntoView({ block: 'start', inline: 'nearest' });
              }
            } catch (_) {}
          }
        } else if (rInit.top < 12 || rInit.bottom > winHInit - 12) {
          try {
            if (typeof target.scrollIntoView === 'function') {
              target.scrollIntoView({ block: 'center', inline: 'nearest' });
            }
          } catch (_) {}
        }
      }

      const rect = target.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0 && (target.offsetParent === null || target.offsetParent === undefined)) {
        const oldBubble = doc.querySelector(`.ftc-guide-bubble[data-guide-index="${idx}"]`);
        if (oldBubble) oldBubble.remove();
        return;
      }

      let bubble = doc.querySelector(`.ftc-guide-bubble[data-guide-index="${idx}"]`);
      if (!bubble) {
        bubble = doc.createElement('div');
        const pos = pop.position || 'right';
        bubble.className = `ftc-guide-bubble pos-${pos}`;
        bubble.innerHTML = pop.text;
        bubble.dataset.guideIndex = idx;
        doc.body.appendChild(bubble);
      } else if (bubble.innerHTML !== pop.text) {
        bubble.innerHTML = pop.text;
      }

      const bodyStyle = win.getComputedStyle(doc.body);
      const isBodyPositioned = bodyStyle && bodyStyle.position !== 'static';
      const offsetParent = isBodyPositioned ? doc.body : doc.documentElement;
      const parentRect = offsetParent.getBoundingClientRect();

      const targetTop = rect.top - parentRect.top;
      const targetLeft = rect.left - parentRect.left;
      const bWidth = bubble.offsetWidth || 180;
      const bHeight = bubble.offsetHeight || 30;
      const winW = win.innerWidth || doc.documentElement.clientWidth || 1024;
      const winH = win.innerHeight || doc.documentElement.clientHeight || 768;
      let pos = pop.position || 'right';

      // Tắt tự động lật tooltip theo yêu cầu
      /*
      if (!pop.forcePosition && pos === 'right' && (rect.left + rect.width + bWidth + 16) > winW) {
        if (rect.left - bWidth - 12 >= 10) {
          pos = 'left';
        }
      }
      */

      bubble.className = `ftc-guide-bubble pos-${pos}`;

      let calcLeft = 0;
      let calcTop = 0;
      const targetW = (pop.targetWidth !== undefined) ? pop.targetWidth : rect.width;
      const targetH = (pop.targetHeight !== undefined) ? pop.targetHeight : rect.height;

      if (pos === 'right') {
        calcLeft = targetLeft + targetW + 10;
        calcTop = targetTop + (targetH / 2) - (bHeight / 2);
      } else if (pos === 'left') {
        calcLeft = targetLeft - bWidth - 10;
        calcTop = targetTop + (targetH / 2) - (bHeight / 2);
      } else if (pos === 'bottom') {
        calcLeft = targetLeft + (targetW / 2) - (bWidth / 2);
        calcTop = targetTop + targetH + 8;
      } else if (pos === 'top') {
        calcLeft = targetLeft + (targetW / 2) - (bWidth / 2);
        calcTop = targetTop - bHeight - 8;
      }

      // Nếu target đã bị cuộn ra khỏi viewport nhìn thấy (quá đỉnh/đáy hoặc ngoài mép trái/phải), tạm ẩn bubble để không bị kẹt dồn
      const isTargetVisibleInViewport = (rect.bottom >= 0 && rect.top <= winH && rect.right >= 0 && rect.left <= winW);
      if (!isTargetVisibleInViewport) {
        bubble.style.display = 'none';
      } else {
        bubble.style.display = '';
      }

      // Giữ vị trí chính xác sát target, tránh đè lên ô nhập
      if (pop.offsetX) calcLeft += pop.offsetX;
      if (pop.offsetY) calcTop += pop.offsetY;

      const viewportLeftEdge = Math.round(-parentRect.left);
      const viewportMinLeft = viewportLeftEdge + 5;
      const viewportMaxLeft = Math.max(viewportMinLeft, viewportLeftEdge + winW - bWidth - 10);
      calcLeft = Math.max(viewportMinLeft, calcLeft);
      if (calcLeft > viewportMaxLeft) {
        calcLeft = viewportMaxLeft;
      }
      const minTopBase = (pop.minTop !== undefined) ? pop.minTop : ((pop.offsetY && pop.offsetY < 0) ? -100 : 5);
      const viewportMinTop = (pop.offsetY && pop.offsetY < 0) ? minTopBase : Math.max(minTopBase, Math.round(-parentRect.top + 5));
      calcTop = Math.max(viewportMinTop, calcTop);

      bubble.style.left = Math.round(calcLeft) + 'px';
      bubble.style.top = Math.round(calcTop) + 'px';

      if (pos === 'bottom' || pos === 'top') {
        const arrowX = (pop.arrowLeft !== undefined)
          ? pop.arrowLeft
          : Math.max(12, Math.min(bWidth - 12, (targetLeft + targetW / 2) - calcLeft));
        bubble.style.setProperty('--arrow-left', Math.round(arrowX) + 'px');
      }

      renderedGuides.push({ bubble, target, pop, index: idx });
    });

    if (currentDeviceId === 'ax3000gz_v2') {
      layoutGuidePopupsWithoutOverlap(doc, renderedGuides);
    } else if (currentDeviceId === 'ac1000z') {
      layoutGuidePopupsWithoutOverlap(doc, renderedGuides);
    }

    // Dọn dẹp các bubble thừa khi danh sách popups ngắn hơn
    doc.querySelectorAll('.ftc-guide-bubble').forEach(b => {
      const gIndex = parseInt(b.dataset.guideIndex, 10);
      if (isNaN(gIndex) || gIndex >= popups.length) {
        b.remove();
      }
    });
  }

  function layoutGuidePopupsWithoutOverlap(doc, guides) {
    if (!doc || !doc.body || !Array.isArray(guides) || guides.length < 2) return;

    const win = doc.defaultView || window;
    const winW = win.innerWidth || doc.documentElement.clientWidth || 1024;
    const winH = win.innerHeight || doc.documentElement.clientHeight || 768;
    const margin = 6;
    const gap = 10;
    const collisionPadding = 2;
    const bodyStyle = win.getComputedStyle(doc.body);
    const offsetParent = bodyStyle && bodyStyle.position !== 'static' ? doc.body : doc.documentElement;
    const parentRect = offsetParent.getBoundingClientRect();

    const intersects = (a, b, padding) => (
      a.left < b.right + padding &&
      a.right > b.left - padding &&
      a.top < b.bottom + padding &&
      a.bottom > b.top - padding
    );

    const visibleRect = element => {
      if (!element || element.offsetParent === null) return null;
      const rect = element.getBoundingClientRect();
      if (!rect || rect.width <= 0 || rect.height <= 0) return null;
      if (rect.bottom < 0 || rect.top > winH || rect.right < 0 || rect.left > winW) return null;
      return rect;
    };

    // Không cho tooltip che các ô mà KTV cần nhập/chọn hoặc nút thao tác.
    const controlRects = Array.from(doc.querySelectorAll(
      'input:not([type="hidden"]), select, textarea, button, [contenteditable="true"]'
    )).map(visibleRect).filter(Boolean);

    // Element.getBoundingClientRect() thường bao trùm cả một hàng/panel và làm mất
    // các khoảng trống hợp lệ. Range.getClientRects() chỉ trả về đúng hình chữ
    // đang hiển thị, nên tooltip có thể nằm trong khoảng trống mà không che nhãn.
    const textRects = [];
    const textWalker = doc.createTreeWalker(
      doc.body,
      (win.NodeFilter && win.NodeFilter.SHOW_TEXT) || 4,
      null,
      false
    );
    let textNode;
    while ((textNode = textWalker.nextNode())) {
      if (!textNode.nodeValue || !textNode.nodeValue.trim()) continue;
      const parent = textNode.parentElement;
      if (!parent || parent.closest('.ftc-guide-bubble, script, style, noscript, template')) continue;
      const parentStyle = win.getComputedStyle(parent);
      if (!parentStyle || parentStyle.display === 'none' || parentStyle.visibility === 'hidden') continue;
      try {
        const range = doc.createRange();
        range.selectNodeContents(textNode);
        Array.from(range.getClientRects()).forEach(rect => {
          if (rect.width <= 0 || rect.height <= 0) return;
          if (rect.bottom < 0 || rect.top > winH || rect.right < 0 || rect.left > winW) return;
          textRects.push(rect);
        });
        if (typeof range.detach === 'function') range.detach();
      } catch (error) { }
    }

    const protectedRects = controlRects.concat(textRects);

    const occupied = [];
    const ordered = guides
      .filter(item => item && item.bubble && item.target && item.bubble.style.display !== 'none')
      .sort((a, b) => {
        const ar = a.target.getBoundingClientRect();
        const br = b.target.getBoundingClientRect();
        return ar.top - br.top || ar.left - br.left || a.index - b.index;
      });

    const makeRect = (left, top, width, height) => ({
      left,
      top,
      right: left + width,
      bottom: top + height,
      width,
      height
    });

    const clampCandidate = (left, top, width, height) => makeRect(
      Math.max(margin, Math.min(left, winW - width - margin)),
      Math.max(margin, Math.min(top, winH - height - margin)),
      width,
      height
    );

    const isFree = candidate => (
      !protectedRects.some(rect => intersects(candidate, rect, collisionPadding)) &&
      !occupied.some(rect => intersects(candidate, rect, collisionPadding))
    );

    const otherGuideTargets = new Set(
      ordered.map(item => item && item.target).filter(Boolean)
    );

    ordered.forEach(item => {
      const bubble = item.bubble;
      let targetRect = item.target.getBoundingClientRect();

      // Kiểm tra xem ô nhập có các ô kề trên cùng một dòng trong container không
      // (ví dụ: 4 ô IP, hoặc cặp ô cổng bắt đầu / kết thúc).
      const parentEl = item.target.parentElement;
      let rowMaxRight = targetRect.right;
      if (parentEl) {
        const siblingInputs = Array.from(parentEl.querySelectorAll(
          'input:not([type="hidden"]), select, textarea'
        ));
        if (siblingInputs.length > 1) {
          let minLeft = targetRect.left;
          let minTop = targetRect.top;
          let maxRight = targetRect.right;
          let maxBottom = targetRect.bottom;
          const isIpGroup = item.target.classList.contains('ip') || /^sub_/i.test(item.target.id || item.target.name || '');
          siblingInputs.forEach(input => {
            const r = input.getBoundingClientRect();
            if (r && r.width > 0 && r.height > 0 && Math.abs(r.top - targetRect.top) <= Math.max(targetRect.height, 20)) {
              rowMaxRight = Math.max(rowMaxRight, r.right);
              if (isIpGroup && (input === item.target || (!otherGuideTargets.has(input) && (input.classList.contains('ip') || /^sub_/i.test(input.id || input.name || ''))))) {
                minLeft = Math.min(minLeft, r.left);
                minTop = Math.min(minTop, r.top);
                maxRight = Math.max(maxRight, r.right);
                maxBottom = Math.max(maxBottom, r.bottom);
              }
            }
          });
          if (isIpGroup) {
            targetRect = makeRect(minLeft, minTop, maxRight - minLeft, maxBottom - minTop);
          }
        }
      }

      bubble.classList.add('ftc-guide-avoid-overlap');

      const width = bubble.offsetWidth || 180;
      const height = bubble.offsetHeight || 30;
      const centerX = targetRect.left + targetRect.width / 2;
      const centerY = targetRect.top + targetRect.height / 2;
      const preferred = item.pop.position || 'right';
      const positions = [preferred, 'right', 'left', 'top', 'bottom']
        .filter((value, index, all) => all.indexOf(value) === index);

      // Với vị trí 'right', nếu cùng hàng có các ô nhập phía sau (như ô Port kết thúc),
      // vị trí 'right' đặt sát bên phải của cả hàng input thay vì đè lên ô kề bên.
      const rightX = Math.max(targetRect.right, rowMaxRight) + gap;

      const directCandidates = [];
      positions.forEach(position => {
        if (position === 'right') {
          directCandidates.push({ position, rect: clampCandidate(rightX, centerY - height / 2, width, height) });
        } else if (position === 'left') {
          directCandidates.push({ position, rect: clampCandidate(targetRect.left - width - gap, centerY - height / 2, width, height) });
        } else if (position === 'top') {
          directCandidates.push({ position, rect: clampCandidate(centerX - width / 2, targetRect.top - height - gap, width, height) });
        } else if (position === 'bottom') {
          directCandidates.push({ position, rect: clampCandidate(centerX - width / 2, targetRect.bottom + gap, width, height) });
        }
      });

      // 1. Ưu tiên vị trí trực tiếp khớp preferred position nếu còn trống
      let selected = null;
      const directPreferred = directCandidates.find(c => c.position === preferred && isFree(c.rect));
      if (directPreferred) {
        selected = directPreferred;
      }

      // 2. Nếu preferred position bị chiếm (ví dụ ô cổng thứ 2 cùng hàng hoặc 2 dòng sát nhau),
      // tìm vị trí trống gần nhất, ưu tiên giữ trên cùng dòng ngang (cột 2 bên phải)
      // trước khi phải dịch dọc sang dòng khác hoặc dạt ra mép màn hình.
      if (!selected) {
        const fallbackCandidates = [];
        const railXs = [
          rightX,
          rightX + width + gap,
          targetRect.left - width - gap,
          rightX + 20,
          targetRect.left - width - gap - 20
        ];
        for (let distance = 0; distance <= winH; distance += Math.max(4, Math.min(12, height / 2))) {
          const ys = distance === 0
            ? [centerY - height / 2]
            : [centerY - height / 2 - distance, centerY - height / 2 + distance];
          railXs.forEach(left => {
            ys.forEach(top => {
              const rect = clampCandidate(left, top, width, height);
              const position = rect.right <= targetRect.left ? 'left'
                : (rect.left >= targetRect.right ? 'right'
                  : (rect.bottom <= targetRect.top ? 'top' : 'bottom'));
              fallbackCandidates.push({ position, rect });
            });
          });
        }

        directCandidates.forEach(c => fallbackCandidates.push(c));

        const freeFallbacks = fallbackCandidates.filter(candidate => isFree(candidate.rect));
        if (freeFallbacks.length > 0) {
          freeFallbacks.sort((a, b) => {
            const dyA = Math.abs((a.rect.top + height / 2) - centerY);
            const dyB = Math.abs((b.rect.top + height / 2) - centerY);
            const dxA = Math.abs((a.rect.left + width / 2) - centerX);
            const dxB = Math.abs((b.rect.left + width / 2) - centerX);
            // Phạt nặng việc nhảy lệch dòng (dy * 20) để ưu tiên xếp cạnh nhau trên cùng một hàng ngang
            const distA = Math.hypot(dxA, dyA * 20);
            const distB = Math.hypot(dxB, dyB * 20);
            return distA - distB;
          });
          selected = freeFallbacks[0];
        }
      }

      if (!selected) {
        // Không hạ tiêu chuẩn khi viewport quá chật: tạm ẩn thay vì che
        // chữ, control hoặc tooltip khác. Lần sync sau sẽ thử bố trí lại.
        bubble.style.display = 'none';
        return;
      }

      bubble.className = `ftc-guide-bubble ftc-guide-avoid-overlap pos-${selected.position}`;
      bubble.style.left = Math.round(selected.rect.left - parentRect.left) + 'px';
      bubble.style.top = Math.round(selected.rect.top - parentRect.top) + 'px';

      if (selected.position === 'top' || selected.position === 'bottom') {
        const arrowX = Math.max(12, Math.min(width - 12, centerX - selected.rect.left));
        bubble.style.setProperty('--arrow-left', Math.round(arrowX) + 'px');
      }
      occupied.push(selected.rect);
    });
  }

  // ── Hook cho Simulator Save ──────────────────────────────────────
  window.onSimulatorSave = function (simWin, modalTitle) {
    if (currentDeviceId === 'ax3000gz' && _currentLesson && _currentLesson.id === 'LAB_AX3000GZ_02') {
      if (modalTitle !== 'WLAN SSID Configuration') {
        return;
      }
    }
    const activeSimDoc = simWin ? simWin.document : (deviceIframe ? deviceIframe.contentDocument : null);
    if (currentLessonId === 'LAB_ONT_BE6500C_07' && activeSimDoc) {
      try {
        const r10 = activeSimDoc.querySelector('input[name="radio"][value="10"]');
        const pInp = activeSimDoc.querySelector('input[name="ipv4Settings.protocol"]');
        const uInp = activeSimDoc.querySelector('input[name="ipv4Settings.pppoe.username"]');
        const passInp = activeSimDoc.querySelector('input[name="ipv4Settings.pppoe.password"]');
        if (pInp && uInp && passInp && (!r10 || r10.checked) &&
            String(pInp.value || '').trim().toLowerCase() === 'pppoe' &&
            String(uInp.value || '').trim() === 'hnfdl-123456-789' &&
            String(passInp.value || '').trim() === 'd123456') {
          window._be6500cWanStep2Saved = true;
        }
        const sepInp = activeSimDoc.querySelector('input[name="useSeparateNetwork"]');
        const sInp = activeSimDoc.querySelector('input[name="networks.1.name"]');
        const kInp = activeSimDoc.querySelector('input[name="networks.1.passphrase"]');
        if (sInp && kInp && (!sepInp || !sepInp.checked) &&
            String(sInp.value || '').trim() === 'FPT Telecom' &&
            String(kInp.value || '').trim() === 'fpt12345') {
          window._be6500cWifiStep2Saved = true;
          window._ftcWifiStep2Saved = true;
        }
      } catch (_) {}
    }
    const activeWarnMsg = getActiveSimValidationWarning(activeSimDoc);
    const isSaveRejected = Boolean(activeWarnMsg || (activeSimDoc && activeSimDoc._ftcSaveRejected));
    if (isSaveRejected && activeSimDoc) {
      activeSimDoc._ftcIsSaved = false;
      activeSimDoc._ftc2gSaved = false;
      activeSimDoc._ftcSaveRejected = true;
      if (activeWarnMsg) activeSimDoc._ftcLastValidationError = activeWarnMsg;
      if (currentLessonId === 'LAB_AX3000S_02' || currentLessonId === 'LAB_AX3000S_AP_02') {
        window._ftc2gSaved = false;
      }
    }
    if (!isSaveRejected) {
      try {
        if (typeof window.triggerSaveFlashEffect === 'function') {
          window.triggerSaveFlashEffect(simWin ? simWin.document : null, null);
        } else if (typeof triggerSaveFlashEffect === 'function') {
          triggerSaveFlashEffect(simWin ? simWin.document : null, null);
        }
      } catch (e) { }
    }
    if (!window._ftcMkApplyOnly) {
      window._hasClickedSaveInGuide = true;
    }
    if (!isSaveRejected && (currentLessonId === 'LAB_AX3000S_02' || currentLessonId === 'LAB_AX3000S_AP_02')) {
      const simDoc = simWin ? simWin.document : (deviceIframe ? deviceIframe.contentDocument : null);
      const is2g = (modalTitle === 'wlanBasicSetting2g' || modalTitle === 'ax3000s_ap_wlanBasicSetting2g') || (simDoc && (
        Boolean(simDoc.querySelector && (simDoc.querySelector('[id="11n_BandWidth"]') || simDoc.getElementById('11n_BandWidth') || (function(){ try { return simDoc.querySelector('#11n_BandWidth'); } catch(e){ return null; } })())) ||
        (simDoc.location && ((simDoc.location.href && simDoc.location.href.toLowerCase().includes('wlanbasicsetting2g')) || (simDoc.location.hash && simDoc.location.hash.toLowerCase().includes('wlanbasicsetting2g')))) ||
        Boolean(simDoc.querySelector && simDoc.querySelector('.skpage-title') && simDoc.querySelector('.skpage-title').textContent.includes('2.4G'))
      ));
      if (is2g) {
        if (simDoc) {
          simDoc._ftc2gSaved = true;
          simDoc._ftcIsSaved = true;
          try {
            const sEl = simDoc.querySelector('#Txt_SSID, input[name="Txt_SSID"]');
            const pEl = simDoc.querySelector('#Pwd_WpaPsk, input[name="Pwd_WpaPsk"]');
            const bEl = simDoc.querySelector('#Sel_BandWidth, select[name="Sel_BandWidth"]');
            const lessonKey = (currentLessonId === 'LAB_AX3000S_AP_02')
              ? 'ax3000s_ap:LAB_AX3000S_AP_02'
              : 'ax3000s:LAB_AX3000S_02';
            if (!window._sessionRuleCache) window._sessionRuleCache = {};
            window._sessionRuleCacheScope = lessonKey;
            if (sEl && sEl.value) {
              const val = sEl.value.trim();
              window._sessionRuleCache['wifi_ssid'] = { actualValue: val, isSaved: true, isMatch: (val === 'FPT Telecom') };
            }
            if (pEl && pEl.value) {
              const val = pEl.value.trim();
              window._sessionRuleCache['wifi_key'] = { actualValue: val, isSaved: true, isMatch: (val === '19006600') };
            }
            if (bEl && bEl.value) {
              const val = bEl.value.trim();
              window._sessionRuleCache['wifi_bw'] = { actualValue: val, isSaved: true, isMatch: (val === '20Mhz') };
            }
          } catch (e) { }
        }
        window._ftc2gSaved = true;
      }
    }
    if (!isSaveRejected && (currentLessonId === 'LAB_AX3000S_05' || currentLessonId === 'LAB_AX3000S_AP_05')) {
      const simDoc = simWin ? simWin.document : (deviceIframe ? deviceIframe.contentDocument : null);
      if (simDoc) {
        simDoc._ftcIsSaved = true;
        try {
          const ipEl = simDoc.querySelector('#ethIpAddress');
          const maskEl = simDoc.querySelector('#ethSubnetMask');
          const dhcpType2 = simDoc.querySelector('#dhcpSrvType2');
          const startEl = simDoc.querySelector('#dhcpEthStart');
          const endEl = simDoc.querySelector('#dhcpEthEnd');
          const leaseEl = simDoc.querySelector('#dhcpLeasedTime');
          const lessonKey = (currentLessonId === 'LAB_AX3000S_AP_05')
            ? 'ax3000s_ap:LAB_AX3000S_AP_05'
            : 'ax3000s:LAB_AX3000S_05';
          if (!window._sessionRuleCache) window._sessionRuleCache = {};
          window._sessionRuleCacheScope = lessonKey;
          if (ipEl && ipEl.value) {
            const v = ipEl.value.trim();
            window._sessionRuleCache['lan_ip'] = { actualValue: v, isSaved: true, isMatch: (v === '192.168.2.1') };
          }
          if (maskEl && maskEl.value) {
            const v = maskEl.value.trim();
            window._sessionRuleCache['lan_subnet'] = { actualValue: v, isSaved: true, isMatch: (v === '255.255.255.0') };
          }
          if (dhcpType2) {
            const isChecked = dhcpType2.checked;
            window._sessionRuleCache['lan_dhcp_enable'] = { actualValue: isChecked ? '1' : '0', isSaved: true, isMatch: isChecked };
          }
          if (startEl && startEl.value) {
            const v = startEl.value.trim();
            window._sessionRuleCache['lan_dhcp_start'] = { actualValue: v, isSaved: true, isMatch: (v === '192.168.2.2') };
          }
          if (endEl && endEl.value) {
            const v = endEl.value.trim();
            window._sessionRuleCache['lan_dhcp_end'] = { actualValue: v, isSaved: true, isMatch: (v === '192.168.2.254') };
          }
          if (leaseEl && leaseEl.value) {
            const v = leaseEl.value.trim();
            window._sessionRuleCache['lan_dhcp_lease'] = { actualValue: v, isSaved: true, isMatch: (v === '120') };
          }
        } catch (e) { }
      }
    }
    if (currentDeviceId === 'mikrotik_hexs') {
      window._ftcMkChanTooltip = true;
      setTimeout(function () { window._ftcMkChanTooltip = false; }, 200);
    }

    if (_currentLesson && typeof _currentLesson.onSimSave === 'function') {
      try {
        _currentLesson.onSimSave(simWin);
      } catch (e) { }
    }

    // Đánh giá tức thì để mở nút Nộp bài (khi đúng) hoặc nút Xem lỗi sai (khi sai) ngay lập tức
    const device = DEVICES.find(d => d.id === currentDeviceId);
    const lesson = getCurrentLesson();
    if (device && lesson) {
      if (currentDeviceId === 'ax3000gz_v2' || currentDeviceId === 'ONT_ax3000gz_v2' ||
          currentDeviceId === 'ac1000z' || currentDeviceId === 'ONT_ac1000z') {
        window._hasSuccHintStored = false;
      }
      const evalResult = evaluateLesson(device, lesson);
      const btnGuideErrors = document.getElementById('btn-guide-errors');
      const noConfigSaved = isNoConfigDevice();

      const normalizedDeviceId = (currentDeviceId || '').toLowerCase();
      if (normalizedDeviceId === 'ac1000hi' && lesson.id === 'LAB_AC1000HI_06' && evalResult && evalResult.passed) {
        if (btnSubmitLab) {
          btnSubmitLab.disabled = false;
          btnSubmitLab.style.opacity = '1';
        }
        setTimeout(function () { submitLab(); }, 600);
        return;
      }

      if (currentMode === 'practice') {
        // ⚡ Chế độ Thực hành: Nút lỗi sai LUÔN ẨN, Nút Nộp bài LUÔN SÁNG để học viên nộp bài
        if (btnGuideErrors) {
          btnGuideErrors.style.display = 'none';
        }
        if (btnSubmitLab) {
          btnSubmitLab.disabled = false;
          btnSubmitLab.style.opacity = '1';
          btnSubmitLab.style.cursor = 'pointer';
          btnSubmitLab.style.animation = 'submitBtnPulse 2.5s infinite';
        }
      } else {
        // 💡 Chế độ Hướng dẫn:
        const trangDangLamSach = evalResult
          ? ((typeof evalResult.trangHienTaiDat === 'boolean')
            ? evalResult.trangHienTaiDat : evalResult.passed)
          : false;

        const isSaveDone = Boolean((!window._ftcMkApplyOnly && window._hasClickedSaveInGuide) || window._hasSuccHintStored);
        if (noConfigSaved || (isSaveDone && evalResult && evalResult.passed)) {
          // Cấu hình ĐÚNG hoặc thiết bị không cần cấu hình: Nút Nộp bài SÁNG LÊN, Nút Lỗi sai ẨN/TẮT
          if (btnSubmitLab) {
            btnSubmitLab.disabled = false;
            btnSubmitLab.style.opacity = '1';
            btnSubmitLab.style.cursor = 'pointer';
            btnSubmitLab.style.animation = 'submitBtnPulse 2.5s infinite';
          }
          if (btnGuideErrors) {
            btnGuideErrors.style.display = 'none';
          }
        } else if (lesson && lesson.isMeshTopologyLab) {
          if (btnGuideErrors) btnGuideErrors.style.display = 'none';
          if (btnSubmitLab) {
            btnSubmitLab.disabled = false;
            btnSubmitLab.style.opacity = '1';
            btnSubmitLab.style.cursor = 'pointer';
            btnSubmitLab.style.animation = 'submitBtnPulse 2.5s infinite';
          }
        } else if (trangDangLamSach && (evalResult && evalResult.daVaoTrangCuoi === false)) {
          if (btnGuideErrors) btnGuideErrors.style.display = 'none';
          if (btnSubmitLab) {
            btnSubmitLab.disabled = true;
            btnSubmitLab.style.opacity = '0.5';
            btnSubmitLab.style.cursor = 'not-allowed';
            btnSubmitLab.style.animation = 'none';
          }
        } else {
          // Cấu hình SAI ở Hướng dẫn: Nút Lỗi sai SÁNG LÊN, Nút Nộp bài TẮT/XÁM
          if (btnGuideErrors) {
            if (isSaveDone && (!window._ftcMkApplyOnly || !trangDangLamSach)) {
              btnGuideErrors.style.display = 'flex';
              btnGuideErrors.disabled = false;
              btnGuideErrors.style.opacity = '1';
              btnGuideErrors.style.cursor = 'pointer';
              btnGuideErrors.style.background = '#fee2e2';
              btnGuideErrors.style.color = '#ef4444';
              btnGuideErrors.style.borderColor = '#fca5a5';
              btnGuideErrors.style.boxShadow = '0 0 10px rgba(239, 68, 68, 0.4)';
            } else {
              btnGuideErrors.style.display = 'none';
            }
          }
          if (btnSubmitLab) {
            btnSubmitLab.disabled = true;
            btnSubmitLab.style.opacity = '0.5';
            btnSubmitLab.style.cursor = 'not-allowed';
            btnSubmitLab.style.animation = 'none';
          }
        }
      }
    }
  };

  // Lắng nghe sự kiện lưu cấu hình từ simulator (hỗ trợ postMessage từ iframe)
  window.addEventListener('message', function (e) {
    if (e.data && e.data.type === 'FTC_SAVE_SUCCESS') {
      window._hasClickedSaveInGuide = true;
      if (e.data.source === 'ax3000s_wlanBasicSetting2g' || currentLessonId === 'LAB_AX3000S_02' ||
          e.data.source === 'ax3000s_ap_wlanBasicSetting2g' || currentLessonId === 'LAB_AX3000S_AP_02') {
        window._ftc2gSaved = true;
        if (e.data.data) {
          const lessonKey = (e.data.source === 'ax3000s_ap_wlanBasicSetting2g' || currentLessonId === 'LAB_AX3000S_AP_02')
            ? 'ax3000s_ap:LAB_AX3000S_AP_02'
            : 'ax3000s:LAB_AX3000S_02';
          if (!window._sessionRuleCache) window._sessionRuleCache = {};
          window._sessionRuleCacheScope = lessonKey;
          if (e.data.data.ssid) {
            const sVal = String(e.data.data.ssid).trim();
            window._sessionRuleCache['wifi_ssid'] = { actualValue: sVal, isSaved: true, isMatch: (sVal === 'FPT Telecom') };
          }
          if (e.data.data.password) {
            const pVal = String(e.data.data.password).trim();
            window._sessionRuleCache['wifi_key'] = { actualValue: pVal, isSaved: true, isMatch: (pVal === '19006600') };
          }
          if (e.data.data.bandwidth) {
            const bVal = String(e.data.data.bandwidth).trim();
            window._sessionRuleCache['wifi_bw'] = { actualValue: bVal, isSaved: true, isMatch: (bVal === '20Mhz') };
          }
        }
      }
      if (e.data.source === 'ax3000s_lancfgv4' || currentLessonId === 'LAB_AX3000S_05' ||
          e.data.source === 'ax3000s_ap_lancfgv4' || currentLessonId === 'LAB_AX3000S_AP_05') {
        if (e.data.data) {
          const lessonKey = (e.data.source === 'ax3000s_ap_lancfgv4' || currentLessonId === 'LAB_AX3000S_AP_05')
            ? 'ax3000s_ap:LAB_AX3000S_AP_05'
            : 'ax3000s:LAB_AX3000S_05';
          if (!window._sessionRuleCache) window._sessionRuleCache = {};
          window._sessionRuleCacheScope = lessonKey;
          const d = e.data.data;
          if (d.ip) window._sessionRuleCache['lan_ip'] = { actualValue: String(d.ip).trim(), isSaved: true, isMatch: (String(d.ip).trim() === '192.168.2.1') };
          if (d.mask) window._sessionRuleCache['lan_subnet'] = { actualValue: String(d.mask).trim(), isSaved: true, isMatch: (String(d.mask).trim() === '255.255.255.0') };
          if (d.dhcpmode !== undefined) window._sessionRuleCache['lan_dhcp_enable'] = { actualValue: String(d.dhcpmode).trim(), isSaved: true, isMatch: (d.dhcpmode == 1) };
          if (d.start) window._sessionRuleCache['lan_dhcp_start'] = { actualValue: String(d.start).trim(), isSaved: true, isMatch: (String(d.start).trim() === '192.168.2.2') };
          if (d.end) window._sessionRuleCache['lan_dhcp_end'] = { actualValue: String(d.end).trim(), isSaved: true, isMatch: (String(d.end).trim() === '192.168.2.254') };
          if (d.lease !== undefined) window._sessionRuleCache['lan_dhcp_lease'] = { actualValue: String(d.lease).trim(), isSaved: true, isMatch: (String(d.lease).trim() === '120') };
        }
      }
      try {
        const allDocs = getAllAccessibleDocuments(deviceIframe.contentWindow);
        allDocs.forEach(d => {
          if (!getActiveSimValidationWarning(d)) {
            d._ftcSaveRejected = false;
            d._ftcLastValidationError = '';
            d._ftcIsSaved = true;
            if (e.data.source === 'ax3000s_wlanBasicSetting2g' || currentLessonId === 'LAB_AX3000S_02' ||
                e.data.source === 'ax3000s_ap_wlanBasicSetting2g' || currentLessonId === 'LAB_AX3000S_AP_02') {
              d._ftc2gSaved = true;
            }
          }
        });
      } catch (err) { }
      if (typeof window.onSimulatorSave === 'function') {
        try { window.onSimulatorSave(deviceIframe ? deviceIframe.contentWindow : null, e.data.source || 'wlanBasicSetting2g'); } catch (err) { }
      }
    }
  });

  // ── Boot ─────────────────────────────────────────────────────────
  init();
})();
