/**
 * devices/ax3000s_ap/tooltips/bai2.js — Tooltip Hướng dẫn cho Bài 2: Cấu hình Wi-Fi trên AP AX3000S
 */

if (!window.TOOLTIPS_AX3000S_AP) window.TOOLTIPS_AX3000S_AP = {};

window.TOOLTIPS_AX3000S_AP['LAB_AX3000S_AP_02'] = [
  {
    selector: "#Sky_WLAN li, #Sky_WLAN span, #Sky_WLAN, a[href*='/wlan'] li, a[href*='/wlan'] span, a[href*='/wlan']",
    text: 'Bước 1: Chọn WLAN',
    position: 'bottom',
    hideOnPage: 'wlan'
  },
  {
    selector: '#Sky_wlanBasicSetting2g_title, #layer2-leaf-wlangband .dt, #layer2-leaf-wlangband',
    text: 'Bước phụ: Chọn Basic Settings (2.4G)',
    position: 'right',
    page: 'wlan',
    hideOnPage: 'wlanBasicSetting2g'
  },
  {
    selector: '#Txt_SSID',
    text: 'Bước 2: Nhập Primary SSID: FPT Telecom',
    position: 'right',
    page: 'wlanBasicSetting2g',
    expected: 'FPT Telecom'
  },
  {
    selector: '#Pwd_WpaPsk',
    text: 'Bước 3: Nhập WPA Passphrase: 19006600',
    position: 'right',
    page: 'wlanBasicSetting2g',
    expected: '19006600'
  },
  {
    selector: '#Sel_BandWidth',
    text: 'Bước 4: Chọn Bandwidth: 20Mhz',
    position: 'right',
    page: 'wlanBasicSetting2g',
    expected: '20Mhz'
  },
  {
    selector: '#button_apply',
    text: 'Bước 5: Nhấn Save & Apply để lưu cấu hình',
    position: 'top',
    page: 'wlanBasicSetting2g'
  }
];
