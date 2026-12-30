#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
MAY CHU GIA LAP — ONT AX1800GZ (ZTE F6600)
==========================================
Chay:  python server.py [cong]     (mac dinh: 8086)
Mo:    http://localhost:8086/
"""
import os
import re
import sys
import json
import hashlib
import secrets
import threading
import mimetypes
import urllib.parse
from collections import OrderedDict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

try:
    sys.stdout.reconfigure(encoding='utf-8', errors='backslashreplace')
    sys.stderr.reconfigure(encoding='utf-8', errors='backslashreplace')
except Exception:
    pass

_HERE = os.path.dirname(os.path.abspath(__file__))
try:
    from .config_store import KHO
    from . import render
except ImportError:
    if _HERE not in sys.path:
        sys.path.insert(0, _HERE)
    from config_store import KHO
    import render

_DEV = os.path.abspath(os.path.join(_HERE, ".."))
ROOT = _DEV
_REF_HTML = os.path.join(_DEV, "reference", "html")
_REF_JS = os.path.join(_DEV, "reference", "js")
_REF_CSS = os.path.join(_DEV, "reference", "css")
_REF_IMG = os.path.join(_DEV, "reference", "img")
_REF_FONTS = os.path.join(_DEV, "reference", "fonts")

CONG = int(sys.argv[1]) if (len(sys.argv) > 1 and sys.argv[1].isdigit()) else 8086

# Quan ly phien dang nhap theo SID cookie va phien KTV doc lap
_AUTH_LOCK = threading.RLock()
_DEFAULT_NONCE = "78389087"
_nonce_theo_ktv = OrderedDict()
_MAX_NONCE_ENTRIES = 5000
_MAX_AUTH_SESSIONS = 10000


class _BoundedAuthSet:
    """Thread-safe LRU-bounded set semantics for auth tokens without global clear()."""

    def __init__(self, max_entries: int = _MAX_AUTH_SESSIONS):
        self._max_entries = max(200, int(max_entries))
        self._items = OrderedDict()

    def add(self, key):
        if not key:
            return
        with _AUTH_LOCK:
            if key in self._items:
                self._items.move_to_end(key)
                return
            while len(self._items) >= self._max_entries:
                self._items.popitem(last=False)
            self._items[key] = True

    def discard(self, key):
        if not key:
            return
        with _AUTH_LOCK:
            self._items.pop(key, None)

    def __contains__(self, key):
        with _AUTH_LOCK:
            return key in self._items

    def __len__(self):
        with _AUTH_LOCK:
            return len(self._items)

    def __iter__(self):
        with _AUTH_LOCK:
            return iter(list(self._items.keys()))


_phien_xac_thuc = _BoundedAuthSet(_MAX_AUTH_SESSIONS)


_AX1800_TARGET_TOP_RE = re.compile(r'(\btarget\s*=\s*)(["\']?)_top\2', re.IGNORECASE)
_AX1800_TOP_LOC_RE = re.compile(r'\b(?:window\.)?top\.(?:window\.)?location\b')
_AX1800_PARENT_LOC_RE = re.compile(r'\b(?:window\.)?parent\.(?:window\.)?location\b')
_AX1800_ROOT_EXPR = "(window.__ax1800Root?window.__ax1800Root():window)"
_AX1800_OPEN_GUARD = (
    '<script data-ax1800-guard="1">(function(){try{'
    'if(!window.__ax1800Root){'
    'window.__ax1800Root=function(){try{var c=window;for(var i=0;i<6;i++){'
    'if(!c.parent||c.parent===c)break;'
    'var pp="";try{var cd=c.parent.document;pp=cd&&cd.location&&cd.location.pathname||"";}catch(e){}'
    'if(pp.indexOf("/sim_ax1800gz")===-1&&pp.indexOf("/ax1800gz")===-1)break;'
    'c=c.parent;}return c;}catch(e){return window;}};}'
    'if(!window._ftcAx1800NavGuard){window._ftcAx1800NavGuard=true;'
    'if(typeof window.open==="function"&&!window._ftcAx1800OrigOpen){'
    'window._ftcAx1800OrigOpen=window.open;'
    'window.open=function(u){try{if(u){var p=new URL(String(u),window.location.href);if(p.origin!==window.location.origin)return null;}}catch(_e){if(/^(?:https?:)?\\/\\//i.test(String(u||"")))return null;}return window._ftcAx1800OrigOpen.apply(window,arguments);};}'
    'document.addEventListener("click",function(e){try{var a=e.target&&e.target.closest?e.target.closest("a[href]"):null;if(!a)return;var h=a.getAttribute("href")||"";if(!h||h[0]==="#"||/^(?:javascript:|mailto:)/i.test(h))return;var p=new URL(h,window.location.href);if(p.origin!==window.location.origin){e.preventDefault();e.stopPropagation();}}catch(_err){}},true);}'
    '}catch(_g){}})();</script>'
)


def _guard_ax1800gz_html(content):
    was_bytes = isinstance(content, (bytes, bytearray))
    text = content.decode("utf-8", errors="replace") if was_bytes else content
    if not text:
        return content
    guarded = _AX1800_TARGET_TOP_RE.sub(r"\1\2_self\2", text)
    guarded = _AX1800_TOP_LOC_RE.sub(f"{_AX1800_ROOT_EXPR}.location", guarded)
    guarded = _AX1800_PARENT_LOC_RE.sub(f"{_AX1800_ROOT_EXPR}.location", guarded)
    lower = guarded.lower()
    if "_ftcAx1800NavGuard" not in guarded and ("</head>" in lower or "</body>" in lower or "window.open" in lower):
        m_head = re.search(r"</head>", guarded, re.IGNORECASE)
        if m_head:
            guarded = guarded[:m_head.start()] + _AX1800_OPEN_GUARD + guarded[m_head.start():]
        else:
            m_body = re.search(r"</body>", guarded, re.IGNORECASE)
            if m_body:
                guarded = guarded[:m_body.start()] + _AX1800_OPEN_GUARD + guarded[m_body.start():]
            else:
                guarded = _AX1800_OPEN_GUARD + guarded
    return guarded.encode("utf-8") if was_bytes else guarded


class ZteF6600Handler(BaseHTTPRequestHandler):
    def _strip_sim_prefix(self, raw_path):
        for prefix in ("/sim_ax1800gz", "/ax1800gz"):
            if raw_path == prefix:
                return "/"
            if raw_path.startswith(prefix + "/"):
                return raw_path[len(prefix):]
            if raw_path.startswith(prefix + "?"):
                return "/" + raw_path[len(prefix):]
        return raw_path

    def _client_key(self):
        hdr = (self.headers.get("X-KTV-Session-ID", "") or "").strip() if hasattr(self, "headers") else ""
        if hdr:
            return hdr
        raw_path = getattr(self, "path", "")
        if "?_ktv=" in raw_path or "&_ktv=" in raw_path:
            try:
                q = urllib.parse.parse_qs(urllib.parse.urlparse(raw_path).query)
                if "_ktv" in q and q["_ktv"][0]:
                    return q["_ktv"][0].strip()
            except Exception:
                pass
        cookie_hdr = self.headers.get("Cookie", "") if hasattr(self, "headers") else ""
        if cookie_hdr:
            m = re.search(r'(?:ktv_client_id|ftc_session|ax1800gz_sid|PHPSESSID)=([a-zA-Z0-9_-]+)', cookie_hdr)
            if m:
                return m.group(1)
        ref = self.headers.get("Referer", "") if hasattr(self, "headers") else ""
        if ref and "_ktv=" in ref:
            try:
                q = urllib.parse.parse_qs(urllib.parse.urlparse(ref).query)
                if "_ktv" in q and q["_ktv"][0]:
                    return q["_ktv"][0].strip()
            except Exception:
                pass
        sid = self._get_cookie_sid()
        if sid:
            return f"sid:{sid}"
        addr = getattr(self, "client_address", None)
        return str(addr[0]) if addr else "default"

    def _get_cookie_sid(self):
        cookie_hdr = self.headers.get("Cookie", "") if hasattr(self, "headers") else ""
        for pair in cookie_hdr.split(";"):
            parts = pair.strip().split("=", 1)
            if len(parts) == 2 and parts[0] == "SID":
                return parts[1]
        return None

    def _is_authenticated(self):
        sid = self._get_cookie_sid()
        client_key = self._client_key()
        with _AUTH_LOCK:
            if sid and sid in _phien_xac_thuc:
                return True
            return client_key in _phien_xac_thuc

    def _ensure_lab_authenticated(self):
        sid = self._get_cookie_sid()
        if not sid:
            sid = secrets.token_hex(32)
        client_key = self._client_key()
        with _AUTH_LOCK:
            _phien_xac_thuc.add(sid)
            _phien_xac_thuc.add(client_key)
        return sid

    def _send_xml(self, content, status=200):
        data = content.encode("utf-8") if isinstance(content, str) else content
        self.send_response(status)
        self.send_header("Content-Type", "text/xml; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
        self.end_headers()
        self.wfile.write(data)

    def _send_json(self, data_dict, status=200, set_sid=None, clear_sid=False):
        data = json.dumps(data_dict, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        if set_sid:
            self.send_header("Set-Cookie", f"SID={set_sid}; Path=/; HttpOnly; SameSite=Lax")
            self.send_header("Set-Cookie", "_TESTCOOKIESUPPORT=1; Path=/; SameSite=Lax")
        elif clear_sid:
            self.send_header("Set-Cookie", "SID=; Path=/; Max-Age=0; SameSite=Lax")
        self.end_headers()
        self.wfile.write(data)

    def _send_html(self, content, status=200, set_sid=None, clear_sid=False):
        content = _guard_ax1800gz_html(content)
        data = content.encode("utf-8") if isinstance(content, str) else content
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        if set_sid:
            self.send_header("Set-Cookie", f"SID={set_sid}; Path=/; HttpOnly; SameSite=Lax")
            self.send_header("Set-Cookie", "_TESTCOOKIESUPPORT=1; Path=/; SameSite=Lax")
        elif clear_sid:
            self.send_header("Set-Cookie", "SID=; Path=/; Max-Age=0; SameSite=Lax")
        self.send_header("X-Frame-Options", "SAMEORIGIN")
        self.end_headers()
        self.wfile.write(data)

    def _send_static(self, filepath, mime=None):
        if not os.path.exists(filepath):
            self.send_error(404, "File not found")
            return
        if not mime:
            mime, _ = mimetypes.guess_type(filepath)
            if not mime:
                lower = filepath.lower()
                if lower.endswith(".js"):
                    mime = "application/javascript"
                elif lower.endswith(".css"):
                    mime = "text/css"
                elif lower.endswith(".ico"):
                    mime = "image/x-icon"
                elif lower.endswith(".gif"):
                    mime = "image/gif"
                elif lower.endswith(".png"):
                    mime = "image/png"
                elif lower.endswith(".ttf"):
                    mime = "font/ttf"
                elif lower.endswith(".woff2"):
                    mime = "font/woff2"
                elif lower.endswith(".woff"):
                    mime = "font/woff"
                elif lower.endswith(".eot"):
                    mime = "application/vnd.ms-fontobject"
                elif lower.endswith(".svg"):
                    mime = "image/svg+xml"
                else:
                    mime = "application/octet-stream"

        with open(filepath, "rb") as f:
            data = f.read()

        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "public, max-age=86400")
        self.end_headers()
        self.wfile.write(data)

    def _handle_reset(self):
        client_key = self._client_key()
        sid = self._get_cookie_sid()
        if sid:
            _phien_xac_thuc.discard(sid)
            _phien_xac_thuc.discard(f"sid:{sid}")
        _phien_xac_thuc.discard(client_key)
        KHO.dat_lai(client_key)
        self._send_json({"status": "ok", "message": "Reset to factory"}, clear_sid=True)

    def do_GET(self):
        client_key = self._client_key()
        KHO.bind(client_key)
        clean_url = self._strip_sim_prefix(self.path)
        parsed = urllib.parse.urlparse(clean_url)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)
        _type = qs.get("_type", [None])[0]
        _tag = qs.get("_tag", [None])[0]

        if path in ("/api/reset", "/reset_lab", "/resetsession") or qs.get("reset", [None])[0] == "1":
            self._handle_reset()
            return

        if path == "/api/sim-state":
            st = {
                "lan": KHO.doc("lan", {}),
                "wlan24": KHO.doc("wlan24", {}),
                "wlan5": KHO.doc("wlan5", {}),
                "wan_instances": KHO.doc("wan_instances", []),
                "topo": KHO.doc("topo_lua", None),
            }
            self._send_json(st)
            return

        # 1. Tai nguyen tinh
        if path == "/favicon.ico":
            self._send_static(os.path.join(_REF_IMG, "favicon.ico"), "image/x-icon")
            return

        if path.startswith("/jquery/"):
            fname = os.path.basename(path)
            self._send_static(os.path.join(_REF_JS, fname))
            return

        if path.startswith("/css/"):
            fname = os.path.basename(path)
            self._send_static(os.path.join(_REF_CSS, fname))
            return

        if path.startswith("/img/"):
            fname = os.path.basename(path)
            self._send_static(os.path.join(_REF_IMG, fname))
            return

        if path.startswith("/fonts/"):
            fname = os.path.basename(path)
            self._send_static(os.path.join(_REF_FONTS, fname))
            return

        # Direct image/font fallback at root (e.g. /logo_fpt.png, /HGW.png)
        if any(path.lower().endswith(ext) for ext in [".png", ".gif", ".jpg", ".jpeg", ".ico", ".svg"]):
            fname = os.path.basename(path)
            fpath = os.path.join(_REF_IMG, fname)
            if os.path.exists(fpath):
                self._send_static(fpath)
                return

        if any(path.lower().endswith(ext) for ext in [".ttf", ".woff", ".woff2", ".eot"]):
            fname = os.path.basename(path)
            fpath = os.path.join(_REF_FONTS, fname)
            if os.path.exists(fpath):
                self._send_static(fpath)
                return

        # 2. Login token endpoint
        if _type == "loginData" and _tag == "login_token":
            nonce = str(secrets.randbelow(89999999) + 10000000)
            with _AUTH_LOCK:
                if len(_nonce_theo_ktv) >= _MAX_NONCE_ENTRIES and client_key not in _nonce_theo_ktv:
                    _nonce_theo_ktv.popitem(last=False)
                _nonce_theo_ktv[client_key] = nonce
                _nonce_theo_ktv.move_to_end(client_key)
            xml_token = f"<ajax_response_xml_root>{nonce}</ajax_response_xml_root>"
            self._send_xml(xml_token)
            return

        # 3. Kiem tra phien login_entry status
        if _type == "loginData" and _tag == "login_entry":
            self._send_json({"loginErrMsg": "", "lockingTime": -1, "promptMsg": "", "sess_token": ""})
            return

        # 4. View endpoint (menuView)
        if _type == "menuView" and _tag:
            if not self._is_authenticated():
                auto_sid = self._ensure_lab_authenticated()
            html_view = render.render_view(_tag)
            if html_view is not None:
                self._send_html(html_view)
            else:
                self.send_error(404, "View Not Found")
            return

        # 5. Data endpoint (menuData & hiddenData)
        if (_type == "menuData" or _type == "hiddenData") and _tag:
            if not self._is_authenticated():
                auto_sid = self._ensure_lab_authenticated()
            if _tag == "topo_lua.lua":
                topo_custom = KHO.doc("topo_lua")
                if topo_custom is not None:
                    self._send_json(topo_custom)
                    return
                raw_topo = render.render_data(_tag)
                if raw_topo:
                    try:
                        self._send_json(json.loads(raw_topo))
                        return
                    except Exception:
                        pass
            xml_data = render.render_data(_tag)
            if xml_data is not None:
                self._send_xml(xml_data)
            else:
                self._send_xml("<ajax_response_xml_root><IF_ERRORPARAM>SUCC</IF_ERRORPARAM><IF_ERRORTYPE>SUCC</IF_ERRORTYPE><IF_ERRORSTR>SUCC</IF_ERRORSTR></ajax_response_xml_root>")
            return

        # 6. Trang chu / va cac duong dan goc (/index.html, /login, /login.html)
        if path in ("", "/", "/index.html", "/login", "/login.html", "/login-page.html"):
            auto_sid = None
            is_logout = (qs.get("logout", [None])[0] == "1") or (path in ("/login", "/login.html", "/login-page.html") and qs.get("autologin", [None])[0] != "1")
            if is_logout:
                sid = self._get_cookie_sid()
                if sid:
                    _phien_xac_thuc.discard(sid)
                    _phien_xac_thuc.discard(f"sid:{sid}")
                _phien_xac_thuc.discard(client_key)
            elif qs.get("autologin", [None])[0] == "1":
                auto_sid = self._ensure_lab_authenticated()

            if self._is_authenticated() and not is_logout and path not in ("/login", "/login.html", "/login-page.html"):
                auth_file = os.path.join(_REF_HTML, "root.html")
                with open(auth_file, "r", encoding="utf-8", errors="ignore") as f:
                    content = f.read()
                view = (qs.get("view", [None])[0] or "").strip()
                if view and re.fullmatch(r"[A-Za-z0-9_]+", view) and "</body>" in content:
                    hook = (
                        f'<script>(function(){{var v="{view}",done=false;'
                        'function go(){if(done)return;if(typeof openLink==="function"){done=true;try{openLink(v+"&Menu3Location=0");}catch(e){}}}'
                        'if(window.jQuery){jQuery(function(){jQuery(document).one("ajaxStop",function(){setTimeout(go,50);});setTimeout(go,600);});}'
                        'else{window.addEventListener("load",function(){setTimeout(go,400);});}'
                        '})();</script></body>'
                    )
                    content = content.replace("</body>", hook, 1)
                self._send_html(content, set_sid=auto_sid)
            else:
                unauth_file = os.path.join(_REF_HTML, "unauth_root.html")
                with open(unauth_file, "r", encoding="utf-8", errors="ignore") as f:
                    content = f.read()
                view = (qs.get("view", [None])[0] or "").strip()
                if view and re.fullmatch(r"[A-Za-z0-9_]+", view) and "</body>" in content:
                    hook = (
                        f'<script>(function(){{var v="{view}",done=false;'
                        'function go(){if(done)return;if(typeof openLink==="function"){done=true;try{openLink(v+"&Menu3Location=0");}catch(e){}}}'
                        'if(window.jQuery){jQuery(function(){jQuery(document).one("ajaxStop",function(){setTimeout(go,50);});setTimeout(go,600);});}'
                        'else{window.addEventListener("load",function(){setTimeout(go,400);});}'
                        '})();</script></body>'
                    )
                    content = content.replace("</body>", hook, 1)
                self._send_html(content, set_sid=auto_sid, clear_sid=is_logout)
            return

        self.send_error(404, "Not Found")

    def do_POST(self):
        client_key = self._client_key()
        KHO.bind(client_key)
        clean_url = self._strip_sim_prefix(self.path)
        parsed = urllib.parse.urlparse(clean_url)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)
        _type = qs.get("_type", [None])[0]
        _tag = qs.get("_tag", [None])[0]

        if path in ("/api/reset", "/reset_lab", "/resetsession") or qs.get("reset", [None])[0] == "1":
            self._handle_reset()
            return

        if path == "/api/sim-state":
            length = int(self.headers.get("Content-Length", 0) or 0)
            body = self.rfile.read(length) if length > 0 else b"{}"
            try:
                data = json.loads(body.decode("utf-8"))
            except Exception:
                data = {}
            for k, v in data.items():
                KHO.ghi(k, v)
            self._send_json({"result": "ok"})
            return

        length = int(self.headers.get("Content-Length", 0) or 0)
        body = self.rfile.read(length) if length > 0 else b""
        raw_body_str = body.decode("utf-8", "ignore")
        params = urllib.parse.parse_qs(raw_body_str, keep_blank_values=True)
        try:
            json_body = json.loads(raw_body_str) if raw_body_str.strip().startswith("{") else {}
        except Exception:
            json_body = {}

        def pval(key, default=None):
            if key in params and params[key]:
                return params[key][0]
            if key in json_body and json_body[key] is not None:
                return str(json_body[key])
            return default

        # 1. Dang nhap
        if _type == "loginData" and _tag == "login_entry":
            username = pval("Username", "")
            password_hash = pval("Password", "")

            expected_pwd = KHO.doc("auth.admin", "admin")
            with _AUTH_LOCK:
                nonce_ktv = _nonce_theo_ktv.get(client_key, _DEFAULT_NONCE)
            expected_hash_ktv = hashlib.sha256((expected_pwd + nonce_ktv).encode("utf-8")).hexdigest()

            if (
                username in ("admin", "")
                and (password_hash in (expected_hash_ktv, expected_pwd))
            ):
                new_sid = secrets.token_hex(32)
                with _AUTH_LOCK:
                    _phien_xac_thuc.add(new_sid)
                    _phien_xac_thuc.add(f"sid:{new_sid}")
                    _phien_xac_thuc.add(client_key)
                new_sess_token = secrets.token_urlsafe(18)[:24]
                res_data = {"sess_token": new_sess_token, "login_need_refresh": True}
                self._send_json(res_data, status=200, set_sid=new_sid)
            else:
                err_data = {"lockingTime": -1, "loginErrMsg": " Invalid username/password", "promptMsg": "", "sess_token": ""}
                self._send_json(err_data, status=200)
            return

        # 2. Dang xuat / Doi che do / Doi ngon ngu
        if _type == "loginData" and _tag == "logout_entry":
            sid = self._get_cookie_sid()
            if sid:
                _phien_xac_thuc.discard(sid)
                _phien_xac_thuc.discard(f"sid:{sid}")
            _phien_xac_thuc.discard(client_key)
            self._send_json({"need_refresh": 1}, clear_sid=True)
            return

        if (_type == "loginData" and _tag == "modeswitch_entry") or (_type == "hiddenData" and _tag == "switchlang_entry"):
            self._send_json({"need_refresh": 1})
            return

        # 3. Luu cau hinh menuData
        if _type == "menuData" and _tag:
            if not self._is_authenticated():
                auto_sid = self._ensure_lab_authenticated()

            action = pval("IF_ACTION", "Apply")
            inst_id_out = pval("_InstID", "")

            if _tag == "wan_internet_lua.lua":
                instances = list(KHO.doc("wan_instances", []))
                req_inst = pval("_InstID", "-1")
                if action == "Delete":
                    instances = [it for it in instances if it.get("_InstID") != req_inst]
                    KHO.ghi("wan_instances", instances)
                else:
                    target = None
                    for it in instances:
                        if it.get("_InstID") == req_inst:
                            target = it
                            break
                    if target is None:
                        next_idx = len(instances) + 1
                        inst_id_out = f"IGD.WD1.WCD{next_idx}.WCPPP1"
                        target = {
                            "_InstID": inst_id_out,
                            "WANCName": "FPT_Internet",
                            "Enable": "1",
                            "mode": "route",
                            "ServList": "1",
                            "StrServList": "INTERNET",
                            "linkMode": "PPP",
                            "TransType": "PPPoE",
                            "wantype": "pppoe",
                            "uplink": "2",
                            "pageType": "0",
                            "MTU": "1492",
                            "UserName": "",
                            "Password": "",
                            "AuthType": "PAP,CHAP,MS-CHAP",
                            "ConnTrigger": "AlwaysOn",
                            "IpMode": "IPv4",
                            "IsNAT": "1",
                            "VlanEnable": "0",
                            "VLANID": "0",
                            "Priority": "0",
                            "IsDefGW": "1",
                            "IsPD": "1",
                            "IsSLAAC": "1",
                            "IsGUA": "1",
                            "IsPdAddr": "1",
                            "IPv6AcquireMode": "Auto",
                            "Unnumbered": "0",
                            "EchoTime": "30",
                            "EchoRetry": "3"
                        }
                        instances.append(target)
                    else:
                        inst_id_out = target["_InstID"]

                    for field in ("WANCName", "Enable", "mode", "ServList", "MTU", "linkMode", "TransType",
                                  "UserName", "Password", "AuthType", "ConnTrigger", "IpMode", "IsNAT",
                                  "VlanEnable", "VLANID", "Priority", "IsPD", "Unnumbered", "IsSLAAC",
                                  "IsGUA", "IsPdAddr", "IPv6AcquireMode"):
                        val = pval(field)
                        if val is not None:
                            if field == "Password" and val.strip() == "":
                                continue
                            target[field] = val
                    KHO.ghi("wan_instances", instances)

            elif _tag == "firewall_dmz_lua.lua":
                if "Enable" in params:
                    KHO.ghi("dmz.enable", pval("Enable", "0"))
                if "InternalClient" in params:
                    KHO.ghi("dmz.ip", pval("InternalClient", "192.168.1.100"))
                elif "HostIPAddress" in params:
                    KHO.ghi("dmz.ip", pval("HostIPAddress", "192.168.1.100"))

            elif _tag == "firewall_portforwarding_lua.lua":
                rules = list(KHO.doc("port_forwarding", []))
                req_inst = pval("_InstID", "-1")
                if action == "Delete":
                    rules = [r for r in rules if r.get("_InstID") != req_inst]
                    KHO.ghi("port_forwarding", rules)
                else:
                    target = None
                    for r in rules:
                        if r.get("_InstID") == req_inst:
                            target = r
                            break
                    if target is None:
                        next_idx = len(rules) + 1
                        inst_id_out = f"IGD.FWPM{next_idx}"
                        target = {
                            "_InstID": inst_id_out,
                            "Enable": "1",
                            "Alias": "",
                            "Protocol": "BOTH",
                            "AllInterface": "1",
                            "Interface": "WANAll",
                            "RemoteHost": "0.0.0.0",
                            "RemoteHostEndRange": "0.0.0.0",
                            "InternalClient": "",
                            "ExternalPort": "",
                            "ExternalPortEndRange": "",
                            "InternalPort": "",
                            "InternalPortEndRange": "",
                        }
                        rules.append(target)
                    else:
                        inst_id_out = target["_InstID"]

                    for field in ("Enable", "Alias", "Description", "Protocol", "AllInterface", "Interface",
                                  "RemoteHost", "RemoteHostEndRange", "InternalClient",
                                  "ExternalPort", "ExternalPortEndRange", "InternalPort", "InternalPortEndRange"):
                        val = pval(field)
                        if val is not None:
                            target[field] = val
                    KHO.ghi("port_forwarding", rules)

            elif _tag == "wlan_wlansssidconf_lua.lua":
                inst_id = pval("_InstID", "DEV.WIFI.AP1")
                if inst_id == "DEV.WIFI.AP2":
                    prefix = "wlan24_ssid2"
                elif inst_id == "DEV.WIFI.AP4":
                    prefix = "wlan24_ssid4"
                elif inst_id == "DEV.WIFI.AP5":
                    prefix = "wlan5"
                else:
                    prefix = "wlan24"

                def _save_wlan(pfx):
                    if "Enable" in params:
                        KHO.ghi(f"{pfx}.enable", pval("Enable", "1"))
                    if "ESSID" in params:
                        KHO.ghi(f"{pfx}.ssid", pval("ESSID", ""))
                    if "ESSIDHideEnable" in params:
                        KHO.ghi(f"{pfx}.hide", pval("ESSIDHideEnable", "0"))
                    if "BeaconType" in params:
                        KHO.ghi(f"{pfx}.beacon_type", pval("BeaconType", "11i"))
                    if "11iAuthMode" in params:
                        KHO.ghi(f"{pfx}.auth_11i", pval("11iAuthMode", "PSKAuthentication"))
                    if "11iEncryptType" in params:
                        KHO.ghi(f"{pfx}.encrypt_11i", pval("11iEncryptType", "AESEncryption"))
                    if "WPAAuthMode" in params:
                        KHO.ghi(f"{pfx}.auth_wpa", pval("WPAAuthMode", "PSKAuthentication"))
                    if "WPAEncryptType" in params:
                        KHO.ghi(f"{pfx}.encrypt_wpa", pval("WPAEncryptType", "AESEncryption"))
                    if "WPA3AuthMode" in params:
                        KHO.ghi(f"{pfx}.auth_wpa3", pval("WPA3AuthMode", "SAEAuthentication"))
                    if "WPA3EncryptType" in params:
                        KHO.ghi(f"{pfx}.encrypt_wpa3", pval("WPA3EncryptType", "AESEncryption"))
                    if "KeyPassphrase" in params and pval("KeyPassphrase", "").strip() != "":
                        KHO.ghi(f"{pfx}.password", pval("KeyPassphrase", ""))

                _save_wlan(prefix)

                # Band Steering / Dual-band sync: dong bo tu AP1 (2.4GHz) sang AP5 (5GHz)
                if inst_id in ("DEV.WIFI.AP1", "DEV.WIFI.AP1.PSK1", "") or prefix == "wlan24":
                    _save_wlan("wlan5")

            elif _tag == "Localnet_LanMgrIpv4_DHCPBasicCfg_lua.lua":
                lan_ip = pval("IPAddr", "192.168.1.1")
                if "IPAddr" in params:
                    KHO.ghi("lan.ip", lan_ip)
                if "SubMask" in params:
                    KHO.ghi("lan.mask", pval("SubMask", "255.255.255.0"))
                if "ServerEnable" in params:
                    KHO.ghi("lan.dhcp_enable", pval("ServerEnable", "1"))
                if "MinAddress" in params:
                    KHO.ghi("lan.dhcp_start", pval("MinAddress", "192.168.1.2"))
                if "MaxAddress" in params:
                    KHO.ghi("lan.dhcp_end", pval("MaxAddress", "192.168.1.254"))

                # Tu dong dong bo dai MinAddress & MaxAddress theo subnet LAN IP
                if lan_ip and "." in lan_ip:
                    parts = lan_ip.split(".")
                    if len(parts) == 4:
                        sub_prefix = f"{parts[0]}.{parts[1]}.{parts[2]}"
                        cur_min = KHO.doc("lan.dhcp_start", "")
                        cur_max = KHO.doc("lan.dhcp_end", "")
                        if not cur_min or not cur_min.startswith(sub_prefix):
                            KHO.ghi("lan.dhcp_start", f"{sub_prefix}.2")
                        if not cur_max or not cur_max.startswith(sub_prefix):
                            KHO.ghi("lan.dhcp_end", f"{sub_prefix}.254")

                if "LeaseTime" in params:
                    KHO.ghi("lan.lease_time", pval("LeaseTime", "86400"))
                if "DnsServerSource" in params:
                    KHO.ghi("lan.dns_source", pval("DnsServerSource", "0"))
                if "DNSServer1" in params:
                    KHO.ghi("lan.dns1", pval("DNSServer1", "192.168.1.1"))
                if "DNSServer2" in params:
                    KHO.ghi("lan.dns2", pval("DNSServer2", "0.0.0.0"))

            elif _tag == "devauth_accountmgr_lua.lua":
                if "Password" in params:
                    KHO.ghi("auth.admin", pval("Password", "admin"))

            inst_tag = f"<_InstID>{inst_id_out}</_InstID>\n" if inst_id_out and inst_id_out != "-1" else ""
            succ_xml = ("<ajax_response_xml_root>\n"
                        "<IF_ERRORPARAM>SUCC</IF_ERRORPARAM>\n"
                        "<IF_ERRORTYPE>SUCC</IF_ERRORTYPE>\n"
                        "<IF_ERRORSTR>SUCC</IF_ERRORSTR>\n"
                        "<IF_ERRORID>0</IF_ERRORID>\n"
                        f"{inst_tag}"
                        "</ajax_response_xml_root>")
            self._send_xml(succ_xml)
            return

        self.send_error(404, "Endpoint Not Found")

    def log_message(self, format, *args):
        sys.stdout.write(f"[{self.log_date_time_string()}] {self.address_string()} {format % args}\n")
        sys.stdout.flush()


def main():
    print("=" * 66)
    print("  MAY CHU GIA LAP -- ONT AX1800GZ (ZTE F6600)")
    print("  Firmware: V9.0.11P2N15B (ZTE Corporation)")
    print(f"  Mo trinh duyet: http://localhost:{CONG}/")
    print(f"  Tai khoan     : admin / {KHO.doc('auth.admin', 'admin')}")
    print("=" * 66)
    srv = ThreadingHTTPServer(("0.0.0.0", CONG), ZteF6600Handler)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nDa dung may chu.")


if __name__ == "__main__":
    main()
