/**
 * devices/ax3000s_ap/tooltips/bai5.js — Tooltip Hướng dẫn cho Bài 5: Cấu hình DHCP trên AP AX3000S
 */

if (!window.TOOLTIPS_AX3000S_AP) window.TOOLTIPS_AX3000S_AP = {};

window.TOOLTIPS_AX3000S_AP['LAB_AX3000S_AP_05'] = [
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
    selector: '#ethIpAddress',
    text: 'Bước 3: Nhập IP Address (Gateway) 192.168.2.1',
    position: 'right',
    page: 'lancfgv4',
    expected: '192.168.2.1'
  },
  {
    selector: '#ethSubnetMask',
    text: 'Bước 4: Nhập Subnet Mask 255.255.255.0',
    position: 'right',
    page: 'lancfgv4',
    expected: '255.255.255.0'
  },
  {
    selector: '#dhcpEthStart',
    text: 'Bước 5: Đặt Start IP 192.168.2.2',
    position: 'right',
    page: 'lancfgv4',
    expected: '192.168.2.2'
  },
  {
    selector: '#dhcpEthEnd',
    text: 'Bước 6: Đặt End IP 192.168.2.254',
    position: 'right',
    page: 'lancfgv4',
    expected: '192.168.2.254'
  },
  {
    selector: '#dhcpLeasedTime',
    text: 'Bước 7: Chọn Lease Time 2 minute',
    position: 'right',
    page: 'lancfgv4',
    expected: '120'
  },
  {
    selector: '#Sky_Apply',
    text: 'Bước 8: Nhấn Save & Apply',
    position: 'top',
    page: 'lancfgv4'
  }
];
