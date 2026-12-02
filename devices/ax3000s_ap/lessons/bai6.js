/**
 * devices/ax3000s_ap/lessons/bai6.js
 * Bài 6: Cấu hình Port Forwarding trên AP AX3000S
 */

(function () {
  window.DEVICE_AX3000S_AP_LESSONS = window.DEVICE_AX3000S_AP_LESSONS || [];

  var lessonObj = {
    id: 'LAB_AX3000S_AP_06',
    title: 'Cấu hình Port Forwarding',
    subtitle: 'Cấu hình Port Forwarding',
    instructions: [
      '<b>Yêu cầu:</b>',
      'Thực hiện cấu hình Mở Port trên thiết bị theo các thông số được cung cấp dưới đây:',
      '- Tên dịch vụ: <span class="val">NAT FPT</span>',
      '- External Port: <span class="val">8080</span>',
      '- Internal IP: <span class="val">192.168.1.100</span>',
      '- Internal Port: <span class="val">8080</span>',
      '- Protocol: <span class="val">TCP/UDP</span>',
      '- Lease Duration: <span class="val">0</span>'
    ],
    practiceUrl: '/sim_ax3000s_ap/cgi-bin/luci/admin/advanced/nat/portforward',
    clearFields: [
      '#cusSrvName',
      '#sIp',
      '#ex_port',
      '#in_port'
    ],
    grading: {
      description: 'Kiểm tra cấu hình Port Forwarding trên AP AX3000S',
      rules: [
        {
          id: 'pf_enable',
          name: 'Enable',
          selector: '#enableVir',
          expected: ['1', 'on', 'true', 'ON'],
          type: 'any_of',
          trim: true,
          required: true
        },
        {
          id: 'pf_name',
          name: 'Tên dịch vụ',
          selector: '#cusSrvName',
          expected: 'NAT FPT',
          type: 'text_exact',
          trim: true,
          required: true
        },
        {
          id: 'pf_internal_ip',
          name: 'Internal IP',
          selector: '#sIp',
          expected: '192.168.1.100',
          type: 'text_exact',
          trim: true,
          required: true
        },
        {
          id: 'pf_lease',
          name: 'Lease Duration',
          selector: '#leasetime',
          expected: '0',
          type: 'text_exact',
          trim: true,
          required: true
        },
        {
          id: 'pf_proto',
          name: 'Protocol',
          selector: '#Proto',
          expected: '0',
          type: 'text_exact',
          trim: true,
          required: true
        },
        {
          id: 'pf_ext_port',
          name: 'External Port',
          selector: '#ex_port',
          expected: '8080',
          type: 'text_exact',
          trim: true,
          required: true
        },
        {
          id: 'pf_int_port',
          name: 'Internal Port',
          selector: '#in_port',
          expected: '8080',
          type: 'text_exact',
          trim: true,
          required: true
        }
      ]
    },
    guidePopups: (window.TOOLTIPS_AX3000S_AP && window.TOOLTIPS_AX3000S_AP['LAB_AX3000S_AP_06']) || []
  };

  var idx = window.DEVICE_AX3000S_AP_LESSONS.findIndex(function (l) { return l.id === 'LAB_AX3000S_AP_06'; });
  if (idx >= 0) {
    window.DEVICE_AX3000S_AP_LESSONS[idx] = lessonObj;
  } else {
    window.DEVICE_AX3000S_AP_LESSONS.push(lessonObj);
  }
})();
