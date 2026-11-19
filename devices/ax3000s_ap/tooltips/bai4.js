/**
 * devices/ax3000s_ap/tooltips/bai4.js — Tooltip Hướng dẫn cho Bài 4: Cấu hình DNS trên AP AX3000S
 */

if (!window.TOOLTIPS_AX3000S_AP) window.TOOLTIPS_AX3000S_AP = {};

window.TOOLTIPS_AX3000S_AP['LAB_AX3000S_AP_04'] = [
  {
    selector: "#Sky_network_title span, #Sky_network_title, a[href*='/network'], #Sky_Network span, #Sky_Network",
    text: 'Bước 1: Chọn Network',
    position: 'bottom',
    hideOnPage: 'network'
  },
  {
    selector: "a[href*='/lancfgv4'], #layer2-leaf-lancfg .dt, #layer2-leaf-lancfg",
    text: 'Bước 2: Chọn LAN Configuration',
    position: 'right',
    hideOnPage: 'lancfgv4'
  },
  {
    selector: '#Sky_IPv4_Configuration, #layer2-leaf-lancfg #Sky_IPv4_Configuration',
    text: 'Bước 3: Chọn IPv4 Configuration',
    position: 'top',
    page: 'lancfgv4',
    condition: function(doc) {
      return !doc.querySelector('#dnsPrimary');
    }
  },
  {
    selector: '#Sky_DHCP_Enable',
    text: 'Bước 4: Chọn Enable',
    position: 'top',
    page: 'lancfgv4',
    expected: '1'
  },
  {
    selector: 'label.skradio-text[for="dnsmode2"]',
    text: 'Bước 5: Chọn Static ở IPv4 DNS Mode',
    position: 'right',
    page: 'lancfgv4',
    expected: '1'
  },
  {
    selector: '#dnsPrimary',
    text: 'Bước 6: Nhập Primary DNS 210.245.31.220',
    position: 'right',
    page: 'lancfgv4',
    expected: '210.245.31.220'
  },
  {
    selector: '#dnsSecondary',
    text: 'Bước 7: Nhập Secondary DNS 8.8.8.8',
    position: 'right',
    page: 'lancfgv4',
    expected: '8.8.8.8'
  },
  {
    selector: 'html:has(#dhcpSrvType2:checked) #Sky_Apply',
    text: 'Bước 8: Nhấn Save & Apply',
    position: 'top',
    page: 'lancfgv4'
  }
];
