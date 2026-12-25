import http.client
import json
import re
import threading
import unittest
from http.server import ThreadingHTTPServer

import run_all
from tests.mesh_test_helpers import IsolatedMeshWorkspaceMixin


class TestMeshAx3000SAx3000Cv2(IsolatedMeshWorkspaceMixin, unittest.TestCase):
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

    def _req(self, method, path, body=None, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        hdrs = {
            "X-Mock-User-Role": "DEV",
            "X-KTV-Session-ID": "ktv_ax3000s_cv2_test",
            "Cookie": "ktv_client_id=ktv_ax3000s_cv2_test",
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

    def _ubus_call(self, node_id, obj, fn, params=None):
        login_payload = {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "call",
            "params": ["00000000000000000000000000000000", "session", "login", {"username": "admin", "password": "admin"}],
        }
        st, _, data = self._req("POST", f"/mesh-node/{node_id}/sim_ax3000c/ubus", login_payload)
        self.assertEqual(st, 200)
        res = json.loads(data.decode("utf-8"))
        result = res.get("result") or []
        sid = result[1]["ubus_rpc_session"] if (len(result) > 1 and isinstance(result[1], dict) and result[1].get("ubus_rpc_session")) else "00000000000000000000000000000001"

        call_payload = {
            "jsonrpc": "2.0",
            "id": 2,
            "method": "call",
            "params": [sid, obj, fn, params or {}],
        }
        st2, _, data2 = self._req("POST", f"/mesh-node/{node_id}/sim_ax3000c/ubus", call_payload)
        self.assertEqual(st2, 200)
        res2 = json.loads(data2.decode("utf-8"))
        result2 = res2.get("result") or []
        self.assertEqual(result2[0], 0, f"ubus {obj}.{fn} error: {res2}")
        return result2[1] if len(result2) > 1 else {}

    def _make_ont_node(self, node_id, name="ONT_AX3000S", ip="192.168.1.1", mac="AC:9E:17:10:20:30"):
        return {
            "id": node_id,
            "catalogKey": "ax3000s",
            "simId": "sim_ax3000s",
            "name": name,
            "model": "AX3000S",
            "category": "gateway",
            "role": "master",
            "ip": ip,
            "mac": mac,
            "power": True,
            "firmwareConfig": {
                "ssid": "FPT_AX3000S_2G",
                "ssid5g": "FPT_AX3000S_5G",
                "password": "Password2G123",
                "password5g": "Password5G123",
                "security": "WPA2-PSK",
                "security2g": "WPA2-PSK",
                "security5g": "WPA2-PSK",
                "lanIp": ip,
                "meshRole": "Controller",
                "meshEnabled": True,
            },
        }

    def _make_ap_node(self, node_id, name="AP_AX3000C", ip="192.168.1.200", mac="5C:1A:6F:C3:A2:61"):
        return {
            "id": node_id,
            "catalogKey": "ax3000c",
            "simId": "sim_ax3000c",
            "name": name,
            "model": "AX3000C",
            "category": "ap",
            "role": "slave",
            "ip": ip,
            "mac": mac,
            "power": True,
            "firmwareConfig": {
                "ssid": "AP-Default-2G",
                "ssid5g": "AP-Default-5G",
                "password": "APPassword",
                "password5g": "APPassword",
                "lanIp": ip,
                "meshRole": "Agent",
                "opMode": "ap",
            },
        }

    def test_1_lan_mesh_connection_and_ip_assignment(self):
        """When AX3000S is wired LAN-to-LAN with AX3000C V2, AX3000C V2 becomes Mesh Agent (192.168.1.200)."""
        ont = self._make_ont_node("ont_s1")
        ap = self._make_ap_node("ap_c1")
        link = {
            "id": "link_lan_lan_1",
            "srcId": "ont_s1",
            "srcPort": "LAN1",
            "tgtId": "ap_c1",
            "tgtPort": "LAN1_1GE",
            "cableType": "ETH_CAT6A",
            "speedMbps": 1000,
        }
        st, _, data = self._req(
            "POST",
            "/api/mesh-lab/sync-topology",
            body={"nodes": [ont, ap], "links": [link], "action": "sync"},
        )
        self.assertEqual(st, 200)
        res = json.loads(data.decode("utf-8"))
        sync_res = res.get("adapter_sync", {})
        configs = sync_res.get("node_configs", {})
        self.assertEqual(sync_res.get("sync_modes", {}).get("ap_c1"), "ap_mesh")
        self.assertEqual(configs.get("ont_s1", {}).get("lanIp"), "192.168.1.1")
        self.assertEqual(configs.get("ont_s1", {}).get("meshRole"), "Controller")
        self.assertEqual(configs.get("ap_c1", {}).get("lanIp"), "192.168.1.200")
        self.assertEqual(configs.get("ap_c1", {}).get("gatewayIp"), "192.168.1.1")
        self.assertEqual(configs.get("ap_c1", {}).get("meshRole"), "Agent")

    def test_2_wifi_ssid_and_password_sync(self):
        """Wi-Fi credentials from AX3000S (2.4G & 5G) propagate directly to AX3000C V2."""
        ont = self._make_ont_node("ont_s2")
        ap = self._make_ap_node("ap_c2")
        link = {
            "id": "link_lan_lan_2",
            "srcId": "ont_s2",
            "srcPort": "LAN1",
            "tgtId": "ap_c2",
            "tgtPort": "LAN1_1GE",
            "cableType": "ETH_CAT6A",
            "speedMbps": 1000,
        }
        st, _, _ = self._req(
            "POST",
            "/api/mesh-lab/sync-topology",
            body={"nodes": [ont, ap], "links": [link], "action": "sync"},
        )
        self.assertEqual(st, 200)

        # Query AX3000C V2 Wi-Fi config via ubus
        wifi_res = self._ubus_call("ap_c2", "data_repo.weboui", "wifi_get")
        host_2g = wifi_res.get("host", {}).get("2G", {})
        host_5g = wifi_res.get("host", {}).get("5G", {})

        self.assertEqual(host_2g.get("ssid"), "FPT_AX3000S_2G")
        self.assertEqual(host_2g.get("key"), "Password2G123")
        self.assertEqual(host_5g.get("ssid"), "FPT_AX3000S_5G")
        self.assertEqual(host_5g.get("key"), "Password5G123")

    def test_3_easymesh_topology_on_both_devices(self):
        """EasyMesh topology structures on both AX3000S and AX3000C V2 reflect Controller-Agent relationship."""
        ont = self._make_ont_node("ont_s3")
        ap = self._make_ap_node("ap_c3")
        link = {
            "id": "link_lan_lan_3",
            "srcId": "ont_s3",
            "srcPort": "LAN2",
            "tgtId": "ap_c3",
            "tgtPort": "LAN1_1GE",
            "cableType": "ETH_CAT6A",
            "speedMbps": 1000,
        }
        st, _, _ = self._req(
            "POST",
            "/api/mesh-lab/sync-topology",
            body={"nodes": [ont, ap], "links": [link], "action": "sync"},
        )
        self.assertEqual(st, 200)

        # 1. On AX3000C V2: Check network topology via ubus
        topo_res = self._ubus_call("ap_c3", "network", "topology")
        self.assertTrue(isinstance(topo_res, dict))
        # Master node should exist with MAC matching AX3000S
        master_entry = next((v for v in topo_res.values() if isinstance(v, dict) and "backhaul" not in v), None)
        self.assertIsNotNone(master_entry, "No Controller entry found in AX3000C V2 topology")
        self.assertEqual(master_entry.get("ip"), "192.168.1.1")
        self.assertEqual(master_entry.get("hostname"), "ONT_AX3000S")

        # Slave/Agent entry in AX3000C V2
        agent_entry = next((v for v in topo_res.values() if isinstance(v, dict) and "backhaul" in v), None)
        self.assertIsNotNone(agent_entry, "No Agent entry found in AX3000C V2 topology")
        self.assertEqual(agent_entry.get("ip"), "192.168.1.200")
        bh = agent_entry.get("backhaul", {})
        self.assertEqual(bh.get("connect_method"), "eth1.5")
        self.assertEqual(bh.get("mac"), "AC:9E:17:10:20:30")

        # 2. On AX3000S: Check simulated state
        st_s, _, data_s = self._req("GET", "/mesh-node/ont_s3/sim_ax3000s/api/sim-state")
        self.assertEqual(st_s, 200)
        s_state = json.loads(data_s.decode("utf-8"))
        mesh_info = s_state.get("mesh", {})
        self.assertEqual(mesh_info.get("role"), "Controller")
        self.assertEqual(len(mesh_info.get("nodes", [])), 1)
        self.assertEqual(mesh_info["nodes"][0].get("ip"), "192.168.1.200")

    def test_4_live_web_gui_save_and_sync(self):
        """Saving Wi-Fi in AX3000S Web GUI dynamically synchronizes new SSID to AX3000C V2."""
        ont = self._make_ont_node("ont_s4")
        ap = self._make_ap_node("ap_c4")
        link = {
            "id": "link_lan_lan_4",
            "srcId": "ont_s4",
            "srcPort": "LAN1",
            "tgtId": "ap_c4",
            "tgtPort": "LAN1_1GE",
            "cableType": "ETH_CAT6A",
            "speedMbps": 1000,
        }
        st, _, _ = self._req(
            "POST",
            "/api/mesh-lab/sync-topology",
            body={"nodes": [ont, ap], "links": [link], "action": "sync"},
        )
        self.assertEqual(st, 200)

        # Simulate KTV saving new Wi-Fi credentials in AX3000S Web GUI
        new_radios = [
            {"band": "2.4G", "ssid": "FPT_Sky_Mesh_2G", "password": "SecretPass2G", "enable": 1},
            {"band": "5G", "ssid": "FPT_Sky_Mesh_5G", "password": "SecretPass5G", "enable": 1},
        ]
        st_put, _, _ = self._req(
            "POST",
            "/mesh-node/ont_s4/sim_ax3000s/api/sim-state",
            body={"radios": new_radios},
        )
        self.assertEqual(st_put, 200)

        # Trigger sync-topology with prefer_backend_source
        st_sync, _, _ = self._req(
            "POST",
            "/api/mesh-lab/sync-topology",
            body={
                "nodes": [ont, ap],
                "links": [link],
                "source_node_id": "ont_s4",
                "prefer_backend_source": True,
                "action": "sync",
            },
        )
        self.assertEqual(st_sync, 200)

        # Verify AX3000C V2 received the new live credentials
        wifi_res = self._ubus_call("ap_c4", "data_repo.weboui", "wifi_get")
        host_2g = wifi_res.get("host", {}).get("2G", {})
        host_5g = wifi_res.get("host", {}).get("5G", {})
        self.assertEqual(host_2g.get("ssid"), "FPT_Sky_Mesh_2G")
        self.assertEqual(host_2g.get("key"), "SecretPass2G")
        self.assertEqual(host_5g.get("ssid"), "FPT_Sky_Mesh_5G")
        self.assertEqual(host_5g.get("key"), "SecretPass5G")

    def test_5_wan_port_fallback_router_mode(self):
        """Plugging cable into AX3000C V2's WAN port falls back to Router mode (not Mesh Agent)."""
        ont = self._make_ont_node("ont_s5")
        ap = self._make_ap_node("ap_c5")
        link_wan = {
            "id": "link_lan_wan_5",
            "srcId": "ont_s5",
            "srcPort": "LAN1",
            "tgtId": "ap_c5",
            "tgtPort": "WAN",
            "cableType": "ETH_CAT6A",
            "speedMbps": 1000,
        }
        st, _, data = self._req(
            "POST",
            "/api/mesh-lab/sync-topology",
            body={"nodes": [ont, ap], "links": [link_wan], "action": "sync"},
        )
        self.assertEqual(st, 200)
        res = json.loads(data.decode("utf-8"))
        sync_res = res.get("adapter_sync", {})
        configs = sync_res.get("node_configs", {})
        self.assertEqual(sync_res.get("sync_modes", {}).get("ap_c5"), "router_wan")
        ap_cfg = configs.get("ap_c5", {})
        self.assertTrue(ap_cfg.get("wanIp", "").startswith("192.168.1."))
        self.assertEqual(ap_cfg.get("wanGateway"), "192.168.1.1")

    def test_6_separate_5g_configuration_sync(self):
        """When only 5G Wi-Fi is modified on AX3000S, AX3000C V2 updates its 5G SSID without affecting 2.4G."""
        ont = self._make_ont_node("ont_s6")
        ap = self._make_ap_node("ap_c6")
        link = {
            "id": "link_lan_lan_6",
            "srcId": "ont_s6",
            "srcPort": "LAN1",
            "tgtId": "ap_c6",
            "tgtPort": "LAN1_1GE",
            "cableType": "ETH_CAT6A",
            "speedMbps": 1000,
        }
        st, _, _ = self._req(
            "POST",
            "/api/mesh-lab/sync-topology",
            body={"nodes": [ont, ap], "links": [link], "action": "sync"},
        )
        self.assertEqual(st, 200)

        # Update AX3000S state with separate 5G configuration
        # Keep 2.4G as FPT_AX3000S_2G, change 5G to FPT_AX3000S_5G_FAST
        new_radios = [
            {"band": "2.4G", "ssid": "FPT_AX3000S_2G", "password": "Password2G123", "enable": 1},
            {"band": "5G", "ssid": "FPT_AX3000S_5G_FAST", "password": "FastPassword5G99", "enable": 1},
        ]
        st_put, _, _ = self._req(
            "POST",
            "/mesh-node/ont_s6/sim_ax3000s/api/sim-state",
            body={"radios": new_radios},
        )
        self.assertEqual(st_put, 200)

        # Trigger sync-topology
        st_sync, _, _ = self._req(
            "POST",
            "/api/mesh-lab/sync-topology",
            body={
                "nodes": [ont, ap],
                "links": [link],
                "source_node_id": "ont_s6",
                "prefer_backend_source": True,
                "action": "sync",
            },
        )
        self.assertEqual(st_sync, 200)

        # Verify AX3000C V2 received distinct 2.4G and 5G configurations
        wifi_res = self._ubus_call("ap_c6", "data_repo.weboui", "wifi_get")
        host_2g = wifi_res.get("host", {}).get("2G", {})
        host_5g = wifi_res.get("host", {}).get("5G", {})
        self.assertEqual(host_2g.get("ssid"), "FPT_AX3000S_2G")
        self.assertEqual(host_2g.get("key"), "Password2G123")
        self.assertEqual(host_5g.get("ssid"), "FPT_AX3000S_5G_FAST")
        self.assertEqual(host_5g.get("key"), "FastPassword5G99")

    def test_7_portal_4step_grading_full_flow_for_lab_ax3000s_07(self):
        """End-to-end 4-step Portal grading for LAB_AX3000S_07 enforces Mesh Controller, PPPoE, both 2.4G & 5G Wi-Fi, and LAN-LAN wiring."""
        ont = {
            "id": "node-1",
            "catalogKey": "ax3000s",
            "simId": "sim_ax3000s",
            "name": "AX3000S_1",
            "model": "AX3000S",
            "category": "gateway",
            "role": "master",
            "ip": "192.168.1.1",
            "mac": "AC:9E:17:10:20:30",
            "power": True,
            "requireExplicitMeshMode": True,
            "firmwareConfig": {"requireExplicitMeshMode": True, "hasKtvCustomConfig": False},
        }
        ap = {
            "id": "node-2",
            "catalogKey": "ax3000s_ap",
            "simId": "sim_ax3000s_ap",
            "name": "AP_AX3000S",
            "model": "AP AX3000S",
            "category": "ap",
            "role": "slave",
            "ip": "192.168.1.200",
            "mac": "94:87:E0:30:00:A5",
            "power": True,
            "firmwareConfig": {},
        }

        self._req("POST", "/api/mesh-lab/reset", body={"nodes": [ont, ap]})
        # 1. Before any Web GUI configuration or wiring -> all 4 steps fail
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

        # 2. Save Mesh Controller + WAN PPPoE + ONLY 2.4G Wi-Fi (5G still empty) -> Step 1 passes, Step 2 MUST fail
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
        _, _, raw1 = self._req(
            "POST",
            "/api/mesh-lab/grade",
            body={
                "scenario": "p3_mesh_ax3000s_ap",
                "lab_id": "LAB_AX3000S_07",
                "grading_mode": "4step",
                "workspace": {"nodes": [ont, ap], "links": []},
            },
        )
        g1 = json.loads(raw1.decode("utf-8"))
        rules1 = {r["id"]: r["passed"] for r in g1["rules"]}
        self.assertTrue(rules1["step1_mesh_mode"])
        self.assertFalse(rules1["step2_ont_pppoe_wifi"], "Must fail Step 2 when 5G SSID/Password is still unconfigured")

        # 3. Also configure 5G Wi-Fi + wire LAN1 -> LAN1 -> ALL 4 steps PASS!
        self._req(
            "POST",
            "/mesh-node/node-1/sim_ax3000s/api/sim-state",
            body={
                "_webgui_touched": True,
                "radios": [
                    {"band": "2.4G", "ssid": "FPT Telecom", "password": "fpt12345", "enable": 1},
                    {"band": "5G", "ssid": "FPT Telecom", "password": "fpt12345", "enable": 1},
                ],
            },
        )
        lan_link = {
            "id": "link_lan1_lan1",
            "srcId": "node-1",
            "srcPort": "LAN1_1GE",
            "tgtId": "node-2",
            "tgtPort": "LAN1_1GE",
            "cableType": "ETH_CAT6A",
            "speedMbps": 1000,
        }
        _, _, raw2 = self._req(
            "POST",
            "/api/mesh-lab/grade",
            body={
                "scenario": "p3_mesh_ax3000s_ap",
                "lab_id": "LAB_AX3000S_07",
                "grading_mode": "4step",
                "workspace": {"nodes": [ont, ap], "links": [lan_link]},
            },
        )
        g2 = json.loads(raw2.decode("utf-8"))
        self.assertTrue(g2["passed"], f"Expected full 4-step pass, got: {g2}")
        self.assertEqual(g2["status_label"], "ĐẠT")
        self.assertEqual(g2["passed_rules"], 4)

    def test_8_ax3000s_html_rehydration_and_cachebust_contract(self):
        """Reopening AX3000S iframe injects persisted Mesh/WAN/Wi-Fi state right before cache-busted backend.js, and wiring syncs Agent nodes."""
        st_html0, _, raw_html0 = self._req("GET", "/mesh-node/node-1/sim_ax3000s/app.html")
        self.assertEqual(st_html0, 200)
        html0 = raw_html0.decode("utf-8")
        self.assertRegex(
            html0,
            r'(?s)<script data-ax3000s-py="1">window\.__AX3000S_INIT_STATE=.*?<script src="sim/backend\.js\?v=[0-9a-f]{16}">',
            msg="app.html must inject __AX3000S_INIT_STATE immediately before cache-busted sim/backend.js",
        )

        # Save Mesh Controller + WAN PPPoE + Wi-Fi on AX3000S
        st_post, _, _ = self._req(
            "POST",
            "/mesh-node/node-1/sim_ax3000s/api/sim-state",
            body={
                "_webgui_touched": True,
                "mesh": {"enable": 1, "role": "Controller", "meshroleexchange": 1, "saved": True},
                "wan": {"proto": "pppoe", "networktype": "pppoe", "pppoename": "sgfdl-123456-789", "pppoepwd": "d123456"},
                "radios": [
                    {"band": "2.4G", "ssid": "FPT Telecom", "password": "fpt12345", "enable": 1},
                    {"band": "5G", "ssid": "FPT Telecom", "password": "fpt12345", "enable": 1},
                ],
            },
        )
        self.assertEqual(st_post, 200)

        # Plug LAN1 -> LAN1 cable between AX3000S and AX3000CV2 and sync topology
        ont = self._make_ont_node("node-1")
        ap = self._make_ap_node("node-2")
        link = {
            "id": "link_lan1_lan1",
            "srcId": "node-1",
            "srcPort": "LAN1_1GE",
            "tgtId": "node-2",
            "tgtPort": "LAN1_1GE",
            "cableType": "ETH_CAT6A",
            "speedMbps": 1000,
        }
        st_sync, _, _ = self._req(
            "POST",
            "/api/mesh-lab/sync-topology",
            body={
                "nodes": [ont, ap],
                "links": [link],
                "source_node_id": "node-1",
                "prefer_backend_source": True,
                "action": "sync",
            },
        )
        self.assertEqual(st_sync, 200)

        # Reopen AX3000S app.html and confirm __AX3000S_INIT_STATE carries saved Mesh/WAN + synced Agent node
        st_html1, _, raw_html1 = self._req("GET", "/mesh-node/node-1/sim_ax3000s/app.html")
        self.assertEqual(st_html1, 200)
        html1 = raw_html1.decode("utf-8")
        m = re.search(r"window\.__AX3000S_INIT_STATE=(\{.*?\});</script>", html1)
        self.assertIsNotNone(m, "Injected __AX3000S_INIT_STATE JSON missing after reopening app.html")
        init_state = json.loads(m.group(1))
        self.assertEqual(init_state["mesh"].get("enable"), 1)
        self.assertEqual(init_state["mesh"].get("role"), "Controller")
        self.assertEqual(init_state["wan"].get("pppoename"), "sgfdl-123456-789")
        self.assertEqual(len(init_state["mesh"].get("nodes", [])), 1)
        self.assertEqual(init_state["mesh"]["nodes"][0].get("ip"), "192.168.1.200")


if __name__ == "__main__":
    unittest.main()
