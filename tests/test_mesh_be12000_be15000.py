#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""End-to-end HTTP integration & 4-step grading tests for LAB_BE12000_07:
ONT BE12000Z (Mesh Controller) + AP BE15000Z (Mesh Agent, LAN-to-LAN Method A).
"""

from __future__ import annotations

import http.client
import json
import re
import sys
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlencode

REPO_ROOT = Path(__file__).resolve().parent.parent

_orig_argv = sys.argv
try:
    sys.argv = [sys.argv[0]]
    if str(REPO_ROOT) not in sys.path:
        sys.path.insert(0, str(REPO_ROOT))
    import mesh_sync_adapter
    import run_all
finally:
    sys.argv = _orig_argv
from tests.mesh_test_helpers import IsolatedMeshWorkspaceMixin


def _extract_zte_token(html_text: str) -> str:
    m = re.search(r'_sessionTmpToken\s*=\s*"([^"]+)"', html_text)
    if not m:
        raise AssertionError("Missing _sessionTmpToken in ZTE HTML response")
    raw = m.group(1)
    if "\\x" in raw:
        return bytes.fromhex(raw.replace("\\x", "")).decode("utf-8")
    return raw


class MeshBe12000Be15000Tests(IsolatedMeshWorkspaceMixin, unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.enter_isolated_mesh_workspace()
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), run_all.MasterDispatcher)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.port = cls.server.server_address[1]
        cls._ktv_ids: list[str] = []

    @classmethod
    def tearDownClass(cls):
        for ktv in cls._ktv_ids:
            try:
                mesh_sync_adapter.reset_workspace(ktv)
                ws_path = mesh_sync_adapter._workspace_path(ktv)
                if ws_path.exists():
                    ws_path.unlink()
            except Exception:
                pass
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=5)
        cls.exit_isolated_mesh_workspace()

    def _new_ktv(self, suffix: str) -> str:
        ktv = f"ktv_be12k_test_{suffix}"
        if ktv not in self._ktv_ids:
            self._ktv_ids.append(ktv)
        return ktv

    def _req(
        self,
        method: str,
        path: str,
        body=None,
        ktv_id: str = "ktv_be12k_test_1",
        content_type: str = "application/json",
    ):
        headers = {
            "X-KTV-Session-ID": ktv_id,
            "X-KTV-Role": "DEV",
            "Cookie": f"ktv_client_id={ktv_id}",
        }
        payload = None
        if isinstance(body, dict) and content_type == "application/json":
            payload = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json"
        elif isinstance(body, dict):
            payload = urlencode(body).encode("utf-8")
            headers["Content-Type"] = content_type
        elif isinstance(body, (str, bytes)):
            payload = body.encode("utf-8") if isinstance(body, str) else body
            headers["Content-Type"] = content_type

        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=15)
        try:
            conn.request(method, path, body=payload, headers=headers)
            resp = conn.getresponse()
            data = resp.read()
            return resp.status, dict(resp.headers), data
        finally:
            conn.close()

    def _make_ont(self, nid: str = "node-1") -> dict:
        return {
            "id": nid,
            "catalogKey": "be12000",
            "simId": "sim_be12000",
            "name": "ONT_BE12000Z",
            "model": "BE12000Z",
            "category": "gateway",
            "ip": "192.168.1.1",
            "requireExplicitMeshMode": True,
            "firmwareConfig": {
                "hasKtvCustomConfig": False,
                "requireExplicitMeshMode": True,
                "meshRole": "Controller",
                "meshEnabled": False,
                "lanIp": "192.168.1.1",
            },
        }

    def _make_ap(self, nid: str = "node-2") -> dict:
        return {
            "id": nid,
            "catalogKey": "be15000",
            "simId": "sim_be15000",
            "name": "AP_BE15000Z",
            "model": "BE15000Z",
            "category": "ap",
            "opMode": "ap",
            "meshRole": "Agent",
            "ip": "192.168.1.100",
            "requireExplicitMeshMode": True,
            "firmwareConfig": {
                "opMode": "ap",
                "meshRole": "Agent",
                "meshEnabled": True,
                "lanIp": "192.168.1.100",
            },
        }

    def _open_be12k_view(self, ktv_id: str, view_tag: str, node_id: str = "node-1") -> str:
        st_home, _, _ = self._req("GET", f"/mesh-node/{node_id}/sim_be12000/?autologin=1", ktv_id=ktv_id)
        self.assertEqual(st_home, 200)
        st_view, _, view_bytes = self._req(
            "GET",
            f"/mesh-node/{node_id}/sim_be12000/?_type=menuView&_tag={view_tag}",
            ktv_id=ktv_id,
        )
        self.assertEqual(st_view, 200)
        return _extract_zte_token(view_bytes.decode("utf-8"))

    def _post_be12k(self, ktv_id: str, tag: str, fields: dict, view_tag: str, node_id: str = "node-1") -> str:
        tok = self._open_be12k_view(ktv_id, view_tag, node_id=node_id)
        data = dict(fields)
        data["_sessionTOKEN"] = tok
        st, _, raw = self._req(
            "POST",
            f"/mesh-node/{node_id}/sim_be12000/?_type=menuData&_tag={tag}",
            body=data,
            ktv_id=ktv_id,
            content_type="application/x-www-form-urlencoded",
        )
        self.assertEqual(st, 200)
        text = raw.decode("utf-8")
        self.assertIn("<IF_ERRORSTR>SUCC</IF_ERRORSTR>", text, f"POST {tag} failed: {text}")
        return text

    def test_01_full_real_webgui_config_lan_lan_sync_and_4step_pass(self):
        ktv = self._new_ktv("pass")
        ont = self._make_ont("node-1")
        ap = self._make_ap("node-2")

        st_reset, _, _ = self._req("POST", "/api/mesh-lab/reset", body={"nodes": [ont, ap]}, ktv_id=ktv)
        self.assertEqual(st_reset, 200)

        # Fresh untouched workspace must fail 4/4 (CHƯA ĐẠT)
        st0, _, raw0 = self._req(
            "POST",
            "/api/mesh-lab/grade",
            body={
                "scenario": "p3_mesh_zte",
                "lab_id": "LAB_BE12000_07",
                "grading_mode": "4step",
                "workspace": {"nodes": [ont, ap], "links": []},
            },
            ktv_id=ktv,
        )
        self.assertEqual(st0, 200)
        g0 = json.loads(raw0.decode("utf-8"))
        self.assertFalse(g0["passed"])
        self.assertEqual(g0["status_label"], "CHƯA ĐẠT")
        self.assertEqual(g0["passed_rules"], 0)

        # Step 1: Local Network > WLAN > Mesh Wi-Fi (Enable = On) -> Apply
        self._post_be12k(
            ktv,
            "Localnet_NetSphere_Mode_lua.lua",
            {"IF_ACTION": "Apply", "_InstID": "IGD", "Enable": "1"},
            view_tag="smNetSphereMAP",
        )

        # Step 2a: Internet > WAN -> Create New Item -> PPPoE -> Apply
        wan_resp = self._post_be12k(
            ktv,
            "wan_internet_lua.lua",
            {
                "IF_ACTION": "Apply",
                "_InstID": "-1",
                "WANCName": "FPT",
                "mode": "route",
                "linkMode": "PPP",
                "TransType": "PPPoE",
                "UserName": "hnfdl-123456-789",
                "Password": "d123456",
                "IsNAT": "1",
                "VlanEnable": "0",
            },
            view_tag="ethWanConfig",
        )
        self.assertNotIn("<encode>UserName,Password</encode>", wan_resp)

        # Step 2b: Local Network > WLAN > WLAN Basic -> SSID1 -> Apply (MLO auto-maps AP1 -> AP5)
        self._post_be12k(
            ktv,
            "wlan_wlansssidconf_lua.lua",
            {
                "IF_ACTION": "Apply",
                "_InstID": "DEV.WIFI.AP1",
                "_InstID_PSK": "DEV.WIFI.AP1.PSK1",
                "ESSID": "FPT Telecom",
                "Enable": "1",
                "BeaconType": "11i",
                "11iAuthMode": "PSKAuthentication",
                "11iEncryptType": "AESEncryption",
                "KeyPassphrase": "19006600",
            },
            view_tag="wlanBasic",
        )

        # Step 3: Connect ONT LAN1 (10GE) -> AP LAN (1GE) [LAN to LAN]
        lan_lan_link = {
            "id": "lnk_lan_lan",
            "srcId": "node-1",
            "srcPort": "LAN1_10GE",
            "tgtId": "node-2",
            "tgtPort": "LAN_1GE",
            "cableType": "ETH_CAT6A",
            "speedMbps": 1000,
        }
        st_sync, _, raw_sync = self._req(
            "POST",
            "/api/mesh-lab/sync-topology",
            body={
                "source_node_id": "node-1",
                "prefer_backend_source": True,
                "nodes": [ont, ap],
                "links": [lan_lan_link],
            },
            ktv_id=ktv,
        )
        self.assertEqual(st_sync, 200)
        sync_res = json.loads(raw_sync.decode("utf-8"))["adapter_sync"]
        self.assertEqual(sync_res["sync_modes"].get("node-2"), "ap_mesh")
        ap_cfg = sync_res["node_configs"]["node-2"]
        self.assertEqual(ap_cfg["ssid"], "FPT Telecom")
        self.assertEqual(ap_cfg["password"], "19006600")
        self.assertEqual(ap_cfg["meshRole"], "Agent")

        # Step 4: Verify mmTopology (topo_lua.lua) in BE12000Z shows BE15000Z slave online over ETH
        st_topo, _, raw_topo = self._req(
            "GET",
            "/mesh-node/node-1/sim_be12000/?_type=menuData&_tag=topo_lua.lua",
            ktv_id=ktv,
        )
        self.assertEqual(st_topo, 200)
        topo_json = json.loads(raw_topo.decode("utf-8"))
        slaves = topo_json.get("slave") or []
        self.assertGreaterEqual(len(slaves), 1)
        self.assertEqual(slaves[0]["DeviceName"], "BE15000Z")
        self.assertEqual(slaves[0]["AccessType"], "ETH")

        # Verify BE15000Z simulator state synced too
        st_b15, _, raw_b15 = self._req("GET", "/mesh-node/node-2/sim_be15000/api/sim-state", ktv_id=ktv)
        self.assertEqual(st_b15, 200)
        b15 = json.loads(raw_b15.decode("utf-8"))
        self.assertEqual(b15["ap_synced_ssid"], "FPT Telecom")
        self.assertEqual(b15["ap_synced_key"], "19006600")

        # Final 4-step Grade = ĐẠT (4/4)
        st_grade, _, raw_grade = self._req(
            "POST",
            "/api/mesh-lab/grade",
            body={
                "scenario": "p3_mesh_zte",
                "lab_id": "LAB_BE12000_07",
                "grading_mode": "4step",
                "workspace": {"nodes": [ont, ap], "links": [lan_lan_link]},
            },
            ktv_id=ktv,
        )
        self.assertEqual(st_grade, 200)
        g_pass = json.loads(raw_grade.decode("utf-8"))
        self.assertTrue(g_pass["passed"], f"Expected ĐẠT, got: {g_pass}")
        self.assertEqual(g_pass["status_label"], "ĐẠT")
        self.assertEqual(g_pass["passed_rules"], 4)

    def test_02_negative_cases_mesh_off_lan_wan_wrong_password_and_out_of_scope(self):
        ktv = self._new_ktv("neg")
        ont = self._make_ont("node-1")
        ap = self._make_ap("node-2")
        self._req("POST", "/api/mesh-lab/reset", body={"nodes": [ont, ap]}, ktv_id=ktv)

        # Configure PPPoE with WRONG password + leave Mesh Wi-Fi Off + violate Wi-Fi IoT SSID4
        self._post_be12k(
            ktv,
            "Localnet_NetSphere_Mode_lua.lua",
            {"IF_ACTION": "Apply", "_InstID": "IGD", "Enable": "0"},
            view_tag="smNetSphereMAP",
        )
        self._post_be12k(
            ktv,
            "wan_internet_lua.lua",
            {
                "IF_ACTION": "Apply",
                "_InstID": "-1",
                "WANCName": "FPT",
                "mode": "route",
                "linkMode": "PPP",
                "TransType": "PPPoE",
                "UserName": "hnfdl-123456-789",
                "Password": "wrong_password",
                "IsNAT": "1",
                "VlanEnable": "0",
            },
            view_tag="ethWanConfig",
        )
        self._post_be12k(
            ktv,
            "wlan_wlansssidconf_lua.lua",
            {
                "IF_ACTION": "Apply",
                "_InstID": "DEV.WIFI.AP1",
                "_InstID_PSK": "DEV.WIFI.AP1.PSK1",
                "ESSID": "FPT Telecom",
                "Enable": "1",
                "KeyPassphrase": "19006600",
            },
            view_tag="wlanBasic",
        )
        # Out-of-scope modification: enable SSID4 (Wi-Fi IoT)
        self._post_be12k(
            ktv,
            "wlan_wlansssidconf_lua.lua",
            {
                "IF_ACTION": "Apply",
                "_InstID": "DEV.WIFI.AP4",
                "_InstID_PSK": "DEV.WIFI.AP4.PSK1",
                "ESSID": "FPT IoT",
                "Enable": "1",
            },
            view_tag="wlanBasic",
        )

        # Plug wrongly into BE15000Z WAN_25GE (LAN -> WAN)
        bad_link = {
            "id": "lnk_bad_wan",
            "srcId": "node-1",
            "srcPort": "LAN1_10GE",
            "tgtId": "node-2",
            "tgtPort": "WAN_25GE",
            "cableType": "ETH_CAT6A",
            "speedMbps": 2500,
        }
        st_g, _, raw_g = self._req(
            "POST",
            "/api/mesh-lab/grade",
            body={
                "scenario": "p3_mesh_zte",
                "lab_id": "LAB_BE12000_07",
                "grading_mode": "4step",
                "workspace": {"nodes": [ont, ap], "links": [bad_link]},
            },
            ktv_id=ktv,
        )
        self.assertEqual(st_g, 200)
        res = json.loads(raw_g.decode("utf-8"))
        self.assertFalse(res["passed"])
        rules = {r["id"]: r for r in res["rules"]}
        details = {d["id"]: d for d in res["details"]}

        self.assertFalse(rules["step1_mesh_mode"]["passed"])
        self.assertFalse(rules["step2_ont_pppoe_wifi"]["passed"])
        self.assertFalse(details["step2_pppoe_pass"]["passed"])
        self.assertTrue(any("Wi-Fi IoT" in v for v in [d["actual"] for d in res["details"] if d["id"].startswith("step2_out_of_scope")]))
        self.assertFalse(rules["step3_wiring"]["passed"])
        self.assertIn("LAN ➔ LAN", rules["step3_wiring"]["feedback"])
        self.assertFalse(rules["step4_mesh_topology"]["passed"])

    def _raw_http(self, method: str, path: str, body=None, headers: dict | None = None):
        hdrs = dict(headers or {})
        payload = None
        if isinstance(body, dict):
            payload = urlencode(body).encode("utf-8")
            hdrs.setdefault("Content-Type", "application/x-www-form-urlencoded")
        elif isinstance(body, (str, bytes)):
            payload = body.encode("utf-8") if isinstance(body, str) else body
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=15)
        try:
            conn.request(method, path, body=payload, headers=hdrs)
            resp = conn.getresponse()
            return resp.status, dict(resp.headers), resp.read()
        finally:
            conn.close()

    def test_03_ftc_session_cookie_with_referer_ktv_keeps_be12000_topo_synced(self):
        ktv_active = self._new_ktv("ftc_cookie")
        ktv_portal = self._new_ktv("ftc_portal")
        ktv_stale = self._new_ktv("ftc_stale")
        ont = self._make_ont("node-1")
        ap = self._make_ap("node-2")

        self._req("POST", "/api/mesh-lab/reset", body={"nodes": [ont, ap]}, ktv_id=ktv_portal)
        self._req("POST", "/api/mesh-lab/reset", body={"nodes": [ont, ap]}, ktv_id=ktv_active)

        ref_url = f"http://127.0.0.1:{self.port}/mesh-node/node-1/sim_be12000/?_ktv={ktv_active}"
        unverified_auth_cookie = f"ftc_session={ktv_portal}; ktv_client_id={ktv_stale}"

        # Unverified ftc_session cookie with mismatched _ktv/ktv_client_id must be rejected (403)
        st_unauth, _, _ = self._raw_http(
            "GET",
            f"/mesh-node/node-1/sim_be12000/?autologin=1&_ktv={ktv_active}",
            headers={"Cookie": unverified_auth_cookie, "Host": f"127.0.0.1:{self.port}"},
        )
        self.assertEqual(st_unauth, 403)

        # Local request with stale ktv_client_id cookie resolves active session via ?_ktv / same-origin Referer
        browser_cookie = f"ktv_client_id={ktv_stale}"

        # Shim HTML delivered to browser iframe must propagate _ktv via X-KTV-Session-ID
        st_idx, _, raw_idx = self._raw_http(
            "GET",
            f"/mesh-node/node-1/sim_be12000/?autologin=1&_ktv={ktv_active}",
            headers={"Cookie": browser_cookie, "Host": f"127.0.0.1:{self.port}"},
        )
        self.assertEqual(st_idx, 200)
        html_idx = raw_idx.decode("utf-8", errors="ignore")
        self.assertIn("X-KTV-Session-ID", html_idx)
        self.assertIn("__FPT_PATCHED_NET", html_idx)
        self.assertIn("__fptHdrDone", html_idx)

        # Sub-requests without _ktv query or X-KTV-Session-ID must resolve via same-origin Referer _ktv, NOT ftc_session
        st_v, _, raw_v = self._raw_http(
            "GET",
            "/mesh-node/node-1/sim_be12000/?_type=menuView&_tag=smNetSphereMAP",
            headers={"Cookie": browser_cookie, "Referer": ref_url, "Host": f"127.0.0.1:{self.port}"},
        )
        self.assertEqual(st_v, 200)
        tok = _extract_zte_token(raw_v.decode("utf-8"))

        st_p, _, raw_p = self._raw_http(
            "POST",
            "/mesh-node/node-1/sim_be12000/?_type=menuData&_tag=Localnet_NetSphere_Mode_lua.lua",
            body={"IF_ACTION": "Apply", "_InstID": "IGD", "Enable": "1", "_sessionTOKEN": tok},
            headers={"Cookie": browser_cookie, "Referer": ref_url, "Host": f"127.0.0.1:{self.port}"},
        )
        self.assertEqual(st_p, 200)
        post_xml = raw_p.decode("utf-8")
        self.assertIn("<IF_ERRORSTR>SUCC</IF_ERRORSTR>", post_xml, f"Unexpected POST result: {post_xml}")

        link = {
            "id": "lnk_ftc_ref_1",
            "srcId": "node-1",
            "srcPort": "LAN1_10GE",
            "tgtId": "node-2",
            "tgtPort": "LAN_1GE",
            "cableType": "ETH_CAT6A",
            "speedMbps": 1000,
        }
        st_s, _, raw_s = self._req(
            "POST",
            f"/api/mesh-lab/sync-topology?_ktv={ktv_active}",
            body={"nodes": [ont, ap], "links": [link], "source_node_id": "node-1", "prefer_backend_source": True},
            ktv_id=ktv_active,
        )
        self.assertEqual(st_s, 200)
        sync_res = json.loads(raw_s.decode("utf-8"))
        node_cfgs = (sync_res.get("adapter_sync") or {}).get("node_configs") or {}
        self.assertTrue((node_cfgs.get("node-1") or {}).get("meshEnabled"))

        st_t, _, raw_t = self._raw_http(
            "GET",
            "/mesh-node/node-1/sim_be12000/?_type=menuData&_tag=topo_lua.lua",
            headers={"Cookie": browser_cookie, "Referer": ref_url, "Host": f"127.0.0.1:{self.port}"},
        )
        self.assertEqual(st_t, 200)
        self.assertIn("BE15000Z", raw_t.decode("utf-8"))

        # Cross-origin Referer _ktv must NOT override cookies
        st_evil, _, raw_evil = self._raw_http(
            "GET",
            "/mesh-node/node-1/sim_be12000/?_type=menuData&_tag=topo_lua.lua",
            headers={
                "Cookie": browser_cookie,
                "Referer": f"http://evil.example/mesh-node/node-1/sim_be12000/?_ktv={ktv_active}",
                "Host": f"127.0.0.1:{self.port}",
            },
        )
        self.assertEqual(st_evil, 200)
        self.assertNotIn("BE15000Z", raw_evil.decode("utf-8"))

    def test_04_wire_first_then_mesh_enable_syncs_topology(self):
        ktv = self._new_ktv("wire_first")
        ont = self._make_ont("node-1")
        ap = self._make_ap("node-2")
        self._req("POST", "/api/mesh-lab/reset", body={"nodes": [ont, ap]}, ktv_id=ktv)

        link = {
            "id": "lnk_wire_first",
            "srcId": "node-1",
            "srcPort": "LAN1_10GE",
            "tgtId": "node-2",
            "tgtPort": "LAN_1GE",
            "cableType": "ETH_CAT6A",
            "speedMbps": 1000,
        }
        # Wire first while Mesh Wi-Fi is still Off -> no BE15000Z slave yet
        st_s1, _, _ = self._req(
            "POST",
            "/api/mesh-lab/sync-topology",
            body={"nodes": [ont, ap], "links": [link], "source_node_id": "node-1", "prefer_backend_source": True},
            ktv_id=ktv,
        )
        self.assertEqual(st_s1, 200)
        st_t1, _, raw_t1 = self._req(
            "GET",
            "/mesh-node/node-1/sim_be12000/?_type=menuData&_tag=topo_lua.lua",
            ktv_id=ktv,
        )
        self.assertEqual(st_t1, 200)
        self.assertNotIn("BE15000Z", raw_t1.decode("utf-8"))

        # Now enable Mesh Wi-Fi on BE12000Z and sync -> BE15000Z must appear on Topology
        self._post_be12k(
            ktv,
            "Localnet_NetSphere_Mode_lua.lua",
            {"IF_ACTION": "Apply", "_InstID": "IGD", "Enable": "1"},
            view_tag="smNetSphereMAP",
        )
        st_s2, _, _ = self._req(
            "POST",
            "/api/mesh-lab/sync-topology",
            body={"nodes": [ont, ap], "links": [link], "source_node_id": "node-1", "prefer_backend_source": True},
            ktv_id=ktv,
        )
        self.assertEqual(st_s2, 200)
        st_t2, _, raw_t2 = self._req(
            "GET",
            "/mesh-node/node-1/sim_be12000/?_type=menuData&_tag=topo_lua.lua",
            ktv_id=ktv,
        )
        self.assertEqual(st_t2, 200)
        self.assertIn("BE15000Z", raw_t2.decode("utf-8"))


if __name__ == "__main__":
    unittest.main()
