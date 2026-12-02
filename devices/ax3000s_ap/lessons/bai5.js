/**
 * devices/ax3000s_ap/lessons/bai5.js
 * Bài 5: Cấu hình DHCP trên AP AX3000S
 */

(function () {
  window.DEVICE_AX3000S_AP_LESSONS = window.DEVICE_AX3000S_AP_LESSONS || [];

  var lessonObj = {
    id: 'LAB_AX3000S_AP_05',
    title: 'Cấu hình DHCP',
    subtitle: 'Cấu hình DHCP',
    instructions: [
      '<b>Yêu cầu:</b>',
      'Thực hiện đổi lớp mạng LAN và cấu hình DHCP trên thiết bị theo các thông số:',
      '- IP Address: <span class="val">192.168.2.1</span>',
      '- Subnet Mask: <span class="val">255.255.255.0</span>',
      '- Start IP: <span class="val">192.168.2.2</span>',
      '- End IP: <span class="val">192.168.2.254</span>',
      '- Lease Time: <span class="val">2 minute</span>'
    ],
    practiceUrl: '/sim_ax3000s_ap/cgi-bin/luci/admin/network/lancfg/lancfgv4',
    clearFields: [],
    grading: {
      description: 'Kiểm tra cấu hình IP LAN và DHCP trên AP AX3000S',
      rules: [
        {
          id: 'lan_ip',
          name: 'IP Address (Gateway)',
          selector: '#ethIpAddress',
          expected: '192.168.2.1',
          type: 'text_exact',
          trim: true,
          required: true
        },
        {
          id: 'lan_subnet',
          name: 'Subnet Mask',
          selector: '#ethSubnetMask',
          expected: '255.255.255.0',
          type: 'text_exact',
          trim: true,
          required: true
        },
        {
          id: 'lan_dhcp_enable',
          name: 'DHCP Server',
          selector: '#dhcpSrvType2',
          expected: ['1', 'on', 'true', 'ON'],
          type: 'any_of',
          trim: true,
          required: true
        },
        {
          id: 'lan_dhcp_start',
          name: 'Start IP',
          selector: '#dhcpEthStart',
          expected: '192.168.2.2',
          type: 'text_exact',
          trim: true,
          required: true
        },
        {
          id: 'lan_dhcp_end',
          name: 'End IP',
          selector: '#dhcpEthEnd',
          expected: '192.168.2.254',
          type: 'text_exact',
          trim: true,
          required: true
        },
        {
          id: 'lan_dhcp_lease',
          name: 'Lease Time',
          selector: '#dhcpLeasedTime',
          expected: '120',
          type: 'text_exact',
          trim: true,
          required: true
        }
      ]
    },
    guidePopups: (window.TOOLTIPS_AX3000S_AP && window.TOOLTIPS_AX3000S_AP['LAB_AX3000S_AP_05']) || []
  };

  var idx = window.DEVICE_AX3000S_AP_LESSONS.findIndex(function (l) { return l.id === 'LAB_AX3000S_AP_05'; });
  if (idx >= 0) {
    window.DEVICE_AX3000S_AP_LESSONS[idx] = lessonObj;
  } else {
    window.DEVICE_AX3000S_AP_LESSONS.push(lessonObj);
  }
})();
