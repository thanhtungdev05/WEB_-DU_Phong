/**
 * devices/ONT_be6500c/tooltips/bai7.js — Bộ Tooltip Chuẩn Hóa (Sequential Live Validation Wizard)
 * Bài 7: Cấu hình Mesh ONT BE6500C với AP BE6500C (LAN ➔ LAN)
 *
 * Quy trình 23 bước tuần tự liền mạch, không nhảy cóc, không trùng số:
 * - Bước 1 -> 3: Kéo ONT BE6500C (Controller mặc định) + AP BE6500C (Agent mặc định) lên Canvas & mở Web GUI ONT BE6500C
 * - Bước 4 -> 9: Advanced >> WAN >> IPv4 & IPv6 + PPPoE (hnfdl-123456-789 / d123456) >> Save
 * - Bước 10 -> 14: Wi-Fi >> General >> Tắt Use separate network + SSID (FPT Telecom) + WPA Key (fpt12345) >> Save
 * - Bước 15 -> 19: Quay lại Sơ đồ Canvas & đấu nối cáp LAN (ONT BE6500C) ➔ LAN 1 (AP BE6500C) & mở lại ONT
 * - Bước 20 -> 23: Home >> Topology >> Xác nhận AP BE6500C (Extender) trực tuyến & Nộp bài chấm điểm
 */

if (!window.TOOLTIPS_ONT_BE6500C) window.TOOLTIPS_ONT_BE6500C = {};

(function () {
  window.TOOLTIPS_ONT_BE6500C['LAB_ONT_BE6500C_07_WAN'] = [
    {
      selector: '.MuiTypography-subtitle2:contains("Advanced"), svg[data-testid="TuneTwoToneIcon"], svg[data-testid="TuneOutlinedIcon"]',
      text: 'Bước 4: Rê chuột hoặc chọn menu "Advanced" ở thanh bên trái',
      position: 'right'
    },
    {
      selector: 'li.MuiMenuItem-root:contains("WAN"), .MuiTypography-root:contains("WAN")',
      text: 'Bước 5: Chọn mục "WAN"',
      position: 'right'
    },
    {
      selector: 'div[id*="ipv4Settings.protocol"]',
      text: 'Bước 6: Ở mục Connection Type, chọn "PPPoE" (Basics IP Mode: IPv4 & IPv6)',
      position: 'right'
    },
    {
      selector: 'input[name="ipv4Settings.pppoe.username"]',
      text: 'Bước 7: Nhập Username: hnfdl-123456-789',
      position: 'right',
      expected: 'hnfdl-123456-789'
    },
    {
      selector: 'input[name="ipv4Settings.pppoe.password"]',
      text: 'Bước 8: Nhập Password: d123456',
      position: 'right',
      expected: 'd123456'
    },
    {
      selector: 'button.alternative-layout--submit, .formActionButton.submit',
      text: 'Bước 9: Nhấn nút "Save" để lưu cấu hình PPPoE',
      position: 'top'
    }
  ];

  window.TOOLTIPS_ONT_BE6500C['LAB_ONT_BE6500C_07_WIFI'] = [
    {
      selector: '.MuiTypography-subtitle2:contains("Wi-Fi"), svg[data-testid="WifiOutlinedIcon"]',
      text: 'Bước 10: Rê chuột hoặc chọn menu "Wi-Fi" ở thanh bên trái',
      position: 'right'
    },
    {
      selector: 'li.MuiMenuItem-root:contains("General"), .MuiTypography-root:contains("General")',
      text: 'Bước 11: Chọn mục "General"',
      position: 'right'
    },
    {
      selector: 'input[name="networks.1.name"]',
      text: 'Bước 12: Nhập SSID Name: FPT Telecom (giữ Use separate network: Tắt)',
      position: 'right',
      expected: 'FPT Telecom'
    },
    {
      selector: 'input[name="networks.1.passphrase"]',
      text: 'Bước 13: Nhập WPA Key: fpt12345',
      position: 'right',
      expected: 'fpt12345'
    },
    {
      selector: 'button.alternative-layout--submit, .formActionButton.submit',
      text: 'Bước 14: Nhấn nút "Save" để lưu cấu hình Wi-Fi',
      position: 'top'
    }
  ];

  window.TOOLTIPS_ONT_BE6500C['LAB_ONT_BE6500C_07_TOPO'] = [
    {
      selector: '.MuiTypography-subtitle2:contains("Home"), svg[data-testid="HomeIcon"], svg[data-testid="HomeOutlinedIcon"]',
      text: 'Bước 20: Rê chuột hoặc chọn menu "Home" ở thanh bên trái',
      position: 'right'
    },
    {
      selector: 'li.MuiMenuItem-root:contains("Topology"), .MuiTypography-root:contains("Topology")',
      text: 'Bước 21: Chọn mục "Topology" để kiểm tra AP BE6500C',
      position: 'right'
    },
    {
      selector: '[data-ftc-topo-role="extender"], svg.css-whh5e5',
      text: 'Bước 22: Xác nhận AP BE6500C (Extender) đã trực tuyến trên Sơ đồ Topology ➔ Bấm "Nộp bài & Chấm điểm"!',
      position: 'top'
    }
  ];

  window.TOOLTIPS_ONT_BE6500C['LAB_ONT_BE6500C_07'] = [].concat(
    window.TOOLTIPS_ONT_BE6500C['LAB_ONT_BE6500C_07_WAN'],
    window.TOOLTIPS_ONT_BE6500C['LAB_ONT_BE6500C_07_WIFI'],
    window.TOOLTIPS_ONT_BE6500C['LAB_ONT_BE6500C_07_TOPO']
  );

  window.TOOLTIPS_ONT_BE6500C['LAB_ONT_BE6500C_07_AP'] = [
    {
      selector: '.btn-back-canvas-embed, .css-1nmx4e2, body',
      text: 'Thiết bị phụ AP BE6500C đã mặc định Mesh Agent (tự động đồng bộ khi cắm dây LAN ➔ LAN). Bấm "⬅ Quay lại Sơ đồ Canvas" để cấu hình trên ONT BE6500C chính!',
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

  function bindRefreshEvents(el, watchInput) {
    if (!el || el._ftcBe6500cBind) return;
    el._ftcBe6500cBind = true;
    const handler = function () { triggerGuideRefresh(); };
    if (watchInput) {
      el.addEventListener('input', handler);
    }
    el.addEventListener('change', handler);
    el.addEventListener('click', handler);
  }

  function ensureSidebarObserver(doc) {
    const sb = doc.querySelector('.css-1nmx4e2');
    if (!sb) return;
    if (!sb._ftcBe6500cSbBind) {
      sb._ftcBe6500cSbBind = true;
      const onSbEvent = function () { triggerGuideRefresh(); };
      sb.addEventListener('mouseenter', onSbEvent);
      sb.addEventListener('mouseleave', onSbEvent);
      sb.addEventListener('click', onSbEvent);
      try {
        const win = doc.defaultView || window;
        if (win && typeof win.MutationObserver === 'function') {
          const obs = new win.MutationObserver(function () { triggerGuideRefresh(); });
          obs.observe(sb, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
          sb._ftcBe6500cObs = obs;
        }
      } catch (_) {}
    }
  }

  function ensureBodyPopoverObserver(doc) {
    const body = doc.body;
    if (!body || body._ftcBe6500cPopObs) return;
    try {
      const win = doc.defaultView || window;
      if (win && typeof win.MutationObserver === 'function') {
        const obs = new win.MutationObserver(function () {
          if (doc.querySelector('ul[role="listbox"] li[data-value="pppoe"], .MuiPopover-root')) {
            triggerGuideRefresh();
          }
        });
        obs.observe(body, { childList: true, subtree: false });
        body._ftcBe6500cPopObs = obs;
      }
    } catch (_) {}
  }

  function isSubItemVisible(item) {
    if (!item || !isElVisible(item)) return false;
    const collapse = item.closest ? item.closest('.MuiCollapse-root') : null;
    if (collapse) {
      if (collapse.classList && collapse.classList.contains('MuiCollapse-hidden')) return false;
      if (collapse.style && collapse.style.display === 'none') return false;
      if (!isElVisible(collapse)) return false;
    }
    return true;
  }

  function resolveSidebarTooltip(doc, catTitle, subTitle, iconSelector, catStepNum, subStepNum) {
    ensureSidebarObserver(doc);

    const items = Array.from(doc.querySelectorAll('.css-1nmx4e2 li.MuiMenuItem-root'));
    const targetSub = items.find(function (li) {
      const txt = String(li.textContent || '').replace(/\s+/g, ' ').trim();
      return txt.toLowerCase() === subTitle.toLowerCase() && isSubItemVisible(li);
    });
    if (targetSub) {
      bindRefreshEvents(targetSub, false);
      return [{
        selector: `li.MuiMenuItem-root:contains("${subTitle}")`,
        text: `Bước ${subStepNum}: Chọn mục "${subTitle}"`,
        position: 'right'
      }];
    }

    const catHeaders = Array.from(doc.querySelectorAll('.css-1nmx4e2 .MuiTypography-subtitle2'));
    const targetCatHdr = catHeaders.find(function (el) {
      const txt = String(el.textContent || '').replace(/\s+/g, ' ').trim();
      return txt.toLowerCase() === catTitle.toLowerCase() && isElVisible(el);
    });
    if (targetCatHdr) {
      const clickBox = targetCatHdr.closest('.css-1mtremo, .css-1fdfqlq') || targetCatHdr;
      bindRefreshEvents(clickBox, false);
      return [{
        selector: `.MuiTypography-subtitle2:contains("${catTitle}")`,
        text: `Bước ${catStepNum}: Chọn menu "${catTitle}"`,
        position: 'right'
      }];
    }

    return [{
      selector: iconSelector,
      text: `Bước ${catStepNum}: Rê chuột vào thanh menu trái rồi chọn "${catTitle}" ➔ "${subTitle}"`,
      position: 'right'
    }];
  }

  /**
   * Trả về duy nhất 1 tooltip tại bước hiện tại dựa trên trạng thái DOM thực tế
   * của ONT BE6500C Web GUI (Sequential Live Validation).
   * @param {Document} doc
   * @param {'wan'|'wifi'|'topo'} phase
   */
  window.TOOLTIPS_ONT_BE6500C.getMeshBai7LiveStep = function (doc, phase) {
    if (!doc) return null;

    // ==========================================
    // PHASE 2A: INTERNET PPPoE (ADVANCED >> WAN) — Bước 4..9
    // ==========================================
    if (phase === 'wan') {
      const protoInp = doc.querySelector('input[name="ipv4Settings.protocol"]');
      const userEl = doc.querySelector('input[name="ipv4Settings.pppoe.username"]');
      const passEl = doc.querySelector('input[name="ipv4Settings.pppoe.password"]');
      const isWanPage = Boolean(protoInp || userEl);

      if (!isWanPage) {
        return resolveSidebarTooltip(
          doc,
          'Advanced',
          'WAN',
          'svg[data-testid="TuneTwoToneIcon"], svg[data-testid="TuneOutlinedIcon"], .MuiTypography-subtitle2:contains("Advanced")',
          4,
          5
        );
      }

      ensureBodyPopoverObserver(doc);

      const radioAll = Array.from(doc.querySelectorAll('input[name="radio"]'));
      const r10 = doc.querySelector('input[name="radio"][value="10"]');
      const protoBox = doc.getElementById('mui-component-select-ipv4Settings.protocol') ||
                       doc.querySelector('div[id*="ipv4Settings.protocol"]');
      const saveBtn = doc.querySelector('button.alternative-layout--submit, [data-sim-save="1"] button.submit');

      radioAll.forEach(function (r) { bindRefreshEvents(r, false); });
      if (protoInp) bindRefreshEvents(protoInp, false);
      if (protoBox) bindRefreshEvents(protoBox, false);
      if (userEl) bindRefreshEvents(userEl, true);
      if (passEl) bindRefreshEvents(passEl, true);

      if (r10 && !r10.checked) {
        return [{
          selector: '.MuiFormControlLabel-root:has(input[value="10"]), span:contains("IPv4 & IPv6"), input[name="radio"][value="10"]',
          text: 'Bước 6: Chọn mục Basics IP Mode là "IPv4 & IPv6"',
          position: 'bottom'
        }];
      }

      const protoVal = protoInp ? String(protoInp.value || '').trim().toLowerCase() : '';
      if (protoVal !== 'pppoe') {
        const pppoeOpt = doc.querySelector('li[data-value="pppoe"]');
        if (pppoeOpt && isElVisible(pppoeOpt)) {
          bindRefreshEvents(pppoeOpt, false);
          return [{
            selector: 'li[data-value="pppoe"]',
            text: 'Bước 6: Chọn "PPPoE" trong danh sách IPv4 Connection Type',
            position: 'right'
          }];
        }
        return [{
          selector: 'div[id*="ipv4Settings.protocol"]',
          text: 'Bước 6: Ở mục IPv4 Connection Type, nhấn mở danh sách và chọn "PPPoE"',
          position: 'right'
        }];
      }

      const userVal = userEl ? String(userEl.value || '').trim() : '';
      if (userVal !== 'hnfdl-123456-789') {
        return [{
          selector: 'input[name="ipv4Settings.pppoe.username"]',
          text: 'Bước 7: Nhập Username: hnfdl-123456-789',
          position: 'right',
          expected: 'hnfdl-123456-789'
        }];
      }

      const passVal = passEl ? String(passEl.value || '').trim() : '';
      if (passVal !== 'd123456') {
        return [{
          selector: 'input[name="ipv4Settings.pppoe.password"]',
          text: 'Bước 8: Nhập Password: d123456',
          position: 'right',
          expected: 'd123456'
        }];
      }

      if (saveBtn && !saveBtn._ftcBe6500cWanSaveBind) {
        saveBtn._ftcBe6500cWanSaveBind = true;
        saveBtn.addEventListener('click', function () {
          const curR10 = doc.querySelector('input[name="radio"][value="10"]');
          const curProto = protoInp ? String(protoInp.value || '').trim().toLowerCase() : '';
          const curU = userEl ? String(userEl.value || '').trim() : '';
          const curP = passEl ? String(passEl.value || '').trim() : '';
          if ((!curR10 || curR10.checked) && curProto === 'pppoe' && curU === 'hnfdl-123456-789' && curP === 'd123456') {
            setSharedFlag('_be6500cWanStep2Saved', true);
            triggerGuideRefresh();
          }
        });
      }

      if (saveBtn && isElVisible(saveBtn)) {
        return [{
          selector: 'button.alternative-layout--submit, .formActionButton.submit',
          text: 'Bước 9: Nhấn nút "Save" để lưu cấu hình PPPoE',
          position: 'top'
        }];
      }

      return [{
        selector: 'button.alternative-layout--submit, .formActionButton.submit, input[name="ipv4Settings.pppoe.password"]',
        text: 'Bước 9: Nhấn nút "Save" để lưu cấu hình PPPoE',
        position: 'top'
      }];
    }

    // ==========================================
    // PHASE 2B: WI-FI GENERAL (Tắt Use separate network + FPT Telecom / fpt12345) — Bước 10..14
    // ==========================================
    if (phase === 'wifi') {
      const sepEl = doc.querySelector('input[name="useSeparateNetwork"]');
      const ssidEl = doc.querySelector('input[name="networks.1.name"]');
      const passEl = doc.querySelector('input[name="networks.1.passphrase"]');
      const isWifiPage = Boolean(sepEl || ssidEl);

      if (!isWifiPage) {
        return resolveSidebarTooltip(
          doc,
          'Wi-Fi',
          'General',
          'svg[data-testid="WifiOutlinedIcon"], .MuiTypography-subtitle2:contains("Wi-Fi")',
          10,
          11
        );
      }

      const saveBtn = doc.querySelector('button.alternative-layout--submit, [data-sim-save="1"] button.submit');
      [sepEl, ssidEl, passEl].forEach(function (el) {
        if (el) bindRefreshEvents(el, el.type !== 'checkbox');
      });

      if (sepEl && sepEl.checked) {
        return [{
          selector: 'input[name="useSeparateNetwork"]',
          text: 'Bước 12: Tắt công tắc "Use separate network" để gộp chung sóng 2.4GHz & 5GHz',
          position: 'right'
        }];
      }

      const ssidVal = ssidEl ? String(ssidEl.value || '').trim() : '';
      if (ssidVal !== 'FPT Telecom') {
        return [{
          selector: 'input[name="networks.1.name"]',
          text: 'Bước 12: Nhập SSID Name: FPT Telecom',
          position: 'right',
          expected: 'FPT Telecom'
        }];
      }

      const passVal = passEl ? String(passEl.value || '').trim() : '';
      if (passVal !== 'fpt12345') {
        return [{
          selector: 'input[name="networks.1.passphrase"]',
          text: 'Bước 13: Nhập WPA Key: fpt12345',
          position: 'right',
          expected: 'fpt12345'
        }];
      }

      if (saveBtn && !saveBtn._ftcBe6500cWifiSaveBind) {
        saveBtn._ftcBe6500cWifiSaveBind = true;
        saveBtn.addEventListener('click', function () {
          const curSep = Boolean(sepEl && sepEl.checked);
          const curS = ssidEl ? String(ssidEl.value || '').trim() : '';
          const curP = passEl ? String(passEl.value || '').trim() : '';
          if (!curSep && curS === 'FPT Telecom' && curP === 'fpt12345') {
            doc._ftcWifiSaved = true;
            setSharedFlag('_ftcWifiStep2Saved', true);
            setSharedFlag('_be6500cWifiStep2Saved', true);
            triggerGuideRefresh();
          }
        });
      }

      return [{
        selector: 'button.alternative-layout--submit, .formActionButton.submit',
        text: 'Bước 14: Nhấn nút "Save" để lưu cấu hình Wi-Fi',
        position: 'top'
      }];
    }

    // ==========================================
    // PHASE 4: KIỂM TRA TOPOLOGY MESH (HOME >> TOPOLOGY) — Bước 20..22
    // ==========================================
    if (phase === 'topo') {
      const topoWrap = doc.querySelector('.css-6n4fw9');
      const topoSvg = doc.querySelector('svg.css-whh5e5');
      const isTopoPage = Boolean(topoWrap && topoSvg);

      if (!isTopoPage) {
        return resolveSidebarTooltip(
          doc,
          'Home',
          'Topology',
          'svg[data-testid="HomeIcon"], svg[data-testid="HomeOutlinedIcon"], .MuiTypography-subtitle2:contains("Home")',
          20,
          21
        );
      }

      const extCard = doc.querySelector('[data-ftc-topo-role="extender"]');
      const hasOnlineAgent = Boolean(extCard && isElVisible(extCard));

      if (!hasOnlineAgent) {
        const wasChecked = getSharedFlag('_ftcTopoChecked');
        setSharedFlag('_ftcTopoChecked', false);
        if (wasChecked) triggerGuideRefresh();
        return [{
          selector: 'svg.css-whh5e5, .css-6n4fw9',
          text: 'Chưa thấy AP BE6500C (Extender) trên sơ đồ Topology: hãy kiểm tra đã nối dây LAN (ONT BE6500C) ➔ LAN 1 (AP BE6500C) trên Canvas chưa rồi mở lại mục Topology.',
          position: 'top'
        }];
      }

      setSharedFlag('_ftcTopoChecked', true);

      let hasOuterSubmit = false;
      try {
        hasOuterSubmit = Boolean(window.top && window.top.document && window.top.document.getElementById('btn-submit-lab'));
      } catch (_) {}

      return [{
        selector: hasOuterSubmit ? '[data-ftc-topo-role="extender"]' : '.btn-back-canvas-embed',
        text: hasOuterSubmit
          ? 'Bước 22: Xác nhận AP BE6500C (Extender) đã trực tuyến trên Sơ đồ Topology ➔ Bấm nút "Nộp bài & Chấm điểm" (Bước 23) để hoàn thành!'
          : 'Bước 22: Xác nhận AP BE6500C (Extender) trực tuyến ➔ Bấm "⬅ Quay lại Sơ đồ Canvas" để Nộp bài!',
        position: hasOuterSubmit ? 'top' : 'left'
      }];
    }

    return null;
  };
})();
