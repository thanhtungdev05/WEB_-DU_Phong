/**
 * devices/ax3000c/tooltips/bai7.js — Bộ Tooltip Chuẩn Hóa Chuyên Biệt cho Bài 7:
 * Cấu hình Mesh AX3000CV2 với AX3000CV2 (FPT EasyMesh Controller + Agent)
 * 
 * Chuẩn hóa 23 bước tuần tự (Bước 1 -> Bước 23), câu chữ ngắn gọn, dứt khoát.
 * Cơ chế Live Validation Wizard: Xong bước nào ẩn bước đó, nhập sai thì đứng yên cho KTV nhập đúng.
 * Tương thích 100% với Vue Element UI Firmware 0.5.3 (Connection Type, Passphrase, Use separate SSID).
 */

if (!window.TOOLTIPS_AX3000C) window.TOOLTIPS_AX3000C = {};

(function (F) {
  // Static definitions (fallback khi không có live DOM)
  window.TOOLTIPS_AX3000C['LAB_AX3000CV2_07_STEP1'] = [
    {
      selector: 'li.el-submenu:not(.is-opened) > .el-submenu__title[data-ftc-menu="Network"]',
      text: 'Bước 4: Chọn Network',
      position: 'right',
      hideOnPage: 'network/easymesh'
    },
    {
      selector: 'li.el-submenu.is-opened li.el-submenu:not(.is-opened) > .el-submenu__title[data-ftc-menu="Wi-Fi"], [data-ftc-menu="Wi-Fi"]',
      text: 'Bước 4: Chọn Wi-Fi',
      position: 'right',
      hideOnPage: 'network/easymesh'
    },
    {
      selector: 'li.el-submenu.is-opened li.el-submenu.is-opened li.el-menu-item[data-ftc-menu="Easymesh"], [data-ftc-menu="Easymesh"]',
      text: 'Bước 4: Chọn Easymesh',
      position: 'right',
      hideOnPage: 'network/easymesh'
    },
    {
      selector: '.el-form-item[data-ftc-nhan="Enabled"] .el-switch',
      text: 'Bước 5: Bật Enabled',
      position: 'right',
      page: 'network/easymesh'
    },
    {
      selector: F.o('MeshRole'),
      text: 'Bước 6: Chọn MeshRole: Controller',
      position: 'right',
      page: 'network/easymesh'
    },
    {
      selector: F.nut('Apply'),
      text: 'Bước 7: Bấm Apply',
      position: 'top',
      page: 'network/easymesh'
    }
  ];

  window.TOOLTIPS_AX3000C['LAB_AX3000CV2_07_WAN'] = [
    {
      selector: 'li.el-submenu:not(.is-opened) > .el-submenu__title[data-ftc-menu="Network"]',
      text: 'Bước 8: Chọn Network',
      position: 'right',
      hideOnPage: 'network/wan'
    },
    {
      selector: 'li.el-submenu.is-opened li.el-submenu:not(.is-opened) > .el-submenu__title[data-ftc-menu="WAN"], [data-ftc-menu="WAN"]',
      text: 'Bước 8: Chọn WAN',
      position: 'right',
      hideOnPage: 'network/wan'
    },
    {
      selector: 'li.el-submenu.is-opened li.el-submenu.is-opened li.el-menu-item[data-ftc-menu="WAN"], [data-ftc-menu="WAN"]',
      text: 'Bước 8: Chọn WAN',
      position: 'right',
      hideOnPage: 'network/wan'
    },
    {
      selector: F.o('Connection Type') + ', ' + F.o('Protocol'),
      text: 'Bước 9: Chọn Connection Type: PPPoE',
      position: 'right',
      page: 'network/wan'
    },
    {
      selector: F.o('PPP Username') + ', ' + F.o('Username'),
      text: 'Bước 10: Nhập Username: sgfdl-123456-789',
      position: 'right',
      page: 'network/wan'
    },
    {
      selector: F.o('PPP Password') + ', ' + F.o('Password'),
      text: 'Bước 11: Nhập Password: d123456',
      position: 'right',
      page: 'network/wan'
    },
    {
      selector: F.nut('Apply'),
      text: 'Bước 12: Bấm Apply',
      position: 'top',
      page: 'network/wan'
    }
  ];

  window.TOOLTIPS_AX3000C['LAB_AX3000CV2_07_WIFI'] = [
    {
      selector: 'li.el-submenu:not(.is-opened) > .el-submenu__title[data-ftc-menu="Network"]',
      text: 'Bước 13: Chọn Network',
      position: 'right',
      hideOnPage: 'network/wifi'
    },
    {
      selector: 'li.el-submenu.is-opened li.el-submenu:not(.is-opened) > .el-submenu__title[data-ftc-menu="Wi-Fi"], [data-ftc-menu="Wi-Fi"]',
      text: 'Bước 13: Chọn Wi-Fi',
      position: 'right',
      hideOnPage: 'network/wifi'
    },
    {
      selector: 'li.el-submenu.is-opened li.el-submenu.is-opened li.el-menu-item[data-ftc-menu="Wi-Fi"], [data-ftc-menu="Wi-Fi"]',
      text: 'Bước 13: Chọn Wi-Fi',
      position: 'right',
      hideOnPage: 'network/wifi'
    },
    {
      selector: '.el-switch[data-ftc-cong-tac="Use separate SSID"], .el-switch[data-ftc-cong-tac*="separate"], .el-switch[data-ftc-cong-tac*="Separate"], .el-form-item[data-ftc-nhan*="separate SSID"] .el-switch',
      text: 'Bước 14: Tắt Use separate SSID',
      position: 'right',
      page: 'network/wifi'
    },
    {
      selector: '#pane-hostssid ' + F.o('SSID') + ', ' + F.o('SSID'),
      text: 'Bước 15: Nhập SSID: FPT Telecom',
      position: 'right',
      page: 'network/wifi'
    },
    {
      selector: '#pane-hostssid ' + F.o('Passphrase') + ', ' + F.o('Passphrase') + ', ' + F.o('Password') + ', ' + F.o('WPA Pre-Shared Key'),
      text: 'Bước 16: Nhập Password: fpt12345',
      position: 'right',
      page: 'network/wifi'
    },
    {
      selector: F.nut('Apply'),
      text: 'Bước 17: Bấm Apply',
      position: 'top',
      page: 'network/wifi'
    }
  ];

  window.TOOLTIPS_AX3000C['LAB_AX3000CV2_07_TOPO'] = [
    {
      selector: 'li.el-submenu:not(.is-opened) > .el-submenu__title[data-ftc-menu="Status"]',
      text: 'Bước 22: Chọn menu "Status"',
      position: 'right',
      hideOnPage: 'status/easymesh'
    },
    {
      selector: 'li.el-submenu.is-opened li.el-menu-item[data-ftc-menu="EasyMesh Topo"], li.el-submenu.is-opened li.el-menu-item[data-ftc-menu="Easymesh Topo"], li.el-submenu.is-opened li.el-menu-item[data-ftc-menu*="Topo"], [data-ftc-menu="EasyMesh Topo"], [data-ftc-menu="Easymesh Topo"]',
      text: 'Bước 22: Chọn menu con "EasyMesh Topo"',
      position: 'right',
      hideOnPage: 'status/easymesh'
    },
    {
      selector: '#visTopology, .vis-network, button[data-ftc-nut="refresh data"], .el-table, #topology-table, .easymesh-topo-content, .el-card__body, .el-main',
      text: 'Bước 23: Kiểm tra Sơ đồ Mesh Topology: Xác nhận Agent đã kết nối thành công với Controller',
      position: 'top',
      page: 'status/easymesh'
    }
  ];

  // Helper hàm Live Validation Wizard: Trả về DUY NHẤT 1 bước chưa hoàn tất dựa trên DOM thực tế
  window.TOOLTIPS_AX3000C.getMeshBai7LiveStep = function (doc, phase) {
    if (!doc) return [];
    const hash = (doc.location && doc.location.hash) ? doc.location.hash.toLowerCase() : '';
    const isRealBrowserDoc = Boolean(typeof doc.addEventListener === 'function');

    const triggerRefresh = function () {
      try {
        if (window.top && window.top !== window) {
          window.top.postMessage({ type: 'FTC_CANVAS_TOPOLOGY_CHANGED' }, '*');
        }
      } catch (_) {}
    };

    if (isRealBrowserDoc && !doc._ftcCv2GlobalClickBound) {
      doc._ftcCv2GlobalClickBound = true;
      doc.addEventListener('click', function () {
        setTimeout(triggerRefresh, 30);
        setTimeout(triggerRefresh, 140);
      }, true);
    }

    if (phase === 'easymesh') {
      if (!hash.includes('network/easymesh')) {
        const isNetOpen = Boolean(doc.querySelector('li.el-submenu.is-opened > .el-submenu__title[data-ftc-menu="Network"]'));
        if (!isNetOpen) {
          return [{
            selector: 'li.el-submenu:not(.is-opened) > .el-submenu__title[data-ftc-menu="Network"]',
            text: 'Bước 4: Chọn Network',
            position: 'right'
          }];
        }
        const isWifiOpen = Boolean(doc.querySelector('li.el-submenu.is-opened li.el-submenu.is-opened > .el-submenu__title[data-ftc-menu="Wi-Fi"]'));
        if (!isWifiOpen) {
          return [{
            selector: 'li.el-submenu.is-opened li.el-submenu:not(.is-opened) > .el-submenu__title[data-ftc-menu="Wi-Fi"], [data-ftc-menu="Wi-Fi"]',
            text: 'Bước 4: Chọn Wi-Fi',
            position: 'right'
          }];
        }
        return [{
          selector: 'li.el-submenu.is-opened li.el-submenu.is-opened li.el-menu-item[data-ftc-menu="Easymesh"], [data-ftc-menu="Easymesh"]',
          text: 'Bước 4: Chọn Easymesh',
          position: 'right'
        }];
      }

      // Đang ở network/easymesh: kiểm tra live giá trị
      const sw = doc.querySelector('.el-form-item[data-ftc-nhan="Enabled"] .el-switch');
      const isSwOn = Boolean(sw && (sw.classList.contains('is-checked') || (sw.querySelector('input') && sw.querySelector('input').checked)));
      const rInp = doc.querySelector('.el-form-item[data-ftc-nhan="MeshRole"] input');
      const rVal = rInp ? (rInp.value || '').trim().toLowerCase() : '';
      const roleFormItem = doc.querySelector('.el-form-item[data-ftc-nhan="MeshRole"]');
      const applyBtnMesh = doc.querySelector('.el-main button[data-ftc-nut="Apply"]');

      if (isRealBrowserDoc) {
        if (sw && !sw._ftcStep5Bound && typeof sw.addEventListener === 'function') {
          sw._ftcStep5Bound = true;
          sw.addEventListener('click', function () {
            doc._ftcCv2Step5Confirmed = true;
            setTimeout(triggerRefresh, 30);
          });
        }
        if (roleFormItem && !roleFormItem._ftcStep5ConfirmBound && typeof roleFormItem.addEventListener === 'function') {
          roleFormItem._ftcStep5ConfirmBound = true;
          roleFormItem.addEventListener('click', function () {
            doc._ftcCv2Step5Confirmed = true;
            setTimeout(triggerRefresh, 30);
          }, true);
        }
        if (rInp && !rInp._ftcStep5ConfirmBound && typeof rInp.addEventListener === 'function') {
          rInp._ftcStep5ConfirmBound = true;
          rInp.addEventListener('focus', function () {
            doc._ftcCv2Step5Confirmed = true;
            setTimeout(triggerRefresh, 30);
          });
        }
        if (applyBtnMesh && !applyBtnMesh._ftcMeshApplyBound && typeof applyBtnMesh.addEventListener === 'function') {
          applyBtnMesh._ftcMeshApplyBound = true;
          applyBtnMesh.addEventListener('click', function () {
            const curSw = doc.querySelector('.el-form-item[data-ftc-nhan="Enabled"] .el-switch');
            const curSwOn = Boolean(curSw && (curSw.classList.contains('is-checked') || (curSw.querySelector('input') && curSw.querySelector('input').checked)));
            const curRInp = doc.querySelector('.el-form-item[data-ftc-nhan="MeshRole"] input');
            const curRVal = curRInp ? (curRInp.value || '').trim().toLowerCase() : '';
            if (curSwOn && curRVal === 'controller') {
              doc._ftcCv2Step5Confirmed = true;
              doc._ftcCv2MeshSaved = true;
              try {
                if (window.top) window.top._cv2MeshStep1Saved = true;
                if (window.parent) window.parent._cv2MeshStep1Saved = true;
              } catch (_) {}
              triggerRefresh();
            }
          });
        }
      }

      if (!isSwOn || (isRealBrowserDoc && !doc._ftcCv2Step5Confirmed && rVal !== 'controller')) {
        return [{
          selector: '.el-form-item[data-ftc-nhan="Enabled"] .el-switch',
          text: 'Bước 5: Bật Enabled',
          position: 'right',
          page: 'network/easymesh'
        }];
      }

      if (rVal !== 'controller') {
        return [{
          selector: '.el-form-item[data-ftc-nhan="MeshRole"] input, .el-form-item[data-ftc-nhan="MeshRole"] .el-select',
          text: 'Bước 6: Chọn MeshRole: Controller',
          position: 'right',
          page: 'network/easymesh'
        }];
      }

      if (doc._ftcCv2MeshSaved) {
        return [];
      }

      return [{
        selector: '.el-main button[data-ftc-nut="Apply"]',
        text: 'Bước 7: Bấm Apply',
        position: 'top',
        page: 'network/easymesh'
      }];
    }

    if (phase === 'wan') {
      if (!hash.includes('network/wan')) {
        const isNetOpen = Boolean(doc.querySelector('li.el-submenu.is-opened > .el-submenu__title[data-ftc-menu="Network"]'));
        if (!isNetOpen) {
          return [{
            selector: 'li.el-submenu:not(.is-opened) > .el-submenu__title[data-ftc-menu="Network"]',
            text: 'Bước 8: Chọn Network',
            position: 'right'
          }];
        }
        const isWanOpen = Boolean(doc.querySelector('li.el-submenu.is-opened li.el-submenu.is-opened > .el-submenu__title[data-ftc-menu="WAN"]'));
        if (!isWanOpen) {
          return [{
            selector: 'li.el-submenu.is-opened li.el-submenu:not(.is-opened) > .el-submenu__title[data-ftc-menu="WAN"], [data-ftc-menu="WAN"]',
            text: 'Bước 8: Chọn WAN',
            position: 'right'
          }];
        }
        return [{
          selector: 'li.el-submenu.is-opened li.el-submenu.is-opened li.el-menu-item[data-ftc-menu="WAN"], [data-ftc-menu="WAN"]',
          text: 'Bước 8: Chọn WAN',
          position: 'right'
        }];
      }

      // Đang ở network/wan: kiểm tra live giá trị
      const protoInp = doc.querySelector('.el-form-item[data-ftc-nhan="Connection Type"] input, .el-form-item[data-ftc-nhan="Protocol"] input');
      const protoVal = protoInp ? (protoInp.value || '').trim().toUpperCase() : '';
      const protoFormItem = doc.querySelector('.el-form-item[data-ftc-nhan="Connection Type"], .el-form-item[data-ftc-nhan="Protocol"]');
      const uInp = doc.querySelector('.el-form-item[data-ftc-nhan="PPP Username"] input, .el-form-item[data-ftc-nhan="Username"] input');
      const pInp = doc.querySelector('.el-form-item[data-ftc-nhan="PPP Password"] input, .el-form-item[data-ftc-nhan="Password"] input');
      const uVal = uInp ? (uInp.value || '').trim() : '';
      const pVal = pInp ? (pInp.value || '').trim() : '';
      const applyBtnWan = doc.querySelector('.el-main button[data-ftc-nut="Apply"]');

      if (isRealBrowserDoc) {
        if (protoFormItem && !protoFormItem._ftcStep9Bound && typeof protoFormItem.addEventListener === 'function') {
          protoFormItem._ftcStep9Bound = true;
          protoFormItem.addEventListener('click', function () {
            doc._ftcCv2Step9Confirmed = true;
            setTimeout(triggerRefresh, 30);
          }, true);
        }
        [uInp, pInp].forEach(function (inp) {
          if (inp && !inp._ftcWanInputBound && typeof inp.addEventListener === 'function') {
            inp._ftcWanInputBound = true;
            inp.addEventListener('focus', function () {
              doc._ftcCv2Step9Confirmed = true;
              setTimeout(triggerRefresh, 20);
            });
            inp.addEventListener('click', function () {
              doc._ftcCv2Step9Confirmed = true;
              setTimeout(triggerRefresh, 20);
            });
            inp.addEventListener('input', triggerRefresh);
            inp.addEventListener('change', triggerRefresh);
          }
        });
        if (applyBtnWan && !applyBtnWan._ftcWanApplyBound && typeof applyBtnWan.addEventListener === 'function') {
          applyBtnWan._ftcWanApplyBound = true;
          applyBtnWan.addEventListener('click', function () {
            const curProto = protoInp ? (protoInp.value || '').trim().toUpperCase() : '';
            const curU = uInp ? (uInp.value || '').trim() : '';
            const curP = pInp ? (pInp.value || '').trim() : '';
            if (curProto === 'PPPOE' && curU === 'sgfdl-123456-789' && curP === 'd123456') {
              doc._ftcCv2Step9Confirmed = true;
              doc._ftcCv2WanSaved = true;
              try {
                if (window.top) window.top._cv2WanStep2Saved = true;
                if (window.parent) window.parent._cv2WanStep2Saved = true;
              } catch (_) {}
              triggerRefresh();
            }
          });
        }
      }

      if (protoVal !== 'PPPOE' || (isRealBrowserDoc && !doc._ftcCv2Step9Confirmed && uVal !== 'sgfdl-123456-789')) {
        return [{
          selector: '.el-form-item[data-ftc-nhan="Connection Type"] input, .el-form-item[data-ftc-nhan="Connection Type"] .el-select, .el-form-item[data-ftc-nhan="Protocol"] input',
          text: 'Bước 9: Chọn Connection Type: PPPoE',
          position: 'right',
          page: 'network/wan'
        }];
      }

      if (uVal !== 'sgfdl-123456-789') {
        return [{
          selector: '.el-form-item[data-ftc-nhan="PPP Username"] input, .el-form-item[data-ftc-nhan="Username"] input',
          text: 'Bước 10: Nhập Username: sgfdl-123456-789',
          position: 'right',
          page: 'network/wan'
        }];
      }

      if (pVal !== 'd123456') {
        return [{
          selector: '.el-form-item[data-ftc-nhan="PPP Password"] input, .el-form-item[data-ftc-nhan="Password"] input',
          text: 'Bước 11: Nhập Password: d123456',
          position: 'right',
          page: 'network/wan'
        }];
      }

      if (doc._ftcCv2WanSaved) {
        return [];
      }

      return [{
        selector: '.el-main button[data-ftc-nut="Apply"]',
        text: 'Bước 12: Bấm Apply',
        position: 'top',
        page: 'network/wan'
      }];
    }

    if (phase === 'wifi') {
      if (!hash.includes('network/wifi')) {
        const isNetOpen = Boolean(doc.querySelector('li.el-submenu.is-opened > .el-submenu__title[data-ftc-menu="Network"]'));
        if (!isNetOpen) {
          return [{
            selector: 'li.el-submenu:not(.is-opened) > .el-submenu__title[data-ftc-menu="Network"]',
            text: 'Bước 13: Chọn Network',
            position: 'right'
          }];
        }
        const isWifiOpen = Boolean(doc.querySelector('li.el-submenu.is-opened li.el-submenu.is-opened > .el-submenu__title[data-ftc-menu="Wi-Fi"]'));
        if (!isWifiOpen) {
          return [{
            selector: 'li.el-submenu.is-opened li.el-submenu:not(.is-opened) > .el-submenu__title[data-ftc-menu="Wi-Fi"], [data-ftc-menu="Wi-Fi"]',
            text: 'Bước 13: Chọn Wi-Fi',
            position: 'right'
          }];
        }
        return [{
          selector: 'li.el-submenu.is-opened li.el-submenu.is-opened li.el-menu-item[data-ftc-menu="Wi-Fi"], [data-ftc-menu="Wi-Fi"]',
          text: 'Bước 13: Chọn Wi-Fi',
          position: 'right'
        }];
      }

      // Đang ở network/wifi: kiểm tra live giá trị
      const sepSw = doc.querySelector('.el-switch[data-ftc-cong-tac="Use separate SSID"], .el-switch[data-ftc-cong-tac*="separate"], .el-switch[data-ftc-cong-tac*="Separate"], .el-form-item[data-ftc-nhan*="separate SSID"] .el-switch');
      const isSepOn = Boolean(sepSw && (sepSw.classList.contains('is-checked') || (sepSw.querySelector('input') && sepSw.querySelector('input').checked)));
      const sInp = doc.querySelector('#pane-hostssid .el-form-item[data-ftc-nhan="SSID"] input:not([type="checkbox"]):not([type="radio"]), .el-form-item[data-ftc-nhan="SSID"] input:not([type="checkbox"]):not([type="radio"])');
      const pwInp = doc.querySelector('#pane-hostssid .el-form-item[data-ftc-nhan="Passphrase"] input, .el-form-item[data-ftc-nhan="Passphrase"] input, .el-form-item[data-ftc-nhan="Password"] input, .el-form-item[data-ftc-nhan="WPA Pre-Shared Key"] input');
      const sVal = sInp ? (sInp.value || '').trim() : '';
      const pwVal = pwInp ? (pwInp.value || '').trim() : '';

      if (isRealBrowserDoc) {
        if (sepSw && !sepSw._ftcStep14Bound && typeof sepSw.addEventListener === 'function') {
          sepSw._ftcStep14Bound = true;
          sepSw.addEventListener('click', function () {
            doc._ftcCv2Step14Confirmed = true;
            setTimeout(triggerRefresh, 30);
          });
        }
        [sInp, pwInp].forEach(function (inp) {
          if (inp && !inp._ftcWifiInputBound && typeof inp.addEventListener === 'function') {
            inp._ftcWifiInputBound = true;
            inp.addEventListener('focus', function () {
              doc._ftcCv2Step14Confirmed = true;
              setTimeout(triggerRefresh, 20);
            });
            inp.addEventListener('click', function () {
              doc._ftcCv2Step14Confirmed = true;
              setTimeout(triggerRefresh, 20);
            });
            inp.addEventListener('input', triggerRefresh);
            inp.addEventListener('change', triggerRefresh);
          }
        });
      }

      if (isSepOn || (isRealBrowserDoc && !doc._ftcCv2Step14Confirmed && sVal !== 'FPT Telecom')) {
        return [{
          selector: '.el-switch[data-ftc-cong-tac="Use separate SSID"], .el-switch[data-ftc-cong-tac*="separate"], .el-switch[data-ftc-cong-tac*="Separate"], .el-form-item[data-ftc-nhan*="separate SSID"] .el-switch',
          text: 'Bước 14: Tắt Use separate SSID để gộp sóng 2.4G & 5G',
          position: 'right',
          page: 'network/wifi'
        }];
      }

      if (sVal !== 'FPT Telecom') {
        return [{
          selector: '#pane-hostssid .el-form-item[data-ftc-nhan="SSID"] input:not([type="checkbox"]):not([type="radio"]), .el-form-item[data-ftc-nhan="SSID"] input:not([type="checkbox"]):not([type="radio"])',
          text: 'Bước 15: Nhập SSID: FPT Telecom',
          position: 'right',
          page: 'network/wifi'
        }];
      }

      if (pwVal !== 'fpt12345') {
        return [{
          selector: '#pane-hostssid .el-form-item[data-ftc-nhan="Passphrase"] input, .el-form-item[data-ftc-nhan="Passphrase"] input, .el-form-item[data-ftc-nhan="Password"] input',
          text: 'Bước 16: Nhập Password: fpt12345',
          position: 'right',
          page: 'network/wifi'
        }];
      }

      // Đính kèm listener click nút Apply để chuyển bước mượt mà
      const applyBtn = doc.querySelector('.el-main button[data-ftc-nut="Apply"]');
      if (applyBtn && !applyBtn._ftcWifiBound && typeof applyBtn.addEventListener === 'function') {
        applyBtn._ftcWifiBound = true;
        applyBtn.addEventListener('click', function () {
          doc._ftcWifiSaved = true;
          try {
            if (window.top) window.top._ftcWifiStep2Saved = true;
            if (window.parent) window.parent._ftcWifiStep2Saved = true;
            if (window.top && window.top !== window) {
              window.top.postMessage({ type: 'FTC_CANVAS_TOPOLOGY_CHANGED' }, '*');
            }
          } catch (_) {}
        });
      }

      if (doc._ftcWifiSaved) {
        return [];
      }

      return [{
        selector: '.el-main button[data-ftc-nut="Apply"]',
        text: 'Bước 17: Bấm Apply',
        position: 'top',
        page: 'network/wifi'
      }];
    }

    if (phase === 'topo') {
      if (!hash.includes('status/easymesh') && !hash.includes('status/easymeshtopo')) {
        const isStatusOpen = Boolean(doc.querySelector('li.el-submenu.is-opened > .el-submenu__title[data-ftc-menu="Status"]'));
        if (!isStatusOpen) {
          return [{
            selector: 'li.el-submenu:not(.is-opened) > .el-submenu__title[data-ftc-menu="Status"]',
            text: 'Bước 22: Chọn menu "Status"',
            position: 'right'
          }];
        }
        return [{
          selector: 'li.el-submenu.is-opened li.el-menu-item[data-ftc-menu="EasyMesh Topo"], li.el-submenu.is-opened li.el-menu-item[data-ftc-menu="Easymesh Topo"], li.el-submenu.is-opened li.el-menu-item[data-ftc-menu*="Topo"], [data-ftc-menu="EasyMesh Topo"], [data-ftc-menu="Easymesh Topo"]',
          text: 'Bước 22: Chọn menu con "EasyMesh Topo"',
          position: 'right'
        }];
      }

      doc._ftcTopoChecked = true;
      try {
        if (window.top) window.top._ftcTopoChecked = true;
        if (window.parent) window.parent._ftcTopoChecked = true;
        window.top.postMessage({ type: 'FTC_MESH_TOPO_CHECKED' }, '*');
      } catch (_) {}

      return [{
        selector: '#visTopology, .vis-network, button[data-ftc-nut="refresh data"], .el-table, #topology-table, .easymesh-topo-content, .el-card__body, .el-main',
        text: 'Bước 23: Kiểm tra Sơ đồ Mesh Topology: Xác nhận Agent đã kết nối thành công với Controller',
        position: 'top',
        page: 'status/easymesh'
      }];
    }

    return [];
  };

  // Mặc định cho bài 7
  window.TOOLTIPS_AX3000C['LAB_AX3000CV2_07'] = window.TOOLTIPS_AX3000C['LAB_AX3000CV2_07_STEP1'];
})(window.FTC_AX3000C || {
  o: function (nhan) { return '.el-form-item[data-ftc-nhan="' + nhan + '"] input'; },
  nut: function (chu) { return '.el-main button[data-ftc-nut="' + chu + '"]'; }
});
