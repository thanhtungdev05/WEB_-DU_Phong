/**
 * devices/ax3000gzv3/lessons/bai6.js
 * Bài 6: Cấu hình Port Forwarding trên ONT AX3000GZV3
 */
(function () {
  'use strict';

  window.DEVICE_AX3000GZV3_LESSONS = window.DEVICE_AX3000GZV3_LESSONS || [];

  var lessonObj = {
    id: 'LAB_AX3000GZV3_06',
    title: 'Cấu hình Port Forwarding',
    subtitle: 'Cấu hình Port Forwarding',
    instructions: [
      '<b>Yêu cầu:</b>',
      'Thực hiện cấu hình mở Port (Port Forwarding) trên thiết bị theo các thông số được cung cấp dưới đây:',
      '- Enable: <span class="val">On</span>',
      '- Name: <span class="val">FPT Telecom</span>',
      '- Protocol: <span class="val">TCP</span>',
      '- WAN Host IP Address: <span class="val">0.0.0.0/0</span>',
      '- LAN Host: <span class="val">192.168.1.254</span>',
      '- WAN Port: <span class="val">8080</span>',
      '- LAN Host Port: <span class="val">8080</span>'
    ],
    practiceUrl: '/sim_ax3000gzv3/cgi-bin/luci/admin/internet/security/forwards',
    clearFields: [
      'body.modal-overlay-active .cbi-modal [data-name="name"] input',
      'body.modal-overlay-active .cbi-modal [data-name="src_ip"] input',
      'body.modal-overlay-active .cbi-modal [data-name="dest_ip"] input',
      'body.modal-overlay-active .cbi-modal [data-name="src_dport"] input',
      'body.modal-overlay-active .cbi-modal [data-name="dest_port"] input'
    ],
    allowedSelectors: [
      'body.modal-overlay-active .cbi-modal [data-name="enabled"] input[type="radio"]',
      'body.modal-overlay-active .cbi-modal [data-name="proto"] select'
    ],
    grading: {
      description: 'Kiểm tra cấu hình Port Forwarding trên ONT AX3000GZV3',
      rules: [
        {
          id: 'pf_enabled',
          name: 'Enable',
          selector: 'body.modal-overlay-active .cbi-modal [data-name="enabled"] input[type="radio"][value="1"], body.modal-overlay-active .cbi-modal [data-name="enabled"] .cbi-radio:first-child input[type="radio"]',
          expected: ['1', 'true', 'On', 'on'],
          type: 'any_of',
          trim: true,
          required: true
        },
        {
          id: 'pf_name',
          name: 'Name',
          selector: 'body.modal-overlay-active .cbi-modal [data-name="name"] input',
          expected: 'FPT Telecom',
          type: 'text_exact',
          trim: true,
          required: true
        },
        {
          id: 'pf_proto',
          name: 'Protocol',
          selector: 'body.modal-overlay-active .cbi-modal [data-name="proto"] select',
          expected: ['tcp', 'TCP'],
          type: 'any_of',
          trim: true,
          required: true
        },
        {
          id: 'pf_wan_ip',
          name: 'WAN Host IP Address',
          selector: 'body.modal-overlay-active .cbi-modal [data-name="src_ip"] input',
          expected: '0.0.0.0/0',
          type: 'text_exact',
          trim: true,
          required: true
        },
        {
          id: 'pf_lan_ip',
          name: 'LAN Host',
          selector: 'body.modal-overlay-active .cbi-modal [data-name="dest_ip"] input',
          expected: '192.168.1.254',
          type: 'text_exact',
          trim: true,
          required: true
        },
        {
          id: 'pf_wan_port',
          name: 'WAN Port',
          selector: 'body.modal-overlay-active .cbi-modal [data-name="src_dport"] input',
          expected: '8080',
          type: 'text_exact',
          trim: true,
          required: true
        },
        {
          id: 'pf_lan_port',
          name: 'LAN Host Port',
          selector: 'body.modal-overlay-active .cbi-modal [data-name="dest_port"] input',
          expected: '8080',
          type: 'text_exact',
          trim: true,
          required: true
        }
      ]
    },
    onSimSave: function (simWin) {
      if (!window.AX3000GZV3_UTILS || !window.AX3000GZV3_UTILS.snapshotModalLessonSave) return;
      window.AX3000GZV3_UTILS.snapshotModalLessonSave(simWin, lessonObj, {
        validate: function (modal) {
          var requiredSelectors = [
            '[data-name="name"] input',
            '[data-name="dest_ip"] input',
            '[data-name="src_dport"] input',
            '[data-name="dest_port"] input'
          ];
          for (var i = 0; i < requiredSelectors.length; i++) {
            var el = modal.querySelector(requiredSelectors[i]);
            if (!el || !(el.value || '').trim()) return false;
          }
          return true;
        }
      });
    },
    guidePopups: (window.TOOLTIPS_AX3000GZV3 && window.TOOLTIPS_AX3000GZV3['LAB_AX3000GZV3_06']) || []
  };

  if (window.AX3000GZV3_UTILS && window.AX3000GZV3_UTILS.registerLesson) {
    window.AX3000GZV3_UTILS.registerLesson(lessonObj);
  } else {
    var idx = window.DEVICE_AX3000GZV3_LESSONS.findIndex(function (l) { return l.id === lessonObj.id; });
    if (idx >= 0) window.DEVICE_AX3000GZV3_LESSONS[idx] = lessonObj;
    else window.DEVICE_AX3000GZV3_LESSONS.push(lessonObj);
  }
})();
