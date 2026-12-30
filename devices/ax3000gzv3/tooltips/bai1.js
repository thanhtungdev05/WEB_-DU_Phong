/**
 * devices/ax3000gzv3/tooltips/bai1.js — Tooltip Bài 1: Cấu hình PPPoE trên ONT AX3000GZV3
 */
(function () {
  'use strict';

  window.TOOLTIPS_AX3000GZV3 = window.TOOLTIPS_AX3000GZV3 || {};

  window.TOOLTIPS_AX3000GZV3.LAB_AX3000GZV3_01 = [
    {
      selector: '#topmenu a[href*="internet"]',
      text: 'Bước 1: Chọn Internet',
      position: 'bottom',
      hideOnPage: 'internet'
    },
    {
      selector: '#sidebarmenu a[href*="/internet/wan"]',
      text: 'Bước 2: Chọn WAN',
      position: 'right',
      page: 'internet',
      hideOnPage: 'wan'
    },
    {
      selector: '[id="widget.cbid.network.wan.username"], [name="cbid.network.wan.username"]',
      text: 'Bước 3: Nhập Username: sgfdl-123456-789',
      position: 'right',
      page: 'wan'
    },
    {
      selector: '[id="widget.cbid.network.wan.password"], [name="cbid.network.wan.password"]',
      text: 'Bước 4: Nhập Password: fpt12345',
      position: 'right',
      page: 'wan'
    },
    {
      selector: '.cbi-page-actions .cbi-button-save',
      text: 'Bước 5: Chọn Apply',
      position: 'top',
      page: 'wan'
    }
  ];
})();
