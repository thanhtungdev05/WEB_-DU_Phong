/**
 * devices/ax3000s_ap/tooltips/bai1.js — Tooltip Hướng dẫn cho Bài 1: Cấu hình PPPoE trên AP AX3000S
 */

if (!window.TOOLTIPS_AX3000S_AP) window.TOOLTIPS_AX3000S_AP = {};

window.TOOLTIPS_AX3000S_AP['LAB_AX3000S_AP_01'] = [
  {
    selector: "#Sky_network_title li, #Sky_network_title span, #Sky_network_title, a[href*='/network'] li, a[href*='/network'] span, a[href*='/network']",
    text: 'Bước 1: Chọn Network',
    position: 'bottom',
    hideOnPage: 'network'
  },
  {
    selector: "#Sky_wancfg_title .dt, #Sky_wancfg_title, a[href*='/wancfg'], #layer2-leaf-wancfg",
    text: 'Bước phụ: Chọn WAN Configuration',
    position: 'right',
    page: 'network',
    hideOnPage: 'wancfg'
  },
  {
    selector: '#pppoeMode, label[for="ipprotopppoe"], input[value="pppoe"]',
    text: 'Bước 2: Chọn PPPoE',
    position: 'top',
    page: 'wancfg'
  },
  {
    selector: 'input[name="userName"], #userName',
    text: 'Bước 3: Điền Username: hnfdl-123456-789',
    position: 'right',
    page: 'wancfg',
    expected: 'hnfdl-123456-789'
  },
  {
    selector: 'input[name="uPsd"], #uPsd',
    text: 'Bước 4: Điền Password: d123456',
    position: 'right',
    page: 'wancfg',
    expected: 'd123456'
  },
  {
    selector: '#Sky_Apply',
    text: 'Bước 5: Nhấn Save & Apply',
    position: 'top',
    page: 'wancfg'
  }
];
