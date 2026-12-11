#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Gia lap may chu giao dien web AX3000S (FPT Mesh Router - LuCI).
Phuc vu toan bo giao dien LuCI nguyen ban + backend ao.

Chay: python server.py [port]   (mac dinh 8098)
"""
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, unquote

PORT = int(sys.argv[1]) if (len(sys.argv) > 1 and str(sys.argv[1]).isdigit()) else 8098
BASE = os.path.dirname(os.path.abspath(__file__))
WWW = os.path.join(BASE, "www")

CT = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css",
    ".js": "application/javascript",
    ".json": "application/json",
    ".png": "image/png",
    ".gif": "image/gif",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".eot": "application/vnd.ms-fontobject",
}

_FTC_AX3000S_NAV_GUARD_JS = (
    b'<script>'
    b'(function(){try{'
    b'if(window._ftcAx3000sNavGuard)return;window._ftcAx3000sNavGuard=true;'
    b'function isExt(u){try{'
    b'if(!u)return false;'
    b'var s=String(u).trim();'
    b'if(!s||s.charAt(0)==="#"||/^javascript:/i.test(s)||/^mailto:/i.test(s)||/^tel:/i.test(s)||/^data:/i.test(s)||/^blob:/i.test(s))return false;'
    b'var p=new URL(s,window.location.href);'
    b'return p.origin!==window.location.origin;'
    b'}catch(_e){return /^(?:https?:)?\\/\\//i.test(String(u||""));}}'
    b'function onClick(ev){try{'
    b'var a=ev.target&&ev.target.closest?ev.target.closest("a[href]"):null;'
    b'if(!a)return;'
    b'var h=a.getAttribute("href");'
    b'if(isExt(h)){'
    b'a.setAttribute("data-ftc-blocked-href",h);a.setAttribute("href","javascript:void(0)");a.removeAttribute("target");'
    b'ev.preventDefault();ev.stopPropagation();'
    b'if(typeof ev.stopImmediatePropagation==="function")ev.stopImmediatePropagation();'
    b'return false;'
    b'}}catch(_e){}}'
    b'if(typeof document!=="undefined"&&document.addEventListener){'
    b'document.addEventListener("click",onClick,true);'
    b'document.addEventListener("auxclick",onClick,true);'
    b'}'
    b'if(typeof window.open==="function"&&!window._ftcAx3000sOrigOpen){'
    b'window._ftcAx3000sOrigOpen=window.open;'
    b'window.open=function(u){try{if(u&&isExt(u))return null;}catch(_eo){}return window._ftcAx3000sOrigOpen.apply(window,arguments);};}'
    b'}catch(_err){}})();'
    b'</script>'
)


def _sanitize_ax3000s_payload(data, ctype):
    if "javascript" in ctype or "text/html" in ctype:
        data = data.replace(
            b'top.location.href="http://"+host+"/cgi-bin/luci/admin/logout"',
            b'window.location.href="login.html"',
        )
        data = data.replace(
            b'top.location.href="http://"+br0IPaddr+"/cgi-bin/luci/admin/logout"',
            b'window.location.href="login.html"',
        )
        data = data.replace(
            b'top.location.href="http://"+br0IPaddr',
            b'window.location.href="app.html"',
        )
    if "text/html" in ctype and b"_ftcAx3000sNavGuard" not in data:
        if b"</head>" in data:
            data = data.replace(b"</head>", _FTC_AX3000S_NAV_GUARD_JS + b"</head>", 1)
        elif b"</body>" in data:
            data = data.replace(b"</body>", _FTC_AX3000S_NAV_GUARD_JS + b"</body>", 1)
    return data


class H(BaseHTTPRequestHandler):
    def _gui(self, data, ctype, code=200):
        data = _sanitize_ax3000s_payload(data, ctype)
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def _file(self, path, ctype):
        if os.path.exists(path) and os.path.isfile(path):
            with open(path, "rb") as fh:
                return self._gui(fh.read(), ctype)
        return self._gui(b"Not found", "text/plain", 404)

    def _chuyen(self, to):
        self.send_response(302)
        self.send_header("Location", to)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        p = unquote(urlparse(self.path).path)

        if p in ("/api/reset", "/resetsession"):
            return self._gui(b'{"status":"ok","message":"AX3000S state reset"}', "application/json")

        if p in ("/", "/index.html"):
            return self._chuyen("/login.html")

        file_path = os.path.join(WWW, p.lstrip("/"))

        if os.path.exists(file_path) and os.path.isfile(file_path):
            ext = os.path.splitext(file_path)[1].lower()
            return self._file(file_path, CT.get(ext, "application/octet-stream"))

        # Tra ve file rong cho cgi-bin hoac cac asset khong tim thấy để tránh vỡ giao diện
        if p.endswith(".css"):
            return self._gui(b"", "text/css")
        if p.endswith(".js"):
            return self._gui(b"", "application/javascript")
        if p.endswith((".png", ".jpg", ".gif", ".ico")):
            return self._gui(b"", "image/png")

        return self._gui(b"Not found", "text/plain", 404)

    def do_POST(self):
        p = unquote(urlparse(self.path).path)
        if p in ("/api/reset", "/resetsession"):
            return self._gui(b'{"status":"ok","message":"AX3000S state reset"}', "application/json")
        self._chuyen(self.headers.get("Referer") or "/app.html")

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    srv = ThreadingHTTPServer(("0.0.0.0", PORT), H)
    srv.daemon_threads = True
    print("=" * 56)
    print("  Gia lap AX3000S (FPT Mesh Router)")
    print(f"  Mo trinh duyet: http://localhost:{PORT}/")
    print("  Ctrl+C de dung")
    print("=" * 56)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nDa dung.")
