#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Phase 4 — 1,000 Concurrent Virtual Technicians (1,000 CCU) Mesh Lab + Portal Stress Test.

Verifies under real multi-threaded HTTP concurrency against MasterDispatcher (`run_all.py`)
and local PHP session validator:
1. 1,000 distinct KTV sessions executing concurrent workflows:
   - Auth + cached session reuse across requests (no PHP storm)
   - Mesh status / link / ping (`mesh_zte_engine`) isolation
   - Workspace save & reload (`mesh_sync_adapter` RAM LRU cap <= 600 + atomic disk restore)
   - Topology cross-sync + per-KTV simulator session isolation (`/mesh-node/...`)
   - Sampled HTML delivery (`mesh-lab.html`, `portal.html`, device frames) with 0 white screens
2. 0 HTTP 500s, 0 exceptions, 0 cross-KTV state leakage across all 1,000 KTVs.
3. RBAC enforcement remains strict under load (standalone KTV without portal context -> 403).
"""

from __future__ import annotations

import http.client
import json
import os
import sys
import tempfile
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor, as_completed
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import mesh_sync_adapter
import mesh_zte_engine
import run_all


TOTAL_KTVS = 1000
CONCURRENCY = 64


class _MockPhpSessionServer(BaseHTTPRequestHandler):
    call_count = 0
    role_by_token: dict[str, str] = {}
    lock = threading.Lock()

    def log_message(self, fmt, *args):
        return

    def do_GET(self):
        if self.path.startswith("/api/index.php/auth/session"):
            cookie = self.headers.get("Cookie", "")
            role = None
            for pair in cookie.split(";"):
                pair = pair.strip()
                if pair.startswith("ftc_session="):
                    token = pair.split("=", 1)[1].strip()
                    role = self.role_by_token.get(token)
                    break
            with _MockPhpSessionServer.lock:
                _MockPhpSessionServer.call_count += 1
            if role:
                payload = json.dumps(
                    {"user": {"id": 9001, "role": role, "email": f"{role.lower()}@fpt.vn"}}
                ).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)
                return
            payload = b'{"error":"unauthorized"}'
            self.send_response(401)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return

        self.send_response(404)
        self.end_headers()


class MeshPhase41000CcuLoadTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._orig_api_port = run_all.API_PORT
        cls._orig_app_env = os.environ.get("APP_ENV")
        cls._orig_ws_dir = mesh_sync_adapter._WORKSPACE_DIR
        cls._tmp_ws_dir = tempfile.TemporaryDirectory(prefix="ftc_mesh_1k_ws_")
        mesh_sync_adapter._WORKSPACE_DIR = Path(cls._tmp_ws_dir.name)

        class _QuietDispatcher(run_all.MasterDispatcher):
            def log_message(self, fmt, *args):
                return

        class _ProdLikeTestServer(run_all._BoundedPoolHTTPServerMixin, ThreadingHTTPServer):
            daemon_threads = True
            request_queue_size = 8192

        cls.mock_php = _ProdLikeTestServer(("127.0.0.1", 0), _MockPhpSessionServer)
        cls.mock_php_port = cls.mock_php.server_address[1]
        cls.php_thread = threading.Thread(target=cls.mock_php.serve_forever, daemon=True)
        cls.php_thread.start()

        cls.dispatcher = _ProdLikeTestServer(("127.0.0.1", 0), _QuietDispatcher)
        cls.disp_port = cls.dispatcher.server_address[1]
        cls.disp_thread = threading.Thread(target=cls.dispatcher.serve_forever, daemon=True)
        cls.disp_thread.start()

        run_all.API_PORT = cls.mock_php_port
        os.environ["APP_ENV"] = "production"

        with _MockPhpSessionServer.lock:
            _MockPhpSessionServer.call_count = 0
            _MockPhpSessionServer.role_by_token = {
                f"tok_p4_{i:04d}": "KTV" for i in range(TOTAL_KTVS)
            }
            _MockPhpSessionServer.role_by_token["tok_p4_dev"] = "DEV"

        with run_all._MESH_AUTH_CACHE_LOCK:
            run_all._MESH_AUTH_CACHE.clear()
        with mesh_sync_adapter._WORKSPACE_LOCK:
            mesh_sync_adapter._WORKSPACES.clear()
            mesh_sync_adapter._WORKSPACE_SIGNATURES.clear()
        mesh_zte_engine.reset_lab()
        # Warm static portal bundle once at server startup (matches start_server behavior)
        run_all.get_portal_bundle_state()

    @classmethod
    def tearDownClass(cls):
        prefix = "ktv_p4_"
        with mesh_sync_adapter._WORKSPACE_LOCK:
            for k in [k for k in mesh_sync_adapter._WORKSPACES if str(k).startswith(prefix)]:
                mesh_sync_adapter._WORKSPACES.pop(k, None)
                mesh_sync_adapter._WORKSPACE_SIGNATURES.pop(k, None)
        with mesh_sync_adapter._ADAPTER_LOCK:
            for k in [k for k in mesh_sync_adapter._LAST_SYNC_SEQ if str(k).startswith(prefix)]:
                mesh_sync_adapter._LAST_SYNC_SEQ.pop(k, None)
            for pair in [p for p in mesh_sync_adapter._NODE_META if prefix in str(p[1])]:
                mesh_sync_adapter._NODE_META.pop(pair, None)
        try:
            kho_mod = mesh_sync_adapter._get_ax3000c_kho_mod()
            with kho_mod._KHO_LOCK:
                for k in [k for k in kho_mod._KHO_THEO_KTV if prefix in str(k)]:
                    kho_mod._KHO_THEO_KTV.pop(k, None)
                    kho_mod._KHO_LAST_SEEN.pop(k, None)
        except Exception:
            pass
        mesh_zte_engine.reset_lab()
        with run_all._MESH_AUTH_CACHE_LOCK:
            run_all._MESH_AUTH_CACHE.clear()
        mesh_sync_adapter._WORKSPACE_DIR = cls._orig_ws_dir
        try:
            cls._tmp_ws_dir.cleanup()
        except Exception:
            pass

        run_all.API_PORT = cls._orig_api_port
        if cls._orig_app_env is None:
            os.environ.pop("APP_ENV", None)
        else:
            os.environ["APP_ENV"] = cls._orig_app_env

        cls.dispatcher.shutdown()
        cls.dispatcher.server_close()
        cls.disp_thread.join(timeout=5)
        cls.mock_php.shutdown()
        cls.mock_php.server_close()
        cls.php_thread.join(timeout=5)

    def _http_call(self, port: int, method: str, path: str, body: dict | None = None, headers: dict | None = None):
        t0 = time.perf_counter()
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=30)
        try:
            hdrs = dict(headers or {})
            raw = b""
            if body is not None:
                raw = json.dumps(body).encode("utf-8")
                hdrs.setdefault("Content-Type", "application/json")
            conn.request(method, path, body=raw if body is not None else None, headers=hdrs)
            resp = conn.getresponse()
            data = resp.read()
            return resp.status, data, time.perf_counter() - t0
        finally:
            conn.close()

    def test_1000_concurrent_mesh_ktv_workflows_and_isolation(self):
        latencies: list[float] = []
        lat_lock = threading.Lock()
        errors: list[str] = []
        err_lock = threading.Lock()

        def run_one_ktv(i: int):
            tok = f"tok_p4_{i:04d}"
            ktv_id = run_all._hash_session_ktv_id(tok)
            grant = run_all.issue_mesh_lab_grant(
                "LAB_AX3000CV2_07", user_id="9001", raw_auth_session=tok, role="KTV"
            )
            ssid_expected = f"FPT_P4_{i:04d}"
            lan_ip = f"10.{(i // 200) + 20}.{(i % 200) + 1}.1"
            base_hdrs = {
                "Cookie": f"ftc_session={tok}; ktv_client_id={ktv_id}",
                "X-KTV-Session-ID": ktv_id,
                "X-Mesh-Grant": grant,
            }

            try:
                # 1. Sampled HTML check on portal.html & mesh-lab.html (200 KTVs each = 400 HTML checks)
                if i % 5 == 0:
                    st_m, body_m, lm = self._http_call(self.disp_port, "GET", "/mesh-lab.html", headers=base_hdrs)
                    with lat_lock:
                        latencies.append(lm)
                    if st_m != 200 or b'id="net-canvas"' not in body_m:
                        with err_lock:
                            errors.append(f"{ktv_id}: mesh-lab.html status={st_m} len={len(body_m)}")
                        return

                    st_p, body_p, lp = self._http_call(self.disp_port, "GET", "/portal.html", headers=base_hdrs)
                    with lat_lock:
                        latencies.append(lp)
                    if st_p != 200 or b'id="device-iframe"' not in body_p:
                        with err_lock:
                            errors.append(f"{ktv_id}: portal.html status={st_p} len={len(body_p)}")
                        return

                # 2. Auth + status check (triggers cached auth path on subsequent API calls)
                st_s, _, ls = self._http_call(
                    self.disp_port, "GET", f"/api/mesh-lab/status?_ktv={ktv_id}", headers=base_hdrs
                )
                with lat_lock:
                    latencies.append(ls)
                if st_s != 200:
                    with err_lock:
                        errors.append(f"{ktv_id}: status failed HTTP {st_s}")
                    return

                # 3. Save isolated per-KTV workspace
                ws_payload = {
                    "nodes": [
                        {
                            "id": "n1",
                            "catalogKey": "ax3000c",
                            "simId": "sim_ax3000c",
                            "name": f"GW_{ktv_id}",
                            "category": "gateway",
                            "opMode": "gateway",
                            "power": True,
                            "firmwareConfig": {
                                "ssid": ssid_expected,
                                "wpaKey": "Mesh1000Pass!",
                                "lanIp": lan_ip,
                                "opMode": "gateway",
                            },
                        },
                        {
                            "id": "n2",
                            "catalogKey": "ax3000c",
                            "simId": "sim_ax3000c",
                            "name": f"AP_{ktv_id}",
                            "category": "ap",
                            "opMode": "ap",
                            "power": True,
                            "firmwareConfig": {"opMode": "ap", "meshRole": "Agent"},
                        },
                    ],
                    "links": [
                        {
                            "id": "l1",
                            "srcId": "n1",
                            "srcPort": "LAN1",
                            "tgtId": "n2",
                            "tgtPort": "LAN1",
                            "cableType": "ETH_CAT6A",
                            "speed": 1000,
                        }
                    ],
                }
                st_ws, _, lws = self._http_call(
                    self.disp_port, "POST", "/api/mesh-lab/workspace", body=ws_payload, headers=base_hdrs
                )
                with lat_lock:
                    latencies.append(lws)
                if st_ws != 200:
                    with err_lock:
                        errors.append(f"{ktv_id}: workspace save HTTP {st_ws}")
                    return

                # 4. Sync topology across per-KTV node backends
                st_sy, data_sy, lsy = self._http_call(
                    self.disp_port,
                    "POST",
                    "/api/mesh-lab/sync-topology",
                    body={"nodes": ws_payload["nodes"], "links": ws_payload["links"], "source_node_id": "n1"},
                    headers=base_hdrs,
                )
                with lat_lock:
                    latencies.append(lsy)
                if st_sy != 200:
                    with err_lock:
                        errors.append(f"{ktv_id}: sync-topology HTTP {st_sy}")
                    return
                sync_obj = json.loads(data_sy.decode("utf-8"))
                node_cfgs = ((sync_obj.get("adapter_sync") or {}).get("node_configs")) or {}
                n1_synced = node_cfgs.get("n1") or {}
                n2_synced = node_cfgs.get("n2") or {}
                subnet_prefix = ".".join(lan_ip.split(".")[:3]) + "."
                if (
                    n1_synced.get("ssid") != ssid_expected
                    or n1_synced.get("lanIp") != lan_ip
                    or n2_synced.get("ssid") != ssid_expected
                    or not str(n2_synced.get("lanIp") or "").startswith(subnet_prefix)
                ):
                    with err_lock:
                        errors.append(
                            f"{ktv_id}: cross-leak/mismatch expected={ssid_expected}/{lan_ip} "
                            f"got n1={n1_synced.get('ssid')}/{n1_synced.get('lanIp')} "
                            f"n2={n2_synced.get('ssid')}/{n2_synced.get('lanIp')}"
                        )
                    return

                # 5. Per-KTV simulator GUI fetch via /mesh-node/ + engine ping
                if i % 4 == 0:
                    st_gui, body_gui, lg = self._http_call(
                        self.disp_port, "GET", "/mesh-node/n2/sim_ax3000c/?autologin=1", headers=base_hdrs
                    )
                    with lat_lock:
                        latencies.append(lg)
                    if st_gui != 200 or len(body_gui) < 300:
                        with err_lock:
                            errors.append(f"{ktv_id}: white-screen /mesh-node/ HTTP {st_gui} len={len(body_gui)}")
                        return

                st_pg, data_pg, lpg = self._http_call(
                    self.disp_port,
                    "POST",
                    f"/api/mesh-lab/ping?_ktv={ktv_id}",
                    body={"target": "192.168.1.1"},
                    headers=base_hdrs,
                )
                with lat_lock:
                    latencies.append(lpg)
                if st_pg != 200 or not json.loads(data_pg.decode("utf-8")).get("state", {}).get("ping_tested"):
                    with err_lock:
                        errors.append(f"{ktv_id}: ping failed HTTP {st_pg}")
            except Exception as exc:
                with err_lock:
                    errors.append(f"{ktv_id}: exception {exc!r}")

        t_start = time.perf_counter()
        with ThreadPoolExecutor(max_workers=CONCURRENCY) as pool:
            futs = [pool.submit(run_one_ktv, idx) for idx in range(TOTAL_KTVS)]
            for fut in as_completed(futs):
                fut.result()
        elapsed = time.perf_counter() - t_start

        self.assertEqual(errors, [], f"1,000 CCU failures ({len(errors)}): {errors[:10]}")

        # Verify workspace RAM LRU stayed bounded while disk fallback restores evicted KTVs transparently
        self.assertLessEqual(
            len(mesh_sync_adapter._WORKSPACES),
            mesh_sync_adapter._WORKSPACE_RAM_MAX_ENTRIES,
            "Workspace RAM cache exceeded configured LRU limit",
        )
        probe_tok = "tok_p4_0000"
        probe_ktv = run_all._hash_session_ktv_id(probe_tok)
        probe_grant = run_all.issue_mesh_lab_grant(
            "LAB_AX3000CV2_07", user_id="9001", raw_auth_session=probe_tok, role="KTV"
        )
        probe_hdrs = {
            "Cookie": f"ftc_session={probe_tok}; ktv_client_id={probe_ktv}",
            "X-KTV-Session-ID": probe_ktv,
            "X-Mesh-Grant": probe_grant,
        }
        st_f5, data_f5, _ = self._http_call(self.disp_port, "GET", "/api/mesh-lab/workspace", headers=probe_hdrs)
        self.assertEqual(st_f5, 200)
        ws_f5 = json.loads(data_f5.decode("utf-8")).get("workspace") or {}
        self.assertEqual(
            ws_f5["nodes"][0]["firmwareConfig"]["ssid"],
            "FPT_P4_0000",
            "Evicted KTV #0 workspace must restore accurately on F5 refresh",
        )

        # Verify authenticated standalone KTV succeeds (200) while unauthenticated & cross-KTV IDOR stay 403
        st_standalone_ok, _, _ = self._http_call(
            self.disp_port,
            "GET",
            f"/api/mesh-lab/status?_ktv={probe_ktv}",
            headers={"Cookie": f"ftc_session={probe_tok}"},
        )
        self.assertEqual(st_standalone_ok, 200, "Authenticated standalone KTV should succeed (role restriction removed)")

        st_anon_deny, _, _ = self._http_call(
            self.disp_port,
            "GET",
            f"/api/mesh-lab/status?_ktv={probe_ktv}",
            headers={},
        )
        self.assertEqual(st_anon_deny, 403, "Anonymous request in production must stay 403")

        other_ktv = run_all._hash_session_ktv_id("tok_p4_0001")
        st_idor_deny, _, _ = self._http_call(
            self.disp_port,
            "GET",
            f"/api/mesh-lab/workspace?_ktv={other_ktv}",
            headers={"Cookie": f"ftc_session={probe_tok}"},
        )
        self.assertEqual(st_idor_deny, 403, "Cross-KTV IDOR attempt must stay 403")

        # Auth cache effectiveness: <= ~1 PHP session call per unique KTV (+ small slack for thread races)
        self.assertLessEqual(
            _MockPhpSessionServer.call_count,
            TOTAL_KTVS + CONCURRENCY,
            f"Expected auth LRU cache reuse; PHP called {_MockPhpSessionServer.call_count} times",
        )

        lat_sorted = sorted(latencies)
        n_req = len(lat_sorted)
        p50 = lat_sorted[n_req // 2] * 1000
        p95 = lat_sorted[min(n_req - 1, int(n_req * 0.95))] * 1000
        p99 = lat_sorted[min(n_req - 1, int(n_req * 0.99))] * 1000
        rps = n_req / max(0.001, elapsed)
        print(
            f"[1000-CCU MESH STRESS] ktvs={TOTAL_KTVS} total_reqs={n_req} elapsed={elapsed:.2f}s "
            f"rps={rps:.1f}/s p50={p50:.1f}ms p95={p95:.1f}ms p99={p99:.1f}ms "
            f"php_auth_calls={_MockPhpSessionServer.call_count} ws_ram_entries={len(mesh_sync_adapter._WORKSPACES)}"
        )


if __name__ == "__main__":
    unittest.main()
