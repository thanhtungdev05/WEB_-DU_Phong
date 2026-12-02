/**
 * devices/ax3000hv2/tooltips/bai7.js — Bộ Tooltip Chuẩn Hóa Chuyên Biệt cho Bài 7:
 * Cấu hình Mesh ONT AX3000HV2 với AP AX3000CV2
 * 
 * Chuẩn hóa 23 bước tuần tự (Bước 1 -> Bước 23), câu chữ ngắn gọn, dứt khoát.
 * Khớp 100% cấu trúc thực hành và số bước của Bài 7 AX3000CV2.
 * Phân biệt chuẩn xác 3 khung Frameset: Khung Header (status.asp), Khung Nav (navigation-basic.asp), Khung Main.
 * Cơ chế Live Validation Wizard: Xong bước nào ẩn bước đó, nhập sai thì đứng yên cho KTV nhập đúng.
 * Tương thích hoàn toàn với Web GUI ASP của ONT AX3000HV2 (Internet WAN, Host SSID, Mesh Setting, Mesh Topology).
 */

if (!window.TOOLTIPS_AX3000HV2) window.TOOLTIPS_AX3000HV2 = {};

(function () {
  // Static definitions (fallback khi không có live DOM)
  window.TOOLTIPS_AX3000HV2['LAB_AX3000HV2_07_STEP1'] = [
    {
      selector: 'a[onclick*="change_basic"], #MainMenu a:contains("Network")',
      text: 'Bước 4: Chọn menu "Network" trên thanh điều hướng',
      position: 'top',
      hideOnPage: 'mesh_basic_setting'
    },
    {
      selector: '#MainMenu a[href*="mesh_basic_setting.asp"], a[href*="mesh_basic_setting.asp"]',
      text: 'Bước 4: Chọn menu con "Mesh Setting"',
      position: 'bottom',
      hideOnPage: 'mesh_basic_setting'
    },
    {
      selector: 'input[name="mesh_active"]#enable_radio, #enable_radio',
      text: 'Bước 5: Chọn Enable: Bật',
      position: 'right',
      page: 'mesh_basic_setting'
    },
    {
      selector: '#MeshStateValue, #deviceRole, #role_controller_text',
      text: 'Bước 6: Xác nhận Role Selection: Controller',
      position: 'right',
      page: 'mesh_basic_setting'
    },
    {
      selector: 'input[name="SaveBtn"]#SaveBtn, #SaveBtn',
      text: 'Bước 7: Bấm nút "Save" để lưu cấu hình Mesh Controller',
      position: 'top',
      page: 'mesh_basic_setting'
    }
  ];

  window.TOOLTIPS_AX3000HV2['LAB_AX3000HV2_07_WAN'] = [
    {
      selector: 'a[onclick*="change_basic"], #MainMenu a:contains("Network")',
      text: 'Bước 8: Chọn menu "Network" trên thanh điều hướng',
      position: 'top',
      hideOnPage: 'home_wan'
    },
    {
      selector: '#MainMenu a[href*="home_wan.asp"], a[href*="home_wan.asp"]',
      text: 'Bước 8: Chọn menu con "Internet"',
      position: 'bottom',
      hideOnPage: 'home_wan'
    },
    {
      selector: 'input[name="pppUserName"], #pppUserName',
      text: 'Bước 9: Nhập PPPoE Username: sgfdl-210208-218',
      position: 'right',
      page: 'home_wan'
    },
    {
      selector: 'input[name="pppPassword"], #pppPassword',
      text: 'Bước 10: Nhập PPPoE Password: fpt12345',
      position: 'right',
      page: 'home_wan'
    },
    {
      selector: '#btnOK, input[name="btnOK"], input[value="Save"]',
      text: 'Bước 11: Bấm nút "Save" để lưu thông tin WAN',
      position: 'top',
      page: 'home_wan'
    }
  ];

  window.TOOLTIPS_AX3000HV2['LAB_AX3000HV2_07_WIFI'] = [
    {
      selector: 'a[onclick*="change_basic"], #MainMenu a:contains("Network")',
      text: 'Bước 12: Chọn menu "Network" trên thanh điều hướng',
      position: 'top',
      hideOnPage: 'wifi_basic'
    },
    {
      selector: '#MainMenu a[href*="wifi_basic.asp"], a[href*="wifi_basic.asp"]',
      text: 'Bước 12: Chọn menu con "Host SSID"',
      position: 'bottom',
      hideOnPage: 'wifi_basic'
    },
    {
      selector: 'input[name="ESSID"]',
      text: 'Bước 13: Nhập SSID 2.4G: FPT Telecom',
      position: 'right',
      page: 'wifi_basic'
    },
    {
      selector: 'input[name="PreSharedKey"]',
      text: 'Bước 14: Nhập Password 2.4G: fpt12345',
      position: 'right',
      page: 'wifi_basic'
    },
    {
      selector: 'input[name="ESSID_5g"]',
      text: 'Bước 15: Nhập SSID 5G: FPT Telecom',
      position: 'right',
      page: 'wifi_basic'
    },
    {
      selector: 'input[name="PreSharedKey_5g"]',
      text: 'Bước 16: Nhập Password 5G: fpt12345',
      position: 'right',
      page: 'wifi_basic'
    },
    {
      selector: 'input[name="SaveBtn"], .button1[value="Save"], input[value="Save"]',
      text: 'Bước 17: Bấm nút "Save" để lưu cấu hình Wi-Fi',
      position: 'top',
      page: 'wifi_basic'
    }
  ];

  window.TOOLTIPS_AX3000HV2['LAB_AX3000HV2_07_TOPO'] = [
    {
      selector: 'a[onclick*="change_basic"], #MainMenu a:contains("Network")',
      text: 'Bước 22: Chọn menu "Network" trên thanh điều hướng',
      position: 'top',
      hideOnPage: 'mesh_topo'
    },
    {
      selector: '#MainMenu a[href*="mesh_topo.asp"], a[href*="mesh_topo.asp"]',
      text: 'Bước 22: Chọn menu con "Mesh Topology"',
      position: 'bottom',
      hideOnPage: 'mesh_topo'
    },
    {
      selector: '#topo_tree_div, #MeshTopologyTip, #topo_table_id, #div_MeshTopList, #mesh_topo, svg, #chart, .main_item',
      text: 'Bước 23: Kiểm tra Sơ đồ Mesh Topology: Xác nhận Agent đã kết nối thành công với Controller',
      position: 'top',
      page: 'mesh_topo'
    }
  ];

  // Helper hàm Live Validation Wizard: Trả về DUY NHẤT 1 bước chưa hoàn tất dựa trên DOM thực tế
  window.TOOLTIPS_AX3000HV2.getMeshBai7LiveStep = function (doc, phase) {
    if (!doc) return [];
    var url = (doc.location && (doc.location.pathname + doc.location.search + doc.location.hash))
      ? (doc.location.pathname + doc.location.search + doc.location.hash).toLowerCase()
      : '';

    // 1. KHUNG ĐỈNH HEADER (status.asp chứa thanh điều hướng lớn)
    var isHeaderDoc = Boolean(doc.getElementById && doc.getElementById('mainnavibar'))
      || Boolean(doc.querySelector && doc.querySelector('a[onclick*="change_basic"]'))
      || url.includes('status.asp');

    if (isHeaderDoc) {
      var netLink = null;
      try {
        if (doc.querySelector) {
          netLink = doc.querySelector('a[onclick*="change_basic"]');
        }
      } catch (_) {}
      if (!netLink && doc.querySelectorAll) {
        try {
          var allLinks = doc.querySelectorAll('#MainMenu a');
          for (var i = 0; i < allLinks.length; i++) {
            if ((allLinks[i].textContent || '').trim().toLowerCase().includes('network')) {
              netLink = allLinks[i];
              break;
            }
          }
        } catch (_) {}
      }
      var isNetActive = Boolean(netLink && netLink.classList && netLink.classList.contains('current'));
      if (!isNetActive) {
        var stepNum = (phase === 'mesh')
          ? 'Bước 4'
          : ((phase === 'wan') ? 'Bước 8' : ((phase === 'wifi') ? 'Bước 12' : 'Bước 22'));
        return [{
          selector: 'a[onclick*="change_basic"], #MainMenu a:contains("Network")',
          text: stepNum + ': Chọn menu "Network" trên thanh điều hướng',
          position: 'top'
        }];
      }
      return [];
    }

    // 2. KHUNG ĐIỀU HƯỚNG BÊN TRÁI (navigation-basic.asp hoặc navigation-status.asp)
    var isNavDoc = Boolean(doc.getElementById && doc.getElementById('container'))
      || url.includes('navigation');

    if (isNavDoc) {
      if (!doc._ftcNavStepListenersBound) {
        doc._ftcNavStepListenersBound = true;
        var navLinks = doc.querySelectorAll ? doc.querySelectorAll('#MainMenu a, a[target="main"]') : [];
        for (var nlIdx = 0; nlIdx < navLinks.length; nlIdx++) {
          if (navLinks[nlIdx] && typeof navLinks[nlIdx].addEventListener === 'function') {
            navLinks[nlIdx].addEventListener('click', function () {
              try {
                if (window.top && window.top !== window) {
                  window.top.postMessage({ type: 'FTC_CANVAS_TOPOLOGY_CHANGED' }, '*');
                }
              } catch (_) {}
            });
          }
        }
      }
      if (phase === 'mesh') {
        var meshLink = doc.querySelector('#MainMenu a[href*="mesh_basic_setting.asp"], a[href*="mesh_basic_setting.asp"]');
        var isMeshActive = Boolean(meshLink && meshLink.classList && meshLink.classList.contains('current'));
        if (meshLink && !isMeshActive) {
          return [{
            selector: '#MainMenu a[href*="mesh_basic_setting.asp"], a[href*="mesh_basic_setting.asp"]',
            text: 'Bước 4: Chọn menu con "Mesh Setting"',
            position: 'top'
          }];
        }
        return [];
      }
      if (phase === 'wan') {
        var wanLink = doc.querySelector('#MainMenu a[href*="home_wan.asp"], a[href*="home_wan.asp"]');
        var isWanActive = Boolean(wanLink && wanLink.classList && wanLink.classList.contains('current'));
        if (wanLink && !isWanActive) {
          return [{
            selector: '#MainMenu a[href*="home_wan.asp"], a[href*="home_wan.asp"]',
            text: 'Bước 8: Chọn menu con "Internet"',
            position: 'bottom'
          }];
        }
        return [];
      }
      if (phase === 'wifi') {
        var wifiLink = doc.querySelector('#MainMenu a[href*="wifi_basic.asp"], a[href*="wifi_basic.asp"]');
        var isWifiActive = Boolean(wifiLink && wifiLink.classList && wifiLink.classList.contains('current'));
        if (wifiLink && !isWifiActive) {
          return [{
            selector: '#MainMenu a[href*="wifi_basic.asp"], a[href*="wifi_basic.asp"]',
            text: 'Bước 12: Chọn menu con "Host SSID"',
            position: 'bottom'
          }];
        }
        return [];
      }
      if (phase === 'topo') {
        var topoLink = doc.querySelector('#MainMenu a[href*="mesh_topo.asp"], a[href*="mesh_topo.asp"]');
        var isTopoActive = Boolean(topoLink && topoLink.classList && topoLink.classList.contains('current'));
        if (topoLink && !isTopoActive) {
          return [{
            selector: '#MainMenu a[href*="mesh_topo.asp"], a[href*="mesh_topo.asp"]',
            text: 'Bước 22: Chọn menu con "Mesh Topology"',
            position: 'top'
          }];
        }
        return [];
      }
      return [];
    }

    // 3. KHUNG NỘI DUNG CHÍNH (main content)
    var triggerRefresh = function () {
      try {
        if (window.top && window.top !== window) {
          window.top.postMessage({ type: 'FTC_CANVAS_TOPOLOGY_CHANGED' }, '*');
        }
      } catch (_) {}
    };

    if (phase === 'mesh') {
      if (!url.includes('mesh_basic_setting.asp') && !doc.querySelector('#enable_radio') && !doc.querySelector('#SaveBtn')) {
        return [];
      }

      var enRad = doc.querySelector('input[name="mesh_active"]#enable_radio, #enable_radio');
      var isMeshPageSaved = Boolean(
        doc._ftcMeshSaved ||
        doc._ftcIsSaved ||
        url.includes('save_success')
      );
      if (isMeshPageSaved && (!enRad || enRad.checked)) {
        try {
          if (window.top) window.top._hv2MeshStep1Saved = true;
          if (window.parent && window.parent.parent) window.parent.parent._hv2MeshStep1Saved = true;
        } catch (_) {}
        return [];
      }

      // Đính kèm listener chuyển bước mượt mà khi tương tác
      if (!doc._ftcMeshStepListenersBound) {
        doc._ftcMeshStepListenersBound = true;

        var onEnClick = function () {
          doc._ftcMeshEnableClicked = true;
          triggerRefresh();
        };

        var enEl = doc.querySelector('input[name="mesh_active"]#enable_radio, #enable_radio');
        if (enEl && typeof enEl.addEventListener === 'function') {
          enEl.addEventListener('click', onEnClick);
          enEl.addEventListener('change', onEnClick);
        }
        var enText = doc.querySelector('#enable_radio_text');
        if (enText && typeof enText.addEventListener === 'function') {
          enText.addEventListener('click', onEnClick);
        }
        if (enEl && enEl.parentElement && typeof enEl.parentElement.addEventListener === 'function') {
          enEl.parentElement.addEventListener('click', onEnClick);
        }

        var onRoleClick = function () {
          doc._ftcMeshEnableClicked = true;
          doc._ftcMeshRoleConfirmed = true;
          triggerRefresh();
        };

        var roleEl = doc.querySelector('#MeshStateValue, #deviceRole, #role_controller_text');
        if (roleEl && typeof roleEl.addEventListener === 'function') {
          roleEl.addEventListener('click', onRoleClick);
        }
        var stateText = doc.querySelector('#meshStateText');
        if (stateText && typeof stateText.addEventListener === 'function') {
          stateText.addEventListener('click', onRoleClick);
        }
        if (roleEl && roleEl.closest && roleEl.closest('tr')) {
          var roleTr = roleEl.closest('tr');
          if (roleTr && typeof roleTr.addEventListener === 'function') {
            roleTr.addEventListener('click', onRoleClick);
          }
        }

        var saveBtn = doc.querySelector('input[name="SaveBtn"]#SaveBtn, #SaveBtn');
        if (saveBtn && typeof saveBtn.addEventListener === 'function') {
          saveBtn.addEventListener('mouseenter', function () {
            if (doc._ftcMeshEnableClicked && !doc._ftcMeshRoleConfirmed) {
              doc._ftcMeshRoleConfirmed = true;
              triggerRefresh();
            }
          });
          saveBtn.addEventListener('click', function () {
            doc._ftcMeshEnableClicked = true;
            doc._ftcMeshRoleConfirmed = true;
            var curEn = doc.querySelector('input[name="mesh_active"]#enable_radio, #enable_radio');
            if (!curEn || curEn.checked) {
              doc._ftcMeshSaved = true;
              try {
                if (window.top) window.top._hv2MeshStep1Saved = true;
                if (window.parent && window.parent.parent) window.parent.parent._hv2MeshStep1Saved = true;
              } catch (_) {}
            }
            triggerRefresh();
          });
        }

        var mainForm = doc.querySelector('form[name="cbi"], #pagestyle, table');
        if (mainForm && typeof mainForm.addEventListener === 'function') {
          mainForm.addEventListener('click', function (e) {
            if (doc._ftcMeshEnableClicked && !doc._ftcMeshRoleConfirmed) {
              var t = e.target;
              if (t && t.id !== 'enable_radio' && t.id !== 'disable_radio') {
                doc._ftcMeshRoleConfirmed = true;
                triggerRefresh();
              }
            }
          });
        }
      }

      if (enRad && (!enRad.checked || !doc._ftcMeshEnableClicked)) {
        return [{
          selector: 'input[name="mesh_active"]#enable_radio, #enable_radio, #enable_radio_text',
          text: 'Bước 5: Chọn Enable: Bật',
          position: 'right',
          page: 'mesh_basic_setting'
        }];
      }

      var roleSpan = doc.querySelector('#MeshStateValue, #deviceRole, #role_controller_text');
      if (roleSpan && !doc._ftcMeshRoleConfirmed) {
        return [{
          selector: '#MeshStateValue, #deviceRole, #role_controller_text, #meshStateText',
          text: 'Bước 6: Xác nhận Role Selection: Controller',
          position: 'right',
          page: 'mesh_basic_setting'
        }];
      }

      return [{
        selector: 'input[name="SaveBtn"]#SaveBtn, #SaveBtn',
        text: 'Bước 7: Bấm nút "Save" để lưu cấu hình Mesh Controller',
        position: 'top',
        page: 'mesh_basic_setting'
      }];
    }

    if (phase === 'wan') {
      if (!url.includes('home_wan.asp') && !doc.querySelector('#pppUserName')) {
        return [];
      }
      var uInp = doc.querySelector('input[name="pppUserName"], #pppUserName');
      var pInp = doc.querySelector('input[name="pppPassword"], #pppPassword');
      var wanSaveBtn = doc.querySelector('#btnOK, input[name="btnOK"], input[value="Save"]');

      if (!doc._ftcWanStepListenersBound) {
        doc._ftcWanStepListenersBound = true;
        if (uInp && typeof uInp.addEventListener === 'function') {
          uInp.addEventListener('input', triggerRefresh);
          uInp.addEventListener('change', triggerRefresh);
        }
        if (pInp && typeof pInp.addEventListener === 'function') {
          pInp.addEventListener('input', triggerRefresh);
          pInp.addEventListener('change', triggerRefresh);
        }
        if (wanSaveBtn && typeof wanSaveBtn.addEventListener === 'function') {
          wanSaveBtn.addEventListener('click', function () {
            var curU = uInp ? (uInp.value || '').trim() : '';
            var curP = pInp ? (pInp.value || '').trim() : '';
            if (curU === 'sgfdl-210208-218' && curP === 'fpt12345') {
              doc._ftcWanSaved = true;
              try {
                if (window.top) window.top._hv2WanStep2Saved = true;
                if (window.parent && window.parent.parent) window.parent.parent._hv2WanStep2Saved = true;
              } catch (_) {}
              triggerRefresh();
            }
          });
        }
      }

      var uVal = uInp ? (uInp.value || '').trim() : '';
      if (uVal !== 'sgfdl-210208-218') {
        return [{
          selector: 'input[name="pppUserName"], #pppUserName',
          text: 'Bước 9: Nhập PPPoE Username: sgfdl-210208-218',
          position: 'right',
          page: 'home_wan'
        }];
      }
      var pVal = pInp ? (pInp.value || '').trim() : '';
      if (pVal !== 'fpt12345') {
        return [{
          selector: 'input[name="pppPassword"], #pppPassword',
          text: 'Bước 10: Nhập PPPoE Password: fpt12345',
          position: 'right',
          page: 'home_wan'
        }];
      }

      var isWanPageSaved = Boolean(
        doc._ftcWanSaved ||
        doc._ftcIsSaved ||
        url.includes('save_success')
      );
      if (isWanPageSaved) {
        try {
          if (window.top) window.top._hv2WanStep2Saved = true;
          if (window.parent && window.parent.parent) window.parent.parent._hv2WanStep2Saved = true;
        } catch (_) {}
        return [];
      }

      return [{
        selector: '#btnOK, input[name="btnOK"], input[value="Save"]',
        text: 'Bước 11: Bấm nút "Save" để lưu thông tin WAN',
        position: 'top',
        page: 'home_wan'
      }];
    }

    if (phase === 'wifi') {
      if (!url.includes('wifi_basic.asp') && !doc.querySelector('input[name="ESSID"]')) {
        return [];
      }
      var s2Inp = doc.querySelector('input[name="ESSID"]');
      var p2Inp = doc.querySelector('input[name="PreSharedKey"]');
      var s5Inp = doc.querySelector('input[name="ESSID_5g"]');
      var p5Inp = doc.querySelector('input[name="PreSharedKey_5g"]');

      if (!doc._ftcWifiStepListenersBound) {
        doc._ftcWifiStepListenersBound = true;
        [s2Inp, p2Inp, s5Inp, p5Inp].forEach(function (inp) {
          if (inp && typeof inp.addEventListener === 'function') {
            inp.addEventListener('input', triggerRefresh);
            inp.addEventListener('change', triggerRefresh);
          }
        });
      }

      var s2Val = s2Inp ? (s2Inp.value || '').trim() : '';
      if (s2Val !== 'FPT Telecom') {
        return [{
          selector: 'input[name="ESSID"]',
          text: 'Bước 13: Nhập SSID 2.4G: FPT Telecom',
          position: 'right',
          page: 'wifi_basic'
        }];
      }
      var p2Val = p2Inp ? (p2Inp.value || '').trim() : '';
      if (p2Val !== 'fpt12345') {
        return [{
          selector: 'input[name="PreSharedKey"]',
          text: 'Bước 14: Nhập Password 2.4G: fpt12345',
          position: 'right',
          page: 'wifi_basic'
        }];
      }
      var s5Val = s5Inp ? (s5Inp.value || '').trim() : '';
      if (s5Val !== 'FPT Telecom') {
        return [{
          selector: 'input[name="ESSID_5g"]',
          text: 'Bước 15: Nhập SSID 5G: FPT Telecom',
          position: 'right',
          page: 'wifi_basic'
        }];
      }
      var p5Val = p5Inp ? (p5Inp.value || '').trim() : '';
      if (p5Val !== 'fpt12345') {
        return [{
          selector: 'input[name="PreSharedKey_5g"]',
          text: 'Bước 16: Nhập Password 5G: fpt12345',
          position: 'right',
          page: 'wifi_basic'
        }];
      }

      // Kiểm tra nếu đã bấm Save hoặc URL đã có save_success hoặc đã có cờ _ftcIsSaved / thông báo đã lưu
      var isWifiSaved = Boolean(
        doc._ftcWifiSaved ||
        doc._ftcIsSaved ||
        url.includes('save_success') ||
        (doc.body && (doc.body.innerText || '').includes('Saved & Synced'))
      );

      // Đính kèm listener click nút Save để chuyển ngay lập tức
      var saveBtn = doc.querySelector('input[name="SaveBtn"], .button1[value="Save"], input[value="Save"]');
      if (saveBtn && !saveBtn._ftcWifiBound && typeof saveBtn.addEventListener === 'function') {
        saveBtn._ftcWifiBound = true;
        saveBtn.addEventListener('click', function () {
          doc._ftcWifiSaved = true;
          try {
            if (window.top) window.top._ftcWifiStep2Saved = true;
            if (window.parent && window.parent.parent) window.parent.parent._ftcWifiStep2Saved = true;
            if (window.top && window.top !== window) {
              window.top.postMessage({ type: 'FTC_CANVAS_TOPOLOGY_CHANGED' }, '*');
            }
          } catch (_) {}
        });
      }

      if (isWifiSaved) {
        try {
          if (window.top) window.top._ftcWifiStep2Saved = true;
          if (window.parent && window.parent.parent) window.parent.parent._ftcWifiStep2Saved = true;
        } catch (_) {}
        return [];
      }

      return [{
        selector: 'input[name="SaveBtn"], .button1[value="Save"], input[value="Save"]',
        text: 'Bước 17: Bấm nút "Save" để lưu cấu hình Wi-Fi',
        position: 'top',
        page: 'wifi_basic'
      }];
    }

    if (phase === 'topo') {
      if (!url.includes('mesh_topo.asp') && !doc.querySelector('#topo_table_id') && !doc.querySelector('#topo_tree_div')) {
        return [];
      }
      if (!doc._ftcTopoLoadBound && doc.defaultView && typeof doc.defaultView.addEventListener === 'function') {
        doc._ftcTopoLoadBound = true;
        doc.defaultView.addEventListener('load', function () {
          setTimeout(triggerRefresh, 30);
          setTimeout(triggerRefresh, 150);
        });
      }
      doc._ftcTopoChecked = true;
      try {
        if (window.top) window.top._ftcTopoChecked = true;
        if (window.parent) window.parent._ftcTopoChecked = true;
        window.top.postMessage({ type: 'FTC_MESH_TOPO_CHECKED' }, '*');
      } catch (_) {}

      return [{
        selector: '#topo_tree_div, #MeshTopologyTip, #topo_table_id, #div_MeshTopList, #mesh_topo, svg, #chart, .main_item',
        text: 'Bước 23: Kiểm tra Sơ đồ Mesh Topology: Xác nhận Agent đã kết nối thành công với Controller',
        position: 'top',
        page: 'mesh_topo'
      }];
    }

    return [];
  };

  // Mặc định cho bài 7
  window.TOOLTIPS_AX3000HV2['LAB_AX3000HV2_07'] = window.TOOLTIPS_AX3000HV2['LAB_AX3000HV2_07_STEP1'];
})();

