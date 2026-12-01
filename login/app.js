(function () {
  'use strict';

  const loginButton = document.getElementById('iam-login');
  const label = loginButton.querySelector('.button-label');
  const isLocalHost = ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname);

  function enterGuestGuideModeWhenDatabaseIsUnavailable() {
    return fetch('/api/index.php/health', {
      credentials: 'omit',
      cache: 'no-store'
    })
      .then(function (response) {
        return response.json().catch(function () { return {}; });
      })
      .then(function (payload) {
        const errorCode = payload && payload.error ? payload.error.code : '';
        if (errorCode !== 'db-connect-error') return;
        loginButton.classList.add('is-loading');
        loginButton.setAttribute('aria-busy', 'true');
        label.textContent = 'Đang mở chế độ hướng dẫn cho khách…';
        window.location.replace('/portal.html?guest=database-unavailable');
      })
      .catch(function () {
        // IAM remains the only entry path for generic API/network failures.
      });
  }

  if (isLocalHost) {
    const apiBase = (window.API_BASE_URL || '').replace(/\/+$/, '');
    const portalOrigin = window.location.origin;
    loginButton.href = apiBase + '/api/index.php/dev/bypass?next=' + encodeURIComponent(portalOrigin + '/portal.html');
    label.textContent = 'Vào local (bypass IAM)';
  }

  const defaultLabel = label.textContent;

  const LOGIN_ERROR_MESSAGES = {
    'iam/login-failed': 'Không hoàn tất được đăng nhập IAM. Vui lòng thử lại; nếu vẫn lỗi, hãy liên hệ quản trị viên.',
    'iam/invalid-state': 'Phiên đăng nhập đã hết hạn hoặc bị gián đoạn. Vui lòng đăng nhập lại từ đầu, tránh mở nhiều tab cùng lúc.',
    'iam/missing-code': 'IAM không trả về mã xác thực. Vui lòng đăng nhập lại.',
    'iam/invalid-profile': 'Tài khoản IAM thiếu thông tin bắt buộc (email hoặc mã nhân viên). Vui lòng liên hệ quản trị viên.',
    'iam/identity-conflict': 'Email và mã nhân viên của bạn đang bị trùng/không khớp với dữ liệu trong hệ thống. Vui lòng liên hệ quản trị viên.',
    'iam/upsert-failed': 'Không thể khởi tạo tài khoản từ IAM. Vui lòng thử lại hoặc liên hệ quản trị viên.',
    'auth/account-inactive': 'Tài khoản này đã bị quản trị viên khóa quyền truy cập. Vui lòng liên hệ quản trị viên.',
    'session-expired': 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
  };

  function showLoginError(code) {
    if (!code) return;
    const message = LOGIN_ERROR_MESSAGES[code]
      || 'Không thể đăng nhập. Vui lòng thử lại hoặc liên hệ quản trị viên.';
    const box = document.createElement('div');
    box.className = 'login-error';
    box.setAttribute('role', 'alert');
    box.textContent = message;
    // Show the code so support can diagnose it; it is a fixed enum, not user data.
    const small = document.createElement('small');
    small.textContent = 'Mã lỗi: ' + String(code).replace(/[^a-z0-9/_-]/gi, '').slice(0, 40);
    box.appendChild(small);
    loginButton.parentNode.insertBefore(box, loginButton);
  }

  function clearChallengeGuideSeen() {
    try {
      if (typeof sessionStorage !== 'undefined' && sessionStorage) {
        sessionStorage.removeItem('ftc_challenge_guide_seen');
      }
    } catch (_) {}
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.removeItem('ftc_challenge_guide_seen');
      }
    } catch (_) {}
    try {
      document.cookie = 'ftc_challenge_guide_seen=; path=/; Max-Age=0; SameSite=Lax';
    } catch (_) {}
  }

  try {
    const loginErr = new URLSearchParams(window.location.search).get('error');
    if (loginErr === 'session-expired') clearChallengeGuideSeen();
    showLoginError(loginErr);
  } catch (_) {}

  try {
    if (typeof sessionStorage !== 'undefined' && sessionStorage) {
      sessionStorage.removeItem('ftc_consumed_iam_state');
    }
    if (window.history && typeof window.history.replaceState === 'function' && window.location.search) {
      const loginParams = new URLSearchParams(window.location.search);
      if (loginParams.has('error') || loginParams.has('error_description') || loginParams.has('code') || loginParams.has('state')) {
        loginParams.delete('error');
        loginParams.delete('error_description');
        loginParams.delete('code');
        loginParams.delete('state');
        const cleanQuery = loginParams.toString();
        const cleanUrl = (window.location.pathname || '/login/index.html') + (cleanQuery ? '?' + cleanQuery : '');
        window.history.replaceState({}, document.title || '', cleanUrl);
      }
    }
  } catch (_) {}

  enterGuestGuideModeWhenDatabaseIsUnavailable();

  loginButton.addEventListener('click', function () {
    try {
      if (typeof sessionStorage !== 'undefined' && sessionStorage) {
        sessionStorage.removeItem('ftc_consumed_iam_state');
      }
    } catch (_) {}
    clearChallengeGuideSeen();
    loginButton.classList.add('is-loading');
    loginButton.setAttribute('aria-busy', 'true');
    label.textContent = isLocalHost ? 'Đang vào local…' : 'Đang chuyển đến IAM…';
  });

  window.addEventListener('pageshow', function () {
    loginButton.classList.remove('is-loading');
    loginButton.removeAttribute('aria-busy');
    label.textContent = defaultLabel;
  });
})();
