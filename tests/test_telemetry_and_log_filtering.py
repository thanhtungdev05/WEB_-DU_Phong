#!/usr/bin/env python3
"""Integration & contract tests for Step 2 telemetry, PHP API log filtering/levels, and dispatcher anomaly logs."""

import http.client
import io
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import run_all


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _wait_port(port: int, timeout: float = 5.0) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.3):
                return
        except OSError:
            time.sleep(0.05)
    raise RuntimeError(f"Port {port} did not open within {timeout}s")


def _extract_json_logs(log_text: str, event_name: str | None = None) -> list[dict]:
    records = []
    for line in log_text.splitlines():
        m = re.search(r'(\{"level":.*\})$', line.strip())
        if not m:
            continue
        try:
            obj = json.loads(m.group(1))
        except json.JSONDecodeError:
            continue
        if event_name is None or obj.get("event") == event_name:
            records.append(obj)
    return records


class Step2TelemetryAndLoggingTests(unittest.TestCase):
    def _run_php_http(self, extra_env: dict[str, str], fn):
        php_bin = shutil.which("php")
        if not php_bin:
            self.skipTest("php binary not installed")
        port = _free_port()
        with tempfile.TemporaryDirectory() as tmp:
            log_file = Path(tmp) / "php_error.log"
            ini_file = Path(tmp) / "php.ini"
            ini_file.write_text(f"log_errors=On\nerror_log={log_file}\n", encoding="utf-8")
            env = os.environ.copy()
            env["TMPDIR"] = tmp
            env["TEMP"] = tmp
            env["TMP"] = tmp
            # Ensure no stale PostgreSQL env interferes with deterministic isolated test
            for k in ("DATABASE_URL", "NEON_DATABASE_URL", "PGHOST", "PGDATABASE", "PGUSER", "PGPASSWORD"):
                env.pop(k, None)
            env.update(extra_env)
            proc = subprocess.Popen(
                [php_bin, "-c", str(ini_file), "-S", f"127.0.0.1:{port}", "-t", str(ROOT)],
                cwd=str(ROOT),
                env=env,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            try:
                _wait_port(port)
                fn(port)
            finally:
                proc.terminate()
                try:
                    proc.wait(timeout=3)
                except subprocess.TimeoutExpired:
                    proc.kill()
            raw_log = log_file.read_text(encoding="utf-8", errors="replace") if log_file.is_file() else ""
            return raw_log

    def _http_req(self, port: int, method: str, path: str, body: dict | None = None, headers: dict | None = None):
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
        try:
            hdrs = dict(headers or {})
            raw_body = None
            if body is not None:
                raw_body = json.dumps(body).encode("utf-8")
                hdrs.setdefault("Content-Type", "application/json")
            conn.request(method, path, body=raw_body, headers=hdrs)
            resp = conn.getresponse()
            data = resp.read().decode("utf-8", errors="replace")
            return resp.status, json.loads(data) if data else {}
        finally:
            conn.close()

    def test_php_api_unauthenticated_client_error_rate_limited_and_500_logged_as_error(self):
        # Under APP_ENV=production without active session:
        # 1) POST /tracking/client-error accepts boot/auth telemetry (authenticated=False) up to rate limit
        # 2) Burst beyond 10/min returns 202 {"accepted": False, "reason": "rate_limited"} without writing more logs
        # 3) Oversized payload (>4KB) is rejected cleanly, and /health 500 logs api_response level="error"
        results = {"burst": []}

        def exercise(port):
            hdrs = {
                "Origin": f"http://127.0.0.1:{port}",
                "Cookie": "ktv_client_id=ktv_unauth_rl",
            }
            for idx in range(12):
                results["burst"].append(self._http_req(
                    port,
                    "POST",
                    "/api/index.php/tracking/client-error",
                    body={"category": "bundle_missing" if idx == 0 else "api_error", "reason": f"boot_{idx}"},
                    headers=hdrs,
                ))
            results["oversized"] = self._http_req(
                port,
                "POST",
                "/api/index.php/tracking/client-error",
                body={"category": "api_error", "reason": "X" * 5000},
                headers=hdrs,
            )
            results["bad_cat"] = self._http_req(
                port,
                "POST",
                "/api/index.php/tracking/client-error",
                body={"category": "evil_cat", "reason": "x"},
                headers=hdrs,
            )
            results["health"] = self._http_req(port, "GET", "/api/index.php/health?fresh=1")

        log_text = self._run_php_http({"APP_ENV": "production", "SESSION_DRIVER": "files"}, exercise)
        self.assertEqual(results["burst"][0], (202, {"ok": True}))
        self.assertEqual(results["burst"][9], (202, {"ok": True}))
        self.assertEqual(results["burst"][10], (202, {"accepted": False, "reason": "rate_limited"}))
        self.assertEqual(results["burst"][11], (202, {"accepted": False, "reason": "rate_limited"}))
        self.assertEqual(results["oversized"][0], 413)
        self.assertEqual(results["bad_cat"][0], 400)

        st_health, body_health = results["health"]
        self.assertEqual(st_health, 500)
        self.assertEqual(body_health.get("error", {}).get("code"), "db-connect-error")

        client_logs = _extract_json_logs(log_text, "client_error")
        self.assertEqual(len(client_logs), 10, f"Rate limiter must cap logged unauthenticated events at 10: {len(client_logs)}")
        self.assertIs(client_logs[0].get("authenticated"), False)
        self.assertIsNone(client_logs[0].get("user_id"))
        self.assertEqual(client_logs[0].get("category"), "bundle_missing")

        api_logs = _extract_json_logs(log_text, "api_response")
        health_500_logs = [r for r in api_logs if r.get("status") == 500 and "/health" in str(r.get("endpoint"))]
        self.assertTrue(health_500_logs, f"Expected 500 health log in {api_logs}")
        self.assertEqual(health_500_logs[0].get("level"), "error")
        self.assertEqual(health_500_logs[0].get("error_code"), "db-connect-error")

    def test_php_api_quiet_auth_session_filtered_and_client_error_logged_cleanly(self):
        results = {}

        def exercise(port):
            results["auth_sess"] = self._http_req(port, "GET", "/api/index.php/auth/session")
            results["bad_cat"] = self._http_req(
                port,
                "POST",
                "/api/index.php/tracking/client-error",
                body={"category": "invalid_cat", "reason": "nope"},
            )
            results["iframe_slow"] = self._http_req(
                port,
                "POST",
                "/api/index.php/tracking/client-error",
                body={
                    "category": "iframe_slow",
                    "device_id": "ax3000c",
                    "lesson_id": "LAB_AX3000C_01",
                    "viewport": "1280x720",
                    "path": "/sim_ax3000c/",
                    "reason": "iframe_slow_8s_autoretry\r\nforged_line",
                },
                headers={"Cookie": "ktv_client_id=ktv_telemetry_test"},
            )
            results["bundle_missing"] = self._http_req(
                port,
                "POST",
                "/api/index.php/tracking/client-error",
                body={"category": "bundle_missing", "reason": "window.DEVICES missing at init"},
                headers={"Cookie": "ktv_client_id=ktv_telemetry_test"},
            )

        # In local development mode (dev_bypass_enabled=True, APP_ENV unset), /auth/session returns 200 without DB
        log_text = self._run_php_http({"SESSION_DRIVER": "files"}, exercise)
        self.assertEqual(results["auth_sess"][0], 200)
        self.assertEqual(results["bad_cat"][0], 400)
        self.assertEqual(results["iframe_slow"], (202, {"ok": True}))
        self.assertEqual(results["bundle_missing"], (202, {"ok": True}))

        api_logs = _extract_json_logs(log_text, "api_response")
        # Routine fast 200 /auth/session info log must be filtered out
        auth_info_logs = [r for r in api_logs if "/auth/session" in str(r.get("endpoint")) and r.get("status") == 200]
        self.assertEqual(auth_info_logs, [], f"Routine fast /auth/session should be quiet: {auth_info_logs}")

        client_logs = _extract_json_logs(log_text, "client_error")
        self.assertEqual(len(client_logs), 2, f"Expected 2 client_error logs, got {client_logs}")
        slow_log = next(r for r in client_logs if r["category"] == "iframe_slow")
        self.assertEqual(slow_log["level"], "warning")
        self.assertEqual(slow_log["device_id"], "ax3000c")
        self.assertEqual(slow_log["ktv_client_id"], "ktv_telemetry_test")
        self.assertNotIn("\n", slow_log["reason"])
        self.assertNotIn("\r", slow_log["reason"])

        bundle_log = next(r for r in client_logs if r["category"] == "bundle_missing")
        self.assertEqual(bundle_log["level"], "error")

    def test_dispatcher_emits_structured_warnings_on_bundle_404_and_ubus_fallback(self):
        httpd = run_all.ThreadingHTTPServer(("127.0.0.1", 0), run_all.MasterDispatcher)
        port = httpd.server_address[1]
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()
        buf = io.StringIO()
        orig_stderr = sys.stderr
        try:
            sys.stderr = buf
            conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
            try:
                conn.request("GET", "/assets/portal-devices-bundle.0000000000000000.js")
                r1 = conn.getresponse()
                r1.read()
                self.assertEqual(r1.status, 404)

                # Simulate /ubus call with stripped Referer falling back to sim_ax3000c
                handler = run_all.MasterDispatcher.__new__(run_all.MasterDispatcher)
                handler.path = "/ubus"
                handler.headers = {}
                self.assertEqual(handler.detect_simulator(), "sim_ax3000c")
            finally:
                conn.close()
        finally:
            sys.stderr = orig_stderr
            httpd.shutdown()
            httpd.server_close()
            thread.join(timeout=5)

        stderr_text = buf.getvalue()
        bundle_warn = [r for r in _extract_json_logs(stderr_text, "stale_portal_bundle_404")]
        ubus_warn = [r for r in _extract_json_logs(stderr_text, "ubus_fallback_without_referer")]
        self.assertTrue(bundle_warn, f"Expected stale_portal_bundle_404 warning in stderr:\n{stderr_text}")
        self.assertTrue(ubus_warn, f"Expected ubus_fallback_without_referer warning in stderr:\n{stderr_text}")

    def test_frontend_telemetry_helper_dedups_and_caps_reports(self):
        node_bin = shutil.which("node")
        if not node_bin:
            self.skipTest("node binary not installed")
        app_js = (ROOT / "app.js").read_text(encoding="utf-8")
        start = app_js.index("  const _reportedClientErrors = new Set();")
        end = app_js.index("  function resetIframeLoadingState() {")
        snippet = app_js[start:end]
        script = r"""
const assert = require('node:assert/strict');
const vm = require('node:vm');
const sent = [];
const sandbox = {
  Set, String, Math,
  window: { location: { pathname: '/portal.html' }, innerWidth: 1280, innerHeight: 800 },
  currentDeviceId: 'ax3000c',
  currentLessonId: 'LAB_AX3000C_01',
  getKtvClientId: () => 'ktv_abc',
  fetch: (url, opts) => {
    sent.push({ url, opts, body: JSON.parse(opts.body) });
    return Promise.resolve({ ok: true });
  }
};
vm.runInNewContext(process.argv[1] + '\nthis._fn = reportPortalClientError;', sandbox);
sandbox._fn('iframe_slow', { reason: 'timeout_8s' });
sandbox._fn('iframe_slow', { reason: 'timeout_8s' }); // dup -> ignored
assert.equal(sent.length, 1);
assert.equal(sent[0].url, '/api/index.php/tracking/client-error');
assert.equal(sent[0].opts.keepalive, true);
assert.equal(sent[0].body.category, 'iframe_slow');
assert.equal(sent[0].body.ktv_client_id, 'ktv_abc');
for (let i = 0; i < 15; i++) sandbox._fn('api_error', { reason: 'err_' + i });
        assert.equal(sent.length, 8, 'Must cap reports at CLIENT_ERROR_MAX_PER_SESSION=8');
console.log('OK_FRONTEND_TELEMETRY');
"""
        res = subprocess.run([node_bin, "-e", script, snippet], capture_output=True, text=True, check=True)
        self.assertIn("OK_FRONTEND_TELEMETRY", res.stdout)

    def test_ont_be6500c_eviction_logs_structured_warning(self):
        from simulators.ont_be6500c.src import config_store as be65_store

        buf = io.StringIO()
        orig_stderr = sys.stderr
        with be65_store._lock:
            saved_caches = dict(be65_store._USER_CACHES)
            saved_seen = dict(be65_store._USER_LAST_SEEN)
            try:
                be65_store._USER_CACHES.clear()
                be65_store._USER_LAST_SEEN.clear()
                now = time.time()
                for idx in range(be65_store._MAX_USER_CACHES):
                    k = f"ktv_cap_{idx}"
                    be65_store._USER_CACHES[k] = {}
                    be65_store._USER_LAST_SEEN[k] = now + idx * 0.001
                sys.stderr = buf
                be65_store._evict_user_caches_unlocked(now + 1, incoming_key="ktv_overflow")
            finally:
                sys.stderr = orig_stderr
                be65_store._USER_CACHES.clear()
                be65_store._USER_CACHES.update(saved_caches)
                be65_store._USER_LAST_SEEN.clear()
                be65_store._USER_LAST_SEEN.update(saved_seen)

        evict_logs = _extract_json_logs(buf.getvalue(), "simulator_session_evicted")
        self.assertTrue(evict_logs, f"Expected simulator_session_evicted log, got: {buf.getvalue()}")
        self.assertEqual(evict_logs[0].get("sim_id"), "ont_be6500c")
        self.assertEqual(evict_logs[0].get("evicted_count"), 1)


if __name__ == "__main__":
    unittest.main(verbosity=2)
