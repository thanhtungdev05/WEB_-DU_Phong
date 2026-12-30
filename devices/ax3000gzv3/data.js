/**
 * devices/ax3000gzv3/data.js — Cấu hình chung cho ONT AX3000GZV3 (ZTE F6201B / OpenWrt LuCI)
 */

window.DEVICE_AX3000GZV3 = {
  id: 'ax3000gzv3',
  name: 'ONT AX3000GZV3',
  shortName: 'AX3000GZV3',
  model: 'ZTE F6201B',
  type: 'ONT',
  port: 8087,
  folder: 'sim_ax3000gzv3',
  serverBat: 'Chay-server.bat',
  needsServer: false,
  loginUrl: '/sim_ax3000gzv3/cgi-bin/luci/',
  resetSessionUrl: '/sim_ax3000gzv3/sim-reset-session',
  categories: [
    {
      title: 'HỌC TẬP',
      lessons: window.DEVICE_AX3000GZV3_LESSONS || []
    }
  ]
};

// Đồng bộ Tooltips vào store toàn cục TOOLTIPS_AX3000GZV3 để tương thích với popup engine
if (!window.TOOLTIPS_AX3000GZV3) window.TOOLTIPS_AX3000GZV3 = {};
if (window.DEVICE_AX3000GZV3_LESSONS) {
  window.DEVICE_AX3000GZV3_LESSONS.forEach(function (lesson) {
    if (lesson.guidePopups && lesson.guidePopups.length > 0) {
      window.TOOLTIPS_AX3000GZV3[lesson.id] = lesson.guidePopups;
    } else if (window.TOOLTIPS_AX3000GZV3[lesson.id]) {
      lesson.guidePopups = window.TOOLTIPS_AX3000GZV3[lesson.id];
    }
  });
}
