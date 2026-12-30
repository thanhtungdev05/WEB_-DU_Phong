/**
 * devices/ax3000gzv3/tooltips/bai5.js — Tooltip Bài 5: Cấu hình DHCP trên ONT AX3000GZV3
 */
(function () {
  'use strict';

  window.TOOLTIPS_AX3000GZV3 = window.TOOLTIPS_AX3000GZV3 || {};

  window.TOOLTIPS_AX3000GZV3.LAB_AX3000GZV3_05 = [
    {
      selector: '#topmenu a[href*="localnetwork"]',
      text: 'Bước 1: Chọn Local Network',
      position: 'bottom',
      hideOnPage: 'localnetwork'
    },
    {
      selector: '#sidebarmenu a[href*="/localnetwork/lan"]',
      text: 'Bước 2: Chọn LAN',
      position: 'right',
      page: 'localnetwork',
      hideOnPage: 'lan'
    },
    {
      selector: '.tabs a[href*="dhcpv4"]',
      text: 'Chọn tab IPv4',
      position: 'bottom',
      page: 'lan',
      condition: function (doc) {
        var tab = doc.querySelector('.tabs li.tabmenu-item-dhcpv4_status');
        return Boolean(tab && !tab.classList.contains('active'));
      }
    },
    {
      selector: 'h3[name="content"]:contains("DHCP Server")',
      text: 'Bước 3: Chọn DHCP Server',
      position: 'right',
      page: 'lan',
      condition: function (doc) {
        var tab = doc.querySelector('.tabs li.tabmenu-item-dhcpv4_status');
        if (tab && !tab.classList.contains('active')) return false;
        var sec = doc.querySelector('#cbi-network .cbi-section');
        return Boolean(sec && doc.defaultView && doc.defaultView.getComputedStyle(sec).display === 'none');
      }
    },
    {
      selector: '[id="cbid.network.lan.ignore"] .cbi-radio:first-child',
      text: 'Đảm bảo DHCP Enable đang chọn On',
      position: 'right',
      page: 'lan',
      condition: function (doc) {
        var r = doc.querySelector('[id="widget.cbid.network.lan.ignore.0"]');
        return Boolean(r && !r.checked);
      }
    },
    {
      selector: '[id="widget.cbid.network.lan.ipaddr"]',
      text: 'Bước 4: Nhập LAN IP Address: 192.168.10.1',
      position: 'right',
      page: 'lan'
    },
    {
      selector: '[id="widget.cbid.network.lan.netmask"]',
      text: 'Bước 5: Nhập Subnet Mask: 255.255.255.0',
      position: 'right',
      page: 'lan'
    },
    {
      selector: '[id="widget.cbid.network.lan.start"]',
      text: 'Bước 6: Nhập DHCP Start IP Address: 192.168.10.2',
      position: 'right',
      page: 'lan'
    },
    {
      selector: '[id="widget.cbid.network.lan.end"]',
      text: 'Bước 7: Nhập DHCP End IP Address: 192.168.10.254',
      position: 'right',
      page: 'lan'
    },
    {
      selector: '[id="widget.cbid.network.lan.leasetime"]',
      text: 'Bước 8: Nhập Custom Lease Time: 43200',
      position: 'right',
      page: 'lan'
    },
    {
      selector: '.cbi-page-actions .cbi-button-save',
      text: 'Bước 9: Chọn Apply để lưu cấu hình',
      position: 'top',
      page: 'lan'
    }
  ];
})();
