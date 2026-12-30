#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Gia lap AX3000Hv2 (FPT Internet Hub) - dung TRANG THAT crawl tu thiet bi.
Kien truc frameset ASP: index.asp gom header/nav/main frame, moi trang la URL
/cgi-bin/*.asp that. Server nay phuc vu dung cac URL do, tra .asp/.cgi ve dang
text/html de trinh duyet render (khong tai xuong).

Chay: python server2.py [port]   (mac dinh 8092)
"""
import os, sys, socket, re, hmac, json, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, unquote, parse_qs

PORT = int(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1].isdigit() else 8092
BASE = os.path.dirname(os.path.abspath(__file__))
WWW = os.path.join(BASE, "www2")

CT = {
    ".asp": "text/html; charset=utf-8", ".cgi": "text/html; charset=utf-8",
    ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8",
    ".css": "text/css", ".js": "application/javascript",
    ".png": "image/png", ".gif": "image/gif", ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg", ".ico": "image/x-icon", ".svg": "image/svg+xml",
    ".ttf": "font/ttf", ".woff": "font/woff", ".woff2": "font/woff2",
    ".otf": "font/otf", ".eot": "application/vnd.ms-fontobject",
}

_RE_CGIBIN_CACHE = {}
_RE_ASSETS_CACHE = {}


def get_nav_and_tab_for_page(page_name):
    page_lower = page_name.lower()
    if any(k in page_lower for k in ["home_wan", "home_wireless", "home_lan", "adv_nat", "adv_qos", "home_wizard", "wifi_basic", "wifi_guest", "wifi5", "mesh_"]):
        return "/cgi-bin/navigation-basic.asp", "Network"
    if any(k in page_lower for k in ["access_", "urlfilter", "ipfilter", "ddns", "cwmp", "snmp", "upnp", "samba"]):
        return "/cgi-bin/navigation-access.asp", "Access"
    if any(k in page_lower for k in ["tools_", "system", "admin", "reboottimer", "wifitimer", "update", "time"]):
        return "/cgi-bin/navigation-maintenance.asp", "Maintenance"
    if any(k in page_lower for k in ["adv_portbinding", "adv_routing", "adv_static", "adv_firewall"]):
        return "/cgi-bin/navigation-advanced.asp", "Advanced"
    if any(k in page_lower for k in ["status_"]):
        return "/cgi-bin/navigation-status.asp", "Status"
    return "/cgi-bin/navigation-basic.asp", "Network"


_HV2_TOP_TOKEN_RE = re.compile(
    r'\b(?:window\.)?top\.(Content_[A-Za-z0-9_]+|g_url|json_string|gateWayName|ModelName)\b'
)
_HV2_TOP_LOC_RE = re.compile(r'\b(?:window\.)?top\.(?:window\.)?location\b')
_HV2_PARENT_LOC_RE = re.compile(r'\b(?:window\.)?parent\.(?:window\.)?location\b')
_HV2_TOP_TEST_NAV_RE = re.compile(r'\b(?:window\.)?top\.test\.nav\.location\b')
_HV2_TARGET_TOP_RE = re.compile(r'(\btarget\s*=\s*)(["\']?)_top\2', re.IGNORECASE)

_HV2_IFRAME_STYLE = (
    '<style data-hv2-responsive="1">'
    '@media(max-width:960px){html,body{max-width:100%;overflow-x:auto!important}'
    'table[width]{max-width:100%!important}}'
    '@media(pointer:coarse){input,select,textarea{font-size:16px!important}}'
    'html.ftc-mesh-mobile-doc input,html.ftc-mesh-mobile-doc select,html.ftc-mesh-mobile-doc textarea{font-size:16px!important}'
    '</style>'
)

_HV2_FRAMESET_SCRIPT = (
    '<script data-hv2-fs="1">'
    'window.__hv2IsIndex=true;'
    '(function(){function fitFs(){try{'
    'var w=window.innerWidth||(document.documentElement&&document.documentElement.clientWidth)||0;'
    'if(!w)return;'
    'var isMobileParam=/(?:\\?|&)mobile=1(?:&|$)/.test(window.location.search||"");'
    'var parentW=0;try{if(window.parent&&window.parent!==window)parentW=window.parent.innerWidth||0;}catch(_e){}'
    'var isCompact=(w<960)||isMobileParam||(parentW>0&&parentW<960);'
    'var fs=document.getElementsByTagName("frameset");'
    'if(isCompact){'
    'if(fs.length>1)fs[1].cols="0,*,0,0";'
    'if(fs.length>2)fs[2].cols=(isMobileParam||(parentW>0&&parentW<640))?"168,*":"215,*";'
    '}else{'
    'if(fs.length>1)fs[1].cols="*,956,*,0";'
    'if(fs.length>2)fs[2].cols="266.5,*";'
    '}}catch(e){}}'
    'if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",fitFs);else fitFs();'
    'window.addEventListener("load",fitFs);'
    'window.addEventListener("resize",fitFs);'
    'setTimeout(fitFs,150);setTimeout(fitFs,500);})();'
    '</script>'
)


def _hv2_shim_script(sim_id: str) -> str:
    return (
        '<script data-hv2-shim="1">'
        '(function(){if(window.__hv2Root)return;'
        'window.__hv2Root=function(){try{var c=window;for(var i=0;i<6;i++){'
        'if(c.__hv2IsIndex)return c;'
        'if(!c.parent||c.parent===c)break;'
        'var pp="";try{pp=c.parent.location&&c.parent.location.pathname||"";}catch(e){}'
        f'if(pp.indexOf("/{sim_id}/")===-1&&!c.parent.ary_strings)break;'
        'c=c.parent;}return c;}catch(e){return window;}};'
        'var r=window.__hv2Root();'
        'if(r&&!r.gateWayName)r.gateWayName="FPT Internet Hub";'
        'if(r&&!r.ModelName)r.ModelName="AX3000HV2";'
        '})();</script>'
    )


def _rewrite_hv2_js(js: str) -> str:
    root_expr = '(window.__hv2Root?window.__hv2Root():window)'
    js = _HV2_TOP_TEST_NAV_RE.sub(f'(({root_expr}.nav||{root_expr}).location)', js)
    js = _HV2_TOP_LOC_RE.sub(f'{root_expr}.location', js)
    js = _HV2_PARENT_LOC_RE.sub(f'{root_expr}.location', js)
    js = _HV2_TOP_TOKEN_RE.sub(rf'{root_expr}.\1', js)
    return js


def rewrite_sim_urls(content: str, sim_id: str = "sim_ax3000hv2") -> str:
    if not content:
        return content
    re_cgibin = _RE_CGIBIN_CACHE.get(sim_id)
    if re_cgibin is None:
        re_cgibin = re.compile(rf'(?<!/{sim_id})(?<!{sim_id})/cgi-bin/')
        _RE_CGIBIN_CACHE[sim_id] = re_cgibin
    re_assets = _RE_ASSETS_CACHE.get(sim_id)
    if re_assets is None:
        re_assets = re.compile(
            rf'(?<!/{sim_id})(?<!{sim_id})/(val\.js|style\.css|general\.js|ip\.js|ip_new\.js|jsl\.js|chksel\.js|spin\.js|pvc\.js|mac\.js|wanfunc\.js|mesh\.js|mesh_basic_setting\.js|mesh_topo\.js|d3\.v5\.min\.js|jquery_e8c\.js|menu_e8c\.js|util_e8c\.js|sha256\.js|stylemain_e8c\.css|mesh\.css|BeVietnam-[a-zA-Z]+\.ttf|PIE\.htc|[a-zA-Z0-9_-]+\.(?:png|gif|jpg|jpeg|ico|svg))',
            flags=re.IGNORECASE,
        )
        _RE_ASSETS_CACHE[sim_id] = re_assets
    content = re_cgibin.sub(f'/{sim_id}/cgi-bin/', content)
    content = re_assets.sub(rf'/{sim_id}/\1', content)
    content = _rewrite_hv2_js(content)
    content = _HV2_TARGET_TOP_RE.sub(r'\1\2_self\2', content)
    if 'data-hv2-shim="1"' not in content and ("<head" in content.lower() or "<frameset" in content.lower() or "<html" in content.lower()):
        is_fs = "<frameset" in content.lower()
        shim = (_HV2_FRAMESET_SCRIPT if is_fs else _HV2_IFRAME_STYLE) + _hv2_shim_script(sim_id)
        m_head = re.search(r'</head>', content, re.IGNORECASE)
        if m_head:
            content = content[:m_head.start()] + shim + content[m_head.start():]
        else:
            content = shim + content
    return content


import threading

_STATE_LOCK = threading.Lock()
SIM_STATE = {}
USER_STATES = {}

# ---- B3: tai lap hang loat cho load test + thu hoi phien het han ----------
# Chi co the kich hoat khi dat bien moi truong FTC_SIM_ADMIN_TOKEN; khong dat
# thi /internal/reset luon tra 403 (mac dinh an toan).
_ADMIN_TOKEN = os.environ.get("FTC_SIM_ADMIN_TOKEN", "")
_SESSION_TTL = float(os.environ.get("FTC_SIM_SESSION_TTL", "1800") or 1800)
_MAX_SESSIONS = max(10, int(os.environ.get("FTC_SIM_LIGHT_MAX_SESSIONS", "10000") or 10000))
_LAST_SEEN = {}
_HV2_STATIC_CACHE = {}
_HV2_TEXT_CACHE = {}


def _doc_text_rewritten(f, sim_id="sim_ax3000hv2"):
    """Doc va cache ban HTML da rewrite URL trong RAM de 5.000 KTV khong chay lai Regex."""
    cache_key = (f, sim_id)
    cached = _HV2_TEXT_CACHE.get(cache_key)
    if cached is not None:
        return cached
    raw = _HV2_TEXT_CACHE.get(f)
    if raw is None:
        with open(f, "r", encoding="utf-8", errors="replace") as fh:
            raw = fh.read()
        _HV2_TEXT_CACHE[f] = raw
    rewritten = rewrite_sim_urls(raw, sim_id)
    _HV2_TEXT_CACHE[cache_key] = rewritten
    return rewritten


def _gc_sessions_unlocked(now):
    het_han = [k for k, t in list(_LAST_SEEN.items()) if now - t > _SESSION_TTL]
    for k in het_han:
        USER_STATES.pop(k, None)
        _LAST_SEEN.pop(k, None)
    if len(USER_STATES) > _MAX_SESSIONS:
        sap_xep = sorted(_LAST_SEEN.items(), key=lambda x: x[1])
        so_can_xoa = len(USER_STATES) - _MAX_SESSIONS
        for k, _ in sap_xep[:so_can_xoa]:
            USER_STATES.pop(k, None)
            _LAST_SEEN.pop(k, None)
    return len(het_han)


def _gc_loop():
    while True:
        time.sleep(max(30.0, _SESSION_TTL / 2.0))
        with _STATE_LOCK:
            _gc_sessions_unlocked(time.time())


_GC_STARTED = False

def _khoi_dong_gc():
    global _GC_STARTED
    with _STATE_LOCK:
        if _GC_STARTED:
            return
        _GC_STARTED = True
        threading.Thread(target=_gc_loop, daemon=True, name="ax3000hv2_gc").start()

# Khoi dong GC tu dong khi nap qua run_all.py hoac chay truc tiep
_khoi_dong_gc()

def get_client_state(key):
    if not key:
        return SIM_STATE
    with _STATE_LOCK:
        _LAST_SEEN[key] = time.time()
        if key not in USER_STATES:
            if len(USER_STATES) >= _MAX_SESSIONS:
                _gc_sessions_unlocked(_LAST_SEEN[key])
            USER_STATES[key] = {}
        return USER_STATES[key]

def apply_sim_state_to_html(html_str, show_success=False, page_path="", state=None):
    if state is None:
        state = SIM_STATE
    # Kiểm tra xem trang có dữ liệu trong state hay không
    has_saved_data = False
    if state:
        p_lower = (page_path or "").lower()
        if "wan" in p_lower and any(k in state for k in ["pppUserName", "pppPassword", "Username", "Password"]):
            has_saved_data = True
        elif ("lan" in p_lower or "dhcp" in p_lower) and any(k in state for k in ["uiViewIPAddr", "StartIp", "PoolSize", "PrimaryDns", "dnsTypeRadio"]):
            has_saved_data = True
        elif ("wireless" in p_lower or "wifi" in p_lower) and any(k in state for k in ["ESSID", "PreSharedKey", "wifi5SSid_2G"]):
            has_saved_data = True

    if show_success or has_saved_data:
        # Inject: danh dau _ftcIsSaved + goi onSimulatorSave len Portal (khong alert native popup)
        st_safe_msg = state or {}
        save_payload = {
            "meshEnabled": str(st_safe_msg.get("mesh_active", "1")) != "0",
        }
        p_path_lower = (page_path or "").lower()
        if "mesh_basic_setting" in p_path_lower and show_success:
            save_payload["meshSaved"] = True
            save_payload["meshRole"] = "controller" if str(st_safe_msg.get("mesh_Role", "1")) == "1" else "agent"
        if st_safe_msg.get("pppUserName") or st_safe_msg.get("Username"):
            save_payload["pppoeUser"] = str(st_safe_msg.get("pppUserName") or st_safe_msg.get("Username"))
        if st_safe_msg.get("pppPassword") or st_safe_msg.get("Password"):
            save_payload["pppoePass"] = str(st_safe_msg.get("pppPassword") or st_safe_msg.get("Password"))
        save_payload["savedPage"] = p_path_lower
        if st_safe_msg.get("ESSID"):
            save_payload["ssid"] = str(st_safe_msg["ESSID"])
        if st_safe_msg.get("ESSID_5g"):
            save_payload["ssid5g"] = str(st_safe_msg["ESSID_5g"])
        if st_safe_msg.get("PreSharedKey"):
            save_payload["password"] = str(st_safe_msg["PreSharedKey"])
        if st_safe_msg.get("PreSharedKey_5g"):
            save_payload["password5g"] = str(st_safe_msg["PreSharedKey_5g"])
        if st_safe_msg.get("WEP_Selection"):
            save_payload["authMode2g"] = str(st_safe_msg["WEP_Selection"])
        if st_safe_msg.get("WEP_Selection_5g"):
            save_payload["authMode5g"] = str(st_safe_msg["WEP_Selection_5g"])
        if "ESSID_HIDE_Selection" in st_safe_msg:
            save_payload["hideSsid2g"] = str(st_safe_msg["ESSID_HIDE_Selection"]) == "1"
        if "ESSID_HIDE_Selection_5g" in st_safe_msg:
            save_payload["hideSsid5g"] = str(st_safe_msg["ESSID_HIDE_Selection_5g"]) == "1"
        if "bandsteering_enable" in st_safe_msg:
            save_payload["bandSteering"] = str(st_safe_msg["bandsteering_enable"]) != "0"
        save_payload_js = json.dumps(save_payload, ensure_ascii=False)
        is_fresh_js = "true" if show_success else "false"
        save_js = f"""<script type="text/javascript">
document._ftcIsSaved = true;
window.addEventListener("DOMContentLoaded", function() {{
    document._ftcIsSaved = true;
    // Lang nghe thay doi input -> reset co neu nguoi dung sua lai
    document.addEventListener('input', function() {{ document._ftcIsSaved = false; }});
    document.addEventListener('change', function() {{ document._ftcIsSaved = false; }});
    // Thong bao len Portal (app.js) / Mesh Lab qua postMessage
    var msgPayload = {{ type: 'FTC_SAVE_SUCCESS', source: 'ax3000hv2', isFreshSave: {is_fresh_js}, nodeId: window.__FPT_MESH_NODE_ID || '', simId: 'sim_ax3000hv2', data: {save_payload_js} }};
    try {{ window.top.postMessage(msgPayload, '*'); }} catch(e) {{}}
    try {{ if (window.parent && window.parent.parent && window.parent.parent !== window.top) window.parent.parent.postMessage(msgPayload, '*'); }} catch(e) {{}}
}});
try {{
    var msgPayloadInit = {{ type: 'FTC_SAVE_SUCCESS', source: 'ax3000hv2', isFreshSave: {is_fresh_js}, nodeId: window.__FPT_MESH_NODE_ID || '', simId: 'sim_ax3000hv2', data: {save_payload_js} }};
    window.top.postMessage(msgPayloadInit, '*');
    if (window.parent && window.parent.parent && window.parent.parent !== window.top) window.parent.parent.postMessage(msgPayloadInit, '*');
}} catch(e) {{}}
</script>"""
        if re.search(r'</head>', html_str, re.IGNORECASE):
            html_str = re.sub(r'</head>', save_js + "</head>", html_str, count=1, flags=re.IGNORECASE)
        else:
            html_str = save_js + html_str

    p_lower = (page_path or "").lower()
    if "mesh_basic_setting" in p_lower or "mesh_topo" in p_lower:
        st_safe = state or {}
        mesh_active = "0" if str(st_safe.get("mesh_active", "1")) == "0" else "1"
        mesh_role = str(st_safe.get("mesh_Role", "1") or "1")
        mesh_state_str = "Controller" if (mesh_active == "1" and mesh_role == "1") else ("Agent" if (mesh_active == "1" and mesh_role == "2") else "Disabled")
        html_str = re.sub(r'("mapEnable"\s*:\s*")[^"]*(")', rf'\g<1>{mesh_active}\2', html_str, count=1)
        html_str = re.sub(r'("deviceRole"\s*:\s*")[^"]*(")', rf'\g<1>{mesh_role}\2', html_str, count=1)
        html_str = re.sub(r'("state"\s*:\s*")[^"]*(")', rf'\g<1>{mesh_state_str}\2', html_str, count=1)

        if "mesh_topo" in p_lower:
            root_mac = str(st_safe.get("_mesh_root_mac") or "20:be:b4:0b:16:91").lower()
            root_ip = str(st_safe.get("uiViewIPAddr") or "192.168.1.1")
            root_host = str(st_safe.get("_mesh_root_hostname") or "AX3000HV2-1691")
            root_clients = st_safe.get("_mesh_root_clients")
            if not isinstance(root_clients, list):
                root_clients = []
            topo_list = [{
                "Role": "01",
                "Distance": "0",
                "Mac": root_mac,
                "IP": root_ip,
                "HostName": root_host,
                "UplinkMac": "",
                "BhType": "",
                "RSSI": "",
                "BhPhyRate": "",
                "assocTime": "",
                "StaInfo": root_clients,
            }]
            if mesh_active == "1":
                agents = st_safe.get("_mesh_topo_agents")
                if isinstance(agents, list):
                    for ag in agents:
                        if not isinstance(ag, dict):
                            continue
                        bh_type = str(ag.get("BhType") or "Ethernet")
                        is_wired = (bh_type == "Ethernet")
                        topo_list.append({
                            "Role": "02",
                            "Distance": str(ag.get("Distance") or "1"),
                            "Mac": str(ag.get("Mac") or "30:60:0a:db:d5:8f").lower(),
                            "IP": str(ag.get("IP") or "192.168.1.100"),
                            "HostName": str(ag.get("HostName") or "AP-AX3000CV2"),
                            "UplinkMac": root_mac,
                            "BhType": bh_type,
                            "RSSI": "N/A" if is_wired else str(ag.get("RSSI") or "-55"),
                            "BhPhyRate": "N/A" if is_wired else str(ag.get("BhPhyRate") or "2401"),
                            "assocTime": "" if is_wired else str(ag.get("assocTime") or "00:05:12"),
                            "StaInfo": ag.get("StaInfo") if isinstance(ag.get("StaInfo"), list) else [],
                        })
            topo_json_str = json.dumps(topo_list, ensure_ascii=False)
            html_str = re.sub(
                r'"topo_json"\s*:\s*\[[\s\S]*?\](?=\s*,\s*"meshSetText")',
                lambda _m: f'"topo_json": {topo_json_str}',
                html_str,
                count=1,
            )

    if not state:
        return html_str

    # 1. Replace JavaScript variables to prevent inline script overrides
    is_guest_page = "wifi_guest" in p_lower
    if is_guest_page:
        VAR_MAPPINGS = {
            "wifi_ssid_2g": "guest_ESSID",
            "wifi_pwd_2g": "guest_PreSharedKey",
            "wifi_ssid_5g": "guest_ESSID_5g",
            "wifi_pwd_5g": "guest_PreSharedKey_5g",
            "wifi_enable_2g": "guest_enable_SSID",
            "wifi_enable_5g": "guest_enable_SSID_5g",
            "wifi_authMode_2g": "guest_WEP_Selection",
            "wifi_authMode_5g": "guest_WEP_Selection_5g",
            "wifi_encrypType_2g": "guest_TKIP_Selection",
            "wifi_encrypType_5g": "guest_TKIP_Selection_5g",
            "wifi_hideSSID_2g": "guest_ESSID_HIDE_Selection",
            "wifi_hideSSID_5g": "guest_ESSID_HIDE_Selection_5g",
        }
    else:
        VAR_MAPPINGS = {
            "pppoe_name": "pppUserName",
            "pppoe_pwd": "pppPassword",
            "wifi_bandsteer_enable": "bandsteering_enable",
            "wifi_ssid_2g": "ESSID",
            "wifi_pwd_2g": "PreSharedKey",
            "wifi_ssid_5g": "ESSID_5g",
            "wifi_pwd_5g": "PreSharedKey_5g",
            "wifi_enable_2g": "enable_SSID",
            "wifi_enable_5g": "enable_SSID_5g",
            "wifi_authMode_2g": "WEP_Selection",
            "wifi_authMode_5g": "WEP_Selection_5g",
            "wifi_encrypType_2g": "TKIP_Selection",
            "wifi_encrypType_5g": "TKIP_Selection_5g",
            "wifi_hideSSID_2g": "ESSID_HIDE_Selection",
            "wifi_hideSSID_5g": "ESSID_HIDE_Selection_5g",
            "wifi_ft_support_2g": "ft_support",
            "wifi_ft_support_5g": "ft_support_5g",
            "wifi5_ssid_2g": "wifi5SSid_2G",
            "wifi5_psk_2g": "wifi5Pwd_2G",
            "wifi5_ssid_5g": "wifi5SSid_5G",
            "wifi5_psk_5g": "wifi5Pwd_5G",
            "wifi5_enable_2g": "Enable_Wifi5_2G",
            "wifi5_enable_5g": "Enable_Wifi5_5G",
            "lan_ip": "uiViewIPAddr",
            "lan_netmask": "uiViewNetMask",
            "dhcpd_start": "StartIp",
            "dhcpd_pool_count": "PoolSize",
            "dhcpd_lease": "dhcp_LeaseTime",
        }

    for var_name, param_name in VAR_MAPPINGS.items():
        if param_name in state and isinstance(state[param_name], str):
            val = state[param_name]
            escaped_val = val.replace('\\', '\\\\').replace('"', '\\"').replace("'", "\\'")
            html_str = re.sub(
                rf'(var\s+{var_name}\s*=\s*["\'])[^"\']*?(["\'])',
                lambda m, v=escaped_val: m.group(1) + v + m.group(2),
                html_str,
                flags=re.IGNORECASE,
            )
            html_str = re.sub(
                rf'\b({var_name}\s*=\s*["\'])[^"\']*?(["\'])',
                lambda m, v=escaped_val: m.group(1) + v + m.group(2),
                html_str,
                flags=re.IGNORECASE,
            )

    if "dnsTypeRadio" in state and isinstance(state["dnsTypeRadio"], str):
        val = state["dnsTypeRadio"]
        html_str = re.sub(r'(var\s+dhcpd_type\s*=\s*["\'])[^"\']*?(["\'])', fr'\g<1>{val}\g<2>', html_str, flags=re.IGNORECASE)

    if "PrimaryDns" in state or "SecondDns" in state:
        pri = str(state.get("PrimaryDns", ""))
        sec = str(state.get("SecondDns", ""))
        val_dns = f"N/A,{pri},{sec}"
        html_str = re.sub(r'(var\s+dhcpd_dns_all\s*=\s*["\'])[^"\']*?(["\'])', fr'\g<1>{val_dns}\g<2>', html_str, flags=re.IGNORECASE)

    # 2. Replace HTML inputs directly
    _guest_shared = {
        "ESSID", "ESSID_5g", "PreSharedKey", "PreSharedKey_5g",
        "WEP_Selection", "WEP_Selection_5g", "TKIP_Selection", "TKIP_Selection_5g",
        "enable_SSID", "enable_SSID_5g", "ESSID_HIDE_Selection", "ESSID_HIDE_Selection_5g",
    }
    for name, val in state.items():
        if not isinstance(val, str) or name.startswith("_"):
            continue
        if is_guest_page and name in _guest_shared:
            continue
        if not is_guest_page and name.startswith("guest_"):
            continue
        target_name = name[6:] if (is_guest_page and name.startswith("guest_")) else name
        escaped_val = val.replace('\\', '\\\\').replace('"', '\\"')

        def input_callback(match):
            tag = match.group(0)

            # Check input type
            type_match = re.search(r'type=["\'](.*?)["\']', tag, flags=re.IGNORECASE)
            itype = type_match.group(1).lower() if type_match else 'text'

            if itype in ('radio', 'checkbox'):
                val_match = re.search(rf'value=["\'](.*?)["\']', tag, flags=re.IGNORECASE)
                tag_clean = re.sub(r'\s+checked(=["\']?checked["\']?)?', '', tag, flags=re.IGNORECASE)
                if val_match and val_match.group(1) == val:
                    if tag_clean.endswith('/>'):
                        return tag_clean[:-2] + ' checked="checked" />'
                    else:
                        return tag_clean[:-1] + ' checked="checked" >'
                return tag_clean
            else:
                if re.search(r'value=["\']', tag, flags=re.IGNORECASE):
                    tag_clean = re.sub(r'(value=["\'])[^"\']*?(["\'])', lambda m, v=escaped_val: m.group(1) + v + m.group(2), tag, flags=re.IGNORECASE)
                    return tag_clean
                else:
                    if tag.endswith('/>'):
                        return tag[:-2] + f' value="{escaped_val}" />'
                    else:
                        return tag[:-1] + f' value="{escaped_val}" >'

        pattern_input = rf'<input[^>]*?name=["\']{re.escape(target_name)}["\'][^>]*?>'
        html_str = re.sub(pattern_input, input_callback, html_str, flags=re.IGNORECASE)

    return html_str


_FTC_AX3000HV2_OPEN_GUARD = (
    b'<script>'
    b'(function(){try{'
    b'if(window._ftcHv2NavGuard)return;window._ftcHv2NavGuard=true;'
    b'if(typeof window.open==="function"&&!window._ftcHv2OrigOpen){'
    b'window._ftcHv2OrigOpen=window.open;'
    b'window.open=function(u){try{if(u){var p=new URL(String(u),window.location.href);if(p.origin!==window.location.origin)return null;}}catch(_e){if(/^(?:https?:)?\\/\\//i.test(String(u||"")))return null;}return window._ftcHv2OrigOpen.apply(window,arguments);};}'
    b'}catch(_err){}})();'
    b'</script>'
)


class H(BaseHTTPRequestHandler):
    def _send(self, data, ctype, code=200, cache_control="no-store"):
        try:
            if "text/html" in ctype and isinstance(data, (bytes, bytearray)) and b"_ftcHv2NavGuard" not in data:
                if b"</head>" in data:
                    data = data.replace(b"</head>", _FTC_AX3000HV2_OPEN_GUARD + b"</head>", 1)
                elif b"</body>" in data:
                    data = data.replace(b"</body>", _FTC_AX3000HV2_OPEN_GUARD + b"</body>", 1)
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", cache_control)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "*")
            self.end_headers()
            self.wfile.write(data)
        except (ConnectionResetError, ConnectionAbortedError, BrokenPipeError):
            pass

    def _redirect(self, to):
        self.send_response(302)
        self.send_header("Location", to)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def _client_key(self):
        hdr = (self.headers.get("X-KTV-Session-ID", "") or "").strip()
        if hdr:
            return hdr
        if "?_ktv=" in getattr(self, "path", "") or "&_ktv=" in getattr(self, "path", ""):
            try:
                q = parse_qs(urlparse(self.path).query)
                if "_ktv" in q and q["_ktv"][0]:
                    return q["_ktv"][0].strip()
            except Exception:
                pass
        cookie = self.headers.get("Cookie", "")
        if cookie:
            m = re.search(r'(?:ftc_session|ax3000hv2_sid|PHPSESSID|ktv_client_id)=([a-zA-Z0-9_-]+)', cookie)
            if m:
                return m.group(1)
        ref = self.headers.get("Referer", "")
        if ref and "_ktv=" in ref:
            try:
                q = parse_qs(urlparse(ref).query)
                if "_ktv" in q and q["_ktv"][0]:
                    return q["_ktv"][0].strip()
            except Exception:
                pass
        addr = getattr(self, "client_address", None)
        return str(addr[0]) if addr else "default"

    def _admin_ok(self):
        if not _ADMIN_TOKEN:
            return False
        header = self.headers.get("X-Admin-Token", "")
        return bool(header) and hmac.compare_digest(header.encode("utf-8"), _ADMIN_TOKEN.encode("utf-8"))

    def _xu_ly_internal(self, p):
        # Tien to /internal/ chi co o ban gia lap, khong ton tai tren thiet bi that.
        if p != "/internal/reset":
            return False
        if not self._admin_ok():
            self._send(b'{"status":"forbidden"}', "application/json; charset=utf-8", 403)
            return True
        with _STATE_LOCK:
            cleared = len(USER_STATES)
            USER_STATES.clear()
            SIM_STATE.clear()
            _LAST_SEEN.clear()
        resp = json.dumps({"status": "ok", "message": "AX3000HV2 state reset (load test)", "cleared_sessions": cleared})
        self._send(resp.encode("utf-8"), "application/json; charset=utf-8")
        return True

    def do_GET(self):
        client_key = self._client_key()
        client_state = get_client_state(client_key)
        parsed = urlparse(self.path)
        p = unquote(parsed.path)

        if p.startswith("/internal/"):
            return self._send(b'{"status":"method_not_allowed"}', "application/json; charset=utf-8", 405)

        qs_get = parse_qs(parsed.query)
        if p == "/cgi-bin/login.asp" and qs_get.get("autologin", [""])[0] == "1":
            pg_q = (qs_get.get("page", [""])[0] or "").strip()
            return self._redirect("/cgi-bin/index.asp" + (f"?page={pg_q}" if pg_q else ""))
        if p in ("/", "/index.html", "/cgi-bin/login.html"):
            if qs_get.get("autologin", [""])[0] == "1":
                pg_q = (qs_get.get("page", [""])[0] or "").strip()
                return self._redirect("/cgi-bin/index.asp" + (f"?page={pg_q}" if pg_q else ""))
            return self._redirect("/cgi-bin/login.asp")

        if p in ("/cgi-bin/requestFromLoginPage", "/cgi-bin/reqLogin", "/cgi-bin/logincheck.cgi"):
            return self._redirect("/cgi-bin/index.asp")

        if p in ("/api/reset", "/resetsession") or "resetsession" in self.path.lower():
            with _STATE_LOCK:
                USER_STATES.pop(client_key, None)
            resp = b'{"status":"ok","message":"AX3000Hv2 state reset"}'
            return self._send(resp, "application/json; charset=utf-8")

        if "logout" in self.path.lower():
            client_state.clear()
            return self._redirect("/cgi-bin/login.asp")

        show_success = "save_success=1" in self.path

        # Xu ly dac biet cho /cgi-bin/index.asp (ho tro render full frameset theo page)
        if p == "/cgi-bin/index.asp":
            qs = parse_qs(parsed.query)
            page_param = qs.get("page", [""])[0]
            nav_param = qs.get("nav", [""])[0]
            tab_param = qs.get("tab", [""])[0]

            f = os.path.join(WWW, "cgi-bin", "index.asp")
            if os.path.isfile(f):
                if page_param:
                    if f not in _HV2_TEXT_CACHE:
                        with open(f, "r", encoding="utf-8", errors="replace") as fh:
                            _HV2_TEXT_CACHE[f] = fh.read()
                    html = _HV2_TEXT_CACHE[f]
                    clean_page = page_param if page_param.startswith("/cgi-bin/") else f"/cgi-bin/{page_param}"
                    auto_nav, auto_tab = get_nav_and_tab_for_page(clean_page)
                    final_nav = nav_param if nav_param else auto_nav
                    final_tab = tab_param if tab_param else auto_tab

                    html = re.sub(r'src=["\']/cgi-bin/status\.asp["\']', f'src="/cgi-bin/status.asp?tab={final_tab}"', html)
                    html = re.sub(r'src=["\']/cgi-bin/navigation-status\.asp["\']', f'src="{final_nav}?page={clean_page}"', html)
                    html = re.sub(r'src=["\']/cgi-bin/status_deviceinfo\.asp["\']', f'src="{clean_page}"', html)
                    html = rewrite_sim_urls(html, "sim_ax3000hv2")
                else:
                    html = _doc_text_rewritten(f, "sim_ax3000hv2")

                html = apply_sim_state_to_html(html, show_success, page_param or p, state=client_state)
                return self._send(html.encode("utf-8"), "text/html; charset=utf-8")

        # Xu ly dac biet cho /cgi-bin/status.asp de active tab truyen qua URL (?tab=Network)
        if p == "/cgi-bin/status.asp":
            qs = parse_qs(parsed.query)
            tab_val = qs.get("tab", [""])[0]

            f = os.path.join(WWW, "cgi-bin", "status.asp")
            if os.path.isfile(f):
                html = _doc_text_rewritten(f, "sim_ax3000hv2")

                if tab_val:
                    tab_script = f"""
                    <script type="text/javascript">
                    window.addEventListener('DOMContentLoaded', function() {{
                        var tabTarget = '{tab_val}'.toLowerCase();
                        var menu = document.getElementById('menu') || document.getElementById('MainMenu');
                        if (menu) {{
                            var links = menu.getElementsByTagName('a');
                            for (var i = 0; i < links.length; i++) {{
                                if (links[i].textContent.trim().toLowerCase() === tabTarget) {{
                                    links[i].className = 'current';
                                }} else {{
                                    links[i].className = 'other';
                                }}
                            }}
                        }}
                    }});
                    </script>
                    """
                    if re.search(r'</head>', html, re.IGNORECASE):
                        html = re.sub(r'</head>', tab_script + "</head>", html, count=1, flags=re.IGNORECASE)
                    else:
                        html = tab_script + html

                html = apply_sim_state_to_html(html, show_success, p, state=client_state)
                return self._send(html.encode("utf-8"), "text/html; charset=utf-8")

        # Duong dan file trong www2
        f = os.path.join(WWW, p.lstrip("/"))
        if os.path.isfile(f):
            ext = os.path.splitext(f)[1].lower()
            if ext in (".asp", ".html", ".htm"):
                text_content = _doc_text_rewritten(f, "sim_ax3000hv2")

                if p.startswith("/cgi-bin/navigation"):
                    qs = parse_qs(parsed.query)
                    page_query = qs.get("page", [""])[0]
                    nav_guard_script = f"""
                    <script type="text/javascript">
                    (function() {{
                        var targetPage = '{page_query}'.split('/').pop().toLowerCase();
                        if (!targetPage) {{
                            var m = (window.location.search || '').match(/page=([^&]+)/);
                            if (m) targetPage = decodeURIComponent(m[1]).split('/').pop().toLowerCase();
                        }}
                        if (targetPage) {{
                            var origDoLoad = window.doLoad;
                            window.doLoad = function() {{
                                try {{
                                    if (window.innerHeight != undefined)
                                        document.getElementsByTagName("body")[0].style.height = window.innerHeight + "px";
                                    else
                                        document.getElementsByTagName("body")[0].style.height = document.documentElement.clientHeight + "px";
                                }} catch(e) {{}}
                                var menu = document.getElementById("MainMenu") || document.getElementById("menu");
                                if (menu) {{
                                    var links = menu.getElementsByTagName("a");
                                    for (var i = 0; i < links.length; i++) {{
                                        var href = (links[i].getAttribute("href") || "").toLowerCase();
                                        if (href.indexOf(targetPage) !== -1) {{
                                            for (var j = 0; j < links.length; j++) {{
                                                links[j].className = "other";
                                                links[j].style.color = "";
                                            }}
                                            links[i].className = "current";
                                            break;
                                        }}
                                    }}
                                }}
                            }};
                        }}
                    }})();
                    </script>
                    """
                    if re.search(r'</head>', text_content, re.IGNORECASE):
                        text_content = re.sub(r'</head>', nav_guard_script + "</head>", text_content, count=1, flags=re.IGNORECASE)
                    else:
                        text_content = nav_guard_script + text_content

                text_content = apply_sim_state_to_html(text_content, show_success, p, state=client_state)
                return self._send(text_content.encode("utf-8"), CT.get(ext, "text/html; charset=utf-8"))
            else:
                if f in _HV2_STATIC_CACHE:
                    content = _HV2_STATIC_CACHE[f]
                else:
                    with open(f, "rb") as fh:
                        content = fh.read()
                    if ext == ".js":
                        content = _rewrite_hv2_js(content.decode("utf-8", errors="replace")).encode("utf-8")
                    _HV2_STATIC_CACHE[f] = content
                return self._send(content, CT.get(ext, "application/octet-stream"), cache_control="public, max-age=86400, stale-while-revalidate=86400")

        return self._send(b"Not found: " + p.encode(), "text/plain", 404)

    def do_POST(self):
        parsed = urlparse(self.path)
        p = unquote(parsed.path)
        if self._xu_ly_internal(p):
            return
        client_key = self._client_key()
        if p in ("/api/reset", "/resetsession") or "resetsession" in self.path.lower():
            with _STATE_LOCK:
                USER_STATES.pop(client_key, None)
            resp = b'{"status":"ok","message":"AX3000Hv2 state reset"}'
            return self._send(resp, "application/json; charset=utf-8")

        client_state = get_client_state(client_key)
        referer_raw = self.headers.get("Referer") or ""
        is_guest_post = ("wifi_guest" in p.lower()) or ("wifi_guest" in referer_raw.lower())
        _GUEST_SHARED_KEYS = {
            "ESSID", "ESSID_5g", "PreSharedKey", "PreSharedKey_5g",
            "WEP_Selection", "WEP_Selection_5g", "TKIP_Selection", "TKIP_Selection_5g",
            "enable_SSID", "enable_SSID_5g", "ESSID_HIDE_Selection", "ESSID_HIDE_Selection_5g",
        }
        try:
            length = int(self.headers.get("Content-Length", 0) or 0)
            if length > 0:
                body_bytes = self.rfile.read(length)
                params = parse_qs(body_bytes.decode("utf-8", errors="replace"))
                for k, v in params.items():
                    if v:
                        if is_guest_post and k in _GUEST_SHARED_KEYS:
                            client_state["guest_" + k] = v[0]
                            continue
                        client_state[k] = v[0]
                        if k == "Username":
                            client_state["pppUserName"] = v[0]
                        elif k == "Password":
                            client_state["pppPassword"] = v[0]
                        elif k == "PreSharedKey":
                            client_state["PreSharedKey1"] = v[0]
                        elif k == "PreSharedKey1":
                            client_state["PreSharedKey"] = v[0]
        except Exception:
            pass

        referer = self.headers.get("Referer") or ""
        ref_parsed = urlparse(referer) if referer else None
        if ref_parsed and ref_parsed.path and ref_parsed.path.lower().endswith(".asp"):
            path_to_use = ref_parsed.path
            ref_query = ref_parsed.query
        elif p and p.lower().endswith(".asp"):
            path_to_use = p
            ref_query = parsed.query
        else:
            path_to_use = "/cgi-bin/index.asp"
            ref_query = ""
        if not path_to_use.startswith('/'):
            path_to_use = '/' + path_to_use
        if "save_success=1" in ref_query:
            redirect_to = path_to_use + (("?" + ref_query) if ref_query else "")
        else:
            query_part = (ref_query + "&" if ref_query else "") + "save_success=1"
            redirect_to = path_to_use + "?" + query_part
        self._redirect(redirect_to)

    def log_message(self, *a):
        pass


class DualStack(ThreadingHTTPServer):
    address_family = socket.AF_INET6
    daemon_threads = True

    def server_bind(self):
        try:
            self.socket.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)
        except (AttributeError, OSError):
            pass
        super().server_bind()


def make(port):
    s = ThreadingHTTPServer(("0.0.0.0", port), H)
    s.daemon_threads = True
    _khoi_dong_gc()
    return s


if __name__ == "__main__":
    srv = make(PORT)
    print("=" * 56)
    print("  Gia lap AX3000Hv2 (FPT Internet Hub) - tu thiet bi that")
    print(f"  Mo trinh duyet: http://localhost:{PORT}/")
    print(f"  So trang: {len(os.listdir(os.path.join(WWW,'cgi-bin')))}")
    print("  Ctrl+C de dung")
    print("=" * 56)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nDa dung.")
