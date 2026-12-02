/**
 * devices/ax3000s_ap/tooltips/bai3.js — Tooltip Hướng dẫn cho Bài 3: Cấu hình Wi-Fi IoT trên AP AX3000S
 */

if (!window.TOOLTIPS_AX3000S_AP) window.TOOLTIPS_AX3000S_AP = {};

window.TOOLTIPS_AX3000S_AP['LAB_AX3000S_AP_03'] = [
  {
    selector: "#Sky_WLAN li, #Sky_WLAN span, #Sky_WLAN, a[href*='/wlan']",
    text: 'Bước 1: Chọn WLAN',
    position: 'bottom',
    hideOnPage: 'wlan'
  },
  {
    selector: '#layer2-leaf-advance .dt, #layer2-leaf-advance',
    text: 'Bước 2: Chọn Advance',
    position: 'right',
    page: 'wlan',
    hideOnPage: 'wlanMapSettingAll',
    condition: function(doc) {
      const submenu = doc.querySelector('#layer2-leaf-advance .layer3-menu');
      if (!submenu) return true;
      const style = doc.defaultView ? doc.defaultView.getComputedStyle(submenu) : null;
      return !style || style.display === 'none';
    }
  },
  {
    selector: '#layer2-leaf-advance #Sky_Multiple_SSID, #Sky_Multiple_SSID',
    text: 'Bước 3: Chọn Multiple SSID',
    position: 'right',
    page: 'wlan',
    hideOnPage: 'wlanMapSettingAll'
  },
  {
    selector: 'div.collapsible:nth-of-type(2) .collapsible-header:not(.active)',
    text: 'Bước 4: Chọn Wi-Fi Network_3 (IOT WiFi)',
    position: 'top',
    page: 'wlanMapSettingAll'
  },
  {
    selector: 'div.collapsible:nth-of-type(2) .active + .collapsible-content label[for="Chk_BandSteeringEnable_3"], div.collapsible:nth-of-type(2) .active + .collapsible-content #Chk_BandSteeringEnable_3',
    text: 'Bước 5: Tắt Band Steering (để tách riêng 2.4GHz)',
    position: 'right',
    page: 'wlanMapSettingAll'
  },
  {
    selector: 'div.collapsible:nth-of-type(2) .active + .collapsible-content label[for="Chk_SsidEnable_2G_3"], div.collapsible:nth-of-type(2) .active + .collapsible-content #Chk_SsidEnable_2G_3',
    text: 'Bước phụ: Tick chọn Enable (Bật 2.4GHz nếu đang tắt)',
    position: 'right',
    page: 'wlanMapSettingAll',
    expected: 'on',
    condition: function(doc) {
      const chk = doc.querySelector('#Chk_SsidEnable_2G_3');
      return chk && !chk.checked;
    }
  },
  {
    selector: 'div.collapsible:nth-of-type(2) .active + .collapsible-content #Txt_SSID_2G_3',
    text: 'Bước 6: Đặt tên Wi-Fi IOT (2.4G) FPT Telecom-IoT',
    position: 'right',
    page: 'wlanMapSettingAll',
    expected: 'FPT Telecom-IoT'
  },
  {
    selector: 'div.collapsible:nth-of-type(2) .active + .collapsible-content #Pwd_WpaPsk_2G_3',
    text: 'Bước 7: Đặt mật khẩu IOT (2.4G) 19006600',
    position: 'right',
    page: 'wlanMapSettingAll',
    expected: '19006600'
  },
  {
    selector: 'div.collapsible:nth-of-type(2) .active + .collapsible-content button[onclick="BntClick_Apply(2)"]',
    text: 'Bước 8: Lưu cấu hình IOT',
    position: 'top',
    page: 'wlanMapSettingAll'
  }
];
