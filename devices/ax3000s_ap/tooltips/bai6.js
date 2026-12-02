/**
 * devices/ax3000s_ap/tooltips/bai6.js — Tooltip Hướng dẫn cho Bài 6: Cấu hình Port Forwarding trên AP AX3000S
 */

if (!window.TOOLTIPS_AX3000S_AP) window.TOOLTIPS_AX3000S_AP = {};

window.TOOLTIPS_AX3000S_AP['LAB_AX3000S_AP_06'] = [
  {
    selector: "#Sky_Advanced li, #Sky_Advanced span, #Sky_Advanced, a[href*='/advanced']",
    text: 'Bước 1: Chọn Advanced',
    position: 'bottom',
    hideOnPage: 'advanced'
  },
  {
    selector: '#layer2-leaf-nat .dt, #layer2-leaf-nat',
    text: 'Bước phụ: Chọn NAT',
    position: 'right',
    page: 'advanced',
    hideOnPage: 'nat'
  },
  {
    selector: "#Sky_Port_Forwarding, #layer2-leaf-nat #Sky_Port_Forwarding, a[href*='/portforward']",
    text: 'Bước 2: Chọn Port Forwarding',
    position: 'right',
    page: 'nat',
    hideOnPage: 'portforward'
  },
  {
    selector: 'button[onclick="add_vircfg()"]',
    text: 'Bước 3: Nhấn Add',
    position: 'bottom',
    page: 'portforward'
  },
  {
    selector: '#VirEnable, label[for="enableVir"], #enableVir',
    text: 'Bước phụ: Bật Enable (nếu đang tắt)',
    position: 'top',
    page: 'portforward',
    condition: function(doc) {
      const cb = doc.querySelector('#enableVir');
      return cb && !cb.checked;
    }
  },
  {
    selector: '#cusSrvName',
    text: 'Bước 4: Nhập Tên dịch vụ (VD: NAT FPT)',
    position: 'right',
    page: 'portforward',
    expected: 'NAT FPT'
  },
  {
    selector: '#sIp',
    text: 'Bước 5: Nhập Internal IP 192.168.1.100',
    position: 'right',
    page: 'portforward',
    expected: '192.168.1.100'
  },
  {
    selector: '#leasetime',
    text: 'Bước 6: Nhập giá trị 0',
    position: 'right',
    page: 'portforward',
    expected: '0'
  },
  {
    selector: '#Proto',
    text: 'Bước 7: Chọn Protocol TCP/UDP',
    position: 'right',
    page: 'portforward',
    expected: '0'
  },
  {
    selector: '#ex_port',
    text: 'Bước 8: Nhập External Port (WAN) 8080',
    position: 'right',
    page: 'portforward',
    expected: '8080'
  },
  {
    selector: '#in_port',
    text: 'Bước 9: Nhập Internal Port (LAN) 8080',
    position: 'right',
    page: 'portforward',
    expected: '8080'
  },
  {
    selector: '#addPortApply_btn',
    text: 'Bước 10: Nhấn Save & Apply',
    position: 'top',
    page: 'portforward'
  }
];
