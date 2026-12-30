/**
 * devices/ax3000gzv3/lessons/bai2.js
 * Bài 2: Cấu hình Wi-Fi trên ONT AX3000GZV3 (SSID1 - 2.4G)
 */
(function () {
  'use strict';

  window.DEVICE_AX3000GZV3_LESSONS = window.DEVICE_AX3000GZV3_LESSONS || [];

  var lessonObj = {
    id: 'LAB_AX3000GZV3_02',
    title: 'Cấu hình Wi-Fi',
    subtitle: 'Cấu hình Wi-Fi',
    instructions: [
      '<b>Yêu cầu:</b>',
      'Thực hiện cấu hình mạng Wi-Fi 2.4GHz chính (<b>SSID1(2.4G)</b>) theo các thông số dưới đây:',
      '- SSID Name: <span class="val">FPT Telecom</span>',
      '- WPA Passphrase: <span class="val">fpt12345</span>'
    ],
    practiceUrl: '/sim_ax3000gzv3/cgi-bin/luci/admin/localnetwork/WLAN/WLANbasic',
    clearFields: [
      'body.modal-overlay-active .cbi-modal [id="widget.cbid.json.WLANSSID0.SSID"]',
      'body.modal-overlay-active .cbi-modal [id="widget.cbid.json.WLANSSID0.KeyPassphrase"]'
    ],
    grading: {
      description: 'Kiểm tra cấu hình Wi-Fi (SSID1 - 2.4G) trên ONT AX3000GZV3',
      rules: [
        {
          id: 'wlan_ssid',
          name: 'SSID Name (SSID1 - 2.4G)',
          selector: 'body.modal-overlay-active .cbi-modal [id="widget.cbid.json.WLANSSID0.SSID"]',
          expected: 'FPT Telecom',
          type: 'text_exact',
          trim: true,
          required: true
        },
        {
          id: 'wlan_key',
          name: 'WPA Passphrase',
          selector: 'body.modal-overlay-active .cbi-modal [id="widget.cbid.json.WLANSSID0.KeyPassphrase"]',
          expected: 'fpt12345',
          type: 'text_exact',
          trim: true,
          required: true
        }
      ]
    },
    onSimSave: function (simWin) {
      if (!window.AX3000GZV3_UTILS || !window.AX3000GZV3_UTILS.snapshotModalLessonSave) return;
      window.AX3000GZV3_UTILS.snapshotModalLessonSave(simWin, lessonObj, {
        validate: function (modal) {
          var ssidEl = modal.querySelector('[id="widget.cbid.json.WLANSSID0.SSID"]');
          var keyEl = modal.querySelector('[id="widget.cbid.json.WLANSSID0.KeyPassphrase"]');
          if (!ssidEl || !keyEl) return false;
          var ssid = (ssidEl.value || '').trim();
          var key = (keyEl.value || '');
          return ssid.length >= 1 && ssid.length <= 32 && key.length >= 8 && key.length <= 63;
        }
      });
    },
    guidePopups: (window.TOOLTIPS_AX3000GZV3 && window.TOOLTIPS_AX3000GZV3['LAB_AX3000GZV3_02']) || []
  };

  if (window.AX3000GZV3_UTILS && window.AX3000GZV3_UTILS.registerLesson) {
    window.AX3000GZV3_UTILS.registerLesson(lessonObj);
  } else {
    var idx = window.DEVICE_AX3000GZV3_LESSONS.findIndex(function (l) { return l.id === lessonObj.id; });
    if (idx >= 0) window.DEVICE_AX3000GZV3_LESSONS[idx] = lessonObj;
    else window.DEVICE_AX3000GZV3_LESSONS.push(lessonObj);
  }
})();
