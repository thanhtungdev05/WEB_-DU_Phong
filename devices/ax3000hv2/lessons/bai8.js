/**
 * devices/ax3000hv2/lessons/bai8.js — Bài 8: Cấu hình Mesh ONT AX3000HV2 với AP AX3000S
 *
 * Phương án B (Chính xác thực tế KTV):
 * - Cấu hình ONT AX3000HV2 (Controller): Mesh Setting (Enable = Bật, Role = Controller),
 *   PPPoE (sgfdl-210208-218 / fpt12345), Host SSID (FPT Telecom / fpt12345)
 * - Đăng nhập Web GUI AP AX3000S (admin / admin) ➔ WLAN ➔ Mesh ➔ đổi Role từ Auto sang Agent ➔ Save & Apply
 * - Đấu nối dây chuẩn LAN 1 (ONT AX3000HV2) ➔ LAN 1 (AP AX3000S)
 * - Mở Mesh Topology trên ONT AX3000HV2 xác nhận AP AX3000S (Agent) lên sơ đồ và đồng bộ Wi-Fi
 */

window.DEVICE_AX3000HV2_LESSONS = window.DEVICE_AX3000HV2_LESSONS || [];

var lessonObj = {
  id: 'LAB_AX3000HV2_08',
  title: 'Cấu hình Mesh ONT AX3000HV2 với AP AX3000S',
  displayTitle: 'Bài 8 - Cấu hình Mesh ONT AX3000HV2 với AP AX3000S',
  shortTitle: 'Cấu hình Mesh ONT AX3000HV2 với AP AX3000S',
  subtitle: 'Cấu hình Mesh ONT AX3000HV2 với AP AX3000S',
  isMeshTopologyLab: true,
  meshLabScenario: 'p3_mesh_ax3000hv2_ap',
  meshRequiredDevices: ['ax3000hv2', 'ax3000s_ap'],
  meshPairLabel: 'ONT AX3000HV2 (Controller) với AP AX3000S (Agent)',
  meshPracticeUrl: '/mesh-lab.html?embed=1&lab=LAB_AX3000HV2_08&device=ax3000hv2&scenario=p3_mesh_ax3000hv2_ap',
  instructions: [
    '<div class="ftc-mesh-diagram-wrap" style="text-align:center;margin:2px 0 6px;">' +
    '<img src="assets/mesh_ax3000hv2_ap_ax3000s_diagram.jpg?v=1" ' +
    'alt="Sơ đồ Bài 8: Cấu hình Mesh ONT AX3000HV2 với AP AX3000S" ' +
    'style="max-width:100%;height:auto;border-radius:10px;box-shadow:0 3px 12px rgba(15,23,42,0.12);border:1px solid #e2e8f0;cursor:pointer;display:block;margin:0 auto;transition:transform 0.2s ease;" ' +
    'onmouseover="this.style.transform=\'scale(1.01)\'" onmouseout="this.style.transform=\'scale(1)\'" ' +
    'onclick="window._ftcMoXemAnh && window._ftcMoXemAnh(this.src)" ' +
    'title="Nhấp vào để phóng to toàn màn hình">' +
    '<div style="font-size:11.5px;color:#64748b;margin-top:6px;display:flex;align-items:center;justify-content:center;gap:4px;cursor:pointer;" onclick="window._ftcMoXemAnh && window._ftcMoXemAnh(\'assets/mesh_ax3000hv2_ap_ax3000s_diagram.jpg?v=1\')">' +
    '<span>🔍</span> <i>Nhấp vào ảnh để phóng to toàn màn hình</i>' +
    '</div>' +
    '</div>',
  ],
  practiceUrl: '/sim_ax3000hv2/cgi-bin/index.asp?page=mesh_basic_setting.asp',
  onSimLoad: function (simWin) {
    if (simWin && typeof simWin.evaluatePortalMeshLessonSync === 'function') return;
  },
  grading: {
    description: 'Kiểm tra cấu hình Mesh ONT AX3000HV2 với AP AX3000S (Đạt / Chưa đạt)',
    customGrading: function (iframeWin) {
      if (iframeWin && typeof iframeWin.evaluatePortalMeshLessonSync === 'function') {
        return iframeWin.evaluatePortalMeshLessonSync('LAB_AX3000HV2_08');
      }
      return null;
    },
    rules: [
      {
        id: 'mesh_active',
        name: 'Mesh Active',
        selector: 'input[name="mesh_active"]',
        expected: '1',
        type: 'text_exact',
        trim: true,
        required: true
      },
      {
        id: 'mesh_role',
        name: 'Mesh Role',
        selector: 'input[name="mesh_Role"]',
        expected: '1',
        type: 'text_exact',
        trim: true,
        required: true
      }
    ]
  },
  guidePopups: window.TOOLTIPS_AX3000HV2 ? window.TOOLTIPS_AX3000HV2['LAB_AX3000HV2_08'] : []
};

var idx = window.DEVICE_AX3000HV2_LESSONS.findIndex(function (l) { return l.id === lessonObj.id; });
if (idx !== -1) {
  window.DEVICE_AX3000HV2_LESSONS[idx] = lessonObj;
} else {
  window.DEVICE_AX3000HV2_LESSONS.push(lessonObj);
}
