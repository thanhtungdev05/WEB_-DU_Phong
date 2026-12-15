#!/usr/bin/env python3
"""Regression tests for Step 3 runtime/session/directory/dispatcher hardening."""

import contextlib
import hashlib
import http.client
import http.cookiejar
import importlib
import io
import json
import os
import shutil
import subprocess
import sys
import threading
import time
import unittest
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


@contextlib.contextmanager
def _serve(handler_cls):
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), handler_cls)
    port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    try:
        yield port
    finally:
        httpd.shutdown()
        httpd.server_close()
        thread.join(timeout=5)


def _http_get(port: int, path: str, headers: dict | None = None):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    try:
        conn.request("GET", path, headers=headers or {})
        resp = conn.getresponse()
        body = resp.read()
        return resp.status, dict(resp.getheaders()), body
    finally:
        conn.close()


class Step3RuntimeHardeningTests(unittest.TestCase):
    def test_root_and_subdir_never_return_directory_listing(self):
        cases = [
            ("simulators.ont_be6500c.src.server", "H", "home__overview", "/assets/"),
            ("simulators.sim_ONT_be6500c.src.server", "H", "home__overview", "/assets/"),
            ("simulators.sim_be15000.server", "H", "login", "/pages/"),
        ]
        for mod_name, cls_name, expected_marker, subdir in cases:
            mod = importlib.import_module(mod_name)
            handler_cls = getattr(mod, cls_name)
            with _serve(handler_cls) as port:
                for path in ("/", "/?_t=12345&_ktv=ktv_step3", "/index.html?_t=12345&_ktv=ktv_step3"):
                    status, _, body = _http_get(port, path)
                    text = body.decode("utf-8", errors="ignore")
                    self.assertEqual(status, 200, f"{mod_name} {path} returned {status}")
                    self.assertNotIn("Directory listing for", text, f"{mod_name} {path} exposed directory listing")
                    self.assertIn(expected_marker, text.lower(), f"{mod_name} {path} did not serve landing HTML")

                sub_status, _, sub_body = _http_get(port, subdir)
                sub_text = sub_body.decode("utf-8", errors="ignore")
                self.assertEqual(sub_status, 404, f"{mod_name} {subdir} expected 404, got {sub_status}")
                self.assertNotIn("Directory listing for", sub_text)

    def test_reset_device_session_returns_false_when_strict_device_reset_fails(self):
        node_bin = shutil.which("node")
        if not node_bin:
            self.skipTest("node binary not installed")
        app_js = (ROOT / "app.js").read_text(encoding="utf-8")
        self.assertNotIn("results.some(Boolean) || true", app_js)

        start = app_js.index("  function resetDeviceSession(deviceId) {")
        end = app_js.index("  function confirmLeavePracticeSession() {")
        snippet = app_js[start:end]

        node_script = r"""
const assert = require('node:assert/strict');
const vm = require('node:vm');

async function runCase(devId, fetchBehavior) {
  const storage = () => ({ removeItem() {} });
  const sandbox = {
    Set, Promise, Error, encodeURIComponent, Array, String, Date, console,
    currentDeviceId: devId,
    currentLessonId: devId + '-bai1',
    deviceIframe: null,
    window: {},
    localStorage: storage(),
    sessionStorage: storage(),
    DEVICES: [
      { id: 'ax3000gz_v2', folder: 'sim_ax3000gz_v2' },
      { id: 'ac1000z', folder: 'sim_ac1000z' },
      { id: 'be6500c', folder: 'sim_be6500c' },
    ],
    normalizeDeviceId: (v) => String(v || '').trim().toLowerCase(),
    clearSimulatorSessionStorage: () => {},
    getKtvClientId: () => 'ktv_step3',
    fetchWithTimeout: fetchBehavior,
  };
  vm.runInNewContext(process.argv[1] + '\nthis._reset = resetDeviceSession;', sandbox);
  return await sandbox._reset(devId);
}

(async () => {
  // 1. Strict devices return false when reset returns HTTP 500
  for (const dev of ['ax3000gz_v2', 'ac1000z']) {
    const r500 = await runCase(dev, () => Promise.resolve({ ok: false, status: 500 }));
    assert.equal(r500, false, dev + ' must return false on HTTP 500');

    const rThrow = await runCase(dev, () => { throw new Error('network down'); });
    assert.equal(rThrow, false, dev + ' must return false when fetch throws');

    const rReject = await runCase(dev, () => Promise.reject(new Error('timeout')));
    assert.equal(rReject, false, dev + ' must return false when fetch rejects');

    const rOk = await runCase(dev, () => Promise.resolve({ ok: true, status: 200 }));
    assert.equal(rOk, true, dev + ' must return true when HTTP 200 ok');
  }
  console.log('OK_RESET_DEVICE_SESSION');
})();
"""
        res = subprocess.run([node_bin, "-e", node_script, snippet], capture_output=True, text=True, check=True)
        self.assertIn("OK_RESET_DEVICE_SESSION", res.stdout)

    def test_capacity_limits_raised_for_be12000_and_be6500c_stores(self):
        be12_srv = importlib.import_module("simulators.sim_be12000.src.server")
        ont_be65_store = importlib.import_module("simulators.ont_be6500c.src.config_store")
        sim_be65_store = importlib.import_module("simulators.sim_ONT_be6500c.src.config_store")
        self.assertGreaterEqual(be12_srv._MAX_USER_SIMS, 500)
        self.assertGreaterEqual(ont_be65_store._MAX_USER_CACHES, 500)
        self.assertGreaterEqual(sim_be65_store._MAX_USER_CACHES, 500)

    def test_ac1000cv2_emits_rfc6265_separate_set_cookie_headers_and_bounds_auth_sessions(self):
        ac2_srv = importlib.import_module("simulators.ac1000cv2.src.server")

        # Verify _phien_xac_thuc behaves like bounded set with TTL + cap
        bounded = ac2_srv._BoundedAuthSessions(ttl=5, max_entries=3)
        bounded.add("k1")
        bounded.add("k2")
        bounded.add("k3")
        bounded.add("k4")
        self.assertEqual(len(bounded), 3)
        self.assertNotIn("k1", bounded)
        self.assertIn("k4", bounded)
        bounded.discard("k4")
        self.assertNotIn("k4", bounded)

        valid_key = hashlib.sha256(b"admind2admin").hexdigest()
        ktv_id = "ktv_ac2_cookie_test"
        with _serve(ac2_srv.H) as port:
            jar = http.cookiejar.CookieJar()
            opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
            req = urllib.request.Request(
                f"http://127.0.0.1:{port}/GponForm/LoginForm",
                data=f"XRanID={valid_key}".encode("ascii"),
                headers={
                    "Content-Type": "application/x-www-form-urlencoded",
                    "Cookie": f"ktv_client_id={ktv_id}",
                },
                method="POST",
            )
            with opener.open(req, timeout=5) as resp:
                self.assertEqual(resp.status, 200)
                set_cookies = resp.headers.get_all("Set-Cookie", [])

            self.assertEqual(len(set_cookies), 2, f"Expected 2 separate Set-Cookie headers, got {set_cookies!r}")
            cookies_dict = {c.name: c.value for c in jar}
            self.assertEqual(cookies_dict.get("ac1000cv2_auth"), "1")
            self.assertEqual(cookies_dict.get("ac1000cv2_sid"), ktv_id)

            # Check /logout.html and /api/reset also send two separate Set-Cookie expiry headers
            for path, method in (("/logout.html", "GET"), ("/api/reset", "POST")):
                conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
                try:
                    conn.request(method, path, headers={"Cookie": f"ktv_client_id={ktv_id}"})
                    r = conn.getresponse()
                    r.read()
                    hdrs = r.headers.get_all("Set-Cookie", [])
                    self.assertEqual(len(hdrs), 2, f"{method} {path} must emit 2 Set-Cookie headers, got {hdrs!r}")
                    self.assertTrue(any(h.startswith("ac1000cv2_auth=0;") for h in hdrs))
                    self.assertTrue(any(h.startswith("ac1000cv2_sid=;") for h in hdrs))
                finally:
                    conn.close()
        ac2_srv._phien_xac_thuc.discard(ktv_id)

    def test_ax3000s_ap_and_ax3000gz_v2_sessions_have_ttl_and_max_cap(self):
        ap_srv = importlib.import_module("simulators.ax3000s_ap.src.server")
        gzv2_srv = importlib.import_module("simulators.ax3000gz_v2.src.server")

        self.assertGreater(ap_srv._SESSION_TTL_SECONDS, 0)
        self.assertGreaterEqual(ap_srv._MAX_SESSIONS, 200)
        self.assertGreater(gzv2_srv._SESSION_TTL_SECONDS, 0)
        self.assertGreaterEqual(gzv2_srv._MAX_SESSIONS, 200)

        with ap_srv.SESSION_LOCK:
            saved_ap = dict(ap_srv.SESSIONS)
            try:
                ap_srv.SESSIONS.clear()
                now = time.time()
                ap_srv.SESSIONS["expired_sid"] = {
                    "logged_in": False,
                    "ifkey": "k",
                    "client_key": "stale",
                    "created_at": now - 4000,
                    "last_seen": now - 4000,
                }
                for i in range(ap_srv._MAX_SESSIONS + 5):
                    ap_srv.SESSIONS[f"sid_{i:04d}"] = {
                        "logged_in": False,
                        "ifkey": "k",
                        "client_key": f"u_{i}",
                        "created_at": now + i * 0.001,
                        "last_seen": now + i * 0.001,
                    }
                buf = io.StringIO()
                with contextlib.redirect_stderr(buf):
                    removed = ap_srv._prune_sessions_unlocked(now + 10)
                self.assertGreaterEqual(removed, 7)
                self.assertNotIn("expired_sid", ap_srv.SESSIONS)
                self.assertEqual(len(ap_srv.SESSIONS), ap_srv._MAX_SESSIONS - 1)
                self.assertIn("simulator_session_evicted", buf.getvalue())
            finally:
                ap_srv.SESSIONS.clear()
                ap_srv.SESSIONS.update(saved_ap)

        with gzv2_srv.LOCK:
            saved_gz = dict(gzv2_srv.SESSIONS)
            try:
                gzv2_srv.SESSIONS.clear()
                now_m = time.monotonic()
                gzv2_srv.SESSIONS["expired_gz"] = {
                    "logged_in": False,
                    "sess_token": "t",
                    "login_token": None,
                    "last_seen": now_m - 4000,
                }
                for i in range(gzv2_srv._MAX_SESSIONS + 3):
                    gzv2_srv.SESSIONS[f"gz_{i:04d}"] = {
                        "logged_in": False,
                        "sess_token": "t",
                        "login_token": None,
                        "last_seen": now_m + i * 0.001,
                    }
                buf_gz = io.StringIO()
                with contextlib.redirect_stderr(buf_gz):
                    removed_gz = gzv2_srv._prune_sessions_unlocked(now_m + 10)
                self.assertGreaterEqual(removed_gz, 5)
                self.assertNotIn("expired_gz", gzv2_srv.SESSIONS)
                self.assertEqual(len(gzv2_srv.SESSIONS), gzv2_srv._MAX_SESSIONS - 1)
                self.assertIn("simulator_session_evicted", buf_gz.getvalue())
            finally:
                gzv2_srv.SESSIONS.clear()
                gzv2_srv.SESSIONS.update(saved_gz)

    def test_dispatcher_ubus_and_sim_cookie_fallbacks_without_referer(self):
        import run_all

        cases = [
            ("/ubus", "current_sim=sim_ax3000s", "sim_ax3000s"),
            ("/ubus/", "current_sim=sim_ax3000gz", "sim_ax3000gz"),
            ("/ubus", "current_sim=sim_ax3000s_ap", "sim_ax3000s_ap"),
            ("/ubus/", "current_sim=sim_ax3000gzv3", "sim_ax3000gzv3"),
            ("/ubus/", "current_sim=sim_ax3000c", "sim_ax3000c"),
            ("/__sim/reset", "current_sim=sim_ac1000HI", "sim_ac1000HI"),
            ("/__sim/reset", "current_sim=sim_ONT_be6500c", "sim_ONT_be6500c"),
            ("/__sim/reset", "current_sim=sim_be6500c", "sim_be6500c"),
            ("/ubus", "", "sim_ax3000c"),
        ]
        for req_path, cookie_hdr, expected_sim in cases:
            handler = run_all.MasterDispatcher.__new__(run_all.MasterDispatcher)
            handler.path = req_path
            handler.headers = {"Cookie": cookie_hdr} if cookie_hdr else {}
            self.assertEqual(handler.detect_simulator(), expected_sim, f"{req_path} ({cookie_hdr})")

    def test_simulator_servers_ignore_non_numeric_sys_argv1(self):
        code = """
import importlib, sys
sys.argv = ['runner.py', '--test-flag']
expected = [
    ('simulators.mikrotik_hexs.src.server', 'CONG', 8080),
    ('simulators.ont_be6500c.src.server', 'PORT', 8094),
    ('simulators.sim_ONT_be6500c.src.server', 'PORT', 8092),
    ('simulators.ac1000cv2.src.server', 'CONG', 8085),
    ('simulators.ax3000gz_v2.src.server', 'PORT', 8097),
    ('simulators.ac1000z.src.server', 'PORT', 8098),
    ('simulators.sim_ax3000gz.server', 'PORT', 8094),
    ('simulators.sim_ax3000s.server', 'PORT', 8098),
]
for mod_name, attr, val in expected:
    m = importlib.import_module(mod_name)
    assert getattr(m, attr) == val, f'{mod_name}.{attr}={getattr(m, attr)} != {val}'
print('OK_ALL_SIM_ARGV')
"""
        res = subprocess.run(
            [sys.executable, "-c", code],
            cwd=str(ROOT),
            env={**os.environ, "PYTHONPATH": str(ROOT)},
            capture_output=True,
            text=True,
            check=True,
        )
        self.assertIn("OK_ALL_SIM_ARGV", res.stdout)


if __name__ == "__main__":
    unittest.main(verbosity=2)
