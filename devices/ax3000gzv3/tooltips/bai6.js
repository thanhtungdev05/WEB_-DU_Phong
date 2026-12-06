/**
 * devices/ax3000gzv3/tooltips/bai6.js — Tooltip Bài 6: Cấu hình Port Forwarding trên ONT AX3000GZV3
 */
(function () {
  'use strict';

  window.TOOLTIPS_AX3000GZV3 = window.TOOLTIPS_AX3000GZV3 || {};

  window.TOOLTIPS_AX3000GZV3.LAB_AX3000GZV3_06 = [
    {
      selector: '#topmenu a[href*="internet"]',
      text: 'Bước 1: Chọn Internet',
      position: 'bottom',
      hideOnPage: 'internet'
    },
    {
      selector: '#sidebarmenu a[href*="/internet/security"]',
      text: 'Bước 2: Chọn Security',
      position: 'right',
      page: 'internet',
      hideOnPage: 'security'
    },
    {
      selector: '.tabs a[href*="forwards"]',
      text: 'Bước 3: Chọn tab Port Forwards',
      position: 'bottom',
      page: 'security',
      hideOnPage: 'forwards'
    },
    {
      selector: '#cbi-firewall-redirect .cbi-button-add, .cbi-button-add',
      text: 'Bước 4: Bấm Add để thêm Port Forwarding',
      position: 'top',
      page: 'forwards',
      hideWhenSaved: true,
      condition: function (doc) {
        return !(doc.body && doc.body.classList.contains('modal-overlay-active'));
      }
    },
    {
      selector: 'body.modal-overlay-active .cbi-modal [data-name="enabled"] .cbi-radio:first-child',
      text: 'Bước 5: Chọn Enable: On',
      position: 'right',
      page: 'forwards'
    },
    {
      selector: 'body.modal-overlay-active .cbi-modal [data-name="name"] input',
      text: 'Bước 6: Nhập Name: FPT Telecom',
      position: 'right',
      page: 'forwards'
    },
    {
      selector: 'body.modal-overlay-active .cbi-modal [data-name="proto"] select',
      text: 'Bước 7: Chọn Protocol: TCP',
      position: 'right',
      page: 'forwards'
    },
    {
      selector: 'body.modal-overlay-active .cbi-modal [data-name="src_ip"] input',
      text: 'Bước 8: Nhập WAN Host IP Address: 0.0.0.0/0',
      position: 'right',
      page: 'forwards'
    },
    {
      selector: 'body.modal-overlay-active .cbi-modal [data-name="dest_ip"] input',
      text: 'Bước 9: Nhập LAN Host: 192.168.1.254',
      position: 'right',
      page: 'forwards'
    },
    {
      selector: 'body.modal-overlay-active .cbi-modal [data-name="src_dport"] input',
      text: 'Bước 10: Nhập WAN Port: 8080',
      position: 'right',
      page: 'forwards'
    },
    {
      selector: 'body.modal-overlay-active .cbi-modal [data-name="dest_port"] input',
      text: 'Bước 11: Nhập LAN Host Port: 8080',
      position: 'right',
      page: 'forwards'
    },
    {
      selector: 'body.modal-overlay-active .cbi-modal .button-row .cbi-button-positive',
      text: 'Bước 12: Chọn Apply để lưu',
      position: 'top',
      page: 'forwards'
    }
  ];
})();
