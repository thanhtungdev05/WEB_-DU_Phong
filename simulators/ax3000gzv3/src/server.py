#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
MAY CHU GIA LAP — ONT AX3000GZV3 (ZTE F6201B / OpenWrt LuCI 25.x)
==================================================================
Chay:  python devices/ax3000gzv3/src/server.py [cong]   (mac dinh: 8087)
Mo:    http://localhost:8087/cgi-bin/luci/
"""
import base64
from collections import OrderedDict
import hashlib
import json
import mimetypes
import os
import re
import secrets
import shlex
import sys
import threading
import time
import urllib.parse
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import padding as asym_padding, rsa
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="backslashreplace")
    sys.stderr.reconfigure(encoding="utf-8", errors="backslashreplace")
except Exception:
    pass

_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)
try:
    from . import config_store as _cs  # noqa: E402
except ImportError:
    import config_store as _cs  # noqa: E402

KHO = _cs.KHO

_DEV = os.path.abspath(os.path.join(_HERE, ".."))
_REF = os.path.join(_DEV, "reference")
_REF_HTML = os.path.join(_REF, "html")
_REF_ROUTES = os.path.join(_REF_HTML, "routes")
_REF_API = os.path.join(_REF, "api")
_REF_STATIC = os.path.join(_REF, "luci-static")
_REF_BACKUP = os.path.join(_REF, "backup")

CONG = int(sys.argv[1]) if len(sys.argv) > 1 and str(sys.argv[1]).isdigit() else 8087
_BOOT_TS = time.time()

# Cap khoa RSA 2048-bit dong cua may chu gia lap
_RSA_LOCK = threading.Lock()
_SERVER_RSA = rsa.generate_private_key(public_exponent=65537, key_size=2048)
_SERVER_PUBKEY_PEM = (
    _SERVER_RSA.public_key()
    .public_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    )
    .decode("ascii")
)

# Quan ly phien dang nhap & khoa tam khi nhap sai 5 lan (co lap theo KTV)
_SESS_LOCK = threading.RLock()
_MAX_PHIEN_SESSIONS = max(2500, int(os.environ.get("FTC_SIM_LIGHT_MAX_SESSIONS", "3000") or 3000))
_PHIEN_DEFAULT_TTL_SEC = max(1800, int(os.environ.get("FTC_SIM_SESSION_TTL", "1800") or 1800))
_FAIL_TRACK_TTL_SEC = 900
_MAX_FAIL_TRACK_ENTRIES = 5000
_PHIEN = OrderedDict()        # sid -> {"user": "admin", "token": "<32hex>", "client_key": "...", "created": ts, "last_seen": ts, "timeout": 300}
_SAI_MAT_KHAU = OrderedDict() # fail_key -> count
_KHOA_DEN = OrderedDict()     # fail_key -> timestamp
_FAIL_LAST_SEEN = {}          # fail_key -> timestamp


def _prune_gzv3_sessions_unlocked(now):
    expired_sids = [
        k for k, v in _PHIEN.items()
        if (now - v.get("last_seen", now)) > max(_PHIEN_DEFAULT_TTL_SEC, int(v.get("timeout", 300) or 300))
    ]
    for k in expired_sids:
        _PHIEN.pop(k, None)
    while len(_PHIEN) >= _MAX_PHIEN_SESSIONS:
        _PHIEN.popitem(last=False)

    expired_locks = [k for k, ts in _KHOA_DEN.items() if ts <= now]
    for k in expired_locks:
        _KHOA_DEN.pop(k, None)
        _SAI_MAT_KHAU.pop(k, None)
        _FAIL_LAST_SEEN.pop(k, None)
    expired_fails = [k for k, ts in _FAIL_LAST_SEEN.items() if (now - ts) > _FAIL_TRACK_TTL_SEC and _KHOA_DEN.get(k, 0) <= now]
    for k in expired_fails:
        _SAI_MAT_KHAU.pop(k, None)
        _KHOA_DEN.pop(k, None)
        _FAIL_LAST_SEEN.pop(k, None)
    while len(_SAI_MAT_KHAU) >= _MAX_FAIL_TRACK_ENTRIES:
        ev_k, _ = _SAI_MAT_KHAU.popitem(last=False)
        _KHOA_DEN.pop(ev_k, None)
        _FAIL_LAST_SEEN.pop(ev_k, None)
    while len(_KHOA_DEN) >= _MAX_FAIL_TRACK_ENTRIES:
        ev_k, _ = _KHOA_DEN.popitem(last=False)
        _FAIL_LAST_SEEN.pop(ev_k, None)


def _zero_pad(data_bytes):
    pad_len = 16 - (len(data_bytes) % 16)
    return data_bytes + (b"\x00" * pad_len)


def aes_enc(plain_str, key_str, iv_str):
    if not plain_str:
        return plain_str
    b_key = hashlib.sha256(key_str.encode("utf-8")).digest()
    b_iv = hashlib.sha256(iv_str.encode("utf-8")).digest()[:16]
    enc = Cipher(algorithms.AES(b_key), modes.CBC(b_iv)).encryptor()
    ct = enc.update(_zero_pad(plain_str.encode("utf-8"))) + enc.finalize()
    return base64.b64encode(ct).decode("ascii")


def aes_dec(b64_str, key_str, iv_str):
    if not b64_str:
        return b64_str
    b_key = hashlib.sha256(key_str.encode("utf-8")).digest()
    b_iv = hashlib.sha256(iv_str.encode("utf-8")).digest()[:16]
    dec = Cipher(algorithms.AES(b_key), modes.CBC(b_iv)).decryptor()
    pt = dec.update(base64.b64decode(b64_str)) + dec.finalize()
    return pt.rstrip(b"\x00").decode("utf-8", errors="replace")


def rsa_decrypt_b64(b64_cipher):
    try:
        raw = base64.b64decode(b64_cipher)
        with _RSA_LOCK:
            pt = _SERVER_RSA.decrypt(raw, asym_padding.PKCS1v15())
        return pt.decode("utf-8", errors="replace")
    except Exception:
        return None


def _doc_tep(path, binary=False):
    mode = "rb" if binary else "r"
    kw = {} if binary else {"encoding": "utf-8", "errors": "ignore"}
    with open(path, mode, **kw) as f:
        return f.read()


_MENU_CACHE = None
def _get_menu_json():
    global _MENU_CACHE
    if _MENU_CACHE is None:
        _MENU_CACHE = json.loads(_doc_tep(os.path.join(_REF_API, "menu.json")))
    return _MENU_CACHE


_UBUS_LIST_CACHE = None
def _get_ubus_list():
    global _UBUS_LIST_CACHE
    if _UBUS_LIST_CACHE is None:
        _UBUS_LIST_CACHE = json.loads(_doc_tep(os.path.join(_REF_API, "ubus_list.json"))).get("result", [])
    return _UBUS_LIST_CACHE


def _tao_hook_rpc_pubkey():
    pub_js = json.dumps(_SERVER_PUBKEY_PEM)
    return (
        "<script>\n"
        "(function(){\n"
        f"    var _simPubKey = {pub_js};\n"
        "    var _proto = (typeof LuCI !== 'undefined' && LuCI && LuCI.prototype)\n"
        "        ? LuCI.prototype\n"
        "        : ((typeof L !== 'undefined' && L) ? Object.getPrototypeOf(L) : null);\n"
        "    if (_proto && typeof _proto.require === 'function' && !_proto.__simReqHooked) {\n"
        "        _proto.__simReqHooked = true;\n"
        "        var _origRequire = _proto.require;\n"
        "        _proto.require = function(name, from) {\n"
        "            return _origRequire.call(this, name, from).then(function(mod) {\n"
        "                if (name === 'rpc' && mod && !mod.__simPatched && typeof mod.asyEncode === 'function') {\n"
        "                    mod.__simPatched = true;\n"
        "                    mod.asyEncode = function(srcStr) {\n"
        "                        var enc = new JSEncrypt();\n"
        "                        enc.setPublicKey(_simPubKey);\n"
        "                        var out = enc.encrypt(srcStr);\n"
        "                        return out ? out.toString() : '';\n"
        "                    };\n"
        "                }\n"
        "                return mod;\n"
        "            });\n"
        "        };\n"
        "    }\n"
        "})();\n"
        "</script>\n"
    )


def _ep_che_do_sang(html):
    """Ep giao dien luon mac dinh nen trang (Light Mode), bo qua OS prefers-color-scheme: dark."""
    html = re.sub(
        r"setDarkMode\s*=\s*function\s*\(\s*match\s*\)\s*\{\s*rootElement\.setAttribute\(\s*['\"]data-darkmode['\"]\s*,\s*match\.matches\s*\)\s*\}",
        "setDarkMode = function() { rootElement.setAttribute('data-darkmode', 'false'); rootElement.style.colorScheme = 'light'; }",
        html,
        count=1,
    )
    return re.sub(
        r'<html\b([^>]*)>',
        r'<html\1 data-darkmode="false" style="color-scheme: light;">',
        html,
        count=1,
    )


def _apply_sim_prefix_html(html, sim_prefix=""):
    if not sim_prefix:
        return html
    escaped_prefix = sim_prefix.replace("/", r"\/")
    html = re.sub(
        r'"(media|resource|scriptname|ubuspath)"\s*:\s*"\\/(?!sim_ax3000gzv3)',
        rf'"\1": "{escaped_prefix}\/',
        html,
    )
    html = re.sub(
        r'(["\'])/(luci-static/|cgi-bin/luci(?:/|["\'])|ubus/)',
        rf'\1{sim_prefix}/\2',
        html,
    )
    html = re.sub(
        r'(url=)/(cgi-bin/luci/)',
        rf'\1{sim_prefix}/\2',
        html,
        flags=re.IGNORECASE,
    )
    return html


def _render_route_html(route_path, sid, token, sim_prefix=""):
    clean = route_path.strip("/")
    if clean in ("", "admin"):
        fpath = os.path.join(_REF_HTML, "auth_luci_home.html")
    else:
        fname = clean.replace("/", "__") + ".html"
        fpath = os.path.join(_REF_ROUTES, fname)
        if not os.path.exists(fpath):
            return None

    html = _doc_tep(fpath)
    html = _ep_che_do_sang(html)
    html = re.sub(r'"sessionid"\s*:\s*"[^"]*"', f'"sessionid": "{sid}"', html)
    html = re.sub(r'"token"\s*:\s*"[^"]*"', f'"token": "{token}"', html)
    html = _apply_sim_prefix_html(html, sim_prefix)
    hook = _tao_hook_rpc_pubkey()
    m_luci = re.search(r'<script>\s*L\s*=\s*new\s+LuCI\(', html)
    if m_luci:
        pos = m_luci.start()
        html = html[:pos] + hook + html[pos:]
    elif '<div id="view">' in html:
        html = html.replace('<div id="view">', hook + '<div id="view">', 1)
    else:
        html = html.replace("</body>", hook + "</body>", 1)
    return html


def _render_unauth_html(client_ip, sim_prefix=""):
    html = _doc_tep(os.path.join(_REF_HTML, "unauth_luci.html"))
    html = _ep_che_do_sang(html)
    now = time.time()
    with _SESS_LOCK:
        fails = _SAI_MAT_KHAU.get(client_ip, 0)
        lock_until = _KHOA_DEN.get(client_ip, 0)
        rem = max(0, int(lock_until - now))
        blocked = "true" if rem > 0 else "false"
        if rem == 0 and lock_until > 0:
            _KHOA_DEN.pop(client_ip, None)
            _SAI_MAT_KHAU[client_ip] = 0
            fails = 0
    html = re.sub(r'var failCount = \d+;', f'var failCount = {fails};', html)
    html = re.sub(r'var loginBlocked\s*=\s*(?:true|false);', f'var loginBlocked = {blocked};', html)
    html = re.sub(r'var remainingLockTime = \d+;', f'var remainingLockTime = {rem};', html)
    return _apply_sim_prefix_html(html, sim_prefix)


def _xu_ly_usecmapi(method, data_dict):
    # Xu ly cac lenh GHI (Muc 4)
    if method == "webagent_mesh_set_alias_info":
        inst = data_dict.get("InstIdentity", "")
        alias = data_dict.get("Alias", "")
        KHO.set_mesh_alias(inst, alias)
        return 0, {"data": "{}"}

    if method == "webagent_alg_set":
        KHO.set_alg_config(data_dict if isinstance(data_dict, dict) else {})
        return 0, (KHO.get_usecmapi_raw("webagent_alg_set") or {"data": '{"ret_code":0}'})

    wlan_handlers = {
        "webagent_set_wlanstateconfig": KHO.set_wlan_state,
        "webagent_set_wlantimerswitch": KHO.set_wlan_timer,
        "globalconfig_set_wlaninfo": KHO.set_wlan_global_info,
        "webagent_set_wlanssidconfig": KHO.set_wlan_ssid_config,
        "webagent_set_controlmode": KHO.set_wlan_control_mode,
        "webagent_add_wlancontrolrule": KHO.add_wlan_control_rule,
        "webagent_del_wlancontrolrule": KHO.del_wlan_control_rule,
        "webagent_set_wps": KHO.set_wlan_wps,
        "webagent_set_meshenable": KHO.set_mesh_enable,
        "webagent_set_meshroamthreshold": KHO.set_mesh_roam_threshold,
        "webagent_set_bandsteering": KHO.set_bandsteering,
    }
    if method in wlan_handlers:
        wlan_handlers[method](data_dict if isinstance(data_dict, dict) else {})
        return 0, (KHO.get_usecmapi_raw(method) or {"data": '{\n\t"ret_code":\t0\n}'})

    if method == "webagent_set_schedule_reboot":
        KHO.set_schedule_reboot(data_dict if isinstance(data_dict, dict) else {})
        return 0, {"data": '{\n\t"ret_code":\t0\n}'}

    mgmt_handlers = {
        "webagent_OSS_log_conf_set": KHO.set_oss_log_conf,
        "webagent_mirror_set_conf": KHO.set_mirror_conf,
        "webagent_loopback_set_global_conf": KHO.set_loopback_global_conf,
        "webagent_loopback_set_port_conf": KHO.set_loopback_port_conf,
    }
    if method in mgmt_handlers:
        mgmt_handlers[method](data_dict)
        return 0, (KHO.get_usecmapi_raw(method) or {"data": '{"ret_code":0}'})

    internet_ext_handlers = {
        "webagent_ip_limit_enable_set": KHO.set_ip_limit_enable,
        "webagent_ip_limit_set": KHO.set_ip_limit_rule,
        "webagent_igmp_set_wlan_en": KHO.set_igmp_wlan_en,
        "webagent_pon_set_loid_flash": KHO.set_pon_loid_flash,
        "webagent_pon_set_pwd_web": KHO.set_pon_pwd_web,
    }
    if method in internet_ext_handlers:
        internet_ext_handlers[method](data_dict if isinstance(data_dict, dict) else {})
        return 0, (KHO.get_usecmapi_raw(method) or {"data": '{"ret_code":0}'})

    if method == "webagent_get_surroundingwifi":
        inst_id = str((data_dict.get("data") or {}).get("InstID", 1))
        suffix = "_2" if inst_id == "2" else "_1"
        res = KHO.get_usecmapi_raw(f"webagent_get_surroundingwifi{suffix}")
        return 0, (res if res is not None else {"data": "{}"})

    if method == "webagent_access_get_ipbymac":
        mac_q = (data_dict.get("mac") or data_dict.get("MacAddr") or data_dict.get("MACAddress") or "").strip().lower()
        devs = KHO.get_usecmapi_inner("webagent_access_dev_get") or []
        for d in (devs if isinstance(devs, list) else []):
            if str(d.get("MACAddress", "")).lower() == mac_q and d.get("IPAddress"):
                return 0, {"data": json.dumps({"IP": d["IPAddress"]})}
        if "InstID" in data_dict:
            return 0, KHO.get_usecmapi_raw("webagent_access_get_ipbymac") or {"data": None}
        return 0, {"data": None}

    if method == "webagent_OSS_log_file_get":
        ltype = str(data_dict.get("LogType", "system")).lower()
        key = "webagent_OSS_log_file_get_wifi" if ltype == "wifi" else "webagent_OSS_log_file_get_system"
        res = KHO.get_usecmapi_raw(key)
        return 0, (res if res is not None else {"data": "{\"FileName\":\"\"}"})

    if method == "webagent_get_uptime":
        inner = KHO.get_usecmapi_inner("webagent_get_uptime")
        if isinstance(inner, dict) and "PowerOnTime" in inner:
            inner["PowerOnTime"] = int(inner["PowerOnTime"]) + int(time.time() - _BOOT_TS)
            return 0, {"data": json.dumps(inner)}

    # Cac lenh DOC da thu thap trong reference/api/usecmapi/
    res = KHO.get_usecmapi_raw(method)
    if res is not None:
        return 0, res

    if method == "webagent_br_dhcp_enable_set":
        return 0, {"data": '{"ret_code":0}'}
    if method == "webagent_get_mgtserver":
        return 0, {"data": json.dumps({"URL": "", "Username": "", "PeriodicInformEnable": 0})}
    if method == "webagent_upgrade_status":
        return 0, {"data": json.dumps({"upgradeStatus": "fail", "ret_code": 0})}

    # Cac lenh ghi / tac vu pha hoai (reboot/reset/flash) chua ho tro
    if any(k in method for k in ("_set_", "_set", "reboot", "factoryreset", "upgrade", "_add_", "_del_", "_conf_")):
        return 8, None

    return 4, None


def _run_exec_output(cmd, prms):
    prms = list(prms or [])
    if cmd == "/usr/libexec/luci-peeraddr":
        return KHO.get_api("exec_luci_peeraddr") or {"code": 0, "stdout": "{}"}
    if cmd == "/sbin/ip":
        ip_map = {
            ("-4", "neigh", "show"): "exec_ip4_neigh",
            ("-6", "neigh", "show"): "exec_ip6_neigh",
            ("-4", "route", "show", "table", "all"): "exec_ip4_route",
            ("-6", "route", "show", "table", "all"): "exec_ip6_route",
            ("-4", "rule", "show"): "exec_ip4_rule",
            ("-6", "rule", "show"): "exec_ip6_rule",
        }
        k = ip_map.get(tuple(prms))
        if k:
            res = KHO.get_api(k)
            if res is not None:
                return res
        return {"code": 0, "stdout": ""}
    if cmd == "/usr/sbin/brctl":
        return KHO.get_api("exec_brctl_showmacs") or {"code": 0, "stdout": ""}
    if cmd == "/bin/grep" and len(prms) >= 3 and prms[0] == "-c" and prms[2] == "/proc/net/nf_conntrack":
        target_ip = prms[1].replace("src=", "", 1)
        if target_ip == "192.168.1.100":
            res = KHO.get_api("exec_grep_conntrack_192_168_1_100")
            if res is not None:
                return res
        ct_rows = (KHO.get_api("luci_getConntrackList") or {}).get("result", [])
        cnt = sum(1 for row in ct_rows if isinstance(row, dict) and row.get("src") == target_ip)
        return {"code": 0, "stdout": f"{cnt}\n"}
    if cmd == "/usr/lib/ddns/dynamic_dns_lucihelper.sh":
        if "get_registered_ip" in prms:
            return KHO.get_api("exec_ddns_helper") or {"code": 255, "stderr": ""}
        return {"code": 0, "stdout": ""}
    if cmd in ("ping", "ping6", "traceroute", "traceroute6", "nslookup"):
        target = str(prms[-1]) if prms else ""
        return {
            "code": 0,
            "stdout": f"[Simulator] '{cmd} {target}' requires real router WAN/LAN hardware (offline simulator).\n",
        }
    return {"code": 0, "stdout": ""}


def _xu_ly_rpc_call(item, is_ubus_gw=True, client_key="default"):
    rid = item.get("id")
    rpc_method = item.get("method")
    params = item.get("params")

    if rpc_method == "list":
        all_objs = _get_ubus_list()
        if is_ubus_gw:
            return {"jsonrpc": "2.0", "id": rid, "result": all_objs}
        return {"jsonrpc": "2.0", "id": rid, "result": [all_objs]}

    if rpc_method != "call" or not isinstance(params, list) or len(params) < 3:
        return {"jsonrpc": "2.0", "id": rid, "error": {"code": -32602, "message": "Invalid parameters"}}

    sid = str(params[0] or "")
    obj = str(params[1] or "")
    func = str(params[2] or "")
    args = params[3] if len(params) > 3 and isinstance(params[3], dict) else {}

    with _SESS_LOCK:
        sess = _PHIEN.get(sid)
        sess_valid = bool(sess and sess.get("client_key", "default") == client_key)
        sess_client = sess.get("client_key") if sess_valid else None
    if sess_client:
        _cs.bind_user(sess_client)
    else:
        _cs.bind_user(client_key)

    if not sess_valid:
        if obj == "luci" and func == "getFeatures":
            feat = KHO.get_api("luci_getFeatures") or {}
            if is_ubus_gw and len(sid) >= 8:
                return {"jsonrpc": "2.0", "id": rid, "result": [0, aes_enc(json.dumps(feat, ensure_ascii=False), sid[:8], sid[-8:])]}
            return {"jsonrpc": "2.0", "id": rid, "result": [0, feat]}
        if obj == "session" and func == "access":
            acc = {"access": True}
            if is_ubus_gw and len(sid) >= 8:
                return {"jsonrpc": "2.0", "id": rid, "result": [0, aes_enc(json.dumps(acc, separators=(",", ":")), sid[:8], sid[-8:])]}
            return {"jsonrpc": "2.0", "id": rid, "result": [0, acc]}
        return {"jsonrpc": "2.0", "id": rid, "error": {"code": -32002, "message": "Access denied"}}

    # Giai ma tham so neu client gui kem "encode" (tu procParaEncode trong rpc.js)
    if "encode" in args and isinstance(args["encode"], str):
        key_iv = rsa_decrypt_b64(args["encode"])
        if key_iv and len(key_iv) == 32:
            k_str, iv_str = key_iv[:16], key_iv[16:]
            if obj == "uci" and func == "set" and isinstance(args.get("values"), str):
                try:
                    args = dict(args)
                    args["values"] = json.loads(aes_dec(args["values"], k_str, iv_str))
                except Exception:
                    pass
            elif obj == "luci" and func == "usecmapi" and isinstance(args.get("data"), str):
                try:
                    args = dict(args)
                    args["data"] = aes_dec(args["data"], k_str, iv_str)
                except Exception:
                    pass

    # Dispatch doi tuong ubus
    status_code = 0
    payload = None
    has_payload = True

    if obj == "luci" and func == "usecmapi":
        mname = args.get("method", "")
        raw_data = args.get("data", "{}")
        if isinstance(raw_data, str):
            try:
                parsed_data = json.loads(raw_data) if raw_data.strip() else {}
            except Exception:
                parsed_data = {}
        elif isinstance(raw_data, (dict, list)):
            parsed_data = raw_data
        else:
            parsed_data = {}
        status_code, payload = _xu_ly_usecmapi(mname, parsed_data)
        has_payload = payload is not None

    elif obj == "uci":
        if func == "get":
            payload = KHO.uci_get(args.get("config", ""), args.get("section"), args.get("option"), args.get("type"))
        elif func == "set":
            KHO.uci_set(args.get("config", ""), args.get("section"), args.get("type"), args.get("match"), args.get("values"))
            has_payload = False
        elif func == "add":
            payload = KHO.uci_add(args.get("config", ""), args.get("type", ""), args.get("name"), args.get("values"))
        elif func == "delete":
            KHO.uci_delete(args.get("config", ""), args.get("section"), args.get("type"), args.get("match"), args.get("option"), args.get("options"))
            has_payload = False
        elif func == "order":
            KHO.uci_order(args.get("config", ""), args.get("sections", []))
            has_payload = False
        elif func == "rename":
            KHO.uci_rename(args.get("config", ""), args.get("section", ""), args.get("option"), args.get("name"))
            has_payload = False
        elif func == "changes":
            payload = KHO.uci_changes(args.get("config"))
        elif func == "apply":
            KHO.uci_apply()
            has_payload = False
        elif func == "confirm":
            KHO.uci_apply()
            has_payload = False
        elif func == "revert":
            KHO.uci_revert()
            has_payload = False
        else:
            return {"jsonrpc": "2.0", "id": rid, "error": {"code": -32000, "message": "Method not found"}}

    elif obj == "luci":
        api_map = {
            "getFeatures": "luci_getFeatures",
            "getTimezones": "luci_getTimezones",
            "getConntrackHelpers": "luci_getConntrackHelpers",
            "getConntrackList": "luci_getConntrackList",
        }
        if func == "setPassword":
            uname = args.get("username", "admin")
            newp = args.get("password", "")
            if isinstance(newp, str) and newp:
                KHO.doi_mat_khau(uname, newp)
                payload = {"result": True}
            else:
                payload = {"result": False}
        elif func in api_map:
            payload = KHO.get_api(api_map[func])
        else:
            has_payload = False

    elif obj == "luci.ddns" and func == "get_services_status":
        payload = KHO.get_api("luci_ddns_get_services_status")
    elif obj == "luci.upnp" and func == "get_status":
        payload = KHO.get_api("luci_upnp_get_status")
    elif obj == "system" and func == "board":
        payload = KHO.get_api("system_board")
    elif obj == "system" and func == "info":
        payload = KHO.get_api("system_info") or {}
        if isinstance(payload, dict):
            payload["localtime"] = int(time.time())
    elif obj == "network.interface" and func == "dump":
        payload = KHO.get_api("network_interface_dump")
    elif obj in ("network.device", "network.wireless") and func == "status":
        return {"jsonrpc": "2.0", "id": rid, "error": {"code": -32002, "message": "Access denied"}}
    elif obj == "luci-rpc":
        rpc_map = {
            "getBoardJSON": "luci_rpc_getBoardJSON",
            "getNetworkDevices": "luci_rpc_getNetworkDevices",
            "getHostHints": "luci_rpc_getHostHints",
        }
        if func == "getDHCPLeases":
            fam = str(args.get("family", 4))
            payload = KHO.get_api(f"luci_rpc_getDHCPLeases_{fam}") or {"dhcp_leases": [], "dhcp6_leases": []}
        elif func == "getWirelessDevices":
            has_payload = False
        elif func in rpc_map:
            payload = KHO.get_api(rpc_map[func])
        else:
            has_payload = False
    elif obj == "network" and func == "get_proto_handlers":
        payload = KHO.get_api("network_get_proto_handlers")
    elif obj == "rc" and func == "list":
        rc_all = KHO.get_api("rc_list") or {}
        svc_name = args.get("name")
        if svc_name and isinstance(rc_all, dict):
            payload = {svc_name: rc_all[svc_name]} if svc_name in rc_all else {}
        else:
            payload = rc_all
    elif obj == "session" and func == "access":
        payload = {"access": True}
    elif obj == "iwinfo":
        dev = args.get("device", "")
        if func in ("countrylist", "freqlist", "txpowerlist", "assoclist"):
            payload = KHO.get_api(f"iwinfo_{func}_{dev}")
            if payload is None:
                status_code, has_payload = 4, False
        else:
            has_payload = False
    elif obj == "file":
        fpath = args.get("path", "")
        if func == "list":
            if fpath.startswith("/www/luci-static/"):
                rel = fpath[len("/www/luci-static/"):].strip("/")
                local_dir = os.path.join(_REF_STATIC, rel.replace("/", os.sep))
                if os.path.isdir(local_dir):
                    ents = []
                    for fn in sorted(os.listdir(local_dir)):
                        fp = os.path.join(local_dir, fn)
                        ents.append({"name": fn, "type": "directory" if os.path.isdir(fp) else "file", "size": os.path.getsize(fp)})
                    payload = {"entries": ents}
                else:
                    payload = {"entries": []}
            else:
                payload = {"entries": []}
        elif func == "read":
            fmap = {
                "/proc/sys/net/netfilter/nf_conntrack_max": "file_nf_conntrack_max",
                "/proc/sys/net/netfilter/nf_conntrack_count": "file_nf_conntrack_count",
                "/etc/iproute2/rt_tables": "file_rt_tables",
            }
            if fpath in ("/etc/passwd", "/etc/group"):
                status_code, has_payload = 6, False
            elif fpath in fmap:
                payload = KHO.get_api(fmap[fpath]) or {"data": ""}
            else:
                status_code, has_payload = 4, False
        elif func == "stat":
            smap = {
                "/sbin/logread": "file_stat_logread",
                "/bin/ping6": "file_stat_ping6",
                "/bin/traceroute6": "file_stat_bin_traceroute6",
                "/lib/upgrade/platform.sh": "file_stat_platform_sh",
            }
            payload = KHO.get_api(smap.get(fpath, ""))
            if payload is None:
                status_code, has_payload = 4, False
        elif func == "exec":
            cmd = args.get("command", "")
            prms = args.get("params", [])
            if cmd in ("/etc/OneKeyCollectInfo.sh", "/usr/sbin/tcpdump_capture.sh"):
                status_code, has_payload = 8, False
            else:
                payload = _run_exec_output(cmd, prms)
        else:
            has_payload = False
    else:
        return {"jsonrpc": "2.0", "id": rid, "error": {"code": -32000, "message": "Object not found"}}

    if isinstance(payload, list) and len(payload) == 1 and isinstance(payload[0], int):
        return {"jsonrpc": "2.0", "id": rid, "result": payload}

    if not has_payload or payload is None:
        return {"jsonrpc": "2.0", "id": rid, "result": [status_code]}

    # Tren /ubus/, du lieu tra ve luon duoc ma hoa AES-256-CBC ZeroPadding theo sid[:8], sid[-8:]
    if is_ubus_gw and len(sid) >= 8:
        enc_res = aes_enc(json.dumps(payload, ensure_ascii=False), sid[:8], sid[-8:])
        return {"jsonrpc": "2.0", "id": rid, "result": [status_code, enc_res]}
    return {"jsonrpc": "2.0", "id": rid, "result": [status_code, payload]}


class F6201BHandler(BaseHTTPRequestHandler):
    def _strip_sim_prefix(self, path):
        if path == "/sim_ax3000gzv3":
            return "/", "/sim_ax3000gzv3"
        if path.startswith("/sim_ax3000gzv3/"):
            return path[len("/sim_ax3000gzv3"):] or "/", "/sim_ax3000gzv3"
        return path, ""

    def _client_key(self):
        ktv_attr = getattr(self, "_ktv_id", None)
        if ktv_attr and str(ktv_attr).strip():
            return str(ktv_attr).strip()
        hdr = (self.headers.get("X-KTV-Session-ID") or "").strip()
        if hdr:
            return hdr
        parsed = urllib.parse.urlparse(self.path)
        qs = urllib.parse.parse_qs(parsed.query)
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
                    return urllib.parse.unquote(m.group(1).strip())
        referer = self.headers.get("Referer", "")
        if referer:
            rqs = urllib.parse.parse_qs(urllib.parse.urlparse(referer).query)
            rq = (rqs.get("_ktv") or [""])[0].strip()
            if rq:
                return rq
        return "default"

    def _effective_sim_prefix(self, sim_prefix):
        if sim_prefix:
            return sim_prefix
        if getattr(self, "_ktv_id", None) is not None:
            return "/sim_ax3000gzv3"
        return ""

    def _get_all_cookie_sids(self):
        hdr = self.headers.get("Cookie", "")
        sids = []
        for part in hdr.split(";"):
            kv = part.strip().split("=", 1)
            if len(kv) == 2 and kv[0] == "sysauth_http" and kv[1].strip():
                sids.append(kv[1].strip())
        return sids

    def _get_cookie_sid(self):
        sids = self._get_all_cookie_sids()
        return sids[0] if sids else None

    def _get_session(self, client_key="default"):
        sids = self._get_all_cookie_sids()
        if not sids:
            return None, None
        now = time.time()
        with _SESS_LOCK:
            _prune_gzv3_sessions_unlocked(now)
            for sid in sids:
                sess = _PHIEN.get(sid)
                if not sess or sess.get("client_key", "default") != client_key:
                    continue
                idle_limit = max(1800, int(sess.get("timeout", 300)))
                if now - sess.get("last_seen", now) > idle_limit:
                    _PHIEN.pop(sid, None)
                    continue
                sess["last_seen"] = now
                _PHIEN.move_to_end(sid)
                return sid, sess
        return sids[0], None

    def _reset_client_session(self, client_key):
        _cs.reset_user_store(client_key)
        with _SESS_LOCK:
            to_del = [k for k, v in _PHIEN.items() if v.get("client_key", "default") == client_key]
            for k in to_del:
                _PHIEN.pop(k, None)
            prefix = f"{client_key}:"
            for k in [fk for fk in _SAI_MAT_KHAU if fk.startswith(prefix)]:
                _SAI_MAT_KHAU.pop(k, None)
                _FAIL_LAST_SEEN.pop(k, None)
            for k in [fk for fk in _KHOA_DEN if fk.startswith(prefix)]:
                _KHOA_DEN.pop(k, None)
                _FAIL_LAST_SEEN.pop(k, None)

    def _send_reset_response(self):
        self._send_json(
            {"ok": True, "message": "AX3000GZV3 session and config reset"},
            status=200,
            extra_headers=[
                ("Set-Cookie", "sysauth_http=; Path=/; Max-Age=0; SameSite=Lax; HttpOnly"),
                ("Set-Cookie", "sysauth_http=; path=/cgi-bin/luci; Max-Age=0"),
                ("Set-Cookie", "sysauth_http=; path=/cgi-bin/luci/; Max-Age=0"),
            ],
        )

    def handle(self):
        try:
            super().handle()
        except (BrokenPipeError, ConnectionAbortedError, ConnectionResetError, TimeoutError):
            pass

    def finish(self):
        try:
            super().finish()
        except (BrokenPipeError, ConnectionAbortedError, ConnectionResetError, TimeoutError):
            pass

    def _safe_write(self, data):
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionAbortedError, ConnectionResetError, TimeoutError):
            pass

    def _send_bytes(self, data, content_type, status=200, extra_headers=None):
        try:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store,max-age=0")
            if extra_headers:
                for k, v in extra_headers:
                    self.send_header(k, v)
            self.end_headers()
            self._safe_write(data)
        except (BrokenPipeError, ConnectionAbortedError, ConnectionResetError, TimeoutError):
            pass

    def _send_json(self, obj, status=200, extra_headers=None):
        raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self._send_bytes(raw, "application/json; charset=UTF-8", status=status, extra_headers=extra_headers)

    def _send_static(self, filepath):
        if not os.path.isfile(filepath):
            self.send_error(404, "Not Found")
            return
        mime, _ = mimetypes.guess_type(filepath)
        low = filepath.lower()
        if low.endswith(".js"):
            mime = "text/javascript; charset=UTF-8"
        elif low.endswith(".css"):
            mime = "text/css; charset=UTF-8"
        elif low.endswith(".svg"):
            mime = "image/svg+xml"
        elif low.endswith(".png"):
            mime = "image/png"
        elif low.endswith(".gif"):
            mime = "image/gif"
        elif low.endswith(".ico"):
            mime = "image/x-icon"
        elif not mime:
            mime = "application/octet-stream"
        data = _doc_tep(filepath, binary=True)
        try:
            self.send_response(200)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self._safe_write(data)
        except (BrokenPipeError, ConnectionAbortedError, ConnectionResetError, TimeoutError):
            pass

    def do_GET(self):
        client_key = self._client_key()
        _cs.bind_user(client_key)
        parsed = urllib.parse.urlparse(self.path)
        path, sim_prefix = self._strip_sim_prefix(parsed.path)
        sim_prefix = self._effective_sim_prefix(sim_prefix)

        if path in ("/api/reset", "/resetsession", "/sim-reset-session", "/__sim/reset"):
            self._reset_client_session(client_key)
            self._send_reset_response()
            return

        # 1. Trang goc / -> redirect meta refresh ve cgi-bin/luci/
        if path == "/":
            raw_html = _doc_tep(os.path.join(_REF_HTML, "root_slash.html"))
            data = _apply_sim_prefix_html(raw_html, sim_prefix).encode("utf-8")
            self._send_bytes(data, "text/html; charset=UTF-8")
            return

        # 2. Tai nguyen tinh /luci-static/...
        if path.startswith("/luci-static/"):
            rel = urllib.parse.unquote(path[len("/luci-static/"):]).lstrip("/\\")
            static_root = os.path.abspath(_REF_STATIC)
            target_path = os.path.abspath(os.path.join(static_root, rel))
            if not target_path.startswith(static_root + os.sep):
                self.send_error(403, "Forbidden")
                return
            self._send_static(target_path)
            return

        # 3. Public key cho dang nhap
        if path == "/cgi-bin/luci/get_pubkey":
            self._send_json({"pubkey": _SERVER_PUBKEY_PEM})
            return

        # 4. Ban dich JS
        if path.startswith("/cgi-bin/luci/admin/translations/"):
            data = _doc_tep(os.path.join(_REF_API, "translations_en.js"), binary=True)
            self._send_bytes(data, "application/javascript; charset=UTF-8")
            return

        # 5. Dang xuat
        if path == "/cgi-bin/luci/admin/logout":
            sid, _ = self._get_session(client_key)
            if sid:
                with _SESS_LOCK:
                    _PHIEN.pop(sid, None)
            self.send_response(302)
            self.send_header("Location", f"{sim_prefix}/cgi-bin/luci/")
            self.send_header("Set-Cookie", "sysauth_http=; Path=/; Max-Age=0; SameSite=Lax; HttpOnly")
            self.send_header("Set-Cookie", "sysauth_http=; path=/cgi-bin/luci; Max-Age=0")
            self.send_header("Set-Cookie", "sysauth_http=; path=/cgi-bin/luci/; Max-Age=0")
            self.end_headers()
            return

        # 6. Cay menu JSON (can dang nhap)
        if path == "/cgi-bin/luci/admin/menu":
            sid, sess = self._get_session(client_key)
            if not sess:
                self.send_error(403, "Forbidden")
                return
            self._send_json(_get_menu_json())
            return

        # 7. Cac route giao dien LuCI (/cgi-bin/luci/...)
        if path == "/cgi-bin/luci" or path == "/cgi-bin/luci/" or path.startswith("/cgi-bin/luci/"):
            qs_get = urllib.parse.parse_qs(parsed.query)
            autologin_req = qs_get.get("autologin", [""])[0] == "1"
            sid, sess = self._get_session(client_key)
            extra_autologin_headers = []
            if not sess and autologin_req:
                now = time.time()
                new_sid = secrets.token_hex(16)
                new_tok = secrets.token_hex(16)
                try:
                    idle_s = int((KHO.uci_get("luci", "sauth", "sessiontime") or {}).get("value") or 1800)
                except Exception:
                    idle_s = 1800
                with _SESS_LOCK:
                    _prune_gzv3_sessions_unlocked(now)
                    _PHIEN[new_sid] = {
                        "user": "admin",
                        "token": new_tok,
                        "client_key": client_key,
                        "created": now,
                        "last_seen": now,
                        "timeout": max(1800, idle_s),
                    }
                    _PHIEN.move_to_end(new_sid)
                    sid, sess = new_sid, dict(_PHIEN[new_sid])
                extra_autologin_headers = [
                    ("Set-Cookie", "sysauth_http=; path=/cgi-bin/luci; Max-Age=0"),
                    ("Set-Cookie", "sysauth_http=; path=/cgi-bin/luci/; Max-Age=0"),
                    ("Set-Cookie", f"sysauth_http={new_sid}; Path=/; SameSite=Lax; HttpOnly"),
                ]
                if sim_prefix:
                    extra_autologin_headers.extend([
                        ("Set-Cookie", f"sysauth_http=; path={sim_prefix}/cgi-bin/luci; Max-Age=0"),
                        ("Set-Cookie", f"sysauth_http=; path={sim_prefix}/cgi-bin/luci/; Max-Age=0"),
                    ])
            if not sess:
                fail_key = f"{client_key}:{self.client_address[0]}"
                html = _render_unauth_html(fail_key, sim_prefix=sim_prefix).encode("utf-8")
                self._send_bytes(
                    html,
                    "text/html; charset=UTF-8",
                    status=403,
                    extra_headers=[("x-luci-login-required", "yes"), ("x-frame-options", "SAMEORIGIN")]
                )
                return

            if path == "/cgi-bin/luci":
                self.send_response(302)
                for hk, hv in extra_autologin_headers:
                    self.send_header(hk, hv)
                self.send_header("Location", f"{sim_prefix}/cgi-bin/luci/")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return

            sub = path[len("/cgi-bin/luci"):].strip("/")
            rendered = _render_route_html(sub, sid, sess["token"], sim_prefix=sim_prefix)
            if rendered is None:
                self.send_error(404, "Page not found")
                return
            self._send_bytes(
                rendered.encode("utf-8"),
                "text/html; charset=UTF-8",
                status=200,
                extra_headers=[("x-frame-options", "SAMEORIGIN")] + extra_autologin_headers
            )
            return

        self.send_error(404, "Not Found")

    def do_POST(self):
        client_key = self._client_key()
        _cs.bind_user(client_key)
        parsed = urllib.parse.urlparse(self.path)
        path, sim_prefix = self._strip_sim_prefix(parsed.path)
        sim_prefix = self._effective_sim_prefix(sim_prefix)
        qs = urllib.parse.parse_qs(parsed.query)

        if path in ("/api/reset", "/resetsession", "/sim-reset-session", "/__sim/reset"):
            self._reset_client_session(client_key)
            self._send_reset_response()
            return

        try:
            length = max(0, int(self.headers.get("Content-Length", 0)))
        except (TypeError, ValueError):
            length = 0

        if path == "/cgi-bin/cgi-upload":
            head_len = min(length, 65536)
            head_bytes = self.rfile.read(head_len) if head_len > 0 else b""
            rem = length - len(head_bytes)
            while rem > 0:
                chunk = self.rfile.read(min(rem, 65536))
                if not chunk:
                    break
                rem -= len(chunk)
            m_sid = re.search(rb'name="sessionid"\r?\n\r?\n([0-9a-fA-F]{32})', head_bytes)
            sid = (m_sid.group(1).decode("ascii") if m_sid else None) or self._get_cookie_sid()
            with _SESS_LOCK:
                sess = _PHIEN.get(sid) if sid else None
                if sess and sess.get("client_key", "default") != client_key:
                    sess = None
            if not sess:
                self._send_json({"failure": 1, "message": "Access denied"}, status=403)
                return
            self._send_json({"failure": 1, "message": "Upload is disabled in offline simulator mode."}, status=200)
            return

        body = self.rfile.read(length) if length > 0 else b""

        # 1. JSON-RPC 2.0 /ubus/ va /cgi-bin/luci/admin/ubus
        if path.startswith("/ubus") or path.startswith("/cgi-bin/luci/admin/ubus"):
            is_ubus_gw = path.startswith("/ubus")
            try:
                req_json = json.loads(body.decode("utf-8"))
            except Exception:
                self._send_json({"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}})
                return

            if isinstance(req_json, list):
                res = [_xu_ly_rpc_call(it, is_ubus_gw=is_ubus_gw, client_key=client_key) for it in req_json]
            elif isinstance(req_json, dict):
                res = _xu_ly_rpc_call(req_json, is_ubus_gw=is_ubus_gw, client_key=client_key)
            else:
                res = {"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": "Invalid Request"}}

            self._send_json(res)
            return

        # 2. LuCI UCI save/apply helpers
        if path.startswith("/cgi-bin/luci/admin/uci/"):
            sid_q = qs.get("sid", [None])[0]
            sid_c = self._get_cookie_sid()
            sid = sid_q or sid_c
            with _SESS_LOCK:
                sess = _PHIEN.get(sid) if sid else None
                if sess and sess.get("client_key", "default") != client_key:
                    sess = None
            if not sess:
                self.send_error(403, "Forbidden")
                return
            _cs.bind_user(sess.get("client_key") or client_key)

            action = path.split("/")[-1]
            if action == "apply_rollback":
                changes = KHO.uci_changes().get("changes", {})
                if changes:
                    self._send_json({"token": sess["token"]}, status=200)
                else:
                    self.send_response(204)
                    self.end_headers()
                return
            elif action == "apply_unchecked":
                KHO.uci_apply()
                self.send_response(204)
                self.end_headers()
                return
            elif action == "confirm":
                KHO.uci_apply()
                self._send_json({}, status=200)
                return
            elif action == "revert":
                KHO.uci_revert()
                self._send_json({}, status=200)
                return

        # 2b. LuCI CGI helpers: /cgi-bin/cgi-exec, /cgi-bin/cgi-backup, /cgi-bin/cgi-download
        if path in ("/cgi-bin/cgi-exec", "/cgi-bin/cgi-backup", "/cgi-bin/cgi-download"):
            params = urllib.parse.parse_qs(body.decode("utf-8", errors="ignore"))
            sid = params.get("sessionid", [None])[0] or self._get_cookie_sid()
            with _SESS_LOCK:
                sess = _PHIEN.get(sid) if sid else None
                if sess and sess.get("client_key", "default") != client_key:
                    sess = None
            if not sess:
                self.send_error(403, "Forbidden")
                return
            _cs.bind_user(sess.get("client_key") or client_key)

            if path == "/cgi-bin/cgi-exec":
                cmd_raw = params.get("command", [""])[0]
                try:
                    parts = shlex.split(cmd_raw)
                except Exception:
                    parts = cmd_raw.split()
                cmd_bin = parts[0] if parts else ""
                cmd_args = parts[1:] if len(parts) > 1 else []
                res = _run_exec_output(cmd_bin, cmd_args)
                out_bytes = (res.get("stdout") or "").encode("utf-8")
                self._send_bytes(out_bytes, "text/plain; charset=UTF-8", status=200)
                return

            if path == "/cgi-bin/cgi-backup":
                bfile = os.path.join(_REF_BACKUP, "backup_real.tar.gz")
                if not os.path.isfile(bfile):
                    self.send_error(404, "Backup archive not found")
                    return
                data = _doc_tep(bfile, binary=True)
                self._send_bytes(
                    data,
                    "application/x-targz",
                    status=200,
                    extra_headers=[("Content-Disposition", 'attachment; filename="backup-OpenWrt-2026-02-10.tar.gz"')],
                )
                return

            if path == "/cgi-bin/cgi-download":
                req_path = params.get("path", [""])[0]
                req_fn = params.get("filename", ["download.bin"])[0]
                if req_path == "/var/AX3000GZV2_User_Manual.pdf":
                    pfile = os.path.join(_REF_BACKUP, "AX3000GZV2_User_Manual.pdf")
                    if os.path.isfile(pfile):
                        data = _doc_tep(pfile, binary=True)
                        self._send_bytes(
                            data,
                            "application/octet-stream",
                            status=200,
                            extra_headers=[("Content-Disposition", f'attachment; filename="{req_fn}"')],
                        )
                        return
                self.send_error(404, "File not found")
                return

        # 3. Dang nhap POST /cgi-bin/luci/ (hoac bat ky sub-route nao dang hien form dang nhap)
        if path == "/cgi-bin/luci" or path.startswith("/cgi-bin/luci/"):
            params = urllib.parse.parse_qs(body.decode("utf-8", errors="ignore"))
            user = params.get("luci_username", [""])[0].strip()
            raw_pwd = params.get("luci_password", [""])[0]
            client_ip = self.client_address[0]
            fail_key = f"{client_key}:{client_ip}"
            now = time.time()

            with _SESS_LOCK:
                lock_until = _KHOA_DEN.get(fail_key, 0)
                if lock_until > now:
                    html = _render_unauth_html(fail_key, sim_prefix=sim_prefix).encode("utf-8")
                    self._send_bytes(html, "text/html; charset=UTF-8", status=403, extra_headers=[("x-luci-login-required", "yes")])
                    return

            decrypted = rsa_decrypt_b64(raw_pwd)
            plain_pwd = decrypted if decrypted is not None else raw_pwd
            expected = KHO.lay_mat_khau(user)

            if expected is not None and plain_pwd == expected:
                new_sid = secrets.token_hex(16)
                new_tok = secrets.token_hex(16)
                try:
                    idle_s = int((KHO.uci_get("luci", "sauth", "sessiontime") or {}).get("value") or 1800)
                except Exception:
                    idle_s = 1800
                with _SESS_LOCK:
                    _prune_gzv3_sessions_unlocked(now)
                    _PHIEN[new_sid] = {
                        "user": user,
                        "token": new_tok,
                        "client_key": client_key,
                        "created": now,
                        "last_seen": now,
                        "timeout": max(1800, idle_s),
                    }
                    _PHIEN.move_to_end(new_sid)
                    _SAI_MAT_KHAU.pop(fail_key, None)
                    _KHOA_DEN.pop(fail_key, None)
                    _FAIL_LAST_SEEN.pop(fail_key, None)
                sub_clean = path[len("/cgi-bin/luci"):].strip("/")
                if sub_clean and not sub_clean.endswith("/logout") and os.path.exists(os.path.join(_REF_ROUTES, sub_clean.replace("/", "__") + ".html")):
                    redirect_loc = f"{sim_prefix}/cgi-bin/luci/{sub_clean}"
                else:
                    redirect_loc = f"{sim_prefix}/cgi-bin/luci/"
                self.send_response(302)
                self.send_header("Set-Cookie", "sysauth_http=; path=/cgi-bin/luci; Max-Age=0")
                self.send_header("Set-Cookie", "sysauth_http=; path=/cgi-bin/luci/; Max-Age=0")
                if sim_prefix:
                    self.send_header("Set-Cookie", f"sysauth_http=; path={sim_prefix}/cgi-bin/luci; Max-Age=0")
                    self.send_header("Set-Cookie", f"sysauth_http=; path={sim_prefix}/cgi-bin/luci/; Max-Age=0")
                self.send_header("Set-Cookie", f"sysauth_http={new_sid}; Path=/; SameSite=Lax; HttpOnly")
                self.send_header("Location", redirect_loc)
                self.send_header("Content-Length", "0")
                self.end_headers()
                return

            with _SESS_LOCK:
                _prune_gzv3_sessions_unlocked(now)
                cnt = _SAI_MAT_KHAU.get(fail_key, 0) + 1
                _SAI_MAT_KHAU[fail_key] = cnt
                _SAI_MAT_KHAU.move_to_end(fail_key)
                _FAIL_LAST_SEEN[fail_key] = now
                if cnt >= 5:
                    _KHOA_DEN[fail_key] = now + 60
                    _KHOA_DEN.move_to_end(fail_key)
            html = _render_unauth_html(fail_key, sim_prefix=sim_prefix).encode("utf-8")
            self._send_bytes(html, "text/html; charset=UTF-8", status=403, extra_headers=[("x-luci-login-required", "yes")])
            return

        self.send_error(404, "Endpoint Not Found")

    def log_message(self, format, *args):
        pass


H = F6201BHandler


def _tao_server(port):
    class _ExclusiveHTTPServer(ThreadingHTTPServer):
        allow_reuse_address = False

    return _ExclusiveHTTPServer(("0.0.0.0", port), F6201BHandler)


def main():
    print("=" * 68)
    print("  MAY CHU GIA LAP -- ONT AX3000GZV3 (ZTE F6201B)")
    print("  Firmware: V9.3.50P10N4C | Hardware: V9.3.15 | OpenWrt LuCI")
    print(f"  Mo trinh duyet: http://localhost:{CONG}/cgi-bin/luci/")
    print(f"  Tai khoan     : admin / {KHO.lay_mat_khau('admin')}")
    print("=" * 68)
    try:
        srv = _tao_server(CONG)
    except OSError as e:
        print(f"LOI: Cong {CONG} dang duoc tien trinh khac su dung ({e}). Hay tat ban cu truoc khi mo moi!")
        sys.exit(1)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nDa dung may chu.")


if __name__ == "__main__":
    main()
