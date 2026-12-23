/**
 * devices/ax3000s/tooltips/bai7.js — Bộ Tooltip Chuẩn Hóa Chuyên Biệt cho Bài 7:
 * Cấu hình Mesh ONT AX3000S với AP AX3000S
 *
 * Chuẩn hóa 28 bước tuần tự liền mạch (Bước 1 -> Bước 28), không nhảy cóc, không trùng số:
 * - Bước 1 -> 3: Kéo ONT AX3000S + AP AX3000S lên Canvas & mở Web GUI ONT AX3000S
 * - Bước 4 -> 7: Cấu hình Mesh Controller (WLAN >> Mesh)
 * - Bước 8 -> 13: Cấu hình WAN PPPoE (Network >> WAN Configuration >> Add >> PPPoE >> User/Pass >> Save)
 * - Bước 14 -> 17: Cấu hình Wi-Fi 2.4G (WLAN >> WLAN 2.4G >> Basic Settings)
 * - Bước 18 -> 21: Cấu hình Wi-Fi 5G (WLAN >> WLAN 5G >> Basic Settings)
 * - Bước 22 -> 25: Quay lại Sơ đồ Canvas & đấu nối cáp mạng LAN 1 (ONT AX3000S) ➔ LAN 1 (AP AX3000S)
 * - Bước 26 -> 28: Mở lại ONT AX3000S kiểm tra MESH Topology (WLAN >> Mesh) & Nộp bài chấm điểm
 */

if (!window.TOOLTIPS_AX3000S) window.TOOLTIPS_AX3000S = {};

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

  // Static definitions (fallback khi không có live DOM)
  window.TOOLTIPS_AX3000S['LAB_AX3000S_07_STEP1'] = [
    {
      selector: "#Sky_WLAN li, #Sky_WLAN span, #Sky_WLAN, #nav-layer1 a[href*='/wlan'] li, a[href*='/wlan']",
      text: 'Bước 4: Chọn menu "WLAN" trên thanh điều hướng',
      position: 'bottom',
      hideOnPage: 'wlanMesh'
    },
    {
      selector: "#layer2-leaf-wlanmesh .dt, #Sky_Mesh .dt, #Sky_Mesh, #layer2-leaf-wlanmesh, a[href*='/wlanmesh']",
      text: 'Bước 4: Chọn menu con "Mesh"',
      position: 'right',
      hideOnPage: 'wlanMesh'
    },
    {
      selector: 'label[for="Frm_MapEnableOn"], #Frm_MapEnableOn',
      text: 'Bước 5: Bật Mesh Enable',
      position: 'right',
      page: 'wlanMesh'
    },
    {
      selector: '#Frm_DeviceRole, select[name="Frm_DeviceRole"]',
      text: 'Bước 6: Chọn Role: Controller',
      position: 'right',
      page: 'wlanMesh'
    },
    {
      selector: '#btn_mesh_ok, button[name="btn_mesh_ok"]',
      text: 'Bước 7: Bấm nút "Save & Apply" để lưu cấu hình Mesh Controller',
      position: 'top',
      page: 'wlanMesh'
    }
  ];

  window.TOOLTIPS_AX3000S['LAB_AX3000S_07_WAN'] = [
    {
      selector: "#Sky_Network li, #Sky_Network span, #Sky_Network, #nav-layer1 a[href*='/network'] li, a[href*='/network']",
      text: 'Bước 8: Chọn menu "Network" trên thanh điều hướng',
      position: 'bottom',
      hideOnPage: 'wancfg'
    },
    {
      selector: "#layer2-leaf-wancfg .dt, #Sky_WAN_Configuration .dt, #Sky_WAN_Configuration, #layer2-leaf-wancfg, a[href*='/wancfg']",
      text: 'Bước 8: Chọn menu con "WAN Configuration"',
      position: 'right',
      hideOnPage: 'wancfg'
    },
    {
      selector: '#btn_add',
      text: 'Bước 9: Bấm nút "Add" để thêm kết nối WAN',
      position: 'bottom',
      page: 'wancfg'
    },
    {
      selector: 'label.skradio-text[for="ipprotopppoe"], #pppoeMode, label[for="ipprotopppoe"], input[value="pppoe"]',
      text: 'Bước 10: Chọn chế độ kết nối: PPPoE',
      position: 'right',
      page: 'wancfg'
    },
    {
      selector: '#userName, input[name="userName"]',
      text: 'Bước 11: Nhập PPPoE Username: sgfdl-123456-789',
      position: 'right',
      page: 'wancfg'
    },
    {
      selector: '#uPsd, input[name="uPsd"]',
      text: 'Bước 12: Nhập PPPoE Password: d123456',
      position: 'right',
      page: 'wancfg'
    },
    {
      selector: '#Sky_Apply, #btn_wan_ok',
      text: 'Bước 13: Bấm nút "Save & Apply" để lưu thông tin WAN',
      position: 'top',
      page: 'wancfg'
    }
  ];

  window.TOOLTIPS_AX3000S['LAB_AX3000S_07_WIFI'] = [
    {
      selector: "#Sky_WLAN li, #Sky_WLAN span, #Sky_WLAN, #nav-layer1 a[href*='/wlan'] li, a[href*='/wlan']",
      text: 'Bước 14: Chọn menu "WLAN" trên thanh điều hướng',
      position: 'bottom',
      hideOnPage: 'wlanBasicSetting2g|wlanBasicSetting5g'
    },
    {
      selector: '#Txt_SSID, input[name="Txt_SSID"]',
      text: 'Bước 15: Nhập SSID 2.4G: FPT Telecom',
      position: 'right',
      page: 'wlanBasicSetting2g'
    },
    {
      selector: '#Pwd_WpaPsk, input[name="Pwd_WpaPsk"]',
      text: 'Bước 16: Nhập Password 2.4G: fpt12345',
      position: 'right',
      page: 'wlanBasicSetting2g'
    },
    {
      selector: '#button_apply',
      text: 'Bước 17: Bấm nút "Save & Apply" để lưu cấu hình Wi-Fi 2.4G',
      position: 'top',
      page: 'wlanBasicSetting2g'
    },
    {
      selector: '#layer2-leaf-wlanaband > .dt, #layer2-leaf-wlanaband',
      text: 'Bước 18: Chọn mục "WLAN 5G" ở menu trái',
      position: 'right',
      page: 'wlanBasicSetting2g'
    },
    {
      selector: '#Txt_SSID, input[name="Txt_SSID"]',
      text: 'Bước 19: Nhập SSID 5G: FPT Telecom',
      position: 'right',
      page: 'wlanBasicSetting5g'
    },
    {
      selector: '#Pwd_WpaPsk, input[name="Pwd_WpaPsk"]',
      text: 'Bước 20: Nhập Password 5G: fpt12345',
      position: 'right',
      page: 'wlanBasicSetting5g'
    },
    {
      selector: '#button_apply',
      text: 'Bước 21: Bấm nút "Save & Apply" để lưu cấu hình Wi-Fi 5G',
      position: 'top',
      page: 'wlanBasicSetting5g'
    }
  ];

  window.TOOLTIPS_AX3000S['LAB_AX3000S_07_TOPO'] = [
    {
      selector: "#Sky_WLAN li, #Sky_WLAN span, #Sky_WLAN, #nav-layer1 a[href*='/wlan'] li, a[href*='/wlan']",
      text: 'Bước 26: Chọn menu "WLAN" trên thanh điều hướng',
      position: 'bottom',
      hideOnPage: 'wlanMesh'
    },
    {
      selector: "#layer2-leaf-wlanmesh .dt, #Sky_Mesh .dt, #Sky_Mesh, #layer2-leaf-wlanmesh, a[href*='/wlanmesh']",
      text: 'Bước 26: Chọn menu con "Mesh" để kiểm tra Topology',
      position: 'right',
      hideOnPage: 'wlanMesh'
    },
    {
      selector: '#toposhow_mode, #toposhow, .jOrgChart',
      text: 'Bước 27: Kiểm tra MESH Topology: Xác nhận Agent đã kết nối thành công với Controller',
      position: 'top',
      page: 'wlanMesh'
    }
  ];

  window.TOOLTIPS_AX3000S['LAB_AX3000S_07'] = window.TOOLTIPS_AX3000S['LAB_AX3000S_07_STEP1'];
  window.TOOLTIPS_AX3000S['LAB_AX3000S_07_AP'] = [
    {
      selector: '.btn-back-canvas-embed, #topmenu, #maincontent',
      text: 'Thiết bị phụ AP AX3000S mặc định hỗ trợ Mesh Agent (Auto). Bấm "⬅ Quay lại Sơ đồ Canvas" để tiếp tục cấu hình ONT AX3000S!',
      position: 'bottom'
    }
  ];

  window.TOOLTIPS_AX3000S.getMeshBai7LiveStep = function (doc, phase) {
    if (!doc) return null;

    if (!doc._ftcAx3000sGlobalBound && typeof doc.addEventListener === 'function') {
      doc._ftcAx3000sGlobalBound = true;
      const scheduleBurst = function () {
        setTimeout(triggerGuideRefresh, 25);
        setTimeout(triggerGuideRefresh, 140);
        setTimeout(triggerGuideRefresh, 320);
      };
      doc.addEventListener('click', scheduleBurst, true);
      doc.addEventListener('change', scheduleBurst, true);
      doc.addEventListener('input', function () {
        setTimeout(triggerGuideRefresh, 20);
      }, true);
    }

    const docWin = doc.defaultView || doc.parentWindow || null;
    const curView = String((docWin && docWin.oldpath) || '').trim();
    const loc = doc.location
      ? ((doc.location.href || '') + ' ' + (doc.location.hash || '') + ' ' + (doc.location.pathname || ''))
      : '';

    // ==========================================
    // PHASE 1: MESH SETTING (Controller) — Bước 4..7
    // ==========================================
    if (phase === 'mesh') {
      const isMeshPage = curView === 'wlanMesh'
        || loc.includes('wlanMesh')
        || loc.includes('wlanmesh')
        || Boolean(doc.getElementById('btn_mesh_ok') || doc.getElementById('Frm_MapEnableOn'));

      if (!isMeshPage) {
        const wlanUl = doc.getElementById('layer2-ul-wlan');
        const meshSub = doc.querySelector("#layer2-leaf-wlanmesh .dt, #Sky_Mesh .dt, #Sky_Mesh, #layer2-leaf-wlanmesh, a[href*='/wlanmesh'], a[href*='wlanMesh']");
        if (meshSub && isElVisible(meshSub) && (!wlanUl || wlanUl.style.display !== 'none')) {
          return [{
            selector: "#layer2-leaf-wlanmesh .dt, #Sky_Mesh .dt, #Sky_Mesh, #layer2-leaf-wlanmesh, a[href*='/wlanmesh'], a[href*='wlanMesh']",
            text: 'Bước 4: Chọn menu con "Mesh"',
            position: 'right'
          }];
        }
        return [{
          selector: "#Sky_WLAN li, #Sky_WLAN span, #Sky_WLAN, #nav-layer1 a[href*='/wlan'] li, #nav-layer1 a[href*='/wlan'] span, a[href*='/wlan']",
          text: 'Bước 4: Chọn menu "WLAN" trên thanh điều hướng',
          position: 'bottom'
        }];
      }

      const enChk = doc.querySelector('#Frm_MapEnableOn, input[name="Frm_MapEnableOn"]');
      const roleSel = doc.querySelector('#Frm_DeviceRole, select[name="Frm_DeviceRole"]');
      const saveBtn = doc.querySelector('#btn_mesh_ok, button[name="btn_mesh_ok"]');

      if (saveBtn && !saveBtn._ftcMeshSaveBound && typeof saveBtn.addEventListener === 'function') {
        saveBtn._ftcMeshSaveBound = true;
        saveBtn.addEventListener('click', function () {
          const curEn = doc.querySelector('#Frm_MapEnableOn, input[name="Frm_MapEnableOn"]');
          const curRole = doc.querySelector('#Frm_DeviceRole, select[name="Frm_DeviceRole"]');
          const enOk = curEn ? Boolean(curEn.checked) : true;
          const roleOk = curRole ? String(curRole.value || '').trim() === '1' : true;
          if (enOk && roleOk) {
            window._sMeshStep1Saved = true;
            try {
              if (window.top) window.top._sMeshStep1Saved = true;
              if (window.parent) window.parent._sMeshStep1Saved = true;
            } catch (_) {}
            triggerGuideRefresh();
          }
        });
      }

      const isEnabled = enChk ? Boolean(enChk.checked) : false;
      if (!isEnabled) {
        return [{
          selector: 'label[for="Frm_MapEnableOn"], #Frm_MapEnableOn',
          text: 'Bước 5: Bật Mesh Enable',
          position: 'right'
        }];
      }

      const roleVal = roleSel ? String(roleSel.value || '').trim() : '';
      if (roleVal !== '1') {
        return [{
          selector: '#Frm_DeviceRole, select[name="Frm_DeviceRole"]',
          text: 'Bước 6: Chọn Role: Controller',
          position: 'right'
        }];
      }

      return [{
        selector: '#btn_mesh_ok, button[name="btn_mesh_ok"]',
        text: 'Bước 7: Bấm nút "Save & Apply" để lưu cấu hình Mesh Controller',
        position: 'top'
      }];
    }

    // ==========================================
    // PHASE 2: WAN PPPoE (sgfdl-123456-789 / d123456) — Bước 8..13
    // ==========================================
    if (phase === 'wan') {
      const isWanPage = curView === 'wancfg'
        || loc.includes('wancfg')
        || Boolean(doc.getElementById('Sky_Apply') || doc.getElementById('userName') || doc.getElementById('wanindex'));

      if (!isWanPage) {
        const netUl = doc.getElementById('layer2-ul-network');
        const wanSub = doc.querySelector("#layer2-leaf-wancfg .dt, #Sky_WAN_Configuration .dt, #Sky_WAN_Configuration, #layer2-leaf-wancfg, a[href*='/wancfg'], a[href*='wancfg']");
        if (wanSub && isElVisible(wanSub) && (!netUl || netUl.style.display !== 'none')) {
          return [{
            selector: "#layer2-leaf-wancfg .dt, #Sky_WAN_Configuration .dt, #Sky_WAN_Configuration, #layer2-leaf-wancfg, a[href*='/wancfg'], a[href*='wancfg']",
            text: 'Bước 8: Chọn menu con "WAN Configuration"',
            position: 'right'
          }];
        }
        return [{
          selector: "#Sky_Network li, #Sky_Network span, #Sky_Network, #nav-layer1 a[href*='/network'] li, #nav-layer1 a[href*='/network'] span, a[href*='/network']",
          text: 'Bước 8: Chọn menu "Network" trên thanh điều hướng',
          position: 'bottom'
        }];
      }

      const wanIndex = doc.getElementById('wanindex');
      const wanForm = doc.getElementById('wanform');
      const isWanFormOpen = Boolean(wanForm && wanForm.style && wanForm.style.display !== 'none');

      if (wanIndex && !isWanFormOpen) {
        const entryList = doc.getElementById('wan_entry_list');
        if (wanIndex.style && wanIndex.style.display === 'none' && entryList && entryList.children && entryList.children.length > 0) {
          wanIndex.style.display = 'block';
        }
        const addBtn = doc.getElementById('btn_add');
        if (addBtn) {
          return [{
            selector: '#btn_add',
            text: 'Bước 9: Bấm nút "Add" để thêm kết nối WAN',
            position: 'bottom'
          }];
        }
      }

      const pppRadio = doc.querySelector('#ipprotopppoe, input[name="ipproto"][value="pppoe"]');
      if (pppRadio && !pppRadio.checked) {
        return [{
          selector: 'label.skradio-text[for="ipprotopppoe"], #pppoeMode, label[for="ipprotopppoe"], input[value="pppoe"]',
          text: 'Bước 10: Chọn chế độ kết nối: PPPoE',
          position: 'right'
        }];
      }

      const uInp = doc.querySelector('#userName, input[name="userName"]');
      const pInp = doc.querySelector('#uPsd, input[name="uPsd"]');
      const saveWanBtn = doc.querySelector('#Sky_Apply, #btn_wan_ok');

      if (saveWanBtn && !saveWanBtn._ftcWanSaveBound && typeof saveWanBtn.addEventListener === 'function') {
        saveWanBtn._ftcWanSaveBound = true;
        saveWanBtn.addEventListener('click', function () {
          const curPpp = doc.querySelector('#ipprotopppoe, input[name="ipproto"][value="pppoe"]');
          const curU = doc.querySelector('#userName, input[name="userName"]');
          const curP = doc.querySelector('#uPsd, input[name="uPsd"]');
          const protoOk = curPpp ? Boolean(curPpp.checked) : true;
          const uOk = curU && String(curU.value || '').trim() === 'sgfdl-123456-789';
          const pOk = curP && String(curP.value || '').trim() === 'd123456';
          if (protoOk && uOk && pOk) {
            window._sWanStep2Saved = true;
            try {
              if (window.top) window.top._sWanStep2Saved = true;
              if (window.parent) window.parent._sWanStep2Saved = true;
            } catch (_) {}
            triggerGuideRefresh();
          }
        });
      }

      const uVal = uInp ? String(uInp.value || '').trim() : '';
      const pVal = pInp ? String(pInp.value || '').trim() : '';

      if (uVal !== 'sgfdl-123456-789') {
        return [{
          selector: '#userName, input[name="userName"]',
          text: 'Bước 11: Nhập PPPoE Username: sgfdl-123456-789',
          position: 'right'
        }];
      }

      if (pVal !== 'd123456') {
        return [{
          selector: '#uPsd, input[name="uPsd"]',
          text: 'Bước 12: Nhập PPPoE Password: d123456',
          position: 'right'
        }];
      }

      return [{
        selector: '#Sky_Apply, #btn_wan_ok',
        text: 'Bước 13: Bấm nút "Save & Apply" để lưu thông tin WAN',
        position: 'top'
      }];
    }

    // ==========================================
    // PHASE 3: WI-FI 2.4G (Bước 14..17) & WI-FI 5G (Bước 18..21)
    // ==========================================
    if (phase === 'wifi') {
      const has5gMarker = Boolean(doc.getElementById('11n_BandWidth5G') || doc.getElementById('11n_DFSEnable'));
      const hasTxtSsid = Boolean(doc.getElementById('Txt_SSID'));
      const is5gPage = curView === 'wlanBasicSetting5g'
        || loc.includes('wlanBasicSetting5g')
        || (hasTxtSsid && (has5gMarker || loc.includes('5g')));
      const is2gPage = !is5gPage && (
        curView === 'wlanBasicSetting2g'
        || loc.includes('wlanBasicSetting2g')
        || hasTxtSsid
      );

      const wifi2gDone = Boolean(window._sWifi2gSaved || (window.top && window.top._sWifi2gSaved));

      // --- 3A: Cấu hình băng tần 2.4G (Bước 14..17) ---
      if (!wifi2gDone) {
        if (!is2gPage) {
          const wlanUl = doc.getElementById('layer2-ul-wlan');
          if (wlanUl && wlanUl.style.display !== 'none') {
            const l3_2g = doc.querySelector('#layer2-leaf-wlangband .layer3-menu');
            const link2g = doc.querySelector("#layer2-leaf-wlangband a[href*='wlanBasicSetting2g'] li, a[href*='wlanBasicSetting2g']");
            if (l3_2g && isElVisible(l3_2g) && link2g) {
              return [{
                selector: "#layer2-leaf-wlangband a[href*='wlanBasicSetting2g'] li, a[href*='wlanBasicSetting2g']",
                text: 'Bước 14: Chọn menu con "Basic Settings" (2.4G)',
                position: 'right'
              }];
            }
            const folder2g = doc.querySelector('#layer2-leaf-wlangband > .dt, #layer2-leaf-wlangband');
            if (folder2g && isElVisible(folder2g)) {
              return [{
                selector: '#layer2-leaf-wlangband > .dt, #layer2-leaf-wlangband',
                text: 'Bước 14: Chọn mục "WLAN 2.4G" ở menu trái',
                position: 'right'
              }];
            }
          }
          return [{
            selector: "#Sky_WLAN li, #Sky_WLAN span, #Sky_WLAN, #nav-layer1 a[href*='/wlan'] li, #nav-layer1 a[href*='/wlan'] span, a[href*='/wlan']",
            text: 'Bước 14: Chọn menu "WLAN" trên thanh điều hướng',
            position: 'bottom'
          }];
        }

        const ssidInp2g = doc.querySelector('#Txt_SSID, input[name="Txt_SSID"]');
        const passInp2g = doc.querySelector('#Pwd_WpaPsk, input[name="Pwd_WpaPsk"]');
        const saveBtn2g = doc.querySelector('#button_apply');

        if (saveBtn2g && !saveBtn2g._ftcWifi2gSaveBound && typeof saveBtn2g.addEventListener === 'function') {
          saveBtn2g._ftcWifi2gSaveBound = true;
          saveBtn2g.addEventListener('click', function () {
            const curS = doc.querySelector('#Txt_SSID, input[name="Txt_SSID"]');
            const curP = doc.querySelector('#Pwd_WpaPsk, input[name="Pwd_WpaPsk"]');
            if (curS && String(curS.value || '').trim() === 'FPT Telecom' && curP && String(curP.value || '').trim() === 'fpt12345') {
              window._sWifi2gSaved = true;
              try {
                if (window.top) window.top._sWifi2gSaved = true;
                if (window.parent) window.parent._sWifi2gSaved = true;
              } catch (_) {}
              triggerGuideRefresh();
            }
          });
        }

        const sVal2g = ssidInp2g ? String(ssidInp2g.value || '').trim() : '';
        const pVal2g = passInp2g ? String(passInp2g.value || '').trim() : '';

        if (sVal2g !== 'FPT Telecom') {
          return [{
            selector: '#Txt_SSID, input[name="Txt_SSID"]',
            text: 'Bước 15: Nhập SSID 2.4G: FPT Telecom',
            position: 'right'
          }];
        }

        if (pVal2g !== 'fpt12345') {
          return [{
            selector: '#Pwd_WpaPsk, input[name="Pwd_WpaPsk"]',
            text: 'Bước 16: Nhập Password 2.4G: fpt12345',
            position: 'right'
          }];
        }

        return [{
          selector: '#button_apply',
          text: 'Bước 17: Bấm nút "Save & Apply" để lưu cấu hình Wi-Fi 2.4G',
          position: 'top'
        }];
      }

      // --- 3B: Cấu hình băng tần 5G (Bước 18..21) ---
      if (!is5gPage) {
        const wlanUl = doc.getElementById('layer2-ul-wlan');
        if (wlanUl && wlanUl.style.display !== 'none') {
          const l3_5g = doc.querySelector('#layer2-leaf-wlanaband .layer3-menu');
          const link5g = doc.querySelector("#layer2-leaf-wlanaband a[href*='wlanBasicSetting5g'] li, a[href*='wlanBasicSetting5g']");
          if (l3_5g && isElVisible(l3_5g) && link5g) {
            return [{
              selector: "#layer2-leaf-wlanaband a[href*='wlanBasicSetting5g'] li, a[href*='wlanBasicSetting5g']",
              text: 'Bước 18: Chọn menu con "Basic Settings" (5G)',
              position: 'right'
            }];
          }
          const folder5g = doc.querySelector("#layer2-leaf-wlanaband > .dt, #layer2-leaf-wlanaband, a[href*='wlanBasicSetting5g']");
          if (folder5g && isElVisible(folder5g)) {
            return [{
              selector: "#layer2-leaf-wlanaband > .dt, #layer2-leaf-wlanaband, a[href*='wlanBasicSetting5g']",
              text: 'Bước 18: Chọn mục "WLAN 5G" ở menu trái',
              position: 'right'
            }];
          }
        }
        return [{
          selector: "#Sky_WLAN li, #Sky_WLAN span, #Sky_WLAN, #nav-layer1 a[href*='/wlan'] li, #nav-layer1 a[href*='/wlan'] span, a[href*='/wlan']",
          text: 'Bước 18: Chọn menu "WLAN" trên thanh điều hướng',
          position: 'bottom'
        }];
      }

      const ssidInp5g = doc.querySelector('#Txt_SSID, input[name="Txt_SSID"]');
      const passInp5g = doc.querySelector('#Pwd_WpaPsk, input[name="Pwd_WpaPsk"]');
      const saveBtn5g = doc.querySelector('#button_apply');

      if (saveBtn5g && !saveBtn5g._ftcWifi5gSaveBound && typeof saveBtn5g.addEventListener === 'function') {
        saveBtn5g._ftcWifi5gSaveBound = true;
        saveBtn5g.addEventListener('click', function () {
          const curS = doc.querySelector('#Txt_SSID, input[name="Txt_SSID"]');
          const curP = doc.querySelector('#Pwd_WpaPsk, input[name="Pwd_WpaPsk"]');
          if (curS && String(curS.value || '').trim() === 'FPT Telecom' && curP && String(curP.value || '').trim() === 'fpt12345') {
            window._sWifi5gSaved = true;
            window._ftcWifiStep2Saved = true;
            try {
              if (window.top) {
                window.top._sWifi5gSaved = true;
                window.top._ftcWifiStep2Saved = true;
              }
              if (window.parent) {
                window.parent._sWifi5gSaved = true;
                window.parent._ftcWifiStep2Saved = true;
              }
            } catch (_) {}
            triggerGuideRefresh();
          }
        });
      }

      const sVal5g = ssidInp5g ? String(ssidInp5g.value || '').trim() : '';
      const pVal5g = passInp5g ? String(passInp5g.value || '').trim() : '';

      if (sVal5g !== 'FPT Telecom') {
        return [{
          selector: '#Txt_SSID, input[name="Txt_SSID"]',
          text: 'Bước 19: Nhập SSID 5G: FPT Telecom',
          position: 'right'
        }];
      }

      if (pVal5g !== 'fpt12345') {
        return [{
          selector: '#Pwd_WpaPsk, input[name="Pwd_WpaPsk"]',
          text: 'Bước 20: Nhập Password 5G: fpt12345',
          position: 'right'
        }];
      }

      return [{
        selector: '#button_apply',
        text: 'Bước 21: Bấm nút "Save & Apply" để lưu cấu hình Wi-Fi 5G',
        position: 'top'
      }];
    }

    // ==========================================
    // PHASE 4: CHECK TOPOLOGY MESH — Bước 26..27
    // ==========================================
    if (phase === 'topo') {
      const isMeshPage = curView === 'wlanMesh'
        || loc.includes('wlanMesh')
        || loc.includes('wlanmesh')
        || Boolean(doc.getElementById('toposhow') || doc.getElementById('toposhow_mode'));

      if (!isMeshPage) {
        const wlanUl = doc.getElementById('layer2-ul-wlan');
        const meshSub = doc.querySelector("#layer2-leaf-wlanmesh .dt, #Sky_Mesh .dt, #Sky_Mesh, #layer2-leaf-wlanmesh, a[href*='/wlanmesh'], a[href*='wlanMesh']");
        if (meshSub && isElVisible(meshSub) && (!wlanUl || wlanUl.style.display !== 'none')) {
          return [{
            selector: "#layer2-leaf-wlanmesh .dt, #Sky_Mesh .dt, #Sky_Mesh, #layer2-leaf-wlanmesh, a[href*='/wlanmesh'], a[href*='wlanMesh']",
            text: 'Bước 26: Chọn menu con "Mesh" để kiểm tra Topology',
            position: 'right'
          }];
        }
        return [{
          selector: "#Sky_WLAN li, #Sky_WLAN span, #Sky_WLAN, #nav-layer1 a[href*='/wlan'] li, #nav-layer1 a[href*='/wlan'] span, a[href*='/wlan']",
          text: 'Bước 26: Chọn menu "WLAN" trên thanh điều hướng',
          position: 'bottom'
        }];
      }

      const topoModeEl = doc.getElementById('toposhow_mode');
      if (topoModeEl && topoModeEl.style && topoModeEl.style.display === 'none') {
        topoModeEl.style.display = 'block';
      }

      const wasChecked = Boolean(window._ftcTopoChecked);
      window._ftcTopoChecked = true;
      try {
        if (window.top) window.top._ftcTopoChecked = true;
        if (window.parent) window.parent._ftcTopoChecked = true;
        if (!wasChecked) {
          const topWin = window.top || window;
          if (topWin && typeof topWin.postMessage === 'function') {
            topWin.postMessage({ type: 'FTC_MESH_TOPO_CHECKED' }, '*');
          }
        }
      } catch (_) {}

      return [{
        selector: '#toposhow_mode, #toposhow, .jOrgChart',
        text: 'Bước 27: Kiểm tra MESH Topology: Xác nhận Agent đã kết nối thành công với Controller',
        position: 'top'
      }];
    }

    return null;
  };
})();
