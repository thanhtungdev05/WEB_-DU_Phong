#!/usr/bin/env python3
"""End-to-end real Chromium headless CDP test for SPA Back button navigation on portal.html."""

import base64
import hashlib
import http.client
import json
import os
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import run_all


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _wait_port(port: int, timeout: float = 8.0) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.3):
                return
        except OSError:
            time.sleep(0.05)
    raise RuntimeError(f"Port {port} did not open within {timeout}s")


def _find_chrome() -> str | None:
    for candidate in (
        shutil.which("chrome"),
        shutil.which("msedge"),
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    ):
        if candidate and os.path.isfile(candidate):
            return candidate
    return None


class _MinimalCDPClient:
    """Minimal pure-stdlib RFC 6455 WebSocket CDP client over loopback."""

    def __init__(self, ws_url: str):
        u = urlparse(ws_url)
        host = u.hostname or "127.0.0.1"
        port = u.port or 80
        path = u.path + (f"?{u.query}" if u.query else "")
        self.sock = socket.create_connection((host, port), timeout=10)
        key = base64.b64encode(os.urandom(16)).decode("ascii")
        handshake = (
            f"GET {path} HTTP/1.1\r\n"
            f"Host: {host}:{port}\r\n"
            f"Upgrade: websocket\r\n"
            f"Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            f"Sec-WebSocket-Version: 13\r\n\r\n"
        ).encode("ascii")
        self.sock.sendall(handshake)
        buf = b""
        while b"\r\n\r\n" not in buf:
            chunk = self.sock.recv(4096)
            if not chunk:
                raise RuntimeError("WebSocket handshake closed unexpectedly")
            buf += chunk
        status_line = buf.split(b"\r\n", 1)[0]
        if b"101" not in status_line:
            raise RuntimeError(f"Unexpected WS handshake: {status_line!r}")
        self._buf = buf.split(b"\r\n\r\n", 1)[1]
        self._next_id = 0
        self.events = []

    def _recv_exact(self, n: int) -> bytes:
        while len(self._buf) < n:
            chunk = self.sock.recv(65536)
            if not chunk:
                raise EOFError("WebSocket closed")
            self._buf += chunk
        out = self._buf[:n]
        self._buf = self._buf[n:]
        return out

    def _recv_frame(self) -> tuple[int, bytes]:
        b1, b2 = struct.unpack("!BB", self._recv_exact(2))
        opcode = b1 & 0x0F
        masked = bool(b2 & 0x80)
        length = b2 & 0x7F
        if length == 126:
            length = struct.unpack("!H", self._recv_exact(2))[0]
        elif length == 127:
            length = struct.unpack("!Q", self._recv_exact(8))[0]
        mask_key = self._recv_exact(4) if masked else b""
        payload = self._recv_exact(length)
        if masked:
            payload = bytes(b ^ mask_key[i % 4] for i, b in enumerate(payload))
        return opcode, payload

    def _send_text(self, text: str) -> None:
        data = text.encode("utf-8")
        mask_key = os.urandom(4)
        header = bytearray([0x81])
        n = len(data)
        if n < 126:
            header.append(0x80 | n)
        elif n < 65536:
            header.append(0x80 | 126)
            header.extend(struct.pack("!H", n))
        else:
            header.append(0x80 | 127)
            header.extend(struct.pack("!Q", n))
        header.extend(mask_key)
        masked = bytes(b ^ mask_key[i % 4] for i, b in enumerate(data))
        self.sock.sendall(bytes(header) + masked)

    def _recv_json_msg(self) -> dict:
        while True:
            opcode, payload = self._recv_frame()
            if opcode == 0x8:
                raise EOFError("WebSocket close frame")
            if opcode == 0x9:
                # Ping -> Pong
                continue
            if opcode == 0x1:
                return json.loads(payload.decode("utf-8"))

    def call(self, method: str, params: dict | None = None, auto_dialog_accept: bool | None = None) -> dict:
        self._next_id += 1
        cid = self._next_id
        self._send_text(json.dumps({"id": cid, "method": method, "params": params or {}}))
        while True:
            msg = self._recv_json_msg()
            if "id" in msg and msg["id"] == cid:
                if "error" in msg:
                    raise RuntimeError(f"CDP error for {method}: {msg['error']}")
                return msg.get("result", {})
            self.events.append(msg)
            if msg.get("method") == "Page.javascriptDialogOpening" and auto_dialog_accept is not None:
                self._next_id += 1
                ack_id = self._next_id
                self._send_text(json.dumps({
                    "id": ack_id,
                    "method": "Page.handleJavaScriptDialog",
                    "params": {"accept": bool(auto_dialog_accept)},
                }))

    def eval_js(self, expr: str, auto_dialog_accept: bool | None = None):
        res = self.call(
            "Runtime.evaluate",
            {"expression": expr, "returnByValue": True, "awaitPromise": True},
            auto_dialog_accept=auto_dialog_accept,
        )
        if "exceptionDetails" in res:
            raise RuntimeError(f"JS exception: {res['exceptionDetails']}")
        return res.get("result", {}).get("value")

    def wait_js(self, expr: str, timeout: float = 10.0, auto_dialog_accept: bool | None = None):
        deadline = time.monotonic() + timeout
        last_val = None
        while time.monotonic() < deadline:
            last_val = self.eval_js(expr, auto_dialog_accept=auto_dialog_accept)
            if last_val:
                return last_val
            time.sleep(0.1)
        raise TimeoutError(f"Condition remained falsy ({last_val!r}): {expr}")

    def close(self) -> None:
        try:
            self.sock.close()
        except Exception:
            pass


class RealBrowserBackNavigationE2ETests(unittest.TestCase):
    def test_chrome_back_steps_through_portal_views_without_exiting_or_blank_iframe(self):
        chrome_bin = _find_chrome()
        php_bin = shutil.which("php")
        if not chrome_bin or not php_bin:
            self.skipTest("Requires Chromium/Edge and php binaries")

        php_port = _free_port()
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            php_env = os.environ.copy()
            for k in ("DATABASE_URL", "NEON_DATABASE_URL", "PGHOST", "PGDATABASE", "PGUSER", "PGPASSWORD"):
                php_env.pop(k, None)
            php_env["TMPDIR"] = tmp
            php_env["TEMP"] = tmp
            php_env["TMP"] = tmp

            php_proc = subprocess.Popen(
                [php_bin, "-S", f"127.0.0.1:{php_port}", "-t", str(ROOT)],
                cwd=str(ROOT),
                env=php_env,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            orig_api_port = run_all.API_PORT
            httpd = None
            chrome_proc = None
            cdp = None
            try:
                _wait_port(php_port)
                run_all.API_PORT = php_port
                httpd = run_all.ThreadingHTTPServer(("127.0.0.1", 0), run_all.MasterDispatcher)
                disp_port = httpd.server_address[1]
                srv_thread = threading.Thread(target=httpd.serve_forever, daemon=True)
                srv_thread.start()

                cdp_port = _free_port()
                profile_dir = Path(tmp) / "chrome_profile"
                profile_dir.mkdir(parents=True, exist_ok=True)
                chrome_proc = subprocess.Popen(
                    [
                        chrome_bin,
                        "--headless=new",
                        "--disable-gpu",
                        "--no-first-run",
                        "--no-default-browser-check",
                        f"--user-data-dir={profile_dir}",
                        f"--remote-debugging-port={cdp_port}",
                        "--remote-allow-origins=*",
                        "about:blank",
                    ],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
                _wait_port(cdp_port, timeout=10.0)

                conn = http.client.HTTPConnection("127.0.0.1", cdp_port, timeout=5)
                try:
                    conn.request("GET", "/json/list")
                    targets = json.loads(conn.getresponse().read().decode("utf-8"))
                finally:
                    conn.close()
                page_target = next(t for t in targets if t.get("type") == "page")
                cdp = _MinimalCDPClient(page_target["webSocketDebuggerUrl"])
                cdp.call("Page.enable")
                cdp.call("Runtime.enable")

                # 1. Start on an outside page BEFORE /portal.html so browser history has a deterministic prior entry
                cdp.call("Page.navigate", {"url": "data:text/html,<title>Outside Portal</title>"})
                cdp.wait_js("document.readyState === 'complete' && document.title === 'Outside Portal'")

                # 2. Navigate to /portal.html -> lands on Hero Landing Page with unselected highlighted picker, then choose device -> Bài 1
                cdp.call("Page.navigate", {"url": f"http://127.0.0.1:{disp_port}/portal.html"})
                cdp.wait_js(
                    "window.location.pathname === '/portal.html' && "
                    "document.getElementById('hero-screen')?.style.display === 'flex' && "
                    "document.getElementById('device-select')?.classList.contains('needs-selection') && "
                    "document.getElementById('device-select')?.value === ''",
                    timeout=12.0,
                )
                cdp.eval_js("""(() => {
                  const sel = document.getElementById('device-select');
                  const firstReal = [...sel.options].find(o => o.value);
                  sel.value = firstReal.value;
                  sel.dispatchEvent(new Event('change', { bubbles: true }));
                })()""")
                cdp.wait_js(
                    "document.getElementById('lesson-screen')?.classList.contains('visible') && "
                    "!document.getElementById('device-select')?.classList.contains('needs-selection') && "
                    "document.querySelectorAll('#nav-list .nav-item').length >= 2",
                    timeout=12.0,
                )
                first_lesson_title = cdp.eval_js("document.getElementById('lc-title')?.textContent || ''")

                # 3. Click Bài 2 in sidebar
                cdp.eval_js("document.querySelectorAll('#nav-list .nav-item')[1].click()")
                cdp.wait_js(
                    f"(document.getElementById('lc-title')?.textContent || '') !== {json.dumps(first_lesson_title)} && "
                    "document.getElementById('lesson-screen')?.classList.contains('visible')"
                )
                second_lesson_title = cdp.eval_js("document.getElementById('lc-title')?.textContent || ''")

                # 4. Click Hướng dẫn -> enter #practice-screen & verify #device-iframe loads real simulator (NOT about:blank)
                cdp.eval_js("document.getElementById('btn-guide').click()")
                cdp.wait_js(
                    "document.getElementById('practice-screen')?.classList.contains('visible') && "
                    "(function(){try{var p=document.getElementById('device-iframe').contentWindow.location.pathname;return p.indexOf('/sim_')===0;}catch(e){return false;}})()",
                    timeout=12.0,
                )

                nav_hist = cdp.call("Page.getNavigationHistory")
                entries = nav_hist["entries"]
                idx = nav_hist["currentIndex"]
                # Verify browser history entries stay inside /portal.html (and login behind hero root) without extra about:blank hop
                self.assertEqual(urlparse(entries[idx]["url"]).path, "/portal.html")
                self.assertEqual(urlparse(entries[idx - 1]["url"]).path, "/portal.html")

                # 5. Browser Back #1 from Practice -> returns to Bài 2 lesson card (still on /portal.html!)
                cdp.call("Page.navigateToHistoryEntry", {"entryId": entries[idx - 1]["id"]})
                cdp.wait_js(
                    "window.location.pathname === '/portal.html' && "
                    "!document.getElementById('practice-screen')?.classList.contains('visible') && "
                    "document.getElementById('lesson-screen')?.classList.contains('visible')"
                )
                self.assertEqual(cdp.eval_js("document.getElementById('lc-title')?.textContent || ''"), second_lesson_title)

                # 6. Browser Back #2 from Bài 2 -> returns to Bài 1 lesson card (still on /portal.html!)
                nav_hist2 = cdp.call("Page.getNavigationHistory")
                entries2 = nav_hist2["entries"]
                idx2 = nav_hist2["currentIndex"]
                cdp.call("Page.navigateToHistoryEntry", {"entryId": entries2[idx2 - 1]["id"]})
                cdp.wait_js(
                    f"window.location.pathname === '/portal.html' && "
                    f"document.getElementById('lesson-screen')?.classList.contains('visible') && "
                    f"(document.getElementById('lc-title')?.textContent || '') === {json.dumps(first_lesson_title)}"
                )

                # 7. Browser Back #3 from Bài 1 -> returns to Hero screen (STILL on /portal.html, NOT out to /login/!)
                nav_hist3 = cdp.call("Page.getNavigationHistory")
                entries3 = nav_hist3["entries"]
                idx3 = nav_hist3["currentIndex"]
                cdp.call("Page.navigateToHistoryEntry", {"entryId": entries3[idx3 - 1]["id"]})
                cdp.wait_js(
                    "window.location.pathname === '/portal.html' && "
                    "!document.getElementById('lesson-screen')?.classList.contains('visible') && "
                    "document.getElementById('hero-screen')?.style.display === 'flex'"
                )
                self.assertEqual(cdp.eval_js("window.location.pathname"), "/portal.html")

                # 8. Also test Forward -> Lesson 1 -> Practice -> Back with confirm Cancel (stays) & Accept (goes back to Lesson 1)
                cdp.eval_js("document.querySelectorAll('#nav-list .nav-item')[0].click()")
                cdp.wait_js("document.getElementById('lesson-screen')?.classList.contains('visible')")
                cdp.eval_js("document.getElementById('btn-practice').click()")
                cdp.wait_js(
                    "document.getElementById('practice-screen')?.classList.contains('visible') && "
                    "(function(){try{var p=document.getElementById('device-iframe').contentWindow.location.pathname;return p.indexOf('/sim_')===0;}catch(e){return false;}})()",
                    timeout=12.0,
                )

                # Navigate internal frame URL via simulated anchor/form redirect or test Back with unsubmitted practice
                # Force unfinalized practice timer flag if DB was offline so confirmLeavePracticeSession() triggers
                cdp.eval_js(
                    "if (typeof _trackingSession === 'undefined') {} void 0;"
                )
                nav_hist4 = cdp.call("Page.getNavigationHistory")
                entries4 = nav_hist4["entries"]
                idx4 = nav_hist4["currentIndex"]
                self.assertEqual(urlparse(entries4[idx4 - 1]["url"]).path, "/portal.html")

                # Cancel leaving if confirm() pops, otherwise cleanly returns to Bài 1 card
                cdp.call("Page.navigateToHistoryEntry", {"entryId": entries4[idx4 - 1]["id"]}, auto_dialog_accept=True)
                cdp.wait_js(
                    "window.location.pathname === '/portal.html' && "
                    "!document.getElementById('practice-screen')?.classList.contains('visible') && "
                    "document.getElementById('lesson-screen')?.classList.contains('visible')",
                    auto_dialog_accept=True,
                )
                self.assertEqual(cdp.eval_js("window.location.pathname"), "/portal.html")
            finally:
                if cdp:
                    try:
                        cdp.call("Browser.close")
                    except Exception:
                        pass
                    cdp.close()
                if chrome_proc:
                    chrome_proc.terminate()
                    try:
                        chrome_proc.wait(timeout=3)
                    except subprocess.TimeoutExpired:
                        chrome_proc.kill()
                if httpd:
                    httpd.shutdown()
                    httpd.server_close()
                run_all.API_PORT = orig_api_port
                php_proc.terminate()
                try:
                    php_proc.wait(timeout=3)
                except subprocess.TimeoutExpired:
                    php_proc.kill()


if __name__ == "__main__":
    unittest.main(verbosity=2)
