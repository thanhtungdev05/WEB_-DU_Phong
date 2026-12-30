/**
 * devices/ax3000gzv3/lessons/bai1.js
 * Bài 1: Cấu hình PPPoE trên ONT AX3000GZV3
 */
(function () {
  'use strict';

  window.DEVICE_AX3000GZV3_LESSONS = window.DEVICE_AX3000GZV3_LESSONS || [];

  var lessonObj = {
    id: 'LAB_AX3000GZV3_01',
    title: 'Cấu hình PPPoE',
    subtitle: 'Cấu hình PPPoE',
    instructions: [
      '<b>Yêu cầu:</b>',
      'Thực hiện cấu hình kết nối WAN/Internet trên thiết bị và thiết lập kết nối PPPoE theo các thông số được cung cấp dưới đây:',
      '- Username: <span class="val">sgfdl-123456-789</span>',
      '- Password: <span class="val">fpt12345</span>'
    ],
    practiceUrl: '/sim_ax3000gzv3/cgi-bin/luci/admin/internet/wan',
    clearFields: [
      '[id="widget.cbid.network.wan.username"]',
      '[id="widget.cbid.network.wan.password"]',
      'input[name="cbid.network.wan.username"]',
      'input[name="cbid.network.wan.password"]'
    ],
    grading: {
      description: 'Kiểm tra cấu hình kết nối PPPoE trên ONT AX3000GZV3',
      rules: [
        {
          id: 'pppoe_user',
          name: 'PPPoE Username',
          selector: '[id="widget.cbid.network.wan.username"], input[name="cbid.network.wan.username"]',
          expected: 'sgfdl-123456-789',
          type: 'text_exact',
          trim: true,
          required: true
        },
        {
          id: 'pppoe_pwd',
          name: 'PPPoE Password',
          selector: '[id="widget.cbid.network.wan.password"], input[name="cbid.network.wan.password"]',
          expected: 'fpt12345',
          type: 'text_exact',
          trim: true,
          required: true
        }
      ]
    },
    guidePopups: (window.TOOLTIPS_AX3000GZV3 && window.TOOLTIPS_AX3000GZV3['LAB_AX3000GZV3_01']) || []
  };

  if (window.AX3000GZV3_UTILS && window.AX3000GZV3_UTILS.registerLesson) {
    window.AX3000GZV3_UTILS.registerLesson(lessonObj);
  } else {
    var idx = window.DEVICE_AX3000GZV3_LESSONS.findIndex(function (l) { return l.id === lessonObj.id; });
    if (idx >= 0) window.DEVICE_AX3000GZV3_LESSONS[idx] = lessonObj;
    else window.DEVICE_AX3000GZV3_LESSONS.push(lessonObj);
  }
})();
