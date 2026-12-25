/* Dynamic Home >> Topology binding for AP BE6500C (Actiontec prplOS).
   Shows "No data to display" when standalone un-meshed, or renders live
   Controller + Extender SVG + Drawer when paired in EasyMesh Topology. */
(function () {
  'use strict';

  function tenTep() {
    var n = (location.pathname.split('/').pop() || 'index.html').replace('.html', '');
    if (n.indexOf('m_') === 0) n = n.slice(2);
    return n.replace(/__t\d+$/, '');
  }
  if (tenTep() !== 'home__topology') return;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function ipv4Of(dev, fallbackIp) {
    var ips = (dev && Array.isArray(dev.ipAddresses)) ? dev.ipAddresses : [];
    var v4 = ips.find(function (a) { return a && a.version === 4; });
    return (v4 && v4.address) || (dev && dev.ipv4Address) || fallbackIp || '';
  }

  var state = {
    devices: [],
    internet: { status: 'Down' },
    easyMesh: { enabled: true, role: 'Agent' },
    lanIp: '192.168.1.100',
    primarySsid: 'FPT Telecom',
    selectedId: null,
    showDetails: false,
    zoomIndex: 0
  };
  var ZOOMS = [1, 0.85, 0.7];
  var _lastRefreshMs = 0;

  function fetchJson(path, fallback) {
    return fetch('/api/v1/data/' + path, { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : fallback; })
      .catch(function () { return fallback; });
  }

  function formatSpeed(conn) {
    if (!conn) return '1000 Mbps';
    if (conn.type === 'Wireless') {
      var w = conn.wireless || {};
      var rate = Number(w.downlinkPhyRate || w.uplinkPhyRate || 2400000000);
      return Math.round(rate >= 100000 ? rate / 1e6 : rate) + ' Mbps';
    }
    var eth = conn.ethernet || {};
    var br = Number(eth.bitRate || 1000000000);
    return Math.round(br >= 100000 ? br / 1e6 : br) + ' Mbps';
  }

  function renderDrawer(router, extenders, clients) {
    var drawerPaper = document.querySelector('[data-ap-topo-drawer="1"]');
    if (!drawerPaper) return;
    if (!state.selectedId) {
      drawerPaper.style.visibility = 'hidden';
      drawerPaper.style.transform = 'translateX(360px)';
      drawerPaper.innerHTML = '';
      return;
    }
    var target = state.devices.find(function (d) { return String(d.id || d.macAddress) === state.selectedId; }) || router;
    if (!target) return;
    var isExt = target.type === 'Extender';
    var conn = (target.connections || [])[0] || null;
    var backhaulLabel = conn && conn.type === 'Wireless' ? 'Wi-Fi Backhaul' : 'Ethernet (LAN ➔ LAN)';
    var speedLabel = formatSpeed(conn);
    var ipStr = ipv4Of(target, isExt ? state.lanIp : '192.168.1.1');

    drawerPaper.style.visibility = 'visible';
    drawerPaper.style.transform = 'translateX(0px)';
    drawerPaper.innerHTML = ''
      + '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;border-bottom:1px solid #e2e8f0;padding-bottom:8px;">'
      + '  <span style="font-weight:700;font-size:15px;color:#0f172a;">' + (isExt ? 'Extender Details' : 'Gateway Details') + '</span>'
      + '  <button type="button" id="topo-drawer-close" style="border:none;background:transparent;font-size:16px;cursor:pointer;color:#64748b;" title="Close">✕</button>'
      + '</div>'
      + '<div style="display:flex;flex-direction:column;gap:10px;font-size:13px;color:#334155;">'
      + '  <div style="display:flex;justify-content:space-between;"><span style="color:#64748b;">Hostname</span><b>' + esc(target.hostname || (isExt ? 'AP BE6500C' : 'ONT BE6500C')) + '</b></div>'
      + '  <div style="display:flex;justify-content:space-between;"><span style="color:#64748b;">Mesh Role</span><b style="color:#2f54eb;">' + (isExt ? 'Agent (Extender)' : 'Controller (Gateway)') + '</b></div>'
      + '  <div style="display:flex;justify-content:space-between;"><span style="color:#64748b;">IP Address</span><b>' + esc(ipStr) + '</b></div>'
      + '  <div style="display:flex;justify-content:space-between;"><span style="color:#64748b;">MAC Address</span><span style="font-family:monospace;">' + esc((target.macAddress || target.id || '').toUpperCase()) + '</span></div>'
      + '  <div style="display:flex;justify-content:space-between;"><span style="color:#64748b;">Wi-Fi SSID</span><b>' + esc(target.syncedSsid || state.primarySsid) + '</b></div>'
      + (isExt
        ? ('  <div style="display:flex;justify-content:space-between;"><span style="color:#64748b;">Backhaul</span><b style="color:#16a34a;">' + esc(backhaulLabel) + '</b></div>'
          + '  <div style="display:flex;justify-content:space-between;"><span style="color:#64748b;">Link Rate</span><b>' + esc(speedLabel) + '</b></div>')
        : ('  <div style="display:flex;justify-content:space-between;"><span style="color:#64748b;">Extenders Online</span><b>' + extenders.length + '</b></div>'
          + '  <div style="display:flex;justify-content:space-between;"><span style="color:#64748b;">Connected Clients</span><b>' + clients.length + '</b></div>'))
      + '</div>';

    var closeBtn = drawerPaper.querySelector('#topo-drawer-close');
    if (closeBtn) {
      closeBtn.addEventListener('click', function () {
        state.selectedId = null;
        render();
      });
    }
  }

  function ensureTopologyContainer(host) {
    var wrap = host.querySelector('.css-6n4fw9');
    if (wrap) return wrap;
    host.style.display = 'flex';
    host.style.flexDirection = 'column';
    host.style.minHeight = '480px';
    host.innerHTML = ''
      + '<div class="css-6n4fw9" style="position:relative;width:100%;height:100%;min-height:460px;display:flex;">'
      + '  <label data-ap-topo-switch-wrap="1" style="display:inline-flex;align-items:center;gap:8px;cursor:pointer;position:absolute;top:8px;right:24px;z-index:20;font-size:13px;font-weight:500;color:#334155;">'
      + '    <input type="checkbox" id="ap-topo-details-cb" style="width:16px;height:16px;cursor:pointer;accent-color:#16a34a;">'
      + '    <span>Show Connection Details</span>'
      + '  </label>'
      + '  <svg viewBox="0 0 760 480" class="css-whh5e5" style="width:100%;height:100%;display:block;min-height:420px;"></svg>'
      + '  <div data-ap-topo-drawer="1" style="position:fixed;top:64px;right:0;bottom:0;width:300px;background:#fff;padding:16px;border-left:1px solid #e2e8f0;box-shadow:-4px 0 16px rgba(15,23,42,0.08);transition:transform 0.2s ease,visibility 0.2s ease;visibility:hidden;transform:translateX(360px);z-index:30;"></div>'
      + '  <div style="position:fixed;right:24px;bottom:24px;display:flex;flex-direction:column;gap:8px;z-index:20;">'
      + '    <button type="button" id="ap-topo-zoom-in" style="width:36px;height:36px;border-radius:50%;border:1px solid #cbd5e1;background:#fff;cursor:pointer;font-size:18px;line-height:1;box-shadow:0 2px 6px rgba(0,0,0,0.08);" title="Zoom In">+</button>'
      + '    <button type="button" id="ap-topo-zoom-out" style="width:36px;height:36px;border-radius:50%;border:1px solid #cbd5e1;background:#fff;cursor:pointer;font-size:18px;line-height:1;box-shadow:0 2px 6px rgba(0,0,0,0.08);" title="Zoom Out">−</button>'
      + '  </div>'
      + '</div>';
    return host.querySelector('.css-6n4fw9');
  }

  function render() {
    var host = document.querySelector('.css-1geokqn');
    if (!host) return;

    var devs = Array.isArray(state.devices) ? state.devices : [];
    var router = devs.find(function (d) { return d && d.type === 'Router' && d.status === 'Up'; }) || null;
    var extenders = (state.easyMesh && state.easyMesh.enabled !== false)
      ? devs.filter(function (d) { return d && d.type === 'Extender' && d.status === 'Up'; })
      : [];
    var clients = devs.filter(function (d) { return d && d.type === 'Device' && d.status === 'Up'; });

    if (!router || extenders.length === 0) {
      host.style.display = '';
      host.innerHTML = '<div class="css-1p60k0o"><p class="MuiTypography-root MuiTypography-body1 css-1t32n0v">No data to display</p></div>';
      return;
    }

    var wrap = ensureTopologyContainer(host);
    var svg = wrap ? wrap.querySelector('svg.css-whh5e5') : null;
    if (!wrap || !svg) return;

    var cb = document.getElementById('ap-topo-details-cb');
    if (cb) {
      cb.checked = !!state.showDetails;
      if (!cb.__topoBind) {
        cb.__topoBind = true;
        cb.addEventListener('change', function () {
          state.showDetails = !!cb.checked;
          render();
        });
      }
    }
    var zin = document.getElementById('ap-topo-zoom-in');
    var zout = document.getElementById('ap-topo-zoom-out');
    if (zin && zout && !zin.__topoBind) {
      zin.__topoBind = true;
      zout.__topoBind = true;
      zin.addEventListener('click', function () {
        if (state.zoomIndex > 0) { state.zoomIndex -= 1; render(); }
      });
      zout.addEventListener('click', function () {
        if (state.zoomIndex < ZOOMS.length - 1) { state.zoomIndex += 1; render(); }
      });
    }

    var W = Math.max(wrap.clientWidth || 760, 620);
    var H = Math.max(wrap.clientHeight || 480, 440);
    if (extenders.length > 1) H = Math.max(H, 290 + extenders.length * 185);
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    svg.setAttribute('width', '100%');
    svg.setAttribute('height', '100%');

    var scale = ZOOMS[state.zoomIndex] || 1;
    var routerX = Math.max(150, Math.round(W / 2 - 180));
    var globeY = 85;
    var routerY = 265;
    var cardSize = state.showDetails ? 184 : 150;
    var halfCard = cardSize / 2;

    var isInetUp = String((state.internet && state.internet.status) || '').toLowerCase() === 'up';
    var globeImg = isInetUp ? '/assets/globe-online.svg' : '/assets/globe-offline-O76vukYS.svg';
    var inetBg = isInetUp ? '#dcfce7' : 'rgba(0,0,0,0.08)';
    var inetColor = isInetUp ? '#15803d' : 'rgba(0,0,0,0.87)';
    var inetText = isInetUp ? 'Internet Connected' : 'Internet Disconnected';
    var routerId = String(router.id || router.macAddress || 'ONT-BE6500C');
    var routerIp = ipv4Of(router, '192.168.1.1');
    var routerSel = state.selectedId === routerId;

    var svgHtml = '';
    svgHtml += '<g transform="translate(' + Math.round(W * (1 - scale) / 2) + ', ' + Math.round(H * (1 - scale) / 2) + ') scale(' + scale + ')">';

    if (isInetUp) {
      svgHtml += '<line x1="' + routerX + '" y1="' + (globeY + 46) + '" x2="' + routerX + '" y2="' + (routerY - halfCard) + '" stroke="#4caf50" stroke-width="2" />';
    }
    svgHtml += '<g transform="translate(' + routerX + ', ' + globeY + ')">'
      + '<foreignObject width="170" height="110" x="-85" y="-36" style="overflow:visible;">'
      + '<div xmlns="http://www.w3.org/1999/xhtml" style="width:100%;display:flex;flex-direction:column;align-items:center;">'
      + '<img src="' + globeImg + '" alt="globe icon" style="width:48px;height:48px;">'
      + '<div style="margin-top:8px;padding:3px 10px;border-radius:16px;font-size:12px;font-weight:600;background:' + inetBg + ';color:' + inetColor + ';white-space:nowrap;">' + inetText + '</div>'
      + '</div></foreignObject></g>';

    var extStartX = Math.min(W - 140, routerX + 360);
    extenders.forEach(function (ext, idx) {
      var extId = String(ext.id || ext.macAddress || ('ext-' + idx));
      var extY = routerY + idx * 185;
      var conn = (ext.connections || [])[0] || null;
      var isWifi = conn && conn.type === 'Wireless';
      var extIp = ipv4Of(ext, state.lanIp || '192.168.1.100');
      var extHost = ext.hostname || 'AP BE6500C';
      var speedStr = formatSpeed(conn);
      var isSel = state.selectedId === extId;

      var x1 = routerX + halfCard;
      var y1 = routerY;
      var x2 = extStartX - halfCard;
      var y2 = extY;
      var dPath = (idx === 0)
        ? ('M' + x1 + ',' + y1 + ' L' + x2 + ',' + y2)
        : ('M' + x1 + ',' + y1 + ' H' + Math.round((x1 + x2) / 2 - 24) + ' V' + y2 + ' H' + x2);
      svgHtml += '<path fill="none" stroke="#2f54eb" stroke-width="2" ' + (isWifi ? 'stroke-dasharray="4 2"' : '') + ' d="' + dPath + '" />';

      var midX = Math.round((x1 + x2) / 2);
      var pillW = 140;
      svgHtml += '<foreignObject width="' + pillW + '" height="64" x="' + (midX - pillW / 2) + '" y="' + (y2 - 16) + '" style="overflow:visible;">'
        + '<div xmlns="http://www.w3.org/1999/xhtml" style="display:flex;flex-direction:column;align-items:center;gap:4px;">'
        + '<span style="background:#fff;border:1px solid #cbd5e1;border-radius:99px;padding:3px 10px;font-size:12px;font-weight:600;color:#1e293b;box-shadow:0 1px 4px rgba(0,0,0,0.08);white-space:nowrap;">'
        + (isWifi ? 'Wi-Fi' : 'Ethernet') + '</span>'
        + (state.showDetails
          ? '<span style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:2px 8px;font-size:11px;color:#475569;white-space:nowrap;">Link Rate ' + esc(speedStr) + '</span>'
          : '')
        + '</div></foreignObject>';

      svgHtml += '<g transform="translate(' + extStartX + ', ' + extY + ')">'
        + '<foreignObject width="' + cardSize + '" height="' + cardSize + '" x="' + (-halfCard) + '" y="' + (-halfCard) + '" style="overflow:visible;">'
        + '<div xmlns="http://www.w3.org/1999/xhtml" data-ftc-topo-role="extender" data-topo-id="' + esc(extId) + '" '
        + 'style="width:' + cardSize + 'px;height:' + cardSize + 'px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;background:#fff;border-radius:8px;border:1px solid ' + (isSel ? '#2f54eb' : '#e2e8f0') + ';border-bottom:2px solid #2f54eb;box-shadow:0 2px 8px rgba(15,23,42,0.08);cursor:pointer;padding:8px;box-sizing:border-box;">'
        + '<div style="width:52px;height:52px;display:flex;align-items:center;justify-content:center;"><img src="/equipment.png" width="52" height="52" alt="extender icon" style="object-fit:contain;"></div>'
        + '<div style="width:100%;text-align:center;">'
        + '<h6 style="margin:0;font-size:14px;font-weight:700;color:#0f172a;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(extHost) + '</h6>'
        + '<span style="font-size:12px;color:#64748b;">' + esc(extIp) + '</span>'
        + '<div style="margin-top:2px;"><span style="display:inline-block;background:#dcfce7;color:#15803d;font-size:10px;font-weight:700;padding:1px 7px;border-radius:99px;">Mesh Agent</span></div>'
        + '</div>'
        + (state.showDetails ? '<div style="width:100%;background:#f8fafc;padding:4px 8px;border-radius:4px;font-size:11px;color:#334155;text-align:center;">ETH 1 &bull; ' + esc(speedStr) + '</div>' : '')
        + '</div></foreignObject></g>';
    });

    svgHtml += '<g transform="translate(' + routerX + ', ' + routerY + ')">'
      + '<foreignObject width="' + cardSize + '" height="' + cardSize + '" x="' + (-halfCard) + '" y="' + (-halfCard) + '" style="overflow:visible;">'
      + '<div xmlns="http://www.w3.org/1999/xhtml" data-ftc-topo-role="controller" data-topo-id="' + esc(routerId) + '" '
      + 'style="width:' + cardSize + 'px;height:' + cardSize + 'px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;background:#fff;border-radius:8px;border:1px solid ' + (routerSel ? '#2f54eb' : '#e2e8f0') + ';border-bottom:2px solid #2f54eb;box-shadow:0 2px 8px rgba(15,23,42,0.08);cursor:pointer;padding:8px;box-sizing:border-box;">'
      + '<div style="width:52px;height:52px;display:flex;align-items:center;justify-content:center;"><img src="/equipment.png" width="52" height="52" alt="equipment icon" style="object-fit:contain;"></div>'
      + '<div style="width:100%;text-align:center;">'
      + '<h6 style="margin:0;font-size:14px;font-weight:700;color:#0f172a;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(router.hostname || 'ONT BE6500C') + '</h6>'
      + '<span style="font-size:12px;color:#64748b;">' + esc(routerIp) + '</span>'
      + '<div style="margin-top:2px;"><span style="display:inline-block;background:#e0e7ff;color:#1d4ed8;font-size:10px;font-weight:700;padding:1px 7px;border-radius:99px;">Controller</span></div>'
      + '</div>'
      + (state.showDetails ? '<div style="width:100%;background:#f8fafc;padding:4px 8px;border-radius:4px;font-size:11px;color:#334155;text-align:center;">Extenders: ' + extenders.length + ' &bull; Clients: ' + clients.length + '</div>' : '')
      + '</div></foreignObject></g>';

    svgHtml += '</g>';
    svg.innerHTML = svgHtml;

    svg.querySelectorAll('[data-topo-id]').forEach(function (card) {
      card.addEventListener('click', function () {
        var tid = card.getAttribute('data-topo-id');
        state.selectedId = (state.selectedId === tid) ? null : tid;
        render();
      });
    });

    renderDrawer(router, extenders, clients);
  }

  function capNhatTopology() {
    _lastRefreshMs = Date.now();
    return Promise.all([
      fetchJson('devices', []),
      fetchJson('internetConnection', { status: 'Down' }),
      fetchJson('easyMesh', { enabled: true, role: 'Agent' }),
      fetchJson('interfaces/configurations', []),
      fetchJson('ssids', [])
    ]).then(function (kq) {
      state.devices = Array.isArray(kq[0]) ? kq[0] : [];
      state.internet = (kq[1] && typeof kq[1] === 'object') ? kq[1] : { status: 'Down' };
      state.easyMesh = (kq[2] && typeof kq[2] === 'object') ? kq[2] : { enabled: true, role: 'Agent' };
      var ifaces = Array.isArray(kq[3]) ? kq[3] : [];
      var lanIf = ifaces.find(function (i) { return i && String(i.id || i.name || '').toLowerCase() === 'lan'; });
      if (lanIf && lanIf.ipv4Settings && lanIf.ipv4Settings.ipAddress) {
        state.lanIp = lanIf.ipv4Settings.ipAddress;
      }
      var ssids = Array.isArray(kq[4]) ? kq[4] : [];
      var p24 = ssids.find(function (s) { return s && s.type === 'Primary'; });
      if (p24 && p24.name) state.primarySsid = p24.name;
      render();
    });
  }

  window.capNhatTopology = capNhatTopology;

  function scheduleRefresh() {
    if (Date.now() - _lastRefreshMs < 250) return;
    capNhatTopology();
  }
  window.addEventListener('focus', scheduleRefresh);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) scheduleRefresh();
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', capNhatTopology);
  } else {
    capNhatTopology();
  }
})();
