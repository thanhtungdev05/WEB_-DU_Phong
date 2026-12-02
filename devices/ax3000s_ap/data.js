/**
 * devices/ax3000s_ap/data.js — Cấu hình chung cho AP AX3000S
 * Các bài học chi tiết được quản lý độc lập trong thư mục devices/ax3000s_ap/lessons/ (bai1.js .. bai6.js)
 */

window.DEVICE_AX3000S_AP = {
  id: 'ax3000s_ap',
  name: 'AP AX3000S',
  shortName: 'AX3000S_AP',
  port: 8099,
  folder: 'sim_ax3000s_ap',
  needsServer: false,
  loginUrl: '/sim_ax3000s_ap/cgi-bin/luci/',
  categories: [
    {
      title: 'HỌC TẬP',
      lessons: window.DEVICE_AX3000S_AP_LESSONS || []
    }
  ]
};

// Đồng bộ Tooltips vào store toàn cục TOOLTIPS_AX3000S_AP để tương thích với popup engine
if (!window.TOOLTIPS_AX3000S_AP) window.TOOLTIPS_AX3000S_AP = {};
if (window.DEVICE_AX3000S_AP_LESSONS) {
  window.DEVICE_AX3000S_AP_LESSONS.forEach(function (lesson) {
    if (lesson.guidePopups && lesson.guidePopups.length > 0) {
      window.TOOLTIPS_AX3000S_AP[lesson.id] = lesson.guidePopups;
    } else if (window.TOOLTIPS_AX3000S_AP[lesson.id]) {
      lesson.guidePopups = window.TOOLTIPS_AX3000S_AP[lesson.id];
    }
  });
}
