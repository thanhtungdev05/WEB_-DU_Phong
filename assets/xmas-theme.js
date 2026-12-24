/* Shared seasonal Christmas theme helper (active automatically Dec 24-26, or via ?xmas=1 / ?xmas=0). */
(function () {
  'use strict';

  const STORAGE_KEY = 'ftc_xmas_theme_override';
  const XMAS_ASSET_TAG = '20261224v2';

  const GARLAND_SVG = `
    <svg viewBox="0 0 180 76" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path d="M4 10 Q48 26 92 14 Q134 2 174 18" fill="none" stroke="#15803d" stroke-width="7" stroke-linecap="round"/>
      <path d="M8 14 Q50 30 96 18 Q136 8 170 22" fill="none" stroke="#22c55e" stroke-width="3" stroke-linecap="round" opacity="0.8"/>
      <circle cx="28" cy="18" r="4" fill="#ef4444"/><circle cx="34" cy="21" r="3" fill="#dc2626"/>
      <circle cx="76" cy="20" r="5" fill="#facc15" stroke="#b45309" stroke-width="1"/>
      <circle cx="122" cy="12" r="4.5" fill="#ef4444"/>
      <circle cx="152" cy="19" r="4.5" fill="#38bdf8"/>
      <g transform="translate(46, 22) rotate(-6)">
        <path d="M4 4 H16 V22 C16 26 22 27 24 31 C25 35 21 39 15 39 C9 39 4 35 4 29 Z" fill="#dc2626" stroke="#7f1d1d" stroke-width="1.5"/>
        <rect x="2" y="1" width="16" height="6" rx="2.5" fill="#ffffff" stroke="#e2e8f0" stroke-width="1.2"/>
        <line x1="6" y1="15" x2="14" y2="15" stroke="#facc15" stroke-width="1.8" stroke-dasharray="2 2"/>
      </g>
      <g transform="translate(128, 17) rotate(8)">
        <path d="M4 4 H15 V20 C15 24 21 25 22 29 C23 33 19 36 14 36 C8 36 4 32 4 27 Z" fill="#16a34a" stroke="#14532d" stroke-width="1.5"/>
        <rect x="2" y="1" width="15" height="6" rx="2.5" fill="#ffffff" stroke="#e2e8f0" stroke-width="1.2"/>
      </g>
      <g transform="translate(88, 18)">
        <path d="M9 3 C14 3 16 12 18 16 H0 C2 12 4 3 9 3 Z" fill="#fbbf24" stroke="#92400e" stroke-width="1.3"/>
        <circle cx="9" cy="18" r="2.2" fill="#b45309"/>
      </g>
    </svg>`;

  const WREATH_SVG = `
    <svg viewBox="0 0 68 68" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <circle cx="34" cy="34" r="22" fill="none" stroke="#15803d" stroke-width="10"/>
      <circle cx="34" cy="34" r="22" fill="none" stroke="#22c55e" stroke-width="5" stroke-dasharray="8 6"/>
      <circle cx="19" cy="21" r="3" fill="#ef4444"/><circle cx="49" cy="22" r="3" fill="#facc15"/>
      <circle cx="16" cy="41" r="3" fill="#38bdf8"/><circle cx="51" cy="42" r="3" fill="#ef4444"/>
      <path d="M26 14 L34 20 L42 14 L39 24 L34 21 L29 24 Z" fill="#dc2626"/>
    </svg>`;

  const FOX_XMAS_MAP = [
    ['fox-mesh-hero.jpg', `/assets/fox-mesh-hero-xmas.jpg?v=${XMAS_ASSET_TAG}`],
    ['fox-runner-sprite.png', `/assets/fox-runner-sprite-xmas.png?v=${XMAS_ASSET_TAG}`],
    ['fox-assistant-badge.png', `/assets/fox-assistant-badge-xmas.png?v=${XMAS_ASSET_TAG}`],
    ['fox-grading-sprite.png', `/assets/fox-grading-sprite-xmas.png?v=${XMAS_ASSET_TAG}`],
    ['fox-dashboard-cheer.png', `/assets/fox-dashboard-cheer-xmas.png?v=${XMAS_ASSET_TAG}`],
  ];

  function resolveXmasActive() {
    try {
      const qs = new URLSearchParams(window.location.search);
      const q = qs.get('xmas');
      if (q === '1' || q === 'true') {
        try { sessionStorage.setItem(STORAGE_KEY, '1'); } catch (_) { }
        return true;
      }
      if (q === '0' || q === 'false') {
        try { sessionStorage.setItem(STORAGE_KEY, '0'); } catch (_) { }
        return false;
      }
      const saved = (() => { try { return sessionStorage.getItem(STORAGE_KEY); } catch (_) { return null; } })();
      if (saved === '1') return true;
      if (saved === '0') return false;
    } catch (_) { }

    const now = new Date();
    return now.getMonth() === 11 && now.getDate() >= 24 && now.getDate() <= 26;
  }

  function swapFoxImages() {
    if (typeof document.querySelectorAll !== 'function') return;
    document.querySelectorAll('img').forEach(img => {
      const raw = img.getAttribute('src') || '';
      if (!raw || raw.includes('-xmas.')) return;
      for (const [needle, xmasSrc] of FOX_XMAS_MAP) {
        if (raw.includes(needle)) {
          img.dataset.defaultSrc = raw;
          img.setAttribute('src', xmasSrc);
          break;
        }
      }
    });
  }

  function makeGarlandBar(extraClass, count) {
    const bar = document.createElement('div');
    bar.className = `xmas-garland-bar ${extraClass}`.trim();
    bar.setAttribute('aria-hidden', 'true');
    const cols = ['#ef4444', '#facc15', '#22c55e', '#38bdf8', '#f97316'];
    for (let i = 0; i < count; i += 1) {
      const bulb = document.createElement('span');
      bulb.className = 'xmas-bulb';
      bulb.style.color = cols[i % cols.length];
      bulb.style.background = cols[i % cols.length];
      bar.appendChild(bulb);
    }
    return bar;
  }

  function createDecor(className, html) {
    const div = document.createElement('div');
    div.className = className;
    div.setAttribute('aria-hidden', 'true');
    div.innerHTML = html;
    return div;
  }

  function decoratePortal() {
    const sbHead = document.querySelector('.sidebar-header');
    if (sbHead && !sbHead.querySelector('.xmas-wreath-sidebar')) {
      sbHead.appendChild(createDecor('xmas-wreath-sidebar', WREATH_SVG));
    }

    const tbRight = document.querySelector('.topbar-right');
    if (tbRight && !tbRight.querySelector('.xmas-topbar-pill')) {
      const pill = document.createElement('span');
      pill.className = 'xmas-topbar-pill';
      pill.textContent = '🎄 Giáng Sinh An Lành';
      tbRight.insertBefore(pill, tbRight.firstChild);
    }

    const topbar = document.getElementById('topbar');
    if (topbar && !document.querySelector('.xmas-portal-garland')) {
      topbar.insertAdjacentElement('afterend', makeGarlandBar('xmas-portal-garland', 24));
    }

    const heroLanding = document.querySelector('.hero-landing-wrap');
    if (heroLanding && !heroLanding.querySelector('.xmas-hero-badge')) {
      const badge = document.createElement('div');
      badge.className = 'xmas-hero-badge';
      badge.textContent = '🎅 Chúc Mừng Giáng Sinh • FPT Network Simulator';
      heroLanding.insertBefore(badge, heroLanding.firstChild);
    }

    const heroWrap = document.querySelector('.hero-image-wrap');
    if (heroWrap && !heroWrap.querySelector('.xmas-corner-garland-l')) {
      heroWrap.appendChild(createDecor('xmas-corner-garland-l', GARLAND_SVG));
      heroWrap.appendChild(createDecor('xmas-corner-garland-r', GARLAND_SVG));
    }

    const loaderCard = document.getElementById('iframe-loader-card');
    if (loaderCard && !loaderCard.querySelector('.xmas-loader-corner-l')) {
      loaderCard.appendChild(createDecor('xmas-loader-corner-l', GARLAND_SVG));
    }

    const gmHead = document.getElementById('gm-header');
    if (gmHead && !gmHead.querySelector('.gm-xmas-garland')) {
      gmHead.appendChild(createDecor('gm-xmas-garland', GARLAND_SVG));
    }

    const tbLeft = document.querySelector('.practice-toolbar-left');
    if (tbLeft && !tbLeft.querySelector('.practice-xmas-pill')) {
      const pill = document.createElement('span');
      pill.className = 'practice-xmas-pill';
      pill.textContent = '🎄 Noel An Lành';
      tbLeft.appendChild(pill);
    }
  }

  function decoratePersonalDashboard() {
    const nav = document.querySelector('.dash-navbar');
    if (nav && !document.querySelector('.xmas-pd-garland')) {
      nav.insertAdjacentElement('afterend', makeGarlandBar('xmas-pd-garland', 28));
    }
    const hero = document.querySelector('.hero-banner');
    if (hero && !hero.querySelector('.xmas-dash-corner')) {
      hero.appendChild(createDecor('xmas-dash-corner', GARLAND_SVG));
      hero.appendChild(createDecor('xmas-dash-corner-r', GARLAND_SVG));
      [[24, 18], [46, 16], [70, 80], [34, 84]].forEach(([x, y], idx) => {
        const sf = document.createElement('div');
        sf.className = 'xmas-dash-snow';
        sf.setAttribute('aria-hidden', 'true');
        sf.style.left = `${x}%`;
        sf.style.top = `${y}%`;
        sf.style.fontSize = '16px';
        sf.textContent = idx % 2 === 0 ? '❄️' : '✨';
        hero.appendChild(sf);
      });
    }
  }

  function decorateDashboardAuthen() {
    const sLogo = document.querySelector('.sidebar-logo');
    if (sLogo && !sLogo.querySelector('.xmas-da-wreath')) {
      sLogo.appendChild(createDecor('xmas-da-wreath', WREATH_SVG));
    }

    const topActions = document.querySelector('.top-actions');
    if (topActions && !topActions.querySelector('.xmas-topbar-pill')) {
      const pill = document.createElement('span');
      pill.className = 'xmas-topbar-pill';
      pill.textContent = '🎄 Giáng Sinh An Lành';
      topActions.insertBefore(pill, topActions.firstChild);
    }

    const topbar = document.querySelector('.topbar');
    if (topbar && !document.querySelector('.xmas-da-garland-bar')) {
      topbar.insertAdjacentElement('afterend', makeGarlandBar('xmas-da-garland-bar', 30));
    }

    const secTitle = document.querySelector('#overview .section-title');
    if (secTitle && !secTitle.querySelector('.xmas-da-corner-l')) {
      secTitle.appendChild(createDecor('xmas-da-corner-l', GARLAND_SVG));
      secTitle.appendChild(createDecor('xmas-da-corner-r', GARLAND_SVG));

      const copyWrap = secTitle.querySelector('div:first-child');
      if (copyWrap && !copyWrap.querySelector('.xmas-da-hero-tag')) {
        const tag = document.createElement('div');
        tag.className = 'xmas-da-hero-tag';
        tag.textContent = '🎅 Chúc Mừng Giáng Sinh • Chúc đội ngũ FTC vận hành bứt phá';
        copyWrap.insertBefore(tag, copyWrap.firstChild);
      }

      [[57, 22], [63, 74]].forEach(([x, y], idx) => {
        const sf = document.createElement('div');
        sf.className = 'xmas-da-hero-snow';
        sf.setAttribute('aria-hidden', 'true');
        sf.style.left = `${x}%`;
        sf.style.top = `${y}%`;
        sf.style.fontSize = '15px';
        sf.textContent = idx % 2 === 0 ? '❄️' : '✨';
        secTitle.appendChild(sf);
      });

      const picker = document.getElementById('dateRangePicker');
      const foxBox = document.createElement('div');
      foxBox.className = 'xmas-da-title-fox';
      const foxImg = document.createElement('img');
      foxImg.src = `/assets/fox-dashboard-cheer-xmas.png?v=${XMAS_ASSET_TAG}`;
      foxImg.alt = 'Fox FTC Giáng Sinh';
      foxImg.decoding = 'async';
      foxBox.appendChild(foxImg);
      if (picker && picker.parentNode === secTitle) {
        secTitle.insertBefore(foxBox, picker);
      } else {
        secTitle.appendChild(foxBox);
      }
    }

    const raceCard = document.querySelector('.region-race-card');
    if (raceCard && !raceCard.querySelector('.xmas-da-card-holly')) {
      raceCard.appendChild(createDecor('xmas-da-card-holly', GARLAND_SVG));
    }
  }

  function decorateLogin() {
    const card = document.querySelector('.login-card');
    if (!card) return;
    if (document.body) document.body.classList.add('xmas-login-page');
    if (!card.querySelector('.xmas-login-corner-l')) {
      card.appendChild(createDecor('xmas-login-corner-l', GARLAND_SVG));
      card.appendChild(createDecor('xmas-login-corner-r', GARLAND_SVG));
    }
    const title = document.getElementById('login-title');
    if (title && !card.querySelector('.xmas-login-pill')) {
      const pill = document.createElement('div');
      pill.className = 'xmas-login-pill';
      pill.textContent = '🎄 Giáng Sinh An Lành • FPT Network Simulator';
      title.parentNode.insertBefore(pill, title);
    }
  }

  function mountFallingSnowLayer() {
    // Keep Mesh Lab topology canvas uncluttered so dragging devices & wires stays crisp.
    if (!document.body || document.getElementById('net-canvas') || document.querySelector('.xmas-snow-overlay')) {
      return;
    }
    const overlay = document.createElement('div');
    overlay.className = 'xmas-snow-overlay';
    overlay.setAttribute('aria-hidden', 'true');
    const glyphPool = ['❄', '❅', '❆', '✦'];
    const totalFlakes = 24;
    for (let i = 0; i < totalFlakes; i += 1) {
      const flake = document.createElement('span');
      flake.className = 'xmas-snow-flake';
      flake.textContent = glyphPool[i % glyphPool.length];
      const leftPct = ((i * 4.2 + (i % 3) * 1.3) % 96) + 1.5;
      const sizePx = i % 4 === 3 ? (11 + (i % 3) * 2) : (13 + (i % 4) * 3);
      const durSec = (7.2 + (i % 5) * 1.5).toFixed(1);
      const delaySec = (-((i * 1.25) % 12)).toFixed(2);
      const driftPx = ((i % 2 === 0 ? 1 : -1) * (14 + (i % 4) * 6));
      const opacity = (0.58 + (i % 4) * 0.1).toFixed(2);
      flake.style.left = `${leftPct.toFixed(1)}%`;
      flake.style.fontSize = `${sizePx}px`;
      flake.style.setProperty('--flake-dur', `${durSec}s`);
      flake.style.setProperty('--flake-delay', `${delaySec}s`);
      flake.style.setProperty('--flake-drift', `${driftPx}px`);
      flake.style.setProperty('--flake-opacity', opacity);
      overlay.appendChild(flake);
    }
    document.body.appendChild(overlay);
    if (!window._ftcXmasVisibilityBound && typeof document.addEventListener === 'function') {
      window._ftcXmasVisibilityBound = true;
      document.addEventListener('visibilitychange', () => {
        if (document.documentElement && document.documentElement.classList) {
          document.documentElement.classList.toggle('xmas-paused', Boolean(document.hidden));
        }
      });
    }
  }

  function applyXmasTheme() {
    if (!resolveXmasActive()) return;
    if (document.documentElement) {
      document.documentElement.classList.add('xmas-theme');
    }
    swapFoxImages();
    if (document.getElementById('hero-screen')) decoratePortal();
    if (document.querySelector('.dash-navbar')) decoratePersonalDashboard();
    if (document.getElementById('appPage') && document.getElementById('overview')) decorateDashboardAuthen();
    if (document.querySelector('.login-card')) decorateLogin();
    mountFallingSnowLayer();
  }

  if (typeof document !== 'undefined') {
    if (document.body) applyXmasTheme();
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', applyXmasTheme);
    }
  }

  window.ftcXmasTheme = {
    isActive: resolveXmasActive,
    swapFoxImages,
  };
})();
