/**
 * devices/ax3000gzv3/tooltips/bai7.js — Bộ Tooltip Chuẩn Hóa Chuyên Biệt cho Bài 7:
 * Cấu hình Mesh ONT AX3000GZV3 với AP AX3000CV2
 *
 * Chuẩn hóa 24 bước tuần tự liền mạch (Bước 1 -> Bước 24):
 * - Bước 1 -> 3: Kéo ONT AX3000GZV3 + AP AX3000CV2 lên Canvas & mở Web GUI ONT AX3000GZV3
 * - Bước 4 -> 6: Kiểm tra / Bật Mesh Wi-Fi (Local Network >> WLAN >> Mesh Wi-Fi >> Enable: On >> Apply)
 * - Bước 7 -> 10: Cấu hình WAN PPPoE (Internet >> WAN >> sgfdl-123456-789 / fpt12345 >> Apply)
 * - Bước 11 -> 16: Cấu hình Wi-Fi (Local Network >> WLAN >> WLAN Basic >> mở WLAN SSID Configuration >> Edit SSID1(2.4G) >> FPT Telecom / fpt12345 >> Apply; Band Steering tự đồng bộ 5G)
 * - Bước 17 -> 20: Quay lại Sơ đồ Canvas & đấu nối cáp mạng LAN 1 (AX3000GZV3) ➔ LAN 1 (AX3000CV2)
 * - Bước 21 -> 24: Double-click mở lại ONT AX3000GZV3 >> Topology xác nhận Agent kết nối & Nộp bài chấm điểm
 */

if (!window.TOOLTIPS_AX3000GZV3) window.TOOLTIPS_AX3000GZV3 = {};

(function () {
  function isElVisible(el) {
    if (!el) return false;
    if (el.style && el.style.display === 'none') return false;
    if (typeof el.getBoundingClientRect === 'function') {
      const r = el.getBoundingClientRect();
      return r.width > 0 || r.height > 0;
    }
    return el.offsetParent !== null && el.offsetParent !== undefined;
  }

  function triggerGuideRefresh() {
    try {
      const topWin = window.top || window;
      if (topWin && typeof topWin.postMessage === 'function') {
        topWin.postMessage({ type: 'FTC_CANVAS_TOPOLOGY_CHANGED' }, '*');
      }
    } catch (_) {}
  }

  function setSharedFlag(name, val) {
    window[name] = val;
    try {
      if (window.top) window.top[name] = val;
      if (window.parent) window.parent[name] = val;
    } catch (_) {}
  }

  function getSharedFlag(name) {
    if (window[name]) return true;
    try {
      if (window.top && window.top[name]) return true;
      if (window.parent && window.parent[name]) return true;
    } catch (_) {}
    return false;
  }

  // Static definitions (fallback khi không có live DOM)
  window.TOOLTIPS_AX3000GZV3['LAB_AX3000GZV3_07_STEP1'] = [
    {
      selector: '#topmenu a[href*="localnetwork"]',
      text: 'Bước 4: Chọn menu "Local Network" trên thanh điều hướng',
      position: 'bottom',
      hideOnPage: 'localnetwork'
    },
    {
      selector: '#sidebarmenu a[href*="/localnetwork/WLAN"]',
      text: 'Bước 4: Chọn mục "WLAN" ở menu bên trái',
      position: 'right',
      page: 'localnetwork',
      hideOnPage: 'WLAN/mesh'
    },
    {
      selector: '.tabs li.tabmenu-item-mesh a, .tabs a[href$="/mesh"], .tabs a[href*="/WLAN/mesh"]',
      text: 'Bước 4: Chọn tab "Mesh Wi-Fi"',
      position: 'bottom',
      page: 'WLAN',
      hideOnPage: 'WLAN/mesh'
    },
    {
      selector: '#cbi-json-data-Enable input[value="1"], input[name="cbid.json.data.Enable"][value="1"], [data-widget-id="widget.cbid.json.data.Enable"] input[value="1"]',
      text: 'Bước 5: Kiểm tra / chọn Enable: On',
      position: 'right',
      page: 'WLAN/mesh'
    },
    {
      selector: '.cbi-page-actions .cbi-button-save',
      text: 'Bước 6: Bấm nút "Apply" để lưu cấu hình Mesh Wi-Fi',
      position: 'top',
      page: 'WLAN/mesh'
    }
  ];

  window.TOOLTIPS_AX3000GZV3['LAB_AX3000GZV3_07_WAN'] = [
    {
      selector: '#topmenu a[href*="internet"]',
      text: 'Bước 7: Chọn menu "Internet" trên thanh điều hướng',
      position: 'bottom',
      hideOnPage: 'internet'
    },
    {
      selector: '#sidebarmenu a[href*="/internet/wan"]',
      text: 'Bước 7: Chọn mục "WAN" ở menu bên trái',
      position: 'right',
      page: 'internet',
      hideOnPage: 'internet/wan'
    },
    {
      selector: '[id="widget.cbid.network.wan.username"], [name="cbid.network.wan.username"]',
      text: 'Bước 8: Nhập Username PPPoE: sgfdl-123456-789',
      position: 'right',
      page: 'internet/wan'
    },
    {
      selector: '[id="widget.cbid.network.wan.password"], [name="cbid.network.wan.password"]',
      text: 'Bước 9: Nhập Password PPPoE: fpt12345',
      position: 'right',
      page: 'internet/wan'
    },
    {
      selector: '.cbi-page-actions .cbi-button-save',
      text: 'Bước 10: Bấm nút "Apply" để lưu cấu hình PPPoE',
      position: 'top',
      page: 'internet/wan'
    }
  ];

  window.TOOLTIPS_AX3000GZV3['LAB_AX3000GZV3_07_WIFI'] = [
    {
      selector: '#topmenu a[href*="localnetwork"]',
      text: 'Bước 11: Chọn menu "Local Network" trên thanh điều hướng',
      position: 'bottom',
      hideOnPage: 'localnetwork'
    },
    {
      selector: '#sidebarmenu a[href*="/localnetwork/WLAN"]',
      text: 'Bước 11: Chọn mục "WLAN" ở menu bên trái',
      position: 'right',
      page: 'localnetwork',
      hideOnPage: 'WLANbasic'
    },
    {
      selector: '.tabs a[href*="WLANbasic"]',
      text: 'Bước 11: Chọn tab "WLAN Basic"',
      position: 'bottom',
      page: 'WLAN',
      hideOnPage: 'WLANbasic'
    },
    {
      selector: 'h3[name="content"]:contains("WLAN SSID Configuration")',
      text: 'Bước 12: Bấm mở mục "WLAN SSID Configuration"',
      position: 'right',
      page: 'WLANbasic'
    },
    {
      selector: '#cbi-json-WLANSSID0 .cbi-button-edit',
      text: 'Bước 13: Bấm nút "Edit" ở dòng SSID1(2.4G)',
      position: 'left',
      page: 'WLANbasic'
    },
    {
      selector: 'body.modal-overlay-active .cbi-modal [id="widget.cbid.json.WLANSSID0.SSID"]',
      text: 'Bước 14: Nhập SSID Name: FPT Telecom',
      position: 'right',
      page: 'WLANbasic'
    },
    {
      selector: 'body.modal-overlay-active .cbi-modal [id="widget.cbid.json.WLANSSID0.KeyPassphrase"]',
      text: 'Bước 15: Nhập WPA Passphrase: fpt12345',
      position: 'right',
      page: 'WLANbasic'
    },
    {
      selector: 'body.modal-overlay-active .cbi-modal .button-row .cbi-button-positive',
      text: 'Bước 16: Bấm nút "Apply" để lưu cấu hình Wi-Fi (Band Steering tự đồng bộ 5G)',
      position: 'top',
      page: 'WLANbasic'
    }
  ];

  window.TOOLTIPS_AX3000GZV3['LAB_AX3000GZV3_07_TOPO'] = [
    {
      selector: '#topmenu a[href*="topology"]',
      text: 'Bước 22: Chọn menu "Topology" trên thanh điều hướng',
      position: 'bottom',
      hideOnPage: 'topology'
    },
    {
      selector: '#svg_topo, #svg-area, #topo-ap-form',
      text: 'Bước 23: Kiểm tra sơ đồ Topology: Xác nhận Agent AX3000CV2 đã kết nối thành công với Controller',
      position: 'top',
      page: 'topology'
    }
  ];

  window.TOOLTIPS_AX3000GZV3['LAB_AX3000GZV3_07'] = [].concat(
    window.TOOLTIPS_AX3000GZV3['LAB_AX3000GZV3_07_STEP1'],
    window.TOOLTIPS_AX3000GZV3['LAB_AX3000GZV3_07_WAN'],
    window.TOOLTIPS_AX3000GZV3['LAB_AX3000GZV3_07_WIFI'],
    window.TOOLTIPS_AX3000GZV3['LAB_AX3000GZV3_07_TOPO']
  );

  window.TOOLTIPS_AX3000GZV3['LAB_AX3000GZV3_07_AP'] = [
    {
      selector: '.el-menu, .el-header, #app',
      text: 'Thiết bị phụ AP AX3000CV2 mặc định đã bật EasyMesh (Role: Agent). Không cần cấu hình thủ công trên AP!',
      position: 'bottom'
    }
  ];

  /**
   * Trả về duy nhất 1 tooltip chuẩn xác theo đúng DOM & trạng thái hiện tại của ONT AX3000GZV3.
   */
  window.TOOLTIPS_AX3000GZV3.getMeshBai7LiveStep = function (doc, phase, state) {
    if (!doc) return null;
    const loc = (doc.location && doc.location.href ? doc.location.href : '').toLowerCase();
    const dataPage = (doc.body && doc.body.getAttribute('data-page')) ? doc.body.getAttribute('data-page').toLowerCase() : '';
    const st = state || {};

    // ==========================================
    // PHASE 1: MESH WI-FI CONTROLLER — Bước 4..6
    // ==========================================
    if (phase === 'mesh') {
      const isMeshPage = dataPage === 'admin-localnetwork-wlan-mesh'
        || loc.includes('/localnetwork/wlan/mesh')
        || Boolean(doc.querySelector('#cbi-json-data-Enable, input[name="cbid.json.data.Enable"]'));

      if (!isMeshPage) {
        const meshTab = doc.querySelector('.tabs li.tabmenu-item-mesh a, .tabs a[href$="/mesh"], .tabs a[href*="/WLAN/mesh"]');
        if (meshTab && isElVisible(meshTab)) {
          return [{
            selector: '.tabs li.tabmenu-item-mesh a, .tabs a[href$="/mesh"], .tabs a[href*="/WLAN/mesh"]',
            text: 'Bước 4: Chọn tab "Mesh Wi-Fi"',
            position: 'bottom'
          }];
        }
        const wlanSide = doc.querySelector('#sidebarmenu a[href*="/localnetwork/WLAN"]');
        if ((dataPage.includes('localnetwork') || loc.includes('/localnetwork')) && wlanSide && isElVisible(wlanSide)) {
          return [{
            selector: '#sidebarmenu a[href*="/localnetwork/WLAN"]',
            text: 'Bước 4: Chọn mục "WLAN" ở menu bên trái',
            position: 'right'
          }];
        }
        return [{
          selector: '#topmenu a[href*="localnetwork"]',
          text: 'Bước 4: Chọn menu "Local Network" trên thanh điều hướng',
          position: 'bottom'
        }];
      }

      const radioOn = doc.querySelector(
        'input[name="cbid.json.data.Enable"][value="1"], #cbi-json-data-Enable input[value="1"], [data-widget-id="widget.cbid.json.data.Enable"] input[value="1"]'
      );
      const radioOff = doc.querySelector(
        'input[name="cbid.json.data.Enable"][value="0"], #cbi-json-data-Enable input[value="0"], [data-widget-id="widget.cbid.json.data.Enable"] input[value="0"]'
      );
      const saveBtn = doc.querySelector('.cbi-page-actions .cbi-button-save');

      if (radioOn && !radioOn._ftcGzv3Bind) {
        radioOn._ftcGzv3Bind = true;
        radioOn.addEventListener('change', function () {
          if (radioOn.checked) setSharedFlag('_gzv3MeshOnConfirmed', true);
          triggerGuideRefresh();
        });
        radioOn.addEventListener('click', function () {
          setSharedFlag('_gzv3MeshOnConfirmed', true);
          triggerGuideRefresh();
        });
      }
      if (radioOff && !radioOff._ftcGzv3Bind) {
        radioOff._ftcGzv3Bind = true;
        radioOff.addEventListener('change', function () {
          if (radioOff.checked) setSharedFlag('_gzv3MeshOnConfirmed', false);
          triggerGuideRefresh();
        });
      }

      if (saveBtn && !saveBtn._ftcGzv3MeshSaveBind) {
        saveBtn._ftcGzv3MeshSaveBind = true;
        saveBtn.addEventListener('click', function () {
          const curOn = doc.querySelector(
            'input[name="cbid.json.data.Enable"][value="1"], #cbi-json-data-Enable input[value="1"], [data-widget-id="widget.cbid.json.data.Enable"] input[value="1"]'
          );
          if (!curOn || curOn.checked) {
            setSharedFlag('_gzv3MeshOnConfirmed', true);
            setSharedFlag('_gzv3MeshStep1Saved', true);
            triggerGuideRefresh();
          }
        });
      }

      const onChecked = radioOn ? Boolean(radioOn.checked) : true;
      const confirmed = getSharedFlag('_gzv3MeshOnConfirmed');

      if (!onChecked || !confirmed) {
        return [{
          selector: '#cbi-json-data-Enable input[value="1"], input[name="cbid.json.data.Enable"][value="1"], [data-widget-id="widget.cbid.json.data.Enable"] input[value="1"], #cbi-json-data-Enable',
          text: 'Bước 5: Kiểm tra / chọn Enable: On',
          position: 'right'
        }];
      }

      return [{
        selector: '.cbi-page-actions .cbi-button-save',
        text: 'Bước 6: Bấm nút "Apply" để lưu cấu hình Mesh Wi-Fi',
        position: 'top'
      }];
    }

    // ==========================================
    // PHASE 2: WAN PPPoE — Bước 7..10
    // ==========================================
    if (phase === 'wan') {
      const isWanPage = dataPage === 'admin-internet-wan'
        || loc.includes('/internet/wan')
        || Boolean(doc.querySelector('[id="widget.cbid.network.wan.username"], [name="cbid.network.wan.username"]'));

      if (!isWanPage) {
        const wanSide = doc.querySelector('#sidebarmenu a[href*="/internet/wan"]');
        if ((dataPage.includes('internet') || loc.includes('/internet')) && wanSide && isElVisible(wanSide)) {
          return [{
            selector: '#sidebarmenu a[href*="/internet/wan"]',
            text: 'Bước 7: Chọn mục "WAN" ở menu bên trái',
            position: 'right'
          }];
        }
        return [{
          selector: '#topmenu a[href*="internet"]',
          text: 'Bước 7: Chọn menu "Internet" trên thanh điều hướng',
          position: 'bottom'
        }];
      }

      const userInp = doc.querySelector('[id="widget.cbid.network.wan.username"], [name="cbid.network.wan.username"]');
      const passInp = doc.querySelector('[id="widget.cbid.network.wan.password"], [name="cbid.network.wan.password"]');
      const saveBtn = doc.querySelector('.cbi-page-actions .cbi-button-save');

      [userInp, passInp].forEach(inp => {
        if (inp && !inp._ftcGzv3WanBind) {
          inp._ftcGzv3WanBind = true;
          inp.addEventListener('input', triggerGuideRefresh);
          inp.addEventListener('change', triggerGuideRefresh);
        }
      });

      if (saveBtn && !saveBtn._ftcGzv3WanSaveBind) {
        saveBtn._ftcGzv3WanSaveBind = true;
        saveBtn.addEventListener('click', function () {
          const u = userInp ? String(userInp.value || '').trim() : '';
          const p = passInp ? String(passInp.value || '').trim() : '';
          if (u === 'sgfdl-123456-789' && p === 'fpt12345') {
            setSharedFlag('_gzv3WanStep2Saved', true);
            triggerGuideRefresh();
          }
        });
      }

      const uVal = userInp ? String(userInp.value || '').trim() : '';
      const pVal = passInp ? String(passInp.value || '').trim() : '';

      if (uVal !== 'sgfdl-123456-789') {
        return [{
          selector: '[id="widget.cbid.network.wan.username"], [name="cbid.network.wan.username"]',
          text: 'Bước 8: Nhập Username PPPoE: sgfdl-123456-789',
          position: 'right'
        }];
      }

      if (pVal !== 'fpt12345') {
        return [{
          selector: '[id="widget.cbid.network.wan.password"], [name="cbid.network.wan.password"]',
          text: 'Bước 9: Nhập Password PPPoE: fpt12345',
          position: 'right'
        }];
      }

      return [{
        selector: '.cbi-page-actions .cbi-button-save',
        text: 'Bước 10: Bấm nút "Apply" để lưu cấu hình PPPoE',
        position: 'top'
      }];
    }

    // ==========================================
    // PHASE 3: WI-FI (WLAN BASIC, BAND STEERING ON) — Bước 11..15
    // ==========================================
    if (phase === 'wifi') {
      const isWlanBasicPage = dataPage === 'admin-localnetwork-wlan-wlanbasic'
        || loc.includes('/localnetwork/wlan/wlanbasic')
        || Boolean(doc.querySelector('#cbi-json-WLANSSID0 .cbi-button-edit, #cbi-json-WLANSSID0'));

      if (!isWlanBasicPage) {
        const basicTab = doc.querySelector('.tabs a[href*="WLANbasic"]');
        if (basicTab && isElVisible(basicTab)) {
          return [{
            selector: '.tabs a[href*="WLANbasic"]',
            text: 'Bước 11: Chọn tab "WLAN Basic"',
            position: 'bottom'
          }];
        }
        const wlanSide = doc.querySelector('#sidebarmenu a[href*="/localnetwork/WLAN"]');
        if ((dataPage.includes('localnetwork') || loc.includes('/localnetwork')) && wlanSide && isElVisible(wlanSide)) {
          return [{
            selector: '#sidebarmenu a[href*="/localnetwork/WLAN"]',
            text: 'Bước 11: Chọn mục "WLAN" ở menu bên trái',
            position: 'right'
          }];
        }
        return [{
          selector: '#topmenu a[href*="localnetwork"]',
          text: 'Bước 11: Chọn menu "Local Network" trên thanh điều hướng',
          position: 'bottom'
        }];
      }

      const isModalOpen = Boolean(
        doc.body && doc.body.classList.contains('modal-overlay-active') &&
        doc.querySelector('.cbi-modal')
      );

      if (!isModalOpen) {
        const ssidSec = doc.getElementById('cbi-json-WLANSSID') || doc.querySelector('#cbi-json-WLANSSID');
        if (ssidSec) {
          const inlineDisp = ssidSec.style ? ssidSec.style.display : '';
          const compDisp = (doc.defaultView && typeof doc.defaultView.getComputedStyle === 'function')
            ? doc.defaultView.getComputedStyle(ssidSec).display
            : '';
          if (inlineDisp === 'none' || compDisp === 'none') {
            let ssidHdr = null;
            const cbiMap = typeof ssidSec.closest === 'function' ? ssidSec.closest('.cbi-map') : null;
            if (cbiMap) {
              ssidHdr = cbiMap.querySelector('h3[name="content"]');
            }
            if (!ssidHdr) {
              const hdrs = doc.querySelectorAll('h3[name="content"]');
              for (let i = 0; i < hdrs.length; i++) {
                if ((hdrs[i].textContent || '').indexOf('WLAN SSID Configuration') !== -1) {
                  ssidHdr = hdrs[i];
                  break;
                }
              }
            }
            if (ssidHdr && !ssidHdr._ftcGzv3HdrBind) {
              ssidHdr._ftcGzv3HdrBind = true;
              ssidHdr.addEventListener('click', function () {
                setTimeout(triggerGuideRefresh, 40);
                setTimeout(triggerGuideRefresh, 160);
              });
            }
            return [{
              selector: 'h3[name="content"]:contains("WLAN SSID Configuration")',
              text: 'Bước 12: Bấm mở mục "WLAN SSID Configuration"',
              position: 'right'
            }];
          }
        }
        const editBtn = doc.querySelector('#cbi-json-WLANSSID0 .cbi-button-edit');
        if (editBtn && !editBtn._ftcGzv3EditBind) {
          editBtn._ftcGzv3EditBind = true;
          editBtn.addEventListener('click', function () {
            setTimeout(triggerGuideRefresh, 120);
            setTimeout(triggerGuideRefresh, 350);
          });
        }
        return [{
          selector: '#cbi-json-WLANSSID0 .cbi-button-edit',
          text: 'Bước 13: Bấm nút "Edit" ở dòng SSID1(2.4G)',
          position: 'left'
        }];
      }

      const ssidInp = doc.querySelector('body.modal-overlay-active .cbi-modal [id="widget.cbid.json.WLANSSID0.SSID"]');
      const passInp = doc.querySelector('body.modal-overlay-active .cbi-modal [id="widget.cbid.json.WLANSSID0.KeyPassphrase"]');
      const modalSaveBtn = doc.querySelector('body.modal-overlay-active .cbi-modal .button-row .cbi-button-positive');

      [ssidInp, passInp].forEach(inp => {
        if (inp && !inp._ftcGzv3WifiBind) {
          inp._ftcGzv3WifiBind = true;
          inp.addEventListener('input', triggerGuideRefresh);
          inp.addEventListener('change', triggerGuideRefresh);
        }
      });

      if (modalSaveBtn && !modalSaveBtn._ftcGzv3WifiSaveBind) {
        modalSaveBtn._ftcGzv3WifiSaveBind = true;
        modalSaveBtn.addEventListener('click', function () {
          const curS = doc.querySelector('body.modal-overlay-active .cbi-modal [id="widget.cbid.json.WLANSSID0.SSID"]');
          const curP = doc.querySelector('body.modal-overlay-active .cbi-modal [id="widget.cbid.json.WLANSSID0.KeyPassphrase"]');
          if (curS && String(curS.value || '').trim() === 'FPT Telecom' && curP && String(curP.value || '').trim() === 'fpt12345') {
            setSharedFlag('_gzv3WifiStep2Saved', true);
            setSharedFlag('_ftcWifiStep2Saved', true);
            setTimeout(triggerGuideRefresh, 150);
          }
        });
      }

      const sVal = ssidInp ? String(ssidInp.value || '').trim() : '';
      const pVal = passInp ? String(passInp.value || '').trim() : '';

      if (sVal !== 'FPT Telecom') {
        return [{
          selector: 'body.modal-overlay-active .cbi-modal [id="widget.cbid.json.WLANSSID0.SSID"]',
          text: 'Bước 14: Nhập SSID Name: FPT Telecom',
          position: 'right'
        }];
      }

      if (pVal !== 'fpt12345') {
        return [{
          selector: 'body.modal-overlay-active .cbi-modal [id="widget.cbid.json.WLANSSID0.KeyPassphrase"]',
          text: 'Bước 15: Nhập WPA Passphrase: fpt12345',
          position: 'right'
        }];
      }

      return [{
        selector: 'body.modal-overlay-active .cbi-modal .button-row .cbi-button-positive',
        text: 'Bước 16: Bấm nút "Apply" để lưu cấu hình Wi-Fi (Band Steering tự đồng bộ 5G)',
        position: 'top'
      }];
    }

    // ==========================================
    // PHASE 4: KIỂM TRA TOPOLOGY — Bước 22..23
    // ==========================================
    if (phase === 'topo') {
      const isTopoPage = dataPage === 'admin-topology'
        || loc.includes('/admin/topology')
        || Boolean(doc.getElementById('topoPageContent') || doc.getElementById('svg_topo') || doc.getElementById('topo-ap-form'));

      if (!isTopoPage) {
        return [{
          selector: '#topmenu a[href*="topology"]',
          text: 'Bước 22: Chọn menu "Topology" trên thanh điều hướng',
          position: 'bottom'
        }];
      }

      const wasChecked = getSharedFlag('_ftcTopoChecked');
      setSharedFlag('_ftcTopoChecked', true);
      if (!wasChecked) {
        try {
          const topWin = window.top || window;
          if (topWin && typeof topWin.postMessage === 'function') {
            topWin.postMessage({ type: 'FTC_MESH_TOPO_CHECKED' }, '*');
          }
        } catch (_) {}
      }

      return [{
        selector: '#svg_topo, #svg-area, #topo-ap-form',
        text: 'Bước 23: Kiểm tra sơ đồ Topology: Xác nhận Agent AX3000CV2 đã kết nối thành công với Controller',
        position: 'top'
      }];
    }

    return null;
  };
})();
