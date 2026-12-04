/**
 * devices/ax3000gzv3/lessons/bai5.js
 * Bài 5: Cấu hình DHCP trên ONT AX3000GZV3
 */
(function () {
  'use strict';

  window.DEVICE_AX3000GZV3_LESSONS = window.DEVICE_AX3000GZV3_LESSONS || [];

  var lessonObj = {
    id: 'LAB_AX3000GZV3_05',
    title: 'Cấu hình DHCP',
    subtitle: 'Cấu hình DHCP',
    instructions: [
      '<b>Yêu cầu:</b>',
      'Thực hiện cấu hình dịch vụ DHCP Server (LAN) theo các thông số được cung cấp dưới đây:',
      '- Enable: <span class="val">On</span>',
      '- LAN IP Address: <span class="val">192.168.10.1</span>',
      '- Subnet Mask: <span class="val">255.255.255.0</span>',
      '- DHCP Start IP Address: <span class="val">192.168.10.2</span>',
      '- DHCP End IP Address: <span class="val">192.168.10.254</span>',
      '- Custom Lease Time: <span class="val">43200</span> (giây = 12 giờ)'
    ],
    practiceUrl: '/sim_ax3000gzv3/cgi-bin/luci/admin/localnetwork/lan',
    clearFields: [],
    allowedSelectors: [
      '[id="widget.cbid.network.lan.ignore.0"]',
      '[id="widget.cbid.network.lan.ignore.1"]'
    ],
    grading: {
      description: 'Kiểm tra cấu hình IP LAN và DHCP Server trên ONT AX3000GZV3',
      rules: [
        {
          id: 'dhcp_enable',
          name: 'Enable DHCP Server',
          selector: '[id="widget.cbid.network.lan.ignore.0"]',
          expected: ['0', 'true', 'On', 'on'],
          type: 'any_of',
          trim: true,
          required: true
        },
        {
          id: 'dhcp_ip',
          name: 'LAN IP Address',
          selector: '[id="widget.cbid.network.lan.ipaddr"]',
          expected: '192.168.10.1',
          type: 'text_exact',
          trim: true,
          required: true
        },
        {
          id: 'dhcp_netmask',
          name: 'Subnet Mask',
          selector: '[id="widget.cbid.network.lan.netmask"]',
          expected: '255.255.255.0',
          type: 'text_exact',
          trim: true,
          required: true
        },
        {
          id: 'dhcp_start',
          name: 'DHCP Start IP Address',
          selector: '[id="widget.cbid.network.lan.start"]',
          expected: '192.168.10.2',
          type: 'text_exact',
          trim: true,
          required: true
        },
        {
          id: 'dhcp_end',
          name: 'DHCP End IP Address',
          selector: '[id="widget.cbid.network.lan.end"]',
          expected: '192.168.10.254',
          type: 'text_exact',
          trim: true,
          required: true
        },
        {
          id: 'dhcp_leasetime',
          name: 'Custom Lease Time',
          selector: '[id="widget.cbid.network.lan.leasetime"]',
          expected: '43200',
          type: 'text_exact',
          trim: true,
          required: true
        }
      ]
    },
    guidePopups: (window.TOOLTIPS_AX3000GZV3 && window.TOOLTIPS_AX3000GZV3['LAB_AX3000GZV3_05']) || []
  };

  if (window.AX3000GZV3_UTILS && window.AX3000GZV3_UTILS.registerLesson) {
    window.AX3000GZV3_UTILS.registerLesson(lessonObj);
  } else {
    var idx = window.DEVICE_AX3000GZV3_LESSONS.findIndex(function (l) { return l.id === lessonObj.id; });
    if (idx >= 0) window.DEVICE_AX3000GZV3_LESSONS[idx] = lessonObj;
    else window.DEVICE_AX3000GZV3_LESSONS.push(lessonObj);
  }
})();
