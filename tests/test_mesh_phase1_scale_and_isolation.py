import hashlib
import http.client
import importlib
import json
import os
import shutil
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

import mesh_sync_adapter
import mesh_zte_engine
import run_all
from tests.mesh_test_helpers import IsolatedMeshWorkspaceMixin


class _MockPhpAuthHandler(BaseHTTPRequestHandler):
    call_count = 0
    role_by_token = {}
    lock = threading.Lock()

    def log_message(self, fmt, *args):
        return

    def do_GET(self):
        if self.path.startswith("/api/index.php/auth/session"):
            cookie = self.headers.get("Cookie", "")
            with _MockPhpAuthHandler.lock:
                _MockPhpAuthHandler.call_count += 1
                role = None
                for pair in cookie.split(";"):
                    pair = pair.strip()
                    if pair.startswith("ftc_session="):
                        token = pair.split("=", 1)[1].strip()
                        role = _MockPhpAuthHandler.role_by_token.get(token)
                        break
            if role:
                body = json.dumps({"user": {"id": 101, "role": role, "email": f"{role.lower()}@fpt.vn"}}).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            body = json.dumps({"error": "unauthorized"}).encode("utf-8")
            self.send_response(401)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return

        self.send_response(404)
        self.end_headers()

    def do_POST(self):
        if self.path.startswith("/api/index.php/auth/logout"):
            cookie = self.headers.get("Cookie", "")
            with _MockPhpAuthHandler.lock:
                for pair in cookie.split(";"):
                    pair = pair.strip()
                    if pair.startswith("ftc_session="):
                        token = pair.split("=", 1)[1].strip()
                        _MockPhpAuthHandler.role_by_token.pop(token, None)
            body = b'{"ok":true}'
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        self.send_response(404)
        self.end_headers()


class Phase1MeshScaleAndIsolationTests(IsolatedMeshWorkspaceMixin, unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.enter_isolated_mesh_workspace()
        cls.dispatcher = ThreadingHTTPServer(("127.0.0.1", 0), run_all.MasterDispatcher)
        cls.disp_port = cls.dispatcher.server_address[1]
        cls.disp_thread = threading.Thread(target=cls.dispatcher.serve_forever, daemon=True)
        cls.disp_thread.start()

        cls.mock_php = ThreadingHTTPServer(("127.0.0.1", 0), _MockPhpAuthHandler)
        cls.mock_php_port = cls.mock_php.server_address[1]
        cls.php_thread = threading.Thread(target=cls.mock_php.serve_forever, daemon=True)
        cls.php_thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.dispatcher.shutdown()
        cls.dispatcher.server_close()
        cls.disp_thread.join(timeout=5)
        cls.mock_php.shutdown()
        cls.mock_php.server_close()
        cls.php_thread.join(timeout=5)
        cls.exit_isolated_mesh_workspace()

    def setUp(self):
        with run_all._MESH_AUTH_CACHE_LOCK:
            run_all._MESH_AUTH_CACHE.clear()
        with _MockPhpAuthHandler.lock:
            _MockPhpAuthHandler.call_count = 0
            _MockPhpAuthHandler.role_by_token = {
                "tok_ktv_1": "KTV",
                "tok_branch_1": "ADMIN_BRANCH",
                "tok_ftc_1": "ADMIN_FTC",
                "tok_ftc_2": "ADMIN_FTC",
                "tok_dev_1": "DEV",
            }
        mesh_zte_engine.reset_lab()

    def _req(self, method, path, body=None, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.disp_port, timeout=5)
        try:
            raw = json.dumps(body).encode("utf-8") if isinstance(body, dict) else (body or b"")
            hdrs = dict(headers or {})
            if method == "POST" and "Content-Type" not in hdrs:
                hdrs["Content-Type"] = "application/json"
            conn.request(method, path, body=raw, headers=hdrs)
            resp = conn.getresponse()
            data = resp.read().decode("utf-8", errors="replace")
            try:
                parsed = json.loads(data)
            except Exception:
                parsed = data
            return resp.status, parsed
        finally:
            conn.close()

    def _req_raw(self, method, path, body=None, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.disp_port, timeout=5)
        try:
            raw = json.dumps(body).encode("utf-8") if isinstance(body, dict) else (body or b"")
            hdrs = dict(headers or {})
            if method == "POST" and "Content-Type" not in hdrs:
                hdrs["Content-Type"] = "application/json"
            conn.request(method, path, body=raw, headers=hdrs)
            resp = conn.getresponse()
            data = resp.read().decode("utf-8", errors="replace")
            set_cookies = resp.headers.get_all("Set-Cookie", [])
            return resp.status, set_cookies, data
        finally:
            conn.close()

    def test_mesh_auth_cache_hits_and_rbac_boundaries(self):
        orig_api_port = run_all.API_PORT
        orig_app_env = os.environ.get("APP_ENV")
        try:
            run_all.API_PORT = self.mock_php_port
            os.environ["APP_ENV"] = "production"

            # 1. Unauthenticated / missing cookie in production -> 403 across API, mesh-node, and HTML
            st_anon, data_anon = self._req("GET", "/api/mesh-lab/status")
            self.assertEqual(st_anon, 403)
            self.assertEqual(data_anon.get("code"), "mesh_lab_beta_restricted")

            st_anon_embed, _ = self._req("GET", "/api/mesh-lab/status?embed=1")
            self.assertEqual(st_anon_embed, 403, "Anonymous ?embed=1 in production must be 403")

            st_anon_node, _ = self._req("GET", "/mesh-node/n1/sim_ax3000c/")
            self.assertEqual(st_anon_node, 403, "Anonymous /mesh-node/ in production must be 403")

            st_anon_html, _ = self._req("GET", "/mesh-lab.html?embed=1")
            self.assertEqual(st_anon_html, 403, "Anonymous /mesh-lab.html?embed=1 in production must be 403")

            # 2. Invalid session cookie (401 from PHP) -> 403 even with ?embed=1 or X-Mesh-Portal-Lab, and NOT cached
            st_bad, _ = self._req(
                "GET",
                "/api/mesh-lab/status?embed=1",
                headers={"Cookie": "ftc_session=tok_invalid", "X-Mesh-Portal-Lab": "LAB_AX3000CV2_07"},
            )
            self.assertEqual(st_bad, 403)
            self.assertEqual(_MockPhpAuthHandler.call_count, 1)
            st_bad2, _ = self._req(
                "GET",
                "/api/mesh-lab/status?embed=1",
                headers={"Cookie": "ftc_session=tok_invalid", "X-Mesh-Portal-Lab": "LAB_AX3000CV2_07"},
            )
            self.assertEqual(st_bad2, 403)
            self.assertEqual(_MockPhpAuthHandler.call_count, 2)

            # 3. Authenticated KTV & ADMIN_BRANCH MUST remain strictly 403 across API, HTML, and /mesh-node/
            #    even with ?embed=1, X-Mesh-Portal-Lab, or a grant header.
            ktv_grant = run_all.issue_mesh_lab_grant(
                "LAB_AX3000CV2_07", user_id="101", raw_auth_session="tok_ktv_1", role="KTV"
            )
            for denied_tok in ("tok_ktv_1", "tok_branch_1"):
                st_api_deny, d_api_deny = self._req(
                    "GET",
                    "/api/mesh-lab/status?embed=1",
                    headers={
                        "Cookie": f"ftc_session={denied_tok}",
                        "X-Mesh-Portal-Lab": "LAB_AX3000CV2_07",
                        "X-Mesh-Grant": ktv_grant,
                    },
                )
                self.assertEqual(st_api_deny, 403, f"{denied_tok} must be denied /api/mesh-lab/status")
                self.assertEqual(d_api_deny.get("code"), "mesh_lab_beta_restricted")

                st_html_deny, _ = self._req(
                    "GET",
                    "/mesh-lab.html?embed=1",
                    headers={"Cookie": f"ftc_session={denied_tok}"},
                )
                self.assertEqual(st_html_deny, 403, f"{denied_tok} must be denied /mesh-lab.html")

                st_node_deny, _ = self._req(
                    "GET",
                    "/mesh-node/n1/sim_ax3000c/",
                    headers={"Cookie": f"ftc_session={denied_tok}"},
                )
                self.assertEqual(st_node_deny, 403, f"{denied_tok} must be denied /mesh-node/")

            # 4. ADMIN_FTC can access standalone & embed Mesh Lab directly with strict per-session isolation
            ftc1_sid_hash = run_all._hash_session_ktv_id("tok_ftc_1")
            grant_ftc1 = run_all.issue_mesh_lab_grant(
                "LAB_AX3000CV2_07",
                user_id="101",
                raw_auth_session="tok_ftc_1",
                role="ADMIN_FTC",
            )
            st_ftc_direct, _ = self._req(
                "GET",
                "/api/mesh-lab/status?embed=1",
                headers={
                    "Cookie": "ftc_session=tok_ftc_1",
                    "X-Mesh-Portal-Lab": "LAB_AX3000CV2_07",
                    "Referer": "http://127.0.0.1/mesh-lab.html?embed=1",
                },
            )
            self.assertEqual(st_ftc_direct, 200, "Authenticated ADMIN_FTC should access Mesh Lab")

            st_html_direct, _ = self._req(
                "GET",
                "/mesh-lab.html?embed=1",
                headers={"Cookie": "ftc_session=tok_ftc_1"},
            )
            self.assertEqual(st_html_direct, 200, "Authenticated ADMIN_FTC should load /mesh-lab.html")

            st_ftc1, sc_ftc1, _ = self._req_raw(
                "GET",
                f"/api/mesh-lab/status?_ktv={ftc1_sid_hash}",
                headers={
                    "Cookie": "ftc_session=tok_ftc_1; current_sim=sim_ax3000c; _ga=GA1.2.999",
                    "X-Mesh-Grant": grant_ftc1,
                },
            )
            self.assertEqual(st_ftc1, 200)
            ktv_set_cookies = [c for c in sc_ftc1 if c.startswith("ktv_client_id=")]
            self.assertTrue(ktv_set_cookies, f"Expected hashed ktv_client_id Set-Cookie, got {sc_ftc1!r}")
            self.assertIn(f"ktv_client_id={ftc1_sid_hash}", ktv_set_cookies[0])
            self.assertIn("HttpOnly", ktv_set_cookies[0])
            self.assertNotIn("tok_ftc_1", ktv_set_cookies[0], "Raw ftc_session must NEVER leak to ktv_client_id")
            calls_after_login = _MockPhpAuthHandler.call_count

            for idx, sim_name in enumerate(("sim_ax3000hv2", "sim_be12000", "sim_ONT_be6500c")):
                st_ftc_hit, _ = self._req(
                    "GET",
                    "/api/mesh-lab/status",
                    headers={
                        "Cookie": f"ftc_session=tok_ftc_1; current_sim={sim_name}; _ga=noise_{idx}",
                        "X-Mesh-Grant": grant_ftc1,
                    },
                )
                self.assertEqual(st_ftc_hit, 200)
            self.assertEqual(_MockPhpAuthHandler.call_count, calls_after_login, "Expected auth cache hit ignoring noise cookies")

            # 5. Tampered / expired / wrong-lab / DEV-sandbox grant MUST fail 403
            st_tampered, _ = self._req(
                "GET",
                "/api/mesh-lab/status",
                headers={"Cookie": "ftc_session=tok_ftc_1", "X-Mesh-Grant": grant_ftc1 + "x"},
            )
            self.assertEqual(st_tampered, 403)

            st_wrong_lab, _ = self._req(
                "GET",
                "/api/mesh-lab/missions?scenario=p3_mesh_zte&lab_id=LAB_BE12000_07",
                headers={"Cookie": "ftc_session=tok_ftc_1", "X-Mesh-Grant": grant_ftc1},
            )
            self.assertEqual(st_wrong_lab, 403)

            st_sandbox, _ = self._req(
                "POST",
                "/api/mesh-lab/missions",
                body={"scenario": "p3_mesh"},
                headers={"Cookie": "ftc_session=tok_ftc_1", "X-Mesh-Grant": grant_ftc1},
            )
            self.assertEqual(st_sandbox, 403, "ADMIN_FTC grant must not unlock DEV sandbox scenario p3_mesh")

            # 6. Cross-session IDOR protection: ADMIN_FTC 1 cannot read/write/reset ADMIN_FTC 2 workspace or /mesh-node/
            ftc2_sid_hash = run_all._hash_session_ktv_id("tok_ftc_2")
            grant_ftc2 = run_all.issue_mesh_lab_grant(
                "LAB_AX3000CV2_07", user_id="101", raw_auth_session="tok_ftc_2", role="ADMIN_FTC"
            )
            st_save2, _ = self._req(
                "POST",
                "/api/mesh-lab/workspace",
                body={"nodes": [{"id": "n2_secret", "catalogKey": "ax3000c", "simId": "sim_ax3000c"}], "links": []},
                headers={"Cookie": "ftc_session=tok_ftc_2", "X-Mesh-Grant": grant_ftc2},
            )
            self.assertEqual(st_save2, 200)

            for atk_hdrs, atk_path in (
                ({"Cookie": "ftc_session=tok_ftc_1", "X-Mesh-Grant": grant_ftc1}, f"/api/mesh-lab/workspace?_ktv={ftc2_sid_hash}"),
                ({"Cookie": "ftc_session=tok_ftc_1", "X-KTV-Session-ID": ftc2_sid_hash, "X-Mesh-Grant": grant_ftc1}, "/api/mesh-lab/reset"),
                ({"Cookie": f"ftc_session=tok_ftc_1; ktv_client_id={ftc2_sid_hash}", "X-Mesh-Grant": grant_ftc1}, "/api/mesh-lab/workspace"),
                ({"Cookie": f"ftc_session=tok_ftc_1; ktv_client_id={ftc2_sid_hash}"}, "/mesh-node/n1/sim_ax3000c/"),
            ):
                st_idor, d_idor = self._req("GET" if "reset" not in atk_path else "POST", atk_path, headers=atk_hdrs)
                self.assertEqual(st_idor, 403, f"IDOR attempt via {atk_path} / {atk_hdrs} must fail 403")
                self.assertEqual(d_idor.get("code"), "ktv_session_mismatch")

            # Verify stolen grant token from session 2 fails for session 1 (session_hash mismatch)
            st_stolen, _ = self._req(
                "GET",
                "/api/mesh-lab/workspace",
                headers={"Cookie": "ftc_session=tok_ftc_1", "X-Mesh-Grant": grant_ftc2},
            )
            self.assertEqual(st_stolen, 403)

            # 7. Cached authenticated ADMIN_FTC can access standalone Mesh Lab directly (200)
            st_ftc_standalone, _ = self._req(
                "GET",
                "/api/mesh-lab/status",
                headers={"Cookie": "ftc_session=tok_ftc_1"},
            )
            self.assertEqual(st_ftc_standalone, 200)

            # 8. Logout revokes cached token immediately
            st_logout, _ = self._req(
                "POST",
                "/api/index.php/auth/logout",
                headers={"Cookie": "ftc_session=tok_ftc_1"},
            )
            self.assertEqual(st_logout, 200)
            st_after_logout, _ = self._req(
                "GET",
                "/api/mesh-lab/status",
                headers={"Cookie": "ftc_session=tok_ftc_1", "X-Mesh-Grant": grant_ftc1},
            )
            self.assertEqual(st_after_logout, 403)

            # 9. DEV cookie is allowed standalone and cached (even /mesh-lab.html)
            st_dev1, _ = self._req("GET", "/api/mesh-lab/status", headers={"Cookie": "ftc_session=tok_dev_1"})
            st_dev2, _ = self._req("GET", "/api/mesh-lab/status", headers={"Cookie": "ftc_session=tok_dev_1"})
            st_dev_html, _ = self._req("GET", "/mesh-lab.html", headers={"Cookie": "ftc_session=tok_dev_1"})
            self.assertEqual(st_dev1, 200)
            self.assertEqual(st_dev2, 200)
            self.assertEqual(st_dev_html, 200)
        finally:
            run_all.API_PORT = orig_api_port
            if orig_app_env is None:
                os.environ.pop("APP_ENV", None)
            else:
                os.environ["APP_ENV"] = orig_app_env

    def test_dualstack_ipv4_mapped_loopback_allows_local_guest_and_blocks_remote_or_prod(self):
        orig_api_port = run_all.API_PORT
        orig_app_env = os.environ.get("APP_ENV")
        orig_trust = os.environ.get("TRUST_UPSTREAM_PROXY")
        run_all.API_PORT = self.mock_php_port
        dual_srv = run_all.DualStackServer(("::", 0), run_all.MasterDispatcher)
        dual_thread = threading.Thread(target=dual_srv.serve_forever, daemon=True)
        dual_thread.start()
        dual_port = dual_srv.server_address[1]
        try:
            def dual_req(path, headers=None):
                conn = http.client.HTTPConnection("127.0.0.1", dual_port, timeout=5)
                try:
                    conn.request("GET", path, headers=headers or {})
                    resp = conn.getresponse()
                    raw = resp.read()
                    return resp.status, raw
                finally:
                    conn.close()

            os.environ["APP_ENV"] = "local"
            os.environ.pop("TRUST_UPSTREAM_PROXY", None)

            st_html, body_html = dual_req("/mesh-lab.html?embed=1&lab=LAB_AX3000CV2_07&scenario=p3_mesh_ax3000cv2")
            self.assertEqual(st_html, 200, f"DualStack loopback 127.0.0.1 must allow local Mesh Lab, got {st_html}: {body_html[:200]!r}")

            st_api, _ = dual_req("/api/mesh-lab/status")
            self.assertEqual(st_api, 200)

            st_node, _ = dual_req("/mesh-node/node-1/sim_ax3000c/")
            self.assertEqual(st_node, 200)

            st_cookie_unverified, _ = dual_req("/mesh-lab.html?embed=1", headers={"Cookie": "ftc_session=stale_local_cookie"})
            self.assertEqual(st_cookie_unverified, 403, "Unverified ftc_session cookie must still be rejected 403")

            os.environ["TRUST_UPSTREAM_PROXY"] = "1"
            st_remote, _ = dual_req("/mesh-lab.html?embed=1", headers={"X-Forwarded-For": "203.0.113.5"})
            self.assertEqual(st_remote, 403, "Non-loopback forwarded IP must be rejected 403")

            os.environ["APP_ENV"] = "production"
            os.environ.pop("TRUST_UPSTREAM_PROXY", None)
            st_prod, _ = dual_req("/mesh-lab.html?embed=1")
            self.assertEqual(st_prod, 403, "Production must reject anonymous Mesh Lab access even on loopback")
        finally:
            dual_srv.shutdown()
            dual_srv.server_close()
            dual_thread.join(timeout=5)
            run_all.API_PORT = orig_api_port
            if orig_app_env is None:
                os.environ.pop("APP_ENV", None)
            else:
                os.environ["APP_ENV"] = orig_app_env
            if orig_trust is None:
                os.environ.pop("TRUST_UPSTREAM_PROXY", None)
            else:
                os.environ["TRUST_UPSTREAM_PROXY"] = orig_trust

    def test_mesh_engine_multi_ktv_session_isolation_across_actions(self):
        ktv_a = "ktv_p1_iso_alpha"
        ktv_b = "ktv_p1_iso_beta"
        try:
            # KTV A turns ONT power off & switches link to WIFI & runs ping/speedtest
            st_a_link, d_a_link = self._req("POST", f"/api/mesh-lab/link?_ktv={ktv_a}", {"link_type": "WIFI"})
            self.assertEqual(st_a_link, 200)
            self.assertEqual(d_a_link.get("link_type"), "WIFI")

            st_a_ping, d_a_ping = self._req("POST", f"/api/mesh-lab/ping?_ktv={ktv_a}", {"target": "192.168.1.1"})
            self.assertEqual(st_a_ping, 200)
            self.assertTrue(d_a_ping["state"].get("ping_tested"))

            st_a_pwr, d_a_pwr = self._req("POST", f"/api/mesh-lab/ont-power?_ktv={ktv_a}", {"power": False})
            self.assertEqual(st_a_pwr, 200)
            self.assertFalse(d_a_pwr.get("ont_power"))

            # KTV B must remain at clean factory ETH online state and untainted ping/power
            st_b, d_b = self._req("GET", f"/api/mesh-lab/status?_ktv={ktv_b}")
            self.assertEqual(st_b, 200)
            self.assertEqual(d_b.get("link_type"), "ETH")
            self.assertTrue(d_b.get("ont_power"))
            self.assertFalse(d_b.get("ping_tested"))

            # KTV B runs connect-ports sub-optimal + speedtest + reset
            st_b_port, d_b_port = self._req(
                "POST",
                f"/api/mesh-lab/connect-ports?_ktv={ktv_b}",
                {"ont_port": "LAN2_1GE", "ap_port": "WAN_25GE", "cable_type": "CAT6A"},
            )
            self.assertEqual(st_b_port, 200)
            self.assertEqual(d_b_port.get("bandwidth_mbps"), 1000)

            # Resetting KTV B must NOT reset KTV A
            st_b_rst, _ = self._req("POST", f"/api/mesh-lab/reset?_ktv={ktv_b}", {})
            self.assertEqual(st_b_rst, 200)
            st_a_after, d_a_after = self._req("GET", f"/api/mesh-lab/status?_ktv={ktv_a}")
            self.assertEqual(st_a_after, 200)
            self.assertFalse(d_a_after.get("ont_power"))
            self.assertEqual(d_a_after.get("link_type"), "WIFI")
        finally:
            mesh_zte_engine.reset_lab(ktv_a)
            mesh_zte_engine.reset_lab(ktv_b)
            mesh_sync_adapter.reset_workspace(ktv_a)
            mesh_sync_adapter.reset_workspace(ktv_b)

    def test_simulator_session_caps_support_1000_ccu_even_with_entrypoint_env(self):
        orig_max = os.environ.get("FTC_SIM_MAX_SESSIONS")
        orig_light = os.environ.get("FTC_SIM_LIGHT_MAX_SESSIONS")
        try:
            os.environ["FTC_SIM_MAX_SESSIONS"] = "100"
            os.environ["FTC_SIM_LIGHT_MAX_SESSIONS"] = "1500"

            import simulators.ax3000gz_v2.src.config_store as gz2_cs
            import simulators.ax3000gz_v2.src.server as gz2_srv
            import simulators.ax3000gzv3.src.config_store as gzv3_cs
            import simulators.ax3000s_ap.src.config_store as sap_cs
            import simulators.ax3000s_ap.src.server as sap_srv
            import simulators.ont_be6500c.src.config_store as be65_cs
            import simulators.sim_ONT_be6500c.src.config_store as sym_be65_cs
            import simulators.sim_ac1000HI.src.config_store as achi_cs
            import simulators.sim_be12000.src.server as be12_srv

            for mod in (gz2_cs, gzv3_cs, sap_cs, achi_cs):
                importlib.reload(mod)

            self.assertGreaterEqual(gz2_cs._MAX_USER_STORES, 1500)
            self.assertGreaterEqual(gzv3_cs._MAX_SESSIONS, 1500)
            self.assertGreaterEqual(sap_cs._MAX_SESSIONS, 1500)
            self.assertGreaterEqual(achi_cs._MAX_SESSIONS, 1500)
            self.assertGreaterEqual(gz2_srv._MAX_SESSIONS, 2000)
            self.assertGreaterEqual(sap_srv._MAX_SESSIONS, 2000)
            self.assertGreaterEqual(be12_srv._MAX_USER_SIMS, 2000)
            self.assertGreaterEqual(be65_cs._MAX_USER_CACHES, 2000)
            self.assertGreaterEqual(sym_be65_cs._MAX_USER_CACHES, 2000)

            # Behavioral retention test: >1200 unique KTVs in ax3000gz_v2 without premature eviction
            with gz2_cs._STORE_LOCK:
                saved_stores = dict(gz2_cs._USER_STORES)
                saved_seen = dict(gz2_cs._USER_LAST_SEEN)
                try:
                    gz2_cs._USER_STORES.clear()
                    gz2_cs._USER_LAST_SEEN.clear()
                    for idx in range(1200):
                        k = f"ktv_1k_{idx}"
                        gz2_cs._USER_STORES[k] = None
                        gz2_cs._USER_LAST_SEEN[k] = time.time()
                    gz2_cs._evict_user_stores_unlocked(time.time(), incoming_key="ktv_1k_extra")
                    self.assertEqual(len(gz2_cs._USER_STORES), 1200)
                    self.assertIn("ktv_1k_0", gz2_cs._USER_STORES)
                finally:
                    gz2_cs._USER_STORES.clear()
                    gz2_cs._USER_STORES.update(saved_stores)
                    gz2_cs._USER_LAST_SEEN.clear()
                    gz2_cs._USER_LAST_SEEN.update(saved_seen)
        finally:
            if orig_max is None:
                os.environ.pop("FTC_SIM_MAX_SESSIONS", None)
            else:
                os.environ["FTC_SIM_MAX_SESSIONS"] = orig_max
            if orig_light is None:
                os.environ.pop("FTC_SIM_LIGHT_MAX_SESSIONS", None)
            else:
                os.environ["FTC_SIM_LIGHT_MAX_SESSIONS"] = orig_light

    def test_ax1800gz_nonce_per_ktv_isolation(self):
        ax18_srv = importlib.import_module("simulators.ax1800gz.src.server")
        srv = ThreadingHTTPServer(("127.0.0.1", 0), ax18_srv.ZteF6600Handler)
        port = srv.server_address[1]
        th = threading.Thread(target=srv.serve_forever, daemon=True)
        th.start()
        try:
            def _req_sim(method, path, ktv, body=None):
                c = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
                try:
                    c.request(method, path, body=body or "", headers={"X-KTV-Session-ID": ktv})
                    r = c.getresponse()
                    return r.status, r.read().decode("utf-8", errors="replace")
                finally:
                    c.close()

            st1, xml_a = _req_sim("GET", "/?_type=loginData&_tag=login_token", "ktv_ax18_a")
            st2, xml_b = _req_sim("GET", "/?_type=loginData&_tag=login_token", "ktv_ax18_b")
            self.assertEqual(st1, 200)
            self.assertEqual(st2, 200)
            nonce_a = xml_a.split("<ajax_response_xml_root>")[1].split("<")[0]
            nonce_b = xml_b.split("<ajax_response_xml_root>")[1].split("<")[0]

            # Using B's nonce for A MUST be rejected now (no global _current_nonce bypass)
            if nonce_b != nonce_a:
                wrong_hash = hashlib.sha256(("admin" + nonce_b).encode("utf-8")).hexdigest()
                _, bad_res = _req_sim(
                    "POST",
                    "/?_type=loginData&_tag=login_entry",
                    "ktv_ax18_a",
                    f"Username=admin&Password={wrong_hash}",
                )
                self.assertIn("Invalid username/password", json.loads(bad_res).get("loginErrMsg", ""))

            # Using A's own nonce MUST succeed even after B fetched a newer nonce
            good_hash = hashlib.sha256(("admin" + nonce_a).encode("utf-8")).hexdigest()
            _, ok_res = _req_sim(
                "POST",
                "/?_type=loginData&_tag=login_entry",
                "ktv_ax18_a",
                f"Username=admin&Password={good_hash}",
            )
            self.assertTrue(json.loads(ok_res).get("sess_token"))
        finally:
            srv.shutdown()
            srv.server_close()
            th.join(timeout=5)

    def test_workspace_ram_lru_and_noop_disk_skip(self):
        tmp_dir = Path(tempfile.mkdtemp(prefix="ftc_ws_lru_"))
        with mesh_sync_adapter._WORKSPACE_LOCK:
            orig_dir = mesh_sync_adapter._WORKSPACE_DIR
            orig_max = mesh_sync_adapter._WORKSPACE_RAM_MAX_ENTRIES
            orig_ws = mesh_sync_adapter._WORKSPACES.copy()
            orig_sigs = dict(mesh_sync_adapter._WORKSPACE_SIGNATURES)
            try:
                mesh_sync_adapter._WORKSPACE_DIR = tmp_dir
                mesh_sync_adapter._WORKSPACE_RAM_MAX_ENTRIES = 10
                mesh_sync_adapter._WORKSPACES.clear()
                mesh_sync_adapter._WORKSPACE_SIGNATURES.clear()

                sample_nodes = [{"id": "node-1", "catalogKey": "ax3000c", "simId": "sim_ax3000c", "ip": "192.168.1.1"}]
                for idx in range(15):
                    mesh_sync_adapter.save_workspace(f"ktv_lru_{idx}", {"nodes": sample_nodes, "links": []})

                self.assertLessEqual(len(mesh_sync_adapter._WORKSPACES), 10)
                # Oldest entry evicted from RAM must still reload from disk transparently
                self.assertNotIn("ktv_lru_0", mesh_sync_adapter._WORKSPACES)
                restored = mesh_sync_adapter.get_workspace("ktv_lru_0")
                self.assertIsNotNone(restored)
                self.assertEqual(restored["nodes"][0]["id"], "node-1")

                # Re-saving identical workspace skips disk rewrite
                fpath_14 = mesh_sync_adapter._workspace_file("ktv_lru_14")
                mtime_before = fpath_14.stat().st_mtime_ns
                time.sleep(0.02)
                mesh_sync_adapter.save_workspace("ktv_lru_14", {"nodes": sample_nodes, "links": []})
                self.assertEqual(fpath_14.stat().st_mtime_ns, mtime_before)
            finally:
                mesh_sync_adapter._WORKSPACES.clear()
                mesh_sync_adapter._WORKSPACES.update(orig_ws)
                mesh_sync_adapter._WORKSPACE_SIGNATURES.clear()
                mesh_sync_adapter._WORKSPACE_SIGNATURES.update(orig_sigs)
                mesh_sync_adapter._WORKSPACE_DIR = orig_dir
                mesh_sync_adapter._WORKSPACE_RAM_MAX_ENTRIES = orig_max
                shutil.rmtree(tmp_dir, ignore_errors=True)

    def test_nginx_and_frontend_phase1_contracts(self):
        nginx_conf = (ROOT / "nginx" / "nginx.conf").read_text(encoding="utf-8")
        entrypoint_sh = (ROOT / "docker-entrypoint.sh").read_text(encoding="utf-8")
        self.assertIn("location = /mesh-lab.html", nginx_conf)
        self.assertIn("location ^~ /api/mesh-lab", nginx_conf)
        self.assertIn("location ^~ /api/v1/data/", nginx_conf)
        self.assertIn("location = /api/index.php/auth/logout", nginx_conf)
        self.assertIn("location ^~ /admin/", nginx_conf)
        self.assertIn("location ^~ /static/admin/", nginx_conf)
        self.assertIn('FTC_SIM_LIGHT_MAX_SESSIONS:-8000', entrypoint_sh)
        self.assertIn('FTC_SIM_MAX_SESSIONS:-8000', entrypoint_sh)
        self.assertLess(
            nginx_conf.index("location = /mesh-lab.html"),
            nginx_conf.index("location ~* ^/(assets|devices|login|templates)/"),
        )
        self.assertLess(
            nginx_conf.index("location ^~ /api/mesh-lab"),
            nginx_conf.index("location /api/"),
        )
        self.assertLess(
            nginx_conf.index("location = /api/index.php/auth/logout"),
            nginx_conf.index("location /api/"),
        )

        fw_js = (ROOT / "js" / "mesh-lab" / "firmware-sync.js").read_text(encoding="utf-8")
        cli_js = (ROOT / "js" / "mesh-lab" / "cli-terminal.js").read_text(encoding="utf-8")
        pdu_js = (ROOT / "js" / "mesh-lab" / "pdu-dispatcher.js").read_text(encoding="utf-8")
        main_js = (ROOT / "js" / "mesh-lab" / "main.js").read_text(encoding="utf-8")
        self.assertIn("function meshLabFetch", fw_js)
        self.assertIn("X-Mesh-Grant", fw_js)
        self.assertIn("meshLabFetch", cli_js)
        self.assertIn("meshLabFetch", pdu_js)
        self.assertIn("embed=1", main_js)

    def test_simulator_session_caps_scale_for_3000_ccu_via_dispatcher(self):
        env_keys = (
            "FTC_SIM_LIGHT_MAX_SESSIONS",
            "FTC_SIM_MAX_SESSIONS",
            "FTC_BE6500C_MAX_USER_CACHES",
            "FTC_BE12000_MAX_USER_SIMS",
            "FTC_AX3000GZ_V2_MAX_SESSIONS",
            "FTC_AX3000S_AP_MAX_SESSIONS",
            "FTC_AX1800GZ_MAX_KTV_SESSIONS",
            "FTC_AX1800GZ_MAX_NONCE_ENTRIES",
        )
        saved_env = {k: os.environ.get(k) for k in env_keys}
        try:
            for k in env_keys:
                os.environ.pop(k, None)
            os.environ["FTC_SIM_LIGHT_MAX_SESSIONS"] = "8000"
            os.environ["FTC_SIM_MAX_SESSIONS"] = "8000"

            checks = (
                ("sim_ax1800gz", "simulators.ax1800gz.src.config_store", "_MAX_KTV_SESSIONS"),
                ("sim_ax1800gz", None, "_MAX_NONCE_ENTRIES"),
                ("sim_ax3000gz_v2", None, "_MAX_SESSIONS"),
                ("sim_ax3000s_ap", None, "_MAX_SESSIONS"),
                ("sim_ONT_be6500c", "simulators.ont_be6500c.src.config_store", "_MAX_USER_CACHES"),
                ("sim_be6500c", "simulators.sim_ONT_be6500c.src.config_store", "_MAX_USER_CACHES"),
                ("sim_be12000", None, "_MAX_USER_SIMS"),
            )
            for sim_id, sub_mod_name, attr_name in checks:
                mod = run_all._load_sim_module(sim_id)
                run_all._apply_simulator_session_caps(sim_id, mod)
                target = sys.modules.get(sub_mod_name) if sub_mod_name else mod
                self.assertIsNotNone(target, f"Missing module for {sim_id} / {sub_mod_name}")
                self.assertGreaterEqual(
                    int(getattr(target, attr_name)),
                    8000,
                    f"{sim_id}.{attr_name} must scale to >= 8000 under 3000 CCU env",
                )
        finally:
            for k, val in saved_env.items():
                if val is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = val


if __name__ == "__main__":
    unittest.main(verbosity=2)
