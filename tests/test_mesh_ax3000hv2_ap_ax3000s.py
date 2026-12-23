import http.client
import json
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path

import run_all
from tests.mesh_test_helpers import IsolatedMeshWorkspaceMixin


class TestMeshAx3000Hv2ApAx3000s(IsolatedMeshWorkspaceMixin, unittest.TestCase):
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

    def _req(self, method, path, body=None, headers=None, session_id="ktv_hv2_bai8_test"):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        hdrs = {
            "X-Mock-User-Role": "DEV",
            "X-KTV-Session-ID": session_id,
            "Cookie": f"ktv_client_id={session_id}",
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

    @staticmethod
    def _make_ont(node_id="node-1"):
        return {
            "id": node_id,
            "catalogKey": "ax3000hv2",
            "simId": "sim_ax3000hv2",
            "name": "ONT_AX3000HV2",
            "model": "AX3000HV2",
            "category": "gateway",
            "role": "master",
            "ip": "192.168.1.1",
            "mac": "20:BE:B4:0B:16:91",
            "power": True,
            "requireExplicitMeshMode": True,
            "firmwareConfig": {"requireExplicitMeshMode": True},
        }

    @staticmethod
    def _make_ap(node_id="node-2", explicit=True):
        return {
            "id": node_id,
            "catalogKey": "ax3000s_ap",
            "simId": "sim_ax3000s_ap",
            "name": "AP_AX3000S",
            "model": "AX3000S",
            "category": "ap",
            "role": "slave",
            "meshRole": "Agent",
            "ip": "192.168.1.200",
            "mac": "70:5A:6F:11:22:33",
            "power": True,
            "requireExplicitMeshMode": explicit,
            "firmwareConfig": {"lanIp": "192.168.1.200", "requireExplicitMeshMode": explicit},
        }

    @staticmethod
    def _lan_link(src="node-1", src_port="LAN1", tgt="node-2", tgt_port="LAN1_1GE"):
        return {
            "id": "link_lan1_lan1",
            "srcId": src,
            "srcPort": src_port,
            "tgtId": tgt,
            "tgtPort": tgt_port,
            "cableType": "ETH_CAT6A",
            "speedMbps": 1000,
        }

    def _provision_valid_ont(self, session_id):
        for ep, form_body in (
            (
                "/mesh-node/node-1/sim_ax3000hv2/cgi-bin/mesh_basic_setting.asp",
                "SaveAll_Flag=1&Save_Flag=1&mesh_active=1&mesh_Role=1",
            ),
            (
                "/mesh-node/node-1/sim_ax3000hv2/cgi-bin/home_wan.asp",
                "Username=sgfdl-210208-218&Password=fpt12345&pppUserName=sgfdl-210208-218&pppPassword=fpt12345",
            ),
            (
                "/mesh-node/node-1/sim_ax3000hv2/cgi-bin/wifi_basic.asp",
                "ESSID=FPT+Telecom&PreSharedKey=fpt12345&ESSID_5g=FPT+Telecom&PreSharedKey_5g=fpt12345",
            ),
        ):
            st, _, raw = self._req(
                "POST",
                ep,
                body=form_body,
                headers={"Content-Type": "application/x-www-form-urlencoded"},
                session_id=session_id,
            )
            self.assertIn(st, (200, 302), f"Failed provisioning ONT AX3000HV2 {ep}: {raw}")

    def _set_ap_ax3000s_explicit_agent(self, session_id):
        st_l, hdr_l, _ = self._req(
            "POST",
            "/mesh-node/node-2/sim_ax3000s_ap/cgi-bin/luci",
            body="luci_username=admin&luci_password=admin",
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            session_id=session_id,
        )
        self.assertIn(st_l, (200, 302))
        st_u, _, raw_u = self._req(
            "POST",
            "/mesh-node/node-2/sim_ax3000s_ap/ubus",
            body={
                "jsonrpc": "2.0",
                "id": 1,
                "method": "call",
                "params": [
                    "00000000000000000000000000000000",
                    "rtweb.mesh",
                    "wlanMeshSet",
                    {"enable": 1, "role": 2, "meshroleexchange": 1, "rssi_threshhold": -70},
                ],
            },
            session_id=session_id,
        )
        self.assertEqual(st_u, 200, f"wlanMeshSet failed: {raw_u}")

    def test_01_diagram_asset_migration_and_missions(self):
        st_img, _, img = self._req("GET", "/assets/mesh_ax3000hv2_ap_ax3000s_diagram.jpg")
        self.assertEqual(st_img, 200)
        self.assertTrue(img.startswith(b"\xff\xd8\xff"), "Diagram must be a valid JPEG image")

        mig = Path(__file__).resolve().parents[1] / "api/migrations/085_activate_ax3000hv2_ap_ax3000s_mesh_lab.sql"
        self.assertTrue(mig.exists(), "Migration 085 must exist")
        mig_sql = mig.read_text(encoding="utf-8")
        self.assertIn("LAB_AX3000HV2_08", mig_sql)
        self.assertIn("DEV_AX3000HV2", mig_sql)

        st_m, _, raw_m = self._req(
            "GET",
            "/api/mesh-lab/missions?scenario=p3_mesh_ax3000hv2_ap&lab_id=LAB_AX3000HV2_08&grading_mode=4step",
        )
        self.assertEqual(st_m, 200)
        m = json.loads(raw_m.decode("utf-8"))
        self.assertEqual(m["scenario"]["lab_id"], "LAB_AX3000HV2_08")
        self.assertEqual(m["scenario"]["id"], "p3_mesh_ax3000hv2_ap")
        self.assertEqual(len(m["missions"]), 4)

    def test_02_method_b_blocks_auto_ap_until_explicit_agent_then_passes(self):
        sid = "ktv_hv2_bai8_method_b"
        ont = self._make_ont("node-1")
        ap = self._make_ap("node-2", explicit=True)
        link = self._lan_link()
        self._req("POST", "/api/mesh-lab/reset", body={"nodes": [ont, ap]}, session_id=sid)

        self._provision_valid_ont(sid)

        # Before editing AP AX3000S (stays factory Auto), even with LAN 1 <-> LAN 1 wired:
        # grading MUST reject step1 & step4 and Wi-Fi MUST NOT sync onto AP AX3000S
        st_g1, _, raw_g1 = self._req(
            "POST",
            "/api/mesh-lab/grade",
            body={
                "scenario": "p3_mesh_ax3000hv2_ap",
                "lab_id": "LAB_AX3000HV2_08",
                "grading_mode": "4step",
                "workspace": {"nodes": [ont, ap], "links": [link]},
            },
            session_id=sid,
        )
        self.assertEqual(st_g1, 200)
        g1 = json.loads(raw_g1.decode("utf-8"))
        self.assertFalse(g1["passed"], f"Should NOT pass while AP AX3000S is Auto: {g1}")
        self.assertFalse(g1["secondary_mesh_explicit_agent"])
        rules1 = {r["id"]: r for r in g1["rules"]}
        self.assertFalse(rules1["step1_mesh_mode"]["passed"])
        self.assertTrue(rules1["step2_ont_pppoe_wifi"]["passed"], f"Step 2 should pass: {rules1['step2_ont_pppoe_wifi']}")
        self.assertTrue(rules1["step3_wiring"]["passed"])
        self.assertFalse(rules1["step4_mesh_topology"]["passed"])

        st_ap_pre, _, raw_ap_pre = self._req(
            "GET",
            "/api/mesh-lab/node-config?node_id=node-2&sim_id=sim_ax3000s_ap",
            session_id=sid,
        )
        self.assertEqual(st_ap_pre, 200)
        cfg_pre = json.loads(raw_ap_pre.decode("utf-8"))["config"]
        self.assertFalse(cfg_pre["meshExplicitAgent"])
        self.assertEqual(cfg_pre["meshRoleRaw"], "Auto")
        self.assertNotEqual(cfg_pre["ssid"], "FPT Telecom")

        # Now KTV manually switches AP AX3000S Role from Auto to Agent via Web GUI (UBUS wlanMeshSet)
        self._set_ap_ax3000s_explicit_agent(sid)

        st_g2, _, raw_g2 = self._req(
            "POST",
            "/api/mesh-lab/grade",
            body={
                "scenario": "p3_mesh_ax3000hv2_ap",
                "lab_id": "LAB_AX3000HV2_08",
                "grading_mode": "4step",
                "workspace": {"nodes": [ont, ap], "links": [link]},
            },
            session_id=sid,
        )
        self.assertEqual(st_g2, 200)
        g2 = json.loads(raw_g2.decode("utf-8"))
        self.assertTrue(g2["passed"], f"Expected ĐẠT after explicit Agent save: {g2}")
        self.assertEqual(g2["status_label"], "ĐẠT")
        self.assertEqual(g2["passed_rules"], 4)
        self.assertTrue(g2["secondary_mesh_explicit_agent"])

        # Verify AP AX3000S synced Wi-Fi & role
        st_ap_post, _, raw_ap_post = self._req(
            "GET",
            "/api/mesh-lab/node-config?node_id=node-2&sim_id=sim_ax3000s_ap",
            session_id=sid,
        )
        self.assertEqual(st_ap_post, 200)
        cfg_post = json.loads(raw_ap_post.decode("utf-8"))["config"]
        self.assertTrue(cfg_post["meshExplicitAgent"])
        self.assertEqual(cfg_post["meshRoleRaw"], "Agent")
        self.assertEqual(cfg_post["ssid"], "FPT Telecom")

        # Verify ONT AX3000HV2 mesh_topo.asp shows AP_AX3000S
        st_topo, _, raw_topo = self._req(
            "GET",
            "/mesh-node/node-1/sim_ax3000hv2/cgi-bin/mesh_topo.asp",
            session_id=sid,
        )
        self.assertEqual(st_topo, 200)
        topo_html = raw_topo.decode("utf-8", errors="ignore")
        self.assertIn("AP_AX3000S", topo_html)

    def test_03_wrong_wan_port_fails_even_with_explicit_agent(self):
        sid = "ktv_hv2_bai8_wrong_wan"
        ont = self._make_ont("node-1")
        ap = self._make_ap("node-2", explicit=True)
        wrong_link = self._lan_link(src="node-1", src_port="LAN1", tgt="node-2", tgt_port="WAN_1GE")
        self._req("POST", "/api/mesh-lab/reset", body={"nodes": [ont, ap]}, session_id=sid)
        self._provision_valid_ont(sid)
        self._set_ap_ax3000s_explicit_agent(sid)

        st, _, raw = self._req(
            "POST",
            "/api/mesh-lab/grade",
            body={
                "scenario": "p3_mesh_ax3000hv2_ap",
                "lab_id": "LAB_AX3000HV2_08",
                "grading_mode": "4step",
                "workspace": {"nodes": [ont, ap], "links": [wrong_link]},
            },
            session_id=sid,
        )
        self.assertEqual(st, 200)
        g = json.loads(raw.decode("utf-8"))
        rules = {r["id"]: r["passed"] for r in g["rules"]}
        self.assertTrue(rules["step1_mesh_mode"])
        self.assertTrue(rules["step2_ont_pppoe_wifi"])
        self.assertFalse(rules["step3_wiring"])
        self.assertFalse(rules["step4_mesh_topology"])

    def test_04_method_a_lab_ax3000s_08_still_passes_without_explicit_agent(self):
        sid = "ktv_hv2_bai8_keep_s08"
        ont_s = {
            "id": "node-1",
            "catalogKey": "ax3000s",
            "simId": "sim_ax3000s",
            "name": "ONT_AX3000S",
            "model": "AX3000S",
            "category": "gateway",
            "role": "master",
            "ip": "192.168.1.1",
            "power": True,
            "requireExplicitMeshMode": True,
            "firmwareConfig": {"requireExplicitMeshMode": True},
        }
        ap_s = self._make_ap("node-2", explicit=False)
        link = self._lan_link(src="node-1", src_port="LAN1_1GE", tgt="node-2", tgt_port="LAN1_1GE")
        self._req("POST", "/api/mesh-lab/reset", body={"nodes": [ont_s, ap_s]}, session_id=sid)
        self._req(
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
            session_id=sid,
        )
        st, _, raw = self._req(
            "POST",
            "/api/mesh-lab/grade",
            body={
                "scenario": "p3_mesh_ax3000s_ap",
                "lab_id": "LAB_AX3000S_07",
                "grading_mode": "4step",
                "workspace": {"nodes": [ont_s, ap_s], "links": [link]},
            },
            session_id=sid,
        )
        self.assertEqual(st, 200)
        g = json.loads(raw.decode("utf-8"))
        self.assertTrue(g["passed"], f"Method A LAB_AX3000S_08 regression: {g}")

    def test_05_ubus_wlanMeshSet_in_shim(self):
        st, _, html = self._req("GET", "/mesh-node/node-2/sim_ax3000s_ap/cgi-bin/luci/")
        self.assertEqual(st, 200)
        txt = html.decode("utf-8", errors="ignore")
        self.assertIn("wlanMeshSet", txt)


if __name__ == "__main__":
    unittest.main()
