/**
 * devices/ax3000gzv3/tooltips/bai4.js — Tooltip Bài 4: Cấu hình DNS trên ONT AX3000GZV3
 */
(function () {
  'use strict';

  window.TOOLTIPS_AX3000GZV3 = window.TOOLTIPS_AX3000GZV3 || {};

  window.TOOLTIPS_AX3000GZV3.LAB_AX3000GZV3_04 = [
    {
      selector: '#topmenu a[href*="localnetwork"]',
      text: 'Bước 1: Chọn Local Network',
      position: 'bottom',
      hideOnPage: 'localnetwork'
    },
    {
      selector: '#sidebarmenu a[href*="/localnetwork/lan"]',
      text: 'Bước 2: Chọn LAN',
      position: 'right',
      page: 'localnetwork',
      hideOnPage: 'lan'
    },
    {
      selector: '[id="widget.cbid.network.lan.Primary_DNS"]',
      text: 'Bước 3: Nhập Primary DNS: 8.8.8.8',
      position: 'right',
      page: 'lan'
    },
    {
      selector: '[id="widget.cbid.network.lan.Secondary_DNS"]',
      text: 'Bước 4: Nhập Secondary DNS: 8.8.4.4',
      position: 'right',
      page: 'lan'
    },
    {
      selector: '.cbi-page-actions .cbi-button-save',
      text: 'Bước 5: Chọn Apply để lưu cấu hình',
      position: 'top',
      page: 'lan'
    }
  ];
})();
