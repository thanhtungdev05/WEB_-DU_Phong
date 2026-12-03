/**
 * devices/ax3000gzv3/tooltips/bai3.js — Tooltip Bài 3: Cấu hình Wi-Fi IoT trên ONT AX3000GZV3
 */
(function () {
  'use strict';

  window.TOOLTIPS_AX3000GZV3 = window.TOOLTIPS_AX3000GZV3 || {};

  window.TOOLTIPS_AX3000GZV3.LAB_AX3000GZV3_03 = [
    {
      selector: '#topmenu a[href*="localnetwork"]',
      text: 'Bước 1: Chọn Local Network',
      position: 'bottom',
      hideOnPage: 'localnetwork'
    },
    {
      selector: '#sidebarmenu a[href*="/localnetwork/WLAN"]',
      text: 'Bước 2: Chọn WLAN',
      position: 'right',
      page: 'localnetwork',
      hideOnPage: 'wlan'
    },
    {
      selector: '.tabs a[href*="WLANbasic"]',
      text: 'Bước 3: Chọn tab WLAN Basic',
      position: 'bottom',
      page: 'wlan',
      hideOnPage: 'wlanbasic'
    },
    {
      selector: '#cbi-json-WLANSSID3 .cbi-button-edit',
      text: 'Bước 4: Chọn Edit ở dòng SSID4(2.4G)',
      position: 'left',
      page: 'wlanbasic',
      condition: function (doc) {
        return !(doc.body && doc.body.classList.contains('modal-overlay-active'));
      }
    },
    {
      selector: 'body.modal-overlay-active .cbi-modal [data-name="Enable"] input[type="checkbox"][data-widget-id="widget.cbid.json.WLANSSID3.Enable"]',
      text: 'Đảm bảo SSID Enable đang bật',
      position: 'right',
      page: 'wlanbasic',
      condition: function (doc) {
        var cb = doc.querySelector('body.modal-overlay-active .cbi-modal [data-name="Enable"] input[type="checkbox"][data-widget-id="widget.cbid.json.WLANSSID3.Enable"]');
        return Boolean(cb && !cb.checked);
      }
    },
    {
      selector: 'body.modal-overlay-active .cbi-modal [id="widget.cbid.json.WLANSSID3.SSID"]',
      text: 'Bước 5: Nhập SSID Name: FPT IoT',
      position: 'right',
      page: 'wlanbasic'
    },
    {
      selector: 'body.modal-overlay-active .cbi-modal [id="widget.cbid.json.WLANSSID3.KeyPassphrase"]',
      text: 'Bước 6: Nhập WPA Passphrase: fptiot123',
      position: 'right',
      page: 'wlanbasic'
    },
    {
      selector: 'body.modal-overlay-active .cbi-modal .button-row .cbi-button-positive',
      text: 'Bước 7: Chọn Apply để lưu cấu hình',
      position: 'top',
      page: 'wlanbasic'
    }
  ];
})();
