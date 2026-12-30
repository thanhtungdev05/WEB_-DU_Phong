/**
 * devices/ax3000c/lessons/bai7.js
 * Bài 7: Cấu hình Mesh wifi trên AX3000CV2 (firmware 0.5.3 — bài mới, bản cũ không có)
 * Trạm chính (Controller): AX3000CV2 thứ 1
 * Trạm phụ (Agent): AX3000CV2 thứ 2
 */

if (typeof window !== 'undefined' && !window._ftcMoXemAnh) {
  window._ftcMoXemAnh = function (src) {
    try {
      let modal = document.getElementById('ftc-image-lightbox');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'ftc-image-lightbox';
        modal.style.cssText = 'display:none;position:fixed;top:0;left:0;width:100vw;height:100vh;background:rgba(15,23,42,0.86);backdrop-filter:blur(5px);-webkit-backdrop-filter:blur(5px);z-index:999999;align-items:center;justify-content:center;cursor:zoom-out;padding:16px;box-sizing:border-box;';
        modal.innerHTML = '<div style="position:relative;max-width:95vw;max-height:95vh;display:flex;align-items:center;justify-content:center;">' +
          '<img id="ftc-image-lightbox-img" src="" alt="Sơ đồ chi tiết" style="max-width:100%;max-height:92vh;border-radius:12px;box-shadow:0 25px 60px rgba(0,0,0,0.5);border:2px solid rgba(255,255,255,0.25);cursor:default;" onclick="event.stopPropagation()">' +
          '<button type="button" style="position:absolute;top:-14px;right:-14px;width:34px;height:34px;border-radius:50%;background:#ef4444;color:#fff;border:2px solid #fff;font-size:16px;font-weight:bold;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 14px rgba(0,0,0,0.4);line-height:1;" title="Đóng (Esc)">✕</button>' +
          '</div>';
        modal.onclick = function () { modal.style.display = 'none'; };
        const closeBtn = modal.querySelector('button');
        if (closeBtn) closeBtn.onclick = function () { modal.style.display = 'none'; };
        document.addEventListener('keydown', function (e) {
          if (e.key === 'Escape' && modal.style.display === 'flex') modal.style.display = 'none';
        });
        document.body.appendChild(modal);
      }
      const img = modal.querySelector('#ftc-image-lightbox-img');
      if (img) img.src = src;
      modal.style.display = 'flex';
    } catch (e) { }
  };
}

window.DEVICE_AX3000C_LESSONS = window.DEVICE_AX3000C_LESSONS || [];

window.DEVICE_AX3000C_LESSONS.push({
  id: 'LAB_AX3000CV2_07',
  title: 'Cấu hình Mesh wifi',
  displayTitle: 'Bài 7 - Cấu hình Mesh AX3000CV2 với AX3000CV2',
  shortTitle: 'Cấu hình Mesh AX3000CV2 với AX3000CV2',
  subtitle: 'Cấu hình Mesh AX3000CV2 với AX3000CV2',
  isMeshTopologyLab: true,
  meshLabScenario: 'p3_mesh_ax3000cv2',
  meshRequiredDevices: ['ax3000c', 'ax3000c'],
  meshPairLabel: 'AX3000CV2 (Controller) với AX3000CV2 (Agent)',
  meshPracticeUrl: '/mesh-lab.html?embed=1&lab=LAB_AX3000CV2_07&device=ax3000c&scenario=p3_mesh_ax3000cv2',
  instructions: [
    '<div class="ftc-mesh-diagram-wrap" style="text-align:center;margin:2px 0 6px;">' +
    '<img src="assets/mesh_ax3000cv2_pair_diagram.jpg?v=1" ' +
    'alt="Sơ đồ Bài 7: Cấu hình Mesh AX3000CV2 với AX3000CV2" ' +
    'style="max-width:100%;height:auto;border-radius:10px;box-shadow:0 3px 12px rgba(15,23,42,0.12);border:1px solid #e2e8f0;cursor:pointer;display:block;margin:0 auto;transition:transform 0.2s ease;" ' +
    'onmouseover="this.style.transform=\'scale(1.01)\'" onmouseout="this.style.transform=\'scale(1)\'" ' +
    'onclick="window._ftcMoXemAnh && window._ftcMoXemAnh(this.src)" ' +
    'title="Nhấp vào để phóng to toàn màn hình">' +
    '<div style="font-size:11.5px;color:#64748b;margin-top:6px;display:flex;align-items:center;justify-content:center;gap:4px;cursor:pointer;" onclick="window._ftcMoXemAnh && window._ftcMoXemAnh(\'assets/mesh_ax3000cv2_pair_diagram.jpg?v=1\')">' +
    '<span>🔍</span> <i>Nhấp vào ảnh để phóng to toàn màn hình</i>' +
    '</div>' +
    '</div>',
  ],
  practiceUrl: '/sim_ax3000c/#/network/easymesh',
  onSimLoad: function (simWin) {
    if (simWin && typeof simWin.evaluatePortalMeshLessonSync === 'function') return;
    FTC_AX3000C.datTrangThaiBai(simWin, 7);
  },
  grading: {
    description: 'Kiểm tra cấu hình Mesh AX3000CV2 với AX3000CV2 (Đạt / Chưa đạt)',
    customGrading: function (iframeWin) {
      if (iframeWin && typeof iframeWin.evaluatePortalMeshLessonSync === 'function') {
        return iframeWin.evaluatePortalMeshLessonSync('LAB_AX3000CV2_07');
      }
      return null;
    },
    rules: [
      {
        id: 'mesh_enabled',
        name: 'Enabled',
        selector: FTC_AX3000C.o('Enabled'),
        expected: 'on',
        valueLabels: { 'on': 'Bật', 'false': 'Tắt' },
        type: 'text_exact',
        trim: true,
        required: true
      },
      {
        id: 'mesh_role',
        name: 'MeshRole',
        selector: FTC_AX3000C.o('MeshRole'),
        expected: 'Controller',
        type: 'text_exact',
        trim: true,
        required: true
      }
    ]
  },
  guidePopups: window.TOOLTIPS_AX3000C['LAB_AX3000CV2_07']
});
