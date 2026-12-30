/**
 * devices/ax3000gzv3/lessons/bai4.js
 * Bài 4: Cấu hình DNS trên ONT AX3000GZV3
 */
(function () {
  'use strict';

  window.DEVICE_AX3000GZV3_LESSONS = window.DEVICE_AX3000GZV3_LESSONS || [];

  var lessonObj = {
    id: 'LAB_AX3000GZV3_04',
    title: 'Cấu hình DNS',
    subtitle: 'Cấu hình DNS',
    instructions: [
      '<b>Yêu cầu:</b>',
      'Thực hiện cấu hình địa chỉ máy chủ DNS (LAN) theo các thông số được cung cấp dưới đây:',
      '- Primary DNS: <span class="val">8.8.8.8</span>',
      '- Secondary DNS: <span class="val">8.8.4.4</span>'
    ],
    practiceUrl: '/sim_ax3000gzv3/cgi-bin/luci/admin/localnetwork/lan',
    clearFields: [
      '[id="widget.cbid.network.lan.Primary_DNS"]',
      '[id="widget.cbid.network.lan.Secondary_DNS"]'
    ],
    grading: {
      description: 'Kiểm tra cấu hình DNS trên ONT AX3000GZV3',
      rules: [
        {
          id: 'dns_primary',
          name: 'Primary DNS',
          selector: '[id="widget.cbid.network.lan.Primary_DNS"]',
          expected: '8.8.8.8',
          type: 'text_exact',
          trim: true,
          required: true
        },
        {
          id: 'dns_secondary',
          name: 'Secondary DNS',
          selector: '[id="widget.cbid.network.lan.Secondary_DNS"]',
          expected: '8.8.4.4',
          type: 'text_exact',
          trim: true,
          required: true
        }
      ]
    },
    guidePopups: (window.TOOLTIPS_AX3000GZV3 && window.TOOLTIPS_AX3000GZV3['LAB_AX3000GZV3_04']) || []
  };

  if (window.AX3000GZV3_UTILS && window.AX3000GZV3_UTILS.registerLesson) {
    window.AX3000GZV3_UTILS.registerLesson(lessonObj);
  } else {
    var idx = window.DEVICE_AX3000GZV3_LESSONS.findIndex(function (l) { return l.id === lessonObj.id; });
    if (idx >= 0) window.DEVICE_AX3000GZV3_LESSONS[idx] = lessonObj;
    else window.DEVICE_AX3000GZV3_LESSONS.push(lessonObj);
  }
})();
