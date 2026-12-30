#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Master Server (Port 8080) cho Hệ thống giả lập mạng FPT.
Đóng vai trò điều hướng (Dispatcher) các request tới đúng server con
và proxy /api/* sang PHP nội bộ — toàn bộ chạy trên 1 cổng duy nhất (8080).
"""
import atexit
import base64
import hashlib
import hmac
import importlib
import os
import posixpath
import re
import secrets
import signal
import sys
import tempfile
import threading
import time
import webbrowser
import socket
import shutil
import subprocess
import http.client
import ipaddress
import gzip
import io
from collections import OrderedDict
from collections.abc import Mapping
from concurrent.futures import ThreadPoolExecutor
from email.utils import parsedate_to_datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlparse

try:
    threading.stack_size(524288)
except (RuntimeError, ValueError):
    pass

# Guardian: monitor Neon storage + cleanup sessions + giữ Render alive
try:
    import db_guardian  # noqa: E402
except ImportError:
    db_guardian = None

import json as _json_mod
try:
    import mesh_sync_adapter
except ImportError:
    mesh_sync_adapter = None

def _sanitize_ktv_id_fallback(raw_id: str) -> str:
    if mesh_sync_adapter and hasattr(mesh_sync_adapter, 'sanitize_base_ktv_id'):
        return mesh_sync_adapter.sanitize_base_ktv_id(raw_id)
    cleaned = re.sub(r'[^A-Za-z0-9_-]', '', str(raw_id or ''))
    return cleaned[:64] or 'default'


def _normalize_client_ip(raw_ip: str) -> str:
    """Normalize IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1 -> 127.0.0.1)."""
    text = str(raw_ip or '').strip()
    if not text:
        return ''
    try:
        ip_obj = ipaddress.ip_address(text)
        if isinstance(ip_obj, ipaddress.IPv6Address) and ip_obj.ipv4_mapped is not None:
            return str(ip_obj.ipv4_mapped)
        return str(ip_obj)
    except ValueError:
        return text


def _is_loopback_client_ip(raw_ip: str) -> bool:
    """Return True when the normalized client IP is loopback/local."""
    norm = _normalize_client_ip(raw_ip)
    if norm in ('127.0.0.1', '::1', 'localhost', ''):
        return True
    try:
        return bool(ipaddress.ip_address(norm).is_loopback)
    except ValueError:
        return False

def _log_dispatcher_event(level: str, event: str, **fields):
    """Emit structured 1-line JSON diagnostics for anomalies without noisy access logs."""
    try:
        record = {'level': level, 'event': event, 'ts': int(time.time())}
        for k, v in fields.items():
            if v is not None and v != '':
                record[k] = str(v)[:200] if isinstance(v, str) else v
        sys.stderr.write(_json_mod.dumps(record, ensure_ascii=False) + '\n')
        sys.stderr.flush()
    except Exception:
        pass


_MESH_NODE_PREFIX_RE = re.compile(r'^/mesh-node/([A-Za-z0-9_-]{1,64})(?:/(.*)|$)$')
_MESH_NODE_REF_RE = re.compile(r'/mesh-node/([A-Za-z0-9_-]{1,64})(?:/(sim_[A-Za-z0-9_]+)(?=/|\?|$))?')


def _build_mesh_node_shim(node_id: str, sim_id: str) -> bytes:
    """Build lightweight iframe shim keeping paths/saves scoped to /mesh-node/<node_id>/<sim_id>."""
    nid_js = _json_mod.dumps(node_id)
    sid_js = _json_mod.dumps(sim_id)
    script = (
        f'<script data-fpt-mesh-node="1">(function(){{'
        f'var N={nid_js},S={sid_js},P="/mesh-node/"+N+"/"+S;'
        f'var K=(function(){{try{{var q=new URLSearchParams(location.search).get("_ktv");if(q)return q;return (window.sessionStorage&&sessionStorage.getItem("ktv_client_id"))||"";}}catch(_){{return "";}}}})();window.__FPT_MESH_NODE_ID=N;window.__FPT_SIM_ID=S;if(K)window.__FPT_KTV_ID=K;'
        f'function rw(u){{'
        f'if(typeof u!=="string")return u;'
        f'if(!u||u[0]==="#"||/^(?:https?:|javascript:|data:|mailto:|blob:)/i.test(u)){{'
        f'if(u.indexOf(location.origin)===0){{u=u.slice(location.origin.length);}}else{{return u;}}}}'
        f'if(u.indexOf("/mesh-node/"+N+"/")===0||u==="/mesh-node/"+N)return u;'
        f'if(u.indexOf("/"+S+"/")===0||u==="/"+S||u.indexOf("/"+S+"?")===0)return "/mesh-node/"+N+u;'
        f'if(u[0]==="/"){{if(u.indexOf("/api/mesh-lab")===0)return u;return P+u;}}'
        f'return u;}}'
        f'function notifySave(url){{'
        f'try{{var msg={{type:"fpt_mesh_fw_saved",nodeId:N,simId:S,url:String(url||""),ts:Date.now()}};'
        f'var w=window,d=0;while(w&&w.parent&&w.parent!==w&&d<8){{w=w.parent;d++;try{{w.postMessage(msg,window.location.origin);}}catch(_p){{}}}}}}catch(_e){{}}}}'


        f'function isCfgWrite(method,url,bodyStr){{'
        f'var m=String(method||"GET").toUpperCase(),u=String(url||""),b=String(bodyStr||"");'
        f'if(m!=="POST"&&m!=="PUT"&&m!=="PATCH")return false;'
        f'if(/login|logout|session_status/i.test(u))return false;'
        f'if(/\\/ubus/i.test(u)){{if(!b)return false;return /(?:lan_set|wifi_set|wifiadv_set|wan_set|portfwd_set|dmz_set|upnpd_set|firewall_set|dhcp_reservation_set|parentctrl_set|websitefilter_set|webagent_set_|wlanMeshSet|wlanBasicSet|setWanCfg|setLanCfg|\\.set"|"network\\.wireless\\.easymesh"\\s*,\\s*"set"|"data_repo\\.cigext"\\s*,\\s*"set"|"uci"\\s*,\\s*"(?:set|apply|confirm)"|commit|apply|save)/i.test(b);}}'
        f'return /_type=menuData|_type=hiddenData|\\/cgi-bin\\/|\\/api\\/|GponForm|\\.cgi|sim-state|live-sync/i.test(u);}}'
        f'if(!window.__FPT_PATCHED_NET){{window.__FPT_PATCHED_NET=1;if(window.fetch){{var _of=window.fetch;window.fetch=function(input,init){{'
        f'var u=(typeof input==="string")?input:(input&&input.url)||"";var ru=rw(u);'
        f'var opts=init?Object.assign({{}},init):{{}};'
        f'try{{var h=new Headers(opts.headers||(input&&input.headers)||{{}});h.set("X-Mesh-Node-ID",N);if(K&&typeof ru==="string"&&ru[0]==="/"&&!h.has("X-KTV-Session-ID"))h.set("X-KTV-Session-ID",K);opts.headers=h;}}catch(_){{}}'
        f'var m=(opts.method||(input&&input.method)||"GET");var b=opts.body||"";'
        f'var arg=(typeof input==="string")?ru:(new Request(ru,input));'
        f'var p=_of.call(this,arg,opts);'
        f'if(isCfgWrite(m,ru,b)){{p.then(function(r){{if(r&&r.ok)notifySave(ru);}}).catch(function(){{}});}}'
        f'return p;}};}}'
        f'if(window.XMLHttpRequest){{'
        f'var X=window.XMLHttpRequest.prototype,_oo=X.open,_os=X.send,_oh=X.setRequestHeader;'
        f'X.open=function(m,u){{this.__fptM=m;this.__fptU=rw(String(u||""));'
        f'var args=Array.prototype.slice.call(arguments);args[1]=this.__fptU;return _oo.apply(this,args);}};'
        f'X.send=function(b){{var self=this;if(!self.__fptHdrDone){{self.__fptHdrDone=1;try{{_oh.call(this,"X-Mesh-Node-ID",N);if(K&&typeof self.__fptU==="string"&&self.__fptU[0]==="/")_oh.call(this,"X-KTV-Session-ID",K);}}catch(_){{}}}}'
        f'if(isCfgWrite(self.__fptM,self.__fptU,typeof b==="string"?b:"")){{this.addEventListener("loadend",function(){{'
        f'if(self.status>=200&&self.status<400)notifySave(self.__fptU);}});}}'
        f'return _os.apply(this,arguments);}};}}}}'
        f'function patchLuciEnv(){{if(window.L&&window.L.env){{try{{["media","resource","scriptname","ubuspath","base_url"].forEach(function(k){{if(typeof L.env[k]==="string"&&L.env[k][0]==="/")L.env[k]=rw(L.env[k]);}});}}catch(_le){{}}}}}}'
        f'function fixDom(root){{patchLuciEnv();'
        f'var scope=(root&&root.querySelectorAll)?root:document;'
        f'var els=scope.querySelectorAll("frame[src],iframe[src],form[action],a[href],script[src],link[href],img[src]");'
        f'for(var i=0;i<els.length;i++){{var el=els[i];'
        f'var attr=el.hasAttribute("src")?"src":(el.hasAttribute("action")?"action":"href");'
        f'var v=el.getAttribute(attr);if(!v||v[0]!=="/")continue;'
        f'var nv=rw(v);if(nv!==v)el.setAttribute(attr,nv);}}'
        f'}}'
        f'if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",function(){{fixDom(document);}});else fixDom(document);'
        f'if(typeof MutationObserver!=="undefined"){{try{{var _mo=new MutationObserver(function(muts){{patchLuciEnv();for(var i=0;i<muts.length;i++){{var ad=muts[i].addedNodes;for(var j=0;j<ad.length;j++){{if(ad[j]&&ad[j].nodeType===1)fixDom(ad[j]);}}}}}});_mo.observe(document.documentElement||document,{{childList:true,subtree:true}});}}catch(_me){{}}}}'
        f'document.addEventListener("submit",function(ev){{'
        f'var f=ev.target;if(!f||!f.tagName)return;'
        f'var act=f.getAttribute("action");if(act&&act[0]==="/")f.setAttribute("action",rw(act));'
        f'var m=(f.getAttribute("method")||"GET").toUpperCase();'
        f'if(m==="POST"&&!/login|wlogin/i.test(act||location.pathname))setTimeout(function(){{notifySave(act||location.pathname);}},350);'
        f'}},true);'
        f'if(window.HTMLFormElement&&HTMLFormElement.prototype&&!HTMLFormElement.prototype.__fptSubHook){{var _ofs=HTMLFormElement.prototype.submit;HTMLFormElement.prototype.__fptSubHook=1;HTMLFormElement.prototype.submit=function(){{try{{var a=this.getAttribute("action");if(a&&a[0]==="/")this.setAttribute("action",rw(a));}}catch(_s){{}}return _ofs.apply(this,arguments);}};}}'
        f'if(location.search&&location.search.indexOf("save_success=1")!==-1){{notifySave(location.pathname+location.search);if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",function(){{notifySave(location.pathname+location.search);}});}}'
        f'}})();</script>'
    )
    return script.encode('utf-8')


_MESH_NODE_HTML_ATTR_RE = re.compile(
    rb'(?<![A-Za-z0-9_.-])((?:src|href|action)\s*=\s*)(["\'])(/[^"\']*)\2',
    re.IGNORECASE,
)


def _inject_mesh_node_shim(html_bytes: bytes, node_id: str, sim_id: str) -> bytes:
    if not html_bytes or b'data-fpt-mesh-node="1"' in html_bytes:
        return html_bytes
    sim_b = sim_id.encode('ascii')
    nid_b = node_id.encode('ascii')
    prefix_b = b'/mesh-node/' + nid_b + b'/' + sim_b + b'/'
    esc_prefix_b = b'\\/mesh-node\\/' + nid_b + b'\\/' + sim_b + b'\\/'
    # Keep both normal '/' and JSON-escaped '\/' sim paths under /mesh-node/<node_id>/<sim_id>/
    html_bytes = re.sub(
        rb'(?<!/mesh-node/' + re.escape(nid_b) + rb')/' + re.escape(sim_b) + rb'/',
        prefix_b,
        html_bytes,
    )
    html_bytes = re.sub(
        rb'(?<!\\/mesh-node\\/' + re.escape(nid_b) + rb')\\/' + re.escape(sim_b) + rb'\\/',
        esc_prefix_b,
        html_bytes,
    )
    html_bytes = re.sub(
        rb'(?<!/mesh-node/' + re.escape(nid_b) + rb')(?<!\\/mesh-node\\/' + re.escape(nid_b) + rb')\\/' + re.escape(sim_b) + rb'/',
        b'\\/mesh-node\\/' + nid_b + b'/' + sim_b + b'/',
        html_bytes,
    )

    def _rewrite_html_attr(match: re.Match[bytes]) -> bytes:
        attr_eq = match.group(1)
        quote = match.group(2)
        url_val = match.group(3)
        if url_val.startswith(b'//'):
            return match.group(0)
        if (
            url_val == b'/mesh-node'
            or url_val.startswith(b'/mesh-node/')
            or url_val == b'/api/mesh-lab'
            or url_val.startswith(b'/api/mesh-lab/')
            or url_val == b'/api/index.php'
            or url_val.startswith(b'/api/index.php/')
        ):
            return match.group(0)
        if (
            url_val == b'/' + sim_b
            or url_val.startswith(b'/' + sim_b + b'/')
            or url_val.startswith(b'/' + sim_b + b'?')
        ):
            return attr_eq + quote + b'/mesh-node/' + nid_b + url_val + quote
        return attr_eq + quote + prefix_b + url_val.lstrip(b'/') + quote

    # Rewrite root-relative src/href/action BEFORE browser HTML preload scanner caches bare '/<asset>' across sims.
    html_bytes = _MESH_NODE_HTML_ATTR_RE.sub(_rewrite_html_attr, html_bytes)
    shim = _build_mesh_node_shim(node_id, sim_id)
    lower = html_bytes.lower()
    m_head = re.search(br'<head(?:\s[^>]*)?>', lower)
    if m_head:
        pos = m_head.end()
        return html_bytes[:pos] + shim + html_bytes[pos:]
    m_fs = re.search(br'<(?:frameset|body)(?:\s[^>]*)?>', lower)
    if m_fs:
        pos = m_fs.start()
        return html_bytes[:pos] + shim + html_bytes[pos:]
    return shim + html_bytes

# Reconfigure stdout cho UTF-8 trên Windows
if hasattr(sys.stdout, 'reconfigure'):
    try:
        sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    except Exception:
        pass

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DASHBOARD_DIR = os.path.join(BASE_DIR, 'dashboard-authen')
os.chdir(BASE_DIR)

def load_env():
    """Doc file .env o thu muc goc va nap vao os.environ neu chua co."""
    env_path = os.path.join(BASE_DIR, '.env')
    if os.path.isfile(env_path):
        try:
            with open(env_path, 'r', encoding='utf-8', errors='ignore') as f:
                for line in f:
                    line = line.strip()
                    if not line or line.startswith('#') or '=' not in line:
                        continue
                    k, v = line.split('=', 1)
                    k = k.strip()
                    v = v.strip()
                    if v.startswith(("'", '"')) and len(v) >= 2 and v[0] == v[-1]:
                        v = v[1:-1].strip()
                    else:
                        v = v.split('#', 1)[0].strip().strip("'").strip('"')
                    if k and k not in os.environ:
                        os.environ[k] = v
        except Exception:
            pass

load_env()

PORT = int(os.environ.get('PORT', '8080'))
API_PORT = int(os.environ.get('API_PORT', '8082'))
DJANGO_PORT = int(os.environ.get('DJANGO_PORT', '8083'))
try:
    API_PROXY_TIMEOUT_SECONDS = int(os.environ.get('API_PROXY_TIMEOUT_SECONDS', '25'))
except ValueError:
    API_PROXY_TIMEOUT_SECONDS = 25
API_PROXY_TIMEOUT_SECONDS = max(10, min(API_PROXY_TIMEOUT_SECONDS, 300))
API_EXPORT_PROXY_TIMEOUT_SECONDS = max(API_PROXY_TIMEOUT_SECONDS, 95)

try:
    DISPATCHER_SOCKET_TIMEOUT = max(5, min(int(os.environ.get('DISPATCHER_SOCKET_TIMEOUT', '15') or '15'), 120))
except ValueError:
    DISPATCHER_SOCKET_TIMEOUT = 15
try:
    DISPATCHER_KEEPALIVE_IDLE_TIMEOUT = max(1.0, min(float(os.environ.get('DISPATCHER_KEEPALIVE_IDLE_TIMEOUT', '3.0') or '3.0'), 15.0))
except ValueError:
    DISPATCHER_KEEPALIVE_IDLE_TIMEOUT = 3.0

# Registry các simulator theo cơ chế nạp lười (lazy-import) khi có request thực tế,
# giúp giảm thời gian boot và tiết kiệm hàng chục MB RAM trên Render Free (512 MB).
_SIM_SPECS = {
    'sim_ac1000f': ('ac1000f', 'simulators.sim_ac1000f.server2', 'H'),
    # AX3000CV2 firmware 0.5.3 (fw_053/)
    'sim_ax3000c': ('ax3000c', 'simulators.sim_ax3000c.server_fw053', 'Handler'),
    'sim_ax3000gz': ('ax3000gz', 'simulators.sim_ax3000gz.server', 'H'),
    'sim_ax3000gz_v2': ('ax3000gz_v2', 'simulators.ax3000gz_v2.src.server', 'Handler'),
    'sim_ax3000hv2': ('ax3000hv2', 'simulators.sim_ax3000hv2.server2', 'H'),
    'sim_ax3000s': ('ax3000s', 'simulators.sim_ax3000s.server', 'H'),
    'sim_be12000': ('be12000', 'simulators.sim_be12000.src.server', 'Handler'),
    'sim_be15000': ('be15000', 'simulators.sim_be15000.server', 'H'),
    'sim_ac1000HI': ('ac1000HI', 'simulators.sim_ac1000HI.src.server', 'H'),
    'sim_vigor2927': ('vigor2927', 'simulators.sim_vigor2927.src.server', 'H'),
    'sim_be6500c': ('be6500c', 'simulators.sim_ONT_be6500c.src.server', 'H'),
    'sim_ONT_be6500c': ('ONT_be6500c', 'simulators.ont_be6500c.src.server', 'H'),
    'sim_mikrotik_hexs': ('mikrotik_hexs', 'simulators.mikrotik_hexs.src.server', 'H'),
    'sim_ac1000cv2': ('ac1000cv2', 'simulators.ac1000cv2.src.server', 'H'),
    'sim_ac1000z': ('ac1000z', 'simulators.ac1000z.src.server', 'RouterHandler'),
    'sim_ax1800gz': ('ax1800gz', 'simulators.ax1800gz.src.server', 'ZteF6600Handler'),
    'sim_ax3000s_ap': ('ax3000s_ap', 'simulators.ax3000s_ap.src.server', 'AX3000SHandler'),
    'sim_ax3000gzv3': ('ax3000gzv3', 'simulators.ax3000gzv3.src.server', 'F6201BHandler'),
}
_SIM_ALIAS_TO_ID = {spec[0]: sim_id for sim_id, spec in _SIM_SPECS.items()}
_SIM_IMPORT_LOCK = threading.RLock()
_LOADED_SIM_MODULES = {}

# Runtime session-cap elevation for 3,000+ CCU without mutating immutable simulators/ sources.
# Each entry maps sim_id -> list of (target_module_path_or_None_for_server_mod, attr_name, env_keys, floor).
_SIM_SESSION_CAP_SPECS = {
    'sim_ax1800gz': (
        ('simulators.ax1800gz.src.config_store', '_MAX_KTV_SESSIONS', ('FTC_AX1800GZ_MAX_KTV_SESSIONS', 'FTC_SIM_MAX_SESSIONS', 'FTC_SIM_LIGHT_MAX_SESSIONS'), 3500),
        (None, '_MAX_NONCE_ENTRIES', ('FTC_AX1800GZ_MAX_NONCE_ENTRIES', 'FTC_SIM_LIGHT_MAX_SESSIONS', 'FTC_SIM_MAX_SESSIONS'), 5000),
    ),
    'sim_ax3000gz_v2': (
        (None, '_MAX_SESSIONS', ('FTC_AX3000GZ_V2_MAX_SESSIONS', 'FTC_SIM_LIGHT_MAX_SESSIONS', 'FTC_SIM_MAX_SESSIONS'), 2000),
    ),
    'sim_ax3000s_ap': (
        (None, '_MAX_SESSIONS', ('FTC_AX3000S_AP_MAX_SESSIONS', 'FTC_SIM_LIGHT_MAX_SESSIONS', 'FTC_SIM_MAX_SESSIONS'), 2000),
    ),
    'sim_ONT_be6500c': (
        ('simulators.ont_be6500c.src.config_store', '_MAX_USER_CACHES', ('FTC_BE6500C_MAX_USER_CACHES', 'FTC_SIM_LIGHT_MAX_SESSIONS', 'FTC_SIM_MAX_SESSIONS'), 2500),
    ),
    'sim_be6500c': (
        ('simulators.sim_ONT_be6500c.src.config_store', '_MAX_USER_CACHES', ('FTC_BE6500C_MAX_USER_CACHES', 'FTC_SIM_LIGHT_MAX_SESSIONS', 'FTC_SIM_MAX_SESSIONS'), 2500),
    ),
    'sim_be12000': (
        (None, '_MAX_USER_SIMS', ('FTC_BE12000_MAX_USER_SIMS', 'FTC_SIM_MAX_SESSIONS', 'FTC_SIM_LIGHT_MAX_SESSIONS'), 2500),
    ),
}


def _resolve_sim_cap_env(env_keys: tuple[str, ...], floor: int) -> int:
    for key in env_keys:
        raw = os.environ.get(key)
        if raw is None or not str(raw).strip():
            continue
        try:
            val = int(str(raw).strip())
            if val > 0:
                return max(floor, val)
        except ValueError:
            continue
    return floor


def _apply_simulator_session_caps(sim_id: str, mod) -> None:
    specs = _SIM_SESSION_CAP_SPECS.get(sim_id)
    if not specs:
        return
    for target_mod_name, attr_name, env_keys, floor in specs:
        desired = _resolve_sim_cap_env(env_keys, floor)
        targets = []
        if target_mod_name is None:
            targets.append(mod)
        else:
            loaded = sys.modules.get(target_mod_name)
            if loaded is not None:
                targets.append(loaded)
            mod_cs = getattr(mod, 'config_store', None)
            if mod_cs is not None and mod_cs not in targets:
                targets.append(mod_cs)
            if not targets:
                try:
                    targets.append(importlib.import_module(target_mod_name))
                except Exception:
                    pass
        for t in targets:
            if hasattr(t, attr_name):
                try:
                    current = int(getattr(t, attr_name) or 0)
                except (TypeError, ValueError):
                    current = 0
                if desired > current:
                    setattr(t, attr_name, desired)


def _load_sim_module(sim_id: str):
    cached = _LOADED_SIM_MODULES.get(sim_id)
    if cached is not None:
        return cached
    spec = _SIM_SPECS.get(sim_id)
    if spec is None:
        raise KeyError(sim_id)
    alias, module_path, _ = spec
    with _SIM_IMPORT_LOCK:
        cached = _LOADED_SIM_MODULES.get(sim_id)
        if cached is not None:
            return cached
        orig_argv = sys.argv[:]
        try:
            if len(sys.argv) > 1 and not sys.argv[1].isdigit():
                sys.argv = [sys.argv[0]]
            mod = importlib.import_module(module_path)
        finally:
            sys.argv = orig_argv
        _apply_simulator_session_caps(sim_id, mod)
        _LOADED_SIM_MODULES[sim_id] = mod
        globals()[alias] = mod
        return mod


class _LazySimModules(Mapping):
    def __getitem__(self, key):
        return _load_sim_module(key)

    def __contains__(self, key):
        return key in _SIM_SPECS

    def __iter__(self):
        return iter(_SIM_SPECS)

    def __len__(self):
        return len(_SIM_SPECS)

    def keys(self):
        return _SIM_SPECS.keys()


class _LazySimHandlers(Mapping):
    def __getitem__(self, key):
        spec = _SIM_SPECS.get(key)
        if spec is None:
            raise KeyError(key)
        mod = _load_sim_module(key)
        return getattr(mod, spec[2])

    def __contains__(self, key):
        return key in _SIM_SPECS

    def __iter__(self):
        return iter(_SIM_SPECS)

    def __len__(self):
        return len(_SIM_SPECS)

    def keys(self):
        return _SIM_SPECS.keys()


def __getattr__(name: str):
    sim_id = _SIM_ALIAS_TO_ID.get(name)
    if sim_id is not None:
        return _load_sim_module(sim_id)
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")


# Mapping từ device id sang module & class Handler (nạp theo nhu cầu)
SIM_MODULES = _LazySimModules()
SIM_HANDLERS = _LazySimHandlers()

# File/thư mục Portal luôn do Portal phục vụ (chống bị 'cướp' bởi Referer/Cookie)
PORTAL_PATHS = {'/', '/index.html', '/styles.css', '/app.js', '/data.js', '/portal.html',
                '/personal-dashboard.html', '/mesh-lab.html',
                '/favicon.ico', '/login', '/login/index.html', '/api',
                '/dashboard', '/dashboard/', '/dashboard-authen', '/dashboard-authen/',
                '/admin', '/admin/', '/templates/Mau_Import_KTV.xlsx',
                '/templates/Mau_Import_DanhBa_AdminCN.xlsx'}
PORTAL_PREFIXES = ('/devices/', '/assets/', '/login/', '/api/',
                   '/dashboard/', '/dashboard-authen/', '/admin/', '/admin-static/', '/js/mesh-lab/')

PUBLIC_ROOT_FILES = {
    '/index.html', '/portal.html', '/personal-dashboard.html', '/mesh-lab.html', '/styles.css', '/app.js', '/data.js', '/favicon.ico',
    '/templates/Mau_Import_KTV.xlsx',
    '/templates/Mau_Import_DanhBa_AdminCN.xlsx'
}
DOWNLOADABLE_ROOT_FILES = {
    '/templates/Mau_Import_KTV.xlsx': 'Mau_Import_KTV.xlsx',
    '/templates/Mau_Import_DanhBa_AdminCN.xlsx': 'Mau_Import_DanhBa_AdminCN.xlsx',
}
PUBLIC_ROOT_PREFIXES = ('/devices/', '/assets/', '/login/', '/js/mesh-lab/')
DASHBOARD_PUBLIC_PATHS = {
    '/', '/index.html', '/css/styles.css', '/css/dashboard-professional.css',
    '/js/app.js', '/js/system_monitor.js'
}
HTML_DOCUMENT_PATHS = {
    '/', '/index.html', '/portal.html', '/personal-dashboard.html', '/mesh-lab.html',
    '/login/index.html', '/dashboard/', '/dashboard/index.html',
}
SENSITIVE_EXTENSIONS = {
    '.env', '.ini', '.log', '.lock', '.md', '.php', '.py', '.pyc', '.sql',
    '.toml', '.yaml', '.yml', '.sh', '.ps1', '.bat', '.cmd'
}
SENSITIVE_BASENAMES = {
    '.dockerignore', '.env', '.env.example', '.gitattributes', '.gitignore',
    'dockerfile', 'composer.json', 'composer.lock', 'docker-compose.yml',
    'requirements.txt'
}
API_GZIP_MIN_BYTES = 1024
API_GZIP_CONTENT_TYPES = {
    'application/javascript',
    'application/json',
    'application/problem+json',
    'application/xml',
    'image/svg+xml',
}
STATIC_GZIP_EXTENSIONS = {'.html', '.css', '.js', '.json', '.svg', '.xml', '.txt', '.map'}
STATIC_GZIP_CACHE = OrderedDict()
STATIC_GZIP_CACHE_LOCK = threading.Lock()
STATIC_GZIP_CACHE_MAX_ENTRIES = 256
STATIC_GZIP_CACHE_MAX_BYTES = 4 * 1024 * 1024
_STATIC_GZIP_CACHE_BYTES = 0
CACHEABLE_STATIC_EXTENSIONS = {
    '.css', '.js', '.svg', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif',
    '.woff', '.woff2', '.ttf', '.eot', '.ico', '.map'
}
_VERSION_TOKEN_RE = re.compile(r'[0-9a-f]{16}')
_CONTENT_HASH_RE = re.compile(r'(?:^|[._-])[a-f0-9]{8,}(?:[._-]|$)')
_NO_KTV_COOKIE_PATHS = {'/health/live', '/healthz', '/admin', '/api'}
_NO_KTV_COOKIE_PREFIXES = ('/api/', '/admin/', '/admin-static/', '/health/')
MAX_PROXY_REQUEST_BODY_BYTES = 32 * 1024 * 1024
_PROXY_STREAM_CHUNK_BYTES = 65536

_AUTH_SESSION_COOKIE_NAMES = None


def _get_auth_session_cookie_names():
    global _AUTH_SESSION_COOKIE_NAMES
    if _AUTH_SESSION_COOKIE_NAMES is None:
        configured = (os.environ.get('SESSION_COOKIE_NAME') or 'ftc_session').strip().lower()
        names = {'ftc_session', 'phpsessid'}
        if configured:
            names.add(configured)
        _AUTH_SESSION_COOKIE_NAMES = frozenset(names)
    return _AUTH_SESSION_COOKIE_NAMES


PORTAL_KTV_MESH_LAB_SCENARIOS = {
    'LAB_AX3000CV2_07': 'p3_mesh_ax3000cv2',
    'LAB_AX3000HV2_07': 'p3_mesh_ax3000hv2',
    'LAB_AX3000HV2_08': 'p3_mesh_ax3000hv2_ap',
    'LAB_AX3000S_07': 'p3_mesh_ax3000s_ap',
    'LAB_AX3000S_08': 'p3_mesh_ax3000s_ap',
    'LAB_AX3000GZV3_07': 'p3_mesh_ax3000gzv3',
    'LAB_BE12000_07': 'p3_mesh_zte',
    'LAB_ONT_BE6500C_07': 'p3_mesh_ont_be6500c',
}
DEV_ONLY_SANDBOX_SCENARIOS = frozenset({'p3_mesh', 'p3_dhcp', 'p3_bridge', 'p3_static'})
_EPHEMERAL_MESH_GRANT_SECRET = None


def _base64url_encode(raw_bytes: bytes) -> str:
    return base64.urlsafe_b64encode(raw_bytes).rstrip(b'=').decode('ascii')


def _base64url_decode(encoded_str: str) -> bytes:
    s = str(encoded_str or '').strip()
    if not s:
        return b''
    pad = (-len(s)) % 4
    return base64.urlsafe_b64decode(s + ('=' * pad))


def _get_mesh_grant_signing_secret() -> str:
    global _EPHEMERAL_MESH_GRANT_SECRET
    explicit = (os.environ.get('MESH_GRANT_SECRET') or '').strip()
    if explicit:
        return explicit
    for env_key in ('DJANGO_SECRET_KEY', 'IAM_CLIENT_SECRET', 'TRACKING_API_KEY'):
        candidate = (os.environ.get(env_key) or '').strip()
        if candidate and not candidate.startswith('change-me-') and candidate != 'your_client_secret':
            return hmac.new(candidate.encode('utf-8'), b'ftc_mesh_grant_v1', hashlib.sha256).hexdigest()
    if not _EPHEMERAL_MESH_GRANT_SECRET:
        _EPHEMERAL_MESH_GRANT_SECRET = secrets.token_hex(32)
        os.environ['MESH_GRANT_SECRET'] = _EPHEMERAL_MESH_GRANT_SECRET
    return _EPHEMERAL_MESH_GRANT_SECRET


def _hash_session_ktv_id(raw_sess: str) -> str:
    digest = hashlib.sha256(('ktv:' + str(raw_sess or '')).encode('utf-8', 'ignore')).hexdigest()[:16]
    return f'ktv_{digest}'


def _hash_session_bind_hash(raw_sess: str) -> str:
    return hashlib.sha256(('sid:' + str(raw_sess or '')).encode('utf-8', 'ignore')).hexdigest()[:16]


def issue_mesh_lab_grant(
    lab_id: str,
    user_id: str = '',
    raw_auth_session: str = '',
    role: str = 'KTV',
    ttl_seconds: int = 3600,
) -> str:
    scenario = PORTAL_KTV_MESH_LAB_SCENARIOS.get(str(lab_id or '').strip(), '')
    if not scenario:
        raise ValueError(f'Unsupported Portal KTV Mesh lab: {lab_id!r}')
    secret = _get_mesh_grant_signing_secret()
    payload = {
        'uid': str(user_id or ''),
        'sh': _hash_session_bind_hash(raw_auth_session) if raw_auth_session else '',
        'lab': str(lab_id).strip(),
        'sc': scenario,
        'role': str(role or 'KTV').upper(),
        'exp': int(time.time()) + max(60, min(86400, int(ttl_seconds))),
    }
    encoded = _base64url_encode(_json_mod.dumps(payload, separators=(',', ':'), sort_keys=False).encode('utf-8'))
    sig_raw = hmac.new(secret.encode('utf-8'), encoded.encode('ascii'), hashlib.sha256).digest()
    return f'{encoded}.{_base64url_encode(sig_raw)}'


def verify_mesh_lab_grant(
    token: str,
    expected_uid: str = '',
    expected_sh: str = '',
    expected_lab: str = '',
    expected_scenario: str = '',
) -> dict | None:
    token_str = str(token or '').strip()
    if not token_str or '.' not in token_str or len(token_str) > 2048:
        return None
    parts = token_str.split('.', 1)
    if len(parts) != 2 or not parts[0] or not parts[1]:
        return None
    encoded, sig_b64 = parts
    secret = _get_mesh_grant_signing_secret()
    if not secret:
        return None
    expected_sig = _base64url_encode(
        hmac.new(secret.encode('utf-8'), encoded.encode('ascii'), hashlib.sha256).digest()
    )
    if not hmac.compare_digest(sig_b64, expected_sig):
        return None
    try:
        payload = _json_mod.loads(_base64url_decode(encoded).decode('utf-8'))
    except Exception:
        return None
    if not isinstance(payload, dict):
        return None
    try:
        exp = int(payload.get('exp') or 0)
    except (TypeError, ValueError):
        return None
    if exp <= int(time.time()):
        return None
    grant_lab = str(payload.get('lab') or '').strip()
    grant_sc = str(payload.get('sc') or '').strip()
    if grant_lab not in PORTAL_KTV_MESH_LAB_SCENARIOS:
        return None
    if PORTAL_KTV_MESH_LAB_SCENARIOS[grant_lab] != grant_sc:
        return None
    grant_uid = str(payload.get('uid') or '').strip()
    if expected_uid and grant_uid and grant_uid != str(expected_uid).strip():
        return None
    grant_sh = str(payload.get('sh') or '').strip()
    if expected_sh and (not grant_sh or not hmac.compare_digest(grant_sh, str(expected_sh).strip())):
        return None
    if expected_lab and expected_lab != grant_lab:
        return None
    if expected_scenario:
        if expected_scenario in DEV_ONLY_SANDBOX_SCENARIOS or expected_scenario != grant_sc:
            return None
    return payload


def _extract_auth_cookies(cookie_header: str):
    """Extract only explicit PHP/FTC auth session cookies and prefer ftc_session for hashing."""
    if not cookie_header:
        return [], ''
    auth_names = _get_auth_session_cookie_names()
    configured_primary = (os.environ.get('SESSION_COOKIE_NAME') or 'ftc_session').strip().lower()
    auth_parts = []
    values_by_name = {}
    for raw_pair in str(cookie_header).split(';'):
        part = raw_pair.strip()
        if not part or '=' not in part:
            continue
        name, val = part.split('=', 1)
        lname = name.strip().lower()
        val_clean = val.strip()
        if not lname or not val_clean or lname not in auth_names:
            continue
        auth_parts.append(f'{lname}={val_clean}')
        values_by_name[lname] = val_clean
    auth_parts.sort()
    raw_primary = (
        values_by_name.get(configured_primary)
        or values_by_name.get('ftc_session')
        or values_by_name.get('phpsessid')
        or ''
    )
    return auth_parts, raw_primary


_MESH_AUTH_CACHE_LOCK = threading.RLock()
_MESH_AUTH_CACHE = OrderedDict()  # (auth_cookie_sha256, client_ip) -> (role, user_id, manage_database, expires_at)
_MESH_AUTH_CACHE_TTL_SECONDS = max(
    2.0, min(60.0, float(os.environ.get('FTC_MESH_AUTH_CACHE_TTL', '45') or 45))
)
_MESH_AUTH_CACHE_MAX_ENTRIES = max(
    256, int(os.environ.get('FTC_MESH_AUTH_CACHE_MAX', '8192') or 8192)
)


_MESH_LAB_ALLOWED_ROLES = frozenset({'SUPER_ADMIN', 'ADMIN', 'ADMIN_FTC', 'DEV'})


def _is_mesh_super_admin_ctx(role: str = '', manage_database: bool = False) -> bool:
    return bool(manage_database) or str(role or '').strip().upper() in ('SUPER_ADMIN', 'DEV')


def _is_mesh_lab_allowed_role(role: str = '', manage_database: bool = False) -> bool:
    return bool(manage_database) or str(role or '').strip().upper() in _MESH_LAB_ALLOWED_ROLES


def _mesh_auth_cache_key(cookie_header, client_ip):
    """Build a bounded SHA-256 cache key scoped strictly to session auth cookies + client IP."""
    auth_parts, _ = _extract_auth_cookies(cookie_header)
    if not auth_parts:
        return None
    digest = hashlib.sha256(';'.join(auth_parts).encode('utf-8', 'ignore')).hexdigest()
    return (digest, str(client_ip or ''))


def _get_cached_mesh_auth_identity(cache_key):
    if not cache_key:
        return None
    now = time.monotonic()
    with _MESH_AUTH_CACHE_LOCK:
        entry = _MESH_AUTH_CACHE.get(cache_key)
        if not entry:
            return None
        if len(entry) == 2:
            role, expires_at = entry
            user_id = ''
            manage_database = _is_mesh_super_admin_ctx(role, False)
        elif len(entry) == 3:
            role, user_id, expires_at = entry
            manage_database = _is_mesh_super_admin_ctx(role, False)
        else:
            role, user_id, manage_database, expires_at = entry
        if expires_at <= now:
            _MESH_AUTH_CACHE.pop(cache_key, None)
            return None
        _MESH_AUTH_CACHE.move_to_end(cache_key)
        return (role, user_id, bool(manage_database))


def _get_cached_mesh_auth_role(cache_key):
    ident = _get_cached_mesh_auth_identity(cache_key)
    return ident[0] if ident else None


def _set_cached_mesh_auth_role(cache_key, role, user_id='', manage_database=None):
    if not cache_key or not role:
        return
    mdb = _is_mesh_super_admin_ctx(role, False) if manage_database is None else bool(manage_database)
    now = time.monotonic()
    with _MESH_AUTH_CACHE_LOCK:
        if len(_MESH_AUTH_CACHE) >= _MESH_AUTH_CACHE_MAX_ENTRIES and cache_key not in _MESH_AUTH_CACHE:
            expired = [k for k, v in _MESH_AUTH_CACHE.items() if v[-1] <= now]
            for k in expired:
                _MESH_AUTH_CACHE.pop(k, None)
            while len(_MESH_AUTH_CACHE) >= _MESH_AUTH_CACHE_MAX_ENTRIES:
                _MESH_AUTH_CACHE.popitem(last=False)
        _MESH_AUTH_CACHE[cache_key] = (role, str(user_id or ''), mdb, now + _MESH_AUTH_CACHE_TTL_SECONDS)
        _MESH_AUTH_CACHE.move_to_end(cache_key)


def _invalidate_mesh_auth_cache(cookie_header, client_ip):
    key = _mesh_auth_cache_key(cookie_header, client_ip)
    if not key:
        return
    with _MESH_AUTH_CACHE_LOCK:
        _MESH_AUTH_CACHE.pop(key, None)


def get_compressed_static_asset(file_path, st_mtime, st_size):
    """Retrieve or compute a thread-safe LRU-cached gzip representation of a static text file."""
    global _STATIC_GZIP_CACHE_BYTES
    cache_key = (file_path, st_mtime, st_size)
    with STATIC_GZIP_CACHE_LOCK:
        cached = STATIC_GZIP_CACHE.get(cache_key)
        if cached is not None:
            STATIC_GZIP_CACHE.move_to_end(cache_key)
            return cached
    with open(file_path, 'rb') as f:
        data = f.read()
    compressed = gzip.compress(data, compresslevel=5, mtime=0)
    compressed_len = len(compressed)
    with STATIC_GZIP_CACHE_LOCK:
        existing = STATIC_GZIP_CACHE.get(cache_key)
        if existing is not None:
            STATIC_GZIP_CACHE.move_to_end(cache_key)
            return existing
        if compressed_len <= STATIC_GZIP_CACHE_MAX_BYTES:
            while STATIC_GZIP_CACHE and (
                len(STATIC_GZIP_CACHE) >= STATIC_GZIP_CACHE_MAX_ENTRIES
                or _STATIC_GZIP_CACHE_BYTES + compressed_len > STATIC_GZIP_CACHE_MAX_BYTES
            ):
                _, evicted = STATIC_GZIP_CACHE.popitem(last=False)
                _STATIC_GZIP_CACHE_BYTES = max(0, _STATIC_GZIP_CACHE_BYTES - len(evicted))
            STATIC_GZIP_CACHE[cache_key] = compressed
            _STATIC_GZIP_CACHE_BYTES += compressed_len
    return compressed


def _is_compressible_media_type(content_type):
    media_type = str(content_type or '').split(';', 1)[0].strip().lower()
    return media_type.startswith('text/') or media_type in API_GZIP_CONTENT_TYPES


def _should_stream_proxy_response(content_type='', content_encoding='', accept_encoding='',
                                  method='GET', status=200):
    """Stream non-compressible or already-encoded responses directly to avoid 2x RAM spikes."""
    if method == 'HEAD':
        return False
    if content_encoding:
        return True
    if not (200 <= int(status) < 300) or int(status) == 204:
        return False
    if not _is_compressible_media_type(content_type):
        return True
    return not accepts_gzip(accept_encoding)


def accepts_gzip(header_value):
    """Return True when an Accept-Encoding header permits gzip."""
    for part in str(header_value or '').lower().split(','):
        fields = [field.strip() for field in part.split(';') if field.strip()]
        if not fields or fields[0] not in ('gzip', '*'):
            continue
        quality = 1.0
        for parameter in fields[1:]:
            if parameter.startswith('q='):
                try:
                    quality = float(parameter[2:])
                except ValueError:
                    quality = 0.0
        if quality > 0:
            return True
    return False


def encode_api_response(data, content_type='', accept_encoding='', content_encoding='',
                        method='GET', status=200):
    """Compress large textual API responses when the client supports gzip."""
    compressible = _is_compressible_media_type(content_type)
    eligible = (
        method != 'HEAD'
        and 200 <= int(status) < 300
        and int(status) != 204
        and not content_encoding
        and len(data) >= API_GZIP_MIN_BYTES
        and compressible
        and accepts_gzip(accept_encoding)
    )
    if not eligible:
        return data, False
    return gzip.compress(data, compresslevel=2, mtime=0), True


PORTAL_BUNDLE_PREFIX = '/assets/portal-devices-bundle.'
_PORTAL_BUNDLE_LOCK = threading.Lock()
_PORTAL_BUNDLE_CACHE = None
_PORTAL_SCRIPT_TAG_RE = re.compile(r'<script\s+src="([^"?]+)(?:\?v=[^"]+)?"\s*></script>')


def get_portal_bundle_state():
    """Build and cache an in-memory gzipped bundle of the ~200 device scripts in portal.html.

    Keeps portal.html untouched on disk (preserving static asset version contracts)
    while collapsing ~200 synchronous HTTP requests per mobile/WebView load into 1 immutable bundle.
    """
    global _PORTAL_BUNDLE_CACHE
    portal_path = os.path.join(BASE_DIR, 'portal.html')
    try:
        portal_st = os.stat(portal_path)
    except OSError:
        return None

    now = time.monotonic()
    is_prod = os.environ.get('APP_ENV', '').strip().lower() == 'production'
    cached = _PORTAL_BUNDLE_CACHE
    if cached is not None and cached['portal_sig'] == (portal_st.st_mtime_ns, portal_st.st_size):
        if is_prod or (now - cached['checked_at']) < 2.0:
            return cached
        # In local development, verify none of the referenced device scripts changed on disk.
        try:
            max_dep_ns = max(os.stat(p).st_mtime_ns for p in cached['dep_paths'])
        except OSError:
            max_dep_ns = -1
        if max_dep_ns == cached['max_dep_ns']:
            cached['checked_at'] = now
            return cached

    with _PORTAL_BUNDLE_LOCK:
        cached = _PORTAL_BUNDLE_CACHE
        if cached is not None and cached['portal_sig'] == (portal_st.st_mtime_ns, portal_st.st_size) and is_prod:
            return cached
        try:
            with open(portal_path, 'r', encoding='utf-8') as f:
                html_text = f.read()
        except OSError:
            return None

        start_idx = html_text.find('<script src="devices/')
        app_idx = html_text.find('<script src="app.js')
        if start_idx < 0 or app_idx <= start_idx:
            return None

        script_block = html_text[start_idx:app_idx]
        rel_paths = _PORTAL_SCRIPT_TAG_RE.findall(script_block)
        if len(rel_paths) < 10:
            return None
        # Ensure the block contains only plain script tags and comments/whitespace.
        stripped_block = _PORTAL_SCRIPT_TAG_RE.sub('', script_block)
        stripped_block = re.sub(r'<!--[\s\S]*?-->', '', stripped_block).strip()
        if stripped_block:
            return None

        dep_paths = []
        chunks = []
        max_dep_ns = portal_st.st_mtime_ns
        max_mtime = portal_st.st_mtime
        base_real = os.path.realpath(BASE_DIR)
        for rel in rel_paths:
            full_path = os.path.realpath(os.path.join(BASE_DIR, rel.lstrip('/')))
            if not (full_path.startswith(base_real + os.sep) and os.path.isfile(full_path)):
                return None
            st = os.stat(full_path)
            if st.st_mtime_ns > max_dep_ns:
                max_dep_ns = st.st_mtime_ns
            if st.st_mtime > max_mtime:
                max_mtime = st.st_mtime
            dep_paths.append(full_path)
            with open(full_path, 'rb') as sf:
                chunks.append(sf.read().replace(b'\r\n', b'\n'))

        bundle_raw = b'\n;\n'.join(chunks) + b'\n'
        bundle_hash = hashlib.sha256(bundle_raw).hexdigest()[:16]
        bundle_url = f'{PORTAL_BUNDLE_PREFIX}{bundle_hash}.js'
        bundle_gzip = gzip.compress(bundle_raw, compresslevel=6, mtime=0)
        del chunks, bundle_raw

        rewritten_html = (
            html_text[:start_idx]
            + f'<script src="{bundle_url}"></script>\n  '
            + html_text[app_idx:]
        ).encode('utf-8')
        rewritten_html_gzip = gzip.compress(rewritten_html, compresslevel=5, mtime=0)

        state = {
            'portal_sig': (portal_st.st_mtime_ns, portal_st.st_size),
            'max_dep_ns': max_dep_ns,
            'mtime': max_mtime,
            'checked_at': now,
            'dep_paths': tuple(dep_paths),
            'bundle_url': bundle_url,
            'bundle_gzip': bundle_gzip,
            'portal_html': rewritten_html,
            'portal_html_gzip': rewritten_html_gzip,
        }
        _PORTAL_BUNDLE_CACHE = state
        return state


def is_portal_path(path):
    """True neu path thuoc Portal (dung chung cho cac buoc detect_simulator)."""
    if path in PORTAL_PATHS or path.startswith(PORTAL_BUNDLE_PREFIX):
        return True
    # Ngoai le cho API cua simulator ONT BE6500C (khong phai cua Portal/PHP)
    if path.startswith('/api/v1/data/'):
        return False
    for prefix in PORTAL_PREFIXES:
        if path.startswith(prefix):
            if prefix == '/assets/':
                file_path = os.path.join(BASE_DIR, path.lstrip('/'))
                if not os.path.exists(file_path):
                    return False
            return True
    return False


def is_sensitive_path(path):
    """Block source, configuration, logs and dot-directories from HTTP access."""
    decoded_path = unquote(urlparse(path).path).replace('\\', '/')
    segments = [segment for segment in decoded_path.split('/') if segment]
    if any(segment.startswith('.') for segment in segments):
        return True
    basename = segments[-1].lower() if segments else ''
    if basename in SENSITIVE_BASENAMES:
        return True
    _, extension = os.path.splitext(basename)
    return extension.lower() in SENSITIVE_EXTENSIONS


def is_public_root_path(path):
    decoded_path = unquote(urlparse(path).path).replace('\\', '/')
    if '\x00' in decoded_path:
        return False
    normalized_path = '/' + posixpath.normpath(decoded_path).lstrip('/')
    if normalized_path == '/':
        return True
    if normalized_path in PUBLIC_ROOT_FILES:
        return True
    return any(normalized_path.startswith(prefix) for prefix in PUBLIC_ROOT_PREFIXES)

_ACTIVE_HTTP_LOCK = threading.Lock()
_ACTIVE_HTTP_CONNS = 0


def _active_http_connections() -> int:
    return _ACTIVE_HTTP_CONNS


def _should_shed_keepalive() -> bool:
    limit = max(8, DISPATCHER_MAX_THREADS // 3)
    return _ACTIVE_HTTP_CONNS > limit


_DJANGO_LAZY_LOCK = threading.Lock()
_LAZY_DJANGO_PROC = None
_DJANGO_LAST_USED_TS = 0.0
_DJANGO_LAST_PROBE_OK_TS = 0.0
try:
    DJANGO_IDLE_TIMEOUT_SECONDS = max(120, int(os.environ.get('DJANGO_IDLE_TIMEOUT_SECONDS', '900') or '900'))
except ValueError:
    DJANGO_IDLE_TIMEOUT_SECONDS = 900
try:
    DJANGO_START_TIMEOUT_SECONDS = max(5.0, min(float(os.environ.get('DJANGO_START_TIMEOUT_SECONDS', '25.0') or '25.0'), 60.0))
except ValueError:
    DJANGO_START_TIMEOUT_SECONDS = 25.0


def _terminate_proc_group(proc) -> None:
    if proc is None or proc.poll() is not None:
        return
    try:
        if os.name != 'nt' and hasattr(os, 'killpg'):
            os.killpg(proc.pid, signal.SIGTERM)
        else:
            proc.terminate()
        proc.wait(timeout=5)
    except Exception:
        try:
            if os.name != 'nt' and hasattr(os, 'killpg'):
                os.killpg(proc.pid, signal.SIGKILL)
            else:
                proc.kill()
        except Exception:
            pass


def _is_local_port_open(port: int, timeout: float = 0.25) -> bool:
    try:
        with socket.create_connection(('127.0.0.1', port), timeout=timeout):
            return True
    except OSError:
        return False


def ensure_django_admin_ready() -> bool:
    """Spawn Django Admin on demand when DJANGO_ON_DEMAND=1 so idle containers save ~90-110 MB RAM."""
    global _LAZY_DJANGO_PROC, _DJANGO_LAST_USED_TS, _DJANGO_LAST_PROBE_OK_TS
    now = time.monotonic()
    _DJANGO_LAST_USED_TS = now
    if (now - _DJANGO_LAST_PROBE_OK_TS) < 5.0:
        return True
    if _is_local_port_open(DJANGO_PORT, timeout=0.2):
        _DJANGO_LAST_PROBE_OK_TS = now
        return True
    if os.environ.get('DJANGO_ON_DEMAND', '0').strip().lower() not in ('1', 'true', 'yes', 'on'):
        return False

    with _DJANGO_LAZY_LOCK:
        if _is_local_port_open(DJANGO_PORT, timeout=0.2):
            _DJANGO_LAST_PROBE_OK_TS = time.monotonic()
            return True
        if _LAZY_DJANGO_PROC is None or _LAZY_DJANGO_PROC.poll() is not None:
            admin_dir = os.path.join(BASE_DIR, 'admin_app')
            manage_py = os.path.join(admin_dir, 'manage.py')
            if not os.path.isfile(manage_py):
                return False
            env = dict(os.environ)
            env.setdefault('DJANGO_SETTINGS_MODULE', 'admin_site.settings')
            gunicorn_bin = shutil.which('gunicorn')
            if gunicorn_bin and os.name != 'nt':
                cmd = [
                    gunicorn_bin,
                    'admin_site.wsgi:application',
                    '--chdir', admin_dir,
                    '--bind', f"{env.get('DJANGO_BIND_HOST', '127.0.0.1')}:{DJANGO_PORT}",
                    '--workers', str(env.get('DJANGO_WORKERS', '1')),
                    '--threads', str(env.get('DJANGO_THREADS', '2')),
                    '--preload',
                    '--worker-tmp-dir', '/tmp',
                    '--max-requests', str(env.get('DJANGO_MAX_REQUESTS', '1000')),
                    '--max-requests-jitter', str(env.get('DJANGO_MAX_REQUESTS_JITTER', '100')),
                    '--timeout', '30',
                    '--access-logfile', '-',
                    '--error-logfile', '-',
                ]
                cwd = admin_dir
            else:
                cmd = [sys.executable, manage_py, 'runserver', f'127.0.0.1:{DJANGO_PORT}', '--noreload']
                cwd = BASE_DIR
            try:
                popen_kwargs = {'cwd': cwd, 'env': env}
                if os.name != 'nt':
                    popen_kwargs['start_new_session'] = True
                _LAZY_DJANGO_PROC = subprocess.Popen(cmd, **popen_kwargs)
                print(f"[ADMIN] On-demand Django Admin spawned (pid {_LAZY_DJANGO_PROC.pid}) on 127.0.0.1:{DJANGO_PORT}")
            except Exception as exc:
                print(f"[ADMIN] Failed to spawn on-demand Django Admin: {exc}")
                _LAZY_DJANGO_PROC = None
                return False

        deadline = time.monotonic() + DJANGO_START_TIMEOUT_SECONDS
        while time.monotonic() < deadline:
            if _LAZY_DJANGO_PROC is not None and _LAZY_DJANGO_PROC.poll() is not None:
                break
            if _is_local_port_open(DJANGO_PORT, timeout=0.25):
                _DJANGO_LAST_PROBE_OK_TS = time.monotonic()
                return True
            time.sleep(0.15)
    return _is_local_port_open(DJANGO_PORT, timeout=0.25)


def stop_lazy_django_admin() -> bool:
    """Terminate on-demand Django Admin unconditionally during server shutdown."""
    global _LAZY_DJANGO_PROC, _DJANGO_LAST_PROBE_OK_TS
    with _DJANGO_LAZY_LOCK:
        proc = _LAZY_DJANGO_PROC
        if proc is None:
            return False
        _LAZY_DJANGO_PROC = None
        _DJANGO_LAST_PROBE_OK_TS = 0.0
    _terminate_proc_group(proc)
    return True


def reap_idle_django_admin() -> bool:
    """Stop on-demand Django Admin after DJANGO_IDLE_TIMEOUT_SECONDS of inactivity to reclaim RAM."""
    global _LAZY_DJANGO_PROC, _DJANGO_LAST_PROBE_OK_TS
    if _LAZY_DJANGO_PROC is None:
        return False
    with _DJANGO_LAZY_LOCK:
        proc = _LAZY_DJANGO_PROC
        if proc is None:
            return False
        if proc.poll() is not None:
            _LAZY_DJANGO_PROC = None
            _DJANGO_LAST_PROBE_OK_TS = 0.0
            return False
        if (time.monotonic() - _DJANGO_LAST_USED_TS) < DJANGO_IDLE_TIMEOUT_SECONDS:
            return False
        _LAZY_DJANGO_PROC = None
        _DJANGO_LAST_PROBE_OK_TS = 0.0
    _terminate_proc_group(proc)
    print("[ADMIN] Stopped idle on-demand Django Admin to reclaim RAM.")
    return True


atexit.register(stop_lazy_django_admin)


class MasterDispatcher(SimpleHTTPRequestHandler):
    server_version = 'FTC'
    sys_version = ''
    protocol_version = 'HTTP/1.1'
    timeout = DISPATCHER_SOCKET_TIMEOUT

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=BASE_DIR, **kwargs)

    def handle(self):
        global _ACTIVE_HTTP_CONNS
        with _ACTIVE_HTTP_LOCK:
            _ACTIVE_HTTP_CONNS += 1
        try:
            self.close_connection = True
            self.handle_one_request()
            while not self.close_connection:
                try:
                    if hasattr(self.connection, 'settimeout'):
                        self.connection.settimeout(DISPATCHER_KEEPALIVE_IDLE_TIMEOUT)
                    if hasattr(self.rfile, 'peek') and not self.rfile.peek(1):
                        self.close_connection = True
                        break
                    if hasattr(self.connection, 'settimeout'):
                        self.connection.settimeout(self.timeout)
                except (socket.timeout, TimeoutError, ConnectionResetError, ConnectionAbortedError, BrokenPipeError, OSError):
                    self.close_connection = True
                    break
                self.handle_one_request()
        except (ConnectionResetError, ConnectionAbortedError, BrokenPipeError, socket.timeout, TimeoutError, OSError):
            pass
        finally:
            with _ACTIVE_HTTP_LOCK:
                _ACTIVE_HTTP_CONNS = max(0, _ACTIVE_HTTP_CONNS - 1)

    def send_head(self):
        """Send response code and headers for static files, compressing with gzip when accepted."""
        path = self.translate_path(self.path)
        f = None
        if os.path.isdir(path):
            parts = urlparse(self.path)
            if parts.path == '/':
                index = os.path.join(path, "index.html")
                if os.path.exists(index):
                    path = index
            else:
                self.send_error(404, "Not Found")
                return None
        if path.endswith("/"):
            self.send_error(404, "File not found")
            return None
        try:
            fs = os.stat(path)
        except OSError:
            self.send_error(404, "File not found")
            return None

        try:
            if "If-Modified-Since" in self.headers and "If-None-Match" not in self.headers:
                try:
                    ims = self.headers.get("If-Modified-Since")
                    ims_dt = parsedate_to_datetime(ims)
                    if int(ims_dt.timestamp()) >= int(fs.st_mtime):
                        self.send_response(304)
                        self.end_headers()
                        return None
                except Exception:
                    pass

            ctype = self.guess_type(path)
            if ctype.startswith('text/') or ctype in ('application/javascript', 'application/json'):
                if 'charset=' not in ctype:
                    ctype = f"{ctype}; charset=utf-8"

            extension = os.path.splitext(path.lower())[1]
            accept_encoding = self.headers.get('Accept-Encoding', '')
            compressed = False

            if (
                extension in STATIC_GZIP_EXTENSIONS
                and fs.st_size >= API_GZIP_MIN_BYTES
                and accepts_gzip(accept_encoding)
            ):
                compressed_data = get_compressed_static_asset(path, fs.st_mtime, fs.st_size)
                f = io.BytesIO(compressed_data)
                content_length = len(compressed_data)
                compressed = True
            else:
                try:
                    f = open(path, 'rb')
                except OSError:
                    self.send_error(404, "File not found")
                    return None
                content_length = fs.st_size

            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(content_length))
            self.send_header("Last-Modified", self.date_time_string(fs.st_mtime))
            if compressed:
                self.send_header("Content-Encoding", "gzip")
                self.send_header("Vary", "Accept-Encoding")
            self.end_headers()
            return f
        except Exception:
            if f:
                f.close()
            raise

    def end_headers(self):
        request_url = urlparse(getattr(self, 'path', '/'))
        extension = os.path.splitext(request_url.path.lower())[1]
        download_filename = DOWNLOADABLE_ROOT_FILES.get(unquote(request_url.path))
        is_static = extension in CACHEABLE_STATIC_EXTENSIONS
        version_tokens = [part[2:] for part in request_url.query.split('&') if part.startswith('v=')]
        versioned_asset = is_static \
            and len(version_tokens) == 1 \
            and _VERSION_TOKEN_RE.fullmatch(version_tokens[0]) is not None
        has_content_hash = is_static and bool(
            _CONTENT_HASH_RE.search(os.path.basename(request_url.path))
        )
        existing_headers = {
            header.split(b':', 1)[0].strip().lower()
            for header in getattr(self, '_headers_buffer', [])
            if b':' in header
        }
        if b'cache-control' not in existing_headers:
            if versioned_asset or has_content_hash:
                self.send_header('Cache-Control', 'public, max-age=31536000, immutable')
            elif is_static:
                self.send_header('Cache-Control', 'no-cache')
            elif request_url.path in HTML_DOCUMENT_PATHS:
                # HTML must discover new content hashes immediately, while
                # conditional requests can still return a lightweight 304.
                self.send_header('Cache-Control', 'no-cache, must-revalidate')
            else:
                self.send_header('Cache-Control', 'no-cache, no-store, must-revalidate')
                self.send_header('Pragma', 'no-cache')
                self.send_header('Expires', '0')
        if download_filename and b'content-disposition' not in existing_headers:
            self.send_header(
                'Content-Disposition',
                f'attachment; filename="{download_filename}"; filename*=UTF-8\'\'{download_filename}',
            )
        if b'x-content-type-options' not in existing_headers:
            self.send_header('X-Content-Type-Options', 'nosniff')
        if b'x-frame-options' not in existing_headers:
            self.send_header('X-Frame-Options', 'SAMEORIGIN')
        if b'referrer-policy' not in existing_headers:
            self.send_header('Referrer-Policy', 'strict-origin-when-cross-origin')
        if b'permissions-policy' not in existing_headers:
            self.send_header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
        if b'content-security-policy' not in existing_headers:
            self.send_header("Content-Security-Policy", "frame-ancestors 'self'")
        skip_ktv_cookie = (
            is_static
            or request_url.path in _NO_KTV_COOKIE_PATHS
            or request_url.path.startswith(_NO_KTV_COOKIE_PREFIXES)
        )
        if not skip_ktv_cookie:
            if getattr(self, '_ktv_id', None) and 'ktv_client_id=' not in self.headers.get('Cookie', ''):
                http_only = '; HttpOnly' if getattr(self, '_ktv_from_auth_session', False) else ''
                self.send_header('Set-Cookie', f'ktv_client_id={self._ktv_id}; Path=/; SameSite=Lax{http_only}')
        if _should_shed_keepalive():
            self.close_connection = True
            if b'connection' not in existing_headers:
                self.send_header('Connection', 'close')
        SimpleHTTPRequestHandler.end_headers(self)

    def list_directory(self, path):
        self.send_error(404, 'Not Found')
        return None

    def _trusted_client_ip(self):
        remote_ip = _normalize_client_ip(self.client_address[0]) if getattr(self, 'client_address', None) else ''
        if os.environ.get('TRUST_UPSTREAM_PROXY', '0') == '1':
            forwarded_ip = self.headers.get('X-Forwarded-For', '').split(',', 1)[0].strip()
            try:
                ipaddress.ip_address(forwarded_ip)
                return _normalize_client_ip(forwarded_ip)
            except ValueError:
                pass
        return remote_ip

    def detect_simulator(self):
        # 0. Tach prefix /mesh-node/<node_id>/... neu co (cach ly phien theo tung node tren so do Mesh)
        path_part, sep_q, query_part = self.path.partition('?')
        if not getattr(self, '_mesh_node_checked', False):
            self._mesh_node_checked = True
            self._mesh_node_id = None
            self._mesh_node_invalid = False
            if path_part == '/mesh-node' or path_part.startswith('/mesh-node/'):
                m_mn = _MESH_NODE_PREFIX_RE.match(path_part)
                if not m_mn:
                    self._mesh_node_invalid = True
                    return None
                self._mesh_node_id = m_mn.group(1)
                rest_path = '/' + (m_mn.group(2) or '').lstrip('/')
                self.path = rest_path + (('?' + query_part) if sep_q else '')
                path_part = rest_path

        path = path_part
        referer = self.headers.get('Referer', '')
        ref_sim_id = None
        if referer:
            m_ref_mn = _MESH_NODE_REF_RE.search(referer)
            if m_ref_mn:
                if not self._mesh_node_id and not is_portal_path(path):
                    self._mesh_node_id = m_ref_mn.group(1)
                if m_ref_mn.group(2) and m_ref_mn.group(2) in SIM_MODULES:
                    ref_sim_id = m_ref_mn.group(2)
        if not self._mesh_node_id:
            hdr_mn = (self.headers.get('X-Mesh-Node-ID') or '').strip()
            if hdr_mn and mesh_sync_adapter and mesh_sync_adapter.is_valid_node_id(hdr_mn) and not is_portal_path(path):
                self._mesh_node_id = hdr_mn

        # Ngoại lệ cho BE12000 và AX3000GZ_V2: các thiết bị này dùng /?_type=... cho mọi AJAX request.
        # Nếu path là / nhưng có tham số _type=, ta bỏ qua check Portal để nó được
        # route xuống simulator dựa vào Referer/Cookie.
        if path == '/' and ('?_type=' in self.path or '&_type=' in self.path):
            if ref_sim_id:
                return ref_sim_id
            if referer:
                for sim_id in SIM_MODULES.keys():
                    if ('/' + sim_id + '/') in referer or ('/' + sim_id + '?') in referer or referer.endswith('/' + sim_id):
                        return sim_id
            if not self._mesh_node_id:
                cookie = self.headers.get('Cookie', '')
                if cookie:
                    m = re.search(r'(?:current_sim|active_sim|sim_id)=(sim_[a-zA-Z0-9_]+)', cookie)
                    if m and m.group(1) in SIM_MODULES:
                        return m.group(1)
            return 'sim_be12000'
        elif is_portal_path(path):
            return None

        # Ngoại lệ cho AC1000CV2: thiết bị này dùng /GponForm/ cho mọi submit form
        if path.startswith('/GponForm/'):
            return 'sim_ac1000cv2'

        # Ngoại lệ cho MikroTik RouterOS WebFig: /jsproxy và /webfig là độc quyền của MikroTik
        if (
            path == '/jsproxy' or path.startswith(('/jsproxy/', '/jsproxy?'))
            or path == '/webfig' or path.startswith(('/webfig/', '/webfig?'))
            or path in ('/winbox.png', '/license.png', '/mikrotik_logo.png', '/progress.gif')
        ):
            return 'sim_mikrotik_hexs'

        # 1. Kiểm tra prefix trong URL path (Độ ưu tiên cao nhất, tuyệt đối chính xác)
        for sim_id in SIM_MODULES.keys():
            prefix = '/' + sim_id
            if path == prefix or path.startswith(prefix + '/'):
                parts = self.path.split('?', 1)
                new_path = parts[0][len(prefix):]
                if not new_path.startswith('/'):
                    new_path = '/' + new_path
                if len(parts) > 1:
                    new_path += '?' + parts[1]
                self.path = new_path
                return sim_id

        # 2. Kiểm tra header Referer (Bảo vệ tài nguyên riêng của từng thiết bị, tránh bị AX3000C cướp tài nguyên)
        referer = self.headers.get('Referer', '')
        if referer:
            ref_path = urlparse(referer).path
            if ref_path == '/webfig' or ref_path.startswith('/webfig/'):
                return 'sim_mikrotik_hexs'
            for sim_id in SIM_MODULES.keys():
                prefix = '/' + sim_id
                if ref_path == prefix or ref_path.startswith(prefix + '/'):
                    return sim_id
                # Ho tro khi referer chua ten simulator trong query hoac duong dan long nhau
                if ('/' + sim_id + '/') in referer or ('/' + sim_id + '?') in referer or referer.endswith('/' + sim_id):
                    return sim_id
            if ref_path == '/webfig' or ref_path.startswith('/webfig/'):
                return 'sim_mikrotik_hexs'

        # 2b. Ưu tiên các simulator LuCI + /ubus dùng chung prefix path (AP AX3000S, ONT AX3000GZV3)
        # khi cookie/Referer đang trỏ tới chúng, trước các fallback cứng của sim_ax3000c (/ubus) và sim_ax3000s (/luci-static/*)
        _cookie_hdr = self.headers.get('Cookie', '')
        _cookie_sim = None
        if _cookie_hdr:
            _cm = re.search(r'(?:current_sim|active_sim|sim_id)=(sim_[a-zA-Z0-9_]+)', _cookie_hdr)
            if _cm:
                _cookie_sim = _cm.group(1)
        _referer_hdr = self.headers.get('Referer', '')
        if not is_portal_path(path) and (
            path in ('/ubus', '/ubus/')
            or path.startswith(('/ubus/', '/luci-static/', '/cgi-bin/luci', '/cgi-bin/cgi-', '/__sim/'))
        ):
            for _luci_ubus_sim in ('sim_ax3000s_ap', 'sim_ax3000gzv3', 'sim_ax3000s', 'sim_ax3000gz', 'sim_ax3000c'):
                if (
                    f'/{_luci_ubus_sim}/' in _referer_hdr
                    or _referer_hdr.rstrip('/').endswith(f'/{_luci_ubus_sim}')
                ):
                    return _luci_ubus_sim
            if path in ('/ubus', '/ubus/') or path.startswith('/ubus/'):
                if _cookie_sim in ('sim_ax3000s_ap', 'sim_ax3000gzv3', 'sim_ax3000s', 'sim_ax3000gz', 'sim_ax3000c'):
                    return _cookie_sim
            elif path.startswith(('/luci-static/', '/cgi-bin/luci')):
                if _cookie_sim in ('sim_ax3000s_ap', 'sim_ax3000gzv3', 'sim_ax3000s', 'sim_ax3000gz'):
                    return _cookie_sim
            elif path.startswith('/cgi-bin/cgi-'):
                if _cookie_sim in ('sim_ax3000s_ap', 'sim_ax3000gzv3', 'sim_ax3000c'):
                    return _cookie_sim
            elif path.startswith('/__sim/'):
                if _cookie_sim in ('sim_ax3000s_ap', 'sim_ax3000gzv3', 'sim_ac1000HI', 'sim_ONT_be6500c', 'sim_be6500c'):
                    return _cookie_sim

        # 3. Ngoại lệ cho AX3000CV2 (fw 0.5.3) khi không có Referer hoặc Referer trỏ tới sim_ax3000c:
        # 1. Các asset tĩnh Vue Webpack (/js/, /css/, /fonts/, /img/, /views/, /icons/, /i18n/, /logo-fpt.ico)
        # 2. Các endpoint đặc thù (/ubus, /ftc-ax3000c.js, /cgi-bin/cgi-backup, /cgi-bin/cgi-upload)
        if (
            path.startswith((
                '/js/chunk-', '/css/chunk-', '/js/app.', '/css/app.',
                '/views/', '/icons/', '/i18n/'
            ))
            or path in ('/ubus', '/ftc-ax3000c.js', '/logo-fpt.ico', '/cgi-bin/cgi-backup', '/cgi-bin/cgi-upload')
            or (path.startswith('/js/') and ('9b4ab5b7' in path or 'chunk-' in path))
            or (path.startswith('/css/') and ('06c49f94' in path or '7705225a' in path or 'chunk-' in path))
            or (path.startswith('/fonts/') and ('element-icons' in path or 'NotoSans' in path))
            or (path.startswith('/img/') and ('element-icons' in path or 'logo' in path or 'Up-side' in path or 'product_' in path))
        ):
            if path in ('/ubus', '/ubus/') and '/sim_ax3000c' not in _referer_hdr:
                _log_dispatcher_event(
                    'warning',
                    'ubus_fallback_without_referer',
                    path=path,
                    cookie_sim=_cookie_sim,
                    has_referer=bool(_referer_hdr),
                )
            return 'sim_ax3000c'

        # Fallback an toan cho tai nguyen doc nhat cua Vigor2927 va AX3000S (tranh current_sim cookie collision khi mo nhieu thiet bi trong mesh-lab)
        path_lower = path.lower()
        if (
            path in (
                '/weblogin.htm', '/wlogin.htm',
                '/style.min.css', '/css/tmp_m.min.css',
                '/js/gettext.min.js', '/js/webchange.js',
            )
            or path_lower in (
                '/cgi-bin/dualwl.cgi', '/cgi-bin/v2x00.cgi',
                '/cgi-bin/cgidashboard.cgi', '/cgi-bin/cgilte.cgi',
                '/cgi-bin/cgiapm.cgi', '/cgi-bin/cgimesh.cgi',
                '/cgi-bin/wvlanset.cgi', '/cgi-bin/uvlanset.cgi',
                '/cgi-bin/wvlanctl.cgi', '/cgi-bin/wizanti.cgi',
            )
        ):
            return 'sim_vigor2927'

        if (
            path.startswith('/luci-static/skgwfpt/')
            or path.startswith('/luci-static/resources/view/skgwfpt/')
            or path.startswith('/luci-static/resources/sk_')
            or path in ('/sim/backend-ext.js', '/sim/net-mock.js')
        ):
            return 'sim_ax3000s'

        # Fallback an toan cho tai nguyen doc nhat cua MikroTik hEX S (/webfig, /jsproxy, logo/winbox assets)
        if (
            path == '/webfig'
            or path.startswith('/webfig/')
            or path == '/jsproxy'
            or path.startswith('/jsproxy/')
            or path in ('/winbox.png', '/license.png', '/mikrotik_logo.png', '/progress.gif')
        ):
            return 'sim_mikrotik_hexs'

        # 3. Kiểm tra Cookie (Fallback an toàn nhất)
        cookie = self.headers.get('Cookie', '')
        if cookie:
            m = re.search(r'(?:current_sim|active_sim|sim_id)=(sim_[a-zA-Z0-9_]+)', cookie)
            if m:
                sim_id = m.group(1)
                # Chống cướp quyền (hijacking) Portal: request rõ ràng thuộc Portal thì bỏ qua Cookie
                if sim_id in SIM_MODULES and not is_portal_path(path):
                    return sim_id

        return None

    def _proxy_django(self, method):
        """Reverse proxy /admin/* va /admin-static/* sang Django Admin (127.0.0.1:DJANGO_PORT)."""
        headers = {}
        for k, v in self.headers.items():
            if k.lower() in ('connection', 'keep-alive', 'proxy-connection',
                             'transfer-encoding', 'upgrade', 'content-length'):
                continue
            headers[k] = v

        host_hdr = self.headers.get('Host', f'127.0.0.1:{PORT}')
        headers['X-Forwarded-Host'] = host_hdr
        forwarded_proto = self.headers.get('X-Forwarded-Proto', '').split(',', 1)[0].strip().lower()
        if forwarded_proto not in ('http', 'https'):
            forwarded_proto = 'https' if os.environ.get('APP_BASE_URL', '').lower().startswith('https://') else 'http'
        headers['X-Forwarded-Proto'] = forwarded_proto
        forwarded_port = self.headers.get('X-Forwarded-Port', '').split(',', 1)[0].strip()
        headers['X-Forwarded-Port'] = forwarded_port if forwarded_port.isdigit() else ('443' if forwarded_proto == 'https' else str(PORT))
        client_ip = self._trusted_client_ip()
        if client_ip:
            headers['X-Forwarded-For'] = client_ip
            headers['X-FTC-Client-IP'] = client_ip
        headers['Connection'] = 'close'
        req_path_only = self.path.split('?')[0]
        if req_path_only.endswith('/auth/logout') or req_path_only.endswith('/auth/login'):
            _invalidate_mesh_auth_cache(self.headers.get('Cookie', ''), client_ip)

        body = b''
        if method in ('POST', 'PUT', 'PATCH', 'DELETE'):
            try:
                length = int(self.headers.get('Content-Length', '0') or 0)
            except ValueError:
                length = 0
            if length > MAX_PROXY_REQUEST_BODY_BYTES:
                self.send_error(413, 'Request Entity Too Large')
                return
            if length > 0:
                body = self.rfile.read(length)

        conn = None
        hop_by_hop = {
            'connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'upgrade',
            'host', 'date', 'server', 'x-powered-by'
        }
        ensure_django_admin_ready()
        try:
            conn = http.client.HTTPConnection('127.0.0.1', DJANGO_PORT, timeout=30)
            conn.request(method, self.path, body=body, headers=headers)
            resp = conn.getresponse()
            response_status = resp.status
            if (req_path_only.endswith('/auth/logout') or req_path_only.endswith('/auth/login')) and response_status < 400:
                _invalidate_mesh_auth_cache(self.headers.get('Cookie', ''), client_ip)
            response_headers = resp.getheaders()
            response_header_map = {key.lower(): value for key, value in response_headers}
            upstream_content_length = response_header_map.get('content-length')
            stream_direct = (
                upstream_content_length is not None
                and _should_stream_proxy_response(
                    content_type=response_header_map.get('content-type', ''),
                    content_encoding=response_header_map.get('content-encoding', ''),
                    accept_encoding=self.headers.get('Accept-Encoding', ''),
                    method=method,
                    status=response_status,
                )
            )
            if stream_direct:
                self.send_response(response_status)
                for k, v in response_headers:
                    if k.lower() in hop_by_hop:
                        continue
                    if k.lower() == 'location':
                        v = v.replace(f':{DJANGO_PORT}', f':{PORT}')
                    self.send_header(k, v)
                self.end_headers()
                try:
                    while True:
                        chunk = resp.read(_PROXY_STREAM_CHUNK_BYTES)
                        if not chunk:
                            break
                        self.wfile.write(chunk)
                except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
                    pass
                return
            data = resp.read()
        except Exception as e:
            print('[DJANGO-PROXY] Loi chuyen tiep /admin/* -> Django: %s' % e)
            self.send_error(502, 'Django Admin chua san sang, thu lai sau vai giay.')
            return
        finally:
            if conn is not None:
                conn.close()

        data, compressed = encode_api_response(
            data,
            content_type=response_header_map.get('content-type', ''),
            accept_encoding=self.headers.get('Accept-Encoding', ''),
            content_encoding=response_header_map.get('content-encoding', ''),
            method=method,
            status=response_status,
        )

        self.send_response(response_status)
        vary_values = []
        for k, v in response_headers:
            header_name = k.lower()
            if header_name in hop_by_hop or header_name == 'content-length':
                continue
            if header_name == 'vary':
                vary_values.extend(item.strip() for item in v.split(',') if item.strip())
                continue
            if header_name == 'location':
                # Chuyển hướng về đúng port public 8080 nếu Django trả về port nội bộ 8083
                v = v.replace(f':{DJANGO_PORT}', f':{PORT}')
            self.send_header(k, v)
        if compressed:
            self.send_header('Content-Encoding', 'gzip')
            if not any(value.lower() == 'accept-encoding' for value in vary_values):
                vary_values.append('Accept-Encoding')
        if vary_values:
            self.send_header('Vary', ', '.join(dict.fromkeys(vary_values)))
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        if method != 'HEAD':
            try:
                self.wfile.write(data)
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
                pass

    def _proxy_api(self, method):
        """Reverse proxy /api/* sang PHP noi bo de giu SINGLE-PORT (chi can 8080).
        Giữ nguyên Host header tu trinh duyet de PHP build dung absolute URL + cookie."""
        headers = {}
        for k, v in self.headers.items():
            if k.lower() in ('connection', 'keep-alive', 'proxy-connection',
                             'transfer-encoding', 'upgrade', 'content-length'):
                continue
            headers[k] = v

        forwarded_proto = self.headers.get('X-Forwarded-Proto', '').split(',', 1)[0].strip().lower()
        if forwarded_proto not in ('http', 'https'):
            forwarded_proto = 'https' if os.environ.get('APP_BASE_URL', '').lower().startswith('https://') else 'http'
        headers['X-Forwarded-Proto'] = forwarded_proto
        forwarded_port = self.headers.get('X-Forwarded-Port', '').split(',', 1)[0].strip()
        headers['X-Forwarded-Port'] = forwarded_port if forwarded_port.isdigit() else ('443' if forwarded_proto == 'https' else str(PORT))

        client_ip = self._trusted_client_ip()
        if client_ip:
            headers['X-Forwarded-For'] = client_ip
            headers['X-FTC-Client-IP'] = client_ip
        headers['Connection'] = 'close'
        req_path_only = self.path.split('?')[0]
        _auth_invalidate_suffixes = ('/auth/logout', '/auth/login', '/dev/preview-role', '/dev/bypass', '/iam/callback')
        _should_invalidate_auth = req_path_only.endswith(_auth_invalidate_suffixes) or ('/dev/' in req_path_only)
        if _should_invalidate_auth:
            _invalidate_mesh_auth_cache(self.headers.get('Cookie', ''), client_ip)

        body = b''
        if method in ('POST', 'PUT', 'PATCH', 'DELETE'):
            try:
                length = int(self.headers.get('Content-Length', '0') or 0)
            except ValueError:
                length = 0
            if length > MAX_PROXY_REQUEST_BODY_BYTES:
                self.send_error(413, 'Request Entity Too Large')
                return
            if length > 0:
                body = self.rfile.read(length)

        conn = None
        hop_by_hop = {
            'connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'upgrade',
            'host', 'date', 'server', 'x-powered-by'
        }
        try:
            proxy_timeout = (
                API_EXPORT_PROXY_TIMEOUT_SECONDS
                if any(p in self.path for p in ('/reports', '/roster/import', '/directory/import'))
                else API_PROXY_TIMEOUT_SECONDS
            )
            conn = http.client.HTTPConnection(
                '127.0.0.1',
                API_PORT,
                timeout=proxy_timeout,
            )
            conn.request(method, self.path, body=body, headers=headers)
            resp = conn.getresponse()
            response_status = resp.status
            if _should_invalidate_auth and response_status < 400:
                _invalidate_mesh_auth_cache(self.headers.get('Cookie', ''), client_ip)
            response_headers = resp.getheaders()
            response_header_map = {key.lower(): value for key, value in response_headers}
            upstream_content_length = response_header_map.get('content-length')
            stream_direct = (
                upstream_content_length is not None
                and _should_stream_proxy_response(
                    content_type=response_header_map.get('content-type', ''),
                    content_encoding=response_header_map.get('content-encoding', ''),
                    accept_encoding=self.headers.get('Accept-Encoding', ''),
                    method=method,
                    status=response_status,
                )
            )
            if stream_direct:
                self.send_response(response_status)
                for k, v in response_headers:
                    if k.lower() in hop_by_hop:
                        continue
                    self.send_header(k, v)
                self.end_headers()
                try:
                    while True:
                        chunk = resp.read(_PROXY_STREAM_CHUNK_BYTES)
                        if not chunk:
                            break
                        self.wfile.write(chunk)
                except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
                    pass
                return
            data = resp.read()
        except Exception as e:
            print('[API-PROXY] Loi chuyen tiep /api/* -> PHP: %s' % e)
            _log_dispatcher_event('error', 'api_proxy_exception', path=self.path.split('?')[0], error=str(e))
            self.send_error(502, 'Bad Gateway')
            return
        finally:
            if conn is not None:
                conn.close()

        data, compressed = encode_api_response(
            data,
            content_type=response_header_map.get('content-type', ''),
            accept_encoding=self.headers.get('Accept-Encoding', ''),
            content_encoding=response_header_map.get('content-encoding', ''),
            method=method,
            status=response_status,
        )

        self.send_response(response_status)
        vary_values = []
        for k, v in response_headers:
            header_name = k.lower()
            if header_name in hop_by_hop or header_name == 'content-length':
                continue
            if header_name == 'vary':
                vary_values.extend(item.strip() for item in v.split(',') if item.strip())
                continue
            self.send_header(k, v)
        if compressed:
            self.send_header('Content-Encoding', 'gzip')
            if not any(value.lower() == 'accept-encoding' for value in vary_values):
                vary_values.append('Accept-Encoding')
        if vary_values:
            self.send_header('Vary', ', '.join(dict.fromkeys(vary_values)))
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        if method != 'HEAD':
            try:
                self.wfile.write(data)
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
                pass

    def _extract_mesh_grant_from_request(self):
        hdr_grant = (self.headers.get('X-Mesh-Grant') or '').strip()
        if hdr_grant:
            return hdr_grant
        from urllib.parse import parse_qs
        if '?' in self.path:
            try:
                q = parse_qs(self.path.split('?', 1)[1])
                if q.get('grant') and q['grant'][0]:
                    return q['grant'][0].strip()
            except Exception:
                pass
        referer = self.headers.get('Referer', '')
        if referer and 'grant=' in referer:
            try:
                ref_parsed = urlparse(referer)
                allowed_hosts = {
                    h.strip().lower()
                    for h in (
                        self.headers.get('Host'),
                        self.headers.get('X-Forwarded-Host'),
                        urlparse(self.headers.get('Origin') or '').netloc,
                    )
                    if h and str(h).strip()
                }
                ref_host = (ref_parsed.netloc or '').strip().lower()
                if not allowed_hosts or not ref_host or ref_host in allowed_hosts:
                    ref_q = parse_qs(ref_parsed.query)
                    if ref_q.get('grant') and ref_q['grant'][0]:
                        return ref_q['grant'][0].strip()
            except Exception:
                pass
        return ''

    def _resolve_mesh_auth_context(self):
        """Authenticate request session via PHP/cache without trusting client role/embed hints."""
        is_prod = os.environ.get('APP_ENV', '').strip().lower() == 'production'
        client_ip = self._trusted_client_ip()
        is_local = _is_loopback_client_ip(client_ip)

        if not is_prod and 'X-Mock-User-Role' in self.headers:
            mock_role = self.headers.get('X-Mock-User-Role', '').strip().upper()
            return {
                'authenticated': False,
                'is_mock': True,
                'mock_role': mock_role,
                'role': mock_role,
                'manage_database': mock_role in ('SUPER_ADMIN', 'DEV'),
                'user_id': '',
                'raw_auth_sess': '',
                'session_hash': '',
                'session_ktv_id': '',
                'is_prod': is_prod,
                'is_local': is_local,
            }

        cookie = self.headers.get('Cookie', '')
        auth_parts, raw_auth_sess = _extract_auth_cookies(cookie)
        if auth_parts:
            cache_key = _mesh_auth_cache_key(cookie, client_ip)
            cached = _get_cached_mesh_auth_identity(cache_key)
            if cached is not None:
                role, user_id, manage_database = cached
            else:
                role, user_id, manage_database = '', '', False
                for attempt in range(2):
                    conn = None
                    try:
                        conn = http.client.HTTPConnection('127.0.0.1', API_PORT, timeout=4)
                        req_headers = {
                            'Host': self.headers.get('Host', f'127.0.0.1:{PORT}'),
                            'Cookie': cookie,
                        }
                        if client_ip:
                            req_headers['X-FTC-Client-IP'] = client_ip
                            req_headers['X-Forwarded-For'] = client_ip
                        conn.request('GET', '/api/index.php/auth/session', headers=req_headers)
                        resp = conn.getresponse()
                        if resp.status == 200:
                            body = resp.read()
                            data = _json_mod.loads(body.decode('utf-8'))
                            user = data.get('user')
                            if isinstance(user, dict):
                                role = str(user.get('role') or '').upper()
                                perms = user.get('permissions') if isinstance(user.get('permissions'), dict) else {}
                                manage_database = _is_mesh_super_admin_ctx(role, bool(perms.get('manageDatabase')))
                                user_id = str(user.get('user_id') or user.get('id') or '').strip()
                                # Never cache local dev_preview sessions across preview-role switches on the same cookie.
                                if cache_key and role and not bool(user.get('is_dev_preview')):
                                    _set_cached_mesh_auth_role(cache_key, role, user_id, manage_database=manage_database)
                        break
                    except (TimeoutError, socket.timeout, ConnectionError, http.client.HTTPException):
                        role, user_id, manage_database = '', '', False
                        if attempt == 0:
                            continue
                    except Exception:
                        role, user_id, manage_database = '', '', False
                        break
                    finally:
                        if conn is not None:
                            conn.close()

            if not role:
                return {
                    'authenticated': False,
                    'is_mock': False,
                    'role': '',
                    'manage_database': False,
                    'user_id': '',
                    'raw_auth_sess': '',
                    'session_hash': '',
                    'session_ktv_id': '',
                    'is_prod': is_prod,
                    'is_local': is_local,
                }
            return {
                'authenticated': True,
                'is_mock': False,
                'role': role,
                'manage_database': bool(manage_database),
                'user_id': user_id,
                'raw_auth_sess': raw_auth_sess,
                'session_hash': _hash_session_bind_hash(raw_auth_sess) if raw_auth_sess else '',
                'session_ktv_id': _hash_session_ktv_id(raw_auth_sess) if raw_auth_sess else '',
                'is_prod': is_prod,
                'is_local': is_local,
            }

        return {
            'authenticated': False,
            'is_mock': False,
            'role': '',
            'manage_database': False,
            'user_id': '',
            'raw_auth_sess': '',
            'session_hash': '',
            'session_ktv_id': '',
            'is_prod': is_prod,
            'is_local': is_local,
        }

    def _detect_ktv_idor_mismatch(self, auth_ctx: dict) -> bool:
        """Prevent authenticated non-SuperAdmin users from reading or mutating another KTV's workspace/nodes."""
        if not auth_ctx or not auth_ctx.get('authenticated'):
            return False
        if _is_mesh_super_admin_ctx(auth_ctx.get('role', ''), auth_ctx.get('manage_database', False)):
            return False
        expected_ktv = str(auth_ctx.get('session_ktv_id') or '').strip()
        if not expected_ktv:
            return True

        candidates = []
        hdr_ktv = (self.headers.get('X-KTV-Session-ID') or '').strip()
        if hdr_ktv:
            candidates.append(hdr_ktv)
        from urllib.parse import parse_qs
        if '?' in self.path:
            try:
                q = parse_qs(self.path.split('?', 1)[1])
                if q.get('_ktv') and q['_ktv'][0]:
                    candidates.append(q['_ktv'][0].strip())
            except Exception:
                pass
        referer = self.headers.get('Referer', '')
        if referer and '_ktv=' in referer:
            try:
                ref_parsed = urlparse(referer)
                allowed_hosts = {
                    h.strip().lower()
                    for h in (
                        self.headers.get('Host'),
                        self.headers.get('X-Forwarded-Host'),
                        urlparse(self.headers.get('Origin') or '').netloc,
                    )
                    if h and str(h).strip()
                }
                ref_host = (ref_parsed.netloc or '').strip().lower()
                if not allowed_hosts or not ref_host or ref_host in allowed_hosts:
                    ref_q = parse_qs(ref_parsed.query)
                    if ref_q.get('_ktv') and ref_q['_ktv'][0]:
                        candidates.append(ref_q['_ktv'][0].strip())
            except Exception:
                pass
        cookie = self.headers.get('Cookie', '')
        if cookie:
            m_ktv = re.search(r'(?:^|;\s*)ktv_client_id=([a-zA-Z0-9_-]+)', cookie)
            if m_ktv:
                candidates.append(m_ktv.group(1).strip())

        for cand in candidates:
            if _sanitize_ktv_id_fallback(cand) != expected_ktv:
                return True
        return False

    def _evaluate_mesh_lab_auth(self, target_lab: str = '', target_scenario: str = ''):
        """Evaluate authentication, optional HMAC Portal grant integrity, and anti-IDOR binding for Mesh Lab."""
        auth_ctx = self._resolve_mesh_auth_context()
        if auth_ctx.get('is_mock'):
            mock_role = str(auth_ctx.get('mock_role') or '').strip().upper()
            allowed = _is_mesh_lab_allowed_role(mock_role)
            return allowed, auth_ctx, ('mesh_lab_beta_restricted' if not allowed else '')

        if not auth_ctx.get('authenticated'):
            if auth_ctx.get('is_local') and not auth_ctx.get('is_prod') and not _extract_auth_cookies(self.headers.get('Cookie', ''))[0]:
                if target_scenario and target_scenario in DEV_ONLY_SANDBOX_SCENARIOS:
                    return True, auth_ctx, ''
                return True, auth_ctx, ''
            return False, auth_ctx, 'mesh_lab_beta_restricted'

        if not _is_mesh_lab_allowed_role(auth_ctx.get('role', ''), auth_ctx.get('manage_database', False)):
            return False, auth_ctx, 'mesh_lab_beta_restricted'

        if self._detect_ktv_idor_mismatch(auth_ctx):
            return False, auth_ctx, 'ktv_session_mismatch'

        is_super_admin = _is_mesh_super_admin_ctx(auth_ctx.get('role', ''), auth_ctx.get('manage_database', False))
        session_ktv_id = auth_ctx.get('session_ktv_id') or ''
        if not is_super_admin and session_ktv_id:
            self._base_ktv_id = session_ktv_id
            self._ktv_id = session_ktv_id
            self._ktv_from_auth_session = True

        if is_super_admin:
            return True, auth_ctx, ''

        # Authenticated ADMIN / ADMIN_FTC user:
        # Strict per-session KTV isolation is enforced above.
        # If an explicit HMAC grant token is supplied, validate it to reject tampered, stolen, or mismatched grants.
        grant_token = self._extract_mesh_grant_from_request()
        if not grant_token:
            return True, auth_ctx, ''

        from urllib.parse import parse_qs
        req_lab = str(target_lab or '').strip()
        req_sc = str(target_scenario or '').strip()
        if '?' in self.path:
            try:
                q = parse_qs(self.path.split('?', 1)[1])
                if not req_lab:
                    req_lab = (q.get('lab_id', [''])[0] or q.get('lab', [''])[0] or '').strip()
                if not req_sc:
                    req_sc = (q.get('scenario', [''])[0] or '').strip()
            except Exception:
                pass
        hdr_lab = (self.headers.get('X-Mesh-Portal-Lab') or '').strip()
        if not req_lab and hdr_lab and hdr_lab != 'embed':
            req_lab = hdr_lab

        grant_payload = verify_mesh_lab_grant(
            grant_token,
            expected_uid=auth_ctx.get('user_id', ''),
            expected_sh=auth_ctx.get('session_hash', ''),
            expected_lab=req_lab,
            expected_scenario=req_sc,
        )
        if grant_payload is None:
            return False, auth_ctx, 'mesh_lab_beta_restricted'
        auth_ctx['grant'] = grant_payload
        return True, auth_ctx, ''

    def _is_mesh_lab_authorized(self):
        """Check if request is authorized for Mesh Lab (SuperAdmin or server-signed Portal Mesh grant)."""
        allowed, _, _ = self._evaluate_mesh_lab_auth()
        return allowed

    def _send_mesh_forbidden_json(self, code: str = 'mesh_lab_beta_restricted', message: str = ''):
        msg = message or (
            'Phiên thực hành không hợp lệ hoặc không có quyền truy cập workspace của KTV khác.'
            if code == 'ktv_session_mismatch'
            else 'Trang Lab Đấu Nối (Mesh) hiện chỉ dành cho tài khoản từ Admin - FTC trở lên.'
        )
        payload = _json_mod.dumps({
            'error': 'forbidden',
            'code': code,
            'message': msg,
        }, ensure_ascii=False).encode('utf-8')
        self.close_connection = True
        self.send_response(403)
        self.send_header('Connection', 'close')
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(payload)))
        self.end_headers()
        if getattr(self, 'command', 'GET') != 'HEAD':
            self.wfile.write(payload)

    def _handle_mesh_lab_api(self, method):
        import json
        import mesh_zte_engine

        allowed, auth_ctx, err_code = self._evaluate_mesh_lab_auth()
        if not allowed:
            self._send_mesh_forbidden_json(err_code or 'mesh_lab_beta_restricted')
            return

        path_only = self.path.split('?')[0]
        action = path_only.replace('/api/mesh-lab/', '').replace('/api/mesh-lab', '').strip('/')

        base_ktv_id = getattr(self, '_base_ktv_id', None) or _sanitize_ktv_id_fallback(getattr(self, '_ktv_id', 'default'))
        mesh_engine_sid = base_ktv_id

        if method in ('GET', 'HEAD'):
            status_code = 200
            if action == 'workspace':
                st = {"status": "ok", "workspace": mesh_sync_adapter.get_workspace(base_ktv_id)}
            elif action == 'node-config':
                from urllib.parse import parse_qs
                q = parse_qs(self.path.split('?', 1)[1] if '?' in self.path else '')
                node_id = (q.get('node_id', [''])[0] or '').strip()
                sim_id = (q.get('sim_id', [''])[0] or '').strip()
                if not mesh_sync_adapter.is_valid_node_id(node_id) or sim_id not in SIM_MODULES:
                    status_code = 400
                    st = {"error": "invalid_node_or_sim", "node_id": node_id, "sim_id": sim_id}
                else:
                    skey = mesh_sync_adapter.make_node_session_key(base_ktv_id, node_id)
                    cfg = mesh_sync_adapter.read_node_backend_config(sim_id, skey)
                    st = {"status": "ok", "node_id": node_id, "sim_id": sim_id, "config": cfg}
            elif action in ('status', ''):
                st = mesh_zte_engine.get_state(session_id=mesh_engine_sid)
            elif action == 'grade':
                from urllib.parse import parse_qs
                q = parse_qs(self.path.split('?', 1)[1] if '?' in self.path else '')
                scenario = (q.get('scenario', [''])[0] or '').strip()
                lab_id = (q.get('lab_id', [''])[0] or q.get('lab', [''])[0] or '').strip()
                g_mode = (q.get('grading_mode', [''])[0] or '').strip()
                st = mesh_zte_engine.evaluate_grading(
                    scenario_key=scenario,
                    session_id=mesh_engine_sid,
                    lab_id=lab_id or None,
                    grading_mode=g_mode or None,
                )
            elif action == 'missions':
                from urllib.parse import parse_qs
                q = parse_qs(self.path.split('?', 1)[1] if '?' in self.path else '')
                scenario = (q.get('scenario', [''])[0] or '').strip()
                lab_id = (q.get('lab_id', [''])[0] or q.get('lab', [''])[0] or '').strip()
                g_mode = (q.get('grading_mode', [''])[0] or '').strip()
                st = mesh_zte_engine.get_missions(
                    scenario_key=scenario,
                    session_id=mesh_engine_sid,
                    lab_id=lab_id or None,
                    grading_mode=g_mode or None,
                )
            elif action == 'ports':
                st = {"ont_ports": mesh_zte_engine.ONT_PORTS, "ap_ports": mesh_zte_engine.AP_PORTS}
            else:
                st = mesh_zte_engine.get_state(session_id=mesh_engine_sid)
            payload = json.dumps(st, ensure_ascii=False).encode('utf-8')
            self.send_response(status_code)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Cache-Control', 'no-store')
            if getattr(self, '_ktv_id', None) and 'ktv_client_id=' not in self.headers.get('Cookie', ''):
                http_only = '; HttpOnly' if getattr(self, '_ktv_from_auth_session', False) else ''
                self.send_header('Set-Cookie', f'ktv_client_id={base_ktv_id}; Path=/; SameSite=Lax{http_only}')
            self.send_header('Content-Length', str(len(payload)))
            self.end_headers()
            if method != 'HEAD':
                self.wfile.write(payload)
            return

        if method == 'POST':
            try:
                length = int(self.headers.get('Content-Length', 0) or 0)
            except ValueError:
                length = 0
            if length > MAX_PROXY_REQUEST_BODY_BYTES:
                self.send_error(413, 'Request Entity Too Large')
                return
            body = self.rfile.read(length).decode('utf-8', errors='replace') if length > 0 else '{}'
            try:
                data = json.loads(body)
            except Exception:
                data = {}
            if not isinstance(data, dict):
                data = {}

            grant_payload = auth_ctx.get('grant')
            if isinstance(grant_payload, dict) and auth_ctx.get('authenticated') and auth_ctx.get('role') != 'DEV':
                body_lab = str(data.get('lab_id') or data.get('lab') or '').strip()
                body_sc = str(data.get('scenario') or '').strip()
                if (body_lab and body_lab != grant_payload.get('lab')) or (
                    body_sc and (body_sc in DEV_ONLY_SANDBOX_SCENARIOS or body_sc != grant_payload.get('sc'))
                ):
                    self._send_mesh_forbidden_json('mesh_lab_beta_restricted')
                    return

            if action == 'workspace':
                saved_ws = mesh_sync_adapter.save_workspace(base_ktv_id, data)
                st = {"status": "ok", "workspace": saved_ws}
            elif action == 'link':
                link_type = data.get('link_type', 'ETH')
                st = mesh_zte_engine.set_link_type(link_type, session_id=mesh_engine_sid)
            elif action == 'connect-ports':
                ont_port = data.get('ont_port', 'LAN1_10GE')
                ap_port = data.get('ap_port', 'WAN_25GE')
                cable_type = data.get('cable_type', 'CAT6A')
                st = mesh_zte_engine.connect_ports(ont_port, ap_port, cable_type, session_id=mesh_engine_sid)
            elif action == 'power':
                pwr = data.get('power', True)
                st = mesh_zte_engine.set_ap_power(pwr, session_id=mesh_engine_sid)
            elif action == 'ont-power':
                pwr = data.get('power', True)
                st = mesh_zte_engine.set_ont_power(pwr, session_id=mesh_engine_sid)
            elif action == 'wps':
                st = mesh_zte_engine.trigger_wps(session_id=mesh_engine_sid)
            elif action == 'wifi':
                st = mesh_zte_engine.update_ont_wifi(data.get('ssid'), data.get('key'), session_id=mesh_engine_sid)
            elif action == 'lan-dhcp':
                st = mesh_zte_engine.update_ont_lan_dhcp(data, session_id=mesh_engine_sid)
            elif action == 'sync-topology':
                adapter_sync = None
                if isinstance(data.get('nodes'), list):
                    adapter_sync = mesh_sync_adapter.sync_all_nodes_backend(
                        base_ktv_id,
                        data.get('nodes') or [],
                        data.get('links') or [],
                        source_node_id=data.get('source_node_id'),
                        prefer_backend_source=bool(data.get('prefer_backend_source', False)),
                        sync_seq=data.get('sync_seq'),
                    )
                st = mesh_zte_engine.sync_topology_nodes(
                    slaves=data.get('slaves'),
                    clients=data.get('clients'),
                    ssid=data.get('ssid'),
                    key=data.get('key'),
                    gateway_ip=data.get('gateway_ip'),
                    lan_config=data.get('lan_config'),
                    security=data.get('security'),
                    channel=data.get('channel'),
                    bandwidth=data.get('bandwidth'),
                    session_id=mesh_engine_sid if isinstance(data.get('nodes'), list) else mesh_engine_sid,
                )
                if adapter_sync is not None and isinstance(st, dict):
                    st = dict(st)
                    st['adapter_sync'] = adapter_sync
                    try:
                        st['grading_4step'] = mesh_zte_engine.evaluate_mesh_4step_grading(
                            scenario_key=(data.get('scenario') or '').strip() or None,
                            session_id=mesh_engine_sid,
                            workspace={'nodes': data.get('nodes') or [], 'links': data.get('links') or []},
                            lab_id=(data.get('lab_id') or '').strip() or None,
                            sync_backend=False,
                        )
                    except Exception:
                        pass
            elif action == 'reset':
                ws_reset = mesh_sync_adapter.reset_workspace(base_ktv_id, extra_nodes=data.get('nodes') if isinstance(data, dict) else None)
                st = mesh_zte_engine.reset_lab(session_id=mesh_engine_sid)
                if isinstance(st, dict):
                    st = dict(st)
                    st['workspace_reset'] = ws_reset
            elif action == 'grade':
                scenario = (data.get('scenario') or '').strip()
                lab_id = (data.get('lab_id') or data.get('lab') or '').strip()
                g_mode = (data.get('grading_mode') or '').strip()
                ws_data = data.get('workspace')
                st = mesh_zte_engine.evaluate_grading(
                    scenario_key=scenario,
                    session_id=mesh_engine_sid,
                    workspace=ws_data,
                    lab_id=lab_id or None,
                    grading_mode=g_mode or None,
                )
            elif action == 'missions':
                scenario = (data.get('scenario') or '').strip()
                lab_id = (data.get('lab_id') or data.get('lab') or '').strip()
                g_mode = (data.get('grading_mode') or '').strip()
                ws_data = data.get('workspace')
                st = mesh_zte_engine.get_missions(
                    scenario_key=scenario,
                    session_id=mesh_engine_sid,
                    workspace=ws_data,
                    lab_id=lab_id or None,
                    grading_mode=g_mode or None,
                )
            elif action == 'ping':
                target = data.get('target', '192.168.1.1')
                st = mesh_zte_engine.run_ping(target, session_id=mesh_engine_sid)
            elif action == 'speedtest':
                st = mesh_zte_engine.run_speedtest(session_id=mesh_engine_sid)
            elif action == 'arp':
                st = mesh_zte_engine.run_arp(session_id=mesh_engine_sid)
            elif action == 'traceroute':
                target = data.get('target', '8.8.8.8')
                st = mesh_zte_engine.run_traceroute(target, session_id=mesh_engine_sid)
            else:
                st = mesh_zte_engine.get_state(session_id=mesh_engine_sid)

            payload = json.dumps(st, ensure_ascii=False).encode('utf-8')
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return

        self.send_error(405, 'Method Not Allowed')

    def _resolve_ktv_id(self):
        self._ktv_from_auth_session = False
        ktv_id = (self.headers.get('X-KTV-Session-ID') or '').strip()
        if ktv_id:
            return ktv_id, True
        if '?_ktv=' in self.path or '&_ktv=' in self.path:
            try:
                from urllib.parse import parse_qs
                query = self.path.split('?', 1)[1] if '?' in self.path else ''
                q = parse_qs(query)
                if '_ktv' in q and q['_ktv'][0]:
                    return q['_ktv'][0].strip(), True
            except Exception:
                pass
        referer = self.headers.get('Referer', '')
        if referer and '_ktv=' in referer:
            try:
                from urllib.parse import parse_qs
                ref_parsed = urlparse(referer)
                allowed_hosts = {
                    h.strip().lower()
                    for h in (
                        self.headers.get('Host'),
                        self.headers.get('X-Forwarded-Host'),
                        urlparse(self.headers.get('Origin') or '').netloc,
                    )
                    if h and str(h).strip()
                }
                ref_host = (ref_parsed.netloc or '').strip().lower()
                if not allowed_hosts or not ref_host or ref_host in allowed_hosts:
                    ref_q = parse_qs(ref_parsed.query)
                    if '_ktv' in ref_q and ref_q['_ktv'][0]:
                        ref_ktv = ref_q['_ktv'][0].strip()
                        if re.fullmatch(r'[a-zA-Z0-9_-]{1,128}', ref_ktv):
                            return ref_ktv, True
            except Exception:
                pass
        cookie = self.headers.get('Cookie', '')
        if cookie:
            m_ktv = re.search(r'(?:^|;\s*)ktv_client_id=([a-zA-Z0-9_-]+)', cookie)
            if m_ktv:
                return m_ktv.group(1).strip(), True
            _, raw_auth_sess = _extract_auth_cookies(cookie)
            if raw_auth_sess:
                self._ktv_from_auth_session = True
                return _hash_session_ktv_id(raw_auth_sess), True
        client_ip = ''
        try:
            client_ip = self._trusted_client_ip()
        except Exception:
            pass
        ua = (self.headers.get('User-Agent') or '')[:120]
        anon_digest = hashlib.sha256(f'anon:{client_ip}:{ua}'.encode('utf-8', 'ignore')).hexdigest()[:16]
        return f'ktv_{anon_digest}', False

    def _get_or_create_ktv_id(self):
        ktv_id, is_explicit = self._resolve_ktv_id()
        self._has_explicit_ktv_id = is_explicit
        return ktv_id

    def _set_ktv_header(self, val):
        while 'X-KTV-Session-ID' in self.headers:
            del self.headers['X-KTV-Session-ID']
        self.headers['X-KTV-Session-ID'] = val

    def dispatch(self, method):
        # Đảm bảo định danh phiên KTV độc lập theo từng trình duyệt (chống đụng độ IP NAT phòng đào tạo)
        self._has_explicit_ktv_id = False
        raw_ktv_id = self._get_or_create_ktv_id()
        self._base_ktv_id = _sanitize_ktv_id_fallback(raw_ktv_id)
        self._ktv_id = self._base_ktv_id
        self._mesh_node_checked = False
        self._mesh_node_id = None
        self._mesh_node_invalid = False
        self._set_ktv_header(self._ktv_id)

        # Chuyen tiep /api/* -> PHP noi bo (browser chi can 1 cong 8080)
        # Ngoai tru /api/v1/data/* thuoc ve simulator ONT BE6500C
        path_only = self.path.split('?')[0]
        if method in ('GET', 'HEAD') and path_only in ('/health/live', '/healthz'):
            body = b'{"ok":true,"service":"dispatcher"}'
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            if method != 'HEAD':
                self.wfile.write(body)
            return

        if is_sensitive_path(path_only):
            self.send_error(404, 'Not Found')
            return

        # /login va /login/ (kem theo query ?redirect=...) LUON LUON phai mo duoc
        # trang dang nhap. Mot so client cu hoac JS bi cache trong browser van dieu
        # huong toi /login/ khi phien het han; redirect sang /login/index.html de
        # tranh 404 khi phuc vu tren cac front-server khong tu dong resolve
        # thu muc ra index.html (vi du: Render).
        if method in ('GET', 'HEAD') and path_only in ('/login', '/login/'):
            query = self.path.split('?', 1)[1] if '?' in self.path else ''
            self.send_response(302)
            self.send_header('Location', '/login/index.html' + (('?' + query) if query else ''))
            self.send_header('Content-Length', '0')
            self.end_headers()
            return
        if path_only == '/mesh-lab.html' and method in ('GET', 'HEAD'):
            allowed, _, err_code = self._evaluate_mesh_lab_auth()
            if not allowed:
                msg = (
                    'Phiên Mesh Lab không khớp người dùng hiện tại.'
                    if err_code == 'ktv_session_mismatch'
                    else 'Trang Lab Đấu Nối (Mesh) hiện chỉ dành cho tài khoản từ Admin - FTC trở lên.'
                )
                body = (
                    '<!doctype html><html lang="vi"><head><meta charset="utf-8">'
                    '<title>403 Forbidden - Mesh Lab</title></head>'
                    '<body style="background:#020617;color:#f8fafc;font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center;">'
                    f'<div><h2>403 Forbidden</h2><p>{msg}</p></div></body></html>'
                ).encode('utf-8')
                self.close_connection = True
                self.send_response(403)
                self.send_header('Connection', 'close')
                self.send_header('Content-Type', 'text/html; charset=utf-8')
                self.send_header('Cache-Control', 'no-store')
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                if method != 'HEAD':
                    self.wfile.write(body)
                return

        if path_only == '/api/mesh-lab' or path_only.startswith('/api/mesh-lab/'):
            return self._handle_mesh_lab_api(method)

        if path_only == '/mesh-node' or path_only.startswith('/mesh-node/'):
            if not _MESH_NODE_PREFIX_RE.match(path_only):
                self.send_error(400, 'Invalid mesh node id')
                return
            is_static_mesh_asset = method in ('GET', 'HEAD') and os.path.splitext(path_only.lower())[1] in (
                '.js', '.css', '.png', '.jpg', '.jpeg', '.gif', '.svg', '.ico', '.webp', '.woff', '.woff2', '.ttf', '.eot'
            )
            if not is_static_mesh_asset:
                auth_ctx = self._resolve_mesh_auth_context()
                if auth_ctx.get('is_mock'):
                    if not _is_mesh_lab_allowed_role(auth_ctx.get('mock_role', '')):
                        self._send_mesh_forbidden_json('mesh_lab_beta_restricted')
                        return
                elif not auth_ctx.get('authenticated'):
                    if auth_ctx.get('is_prod') or not auth_ctx.get('is_local') or _extract_auth_cookies(self.headers.get('Cookie', ''))[0]:
                        self._send_mesh_forbidden_json('mesh_lab_beta_restricted')
                        return
                elif not _is_mesh_lab_allowed_role(auth_ctx.get('role', ''), auth_ctx.get('manage_database', False)):
                    self._send_mesh_forbidden_json('mesh_lab_beta_restricted')
                    return
                elif self._detect_ktv_idor_mismatch(auth_ctx):
                    self._send_mesh_forbidden_json('ktv_session_mismatch')
                    return
                elif not _is_mesh_super_admin_ctx(auth_ctx.get('role', ''), auth_ctx.get('manage_database', False)) and auth_ctx.get('session_ktv_id'):
                    self._base_ktv_id = auth_ctx['session_ktv_id']
                    self._ktv_id = auth_ctx['session_ktv_id']
                    self._ktv_from_auth_session = True

        if (path_only == '/api' or path_only.startswith('/api/')) and not path_only.startswith('/api/v1/data/') and not path_only.startswith('/mesh-node/'):
            return self._proxy_api(method)

        # Chuyen tiep /admin/* va /admin-static/* -> Django Admin
        if (path_only == '/admin' or path_only.startswith('/admin/')
                or path_only.startswith('/admin-static/')):
            return self._proxy_django(method)

        # Mount dashboard (thu muc dashboard-authen) thanh /dashboard/*.
        # Xu ly TRUOC detect_simulator de tranh bi cookie current_sim cua sim 'cuop' request.
        if method in ('GET', 'HEAD') and (path_only == '/dashboard' or path_only.startswith('/dashboard/') or path_only == '/dashboard-authen' or path_only.startswith('/dashboard-authen/')):
            parts = self.path.split('?', 1)
            prefix = '/dashboard-authen' if path_only.startswith('/dashboard-authen') else '/dashboard'
            sub = parts[0][len(prefix):]
            if sub == '':
                sub = '/'
            if not sub.startswith('/'):
                sub = '/' + sub
            if sub not in DASHBOARD_PUBLIC_PATHS:
                self.send_error(404, 'Not Found')
                return
            original_path = self.path
            original_directory = self.directory
            try:
                self.path = sub + (('?' + parts[1]) if len(parts) > 1 else '')
                self.directory = DASHBOARD_DIR
                return super().do_HEAD() if method == 'HEAD' else super().do_GET()
            finally:
                # A handler instance can serve multiple HTTP/1.1 requests on
                # the same keep-alive connection. Never leak the dashboard
                # document root into the next Portal request.
                self.path = original_path
                self.directory = original_directory

        sim_id = self.detect_simulator()
        if getattr(self, '_mesh_node_invalid', False):
            self.send_error(400, 'Invalid mesh node id')
            return
        if sim_id:
            mod = SIM_MODULES[sim_id]
            active_node_id = getattr(self, '_mesh_node_id', None)
            if active_node_id and mesh_sync_adapter:
                self._ktv_id = mesh_sync_adapter.make_node_session_key(self._base_ktv_id, active_node_id)
                self._set_ktv_header(self._ktv_id)
            original_class = self.__class__
            original_directory = getattr(self, 'directory', None)
            original_send_response = self.send_response
            original_send_header = self.send_header
            original_end_headers = self.end_headers
            real_wfile = self.wfile
            cache_control_sent = False
            content_length_sent = False
            resp_status = 200
            pending_headers = []
            resp_content_type = ''
            resp_content_encoding = ''
            capturing_html = False
            capture_buf = None
            headers_flushed = False
            try:
                handler_class = SIM_HANDLERS[sim_id]
                self.__class__ = handler_class
                if hasattr(mod, 'ROOT'):
                    self.directory = getattr(mod, 'ROOT')
                elif hasattr(mod, 'WWW'):
                    self.directory = getattr(mod, 'WWW')
                else:
                    sim_dir_candidates = [
                        os.path.join(BASE_DIR, "simulators", sim_id, "www"),
                        os.path.join(BASE_DIR, sim_id, "www"),
                        os.path.join(BASE_DIR, "simulators", sim_id),
                        os.path.join(BASE_DIR, sim_id),
                    ]
                    for cand in sim_dir_candidates:
                        if os.path.isdir(cand):
                            self.directory = cand
                            break

                def _rewrite_location_value(value):
                    if active_node_id:
                        mn_prefix = '/mesh-node/' + active_node_id
                        if value.startswith('/'):
                            if value.startswith(mn_prefix + '/') or value == mn_prefix:
                                return value
                            if value.startswith('/' + sim_id + '/') or value == '/' + sim_id:
                                return mn_prefix + value
                            return mn_prefix + '/' + sim_id + value
                        if '://' in value:
                            try:
                                parsed = urlparse(value)
                                ppath = parsed.path or '/'
                                qstr = ('?' + parsed.query) if parsed.query else ''
                                if ppath.startswith(mn_prefix + '/') or ppath == mn_prefix:
                                    return ppath + qstr
                                if ppath.startswith('/' + sim_id + '/') or ppath == '/' + sim_id:
                                    return mn_prefix + ppath + qstr
                                return mn_prefix + '/' + sim_id + ppath + qstr
                            except Exception:
                                return value
                        return value
                    if value.startswith('/') and not value.startswith('/' + sim_id + '/') and value != '/' + sim_id:
                        return '/' + sim_id + value
                    if '://' in value:
                        try:
                            parsed = urlparse(value)
                            if parsed.path.startswith('/') and not parsed.path.startswith('/' + sim_id + '/') and parsed.path != '/' + sim_id:
                                return '/' + sim_id + parsed.path + (('?' + parsed.query) if parsed.query else '')
                        except Exception:
                            pass
                    return value

                def custom_send_response(code, message=None):
                    nonlocal resp_status
                    resp_status = int(code)
                    return original_send_response(code, message)
                if active_node_id and method != 'HEAD':
                    self.send_response = custom_send_response

                def custom_send_header(keyword, value):
                    nonlocal cache_control_sent, content_length_sent, resp_content_type, resp_content_encoding
                    if keyword.lower() == 'content-length':
                        content_length_sent = True
                    response_path = self.path.split('?', 1)[0].lower()
                    extension = os.path.splitext(response_path)[1]
                    static_extensions = {
                        '.js', '.css', '.jg', '.png', '.jpg', '.jpeg', '.gif', '.svg',
                        '.ico', '.webp', '.woff', '.woff2', '.ttf', '.eot', '.map',
                    }
                    is_static = method in ('GET', 'HEAD') and extension in static_extensions
                    if keyword.lower() == 'cache-control':
                        # Nếu handler con gửi no-store / no-cache cho tài nguyên tĩnh,
                        # bỏ qua để custom_end_headers gán cache tối ưu (chống cạn kiệt băng thông Render khi 60 KTV thao tác)
                        if is_static:
                            if 'no-store' in value.lower() or 'no-cache' in value.lower():
                                return
                        cache_control_sent = True
                    if keyword.lower() in ('pragma', 'expires') and is_static:
                        return
                    if keyword.lower() == 'set-cookie' and is_static:
                        return
                    if keyword.lower() == 'location':
                        value = _rewrite_location_value(value)
                    if active_node_id and method != 'HEAD':
                        kl = keyword.lower()
                        if kl == 'content-type':
                            resp_content_type = str(value)
                        elif kl == 'content-encoding':
                            resp_content_encoding = str(value).strip().lower()
                        pending_headers.append((keyword, value))
                        return
                    original_send_header(keyword, value)
                self.send_header = custom_send_header

                def _emit_cookies_and_cache():
                    response_path = self.path.split('?', 1)[0].lower()
                    extension = os.path.splitext(response_path)[1]
                    static_extensions = {
                        '.js', '.css', '.jg', '.png', '.jpg', '.jpeg', '.gif', '.svg',
                        '.ico', '.webp', '.woff', '.woff2', '.ttf', '.eot', '.map',
                    }
                    is_static = method in ('GET', 'HEAD') and extension in static_extensions
                    is_background_reset = (
                        response_path in ('/api/reset', '/ftc_dat_lai', '/ftc-dat-bai', '/sim-reset-session', '/ftc_trang_thai', '/ftc_bang_cho')
                        or (self.headers.get('X-FTC-Simulator-Reset') or '').strip().lower() == 'current-session'
                    )
                    if not is_static:
                        if not active_node_id and not is_background_reset:
                            original_send_header('Set-Cookie', f'current_sim={sim_id}; Path=/; SameSite=Lax')
                        base_cookie_id = getattr(self, '_base_ktv_id', None) or getattr(self, '_ktv_id', None)
                        if base_cookie_id and 'ktv_client_id=' not in self.headers.get('Cookie', ''):
                            http_only = '; HttpOnly' if getattr(self, '_ktv_from_auth_session', False) else ''
                            original_send_header('Set-Cookie', f'ktv_client_id={base_cookie_id}; Path=/; SameSite=Lax{http_only}')
                    if not cache_control_sent:
                        if is_static:
                            filename = os.path.basename(response_path)
                            if re.search(r'(?:^|[._-])[a-f0-9]{8,}(?:[._-]|$)', filename) or '?v=' in self.path:
                                cache_value = 'public, max-age=31536000, immutable'
                            else:
                                cache_value = 'public, max-age=86400, stale-while-revalidate=86400'
                        elif response_path in ('/ubus', '/sim-reset-session', '/api/reset', '/ftc-dat-bai', '/ftc_trang_thai', '/ftc_bang_cho') \
                                or response_path.startswith('/api/'):
                            cache_value = 'no-store'
                        else:
                            cache_value = 'no-cache, must-revalidate'
                        original_send_header('Cache-Control', cache_value)
                    # HTTP/1.0 simulator handlers (or responses without Content-Length, or under high pool load) must
                    # close the socket so HTTP/1.1 reverse proxies do not hang and worker threads are freed immediately.
                    if (
                        getattr(handler_class, 'protocol_version', 'HTTP/1.0') < 'HTTP/1.1'
                        or not content_length_sent
                        or _should_shed_keepalive()
                    ):
                        self.close_connection = True
                        original_send_header('Connection', 'close')

                def custom_end_headers():
                    nonlocal capturing_html, capture_buf, headers_flushed
                    if active_node_id and method != 'HEAD':
                        if (
                            resp_status < 300
                            and 'text/html' in resp_content_type.lower()
                            and resp_content_encoding in ('', 'gzip')
                        ):
                            capturing_html = True
                            capture_buf = io.BytesIO()
                            self.wfile = capture_buf
                            return
                        for hk, hv in pending_headers:
                            original_send_header(hk, hv)
                        _emit_cookies_and_cache()
                        headers_flushed = True
                        original_end_headers()
                        return
                    _emit_cookies_and_cache()
                    headers_flushed = True
                    original_end_headers()
                self.end_headers = custom_end_headers

                handler_method = getattr(self, 'do_' + method, None)
                if handler_method is None:
                    self.send_error(501, 'Unsupported method')
                    return
                res = handler_method()
                if active_node_id and method == 'POST' and sim_id == 'sim_ax3000hv2' and 'reset' not in self.path.lower():
                    try:
                        _hv2_st = mod.get_client_state(self._ktv_id)
                        if isinstance(_hv2_st, dict):
                            _hv2_st['_webgui_touched'] = True
                            if 'mesh_basic_setting' in self.path.lower() or 'mesh_basic_setting' in (self.headers.get('Referer') or '').lower():
                                _hv2_st['_mesh_setting_saved'] = True
                    except Exception:
                        pass
                if capturing_html and capture_buf is not None:
                    self.wfile = real_wfile
                    raw_html = capture_buf.getvalue()
                    if resp_content_encoding == 'gzip':
                        try:
                            raw_html = gzip.decompress(raw_html)
                        except Exception:
                            raw_html = capture_buf.getvalue()
                            resp_content_encoding = ''
                    body_out = _inject_mesh_node_shim(raw_html, active_node_id, sim_id)
                    if resp_content_encoding == 'gzip':
                        body_out = gzip.compress(body_out, compresslevel=6)
                    for hk, hv in pending_headers:
                        if hk.lower() in ('content-length', 'etag'):
                            continue
                        if hk.lower() == 'content-encoding' and not resp_content_encoding:
                            continue
                        original_send_header(hk, hv)
                    original_send_header('Content-Length', str(len(body_out)))
                    content_length_sent = True
                    _emit_cookies_and_cache()
                    headers_flushed = True
                    original_end_headers()
                    if body_out:
                        real_wfile.write(body_out)
                return res
            except (ConnectionResetError, ConnectionAbortedError, BrokenPipeError):
                return
            except Exception as e:
                import traceback
                print(f"Error in {sim_id} {method}: {e}")
                _log_dispatcher_event('error', 'simulator_dispatch_error', sim_id=sim_id, method=method, path=self.path.split('?')[0], error=str(e))
                traceback.print_exc()
                self.wfile = real_wfile
                self.__class__ = original_class
                if not headers_flushed:
                    try:
                        if hasattr(self, '_headers_buffer'):
                            self._headers_buffer.clear()
                        self.send_error(500, 'Internal Server Error')
                    except (ConnectionResetError, ConnectionAbortedError, BrokenPipeError):
                        pass
                return
            finally:
                self.wfile = real_wfile
                self.__class__ = original_class
                if original_directory is not None:
                    self.directory = original_directory
                self.send_response = original_send_response
                self.send_header = original_send_header
                self.end_headers = original_end_headers
        
        # Nếu không trúng simulator nào -> phục vụ file tĩnh của Portal
        if method in ('GET', 'HEAD') and is_public_root_path(path_only):
            # Set default index.html if pointing to a directory
            path = self.path.split('?')[0]
            if path == '/':
                self.path = '/index.html'
            if path == '/portal.html' or path.startswith(PORTAL_BUNDLE_PREFIX):
                if self._serve_portal_bundle_or_html(method, path):
                    return
            return super().do_HEAD() if method == 'HEAD' else super().do_GET()
        else:
            self.send_error(404, "Not Found")

    def _serve_portal_bundle_or_html(self, method: str, path: str) -> bool:
        """Serve rewritten portal.html and its single immutable device-scripts bundle."""
        if path == '/portal.html' and ('nobundle=1' in self.path):
            return False
        state = get_portal_bundle_state()
        if state is None:
            if path.startswith(PORTAL_BUNDLE_PREFIX):
                _log_dispatcher_event('warning', 'stale_portal_bundle_404', path=path, reason='bundle_state_unavailable')
                self.send_error(404, 'File not found')
                return True
            return False

        if path.startswith(PORTAL_BUNDLE_PREFIX) and path != state['bundle_url']:
            _log_dispatcher_event('warning', 'stale_portal_bundle_404', path=path, expected=state['bundle_url'])
            self.send_error(404, 'File not found')
            return True

        mtime = state['mtime']
        if 'If-Modified-Since' in self.headers and 'If-None-Match' not in self.headers:
            try:
                ims_dt = parsedate_to_datetime(self.headers.get('If-Modified-Since'))
                if int(ims_dt.timestamp()) >= int(mtime):
                    self.send_response(304)
                    self.end_headers()
                    return True
            except Exception:
                pass

        want_gzip = accepts_gzip(self.headers.get('Accept-Encoding', ''))
        if path == '/portal.html':
            ctype = 'text/html; charset=utf-8'
            payload = state['portal_html_gzip'] if want_gzip else state['portal_html']
            compressed = want_gzip
        else:
            ctype = 'application/javascript; charset=utf-8'
            payload = state['bundle_gzip'] if want_gzip else gzip.decompress(state['bundle_gzip'])
            compressed = want_gzip

        self.send_response(200)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(payload)))
        self.send_header('Last-Modified', self.date_time_string(mtime))
        if compressed:
            self.send_header('Content-Encoding', 'gzip')
            self.send_header('Vary', 'Accept-Encoding')
        self.end_headers()
        if method != 'HEAD' and payload:
            try:
                self.wfile.write(payload)
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
                pass
        return True

    def do_GET(self):
        self.dispatch('GET')

    def do_POST(self):
        self.dispatch('POST')
        
    def do_DELETE(self):
        self.dispatch('DELETE')

    def do_HEAD(self):
        self.dispatch('HEAD')

    def do_OPTIONS(self):
        self.dispatch('OPTIONS')

    def do_PUT(self):
        self.dispatch('PUT')

    def do_PATCH(self):
        self.dispatch('PATCH')


try:
    DISPATCHER_MAX_THREADS = max(16, min(int(os.environ.get('DISPATCHER_MAX_THREADS', '192') or '192'), 512))
except ValueError:
    DISPATCHER_MAX_THREADS = 192


class _BoundedPoolHTTPServerMixin:
    daemon_threads = True

    def _ensure_pool(self):
        pool = getattr(self, '_request_pool', None)
        if pool is None:
            pool = ThreadPoolExecutor(
                max_workers=DISPATCHER_MAX_THREADS,
                thread_name_prefix='ftc-http',
            )
            self._request_pool = pool
        return pool

    def process_request(self, request, client_address):
        try:
            self._ensure_pool().submit(self.process_request_thread, request, client_address)
        except RuntimeError:
            self.close_request(request)

    def server_close(self):
        pool = getattr(self, '_request_pool', None)
        self._request_pool = None
        if pool is not None:
            pool.shutdown(wait=False, cancel_futures=True)
        super().server_close()


class DualStackServer(_BoundedPoolHTTPServerMixin, ThreadingHTTPServer):
    address_family = socket.AF_INET6
    daemon_threads = True
    # Windows SO_REUSEADDR cho phep bind trung cong -> chi bat tren Linux/Docker
    allow_reuse_address = (os.name != 'nt')
    request_queue_size = 8192

    def server_bind(self):
        try:
            self.socket.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)
        except (AttributeError, OSError):
            pass
        super().server_bind()

    def handle_error(self, request, client_address):
        exc_type, exc_val, _ = sys.exc_info()
        if exc_type in (ConnectionResetError, ConnectionAbortedError, BrokenPipeError, socket.timeout, TimeoutError):
            return
        super().handle_error(request, client_address)


def listening_pids(local_target):
    """Tra ve tap PID cac tien trinh dang LISTENING co dia chi cuc bo la local_target.
    local_target vi du: '127.0.0.1:8082' hoac '8080' (moi dia chi)."""
    pids = set()
    try:
        out = subprocess.run(['netstat', '-ano'], capture_output=True, text=True, timeout=10).stdout
    except Exception:
        return pids
    for line in out.splitlines():
        if 'LISTENING' not in line.upper():
            continue
        parts = line.split()
        if len(parts) < 5 or not parts[-1].isdigit():
            continue
        local = parts[1]
        if local_target.isdigit():
            match = local.endswith(':' + local_target)
        else:
            match = local == local_target
        if match:
            pids.add(int(parts[-1]))
    return pids


def process_name(pid):
    """Ten tien trinh (chu thuong) theo PID; tra ve '' neu khong lay duoc."""
    try:
        import psutil
        return psutil.Process(pid).name().lower()
    except Exception:
        pass
    try:
        return subprocess.run(
            ['tasklist', '/fi', 'PID eq %d' % pid, '/fo', 'csv', '/nh'],
            capture_output=True, text=True, timeout=3
        ).stdout.lower()
    except Exception:
        return ''


def kill_pid(pid):
    """Dong tien trinh theo PID bang psutil truoc, fallback ve taskkill."""
    try:
        import psutil
        p = psutil.Process(pid)
        for child in p.children(recursive=True):
            try:
                child.kill()
            except Exception:
                pass
        p.kill()
        return
    except Exception:
        pass
    try:
        subprocess.run(['taskkill', '/pid', str(pid), '/f', '/t'],
                       capture_output=True, text=True, timeout=5)
    except Exception:
        pass


def wait_port_free(port, timeout=3.0, step=0.3):
    """Doi den khi cong port khong con LISTENING nao (sau taskkill bat dong bo).
    Tra ve True neu da free trong thoi gian cho, False neu van con."""
    waited = 0.0
    while waited < timeout:
        if not listening_pids(str(port)):
            return True
        time.sleep(step)
        waited += step
    return not listening_pids(str(port))


def kill_orphan_php():
    """Dong PHP mo coi (php -S) dang lang nghe 127.0.0.1:API_PORT tu lan chay truoc.
    Chi dong process php.exe tren dung cong API noi bo, khong dong server khac."""
    for pid in listening_pids('127.0.0.1:%d' % API_PORT):
        if 'php' not in process_name(pid):
            continue
        kill_pid(pid)
        print('[API] Da dong PHP mo coi (pid %d) tren 127.0.0.1:%d.' % (pid, API_PORT))


def start_php_api():
    """Tu dong chay PHP API server neu co the (tam dung khi START_PHP=0)."""
    if os.environ.get('START_PHP', '1') == '0':
        print("[API] START_PHP=0 -> khong tu dong chay PHP.")
        return None

    php = shutil.which('php')
    if not php:
        print("[API] KHONG tim thay php trong PATH -> bo qua. Chay thu cong: php -S 0.0.0.0:%d -t ." % API_PORT)
        return None

    # Tu dong dong PHP mo coi cua lan chay truoc (neu co)
    kill_orphan_php()

    # Xoa file cache catalog tam (TTL 6h) de dong bo ngay khi khoi dong lai
    catalog_cache_dir = os.path.join(tempfile.gettempdir(), 'ftc-catalog-cache')
    for cache_name in ('learning_catalog.json', 'active_labs.json'):
        cache_path = os.path.join(catalog_cache_dir, cache_name)
        if os.path.isfile(cache_path):
            try:
                os.remove(cache_path)
            except OSError:
                pass

    # Doi cho cong that su gia phong sau taskkill (bat dong bo)
    if not wait_port_free(API_PORT):
        print("[API] CANH BAO: cong %d van co server la (khong phai PHP) -> dung chung, /api/* co the loi." % API_PORT)
        return None

    try:
        log_path = os.path.join(BASE_DIR, 'php_api.log')
        env = dict(os.environ)
        if not (env.get('MESH_GRANT_SECRET') or '').strip():
            env['MESH_GRANT_SECRET'] = _get_mesh_grant_signing_secret()
        workers = env.get('PHP_API_WORKERS') or str(max(8, (os.cpu_count() or 4) * 2))
        env.setdefault('PHP_CLI_SERVER_WORKERS', workers)
        with open(log_path, 'a', encoding='utf-8', errors='replace') as log_file:
            proc = subprocess.Popen(
                [php, '-d', 'post_max_size=30M', '-d', 'upload_max_filesize=30M', '-d', 'memory_limit=512M',
                 '-S', '127.0.0.1:%d' % API_PORT, '-t', BASE_DIR],
                cwd=BASE_DIR,
                env=env,
                stdout=log_file,
                stderr=subprocess.STDOUT,
            )
        print("[API] PHP noi bo chi lang nghe 127.0.0.1:%d (workers: %s, pid %d, log: %s)" % (API_PORT, env['PHP_CLI_SERVER_WORKERS'], proc.pid, log_path))
        print("[API] /api/* duoc dispatcher proxy tu http://127.0.0.1:%d" % PORT)
        return proc
    except Exception as exc:
        print("[API] Khong chay duoc PHP: %s" % exc)
        return None


def kill_orphan_django():
    """Dong Django Admin mo coi dang lang nghe 127.0.0.1:DJANGO_PORT tu lan chay truoc."""
    for pid in listening_pids('127.0.0.1:%d' % DJANGO_PORT):
        kill_pid(pid)
        print('[ADMIN] Da dong Django mo coi (pid %d) tren 127.0.0.1:%d.' % (pid, DJANGO_PORT))


def start_django_admin():
    """Tu dong chay Django Admin server tren port noi bo DJANGO_PORT (8083)."""
    if os.environ.get('START_DJANGO', '1') == '0':
        print("[ADMIN] START_DJANGO=0 -> khong tu dong chay Django.")
        return None

    manage_py = os.path.join(BASE_DIR, 'admin_app', 'manage.py')
    if not os.path.isfile(manage_py):
        return None

    kill_orphan_django()

    if not wait_port_free(DJANGO_PORT):
        print("[ADMIN] CANH BAO: cong %d chua giai phong." % DJANGO_PORT)
        return None

    try:
        log_path = os.path.join(BASE_DIR, 'django_admin.log')
        env = dict(os.environ)
        env.setdefault('DJANGO_SETTINGS_MODULE', 'admin_site.settings')
        with open(log_path, 'a', encoding='utf-8', errors='replace') as log_file:
            proc = subprocess.Popen(
                [sys.executable, manage_py, 'runserver', f'127.0.0.1:{DJANGO_PORT}', '--noreload'],
                cwd=BASE_DIR,
                env=env,
                stdout=log_file,
                stderr=subprocess.STDOUT,
            )
        print("[ADMIN] Django Admin noi bo chi lang nghe 127.0.0.1:%d (pid %d)" % (DJANGO_PORT, proc.pid))
        print("[ADMIN] /admin/ duoc dispatcher proxy tu http://127.0.0.1:%d/admin/" % PORT)
        return proc
    except Exception as exc:
        print("[ADMIN] Khong chay duoc Django Admin: %s" % exc)
        return None


def start_server():
    os.chdir(BASE_DIR)

    # 0. Tu dong nhan dien che do Production (> 1.000 KTV Toan Quoc)
    is_prod = (
        '--prod' in sys.argv
        or os.environ.get('PRODUCTION', '0') == '1'
        or os.environ.get('PROD', '0') == '1'
    )
    if is_prod and not os.environ.get('INSIDE_DOCKER_CONTAINER'):
        prod_compose = os.path.join(BASE_DIR, 'docker-compose.prod.yml')
        docker_bin = shutil.which('docker')
        if docker_bin and os.path.isfile(prod_compose):
            print("=" * 65)
            print("   HE THONG GIA LAP MANG FPT - CHE DO PRODUCTION")
            print("   Tu dong khoi dong cum Nginx + Workers (> 1.000 KTV)...")
            print("=" * 65)
            try:
                if '--stop' in sys.argv or '--down' in sys.argv:
                    subprocess.run([docker_bin, 'compose', '-f', prod_compose, 'down'], cwd=BASE_DIR)
                else:
                    subprocess.run([docker_bin, 'compose', '-f', prod_compose, 'up', '--build'], cwd=BASE_DIR)
                return
            except KeyboardInterrupt:
                print("\nDa dung cum Production.")
                return
            except Exception as e:
                print(f"[CANH BAO] Loi khi chay Docker Compose: {e}")
                print("Chuyen ve chay truc tiep bang Master Dispatcher...")

    # Chong chay 2 instance: neu cong PORT da co trinh lang nghe -> tu dong tat instance cu cua minh
    owners = listening_pids(str(PORT))
    foreign = []
    for pid in sorted(owners):
        name = process_name(pid)
        if 'python' in name or name.strip().startswith('"py'):
            print("[API] Phat hien instance cu (pid %d) dang giu cong %d -> tu dong tat." % (pid, PORT))
            kill_pid(pid)
        else:
            foreign.append(pid)

    if foreign:
        print("=" * 65)
        print("   [LOI] Cong %d bi tien trinh khac (khong phai run_all.py) chiem giu!" % PORT)
        print("   PID: %s" % ", ".join(str(p) for p in foreign))
        print("   Hay tu tat no roi chay lai, vi du:")
        print("     Get-NetTCPConnection -LocalPort %d -State Listen | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }" % PORT)
        print("=" * 65)
        return

    if owners and not wait_port_free(PORT, timeout=4.5):
        print("[LOI] Cong %d chua duoc giai phong, tu bo." % PORT)
        return

    php_proc = start_php_api()
    django_proc = start_django_admin()

    try:
        srv = DualStackServer(('::', PORT), MasterDispatcher)
    except (OSError, ValueError):
        def _fallback_handle_error(self, request, client_address):
            exc_type, exc_val, _ = sys.exc_info()
            if exc_type in (ConnectionResetError, ConnectionAbortedError, BrokenPipeError):
                return
            super(type(self), self).handle_error(request, client_address)

        fallback_srv = type('IPv4Server', (_BoundedPoolHTTPServerMixin, ThreadingHTTPServer), {
            'allow_reuse_address': False,
            'request_queue_size': 8192,
            'handle_error': _fallback_handle_error,
        })
        srv = fallback_srv(('0.0.0.0', PORT), MasterDispatcher)
    srv.daemon_threads = True
    print("=" * 65)
    print("   HE THONG GIA LAP MANG FPT - MASTER DISPATCHER")
    print("   Tat ca chay tren 1 cong duy nhat (single-port 8080)!")
    print(f"   Portal + Devices + API: http://127.0.0.1:{PORT}")
    print(f"   Quan tri Admin Panel:   http://127.0.0.1:{PORT}/admin/")
    print(f"   API noi bo (/api/*) ->  PHP (127.0.0.1:{API_PORT})")
    print(f"   Admin (/admin/*)    ->  Django (127.0.0.1:{DJANGO_PORT})")
    print(f"   TCP Queue Backlog:      8192 ket noi cho")
    print("=" * 65)

    # Khởi động DB Guardian: monitor Neon storage, dọn session, thu hồi Django Admin nhàn rỗi
    if db_guardian is not None:
        if hasattr(db_guardian, 'register_idle_reaper'):
            db_guardian.register_idle_reaper(reap_idle_django_admin)
        _guardian_enabled = os.environ.get('DB_GUARDIAN_ENABLED', '1').strip() != '0'
        db_guardian.start(enabled=_guardian_enabled)

    def _handle_shutdown_signal(_signum, _frame):
        raise SystemExit(0)

    for _sig_name in ('SIGTERM', 'SIGINT'):
        _sig = getattr(signal, _sig_name, None)
        if _sig is not None:
            try:
                signal.signal(_sig, _handle_shutdown_signal)
            except (ValueError, OSError):
                pass

    # Pre-warm portal devices bundle before serving concurrent user bursts
    try:
        get_portal_bundle_state()
    except Exception:
        pass

    try:
        srv.serve_forever()
    except (KeyboardInterrupt, SystemExit):
        print("\nDa tat may chu.")
    finally:
        stop_lazy_django_admin()
        if php_proc is not None:
            php_proc.terminate()
        if django_proc is not None:
            django_proc.terminate()

if __name__ == "__main__":
    start_server()
