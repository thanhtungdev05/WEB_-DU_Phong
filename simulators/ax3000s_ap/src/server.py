#!/usr/bin/env python3
"""Máy chủ giả lập FPT Mesh Router AX3000S (Firmware V2.0.4).

Đạt trọn vẹn 4 mức độ trung thực:
  1. Hình ảnh: HTML, CSS, JS, font, icon nguyên bản từ thiết bị thật.
  2. Cấu trúc: giữ nguyên mọi URL (/cgi-bin/luci, /ubus, /cgi-bin/cgi-*), DOM, tên hàm JS.
  3. Giao tiếp: đúng chuẩn AES-128-CBC login, sysauth cookie, JSON-RPC 2.0 /ubus đơn & batch.
  4. Trạng thái: kho cấu hình trung tâm ConfigStore (state.json) đồng bộ 2 chiều toàn thiết bị.
"""
from __future__ import annotations

import hashlib
import io
import json
import mimetypes
import os
import pathlib
import re
import secrets
import sys
import tarfile
import threading
import time
from http import HTTPStatus
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse

try:
    from . import config_store as _cs
except ImportError:
    import config_store as _cs

STORE = _cs.STORE

PORT = int(sys.argv[1]) if (len(sys.argv) > 1 and str(sys.argv[1]).isdigit()) else 8099
HERE = pathlib.Path(__file__).resolve().parent
DEV_DIR = HERE.parent
REF_DIR = DEV_DIR / "reference"
HTML_DIR = REF_DIR / "html"
CGI_DIR = REF_DIR / "cgi"
SPEC_DIR = DEV_DIR / "spec"
WWW_DIR = HERE / "www"
ROOT = str(WWW_DIR)

SESSIONS: dict[str, dict] = {}
SESSION_LOCK = threading.RLock()
_SESSION_TTL_SECONDS = 1800
_MAX_SESSIONS = max(200, int(os.environ.get("FTC_AX3000S_AP_MAX_SESSIONS", "2000") or 2000))


def _prune_sessions_unlocked(now: float | None = None) -> int:
    ts = now if now is not None else time.time()
    expired = [
        k
        for k, v in SESSIONS.items()
        if ts - float(v.get("last_seen", v.get("created_at", ts))) > _SESSION_TTL_SECONDS
    ]
    for k in expired:
        SESSIONS.pop(k, None)
    evicted = 0
    while len(SESSIONS) >= _MAX_SESSIONS:
        oldest_sid = min(
            SESSIONS,
            key=lambda k: (
                1 if SESSIONS[k].get("logged_in") else 0,
                float(SESSIONS[k].get("last_seen", SESSIONS[k].get("created_at", 0.0))),
            ),
        )
        SESSIONS.pop(oldest_sid, None)
        evicted += 1
    if evicted > 0:
        try:
            sys.stderr.write(json.dumps({
                "level": "warning",
                "event": "simulator_session_evicted",
                "sim_id": "ax3000s_ap",
                "evicted_count": evicted,
                "active_sessions": len(SESSIONS),
                "max_sessions": _MAX_SESSIONS,
                "ts": int(ts),
            }) + "\n")
            sys.stderr.flush()
        except Exception:
            pass
    return len(expired) + evicted

mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("text/html; charset=utf-8", ".htm")
mimetypes.add_type("text/css; charset=utf-8", ".css")
mimetypes.add_type("image/svg+xml", ".svg")
mimetypes.add_type("font/woff", ".woff")
mimetypes.add_type("font/woff2", ".woff2")
mimetypes.add_type("application/pdf", ".pdf")


def _load_route_map() -> dict[str, str]:
    menu_file = SPEC_DIR / "menu-tree.json"
    if not menu_file.exists():
        return {}
    data = json.loads(menu_file.read_text(encoding="utf-8"))
    out: dict[str, str] = {}
    for r in data.get("routes", []):
        route_key = r.get("menu_path", "")
        if route_key and r.get("view"):
            out[route_key] = r["view"]
    return out


ROUTE_VIEW_MAP = _load_route_map()


def _new_hex_sid() -> str:
    return secrets.token_hex(16)


def _read_cgi_text(filename: str, fallback: str = "") -> str:
    p = CGI_DIR / filename
    if p.exists():
        return p.read_text(encoding="utf-8", errors="replace")
    return fallback


def _build_usage_log() -> bytes:
    raw = _read_cgi_text("usage.log", "")
    lines = [ln.strip() for ln in raw.splitlines() if ln.strip()]
    if not lines:
        now = int(time.time())
        out = [f"{now - i * 30},18,38" for i in range(20, -1, -1)]
        return ("\n".join(out) + "\n").encode("utf-8")
    now = int(time.time())
    n = len(lines)
    out = []
    for idx, ln in enumerate(lines):
        parts = ln.split(",")
        if len(parts) == 3:
            ts = now - (n - 1 - idx) * 30
            out.append(f"{ts},{parts[1]},{parts[2]}")
        else:
            out.append(ln)
    return ("\n".join(out) + "\n").encode("utf-8")


def _make_dummy_targz() -> bytes:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tf:
        payload = json.dumps(STORE.snapshot(), indent=2, ensure_ascii=False).encode("utf-8")
        info = tarfile.TarInfo(name="ax3000s_config.json")
        info.size = len(payload)
        info.mtime = int(time.time())
        tf.addfile(info, io.BytesIO(payload))
    return buf.getvalue()


_LOGIN_PREFIX_JS = """<script id="ftc-ax3000s-ap-login-shim">
(function(){
  try {
    var p = (window.location && window.location.pathname) || '';
    var m = p.match(/^(.*?\\/sim_ax3000s_ap)(?:\\/|$)/);
    if (m) {
      var f = document.getElementById('fLogin');
      if (f) f.action = m[1] + '/cgi-bin/luci';
    }
  } catch (e) {}
})();
</script>"""

_PORTAL_SHIM_HTML = """<style id="ftc-ax3000s-ap-css">
.nav-layer1 a { display: block; float: left; }
</style>
<script id="ftc-ax3000s-ap-portal-shim">
(function(){
  if (window._ftcAx3000sApShimLoaded) return;
  window._ftcAx3000sApShimLoaded = true;
  window.ftcIsAx3000sAp = true;

  var simPrefix = '';
  try {
    var _p = (window.location && window.location.pathname) || '';
    var _m = _p.match(/^(.*?\\/sim_ax3000s_ap)(?:\\/|$)/);
    if (_m) simPrefix = _m[1];
  } catch (e) {}

  if (simPrefix && window.History && typeof window.History.pushState === 'function') {
    var _origPushState = window.History.pushState;
    window.History.pushState = function (data, title, url) {
      var nextUrl = url;
      if (typeof url === 'string' && url.charAt(0) === '/' && url.indexOf(simPrefix + '/') !== 0 && url !== simPrefix) {
        nextUrl = simPrefix + url;
      }
      return _origPushState.call(this, data, title, nextUrl);
    };
  }
  window._ftcAx3000sApPrefix = simPrefix || '/sim_ax3000s_ap';
  function isExtNav(u) {
    try {
      if (!u) return false;
      var s = String(u).trim();
      if (!s || s.charAt(0) === '#' || /^javascript:/i.test(s) || /^mailto:/i.test(s) || /^tel:/i.test(s) || /^data:/i.test(s) || /^blob:/i.test(s)) return false;
      return (new URL(s, window.location.href)).origin !== window.location.origin;
    } catch (_e) { return /^(?:https?:)?\\/\\//i.test(String(u || '')); }
  }
  document.addEventListener('click', function (ev) {
    try {
      var a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
      if (!a) return;
      var h = a.getAttribute('href');
      if (isExtNav(h)) {
        a.setAttribute('data-ftc-blocked-href', h);
        a.setAttribute('href', 'javascript:void(0)');
        a.removeAttribute('target');
        ev.preventDefault();
        ev.stopPropagation();
        if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
      }
    } catch (_e) {}
  }, true);
  if (typeof window.open === 'function' && !window._ftcAx3000sApOrigOpen) {
    window._ftcAx3000sApOrigOpen = window.open;
    window.open = function (u) {
      try { if (u && isExtNav(u)) return null; } catch (_eo) {}
      return window._ftcAx3000sApOrigOpen.apply(window, arguments);
    };
  }

  window.jumpTonew = function () {};
  var _origSetTimeout = window.setTimeout;
  window.setTimeout = function (fn, delay) {
    if (typeof fn === 'string' && fn.indexOf('jumpTonew') !== -1) {
      return 0;
    }
    return _origSetTimeout.apply(window, arguments);
  };

  var inPortal = false;
  try {
    inPortal = !!(window.parent && window.parent !== window);
  } catch (e) {}

  if (inPortal) {
    try {
      if (typeof window.panel_show === 'function') window.parent.panel_show = window.panel_show;
      if (typeof window.warninfo_show === 'function') window.parent.warninfo_show = window.warninfo_show;
      if (typeof window.loading_show === 'function') window.parent.loading_show = window.loading_show;
      if (typeof window.loading_show_data === 'function') window.parent.loading_show_data = window.loading_show_data;
      if (typeof window.daillog_show === 'function') window.parent.daillog_show = window.daillog_show;
    } catch (e) {}
  }

  document.addEventListener('input', function (ev) {
    if (ev && ev.target) ev.target._ftcUserModified = true;
  }, true);
  document.addEventListener('change', function (ev) {
    if (ev && ev.target && ev.isTrusted !== false) ev.target._ftcUserModified = true;
  }, true);

  function clearFtcClearedFlags() {
    if (!inPortal || document._ftcIsSaved) return;
    try {
      var nodes = document.querySelectorAll('input, select, textarea');
      for (var i = 0; i < nodes.length; i++) {
        var el = nodes[i];
        if (!el._ftcUserModified && el.dataset && el.dataset.ftcCleared) {
          delete el.dataset.ftcCleared;
        }
      }
    } catch (e) {}
  }

  function guessViewFromUbus(obj, meth) {
    try {
      var p = String((window.location && window.location.pathname) || '');
      if (p.indexOf('wancfg') !== -1) return 'wancfg';
      if (p.indexOf('wlanBasicSetting2g') !== -1) return 'wlanBasicSetting2g';
      if (p.indexOf('wlanBasicSetting5g') !== -1) return 'wlanBasicSetting5g';
      if (p.indexOf('wlanMapSettingAll') !== -1) return 'wlanMapSettingAll';
      if (p.indexOf('lancfgv4') !== -1) return 'lancfgv4';
      if (p.indexOf('portforward') !== -1) return 'portforward';
    } catch (e) {}
    if (obj === 'gwweb.wancfg') return 'wancfg';
    if (obj === 'rtweb.wifi') {
      if (meth === 'wlanBandSteeringSet' || meth === 'wlanBandSteeringGet') return 'wlanMapSettingAll';
      return 'wlanBasicSetting2g';
    }
    if (obj === 'rtweb.lancfg' || obj === 'rtweb.dhcpserver') return 'lancfgv4';
    if (obj === 'gwweb.virserver') return 'portforward';
    return 'devinfo';
  }

  function readDomVal(id) {
    var el = document.getElementById(id);
    return el && el.value !== undefined ? String(el.value) : '';
  }

  function buildSavePayloadData(viewName) {
    if (viewName === 'wlanBasicSetting2g') {
      return {
        ssid: readDomVal('Txt_SSID'),
        password: readDomVal('Pwd_WpaPsk'),
        bandwidth: readDomVal('Sel_BandWidth')
      };
    }
    if (viewName === 'lancfgv4') {
      var dhcpChecked = document.querySelector('input[name="dhcpSrvType"]:checked');
      return {
        ip: readDomVal('ethIpAddress'),
        mask: readDomVal('ethSubnetMask'),
        dhcpmode: dhcpChecked ? dhcpChecked.value : undefined,
        start: readDomVal('dhcpEthStart'),
        end: readDomVal('dhcpEthEnd'),
        lease: readDomVal('dhcpLeasedTime')
      };
    }
    return undefined;
  }

  function patchWlanMapSettingAll() {
    if (typeof window.BntClick_Apply === 'function' && window.BntClick_Apply._ftcWrapped) return;
    if (!document.getElementById('Chk_BandSteeringEnable_3') && typeof window.SetbandSteeringBSS !== 'function') return;

    window.ssid_set_suffix = function (str, band, operation) {
      if (!str || !String(str).trim() || String(str).trim() === '2.4G' || String(str).trim() === '5G') {
        return '';
      }
      var newStr = str;
      var suffix = band === '5G' ? ' 5G' : ' 2.4G';
      if (operation === 'Add') {
        if (!str.endsWith(suffix)) newStr = str + suffix;
      } else {
        if (str.endsWith(suffix)) newStr = str.slice(0, -suffix.length);
      }
      return newStr;
    };

    window.SetbandSteeringBSS = function (index, enable) {
      if (enable) {
        var enable_id_2G = 'Chk_SsidEnable_2G_' + (index + 1);
        var ssid_id_2G = 'Txt_SSID_2G_' + (index + 1);
        var auth_id_2G = 'Sel_AuthMode_2G_' + (index + 1);
        var password_id_2G = 'Pwd_WpaPsk_2G_' + (index + 1);
        var enable_id_5G = 'Chk_SsidEnable_5G_' + (index + 1);
        var ssid_id_5G = 'Txt_SSID_5G_' + (index + 1);
        var auth_id_5G = 'Sel_AuthMode_5G_' + (index + 1);
        var password_id_5G = 'Pwd_WpaPsk_5G_' + (index + 1);
        window.setChecked(enable_id_2G, true);
        if (index !== 2) {
          window.setChecked(enable_id_5G, true);
        }
        var newSsid = window.ssid_set_suffix(window.getValue(ssid_id_2G), '2.4G', 'Del');
        window.setValue(ssid_id_2G, newSsid);
        window.setValue(ssid_id_5G, newSsid);
        window.setValue(password_id_5G, window.getValue(password_id_2G));
        window.setValue(auth_id_5G, window.getValue(auth_id_2G));
        window.SelChange_Enable(index, '2.4G');
        if (index !== 2) {
          window.SelChange_Enable(index, '5G');
        }
      } else {
        var ssid_id_2G_off = 'Txt_SSID_2G_' + (index + 1);
        var ssid_id_5G_off = 'Txt_SSID_5G_' + (index + 1);
        var newSsid_2G = window.ssid_set_suffix(window.getValue(ssid_id_2G_off), '2.4G', 'Add');
        window.setValue(ssid_id_2G_off, newSsid_2G);
        var newSsid_5G = window.ssid_set_suffix(window.getValue(ssid_id_5G_off), '5G', 'Add');
        window.setValue(ssid_id_5G_off, newSsid_5G);
        if (index === 2) {
          window.setChecked('Chk_SsidEnable_5G_3', false);
          window.SelChange_Enable(index, '5G');
        }
      }
    };

    window.SelChange_Enable = function (index, band) {
      if (index === 2 && band === '2.4G') {
        var sVal = window.getValue('Txt_SSID_2G_3');
        if (!sVal || sVal === '2.4G' || sVal === ' 2.4G' || String(sVal).trim() === '2.4G') {
          window.setValue('Txt_SSID_2G_3', '');
        }
      }
      if (typeof window.reload_Enable === 'function') window.reload_Enable(index, band);
      if (typeof window.reload_authMode === 'function') window.reload_authMode(index, band);
    };

    window.show_wlan_guest_info_2G = function (index) {
      var enable_id = 'Chk_SsidEnable_2G_' + (index + 1);
      var ssid_id = 'Txt_SSID_2G_' + (index + 1);
      var auth_id = 'Sel_AuthMode_2G_' + (index + 1);
      var password_id = 'Pwd_WpaPsk_2G_' + (index + 1);
      if (window.wifi_guest_2G && window.wifi_guest_2G.ssidEnable[index] == '1') {
        window.setChecked(enable_id, true);
      } else {
        window.setChecked(enable_id, false);
      }
      var initSsid = (window.wifi_guest_2G && window.wifi_guest_2G.ssid[index]) || '';
      if (index === 2 && (initSsid === '2.4G' || initSsid === ' 2.4G' || String(initSsid).trim() === '2.4G')) {
        initSsid = '';
      }
      window.setValue(ssid_id, initSsid);
      if (window.wifi_guest_2G) {
        window.setValue(auth_id, window.wifi_guest_2G.securityMode[index]);
        window.setValue(password_id, window.wifi_guest_2G.password[index]);
      }
      if (window.mesh_enable == true && window.mesh_role == 2) {
        if (typeof window.display_each_ssid === 'function') window.display_each_ssid(0, index, '2.4G');
      } else if (typeof window.reload_Enable === 'function') {
        window.reload_Enable(index, '2.4G');
      }
    };

    window.show_wlan_guest_info_5G = function (index) {
      var enable_id = 'Chk_SsidEnable_5G_' + (index + 1);
      var ssid_id = 'Txt_SSID_5G_' + (index + 1);
      var auth_id = 'Sel_AuthMode_5G_' + (index + 1);
      var password_id = 'Pwd_WpaPsk_5G_' + (index + 1);
      if (index === 2) {
        window.setChecked(enable_id, false);
      } else if (window.wifi_guest_5G && window.wifi_guest_5G.ssidEnable[index] == '1') {
        window.setChecked(enable_id, true);
      } else {
        window.setChecked(enable_id, false);
      }
      if (window.wifi_guest_5G) {
        window.setValue(ssid_id, window.wifi_guest_5G.ssid[index]);
        window.setValue(auth_id, window.wifi_guest_5G.securityMode[index]);
        window.setValue(password_id, window.wifi_guest_5G.password[index]);
      }
      if (window.mesh_enable == true && window.mesh_role == 2) {
        if (typeof window.display_each_ssid === 'function') window.display_each_ssid(0, index, '5G');
      } else if (typeof window.reload_Enable === 'function') {
        window.reload_Enable(index, '5G');
      }
    };

    window.toggleCollapsible = function (header) {
      header.classList.toggle('active');
      var content = header.nextElementSibling;
      if (content.style.maxHeight) {
        content.style.maxHeight = null;
      } else {
        content.style.maxHeight = content.scrollHeight + 'px';
        var sVal = window.getValue('Txt_SSID_2G_3');
        if (!sVal || sVal === '2.4G' || sVal === ' 2.4G' || String(sVal).trim() === '2.4G') {
          window.setValue('Txt_SSID_2G_3', '');
        }
        window.setChecked('Chk_SsidEnable_5G_3', false);
        if (typeof window.reload_Enable === 'function') window.reload_Enable(2, '5G');
      }
    };

    var _iotApply = function (index) {
      var ssid_id_2G = 'Txt_SSID_2G_' + (index + 1);
      var password_id_2G = 'Pwd_WpaPsk_2G_' + (index + 1);
      var ssid_id_5G = 'Txt_SSID_5G_' + (index + 1);
      var password_id_5G = 'Pwd_WpaPsk_5G_' + (index + 1);
      var ssid_2G = window.getValue(ssid_id_2G);
      var password_2G = window.getValue(password_id_2G);
      var ssid_5G = window.getValue(ssid_id_5G);
      var password_5G = window.getValue(password_id_5G);
      var enable_id_2G = 'Chk_SsidEnable_2G_' + (index + 1);
      var enable_id_5G = 'Chk_SsidEnable_5G_' + (index + 1);
      var is2G = window.getChecked(enable_id_2G);
      var is5G = window.getChecked(enable_id_5G);
      var ret1 = true;
      var ret2 = true;
      if (is2G && typeof window.isValidSsid === 'function') {
        ret1 = window.isValidSsid(ssid_2G);
        if (ret1 == -1 || ret1 == -2 || ret1 == -3 || ret1 == -4) {
          if (ret1 == -1) window.parent.warninfo_show(window._('basicSetting2g_ssidempty'));
          else if (ret1 == -2) window.parent.warninfo_show(window._('basicSetting2g_ssidlengthlimit'));
          else if (ret1 == -3) window.parent.warninfo_show(window._('basicSetting2g_ssidspacelimit'));
          else if (ret1 == -4) window.parent.warninfo_show(window._('basicSetting2g_ssidcharlimit'));
          return;
        }
      }
      if (is5G && typeof window.isValidSsid === 'function') {
        ret2 = window.isValidSsid(ssid_5G);
        if (ret2 == -1 || ret2 == -2 || ret2 == -3 || ret2 == -4) {
          if (ret2 == -1) window.parent.warninfo_show(window._('basicSetting2g_ssidempty'));
          else if (ret2 == -2) window.parent.warninfo_show(window._('basicSetting2g_ssidlengthlimit'));
          else if (ret2 == -3) window.parent.warninfo_show(window._('basicSetting2g_ssidspacelimit'));
          else if (ret2 == -4) window.parent.warninfo_show(window._('basicSetting2g_ssidcharlimit'));
          return;
        }
      }
      if (is2G && typeof window.checkSSIDRepid === 'function' && !window.checkSSIDRepid(ssid_2G, '2.4G', index)) {
        window.parent.warninfo_show(window._('wlanMapSettingAll_ssidduplicated2G'));
        return;
      }
      if (is5G && typeof window.checkSSIDRepid === 'function' && !window.checkSSIDRepid(ssid_5G, '5G', index)) {
        window.parent.warninfo_show(window._('wlanMapSettingAll_ssidduplicated5G'));
        return;
      }
      if (is2G && typeof window.isValidPassword === 'function') {
        ret1 = window.isValidPassword(password_2G);
        if (ret1 == -1 || ret1 == -2 || ret1 == -3 || ret1 == -4) {
          if (ret1 == -1) window.parent.warninfo_show(window._('basicSetting2g_pwdempty'));
          else if (ret1 == -2) window.parent.warninfo_show(window._('basicSetting2g_pwdlengthlimit'));
          else if (ret1 == -3) window.parent.warninfo_show(window._('basicSetting2g_pwdcharlimit'));
          else if (ret1 == -4) window.parent.warninfo_show(window._('basicSetting2g_pwdspacelimit'));
          return;
        }
      }
      if (is5G && typeof window.isValidPassword === 'function') {
        ret2 = window.isValidPassword(password_5G);
        if (ret2 == -1 || ret2 == -2 || ret2 == -3 || ret2 == -4) {
          if (ret2 == -1) window.parent.warninfo_show(window._('basicSetting2g_pwdempty'));
          else if (ret2 == -2) window.parent.warninfo_show(window._('basicSetting2g_pwdlengthlimit'));
          else if (ret2 == -3) window.parent.warninfo_show(window._('basicSetting2g_pwdcharlimit'));
          else if (ret2 == -4) window.parent.warninfo_show(window._('basicSetting2g_pwdspacelimit'));
          return;
        }
      }
      if (typeof window.setBssInfo === 'function') window.setBssInfo(index);
    };
    _iotApply._ftcWrapped = true;
    window.BntClick_Apply = _iotApply;
  }

  if (typeof window.loadScript === 'function' && !window.loadScript._ftcWrapped) {
    var origLoadScript = window.loadScript;
    window.loadScript = function (url) {
      var p = origLoadScript.apply(this, arguments);
      if (typeof url === 'string' && url.indexOf('wlanMapSettingAll') !== -1 && p && typeof p.then === 'function') {
        return p.then(function (val) {
          patchWlanMapSettingAll();
          return val;
        });
      }
      return p;
    };
    window.loadScript._ftcWrapped = true;
  }

  var READ_METHODS = {
    'gwweb.wancfg.getWanCfg': true,
    'rtweb.wifi.wlanBasicGet': true,
    'rtweb.wifi.wlanBandSteeringGet': true
  };
  var SAVE_METHODS = {
    'gwweb.wancfg.setWanCfg_encrypt': true,
    'gwweb.wancfg.add_WanConnection_encrypt': true,
    'rtweb.wifi.wlanBasicSet': true,
    'rtweb.wifi.wlanBasicSet_encrypt': true,
    'rtweb.wifi.wlanBandSteeringSet': true,
    'rtweb.wifi.wlanRadioSet': true,
    'rtweb.wifi.wlanGlobalSet': true,
    'rtweb.lancfg.setLanCfg': true,
    'rtweb.dhcpserver.set': true,
    'gwweb.virserver.add': true,
    'gwweb.virserver.edit': true
  };

  function inspectUbusExchange(reqItems, respData) {
    var respList = Array.isArray(respData) ? respData : [respData];
    var savedViewName = null;
    var savedKey = null;
    for (var i = 0; i < reqItems.length; i++) {
      var item = reqItems[i];
      if (!item || !Array.isArray(item.params) || item.params.length < 3) continue;
      var obj = String(item.params[1] || '');
      var meth = String(item.params[2] || '');
      var key = obj + '.' + meth;
      var r = respList[i];
      if (r && r.error) continue;
      if (r && Array.isArray(r.result) && r.result.length > 0 && r.result[0] !== 0) continue;

      if (READ_METHODS[key]) {
        _origSetTimeout(clearFtcClearedFlags, 25);
        if (key === 'rtweb.wifi.wlanBandSteeringGet') {
          _origSetTimeout(patchWlanMapSettingAll, 25);
        }
      }
      if (key === 'rtweb.lancfg.setLanCfg' || key === 'rtweb.dhcpserver.set') {
        if (key === 'rtweb.lancfg.setLanCfg') {
          var newLanIp = readDomVal('ethIpAddress');
          if (newLanIp) window.oldlanip = newLanIp;
        }
        _origSetTimeout(function () {
          try { if (typeof window.hide_mode === 'function') window.hide_mode(); } catch (e) {}
        }, 300);
      }
      if (SAVE_METHODS[key] && !savedViewName) {
        savedViewName = guessViewFromUbus(obj, meth);
        savedKey = key;
      }
    }
    if (savedViewName) {
      document._ftcIsSaved = true;
      if (inPortal) {
        try {
          var msg = {
            type: 'FTC_SAVE_SUCCESS',
            source: 'ax3000s_ap_' + savedViewName,
            deviceId: 'ax3000s_ap',
            ubusMethod: savedKey
          };
          var payloadData = buildSavePayloadData(savedViewName);
          if (payloadData) msg.data = payloadData;
          window.parent.postMessage(msg, '*');
        } catch (e) {}
      }
    }
  }

  if (window.XMLHttpRequest) {
    var origOpen = XMLHttpRequest.prototype.open;
    var origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url) {
      this._ftcUrl = String(url || '');
      return origOpen.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function (body) {
      var self = this;
      if (self._ftcUrl && self._ftcUrl.indexOf('/ubus') !== -1 && typeof body === 'string') {
        try {
          var parsedReq = JSON.parse(body);
          var reqItems = Array.isArray(parsedReq) ? parsedReq : [parsedReq];
          self.addEventListener('load', function () {
            if (self.status >= 200 && self.status < 300) {
              try {
                inspectUbusExchange(reqItems, JSON.parse(self.responseText || '{}'));
              } catch (e) {}
            }
          });
        } catch (e) {}
      }
      return origSend.apply(this, arguments);
    };
  }
})();
</script>"""


class AX3000SHandler(BaseHTTPRequestHandler):
    server_version = "uhttpd"
    sys_version = ""

    def log_message(self, format: str, *args) -> None:
        pass

    def _strip_sim_prefix(self, path: str) -> tuple[str, str]:
        if path == "/sim_ax3000s_ap":
            return "/", "/sim_ax3000s_ap"
        if path.startswith("/sim_ax3000s_ap/"):
            return path[len("/sim_ax3000s_ap"):] or "/", "/sim_ax3000s_ap"
        return path, ""

    def _client_key(self) -> str:
        hdr = (self.headers.get("X-KTV-Session-ID") or "").strip()
        if hdr:
            return hdr
        parsed = urlparse(self.path)
        qs = parse_qs(parsed.query)
        ktv_q = (qs.get("_ktv") or [""])[0].strip()
        if ktv_q:
            return ktv_q
        cookie_hdr = self.headers.get("Cookie", "")
        if cookie_hdr:
            try:
                c = SimpleCookie()
                c.load(cookie_hdr)
                for cname in ("ktv_client_id", "ftc_session", "PHPSESSID"):
                    if cname in c and c[cname].value.strip():
                        return c[cname].value.strip()
            except Exception:
                pass
            for cname in ("ktv_client_id", "ftc_session", "PHPSESSID"):
                m = re.search(rf"(?:^|;\s*){cname}=([^;\s]+)", cookie_hdr)
                if m and m.group(1).strip():
                    return unquote(m.group(1).strip())
        referer = self.headers.get("Referer", "")
        if referer:
            rqs = parse_qs(urlparse(referer).query)
            rq = (rqs.get("_ktv") or [""])[0].strip()
            if rq:
                return rq
        return "default"

    def _get_sid_cookie(self) -> str | None:
        cookie_hdr = self.headers.get("Cookie", "")
        if not cookie_hdr:
            return None
        try:
            c = SimpleCookie()
            c.load(cookie_hdr)
            if "sysauth" in c:
                return c["sysauth"].value
        except Exception:
            pass
        m = re.search(r"sysauth=([a-fA-F0-9]+)", cookie_hdr)
        return m.group(1) if m else None

    def _get_or_create_session(self, client_key: str = "default") -> tuple[str, dict]:
        sid = self._get_sid_cookie()
        now = time.time()
        with SESSION_LOCK:
            if sid and sid in SESSIONS and SESSIONS[sid].get("client_key") == client_key:
                sess = SESSIONS[sid]
                if now - float(sess.get("last_seen", sess.get("created_at", now))) <= _SESSION_TTL_SECONDS:
                    sess["last_seen"] = now
                    return sid, sess
                SESSIONS.pop(sid, None)
            _prune_sessions_unlocked(now)
            new_sid = (
                sid
                if (sid and sid not in SESSIONS and re.fullmatch(r"[a-fA-F0-9]{32}", sid))
                else _new_hex_sid()
            )
            SESSIONS[new_sid] = {
                "logged_in": False,
                "ifkey": STORE.get_ifkey(),
                "client_key": client_key,
                "created_at": now,
                "last_seen": now,
            }
            return new_sid, SESSIONS[new_sid]

    def _maybe_autologin_session(
        self, sid: str, sess: dict, client_key: str, parsed
    ) -> tuple[str, dict, list[tuple[str, str]]]:
        """Auto-mint an isolated authenticated session only when ?autologin=1 is explicitly requested."""
        if sess.get("logged_in"):
            return sid, sess, []
        qs = parse_qs(parsed.query)
        if qs.get("autologin", [""])[0] != "1":
            return sid, sess, []
        new_sid = _new_hex_sid()
        now = time.time()
        with SESSION_LOCK:
            SESSIONS.pop(sid, None)
            _prune_sessions_unlocked(now)
            SESSIONS[new_sid] = {
                "logged_in": True,
                "ifkey": sess.get("ifkey") or STORE.get_ifkey(),
                "client_key": client_key,
                "created_at": now,
                "last_seen": now,
            }
            new_sess = dict(SESSIONS[new_sid])
        return new_sid, new_sess, [
            ("Set-Cookie", "sysauth=; path=/cgi-bin/luci/; Max-Age=0"),
            ("Set-Cookie", f"sysauth={new_sid}; Path=/; SameSite=Lax; HttpOnly"),
        ]

    def _send_bytes(
        self,
        data: bytes,
        ctype: str,
        status: int = HTTPStatus.OK,
        extra_headers: list[tuple[str, str]] | None = None,
    ) -> None:
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
        self.send_header("X-Frame-Options", "SAMEORIGIN")
        if extra_headers:
            for k, v in extra_headers:
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)

    def _send_json(self, obj: object, status: int = HTTPStatus.OK) -> None:
        payload = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self._send_bytes(payload, "application/json; charset=utf-8", status=status)

    def _render_login_html(self, sess: dict, error_msg: str = "") -> bytes:
        html = (HTML_DIR / "login.html").read_text(encoding="utf-8")
        html = re.sub(
            r'var\s+ifkey\s*=\s*"[^"]*"',
            f'var ifkey = "{sess["ifkey"]}"',
            html,
            count=1,
        )
        if error_msg:
            html = html.replace(
                '<p id="time" style="color:red;height:20px;display:none;"></p>',
                f'<p id="time" style="color:red;height:20px;display:block;">{error_msg}</p>',
            )
        if "</body>" in html:
            html = html.replace("</body>", _LOGIN_PREFIX_JS + "\n</body>", 1)
        else:
            html = html + _LOGIN_PREFIX_JS
        return html.encode("utf-8")

    def _render_main_or_wizard(self, template_name: str, sid: str, sess: dict, view_name: str | None = None) -> bytes:
        html = (HTML_DIR / template_name).read_text(encoding="utf-8")
        html = re.sub(
            r'var\s+ifkey\s*=\s*"[^"]*"',
            f'var ifkey = "{sess["ifkey"]}"',
            html,
            count=1,
        )
        html = re.sub(
            r'"sessionid"\s*:\s*"[^"]*"',
            f'"sessionid":"{sid}"',
            html,
            count=1,
        )
        if view_name:
            html = html.replace('loadView("devinfo");', f'loadView("{view_name}");')
        if template_name in ("main.html", "wizard.html"):
            if template_name == "main.html":
                html = html.replace("sk_gateway.js?v=ncgnJcv1lU", "sk_gateway.js?v=14f1f06bbebae7ca")
            if "</body>" in html:
                html = html.replace("</body>", _PORTAL_SHIM_HTML + "\n</body>", 1)
            else:
                html = html + _PORTAL_SHIM_HTML
        return html.encode("utf-8")

    def _serve_static(self, rel_path: str) -> None:
        clean = rel_path.lstrip("/").replace("/", os.sep)
        full = (WWW_DIR / clean).resolve()
        try:
            full.relative_to(WWW_DIR.resolve())
        except ValueError:
            self.send_error(HTTPStatus.FORBIDDEN)
            return
        if not full.exists() or not full.is_file():
            self.send_error(HTTPStatus.NOT_FOUND, f"Not found: {rel_path}")
            return
        ctype, _ = mimetypes.guess_type(str(full))
        if not ctype:
            ctype = "application/octet-stream"
        data = full.read_bytes()
        if "javascript" in ctype or "text/html" in ctype:
            data = data.replace(
                b'top.location.href="http://"+host+"/cgi-bin/luci/admin/logout"',
                b'window.location.href=(window._ftcAx3000sApPrefix||"/sim_ax3000s_ap")+"/cgi-bin/luci/admin/logout"',
            )
            data = data.replace(
                b'top.location.href="http://"+br0IPaddr+"/cgi-bin/luci/admin/logout"',
                b'window.location.href=(window._ftcAx3000sApPrefix||"/sim_ax3000s_ap")+"/cgi-bin/luci/admin/logout"',
            )
            data = data.replace(
                b'top.location.href="http://"+br0IPaddr',
                b'window.location.href=(window._ftcAx3000sApPrefix||"/sim_ax3000s_ap")+"/cgi-bin/luci/"',
            )
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _read_body(self) -> bytes:
        length = int(self.headers.get("Content-Length") or "0")
        return self.rfile.read(length) if length > 0 else b""

    def _parse_form_or_json(self, raw: bytes) -> dict:
        text = raw.decode("utf-8", errors="replace").strip()
        if not text:
            return {}
        if text.startswith("{"):
            try:
                return json.loads(text)
            except Exception:
                pass
        parsed = parse_qs(text, keep_blank_values=True)
        return {k: v[0] if len(v) == 1 else v for k, v in parsed.items()}

    # ------------------------------------------------------------------
    # HTTP GET
    # ------------------------------------------------------------------
    def _send_reset_response(self) -> None:
        payload = json.dumps({"ok": True, "message": "Session and ConfigStore reset"}).encode("utf-8")
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
        self.send_header("Set-Cookie", "sysauth=; Path=/; Max-Age=0; SameSite=Lax; HttpOnly")
        self.send_header("Set-Cookie", "sysauth=; path=/cgi-bin/luci/; Max-Age=0")
        self.end_headers()
        self.wfile.write(payload)

    def _reset_client_session(self, client_key: str) -> None:
        _cs.reset_user_store(client_key)
        with SESSION_LOCK:
            to_del = [k for k, v in SESSIONS.items() if v.get("client_key") == client_key]
            for k in to_del:
                SESSIONS.pop(k, None)

    def do_GET(self) -> None:
        client_key = self._client_key()
        _cs.bind_user(client_key)
        parsed = urlparse(self.path)
        path, sim_prefix = self._strip_sim_prefix(parsed.path)

        if path == "/":
            data = (HTML_DIR / "root_index.html").read_bytes()
            self._send_bytes(data, "text/html; charset=utf-8")
            return

        if path == "/login.html":
            self.send_response(HTTPStatus.FOUND)
            self.send_header("Location", f"{sim_prefix}/cgi-bin/luci/")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return

        if path == "/__sim/reset":
            _cs.reset_user_store(client_key)
            self._send_json({"ok": True, "message": "ConfigStore reset to factory reference"})
            return

        if path in ("/api/reset", "/resetsession"):
            self._reset_client_session(client_key)
            self._send_reset_response()
            return

        if path.endswith("/img/login_icon.png"):
            self._serve_static("/luci-static/resources/cbi/login_icon.png")
            return

        if path.startswith("/luci-static/"):
            self._serve_static(path)
            return

        sid, sess = self._get_or_create_session(client_key)

        if path == "/cgi-bin/luci/admin/logout":
            with SESSION_LOCK:
                sess["logged_in"] = False
                SESSIONS.pop(sid, None)
            self.send_response(HTTPStatus.FOUND)
            self.send_header("Location", f"{sim_prefix}/cgi-bin/luci/")
            self.send_header("Set-Cookie", "sysauth=; Path=/; Max-Age=0; SameSite=Lax; HttpOnly")
            self.send_header("Set-Cookie", "sysauth=; path=/cgi-bin/luci/; Max-Age=0")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return

        if path == "/cgi-bin/luci/admin/renew":
            if not sess.get("logged_in"):
                self._send_json({"status": 0}, status=HTTPStatus.FORBIDDEN)
                return
            self._send_json({"status": 1})
            return

        if path.startswith("/cgi-bin/luci/admin/translationssk/"):
            lang = path.rstrip("/").split("/")[-1]
            fname = f"translations_{lang}.json"
            f = CGI_DIR / fname
            if not f.exists():
                f = CGI_DIR / "translations_en.json"
            self._send_bytes(f.read_bytes(), "application/json; charset=utf-8")
            return

        if path in ("/cgi-bin/luci", "/cgi-bin/luci/"):
            sid, sess, auto_headers = self._maybe_autologin_session(sid, sess, client_key, parsed)
            if not sess.get("logged_in"):
                body = self._render_login_html(sess)
                self._send_bytes(
                    body,
                    "text/html; charset=utf-8",
                    extra_headers=[("X-LuCI-Login-Required", "yes")],
                )
                return
            body = self._render_main_or_wizard("main.html", sid, sess)
            self._send_bytes(body, "text/html; charset=utf-8", extra_headers=auto_headers or None)
            return

        if path == "/cgi-bin/luci/admin/wizard":
            if not sess.get("logged_in"):
                self.send_response(HTTPStatus.FOUND)
                self.send_header("Location", f"{sim_prefix}/cgi-bin/luci/")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            body = self._render_main_or_wizard("wizard.html", sid, sess)
            self._send_bytes(body, "text/html; charset=utf-8")
            return

        if path.startswith("/cgi-bin/luci/admin/"):
            sid, sess, auto_headers = self._maybe_autologin_session(sid, sess, client_key, parsed)
            if not sess.get("logged_in"):
                body = self._render_login_html(sess)
                self._send_bytes(
                    body,
                    "text/html; charset=utf-8",
                    extra_headers=[("X-LuCI-Login-Required", "yes")],
                )
                return
            view = ROUTE_VIEW_MAP.get(path.rstrip("/"))
            if view is None:
                # Dự phòng cho các prefix như /cgi-bin/luci/admin/status -> devinfo
                prefix = path.rstrip("/") + "/"
                for rpath, rview in ROUTE_VIEW_MAP.items():
                    if rpath.startswith(prefix):
                        view = rview
                        break
            body = self._render_main_or_wizard("main.html", sid, sess, view_name=view or "devinfo")
            self._send_bytes(body, "text/html; charset=utf-8", extra_headers=auto_headers or None)
            return

        self._serve_static(path)

    # ------------------------------------------------------------------
    # HTTP POST
    # ------------------------------------------------------------------
    def do_POST(self) -> None:
        client_key = self._client_key()
        _cs.bind_user(client_key)
        parsed = urlparse(self.path)
        path, sim_prefix = self._strip_sim_prefix(parsed.path)
        raw_body = self._read_body()

        if path == "/__sim/reset":
            _cs.reset_user_store(client_key)
            self._send_json({"ok": True})
            return

        if path in ("/api/reset", "/resetsession"):
            self._reset_client_session(client_key)
            self._send_reset_response()
            return

        if path in ("/cgi-bin/luci", "/cgi-bin/luci/"):
            sid, sess = self._get_or_create_session(client_key)
            form = self._parse_form_or_json(raw_body)
            user = str(form.get("luci_username", ""))
            pwd = str(form.get("luci_password", ""))
            if STORE.check_password(user, pwd, sess.get("ifkey")):
                new_sid = _new_hex_sid()
                now = time.time()
                with SESSION_LOCK:
                    SESSIONS.pop(sid, None)
                    _prune_sessions_unlocked(now)
                    SESSIONS[new_sid] = {
                        "logged_in": True,
                        "ifkey": sess.get("ifkey") or STORE.get_ifkey(),
                        "client_key": client_key,
                        "created_at": now,
                        "last_seen": now,
                    }
                self.send_response(HTTPStatus.FOUND)
                self.send_header("Location", f"{sim_prefix}/cgi-bin/luci/")
                self.send_header(
                    "Set-Cookie",
                    f"sysauth={new_sid}; Path=/; SameSite=Lax; HttpOnly",
                )
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            body = self._render_login_html(
                sess, error_msg="Invalid username and/or password! Please try again."
            )
            self._send_bytes(
                body,
                "text/html; charset=utf-8",
                extra_headers=[("X-LuCI-Login-Required", "yes")],
            )
            return

        if path == "/ubus":
            try:
                req = json.loads(raw_body.decode("utf-8"))
            except Exception:
                self._send_json(
                    {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}},
                    status=HTTPStatus.OK,
                )
                return

            def process_one(item: dict) -> dict:
                req_id = item.get("id")
                params = item.get("params") or []
                if len(params) < 3:
                    return {
                        "jsonrpc": "2.0",
                        "id": req_id,
                        "error": {"code": -32602, "message": "Invalid params"},
                    }
                rpc_sid = str(params[0])
                obj = str(params[1])
                meth = str(params[2])
                args = params[3] if len(params) > 3 and isinstance(params[3], dict) else {}
                now = time.time()
                with SESSION_LOCK:
                    sess = SESSIONS.get(rpc_sid)
                    if sess and now - float(sess.get("last_seen", sess.get("created_at", now))) > _SESSION_TTL_SECONDS:
                        SESSIONS.pop(rpc_sid, None)
                        sess = None
                    elif sess:
                        sess["last_seen"] = now
                    s_ifkey = sess.get("ifkey") if sess else None
                    sess_client = sess.get("client_key") if sess else None
                if sess_client:
                    _cs.bind_user(sess_client)
                else:
                    _cs.bind_user(client_key)
                res_obj = STORE.handle_ubus(obj, meth, args, session_ifkey=s_ifkey)
                out = {"jsonrpc": "2.0", "id": req_id}
                out.update(res_obj)
                return out

            if isinstance(req, list):
                self._send_json([process_one(x) for x in req])
            elif isinstance(req, dict):
                self._send_json(process_one(req))
            else:
                self._send_json(
                    {"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": "Invalid Request"}}
                )
            return

        if path == "/cgi-bin/cgi-exec":
            form = self._parse_form_or_json(raw_body)
            cmd = str(form.get("command", ""))
            if "usage.log" in cmd:
                data = _build_usage_log()
            elif "conntrack" in cmd:
                data = _read_cgi_text("conntrack_ipv4.txt", "").encode("utf-8")
            elif "getsyslog" in cmd:
                data = _read_cgi_text("syslog_sample.txt", "").encode("utf-8")
            else:
                data = b""
            self._send_bytes(data, "text/plain; charset=utf-8")
            return

        if path == "/cgi-bin/cgi-download":
            form = self._parse_form_or_json(raw_body)
            dl_path = str(form.get("path", ""))
            if "guide_book.pdf" in dl_path:
                pdf_file = WWW_DIR / "luci-static" / "resources" / "cbi" / "guide_book.pdf"
                payload = pdf_file.read_bytes() if pdf_file.exists() else b"%PDF-1.4\n"
                self._send_bytes(payload, "application/pdf")
                return
            if "syslog" in dl_path:
                payload = _read_cgi_text("syslog_sample.txt", "").encode("utf-8")
                self._send_bytes(payload, "text/plain; charset=utf-8")
                return
            if "wlan_sta_history" in dl_path:
                payload = b"MAC,IP,Hostname,RSSI\n08:8F:C3:63:06:1C,192.168.1.10,anonymous,-\n"
                self._send_bytes(payload, "text/plain; charset=utf-8")
                return
            if "skdiag.tar.gz" in dl_path or "backup" in dl_path:
                payload = _make_dummy_targz()
                self._send_bytes(payload, "application/gzip")
                return
            if "tmp_packets" in dl_path:
                # Header tối thiểu file .pcap (24 byte)
                payload = b"\xd4\xc3\xb2\xa1\x02\x00\x04\x00\x00\x00\x00\x00\x00\x00\x00\x00\xff\xff\x00\x00\x01\x00\x00\x00"
                self._send_bytes(payload, "application/vnd.tcpdump.pcap")
                return
            self._send_bytes(b"", "application/octet-stream")
            return

        if path == "/cgi-bin/cgi-upload":
            size = len(raw_body)
            md5_hex = hashlib.md5(raw_body).hexdigest()
            sha256_hex = hashlib.sha256(raw_body).hexdigest()
            m_fn = re.search(rb'name="filename"\r\n\r\n([^\r\n]+)', raw_body)
            fname = m_fn.group(1).decode("utf-8", errors="replace") if m_fn else "/tmp/upload.bin"
            STORE.register_upload(fname, size)
            self._send_json({"size": size, "checksum": md5_hex, "sha256sum": sha256_hex})
            return

        self.send_error(HTTPStatus.NOT_FOUND)


H = AX3000SHandler


def main() -> None:
    httpd = ThreadingHTTPServer(("127.0.0.1", PORT), AX3000SHandler)
    print(f"AX3000S simulator running on http://127.0.0.1:{PORT}/")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
