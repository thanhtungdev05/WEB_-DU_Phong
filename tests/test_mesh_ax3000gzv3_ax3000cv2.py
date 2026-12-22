import http.client
import json
import threading
import unittest
import urllib.parse
from http.server import ThreadingHTTPServer

import run_all
from tests.mesh_test_helpers import IsolatedMeshWorkspaceMixin


class TestMeshAx3000Gzv3Ax3000Cv2(IsolatedMeshWorkspaceMixin, unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.enter_isolated_mesh_workspace()
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), run_all.MasterDispatcher)
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.exit_isolated_mesh_workspace()

    def _req(self, method, path, body=None, headers=None, ktv_id="ktv_gzv3_mesh_test"):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        hdrs = {
            "X-Mock-User-Role": "DEV",
            "X-KTV-Session-ID": ktv_id,
            "Cookie": f"ktv_client_id={ktv_id}",
        }
        if headers:
            hdrs.update(headers)
        if isinstance(body, (dict, list)):
            body = json.dumps(body).encode("utf-8")
            hdrs.setdefault("Content-Type", "application/json")
        elif isinstance(body, str):
            body = body.encode("utf-8")
        conn.request(method, path, body=body, headers=hdrs)
        resp = conn.getresponse()
        data = resp.read()
        conn.close()
        return resp.status, dict(resp.getheaders()), data

    def _gzv3_login(self, node_id, ktv_id="ktv_gzv3_mesh_test"):
        body = urllib.parse.urlencode({"luci_username": "admin", "luci_password": "admin"})
        st, hdrs, _ = self._req(
            "POST",
            f"/mesh-node/{node_id}/sim_ax3000gzv3/cgi-bin/luci/",
            body=body,
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            ktv_id=ktv_id,
        )
        self.assertIn(st, (200, 302))
        cookie_hdr = hdrs.get("Set-Cookie", "")
        sid = None
        for part in cookie_hdr.split(";"):
            p = part.strip()
            if p.startswith("sysauth_http="):
                sid = p.split("=", 1)[1].strip()
                break
        self.assertTrue(sid, f"Missing sysauth_http cookie in Set-Cookie: {cookie_hdr}")
        return sid

    def _gzv3_ubus(self, node_id, sid, obj, fn, args=None, ktv_id="ktv_gzv3_mesh_test"):
        payload = {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "call",
            "params": [sid, obj, fn, args or {}],
        }
        st, _, data = self._req(
            "POST",
            f"/mesh-node/{node_id}/sim_ax3000gzv3/cgi-bin/luci/admin/ubus",
            body=payload,
            headers={"Cookie": f"ktv_client_id={ktv_id}; sysauth_http={sid}"},
            ktv_id=ktv_id,
        )
        self.assertEqual(st, 200)
        res = json.loads(data.decode("utf-8"))
        self.assertNotIn("error", res, f"GZV3 ubus {obj}.{fn} returned error: {res}")
        result = res.get("result") or []
        self.assertEqual(result[0], 0, f"GZV3 ubus {obj}.{fn} status != 0: {res}")
        return result[1] if len(result) > 1 else {}

    def _ax3000c_ubus(self, node_id, obj, fn, params=None, ktv_id="ktv_gzv3_mesh_test"):
        login_payload = {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "call",
            "params": ["00000000000000000000000000000000", "session", "login", {"username": "admin", "password": "admin"}],
        }
        st, _, data = self._req("POST", f"/mesh-node/{node_id}/sim_ax3000c/ubus", login_payload, ktv_id=ktv_id)
        self.assertEqual(st, 200)
        res = json.loads(data.decode("utf-8"))
        sid = (res.get("result") or [0, {}])[1].get("ubus_rpc_session") or "00000000000000000000000000000001"
        call_payload = {
            "jsonrpc": "2.0",
            "id": 2,
            "method": "call",
            "params": [sid, obj, fn, params or {}],
        }
        st2, _, data2 = self._req("POST", f"/mesh-node/{node_id}/sim_ax3000c/ubus", call_payload, ktv_id=ktv_id)
        self.assertEqual(st2, 200)
        res2 = json.loads(data2.decode("utf-8"))
        result2 = res2.get("result") or []
        self.assertEqual(result2[0], 0, f"CV2 ubus {obj}.{fn} error: {res2}")
        return result2[1] if len(result2) > 1 else {}

    def _make_ont(self, node_id="node-1", mac="D4:61:95:A4:B3:1F"):
        return {
            "id": node_id,
            "catalogKey": "ax3000gzv3",
            "simId": "sim_ax3000gzv3",
            "name": "ONT_AX3000GZV3",
            "model": "AX3000GZ V3",
            "category": "gateway",
            "role": "master",
            "ip": "192.168.1.1",
            "mac": mac,
            "power": True,
            "firmwareConfig": {},
        }

    def _make_ap(self, node_id="node-2", ip="192.168.1.200", mac="5C:1A:6F:C3:A2:61"):
        return {
            "id": node_id,
            "catalogKey": "ax3000c",
            "simId": "sim_ax3000c",
            "name": "AP_AX3000CV2",
            "model": "AX3000CV2",
            "category": "ap",
            "role": "slave",
            "ip": ip,
            "mac": mac,
            "power": True,
            "requireExplicitMeshMode": True,
            "firmwareConfig": {
                "meshRole": "Agent",
                "meshEnabled": True,
                "requireExplicitMeshMode": True,
            },
        }

    def _reset_ktv(self, ktv_id):
        st, _, _ = self._req("POST", "/api/mesh-lab/reset-all", {}, ktv_id=ktv_id)
        self.assertEqual(st, 200)

    def test_01_assets_and_luci_login_loads(self):
        st_diag, _, diag = self._req("GET", "/assets/mesh_ax3000gzv3_cv2_diagram.jpg")
        self.assertEqual(st_diag, 200)
        self.assertTrue(diag.startswith(b"\xff\xd8"))

        st_png, _, png = self._req("GET", "/assets/devices/ax3000gzv3.png")
        self.assertEqual(st_png, 200)
        self.assertTrue(png.startswith(b"\x89PNG\r\n\x1a\n"))

        st_html, _, html = self._req("GET", "/mesh-node/node-1/sim_ax3000gzv3/cgi-bin/luci/")
        self.assertIn(st_html, (200, 403))
        self.assertIn(b"luci_username", html)

    def test_02_initial_mesh_enable_untouched_default_and_bandsteering_5g_sync(self):
        ktv_id = "ktv_gzv3_default_bs"
        self._reset_ktv(ktv_id)
        sid = self._gzv3_login("node-1", ktv_id=ktv_id)

        # Factory default Mesh Enable must stay On (Enable = 1) without being forced Off
        mesh_res = self._gzv3_ubus("node-1", sid, "luci", "usecmapi", {"method": "webagent_get_meshenable", "data": "{}"}, ktv_id=ktv_id)
        mesh_inner = json.loads(mesh_res["data"])
        self.assertEqual(mesh_inner["data"]["Enable"], 1)

        # Factory Band Steering default On must mirror SSID1(2.4G) edit onto SSID5(5G)
        bs_res = self._gzv3_ubus("node-1", sid, "luci", "usecmapi", {"method": "webagent_get_bandsteering", "data": "{}"}, ktv_id=ktv_id)
        bs_inner = json.loads(bs_res["data"])
        self.assertEqual(bs_inner["BandSteering"]["BandSteeringEnable"], 1)

        self._gzv3_ubus(
            "node-1",
            sid,
            "luci",
            "usecmapi",
            {
                "method": "webagent_set_wlanssidconfig",
                "data": json.dumps({"InstID": "IGD.LD.WLAN1", "SSID": "FPT Telecom", "KeyPassphrase": "fpt12345"}),
            },
            ktv_id=ktv_id,
        )
        ssid_res = self._gzv3_ubus("node-1", sid, "luci", "usecmapi", {"method": "webagent_get_wlanssidconfig", "data": "{}"}, ktv_id=ktv_id)
        wlans = json.loads(ssid_res["data"])["WLANSSID"]
        w1 = next(w for w in wlans if w["InstID"] == "IGD.LD.WLAN1")
        w5 = next(w for w in wlans if w["InstID"] == "IGD.LD.WLAN5")
        self.assertEqual(w1["SSID"], "FPT Telecom")
        self.assertEqual(w1["KeyPassphrase"], "fpt12345")
        self.assertEqual(w5["SSID"], "FPT Telecom")
        self.assertEqual(w5["KeyPassphrase"], "fpt12345")

    def test_03_full_23_step_workflow_grades_dat_and_updates_topology(self):
        ktv_id = "ktv_gzv3_full_e2e"
        self._reset_ktv(ktv_id)
        sid = self._gzv3_login("node-1", ktv_id=ktv_id)

        # Step 5-6: Enable Mesh Wi-Fi (On) & Apply
        self._gzv3_ubus(
            "node-1",
            sid,
            "luci",
            "usecmapi",
            {"method": "webagent_set_meshenable", "data": json.dumps({"data": {"Enable": 1}})},
            ktv_id=ktv_id,
        )

        # Step 8-10: Configure PPPoE WAN & Apply (username sgfdl-123456-789, pass fpt12345)
        self._gzv3_ubus(
            "node-1",
            sid,
            "uci",
            "set",
            {"config": "network", "section": "wan", "values": {"proto": "pppoe", "username": "sgfdl-123456-789", "password": "fpt12345"}},
            ktv_id=ktv_id,
        )
        self._gzv3_ubus("node-1", sid, "uci", "apply", {"timeout": 10}, ktv_id=ktv_id)

        # Step 12-15: Configure WLAN SSID1(2.4G) (FPT Telecom / fpt12345)
        self._gzv3_ubus(
            "node-1",
            sid,
            "luci",
            "usecmapi",
            {
                "method": "webagent_set_wlanssidconfig",
                "data": json.dumps({"InstID": "IGD.LD.WLAN1", "SSID": "FPT Telecom", "KeyPassphrase": "fpt12345"}),
            },
            ktv_id=ktv_id,
        )

        # Step 17-19: Wire LAN1 (ONT AX3000GZV3) <-> LAN1 (AP AX3000CV2) & sync-topology
        nodes = [self._make_ont("node-1"), self._make_ap("node-2")]
        links = [
            {
                "id": "link-1",
                "srcId": "node-1",
                "srcPort": "LAN1",
                "tgtId": "node-2",
                "tgtPort": "LAN1_1GE",
                "cableType": "ETH_CAT6A",
                "speedMbps": 1000,
            }
        ]
        st_sync, _, sync_bytes = self._req(
            "POST",
            "/api/mesh-lab/sync-topology",
            {"nodes": nodes, "links": links, "source_node_id": "node-1", "prefer_backend_source": True},
            ktv_id=ktv_id,
        )
        self.assertEqual(st_sync, 200)
        sync_body = json.loads(sync_bytes.decode("utf-8"))
        sync_res = sync_body.get("adapter_sync", {})
        self.assertEqual(sync_res.get("sync_modes", {}).get("node-2"), "ap_mesh")

        # Verify Topology page RPC on AX3000GZV3 shows Agent AX3000CV2
        topo_res = self._gzv3_ubus("node-1", sid, "luci", "usecmapi", {"method": "webagent_mesh_get_topodata_info", "data": "{}"}, ktv_id=ktv_id)
        topo_data = json.loads(topo_res["data"])["GetTopoData"]
        self.assertEqual(topo_data["agentlay1"]["MGET_INST_NUM"], 1)
        self.assertEqual(topo_data["agentlay1"]["1"]["DeviceName"], "AP_AX3000CV2")
        self.assertEqual(topo_data["agentlay1"]["1"]["AccessType"], "ETH")

        # Verify AP AX3000CV2 inherited both 2.4G & 5G SSID/Pass via sync (Band Steering mirrored 5G)
        ap_wifi = self._ax3000c_ubus("node-2", "data_repo.weboui", "wifi_get", {}, ktv_id=ktv_id)
        self.assertEqual(ap_wifi["host"]["2G"]["ssid"], "FPT Telecom")
        self.assertEqual(ap_wifi["host"]["2G"]["key"], "fpt12345")
        self.assertEqual(ap_wifi["host"]["5G"]["ssid"], "FPT Telecom")
        self.assertEqual(ap_wifi["host"]["5G"]["key"], "fpt12345")

        # Verify Step 23 Grading = ĐẠT (4/4 rules)
        st_g, _, g_bytes = self._req(
            "POST",
            "/api/mesh-lab/grade",
            {
                "lab_id": "LAB_AX3000GZV3_07",
                "scenario_key": "p3_mesh_ax3000gzv3",
                "workspace": {"nodes": nodes, "links": links},
            },
            ktv_id=ktv_id,
        )
        self.assertEqual(st_g, 200)
        g_res = json.loads(g_bytes.decode("utf-8"))
        self.assertTrue(g_res["passed"], f"Expected ĐẠT but got: {json.dumps(g_res, ensure_ascii=False)}")
        self.assertEqual(g_res["passed_rules"], 4)
        self.assertEqual(g_res["total_rules"], 4)

    def test_04_negative_cases_wrong_wiring_mesh_off_or_lan_modification(self):
        ktv_id = "ktv_gzv3_neg"
        self._reset_ktv(ktv_id)
        sid = self._gzv3_login("node-1", ktv_id=ktv_id)

        # Configure PPPoE & Wi-Fi correctly, BUT turn Mesh Enable Off AND wire LAN -> WAN
        self._gzv3_ubus(
            "node-1",
            sid,
            "luci",
            "usecmapi",
            {"method": "webagent_set_meshenable", "data": json.dumps({"data": {"Enable": 0}})},
            ktv_id=ktv_id,
        )
        self._gzv3_ubus(
            "node-1",
            sid,
            "uci",
            "set",
            {"config": "network", "section": "wan", "values": {"proto": "pppoe", "username": "sgfdl-123456-789", "password": "fpt12345"}},
            ktv_id=ktv_id,
        )
        self._gzv3_ubus(
            "node-1",
            sid,
            "uci",
            "set",
            {"config": "network", "section": "lan", "values": {"ipaddr": "192.168.50.1"}},
            ktv_id=ktv_id,
        )
        self._gzv3_ubus("node-1", sid, "uci", "apply", {"timeout": 10}, ktv_id=ktv_id)
        self._gzv3_ubus(
            "node-1",
            sid,
            "luci",
            "usecmapi",
            {
                "method": "webagent_set_wlanssidconfig",
                "data": json.dumps({"InstID": "IGD.LD.WLAN1", "SSID": "FPT Telecom", "KeyPassphrase": "fpt12345"}),
            },
            ktv_id=ktv_id,
        )

        nodes = [self._make_ont("node-1"), self._make_ap("node-2")]
        links = [
            {
                "id": "link-bad",
                "srcId": "node-1",
                "srcPort": "LAN1",
                "tgtId": "node-2",
                "tgtPort": "WAN_1GE",
                "cableType": "ETH_CAT6A",
                "speedMbps": 1000,
            }
        ]
        st_g, _, g_bytes = self._req(
            "POST",
            "/api/mesh-lab/grade",
            {
                "lab_id": "LAB_AX3000GZV3_07",
                "scenario_key": "p3_mesh_ax3000gzv3",
                "workspace": {"nodes": nodes, "links": links},
            },
            ktv_id=ktv_id,
        )
        self.assertEqual(st_g, 200)
        g_res = json.loads(g_bytes.decode("utf-8"))
        self.assertFalse(g_res["passed"])
        by_id = {r["id"]: r for r in g_res["rules"]}
        self.assertFalse(by_id["step1_mesh_mode"]["passed"])
        self.assertFalse(by_id["step2_ont_pppoe_wifi"]["passed"])
        self.assertIn("LAN / DHCP", by_id["step2_ont_pppoe_wifi"]["feedback"])
        self.assertFalse(by_id["step3_wiring"]["passed"])
        self.assertFalse(by_id["step4_mesh_topology"]["passed"])

    def test_05_session_isolation_between_ktvs(self):
        ktv_a = "ktv_gzv3_iso_a"
        ktv_b = "ktv_gzv3_iso_b"
        self._reset_ktv(ktv_a)
        self._reset_ktv(ktv_b)

        sid_a = self._gzv3_login("node-1", ktv_id=ktv_a)
        sid_b = self._gzv3_login("node-1", ktv_id=ktv_b)

        self._gzv3_ubus(
            "node-1",
            sid_a,
            "luci",
            "usecmapi",
            {
                "method": "webagent_set_wlanssidconfig",
                "data": json.dumps({"InstID": "IGD.LD.WLAN1", "SSID": "IsolatedA", "KeyPassphrase": "PassA123"}),
            },
            ktv_id=ktv_a,
        )
        ssid_b_res = self._gzv3_ubus("node-1", sid_b, "luci", "usecmapi", {"method": "webagent_get_wlanssidconfig", "data": "{}"}, ktv_id=ktv_b)
        wlans_b = json.loads(ssid_b_res["data"])["WLANSSID"]
        w1_b = next(w for w in wlans_b if w["InstID"] == "IGD.LD.WLAN1")
        self.assertNotEqual(w1_b["SSID"], "IsolatedA")

    def test_06_mesh_node_prefix_preserved_in_luci_json_env_and_hook_order(self):
        ktv_id = "ktv_gzv3_prefix_env"
        self._reset_ktv(ktv_id)
        sid = self._gzv3_login("node-1", ktv_id=ktv_id)

        for route in ("admin/internet/wan", "admin/localnetwork/WLAN/mesh"):
            st, _, data = self._req(
                "GET",
                f"/mesh-node/node-1/sim_ax3000gzv3/cgi-bin/luci/{route}",
                headers={"Cookie": f"ktv_client_id={ktv_id}; sysauth_http={sid}"},
                ktv_id=ktv_id,
            )
            self.assertEqual(st, 200)
            html = data.decode("utf-8", errors="replace")
            self.assertIn(r'\/mesh-node\/node-1\/sim_ax3000gzv3\/cgi-bin\/luci', html)
            self.assertIn(r'\/mesh-node\/node-1\/sim_ax3000gzv3\/ubus\/', html)
            self.assertIn("MutationObserver", html)
            hook_pos = html.find("__simReqHooked")
            luci_pos = html.find("L = new LuCI(")
            self.assertGreater(hook_pos, -1)
            self.assertGreater(luci_pos, hook_pos)


if __name__ == "__main__":
    unittest.main()
