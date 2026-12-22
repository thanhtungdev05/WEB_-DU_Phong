import http.client
import json
import threading
import unittest
from http.server import ThreadingHTTPServer

import run_all
from tests.mesh_test_helpers import IsolatedMeshWorkspaceMixin


class TestMeshAx3000SAp(IsolatedMeshWorkspaceMixin, unittest.TestCase):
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

    def _req(self, method, path, body=None, headers=None, ktv_id="ktv_sap_mesh_test"):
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

    def _make_ont(self, node_id="node-1", mac="AC:9E:17:10:20:30"):
        return {
            "id": node_id,
            "catalogKey": "ax3000s",
            "simId": "sim_ax3000s",
            "name": "ONT_AX3000S",
            "model": "AX3000S",
            "category": "gateway",
            "role": "master",
            "ip": "192.168.1.1",
            "mac": mac,
            "power": True,
            "firmwareConfig": {"requireExplicitMeshMode": True},
        }

    def _make_ap(self, node_id="node-2", ip="192.168.1.200", mac="94:87:E0:30:00:A5"):
        return {
            "id": node_id,
            "catalogKey": "ax3000s_ap",
            "simId": "sim_ax3000s_ap",
            "name": "AP_AX3000S",
            "model": "AP AX3000S",
            "category": "ap",
            "role": "slave",
            "ip": ip,
            "mac": mac,
            "power": True,
            "firmwareConfig": {},
        }

    def test_01_assets_and_sim_routes_load(self):
        st_diag, _, diag = self._req("GET", "/assets/mesh_ax3000s_ap_diagram.jpg")
        self.assertEqual(st_diag, 200)
        self.assertTrue(len(diag) > 10000)

        st_png, _, png = self._req("GET", "/assets/devices/ax3000s.png")
        self.assertEqual(st_png, 200)
        self.assertTrue(png.startswith(b"\x89PNG"))

        st_ap, _, ap_html = self._req("GET", "/mesh-node/node-2/sim_ax3000s_ap/cgi-bin/luci/")
        self.assertEqual(st_ap, 200)
        self.assertIn(b'data-fpt-mesh-node="1"', ap_html)
        self.assertIn(b'S="sim_ax3000s_ap"', ap_html)

    def test_02_full_workflow_grades_dat_and_syncs_ap_ax3000s(self):
        ont = self._make_ont("node-1")
        ap = self._make_ap("node-2")
        self._req("POST", "/api/mesh-lab/reset", body={"nodes": [ont, ap]})

        # Initial grade before any configuration -> FAIL all 4 steps
        st0, _, raw0 = self._req(
            "POST",
            "/api/mesh-lab/grade",
            body={
                "scenario": "p3_mesh_ax3000s_ap",
                "lab_id": "LAB_AX3000S_07",
                "grading_mode": "4step",
                "workspace": {"nodes": [ont, ap], "links": []},
            },
        )
        self.assertEqual(st0, 200)
        g0 = json.loads(raw0.decode("utf-8"))
        self.assertFalse(g0["passed"])
        rules0 = {r["id"]: r["passed"] for r in g0["rules"]}
        self.assertFalse(rules0["step1_mesh_mode"])
        self.assertFalse(rules0["step2_ont_pppoe_wifi"])
        self.assertFalse(rules0["step3_wiring"])
        self.assertFalse(rules0["step4_mesh_topology"])

        # Configure ONT AX3000S (Mesh Controller + PPPoE + 2.4G & 5G Wi-Fi); leave AP AX3000S untouched (Method A)
        st_post, _, _ = self._req(
            "POST",
            "/mesh-node/node-1/sim_ax3000s/api/sim-state",
            body={
                "_webgui_touched": True,
                "mesh": {"enable": 1, "role": "Controller", "meshroleexchange": 1, "saved": True},
                "wan": {"proto": "pppoe", "networktype": "pppoe", "userName": "sgfdl-123456-789", "uPsd": "d123456"},
                "radios": [
                    {"band": "2.4G", "ssid": "FPT Telecom", "password": "fpt12345", "enable": 1},
                    {"band": "5G", "ssid": "FPT Telecom", "password": "fpt12345", "enable": 1},
                ],
            },
        )
        self.assertEqual(st_post, 200)

        lan_link = {
            "id": "link_lan1_lan1",
            "srcId": "node-1",
            "srcPort": "LAN1_1GE",
            "tgtId": "node-2",
            "tgtPort": "LAN1_1GE",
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
                "links": [lan_link],
            },
        )
        self.assertEqual(st_sync, 200)
        sync_res = json.loads(raw_sync.decode("utf-8"))["adapter_sync"]
        self.assertEqual(sync_res["sync_modes"].get("node-2"), "ap_mesh")
        ap_synced = sync_res["node_configs"]["node-2"]
        self.assertEqual(ap_synced["meshRole"], "Agent")
        self.assertEqual(ap_synced["ssid"], "FPT Telecom")
        self.assertEqual(ap_synced["ssid5g"], "FPT Telecom")
        self.assertEqual(ap_synced["password"], "fpt12345")
        self.assertEqual(ap_synced["lanIp"], "192.168.1.200")

        # Verify grading passes 4/4 (ĐẠT)
        st_grade, _, raw_grade = self._req(
            "POST",
            "/api/mesh-lab/grade",
            body={
                "scenario": "p3_mesh_ax3000s_ap",
                "lab_id": "LAB_AX3000S_07",
                "grading_mode": "4step",
                "workspace": {"nodes": [ont, ap], "links": [lan_link]},
            },
        )
        self.assertEqual(st_grade, 200)
        g_pass = json.loads(raw_grade.decode("utf-8"))
        self.assertTrue(g_pass["passed"], f"Expected ĐẠT, got: {g_pass}")
        self.assertEqual(g_pass["status_label"], "ĐẠT")
        self.assertEqual(g_pass["passed_rules"], 4)

        # Verify ONT AX3000S state now lists AP AX3000S in mesh topology
        st_ont, _, raw_ont = self._req("GET", "/mesh-node/node-1/sim_ax3000s/api/sim-state")
        self.assertEqual(st_ont, 200)
        ont_state = json.loads(raw_ont.decode("utf-8"))
        mesh_nodes = (ont_state.get("mesh") or {}).get("nodes") or []
        self.assertTrue(any(n.get("model") == "AP AX3000S" and n.get("role") == "Agent" for n in mesh_nodes))

    def test_03_negative_cases_wrong_wan_port_wrong_pair_and_missing_5g(self):
        ont = self._make_ont("node-1")
        ap = self._make_ap("node-2")
        self._req("POST", "/api/mesh-lab/reset", body={"nodes": [ont, ap]})

        # Save ONT Controller + PPPoE + ONLY 2.4G Wi-Fi (5G empty)
        self._req(
            "POST",
            "/mesh-node/node-1/sim_ax3000s/api/sim-state",
            body={
                "_webgui_touched": True,
                "mesh": {"enable": 1, "role": "Controller", "meshroleexchange": 1, "saved": True},
                "wan": {"proto": "pppoe", "networktype": "pppoe", "userName": "sgfdl-123456-789", "uPsd": "d123456"},
                "radios": [
                    {"band": "2.4G", "ssid": "FPT Telecom", "password": "fpt12345", "enable": 1},
                    {"band": "5G", "ssid": "", "password": "", "enable": 1},
                ],
            },
        )
        # Wrong port: LAN1 -> WAN_1GE on AP AX3000S
        wrong_wan_link = {
            "id": "link_lan1_wan",
            "srcId": "node-1",
            "srcPort": "LAN1_1GE",
            "tgtId": "node-2",
            "tgtPort": "WAN_1GE",
            "cableType": "ETH_CAT6A",
            "speedMbps": 1000,
        }
        st1, _, raw1 = self._req(
            "POST",
            "/api/mesh-lab/grade",
            body={
                "scenario": "p3_mesh_ax3000s_ap",
                "lab_id": "LAB_AX3000S_07",
                "grading_mode": "4step",
                "workspace": {"nodes": [ont, ap], "links": [wrong_wan_link]},
            },
        )
        self.assertEqual(st1, 200)
        g1 = json.loads(raw1.decode("utf-8"))
        rules1 = {r["id"]: r["passed"] for r in g1["rules"]}
        self.assertFalse(rules1["step2_ont_pppoe_wifi"])
        self.assertFalse(rules1["step3_wiring"])
        self.assertFalse(rules1["step4_mesh_topology"])

        # Wrong device pair (dragging AX3000CV2 instead of AP AX3000S for LAB_AX3000S_08)
        wrong_ap = {
            "id": "node-2",
            "catalogKey": "ax3000c",
            "simId": "sim_ax3000c",
            "name": "AP_AX3000CV2",
            "model": "AX3000CV2",
            "category": "ap",
            "role": "slave",
        }
        st2, _, raw2 = self._req(
            "POST",
            "/api/mesh-lab/grade",
            body={
                "scenario": "p3_mesh_ax3000s_ap",
                "lab_id": "LAB_AX3000S_07",
                "grading_mode": "4step",
                "workspace": {"nodes": [ont, wrong_ap], "links": []},
            },
        )
        self.assertEqual(st2, 200)
        g2 = json.loads(raw2.decode("utf-8"))
        self.assertFalse(g2["device_pair_valid"])
        self.assertFalse(g2["passed"])

    def test_04_mesh_node_ui_navigation_helpers(self):
        st_ont_app, _, ont_app = self._req("GET", "/mesh-node/node-1/sim_ax3000s/app.html")
        self.assertEqual(st_ont_app, 200)
        ont_app_txt = ont_app.decode("utf-8", errors="ignore")
        self.assertIn("parseAdminSegs", ont_app_txt)
        self.assertIn("sk_gateway.js?v=74c969b80060ebf0", ont_app_txt)
        self.assertNotIn("pathname.split(\"/\")[4]", ont_app_txt)

        st_ont_gw, _, ont_gw = self._req(
            "GET",
            "/mesh-node/node-1/sim_ax3000s/luci-static/resources/sk_gateway.js?v=74c969b80060ebf0",
        )
        self.assertEqual(st_ont_gw, 200)
        self.assertIn(b"_skSplitAdmin", ont_gw)

        st_ap_gw, _, ap_gw = self._req(
            "GET",
            "/mesh-node/node-2/sim_ax3000s_ap/luci-static/resources/sk_gateway.js?v=14f1f06bbebae7ca",
        )
        self.assertEqual(st_ap_gw, 200)
        self.assertIn(b"_skSplitAdmin", ap_gw)
        self.assertIn(b"_skBasePrefix", ap_gw)


if __name__ == "__main__":
    unittest.main()
