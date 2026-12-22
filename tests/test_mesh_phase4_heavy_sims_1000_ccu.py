#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Heavy Simulator Pairs & Bounded Eviction Stress Test (1,000+ CCU).

Covers:
1. Concurrent 1,000 KTV sync + DNS clear + readback on heavy adapters:
   - sim_ax3000gzv3 + sim_ax3000cv2
   - sim_be12000 + sim_be15000
   - sim_ONT_be6500c + sim_be6500c
2. Bounded LRU/TTL session/store caps (>= 2500) across hardened simulators & adapter:
   - ax3000gzv3, ac1000z, ac1000cv2, sim_ax3000c, sim_ax3000gz, sim_ax3000s,
     mesh_sync_adapter (_NODE_META, _LAST_SYNC_SEQ).
3. Verifies _write_ax3000gzv3 pops dhcp_option when custom DNS is cleared to empty.
"""

from __future__ import annotations

import os
import sys
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import mesh_sync_adapter
from tests.mesh_test_helpers import IsolatedMeshWorkspaceMixin


class HeavySim1000CcuAndEvictionTests(IsolatedMeshWorkspaceMixin, unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.enter_isolated_mesh_workspace()

    @classmethod
    def tearDownClass(cls):
        cls.exit_isolated_mesh_workspace()

    def test_heavy_simulator_pairs_1000_ccu_isolation_and_gzv3_dns_clear(self):
        total_ktvs = 1000
        concurrency = 48
        errors: list[str] = []
        err_lock = threading.Lock()

        def run_ktv(idx: int):
            ktv_id = f"ktv_heavy_{idx:04d}"
            pair_kind = idx % 3
            ssid = f"FPT_HEAVY_{idx:04d}"
            lan_ip = f"10.{(idx // 200) + 40}.{(idx % 200) + 1}.1"
            try:
                if pair_kind == 0:
                    # AX3000GZV3 -> AX3000CV2 + explicit DNS clear verification
                    n1 = {
                        "id": "n1",
                        "catalogKey": "ax3000gzv3",
                        "simId": "sim_ax3000gzv3",
                        "category": "gateway",
                        "opMode": "gateway",
                        "power": True,
                        "firmwareConfig": {
                            "ssid": ssid,
                            "wpaKey": "HeavyPass1!",
                            "lanIp": lan_ip,
                            "opMode": "gateway",
                            "hasExplicitDns": True,
                            "dns1": "1.1.1.1",
                            "dns2": "8.8.8.8",
                        },
                    }
                    n2 = {
                        "id": "n2",
                        "catalogKey": "ax3000c",
                        "simId": "sim_ax3000c",
                        "category": "ap",
                        "opMode": "ap",
                        "power": True,
                        "firmwareConfig": {"opMode": "ap", "meshRole": "Agent"},
                    }
                    gw_sim = "sim_ax3000gzv3"
                elif pair_kind == 1:
                    # ONT BE12000Z -> AP BE15000Z
                    n1 = {
                        "id": "n1",
                        "catalogKey": "be12000",
                        "simId": "sim_be12000",
                        "category": "gateway",
                        "opMode": "gateway",
                        "power": True,
                        "firmwareConfig": {"ssid": ssid, "wpaKey": "HeavyPass2!", "lanIp": lan_ip, "opMode": "gateway"},
                    }
                    n2 = {
                        "id": "n2",
                        "catalogKey": "be15000",
                        "simId": "sim_be15000",
                        "category": "ap",
                        "opMode": "ap",
                        "power": True,
                        "firmwareConfig": {"opMode": "ap", "meshRole": "Agent"},
                    }
                    gw_sim = "sim_be12000"
                else:
                    # ONT BE6500C -> AP BE6500C
                    n1 = {
                        "id": "n1",
                        "catalogKey": "ONT_be6500c",
                        "simId": "sim_ONT_be6500c",
                        "category": "gateway",
                        "opMode": "gateway",
                        "power": True,
                        "firmwareConfig": {"ssid": ssid, "wpaKey": "HeavyPass3!", "lanIp": lan_ip, "opMode": "gateway", "hasKtvCustomConfig": True},
                    }
                    n2 = {
                        "id": "n2",
                        "catalogKey": "be6500c",
                        "simId": "sim_be6500c",
                        "category": "ap",
                        "opMode": "ap",
                        "power": True,
                        "firmwareConfig": {"opMode": "ap", "meshRole": "Agent"},
                    }
                    gw_sim = "sim_ONT_be6500c"

                links = [{"id": "l1", "srcId": "n1", "srcPort": "LAN1", "tgtId": "n2", "tgtPort": "LAN1", "cableType": "ETH_CAT6A"}]
                res = mesh_sync_adapter.sync_all_nodes_backend(ktv_id, [n1, n2], links, source_node_id="n1", sync_seq=1)
                cfgs = res.get("node_configs") or {}
                if (cfgs.get("n1") or {}).get("ssid") != ssid or (cfgs.get("n2") or {}).get("ssid") != ssid:
                    with err_lock:
                        errors.append(f"{ktv_id}: ssid mismatch in {gw_sim}: {cfgs}")
                    return

                if idx % 10 == 0 and pair_kind == 0:
                    # Clear DNS to empty and ensure dhcp_option does not retain 1.1.1.1
                    n1["firmwareConfig"]["dns1"] = ""
                    n1["firmwareConfig"]["dns2"] = ""
                    mesh_sync_adapter.sync_all_nodes_backend(ktv_id, [n1, n2], links, source_node_id="n1", sync_seq=2)
                    skey_n1 = mesh_sync_adapter.make_node_session_key(ktv_id, "n1")
                    cfg_after = mesh_sync_adapter.read_node_backend_config("sim_ax3000gzv3", skey_n1)
                    gz_mod = mesh_sync_adapter._get_sim_module("sim_ax3000gzv3")
                    _cs, gz_store = mesh_sync_adapter._get_ax3000gzv3_store(gz_mod, skey_n1)
                    d_lan = (gz_store._merged_uci_config("dhcp") or {}).get("lan") or {}
                    if "dhcp_option" in d_lan:
                        with err_lock:
                            errors.append(f"{ktv_id}: expected dhcp_option popped from gzv3 store, got {d_lan.get('dhcp_option')!r}")
                    if cfg_after.get("dns1") == "1.1.1.1" or cfg_after.get("dns2") == "8.8.8.8":
                        with err_lock:
                            errors.append(f"{ktv_id}: expected cleared custom DNS not 1.1.1.1/8.8.8.8, got {cfg_after.get('dns1')!r}/{cfg_after.get('dns2')!r}")
            except Exception as exc:
                with err_lock:
                    errors.append(f"{ktv_id}: exception {exc!r}")

        t0 = time.perf_counter()
        with ThreadPoolExecutor(max_workers=concurrency) as pool:
            futs = [pool.submit(run_ktv, i) for i in range(total_ktvs)]
            for fut in as_completed(futs):
                fut.result()
        elapsed = time.perf_counter() - t0
        self.assertEqual(errors, [], f"Heavy 1,000 CCU failures: {errors[:10]}")
        print(f"[HEAVY-1000-CCU] ktvs={total_ktvs} elapsed={elapsed:.2f}s errors=0")

    def test_hardened_simulator_and_adapter_caps_and_eviction(self):
        import simulators.ac1000cv2.src.config_store as ac2_cs
        import simulators.ac1000cv2.src.server as ac2_srv
        import simulators.ac1000z.src.config_store as acz_cs
        import simulators.ac1000z.src.server as acz_srv
        import simulators.ax3000gzv3.src.server as gzv3_srv
        import simulators.sim_ax3000c.fw_053.src.server as c_srv
        import simulators.sim_ax3000gz.server as gz_srv
        import simulators.sim_ax3000s.server as s_srv

        self.assertGreaterEqual(ac2_srv._AC2_MAX_AUTH_SESSIONS, 2500)
        self.assertGreaterEqual(ac2_cs._KHO_MAX_SESSIONS, 2500)
        self.assertGreaterEqual(acz_srv._MAX_SESSIONS, 2500)
        self.assertGreaterEqual(acz_cs._MAX_USER_STORES, 2500)
        self.assertGreaterEqual(gzv3_srv._MAX_PHIEN_SESSIONS, 2500)
        self.assertGreaterEqual(c_srv._MAX_PHIEN_ENTRIES, 2500)
        self.assertGreaterEqual(gz_srv._MAX_USER_STATES, 2500)
        self.assertGreaterEqual(s_srv._MAX_USER_STATES, 2500)
        self.assertGreaterEqual(mesh_sync_adapter._NODE_META_MAX_ENTRIES, 3000)
        self.assertGreaterEqual(mesh_sync_adapter._LAST_SYNC_SEQ_MAX_ENTRIES, 3000)

        # Verify bounded LRU eviction on _NODE_META and _LAST_SYNC_SEQ without unbounded growth
        with mesh_sync_adapter._META_LOCK:
            orig_meta_max = mesh_sync_adapter._NODE_META_MAX_ENTRIES
            orig_seq_max = mesh_sync_adapter._LAST_SYNC_SEQ_MAX_ENTRIES
            orig_meta = mesh_sync_adapter._NODE_META.copy()
            orig_meta_ts = dict(mesh_sync_adapter._NODE_META_TS)
            orig_seq = mesh_sync_adapter._LAST_SYNC_SEQ.copy()
            orig_seq_ts = dict(mesh_sync_adapter._LAST_SYNC_SEQ_TS)
            try:
                mesh_sync_adapter._NODE_META_MAX_ENTRIES = 8
                mesh_sync_adapter._LAST_SYNC_SEQ_MAX_ENTRIES = 8
                mesh_sync_adapter._NODE_META.clear()
                mesh_sync_adapter._NODE_META_TS.clear()
                mesh_sync_adapter._LAST_SYNC_SEQ.clear()
                mesh_sync_adapter._LAST_SYNC_SEQ_TS.clear()
                now_m = time.monotonic()
                for idx in range(15):
                    mesh_sync_adapter._prune_meta_unlocked(now_m)
                    mesh_sync_adapter._NODE_META[("sim_ax3000c", f"k_{idx}")] = {"idx": idx}
                    mesh_sync_adapter._NODE_META_TS[("sim_ax3000c", f"k_{idx}")] = now_m
                    mesh_sync_adapter._prune_sync_seq_unlocked(now_m)
                    mesh_sync_adapter._LAST_SYNC_SEQ[f"k_{idx}"] = idx
                    mesh_sync_adapter._LAST_SYNC_SEQ_TS[f"k_{idx}"] = now_m
                self.assertLessEqual(len(mesh_sync_adapter._NODE_META), 8)
                self.assertLessEqual(len(mesh_sync_adapter._LAST_SYNC_SEQ), 8)
            finally:
                mesh_sync_adapter._NODE_META.clear()
                mesh_sync_adapter._NODE_META.update(orig_meta)
                mesh_sync_adapter._NODE_META_TS.clear()
                mesh_sync_adapter._NODE_META_TS.update(orig_meta_ts)
                mesh_sync_adapter._LAST_SYNC_SEQ.clear()
                mesh_sync_adapter._LAST_SYNC_SEQ.update(orig_seq)
                mesh_sync_adapter._LAST_SYNC_SEQ_TS.clear()
                mesh_sync_adapter._LAST_SYNC_SEQ_TS.update(orig_seq_ts)
                mesh_sync_adapter._NODE_META_MAX_ENTRIES = orig_meta_max
                mesh_sync_adapter._LAST_SYNC_SEQ_MAX_ENTRIES = orig_seq_max

        # Behavioral eviction test on gzv3 & ac1000z session stores with tightened limit
        with gzv3_srv._SESS_LOCK:
            orig_max_p = gzv3_srv._MAX_PHIEN_SESSIONS
            try:
                gzv3_srv._MAX_PHIEN_SESSIONS = 5
                now = time.time()
                for i in range(10):
                    gzv3_srv._prune_gzv3_sessions_unlocked(now)
                    gzv3_srv._PHIEN[f"sid_test_{i}"] = {"user": "admin", "last_seen": now, "timeout": 1800, "client_key": "k"}
                self.assertLessEqual(len(gzv3_srv._PHIEN), 5)
            finally:
                for i in range(10):
                    gzv3_srv._PHIEN.pop(f"sid_test_{i}", None)
                gzv3_srv._MAX_PHIEN_SESSIONS = orig_max_p


if __name__ == "__main__":
    unittest.main()
