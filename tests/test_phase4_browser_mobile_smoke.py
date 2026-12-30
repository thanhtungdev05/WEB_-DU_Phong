#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Phase 4 — Real Headless Browser (Chrome/Edge CDP) Mobile & Responsive Smoke Verification.

Launches headless Chromium/Edge against MasterDispatcher (run_all.py) and verifies:
1. portal.html (mobile touch UA):
   - Zero uncaught JS errors or console.error messages.
   - Fixed 1280px legacy viewport on non-Mesh lessons + html.mobile-device-mode active.
   - #sidebar behaves as fixed overlay drawer and auto-collapses when selecting a lesson.
   - Switching to a Mesh Lab practice lesson switches viewport to device-width + viewport-fit=cover,
     hides Portal #topbar on mobile, keeps .practice-toolbar visible without overflow, and anchors
     #practice-bubble-container at top-right (not colliding with bottom-right pill).
2. mesh-lab.html (iPhone X 375x812 portrait & 812x375 landscape):
   - Zero uncaught JS errors, zero failed asset loads (HTTP >= 400).
   - No horizontal page blowout, .cfg-input >= 16px (anti-iOS-zoom), .nq-btn touch height >= 30px,
     and .osi-grid collapses to 1 column on portrait mobile.
"""

from __future__ import annotations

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
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import run_all
from tests.mesh_test_helpers import IsolatedMeshWorkspaceMixin


class _MockPhpPortalHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        return

    def do_GET(self):
        if self.path.startswith("/api/index.php/auth/session"):
            body = json.dumps({"user": {"id": 1, "role": "DEV", "email": "dev@fpt.vn"}}).encode("utf-8")
            st = 200
        elif self.path.startswith("/api/index.php/learning/mesh-grant"):
            body = json.dumps({"grants": {}, "ktv_id": "ktv_smoke_dev"}).encode("utf-8")
            st = 200
        elif self.path.startswith("/api/index.php/learning/catalog"):
            body = json.dumps({
                "devices": [
                    {"device_id": "ac1000f", "labs": [{"lab_id": "LAB_AC1000F_01", "lab_name": "Bài 1: Cấu hình PPPoE"}]},
                    {"device_id": "ax3000c", "labs": [
                        {"lab_id": "LAB_AX3000CV2_01", "lab_name": "Bài 1: Cấu hình PPPoE"},
                        {"lab_id": "LAB_AX3000CV2_07", "lab_name": "Bài 7: Cấu hình Mesh wifi"},
                    ]},
                ]
            }).encode("utf-8")
            st = 200
        else:
            body = b'{"ok":true}'
            st = 200
        self.send_response(st)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def _find_browser_binary() -> str | None:
    candidates = [
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    ]
    for p in candidates:
        if Path(p).is_file():
            return p
    for name in ("chrome", "msedge", "chromium"):
        found = shutil.which(name)
        if found:
            return found
    return None


def _pick_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class _SimpleCdpClient:
    """Minimal pure-stdlib RFC 6455 WebSocket CDP client."""

    def __init__(self, ws_url: str):
        parsed = urlparse(ws_url)
        host = parsed.hostname or "127.0.0.1"
        port = parsed.port or 80
        path = parsed.path + (f"?{parsed.query}" if parsed.query else "")
        self.sock = socket.create_connection((host, port), timeout=15)
        key = base64.b64encode(os.urandom(16)).decode("ascii")
        req = (
            f"GET {path} HTTP/1.1\r\n"
            f"Host: {host}:{port}\r\n"
            f"Upgrade: websocket\r\n"
            f"Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            f"Sec-WebSocket-Version: 13\r\n\r\n"
        )
        self.sock.sendall(req.encode("ascii"))
        buf = b""
        while b"\r\n\r\n" not in buf:
            chunk = self.sock.recv(4096)
            if not chunk:
                raise RuntimeError("WebSocket handshake failed")
            buf += chunk
        hdr_end = buf.find(b"\r\n\r\n") + 4
        self._rx_extra = buf[hdr_end:]
        self._cmd_id = 0
        self.events: list[dict] = []

    def _recv_exact(self, n: int) -> bytes:
        chunks = []
        have = len(self._rx_extra)
        if have >= n:
            out = self._rx_extra[:n]
            self._rx_extra = self._rx_extra[n:]
            return out
        if have > 0:
            chunks.append(self._rx_extra)
            self._rx_extra = b""
        remaining = n - have
        while remaining > 0:
            chunk = self.sock.recv(remaining)
            if not chunk:
                raise EOFError("WebSocket closed")
            chunks.append(chunk)
            remaining -= len(chunk)
        return b"".join(chunks)

    def _send_text(self, text: str) -> None:
        payload = text.encode("utf-8")
        length = len(payload)
        mask = os.urandom(4)
        header = bytearray([0x81])
        if length < 126:
            header.append(0x80 | length)
        elif length < 65536:
            header.append(0x80 | 126)
            header.extend(struct.pack("!H", length))
        else:
            header.append(0x80 | 127)
            header.extend(struct.pack("!Q", length))
        header.extend(mask)
        masked = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
        self.sock.sendall(bytes(header) + masked)

    def _recv_frame(self) -> tuple[int, bytes]:
        while True:
            b1, b2 = self._recv_exact(2)
            opcode = b1 & 0x0F
            length = b2 & 0x7F
            is_masked = (b2 & 0x80) != 0
            if length == 126:
                length = struct.unpack("!H", self._recv_exact(2))[0]
            elif length == 127:
                length = struct.unpack("!Q", self._recv_exact(8))[0]
            mask = self._recv_exact(4) if is_masked else None
            payload = self._recv_exact(length)
            if mask:
                payload = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
            if opcode == 0x8:
                raise EOFError("WebSocket close frame")
            if opcode == 0x9:
                # Ping -> Pong (masked)
                pmask = os.urandom(4)
                pframe = bytearray([0x8A, 0x80 | min(125, len(payload))]) + pmask
                self.sock.sendall(bytes(pframe) + bytes(b ^ pmask[i % 4] for i, b in enumerate(payload)))
                continue
            return opcode, payload

    def call(self, method: str, params: dict | None = None, timeout_sec: float = 15.0) -> dict:
        self._cmd_id += 1
        cid = self._cmd_id
        self._send_text(json.dumps({"id": cid, "method": method, "params": params or {}}))
        deadline = time.time() + timeout_sec
        while time.time() < deadline:
            _, raw = self._recv_frame()
            msg = json.loads(raw.decode("utf-8"))
            if msg.get("id") == cid:
                if "error" in msg:
                    raise RuntimeError(f"CDP {method} error: {msg['error']}")
                return msg.get("result") or {}
            self.events.append(msg)
        raise TimeoutError(f"Timed out waiting for CDP response {method}")

    def eval_js(self, expr: str, await_promise: bool = True):
        res = self.call(
            "Runtime.evaluate",
            {
                "expression": expr,
                "returnByValue": True,
                "awaitPromise": await_promise,
            },
        )
        if "exceptionDetails" in res:
            raise AssertionError(f"JS eval exception: {res['exceptionDetails']}")
        return (res.get("result") or {}).get("value")

    def close(self) -> None:
        try:
            self.sock.close()
        except Exception:
            pass


class Phase4BrowserMobileSmokeTests(IsolatedMeshWorkspaceMixin, unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.browser_bin = _find_browser_binary()
        if not cls.browser_bin:
            raise unittest.SkipTest("No Chrome/Edge browser binary found")

        cls.enter_isolated_mesh_workspace()
        cls._orig_app_env = os.environ.get("APP_ENV")
        cls._orig_api_port = run_all.API_PORT
        os.environ["APP_ENV"] = "local"

        cls.mock_php = ThreadingHTTPServer(("127.0.0.1", 0), _MockPhpPortalHandler)
        cls.mock_php_thread = threading.Thread(target=cls.mock_php.serve_forever, daemon=True)
        cls.mock_php_thread.start()
        run_all.API_PORT = cls.mock_php.server_address[1]

        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), run_all.MasterDispatcher)
        cls.port = cls.server.server_address[1]
        cls.srv_thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.srv_thread.start()

        cls.cdp_port = _pick_free_port()
        cls.profile_dir = tempfile.mkdtemp(prefix="ftc_cdp_profile_")
        cls.proc = subprocess.Popen(
            [
                cls.browser_bin,
                "--headless=new",
                f"--remote-debugging-port={cls.cdp_port}",
                f"--user-data-dir={cls.profile_dir}",
                "--no-first-run",
                "--no-default-browser-check",
                "--disable-gpu",
                "--disable-extensions",
                "about:blank",
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

        # Wait up to 15s for DevTools HTTP endpoint
        target_ws = None
        deadline = time.time() + 15.0
        while time.time() < deadline:
            try:
                conn = http.client.HTTPConnection("127.0.0.1", cls.cdp_port, timeout=2)
                conn.request("GET", "/json/list")
                resp = conn.getresponse()
                raw_json = resp.read().decode("utf-8")
                conn.close()
                if resp.status == 200:
                    targets = json.loads(raw_json)
                    for t in targets:
                        if t.get("type") == "page" and t.get("webSocketDebuggerUrl"):
                            target_ws = t["webSocketDebuggerUrl"]
                            break
                    if target_ws:
                        break
                    conn2 = http.client.HTTPConnection("127.0.0.1", cls.cdp_port, timeout=2)
                    conn2.request("PUT", "/json/new?about:blank")
                    r2 = conn2.getresponse()
                    if r2.status == 200:
                        target_ws = json.loads(r2.read().decode("utf-8")).get("webSocketDebuggerUrl")
                        conn2.close()
                        if target_ws:
                            break
                    conn2.close()
            except Exception:
                pass
            time.sleep(0.2)
        if not target_ws:
            raise RuntimeError("Headless Chrome/Edge DevTools endpoint did not start in time")
        cls.cdp = _SimpleCdpClient(target_ws)
        cls.cdp.call("Page.enable")
        cls.cdp.call("Runtime.enable")
        cls.cdp.call("Network.enable")

    @classmethod
    def tearDownClass(cls):
        if getattr(cls, "cdp", None):
            cls.cdp.close()
        if getattr(cls, "proc", None):
            cls.proc.terminate()
            try:
                cls.proc.wait(timeout=5)
            except Exception:
                cls.proc.kill()
        if getattr(cls, "profile_dir", None):
            shutil.rmtree(cls.profile_dir, ignore_errors=True)
        if getattr(cls, "server", None):
            cls.server.shutdown()
            cls.server.server_close()
            cls.srv_thread.join(timeout=5)
        if getattr(cls, "mock_php", None):
            cls.mock_php.shutdown()
            cls.mock_php.server_close()
            cls.mock_php_thread.join(timeout=5)
        run_all.API_PORT = cls._orig_api_port
        if cls._orig_app_env is None:
            os.environ.pop("APP_ENV", None)
        else:
            os.environ["APP_ENV"] = cls._orig_app_env
        cls.exit_isolated_mesh_workspace()

    def _navigate_and_settle(self, url: str, settle_ms: int = 800):
        self.cdp.events.clear()
        self.cdp.call("Page.navigate", {"url": url})
        # Wait for document.readyState === 'complete'
        deadline = time.time() + 15.0
        while time.time() < deadline:
            ready = self.cdp.eval_js("document.readyState", await_promise=False)
            if ready == "complete":
                break
            time.sleep(0.1)
        time.sleep(settle_ms / 1000.0)

    def _collect_errors(self) -> tuple[list[str], list[str]]:
        js_errors = []
        http_errors = []
        for ev in self.cdp.events:
            m = ev.get("method")
            p = ev.get("params") or {}
            if m == "Runtime.exceptionThrown":
                desc = ((p.get("exceptionDetails") or {}).get("exception") or {}).get("description") or str(p)
                js_errors.append(desc)
            elif m == "Runtime.consoleAPICalled" and p.get("type") == "error":
                args = [str(a.get("value", a.get("description", ""))) for a in (p.get("args") or [])]
                js_errors.append("console.error: " + " ".join(args))
            elif m == "Network.responseReceived":
                resp = p.get("response") or {}
                st = int(resp.get("status") or 0)
                u = str(resp.get("url") or "")
                # Ignore favicon 404 or background optional tracking pings if PHP isn't running
                if st >= 400 and "favicon" not in u and "/api/index.php" not in u:
                    http_errors.append(f"HTTP {st}: {u}")
        return js_errors, http_errors

    def test_1_mesh_lab_mobile_portrait_and_landscape_render(self):
        iphone_ua = (
            "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) "
            "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
        )
        self.cdp.call("Emulation.setUserAgentOverride", {"userAgent": iphone_ua})
        self.cdp.call("Emulation.setTouchEmulationEnabled", {"enabled": True, "maxTouchPoints": 5})

        # Portrait 375x812
        self.cdp.call(
            "Emulation.setDeviceMetricsOverride",
            {"width": 375, "height": 812, "deviceScaleFactor": 3, "mobile": True},
        )
        self._navigate_and_settle(f"http://127.0.0.1:{self.port}/mesh-lab.html", settle_ms=1000)

        js_err, http_err = self._collect_errors()
        self.assertEqual(js_err, [], f"Mesh Lab mobile portrait JS errors: {js_err}")
        self.assertEqual(http_err, [], f"Mesh Lab mobile portrait asset errors: {http_err}")

        standalone_gate = self.cdp.eval_js("""(() => {
          const rs = document.getElementById('access-restricted-screen');
          const studio = document.querySelector('.studio-container');
          return {
            meshLabReady: Boolean(window._meshLabReady),
            restrictedDisplay: rs ? getComputedStyle(rs).display : null,
            studioDisplay: studio ? getComputedStyle(studio).display : null
          };
        })()""")
        self.assertTrue(standalone_gate["meshLabReady"], f"Standalone Mesh Lab failed to init: {standalone_gate}")
        self.assertNotEqual(standalone_gate["restrictedDisplay"], "flex", f"Unexpected lock screen: {standalone_gate}")
        self.assertNotEqual(standalone_gate["studioDisplay"], "none", f"Studio hidden: {standalone_gate}")

        metrics_portrait = self.cdp.eval_js("""(() => {
          const canvas = document.getElementById('net-canvas');
          const osi = document.querySelector('.osi-grid');
          const nq = document.querySelector('.nq-btn');
          const cfgInput = document.querySelector('.cfg-input');
          const osiCols = osi ? getComputedStyle(osi).gridTemplateColumns.trim().split(/\\s+/).length : 0;
          return {
            docScrollW: document.documentElement.scrollWidth,
            winW: window.innerWidth,
            canvasW: canvas ? canvas.getBoundingClientRect().width : 0,
            osiCols,
            nqMinH: nq ? getComputedStyle(nq).minHeight : null,
            cfgFontSize: cfgInput ? getComputedStyle(cfgInput).fontSize : null,
            viewportContent: (document.querySelector('meta[name="viewport"]') || {}).content || ''
          };
        })()""")

        self.assertEqual(metrics_portrait["winW"], 375)
        self.assertIn("viewport-fit=cover", metrics_portrait["viewportContent"])
        self.assertLessEqual(
            metrics_portrait["docScrollW"],
            385,
            f"Mesh Lab portrait overflowed horizontally: {metrics_portrait}",
        )
        self.assertGreater(metrics_portrait["canvasW"], 250)
        if metrics_portrait["osiCols"]:
            self.assertEqual(metrics_portrait["osiCols"], 1, "OSI grid must stack to 1 column on 375px portrait")
        if metrics_portrait["cfgFontSize"]:
            self.assertEqual(metrics_portrait["cfgFontSize"], "16px")

        # Landscape 812x375
        self.cdp.call(
            "Emulation.setDeviceMetricsOverride",
            {"width": 812, "height": 375, "deviceScaleFactor": 3, "mobile": True},
        )
        self.cdp.eval_js("window.dispatchEvent(new Event('resize'));")
        time.sleep(0.35)
        metrics_land = self.cdp.eval_js("""(() => ({
          winW: window.innerWidth,
          winH: window.innerHeight,
          docScrollW: document.documentElement.scrollWidth,
          canvasH: (document.getElementById('net-canvas') || {getBoundingClientRect: () => ({height: 0})}).getBoundingClientRect().height
        }))()""")
        self.assertEqual(metrics_land["winW"], 812)
        self.assertLessEqual(metrics_land["docScrollW"], 820)
        self.assertGreater(metrics_land["canvasH"], 150)

    def test_2_portal_mobile_drawer_and_mesh_bubble_transitions(self):
        iphone_ua = (
            "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) "
            "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
        )
        self.cdp.call("Emulation.setUserAgentOverride", {"userAgent": iphone_ua})
        self.cdp.call("Emulation.setTouchEmulationEnabled", {"enabled": True, "maxTouchPoints": 5})
        self.cdp.call(
            "Emulation.setDeviceMetricsOverride",
            {"width": 390, "height": 844, "deviceScaleFactor": 3, "mobile": True},
        )

        self._navigate_and_settle(f"http://127.0.0.1:{self.port}/portal.html", settle_ms=1100)

        js_err, http_err = self._collect_errors()
        self.assertEqual(js_err, [], f"Portal mobile JS errors: {js_err}")
        self.assertEqual(http_err, [], f"Portal mobile asset errors: {http_err}")

        initial_state = self.cdp.eval_js("""(() => {
          const sidebar = document.getElementById('sidebar');
          const toggle = document.querySelector('.topbar-toggle-btn');
          const appEl = document.getElementById('app');
          const hero = document.getElementById('hero-screen');
          const heroImg = hero ? hero.querySelector('img[src*="fox-mesh-hero"]') : null;
          const heroTitle = hero ? hero.querySelector('.hero-title') : null;
          return {
            hasMobileMode: document.documentElement.classList.contains('mobile-device-mode'),
            sidebarPos: sidebar ? getComputedStyle(sidebar).position : null,
            sidebarCollapsed: sidebar ? sidebar.classList.contains('collapsed') : false,
            toggleVisible: toggle ? getComputedStyle(toggle).display !== 'none' : false,
            appH: appEl ? getComputedStyle(appEl).height : null,
            viewportContent: (document.querySelector('meta[name="viewport"]') || {}).content || '',
            heroDisplay: hero ? getComputedStyle(hero).display : null,
            heroTitleText: heroTitle ? heroTitle.textContent.trim() : '',
            heroImgOk: Boolean(heroImg && heroImg.complete && heroImg.naturalWidth > 0)
          };
        })()""")

        self.assertTrue(initial_state["hasMobileMode"], "html.mobile-device-mode must be active on iPhone touch portal")
        self.assertEqual(initial_state["sidebarPos"], "fixed", "Mobile portal #sidebar must be fixed overlay drawer")
        self.assertTrue(initial_state["sidebarCollapsed"], "Mobile landing hero must start with #sidebar collapsed")
        self.assertTrue(initial_state["toggleVisible"], "Topbar hamburger toggle must stay visible on mobile")
        self.assertIn("width=1280", initial_state["viewportContent"], "Home/legacy Portal keeps width=1280")
        self.assertEqual(initial_state["heroDisplay"], "flex", "Initial /portal.html entry must show Hero Landing Page")
        self.assertEqual(initial_state["heroTitleText"], "HÃY CHỌN THIẾT BỊ GIẢ LẬP:")
        self.assertTrue(initial_state["heroImgOk"], "Fox mascot hero image must finish loading cleanly")

        # Open mobile drawer via topbar toggle, verify highlighted unselected picker -> pick first device -> sidebar auto-collapses even though layout width is 1280px
        after_lesson = self.cdp.eval_js("""(() => {
          const toggle = document.querySelector('.topbar-toggle-btn');
          const sidebar = document.getElementById('sidebar');
          const sel = document.getElementById('device-select');
          if (toggle) toggle.click();
          const opened = sidebar ? !sidebar.classList.contains('collapsed') : false;
          const startedUnselected = Boolean(sel && sel.value === '' && sel.classList.contains('needs-selection'));
          const firstReal = sel ? [...sel.options].find(o => o.value) : null;
          if (!firstReal) return { opened, startedUnselected, clicked: false };
          sel.value = firstReal.value;
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          const firstNav = document.querySelector('#nav-list .nav-item');
          return {
            opened,
            startedUnselected,
            clicked: Boolean(firstNav),
            collapsed: sidebar ? sidebar.classList.contains('collapsed') : false,
            lessonVisible: document.getElementById('lesson-screen').classList.contains('visible')
          };
        })()""")
        self.assertTrue(after_lesson["opened"], "Tapping hamburger toggle must open mobile drawer")
        self.assertTrue(after_lesson["startedUnselected"], "Mobile drawer must start with unselected highlighted picker")
        self.assertTrue(after_lesson["clicked"], "Selecting a device must populate nav items in sidebar")
        self.assertTrue(after_lesson["collapsed"], "Sidebar must auto-collapse after choosing a device/lesson on mobile")
        self.assertTrue(after_lesson["lessonVisible"])

        # Switch to Mesh Lab applied lesson (e.g. LAB_AX3000CV2_07) and enter practice mode
        after_mesh = self.cdp.eval_js("""(async () => {
          const tab = document.getElementById('menu-tab-applied');
          if (tab) tab.click();
          await new Promise(r => setTimeout(r, 100));
          const meshItem = document.querySelector('#nav-list .nav-item[data-lesson-id="LAB_AX3000CV2_07"], #nav-list .nav-item');
          if (!meshItem) return { ok: false, reason: 'no mesh item' };
          meshItem.click();
          await new Promise(r => setTimeout(r, 150));
          const btnPrac = document.getElementById('btn-practice');
          if (btnPrac) btnPrac.click();
          const deadline = Date.now() + 5000;
          let iframeState = null;
          while (Date.now() < deadline) {
            await new Promise(r => setTimeout(r, 150));
            const frame = document.getElementById('device-iframe');
            const fWin = frame && frame.contentWindow;
            const fDoc = frame && frame.contentDocument;
            if (fWin && fDoc && fDoc.readyState === 'complete') {
              const rs = fDoc.getElementById('access-restricted-screen');
              const studio = fDoc.querySelector('.studio-container');
              const rsDisp = rs ? fWin.getComputedStyle(rs).display : null;
              const studioDisp = studio ? fWin.getComputedStyle(studio).display : null;
              if (fWin._meshLabReady || rsDisp === 'flex') {
                const titleEl = fDoc.getElementById('mesh-spec-lesson-title');
                const bodyEl = fDoc.getElementById('mesh-spec-body');
                iframeState = {
                  src: frame.getAttribute('src') || '',
                  meshLabReady: Boolean(fWin._meshLabReady),
                  restrictedDisplay: rsDisp,
                  studioDisplay: studioDisp,
                  specTitle: titleEl ? titleEl.textContent.trim() : '',
                  specHasContent: Boolean(bodyEl && bodyEl.innerHTML && bodyEl.innerHTML.trim().length > 0)
                };
                break;
              }
            }
          }
          const bubble = document.getElementById('practice-bubble-container');
          const toolbar = document.querySelector('.practice-toolbar');
          return {
            ok: true,
            practiceActive: document.body.classList.contains('practice-screen-active'),
            meshLabActive: document.body.classList.contains('mesh-lab-active'),
            viewportContent: (document.querySelector('meta[name="viewport"]') || {}).content || '',
            topbarDisplay: getComputedStyle(document.getElementById('topbar')).display,
            toolbarRect: toolbar ? toolbar.getBoundingClientRect() : null,
            bubbleDisplay: bubble ? bubble.style.display : null,
            bubbleTop: bubble ? bubble.style.top : null,
            bubbleBottom: bubble ? bubble.style.bottom : null,
            iframeState,
          };
        })()""")
        self.assertTrue(after_mesh["ok"], str(after_mesh))
        self.assertTrue(after_mesh["practiceActive"])
        if after_mesh["meshLabActive"]:
            self.assertIn("width=device-width", after_mesh["viewportContent"])
            self.assertEqual(after_mesh["topbarDisplay"], "none")
            self.assertEqual(after_mesh["bubbleTop"], "88px")
            self.assertEqual(after_mesh["bubbleBottom"], "auto")
            self.assertIsNotNone(after_mesh["iframeState"], "Expected child mesh-lab iframe to finish initializing")
            self.assertTrue(after_mesh["iframeState"]["meshLabReady"], f"Child Mesh Lab not ready: {after_mesh['iframeState']}")
            self.assertNotEqual(after_mesh["iframeState"]["restrictedDisplay"], "flex", f"Child Mesh Lab locked screen: {after_mesh['iframeState']}")
            self.assertNotEqual(after_mesh["iframeState"]["studioDisplay"], "none", f"Child Mesh Lab studio hidden: {after_mesh['iframeState']}")
            self.assertIn("AX3000CV2", after_mesh["iframeState"]["specTitle"])
            self.assertTrue(after_mesh["iframeState"]["specHasContent"])
            js_err2, http_err2 = self._collect_errors()
            self.assertEqual(js_err2, [], f"Mesh iframe runtime JS errors: {js_err2}")
            self.assertEqual(http_err2, [], f"Mesh iframe asset errors: {http_err2}")

    def test_3_mesh_lab_desktop_mouse_double_click_and_drag(self):
        """Real mouse double-click (with realistic 2px micro-jitter) must open device UI window."""
        self.cdp.call("Emulation.setTouchEmulationEnabled", {"enabled": False})
        self.cdp.call(
            "Emulation.setDeviceMetricsOverride",
            {"width": 1280, "height": 800, "deviceScaleFactor": 1, "mobile": False},
        )
        self._navigate_and_settle(f"http://127.0.0.1:{self.port}/mesh-lab.html", settle_ms=900)
        self.cdp.events.clear()

        spawn = self.cdp.eval_js("""(() => {
          const n = spawnNode('ax3000c', 220, 175);
          renderCanvas();
          const r = document.getElementById(n.id).getBoundingClientRect();
          return { nodeId: n.id, cx: r.left + r.width / 2, cy: r.top + r.height / 2, origX: n.x };
        })()""")

        x, y = float(spawn["cx"]), float(spawn["cy"])
        self.cdp.call("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": x, "y": y})
        self.cdp.call("Input.dispatchMouseEvent", {"type": "mousePressed", "x": x, "y": y, "button": "left", "buttons": 1, "clickCount": 1})
        self.cdp.call("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": x, "y": y, "button": "left", "buttons": 0, "clickCount": 1})
        time.sleep(0.06)
        self.cdp.call("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": x + 2, "y": y + 1})
        self.cdp.call("Input.dispatchMouseEvent", {"type": "mousePressed", "x": x + 2, "y": y + 1, "button": "left", "buttons": 1, "clickCount": 2})
        self.cdp.call("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": x + 2, "y": y + 1, "button": "left", "buttons": 0, "clickCount": 2})
        time.sleep(0.5)

        opened = self.cdp.eval_js("""(() => {
          const winEl = document.getElementById('cisco-device-window');
          return {
            display: winEl ? winEl.style.display : null,
            activeNode: studioState.activeDeviceWindowNodeId,
          };
        })()""")
        self.assertEqual(opened["display"], "flex", f"Double-click failed to open device window: {opened}")
        self.assertEqual(opened["activeNode"], spawn["nodeId"])

        self.cdp.eval_js("closeDeviceWindow('all')")
        time.sleep(0.2)

        # Real mouse drag >= 5px moves node on canvas
        self.cdp.call("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": x, "y": y})
        self.cdp.call("Input.dispatchMouseEvent", {"type": "mousePressed", "x": x, "y": y, "button": "left", "buttons": 1, "clickCount": 1})
        self.cdp.call("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": x + 55, "y": y + 20, "button": "left", "buttons": 1})
        self.cdp.call("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": x + 55, "y": y + 20, "button": "left", "buttons": 0, "clickCount": 1})
        time.sleep(0.2)

        after_drag_x = self.cdp.eval_js(f"(() => {{ const n = studioState.nodes.find(v => v.id === {json.dumps(spawn['nodeId'])}); return n ? n.x : null; }})()")
        self.assertGreater(after_drag_x, spawn["origX"] + 30)


if __name__ == "__main__":
    unittest.main()
