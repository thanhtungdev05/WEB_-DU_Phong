"""End-to-end HTTP integration & 4-step grading tests for LAB_ONT_BE6500C_07:
ONT BE6500C (Controller) + AP BE6500C (Agent default, auto-sync LAN -> LAN).
"""

import json
import sys
import threading
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import run_all
import mesh_zte_engine
from tests.mesh_test_helpers import IsolatedMeshWorkspaceMixin


class _TestHTTPServer:
    def __init__(self):
        self.server = run_all.ThreadingHTTPServer(("127.0.0.1", 0), run_all.MasterDispatcher)
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        time.sleep(0.05)

    def close(self):
        try:
            self.server.shutdown()
            self.server.server_close()
        except Exception:
            pass


class MeshOntBe6500cApBe6500cTests(IsolatedMeshWorkspaceMixin, unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.enter_isolated_mesh_workspace()
        cls.srv = _TestHTTPServer()
        cls.base = f"http://127.0.0.1:{cls.srv.port}"

    @classmethod
    def tearDownClass(cls):
        cls.srv.close()
        cls.exit_isolated_mesh_workspace()

    def _req(self, method: str, path: str, body=None, ktv_id: str = "", role: str = "DEV", headers=None):
        data = None
        req_headers = {"X-Auth-Role": role}
        if ktv_id:
            req_headers["X-KTV-Session-ID"] = ktv_id
        if headers:
            req_headers.update(headers)
        if body is not None:
            if isinstance(body, (dict, list)):
                data = json.dumps(body).encode("utf-8")
                req_headers.setdefault("Content-Type", "application/json")
            elif isinstance(body, bytes):
                data = body
            else:
                data = str(body).encode("utf-8")
        req = urllib.request.Request(self.base + path, data=data, method=method, headers=req_headers)
        try:
            with urllib.request.urlopen(req, timeout=12) as resp:
                return resp.status, dict(resp.headers), resp.read()
        except urllib.error.HTTPError as e:
            return e.code, dict(e.headers), e.read()

    def _new_ktv(self, suffix: str) -> str:
        return f"ktv_ont6500c_{suffix}_{int(time.time() * 1000)}"

    def _make_ont(self, node_id="node-1", mac="94:87:E0:65:00:01"):
        return {
            "id": node_id,
            "catalogKey": "ont_be6500c",
            "simId": "sim_ONT_be6500c",
            "category": "gateway",
            "role": "master",
            "name": "ONT_BE6500C",
            "model": "ONT BE6500C",
            "ip": "192.168.1.1",
            "mac": mac,
            "power": True,
            "meshRole": "Controller",
        }

    def _make_ap(self, node_id="node-2", mac="AA:BB:CC:65:00:02"):
        return {
            "id": node_id,
            "catalogKey": "be6500c",
            "simId": "sim_be6500c",
            "category": "ap",
            "role": "slave",
            "opMode": "ap",
            "name": "AP_BE6500C",
            "model": "AP BE6500C",
            "ip": "192.168.1.2",
            "mac": mac,
            "power": True,
            "meshRole": "Agent",
        }

    def _patch_ont_pppoe(self, ktv: str, node_id="node-1", user="hnfdl-123456-789", password="d123456", proto="pppoe", ipv6_enabled=True, dns_servers=None):
        st, _, raw = self._req("GET", f"/mesh-node/{node_id}/sim_ONT_be6500c/api/v1/data/interfaces/configurations", ktv_id=ktv)
        self.assertEqual(st, 200)
        ifaces = json.loads(raw.decode("utf-8"))
        wan_items = []
        for rec in ifaces:
            if rec.get("usage") != "Internet":
                continue
            item = json.loads(json.dumps(rec))
            if "ipv4Settings" in item:
                item["enabled"] = True
                item["ipv4Settings"]["protocol"] = proto
                item["ipv4Settings"]["pppoe"] = {
                    "username": user if proto == "pppoe" else "",
                    "password": password if proto == "pppoe" else "",
                }
                if dns_servers is not None:
                    item["dnsServers"] = list(dns_servers)
            elif "ipv6Settings" in item:
                item["enabled"] = bool(ipv6_enabled)
                item["ipv6Settings"]["enabled"] = bool(ipv6_enabled)
            wan_items.append(item)
        st_p, _, _ = self._req(
            "PATCH",
            f"/mesh-node/{node_id}/sim_ONT_be6500c/api/v1/data/interfaces/configurations",
            body=wan_items,
            ktv_id=ktv,
        )
        self.assertEqual(st_p, 200)

    def _patch_ont_wifi(self, ktv: str, node_id="node-1", ssid="FPT Telecom", passphrase="fpt12345", separated=False):
        st, _, raw = self._req("GET", f"/mesh-node/{node_id}/sim_ONT_be6500c/api/v1/data/ssids", ktv_id=ktv)
        self.assertEqual(st, 200)
        ssids = json.loads(raw.decode("utf-8"))
        patch_ssids = [
            {
                "id": s["id"],
                "enabled": True,
                "name": ssid,
                "securityMode": s.get("securityMode") or "WPA3-Personal-Transition",
                "passphrase": passphrase,
                "broadcastEnabled": True,
            }
            for s in ssids
            if s.get("type") == "Primary"
        ]
        st_s, _, _ = self._req(
            "PATCH",
            f"/mesh-node/{node_id}/sim_ONT_be6500c/api/v1/data/ssids",
            body=patch_ssids,
            ktv_id=ktv,
        )
        self.assertEqual(st_s, 200)

        st_em, _, _ = self._req(
            "PATCH",
            f"/mesh-node/{node_id}/sim_ONT_be6500c/api/v1/data/easyMesh",
            body={"enabled": True, "ssidTypesConfigurations": [{"type": "Primary", "separatedSsid": bool(separated)}]},
            ktv_id=ktv,
        )
        self.assertEqual(st_em, 200)

    def test_01_factory_defaults_controller_and_agent(self):
        """Verify ONT BE6500C defaults to Mesh Controller and AP BE6500C defaults to Mesh Agent."""
        ktv = self._new_ktv("defaults")
        ont = self._make_ont("node-1")
        ap = self._make_ap("node-2")
        st_rst, _, _ = self._req("POST", "/api/mesh-lab/reset", body={"nodes": [ont, ap]}, ktv_id=ktv)
        self.assertEqual(st_rst, 200)

        st_ont_em, _, raw_ont_em = self._req("GET", "/mesh-node/node-1/sim_ONT_be6500c/api/v1/data/easyMesh", ktv_id=ktv)
        self.assertEqual(st_ont_em, 200)
        ont_em = json.loads(raw_ont_em.decode("utf-8"))
        self.assertTrue(ont_em["enabled"])
        self.assertEqual(ont_em["role"], "Controller")

        st_ap_em, _, raw_ap_em = self._req("GET", "/mesh-node/node-2/sim_be6500c/api/v1/data/easyMesh", ktv_id=ktv)
        self.assertEqual(st_ap_em, 200)
        ap_em = json.loads(raw_ap_em.decode("utf-8"))
        self.assertTrue(ap_em["enabled"])
        self.assertEqual(ap_em["role"], "Agent")

        # Baseline grade before configuration must pass Step 1 (default Controller/Agent) but fail overall
        st_g0, _, raw_g0 = self._req(
            "POST",
            "/api/mesh-lab/grade",
            body={
                "scenario": "p3_mesh_ont_be6500c",
                "lab_id": "LAB_ONT_BE6500C_07",
                "grading_mode": "4step",
                "workspace": {"nodes": [ont, ap], "links": []},
            },
            ktv_id=ktv,
        )
        self.assertEqual(st_g0, 200)
        g0 = json.loads(raw_g0.decode("utf-8"))
        self.assertFalse(g0["passed"])
        r0 = {r["id"]: r for r in g0["rules"]}
        self.assertTrue(r0["step1_mesh_mode"]["passed"])
        self.assertFalse(r0["step2_ont_pppoe_wifi"]["passed"])
        self.assertFalse(r0["step3_wiring"]["passed"])
        self.assertFalse(r0["step4_mesh_topology"]["passed"])

    def test_02_full_golden_flow_wan_wifi_lan_to_lan_topology_and_grading(self):
        """Full workflow: PPPoE + Wi-Fi on ONT -> LAN->LAN wire -> Topology Extender + AP sync -> DAT (4/4)."""
        ktv = self._new_ktv("golden")
        ont = self._make_ont("node-1")
        ap = self._make_ap("node-2")
        self._req("POST", "/api/mesh-lab/reset", body={"nodes": [ont, ap]}, ktv_id=ktv)

        # Configure PPPoE (including empty manual DNS slots ["", ""] as sent by Web GUI) + Wi-Fi
        self._patch_ont_pppoe(ktv, "node-1", dns_servers=["", ""])
        self._patch_ont_wifi(ktv, "node-1")

        # Sync without cable first to verify Web GUI config is preserved & 0 extenders
        st_sync0, _, raw_sync0 = self._req(
            "POST",
            "/api/mesh-lab/sync-topology",
            body={
                "source_node_id": "node-1",
                "prefer_backend_source": True,
                "nodes": [ont, ap],
                "links": [],
            },
            ktv_id=ktv,
        )
        self.assertEqual(st_sync0, 200)
        nc0 = json.loads(raw_sync0.decode("utf-8"))["adapter_sync"]["node_configs"]["node-1"]
        self.assertEqual(nc0["pppoeUser"], "hnfdl-123456-789")
        self.assertEqual(nc0["ssid"], "FPT Telecom")
        self.assertEqual(nc0["topologyPeerCount"], 0)

        # Wire LAN1_25GE (ONT BE6500C) -> LAN1_1GE (AP BE6500C)
        lan_lan_link = {
            "id": "lnk-mesh-1",
            "srcId": "node-1",
            "srcPort": "LAN1_25GE",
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
                "links": [lan_lan_link],
            },
            ktv_id=ktv,
        )
        self.assertEqual(st_sync, 200)
        sync_res = json.loads(raw_sync.decode("utf-8"))["adapter_sync"]
        self.assertEqual(sync_res["sync_modes"].get("node-2"), "ap_mesh")

        # Verify ONT BE6500C /api/v1/data/devices & /internetConnection
        st_devs, _, raw_devs = self._req("GET", "/mesh-node/node-1/sim_ONT_be6500c/api/v1/data/devices", ktv_id=ktv)
        self.assertEqual(st_devs, 200)
        devs = json.loads(raw_devs.decode("utf-8"))
        extenders = [d for d in devs if d.get("type") == "Extender" and d.get("status") == "Up"]
        self.assertEqual(len(extenders), 1, f"Expected 1 online Extender, got: {devs}")
        self.assertEqual(extenders[0]["connections"][0]["type"], "Ethernet")
        self.assertEqual(extenders[0]["syncedSsid"], "FPT Telecom")

        st_inet, _, raw_inet = self._req("GET", "/mesh-node/node-1/sim_ONT_be6500c/api/v1/data/internetConnection", ktv_id=ktv)
        self.assertEqual(st_inet, 200)
        self.assertEqual(json.loads(raw_inet.decode("utf-8")).get("status"), "Up")

        # Verify AP BE6500C received Primary SSID sync & disabled LAN DHCP server while preserving Agent role
        st_ap_ssid, _, raw_ap_ssid = self._req("GET", "/mesh-node/node-2/sim_be6500c/api/v1/data/ssids", ktv_id=ktv)
        self.assertEqual(st_ap_ssid, 200)
        ap_prim = [s for s in json.loads(raw_ap_ssid.decode("utf-8")) if s.get("type") == "Primary"]
        self.assertTrue(len(ap_prim) >= 2 and all(s["name"] == "FPT Telecom" and s["passphrase"] == "fpt12345" for s in ap_prim))

        st_ap_em, _, raw_ap_em = self._req("GET", "/mesh-node/node-2/sim_be6500c/api/v1/data/easyMesh", ktv_id=ktv)
        self.assertEqual(json.loads(raw_ap_em.decode("utf-8"))["role"], "Agent")

        st_ap_dhcp, _, raw_ap_dhcp = self._req("GET", "/mesh-node/node-2/sim_be6500c/api/v1/data/dhcp/servers", ktv_id=ktv)
        ap_lan_dhcp = [d for d in json.loads(raw_ap_dhcp.decode("utf-8")) if d.get("interfaceId") == "lan"][0]
        self.assertFalse(ap_lan_dhcp["ipv4Settings"]["enabled"])

        # Verify AP BE6500C also exposes Controller Router + Extender + Internet Up in its own Topology view
        st_ap_devs, _, raw_ap_devs = self._req("GET", "/mesh-node/node-2/sim_be6500c/api/v1/data/devices", ktv_id=ktv)
        self.assertEqual(st_ap_devs, 200)
        ap_devs = json.loads(raw_ap_devs.decode("utf-8"))
        self.assertTrue(any(d.get("type") == "Router" and d.get("status") == "Up" for d in ap_devs), f"Expected Router on AP devices: {ap_devs}")
        self.assertTrue(any(d.get("type") == "Extender" and d.get("status") == "Up" for d in ap_devs), f"Expected Extender on AP devices: {ap_devs}")

        st_ap_inet, _, raw_ap_inet = self._req("GET", "/mesh-node/node-2/sim_be6500c/api/v1/data/internetConnection", ktv_id=ktv)
        self.assertEqual(st_ap_inet, 200)
        self.assertEqual(json.loads(raw_ap_inet.decode("utf-8")).get("status"), "Up")

        for ap_path, marker in (
            ("/mesh-node/node-2/sim_be6500c/home__topology.html", "topology_binding.js"),
            ("/mesh-node/node-2/sim_be6500c/topology_binding.js", "capNhatTopology"),
            ("/mesh-node/node-2/sim_be6500c/assets/globe-online.svg", "<svg"),
        ):
            st_a, _, raw_a = self._req("GET", ap_path, ktv_id=ktv)
            self.assertEqual(st_a, 200, f"{ap_path} returned {st_a}")
            self.assertIn(marker, raw_a.decode("utf-8", errors="ignore"))

        # Verify home__topology.html serves topology_binding.js and required assets return 200
        st_th, _, raw_th = self._req("GET", "/mesh-node/node-1/sim_ONT_be6500c/home__topology.html", ktv_id=ktv)
        self.assertEqual(st_th, 200)
        self.assertIn("topology_binding.js", raw_th.decode("utf-8", errors="ignore"))

        st_tb, _, raw_tb = self._req("GET", "/mesh-node/node-1/sim_ONT_be6500c/topology_binding.js", ktv_id=ktv)
        self.assertEqual(st_tb, 200)
        self.assertIn("capNhatTopology", raw_tb.decode("utf-8", errors="ignore"))

        st_svg, _, raw_svg = self._req("GET", "/mesh-node/node-1/sim_ONT_be6500c/assets/globe-online.svg", ktv_id=ktv)
        self.assertEqual(st_svg, 200)
        self.assertIn("<svg", raw_svg.decode("utf-8", errors="ignore"))

        st_lg, _, raw_lg = self._req("GET", f"/mesh-node/node-1/sim_ONT_be6500c/login.html?_ktv={ktv}", ktv_id=ktv)
        self.assertEqual(st_lg, 200)
        self.assertIn("_ftcBe65kLoginSubmit", raw_lg.decode("utf-8", errors="ignore"))

        for pub_path in (
            "/assets/mesh_ont_be6500c_ap_be6500c_diagram.jpg",
            "/devices/ONT_be6500c/lessons/bai7.js",
            "/devices/ONT_be6500c/tooltips/bai7.js",
            "/mesh-lab.html",
        ):
            st_p, _, _ = self._req("GET", pub_path, ktv_id=ktv)
            self.assertEqual(st_p, 200, f"Public asset {pub_path} returned {st_p}")

        # Grade 4 steps -> ĐẠT (4/4)
        st_grade, _, raw_grade = self._req(
            "POST",
            "/api/mesh-lab/grade",
            body={
                "scenario": "p3_mesh_ont_be6500c",
                "lab_id": "LAB_ONT_BE6500C_07",
                "grading_mode": "4step",
                "workspace": {"nodes": [ont, ap], "links": [lan_lan_link]},
            },
            ktv_id=ktv,
        )
        self.assertEqual(st_grade, 200)
        g_pass = json.loads(raw_grade.decode("utf-8"))
        self.assertTrue(g_pass["passed"], f"Expected DAT, got: {g_pass}")
        self.assertEqual(g_pass["status_label"], "ĐẠT")
        self.assertEqual(g_pass["passed_rules"], 4)
        details = {d["id"]: d for d in g_pass["details"]}
        self.assertTrue(details["step2_wan_ip_mode"]["passed"])
        self.assertTrue(details["step2_wan_proto"]["passed"])
        self.assertTrue(details["step2_wifi_separate"]["passed"])

        # Unplugging cable must clear Extender and fail Step 3 & Step 4 while preserving Step 2
        st_unplug, _, raw_unplug = self._req(
            "POST",
            "/api/mesh-lab/grade",
            body={
                "scenario": "p3_mesh_ont_be6500c",
                "lab_id": "LAB_ONT_BE6500C_07",
                "grading_mode": "4step",
                "workspace": {"nodes": [ont, ap], "links": []},
            },
            ktv_id=ktv,
        )
        self.assertEqual(st_unplug, 200)
        g_unplug = json.loads(raw_unplug.decode("utf-8"))
        self.assertFalse(g_unplug["passed"])
        r_u = {r["id"]: r for r in g_unplug["rules"]}
        self.assertTrue(r_u["step2_ont_pppoe_wifi"]["passed"])
        self.assertFalse(r_u["step3_wiring"]["passed"])
        self.assertFalse(r_u["step4_mesh_topology"]["passed"])

        st_devs_after, _, raw_devs_after = self._req("GET", "/mesh-node/node-1/sim_ONT_be6500c/api/v1/data/devices", ktv_id=ktv)
        self.assertEqual([d for d in json.loads(raw_devs_after.decode("utf-8")) if d.get("type") == "Extender"], [])

        st_ap_devs_after, _, raw_ap_devs_after = self._req("GET", "/mesh-node/node-2/sim_be6500c/api/v1/data/devices", ktv_id=ktv)
        self.assertEqual(st_ap_devs_after, 200)
        self.assertEqual(json.loads(raw_ap_devs_after.decode("utf-8")), [])

        st_ap_inet_after, _, raw_ap_inet_after = self._req("GET", "/mesh-node/node-2/sim_be6500c/api/v1/data/internetConnection", ktv_id=ktv)
        self.assertEqual(json.loads(raw_ap_inet_after.decode("utf-8")).get("status"), "Down")

    def test_03_negative_cases_wrong_wan_port_ipv4_only_separated_ssid_and_out_of_scope(self):
        """Wrong WAN_25GE port, IPv4-only mode, separated SSID, and out-of-scope edits must fail."""
        ktv = self._new_ktv("neg")
        ont = self._make_ont("node-1")
        ap = self._make_ap("node-2")
        self._req("POST", "/api/mesh-lab/reset", body={"nodes": [ont, ap]}, ktv_id=ktv)

        # 1. Wrong IPv4-only mode + Use separate network = ON + LAN_1 -> WAN_25GE
        self._patch_ont_pppoe(ktv, "node-1", ipv6_enabled=False)
        self._patch_ont_wifi(ktv, "node-1", separated=True)
        bad_link = {
            "id": "lnk-bad",
            "srcId": "node-1",
            "srcPort": "LAN1_25GE",
            "tgtId": "node-2",
            "tgtPort": "WAN_25GE",
            "cableType": "ETH_CAT6A",
            "speedMbps": 2500,
        }
        st_g1, _, raw_g1 = self._req(
            "POST",
            "/api/mesh-lab/grade",
            body={
                "scenario": "p3_mesh_ont_be6500c",
                "lab_id": "LAB_ONT_BE6500C_07",
                "grading_mode": "4step",
                "workspace": {"nodes": [ont, ap], "links": [bad_link]},
            },
            ktv_id=ktv,
        )
        self.assertEqual(st_g1, 200)
        g1 = json.loads(raw_g1.decode("utf-8"))
        self.assertFalse(g1["passed"])
        r1 = {r["id"]: r for r in g1["rules"]}
        d1 = {d["id"]: d for d in g1["details"]}
        self.assertFalse(r1["step2_ont_pppoe_wifi"]["passed"])
        self.assertFalse(d1["step2_wan_ip_mode"]["passed"])
        self.assertFalse(d1["step2_wifi_separate"]["passed"])
        self.assertFalse(r1["step3_wiring"]["passed"])
        self.assertIn("LAN ➔ LAN", r1["step3_wiring"]["feedback"])
        self.assertFalse(r1["step4_mesh_topology"]["passed"])

        # 2. Fix PPPoE + Wi-Fi + LAN->LAN, but modify out-of-scope Wi-Fi Advanced (radios) -> Step 2 must fail
        self._patch_ont_pppoe(ktv, "node-1", ipv6_enabled=True)
        self._patch_ont_wifi(ktv, "node-1", separated=False)
        st_rad, _, raw_rad = self._req("GET", "/mesh-node/node-1/sim_ONT_be6500c/api/v1/data/radios", ktv_id=ktv)
        radios = json.loads(raw_rad.decode("utf-8"))
        radios[0]["autoChannelEnabled"] = False
        radios[0]["channel"] = 11
        self._req("PATCH", "/mesh-node/node-1/sim_ONT_be6500c/api/v1/data/radios", body=[radios[0]], ktv_id=ktv)

        good_link = {
            "id": "lnk-good",
            "srcId": "node-1",
            "srcPort": "LAN2_1GE",
            "tgtId": "node-2",
            "tgtPort": "LAN1_1GE",
            "cableType": "ETH_CAT6A",
            "speedMbps": 1000,
        }
        st_g2, _, raw_g2 = self._req(
            "POST",
            "/api/mesh-lab/grade",
            body={
                "scenario": "p3_mesh_ont_be6500c",
                "lab_id": "LAB_ONT_BE6500C_07",
                "grading_mode": "4step",
                "workspace": {"nodes": [ont, ap], "links": [good_link]},
            },
            ktv_id=ktv,
        )
        self.assertEqual(st_g2, 200)
        g2 = json.loads(raw_g2.decode("utf-8"))
        self.assertFalse(g2["passed"])
        r2 = {r["id"]: r for r in g2["rules"]}
        self.assertFalse(r2["step2_ont_pppoe_wifi"]["passed"])
        self.assertIn("ngoài phạm vi", r2["step2_ont_pppoe_wifi"]["feedback"].lower())
        self.assertTrue(r2["step3_wiring"]["passed"])

    def test_04_ktv_isolation_and_catalog_migration_artifacts(self):
        """Two concurrent KTVs remain isolated on BE6500C nodes; migration & lesson assets exist."""
        ktv_a = self._new_ktv("isoA")
        ktv_b = self._new_ktv("isoB")
        ont = self._make_ont("node-1")
        ap = self._make_ap("node-2")
        link = {
            "id": "lnk-1",
            "srcId": "node-1",
            "srcPort": "LAN1_25GE",
            "tgtId": "node-2",
            "tgtPort": "LAN1_1GE",
            "cableType": "ETH_CAT6A",
            "speedMbps": 1000,
        }
        self._req("POST", "/api/mesh-lab/reset", body={"nodes": [ont, ap]}, ktv_id=ktv_a)
        self._req("POST", "/api/mesh-lab/reset", body={"nodes": [ont, ap]}, ktv_id=ktv_b)

        self._patch_ont_pppoe(ktv_a, "node-1", user="hnfdl-123456-789", password="d123456")
        self._patch_ont_wifi(ktv_a, "node-1", ssid="FPT Telecom", passphrase="fpt12345")
        self._patch_ont_wifi(ktv_b, "node-1", ssid="Other_KTV_B", passphrase="other999")

        st_ga, _, raw_ga = self._req(
            "POST",
            "/api/mesh-lab/grade",
            body={
                "scenario": "p3_mesh_ont_be6500c",
                "lab_id": "LAB_ONT_BE6500C_07",
                "grading_mode": "4step",
                "workspace": {"nodes": [ont, ap], "links": [link]},
            },
            ktv_id=ktv_a,
        )
        st_gb, _, raw_gb = self._req(
            "POST",
            "/api/mesh-lab/grade",
            body={
                "scenario": "p3_mesh_ont_be6500c",
                "lab_id": "LAB_ONT_BE6500C_07",
                "grading_mode": "4step",
                "workspace": {"nodes": [ont, ap], "links": [link]},
            },
            ktv_id=ktv_b,
        )
        self.assertTrue(json.loads(raw_ga.decode("utf-8"))["passed"])
        self.assertFalse(json.loads(raw_gb.decode("utf-8"))["passed"])

        # Verify migration & assets
        mig = (ROOT / "api/migrations/084_activate_ont_be6500c_mesh_lab.sql").read_text(encoding="utf-8")
        self.assertIn("LAB_ONT_BE6500C_07", mig)
        self.assertIn("DEV_ONT_BE6500C", mig)
        self.assertTrue((ROOT / "devices/ONT_be6500c/lessons/bai7.js").exists())
        self.assertTrue((ROOT / "devices/ONT_be6500c/tooltips/bai7.js").exists())
        self.assertTrue((ROOT / "assets/mesh_ont_be6500c_ap_be6500c_diagram.jpg").exists())
        self.assertIsNotNone(mesh_zte_engine.MESH_LESSON_PAIR_SPECS.get("LAB_ONT_BE6500C_07"))

    def test_05_regression_mesh_node_attr_rewrite_missions_non_destructive_and_wan_save(self):
        """Regression checks for AP/ONT BE6500C topology sync, script cache isolation, and WAN save."""
        ktv = f"ktv_reg_{int(time.time() * 1000)}"
        ont = {
            "id": "node-1",
            "name": "ONT BE6500C_1",
            "catalogKey": "ont_be6500c",
            "simId": "sim_ONT_be6500c",
            "category": "ont",
            "role": "Controller",
        }
        ap = {
            "id": "node-2",
            "name": "AP BE6500C_2",
            "catalogKey": "be6500c",
            "simId": "sim_be6500c",
            "category": "ap",
            "role": "Agent",
        }
        link = {
            "id": "lnk-reg",
            "srcId": "node-1",
            "srcPort": "LAN1_25GE",
            "tgtId": "node-2",
            "tgtPort": "LAN1_1GE",
            "cableType": "ETH_CAT6A",
            "speedMbps": 1000,
        }
        self._req("POST", "/api/mesh-lab/reset", body={"nodes": [ont, ap]}, ktv_id=ktv)
        self._patch_ont_pppoe(ktv, "node-1", user="hnfdl-123456-789", password="d123456")
        self._patch_ont_wifi(ktv, "node-1", ssid="FPT Telecom", passphrase="fpt12345")

        # Root-relative HTML attributes must be rewritten with /mesh-node/<node>/<sim>/ prefix
        # so Chromium preload scanner cannot share /topology_binding.js?v=1 cache across sims.
        st_ont_html, _, raw_ont_html = self._req("GET", "/mesh-node/node-1/sim_ONT_be6500c/home__topology.html", ktv_id=ktv)
        st_ap_html, _, raw_ap_html = self._req("GET", "/mesh-node/node-2/sim_be6500c/home__topology.html", ktv_id=ktv)
        self.assertEqual(st_ont_html, 200)
        self.assertEqual(st_ap_html, 200)
        ont_html = raw_ont_html.decode("utf-8", errors="ignore")
        ap_html = raw_ap_html.decode("utf-8", errors="ignore")
        self.assertIn('/mesh-node/node-1/sim_ONT_be6500c/topology_binding.js?v=1', ont_html)
        self.assertIn('/mesh-node/node-2/sim_be6500c/topology_binding.js?v=1', ap_html)
        self.assertNotIn('src="/topology_binding.js?v=1"', ont_html)
        self.assertNotIn('src="/topology_binding.js?v=1"', ap_html)

        # Save stale empty-links workspace to disk, then sync live wired topology,
        # then poll GET /api/mesh-lab/missions -> must NOT wipe live Extender devices!
        self._req("POST", "/api/mesh-lab/workspace", body={"nodes": [ont, ap], "links": []}, ktv_id=ktv)
        st_sync, _, raw_sync = self._req(
            "POST",
            "/api/mesh-lab/sync-topology",
            body={"nodes": [ont, ap], "links": [link], "sourceNodeId": "node-1", "sync_seq": 10},
            ktv_id=ktv,
        )
        self.assertEqual(st_sync, 200)
        self.assertEqual((json.loads(raw_sync.decode("utf-8")).get("adapter_sync") or {}).get("status"), "ok")

        st_stale, _, raw_stale = self._req(
            "POST",
            "/api/mesh-lab/sync-topology",
            body={"nodes": [ont, ap], "links": [], "sourceNodeId": "node-1", "sync_seq": 5},
            ktv_id=ktv,
        )
        self.assertEqual(st_stale, 200)
        self.assertEqual((json.loads(raw_stale.decode("utf-8")).get("adapter_sync") or {}).get("status"), "stale_ignored")

        st_m, _, _ = self._req(
            "GET",
            f"/api/mesh-lab/missions?scenario=p3_mesh_ont_be6500c&lab_id=LAB_ONT_BE6500C_07&grading_mode=4step&_ktv={ktv}",
            ktv_id=ktv,
        )
        self.assertEqual(st_m, 200)

        for ep in (
            "/mesh-node/node-1/sim_ONT_be6500c/api/v1/data/devices",
            "/mesh-node/node-2/sim_be6500c/api/v1/data/devices",
        ):
            st_d, _, raw_d = self._req("GET", ep, ktv_id=ktv)
            self.assertEqual(st_d, 200)
            devs = json.loads(raw_d.decode("utf-8"))
            self.assertTrue(any(d.get("type") == "Router" and d.get("status") == "Up" for d in devs), ep)
            self.assertTrue(any(d.get("type") == "Extender" and d.get("status") == "Up" for d in devs), ep)

        wan_js = (ROOT / "simulators/ont_be6500c/src/www/wan_binding.js").read_text(encoding="utf-8")
        self.assertIn("document.querySelectorAll('[data-sim-save=\"1\"]')", wan_js)


if __name__ == "__main__":
    unittest.main(verbosity=2)
