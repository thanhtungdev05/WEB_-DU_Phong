/**
 * devices/ax3000gzv3/tooltips/common_login.js — Tooltip Trang Đăng nhập cho ONT AX3000GZV3
 */
(function () {
  'use strict';

  window.TOOLTIPS_AX3000GZV3 = window.TOOLTIPS_AX3000GZV3 || {};

  window.TOOLTIPS_AX3000GZV3._common_login = [
    {
      selector: '#luci_username',
      text: 'Nhập Username: admin',
      position: 'right'
    },
    {
      selector: '#luci_password',
      text: 'Nhập Password: admin',
      position: 'right'
    },
    {
      selector: '#login-button',
      text: 'Chọn Log in để đăng nhập',
      position: 'bottom',
      condition: function (doc) {
        var u = doc.querySelector('#luci_username');
        var p = doc.querySelector('#luci_password');
        return Boolean(u && p && u.value.trim() === 'admin' && p.value.trim() === 'admin');
      }
    }
  ];
})();
