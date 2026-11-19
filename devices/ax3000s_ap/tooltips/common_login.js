/**
 * devices/ax3000s_ap/tooltips/common_login.js — Tooltip Đăng nhập chung cho AP AX3000S
 */

if (!window.TOOLTIPS_AX3000S_AP) window.TOOLTIPS_AX3000S_AP = {};

window.TOOLTIPS_AX3000S_AP._common_login = [
  {
    selector: '#luci_username, input[name="luci_username"]',
    text: 'Nhập tên đăng nhập: admin',
    position: 'right'
  },
  {
    selector: '#luci_password, input[name="luci_password"]',
    text: 'Nhập mật khẩu: admin',
    position: 'right'
  }
];
