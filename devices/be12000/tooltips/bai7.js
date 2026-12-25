/**
 * devices/be12000/tooltips/bai7.js — Bộ Tooltip Chuẩn Hóa (Sequential Live Validation Wizard)
 * Bài 7: Cấu hình Mesh ONT BE12000Z với AP BE15000Z (LAN ➔ LAN)
 *
 * Quy trình 29 bước tuần tự liền mạch, không nhảy cóc, không trùng số:
 * - Bước 1 -> 3: Kéo ONT BE12000Z + AP BE15000Z lên Canvas & mở Web GUI ONT BE12000Z
 * - Bước 4 -> 8: Local Network >> WLAN >> Mesh Wi-Fi (Enable = On) >> Apply
 * - Bước 9 -> 14: Internet >> WAN >> Create New Item >> PPPoE (FPT / hnfdl-123456-789 / d123456) >> Apply
 * - Bước 15 -> 22: Local Network >> WLAN >> WLAN Basic >> SSID1 (FPT Telecom / 19006600) >> Apply
 * - Bước 23 -> 26: Quay lại Sơ đồ Canvas & đấu nối cáp LAN 1 (BE12000Z) ➔ LAN (BE15000Z) & mở lại ONT
 * - Bước 27 -> 29: Topology >> Kiểm tra BE15000Z trực tuyến & Nộp bài chấm điểm
 */

if (!window.TOOLTIPS_BE12000) window.TOOLTIPS_BE12000 = {};

(function () {
  window.TOOLTIPS_BE12000['LAB_BE12000_07_STEP1'] = [
    {
      selector: '#localnet:not(.SelectMenuItem)',
      text: 'Bước 4: Chọn menu "Local Network" trên thanh điều hướng',
      position: 'bottom'
    },
    {
      selector: '#wlanConfig:not(.selectClass2Menu)',
      text: 'Bước 5: Chọn mục "WLAN" ở menu bên trái',
      position: 'right'
    },
    {
      selector: '#smNetSphereMAP:not(.selectClass3Menu)',
      text: 'Bước 6: Chọn tab "Mesh Wi-Fi"',
      position: 'bottom'
    },
    {
      selector: '#Enable0',
      text: 'Bước 7: Chọn "Enable: On" để bật Mesh Wi-Fi (Controller)',
      position: 'right'
    },
    {
      selector: '#Btn_apply_Mode_Confirm',
      text: 'Bước 8: Nhấn nút "Apply" để lưu chế độ Mesh Wi-Fi',
      position: 'top'
    }
  ];

  window.TOOLTIPS_BE12000['LAB_BE12000_07_WAN'] = [
    {
      selector: '#internet:not(.SelectMenuItem)',
      text: 'Bước 9: Chọn menu "Internet" trên thanh điều hướng',
      position: 'bottom'
    },
    {
      selector: '#addInstBar_Internet',
      text: 'Bước 10: Nhấn "Create New Item" để tạo kết nối PPPoE mới',
      position: 'bottom'
    },
    {
      selector: '#WANCName, input[id^="WANCName"]',
      text: 'Bước 11: Nhập Connection Name: FPT',
      position: 'right',
      expected: 'FPT'
    },
    {
      selector: '#UserName, input[id^="UserName"]',
      text: 'Bước 12: Nhập Username: hnfdl-123456-789',
      position: 'right',
      expected: 'hnfdl-123456-789'
    },
    {
      selector: '#Password, input[id^="Password"]',
      text: 'Bước 13: Nhập Password: d123456',
      position: 'right',
      expected: 'd123456'
    },
    {
      selector: '#Btn_apply_internet, .Btn_apply',
      text: 'Bước 14: Nhấn nút "Apply" để lưu cấu hình PPPoE',
      position: 'top'
    }
  ];

  window.TOOLTIPS_BE12000['LAB_BE12000_07_WIFI'] = [
    {
      selector: '#localnet:not(.SelectMenuItem)',
      text: 'Bước 15: Chọn menu "Local Network" trên thanh điều hướng',
      position: 'bottom'
    },
    {
      selector: '#wlanConfig:not(.selectClass2Menu)',
      text: 'Bước 16: Chọn mục "WLAN" ở menu bên trái',
      position: 'right'
    },
    {
      selector: '#wlanBasic:not(.selectClass3Menu)',
      text: 'Bước 17: Chọn tab "WLAN Basic"',
      position: 'bottom'
    },
    {
      selector: '#WLANSSIDConfBar',
      text: 'Bước 18: Nhấn mở mục "WLAN SSID Configuration"',
      position: 'top'
    },
    {
      selector: '[id="instName_WLANSSIDConf:0"]',
      text: 'Bước 19: Nhấn mở cấu hình "SSID1"',
      position: 'top'
    },
    {
      selector: '[id="ESSID:0"]',
      text: 'Bước 20: Nhập SSID Name: FPT Telecom',
      position: 'right',
      expected: 'FPT Telecom'
    },
    {
      selector: '[id="KeyPassphrase:0"]',
      text: 'Bước 21: Nhập WPA Passphrase: 19006600',
      position: 'right',
      expected: '19006600'
    },
    {
      selector: '[id="Btn_apply_WLANSSIDConf:0"]',
      text: 'Bước 22: Nhấn nút "Apply" để lưu cấu hình Wi-Fi',
      position: 'top'
    }
  ];

  window.TOOLTIPS_BE12000['LAB_BE12000_07_TOPO'] = [
    {
      selector: '#mmTopology:not(.SelectMenuItem)',
      text: 'Bước 27: Chọn menu "Topology" trên thanh điều hướng để kiểm tra AP BE15000Z',
      position: 'bottom'
    },
    {
      selector: '#slave1-middle, #slave1-left, #slave1-right, #master',
      text: 'Bước 28: Xác nhận thiết bị phụ BE15000Z đã đồng bộ thành công trong Topology Mesh ➔ bấm Nộp bài & Chấm điểm!',
      position: 'top'
    }
  ];

  window.TOOLTIPS_BE12000['LAB_BE12000_07'] = [].concat(
    window.TOOLTIPS_BE12000['LAB_BE12000_07_STEP1'],
    window.TOOLTIPS_BE12000['LAB_BE12000_07_WAN'],
    window.TOOLTIPS_BE12000['LAB_BE12000_07_WIFI'],
    window.TOOLTIPS_BE12000['LAB_BE12000_07_TOPO']
  );

  window.TOOLTIPS_BE12000['LAB_BE12000_07_AP'] = [
    {
      selector: '.btn-back-canvas-embed, #topmenu, #FPT_Logo_Img, body',
      text: 'Thiết bị phụ AP BE15000Z mặc định Mesh Agent (tự đồng bộ khi cắm dây LAN ➔ LAN). Bấm "⬅ Quay lại Sơ đồ Canvas" để tiếp tục cấu hình ONT BE12000Z!',
      position: 'bottom'
    }
  ];

  function isElVisible(el) {
    if (!el) return false;
    try {
      const win = el.ownerDocument && el.ownerDocument.defaultView;
      const st = win && win.getComputedStyle ? win.getComputedStyle(el) : null;
      if (st && (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0')) return false;
      if (el.offsetWidth === 0 && el.offsetHeight === 0 && el.getClientRects().length === 0) return false;
    } catch (_) {}
    return true;
  }

  function triggerGuideRefresh() {
    try {
      if (window.top && typeof window.top.updateGuideTooltip === 'function') {
        setTimeout(window.top.updateGuideTooltip, 25);
        setTimeout(window.top.updateGuideTooltip, 180);
      } else if (typeof window.applyGuidePopups === 'function') {
        setTimeout(window.applyGuidePopups, 25);
        setTimeout(window.applyGuidePopups, 180);
      }
    } catch (_) {}
  }

  function setSharedFlag(name, val) {
    try { window[name] = val; } catch (_) {}
    try { if (window.top && window.top !== window) window.top[name] = val; } catch (_) {}
    try { if (window.parent && window.parent !== window) window.parent[name] = val; } catch (_) {}
  }

  function getSharedFlag(name) {
    try {
      if (window[name]) return true;
      if (window.top && window.top[name]) return true;
      if (window.parent && window.parent[name]) return true;
    } catch (_) {}
    return false;
  }

  function readInputRealValue(el) {
    if (!el) return '';
    try {
      const val = String(el.value || '').trim();
      if (val && !/^\t+$/.test(val)) return val;
      if (typeof el._ftcRealValue === 'string' && el._ftcRealValue.length > 0) {
        return el._ftcRealValue.trim();
      }
      if (el.dataset && typeof el.dataset.ftcRealValue === 'string' && el.dataset.ftcRealValue.length > 0) {
        return el.dataset.ftcRealValue.trim();
      }
    } catch (_) {}
    return '';
  }

  function bindRefreshEvents(el, watchInput) {
    if (!el || el._ftcBe12kBind) return;
    el._ftcBe12kBind = true;
    const handler = function () { triggerGuideRefresh(); };
    if (watchInput) {
      el.addEventListener('input', handler);
    }
    el.addEventListener('change', handler);
    el.addEventListener('click', handler);
  }

  function bindScrollButtonRefresh(btn) {
    if (!btn || btn._ftcBe12kScrollBtnBind) return;
    btn._ftcBe12kScrollBtnBind = true;
    const refresh = function () { triggerGuideRefresh(); };
    btn.addEventListener('click', refresh);
    btn.addEventListener('mouseup', refresh);
    btn.addEventListener('touchend', refresh);
  }

  function resolveMenu3TabTooltip(doc, tabEl, tabSelector, tabTitle, stepNum) {
    if (!tabEl || !isElVisible(tabEl)) return null;
    bindRefreshEvents(tabEl, false);
    const strip = doc.getElementById('class3MenuMainContent');
    if (strip) {
      if (!strip._ftcBe12kScrollBind && typeof strip.addEventListener === 'function') {
        strip._ftcBe12kScrollBind = true;
        strip.addEventListener('scroll', function () { triggerGuideRefresh(); });
      }
      const stripRect = typeof strip.getBoundingClientRect === 'function' ? strip.getBoundingClientRect() : null;
      const tabRect = typeof tabEl.getBoundingClientRect === 'function' ? tabEl.getBoundingClientRect() : null;
      if (stripRect && tabRect && stripRect.width > 0 && tabRect.width > 0) {
        const visibleWidth = Math.min(tabRect.right, stripRect.right) - Math.max(tabRect.left, stripRect.left);
        const fitsInStrip = stripRect.width >= tabRect.width + 8;
        const tabVisibleInStrip = fitsInStrip
          ? (tabRect.left >= stripRect.left - 4 && tabRect.right <= stripRect.right + 4)
          : (visibleWidth >= Math.min(tabRect.width * 0.6, 55));
        if (!tabVisibleInStrip) {
          if (tabRect.right > stripRect.right + 4) {
            const scrollRightBtn = doc.getElementById('scrollRightBtn');
            if (scrollRightBtn && isElVisible(scrollRightBtn)) {
              bindScrollButtonRefresh(scrollRightBtn);
              return [{
                selector: '#scrollRightBtn',
                text: `Bước ${stepNum}: Nhấn nút ► để cuộn thanh tab sang phải tìm mục "${tabTitle}"`,
                position: 'left'
              }];
            }
          } else if (tabRect.left < stripRect.left - 4) {
            const scrollLeftBtn = doc.getElementById('scrollLeftBtn');
            if (scrollLeftBtn && isElVisible(scrollLeftBtn)) {
              bindScrollButtonRefresh(scrollLeftBtn);
              return [{
                selector: '#scrollLeftBtn',
                text: `Bước ${stepNum}: Nhấn nút ◄ để cuộn thanh tab sang trái tìm mục "${tabTitle}"`,
                position: 'right'
              }];
            }
          }
        }
      }
    }
    return [{
      selector: tabSelector,
      text: `Bước ${stepNum}: Chọn tab "${tabTitle}"`,
      position: 'bottom'
    }];
  }

  function isSuccVisible(container) {
    if (!container) return false;
    const sh = container.querySelector('.succHint');
    return Boolean(sh && isElVisible(sh));
  }

  function isHintPopupBlocked(doc) {
    if (!doc) return false;
    const confirmLayer = doc.getElementById('confirmLayer');
    if (confirmLayer && isElVisible(confirmLayer)) {
      const errBtn = doc.getElementById('confirmOK');
      if (errBtn && isElVisible(errBtn)) return false;
    }
    return false;
  }

  function findActiveWanContainer(doc) {
    const candidates = Array.from(doc.querySelectorAll('#template_Internet, [id^="template_Internet_"]'));
    let openFactory = null;
    for (const c of candidates) {
      if (!isElVisible(c)) continue;
      const cnameEl = c.querySelector('input[id^="WANCName"]');
      const area = c.querySelector('.ChangeArea');
      const isAreaOpen = area ? isElVisible(area) : isElVisible(cnameEl);
      if (!isAreaOpen) continue;
      const cnVal = cnameEl ? String(cnameEl.value || '').trim() : '';
      if (cnVal !== 'internet_tr069' || c.id === 'template_Internet') {
        return c;
      }
      openFactory = c;
    }
    return openFactory;
  }

  function findValidSavedWanContainer(doc) {
    const candidates = Array.from(doc.querySelectorAll('[id^="template_Internet_"]'));
    for (const c of candidates) {
      const cnEl = c.querySelector('input[id^="WANCName"]');
      const uEl = c.querySelector('input[id^="UserName"]');
      const pEl = c.querySelector('input[id^="Password"]');
      const nat1 = c.querySelector('input[id^="IsNAT1"]');
      const vlan0 = c.querySelector('input[id^="VlanEnable0"]');
      const cn = cnEl ? String(cnEl.value || '').trim() : '';
      const u = uEl ? String(uEl.value || '').trim() : '';
      const p = readInputRealValue(pEl);
      if (
        cn === 'FPT' &&
        u === 'hnfdl-123456-789' &&
        (p === 'd123456' || (pEl && /^\t+$/.test(String(pEl.value || '')) && getSharedFlag('_be12kWanStep2Saved'))) &&
        (!nat1 || nat1.checked) &&
        (!vlan0 || vlan0.checked)
      ) {
        return c;
      }
    }
    return null;
  }

  window.TOOLTIPS_BE12000.getMeshBai7LiveStep = function (doc, phase) {
    if (!doc) return null;

    // Watch DOM mutations once per document so ZTE async AJAX fills / collapsible panels refresh immediately
    if (!doc._ftcBe12kDomObserver) {
      doc._ftcBe12kDomObserver = true;
      try {
        const win = doc.defaultView;
        if (win && typeof win.MutationObserver === 'function' && doc.body) {
          const mo = new win.MutationObserver(function () {
            triggerGuideRefresh();
          });
          mo.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'aria-expanded'] });
        }
      } catch (_) {}
    }

    // ==========================================
    // PHASE 1: MESH WI-FI CONTROLLER — Bước 4..8
    // ==========================================
    if (phase === 'mesh') {
      const radioOn = doc.getElementById('Enable0');
      const radioOff = doc.getElementById('Enable1');
      const applyBtn = doc.getElementById('Btn_apply_Mode_Confirm');
      const netSphereWrap = doc.getElementById('NetSphereMAPMode');

      if (!radioOn || !applyBtn || !netSphereWrap) {
        const meshTab = doc.getElementById('smNetSphereMAP');
        if (meshTab && isElVisible(meshTab) && !meshTab.classList.contains('selectClass3Menu')) {
          return resolveMenu3TabTooltip(doc, meshTab, '#smNetSphereMAP', 'Mesh Wi-Fi', 6);
        }
        const wlanSide = doc.getElementById('wlanConfig');
        if (wlanSide && isElVisible(wlanSide) && !wlanSide.classList.contains('selectClass2Menu')) {
          bindRefreshEvents(wlanSide, false);
          return [{
            selector: '#wlanConfig',
            text: 'Bước 5: Chọn mục "WLAN" ở menu bên trái',
            position: 'right'
          }];
        }
        const localnetTop = doc.getElementById('localnet');
        if (localnetTop) bindRefreshEvents(localnetTop, false);
        return [{
          selector: '#localnet',
          text: 'Bước 4: Chọn menu "Local Network" trên thanh điều hướng',
          position: 'bottom'
        }];
      }

      const container = doc.getElementById('NetSphereMAPMode_container');
      const mapBar = doc.getElementById('MAPMode');
      if (container && !isElVisible(container) && mapBar && isElVisible(mapBar)) {
        bindRefreshEvents(mapBar, false);
        return [{
          selector: '#MAPMode',
          text: 'Bước 6: Nhấn mở bảng "Mesh Wi-Fi"',
          position: 'top'
        }];
      }

      if (!radioOn._ftcBe12kMeshBind) {
        radioOn._ftcBe12kMeshBind = true;
        const onRadioSelect = function () {
          if (radioOn.checked) setSharedFlag('_be12kMeshOnConfirmed', true);
          triggerGuideRefresh();
        };
        radioOn.addEventListener('change', onRadioSelect);
        radioOn.addEventListener('click', onRadioSelect);
      }
      if (radioOff && !radioOff._ftcBe12kMeshBind) {
        radioOff._ftcBe12kMeshBind = true;
        radioOff.addEventListener('change', function () {
          if (radioOff.checked) {
            setSharedFlag('_be12kMeshOnConfirmed', false);
            setSharedFlag('_be12kMeshStep1Saved', false);
          }
          triggerGuideRefresh();
        });
      }
      if (!applyBtn._ftcBe12kSaveBind) {
        applyBtn._ftcBe12kSaveBind = true;
        applyBtn.addEventListener('click', function () {
          const curOn = doc.getElementById('Enable0');
          if (curOn && curOn.checked) {
            setSharedFlag('_be12kMeshOnConfirmed', true);
            setSharedFlag('_be12kMeshStep1Saved', true);
            triggerGuideRefresh();
          }
        });
      }

      if (isSuccVisible(netSphereWrap) && radioOn.checked) {
        setSharedFlag('_be12kMeshOnConfirmed', true);
        setSharedFlag('_be12kMeshStep1Saved', true);
        // Phase 1 đã lưu -> bước kế tiếp là Internet (Bước 9)
        const internetNav = doc.getElementById('internet');
        if (internetNav) bindRefreshEvents(internetNav, false);
        return [{
          selector: '#internet',
          text: 'Bước 9: Chọn menu "Internet" trên thanh điều hướng để cấu hình PPPoE',
          position: 'bottom'
        }];
      }

      if (!radioOn.checked || (!getSharedFlag('_be12kMeshOnConfirmed') && radioOff && radioOff.checked)) {
        return [{
          selector: '#Enable0',
          text: 'Bước 7: Chọn "Enable: On" để bật Mesh Wi-Fi (Controller)',
          position: 'right'
        }];
      }

      return [{
        selector: '#Btn_apply_Mode_Confirm',
        text: 'Bước 8: Nhấn nút "Apply" để lưu chế độ Mesh Wi-Fi',
        position: 'top'
      }];
    }

    // ==========================================
    // PHASE 2: WAN PPPoE (ONT BE12000Z) — Bước 9..14
    // ==========================================
    if (phase === 'wan') {
      const wanHead = doc.getElementById('Internet');
      const addBar = doc.getElementById('addInstBar_Internet');
      const isWanPage = Boolean(wanHead || addBar);

      if (!isWanPage) {
        const wanSide = doc.getElementById('internetConfig');
        const internetTop = doc.getElementById('internet');
        if (internetTop && internetTop.classList.contains('SelectMenuItem') && wanSide && isElVisible(wanSide)) {
          bindRefreshEvents(wanSide, false);
          return [{
            selector: '#internetConfig',
            text: 'Bước 9: Chọn mục "WAN" ở menu bên trái',
            position: 'right'
          }];
        }
        if (internetTop) bindRefreshEvents(internetTop, false);
        return [{
          selector: '#internet',
          text: 'Bước 9: Chọn menu "Internet" trên thanh điều hướng',
          position: 'bottom'
        }];
      }

      const activeForm = findActiveWanContainer(doc);
      if (isSuccVisible(wanHead) && findValidSavedWanContainer(doc)) {
        setSharedFlag('_be12kWanStep2Saved', true);
        const localnetTop = doc.getElementById('localnet');
        if (localnetTop) bindRefreshEvents(localnetTop, false);
        return [{
          selector: '#localnet',
          text: 'Bước 15: Chọn menu "Local Network" trên thanh điều hướng để cấu hình Wi-Fi',
          position: 'bottom'
        }];
      }

      if (!activeForm) {
        if (addBar && isElVisible(addBar)) {
          bindRefreshEvents(addBar, false);
          return [{
            selector: '#addInstBar_Internet',
            text: 'Bước 10: Nhấn "Create New Item" để tạo kết nối PPPoE mới',
            position: 'bottom'
          }];
        }
        return [{
          selector: '#Internet_container .collapsibleInst, #addInstBar_Internet',
          text: 'Bước 10: Nhấn "Create New Item" để mở form cấu hình PPPoE',
          position: 'bottom'
        }];
      }

      const cnameEl = activeForm.querySelector('input[id^="WANCName"]');
      const userEl = activeForm.querySelector('input[id^="UserName"]');
      const pwdEl = activeForm.querySelector('input[id^="Password"]');
      const nat1 = activeForm.querySelector('input[id^="IsNAT1"]');
      const nat0 = activeForm.querySelector('input[id^="IsNAT0"]');
      const vlan1 = activeForm.querySelector('input[id^="VlanEnable1"]');
      const vlan0 = activeForm.querySelector('input[id^="VlanEnable0"]');
      const applyBtn = activeForm.querySelector('.Btn_apply, [id^="Btn_apply_internet"]');

      [cnameEl, userEl, pwdEl].forEach(el => bindRefreshEvents(el, true));
      [nat1, nat0, vlan1, vlan0].forEach(el => bindRefreshEvents(el, false));

      const cnameSelector = activeForm.id ? (`#${activeForm.id} input[id^="WANCName"]`) : 'input[id^="WANCName"]';
      const userSelector = activeForm.id ? (`#${activeForm.id} input[id^="UserName"]`) : 'input[id^="UserName"]';
      const pwdSelector = activeForm.id ? (`#${activeForm.id} input[id^="Password"]`) : 'input[id^="Password"]';
      const nat1Selector = activeForm.id ? (`#${activeForm.id} input[id^="IsNAT1"]`) : 'input[id^="IsNAT1"]';
      const vlan0Selector = activeForm.id ? (`#${activeForm.id} input[id^="VlanEnable0"]`) : 'input[id^="VlanEnable0"]';
      const applySelector = activeForm.id ? (`#${activeForm.id} .Btn_apply`) : '#Btn_apply_internet, .Btn_apply';

      const cnameVal = cnameEl ? String(cnameEl.value || '').trim() : '';
      const userVal = userEl ? String(userEl.value || '').trim() : '';
      const pwdVal = readInputRealValue(pwdEl);

      if (cnameVal !== 'FPT') {
        return [{
          selector: cnameSelector,
          text: 'Bước 11: Nhập Connection Name: FPT',
          position: 'right',
          expected: 'FPT'
        }];
      }
      if (userVal !== 'hnfdl-123456-789') {
        return [{
          selector: userSelector,
          text: 'Bước 12: Nhập Username: hnfdl-123456-789',
          position: 'right',
          expected: 'hnfdl-123456-789'
        }];
      }
      if (pwdVal !== 'd123456') {
        return [{
          selector: pwdSelector,
          text: 'Bước 13: Nhập Password: d123456',
          position: 'right',
          expected: 'd123456'
        }];
      }
      if (nat1 && !nat1.checked) {
        return [{
          selector: nat1Selector,
          text: 'Chọn NAT: On (giữ mặc định bật NAT)',
          position: 'right'
        }];
      }
      if (vlan0 && !vlan0.checked) {
        return [{
          selector: vlan0Selector,
          text: 'Chọn VLAN: Off (không bật VLAN)',
          position: 'right'
        }];
      }

      if (applyBtn && !applyBtn._ftcBe12kWanSaveBind) {
        applyBtn._ftcBe12kWanSaveBind = true;
        applyBtn.addEventListener('click', function () {
          const curC = cnameEl ? String(cnameEl.value || '').trim() : '';
          const curU = userEl ? String(userEl.value || '').trim() : '';
          const curP = readInputRealValue(pwdEl);
          if (curC === 'FPT' && curU === 'hnfdl-123456-789' && curP === 'd123456' && (!nat1 || nat1.checked) && (!vlan0 || vlan0.checked)) {
            setSharedFlag('_be12kWanStep2Saved', true);
            triggerGuideRefresh();
          }
        });
      }

      return [{
        selector: applySelector,
        text: 'Bước 14: Nhấn nút "Apply" để lưu cấu hình PPPoE',
        position: 'top'
      }];
    }

    // ==========================================
    // PHASE 3: WI-FI SSID1 (WLAN BASIC) — Bước 15..22
    // ==========================================
    if (phase === 'wifi') {
      const ssidHead = doc.getElementById('WLANSSIDConf');
      const ssidBar = doc.getElementById('WLANSSIDConfBar');
      const essid0 = doc.getElementById('ESSID:0');
      const isWifiPage = Boolean(ssidHead || ssidBar || essid0);

      if (!isWifiPage) {
        const wlanTab = doc.getElementById('wlanBasic');
        if (wlanTab && isElVisible(wlanTab) && !wlanTab.classList.contains('selectClass3Menu')) {
          return resolveMenu3TabTooltip(doc, wlanTab, '#wlanBasic', 'WLAN Basic', 17);
        }
        const wlanSide = doc.getElementById('wlanConfig');
        if (wlanSide && isElVisible(wlanSide) && !wlanSide.classList.contains('selectClass2Menu')) {
          bindRefreshEvents(wlanSide, false);
          return [{
            selector: '#wlanConfig',
            text: 'Bước 16: Chọn mục "WLAN" ở menu bên trái',
            position: 'right'
          }];
        }
        const localnetTop = doc.getElementById('localnet');
        if (localnetTop) bindRefreshEvents(localnetTop, false);
        return [{
          selector: '#localnet',
          text: 'Bước 15: Chọn menu "Local Network" trên thanh điều hướng',
          position: 'bottom'
        }];
      }

      const ssidCont = doc.getElementById('WLANSSIDConf_container');
      if (ssidCont && !isElVisible(ssidCont) && ssidBar) {
        bindRefreshEvents(ssidBar, false);
        return [{
          selector: '#WLANSSIDConfBar',
          text: 'Bước 18: Nhấn mở mục "WLAN SSID Configuration"',
          position: 'top'
        }];
      }

      const ssid1Tmpl = doc.getElementById('template_WLANSSIDConf_0');
      const ssid1Area = ssid1Tmpl ? ssid1Tmpl.querySelector('.ChangeArea') : null;
      if (ssid1Area && !isElVisible(ssid1Area)) {
        const ssid1Header = doc.getElementById('instName_WLANSSIDConf:0') || (ssid1Tmpl && ssid1Tmpl.querySelector('.collapsibleInst'));
        if (ssid1Header) bindRefreshEvents(ssid1Header, false);
        return [{
          selector: '[id="instName_WLANSSIDConf:0"], #template_WLANSSIDConf_0 .collapsibleInst',
          text: 'Bước 19: Nhấn mở cấu hình "SSID1"',
          position: 'top'
        }];
      }

      const encEl = doc.getElementById('EncryptionType:0');
      const passEl = doc.getElementById('KeyPassphrase:0');
      const applyBtn = doc.getElementById('Btn_apply_WLANSSIDConf:0');

      [essid0, passEl].forEach(el => bindRefreshEvents(el, true));
      if (encEl) bindRefreshEvents(encEl, false);

      const essidVal = essid0 ? String(essid0.value || '').trim() : '';
      const encVal = encEl ? String(encEl.value || '').trim() : 'WPA2-PSK-AES';
      const passVal = readInputRealValue(passEl);
      const validEncs = ['WPA2-PSK-AES', 'WPA/WPA2-PSK-TKIP/AES', 'WPA3-SAE', 'WPA2/WPA3-SAE'];

      if (essidVal !== 'FPT Telecom') {
        return [{
          selector: '[id="ESSID:0"]',
          text: 'Bước 20: Nhập SSID Name: FPT Telecom',
          position: 'right',
          expected: 'FPT Telecom'
        }];
      }
      if (encEl && !validEncs.includes(encVal)) {
        return [{
          selector: '[id="EncryptionType:0"]',
          text: 'Chọn Encryption Type: WPA2-PSK-AES (hoặc WPA3)',
          position: 'right'
        }];
      }
      if (passVal !== '19006600') {
        return [{
          selector: '[id="KeyPassphrase:0"]',
          text: 'Bước 21: Nhập WPA Passphrase: 19006600',
          position: 'right',
          expected: '19006600'
        }];
      }

      if (applyBtn && !applyBtn._ftcBe12kWifiSaveBind) {
        applyBtn._ftcBe12kWifiSaveBind = true;
        applyBtn.addEventListener('click', function () {
          const curE = essid0 ? String(essid0.value || '').trim() : '';
          const curP = readInputRealValue(passEl);
          const curEnc = encEl ? String(encEl.value || '').trim() : 'WPA2-PSK-AES';
          if (curE === 'FPT Telecom' && curP === '19006600' && validEncs.includes(curEnc)) {
            doc._ftcWifiSaved = true;
            setSharedFlag('_ftcWifiStep2Saved', true);
            setSharedFlag('_be12kWifiStep2Saved', true);
            triggerGuideRefresh();
          }
        });
      }

      if (isSuccVisible(ssidHead) && (doc._ftcWifiSaved || getSharedFlag('_be12kWifiStep2Saved'))) {
        setSharedFlag('_ftcWifiStep2Saved', true);
        setSharedFlag('_be12kWifiStep2Saved', true);
        return [{
          selector: '.btn-back-canvas-embed',
          text: 'Bước 23: Bấm "⬅ Quay lại Sơ đồ Canvas" để đấu nối cáp LAN ➔ LAN',
          position: 'left'
        }];
      }

      return [{
        selector: '[id="Btn_apply_WLANSSIDConf:0"]',
        text: 'Bước 22: Nhấn nút "Apply" để lưu cấu hình Wi-Fi (SSID1)',
        position: 'top'
      }];
    }

    // ==========================================
    // PHASE 4: KIỂM TRA TOPOLOGY MESH — Bước 27..29
    // ==========================================
    if (phase === 'topo') {
      const masterEl = doc.getElementById('master');
      const topoTab = doc.getElementById('mmTopology');
      const isTopoPage = Boolean(masterEl || (topoTab && topoTab.classList.contains('SelectMenuItem')));

      if (!isTopoPage) {
        if (topoTab) bindRefreshEvents(topoTab, false);
        return [{
          selector: '#mmTopology',
          text: 'Bước 27: Chọn menu "Topology" trên thanh điều hướng để kiểm tra AP BE15000Z',
          position: 'bottom'
        }];
      }

      const slaveEls = [
        doc.getElementById('slave1-middle'),
        doc.getElementById('slave1-left'),
        doc.getElementById('slave1-right')
      ].filter(el => el && isElVisible(el));

      const hasOnlineAgent = slaveEls.length > 0 && slaveEls.some(el => {
        const txt = String(el.textContent || '');
        const titled = typeof el.querySelector === 'function' ? el.querySelector('[title]') : null;
        const titleTxt = titled && typeof titled.getAttribute === 'function' ? String(titled.getAttribute('title') || '') : '';
        return /BE15000|AGENT|MESH/i.test(`${txt} ${titleTxt}`) || el.offsetHeight > 0;
      });

      if (!hasOnlineAgent) {
        const wasChecked = getSharedFlag('_ftcTopoChecked');
        setSharedFlag('_ftcTopoChecked', false);
        if (wasChecked) triggerGuideRefresh();
        return [{
          selector: '#master',
          text: 'Chưa thấy AP BE15000Z đồng bộ trên Topology: hãy kiểm tra lại Mesh Wi-Fi (Enable: On), dây LAN 1 ➔ LAN (1GE) trên Canvas, rồi bấm lại tab "Topology" để làm mới.',
          position: 'top'
        }];
      }

      setSharedFlag('_ftcTopoChecked', true);

      let hasOuterSubmit = false;
      try {
        hasOuterSubmit = Boolean(window.top && window.top.document && window.top.document.getElementById('btn-submit-lab'));
      } catch (_) {}

      const activeSlaveSel = doc.getElementById('slave1-middle') && isElVisible(doc.getElementById('slave1-middle'))
        ? '#slave1-middle'
        : (doc.getElementById('slave1-left') && isElVisible(doc.getElementById('slave1-left'))
          ? '#slave1-left'
          : (doc.getElementById('slave1-right') && isElVisible(doc.getElementById('slave1-right')) ? '#slave1-right' : '#master'));

      return [{
        selector: hasOuterSubmit ? activeSlaveSel : '.btn-back-canvas-embed',
        text: hasOuterSubmit
          ? 'Bước 28: Xác nhận BE15000Z đã đồng bộ trên Sơ đồ Topology ➔ Bấm nút "Nộp bài & Chấm điểm" (Bước 29) để hoàn thành!'
          : 'Bước 28: Xác nhận BE15000Z trực tuyến ➔ Bấm "⬅ Quay lại Sơ đồ Canvas" để Nộp bài!',
        position: hasOuterSubmit ? 'top' : 'left'
      }];
    }

    return null;
  };
})();
