#!/usr/bin/env python3
"""Kho cấu hình trung tâm (ConfigStore) cho FPT Mesh Router AX3000S (V2.0.4).

Khởi tạo mặc định từ bằng chứng thật trong reference/ubus/ubus_read_dump.json.
Quản lý toàn bộ 186 lời gọi /ubus theo chuẩn 4 mức độ trung thực:
  - Đọc và ghi qua một kho cấu hình duy nhất (state.json)
  - Đồng bộ 2 chiều giữa mọi trang liên quan (Mức 4)
  - Giải mã mật khẩu AES-128-CBC (key = ifkey, iv = '0'*16, PKCS7)
"""
from __future__ import annotations

import base64
import copy
import datetime as dt
import json
import os
import pathlib
import re
import threading
import time
from typing import Any

from cryptography.hazmat.primitives import padding
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

HERE = pathlib.Path(__file__).resolve().parent
DEV_DIR = HERE.parent
REF_DIR = DEV_DIR / "reference"
DUMP_PATH = REF_DIR / "ubus" / "ubus_read_dump.json"
STATE_PATH = HERE / "state.json"

STARTED_MONOTONIC = time.monotonic()

SERVICELIST_NAME = {
    1: "TR069",
    2: "INTERNET",
    3: "VOIP",
    4: "IPTV",
    5: "TR069_INTERNET",
    6: "TR069_VOIP",
    7: "VOIP_INTERNET",
    8: "TR069_VOIP_INTERNET",
}


def aes_decrypt_if_needed(value: Any, candidate_keys: list[str]) -> str:
    """Giải mã AES-128-CBC Base64 theo khóa ifkey; giữ nguyên nếu là chuỗi thường."""
    if not isinstance(value, str):
        return "" if value is None else str(value)
    if not value:
        return ""
    for key in candidate_keys:
        if not key or len(key.encode("utf-8")) != 16:
            continue
        try:
            raw = base64.b64decode(value, validate=True)
            if len(raw) == 0 or len(raw) % 16 != 0:
                continue
            cipher = Cipher(algorithms.AES(key.encode("utf-8")), modes.CBC(b"0" * 16))
            dec = cipher.decryptor()
            padded = dec.update(raw) + dec.finalize()
            unpadder = padding.PKCS7(128).unpadder()
            plain = unpadder.update(padded) + unpadder.finalize()
            return plain.decode("utf-8")
        except Exception:
            continue
    return value


def _dump_index() -> dict[tuple[str, str, str], dict[str, Any]]:
    records = json.loads(DUMP_PATH.read_text(encoding="utf-8"))
    out: dict[tuple[str, str, str], dict[str, Any]] = {}
    for rec in records:
        k_args = json.dumps(rec.get("args") or {}, sort_keys=True)
        out[(rec["object"], rec["method"], k_args)] = rec["response"]
    return out


def _res_payload(idx: dict[tuple[str, str, str], dict[str, Any]], obj: str, meth: str, args: dict | None = None, default: Any = None) -> Any:
    k = (obj, meth, json.dumps(args or {}, sort_keys=True))
    resp = idx.get(k, {})
    res = resp.get("result")
    if isinstance(res, list) and len(res) >= 2:
        return copy.deepcopy(res[1])
    return copy.deepcopy(default)


def build_initial_state() -> dict[str, Any]:
    """Dựng toàn bộ state mặc định trực tiếp từ bằng chứng thật trong reference/."""
    idx = _dump_index()

    devinfo = _res_payload(idx, "rtweb.devinfo", "get", {}, {})
    ifkey = devinfo.get("key") or "UBD5rObsoYRL2NgR"

    dhcp_1 = _res_payload(idx, "rtweb.dhcpserver", "get", {"mode": 1}, {})
    dhcp_2 = _res_payload(idx, "rtweb.dhcpserver", "get", {"mode": 2}, {})
    dhcp_state = {
        "dhcpmode": dhcp_1.get("dhcpmode", 1),
        "startip": dhcp_1.get("startip", "192.168.1.2"),
        "endip": dhcp_1.get("endip", "192.168.1.254"),
        "leasetime": dhcp_1.get("leasetime", 86400),
        "dnsmode": dhcp_1.get("dnsmode", 0),
        "pridns": dhcp_1.get("pridns", ""),
        "secdns": dhcp_1.get("secdns", ""),
        "relay": dhcp_2.get("relay", ""),
    }

    topo_raw = _res_payload(idx, "rtweb.mesh", "MeshTopyGet", {}, {}).get("TopologyInfo", "{}")
    try:
        topology = json.loads(topo_raw)
    except Exception:
        topology = {"topology information": []}

    return {
        "auth": {
            "users": {"admin": ["admin123", "admin"]},
            "changed": False,
            "ifkey": ifkey,
        },
        "device": devinfo,
        "sysinfo": _res_payload(idx, "rtweb.devinfo", "sysinfo", {}, {}),
        "system_info": _res_payload(idx, "system", "info", {}, {}),
        "system_board": _res_payload(idx, "system", "board", {}, {}),
        "info_system": _res_payload(idx, "basicControl.InfoSystem", "get", {}, {}),
        "fem_2g": _res_payload(idx, "diag.fem", "get_2G_status", {}, {}),
        "fem_5g": _res_payload(idx, "diag.fem", "get_5G_status", {}, {}),
        "features": {
            "ft_pppoe_static_ip_support": _res_payload(
                idx, "skapi.feature", "get", {"feature": "ft_pppoe_static_ip_support"}, {}
            ).get("ft_pppoe_static_ip_support", "1")
        },
        "portinfo": _res_payload(idx, "gwweb.portinfo", "show_portinfo", {}, {"portinfo": []}),
        "lanlist": _res_payload(idx, "gwweb.portinfo", "get_lanlist", {}, {}),
        "net_devices": {
            "br-lan": _res_payload(idx, "network.device", "status", {"name": "br-lan"}, {}),
            "ae_wan": _res_payload(idx, "network.device", "status", {"name": "ae_wan"}, {}),
        },
        "wan_configs": _res_payload(idx, "gwweb.wancfg", "getWanCfg", {}, {}).get("wan", []),
        "wan_statuses": _res_payload(idx, "gwweb.wancfg", "status", {}, {}).get("wan", []),
        "wan_phystatus": _res_payload(idx, "gwweb.wancfg", "phystatus", {}, {}),
        "wan_netstatus": _res_payload(idx, "gwweb.netstatus", "getNetStatus", {}, {"status": 0}),
        "wan_internet_status": _res_payload(idx, "gwweb.wancfg", "internet_status", {}, {"v4status": "down"}),
        "lan_cfg": _res_payload(idx, "rtweb.lancfg", "getLanCfg", {}, {}),
        "lan_stats": _res_payload(idx, "rtweb.lancfg", "getLanStats", {}, {"rtweb.lancfg": []}),
        "lan_v6": _res_payload(idx, "rtweb.lanv6cfg", "get", {}, {}),
        "dhcp_server": dhcp_state,
        "staticip": _res_payload(idx, "rtweb.staticip", "getStaticIP", {}, {}).get("staticip", {"entrynum": 0, "entries": []}),
        "sta_devices": _res_payload(idx, "rtweb.sta", "getStaInfo", {}, {}).get("staDevices", []),
        "static_route": _res_payload(idx, "rtweb.staticroute", "get_static_route", {}, {"route4": [], "route4_num": 0, "route6": [], "route6_num": 0}),
        "ntp": _res_payload(idx, "rtweb.ntp", "getNtp", {}, {}),
        "qos": {
            "com": _res_payload(idx, "gwweb.qos", "qoscom_get", {}, {}),
            "queue": _res_payload(idx, "gwweb.qos", "qosqueue_get", {}, {}).get("qos_queue", []),
            "policer": _res_payload(idx, "gwweb.qos", "qospolicer_get", {}, {}).get("qos_policer", []),
            "class": _res_payload(idx, "gwweb.qos", "qosclass_get", {}, {}).get("qos_class", []),
            "app": _res_payload(idx, "gwweb.qos", "qosapp_get", {}, {}).get("qos_app", []),
            "flow": _res_payload(idx, "gwweb.qos", "qosflow_get", {}, {}).get("qos_flow", []),
        },
        "wifi": {
            "mlo": _res_payload(idx, "rtweb.wifi", "wlanMLOGet", {}, {}),
            "info": _res_payload(idx, "rtweb.wifi", "wlanInfoGet", {}, {}),
            "global": _res_payload(idx, "rtweb.wifi", "wlanGlobalGet", {}, {}),
            "ap_client": _res_payload(idx, "rtweb.wifi", "wlanApClientGet", {}, {}),
            "bandsteering": _res_payload(idx, "rtweb.wifi", "wlanBandSteeringGet", {}, {}).get("cfg", []),
            "radios": _res_payload(idx, "rtweb.wifi", "wlanRadioGet", {"band": "all"}, {}).get("radios", []),
            "bss": _res_payload(idx, "rtweb.wifi", "wlanBasicGet", {"band": "all"}, {}).get("bss", []),
            "basic_stat": _res_payload(idx, "rtweb.wifi", "wlanBasicStat", {"band": "all"}, {}).get("bss", []),
            "wlan_sta": _res_payload(idx, "rtweb.wifi", "wlanStaGet", {}, {"bss": []}),
            "wps": {
                "2.4G": _res_payload(idx, "rtweb.wifi", "wlanWpsGet", {"band": "2.4G", "index": 1}, {}).get("radios", [{}])[0],
                "5G": _res_payload(idx, "rtweb.wifi", "wlanWpsGet", {"band": "5G", "index": 1}, {}).get("radios", [{}])[0],
            },
            "scan": {
                "2.4G": _res_payload(idx, "rtweb.wifi", "wlanScanResultGet", {"band": "2.4G"}, {}),
                "5G": _res_payload(idx, "rtweb.wifi", "wlanScanResultGet", {"band": "5G"}, {}),
            },
            "psq_limit": _res_payload(idx, "rtweb.wifi", "wlanPSQLimitGet", {}, {}).get("bss", []),
            "acl": _res_payload(idx, "rtweb.wifi.acl", "getWlanAcl", {}, {}).get("wlanacl", {"enable": 0, "mode": 0, "entrynum": 0, "entries": []}),
        },
        "mesh": {
            "cfg": _res_payload(idx, "rtweb.mesh", "wlanMeshGet", {}, {}),
            "topology": topology,
        },
        "firewall": {
            "level": _res_payload(idx, "rtweb.firewall", "getFwLevel", {}, {}).get("firewalllevel", {}),
            "acl": {
                "4_lan": _res_payload(idx, "rtweb.firewall", "getAclCfg", {"ipVersion": 4, "portType": "lan"}, {}),
                "4_wan": _res_payload(idx, "rtweb.firewall", "getAclCfg", {"ipVersion": 4, "portType": "wan"}, {}),
                "6_lan": _res_payload(idx, "rtweb.firewall", "getAclCfg", {"ipVersion": 6, "portType": "lan"}, {}),
                "6_wan": _res_payload(idx, "rtweb.firewall", "getAclCfg", {"ipVersion": 6, "portType": "wan"}, {}),
            },
            "alg": _res_payload(idx, "rtweb.firewall", "getAlgCfg", {}, {}),
            "dmz": _res_payload(idx, "rtweb.firewall", "getDMZCfg", {}, {}),
            "fullconenat": _res_payload(idx, "rtweb.firewall", "getFullConeNatCfg", {}, {}),
            "upnp_cfg": _res_payload(idx, "rtweb.firewall", "getUPnPCfg", {}, {"enable": 0}),
            "upnp_rules": _res_payload(idx, "luci.upnp", "get_status", {}, {"rules": []}).get("rules", []),
            "macfilter": _res_payload(idx, "rtweb.macfilter", "getMacFilter", {}, {}).get("macfilter", {"enable": 0, "mode": 0, "entries": [], "num": 0}),
            "urlfilter": _res_payload(idx, "rtweb.urlfilter", "getUrlFilter", {}, {}).get("urlfilter", {"enable": 0, "mode": 0, "num": 0, "entries": []}),
            "ipfilter_basic": _res_payload(idx, "rtweb.ipfilter", "getIpFilterBasic", {}, {"enable": 0, "mode": 0}),
            "ipfilter_item": _res_payload(idx, "rtweb.ipfilter", "getIpFilterItem", {}, {}).get("ipfilter", {"num": 0, "entries": []}),
            "schedule": _res_payload(idx, "gwweb.schedule", "getSchedule", {}, {}).get("schedule", {"num": 0, "entries": []}),
            "wanaccess": _res_payload(idx, "rtweb.wanaccess", "getWanAccess", {}, {}).get("wanaccess", []),
        },
        "system": {
            "log_conf": _res_payload(idx, "rtweb.system", "get_log_conf", {}, {}),
            "led_status": _res_payload(idx, "rtweb.system", "get_led_status", {}, {"led_off": False}),
            "schrestart": _res_payload(idx, "rtweb.system", "get_schrestart", {}, {}),
            "schwifi_fpt": _res_payload(idx, "rtweb.system", "get_schwifi_fpt", {}, {"wifitask": []}),
            "reboot_type": 0,
            "hidepage": _res_payload(idx, "rtweb.hidepage", "getCfg", {}, {}),
            "ssh_acc": _res_payload(idx, "gwweb.account", "get_ssh", {}, {"name": "", "pwd": ""}),
            "telnet_acc": _res_payload(idx, "gwweb.account", "get_telnet", {}, {"name": "", "pwd": ""}),
            "diag_progress": 100,
            "uploaded_files": {},
        },
        "tr069": {
            "status": _res_payload(idx, "gwweb.tr069", "get_tr069_status", {}, {"status": 1, "ACSstatus": 0}),
            "acs_cfg": _res_payload(idx, "gwweb.tr069", "get_acs_cfg", {}, {}),
            "acs_ssl_cfg": _res_payload(idx, "gwweb.tr069", "get_acs_ssl_cfg", {}, {"KeyPassword": ""}),
            "stun_cfg": _res_payload(idx, "gwweb.tr069", "get_stun_cfg", {}, {}),
        },
        "diag": {
            "dns_conf": _res_payload(idx, "diag.dns", "dns_conf_get", {"Taskid": 1}, {}),
            "dns_result": _res_payload(idx, "diag.dns", "dns_result", {"Taskid": 1}, {"Ori_data": ""}),
            "ping_conf": _res_payload(idx, "diag.ping", "ping_conf_get", {"Taskid": 1}, {}),
            "ping_result": _res_payload(idx, "diag.ping", "ping_result", {"Taskid": 1}, {"Ori_data": ""}),
            "tracert_conf": _res_payload(idx, "diag.tracert", "tracert_conf_get", {"Taskid": 1}, {}),
            "tracert_result": _res_payload(idx, "diag.tracert", "tracert_result", {"Taskid": 1}, {"Ori_data": ""}),
            "speedtest_status": _res_payload(idx, "diag.speedtest", "speedtest_status_get", {}, {"status": 0}),
            "speedtest_result": _res_payload(idx, "diag.speedtest", "speedtest_result_get", {}, {}),
            "pktcap": _res_payload(idx, "diag.pktcap", "pktcapture_res_get", {}, {"Enable": 0, "PktFilter": ""}),
            "pktmirror": _res_payload(idx, "diag.pktmirror", "pktmirror_conf_get", {}, {"Enable": 0, "Source": "", "Direction": 0, "Dest": ""}),
        },
        "advanced": {
            "virserver": _res_payload(idx, "gwweb.virserver", "get", {}, {"vircfg": []}).get("vircfg", []),
            "iptv": _res_payload(idx, "rtweb.iptv", "getIptvInfo", {}, {}),
            "ddns_list": _res_payload(idx, "rtweb.ddns", "getCfg", {}, {"total": 0, "ddns_list": []}).get("ddns_list", []),
            "ddns_status": {},
            "vpn_cfg": _res_payload(idx, "gwweb.vpn", "get", {}, {"vpncfg": []}).get("vpncfg", []),
            "vpn_info": _res_payload(idx, "gwweb.vpn", "info", {}, {"vpninfo": []}).get("vpninfo", []),
        },
        "uci": {
            "luci": {
                "main": {".type": "core", "lang": "en"},
                "languages": {".type": "languages", "en": "English"},
            }
        },
    }


def _next_index(items: list[dict], key: str = "index", start: int = 1) -> int:
    used = {int(it[key]) for it in items if key in it and str(it[key]).isdigit()}
    n = start
    while n in used:
        n += 1
    return n


_INITIAL_STATE_TEMPLATE: dict[str, Any] | None = None
_INITIAL_LOCK = threading.Lock()


def _get_initial_state_copy() -> dict[str, Any]:
    global _INITIAL_STATE_TEMPLATE
    if _INITIAL_STATE_TEMPLATE is None:
        with _INITIAL_LOCK:
            if _INITIAL_STATE_TEMPLATE is None:
                _INITIAL_STATE_TEMPLATE = build_initial_state()
    return copy.deepcopy(_INITIAL_STATE_TEMPLATE)


class ConfigStore:
    def __init__(self, path: pathlib.Path | None = STATE_PATH, persist: bool = True):
        self.path = path
        self._persist = bool(persist and path is not None)
        self._lock = threading.RLock()
        if self._persist and self.path is not None:
            if not self.path.exists():
                self._data = _get_initial_state_copy()
                self._save()
            else:
                self._data = json.loads(self.path.read_text(encoding="utf-8"))
        else:
            self._data = _get_initial_state_copy()

    def _save(self) -> None:
        if not self._persist or self.path is None:
            return
        self.path.write_text(
            json.dumps(self._data, indent=2, ensure_ascii=False), encoding="utf-8"
        )

    def reset(self) -> None:
        with self._lock:
            self._data = _get_initial_state_copy()
            self._save()

    def snapshot(self) -> dict[str, Any]:
        with self._lock:
            return copy.deepcopy(self._data)

    def get_ifkey(self) -> str:
        with self._lock:
            return self._data["auth"]["ifkey"]

    def check_password(self, username: str, raw_or_cipher: str, session_ifkey: str | None = None) -> bool:
        with self._lock:
            if username not in self._data["auth"]["users"]:
                return False
            keys = [k for k in (session_ifkey, self._data["auth"]["ifkey"]) if k]
            plain = aes_decrypt_if_needed(raw_or_cipher, keys)
            allowed = self._data["auth"]["users"][username]
            return plain in allowed or raw_or_cipher in allowed

    def register_upload(self, filename: str, size: int) -> None:
        with self._lock:
            self._data["system"]["uploaded_files"][filename] = {"size": size, "ts": int(time.time())}
            self._save()

    def get_treemenu_view_map(self, treemenu: dict) -> dict[str, str]:
        mapping: dict[str, str] = {}

        def walk(node: dict, parts: list[str]) -> None:
            act = node.get("action", {})
            if act.get("type") == "skview" and act.get("path"):
                mapping["/" + "/".join(parts)] = act["path"]
            for k, v in (node.get("children") or {}).items():
                walk(v, parts + [k])

        for k, v in treemenu.items():
            if isinstance(v, dict):
                walk(v, [k])
        return mapping

    # ------------------------------------------------------------------
    # Điều phối /ubus JSON-RPC
    # ------------------------------------------------------------------
    def handle_ubus(self, obj: str, meth: str, args: dict[str, Any] | None, session_ifkey: str | None = None) -> dict[str, Any]:
        """Trả về {"result": [...]} hoặc {"error": {"code": ..., "message": ...}}."""
        args = args or {}
        with self._lock:
            # --- Các object không tồn tại trên bản AX3000S Router ---
            if obj in ("gwweb.pon.sfu", "rtweb.poninfo"):
                return {"error": {"code": -32000, "message": "Object not found"}}

            if obj == "diag.speedtest" and meth == "speedtest_urlcfg_get":
                cur_url = self._data["diag"]["speedtest_result"].get("url", "")
                return {"result": [0, {"url_num": 0, "urllist": [{"url": cur_url}]}]}

            fn = getattr(self, f"_ubus_{obj.replace('.', '_')}__{meth}", None)
            if fn is not None:
                res = fn(args, session_ifkey)
                if isinstance(res, list):
                    return {"result": res}
                return {"result": [0, res]} if res is not None else {"result": [0]}

            # Fallback phân loại theo tên object/method
            if meth == "get" and obj == "skapi.feature":
                feat = args.get("feature")
                if not feat:
                    return {"result": [2]}
                return {"result": [0, {feat: self._data["features"].get(feat, "0")}]}

            return {"error": {"code": -32000, "message": f"Method not implemented: {obj}.{meth}"}}

    # -------------------- Nhóm 1: Device & System Info --------------------
    def _ubus_rtweb_devinfo__get(self, args: dict, session_ifkey: str | None) -> dict:
        d = copy.deepcopy(self._data["device"])
        if session_ifkey:
            d["key"] = session_ifkey
        return d

    def _ubus_rtweb_devinfo__sysinfo(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["sysinfo"])

    def _ubus_system__info(self, args: dict, _ik: str | None) -> dict:
        info = copy.deepcopy(self._data["system_info"])
        elapsed = int(time.monotonic() - STARTED_MONOTONIC)
        info["uptime"] = int(info.get("uptime", 1706)) + elapsed
        info["localtime"] = int(time.time())
        return info

    def _ubus_system__board(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["system_board"])

    def _ubus_basicControl_InfoSystem__get(self, args: dict, _ik: str | None) -> dict:
        res = copy.deepcopy(self._data["info_system"])
        elapsed = int(time.monotonic() - STARTED_MONOTONIC)
        res["systemstatus"]["uptime"] = float(int(res["systemstatus"].get("uptime", 1706)) + elapsed)
        return res

    def _ubus_diag_fem__get_2G_status(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["fem_2g"])

    def _ubus_diag_fem__get_5G_status(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["fem_5g"])

    def _ubus_gwweb_portinfo__show_portinfo(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["portinfo"])

    def _ubus_gwweb_portinfo__get_lanlist(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["lanlist"])

    def _ubus_network_device__status(self, args: dict, _ik: str | None) -> dict:
        name = args.get("name", "br-lan")
        return copy.deepcopy(self._data["net_devices"].get(name, self._data["net_devices"]["br-lan"]))

    # -------------------- Nhóm 1/2: WAN --------------------
    def _ubus_gwweb_netstatus__getNetStatus(self, args: dict, _ik: str | None) -> dict:
        up = any(w.get("v4_status") == "up" and w.get("enable") == 1 for w in self._data["wan_statuses"])
        return {"status": 1 if up else 0}

    def _ubus_gwweb_wancfg__status(self, args: dict, _ik: str | None) -> dict:
        return {"wan": copy.deepcopy(self._data["wan_statuses"])}

    def _ubus_gwweb_wancfg__getWanCfg(self, args: dict, _ik: str | None) -> dict:
        return {"wan": copy.deepcopy(self._data["wan_configs"])}

    def _ubus_gwweb_wancfg__internet_status(self, args: dict, _ik: str | None) -> dict:
        up = any(w.get("v4_status") == "up" and w.get("enable") == 1 for w in self._data["wan_statuses"])
        return {"v4status": "up" if up else "down"}

    def _ubus_gwweb_wancfg__phystatus(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["wan_phystatus"])

    def _build_gui_name(self, index: int, servicelist: int, networktype: str, vlanmode: int, vlanid: int) -> str:
        svc = SERVICELIST_NAME.get(int(servicelist), "INTERNET")
        mode_ch = "B" if "bridge" in networktype else "R"
        vid_str = str(vlanid) if int(vlanmode) == 2 and int(vlanid) > 0 else ""
        return f"{index}_{svc}_{mode_ch}_VID_{vid_str}"

    def _sync_wan_entry(self, idx: int, args: dict, session_ifkey: str | None, is_new: bool) -> None:
        keys = [k for k in (session_ifkey, self._data["auth"]["ifkey"]) if k]
        cfg = next((w for w in self._data["wan_configs"] if w["index"] == idx), None)
        st = next((w for w in self._data["wan_statuses"] if w["index"] == idx), None)
        if cfg is None:
            cfg = copy.deepcopy(self._data["wan_configs"][0]) if self._data["wan_configs"] else {}
            cfg["index"] = idx
            self._data["wan_configs"].append(cfg)
        if st is None:
            st = copy.deepcopy(self._data["wan_statuses"][0]) if self._data["wan_statuses"] else {}
            st["index"] = idx
            st["v4_secname"] = f"wan_{idx}"
            st["v6_secname"] = f"wan_{idx}_6"
            st["layer2interface"] = f"nas_{idx}"
            self._data["wan_statuses"].append(st)

        plain_pwd = aes_decrypt_if_needed(args.get("pppoepwd", cfg.get("pppoepwd", "")), keys)
        for k, v in args.items():
            if k == "pppoepwd":
                cfg[k] = plain_pwd
                st[k] = plain_pwd
            elif k in cfg or is_new:
                cfg[k] = v
                if k in st:
                    st[k] = v

        # Cập nhật các field dẫn xuất giữa wan_configs và wan_statuses
        net_type = cfg.get("networktype", "pppoe")
        svc = int(cfg.get("servicelist", 5))
        vlanmode = int(cfg.get("vlanmode", 1))
        vlanid = int(cfg.get("vlanid", 0))
        gui_name = self._build_gui_name(idx, svc, net_type, vlanmode, vlanid)
        cfg["GUIname"] = gui_name
        st["GUIname"] = gui_name
        st["enable"] = int(cfg.get("enable", 1))
        st["vlanmode"] = vlanmode
        st["vlanid"] = vlanid
        st["multivid"] = int(cfg.get("multivid", 0))
        st["vlanpri"] = int(cfg.get("vlanpri", 0))
        st["mtu"] = int(cfg.get("mtu", 1500))
        st["IPStack"] = int(cfg.get("IPStack", 3))
        st["is_defaultroute"] = int(cfg.get("is_defaultroute", 0))
        st["is_defaultroute_v6"] = int(cfg.get("is_defaultroute_v6", 0))
        st["v4_type"] = "bridge" if "bridge" in net_type else ("dhcp" if net_type == "dhcpv6" else net_type)
        st["v6_type"] = "" if st["IPStack"] == 1 else ("static" if net_type == "static" else "dhcpv6")
        st["layer3interface"] = f"pppoe-wan_{idx}" if net_type == "pppoe" else f"nas_{idx}"
        if net_type == "static":
            st["ipaddr"] = cfg.get("ipaddr", "")
            st["subnetmask"] = cfg.get("subnetmask", "")
            st["gateway"] = cfg.get("gateway", "")
            st["dns1"] = cfg.get("dns1", "")
            st["dns2"] = cfg.get("dns2", "")
            st["gua"] = cfg.get("gua", "")
            st["gatewayv6"] = cfg.get("gatewayv6", "")
            st["dns1v6"] = cfg.get("dns1v6", "")
            st["dns2v6"] = cfg.get("dns2v6", "")
            st["prefix"] = cfg.get("prefix", "")
        st["v4_status"] = "up" if (st["enable"] == 1 and net_type == "static") else st.get("v4_status", "down")
        self._save()

    def _ubus_gwweb_wancfg__add_WanConnection_encrypt(self, args: dict, session_ifkey: str | None) -> dict:
        idx = _next_index(self._data["wan_configs"])
        self._sync_wan_entry(idx, args, session_ifkey, is_new=True)
        return {"result": 0, "index": idx}

    def _ubus_gwweb_wancfg__setWanCfg_encrypt(self, args: dict, session_ifkey: str | None) -> dict:
        idx = int(args.get("index", 1))
        self._sync_wan_entry(idx, args, session_ifkey, is_new=False)
        return {"result": 0}

    def _ubus_gwweb_wancfg__del_WanConnection(self, args: dict, _ik: str | None) -> dict:
        idx = int(args.get("index", -1))
        self._data["wan_configs"] = [w for w in self._data["wan_configs"] if w.get("index") != idx]
        self._data["wan_statuses"] = [w for w in self._data["wan_statuses"] if w.get("index") != idx]
        self._save()
        return {"result": 0}

    # -------------------- Nhóm 2: LAN IPv4 / DHCP / Static IP / IPv6 --------------------
    def _ubus_rtweb_lancfg__getLanCfg(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["lan_cfg"])

    def _ubus_rtweb_lancfg__getLanStats(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["lan_stats"])

    def _ubus_rtweb_lancfg__setLanCfg(self, args: dict, _ik: str | None) -> dict:
        if "ipaddr" in args:
            self._data["lan_cfg"]["ipaddr"] = args["ipaddr"]
            # Đồng bộ vào Mesh Topology controller ipv4
            for node in self._data["mesh"]["topology"].get("topology information", []):
                if node.get("role") == 1:
                    node["ipv4"] = args["ipaddr"]
        if "netmask" in args:
            self._data["lan_cfg"]["subnetmask"] = args["netmask"]
        if "subnetmask" in args:
            self._data["lan_cfg"]["subnetmask"] = args["subnetmask"]
        self._save()
        return {"result": 0, "failreason": ""}

    def _ubus_rtweb_lanv6cfg__get(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["lan_v6"])

    def _ubus_rtweb_lanv6cfg__set(self, args: dict, _ik: str | None) -> dict:
        self._data["lan_v6"].update(args)
        self._save()
        return {"result": 0}

    def _ubus_rtweb_dhcpserver__get(self, args: dict, _ik: str | None) -> dict:
        d = self._data["dhcp_server"]
        mode = args.get("mode")
        if mode == 2:
            return {"dhcpmode": d.get("dhcpmode", 1), "relay": d.get("relay", "")}
        if mode == 1:
            return {
                "dhcpmode": d.get("dhcpmode", 1),
                "startip": d.get("startip", "192.168.1.2"),
                "endip": d.get("endip", "192.168.1.254"),
                "leasetime": d.get("leasetime", 86400),
                "dnsmode": d.get("dnsmode", 0),
                "pridns": d.get("pridns", ""),
                "secdns": d.get("secdns", ""),
            }
        if int(d.get("dhcpmode", 1)) == 2:
            return {"dhcpmode": 2, "relay": d.get("relay", "")}
        return {
            "dhcpmode": d.get("dhcpmode", 1),
            "startip": d.get("startip", "192.168.1.2"),
            "endip": d.get("endip", "192.168.1.254"),
            "leasetime": d.get("leasetime", 86400),
            "dnsmode": d.get("dnsmode", 0),
            "pridns": d.get("pridns", ""),
            "secdns": d.get("secdns", ""),
        }

    def _ubus_rtweb_dhcpserver__set(self, args: dict, _ik: str | None) -> dict:
        self._data["dhcp_server"].update(args)
        self._save()
        return {"result": 0, "failreason": ""}

    def _ubus_rtweb_staticip__getStaticIP(self, args: dict, _ik: str | None) -> dict:
        entries = self._data["staticip"]["entries"]
        return {"staticip": {"entrynum": len(entries), "entries": copy.deepcopy(entries)}}

    def _ubus_rtweb_staticip__addStaticIP(self, args: dict, _ik: str | None) -> dict:
        mac = str(args.get("mac", "")).upper()
        ipaddr = str(args.get("ipaddr", ""))
        hostname = str(args.get("hostname", ""))
        entries = self._data["staticip"]["entries"]
        for it in entries:
            if it.get("mac", "").upper() == mac or it.get("ipaddr") == ipaddr:
                return {"result": 1}
        entries.append({"mac": mac, "ipaddr": ipaddr, "hostname": hostname})
        self._data["staticip"]["entrynum"] = len(entries)
        self._save()
        return {"result": 0}

    def _ubus_rtweb_staticip__delStaticIP(self, args: dict, _ik: str | None) -> dict:
        mac = str(args.get("mac", "")).upper()
        ipaddr = str(args.get("ipaddr", ""))
        entries = self._data["staticip"]["entries"]
        self._data["staticip"]["entries"] = [
            it for it in entries
            if not (it.get("mac", "").upper() == mac and (not ipaddr or it.get("ipaddr") == ipaddr))
        ]
        self._data["staticip"]["entrynum"] = len(self._data["staticip"]["entries"])
        self._save()
        return {"result": 0}

    # -------------------- Clients & Speed Limit --------------------
    def _ubus_rtweb_sta__getStaNum(self, args: dict, _ik: str | None) -> dict:
        return {"total": len(self._data["sta_devices"])}

    def _ubus_rtweb_sta__getStaInfo(self, args: dict, _ik: str | None) -> dict:
        devs = self._data["sta_devices"]
        return {"total": len(devs), "staDevices": copy.deepcopy(devs)}

    def _ubus_rtweb_sta__setSta(self, args: dict, _ik: str | None) -> dict:
        mac = str(args.get("mac", "")).upper()
        for d in self._data["sta_devices"]:
            if d.get("macAddr", "").upper() == mac:
                if "hostname" in args:
                    d["hostname"] = args["hostname"]
                if "upspeed" in args:
                    d["maxstrus"] = int(args["upspeed"])
                if "downspeed" in args:
                    d["maxstrds"] = int(args["downspeed"])
                self._save()
                return {"result": "0"}
        return {"result": "0"}

    # -------------------- Static Route & SNTP --------------------
    def _ubus_rtweb_staticroute__get_static_route(self, args: dict, _ik: str | None) -> dict:
        sr = self._data["static_route"]
        sr["route4_num"] = len(sr["route4"])
        sr["route6_num"] = len(sr["route6"])
        return copy.deepcopy(sr)

    def _ubus_rtweb_staticroute__add_static_route(self, args: dict, _ik: str | None) -> dict:
        ipver = str(args.get("ipver", "4"))
        key = "route4" if ipver == "4" else "route6"
        lst = self._data["static_route"][key]
        target = args.get("target", "")
        netmask = int(args.get("netmask", 24 if ipver == "4" else 64))
        for it in lst:
            if it.get("target") == target and int(it.get("netmask", 0)) == netmask:
                return {"result": "REPEAT"}
        lst.append({
            "ipver": ipver,
            "target": target,
            "netmask": netmask,
            "gateway": args.get("gateway", ""),
            "interface": args.get("interface", "lan"),
            "metric": int(args.get("metric", 0)),
        })
        self._data["static_route"][f"{key}_num"] = len(lst)
        self._save()
        return {"result": "0"}

    def _ubus_rtweb_staticroute__del_static_route(self, args: dict, _ik: str | None) -> dict:
        ipver = str(args.get("ipver", "4"))
        key = "route4" if ipver == "4" else "route6"
        target = args.get("target")
        netmask = args.get("netmask")
        metric = args.get("metric")
        self._data["static_route"][key] = [
            it for it in self._data["static_route"][key]
            if not (
                it.get("target") == target
                and int(it.get("netmask", -1)) == int(netmask)
                and (metric is None or int(it.get("metric", -1)) == int(metric))
            )
        ]
        self._data["static_route"][f"{key}_num"] = len(self._data["static_route"][key])
        self._save()
        return {"result": "0"}

    def _ubus_rtweb_ntp__getNtp(self, args: dict, _ik: str | None) -> dict:
        ntp = copy.deepcopy(self._data["ntp"])
        ntp["time"] = dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        return ntp

    def _ubus_rtweb_ntp__setNtp(self, args: dict, _ik: str | None) -> dict:
        ntp = self._data["ntp"]
        ntp.update(args)
        zname = str(args.get("zonename", ntp.get("zonename", "GMT-7")))
        if zname in ("GMT", "GMT0"):
            ntp["timezone"] = "GMT0"
        else:
            m = re.match(r"GMT([+-]?\d+)", zname)
            if m:
                n = int(m.group(1))
                # Sntp.js đọc 12 - parseInt(tz.split(">")[1])
                sign_label = -n
                ntp["timezone"] = f"<{sign_label:+03d}>{n}"
        self._save()
        return {"result": 0}

    # -------------------- QoS & QoSClass --------------------
    def _ubus_gwweb_qos__qoscom_get(self, args: dict, _ik: str | None) -> dict:
        com = copy.deepcopy(self._data["qos"]["com"])
        com["classnum"] = len(self._data["qos"]["class"])
        com["appnum"] = len(self._data["qos"]["app"])
        com["flownum"] = len(self._data["qos"]["flow"])
        com["queuenum"] = len(self._data["qos"]["queue"])
        com["policernum"] = len(self._data["qos"]["policer"])
        return com

    def _ubus_gwweb_qos__qoscom_set(self, args: dict, _ik: str | None) -> dict:
        com = self._data["qos"]["com"]
        if "rule_modle" in args:
            com["applist"] = args["rule_modle"]
        for k, v in args.items():
            if k != "rule_modle":
                com[k] = v
        self._save()
        return {"result": 0}

    def _ubus_gwweb_qos__qosqueue_get(self, args: dict, _ik: str | None) -> dict:
        return {"qos_queue": copy.deepcopy(self._data["qos"]["queue"])}

    def _ubus_gwweb_qos__qosqueue_set(self, args: dict, _ik: str | None) -> dict:
        queues = self._data["qos"]["queue"]
        idx = int(args.get("index", 1))
        found = next((q for q in queues if int(q.get("index", 0)) == idx), None)
        if found is None:
            found = {"index": idx, "enable": 0, "schduler_alg": 3, "weight": 0}
            queues.append(found)
            queues.sort(key=lambda q: int(q.get("index", 0)))
        found.update(args)
        self._save()
        return {"result": 0}

    def _ubus_gwweb_qos__qospolicer_get(self, args: dict, _ik: str | None) -> dict:
        return {"qos_policer": copy.deepcopy(self._data["qos"]["policer"])}

    def _ubus_gwweb_qos__qospolicer_set(self, args: dict, _ik: str | None) -> dict:
        pols = self._data["qos"]["policer"]
        idx = int(args.get("index", 1))
        found = next((p for p in pols if int(p.get("index", 0)) == idx), None)
        if found is None:
            found = {"index": idx, "enable": 0, "cmitrate": 0}
            pols.append(found)
        found.update(args)
        self._save()
        return {"result": 0}

    def _ubus_gwweb_qos__qosclass_get(self, args: dict, _ik: str | None) -> dict:
        return {"qos_class": copy.deepcopy(self._data["qos"]["class"])}

    def _ubus_gwweb_qos__qosclass_set(self, args: dict, _ik: str | None) -> dict:
        classes = self._data["qos"]["class"]
        idx = int(args.get("index") or 0)
        if idx == 0:
            idx = _next_index(classes)
            item = {
                "index": idx, "enable": 1, "app_idx": -1, "que_idx": 1,
                "dscpmark": -1, "ethprimark": -1,
                "srcmac": "", "srcmacmask": "", "dstmac": "", "dstmacmask": "",
                "ethpricheck": "-1", "ethpricheck_max": "-1",
                "srcip": "", "srcmask": "", "dstip": "", "dstmask": "",
                "srcport": "-1", "srcport_max": "-1", "dstport": "-1", "dstport_max": "-1",
                "dscpcheck": "-1", "dscpcheck_max": "-1", "toscheck": "-1", "toscheck_max": "-1",
                "intf": "", "ethertype": "0", "protocol": "ALL",
            }
            item.update(args)
            item["index"] = idx
            classes.append(item)
        else:
            item = next((c for c in classes if int(c.get("index", 0)) == idx), None)
            if item is None:
                item = {"index": idx}
                classes.append(item)
            item.update(args)
        self._save()
        return {"result": 0, "idx": idx}

    def _ubus_gwweb_qos__qosclass_delete(self, args: dict, _ik: str | None) -> dict:
        idx = int(args.get("idx", -1))
        self._data["qos"]["class"] = [c for c in self._data["qos"]["class"] if int(c.get("index", -1)) != idx]
        self._save()
        return {"result": 0}

    def _ubus_gwweb_qos__delQosSection(self, args: dict, _ik: str | None) -> dict:
        mask = int(args.get("mask", 0))
        keep = []
        for c in self._data["qos"]["class"]:
            idx = int(c.get("index", 0))
            if idx > 0 and (mask & (1 << (idx - 1))):
                continue
            keep.append(c)
        self._data["qos"]["class"] = keep
        self._save()
        return {"result": 0}

    def _ubus_gwweb_qos__qosapp_get(self, args: dict, _ik: str | None) -> dict:
        return {"qos_app": copy.deepcopy(self._data["qos"]["app"])}

    def _ubus_gwweb_qos__qosapp_set(self, args: dict, _ik: str | None) -> dict:
        apps = self._data["qos"]["app"]
        idx = int(args.get("index") or 0)
        if idx == 0:
            idx = _next_index(apps)
            item = {"index": idx, "name": "", "trafficclass": -1}
            item.update(args)
            item["index"] = idx
            apps.append(item)
        else:
            item = next((a for a in apps if int(a.get("index", 0)) == idx), None)
            if item is None:
                item = {"index": idx, "name": "", "trafficclass": -1}
                apps.append(item)
            item.update(args)
        self._save()
        return {"result": 0, "idx": idx}

    def _ubus_gwweb_qos__qosapp_delete(self, args: dict, _ik: str | None) -> dict:
        idx = int(args.get("idx", -1))
        self._data["qos"]["app"] = [a for a in self._data["qos"]["app"] if int(a.get("index", -1)) != idx]
        self._save()
        return {"result": 0}

    def _ubus_gwweb_qos__qosflow_get(self, args: dict, _ik: str | None) -> dict:
        return {"qos_flow": copy.deepcopy(self._data["qos"]["flow"])}

    def _ubus_gwweb_qos__qosflow_set(self, args: dict, _ik: str | None) -> dict:
        flows = self._data["qos"]["flow"]
        idx = int(args.get("index") or 0)
        if idx == 0:
            idx = _next_index(flows)
            item = {"index": idx, "app_idx": -1, "tc_idx": -1}
            item.update(args)
            item["index"] = idx
            flows.append(item)
        else:
            item = next((f for f in flows if int(f.get("index", 0)) == idx), None)
            if item is None:
                item = {"index": idx, "app_idx": -1, "tc_idx": -1}
                flows.append(item)
            item.update(args)
        self._save()
        return {"result": 0, "idx": idx}

    def _ubus_gwweb_qos__qosflow_delete(self, args: dict, _ik: str | None) -> dict:
        idx = int(args.get("idx", -1))
        self._data["qos"]["flow"] = [f for f in self._data["qos"]["flow"] if int(f.get("index", -1)) != idx]
        self._save()
        return {"result": 0}

    # -------------------- Nhóm 3 & 4: WLAN & Mesh --------------------
    def _ubus_rtweb_wifi__wlanMLOGet(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["wifi"]["mlo"])

    def _ubus_rtweb_wifi__wlanInfoGet(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["wifi"]["info"])

    def _ubus_rtweb_wifi__wlanGlobalGet(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["wifi"]["global"])

    def _ubus_rtweb_wifi__wlanGlobalSet(self, args: dict, _ik: str | None) -> dict:
        self._data["wifi"]["global"].update(args)
        self._save()
        return {"result": 0}

    def _ubus_rtweb_wifi__wlanApClientGet(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["wifi"]["ap_client"])

    def _ubus_rtweb_wifi__wlanApClientSet_encrypt(self, args: dict, session_ifkey: str | None) -> dict:
        keys = [k for k in (session_ifkey, self._data["auth"]["ifkey"]) if k]
        ap = self._data["wifi"]["ap_client"]
        for k, v in args.items():
            ap[k] = aes_decrypt_if_needed(v, keys) if k == "password" else v
        self._save()
        return {"result": 0}

    def _ubus_rtweb_wifi__wlanBandSteeringGet(self, args: dict, _ik: str | None) -> dict:
        cfg = self._data["wifi"]["bandsteering"]
        if "index" in args:
            idx = int(args["index"])
            return {"cfg": [copy.deepcopy(c) for c in cfg if int(c.get("index", 0)) == idx]}
        return {"cfg": copy.deepcopy(cfg)}

    def _ubus_rtweb_wifi__wlanBandSteeringSet(self, args: dict, _ik: str | None) -> dict:
        idx = int(args.get("index", 1))
        for c in self._data["wifi"]["bandsteering"]:
            if int(c.get("index", 0)) == idx:
                if "bandsteering_enable" in args:
                    c["bandsteering_enable"] = int(args["bandsteering_enable"])
                    if idx == 1:
                        self._data["wifi"]["global"]["bandsteering"] = int(args["bandsteering_enable"])
        self._save()
        return {"result": 0}

    def _ubus_rtweb_wifi__wlanRadioGet(self, args: dict, _ik: str | None) -> dict:
        band = args.get("band")
        radios = self._data["wifi"]["radios"]
        if band and band != "all":
            return {"radios": [copy.deepcopy(r) for r in radios if r.get("band") == band]}
        return {"radios": copy.deepcopy(radios)}

    def _ubus_rtweb_wifi__wlanRadioSet(self, args: dict, _ik: str | None) -> dict:
        for upd in args.get("radios", []):
            band = upd.get("band")
            for r in self._data["wifi"]["radios"]:
                if r.get("band") == band:
                    r.update(upd)
                    if upd.get("channel") and upd["channel"] != "auto":
                        try:
                            r["channelInuse"] = int(upd["channel"])
                        except Exception:
                            pass
                    if upd.get("bandwidth"):
                        m = re.match(r"(\d+)", str(upd["bandwidth"]))
                        if m:
                            r["bndwidthInuse"] = m.group(1)
        self._save()
        return {"result": 0}

    def _ubus_rtweb_wifi__wlanBasicGet(self, args: dict, _ik: str | None) -> dict:
        band = args.get("band", "all")
        mask = args.get("index")
        out = []
        for idx_in_band_map, b in enumerate(self._data["wifi"]["bss"]):
            b_band = b.get("band")
            if band != "all" and b_band != band:
                continue
            # index bitmask (vd 15 = 4 BSS dau tien cua band do)
            if mask is not None and band != "all":
                # vi tri 0..7 trong band
                pos = 0 if b_band == "2.4G" else 8
                local_idx = idx_in_band_map - pos
                if not (int(mask) & (1 << local_idx)):
                    continue
            out.append(copy.deepcopy(b))
        return {"bss": out}

    def _apply_bss_updates(self, bss_updates: list[dict], decrypt_pwd: bool, session_ifkey: str | None) -> None:
        keys = [k for k in (session_ifkey, self._data["auth"]["ifkey"]) if k]
        for upd in bss_updates:
            band = upd.get("band", "2.4G")
            idx_1based = int(upd.get("index", 1))
            prefix = "ra" if band == "2.4G" else "rai"
            target_ifname = f"{prefix}{idx_1based - 1}"
            for b in self._data["wifi"]["bss"]:
                if b.get("ifname") == target_ifname:
                    for k, v in upd.items():
                        if k in ("band", "index"):
                            continue
                        if k == "password" and decrypt_pwd:
                            b[k] = aes_decrypt_if_needed(v, keys)
                        else:
                            b[k] = v
                    b["status"] = "Up" if int(b.get("enable", 0)) == 1 else "Down"
                    # Đồng bộ sang bandsteering cfg[0..3]
                    if 1 <= idx_1based <= 4:
                        bs_entry = self._data["wifi"]["bandsteering"][idx_1based - 1]
                        if band in bs_entry:
                            for f in ("enable", "status", "ssid", "securityMode", "password"):
                                if f in b:
                                    bs_entry[band][f] = b[f]
                    # Đồng bộ sang basic_stat & psq_limit
                    for st in self._data["wifi"]["basic_stat"]:
                        if st.get("ifname") == target_ifname:
                            st["enable"] = int(b.get("enable", 0))
                    for pq in self._data["wifi"]["psq_limit"]:
                        if pq.get("ifname") == target_ifname:
                            pq["status"] = b["status"]
        self._save()

    def _ubus_rtweb_wifi__wlanBasicSet(self, args: dict, session_ifkey: str | None) -> dict:
        self._apply_bss_updates(args.get("bss", []), decrypt_pwd=False, session_ifkey=session_ifkey)
        return {"result": 0}

    def _ubus_rtweb_wifi__wlanBasicSet_encrypt(self, args: dict, session_ifkey: str | None) -> dict:
        self._apply_bss_updates(args.get("bss", []), decrypt_pwd=True, session_ifkey=session_ifkey)
        return {"result": 0}

    def _ubus_rtweb_wifi__wlanBasicStat(self, args: dict, _ik: str | None) -> dict:
        return {"bss": copy.deepcopy(self._data["wifi"]["basic_stat"])}

    def _ubus_rtweb_wifi__wlanStaGet(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["wifi"]["wlan_sta"])

    def _ubus_rtweb_wifi__wlanWpsGet(self, args: dict, _ik: str | None) -> dict:
        band = args.get("band", "2.4G")
        w = self._data["wifi"]["wps"].get(band, self._data["wifi"]["wps"]["2.4G"])
        return {"radios": [copy.deepcopy(w)]}

    def _ubus_rtweb_wifi__wlanWpsSet(self, args: dict, _ik: str | None) -> dict:
        for upd in args.get("bss", []):
            band = upd.get("band", "2.4G")
            w = self._data["wifi"]["wps"].setdefault(band, {"band": band, "index": 1, "wpsEnable": 0, "wpsStatus": 0, "wpsMethods": "pbc", "pin": "", "version": "v1.0"})
            if "enable" in upd:
                w["wpsEnable"] = int(upd["enable"])
            if "mode" in upd:
                w["wpsMethods"] = upd["mode"]
            if "pin" in upd:
                w["pin"] = upd["pin"]
        self._save()
        return {"result": 0}

    def _ubus_rtweb_wifi__wlanScanTrigger(self, args: dict, _ik: str | None) -> dict:
        return {"result": 0}

    def _ubus_rtweb_wifi__wlanScanResultGet(self, args: dict, _ik: str | None) -> dict:
        band = args.get("band", "2.4G")
        if band == "all":
            d2 = self._data["wifi"]["scan"]["2.4G"]
            d5 = self._data["wifi"]["scan"]["5G"]
            return {
                "2.4G": copy.deepcopy(d2.get("2.4G", [])),
                "number2": d2.get("number2", 0),
                "5G": copy.deepcopy(d5.get("5G", [])),
                "number5": d5.get("number5", 0),
                "status": 1,
            }
        return copy.deepcopy(self._data["wifi"]["scan"].get(band, self._data["wifi"]["scan"]["2.4G"]))

    def _ubus_rtweb_wifi__wlanPSQLimitGet(self, args: dict, _ik: str | None) -> dict:
        return {"bss": copy.deepcopy(self._data["wifi"]["psq_limit"])}

    def _ubus_rtweb_wifi__wlanPSQLimitSet(self, args: dict, _ik: str | None) -> dict:
        for upd in args.get("bss", []):
            band = upd.get("band")
            idx = int(upd.get("index", 1))
            for item in self._data["wifi"]["psq_limit"]:
                if item.get("band") == band and int(item.get("index", 0)) == idx:
                    item["enable"] = int(upd.get("enable", 0))
        self._save()
        return {"result": 0}

    def _ubus_rtweb_wifi__reload(self, args: dict, _ik: str | None) -> dict:
        return {"result": 0}

    def _ubus_rtweb_wifi_acl__getWlanAcl(self, args: dict, _ik: str | None) -> dict:
        acl = self._data["wifi"]["acl"]
        acl["entrynum"] = len(acl["entries"])
        return {"wlanacl": copy.deepcopy(acl)}

    def _ubus_rtweb_wifi_acl__setAclCfg(self, args: dict, _ik: str | None) -> dict:
        acl = self._data["wifi"]["acl"]
        if "enable" in args:
            acl["enable"] = int(args["enable"])
        if "mode" in args:
            acl["mode"] = int(args["mode"])
        self._save()
        return {"result": "0"}

    def _ubus_rtweb_wifi_acl__addAcl(self, args: dict, _ik: str | None) -> dict:
        acl = self._data["wifi"]["acl"]
        acl["entries"].append({"name": args.get("name", ""), "mac": str(args.get("mac", "")).upper()})
        acl["entrynum"] = len(acl["entries"])
        self._save()
        return {"result": "0"}

    def _ubus_rtweb_wifi_acl__delAcl(self, args: dict, _ik: str | None) -> dict:
        acl = self._data["wifi"]["acl"]
        name = args.get("name")
        mac = str(args.get("mac", "")).upper()
        acl["entries"] = [
            e for e in acl["entries"]
            if not (e.get("mac", "").upper() == mac and (not name or e.get("name") == name))
        ]
        acl["entrynum"] = len(acl["entries"])
        self._save()
        return {"result": "0"}

    def _ubus_rtweb_wifi_acl__modifyAcl(self, args: dict, _ik: str | None) -> dict:
        acl = self._data["wifi"]["acl"]
        srcmac = str(args.get("srcmac", "")).upper()
        for e in acl["entries"]:
            if e.get("mac", "").upper() == srcmac:
                e["name"] = args.get("dstname", e["name"])
                e["mac"] = str(args.get("dstmac", e["mac"])).upper()
        self._save()
        return {"result": "0"}

    def _ubus_rtweb_mesh__MeshTopyGet(self, args: dict, _ik: str | None) -> dict:
        return {"TopologyInfo": json.dumps(self._data["mesh"]["topology"], indent=2)}

    def _ubus_rtweb_mesh__wlanMeshGet(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["mesh"]["cfg"])

    def _ubus_rtweb_mesh__wlanMeshSet(self, args: dict, _ik: str | None) -> dict:
        cfg = self._data["mesh"]["cfg"]
        if "enable" in args:
            cfg["enable"] = bool(args["enable"])
        if "role" in args:
            cfg["role"] = int(args["role"])
        if "meshroleexchange" in args:
            cfg["meshroleexchange"] = int(args["meshroleexchange"])
        if "roleexchange" in args:
            cfg["meshroleexchange"] = int(args["roleexchange"])
        if "rssi_threshhold" in args:
            cfg["rssi"] = int(args["rssi_threshhold"])
        if "mode" in args:
            cfg["mode"] = int(args["mode"])
        self._save()
        return {"result": 0}

    # -------------------- Nhóm 5: Security --------------------
    def _ubus_rtweb_firewall__getFwLevel(self, args: dict, _ik: str | None) -> dict:
        return {"firewalllevel": copy.deepcopy(self._data["firewall"]["level"])}

    def _ubus_rtweb_firewall__setFwLevel(self, args: dict, _ik: str | None) -> dict:
        lvl = self._data["firewall"]["level"]
        for k in ("level", "antidos", "antiattack", "antiportscan"):
            if k in args:
                lvl[k] = int(args[k])
        self._save()
        return {"result": 0}

    def _ubus_rtweb_firewall__getAclCfg(self, args: dict, _ik: str | None) -> dict:
        key = f"{args.get('ipVersion', 4)}_{args.get('portType', 'lan')}"
        return copy.deepcopy(self._data["firewall"]["acl"].get(key, self._data["firewall"]["acl"]["4_lan"]))

    def _ubus_rtweb_firewall__setAclCfg(self, args: dict, _ik: str | None) -> dict:
        key = f"{args.get('ipVersion', 4)}_{args.get('portType', 'lan')}"
        entry = self._data["firewall"]["acl"].setdefault(key, {})
        entry.update(args)
        self._save()
        return {"result": 0}

    def _ubus_rtweb_firewall__getAlgCfg(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["firewall"]["alg"])

    def _ubus_rtweb_firewall__setAlgCfg(self, args: dict, _ik: str | None) -> dict:
        self._data["firewall"]["alg"].update(args)
        self._save()
        return {"result": 0}

    def _ubus_rtweb_firewall__getDMZCfg(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["firewall"]["dmz"])

    def _ubus_rtweb_firewall__setDMZCfg(self, args: dict, _ik: str | None) -> dict:
        self._data["firewall"]["dmz"].update(args)
        self._save()
        return {"result": 0, "failreason": ""}

    def _ubus_rtweb_firewall__getFullConeNatCfg(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["firewall"]["fullconenat"])

    def _ubus_rtweb_firewall__setFullConeNatCfg(self, args: dict, _ik: str | None) -> dict:
        self._data["firewall"]["fullconenat"].update(args)
        self._save()
        return {"result": 0}

    def _ubus_rtweb_firewall__getUPnPCfg(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["firewall"]["upnp_cfg"])

    def _ubus_rtweb_firewall__setUPnPCfg(self, args: dict, _ik: str | None) -> dict:
        self._data["firewall"]["upnp_cfg"].update(args)
        self._save()
        return {"result": 0}

    def _ubus_luci_upnp__get_status(self, args: dict, _ik: str | None) -> dict:
        return {"rules": copy.deepcopy(self._data["firewall"]["upnp_rules"])}

    def _ubus_rtweb_macfilter__getMacFilter(self, args: dict, _ik: str | None) -> dict:
        mf = self._data["firewall"]["macfilter"]
        mf["num"] = len(mf["entries"])
        return {"macfilter": copy.deepcopy(mf)}

    def _ubus_rtweb_macfilter__setMacFilter(self, args: dict, _ik: str | None) -> dict:
        mf = self._data["firewall"]["macfilter"]
        act = args.get("action")
        if act == "apply":
            if args.get("enable") is not None:
                mf["enable"] = int(args["enable"])
            if args.get("mode") is not None:
                mf["mode"] = int(args["mode"])
        elif act in ("fptAdd", "add"):
            mf["entries"].append({
                "filtername": args.get("filtername", ""),
                "mac": str(args.get("mac", "")).upper(),
                "timestart": args.get("timestart", "00:00:00"),
                "timestop": args.get("timestop", "23:59:59"),
                "weekdays": args.get("weekdays", "1,2,3,4,5,6,7"),
                "actenable": 1,
            })
        elif act == "fptSet":
            mac = str(args.get("mac", "")).upper()
            for e in mf["entries"]:
                if e.get("mac", "").upper() == mac:
                    e["actenable"] = int(args.get("actenable", 1))
        elif act == "del":
            mac = str(args.get("mac", "")).upper()
            mf["entries"] = [e for e in mf["entries"] if e.get("mac", "").upper() != mac]
        mf["num"] = len(mf["entries"])
        self._save()
        return {"result": "0"}

    def _ubus_rtweb_urlfilter__getUrlFilter(self, args: dict, _ik: str | None) -> dict:
        uf = self._data["firewall"]["urlfilter"]
        uf["num"] = len(uf["entries"])
        return {"urlfilter": copy.deepcopy(uf)}

    def _ubus_rtweb_urlfilter__setUrlFilter(self, args: dict, _ik: str | None) -> dict:
        uf = self._data["firewall"]["urlfilter"]
        act = args.get("action")
        if act == "apply":
            if args.get("enable") is not None:
                uf["enable"] = int(args["enable"])
            if args.get("mode") is not None:
                uf["mode"] = int(args["mode"])
        elif act == "add":
            uf["entries"].append({
                "url": args.get("url", ""),
                "timestart": args.get("timestart", "00:00:00"),
                "timestop": args.get("timestop", "23:59:59"),
                "weekdays": args.get("weekdays", "1,2,3,4,5,6,7"),
            })
        elif act == "del":
            url = args.get("url")
            uf["entries"] = [e for e in uf["entries"] if e.get("url") != url]
        uf["num"] = len(uf["entries"])
        self._save()
        return {"result": "0"}

    def _ubus_rtweb_ipfilter__getIpFilterBasic(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["firewall"]["ipfilter_basic"])

    def _ubus_rtweb_ipfilter__setIpFilterBasic(self, args: dict, _ik: str | None) -> dict:
        self._data["firewall"]["ipfilter_basic"].update({
            "enable": int(args.get("enable", 0)),
            "mode": int(args.get("mode", 0)),
        })
        self._save()
        return {"result": 0}

    def _ubus_rtweb_ipfilter__getIpFilterItem(self, args: dict, _ik: str | None) -> dict:
        ipf = self._data["firewall"]["ipfilter_item"]
        ipf["num"] = len(ipf["entries"])
        return {"ipfilter": copy.deepcopy(ipf)}

    def _ubus_rtweb_ipfilter__setIpFilterItem(self, args: dict, _ik: str | None) -> dict:
        ipf = self._data["firewall"]["ipfilter_item"]
        act = args.get("action")
        if act == "add":
            ipf["entries"].append({
                "filterName": args.get("name", ""),
                "scheduler": args.get("scheduler", ""),
                "protocol": args.get("protocol", "none"),
                "ipVersion": int(args.get("ipVersion", 4)),
                "srcIPStart": args.get("srcIPStart", ""),
                "srcIPEnd": args.get("srcIPEnd", ""),
                "dstIPStart": args.get("dstIPStart", ""),
                "dstIPEnd": args.get("dstIPEnd", ""),
                "srcPortStart": int(args.get("srcPortStart", 0)),
                "srcPortEnd": int(args.get("srcPortEnd", 0)),
                "dstPortStart": int(args.get("dstPortStart", 0)),
                "dstPortEnd": int(args.get("dstPortEnd", 0)),
            })
        elif act == "del":
            name = args.get("name")
            ipf["entries"] = [e for e in ipf["entries"] if e.get("filterName") != name]
        ipf["num"] = len(ipf["entries"])
        self._save()
        return {"result": 0, "failreason": ""}

    def _ubus_gwweb_schedule__getSchedule(self, args: dict, _ik: str | None) -> dict:
        sch = self._data["firewall"]["schedule"]
        sch["num"] = len(sch["entries"])
        return {"schedule": copy.deepcopy(sch)}

    def _ubus_gwweb_schedule__setSchedule(self, args: dict, _ik: str | None) -> dict:
        sch = self._data["firewall"]["schedule"]
        act = args.get("action")
        sname = args.get("schedulename")
        if act == "add":
            if not any(e.get("schedulename") == sname for e in sch["entries"]):
                sch["entries"].append({
                    "schedulename": sname,
                    "timestart": args.get("timestart", "00:00"),
                    "timestop": args.get("timestop", "23:59"),
                    "weekdays": args.get("weekdays", "1,2,3,4,5,6,7"),
                })
        elif act == "del":
            sch["entries"] = [e for e in sch["entries"] if e.get("schedulename") != sname]
        sch["num"] = len(sch["entries"])
        self._save()
        return {"result": "0"}

    def _ubus_rtweb_wanaccess__getWanAccess(self, args: dict, _ik: str | None) -> dict:
        return {"wanaccess": copy.deepcopy(self._data["firewall"]["wanaccess"])}

    def _ubus_rtweb_wanaccess__setWanAccess(self, args: dict, _ik: str | None) -> dict:
        lst = self._data["firewall"]["wanaccess"]
        wname = args.get("wanname", "")
        found = next((x for x in lst if x.get("wanname") == wname), None)
        entry = {
            "enable": int(args.get("enable", 0)),
            "wanname": wname,
            "wanindex": int(args.get("wanindex", 1)),
            "wanport": int(args.get("wanport", 8080)),
        }
        if found is None:
            lst.append(entry)
        else:
            found.update(entry)
        self._save()
        return {"result": 0}

    # -------------------- Nhóm 6: System Tools & Diagnostic --------------------
    def _ubus_rtweb_session__login(self, args: dict, session_ifkey: str | None) -> dict:
        user = args.get("username", "admin")
        pwd = args.get("password", "")
        ok = self.check_password(user, pwd, session_ifkey)
        return {"result": 0 if ok else 1}

    def _ubus_rtweb_session__setPassword(self, args: dict, session_ifkey: str | None) -> dict:
        user = args.get("username", "admin")
        keys = [k for k in (session_ifkey, self._data["auth"]["ifkey"]) if k]
        new_plain = aes_decrypt_if_needed(args.get("password", ""), keys)
        if new_plain:
            self._data["auth"]["users"][user] = [new_plain]
            self._data["auth"]["changed"] = True
            self._save()
        return {"result": 0}

    def _ubus_rtweb_session__destroy(self, args: dict, _ik: str | None) -> dict:
        return {"result": 0}

    def _ubus_rtweb_system__setWizardFlag(self, args: dict, _ik: str | None) -> dict:
        self._data["device"]["wizard_init"] = 1
        self._save()
        return {"result": 0}

    def _ubus_rtweb_system__quickset(self, args: dict, _ik: str | None) -> dict:
        self._data["device"]["wizard_init"] = 1
        self._save()
        return {"result": 0}

    def _ubus_rtweb_system__get_log_conf(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["system"]["log_conf"])

    def _ubus_rtweb_system__set_log_conf(self, args: dict, _ik: str | None) -> dict:
        self._data["system"]["log_conf"].update(args)
        self._save()
        return {"result": 0}

    def _ubus_rtweb_system__set_conlevel(self, args: dict, _ik: str | None) -> dict:
        if "level" in args:
            self._data["system"]["log_conf"]["level"] = int(args["level"])
            self._save()
        return {"result": 0}

    def _ubus_rtweb_system__get_led_status(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["system"]["led_status"])

    def _ubus_rtweb_system__led_control(self, args: dict, _ik: str | None) -> dict:
        level = int(args.get("level", 6))
        self._data["system"]["led_status"]["led_off"] = (level == 7)
        self._save()
        return {"result": 0}

    def _ubus_rtweb_system__get_schrestart(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["system"]["schrestart"])

    def _ubus_rtweb_system__set_schrestart(self, args: dict, _ik: str | None) -> dict:
        self._data["system"]["schrestart"].update(args)
        self._save()
        return {"result": 0}

    def _ubus_rtweb_system__get_schwifi_fpt(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["system"]["schwifi_fpt"])

    def _ubus_rtweb_system__set_schwifi_fpt(self, args: dict, _ik: str | None) -> dict:
        tasks = self._data["system"]["schwifi_fpt"]["wifitask"]
        tid = args.get("TaskId")
        onoff = args.get("WifiOnOff")
        target = None
        for t in tasks:
            if tid and int(t.get("TaskId", 0)) == int(tid):
                target = t
                break
            if onoff is not None and bool(t.get("WifiOnOff")) == bool(onoff):
                target = t
                break
        if target is None:
            target = {"TaskId": int(tid or 193), "WifiOnOff": bool(onoff)}
            tasks.append(target)
        for k, v in args.items():
            if k == "Enable":
                target["Enable"] = 1 if v else 0
            else:
                target[k] = v
        self._save()
        return {"result": 0, "failreason": ""}

    def _ubus_rtweb_system__set_reboot_type(self, args: dict, _ik: str | None) -> dict:
        self._data["system"]["reboot_type"] = int(args.get("type", 0))
        self._save()
        return {"result": 0}

    def _ubus_system__reboot(self, args: dict, _ik: str | None) -> dict:
        self._data["info_system"]["eventlog"]["action_reboot"] = "web reboot"
        self._data["info_system"]["eventlog"]["time_reboot"] = dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        self._save()
        return {"result": 0}

    def _ubus_rtweb_system__restore_backup(self, args: dict, _ik: str | None) -> dict:
        act = args.get("action", "get")
        if act == "default":
            self.reset()
        return {"result": 0}

    def _ubus_rtweb_system__get_tmpfile(self, args: dict, _ik: str | None) -> dict:
        return {"result": "0"}

    def _ubus_rtweb_system__diagnostic(self, args: dict, _ik: str | None) -> dict:
        self._data["system"]["diag_progress"] = 100
        self._save()
        return {"result": 0}

    def _ubus_system__validate_firmware_image(self, args: dict, _ik: str | None) -> dict:
        return {"valid": True, "tests": {"fwtool_signature": True}}

    def _ubus_file__exec(self, args: dict, _ik: str | None) -> dict:
        cmd = str(args.get("command", ""))
        params = args.get("params") or []
        if cmd == "cat" and "/tmp/one_click_process" in params:
            return {"code": 0, "stdout": f"{self._data['system'].get('diag_progress', 100)}\n", "stderr": ""}
        if "tar" in cmd:
            return {"code": 0, "stdout": "etc/config/\n", "stderr": ""}
        return {"code": 0, "stdout": "", "stderr": ""}

    def _ubus_file__remove(self, args: dict, _ik: str | None) -> dict:
        return {"result": 0}

    def _ubus_rtweb_hidepage__getCfg(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["system"]["hidepage"])

    def _ubus_rtweb_hidepage__setCfg(self, args: dict, _ik: str | None) -> dict:
        self._data["system"]["hidepage"].update(args)
        self._save()
        return {"result": 0}

    def _ubus_gwweb_account__get_ssh(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["system"]["ssh_acc"])

    def _ubus_gwweb_account__set_ssh(self, args: dict, _ik: str | None) -> dict:
        self._data["system"]["ssh_acc"] = {
            "name": args.get("newname", ""),
            "pwd": args.get("newpwd", ""),
        }
        self._save()
        return {"result": 0}

    def _ubus_gwweb_account__get_telnet(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["system"]["telnet_acc"])

    def _ubus_gwweb_account__set_telnet(self, args: dict, _ik: str | None) -> dict:
        self._data["system"]["telnet_acc"] = {
            "name": args.get("newname", ""),
            "pwd": args.get("newpwd", ""),
        }
        self._save()
        return {"result": 0}

    # --- TR-069 ---
    def _ubus_gwweb_tr069__get_tr069_status(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["tr069"]["status"])

    def _ubus_tr069__inform(self, args: dict, _ik: str | None) -> dict:
        self._data["tr069"]["status"]["status"] = 4
        self._save()
        return {"result": 0}

    def _ubus_gwweb_tr069__get_acs_cfg(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["tr069"]["acs_cfg"])

    def _ubus_gwweb_tr069__get_acs_ssl_cfg(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["tr069"]["acs_ssl_cfg"])

    def _ubus_gwweb_tr069__set_acs_ssl_cfg(self, args: dict, _ik: str | None) -> dict:
        self._data["tr069"]["acs_ssl_cfg"].update(args)
        self._save()
        return {"result": 0}

    def _ubus_gwweb_tr069__get_stun_cfg(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["tr069"]["stun_cfg"])

    def _ubus_gwweb_tr069__set_stun_cfg_encrypt(self, args: dict, session_ifkey: str | None) -> dict:
        keys = [k for k in (session_ifkey, self._data["auth"]["ifkey"]) if k]
        st = self._data["tr069"]["stun_cfg"]
        for k, v in args.items():
            st[k] = aes_decrypt_if_needed(v, keys) if k == "password" else v
        self._save()
        return {"result": 0}

    # --- Diagnostics: DNS / Ping / Traceroute / Speedtest / PktCap / PktMirror ---
    def _ubus_diag_dns__dns_conf_get(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["diag"]["dns_conf"])

    def _ubus_diag_dns__dns_param_config(self, args: dict, _ik: str | None) -> dict:
        c = self._data["diag"]["dns_conf"]
        c["Taskid"] = 1
        c["host"] = args.get("Host", "")
        c["protocol"] = args.get("ProtocolVersion", "-4")
        c["timeout"] = int(args.get("Timeout", 4))
        c["is_working"] = 0
        self._save()
        return {"result": 1, "failreason": "dns lookup task configuration success"}

    def _ubus_diag_dns__dns_start(self, args: dict, _ik: str | None) -> dict:
        host = self._data["diag"]["dns_conf"].get("host", "google.com")
        self._data["diag"]["dns_conf"]["is_working"] = 0
        self._data["diag"]["dns_result"]["Ori_data"] = (
            f"Server:\t\t127.0.0.1\nAddress:\t127.0.0.1#53\n\n"
            f"Name:\t{host}\nAddress: 142.250.199.46\n"
        )
        self._save()
        return {"result": 0, "failreason": "dns lookup task start"}

    def _ubus_diag_dns__dns_result(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["diag"]["dns_result"])

    def _ubus_diag_ping__ping_conf_get(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["diag"]["ping_conf"])

    def _ubus_diag_ping__ping_param_config(self, args: dict, _ik: str | None) -> dict:
        c = self._data["diag"]["ping_conf"]
        c["Taskid"] = 1
        c["host"] = args.get("Host", "127.0.0.1")
        c["protocol"] = args.get("ProtocolVersion", "-4")
        c["intf"] = args.get("Interface", "br-lan")
        c["numofrep"] = int(args.get("NumberOfRepetitions", 5))
        c["is_working"] = 0
        self._save()
        return {"result": 1, "failreason": "ping task configuration success"}

    def _ubus_diag_ping__ping_start(self, args: dict, _ik: str | None) -> dict:
        c = self._data["diag"]["ping_conf"]
        host = c.get("host", "127.0.0.1")
        cnt = int(c.get("numofrep", 5)) or 5
        lines = [f"PING {host} ({host}): 56 data bytes"]
        for seq in range(cnt):
            lines.append(f"64 bytes from {host}: seq={seq} ttl=64 time=0.25{seq} ms")
        lines.append(f"\n--- {host} ping statistics ---")
        lines.append(f"{cnt} packets transmitted, {cnt} packets received, 0% packet loss")
        lines.append("round-trip min/avg/max = 0.250/0.252/0.254 ms\n")
        self._data["diag"]["ping_result"] = {
            "SuccessCount": cnt, "FailureCount": 0,
            "AverageResponseTime": 0.252, "MinimumResponseTime": 0.250, "MaximumResponseTime": 0.254,
            "AverageResponseTimeDetailed": 0.252, "MinimumResponseTimeDetailed": 0.250, "MaximumResponseTimeDetailed": 0.254,
            "Ori_data": "\n".join(lines),
        }
        c["diagstate"] = "Complete"
        c["is_working"] = 0
        self._save()
        return {"result": 0, "failreason": "ping task start"}

    def _ubus_diag_ping__ping_result(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["diag"]["ping_result"])

    def _ubus_diag_tracert__tracert_conf_get(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["diag"]["tracert_conf"])

    def _ubus_diag_tracert__tracert_param_config(self, args: dict, _ik: str | None) -> dict:
        c = self._data["diag"]["tracert_conf"]
        c["Taskid"] = 1
        c["host"] = args.get("Host", "127.0.0.1")
        c["maxhopcnt"] = int(args.get("MaxHopCount", 30))
        c["timeout"] = int(args.get("Timeout", 3))
        c["numoftries"] = int(args.get("NumberOfTries", 3))
        c["protocol"] = args.get("ProtocolVersion", "-4")
        c["intf"] = args.get("Interface", "br-lan")
        c["is_working"] = 0
        self._save()
        return {"result": 1, "failreason": "traceroute task configuration success"}

    def _ubus_diag_tracert__tracert_start(self, args: dict, _ik: str | None) -> dict:
        c = self._data["diag"]["tracert_conf"]
        host = c.get("host", "127.0.0.1")
        self._data["diag"]["tracert_result"] = {
            "RouteHopsNumberOfEntries": 1,
            "ResponseTime": 1,
            "Ori_data": f"traceroute to {host} ({host}), {c.get('maxhopcnt', 30)} hops max, 46 byte packets\n 1  {host} ({host})  0.215 ms  0.198 ms  0.184 ms\n",
        }
        c["diagstate"] = "Complete"
        c["is_working"] = 0
        self._save()
        return {"result": 0, "failreason": "traceroute task start"}

    def _ubus_diag_tracert__tracert_stop(self, args: dict, _ik: str | None) -> dict:
        self._data["diag"]["tracert_conf"]["is_working"] = 0
        self._save()
        return {"result": 0}

    def _ubus_diag_tracert__tracert_result(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["diag"]["tracert_result"])

    def _ubus_diag_speedtest__speedtest_status_get(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["diag"]["speedtest_status"])

    def _ubus_diag_speedtest__speedtest_result_get(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["diag"]["speedtest_result"])

    def _ubus_diag_speedtest__speedtest_start(self, args: dict, _ik: str | None) -> dict:
        r = self._data["diag"]["speedtest_result"]
        r["wanidx"] = int(args.get("wanidx", 1))
        r["url"] = args.get("url", "")
        r["direction"] = int(args.get("direction", 2))
        now_str = dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S.0")
        if r["direction"] == 2:
            r["download"] = f"ROMTime:{now_str}\nBOMTime:{now_str}\nEOMTime:{now_str}\nTotalByteReceived(Byte):(104857600)\nTotalDownloadRate(KB/s):(98540)\n"
        else:
            r["upload"] = f"ROMTime:{now_str}\nBOMTime:{now_str}\nEOMTime:{now_str}\nTotalByteSent(Byte):(52428800)\nTotalUploadRate(KB/s):(48120)\n"
        self._data["diag"]["speedtest_status"]["status"] = 0
        self._save()
        return {"result": 0}

    def _ubus_diag_speedtest__speedtest_stop(self, args: dict, _ik: str | None) -> dict:
        self._data["diag"]["speedtest_status"]["status"] = 0
        self._save()
        return {"result": 0}

    def _ubus_diag_pktcap__pktcapture_res_get(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["diag"]["pktcap"])

    def _ubus_diag_pktcap__pktcapture_set(self, args: dict, _ik: str | None) -> dict:
        self._data["diag"]["pktcap"].update(args)
        self._save()
        return {"result": 0}

    def _ubus_diag_pktmirror__pktmirror_conf_get(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["diag"]["pktmirror"])

    def _ubus_diag_pktmirror__pktmirror_set(self, args: dict, _ik: str | None) -> dict:
        self._data["diag"]["pktmirror"].update(args)
        self._save()
        return {"result": 0}

    # -------------------- Nhóm 7: Advanced (Port Forward, IPTV, DDNS, VPN) --------------------
    def _ubus_gwweb_virserver__get(self, args: dict, _ik: str | None) -> dict:
        return {"vircfg": copy.deepcopy(self._data["advanced"]["virserver"])}

    def _ubus_gwweb_virserver__add(self, args: dict, _ik: str | None) -> dict:
        lst = self._data["advanced"]["virserver"]
        idx = _next_index(lst, key="idx")
        item = copy.deepcopy(args)
        item["idx"] = idx
        if "lease_time" in item and "lease_duration" not in item:
            item["lease_duration"] = item["lease_time"]
        lst.append(item)
        self._save()
        return {"result": 0, "idx": idx}

    def _ubus_gwweb_virserver__edit(self, args: dict, _ik: str | None) -> dict:
        idx = int(args.get("idx", 0))
        for item in self._data["advanced"]["virserver"]:
            if int(item.get("idx", 0)) == idx:
                item.update(args)
                if "lease_time" in args:
                    item["lease_duration"] = args["lease_time"]
        self._save()
        return {"result": 0}

    def _ubus_gwweb_virserver__delete(self, args: dict, _ik: str | None) -> dict:
        idx = int(args.get("idx", 0))
        self._data["advanced"]["virserver"] = [
            it for it in self._data["advanced"]["virserver"] if int(it.get("idx", 0)) != idx
        ]
        self._save()
        return {"result": 0}

    def _ubus_rtweb_iptv__getIptvInfo(self, args: dict, _ik: str | None) -> dict:
        return copy.deepcopy(self._data["advanced"]["iptv"])

    def _ubus_rtweb_iptv__setIptvConf(self, args: dict, _ik: str | None) -> dict:
        iptv = self._data["advanced"]["iptv"]
        if "wanname" in args:
            iptv["wanname"] = args["wanname"]
        if "proxy_enable" in args:
            iptv["proxy_enable"] = bool(args["proxy_enable"])
        if "snooping_enable" in args:
            iptv["snooping_enable"] = bool(args["snooping_enable"])
        self._save()
        return {"result": 0}

    def _ubus_rtweb_ddns__getCfg(self, args: dict, _ik: str | None) -> dict:
        lst = self._data["advanced"]["ddns_list"]
        return {"total": len(lst), "ddns_list": copy.deepcopy(lst)}

    def _ubus_rtweb_ddns__setCfg(self, args: dict, _ik: str | None) -> dict:
        lst = self._data["advanced"]["ddns_list"]
        cname = args.get("cfg_name", "")
        if any(x.get("cfg_name") == cname for x in lst):
            return {"result": 1}
        eidx = f"ddns_{len(lst) + 1}"
        item = copy.deepcopy(args)
        item["entry_index"] = eidx
        lst.append(item)
        self._data["advanced"]["ddns_status"][eidx] = {"pid": 1234, "ip": "113.161.75.42"}
        self._save()
        return {"result": 0}

    def _ubus_rtweb_ddns__delCfg(self, args: dict, _ik: str | None) -> dict:
        cname = args.get("cfg_name", "")
        removed = [x.get("entry_index") for x in self._data["advanced"]["ddns_list"] if x.get("cfg_name") == cname]
        self._data["advanced"]["ddns_list"] = [x for x in self._data["advanced"]["ddns_list"] if x.get("cfg_name") != cname]
        for eidx in removed:
            self._data["advanced"]["ddns_status"].pop(eidx, None)
        self._save()
        return {"result": 0}

    def _ubus_rtweb_ddns__start(self, args: dict, _ik: str | None) -> dict:
        cname = args.get("cfg_name", "")
        for x in self._data["advanced"]["ddns_list"]:
            if x.get("cfg_name") == cname:
                self._data["advanced"]["ddns_status"][x["entry_index"]] = {"pid": 1234, "ip": "113.161.75.42"}
        self._save()
        return {"result": 0}

    def _ubus_rtweb_ddns__stop(self, args: dict, _ik: str | None) -> dict:
        cname = args.get("cfg_name", "")
        for x in self._data["advanced"]["ddns_list"]:
            if x.get("cfg_name") == cname:
                self._data["advanced"]["ddns_status"][x["entry_index"]] = {"pid": 0, "ip": ""}
        self._save()
        return {"result": 0}

    def _ubus_luci_ddns__get_services_status(self, args: dict, _ik: str | None) -> list:
        st = self._data["advanced"]["ddns_status"]
        if not st:
            return [0]
        return [0, copy.deepcopy(st)]

    def _ubus_gwweb_vpn__get(self, args: dict, _ik: str | None) -> dict:
        return {"vpncfg": copy.deepcopy(self._data["advanced"]["vpn_cfg"])}

    def _ubus_gwweb_vpn__info(self, args: dict, _ik: str | None) -> dict:
        return {"vpninfo": copy.deepcopy(self._data["advanced"]["vpn_info"])}

    def _ubus_gwweb_vpn__add(self, args: dict, session_ifkey: str | None) -> dict:
        keys = [k for k in (session_ifkey, self._data["auth"]["ifkey"]) if k]
        lst = self._data["advanced"]["vpn_cfg"]
        idx = _next_index(lst)
        pwd = aes_decrypt_if_needed(args.get("password", ""), keys)
        entry = {
            "index": idx,
            "enable": int(args.get("enable", 1)),
            "TunnelType": int(args.get("type", 1)),
            "TunnelName": args.get("name", ""),
            "TunnelServer": args.get("server", ""),
            "Username": args.get("username", ""),
            "password": pwd,
            "pptp_mppe": int(args.get("pptp_mppe", 0)),
            "encrypt_mode": int(args.get("encrypt_mode", 0)),
            "encrypt_key": args.get("encrypt_key", ""),
        }
        lst.append(entry)
        self._sync_vpn_info()
        self._save()
        return {"result": 0, "index": idx}

    def _ubus_gwweb_vpn__edit(self, args: dict, session_ifkey: str | None) -> dict:
        keys = [k for k in (session_ifkey, self._data["auth"]["ifkey"]) if k]
        idx = int(args.get("index", 0))
        for item in self._data["advanced"]["vpn_cfg"]:
            if int(item.get("index", 0)) == idx:
                item["enable"] = int(args.get("enable", item["enable"]))
                item["TunnelType"] = int(args.get("type", item["TunnelType"]))
                item["TunnelName"] = args.get("name", item["TunnelName"])
                item["TunnelServer"] = args.get("server", item["TunnelServer"])
                item["Username"] = args.get("username", item["Username"])
                if "password" in args:
                    item["password"] = aes_decrypt_if_needed(args["password"], keys)
                item["pptp_mppe"] = int(args.get("pptp_mppe", item["pptp_mppe"]))
                item["encrypt_mode"] = int(args.get("encrypt_mode", item["encrypt_mode"]))
                item["encrypt_key"] = args.get("encrypt_key", item.get("encrypt_key", ""))
        self._sync_vpn_info()
        self._save()
        return {"result": 0}

    def _ubus_gwweb_vpn__delete(self, args: dict, _ik: str | None) -> dict:
        idx = int(args.get("index", 0))
        self._data["advanced"]["vpn_cfg"] = [v for v in self._data["advanced"]["vpn_cfg"] if int(v.get("index", 0)) != idx]
        self._sync_vpn_info()
        self._save()
        return {"result": 0}

    def _ubus_gwweb_vpn__action(self, args: dict, _ik: str | None) -> dict:
        idx = int(args.get("index", 0))
        act = int(args.get("action", 0))
        for item in self._data["advanced"]["vpn_cfg"]:
            if int(item.get("index", 0)) == idx:
                item["enable"] = act
        self._sync_vpn_info()
        self._save()
        return {"result": 0}

    def _sync_vpn_info(self) -> None:
        self._data["advanced"]["vpn_info"] = [
            {
                "TunnelName": v["TunnelName"],
                "TunnelType": v["TunnelType"],
                "Status": "Connected" if v["enable"] == 1 else "Disconnected",
                "Info": {
                    "Address": "10.8.0.2" if v["enable"] == 1 else "",
                    "Server": v["TunnelServer"],
                    "Dns": "8.8.8.8,8.8.4.4",
                    "Uptime": 120 if v["enable"] == 1 else 0,
                },
            }
            for v in self._data["advanced"]["vpn_cfg"]
        ]

    # -------------------- UCI --------------------
    def _ubus_uci__get(self, args: dict, _ik: str | None) -> dict:
        cfg = self._data["uci"].get(args.get("config", ""), {})
        sec = args.get("section")
        opt = args.get("option")
        if sec and opt:
            return {"value": cfg.get(sec, {}).get(opt)}
        if sec:
            return {"values": copy.deepcopy(cfg.get(sec, {}))}
        return {"values": copy.deepcopy(cfg)}

    def _ubus_uci__set(self, args: dict, _ik: str | None) -> dict:
        cfg_name = args.get("config")
        sec = args.get("section")
        vals = args.get("values") or {}
        if cfg_name and sec:
            self._data["uci"].setdefault(cfg_name, {}).setdefault(sec, {}).update(vals)
            self._save()
        return {"result": 0}

    def _ubus_uci__apply(self, args: dict, _ik: str | None) -> dict:
        return {"result": 0}

    def _ubus_uci__commit(self, args: dict, _ik: str | None) -> dict:
        return {"result": 0}


_USER_STORES: dict[str, ConfigStore] = {}
_USER_LAST_SEEN: dict[str, float] = {}
_STORE_LOCK = threading.RLock()
_STORE_CTX = threading.local()
_MAX_SESSIONS = max(
    200,
    int(
        os.environ.get("FTC_AX3000S_AP_MAX_STORES")
        or os.environ.get("FTC_SIM_LIGHT_MAX_SESSIONS")
        or "2500"
    ),
)
_SESSION_TTL_SEC = max(60, int(os.environ.get("FTC_SIM_SESSION_TTL", "1800") or 1800))


def bind_user(user_key: str | None) -> None:
    _STORE_CTX.key = str(user_key or "").strip() or "default"


def current_user_key() -> str:
    return getattr(_STORE_CTX, "key", "default")


def _gc_user_stores_unlocked(now: float, reserve_slot: bool = False) -> None:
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


def get_user_store(user_key: str | None = None) -> ConfigStore:
    key = str(user_key or "").strip() or current_user_key()
    now = time.time()
    with _STORE_LOCK:
        store = _USER_STORES.get(key)
        if store is None:
            if len(_USER_STORES) >= _MAX_SESSIONS:
                _gc_user_stores_unlocked(now, reserve_slot=True)
            if key == "default":
                store = ConfigStore(path=STATE_PATH, persist=True)
            else:
                store = ConfigStore(path=None, persist=False)
            _USER_STORES[key] = store
        _USER_LAST_SEEN[key] = now
        return store


def reset_user_store(user_key: str | None = None) -> None:
    key = str(user_key or "").strip() or current_user_key()
    with _STORE_LOCK:
        store = _USER_STORES.get(key)
        if store is None:
            if key == "default":
                store = ConfigStore(path=STATE_PATH, persist=True)
            else:
                store = ConfigStore(path=None, persist=False)
            _USER_STORES[key] = store
        _USER_LAST_SEEN[key] = time.time()
    store.reset()


class _StoreProxy:
    def __getattr__(self, name: str) -> Any:
        return getattr(get_user_store(), name)


STORE = _StoreProxy()
