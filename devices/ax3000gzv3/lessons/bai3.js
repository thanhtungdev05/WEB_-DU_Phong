/**
 * devices/ax3000gzv3/lessons/bai3.js
 * Bài 3: Cấu hình Wi-Fi IoT trên ONT AX3000GZV3 (SSID4 - 2.4G)
 */
(function () {
  'use strict';

  window.DEVICE_AX3000GZV3_LESSONS = window.DEVICE_AX3000GZV3_LESSONS || [];

  var lessonObj = {
    id: 'LAB_AX3000GZV3_03',
    title: 'Cấu hình Wi-Fi IoT',
    subtitle: 'Cấu hình Wi-Fi IoT',
    instructions: [
      '<b>Yêu cầu:</b>',
      'Thực hiện cấu hình mạng Wi-Fi IoT (<b>SSID4(2.4G)</b>) theo các thông số dưới đây:',
      '- SSID Enable: <span class="val">On</span>',
      '- SSID Name: <span class="val">FPT IoT</span>',
      '- WPA Passphrase: <span class="val">fptiot123</span>'
    ],
    practiceUrl: '/sim_ax3000gzv3/cgi-bin/luci/admin/localnetwork/WLAN/WLANbasic',
    clearFields: [
      'body.modal-overlay-active .cbi-modal [id="widget.cbid.json.WLANSSID3.SSID"]',
      'body.modal-overlay-active .cbi-modal [id="widget.cbid.json.WLANSSID3.KeyPassphrase"]'
    ],
    allowedSelectors: [
      'body.modal-overlay-active .cbi-modal [data-name="Enable"] input[type="checkbox"][data-widget-id="widget.cbid.json.WLANSSID3.Enable"]'
    ],
    grading: {
      description: 'Kiểm tra cấu hình Wi-Fi IoT (SSID4 - 2.4G) trên ONT AX3000GZV3',
      rules: [
        {
          id: 'wlan_iot_enable',
          name: 'SSID Enable (SSID4 - 2.4G)',
          selector: 'body.modal-overlay-active .cbi-modal [data-name="Enable"] input[type="checkbox"][data-widget-id="widget.cbid.json.WLANSSID3.Enable"]',
          expected: ['1', 'on', 'true', 'ON'],
          type: 'any_of',
          trim: true,
          required: true
        },
        {
          id: 'wlan_iot_ssid',
          name: 'SSID Name (SSID4 - 2.4G)',
          selector: 'body.modal-overlay-active .cbi-modal [id="widget.cbid.json.WLANSSID3.SSID"]',
          expected: 'FPT IoT',
          type: 'text_exact',
          trim: true,
          required: true
        },
        {
          id: 'wlan_iot_key',
          name: 'WPA Passphrase',
          selector: 'body.modal-overlay-active .cbi-modal [id="widget.cbid.json.WLANSSID3.KeyPassphrase"]',
          expected: 'fptiot123',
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
          var ssidEl = modal.querySelector('[id="widget.cbid.json.WLANSSID3.SSID"]');
          var keyEl = modal.querySelector('[id="widget.cbid.json.WLANSSID3.KeyPassphrase"]');
          if (!ssidEl || !keyEl) return false;
          var ssid = (ssidEl.value || '').trim();
          var key = (keyEl.value || '');
          return ssid.length >= 1 && ssid.length <= 32 && key.length >= 8 && key.length <= 63;
        }
      });
    },
    guidePopups: (window.TOOLTIPS_AX3000GZV3 && window.TOOLTIPS_AX3000GZV3['LAB_AX3000GZV3_03']) || []
  };

  if (window.AX3000GZV3_UTILS && window.AX3000GZV3_UTILS.registerLesson) {
    window.AX3000GZV3_UTILS.registerLesson(lessonObj);
  } else {
    var idx = window.DEVICE_AX3000GZV3_LESSONS.findIndex(function (l) { return l.id === lessonObj.id; });
    if (idx >= 0) window.DEVICE_AX3000GZV3_LESSONS[idx] = lessonObj;
    else window.DEVICE_AX3000GZV3_LESSONS.push(lessonObj);
  }
})();
