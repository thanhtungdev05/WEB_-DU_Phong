/**
 * devices/ax3000s_ap/tooltips/bai4.js — Tooltip Hướng dẫn cho Bài 4: Cấu hình DNS trên AP AX3000S
 */

if (!window.TOOLTIPS_AX3000S_AP) window.TOOLTIPS_AX3000S_AP = {};

window.TOOLTIPS_AX3000S_AP['LAB_AX3000S_AP_04'] = [
  {
    selector: "#Sky_network_title li, #Sky_network_title span, #Sky_network_title, a[href*='/network']",
    text: 'Bước 1: Chọn Network',
    position: 'bottom',
    hideOnPage: 'network'
  },
  {
    selector: '#layer2-leaf-lancfg .dt, #layer2-leaf-lancfg',
    text: 'Bước 2: Chọn LAN Configuration',
    position: 'right',
    page: 'network',
    hideOnPage: 'lancfgv4|lancfgv6'
  },
  {
    selector: '#Sky_IPv4_Configuration, #layer2-leaf-lancfg #Sky_IPv4_Configuration',
    text: 'Bước phụ: Chọn IPv4 Configuration',
    position: 'right',
    page: 'lancfgv6',
    hideOnPage: 'lancfgv4'
  },
  {
    selector: '#Sky_DHCP_Enable, #dhcpSrvType2',
    text: 'Bước 3: Chọn Enable',
    position: 'top',
    page: 'lancfgv4',
    expected: '1'
  },
  {
    selector: 'label.skradio-text[for="dnsmode2"], #Sky_DHCP_Mode_Static, #dnsmode2',
    text: 'Bước 4: Chọn Static ở IPv4 DNS Mode',
    position: 'right',
    page: 'lancfgv4',
    expected: '1'
  },
  {
    selector: '#dnsPrimary',
    text: 'Bước 5: Nhập Primary DNS 210.245.31.220',
    position: 'right',
    page: 'lancfgv4',
    expected: '210.245.31.220'
  },
  {
    selector: '#dnsSecondary',
    text: 'Bước 6: Nhập Secondary DNS 8.8.8.8',
    position: 'right',
    page: 'lancfgv4',
    expected: '8.8.8.8'
  },
  {
    selector: 'html:has(#dhcpSrvType2:checked) #Sky_Apply',
    text: 'Bước 7: Nhấn Save & Apply',
    position: 'top',
    page: 'lancfgv4'
  }
];
