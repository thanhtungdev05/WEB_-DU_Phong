#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
KHO CAU HINH TRUNG TAM — ONT AX3000GZV3 (ZTE F6201B)
====================================================
Nguyen tac (CLAUDE.md muc 2.5):
  Moi trang doc va ghi qua MOT kho cau hinh duy nhat (NVRAM).
  Moi gia tri mac dinh duoc nap 100% tu reference/ (KHONG hardcode).
  Luu ben vung ra config.json de giu trang thai qua cac lan khoi dong lai.
"""
import copy
import ipaddress
import json
import os
import re
import secrets
import sys
import threading
import time

_HERE = os.path.dirname(os.path.abspath(__file__))
_DEV = os.path.abspath(os.path.join(_HERE, ".."))
_REF = os.path.join(_DEV, "reference")
_REF_UCI = os.path.join(_REF, "uci")
_REF_API = os.path.join(_REF, "api")
_REF_USECMAPI = os.path.join(_REF_API, "usecmapi")

TEP_LUU_MAC_DINH = os.path.join(_HERE, "config.json")


def _nap_thu_muc_json(folder):
    ket_qua = {}
    if not os.path.isdir(folder):
        return ket_qua
    for ten in sorted(os.listdir(folder)):
        if not ten.endswith(".json"):
            continue
        p = os.path.join(folder, ten)
        try:
            with open(p, "r", encoding="utf-8") as f:
                ket_qua[ten[:-5]] = json.load(f)
        except Exception:
            pass
    return ket_qua


def tao_cau_hinh_goc():
    """Nap toan bo trang thai xuat phat tu reference/ (khong bia du lieu)."""
    uci_goc = {}
    for pkg, data in _nap_thu_muc_json(_REF_UCI).items():
        uci_goc[pkg] = data.get("values", {})

    api_raw = _nap_thu_muc_json(_REF_API)
    usecmapi_raw = _nap_thu_muc_json(_REF_USECMAPI)

    # Bo qua các file metadata khong phai RPC response truc tiep
    for skip in ("menu", "ubus_list", "ubus_signatures", "get_pubkey"):
        api_raw.pop(skip, None)

    return {
        "auth": {
            "admin": "admin"
        },
        "uci": uci_goc,
        "uci_pending": {},
        "api": api_raw,
        "usecmapi": usecmapi_raw
    }


_GOC_LOCK = threading.Lock()
_GOC_CACHE = None


def _tao_cau_hinh_goc_cached():
    global _GOC_CACHE
    with _GOC_LOCK:
        if _GOC_CACHE is None:
            _GOC_CACHE = tao_cau_hinh_goc()
        return copy.deepcopy(_GOC_CACHE)


class KhoCauHinh:
    def __init__(self, tep_luu=TEP_LUU_MAC_DINH, persist=True):
        self.tep_luu = tep_luu
        self.persist = bool(persist and tep_luu)
        self.lock = threading.RLock()
        self.du_lieu = {}
        self.nap()

    def nap(self):
        with self.lock:
            goc = _tao_cau_hinh_goc_cached()
            if self.persist and os.path.exists(self.tep_luu):
                try:
                    with open(self.tep_luu, "r", encoding="utf-8") as f:
                        self.du_lieu = json.load(f)
                    changed = False
                    for grp in ("api", "usecmapi"):
                        dst = self.du_lieu.setdefault(grp, {})
                        for k, v in goc.get(grp, {}).items():
                            if k not in dst:
                                dst[k] = v
                                changed = True
                    if changed:
                        self.luu()
                    return
                except Exception:
                    pass
            self.du_lieu = goc
            self.luu()

    def luu(self):
        if not self.persist:
            return
        with self.lock:
            with open(self.tep_luu, "w", encoding="utf-8") as f:
                json.dump(self.du_lieu, f, ensure_ascii=False, indent=2)

    def dat_lai_mac_dinh(self):
        with self.lock:
            self.du_lieu = _tao_cau_hinh_goc_cached()
            self.luu()

    def lay_mat_khau(self, user="admin"):
        with self.lock:
            return self.du_lieu.get("auth", {}).get(user)

    def doi_mat_khau(self, user, new_pwd):
        with self.lock:
            self.du_lieu.setdefault("auth", {})[user] = new_pwd
            self.luu()

    # ------------------------------------------------------------------
    # UCI operations (ho tro ca staged uci_pending & committed uci)
    # ------------------------------------------------------------------
    def _merged_uci_config(self, config_name):
        base = copy.deepcopy(self.du_lieu.get("uci", {}).get(config_name, {}))
        pend = self.du_lieu.get("uci_pending", {}).get(config_name, [])
        for op in pend:
            act = op[0]
            if act == "set":
                _, sec, opt, val = op
                if sec in base:
                    base[sec][opt] = copy.deepcopy(val)
            elif act == "add":
                _, sec_name, sec_type, vals = op
                idx = max([v.get(".index", -1) for v in base.values()] + [-1]) + 1
                sec_obj = {
                    ".anonymous": sec_name.startswith("cfg"),
                    ".type": sec_type,
                    ".name": sec_name,
                    ".index": idx,
                }
                for k, v in (vals or {}).items():
                    if not k.startswith("."):
                        sec_obj[k] = copy.deepcopy(v)
                base[sec_name] = sec_obj
            elif act == "delete":
                _, sec, opts = op
                if sec in base:
                    if opts is None:
                        base.pop(sec, None)
                    elif isinstance(opts, list):
                        for o in opts:
                            base[sec].pop(o, None)
                    elif isinstance(opts, str):
                        base[sec].pop(opts, None)
            elif act == "rename":
                _, sec, opt, new_name = op
                if sec in base:
                    if opt is None:
                        obj = base.pop(sec)
                        obj[".name"] = new_name
                        obj[".anonymous"] = False
                        base[new_name] = obj
                    elif opt in base[sec]:
                        base[sec][new_name] = base[sec].pop(opt)
            elif act == "order":
                _, sections = op
                for i, sname in enumerate(sections or []):
                    if sname in base:
                        base[sname][".index"] = i
        return base

    @staticmethod
    def _resolve_section_name(merged, section):
        if not isinstance(section, str):
            return section
        m = re.match(r"^@([a-zA-Z0-9_-]+)\[(-?\d+)\]$", section)
        if not m:
            return section
        stype, pos = m.group(1), int(m.group(2))
        secs = sorted(
            [v for v in merged.values() if isinstance(v, dict) and v.get(".type") == stype],
            key=lambda x: x.get(".index", 0),
        )
        if pos < 0:
            pos = len(secs) + pos
        if 0 <= pos < len(secs):
            return secs[pos].get(".name")
        return None

    def uci_get(self, config, section=None, option=None, stype=None):
        with self.lock:
            merged = self._merged_uci_config(config)
            if section:
                sec = self._resolve_section_name(merged, section)
                if option:
                    return {"value": merged.get(sec, {}).get(option) if sec else None}
                return {"values": merged.get(sec, {}) if sec else {}}
            if stype:
                filtered = {k: v for k, v in merged.items() if v.get(".type") == stype}
                return {"values": filtered}
            return {"values": merged}

    def _stage_op(self, config, op):
        with self.lock:
            pend = self.du_lieu.setdefault("uci_pending", {}).setdefault(config, [])
            pend.append(op)
            self.luu()

    def uci_set(self, config, section=None, stype=None, match=None, values=None):
        with self.lock:
            merged = self._merged_uci_config(config)
            targets = []
            if section:
                sec = self._resolve_section_name(merged, section)
                if sec and sec in merged:
                    targets = [sec]
            elif stype:
                for k, v in merged.items():
                    if v.get(".type") == stype:
                        if match:
                            if all(v.get(mk) == mv for mk, mv in match.items()):
                                targets.append(k)
                        else:
                            targets.append(k)
            for sec in targets:
                for opt, val in (values or {}).items():
                    self._stage_op(config, ["set", sec, opt, val])

    def uci_add(self, config, stype, name=None, values=None):
        with self.lock:
            sec_name = name or f"cfg{secrets.token_hex(3)}"
            self._stage_op(config, ["add", sec_name, stype, values or {}])
            return {"section": sec_name}

    def uci_delete(self, config, section=None, stype=None, match=None, option=None, options=None):
        with self.lock:
            merged = self._merged_uci_config(config)
            targets = []
            if section:
                sec = self._resolve_section_name(merged, section)
                if sec and sec in merged:
                    targets = [sec]
            if not targets and stype:
                for k, v in merged.items():
                    if v.get(".type") == stype:
                        if not match or all(v.get(mk) == mv for mk, mv in match.items()):
                            targets.append(k)
            opts = options if options is not None else option
            for sec in targets:
                self._stage_op(config, ["delete", sec, opts])

    def uci_order(self, config, sections):
        self._stage_op(config, ["order", sections])

    def uci_rename(self, config, section, option=None, name=None):
        with self.lock:
            merged = self._merged_uci_config(config)
            sec = self._resolve_section_name(merged, section) or section
            self._stage_op(config, ["rename", sec, option, name])

    def uci_changes(self, config=None):
        with self.lock:
            pend = self.du_lieu.get("uci_pending", {})
            if config:
                return {"changes": {config: pend.get(config, [])} if pend.get(config) else {}}
            return {"changes": {k: v for k, v in pend.items() if v}}

    def uci_apply(self):
        with self.lock:
            pend = self.du_lieu.get("uci_pending", {})
            if not pend:
                return False
            for cfg in list(pend.keys()):
                if pend[cfg]:
                    self.du_lieu.setdefault("uci", {})[cfg] = self._merged_uci_config(cfg)
            self.du_lieu["uci_pending"] = {}
            self.du_lieu["_webgui_touched"] = True
            self._sync_after_uci_commit()
            self.luu()
            return True

    def uci_revert(self):
        with self.lock:
            self.du_lieu["uci_pending"] = {}
            self.luu()

    def _sync_after_uci_commit(self):
        """Dong bo trang thai lien trang sau khi luu UCI (Muc 4)."""
        wireless = self.du_lieu.get("uci", {}).get("wireless", {})
        # Dong bo WLAN radio switch sang Home (webagent_get_wlanstateconfig) va Local Network Status (webagent_get_basicstatus)
        wlan_state = self.get_usecmapi_inner("webagent_get_wlanstateconfig")
        if isinstance(wlan_state, dict) and isinstance(wlan_state.get("data"), list):
            for entry in wlan_state["data"]:
                if entry.get("InstID") == "IGD.LD.WLAN1" and "wifi0" in wireless:
                    entry["RadioEnabled"] = 0 if str(wireless["wifi0"].get("disabled", "0")) == "1" else 1
                elif entry.get("InstID") == "IGD.LD.WLAN5" and "wifi1" in wireless:
                    entry["RadioEnabled"] = 0 if str(wireless["wifi1"].get("disabled", "0")) == "1" else 1
            self.set_usecmapi_inner("webagent_get_wlanstateconfig", wlan_state)

        basic_st = self.get_usecmapi_inner("webagent_get_basicstatus")
        if isinstance(basic_st, dict) and isinstance(basic_st.get("data"), list):
            for entry in basic_st["data"]:
                band = entry.get("X_ZTE-COM_OperatingFrequencyBand")
                if band == "2.4GHz" and "wifi0" in wireless:
                    entry["RadioEnabled"] = str(wireless["wifi0"].get("disabled", "0")) != "1"
                elif band == "5GHz" and "wifi1" in wireless:
                    entry["RadioEnabled"] = str(wireless["wifi1"].get("disabled", "0")) != "1"
            self.set_usecmapi_inner("webagent_get_basicstatus", basic_st)

        # Dong bo hostname sang system.board
        sys_uci = self.du_lieu.get("uci", {}).get("system", {})
        for sec in sys_uci.values():
            if sec.get(".type") == "system" and "hostname" in sec:
                board = self.du_lieu.get("api", {}).get("system_board")
                if isinstance(board, dict):
                    board["hostname"] = sec["hostname"]
                break

        # Dong bo cau hinh WAN / DSLite / L2TP / LAN sang network.interface.dump
        self._sync_network_interfaces()

        # Dong bo trang thai DDNS sang luci.ddns.get_services_status (Internet > DDNS > dynamic DDNS report)
        ddns_uci = self.du_lieu.get("uci", {}).get("ddns", {})
        ddns_st = self.du_lieu.get("api", {}).get("luci_ddns_get_services_status")
        if isinstance(ddns_st, dict):
            for sec_name in ("myddns_ipv4", "myddns_ipv6"):
                if sec_name in ddns_uci and isinstance(ddns_st.get(sec_name), dict):
                    en = str(ddns_uci[sec_name].get("enabled", "0")) == "1"
                    ddns_st[sec_name]["next_update"] = "Verify" if en else "Stopped"

    @staticmethod
    def _netmask_to_prefix(netmask, default=24):
        try:
            parts = [int(p) for p in str(netmask).split(".")]
            if len(parts) == 4 and all(0 <= p <= 255 for p in parts):
                return sum(bin(p).count("1") for p in parts)
        except Exception:
            pass
        return default

    def _sync_network_interfaces(self):
        net_uci = self.du_lieu.get("uci", {}).get("network", {})
        dump = self.du_lieu.get("api", {}).get("network_interface_dump")
        if not isinstance(dump, dict) or not isinstance(dump.get("interface"), list):
            return

        ifaces = dump["interface"]
        by_name = {it.get("interface"): it for it in ifaces if isinstance(it, dict) and it.get("interface")}

        # 1. Dong bo wan & wan6 tu uci.network
        if "wan" in net_uci and "wan" in by_name:
            wan_uci = net_uci["wan"]
            by_name["wan"]["proto"] = wan_uci.get("proto", by_name["wan"].get("proto", "pppoe"))
            by_name["wan"]["device"] = wan_uci.get("device", by_name["wan"].get("device", "pon0"))
            by_name["wan"]["autostart"] = str(wan_uci.get("auto", "1")) != "0"

        if "wan6" in net_uci and "wan6" in by_name:
            wan6_uci = net_uci["wan6"]
            by_name["wan6"]["proto"] = wan6_uci.get("proto", by_name["wan6"].get("proto", "dhcpv6"))
            by_name["wan6"]["autostart"] = str(wan6_uci.get("auto", "1")) != "0"

        # 2. Dong bo lan IP/netmask/device sang network.interface.dump
        if "lan" in net_uci and "lan" in by_name:
            lan_uci = net_uci["lan"]
            lan_it = by_name["lan"]
            if "device" in lan_uci:
                lan_it["device"] = lan_uci["device"]
                lan_it["l3_device"] = lan_uci["device"]
            if "proto" in lan_uci:
                lan_it["proto"] = lan_uci["proto"]
            if lan_uci.get("ipaddr"):
                lan_it["ipv4-address"] = [{
                    "address": lan_uci["ipaddr"],
                    "mask": self._netmask_to_prefix(lan_uci.get("netmask", "255.255.255.0")),
                }]
            if lan_uci.get("ip6addr"):
                try:
                    if6 = ipaddress.IPv6Interface(lan_uci["ip6addr"] if "/" in lan_uci["ip6addr"] else f"{lan_uci['ip6addr']}/64")
                    lan_it["ipv6-address"] = [{"address": str(if6.ip), "mask": if6.network.prefixlen}]
                except Exception:
                    pass
            if lan_uci.get("ip6prefix"):
                try:
                    p6 = ipaddress.IPv6Network(lan_uci["ip6prefix"], strict=False)
                    lan_it["ipv6-prefix-assignment"] = [{
                        "address": str(p6.network_address),
                        "mask": p6.prefixlen,
                    }]
                except Exception:
                    pass

        # 3. Dong bo interface dong (dslite & vpn_l2tp)
        ifaces[:] = [it for it in ifaces if not (isinstance(it, dict) and it.get("interface") in ("dslite", "vpn_l2tp"))]
        wan6_up = bool(by_name.get("wan6", {}).get("up"))
        wan_up = bool(by_name.get("wan", {}).get("up"))

        if "dslite" in net_uci:
            ds = net_uci["dslite"]
            enabled = str(ds.get("defaultroute", "1")) == "1"
            ds_entry = {
                "interface": "dslite",
                "up": bool(wan6_up and enabled),
                "pending": False,
                "available": wan6_up,
                "autostart": enabled,
                "dynamic": False,
                "proto": ds.get("proto", "dslite"),
                "device": ds.get("tunlink", "wan6"),
                "l3_device": "ds-dslite",
                "data": {},
            }
            if ds_entry["up"]:
                ds_entry["ipv4-address"] = [{"address": ds.get("ipaddress") or "192.0.0.2", "mask": 32}]
                ds_entry["route"] = [{"target": "0.0.0.0", "mask": 0, "nexthop": "0.0.0.0"}]
            else:
                ds_entry["errors"] = [{"subsystem": "interface", "code": "NO_DEVICE"}]
            ifaces.append(ds_entry)

        if "vpn_l2tp" in net_uci:
            l2 = net_uci["vpn_l2tp"]
            enabled = str(l2.get("disabled", "0")) != "1"
            l2_entry = {
                "interface": "vpn_l2tp",
                "up": bool(wan_up and enabled),
                "pending": False,
                "available": wan_up,
                "autostart": enabled,
                "dynamic": False,
                "proto": l2.get("proto", "l2tp"),
                "device": "l2tp-vpn_l2tp",
                "data": {},
            }
            ifaces.append(l2_entry)

        # 4. Dong bo bang dinh tuyen IPv4 / IPv6 tu LAN & static routes sang Routing > Routing
        self._sync_routing_tables(net_uci)

    @staticmethod
    def _load_ref_json(path, fallback):
        if os.path.exists(path):
            try:
                with open(path, "r", encoding="utf-8") as f:
                    return json.load(f)
            except Exception:
                pass
        return fallback

    def _sync_routing_tables(self, net_uci):
        api_dir = self.du_lieu.setdefault("api", {})
        lan_uci = net_uci.get("lan", {})
        lan_dev = lan_uci.get("device", "br-lan")
        wan_dev = net_uci.get("wan", {}).get("device", "pon0")

        # IPv4 route table
        base4 = self._load_ref_json(os.path.join(_REF_API, "exec_ip4_route.json"), {"code": 0, "stdout": ""})
        lo_lines = [ln for ln in base4.get("stdout", "").splitlines() if " dev lo " in ln]
        out4 = []
        ip4 = lan_uci.get("ipaddr", "192.168.1.1")
        mask4 = lan_uci.get("netmask", "255.255.255.0")
        try:
            iface4 = ipaddress.IPv4Interface(f"{ip4}/{mask4}")
            out4.append(f"{iface4.network.with_prefixlen} dev {lan_dev} scope link  src {iface4.ip} ")
        except Exception:
            pass
        out4.extend(lo_lines)
        try:
            iface4 = ipaddress.IPv4Interface(f"{ip4}/{mask4}")
            out4.append(f"local {iface4.ip} dev {lan_dev} table local scope host  src {iface4.ip} ")
            out4.append(f"broadcast {iface4.network.broadcast_address} dev {lan_dev} table local scope link  src {iface4.ip} ")
        except Exception:
            pass

        for sec in net_uci.values():
            if not isinstance(sec, dict) or sec.get(".type") != "route" or str(sec.get("disabled", "0")) == "1":
                continue
            tgt = sec.get("target")
            if not tgt:
                continue
            if "/" not in tgt and sec.get("netmask"):
                try:
                    tgt = str(ipaddress.IPv4Network(f"{tgt}/{sec['netmask']}", strict=False))
                except Exception:
                    pass
            dest = "default" if tgt in ("0.0.0.0/0", "0.0.0.0") else tgt
            iface = sec.get("interface", "lan")
            dev = net_uci.get(iface, {}).get("device") or {"lan": lan_dev, "wan": wan_dev, "loopback": "lo"}.get(iface, iface)
            parts = [dest]
            if sec.get("gateway"):
                parts.extend(["via", sec["gateway"]])
            parts.extend(["dev", dev, "proto", "static", "metric", str(sec.get("metric", 0))])
            if sec.get("table"):
                parts.extend(["table", str(sec["table"])])
            out4.append(" ".join(parts) + " ")
        api_dir["exec_ip4_route"] = {"code": 0, "stdout": "\n".join(out4) + ("\n" if out4 else "")}

        # IPv6 route table
        base6 = self._load_ref_json(os.path.join(_REF_API, "exec_ip6_route.json"), {"code": 0, "stdout": ""})
        out6 = [ln for ln in base6.get("stdout", "").splitlines() if ln]
        for sec in net_uci.values():
            if not isinstance(sec, dict) or sec.get(".type") != "route6" or str(sec.get("disabled", "0")) == "1":
                continue
            tgt = sec.get("target")
            if not tgt:
                continue
            dest = "default" if tgt in ("::/0", "::") else tgt
            iface = sec.get("interface", "lan")
            dev = net_uci.get(iface, {}).get("device") or {"lan": lan_dev, "wan": wan_dev, "loopback": "lo"}.get(iface, iface)
            parts = [dest]
            if sec.get("gateway"):
                parts.extend(["from", sec["gateway"]])
            parts.extend(["dev", dev, "proto", "static", "metric", str(sec.get("metric", 0))])
            out6.append(" ".join(parts) + " ")
        api_dir["exec_ip6_route"] = {"code": 0, "stdout": "\n".join(out6) + ("\n" if out6 else "")}

    # ------------------------------------------------------------------
    # Standard API / usecmapi helpers
    # ------------------------------------------------------------------
    def get_api(self, name):
        with self.lock:
            return copy.deepcopy(self.du_lieu.get("api", {}).get(name))

    def get_usecmapi_raw(self, method):
        with self.lock:
            return copy.deepcopy(self.du_lieu.get("usecmapi", {}).get(method))

    def get_usecmapi_inner(self, method):
        raw = self.get_usecmapi_raw(method)
        if isinstance(raw, dict) and isinstance(raw.get("data"), str):
            try:
                return json.loads(raw["data"])
            except Exception:
                return raw["data"]
        return raw

    def set_usecmapi_inner(self, method, inner_obj):
        with self.lock:
            val_str = json.dumps(inner_obj, ensure_ascii=False) if not isinstance(inner_obj, str) else inner_obj
            self.du_lieu.setdefault("usecmapi", {})[method] = {"data": val_str}
            self.luu()

    def set_mesh_alias(self, mac_addr, new_alias):
        """
        Muc 4: Cap nhat ten goi nho (Alias) cho AP hoac Client tu Topology,
        dong bo xuyen suot sang Topo SVG, bang ALL APs, bang ALL Clients,
        Popup chi tiet, va danh sach thiet bi tren trang Home.
        """
        if not mac_addr or not new_alias:
            return
        mac_l = mac_addr.lower()
        with self.lock:
            # 1. Topology Controller / ALL APs
            topo = self.get_usecmapi_inner("webagent_mesh_get_topodata_info")
            if isinstance(topo, dict):
                ctrl = topo.get("GetTopoData", {}).get("controllerData", {})
                if ctrl.get("MacAddr", "").lower() == mac_l:
                    ctrl["DeviceName"] = new_alias
                for lay in ("agentlay1", "agentlay2"):
                    layer_obj = topo.get("GetTopoData", {}).get(lay, {})
                    for k, v in layer_obj.items():
                        if isinstance(v, dict) and v.get("MacAddr", "").lower() == mac_l:
                            v["DeviceName"] = new_alias
                self.set_usecmapi_inner("webagent_mesh_get_topodata_info", topo)

            all_ap = self.get_usecmapi_inner("webagent_mesh_get_1905dev_info")
            if isinstance(all_ap, dict):
                aps = all_ap.get("GetALLAP", {})
                for k, v in aps.items():
                    if isinstance(v, dict) and v.get("MacAddr", "").lower() == mac_l:
                        v["DeviceName"] = new_alias
                self.set_usecmapi_inner("webagent_mesh_get_1905dev_info", all_ap)

            # 2. Topology ALL Clients
            all_cli = self.get_usecmapi_inner("webagent_mesh_get_all_non1905dev_info")
            if isinstance(all_cli, dict):
                clis = all_cli.get("GetALLClients", {})
                for k, v in clis.items():
                    if isinstance(v, dict) and v.get("MacAddr", "").lower() == mac_l:
                        v["HostName"] = new_alias
                self.set_usecmapi_inner("webagent_mesh_get_all_non1905dev_info", all_cli)

            # 3. Topology Popup Data
            pop = self.get_usecmapi_inner("webagent_mesh_get_non1905dev_info")
            if isinstance(pop, dict) and "GetPopData" in pop:
                pd = pop["GetPopData"]
                if isinstance(pd.get("master"), dict) and pd["master"].get("MacAddr", "").lower() == mac_l:
                    pd["master"]["DeviceName"] = new_alias
                for group in ("lan", "wlan2G", "wlan5G"):
                    grp = pd.get(group, {})
                    for k, v in grp.items():
                        if isinstance(v, dict) and v.get("MacAddr", "").lower() == mac_l:
                            v["HostName"] = new_alias
                self.set_usecmapi_inner("webagent_mesh_get_non1905dev_info", pop)

            # 4. Dong bo sang trang Home (LAN Access Devices)
            acc = self.get_usecmapi_inner("webagent_access_dev_get")
            if isinstance(acc, list):
                for dev in acc:
                    if isinstance(dev, dict) and dev.get("MACAddress", "").lower() == mac_l:
                        dev["HostName"] = new_alias
                self.set_usecmapi_inner("webagent_access_dev_get", acc)

            self.luu()

    def set_alg_config(self, cfg_dict):
        """Muc 4: Cap nhat trang thai ALG trong KHO va luu ben vung config.json."""
        alg_keys = (
            "IsSIPAlg", "IsFTPAlg", "IsH323Alg", "IsRTSPAlg",
            "IsPPTPAlg", "IsTFTPAlg", "IsL2TPAlg", "IsIPSECAlg",
        )
        with self.lock:
            cur = self.get_usecmapi_inner("webagent_alg_get")
            if not isinstance(cur, dict):
                cur = {"InstID": "IGD"}
            for k in alg_keys:
                if k in cfg_dict:
                    v = cfg_dict[k]
                    cur[k] = bool(int(v)) if str(v).isdigit() else bool(v)
            self.set_usecmapi_inner("webagent_alg_get", cur)

    # ------------------------------------------------------------------
    # WLAN handlers (Muc 4 — dong bo giua WLAN, Home, Status & uci.wireless)
    # ------------------------------------------------------------------
    def set_wlan_state(self, data_dict):
        items = (data_dict or {}).get("data", [])
        if not isinstance(items, list):
            return
        with self.lock:
            ws = self.get_usecmapi_inner("webagent_get_wlanstateconfig")
            basic = self.get_usecmapi_inner("webagent_get_basicstatus")
            wireless = self.du_lieu.setdefault("uci", {}).setdefault("wireless", {})
            by_inst = {str(x.get("InstID", "")): bool(x.get("RadioEnabled")) for x in items if isinstance(x, dict)}

            if isinstance(ws, dict) and isinstance(ws.get("data"), list):
                for e in ws["data"]:
                    iid = e.get("InstID")
                    if iid in by_inst:
                        e["RadioEnabled"] = 1 if by_inst[iid] else 0
                self.set_usecmapi_inner("webagent_get_wlanstateconfig", ws)

            if isinstance(basic, dict) and isinstance(basic.get("data"), list):
                for e in basic["data"]:
                    band = e.get("X_ZTE-COM_OperatingFrequencyBand")
                    if band == "2.4GHz" and "IGD.LD.WLAN1" in by_inst:
                        e["RadioEnabled"] = by_inst["IGD.LD.WLAN1"]
                    elif band == "5GHz" and "IGD.LD.WLAN5" in by_inst:
                        e["RadioEnabled"] = by_inst["IGD.LD.WLAN5"]
                self.set_usecmapi_inner("webagent_get_basicstatus", basic)

            if "IGD.LD.WLAN1" in by_inst and "wifi0" in wireless:
                wireless["wifi0"]["disabled"] = "0" if by_inst["IGD.LD.WLAN1"] else "1"
            if "IGD.LD.WLAN5" in by_inst and "wifi1" in wireless:
                wireless["wifi1"]["disabled"] = "0" if by_inst["IGD.LD.WLAN5"] else "1"
            self.luu()

    def set_wlan_timer(self, data_dict):
        inner = (data_dict or {}).get("data")
        if not isinstance(inner, dict):
            return
        with self.lock:
            cur = self.get_usecmapi_inner("webagent_get_wlantimerswitch")
            if not isinstance(cur, dict) or not isinstance(cur.get("data"), dict):
                cur = {"data": {}}
            d = cur["data"]
            for k in ("Enable", "WiFiAction", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"):
                if k in inner:
                    d[k] = 1 if inner[k] else 0
            for k in ("StarTime", "EndTime"):
                if k in inner:
                    d[k] = str(inner[k])
            self.set_usecmapi_inner("webagent_get_wlantimerswitch", cur)

    def set_wlan_global_info(self, cfg_dict):
        iid = (cfg_dict or {}).get("InstID")
        if not iid:
            return
        allowed = (
            "Channel", "AutoChannelEnable", "Standard", "RegulatoryDomain",
            "BandWidth", "SGI", "X_ZTE-COM_BeaconPeriod", "TransmitPower",
        )
        with self.lock:
            gi = self.get_usecmapi_inner("get_wlan_info")
            if isinstance(gi, dict) and isinstance(gi.get("WLANBasicAd"), list):
                for entry in gi["WLANBasicAd"]:
                    if entry.get("InstID") == iid:
                        for k in allowed:
                            if k in cfg_dict:
                                entry[k] = cfg_dict[k]
                self.set_usecmapi_inner("get_wlan_info", gi)

            basic = self.get_usecmapi_inner("webagent_get_basicstatus")
            band = "5GHz" if "WLAN5" in iid else "2.4GHz"
            if isinstance(basic, dict) and isinstance(basic.get("data"), list) and "Channel" in cfg_dict:
                for e in basic["data"]:
                    if e.get("X_ZTE-COM_OperatingFrequencyBand") == band:
                        e["Channel"] = int(cfg_dict["Channel"])
                self.set_usecmapi_inner("webagent_get_basicstatus", basic)

            wdev = "wifi1" if "WLAN5" in iid else "wifi0"
            wireless = self.du_lieu.setdefault("uci", {}).setdefault("wireless", {})
            if wdev in wireless:
                if "AutoChannelEnable" in cfg_dict and "Channel" in cfg_dict:
                    wireless[wdev]["channel"] = "auto" if cfg_dict["AutoChannelEnable"] else str(cfg_dict["Channel"])
                if "X_ZTE-COM_BeaconPeriod" in cfg_dict:
                    wireless[wdev]["beacon_int"] = str(cfg_dict["X_ZTE-COM_BeaconPeriod"])
                if "RegulatoryDomain" in cfg_dict:
                    wireless[wdev]["country"] = str(cfg_dict["RegulatoryDomain"])[:2]
            self.luu()

    def set_wlan_ssid_config(self, cfg_dict):
        iid = (cfg_dict or {}).get("InstID")
        if not iid:
            return
        bool_int_keys = ("Enable", "SSIDAdvertisementEnabled", "X_ZTE-COM_SSIDIsolation")
        str_keys = (
            "SSID", "BeaconType", "WPAEncryptionModes", "WPAAuthenticationMode",
            "IEEE11iEncryptionModes", "IEEE11iAuthenticationMode",
            "WPA3EncryptionModes", "WPA3AuthenticationMode", "KeyPassphrase",
        )
        int_keys = ("ForceWiFi5", "X_ZTE-COM_MaxUserNum")
        with self.lock:
            sc = self.get_usecmapi_inner("webagent_get_wlanssidconfig")
            if isinstance(sc, dict) and isinstance(sc.get("WLANSSID"), list):
                for entry in sc["WLANSSID"]:
                    if entry.get("InstID") == iid:
                        for k in bool_int_keys:
                            if k in cfg_dict:
                                entry[k] = 1 if cfg_dict[k] else 0
                        for k in str_keys:
                            if k in cfg_dict and cfg_dict[k] is not None:
                                entry[k] = str(cfg_dict[k])
                        for k in int_keys:
                            if k in cfg_dict:
                                entry[k] = int(cfg_dict[k])
                self.set_usecmapi_inner("webagent_get_wlanssidconfig", sc)

            idx_m = re.search(r"(\d+)$", iid)
            if idx_m:
                num = int(idx_m.group(1))
                alias = f"SSID{num}"
                st = self.get_usecmapi_inner("webagent_get_status")
                if isinstance(st, dict) and isinstance(st.get("WLANSSID"), list):
                    for se in st["WLANSSID"]:
                        if se.get("X_ZTE-COM_Alias") == alias:
                            if "Enable" in cfg_dict:
                                se["Enable"] = bool(cfg_dict["Enable"])
                            if "SSID" in cfg_dict:
                                se["Name"] = str(cfg_dict["SSID"])
                            for k in str_keys:
                                if k in se and k in cfg_dict:
                                    se[k] = str(cfg_dict[k])
                    self.set_usecmapi_inner("webagent_get_status", st)

                uci_name = f"wlan{num - 1}" if num <= 4 else f"wlan{num}"
                wireless = self.du_lieu.setdefault("uci", {}).setdefault("wireless", {})
                if uci_name in wireless:
                    if "Enable" in cfg_dict:
                        wireless[uci_name]["disabled"] = "0" if cfg_dict["Enable"] else "1"
                    if "SSID" in cfg_dict:
                        wireless[uci_name]["ssid"] = str(cfg_dict["SSID"])
                    if "KeyPassphrase" in cfg_dict:
                        wireless[uci_name]["key"] = str(cfg_dict["KeyPassphrase"])
                    if "SSIDAdvertisementEnabled" in cfg_dict:
                        wireless[uci_name]["hidden"] = "0" if cfg_dict["SSIDAdvertisementEnabled"] else "1"
                    if "X_ZTE-COM_MaxUserNum" in cfg_dict:
                        wireless[uci_name]["maxsta"] = str(cfg_dict["X_ZTE-COM_MaxUserNum"])

                # Dong bo 2.4G -> 5G khi Band Steering dang bat (WLAN1->5, WLAN2->6, WLAN3->7, WLAN4->8)
                bs_flags = (self.get_usecmapi_inner("webagent_get_bandsteering") or {}).get("BandSteering", {})
                bs_key_map = {
                    1: ("BandSteeringEnable", "IGD.LD.WLAN5"),
                    2: ("BandSteeringEnableSSID2", "IGD.LD.WLAN6"),
                    3: ("BandSteeringEnableSSID3", "IGD.LD.WLAN7"),
                    4: ("BandSteeringEnableSSID4", "IGD.LD.WLAN8"),
                }
                if num in bs_key_map and bs_flags.get(bs_key_map[num][0]):
                    pair_iid = bs_key_map[num][1]
                    pair_num = num + 4
                    pair_alias = f"SSID{pair_num}"
                    if isinstance(sc, dict) and isinstance(sc.get("WLANSSID"), list):
                        for entry in sc["WLANSSID"]:
                            if entry.get("InstID") == pair_iid:
                                for k in bool_int_keys:
                                    if k in cfg_dict:
                                        entry[k] = 1 if cfg_dict[k] else 0
                                for k in str_keys:
                                    if k in cfg_dict and cfg_dict[k] is not None:
                                        entry[k] = str(cfg_dict[k])
                                for k in int_keys:
                                    if k in cfg_dict:
                                        entry[k] = int(cfg_dict[k])
                        self.set_usecmapi_inner("webagent_get_wlanssidconfig", sc)
                    if isinstance(st, dict) and isinstance(st.get("WLANSSID"), list):
                        for se in st["WLANSSID"]:
                            if se.get("X_ZTE-COM_Alias") == pair_alias:
                                if "Enable" in cfg_dict:
                                    se["Enable"] = bool(cfg_dict["Enable"])
                                if "SSID" in cfg_dict:
                                    se["Name"] = str(cfg_dict["SSID"])
                                for k in str_keys:
                                    if k in se and k in cfg_dict:
                                        se[k] = str(cfg_dict[k])
                        self.set_usecmapi_inner("webagent_get_status", st)
                    pair_uci = f"wlan{pair_num}"
                    if pair_uci in wireless:
                        if "Enable" in cfg_dict:
                            wireless[pair_uci]["disabled"] = "0" if cfg_dict["Enable"] else "1"
                        if "SSID" in cfg_dict:
                            wireless[pair_uci]["ssid"] = str(cfg_dict["SSID"])
                        if "KeyPassphrase" in cfg_dict:
                            wireless[pair_uci]["key"] = str(cfg_dict["KeyPassphrase"])
            self.du_lieu["_webgui_touched"] = True
            self.luu()

    def set_wlan_control_mode(self, data_dict):
        items = (data_dict or {}).get("data")
        if isinstance(items, list):
            clean = [{"ACLPolicy": x.get("ACLPolicy", "Disabled")} for x in items if isinstance(x, dict)]
            self.set_usecmapi_inner("webagent_get_controlmode", {"data": clean})

    def add_wlan_control_rule(self, data_dict):
        iface = (data_dict or {}).get("Interface", "IGD.LD.WLAN1")
        name = str((data_dict or {}).get("Name", "")).strip()
        mac = str((data_dict or {}).get("MACAddress", "")).strip()
        idx_m = re.search(r"(\d+)$", iface)
        ssid_key = f"SSID{idx_m.group(1)}" if idx_m else "SSID1"
        with self.lock:
            cur = self.get_usecmapi_inner("webagent_get_controlrule")
            if not isinstance(cur, dict):
                cur = {}
            data_obj = cur.get("data") if isinstance(cur.get("data"), dict) else {}
            cur_list = data_obj.setdefault(ssid_key, [])
            used_nums = []
            for it in cur_list:
                m = re.search(r"\.ACL(\d+)$", str(it.get("InstID", "")))
                if m:
                    used_nums.append(int(m.group(1)))
            next_n = max(used_nums, default=0) + 1
            req_id = str((data_dict or {}).get("InstID", "-1"))
            updated = False
            if req_id != "-1":
                for it in cur_list:
                    if it.get("InstID") == req_id:
                        it["Name"] = name
                        it["MACAddress"] = mac
                        updated = True
                        break
            if not updated:
                cur_list.append({"InstID": f"{iface}.ACL{next_n}", "MACAddress": mac, "Name": name})
            self.set_usecmapi_inner("webagent_get_controlrule", {"data": data_obj} if data_obj else {})

    def del_wlan_control_rule(self, data_dict):
        inst_id = str((data_dict or {}).get("InstID", ""))
        if not inst_id:
            return
        with self.lock:
            cur = self.get_usecmapi_inner("webagent_get_controlrule")
            if not isinstance(cur, dict):
                return
            data_obj = cur.get("data") if isinstance(cur.get("data"), dict) else {}
            for sk in list(data_obj.keys()):
                if isinstance(data_obj[sk], list):
                    data_obj[sk] = [it for it in data_obj[sk] if it.get("InstID") != inst_id]
                    if not data_obj[sk]:
                        del data_obj[sk]
            self.set_usecmapi_inner("webagent_get_controlrule", {"data": data_obj} if data_obj else {})

    def set_wlan_wps(self, data_dict):
        iid = (data_dict or {}).get("InstID")
        if not iid:
            return
        with self.lock:
            cur = self.get_usecmapi_inner("webagent_get_wps")
            if isinstance(cur, dict) and isinstance(cur.get("data"), list):
                for entry in cur["data"]:
                    if entry.get("InstID") == iid:
                        if "Enable" in data_dict:
                            entry["Enable"] = 1 if data_dict["Enable"] else 0
                        if "ConfigMethodsEnabled" in data_dict:
                            entry["ConfigMethodsEnabled"] = str(data_dict["ConfigMethodsEnabled"])
                self.set_usecmapi_inner("webagent_get_wps", cur)

    def set_mesh_enable(self, data_dict):
        inner = (data_dict or {}).get("data", {})
        if isinstance(inner, dict) and "Enable" in inner:
            with self.lock:
                self.du_lieu["_mesh_setting_saved"] = True
                self.du_lieu["_webgui_touched"] = True
                self.set_usecmapi_inner("webagent_get_meshenable", {"data": {"Enable": 1 if inner["Enable"] else 0}})

    def set_mesh_roam_threshold(self, data_dict):
        with self.lock:
            cur = self.get_usecmapi_inner("webagent_get_meshroamthreshold")
            if not isinstance(cur, dict) or not isinstance(cur.get("data"), dict):
                cur = {"data": {}}
            for k in ("RoamRssiLmt24G", "RoamRssiLmt5G"):
                if k in (data_dict or {}):
                    cur["data"][k] = int(data_dict[k])
            self.du_lieu["_mesh_setting_saved"] = True
            self.du_lieu["_webgui_touched"] = True
            self.set_usecmapi_inner("webagent_get_meshroamthreshold", cur)

    def set_mesh_topology_nodes(self, nodes, root_info=None, clients=None):
        """Dong bo danh sach Agent & Client vao trang Topology (topo_v2.js)."""
        with self.lock:
            topo = self.get_usecmapi_inner("webagent_mesh_get_topodata_info")
            if not isinstance(topo, dict):
                topo = {"GetTopoData": {"controllerData": {}, "agentlay1": {"MGET_INST_NUM": 0}, "agentlay2": {"MGET_INST_NUM": 0}}}
            gtd = topo.setdefault("GetTopoData", {})
            ctrl = gtd.setdefault("controllerData", {})
            if isinstance(root_info, dict):
                if root_info.get("name"):
                    ctrl["DeviceName"] = str(root_info["name"])
                if root_info.get("ip"):
                    ctrl["IpAddr"] = str(root_info["ip"])
                if root_info.get("mac"):
                    ctrl["MacAddr"] = str(root_info["mac"]).lower()
            ctrl.setdefault("DeviceName", "ZTE:F6201B")
            ctrl.setdefault("IpAddr", "192.168.1.1")
            ctrl.setdefault("MacAddr", "d4:61:95:a4:b3:1f")
            ctrl["instID"] = "MESH.CONTROLLER"
            ctrl["AccessType"] = "connecting"

            valid_nodes = [n for n in (nodes or []) if isinstance(n, dict)]
            agentlay1 = {"MGET_INST_NUM": len(valid_nodes)}
            ctrl["accdevCount"] = len(valid_nodes)

            all_ap = self.get_usecmapi_inner("webagent_mesh_get_1905dev_info")
            if not isinstance(all_ap, dict):
                all_ap = {"GetALLAP": {}}
            ctrl_ap = {
                "BhStaDataUpBpsRate": 0,
                "BhStaRssi": 0,
                "DeviceName": ctrl.get("DeviceName", "ZTE:F6201B"),
                "RxPower": 0,
                "TxPower": 0,
                "MacAddr": ctrl.get("MacAddr", "d4:61:95:a4:b3:1f"),
                "AssocTime": ctrl.get("AssocTime", 2573),
                "SerialNumber": "D46195A4B31F",
                "IF_ERRORID": 0,
                "IpAddr": ctrl.get("IpAddr", "192.168.1.1"),
                "instID": "MESH.CONTROLLER",
                "LinkSpeed": 0,
                "GPONSN": "ZTEGDA783ED7",
                "role": "controller",
                "SoftwareVer": ctrl.get("SoftwareVer", "V9.3.50P10N4C"),
                "AccessType": "connecting",
                "BhStaSnr": 0,
                "BhStaDataDownBpsRate": 0,
            }
            ap_dict = {"1": ctrl_ap, "MGET_INST_NUM": 1 + len(valid_nodes)}

            for idx, node in enumerate(valid_nodes, start=1):
                backhaul = str(node.get("backhaul") or "Ethernet")
                access = "5G" if ("wi-fi" in backhaul.lower() or "wifi" in backhaul.lower()) else "ETH"
                rssi = int(node.get("rssi") or (-42 if access == "5G" else 0))
                mac = str(node.get("mac") or f"5c:1a:6f:c3:a2:{idx:02x}").lower()
                ip_addr = str(node.get("ip") or node.get("lanIp") or f"192.168.1.{200 + idx - 1}")
                dev_name = str(node.get("name") or node.get("model") or f"AP-AX3000CV2-{idx}")
                inst_id = f"MESH.AGENT.{idx}"
                agent_entry = {
                    "BhStaDataUpBpsRate": 0,
                    "BhStaRssi": rssi,
                    "DeviceName": dev_name,
                    "RxPower": 0,
                    "TxPower": 0,
                    "MacAddr": mac,
                    "AssocTime": 120,
                    "SerialNumber": f"FPTAGENT{idx:04d}",
                    "IF_ERRORID": 0,
                    "IpAddr": ip_addr,
                    "instID": inst_id,
                    "instID_Parent": "MESH.CONTROLLER",
                    "LinkSpeed": 1000 if access == "ETH" else 1200,
                    "GPONSN": "",
                    "SoftwareVer": "0.5.3",
                    "AccessType": access,
                    "accdevCount": 0,
                    "BhStaSnr": 35 if access == "5G" else 0,
                    "BhStaDataDownBpsRate": 0,
                }
                agentlay1[str(idx)] = agent_entry
                ap_entry = dict(agent_entry)
                ap_entry["role"] = "agent"
                ap_dict[str(idx + 1)] = ap_entry

            gtd["agentlay1"] = agentlay1
            gtd["agentlay2"] = {"MGET_INST_NUM": 0}
            all_ap["GetALLAP"] = ap_dict
            self.set_usecmapi_inner("webagent_mesh_get_topodata_info", topo)
            self.set_usecmapi_inner("webagent_mesh_get_1905dev_info", all_ap)

            if clients is not None:
                valid_clients = [c for c in clients if isinstance(c, dict)]
                cli_dict = {"MGET_INST_NUM": len(valid_clients)}
                for idx, c in enumerate(valid_clients, start=1):
                    band = str(c.get("band") or "Ethernet")
                    access = "ETH" if "ethernet" in band.lower() or "lan" in band.lower() else "5G"
                    cli_dict[str(idx)] = {
                        "HostName": str(c.get("name") or f"Client-{idx}"),
                        "MacAddr": str(c.get("mac") or f"D8:43:AE:2E:65:{idx:02X}").lower(),
                        "IpAddr": str(c.get("ip") or f"192.168.1.{50 + idx}"),
                        "parentType": str(c.get("connected_to") or ctrl.get("DeviceName", "ZTE:F6201B")),
                        "AccessType": access,
                        "Rssi": int(c.get("rssi") or (-42 if access != "ETH" else 0)),
                        "SNR": 32 if access != "ETH" else 0,
                    }
                self.set_usecmapi_inner("webagent_mesh_get_all_non1905dev_info", {"GetALLClients": cli_dict})
            self.luu()

    def set_bandsteering(self, data_dict):
        bool_keys = (
            "BandSteeringEnable", "BandSteeringEnableSSID2",
            "BandSteeringEnableSSID3", "BandSteeringEnableSSID4",
        )
        int_keys = ("RssiThreshold2g", "RssiThreshold5g")
        with self.lock:
            cur = self.get_usecmapi_inner("webagent_get_bandsteering")
            if not isinstance(cur, dict) or not isinstance(cur.get("BandSteering"), dict):
                cur = {"BandSteering": {}}
            bs = cur["BandSteering"]
            for k in bool_keys:
                if k in (data_dict or {}):
                    bs[k] = 1 if data_dict[k] else 0
            for k in int_keys:
                if k in (data_dict or {}):
                    bs[k] = int(data_dict[k])
            self.set_usecmapi_inner("webagent_get_bandsteering", cur)

    @staticmethod
    def _coerce_bool(val):
        if isinstance(val, str):
            return val.strip().lower() in ("1", "true", "yes", "on")
        return bool(val)

    @classmethod
    def _coerce_01(cls, val):
        return 1 if cls._coerce_bool(val) else 0

    def set_schedule_reboot(self, data_dict):
        cur = self.get_usecmapi_inner("webagent_get_schedule_reboot")
        if isinstance(cur, dict) and isinstance(data_dict, dict):
            rb = cur.setdefault("Reboot", {})
            for day_key in ("Enable", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"):
                if day_key in data_dict:
                    rb[day_key] = self._coerce_01(data_dict[day_key])
            if isinstance(data_dict.get("Time"), str) and data_dict["Time"].strip():
                rb["Time"] = data_dict["Time"].strip()
            self.set_usecmapi_inner("webagent_get_schedule_reboot", cur)

    def set_oss_log_conf(self, data_dict):
        cur = self.get_usecmapi_inner("webagent_OSS_log_conf_get")
        if isinstance(cur, dict) and isinstance(data_dict, dict):
            for bkey in ("LogEnable", "SecLogEnable", "ServiceEnable"):
                if bkey in data_dict:
                    cur[bkey] = self._coerce_bool(data_dict[bkey])
            if "LogLevel" in data_dict:
                try:
                    cur["LogLevel"] = int(data_dict["LogLevel"])
                except (TypeError, ValueError):
                    pass
            if isinstance(data_dict.get("ServiceIp"), str):
                cur["ServiceIp"] = data_dict["ServiceIp"].strip()
            self.set_usecmapi_inner("webagent_OSS_log_conf_get", cur)

    def set_mirror_conf(self, data_dict):
        cur = self.get_usecmapi_inner("webagent_mirror_get_conf")
        if isinstance(cur, dict) and isinstance(data_dict, dict):
            in_rows = data_dict.get("data")
            out_rows = cur.setdefault("data", [])
            if isinstance(in_rows, list) and in_rows and isinstance(in_rows[0], dict):
                src = in_rows[0]
                if out_rows and isinstance(out_rows[0], dict):
                    dst = out_rows[0]
                else:
                    dst = {"InstID": "", "MirrorSrc": "IGD.WANALL", "MirrorDest": "", "MirrorEnable": False}
                    out_rows.insert(0, dst)
                if "MirrorEnable" in src:
                    dst["MirrorEnable"] = self._coerce_bool(src["MirrorEnable"])
                for skey in ("MirrorSrc", "MirrorDest", "InstID"):
                    if isinstance(src.get(skey), str):
                        dst[skey] = src[skey]
                self.set_usecmapi_inner("webagent_mirror_get_conf", cur)

    def set_loopback_global_conf(self, data_dict):
        cur = self.get_usecmapi_inner("webagent_loopback_get_global_conf")
        if isinstance(cur, dict) and isinstance(data_dict, dict):
            if isinstance(data_dict.get("DMac"), str):
                cur["DMac"] = data_dict["DMac"].strip()
            for ikey in ("Ethertype", "Sendinterval", "RenewTime", "CheckInterval"):
                if ikey in data_dict:
                    try:
                        cur[ikey] = int(data_dict[ikey])
                    except (TypeError, ValueError):
                        pass
            self.set_usecmapi_inner("webagent_loopback_get_global_conf", cur)

    def set_loopback_port_conf(self, data_payload):
        rows = data_payload if isinstance(data_payload, list) else (data_payload.get("data") if isinstance(data_payload, dict) else None)
        cur = self.get_usecmapi_inner("webagent_loopback_get_port_conf")
        if not (isinstance(cur, dict) and isinstance(rows, list)):
            return
        existing = cur.setdefault("data", [])
        by_port = {str(r.get("PortName", "")): r for r in existing if isinstance(r, dict)}
        for row in rows:
            if not isinstance(row, dict):
                continue
            pname = str(row.get("PortName", ""))
            target = by_port.get(pname)
            if target is None:
                target = {"InstID": str(row.get("InstID", "")), "PortName": pname}
                existing.append(target)
                by_port[pname] = target
            for flag in ("PortLoopbackEnable", "PortAlarmEnable", "PortDisLoopedEnable"):
                if flag in row:
                    target[flag] = self._coerce_01(row[flag])
        self.set_usecmapi_inner("webagent_loopback_get_port_conf", cur)

    @staticmethod
    def _first_data_row(data_dict):
        if isinstance(data_dict, dict):
            rows = data_dict.get("data")
            if isinstance(rows, list) and rows and isinstance(rows[0], dict):
                return rows[0]
            return data_dict
        return {}

    def set_ip_limit_enable(self, data_dict):
        cur = self.get_usecmapi_inner("webagent_ip_limit_enable_get")
        if isinstance(cur, dict) and isinstance(data_dict, dict):
            if "IpEnable" in data_dict:
                cur["IpEnable"] = self._coerce_bool(data_dict["IpEnable"])
            if isinstance(data_dict.get("InstID"), str) and data_dict["InstID"].strip():
                cur["InstID"] = data_dict["InstID"].strip()
            self.set_usecmapi_inner("webagent_ip_limit_enable_get", cur)

    def _lookup_access_dev(self, ip_addr):
        devs = self.get_usecmapi_inner("webagent_access_dev_get")
        if not isinstance(devs, list):
            return None
        for d in devs:
            if isinstance(d, dict) and str(d.get("IPAddress", "")).strip() == ip_addr:
                return d
        return None

    @staticmethod
    def _infer_interface_type(dev):
        if not isinstance(dev, dict):
            return 0
        alias = str(dev.get("AliasName", "")).lower()
        if alias.startswith("eth"):
            return 1
        if any(k in alias for k in ("wl", "ra", "ath", "wifi")):
            return 3
        return 0

    def set_ip_limit_rule(self, data_dict):
        cur = self.get_usecmapi_inner("webagent_ip_limit_get")
        if not (isinstance(cur, dict) and isinstance(data_dict, dict)):
            return
        rows = cur.setdefault("IPRateLimit", [])
        inst_id = str(data_dict.get("InstID", "")).strip()
        ip_addr = str(data_dict.get("IpAddress", "")).strip()

        if inst_id and not ip_addr:
            cur["IPRateLimit"] = [r for r in rows if isinstance(r, dict) and str(r.get("InstID", "")) != inst_id]
            self.set_usecmapi_inner("webagent_ip_limit_get", cur)
            return

        if not ip_addr:
            return

        dev = self._lookup_access_dev(ip_addr)
        mac_val = str(data_dict.get("MACAddress") or (dev.get("MACAddress") if dev else "") or "00:00:00:00:00:00")
        host_val = str(data_dict["HostName"]) if data_dict.get("HostName") is not None else str((dev.get("HostName") if dev else "") or "")
        itype_val = self._infer_interface_type(dev) if dev else int(data_dict.get("InterfaceType", 0) if str(data_dict.get("InterfaceType", "")).isdigit() else 0)
        up_bw = str(data_dict.get("UpBW", "")).strip()
        ds_bw = str(data_dict.get("DsBW", "")).strip()

        target = next((r for r in rows if isinstance(r, dict) and str(r.get("InstID", "")) == inst_id), None) if inst_id else None
        if target is None:
            max_idx = 0
            for r in rows:
                m = re.match(r"^DEV\.IpLimit(\d+)$", str((r or {}).get("InstID", "")))
                if m:
                    max_idx = max(max_idx, int(m.group(1)))
            new_id = inst_id or f"DEV.IpLimit{max_idx + 1}"
            rows.append(
                {
                    "InstID": new_id,
                    "MACAddress": mac_val,
                    "DsBW": ds_bw,
                    "IpAddress": ip_addr,
                    "UpBW": up_bw,
                    "InterfaceType": itype_val,
                    "HostName": host_val,
                }
            )
        else:
            target["IpAddress"] = ip_addr
            if up_bw:
                target["UpBW"] = up_bw
            if ds_bw:
                target["DsBW"] = ds_bw
            target["MACAddress"] = mac_val
            target["HostName"] = host_val
            target["InterfaceType"] = itype_val
        self.set_usecmapi_inner("webagent_ip_limit_get", cur)

    def set_igmp_wlan_en(self, data_dict):
        row = self._first_data_row(data_dict)
        cur = self.get_usecmapi_inner("webagent_igmp_get_wlan_en")
        if isinstance(cur, dict) and "Enable" in row:
            cur["Enable"] = self._coerce_bool(row["Enable"])
            self.set_usecmapi_inner("webagent_igmp_get_wlan_en", cur)

    def set_pon_loid_flash(self, data_dict):
        row = self._first_data_row(data_dict)
        cur = self.get_usecmapi_inner("webagent_pon_get_loid_and_pwd")
        if isinstance(cur, dict):
            for key in ("loid", "loidPwd"):
                if isinstance(row.get(key), str):
                    cur[key] = row[key]
            self.set_usecmapi_inner("webagent_pon_get_loid_and_pwd", cur)

    def set_pon_pwd_web(self, data_dict):
        row = self._first_data_row(data_dict)
        cur = self.get_usecmapi_inner("webagent_pon_get_pwd_web")
        if isinstance(cur, dict) and isinstance(row.get("asciiPwd"), str):
            cur["asciiPwd"] = row["asciiPwd"]
            self.set_usecmapi_inner("webagent_pon_get_pwd_web", cur)


_USER_STORES = {}
_USER_LAST_SEEN = {}
_STORE_LOCK = threading.RLock()
_STORE_CTX = threading.local()
_MAX_SESSIONS = max(
    200,
    int(
        os.environ.get("FTC_AX3000GZV3_MAX_SESSIONS")
        or os.environ.get("FTC_SIM_LIGHT_MAX_SESSIONS")
        or "2500"
    ),
)
_SESSION_TTL_SEC = max(60, int(os.environ.get("FTC_SIM_SESSION_TTL", "1800") or 1800))


def bind_user(user_key=None):
    _STORE_CTX.key = str(user_key or "").strip() or "default"


def current_user_key():
    return getattr(_STORE_CTX, "key", "default")


def _gc_user_stores_unlocked(now, reserve_slot=False):
    expired = [
        k for k, ts in _USER_LAST_SEEN.items()
        if k != "default" and (now - ts) > _SESSION_TTL_SEC
    ]
    for k in expired:
        _USER_STORES.pop(k, None)
        _USER_LAST_SEEN.pop(k, None)
    limit = max(1, _MAX_SESSIONS - (1 if reserve_slot else 0))
    if len(_USER_STORES) > limit:
        oldest = sorted(
            ((ts, k) for k, ts in _USER_LAST_SEEN.items() if k != "default"),
            key=lambda item: item[0],
        )
        excess = len(_USER_STORES) - limit
        for _, k in oldest[:excess]:
            _USER_STORES.pop(k, None)
            _USER_LAST_SEEN.pop(k, None)


def get_user_store(user_key=None):
    key = str(user_key or "").strip() or current_user_key()
    now = time.time()
    with _STORE_LOCK:
        store = _USER_STORES.get(key)
        if store is None:
            if len(_USER_STORES) >= _MAX_SESSIONS:
                _gc_user_stores_unlocked(now, reserve_slot=True)
            if key == "default":
                store = KhoCauHinh(tep_luu=TEP_LUU_MAC_DINH, persist=True)
            else:
                store = KhoCauHinh(tep_luu=None, persist=False)
            _USER_STORES[key] = store
        _USER_LAST_SEEN[key] = now
        return store


def reset_user_store(user_key=None):
    key = str(user_key or "").strip() or current_user_key()
    with _STORE_LOCK:
        store = _USER_STORES.get(key)
        if store is None:
            if key == "default":
                store = KhoCauHinh(tep_luu=TEP_LUU_MAC_DINH, persist=True)
            else:
                store = KhoCauHinh(tep_luu=None, persist=False)
            _USER_STORES[key] = store
        _USER_LAST_SEEN[key] = time.time()
    store.dat_lai_mac_dinh()


class _StoreProxy:
    def __getattr__(self, name):
        return getattr(get_user_store(), name)


KHO = _StoreProxy()
