#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
MAY CHU GIA LAP — INTERNET HUB AC1000CV2 (G-97RG6W, fw R4.2.23.109)
===================================================================
Chay:  python server.py [cong]     (mac dinh: 8085)
Mo:    http://localhost:8085/
"""
import os
import sys
import json
import hashlib
import mimetypes
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)

try:
    from .config_store import KHO
    from . import render
except ImportError:
    from config_store import KHO
    import render

_DEV = os.path.abspath(os.path.join(_HERE, ".."))
_REF_HTML = os.path.join(_DEV, "reference", "html")
_REF_JS = os.path.join(_DEV, "reference", "js")
_REF_CSS = os.path.join(_DEV, "reference", "css")
_REF_IMG = os.path.join(_DEV, "reference", "img")

ROOT = _DEV
WWW = _REF_HTML

CONG = int(sys.argv[1]) if (len(sys.argv) > 1 and str(sys.argv[1]).isdigit()) else 8085

# Quan ly phien dang nhap theo dia chi client IP va session cookie
import threading as _ac2_threading
import time as _ac2_time

_AC2_AUTH_TTL_SECONDS = 1800
_AC2_MAX_AUTH_SESSIONS = max(
    2500,
    int(os.environ.get("FTC_AC1000CV2_MAX_SESSIONS", os.environ.get("FTC_SIM_MAX_SESSIONS", "3000")) or 3000),
)


class _BoundedAuthSessions:
    """Thread-safe bounded set-like auth session store with TTL eviction."""

    def __init__(self, ttl: int = _AC2_AUTH_TTL_SECONDS, max_entries: int = _AC2_MAX_AUTH_SESSIONS):
        self._ttl = ttl
        self._max_entries = max_entries
        self._lock = _ac2_threading.RLock()
        self._entries: dict[str, float] = {}

    def _prune_unlocked(self, now: float) -> None:
        expired = [k for k, ts in self._entries.items() if now - ts > self._ttl]
        for k in expired:
            self._entries.pop(k, None)

    def add(self, key: str) -> None:
        if not key:
            return
        now = _ac2_time.monotonic()
        with self._lock:
            self._prune_unlocked(now)
            if key not in self._entries and len(self._entries) >= self._max_entries:
                oldest_key = min(self._entries, key=lambda k: self._entries[k])
                self._entries.pop(oldest_key, None)
            self._entries[key] = now

    def discard(self, key: str) -> None:
        with self._lock:
            self._entries.pop(key, None)

    def __contains__(self, key: object) -> bool:
        if not isinstance(key, str):
            return False
        now = _ac2_time.monotonic()
        with self._lock:
            ts = self._entries.get(key)
            if ts is None:
                return False
            if now - ts > self._ttl:
                self._entries.pop(key, None)
                return False
            self._entries[key] = now
            return True

    def __len__(self) -> int:
        now = _ac2_time.monotonic()
        with self._lock:
            self._prune_unlocked(now)
            return len(self._entries)

    def __iter__(self):
        now = _ac2_time.monotonic()
        with self._lock:
            self._prune_unlocked(now)
            return iter(list(self._entries.keys()))


_phien_xac_thuc = _BoundedAuthSessions()
_current_nonce = "2H7y9kh6bcXGCMY7K9yLwZmK2F3N7rl8"


_AC2_TOP_TOKENS = (
    r'XWebTimeout|XCurrentUser|XCurrentMenu|CurSubMenu|CurMainMenu|MainMenu|'
    r'WebProject|WebPotsNumber|WebShowIpv6|XHasWifi|XHas80211acWifi|XHasUsb|'
    r'num_lan|num_wifi|num_5g_wifi|num_usb|wanConnModifyIdx|wanIdx|host_idx|'
    r'portfwdeditIdx|reboot_flag|restore_default_flag|ping_btn_flag|'
    r'traceroute_btn_flag|collect_alllog_btn_flag|stopdump_btn_flag|tcpdump_btn_flag'
)
_AC2_TOP_TOKEN_RE = None
_AC2_TOP_LOC_RE = None
_AC2_TOP_SELF_RE = None


def _rewrite_ac2_scope(text):
    global _AC2_TOP_TOKEN_RE, _AC2_TOP_LOC_RE, _AC2_TOP_SELF_RE
    if _AC2_TOP_TOKEN_RE is None:
        import re
        _AC2_TOP_TOKEN_RE = re.compile(r'\b(?:window\.)?top\.(' + _AC2_TOP_TOKENS + r')\b')
        _AC2_TOP_LOC_RE = re.compile(r'\b(?:window\.)?top\.(?:window\.)?location\b')
        _AC2_TOP_SELF_RE = re.compile(r'\bwindow\.top(\s*[!=]==?\s*)window\.self\b')
    root_expr = '(window.__ac2Root?window.__ac2Root():window)'
    text = text.replace(
        'var _target = (window.top && window.top !== window.self) ? window.top : window;',
        f'var _target = {root_expr};',
    )
    text = _AC2_TOP_SELF_RE.sub(rf'{root_expr}\1window.self', text)
    text = _AC2_TOP_LOC_RE.sub(f'{root_expr}.location', text)
    text = _AC2_TOP_TOKEN_RE.sub(rf'{root_expr}.\1', text)
    return text


_AC2_SHIM_HTML = (
    '<style data-ac2-responsive="1">'
    '@media(max-width:960px){html,body{max-width:100%;overflow-x:auto!important}'
    'table[width]{max-width:100%!important}}'
    '</style>'
    '<script data-ac2-shim="1">'
    '(function(){if(window.__ac2Root)return;'
    'window.__ac2Root=function(){try{var c=window;for(var i=0;i<6;i++){'
    'if(c.__ac2IsIndex)return c;'
    'if(!c.parent||c.parent===c)break;'
    'var pp="";try{pp=c.parent.location&&c.parent.location.pathname||"";}catch(e){}'
    'if(pp.indexOf("/sim_ac1000cv2")!==0&&typeof c.parent.XWebTimeout==="undefined")break;'
    'c=c.parent;}return c;}catch(e){return window;}};'
    '})();</script>'
)


class GponHandler(BaseHTTPRequestHandler):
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
        raw_cookie = self.headers.get("Cookie", "") if hasattr(self, "headers") else ""
        if raw_cookie:
            import re
            m = re.search(r'(?:ktv_client_id|ftc_session|ac1000cv2_sid|PHPSESSID)=([a-zA-Z0-9_-]+)', raw_cookie)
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
        if not hasattr(self, "_generated_client_key"):
            import uuid
            self._generated_client_key = f"ktv_{uuid.uuid4().hex[:16]}"
            self._need_set_client_cookie = True
        return self._generated_client_key

    def _is_authenticated(self):
        client_key = self._client_key()
        if client_key in _phien_xac_thuc:
            return True
        raw_cookie = self.headers.get("Cookie", "") if hasattr(self, "headers") else ""
        if f"ac1000cv2_sid={client_key}" in raw_cookie and "ac1000cv2_auth=1" in raw_cookie:
            _phien_xac_thuc.add(client_key)
            return True
        return False

    def _get_prefix(self):
        referer = self.headers.get("Referer", "") if hasattr(self, "headers") else ""
        cookie = self.headers.get("Cookie", "") if hasattr(self, "headers") else ""
        raw_path = getattr(self, "path", "")
        if (
            hasattr(self, "detect_simulator")
            or getattr(self, "server_version", "") == "FTC"
            or "/sim_ac1000cv2" in referer
            or "/sim_ac1000cv2" in raw_path
            or "current_sim=sim_ac1000cv2" in cookie
        ):
            return "/sim_ac1000cv2"
        return ""

    def _send_html(self, content, status=200, extra_headers=None):
        if isinstance(content, str) and 'id="contentfrm"' in content and hasattr(self, "path"):
            _qs = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
            _pg = (_qs.get("page", [None])[0] or "").strip()
            if _pg and _pg.endswith(".html") and "/" not in _pg and "\\" not in _pg and len(_pg) < 40:
                content = content.replace('src="devinfo.html"', f'src="{_pg}"', 1)
        if isinstance(content, str):
            is_idx = 'id="contentfrm"' in content
            content = _rewrite_ac2_scope(content)
            if 'data-ac2-shim="1"' not in content and ("<head" in content.lower() or "<html" in content.lower() or "<frameset" in content.lower()):
                shim = ('<script>window.__ac2IsIndex=true;</script>' if is_idx else '') + _AC2_SHIM_HTML
                import re as _re
                m_h = _re.search(r'</head>', content, _re.IGNORECASE)
                if m_h:
                    content = content[:m_h.start()] + shim + content[m_h.start():]
                else:
                    content = shim + content
        data = content.encode("utf-8") if isinstance(content, str) else content
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Server", "nginx/1.16.0")
        if getattr(self, "_need_set_client_cookie", False):
            self.send_header("Set-Cookie", f"ac1000cv2_sid={self._generated_client_key}; Path=/; SameSite=Lax")
            self._need_set_client_cookie = False
        if getattr(self, "_need_set_auth_cookie", False):
            self.send_header("Set-Cookie", "ac1000cv2_auth=1; Path=/; SameSite=Lax")
            self._need_set_auth_cookie = False
        if extra_headers:
            header_items = extra_headers if isinstance(extra_headers, (list, tuple)) else extra_headers.items()
            for k, v in header_items:
                if isinstance(v, (list, tuple)):
                    for item in v:
                        self.send_header(k, item)
                else:
                    self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)

    def _send_401(self):
        prefix = self._get_prefix()

        target = f"{prefix}/login.html" if prefix else "login.html"
        html_401 = ('<!DOCTYPE html PUBLIC "-//W3C//Dtd XHTML 1.0 Strict//EN" "http://www.w3.org/tr/xhtml1/Dtd/xhtml1-Transitional.dtd">\n'
                    '<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="utf-8" lang="utf-8" dir="ltr">\n'
                    '<head>\n<title>GPON Home Gateway</title>\n'
                    '<meta http-equiv="Content-Type" content="text/html; charset=utf-8" />\n'
                    f'<meta http-equiv="refresh" content="0; url={target}" />\n'
                    '</head>\n<body></body>\n</html>')
        self._send_html(html_401, status=401)

    def _send_static(self, filepath, mime=None):
        if not os.path.exists(filepath):
            self.send_error(404, "File not found")
            return
        if not mime:
            mime, _ = mimetypes.guess_type(filepath)
            if not mime:
                if filepath.endswith(".js"):
                    mime = "text/javascript"
                elif filepath.endswith(".css"):
                    mime = "text/css"
                elif filepath.endswith(".htc"):
                    mime = "text/x-component"
                elif filepath.endswith(".png"):
                    mime = "image/png"
                elif filepath.endswith(".ico"):
                    mime = "image/x-icon"
                else:
                    mime = "application/octet-stream"

        with open(filepath, "rb") as f:
            data = f.read()
        if filepath.endswith(".js") or mime == "text/javascript":
            data = _rewrite_ac2_scope(data.decode("utf-8", errors="replace")).encode("utf-8")

        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Server", "nginx/1.16.0")
        if getattr(self, "_need_set_client_cookie", False):
            self.send_header("Set-Cookie", f"ac1000cv2_sid={self._generated_client_key}; Path=/; SameSite=Lax")
            self._need_set_client_cookie = False
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        client_key = self._client_key()
        client_ip = self.client_address[0] if getattr(self, "client_address", None) else "127.0.0.1"
        KHO.bind(client_key)
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        if path.startswith("/sim_ac1000cv2"):
            path = path[len("/sim_ac1000cv2"):]
        if path.startswith("/GponForm") and path.endswith(".html"):
            path = path[len("/GponForm"):]
        if not path.startswith("/"):
            path = "/" + path
        prefix = self._get_prefix()


        qs = urllib.parse.parse_qs(parsed.query)
        if qs.get("autologin", [None])[0] == "1" and path not in ("/login.html", "/logout.html") and (path in ("", "/", "/index.html") or path.endswith(".html")):
            _phien_xac_thuc.add(client_key)
            raw_cookie = self.headers.get("Cookie", "") if hasattr(self, "headers") else ""
            if "ac1000cv2_auth=1" not in raw_cookie:
                self._need_set_auth_cookie = True

        # 0. API Reset session (ho tro Portal)
        if path in ("/api/reset", "/resetsession"):
            _phien_xac_thuc.discard(client_key)
            KHO.dat_lai(client_key)
            resp = b'{"status":"ok","message":"AC1000CV2 state reset"}'
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(resp)))
            self.send_header("Set-Cookie", "ac1000cv2_auth=0; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT")
            self.send_header("Set-Cookie", "ac1000cv2_sid=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT")
            self.end_headers()
            self.wfile.write(resp)
            return

        # 1. Favicon
        if path == "/favicon.ico":
            self.send_response(204)
            self.end_headers()
            return

        # 2. Trang goc /
        if path in ("", "/"):
            if self._is_authenticated():
                index_file = os.path.join(_REF_HTML, "index.html")
                with open(index_file, "r", encoding="utf-8", errors="ignore") as f:
                    content = f.read()
                self._send_html(content)
            else:
                self._send_401()
            return

        # 3. Tai nguyen tinh (JS, CSS, IMG) — ho tro ca duong dan tuong doi va /GponForm/
        if "/script/" in path or path.startswith("/script/") or (path.endswith(".js") and not path.endswith(".html")):
            fname = os.path.basename(path)
            fpath = os.path.join(_REF_JS, fname)
            if os.path.exists(fpath):
                self._send_static(fpath, "text/javascript")
                return

        if "/style/" in path or path.startswith("/style/") or path.endswith(".css") or path.endswith(".htc"):
            fname = os.path.basename(path)
            fpath = os.path.join(_REF_CSS, fname)
            if not os.path.exists(fpath):
                pie_path = os.path.join(_REF_CSS, "css3pie", fname)
                if os.path.exists(pie_path):
                    fpath = pie_path
            if os.path.exists(fpath):
                self._send_static(fpath)
                return

        if "/images/" in path or path.startswith("/images/") or path.lower().endswith((".png", ".jpg", ".jpeg", ".gif", ".ico")):
            fname = os.path.basename(path)
            fpath = os.path.join(_REF_IMG, fname)
            if os.path.exists(fpath):
                self._send_static(fpath)
                return

        # 4. Heartbeat / Reset timer
        if path == "/resettm.html":
            self._send_html("OK")
            return

        # 5. Trang login.html
        if path == "/login.html":
            login_file = os.path.join(_REF_HTML, "login.html")
            with open(login_file, "r", encoding="utf-8", errors="ignore") as f:
                content = f.read()
            self._send_html(content)
            return

        # 6. Trang logout.html
        if path == "/logout.html":
            _phien_xac_thuc.discard(client_key)
            target = f"{prefix}/login.html" if prefix else "login.html"
            html_logout = (f'<html><head><meta http-equiv="refresh" content="0; url={target}"></head>'
                           f'<body><script>window.location.replace("{target}");</script>'
                           f'<p>Logged out. Redirecting to login page...</p></body></html>')
            self._send_html(
                html_logout,
                extra_headers=[
                    ("Set-Cookie", "ac1000cv2_auth=0; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT"),
                    ("Set-Cookie", "ac1000cv2_sid=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT"),
                ],
            )
            return

        # 7. Kiem tra xac thuc cho cac trang HTML con lai (ke ca index.html)
        if not self._is_authenticated():
            self._send_401()
            return

        # 8. Trang index.html
        if path == "/index.html":
            index_file = os.path.join(_REF_HTML, "index.html")
            with open(index_file, "r", encoding="utf-8", errors="ignore") as f:
                content = f.read()
            self._send_html(content)
            return

        # 9. Cac trang cau hinh con
        if path.endswith(".html"):
            fname = os.path.basename(path)
            content = render.render_page(fname)
            if content is not None:
                self._send_html(content)
                return

        self.send_error(404, "Page Not Found")

    def do_POST(self):
        client_key = self._client_key()
        client_ip = self.client_address[0] if getattr(self, "client_address", None) else "127.0.0.1"
        KHO.bind(client_key)
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        if path.startswith("/sim_ac1000cv2"):
            path = path[len("/sim_ac1000cv2"):]
        if not path.startswith("/"):
            path = "/" + path

        length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(length) if length > 0 else b""
        
        host = self.headers.get("Host", "")
        referer = self.headers.get("Referer", "")
        prefix = self._get_prefix()


        # 0. API Reset session
        if path in ("/api/reset", "/resetsession"):
            _phien_xac_thuc.discard(client_key)
            KHO.dat_lai(client_key)
            resp = b'{"status":"ok","message":"AC1000CV2 state reset"}'
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(resp)))
            self.send_header("Set-Cookie", "ac1000cv2_auth=0; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT")
            self.send_header("Set-Cookie", "ac1000cv2_sid=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT")
            self.end_headers()
            self.wfile.write(resp)
            return

        # 1. Dang nhap
        if path.endswith("/LoginForm"):
            params = urllib.parse.parse_qs(body.decode("utf-8", "ignore"))
            x_ran_id = params.get("XRanID", [""])[0]

            admin_pwd = KHO.doc("auth.admin", "admin")
            allowed_pwds = {admin_pwd, "admin", "12345678"}
            valid_keys = {hashlib.sha256(("admin" + "d2" + p).encode()).hexdigest() for p in allowed_pwds}

            if x_ran_id in valid_keys:
                _phien_xac_thuc.add(client_key)
                target_url = f"{prefix}/index.html"
                redirect_html = (
                    '<!DOCTYPE html>\n<html><head>\n<title>GPON Home Gateway</title>\n'
                    '<meta http-equiv="Content-Type" content="text/html; charset=utf-8" />\n'
                    f'<meta http-equiv="refresh" content="0; url={target_url}" />\n'
                    f'<script>window.location.replace("{target_url}");</script>\n'
                    f'</head><body><p>Redirecting to <a href="{target_url}">index.html</a>...</p></body></html>'
                )
                self._send_html(
                    redirect_html,
                    status=200,
                    extra_headers=[
                        ("Set-Cookie", "ac1000cv2_auth=1; Path=/; SameSite=Lax"),
                        ("Set-Cookie", f"ac1000cv2_sid={client_key}; Path=/; SameSite=Lax"),
                    ],
                )
            else:
                err_url = f"{prefix}/login.html?login_err=1"
                redirect_err = (
                    '<!DOCTYPE html>\n<html><head>\n<title>GPON Home Gateway</title>\n'
                    '<meta http-equiv="Content-Type" content="text/html; charset=utf-8" />\n'
                    f'<meta http-equiv="refresh" content="0; url={err_url}" />\n'
                    f'<script>window.location.replace("{err_url}");</script>\n'
                    f'</head><body></body></html>'
                )
                self._send_html(redirect_err, status=200)
            return

        # 2. Dang xuat
        if path.endswith("/LogoutForm"):
            _phien_xac_thuc.discard(client_key)
            self._send_html(
                "OK",
                status=200,
                extra_headers=[
                    ("Set-Cookie", "ac1000cv2_auth=0; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT"),
                    ("Set-Cookie", "ac1000cv2_sid=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT"),
                ],
            )
            return

        # 3. Luu cau hinh cac trang /GponForm/<page>_XForm
        if path.startswith("/GponForm/") and (path.endswith("_XForm") or path.endswith("Form")):
            raw_form_name = path[len("/GponForm/"):]
            if raw_form_name.endswith("_XForm"):
                form_name = raw_form_name[:-len("_XForm")]
            elif raw_form_name.endswith("Form"):
                form_name = raw_form_name[:-len("Form")]
            else:
                form_name = raw_form_name

            params = urllib.parse.parse_qs(body.decode("utf-8", "ignore"))

            # Fallback nếu form_name không hợp lệ hoặc là undefined
            if form_name in ("undefined", "", None):
                if "XWebPageName" in params and params["XWebPageName"][0] and params["XWebPageName"][0] != "undefined":
                    form_name = params["XWebPageName"][0]
                elif "ppp_user" in params or "wan_list" in params:
                    form_name = "wan"
                elif "lan_ip" in params or "dhcp_enable" in params or "dns_overwrite" in params:
                    form_name = "lan"
                elif "portfwd_lanip" in params or "portfwd_wanstart" in params:
                    form_name = "portfwd"
                elif "ssid_network_name" in params:
                    form_name = "wifissid"
                else:
                    form_name = "devinfo"

            # Xu ly luu tung trang vao kho cau hinh
            if form_name == "devinfo":
                if "workMode" in params:
                    KHO.ghi("system.workMode", params["workMode"][0])
                if "wifi_button" in params:
                    KHO.ghi("system.wifi_button", params["wifi_button"][0])

            elif form_name == "lan":
                if "lan_ip" in params:
                    KHO.ghi("lan.ip", params["lan_ip"][0])
                if "lan_mask" in params:
                    KHO.ghi("lan.mask", params["lan_mask"][0])
                if "dhcp_enable" in params:
                    KHO.ghi("lan.dhcp_enable", params["dhcp_enable"][0])
                if "start_ip" in params:
                    KHO.ghi("lan.dhcp_start", params["start_ip"][0])
                elif "startip" in params:
                    KHO.ghi("lan.dhcp_start", params["startip"][0])
                elif "dhcp_start_ip" in params:
                    KHO.ghi("lan.dhcp_start", params["dhcp_start_ip"][0])
                if "end_ip" in params:
                    KHO.ghi("lan.dhcp_end", params["end_ip"][0])
                elif "endip" in params:
                    KHO.ghi("lan.dhcp_end", params["endip"][0])
                elif "dhcp_end_ip" in params:
                    KHO.ghi("lan.dhcp_end", params["dhcp_end_ip"][0])
                if "dns_overwrite" in params:
                    KHO.ghi("lan.dns_overwrite", params["dns_overwrite"][0])
                if "dns_primary" in params:
                    KHO.ghi("lan.dns_primary", params["dns_primary"][0])
                if "dns_secondary" in params:
                    KHO.ghi("lan.dns_secondary", params["dns_secondary"][0])

            elif form_name == "wifissid":
                idx = "0"
                if "ssid_list" in params:
                    idx = params["ssid_list"][0]
                KHO.ghi("wifi24.last_idx", idx)
                if idx == "1":
                    if "ssid_network_name" in params:
                        KHO.ghi("wifi_iot.ssid", params["ssid_network_name"][0])
                    if "ssid_state" in params:
                        KHO.ghi("wifi_iot.enable", params["ssid_state"][0])
                    elif "ssid_enable" in params:
                        KHO.ghi("wifi_iot.enable", params["ssid_enable"][0])
                else:
                    if "ssid_network_name" in params:
                        KHO.ghi("wifi24.ssid", params["ssid_network_name"][0])
                    if "ssid_state" in params:
                        KHO.ghi("wifi24.enable", params["ssid_state"][0])
                    elif "ssid_enable" in params:
                        KHO.ghi("wifi24.enable", params["ssid_enable"][0])

            elif form_name == "wifi5ssid":
                if "ssid_network_name" in params:
                    KHO.ghi("wifi5.ssid", params["ssid_network_name"][0])
                if "ssid_enable" in params:
                    KHO.ghi("wifi5.enable", params["ssid_enable"][0])

            elif form_name == "wifisecu":
                idx = "0"
                if "ssid_list" in params:
                    idx = params["ssid_list"][0]
                KHO.ghi("wifi24.last_idx", idx)
                val = params.get("security_wpa_key", [""])[0] or params.get("key", [""])[0]
                if idx == "1":
                    KHO.ghi("wifi_iot.password", val)
                else:
                    KHO.ghi("wifi24.password", val)

            elif form_name == "wifi5secu":
                if "security_wpa_key" in params:
                    KHO.ghi("wifi5.password", params["security_wpa_key"][0])
                elif "key" in params:
                    KHO.ghi("wifi5.password", params["key"][0])

            elif form_name == "dmz":
                if "dmz_enable" in params:
                    KHO.ghi("dmz.enable", params["dmz_enable"][0])
                if "dmz_ipaddr" in params:
                    KHO.ghi("dmz.dest_ip", params["dmz_ipaddr"][0])

            elif form_name == "wan":
                if "ppp_user" in params:
                    KHO.ghi("wan.ppp_user", params["ppp_user"][0])
                if "ppp_pass" in params:
                    KHO.ghi("wan.ppp_pass", params["ppp_pass"][0])

            elif form_name == "portfwd":
                if "portfwd_lanip" in params:
                    KHO.ghi("portfwd.lanip", params["portfwd_lanip"][0])
                if "portfwd_lanport" in params:
                    KHO.ghi("portfwd.lanport", params["portfwd_lanport"][0])
                if "portfwd_wanstart" in params:
                    KHO.ghi("portfwd.wanstart", params["portfwd_wanstart"][0])
                if "portfwd_wanend" in params:
                    KHO.ghi("portfwd.wanend", params["portfwd_wanend"][0])
                if "protocol" in params:
                    KHO.ghi("portfwd.protocol", params["protocol"][0])
                elif "value" in params:
                    val_parts = params["value"][0].split("|")
                    if len(val_parts) >= 7:
                        KHO.ghi("portfwd.wanstart", val_parts[1])
                        KHO.ghi("portfwd.wanend", val_parts[2])
                        KHO.ghi("portfwd.lanport", val_parts[3])
                        KHO.ghi("portfwd.lanip", val_parts[5])
                        KHO.ghi("portfwd.protocol", val_parts[6])

            elif form_name == "password":
                if "new_pwd" in params:
                    KHO.ghi("auth.admin", params["new_pwd"][0])

            # Tra ve response thanh cong va redirect ve lai trang do
            target_page = f"{prefix}/{form_name}.html?save_success=1"
            res_html = (
                f'<!DOCTYPE html>\n<html><head>\n'
                f'<meta http-equiv="refresh" content="0; url={target_page}">\n'
                f'<script>window.location.replace("{target_page}");</script>\n'
                f'</head><body><p>Saved successfully. Redirecting...</p></body></html>'
            )
            self._send_html(res_html, status=200)
            return

        self.send_error(404, "Form Endpoint Not Found")

    def log_message(self, format, *args):
        # In log gon gang
        sys.stdout.write(f"[{self.log_date_time_string()}] {self.address_string()} {format % args}\n")
        sys.stdout.flush()


# Alias tuong thich cho Master Dispatcher
H = GponHandler


def main():
    print("=" * 66)
    print("  MAY CHU GIA LAP — INTERNET HUB AC1000CV2")
    print(f"  Firmware: R4.2.23.109 (G-97RG6W)")
    print(f"  Mo trinh duyet: http://localhost:{CONG}/")
    print(f"  Tai khoan     : admin / {KHO.doc('auth.admin', '12345678')}")
    print("=" * 66)
    srv = ThreadingHTTPServer(("0.0.0.0", CONG), GponHandler)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nDa dung may chu.")


if __name__ == "__main__":
    main()
