/**
 * devices/ax3000hv2/tooltips/bai8.js — Bộ Tooltip Chuẩn Hóa Chuyên Biệt cho Bài 8:
 * Cấu hình Mesh ONT AX3000HV2 với AP AX3000S (Phương án B: Chỉnh tay Agent trên AP AX3000S)
 *
 * Quy trình tuần tự 29 bước (Bước 1 -> Bước 29):
 * - Bước 1 -> 2: Kéo ONT AX3000HV2 (Controller) & AP AX3000S (Agent) lên Canvas
 * - Bước 3 -> 17: Cấu hình ONT AX3000HV2 (Mesh Controller + PPPoE + Wi-Fi 2.4G/5G)
 * - Bước 18 -> 24: Mở AP AX3000S (admin/admin) ➔ WLAN ➔ Mesh ➔ Role = Agent ➔ Save & Apply
 * - Bước 25 -> 27: Đấu nối cáp LAN 1 (ONT AX3000HV2) ➔ LAN 1 (AP AX3000S)
 * - Bước 28 -> 29: Kiểm tra Sơ đồ Mesh Topology trên ONT AX3000HV2 và Nộp bài & Chấm điểm
 */

if (!window.TOOLTIPS_AX3000HV2) window.TOOLTIPS_AX3000HV2 = {};

(function () {
  window.TOOLTIPS_AX3000HV2['LAB_AX3000HV2_08_STEP1'] =
    window.TOOLTIPS_AX3000HV2['LAB_AX3000HV2_07_STEP1'] || [];

  window.TOOLTIPS_AX3000HV2['LAB_AX3000HV2_08_WAN'] =
    window.TOOLTIPS_AX3000HV2['LAB_AX3000HV2_07_WAN'] || [];

  window.TOOLTIPS_AX3000HV2['LAB_AX3000HV2_08_WIFI'] =
    window.TOOLTIPS_AX3000HV2['LAB_AX3000HV2_07_WIFI'] || [];

  window.TOOLTIPS_AX3000HV2['LAB_AX3000HV2_08_AP'] = [
    {
      selector: '#Sky_WLAN, a[href*="/admin/wlan"]',
      text: 'Bước 20: Chọn tab "WLAN" trên thanh menu trên',
      position: 'bottom'
    },
    {
      selector: '#Sky_Mesh, a[href*="wlanmesh"], #layer2-leaf-wlanmesh',
      text: 'Bước 21: Chọn mục "Mesh" ở menu bên trái',
      position: 'right'
    },
    {
      selector: '#Frm_DeviceRole',
      text: 'Bước 22: Đổi "Role" từ Auto sang Agent',
      position: 'right'
    },
    {
      selector: '#btn_mesh_ok',
      text: 'Bước 23: Bấm nút "Save & Apply" để lưu chế độ Agent',
      position: 'top'
    }
  ];

  window.TOOLTIPS_AX3000HV2['LAB_AX3000HV2_08_TOPO'] = [
    {
      selector: '#MainMenu a[href*="mesh_topo.asp"], a[href*="mesh_topo.asp"]',
      text: 'Bước 28: Chọn menu con "Mesh Topology"',
      position: 'top',
      hideOnPage: 'mesh_topo'
    },
    {
      selector: '#topo_tree_div, #MeshTopologyTip, #topo_table_id, #div_MeshTopList, #mesh_topo',
      text: 'Bước 28: Kiểm tra Sơ đồ Mesh Topology: Xác nhận AP AX3000S (Agent) đã kết nối thành công với Controller',
      position: 'top',
      page: 'mesh_topo'
    }
  ];

  window.TOOLTIPS_AX3000HV2.getMeshBai8LiveStep = function (doc, phase) {
    if (!doc) return [];
    var url = (doc.location && doc.location.href) ? String(doc.location.href).toLowerCase() : '';

    if (phase === 'ap_mesh') {
      var triggerApRefresh = function () {
        try {
          if (window.top && window.top !== window) {
            window.top.postMessage({ type: 'FTC_CANVAS_TOPOLOGY_CHANGED' }, '*');
          }
        } catch (_) {}
      };

      var apTop = null;
      try { apTop = window.top; } catch (_) {}

      var roleSel = doc.querySelector('#Frm_DeviceRole');
      var enCb = doc.querySelector('#Frm_MapEnableOn');
      var saveMeshBtn = doc.querySelector('#btn_mesh_ok');

      var btnHidden = Boolean(
        saveMeshBtn &&
        saveMeshBtn.style &&
        saveMeshBtn.style.display === 'none'
      );
      var roleLockedAgent = Boolean(
        roleSel &&
        String(roleSel.value) === '2' &&
        (roleSel.disabled || btnHidden)
      );
      var isApSaved = Boolean(
        doc._ftcApMeshSaved ||
        (apTop && apTop._sApMeshStep1Saved) ||
        roleLockedAgent
      );
      if (isApSaved) {
        try {
          if (apTop) apTop._sApMeshStep1Saved = true;
        } catch (_) {}
        return [];
      }

      if (!roleSel && !url.includes('wlanmesh')) {
        var meshMenuLink = doc.querySelector('#Sky_Mesh, a[href*="wlanmesh"], #layer2-leaf-wlanmesh');
        var isMeshLinkVisible = Boolean(
          meshMenuLink &&
          url.includes('/admin/wlan') &&
          (meshMenuLink.offsetParent !== null || (meshMenuLink.getClientRects && meshMenuLink.getClientRects().length > 0))
        );
        if (isMeshLinkVisible) {
          return [{
            selector: '#Sky_Mesh, a[href*="wlanmesh"], #layer2-leaf-wlanmesh',
            text: 'Bước 21: Chọn mục "Mesh" ở menu bên trái',
            position: 'right'
          }];
        }
        var wlanTab = doc.querySelector('#Sky_WLAN, a[href*="/admin/wlan"]');
        if (wlanTab) {
          return [{
            selector: '#Sky_WLAN, a[href*="/admin/wlan"]',
            text: 'Bước 20: Chọn tab "WLAN" trên thanh menu trên',
            position: 'bottom'
          }];
        }
        return [];
      }

      if (!doc._ftcApMeshStepListenersBound) {
        doc._ftcApMeshStepListenersBound = true;
        if (enCb && typeof enCb.addEventListener === 'function') {
          enCb.addEventListener('change', triggerApRefresh);
          enCb.addEventListener('click', triggerApRefresh);
        }
        if (roleSel && typeof roleSel.addEventListener === 'function') {
          roleSel.addEventListener('change', triggerApRefresh);
          roleSel.addEventListener('click', triggerApRefresh);
        }
        if (saveMeshBtn && typeof saveMeshBtn.addEventListener === 'function') {
          saveMeshBtn.addEventListener('click', function () {
            var curEn = doc.querySelector('#Frm_MapEnableOn');
            var curRole = doc.querySelector('#Frm_DeviceRole');
            var enOk = !curEn || Boolean(curEn.checked);
            var roleOk = Boolean(curRole && String(curRole.value) === '2');
            if (enOk && roleOk) {
              doc._ftcApMeshSaved = true;
              try {
                if (window.top) window.top._sApMeshStep1Saved = true;
                if (window.parent && window.parent.parent) window.parent.parent._sApMeshStep1Saved = true;
              } catch (_) {}
              triggerApRefresh();
            }
          });
        }
      }

      if (enCb && !enCb.checked) {
        return [{
          selector: 'label[for="Frm_MapEnableOn"], #Frm_MapEnableOn',
          text: 'Bước 22: Bật công tắc "Mesh Enable"',
          position: 'right'
        }];
      }

      if (roleSel && String(roleSel.value) !== '2') {
        return [{
          selector: '#Frm_DeviceRole',
          text: 'Bước 22: Đổi "Role" từ Auto sang Agent',
          position: 'right'
        }];
      }

      if (saveMeshBtn) {
        return [{
          selector: '#btn_mesh_ok',
          text: 'Bước 23: Bấm nút "Save & Apply" để lưu chế độ Agent',
          position: 'top'
        }];
      }
      return [];
    }

    if (typeof window.TOOLTIPS_AX3000HV2.getMeshBai7LiveStep !== 'function') {
      return [];
    }
    var steps = window.TOOLTIPS_AX3000HV2.getMeshBai7LiveStep(doc, phase);
    if (phase === 'topo' && Array.isArray(steps) && steps.length > 0) {
      return steps.map(function (item) {
        var copyItem = Object.assign({}, item);
        if (typeof copyItem.text === 'string') {
          if (copyItem.text.indexOf('Bước 22:') === 0) {
            copyItem.text = 'Bước 28:' + copyItem.text.slice('Bước 22:'.length);
          } else if (copyItem.text.indexOf('Bước 23:') === 0) {
            copyItem.text = 'Bước 28: Kiểm tra Sơ đồ Mesh Topology: Xác nhận AP AX3000S (Agent) đã kết nối thành công với Controller';
          }
        }
        return copyItem;
      });
    }
    return steps;
  };

  window.TOOLTIPS_AX3000HV2['LAB_AX3000HV2_08'] = window.TOOLTIPS_AX3000HV2['LAB_AX3000HV2_08_STEP1'];
})();
