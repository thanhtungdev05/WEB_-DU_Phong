/**
 * devices/ax3000s_ap/tooltips/bai6.js — Tooltip Hướng dẫn cho Bài 6: Cấu hình Port Forwarding trên AP AX3000S
 */

if (!window.TOOLTIPS_AX3000S_AP) window.TOOLTIPS_AX3000S_AP = {};

window.TOOLTIPS_AX3000S_AP['LAB_AX3000S_AP_06'] = [
  {
    selector: "a[href*='/advanced'], #Sky_Advanced span, #Sky_Advanced",
    text: 'Bước 1: Chọn Advanced',
    position: 'bottom',
    hideOnPage: 'advanced'
  },
  {
    selector: "a[href*='/portforward'], a[href*='/nat'], #layer2-leaf-nat .dt, #layer2-leaf-nat",
    text: 'Bước 2: Chọn NAT',
    position: 'right',
    hideOnPage: 'nat'
  },
  {
    selector: "a[href*='/portforward'], #Sky_Port_Forwarding, #layer2-leaf-nat #Sky_Port_Forwarding",
    text: 'Bước 3: Chọn Port Forwarding',
    position: 'bottom',
    page: 'dmz'
  },
  {
    selector: 'button[onclick="add_vircfg()"]',
    text: 'Bước 4: Nhấn Add',
    position: 'bottom',
    page: 'portforward'
  },
  {
    selector: '#VirEnable, label[for="enableVir"]',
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
    text: 'Bước 5: Nhập Tên dịch vụ (VD: NAT FPT)',
    position: 'right',
    page: 'portforward',
    expected: 'NAT FPT'
  },
  {
    selector: '#sIp',
    text: 'Bước 6: Nhập Internal IP 192.168.1.100',
    position: 'right',
    page: 'portforward',
    expected: '192.168.1.100'
  },
  {
    selector: '#leasetime',
    text: 'Bước 7: Nhập giá trị 0',
    position: 'right',
    page: 'portforward',
    expected: '0'
  },
  {
    selector: '#Proto',
    text: 'Bước 8: Chọn Protocol TCP/UDP',
    position: 'right',
    page: 'portforward',
    expected: '0'
  },
  {
    selector: '#ex_port',
    text: 'Bước 9: Nhập External Port (WAN) 8080',
    position: 'right',
    page: 'portforward',
    expected: '8080'
  },
  {
    selector: '#in_port',
    text: 'Bước 10: Nhập Internal Port (LAN) 8080',
    position: 'right',
    page: 'portforward',
    expected: '8080'
  },
  {
    selector: '#addPortApply_btn',
    text: 'Bước 11: Nhấn Save & Apply',
    position: 'top',
    page: 'portforward'
  }
];
