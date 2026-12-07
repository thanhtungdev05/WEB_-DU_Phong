/**
 * devices/ax3000s/tooltips/bai8.js — Bộ Tooltip Chuẩn Hóa Chuyên Biệt cho Bài 8:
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
  var T = window.TOOLTIPS_AX3000S;

  T['LAB_AX3000S_08_STEP1'] = T['LAB_AX3000S_07_STEP1'] || [];
  T['LAB_AX3000S_08_WAN'] = T['LAB_AX3000S_07_WAN'] || [];
  T['LAB_AX3000S_08_WIFI'] = T['LAB_AX3000S_07_WIFI'] || [];
  T['LAB_AX3000S_08_TOPO'] = T['LAB_AX3000S_07_TOPO'] || [];
  T['LAB_AX3000S_08'] = T['LAB_AX3000S_08_STEP1'];

  T['LAB_AX3000S_08_AP'] = [
    {
      selector: '.btn-back-canvas-embed, #topmenu, #maincontent',
      text: 'Thiết bị phụ AP AX3000S mặc định hỗ trợ Mesh Agent (Auto). Bấm "⬅ Quay lại Sơ đồ Canvas" để tiếp tục cấu hình ONT AX3000S!',
      position: 'bottom'
    }
  ];

  T.getMeshBai8LiveStep = function (doc, phase) {
    if (typeof T.getMeshBai7LiveStep === 'function') {
      return T.getMeshBai7LiveStep(doc, phase);
    }
    return null;
  };
})();
