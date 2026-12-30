#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Per-(ktv_id, node_id) simulator backend adapters, A -> B sync, and workspace store.

Provides:
- Strict validation for node IDs and session keys to prevent path traversal or
  session collisions when multiple identical simulator models share the canvas.
- Unified read/write/reset backend adapters for all 16 hardware simulators.
- Topology propagation enforcing Router-mode WAN-only provisioning vs AP/Mesh
  Agent full LAN/DHCP/DNS/Wi-Fi/Topology sync.
- Per-KTV workspace persistence (memory + disk JSON) for F5 browser reload.
"""

from __future__ import annotations

from collections import OrderedDict
import contextlib
import copy
import hashlib
import importlib
import ipaddress
import json
import os
from pathlib import Path
import re
import socket
import struct
import sys
import threading
import time
from typing import Any
import zlib

ALL_SIM_IDS = (
    "sim_ac1000f",
    "sim_ax3000c",
    "sim_ax3000gz",
    "sim_ax3000gz_v2",
    "sim_ax3000gzv3",
    "sim_ax3000hv2",
    "sim_ax3000s",
    "sim_be12000",
    "sim_be15000",
    "sim_ac1000HI",
    "sim_vigor2927",
    "sim_be6500c",
    "sim_ONT_be6500c",
    "sim_mikrotik_hexs",
    "sim_ac1000cv2",
    "sim_ac1000z",
    "sim_ax1800gz",
    "sim_ax3000s_ap",
)

ROUTER_DEFAULT_SIM_IDS = frozenset({"sim_vigor2927", "sim_mikrotik_hexs"})
GATEWAY_DEFAULT_SIM_IDS = frozenset({
    "sim_be12000",
    "sim_be15000",
    "sim_ONT_be6500c",
    "sim_ac1000f",
    "sim_ax3000gz",
    "sim_ax3000gz_v2",
    "sim_ax3000gzv3",
    "sim_ax3000hv2",
    "sim_ac1000HI",
    "sim_ac1000z",
    "sim_ax1800gz",
})

_SAFE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
_BASE_DIR = Path(__file__).resolve().parent
_WORKSPACE_DIR = _BASE_DIR / "data" / "mesh_lab_workspaces"
_WORKSPACE_TTL_SEC = 14 * 86400
_WORKSPACE_RAM_TTL_SEC = max(120, int(os.environ.get("FTC_MESH_WS_RAM_TTL", "3600") or 3600))
_WORKSPACE_RAM_MAX_ENTRIES = max(200, int(os.environ.get("FTC_MESH_WS_RAM_MAX", "3600") or 3600))

_ADAPTER_LOCK = threading.RLock()
_META_LOCK = threading.Lock()
_WORKSPACE_LOCK = threading.RLock()
_KTV_SYNC_LOCK_COUNT = 128
_KTV_SYNC_LOCKS = [threading.RLock() for _ in range(_KTV_SYNC_LOCK_COUNT)]
_WORKSPACE_FILE_LOCK_COUNT = 64
_WORKSPACE_FILE_LOCKS = [threading.Lock() for _ in range(_WORKSPACE_FILE_LOCK_COUNT)]


def _ktv_lock_for(raw_key: str | None) -> threading.RLock:
    base = sanitize_base_ktv_id(str(raw_key or "").replace("cookie:", ""))
    return _KTV_SYNC_LOCKS[zlib.crc32(base.encode("utf-8")) % _KTV_SYNC_LOCK_COUNT]


def _workspace_file_lock_for(safe_ktv: str) -> threading.Lock:
    return _WORKSPACE_FILE_LOCKS[zlib.crc32(safe_ktv.encode("utf-8")) % _WORKSPACE_FILE_LOCK_COUNT]

_WORKSPACES: OrderedDict[str, dict[str, Any]] = OrderedDict()
_WORKSPACE_SIGNATURES: dict[str, str] = {}
_NODE_META_MAX_ENTRIES = max(3000, int(os.environ.get("FTC_MESH_META_MAX_ENTRIES", "10000") or 10000))
_NODE_META_TTL_SEC = max(300, int(os.environ.get("FTC_MESH_META_TTL_SEC", "7200") or 7200))
_NODE_META: OrderedDict[tuple[str, str], dict[str, Any]] = OrderedDict()
_NODE_META_TS: dict[tuple[str, str], float] = {}
_LAST_SYNC_SEQ_MAX_ENTRIES = max(3000, int(os.environ.get("FTC_MESH_SYNC_SEQ_MAX", "6000") or 6000))
_LAST_SYNC_SEQ_TTL_SEC = max(300, int(os.environ.get("FTC_MESH_SYNC_SEQ_TTL_SEC", "7200") or 7200))
_LAST_SYNC_SEQ: OrderedDict[str, int] = OrderedDict()
_LAST_SYNC_SEQ_TS: dict[str, float] = {}


# ---------------------------------------------------------------------------
# Identity / Validation Helpers
# ---------------------------------------------------------------------------

def is_valid_node_id(node_id: str | None) -> bool:
    return bool(isinstance(node_id, str) and _SAFE_ID_RE.match(node_id))


def sanitize_base_ktv_id(raw_ktv_id: str | None) -> str:
    s = str(raw_ktv_id or "").strip()
    if "__mn_" in s:
        s = s.split("__mn_", 1)[0]
    cleaned = "".join(c for c in s if c.isalnum() or c in ("-", "_"))[:64]
    return cleaned or "default"


def make_node_session_key(base_ktv_id: str, node_id: str | None) -> str:
    safe_base = sanitize_base_ktv_id(base_ktv_id)
    if not node_id:
        return safe_base
    if not is_valid_node_id(node_id):
        raise ValueError(f"Invalid node_id: {node_id!r}")
    return f"{safe_base}__mn_{node_id}"


# ---------------------------------------------------------------------------
# IPv4 / Subnet Helpers
# ---------------------------------------------------------------------------

def _is_ipv4(val: Any) -> bool:
    if not isinstance(val, str):
        return False
    try:
        ipaddress.IPv4Address(val.strip())
        return True
    except Exception:
        return False


def _ip_to_le_u32(ip_str: str) -> int:
    return struct.unpack("<I", socket.inet_aton(ip_str.strip()))[0]


def _le_u32_to_ip(val: int) -> str:
    return socket.inet_ntoa(struct.pack("<I", int(val) & 0xFFFFFFFF))


def _ip_network(ip_str: str, mask_str: str) -> ipaddress.IPv4Network:
    try:
        return ipaddress.IPv4Network(f"{ip_str.strip()}/{mask_str.strip()}", strict=False)
    except Exception:
        return ipaddress.IPv4Network("192.168.1.0/24")


def _same_subnet(ip_a: str, ip_b: str, mask_str: str) -> bool:
    if not (_is_ipv4(ip_a) and _is_ipv4(ip_b)):
        return False
    try:
        net_a = _ip_network(ip_a, mask_str)
        return ipaddress.IPv4Address(ip_b.strip()) in net_a
    except Exception:
        return False


def _derive_subnet_ip(gw_ip: str, mask_str: str, host_slot: int, existing_ip: str = "") -> str:
    """Return an IP inside gw_ip's subnet without colliding with gw_ip."""
    net = _ip_network(gw_ip, mask_str)
    gw_addr = ipaddress.IPv4Address(gw_ip.strip()) if _is_ipv4(gw_ip) else ipaddress.IPv4Address("192.168.1.1")
    if _is_ipv4(existing_ip):
        cand = ipaddress.IPv4Address(existing_ip.strip())
        if cand in net and cand != gw_addr and cand != net.network_address and cand != net.broadcast_address:
            return str(cand)
    net_int = int(net.network_address)
    bcast_int = int(net.broadcast_address)
    offset = max(2, min(250, host_slot + 1))
    for step in range(offset, 252):
        cand_int = net_int + step
        if net_int < cand_int < bcast_int and cand_int != int(gw_addr):
            return str(ipaddress.IPv4Address(cand_int))
    for cand_int in range(net_int + 2, bcast_int):
        if cand_int != int(gw_addr):
            return str(ipaddress.IPv4Address(cand_int))
    return str(gw_addr)


def _derive_pool_bounds(gw_ip: str, mask_str: str, start_ip: str = "", end_ip: str = "") -> tuple[str, str]:
    net = _ip_network(gw_ip, mask_str)
    base_prefix = ".".join(str(net.network_address).split(".")[:3])
    s_ip = start_ip.strip() if _same_subnet(gw_ip, start_ip, mask_str) else f"{base_prefix}.100"
    e_ip = end_ip.strip() if _same_subnet(gw_ip, end_ip, mask_str) else f"{base_prefix}.200"
    return s_ip, e_ip


def _pool_size(start_ip: str, end_ip: str, default: int = 100) -> int:
    if not (_is_ipv4(start_ip) and _is_ipv4(end_ip)):
        return default
    diff = int(ipaddress.IPv4Address(end_ip.strip())) - int(ipaddress.IPv4Address(start_ip.strip())) + 1
    return max(1, min(253, diff))


def _end_ip_from_pool_size(start_ip: str, pool_size: Any) -> str:
    if not _is_ipv4(start_ip):
        return ""
    try:
        cnt = max(1, min(253, int(pool_size)))
        start_int = int(ipaddress.IPv4Address(start_ip.strip()))
        end_int = min((start_int & 0xFFFFFF00) + 254, start_int + cnt - 1)
        return str(ipaddress.IPv4Address(end_int))
    except Exception:
        return ""


def _parse_int(val: Any, default: int = 0) -> int:
    try:
        return int(str(val).strip())
    except Exception:
        return default


# ---------------------------------------------------------------------------
# Security / Bandwidth Normalization Helpers
# ---------------------------------------------------------------------------

def _normalize_security(sec: str | None) -> str:
    s = str(sec or "").strip().lower()
    if not s or "wpa2" in s and "wpa3" in s or "sae" in s and "psk" in s or "transition" in s:
        return "WPA2/WPA3-PSK"
    if "wpa3" in s or "sae" in s:
        return "WPA3-SAE"
    if "open" in s or "none" in s:
        return "Open"
    if "wpa2" in s or "11i" in s or "psk2" in s or "aes" in s:
        return "WPA2-PSK"
    return str(sec or "WPA2/WPA3-PSK")


def _normalize_bandwidth(bw: str | None) -> str:
    s = str(bw or "").strip().upper()
    for val in ("320", "160", "80", "40", "20"):
        if val in s:
            return f"{val}MHz"
    if "AUTO" in s:
        return "Auto"
    return "80MHz"


def _normalize_channel(ch: Any) -> str:
    s = str(ch or "").strip()
    if not s or s.lower() == "auto":
        return "auto"
    return s


def _zte_sec_tuple(security: str) -> dict[str, str]:
    s = _normalize_security(security)
    if s == "WPA3-SAE":
        return {
            "BeaconType": "WPA3",
            "11iEncryptType": "AESEncryption",
            "11iAuthMode": "SAEAuthentication",
            "WPA3AuthMode": "SAEAuthentication",
            "WPA3EncryptType": "AESEncryption",
        }
    if s == "WPA2/WPA3-PSK":
        return {
            "BeaconType": "11i",
            "11iEncryptType": "AESEncryption",
            "11iAuthMode": "PSKAuthentication",
            "WPA3AuthMode": "SAEAuthentication",
            "WPA3EncryptType": "AESEncryption",
        }
    if s == "Open":
        return {
            "BeaconType": "None",
            "11iEncryptType": "None",
            "11iAuthMode": "None",
            "WPA3AuthMode": "None",
            "WPA3EncryptType": "None",
        }
    return {
        "BeaconType": "11i",
        "11iEncryptType": "AESEncryption",
        "11iAuthMode": "PSKAuthentication",
        "WPA3AuthMode": "None",
        "WPA3EncryptType": "None",
    }


def _openwrt_htmode(bw: str, is_5g: bool) -> str:
    norm = _normalize_bandwidth(bw)
    if "160" in norm:
        return "HE160" if is_5g else "HT40"
    if "80" in norm:
        return "HE80" if is_5g else "HT40"
    if "40" in norm:
        return "HE40" if is_5g else "HT40"
    return "HE20" if is_5g else "HT20"


# ---------------------------------------------------------------------------
# Normalized Config / Role Classification
# ---------------------------------------------------------------------------

def is_router_mode_node(node: dict[str, Any] | None) -> bool:
    """Return True if node operates as a standalone L3 Router rather than AP/Bridge."""
    if not isinstance(node, dict):
        return False
    fw = node.get("firmwareConfig") if isinstance(node.get("firmwareConfig"), dict) else {}
    explicit_mode = str(
        node.get("opMode")
        or fw.get("opMode")
        or node.get("mode")
        or ""
    ).strip().lower()
    mesh_role = str(node.get("meshRole") or fw.get("meshRole") or "").strip().lower()

    if explicit_mode in ("ap", "agent", "mesh_agent", "mesh", "bridge", "repeater", "extender"):
        return False
    if mesh_role in ("agent", "ap", "bridge", "extender", "repeater"):
        return False
    if explicit_mode in ("router", "gateway", "nat_router"):
        return True

    sim_id = str(node.get("simId") or node.get("sim_id") or "").strip()
    cat = str(node.get("category") or node.get("role") or "").strip().lower()
    if sim_id in ROUTER_DEFAULT_SIM_IDS or cat == "router":
        return True
    return False


def normalize_cfg(raw: dict[str, Any] | None = None) -> dict[str, Any]:
    """Normalize arbitrary node config/firmwareConfig into unified snake/camel contract."""
    src = dict(raw or {})
    lan_ip = str(src.get("lanIp") or src.get("lan_ip") or src.get("ip") or "192.168.1.1").strip() or "192.168.1.1"
    netmask = str(src.get("netmask") or src.get("subnetMask") or src.get("subnet_mask") or "255.255.255.0").strip() or "255.255.255.0"
    dhcp_start_raw = str(src.get("dhcpStart") or src.get("dhcpStartIp") or src.get("dhcp_start") or "").strip()
    dhcp_end_raw = str(src.get("dhcpEnd") or src.get("dhcpEndIp") or src.get("dhcp_end") or "").strip()
    dhcp_start, dhcp_end = _derive_pool_bounds(lan_ip, netmask, dhcp_start_raw, dhcp_end_raw)

    dhcp_raw = src.get("dhcpEnable") if "dhcpEnable" in src else src.get("dhcp_enable", True)
    if isinstance(dhcp_raw, str):
        dhcp_en = dhcp_raw.strip().lower() not in ("0", "false", "no", "off")
    else:
        dhcp_en = bool(dhcp_raw)

    ssid = str(src.get("ssid") or "FPT_Telecom_WiFi7").strip() or "FPT_Telecom_WiFi7"
    ssid5g = str(src.get("ssid5g") or ssid).strip() or ssid
    password = str(src.get("password") or src.get("wpaKey") or src.get("key") or "12345678")
    password5g = str(src.get("password5g") or src.get("wpaKey5g") or password)
    sec_base = _normalize_security(src.get("security") or src.get("securityMode"))
    sec2g = _normalize_security(src.get("security2g") or src.get("authMode2g") or sec_base)
    sec5g = _normalize_security(src.get("security5g") or src.get("authMode5g") or sec_base)
    dns1_raw = src.get("dns1") if "dns1" in src else (src.get("primaryDns") if "primaryDns" in src else src.get("primary_dns"))
    dns2_raw = src.get("dns2") if "dns2" in src else (src.get("secondaryDns") if "secondaryDns" in src else src.get("secondary_dns"))
    has_dns_clear = bool(src.get("hasExplicitDns")) and not (str(dns1_raw or "").strip() or str(dns2_raw or "").strip())
    has_explicit_dns = bool(dns1_raw or dns2_raw or src.get("hasExplicitDns"))
    dns1 = "" if has_dns_clear else (str(dns1_raw or "8.8.8.8").strip() or lan_ip)
    dns2 = "" if has_dns_clear else (str(dns2_raw or "8.8.4.4").strip() or "8.8.4.4")
    gateway_ip = str(src.get("gatewayIp") or src.get("gateway_ip") or lan_ip).strip() or lan_ip

    mesh_nodes = src.get("meshNodes") if isinstance(src.get("meshNodes"), list) else (
        src.get("slaves") if isinstance(src.get("slaves"), list) else []
    )
    clients = src.get("clients") if isinstance(src.get("clients"), list) else []

    return {
        "ssid": ssid,
        "ssid5g": ssid5g,
        "password": password,
        "password5g": password5g,
        "security": sec2g,
        "security2g": sec2g,
        "security5g": sec5g,
        "hideSsid2g": bool(src.get("hideSsid2g", False)),
        "hideSsid5g": bool(src.get("hideSsid5g", False)),
        "channel": _normalize_channel(src.get("channel") or src.get("channel24")),
        "channel5g": _normalize_channel(src.get("channel5g") or src.get("channel") or "36"),
        "bandwidth": _normalize_bandwidth(src.get("bandwidth") or src.get("bandWidth")),
        "lanIp": lan_ip,
        "gatewayIp": gateway_ip,
        "netmask": netmask,
        "dhcpEnable": dhcp_en,
        "dhcpStart": dhcp_start,
        "dhcpEnd": dhcp_end,
        "dhcpLease": str(src.get("dhcpLease") or src.get("leaseTime") or src.get("lease_time") or "86400"),
        "dns1": dns1,
        "dns2": dns2,
        "hasExplicitDns": has_explicit_dns,
        "meshRole": str(src.get("meshRole") or "Controller"),
        "opMode": str(src.get("opMode") or ""),
        "wanIp": str(src.get("wanIp") or src.get("wan_ip") or "").strip(),
        "wanMask": str(src.get("wanMask") or src.get("wan_mask") or netmask).strip(),
        "wanGateway": str(src.get("wanGateway") or src.get("wan_gateway") or "").strip(),
        "wanDns1": str(src.get("wanDns1") or src.get("wan_dns1") or "").strip(),
        "wanDns2": str(src.get("wanDns2") or src.get("wan_dns2") or "").strip(),
        "meshNodes": copy.deepcopy(mesh_nodes),
        "clients": copy.deepcopy(clients),
        "meshEnabled": src.get("meshEnabled") if "meshEnabled" in src else None,
        "vapDiffMode": (bool(src.get("vapDiffMode")) if src.get("vapDiffMode") is not None else None),
        "wifi2gDisabled": bool(src.get("wifi2gDisabled", False)),
        "wifi5gDisabled": bool(src.get("wifi5gDisabled", False)),
        "rootMac": str(src.get("rootMac") or ""),
        "rootHostname": str(src.get("rootHostname") or ""),
        "rootLanIp": str(src.get("rootLanIp") or ""),
        "rootSerial": str(src.get("rootSerial") or ""),
        "rootModel": str(src.get("rootModel") or ""),
        "pppoeUser": str(src.get("pppoeUser") or src.get("pppUser") or ""),
        "pppoePass": str(src.get("pppoePass") or src.get("pppPass") or ""),
        "wanProto": str(src.get("wanProto") or ""),
        "wanIpMode": str(src.get("wanIpMode") or ""),
        "wanNat": str(src.get("wanNat") or ""),
        "wanVlan": str(src.get("wanVlan") or ""),
        "wanConnectionName": str(src.get("wanConnectionName") or ""),
        "topologyPeerCount": int(src.get("topologyPeerCount") or 0),
        "topologyPeers": list(src.get("topologyPeers") or []),
        "untouchedViolations": list(src.get("untouchedViolations") or []),
        "internetUp": bool(src.get("internetUp", False)),
        "webguiTouched": bool(src.get("webguiTouched", False)),
        "meshWebguiSaved": bool(src.get("meshWebguiSaved", False)),
        "meshExplicitAgent": bool(src.get("meshExplicitAgent", False)),
        "meshRoleRaw": str(src.get("meshRoleRaw") or ""),
    }


def _to_frontend_contract(cfg: dict[str, Any]) -> dict[str, Any]:
    """Return merged camelCase keys matching both firmwareConfig and backend readback."""
    c = normalize_cfg(cfg)
    c["wpaKey"] = c["password"]
    c["subnetMask"] = c["netmask"]
    c["dhcpStartIp"] = c["dhcpStart"]
    c["dhcpEndIp"] = c["dhcpEnd"]
    c["leaseTime"] = c["dhcpLease"]
    c["primaryDns"] = c["dns1"]
    c["secondaryDns"] = c["dns2"]
    return c


# ---------------------------------------------------------------------------
# Simulator Module Resolution
# ---------------------------------------------------------------------------

def _get_sim_module(sim_id: str):
    run_all_mod = sys.modules.get("run_all")
    if run_all_mod is None or not hasattr(run_all_mod, "SIM_HANDLERS"):
        main_mod = sys.modules.get("__main__")
        if main_mod is not None and hasattr(main_mod, "SIM_HANDLERS"):
            run_all_mod = main_mod
        else:
            run_all_mod = importlib.import_module("run_all")
    handler_cls = getattr(run_all_mod, "SIM_HANDLERS", {}).get(sim_id)
    if handler_cls is None:
        return None
    return sys.modules.get(handler_cls.__module__) or importlib.import_module(handler_cls.__module__)


def _get_ax3000c_kho_mod():
    if "ax3000c_kho_cau_hinh" not in sys.modules:
        _get_sim_module("sim_ax3000c")
    return sys.modules.get("ax3000c_kho_cau_hinh") or importlib.import_module("simulators.sim_ax3000c.fw_053.src.ax3000c_kho_cau_hinh")


def _prune_meta_unlocked(now: float) -> None:
    expired = [k for k, ts in _NODE_META_TS.items() if (now - ts) > _NODE_META_TTL_SEC]
    for k in expired:
        _NODE_META_TS.pop(k, None)
        _NODE_META.pop(k, None)
    while len(_NODE_META) >= _NODE_META_MAX_ENTRIES:
        evicted_k, _ = _NODE_META.popitem(last=False)
        _NODE_META_TS.pop(evicted_k, None)


def _prune_sync_seq_unlocked(now: float) -> None:
    expired = [k for k, ts in _LAST_SYNC_SEQ_TS.items() if (now - ts) > _LAST_SYNC_SEQ_TTL_SEC]
    for k in expired:
        _LAST_SYNC_SEQ_TS.pop(k, None)
        _LAST_SYNC_SEQ.pop(k, None)
    while len(_LAST_SYNC_SEQ) >= _LAST_SYNC_SEQ_MAX_ENTRIES:
        evicted_k, _ = _LAST_SYNC_SEQ.popitem(last=False)
        _LAST_SYNC_SEQ_TS.pop(evicted_k, None)


def _meta_get(sim_id: str, session_key: str) -> dict[str, Any]:
    meta_key = (sim_id, session_key)
    now = time.monotonic()
    with _META_LOCK:
        ts = _NODE_META_TS.get(meta_key)
        if ts is not None and (now - ts) > _NODE_META_TTL_SEC:
            _NODE_META.pop(meta_key, None)
            _NODE_META_TS.pop(meta_key, None)
            return {}
        val = _NODE_META.get(meta_key)
        if val is None:
            return {}
        _NODE_META.move_to_end(meta_key)
        _NODE_META_TS[meta_key] = now
        return dict(val)


def _meta_set(sim_id: str, session_key: str, cfg: dict[str, Any], patch_only: dict[str, Any] | None = None) -> None:
    meta_key = (sim_id, session_key)
    now = time.monotonic()
    with _META_LOCK:
        if meta_key not in _NODE_META:
            _prune_meta_unlocked(now)
            _NODE_META[meta_key] = {}
        else:
            _NODE_META.move_to_end(meta_key)
        _NODE_META_TS[meta_key] = now
        cur = _NODE_META[meta_key]
        if patch_only is not None:
            cur.update(copy.deepcopy(patch_only))
        else:
            for k in (
                "security", "channel", "channel5g", "bandwidth", "gatewayIp",
                "opMode", "meshRole", "wanIp", "wanMask", "wanGateway", "wanDns1",
                "wanDns2", "meshNodes", "clients", "ssid5g", "password",
            ):
                if k in cfg:
                    cur[k] = copy.deepcopy(cfg[k])


# ---------------------------------------------------------------------------
# Shared Helpers for Specific Simulator Families
# ---------------------------------------------------------------------------

def _get_zte_xml_store(mod, session_key: str):
    cs_mod = sys.modules[mod.STORE.__module__]
    cs_mod.bind_user(session_key)
    return cs_mod, cs_mod.get_user_store(session_key)


def _zte_xml_tag_items(store, tag: str) -> list[dict[str, Any]]:
    real_tag = store._resolve_tag(tag) if hasattr(store, "_resolve_tag") else tag
    if hasattr(store, "_generic_values"):
        return store._generic_values.get(real_tag, [])
    if hasattr(store, "_values"):
        return store._values.get(real_tag, [])
    return []


def _zte_xml_read_inst(store, tag: str, target_inst_id: str) -> dict[str, str]:
    items = _zte_xml_tag_items(store, tag)
    cur = None
    out: dict[str, str] = {}
    for item in items:
        if item.get("name") == "_InstID":
            cur = item.get("value")
            if out and cur != target_inst_id:
                break
        if cur == target_inst_id:
            out[item["name"]] = str(item.get("value", ""))
    return out


def _zte_xml_write_inst(store, tag: str, target_inst_id: str, fields: dict[str, Any]) -> bool:
    items = _zte_xml_tag_items(store, tag)
    cur = None
    updated = False
    with store._lock:
        for item in items:
            if item.get("name") == "_InstID":
                cur = item.get("value")
            if cur == target_inst_id and item["name"] in fields:
                item["value"] = str(fields[item["name"]])
                updated = True
    return updated


def _ensure_be12000_user_sim(mod, session_key: str) -> dict[str, Any]:
    with mod._SIM_LOCK:
        if session_key not in mod._USER_SIMS:
            raw_safe = "".join(c for c in session_key if c.isalnum() or c in ("-", "_")) or "default"
            if len(raw_safe) > 40:
                import hashlib
                safe_id = raw_safe[:22] + "_" + hashlib.sha1(session_key.encode("utf-8")).hexdigest()[:12]
            else:
                safe_id = raw_safe
            state_dir = os.path.join(mod.THU_MUC, "state")
            os.makedirs(state_dir, exist_ok=True)
            user_state_file = os.path.join(state_dir, f"user-{safe_id}.json")
            store = mod.ConfigStore(user_state_file, mod.FACTORY)
            session = mod.Session("admin", "admin")
            disp = mod.Dispatcher(mod.THU_MUC, store, session, mod._CGI_MAP_OBJ)
            mod._USER_SIMS[session_key] = {
                "store": store,
                "session": session,
                "disp": disp,
                "chi_tiet": False,
                "last_active": time.time(),
                "state_file": user_state_file,
            }
        sim = mod._USER_SIMS[session_key]
        sim["last_active"] = time.time()
        return sim


# ---------------------------------------------------------------------------
# All 16 Simulator Adapters (Read + Write + Reset)
# ---------------------------------------------------------------------------

def _be12000_get_inst(store, ten_obj: str, inst_id: str | None = None) -> dict[str, Any]:
    insts = store.instances(ten_obj) if hasattr(store, "instances") else []
    if inst_id is not None and hasattr(store, "chi_so_theo_instid"):
        idx = store.chi_so_theo_instid(ten_obj, inst_id)
        if idx is not None and 0 <= idx < len(insts):
            return dict(insts[idx])
    return dict(insts[0]) if insts else {}


def _be12000_set_inst(store, ten_obj: str, inst_id: str | None, fields: dict[str, Any]) -> None:
    idx = None
    if inst_id is not None and hasattr(store, "chi_so_theo_instid"):
        idx = store.chi_so_theo_instid(ten_obj, inst_id)
    if idx is not None:
        store.ghi(ten_obj, fields, inst=idx)
    else:
        store.ghi(ten_obj, fields, inst=0)


def _build_be12000_topo_payload(cfg: dict[str, Any], em_enabled: bool) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    slaves_raw = [] if not em_enabled else [
        sl for sl in (cfg.get("meshNodes") or [])
        if isinstance(sl, dict) and str(sl.get("role") or "").strip().lower() != "router"
    ]
    slave_entries: list[dict[str, Any]] = []
    for idx, sl in enumerate(slaves_raw, start=1):
        sl_name = str(sl.get("model") or sl.get("name") or "BE15000Z")
        dev_name = "BE15000Z" if "BE15000" in sl_name.upper() else sl_name
        bh = str(sl.get("backhaul") or "Ethernet")
        is_wifi_bh = ("wi-fi" in bh.lower() or "wifi" in bh.lower())
        access_type = ("2" if "5g" in bh.lower() else "1") if is_wifi_bh else "ETH"
        slave_entries.append({
            "DeviceName": dev_name,
            "SoftwareVer": "V3.0.0P2_VN2-o" if dev_name == "BE15000Z" else "1.0.0",
            "MacAddr": str(sl.get("mac") or f"aa:bb:cc:00:00:{0x14 + idx:02x}"),
            "IpAddr": str(sl.get("ip") or sl.get("lanIp") or "192.168.1.100"),
            "AccessType": access_type,
            "LinkSpeed": str(int(sl.get("speed_mbps") or 1000)),
            "instID": f"MESH.AGENT{idx}",
            "BhStaRssi": "-52" if is_wifi_bh else "0",
            "BhStaDataUpBpsRate": "0",
            "BhStaDataDownBpsRate": "0",
            "BhStaSnr": "0",
            "RxPower": "0",
            "TxPower": "0",
            "AssocTime": "520",
            "IF_ERRORID": 0,
        })
    client_entries: list[dict[str, Any]] = []
    for cl in (cfg.get("clients") or []):
        if isinstance(cl, dict):
            client_entries.append({
                "parent": "MESH.AGENT1",
                "AccessType": "2",
                "HostName": str(cl.get("name") or cl.get("HostName") or "Client"),
                "MacAddr": str(cl.get("mac") or "34:e1:2d:88:99:aa"),
                "IpAddr": str(cl.get("ip") or "192.168.1.150"),
                "AssocTime": "180",
                "RxRateBps": "480000000",
                "TxRateBps": "540000000",
                "Rssi": "-45",
                "Btm": "1",
                "Rrm": "1",
                "WirelessMode": "802.11be",
            })
    return slave_entries, client_entries


def _write_be12000(mod, session_key: str, cfg: dict[str, Any], mode: str) -> None:
    sim = _ensure_be12000_user_sim(mod, session_key)
    store = sim["store"]
    if mode == "router_wan":
        _be12000_set_inst(store, "ID_WAN_COMFIG", None, {
            "IPAddress": cfg["wanIp"],
            "SubnetMask": cfg["wanMask"],
            "GateWay": cfg["wanGateway"],
            "DNS1": cfg["wanDns1"],
            "DNS2": cfg["wanDns2"],
            "TransType": "DHCP",
            "mode": "route",
        })
        store.luu()
        _meta_set("sim_be12000", session_key, cfg, {
            "wanIp": cfg["wanIp"], "wanMask": cfg["wanMask"], "wanGateway": cfg["wanGateway"],
            "wanDns1": cfg["wanDns1"], "wanDns2": cfg["wanDns2"], "opMode": cfg.get("opMode") or "router",
        })
        return

    nsm = _be12000_get_inst(store, "OBJ_NETSPHERE_MAP_ID", "IGD")
    preserve_source_webgui = (mode == "source") and bool(
        cfg.get("webguiTouched") or cfg.get("requireExplicitMeshMode") or store._state.get("_webgui_touched")
    )
    if preserve_source_webgui:
        em_enabled = (str(nsm.get("Enable", "0")) == "1")
        if hasattr(mod, "_cap_nhat_store_topo"):
            slaves, clients = _build_be12000_topo_payload(cfg, em_enabled)
            mod._cap_nhat_store_topo(store, slaves, clients)
        store.luu()
        _meta_set("sim_be12000", session_key, cfg)
        return

    br_patch: dict[str, Any] = {
        "IPAddr": cfg["lanIp"],
        "SubMask": cfg["netmask"],
        "SubnetMask": cfg["netmask"],
        "ServerEnable": "1" if cfg["dhcpEnable"] else "0",
        "MinAddress": cfg["dhcpStart"],
        "MaxAddress": cfg["dhcpEnd"],
        "LeaseTime": cfg["dhcpLease"],
    }
    if cfg.get("hasExplicitDns"):
        br_patch["DNSServer1"] = cfg["dns1"]
        br_patch["DNSServer2"] = cfg["dns2"]
        br_patch["DnsServerSource"] = "1"
        _be12000_set_inst(store, "OBJ_LANDNS_ID", "IGD", {"Ipv4DnsOrigin": "0", "IPv4AssignLANIP": "0"})
    _be12000_set_inst(store, "OBJ_Br0AndDhcpsHosCfg_ID", "IGD", br_patch)

    sec_fields = _zte_sec_tuple(cfg["security"])
    for ap_id, band_ssid in (("DEV.WIFI.AP1", cfg["ssid"]), ("DEV.WIFI.AP5", cfg["ssid5g"]), ("DEV.WIFI.AP9", cfg["ssid5g"])):
        _be12000_set_inst(store, "OBJ_WLANAP_ID", ap_id, {"Enable": "1", "ESSID": band_ssid, **sec_fields})
    for psk_id in ("DEV.WIFI.AP1.PSK1", "DEV.WIFI.AP5.PSK1", "DEV.WIFI.AP9.PSK1"):
        _be12000_set_inst(store, "OBJ_WLANPSK_ID", psk_id, {"KeyPassphrase": cfg["password"]})
    auto_ch = "1" if cfg["channel"].lower() == "auto" else "0"
    _be12000_set_inst(store, "OBJ_WLANSETTING_ID", "DEV.WIFI.RD1", {
        "Channel": "1" if auto_ch == "1" else cfg["channel"],
        "AutoChannelEnabled": auto_ch,
        "BandWidth": cfg["bandwidth"] if cfg["bandwidth"] in ("20MHz", "40MHz", "Auto") else "20MHz",
    })
    _be12000_set_inst(store, "OBJ_WLANSETTING_ID", "DEV.WIFI.RD2", {
        "Channel": "36" if auto_ch == "1" else cfg["channel5g"],
        "AutoChannelEnabled": auto_ch,
        "BandWidth": cfg["bandwidth"],
    })
    if cfg.get("meshEnabled") is not None:
        _be12000_set_inst(store, "OBJ_NETSPHERE_MAP_ID", "IGD", {
            "Enable": "1" if bool(cfg["meshEnabled"]) else "0",
            "Mode": "Master",
        })
    if cfg.get("meshWebguiSaved"):
        store._state["_mesh_setting_saved"] = True

    em_enabled = True if cfg.get("meshEnabled") is None else bool(cfg.get("meshEnabled"))
    if hasattr(mod, "_cap_nhat_store_topo"):
        slaves, clients = _build_be12000_topo_payload(cfg, em_enabled)
        mod._cap_nhat_store_topo(store, slaves, clients)
    store.luu()
    _meta_set("sim_be12000", session_key, cfg)


def _be12000_pick_wan(store) -> dict[str, Any]:
    insts = store.instances("ID_WAN_COMFIG") if hasattr(store, "instances") else []
    if not insts:
        return {}
    for w in insts:
        if isinstance(w, dict) and str(w.get("WANCName") or "").strip() == "FPT":
            return dict(w)
    if len(insts) > 1 and isinstance(insts[-1], dict):
        return dict(insts[-1])
    return dict(insts[0])


def _read_be12000(mod, session_key: str) -> dict[str, Any]:
    sim = _ensure_be12000_user_sim(mod, session_key)
    store = sim["store"]
    meta = _meta_get("sim_be12000", session_key)
    br = _be12000_get_inst(store, "OBJ_Br0AndDhcpsHosCfg_ID", "IGD")
    ap1 = _be12000_get_inst(store, "OBJ_WLANAP_ID", "DEV.WIFI.AP1")
    ap4 = _be12000_get_inst(store, "OBJ_WLANAP_ID", "DEV.WIFI.AP4")
    ap5 = _be12000_get_inst(store, "OBJ_WLANAP_ID", "DEV.WIFI.AP5")
    psk1 = _be12000_get_inst(store, "OBJ_WLANPSK_ID", "DEV.WIFI.AP1.PSK1")
    psk5 = _be12000_get_inst(store, "OBJ_WLANPSK_ID", "DEV.WIFI.AP5.PSK1")
    rd2 = _be12000_get_inst(store, "OBJ_WLANSETTING_ID", "DEV.WIFI.RD2")
    nsm = _be12000_get_inst(store, "OBJ_NETSPHERE_MAP_ID", "IGD")
    wan0 = _be12000_pick_wan(store)

    key_pass_2g = str(psk1.get("KeyPassphrase") or "").strip()
    if not key_pass_2g or (len(key_pass_2g) == 24 and key_pass_2g.endswith("==")):
        key_pass_2g = meta.get("password") or "12345678"
    key_pass_5g = str(psk5.get("KeyPassphrase") or "").strip()
    if not key_pass_5g or (len(key_pass_5g) == 24 and key_pass_5g.endswith("==")):
        key_pass_5g = meta.get("password5g") or meta.get("password") or key_pass_2g

    beacon = ap1.get("BeaconType") or "WPAand11i"
    sec = meta.get("security") or ("WPA3-SAE" if "WPA3" in beacon else ("Open" if beacon == "None" else "WPA2/WPA3-PSK"))
    violations: list[str] = []
    if (br.get("IPAddr") and br.get("IPAddr") != "192.168.1.1") or (br.get("SubMask") and br.get("SubMask") != "255.255.255.0") or str(br.get("ServerEnable", "1")) == "0":
        violations.append("Cấu hình LAN / DHCP")
    d1 = str(br.get("DNSServer1") or "").strip()
    d2 = str(br.get("DNSServer2") or "").strip()
    if (d1 and d1 not in ("192.168.1.1", "0.0.0.0")) or (d2 and d2 not in ("0.0.0.0",)):
        violations.append("Cấu hình DNS LAN")
    if str(ap4.get("Enable", "0")) == "1" or str(ap4.get("ESSID", "")).strip() == "FPT IoT":
        violations.append("Cấu hình Wi-Fi IoT (SSID4)")
    fwpm = store.instances("OBJ_FWPM_ID") if hasattr(store, "instances") else []
    if fwpm and len(fwpm) > 0:
        violations.append("Cấu hình Port Forwarding")

    jt = (store._state.get("jsonThoDataTags") or {}) if hasattr(store, "_state") else {}
    slaves = ((jt.get("topo_lua.lua") or {}).get("raw") or {}).get("slave") or []
    topo_peers = [str(s.get("DeviceName") or s.get("IpAddr") or "Agent") for s in slaves if isinstance(s, dict)]

    mesh_enabled = (str(nsm.get("Enable", "0")) == "1")
    mesh_role_raw = str(nsm.get("Mode") or "Master").strip()
    mesh_role = "Controller" if mesh_role_raw.lower() in ("master", "controller", "") else mesh_role_raw
    webgui_touched = bool(getattr(store, "_state", {}).get("_webgui_touched"))
    mesh_saved = bool(getattr(store, "_state", {}).get("_mesh_setting_saved"))

    wan_nat_raw = str(wan0.get("IsNAT") if wan0.get("IsNAT") is not None else "1").strip()
    wan_vlan_raw = str(wan0.get("VlanEnable") if wan0.get("VlanEnable") is not None else "0").strip()
    wan_nat = "Enable" if wan_nat_raw in ("1", "true", "Enable", "enable") else "Disable"
    wan_vlan = "Enable" if wan_vlan_raw in ("1", "true", "Enable", "enable") else "Disable"
    trans_type = str(wan0.get("TransType") or "PPPoE").strip()
    wan_proto = "pppoe" if (trans_type.lower() == "pppoe" or str(wan0.get("linkMode") or "").upper() == "PPP") else trans_type.lower()

    w2_dis = (str(ap1.get("Enable", "1")) == "0")
    w5_dis = (str(ap5.get("Enable", "1")) == "0")

    raw = {
        **meta,
        "ssid": ap1.get("ESSID") or meta.get("ssid") or "ZTE_2.4G_DEMO01",
        "ssid5g": ap5.get("ESSID") or meta.get("ssid5g") or ap1.get("ESSID") or "ZTE_5G_DEMO01",
        "password": key_pass_2g,
        "password5g": key_pass_5g,
        "security": sec,
        "channel": meta.get("channel") or ("auto" if rd2.get("AutoChannelEnabled") == "1" else rd2.get("Channel", "auto")),
        "bandwidth": meta.get("bandwidth") or rd2.get("BandWidth") or "80MHz",
        "lanIp": br.get("IPAddr") or "192.168.1.1",
        "netmask": br.get("SubMask") or br.get("SubnetMask") or "255.255.255.0",
        "dhcpEnable": br.get("ServerEnable", "1") != "0",
        "dhcpStart": br.get("MinAddress") or "192.168.1.2",
        "dhcpEnd": br.get("MaxAddress") or "192.168.1.254",
        "dhcpLease": br.get("LeaseTime") or "86400",
        "dns1": d1 or "192.168.1.1",
        "dns2": d2 or "0.0.0.0",
        "wanIp": wan0.get("IPAddress") or "",
        "wanMask": wan0.get("SubnetMask") or "",
        "wanGateway": wan0.get("GateWay") or "",
        "wanDns1": wan0.get("DNS1") or "",
        "wanDns2": wan0.get("DNS2") or "",
        "wanProto": wan_proto,
        "pppoeUser": str(wan0.get("UserName") or wan0.get("username") or "").strip(),
        "pppoePass": str(wan0.get("Password") or wan0.get("password") or "").strip(),
        "wanConnectionName": str(wan0.get("WANCName") or "").strip(),
        "wanNat": wan_nat,
        "wanVlan": wan_vlan,
        "meshEnabled": mesh_enabled,
        "meshRole": mesh_role,
        "meshWebguiSaved": mesh_saved,
        "webguiTouched": webgui_touched,
        "wifi2gDisabled": w2_dis,
        "wifi5gDisabled": w5_dis,
        "topologyPeerCount": len(topo_peers),
        "topologyPeers": topo_peers,
        "untouchedViolations": violations,
    }
    _meta_set("sim_be12000", session_key, raw, patch_only={
        "ssid": raw["ssid"],
        "ssid5g": raw["ssid5g"],
        "password": key_pass_2g,
        "password5g": key_pass_5g,
    })
    out = _to_frontend_contract(raw)
    out["meshEnabled"] = mesh_enabled
    out["meshRole"] = mesh_role
    out["meshWebguiSaved"] = mesh_saved
    out["webguiTouched"] = webgui_touched
    out["wanProto"] = wan_proto
    out["pppoeUser"] = raw["pppoeUser"]
    out["pppoePass"] = raw["pppoePass"]
    out["wanConnectionName"] = raw["wanConnectionName"]
    out["wanNat"] = wan_nat
    out["wanVlan"] = wan_vlan
    out["wifi2gDisabled"] = w2_dis
    out["wifi5gDisabled"] = w5_dis
    return out


def _write_be15000(mod, session_key: str, cfg: dict[str, Any], mode: str) -> None:
    import mesh_zte_engine
    if mode == "router_wan":
        st = mesh_zte_engine._st_for(session_key)
        st["wan_ip"] = cfg["wanIp"]
        st["wan_mask"] = cfg["wanMask"]
        st["wan_gateway"] = cfg["wanGateway"]
        st["wan_dns1"] = cfg["wanDns1"]
        st["wan_dns2"] = cfg["wanDns2"]
        _meta_set("sim_be15000", session_key, cfg, {
            "wanIp": cfg["wanIp"], "wanMask": cfg["wanMask"], "wanGateway": cfg["wanGateway"],
            "wanDns1": cfg["wanDns1"], "wanDns2": cfg["wanDns2"], "opMode": cfg.get("opMode") or "router",
        })
        return

    mesh_zte_engine.sync_topology_nodes(
        slaves=cfg["meshNodes"],
        clients=cfg["clients"],
        ssid=cfg["ssid"],
        key=cfg["password"],
        security=cfg["security"],
        channel=cfg["channel"],
        bandwidth=cfg["bandwidth"],
        gateway_ip=cfg.get("gatewayIp") or cfg["lanIp"],
        lan_config={
            "lan_ip": cfg["lanIp"],
            "ap_lan_ip": cfg["lanIp"],
            "subnet_mask": cfg["netmask"],
            "dhcp_start": cfg["dhcpStart"],
            "dhcp_end": cfg["dhcpEnd"],
            "primary_dns": cfg["dns1"],
            "secondary_dns": cfg["dns2"],
            "lease_time": cfg["dhcpLease"],
            "dhcp_enable": "1" if cfg["dhcpEnable"] else "0",
            "isp_dns": "0",
        },
        session_id=session_key,
    )
    _meta_set("sim_be15000", session_key, cfg, {
        "meshEnabled": True if cfg.get("meshEnabled") is None else bool(cfg.get("meshEnabled")),
        "meshRole": str(cfg.get("meshRole") or "Agent"),
    })


def _read_be15000(mod, session_key: str) -> dict[str, Any]:
    import mesh_zte_engine
    st = mesh_zte_engine.get_state(session_id=session_key)
    meta = _meta_get("sim_be15000", session_key)
    mesh_en = True if meta.get("meshEnabled") is None else bool(meta.get("meshEnabled"))
    mesh_role = str(meta.get("meshRole") or "Agent")
    raw = {
        **meta,
        "ssid": st.get("ap_synced_ssid") or st.get("ont_wifi_ssid") or "FPT_Telecom_WiFi7",
        "ssid5g": st.get("ap_synced_ssid") or st.get("ont_wifi_ssid") or "FPT_Telecom_WiFi7",
        "password": st.get("ap_synced_key") or st.get("ont_wifi_key") or "12345678",
        "security": st.get("ap_synced_security") or st.get("ont_wifi_security") or "WPA2/WPA3-PSK",
        "channel": st.get("ap_synced_channel") or st.get("ont_wifi_channel") or "auto",
        "bandwidth": st.get("ap_synced_bandwidth") or st.get("ont_wifi_bandwidth") or "80MHz",
        "lanIp": meta.get("lanIp") or st.get("ont_lan_ip") or "192.168.1.1",
        "netmask": st.get("ont_subnet_mask") or st.get("subnet_mask") or "255.255.255.0",
        "dhcpEnable": str(st.get("ont_dhcp_enable", st.get("dhcp_enable", "1"))) != "0",
        "dhcpStart": st.get("ont_dhcp_start") or st.get("dhcp_start") or "192.168.1.2",
        "dhcpEnd": st.get("ont_dhcp_end") or st.get("dhcp_end") or "192.168.1.254",
        "dhcpLease": str(st.get("ont_lease_time") or st.get("lease_time") or "86400"),
        "dns1": st.get("ont_primary_dns") or st.get("primary_dns") or "192.168.1.1",
        "dns2": st.get("ont_secondary_dns") or st.get("secondary_dns") or "8.8.8.8",
        "meshNodes": st.get("custom_slaves") or st.get("mesh_nodes") or [],
        "clients": st.get("custom_clients") or st.get("clients") or [],
        "wanIp": st.get("wan_ip") or meta.get("wanIp") or "",
        "wanGateway": st.get("wan_gateway") or meta.get("wanGateway") or "",
        "wanDns1": st.get("wan_dns1") or meta.get("wanDns1") or "",
        "wanDns2": st.get("wan_dns2") or meta.get("wanDns2") or "",
        "meshEnabled": mesh_en,
        "meshRole": mesh_role,
    }
    out = _to_frontend_contract(raw)
    out["meshEnabled"] = mesh_en
    out["meshRole"] = mesh_role
    return out


def _write_ax3000s(mod, session_key: str, cfg: dict[str, Any], mode: str) -> None:
    if mode == "router_wan":
        mod.update_client_state(session_key, {
            "wan": {
                "ipaddr": cfg["wanIp"], "netmask": cfg["wanMask"],
                "gateway": cfg["wanGateway"], "dns1": cfg["wanDns1"], "dns2": cfg["wanDns2"],
            }
        })
        _meta_set("sim_ax3000s", session_key, cfg, {
            "wanIp": cfg["wanIp"], "wanMask": cfg["wanMask"], "wanGateway": cfg["wanGateway"],
            "wanDns1": cfg["wanDns1"], "wanDns2": cfg["wanDns2"], "opMode": cfg.get("opMode") or "router",
        })
        return

    st = mod.get_client_state(session_key)
    preserve_source_webgui = (mode == "source") and bool(
        cfg.get("webguiTouched") or cfg.get("requireExplicitMeshMode")
    )
    if preserve_source_webgui:
        mesh_cur = copy.deepcopy(st.get("mesh", {}))
        mesh_cur["nodes"] = cfg["meshNodes"]
        mod.update_client_state(session_key, {
            "mesh": mesh_cur,
            "clients": cfg["clients"],
        })
        _meta_set("sim_ax3000s", session_key, cfg)
        return

    radios = copy.deepcopy(st.get("radios", []))
    for idx, r in enumerate(radios):
        r["ssid"] = cfg["ssid5g"] if idx > 0 else cfg["ssid"]
        r["password"] = cfg.get("password5g") if (idx > 0 and cfg.get("password5g")) else cfg["password"]
        r["security"] = cfg.get("security5g") if (idx > 0 and cfg.get("security5g")) else cfg["security"]
        r["channel"] = cfg["channel"] if idx == 0 else cfg["channel5g"]
        r["bandwidth"] = cfg["bandwidth"]
    mod.update_client_state(session_key, {
        "lan": {
            "ipaddr": cfg["lanIp"], "netmask": cfg["netmask"],
            "dhcp_enable": cfg["dhcpEnable"],
            "dhcp_start": cfg["dhcpStart"], "dhcp_end": cfg["dhcpEnd"],
            "dhcp_lease": _parse_int(cfg["dhcpLease"], 86400),
            "dns1": cfg["dns1"], "dns2": cfg["dns2"],
        },
        "radios": radios,
        "mesh": {"enable": bool(cfg.get("meshEnabled", True)), "role": cfg["meshRole"], "nodes": cfg["meshNodes"]},
        "clients": cfg["clients"],
    })
    _meta_set("sim_ax3000s", session_key, cfg)


def ensure_ax3000s_mesh_lesson_default(session_key: str) -> None:
    """Ensure an untouched AX3000S node in a Mesh Lesson starts with Mesh disabled so KTV explicitly configures Controller."""
    mod = _get_sim_module("sim_ax3000s")
    if mod is None:
        return
    st = mod.get_client_state(session_key)
    if not st.get("_mesh_lesson_initialized") and not st.get("_webgui_touched"):
        st["_mesh_lesson_initialized"] = True
        if isinstance(st.get("mesh"), dict):
            st["mesh"]["enable"] = 0
            st["mesh"]["role"] = "Auto"
            st["mesh"]["meshroleexchange"] = 0


def _read_ax3000s(mod, session_key: str) -> dict[str, Any]:
    st = mod.get_client_state(session_key)
    meta = _meta_get("sim_ax3000s", session_key)
    lan = st.get("lan", {})
    wan = st.get("wan", {})
    radios = st.get("radios", [])
    r0 = radios[0] if len(radios) > 0 else {}
    has_r1 = len(radios) > 1
    r1 = radios[1] if has_r1 else r0
    mesh = st.get("mesh", {})
    mesh_nodes = mesh.get("nodes") or meta.get("meshNodes") or []
    topo_peers = [n.get("name") or n.get("ip") or "Agent" for n in mesh_nodes if isinstance(n, dict)]
    violations: list[str] = []
    if (lan.get("ipaddr") and lan.get("ipaddr") != "192.168.1.1") or lan.get("dhcp_enable") is False:
        violations.append("Cấu hình LAN / DHCP")
    if st.get("port_forwards"):
        violations.append("Cấu hình Port Forwarding")

    mesh_en_raw = mesh.get("enable")
    if mesh_en_raw is None:
        mesh_enabled = bool(meta.get("meshEnabled", True))
    elif isinstance(mesh_en_raw, (int, float)):
        mesh_enabled = int(mesh_en_raw) != 0
    elif isinstance(mesh_en_raw, str):
        mesh_enabled = mesh_en_raw.strip().lower() not in ("0", "false", "no", "off")
    else:
        mesh_enabled = bool(mesh_en_raw)

    raw_role = str(mesh.get("role") or meta.get("meshRole") or "Controller").strip()
    if raw_role.lower() in ("1", "controller"):
        mesh_role = "Controller"
    elif raw_role.lower() in ("2", "agent"):
        mesh_role = "Agent"
    elif raw_role.lower() in ("3", "auto"):
        mesh_role = "Auto"
    else:
        mesh_role = raw_role

    mesh_saved = bool(mesh.get("saved") or st.get("_mesh_setting_saved"))
    pppoe_user = str(wan.get("userName") or wan.get("pppoename") or wan.get("username") or "").strip()
    pppoe_pass = str(wan.get("uPsd") or wan.get("pppoepwd") or wan.get("password") or "").strip()
    wan_proto = str(wan.get("proto") or wan.get("networktype") or "dhcp").strip().lower()
    webgui_touched = bool(
        mesh_saved
        or st.get("_webgui_touched")
        or pppoe_user
        or r0.get("ssid")
        or (has_r1 and r1.get("ssid"))
    )

    ssid_2g = r0.get("ssid") or meta.get("ssid") or "FPT_AX3000S"
    ssid_5g = (r1.get("ssid") or meta.get("ssid5g") or "FPT_AX3000S") if has_r1 else ssid_2g
    pass_2g = r0.get("password") or meta.get("password") or "12345678"
    pass_5g = (r1.get("password") or meta.get("password5g") or "12345678") if has_r1 else pass_2g

    raw = {
        **meta,
        "ssid": ssid_2g,
        "ssid5g": ssid_5g,
        "password": pass_2g,
        "password5g": pass_5g,
        "security": r0.get("security") or meta.get("security") or "WPA2/WPA3-PSK",
        "security2g": r0.get("security") or meta.get("security2g") or meta.get("security") or "WPA2/WPA3-PSK",
        "security5g": r1.get("security") or meta.get("security5g") or r0.get("security") or "WPA2/WPA3-PSK",
        "channel": r0.get("channel") or meta.get("channel") or "auto",
        "bandwidth": r1.get("bandwidth") or meta.get("bandwidth") or r0.get("bandwidth") or "80MHz",
        "lanIp": lan.get("ipaddr") or meta.get("lanIp") or "192.168.1.1",
        "netmask": lan.get("netmask") or meta.get("netmask") or "255.255.255.0",
        "dhcpEnable": lan.get("dhcp_enable", True),
        "dhcpStart": lan.get("dhcp_start") or meta.get("dhcpStart") or "192.168.1.100",
        "dhcpEnd": lan.get("dhcp_end") or meta.get("dhcpEnd") or "192.168.1.200",
        "dhcpLease": str(lan.get("dhcp_lease") or meta.get("dhcpLease") or "86400"),
        "dns1": lan.get("dns1") or meta.get("dns1") or "8.8.8.8",
        "dns2": lan.get("dns2") or meta.get("dns2") or "8.8.4.4",
        "wanIp": wan.get("ipaddr") or meta.get("wanIp") or "",
        "wanMask": wan.get("netmask") or meta.get("wanMask") or "",
        "wanGateway": wan.get("gateway") or meta.get("wanGateway") or "",
        "wanDns1": wan.get("dns1") or meta.get("wanDns1") or "",
        "wanDns2": wan.get("dns2") or meta.get("wanDns2") or "",
        "wanProto": wan_proto,
        "pppoeUser": pppoe_user,
        "pppoePass": pppoe_pass,
        "meshEnabled": mesh_enabled,
        "meshRole": mesh_role,
        "meshWebguiSaved": mesh_saved,
        "webguiTouched": webgui_touched,
        "meshNodes": mesh_nodes,
        "topologyPeerCount": len(topo_peers),
        "topologyPeers": topo_peers,
        "untouchedViolations": violations,
        "clients": st.get("clients") or meta.get("clients") or [],
    }
    _meta_set("sim_ax3000s", session_key, raw, patch_only={
        "ssid": raw["ssid"],
        "ssid5g": raw["ssid5g"],
        "password": raw["password"],
        "password5g": raw["password5g"],
    })
    out = _to_frontend_contract(raw)
    out["meshEnabled"] = mesh_enabled
    out["meshRole"] = mesh_role
    out["meshWebguiSaved"] = mesh_saved
    out["webguiTouched"] = webgui_touched
    out["wanProto"] = wan_proto
    out["pppoeUser"] = pppoe_user
    out["pppoePass"] = pppoe_pass
    out["topologyPeerCount"] = len(topo_peers)
    out["topologyPeers"] = topo_peers
    out["untouchedViolations"] = violations
    return out


def _get_ax3000gzv3_store(mod, session_key: str):
    cs_mod = mod._cs
    cs_mod.bind_user(session_key)
    return cs_mod, cs_mod.get_user_store(session_key)


def _write_ax3000gzv3(mod, session_key: str, cfg: dict[str, Any], mode: str) -> None:
    _cs_mod, store = _get_ax3000gzv3_store(mod, session_key)
    if mode == "router_wan":
        _meta_set("sim_ax3000gzv3", session_key, cfg, {
            "wanIp": cfg["wanIp"], "wanMask": cfg["wanMask"], "wanGateway": cfg["wanGateway"],
            "wanDns1": cfg["wanDns1"], "wanDns2": cfg["wanDns2"], "opMode": cfg.get("opMode") or "router",
        })
        return

    with store.lock:
        du = store.du_lieu
        prev_webgui_touched = bool(du.get("_webgui_touched"))
        preserve_source_webgui = (mode == "source") and bool(
            cfg.get("webguiTouched") or cfg.get("requireExplicitMeshMode") or prev_webgui_touched
        )
        root_info = {
            "name": str(cfg.get("rootHostname") or "ZTE:F6201B"),
            "ip": str(cfg.get("rootLanIp") or cfg.get("lanIp") or "192.168.1.1"),
            "mac": str(cfg.get("rootMac") or "d4:61:95:a4:b3:1f").lower(),
        }
        if preserve_source_webgui:
            store.set_mesh_topology_nodes(
                cfg.get("meshNodes") or [],
                root_info=root_info,
                clients=cfg.get("clients"),
            )
            _meta_set("sim_ax3000gzv3", session_key, cfg)
            return

        uci = du.setdefault("uci", {})
        net = uci.setdefault("network", {})
        lan = net.setdefault("lan", {})
        if cfg.get("lanIp"):
            lan["ipaddr"] = str(cfg["lanIp"])
        if cfg.get("netmask"):
            lan["netmask"] = str(cfg["netmask"])

        wan = net.setdefault("wan", {})
        if cfg.get("wanProto"):
            wan["proto"] = str(cfg["wanProto"])
        if cfg.get("pppoeUser"):
            wan["username"] = str(cfg["pppoeUser"])
        if cfg.get("pppoePass"):
            wan["password"] = str(cfg["pppoePass"])

        dhcp = uci.setdefault("dhcp", {})
        d_lan = dhcp.setdefault("lan", {})
        d_lan["dhcpv4"] = "server" if cfg.get("dhcpEnable", True) else "disabled"
        if _is_ipv4(str(cfg.get("dhcpStart") or "")):
            start_octet = _parse_int(str(cfg["dhcpStart"]).strip().split(".")[-1], 2)
            d_lan["start"] = str(max(2, min(254, start_octet)))
            if _is_ipv4(str(cfg.get("dhcpEnd") or "")):
                d_lan["limit"] = str(_pool_size(str(cfg["dhcpStart"]), str(cfg["dhcpEnd"]), 100))
        if cfg.get("dhcpLease"):
            lease_clean = str(cfg["dhcpLease"]).strip().rstrip("sS") or "86400"
            d_lan["leasetime"] = f"{lease_clean}s"
        if cfg.get("hasExplicitDns"):
            d1_val = str(cfg.get("dns1") or "").strip()
            d2_val = str(cfg.get("dns2") or "").strip()
            dns_parts = [p for p in (d1_val, d2_val) if _is_ipv4(p) and p != "0.0.0.0"]
            if dns_parts:
                d_lan["dhcp_option"] = ["6," + ",".join(dns_parts)]
            else:
                d_lan.pop("dhcp_option", None)

        # Update Mesh Enable without spuriously marking _mesh_setting_saved unless explicitly requested
        store.set_usecmapi_inner(
            "webagent_get_meshenable",
            {"data": {"Enable": 1 if bool(cfg.get("meshEnabled", True)) else 0}},
        )
        if cfg.get("meshWebguiSaved"):
            du["_mesh_setting_saved"] = True

    if cfg.get("ssid") or cfg.get("password"):
        patch_2g: dict[str, Any] = {"InstID": "IGD.LD.WLAN1"}
        if cfg.get("ssid"):
            patch_2g["SSID"] = str(cfg["ssid"])
        if cfg.get("password"):
            patch_2g["KeyPassphrase"] = str(cfg["password"])
        store.set_wlan_ssid_config(patch_2g)
        if cfg.get("ssid5g") or cfg.get("password5g"):
            patch_5g: dict[str, Any] = {"InstID": "IGD.LD.WLAN5"}
            if cfg.get("ssid5g"):
                patch_5g["SSID"] = str(cfg["ssid5g"])
            if cfg.get("password5g"):
                patch_5g["KeyPassphrase"] = str(cfg["password5g"])
            store.set_wlan_ssid_config(patch_5g)

    root_info = {
        "name": str(cfg.get("rootHostname") or "ZTE:F6201B"),
        "ip": str(cfg.get("rootLanIp") or cfg.get("lanIp") or "192.168.1.1"),
        "mac": str(cfg.get("rootMac") or "d4:61:95:a4:b3:1f").lower(),
    }
    store.set_mesh_topology_nodes(
        cfg.get("meshNodes") or [],
        root_info=root_info,
        clients=cfg.get("clients"),
    )
    with store.lock:
        if not prev_webgui_touched:
            du.pop("_webgui_touched", None)
    _meta_set("sim_ax3000gzv3", session_key, cfg)


def _read_ax3000gzv3(mod, session_key: str) -> dict[str, Any]:
    _cs_mod, store = _get_ax3000gzv3_store(mod, session_key)
    meta = _meta_get("sim_ax3000gzv3", session_key)
    with store.lock:
        du = copy.deepcopy(store.du_lieu)
        uci_net = store._merged_uci_config("network")
        uci_dhcp = store._merged_uci_config("dhcp")
        mesh_obj = store.get_usecmapi_inner("webagent_get_meshenable") or {}
        bs_obj = store.get_usecmapi_inner("webagent_get_bandsteering") or {}
        ssid_obj = store.get_usecmapi_inner("webagent_get_wlanssidconfig") or {}
        topo_obj = store.get_usecmapi_inner("webagent_mesh_get_topodata_info") or {}

    lan = uci_net.get("lan") or {}
    wan = uci_net.get("wan") or {}
    d_lan = uci_dhcp.get("lan") or {}

    lan_ip = str(lan.get("ipaddr") or meta.get("lanIp") or "192.168.1.1").strip()
    netmask = str(lan.get("netmask") or meta.get("netmask") or "255.255.255.0").strip()
    dhcp_en = str(d_lan.get("dhcpv4") or "server").strip().lower() != "disabled"
    start_off = _parse_int(d_lan.get("start"), 2)
    pool_limit = _parse_int(d_lan.get("limit"), 253)
    prefix = ".".join(lan_ip.split(".")[:3]) if _is_ipv4(lan_ip) else "192.168.1"
    dhcp_start = f"{prefix}.{max(2, min(254, start_off))}"
    dhcp_end = _end_ip_from_pool_size(dhcp_start, pool_limit) or f"{prefix}.254"

    violations: list[str] = []
    if (lan_ip and lan_ip != "192.168.1.1") or not dhcp_en:
        violations.append("Cấu hình LAN / DHCP")

    mesh_en_raw = (mesh_obj.get("data") or {}).get("Enable", 1) if isinstance(mesh_obj, dict) else 1
    mesh_enabled = bool(int(mesh_en_raw)) if str(mesh_en_raw).isdigit() else (str(mesh_en_raw).strip().lower() not in ("0", "false", "off", "no"))
    mesh_saved = bool(du.get("_mesh_setting_saved"))

    wlans = ssid_obj.get("WLANSSID") if isinstance(ssid_obj, dict) and isinstance(ssid_obj.get("WLANSSID"), list) else []
    w2 = next((w for w in wlans if isinstance(w, dict) and w.get("InstID") == "IGD.LD.WLAN1"), {})
    w5 = next((w for w in wlans if isinstance(w, dict) and w.get("InstID") == "IGD.LD.WLAN5"), {})
    bs_en = bool(((bs_obj.get("BandSteering") or {}).get("BandSteeringEnable", 1)) if isinstance(bs_obj, dict) else 1)

    ssid_2g = str(w2.get("SSID") or meta.get("ssid") or "FPT Telecom").strip()
    pass_2g = str(w2.get("KeyPassphrase") or meta.get("password") or "").strip()
    ssid_5g = str(w5.get("SSID") or "").strip() or (ssid_2g if bs_en else ssid_2g)
    pass_5g = str(w5.get("KeyPassphrase") or "").strip() or (pass_2g if bs_en else pass_2g)
    if bs_en and ssid_2g:
        ssid_5g = ssid_2g
        if pass_2g:
            pass_5g = pass_2g

    w2_dis = (w2.get("Enable") == 0) or (w2.get("Enable") is False)
    w5_dis = False if bs_en else ((w5.get("Enable") == 0) or (w5.get("Enable") is False))

    pppoe_user = str(wan.get("username") or "").strip()
    pppoe_pass = str(wan.get("password") or "").strip()
    wan_proto = str(wan.get("proto") or "pppoe").strip().lower()

    gtd = (topo_obj.get("GetTopoData") or {}) if isinstance(topo_obj, dict) else {}
    layer1 = gtd.get("agentlay1") if isinstance(gtd.get("agentlay1"), dict) else {}
    mesh_nodes = [
        v for k, v in layer1.items()
        if k != "MGET_INST_NUM" and isinstance(v, dict)
    ]
    topo_peers = [
        str(n.get("DeviceName") or n.get("IpAddr") or "Agent")
        for n in mesh_nodes
    ]

    webgui_touched = bool(
        mesh_saved
        or du.get("_webgui_touched")
    )

    lease_raw = str(d_lan.get("leasetime") or meta.get("dhcpLease") or "86400").strip()
    dhcp_lease = lease_raw.rstrip("sS") or "86400"
    opt6_dns1 = ""
    opt6_dns2 = ""
    dhcp_opts = d_lan.get("dhcp_option") if isinstance(d_lan.get("dhcp_option"), list) else []
    for opt in dhcp_opts:
        s_opt = str(opt or "").strip()
        if s_opt.startswith("6,"):
            parts = [p.strip() for p in s_opt.split(",")[1:] if _is_ipv4(p.strip())]
            if len(parts) >= 1:
                opt6_dns1 = parts[0]
            if len(parts) >= 2:
                opt6_dns2 = parts[1]
            break

    raw = {
        **meta,
        "ssid": ssid_2g,
        "ssid5g": ssid_5g,
        "password": pass_2g,
        "password5g": pass_5g,
        "security": meta.get("security") or "WPA2/WPA3-PSK",
        "security2g": meta.get("security2g") or meta.get("security") or "WPA2/WPA3-PSK",
        "security5g": meta.get("security5g") or meta.get("security") or "WPA2/WPA3-PSK",
        "channel": meta.get("channel") or "auto",
        "bandwidth": meta.get("bandwidth") or "80MHz",
        "lanIp": lan_ip,
        "netmask": netmask,
        "dhcpEnable": dhcp_en,
        "dhcpStart": dhcp_start,
        "dhcpEnd": dhcp_end,
        "dhcpLease": dhcp_lease,
        "dns1": opt6_dns1 or meta.get("dns1") or "8.8.8.8",
        "dns2": opt6_dns2 or meta.get("dns2") or "8.8.4.4",
        "wanProto": wan_proto,
        "pppoeUser": pppoe_user,
        "pppoePass": pppoe_pass,
        "meshEnabled": mesh_enabled,
        "meshRole": "Controller",
        "meshWebguiSaved": mesh_saved,
        "webguiTouched": webgui_touched,
        "wifi2gDisabled": w2_dis,
        "wifi5gDisabled": w5_dis,
        "meshNodes": mesh_nodes,
        "topologyPeerCount": len(topo_peers),
        "topologyPeers": topo_peers,
        "untouchedViolations": violations,
        "clients": meta.get("clients") or [],
    }
    _meta_set("sim_ax3000gzv3", session_key, raw, patch_only={
        "ssid": raw["ssid"],
        "ssid5g": raw["ssid5g"],
        "password": raw["password"],
        "password5g": raw["password5g"],
    })
    out = _to_frontend_contract(raw)
    out["meshEnabled"] = mesh_enabled
    out["meshRole"] = "Controller"
    out["meshWebguiSaved"] = mesh_saved
    out["webguiTouched"] = webgui_touched
    out["wanProto"] = wan_proto
    out["pppoeUser"] = pppoe_user
    out["pppoePass"] = pppoe_pass
    out["wifi2gDisabled"] = w2_dis
    out["wifi5gDisabled"] = w5_dis
    out["topologyPeerCount"] = len(topo_peers)
    out["topologyPeers"] = topo_peers
    out["untouchedViolations"] = violations
    return out


def _sk_ax3000s_ap_sec_mode(security: str | None) -> str:
    s = _normalize_security(security)
    if s == "WPA3-SAE":
        return "WPA3-SAE"
    if s == "Open":
        return "Open System"
    if s == "WPA2-PSK":
        return "WPA2-PSK"
    return "WPA2-PSK/WPA3-SAE"


def _sk_ax3000s_ap_bw(bw: str | None) -> str:
    s = _normalize_bandwidth(bw)
    return s.replace("MHz", "Mhz") if s.endswith("MHz") else s


def _write_ax3000s_ap(mod, session_key: str, cfg: dict[str, Any], mode: str) -> None:
    store = mod._cs.get_user_store(session_key)
    with store._lock:
        data = store._data
        if mode == "router_wan":
            wan_cfgs = data.setdefault("wan_configs", [])
            if wan_cfgs:
                w0 = wan_cfgs[0]
                w0["ipaddr"] = cfg["wanIp"]
                w0["subnetmask"] = cfg["wanMask"]
                w0["gateway"] = cfg["wanGateway"]
                w0["dns1"] = cfg["wanDns1"]
                w0["dns2"] = cfg["wanDns2"]
            wan_sts = data.setdefault("wan_statuses", [])
            if wan_sts:
                ws0 = wan_sts[0]
                ws0["ipaddr"] = cfg["wanIp"]
                ws0["subnetmask"] = cfg["wanMask"]
                ws0["gateway"] = cfg["wanGateway"]
                ws0["dns1"] = cfg["wanDns1"]
                ws0["dns2"] = cfg["wanDns2"]
            store._save()
            _meta_set("sim_ax3000s_ap", session_key, cfg, {
                "wanIp": cfg["wanIp"], "wanMask": cfg["wanMask"], "wanGateway": cfg["wanGateway"],
                "wanDns1": cfg["wanDns1"], "wanDns2": cfg["wanDns2"], "opMode": cfg.get("opMode") or "router",
            })
            return

        lan = data.setdefault("lan_cfg", {})
        lan["ipaddr"] = cfg["lanIp"]
        lan["subnetmask"] = cfg["netmask"]
        for node in data.get("mesh", {}).get("topology", {}).get("topology information", []):
            if node.get("role") == 1:
                node["ipv4"] = cfg["lanIp"]

        dhcp = data.setdefault("dhcp_server", {})
        dhcp["dhcpmode"] = 1 if cfg["dhcpEnable"] else 0
        dhcp["startip"] = cfg["dhcpStart"]
        dhcp["endip"] = cfg["dhcpEnd"]
        dhcp["leasetime"] = _parse_int(cfg["dhcpLease"], 86400)
        dhcp["dnsmode"] = 1 if (cfg["dns1"] or cfg["dns2"]) else 0
        dhcp["pridns"] = cfg["dns1"]
        dhcp["secdns"] = cfg["dns2"]

        sec_mode = _sk_ax3000s_ap_sec_mode(cfg["security"])
        wifi = data.setdefault("wifi", {})
        for b in wifi.get("bss", []):
            ifname = b.get("ifname")
            if ifname == "ra0":
                b["enable"] = 1
                b["status"] = "Up"
                b["ssid"] = cfg["ssid"]
                b["password"] = cfg["password"]
                b["securityMode"] = sec_mode
            elif ifname == "rai0":
                b["enable"] = 1
                b["status"] = "Up"
                b["ssid"] = cfg["ssid5g"]
                b["password"] = cfg["password"]
                b["securityMode"] = sec_mode

        bs_list = wifi.get("bandsteering", [])
        if bs_list:
            bs0 = bs_list[0]
            if isinstance(bs0.get("2.4G"), dict):
                bs0["2.4G"].update({"enable": 1, "status": "Up", "ssid": cfg["ssid"], "password": cfg["password"], "securityMode": sec_mode})
            if isinstance(bs0.get("5G"), dict):
                bs0["5G"].update({"enable": 1, "status": "Up", "ssid": cfg["ssid5g"], "password": cfg["password"], "securityMode": sec_mode})

        bw_str = _sk_ax3000s_ap_bw(cfg["bandwidth"])
        for r in wifi.get("radios", []):
            if r.get("band") == "2.4G":
                r["channel"] = cfg["channel"]
                r["bandwidth"] = bw_str
            elif r.get("band") == "5G":
                r["channel"] = cfg["channel5g"]
                r["bandwidth"] = bw_str

        mesh_cfg = data.setdefault("mesh", {}).setdefault("cfg", {})
        mesh_cfg["enable"] = True if cfg.get("meshEnabled") is None else bool(cfg.get("meshEnabled"))
        mesh_role_low = str(cfg.get("meshRole") or "").strip().lower()
        preserve_auto = (
            bool(cfg.get("_preserveMeshRoleExchange"))
            or str(cfg.get("meshRoleRaw") or "").strip().lower() == "auto"
            or (bool(cfg.get("requireExplicitMeshMode")) and not bool(cfg.get("meshExplicitAgent")))
        )
        if preserve_auto:
            mesh_cfg["role"] = 1 if ("controller" in mesh_role_low or cfg.get("opMode") == "router") else int(mesh_cfg.get("role") or 1)
            mesh_cfg["meshroleexchange"] = 0
        else:
            mesh_cfg["role"] = 1 if ("controller" in mesh_role_low or cfg.get("opMode") == "router") else 2
            mesh_cfg["meshroleexchange"] = 1
        store._save()
    _meta_set("sim_ax3000s_ap", session_key, cfg)


def _read_ax3000s_ap(mod, session_key: str) -> dict[str, Any]:
    store = mod._cs.get_user_store(session_key)
    meta = dict(_meta_get("sim_ax3000s_ap", session_key) or {})
    for _k in ("meshEnabled", "meshRole", "meshExplicitAgent", "meshRoleRaw"):
        meta.pop(_k, None)
    with store._lock:
        data = store._data
        lan = copy.deepcopy(data.get("lan_cfg", {}))
        dhcp = copy.deepcopy(data.get("dhcp_server", {}))
        wan_list = data.get("wan_configs", [])
        wan0 = copy.deepcopy(wan_list[0]) if wan_list else {}
        wifi = data.get("wifi", {})
        bss = wifi.get("bss", [])
        b2 = next((copy.deepcopy(b) for b in bss if b.get("ifname") == "ra0"), {})
        b5 = next((copy.deepcopy(b) for b in bss if b.get("ifname") == "rai0"), b2)
        radios = wifi.get("radios", [])
        r2 = next((copy.deepcopy(r) for r in radios if r.get("band") == "2.4G"), {})
        r5 = next((copy.deepcopy(r) for r in radios if r.get("band") == "5G"), r2)
        mesh_cfg = copy.deepcopy(data.get("mesh", {}).get("cfg", {}))
    role_val = int(mesh_cfg.get("role", 2) or 2)
    role_exch = int(mesh_cfg.get("meshroleexchange", 1) if mesh_cfg.get("meshroleexchange") is not None else 1)
    mesh_enabled_val = bool(mesh_cfg.get("enable", True))
    mesh_role_str = "Controller" if (role_exch != 0 and role_val == 1) else "Agent"
    mesh_role_raw = "Auto" if role_exch == 0 else ("Controller" if role_val == 1 else "Agent")
    mesh_explicit_agent = bool(mesh_enabled_val and role_exch == 1 and role_val == 2)
    raw = {
        "ssid": b2.get("ssid") or "FPT_AX3000S_AP",
        "ssid5g": b5.get("ssid") or b2.get("ssid") or "FPT_AX3000S_AP",
        "password": b2.get("password") or "12345678",
        "security": _normalize_security(b2.get("securityMode")),
        "channel": _normalize_channel(r2.get("channel") or "auto"),
        "channel5g": _normalize_channel(r5.get("channel") or "auto"),
        "bandwidth": _normalize_bandwidth(r5.get("bandwidth") or r2.get("bandwidth") or "80MHz"),
        "lanIp": lan.get("ipaddr") or "192.168.1.1",
        "netmask": lan.get("subnetmask") or "255.255.255.0",
        "dhcpEnable": int(dhcp.get("dhcpmode", 1)) == 1,
        "dhcpStart": dhcp.get("startip") or "192.168.1.2",
        "dhcpEnd": dhcp.get("endip") or "192.168.1.254",
        "dhcpLease": str(dhcp.get("leasetime") or "86400"),
        "dns1": dhcp.get("pridns") or wan0.get("dns1") or "8.8.8.8",
        "dns2": dhcp.get("secdns") or wan0.get("dns2") or "8.8.4.4",
        "wanIp": wan0.get("ipaddr") or "",
        "wanMask": wan0.get("subnetmask") or "",
        "wanGateway": wan0.get("gateway") or "",
        "wanDns1": wan0.get("dns1") or "",
        "wanDns2": wan0.get("dns2") or "",
        **meta,
        "meshEnabled": mesh_enabled_val,
        "meshRole": mesh_role_str,
        "meshExplicitAgent": mesh_explicit_agent,
        "meshRoleRaw": mesh_role_raw,
        "meshNodes": [],
        "clients": [],
    }
    return _to_frontend_contract(raw)


def _write_ax3000gz(mod, session_key: str, cfg: dict[str, Any], mode: str) -> None:
    if mode == "router_wan":
        mod.update_client_state(session_key, {
            "wan": {
                "ipaddr": cfg["wanIp"], "netmask": cfg["wanMask"],
                "gateway": cfg["wanGateway"], "dns1": cfg["wanDns1"], "dns2": cfg["wanDns2"],
            }
        })
        _meta_set("sim_ax3000gz", session_key, cfg, {
            "wanIp": cfg["wanIp"], "wanMask": cfg["wanMask"], "wanGateway": cfg["wanGateway"],
            "wanDns1": cfg["wanDns1"], "wanDns2": cfg["wanDns2"], "opMode": cfg.get("opMode") or "router",
        })
        return

    enc = "sae-mixed" if "WPA3" in cfg["security"] else ("psk2+ccmp" if cfg["security"] != "Open" else "none")
    mod.update_client_state(session_key, {
        "lan": {
            "ipaddr": cfg["lanIp"], "netmask": cfg["netmask"],
            "dhcp_enable": cfg["dhcpEnable"],
            "start": cfg["dhcpStart"], "end": cfg["dhcpEnd"],
            "leasetime": str(cfg["dhcpLease"]),
            "Primary_DNS": cfg["dns1"], "Secondary_DNS": cfg["dns2"],
        },
        "wlan24": {
            "Enable": "1", "SSID": cfg["ssid"], "KeyPassphrase": cfg["password"],
            "encryption": enc, "Channel": cfg["channel"], "BandWidth": cfg["bandwidth"],
        },
        "wlan5": {
            "Enable": "1", "SSID": cfg["ssid5g"], "KeyPassphrase": cfg["password"],
            "encryption": enc, "Channel": cfg["channel5g"], "BandWidth": cfg["bandwidth"],
        },
        "mesh": {"enable": True, "role": cfg["meshRole"], "nodes": cfg["meshNodes"]},
        "clients": cfg["clients"],
    })
    _meta_set("sim_ax3000gz", session_key, cfg)


def _read_ax3000gz(mod, session_key: str) -> dict[str, Any]:
    st = mod.get_client_state(session_key)
    meta = _meta_get("sim_ax3000gz", session_key)
    lan = st.get("lan", {})
    wan = st.get("wan", {})
    w2 = st.get("wlan24", {})
    w5 = st.get("wlan5", {})
    mesh = st.get("mesh", {})
    mesh_nodes = mesh.get("nodes") or []
    topo_peers = [n.get("name") or n.get("ip") or "Agent" for n in mesh_nodes if isinstance(n, dict)]
    violations: list[str] = []
    if (lan.get("ipaddr") and lan.get("ipaddr") != "192.168.1.1") or lan.get("dhcp_enable") is False:
        violations.append("Cấu hình LAN / DHCP")
    raw = {
        "ssid": w2.get("SSID") or "FPT_AX3000GZ",
        "ssid5g": w5.get("SSID") or w2.get("SSID") or "FPT_AX3000GZ",
        "password": w2.get("KeyPassphrase") or "12345678",
        "security": _normalize_security(w2.get("encryption")),
        "channel": w2.get("Channel") or "auto",
        "bandwidth": w5.get("BandWidth") or w2.get("BandWidth") or "80MHz",
        "lanIp": lan.get("ipaddr") or "192.168.1.1",
        "netmask": lan.get("netmask") or "255.255.255.0",
        "dhcpEnable": lan.get("dhcp_enable", True),
        "dhcpStart": lan.get("start") or "192.168.1.100",
        "dhcpEnd": lan.get("end") or "192.168.1.200",
        "dhcpLease": str(lan.get("leasetime") or "86400"),
        "dns1": lan.get("Primary_DNS") or "8.8.8.8",
        "dns2": lan.get("Secondary_DNS") or "8.8.4.4",
        "wanIp": wan.get("ipaddr") or "",
        "wanMask": wan.get("netmask") or "",
        "wanGateway": wan.get("gateway") or "",
        "wanDns1": wan.get("dns1") or "",
        "wanDns2": wan.get("dns2") or "",
        "pppoeUser": str(wan.get("username") or "").strip(),
        "pppoePass": str(wan.get("password") or "").strip(),
        "meshRole": mesh.get("role") or "Agent",
        "meshNodes": mesh_nodes,
        "topologyPeerCount": len(topo_peers),
        "topologyPeers": topo_peers,
        "untouchedViolations": violations,
        "clients": st.get("clients") or [],
        **meta,
    }
    return _to_frontend_contract(raw)


def _write_zte_xml(sim_id: str, mod, session_key: str, cfg: dict[str, Any], mode: str) -> None:
    _, store = _get_zte_xml_store(mod, session_key)
    if mode == "router_wan":
        _zte_xml_write_inst(store, "wan_internet_lua.lua", "IGD.WD1.WCD1.WCPPP1", {
            "IPAddress": cfg["wanIp"], "SubnetMask": cfg["wanMask"],
            "GateWay": cfg["wanGateway"], "DNS1": cfg["wanDns1"], "DNS2": cfg["wanDns2"],
            "TransType": "DHCP", "wantype": "dhcp", "mode": "route",
        })
        _meta_set(sim_id, session_key, cfg, {
            "wanIp": cfg["wanIp"], "wanMask": cfg["wanMask"], "wanGateway": cfg["wanGateway"],
            "wanDns1": cfg["wanDns1"], "wanDns2": cfg["wanDns2"], "opMode": cfg.get("opMode") or "router",
        })
        return

    _zte_xml_write_inst(store, "Localnet_LanMgrIpv4_DHCPBasicCfg_lua.lua", "IGD", {
        "IPAddr": cfg["lanIp"], "SubMask": cfg["netmask"], "SubnetMask": cfg["netmask"],
        "ServerEnable": "1" if cfg["dhcpEnable"] else "0",
        "MinAddress": cfg["dhcpStart"], "MaxAddress": cfg["dhcpEnd"],
        "LeaseTime": cfg["dhcpLease"],
        "DNSServer1": cfg["dns1"], "DNSServer2": cfg["dns2"],
        "DnsServerSource": "1", "Ipv4DnsOrigin": "0",
    })
    store.update_values("dns_localdns_lua.lua", {
        "SerIPAddress1": cfg["dns1"], "SerIPAddress2": cfg["dns2"],
    })
    sec_fields_2g = _zte_sec_tuple(cfg.get("security2g") or cfg["security"])
    sec_fields_5g = _zte_sec_tuple(cfg.get("security5g") or cfg.get("security2g") or cfg["security"])
    _zte_xml_write_inst(store, "wlan_wlansssidconf_lua.lua", "DEV.WIFI.AP1", {"Enable": "1", "ESSID": cfg["ssid"], **sec_fields_2g})
    _zte_xml_write_inst(store, "wlan_wlansssidconf_lua.lua", "DEV.WIFI.AP5", {"Enable": "1", "ESSID": cfg["ssid5g"], **sec_fields_5g})
    _zte_xml_write_inst(store, "wlan_wlansssidconf_lua.lua", "DEV.WIFI.AP1.PSK1", {"KeyPassphrase": cfg["password"]})
    _zte_xml_write_inst(store, "wlan_wlansssidconf_lua.lua", "DEV.WIFI.AP5.PSK1", {"KeyPassphrase": cfg.get("password5g") or cfg["password"]})
    _zte_xml_write_inst(store, "wlan_wlanbasicadconf_lua.lua", "DEV.WIFI.RD1", {
        "Channel": "Auto" if cfg["channel"] == "auto" else cfg["channel"],
        "BandWidth": "20MHz" if "80" in cfg["bandwidth"] or "160" in cfg["bandwidth"] else cfg["bandwidth"],
    })
    _zte_xml_write_inst(store, "wlan_wlanbasicadconf_lua.lua", "DEV.WIFI.RD2", {
        "Channel": "Auto" if cfg["channel"] == "auto" else cfg["channel5g"],
        "BandWidth": cfg["bandwidth"],
    })

    # EasyMesh Topology for AX3000GZ V2
    if sim_id == "sim_ax3000gz_v2" and hasattr(store, "set_topo_lua"):
        em_enabled = True if cfg.get("meshEnabled") is None else bool(cfg.get("meshEnabled"))
        slaves_raw = [] if not em_enabled else [
            sl for sl in (cfg.get("meshNodes") or [])
            if isinstance(sl, dict) and str(sl.get("role") or "").strip().lower() != "router"
        ]
        slave_entries = []
        for idx, sl in enumerate(slaves_raw, start=1):
            sl_name = str(sl.get("name") or "AX3000CV2")
            dev_name = "AX3000CV2" if "AX3000C" in str(sl.get("model") or sl_name).upper() else str(sl.get("model") or sl_name)
            sl_ip = str(sl.get("ip") or sl.get("lanIp") or "192.168.1.200")
            sl_mac = str(sl.get("mac") or f"5C:1A:6F:C3:A2:{0x60 + idx:02X}")
            sl_access = "ETH"
            bh = str(sl.get("backhaul") or "Ethernet")
            if "wi-fi" in bh.lower() or "wifi" in bh.lower():
                sl_access = "2" if "5g" in bh.lower() else "1"
            slave_entries.append({
                "instID": f"MESH.SLAVE{idx}",
                "DeviceName": dev_name,
                "SoftwareVer": "0.5.3",
                "MacAddr": sl_mac,
                "IpAddr": sl_ip,
                "AccessType": sl_access,
                "LinkSpeed": str(int(sl.get("speed_mbps") or 1000)),
                "BhStaDataUpBpsRate": "0",
                "BhStaDataDownBpsRate": "0",
                "BhStaRssi": "0",
                "AffStaNum": "0"
            })
        master_entry = {
            "instID": "MESH.CONTROLLER",
            "DeviceName": "ZTE:F6201B",
            "SoftwareVer": "V9.3.10P6N16",
            "MacAddr": cfg.get("mac") or "84:3c:99:29:0e:a5",
            "IpAddr": cfg.get("lanIp") or "192.168.1.1",
            "SerialNumber": "843C99290EA5",
            "GPONSN": "ZTEGD79DE403",
            "AccessType": "Connecting",
            "AffStaNum": "0",
            "LinkSpeed": "0"
        }
        topo_data = {
            "master": master_entry,
            "slave": slave_entries,
            "ad": {"MGET_INST_NUM": 0}
        }
        store.set_topo_lua(topo_data)

    _meta_set(sim_id, session_key, cfg)


def _read_zte_xml(sim_id: str, mod, session_key: str) -> dict[str, Any]:
    _, store = _get_zte_xml_store(mod, session_key)
    meta = _meta_get(sim_id, session_key)
    lan = _zte_xml_read_inst(store, "Localnet_LanMgrIpv4_DHCPBasicCfg_lua.lua", "IGD")
    ap1 = _zte_xml_read_inst(store, "wlan_wlansssidconf_lua.lua", "DEV.WIFI.AP1")
    ap4 = _zte_xml_read_inst(store, "wlan_wlansssidconf_lua.lua", "DEV.WIFI.AP4")
    ap5 = _zte_xml_read_inst(store, "wlan_wlansssidconf_lua.lua", "DEV.WIFI.AP5")
    psk1 = _zte_xml_read_inst(store, "wlan_wlansssidconf_lua.lua", "DEV.WIFI.AP1.PSK1")
    psk5 = _zte_xml_read_inst(store, "wlan_wlansssidconf_lua.lua", "DEV.WIFI.AP5.PSK1")
    rd2 = _zte_xml_read_inst(store, "wlan_wlanbasicadconf_lua.lua", "DEV.WIFI.RD2")
    wan = _zte_xml_read_inst(store, "wan_internet_lua.lua", "IGD.WD1.WCD1.WCPPP1")
    key_pass_2g = psk1.get("KeyPassphrase")
    if not key_pass_2g or (len(key_pass_2g) == 24 and key_pass_2g.endswith("==")):
        key_pass_2g = meta.get("password") or "12345678"

    key_pass_5g = psk5.get("KeyPassphrase")
    if not key_pass_5g or (len(key_pass_5g) == 24 and key_pass_5g.endswith("==")):
        key_pass_5g = meta.get("password5g") or meta.get("password") or key_pass_2g

    violations: list[str] = []
    if (lan.get("IPAddr") and lan.get("IPAddr") != "192.168.1.1") or (lan.get("SubMask") and lan.get("SubMask") != "255.255.255.0") or str(lan.get("ServerEnable", "1")) == "0":
        violations.append("Cấu hình LAN / DHCP")
    d1 = str(lan.get("DNSServer1") or "").strip()
    d2 = str(lan.get("DNSServer2") or "").strip()
    if (d1 and d1 not in ("192.168.1.1", "8.8.8.8", "0.0.0.0")) or (d2 and d2 not in ("8.8.4.4", "8.8.8.8", "0.0.0.0")):
        violations.append("Cấu hình DNS LAN")
    if str(ap4.get("Enable", "0")) == "1" or str(ap4.get("ESSID", "")).strip() == "FPT IoT":
        violations.append("Cấu hình Wi-Fi IoT (SSID4)")
    pf_items = _zte_xml_tag_items(store, "fw_portforwarding_lua.lua") or _zte_xml_tag_items(store, "PortForwarding")
    for it in (pf_items or []):
        if isinstance(it, dict) and it.get("name") in ("Alias", "InternalClient") and str(it.get("value") or "").strip() in ("FPT Telecom", "192.168.1.254"):
            if "Cấu hình Port Forwarding" not in violations:
                violations.append("Cấu hình Port Forwarding")

    topo_peers: list[str] = []
    if hasattr(store, "get_topo_lua"):
        try:
            t_lua = store.get_topo_lua() or {}
            slaves = t_lua.get("slave") or []
            if isinstance(slaves, list):
                topo_peers = [str(s.get("DeviceName") or s.get("IpAddr") or "Agent") for s in slaves if isinstance(s, dict)]
        except Exception:
            pass

    raw = {
        **meta,
        "ssid": ap1.get("ESSID") or meta.get("ssid") or "FPT-Telecom",
        "ssid5g": ap5.get("ESSID") or meta.get("ssid5g") or ap1.get("ESSID") or "FPT-Telecom",
        "password": key_pass_2g,
        "password5g": key_pass_5g,
        "security": meta.get("security") or _normalize_security(ap1.get("BeaconType")),
        "security2g": meta.get("security2g") or meta.get("security") or _normalize_security(ap1.get("BeaconType")),
        "security5g": meta.get("security5g") or _normalize_security(ap5.get("BeaconType")),
        "channel": meta.get("channel") or rd2.get("Channel") or "auto",
        "bandwidth": meta.get("bandwidth") or rd2.get("BandWidth") or "80MHz",
        "lanIp": lan.get("IPAddr") or meta.get("lanIp") or "192.168.1.1",
        "netmask": lan.get("SubMask") or lan.get("SubnetMask") or meta.get("netmask") or "255.255.255.0",
        "dhcpEnable": lan.get("ServerEnable", "1") != "0" if "ServerEnable" in lan else meta.get("dhcpEnable", True),
        "dhcpStart": lan.get("MinAddress") or meta.get("dhcpStart") or "192.168.1.2",
        "dhcpEnd": lan.get("MaxAddress") or meta.get("dhcpEnd") or "192.168.1.254",
        "dhcpLease": lan.get("LeaseTime") or meta.get("dhcpLease") or "86400",
        "dns1": lan.get("DNSServer1") or meta.get("dns1") or "192.168.1.1",
        "dns2": lan.get("DNSServer2") or meta.get("dns2") or "0.0.0.0",
        "wanIp": wan.get("IPAddress") or meta.get("wanIp") or "",
        "wanMask": wan.get("SubnetMask") or meta.get("wanMask") or "",
        "wanGateway": wan.get("GateWay") or meta.get("wanGateway") or "",
        "wanDns1": wan.get("DNS1") or meta.get("wanDns1") or "",
        "wanDns2": wan.get("DNS2") or meta.get("wanDns2") or "",
        "pppoeUser": str(wan.get("UserName") or wan.get("username") or "").strip(),
        "pppoePass": str(wan.get("Password") or wan.get("password") or "").strip(),
        "topologyPeerCount": len(topo_peers),
        "topologyPeers": topo_peers,
        "untouchedViolations": violations,
    }
    _meta_set(sim_id, session_key, raw, patch_only={
        "ssid": raw["ssid"],
        "ssid5g": raw["ssid5g"],
        "password": key_pass_2g,
        "password5g": key_pass_5g,
    })
    return _to_frontend_contract(raw)


def _ax3000c_unique_mac(preferred: str, used: set[str], fallback_prefix: str, idx: int) -> str:
    cand = str(preferred or "").strip().upper()
    if re.match(r"^[0-9A-F]{2}(:[0-9A-F]{2}){5}$", cand) and cand not in used:
        used.add(cand)
        return cand
    for step in range(idx, idx + 64):
        alt = f"{fallback_prefix}:{(0x60 + step) & 0xFF:02X}".upper()
        if alt not in used:
            used.add(alt)
            return alt
    alt = f"5C:1A:6F:C3:A2:{idx & 0xFF:02X}"
    used.add(alt)
    return alt


def _kho_write_fresh(kho, khoa: str, gia_tri: Any) -> None:
    """Write a freshly allocated dict/list into AX3000C Kho without redundant deepcopy."""
    if hasattr(kho, "ghi_tho"):
        kho.ghi_tho(khoa, gia_tri)
    else:
        kho.ghi(khoa, gia_tri)


def _build_ax3000c_easymesh_topo(kho, cfg: dict[str, Any], is_router_wan: bool = False) -> None:
    """Populate AX3000C V2 network.topology & data_repo.data_element.get for EasyMesh Topo (vis-network).

    Matches firmware 0.5.3 chunk-60de137c parser:
    - Controller node has no `backhaul` key -> rendered as `type: "router"` (`AP-AX3000CV2` icon).
    - Agent/Extender node has `backhaul` object:
      * Mesh LAN: `{"connect_method": "eth1.5", "mac": <ctrl_mac>, "mac_connected": <agent_mac>}`
        -> solid line (`dashes: false`) + `Link Rate: 1000Mbps`.
      * Mesh Wi-Fi: `{"connect_method": "ath1", "mac": <ctrl_mac>, "mac_connected": <agent_bh_mac>}`
        -> dashed line (`dashes: true`).
    """
    existing_topo = kho.doc("network.topology") or {}
    default_entry = next(
        (v for v in existing_topo.values() if isinstance(v, dict) and isinstance(v.get("info"), dict)),
        None,
    ) or {
        "mapdevice": "true",
        "ip": cfg.get("lanIp") or "192.168.100.1",
        "hostname": "AP-AX3000CV2-0A91",
        "modelname": "AP-AX3000CV2",
        "ipv6": ["fd00:db80::1"],
        "info": {
            "ath0": {"mac": "94:F7:17:24:0A:99", "medium_type": "WLAN2G"},
            "ath1": {"mac": "94:F7:17:24:0A:A1", "medium_type": "WLAN5G"},
            "ath11": {"mac": "94:F7:17:24:0A:A4", "medium_type": "WLAN5G"},
            "eth1.5": {"mac": "94:F7:17:24:0A:90", "medium_type": "ETHER", "speed": "1000"},
            "eth1.6": {"mac": "94:F7:17:24:0A:90", "medium_type": "ETHER", "speed": "0"},
            "eth1.7": {"mac": "94:F7:17:24:0A:90", "medium_type": "ETHER", "speed": "0"},
        },
        "legacy_devices": [],
        "radio": [
            {"mac": "94:F7:17:24:0A:98", "type": "WLAN2G", "channel": "11", "bandwidth": "20MHz"},
            {"mac": "94:F7:17:24:0A:A0", "type": "WLAN5G", "channel": "52", "bandwidth": "160MHz"},
        ],
    }

    em_enabled = True if cfg.get("meshEnabled") is None else bool(cfg.get("meshEnabled"))
    used_macs: set[str] = set()
    ctrl_mac = _ax3000c_unique_mac(
        cfg.get("rootMac") or "94:F7:17:24:0A:90",
        used_macs,
        "94:F7:17:24:0A",
        0,
    )
    ctrl_ip = str(cfg.get("rootLanIp") or cfg.get("lanIp") or "192.168.100.1").strip()
    ctrl_host = str(cfg.get("rootHostname") or "AP-AX3000CV2-0A91").strip()
    ctrl_serial = str(cfg.get("rootSerial") or "FPTT24C1E15F").strip()

    all_clients = [c for c in (cfg.get("clients") or []) if isinstance(c, dict)]
    raw_agents = [] if (is_router_wan or not em_enabled) else [
        sl for sl in (cfg.get("meshNodes") or [])
        if isinstance(sl, dict) and str(sl.get("role") or "Agent").strip().lower() != "router"
    ]

    def _make_legacy_device(c: dict[str, Any], parent_mac: str) -> dict[str, Any]:
        is_wifi_c = "wi-fi" in str(c.get("band") or "").lower() or "ghz" in str(c.get("band") or "").lower()
        return {
            "connect_interface": parent_mac,
            "connect_method": "ath1" if is_wifi_c else "eth1.5",
            "mac": str(c.get("mac") or "D8:43:AE:2E:65:45").upper(),
            "ip": str(c.get("ip") or ""),
            "hostname": str(c.get("name") or "Client"),
            "ipv6": [],
        }

    def _make_info(dev_mac: str, speed_str: str = "1000") -> dict[str, Any]:
        info = copy.deepcopy(default_entry.get("info") or {})
        info["eth1.5"] = {"mac": dev_mac, "medium_type": "ETHER", "speed": speed_str}
        info.setdefault("ath0", {"mac": dev_mac, "medium_type": "WLAN2G"})
        info.setdefault("ath1", {"mac": dev_mac, "medium_type": "WLAN5G"})
        return info

    assigned_client_ids: set[str] = set()
    agent_entries: list[tuple[str, dict[str, Any], str]] = []

    for idx, sl in enumerate(raw_agents, start=1):
        ag_mac = _ax3000c_unique_mac(str(sl.get("mac") or ""), used_macs, "5C:1A:6F:C3:A2", idx)
        ag_name = str(sl.get("name") or f"AP-AX3000CV2-{idx + 1}")
        ag_ip = str(sl.get("ip") or cfg.get("lanIp") or "192.168.100.200")
        ag_model_raw = str(sl.get("model") or "AP-AX3000CV2")
        ag_model = "AP-AX3000CV2" if "AX3000C" in ag_model_raw.upper() else ag_model_raw
        bh_str = str(sl.get("backhaul") or "Ethernet")
        is_wifi_bh = "wi-fi" in bh_str.lower() or "wifi" in bh_str.lower()
        speed_str = str(int(sl.get("speed_mbps") or 1000))

        ag_clients = []
        for ci, c in enumerate(all_clients):
            cid = str(c.get("nodeId") or c.get("mac") or ci)
            ct = str(c.get("connected_to") or "")
            if ct and (ct == ag_name or ct == str(sl.get("nodeId") or "")):
                ag_clients.append(_make_legacy_device(c, ag_mac))
                assigned_client_ids.add(cid)

        ag_entry = copy.deepcopy(default_entry)
        ag_entry["mapdevice"] = "true"
        ag_entry["ip"] = ag_ip
        ag_entry["hostname"] = ag_name
        ag_entry["modelname"] = ag_model
        ag_entry["ipv6"] = [f"fd00:db80::{10 + idx}"]
        ag_entry["info"] = _make_info(ag_mac, speed_str)
        ag_entry["legacy_devices"] = ag_clients
        ag_entry["backhaul"] = {
            "connect_method": "ath1" if is_wifi_bh else "eth1.5",
            "mac": ctrl_mac,
            "mac_connected": ag_mac,
        }
        ag_serial = str(sl.get("serial") or f"FPTT24C1A{idx:03X}")
        agent_entries.append((ag_mac, ag_entry, ag_serial))

    ctrl_clients = []
    for ci, c in enumerate(all_clients):
        cid = str(c.get("nodeId") or c.get("mac") or ci)
        if cid not in assigned_client_ids:
            ctrl_clients.append(_make_legacy_device(c, ctrl_mac))

    ctrl_entry = copy.deepcopy(default_entry)
    ctrl_entry.pop("backhaul", None)
    ctrl_entry["mapdevice"] = "true"
    ctrl_entry["ip"] = ctrl_ip
    ctrl_entry["hostname"] = ctrl_host
    ctrl_entry["modelname"] = str(cfg.get("rootModel") or "AP-AX3000CV2")
    ctrl_entry["ipv6"] = ["fd00:db80::1"]
    ctrl_entry["info"] = _make_info(ctrl_mac, "1000")
    ctrl_entry["legacy_devices"] = ctrl_clients

    topo: dict[str, Any] = {ctrl_mac: ctrl_entry}
    for ag_mac, ag_entry, _ in agent_entries:
        topo[ag_mac] = ag_entry
    _kho_write_fresh(kho, "network.topology", topo)

    # Keep data_repo.data_element.get synchronized with topology for EasyMesh Topo vis-network
    de_doc = kho.doc("data_repo.data_element.get") or {}
    if isinstance(de_doc.get("data"), list) and de_doc["data"]:
        wfa_net = de_doc["data"][0].get("wfa-dataelements:Network")
        if isinstance(wfa_net, dict):
            orig_list = wfa_net.get("DeviceList") or []
            base_dev = copy.deepcopy(orig_list[0]) if orig_list else {
                "ID": ctrl_mac.lower(),
                "NumberOfRadios": 2,
                "CollectionInterval": 60000,
                "SerialNumber": ctrl_serial,
                "SoftwareVersion": "0.5.3",
                "ExecutionEnv": "Linux",
                "MultiAPCapabilities": "0x0",
                "RadioList": [],
            }
            for r_idx, radio in enumerate(base_dev.get("RadioList") or []):
                if not isinstance(radio, dict):
                    continue
                for bss in (radio.get("BSSList") or []):
                    if isinstance(bss, dict):
                        bss["SSID"] = cfg["ssid"] if r_idx == 0 else cfg["ssid5g"]

            ctrl_dev = copy.deepcopy(base_dev)
            ctrl_dev["ID"] = ctrl_mac.lower()
            ctrl_dev["SerialNumber"] = ctrl_serial

            dev_list = [ctrl_dev]
            for ag_mac, _, ag_serial in agent_entries:
                ag_dev = copy.deepcopy(base_dev)
                ag_dev["ID"] = ag_mac.lower()
                ag_dev["SerialNumber"] = ag_serial
                dev_list.append(ag_dev)

            wfa_net["ControllerID"] = ctrl_mac.lower()
            wfa_net["NumberOfDevices"] = len(dev_list)
            wfa_net["DeviceList"] = dev_list
            _kho_write_fresh(kho, "data_repo.data_element.get", de_doc)


def _write_ax3000c(mod, session_key: str, cfg: dict[str, Any], mode: str) -> None:
    kho_mod = _get_ax3000c_kho_mod()
    k_bare = session_key.replace("cookie:", "")
    target_keys = (k_bare, "cookie:" + k_bare) if k_bare else (session_key,)
    for sk in target_keys:
        kho = kho_mod._kho_cua_ktv(sk)
        if mode == "router_wan":
            wan_doc = kho.doc("data_repo.weboui.wan_get") or {"wan": {}}
            wan_sec = wan_doc.setdefault("wan", {})
            wan_sec["ipaddr"] = cfg["wanIp"]
            wan_sec["netmask"] = cfg["wanMask"]
            wan_sec["gateway"] = cfg["wanGateway"]
            wan_sec["proto"] = "dhcp"
            _kho_write_fresh(kho, "data_repo.weboui.wan_get", wan_doc)
            _build_ax3000c_easymesh_topo(kho, cfg, is_router_wan=True)
            _meta_set("sim_ax3000c", sk, cfg, {
                "wanIp": cfg["wanIp"], "wanMask": cfg["wanMask"], "wanGateway": cfg["wanGateway"],
                "wanDns1": cfg["wanDns1"], "wanDns2": cfg["wanDns2"], "opMode": cfg.get("opMode") or "router",
            })
            continue

        if mode == "source" and (cfg.get("webguiTouched") or cfg.get("requireExplicitMeshMode")):
            _build_ax3000c_easymesh_topo(kho, cfg, is_router_wan=False)
            if cfg["clients"]:
                leases = [
                    {
                        "expires": _parse_int(cfg["dhcpLease"], 86400),
                        "macaddr": c.get("mac") or "00:00:00:00:00:00",
                        "ipaddr": c.get("ip") or "",
                        "hostname": c.get("name") or "Client",
                    }
                    for c in cfg["clients"]
                ]
                arps = [
                    {"device": "br-lan", "macaddr": c.get("mac") or "", "ipaddr": c.get("ip") or ""}
                    for c in cfg["clients"]
                ]
                _kho_write_fresh(kho, "oui.network.dhcp_leases", {"leases": leases})
                _kho_write_fresh(kho, "oui.network.arp_table", {"entries": arps})
            _meta_set("sim_ax3000c", sk, cfg)
            continue

        lan_doc = kho.doc("data_repo.weboui.lan_get") or {"lan": {}}
        lan_sec = lan_doc.setdefault("lan", {})
        lan_sec["ipaddr"] = cfg["lanIp"]
        lan_sec["netmask"] = cfg["netmask"]
        lan_sec["startaddr"] = cfg["dhcpStart"]
        lan_sec["endaddr"] = cfg["dhcpEnd"]
        lan_sec["leasetime"] = str(cfg["dhcpLease"])
        lan_sec["dns1"] = cfg["dns1"]
        lan_sec["dns2"] = cfg["dns2"]
        _kho_write_fresh(kho, "data_repo.weboui.lan_get", lan_doc)

        wifi_doc = kho.doc("data_repo.weboui.wifi_get") or {"host": {"2G": {}, "5G": {}}}
        host = wifi_doc.setdefault("host", {})
        sec2g = _normalize_security(cfg.get("security2g") or cfg.get("security"))
        sec5g = _normalize_security(cfg.get("security5g") or cfg.get("security"))
        enc2g = "none" if sec2g == "Open" else "psk2+ccmp"
        sae2g = "1" if "WPA3" in sec2g else "0"
        enc5g = "none" if sec5g == "Open" else "psk2+ccmp"
        sae5g = "1" if "WPA3" in sec5g else "0"
        pwd2g = cfg.get("password") or "12345678"
        pwd5g = cfg.get("password5g") or pwd2g
        band_values_differ = (
            cfg["ssid"] != cfg["ssid5g"]
            or pwd2g != pwd5g
            or enc2g != enc5g
            or sae2g != sae5g
            or bool(cfg.get("wifi2gDisabled", False)) != bool(cfg.get("wifi5gDisabled", False))
        )
        is_diff = bool(cfg.get("vapDiffMode")) or band_values_differ
        for band, b_ssid, b_key, b_enc, b_sae, b_dis in (
            ("2G", cfg["ssid"], pwd2g, enc2g, sae2g, bool(cfg.get("wifi2gDisabled", False))),
            ("5G", cfg["ssid5g"], pwd5g, enc5g, sae5g, bool(cfg.get("wifi5gDisabled", False))),
        ):
            b = host.setdefault(band, {})
            b["disabled"] = b_dis
            b["vap_diff_mode"] = is_diff
            b["ssid"] = b_ssid
            b["key"] = b_key
            b["encryption"] = b_enc
            b["sae"] = b_sae
        _kho_write_fresh(kho, "data_repo.weboui.wifi_get", wifi_doc)
        try:
            uci_td_mod = sys.modules.get("ax3000c_uci_tac_dong") or importlib.import_module("simulators.sim_ax3000c.fw_053.src.ax3000c_uci_tac_dong")
            cay_uci = kho.doc("uci.cay_cau_hinh") or {}
            td = uci_td_mod.TacDong(cay_uci)
            uci_td_mod.wifi_set(td, {"host": wifi_doc["host"]})
            if td.ket_qua():
                _kho_write_fresh(kho, "uci.cay_cau_hinh", cay_uci)
        except Exception:
            pass

        try:
            dev_info = kho.doc("data_repo.webinfo.devices") or {}
            if isinstance(dev_info.get("lan"), dict):
                dev_info["lan"]["up"] = True
                dev_info["lan"]["ipv4-address"] = [{"address": cfg["lanIp"], "mask": 24}]
                _kho_write_fresh(kho, "data_repo.webinfo.devices", dev_info)
            if_dump = kho.doc("network.interface.dump") or {}
            if isinstance(if_dump.get("interface"), list):
                for iface in if_dump["interface"]:
                    if isinstance(iface, dict) and iface.get("interface") == "lan":
                        iface["ipv4-address"] = [{"address": cfg["lanIp"], "mask": 24}]
                _kho_write_fresh(kho, "network.interface.dump", if_dump)
        except Exception:
            pass

        adv_doc = kho.doc("data_repo.weboui.wifiadv_get") or {"adv": {"2G": {}, "5G": {}}}
        adv = adv_doc.setdefault("adv", {})
        for band, ch in (("2G", cfg["channel"]), ("5G", cfg["channel5g"])):
            b = adv.setdefault(band, {})
            b["channel"] = ch
            b["htmode"] = _openwrt_htmode(cfg["bandwidth"], band == "5G")
        _kho_write_fresh(kho, "data_repo.weboui.wifiadv_get", adv_doc)

        em_enabled = True if cfg.get("meshEnabled") is None else bool(cfg.get("meshEnabled"))
        _kho_write_fresh(kho, "network.wireless.easymesh.get", {
            "MeshEnabled": em_enabled,
            "MeshRole": cfg["meshRole"],
            "MeshBand": "5G",
            "MeshBSS": f"{cfg['ssid5g']}BH",
        })

        _build_ax3000c_easymesh_topo(kho, cfg, is_router_wan=False)

        if cfg["clients"]:
            leases = [
                {
                    "expires": _parse_int(cfg["dhcpLease"], 86400),
                    "macaddr": c.get("mac") or "00:00:00:00:00:00",
                    "ipaddr": c.get("ip") or "",
                    "hostname": c.get("name") or "Client",
                }
                for c in cfg["clients"]
            ]
            arps = [
                {"device": "br-lan", "macaddr": c.get("mac") or "", "ipaddr": c.get("ip") or ""}
                for c in cfg["clients"]
            ]
            _kho_write_fresh(kho, "oui.network.dhcp_leases", {"leases": leases})
            _kho_write_fresh(kho, "oui.network.arp_table", {"entries": arps})

        _meta_set("sim_ax3000c", sk, cfg)


def ensure_ax3000c_mesh_lesson_agent_default(session_key: str) -> None:
    """Ensure an untouched AX3000CV2 node in a Mesh Lesson starts at MeshEnabled=True, MeshRole='Agent'."""
    kho_mod = _get_ax3000c_kho_mod()
    k_bare = session_key.replace("cookie:", "")
    for sk in (k_bare, "cookie:" + k_bare) if k_bare else (session_key,):
        kho = kho_mod._kho_cua_ktv(sk)
        goc_dict = getattr(kho, "_goc", {}) or {}
        if kho.doc_tho("network.wireless.easymesh.get") is goc_dict.get("network.wireless.easymesh.get"):
            em_init = copy.deepcopy(goc_dict.get("network.wireless.easymesh.get") or {})
            em_init["MeshEnabled"] = True
            em_init["MeshRole"] = "Agent"
            kho.ghi("network.wireless.easymesh.get", em_init)


def _read_ax3000c(mod, session_key: str) -> dict[str, Any]:
    kho_mod = _get_ax3000c_kho_mod()
    k_bare = session_key.replace("cookie:", "")
    kho = kho_mod._kho_cua_ktv(k_bare)
    if not ((kho.doc("data_repo.weboui.wifi_get") or {}).get("host") or (kho.doc("data_repo.weboui.lan_get") or {}).get("lan")):
        kho_c = kho_mod._kho_cua_ktv("cookie:" + k_bare)
        if (kho_c.doc("data_repo.weboui.wifi_get") or {}).get("host") or (kho_c.doc("data_repo.weboui.lan_get") or {}).get("lan"):
            kho = kho_c
    # Prefer the kho instance that has actual user ubus changes if cookie:k_bare was bound by Handler
    kho_c_cand = kho_mod._kho_cua_ktv("cookie:" + k_bare)
    if (kho_c_cand.doc("uci.cay_mtime") or kho_c_cand.doc("uci.cay_mtime_cham")) and not (kho.doc("uci.cay_mtime") or kho.doc("uci.cay_mtime_cham")):
        kho = kho_c_cand

    meta = _meta_get("sim_ax3000c", k_bare) or _meta_get("sim_ax3000c", session_key)
    lan = (kho.doc("data_repo.weboui.lan_get") or {}).get("lan", {})
    wan = (kho.doc("data_repo.weboui.wan_get") or {}).get("wan", {})
    wifi_doc = kho.doc("data_repo.weboui.wifi_get") or {}
    host = wifi_doc.get("host", {})
    adv = (kho.doc("data_repo.weboui.wifiadv_get") or {}).get("adv", {})
    w2 = host.get("2G", {})
    w5 = host.get("5G", {})
    a5 = adv.get("5G", {})
    a2 = adv.get("2G", {})
    em = kho.doc("network.wireless.easymesh.get") or {}
    sec2 = "Open" if w2.get("encryption") == "none" else ("WPA2/WPA3-PSK" if str(w2.get("sae")) == "1" else "WPA2-PSK")
    sec5 = "Open" if w5.get("encryption") == "none" else ("WPA2/WPA3-PSK" if str(w5.get("sae")) == "1" else "WPA2-PSK")

    cig = kho.doc("data_repo.cigext.cay_cau_hinh") or {}
    uci = kho.doc("uci.cay_cau_hinh") or {}
    goc_dict = getattr(kho, "_goc", {}) or {}
    goc_cig = goc_dict.get("data_repo.cigext.cay_cau_hinh") or {}
    goc_uci = goc_dict.get("uci.cay_cau_hinh") or {}

    cig_wan = (cig.get("network") or {}).get("wan") or {}
    uci_wan = (uci.get("network") or {}).get("wan") or {}
    pppoe_user = str(cig_wan.get("username") or uci_wan.get("username") or wan.get("username") or "").strip()
    pppoe_pass = str(cig_wan.get("password") or uci_wan.get("password") or wan.get("password") or "").strip()
    wan_proto = str(cig_wan.get("proto") or uci_wan.get("proto") or wan.get("proto") or "pppoe").strip()

    # Check untouched out-of-scope configurations against factory defaults (_goc)
    violations: list[str] = []
    cur_lan_uci = (uci.get("network") or {}).get("lan") or {}
    goc_lan_uci = (goc_uci.get("network") or {}).get("lan") or {}
    cur_dhcp_uci = (uci.get("dhcp") or {}).get("lan") or {}
    goc_dhcp_uci = (goc_uci.get("dhcp") or {}).get("lan") or {}
    cur_lan_cig = (cig.get("network") or {}).get("lan") or {}
    goc_lan_cig = (goc_cig.get("network") or {}).get("lan") or {}
    cur_dhcp_cig = (cig.get("dhcp") or {}).get("lan") or {}
    goc_dhcp_cig = (goc_cig.get("dhcp") or {}).get("lan") or {}

    if (
        cur_lan_uci.get("ipaddr") != goc_lan_uci.get("ipaddr")
        or cur_lan_uci.get("netmask") != goc_lan_uci.get("netmask")
        or cur_dhcp_uci.get("start") != goc_dhcp_uci.get("start")
        or cur_dhcp_uci.get("limit") != goc_dhcp_uci.get("limit")
        or cur_dhcp_uci.get("ignore") != goc_dhcp_uci.get("ignore")
        or cur_lan_cig.get("ipaddr") != goc_lan_cig.get("ipaddr")
        or cur_dhcp_cig.get("start") != goc_dhcp_cig.get("start")
    ):
        violations.append("Cấu hình LAN / DHCP")

    if (
        str(cur_lan_cig.get("dns_custom_enable") or "0") == "1"
        or cur_lan_uci.get("dns") != goc_lan_uci.get("dns")
        or cur_lan_cig.get("dns") != goc_lan_cig.get("dns")
    ):
        violations.append("Cấu hình DNS LAN")

    goc_guest = ((goc_dict.get("data_repo.weboui.wifi_get") or {}).get("guest") or {})
    cur_guest = wifi_doc.get("guest") or {}
    if cur_guest != goc_guest:
        violations.append("Cấu hình Wi-Fi Guest / IoT")

    if (kho.doc("data_repo.weboui.portfwd_get") or {}) != (goc_dict.get("data_repo.weboui.portfwd_get") or {}):
        violations.append("Cấu hình Port Forwarding")

    if (kho.doc("data_repo.weboui.dmz_get") or {}) != (goc_dict.get("data_repo.weboui.dmz_get") or {}):
        violations.append("Cấu hình DMZ")

    if (kho.doc("data_repo.weboui.dhcp_reservation_get") or {}) != (goc_dict.get("data_repo.weboui.dhcp_reservation_get") or {}):
        violations.append("Cấu hình DHCP Reservation")

    if (kho.doc("data_repo.weboui.parentctrl_get") or {}) != (goc_dict.get("data_repo.weboui.parentctrl_get") or {}):
        violations.append("Cấu hình Parental Control")

    if (kho.doc("data_repo.weboui.websitefilter_get") or {}) != (goc_dict.get("data_repo.weboui.websitefilter_get") or {}):
        violations.append("Cấu hình Website Filter")

    # Topology peers in network.topology & data_repo.data_element.get
    topo_doc = kho.doc("network.topology") or {}
    topo_peers = [
        str(v.get("hostname") or k)
        for k, v in topo_doc.items()
        if isinstance(v, dict) and isinstance(v.get("backhaul"), dict)
    ]
    de_doc = kho.doc("data_repo.data_element.get") or {}
    wfa_num = 0
    if isinstance(de_doc.get("data"), list) and de_doc["data"]:
        wfa_net = de_doc["data"][0].get("wfa-dataelements:Network")
        if isinstance(wfa_net, dict):
            wfa_num = int(wfa_net.get("NumberOfDevices") or 0)
    topo_peer_count = max(len(topo_peers), max(0, wfa_num - 1))

    goc_em = goc_dict.get("network.wireless.easymesh.get") or {}
    webgui_touched = bool(
        kho.doc("uci.cay_mtime")
        or kho.doc("uci.cay_mtime_cham")
        or em.get("MeshRole") != goc_em.get("MeshRole")
        or em.get("MeshEnabled") != goc_em.get("MeshEnabled")
    )

    vap_raw_2 = w2.get("vap_diff_mode", False)
    vap_raw_5 = w5.get("vap_diff_mode", False)
    is_vap_diff = (str(vap_raw_2).lower() in ("1", "true")) or (str(vap_raw_5).lower() in ("1", "true"))

    raw = {
        **meta,
        "ssid": w2.get("ssid") or "FPT Telecom-0A91",
        "ssid5g": w5.get("ssid") or w2.get("ssid") or "FPT Telecom-0A91",
        "password": w2.get("key") or "24c1e15f",
        "password5g": w5.get("key") or w2.get("key") or "24c1e15f",
        "security": sec2,
        "security2g": sec2,
        "security5g": sec5,
        "vapDiffMode": is_vap_diff,
        "wifi2gDisabled": str(w2.get("disabled", False)).lower() in ("1", "true"),
        "wifi5gDisabled": str(w5.get("disabled", False)).lower() in ("1", "true"),
        "channel": str(a2.get("channel") or "auto"),
        "bandwidth": meta.get("bandwidth") or _normalize_bandwidth(a5.get("htmode") or a2.get("htmode")),
        "lanIp": lan.get("ipaddr") or "192.168.100.1",
        "netmask": lan.get("netmask") or "255.255.255.0",
        "dhcpStart": lan.get("startaddr") or "192.168.100.192",
        "dhcpEnd": lan.get("endaddr") or "192.168.101.183",
        "dhcpLease": str(lan.get("leasetime") or "86400"),
        "dns1": lan.get("dns1") or meta.get("dns1") or lan.get("ipaddr") or "192.168.100.1",
        "dns2": lan.get("dns2") or meta.get("dns2") or "8.8.8.8",
        "wanIp": wan.get("ipaddr") or "",
        "wanMask": wan.get("netmask") or "",
        "wanGateway": wan.get("gateway") or "",
        "pppoeUser": pppoe_user,
        "pppoePass": pppoe_pass,
        "wanProto": wan_proto,
        "meshEnabled": bool(em.get("MeshEnabled", True)),
        "meshRole": str(em.get("MeshRole") or "Agent"),
        "topologyPeerCount": topo_peer_count,
        "topologyPeers": topo_peers,
        "untouchedViolations": violations,
        "webguiTouched": webgui_touched,
    }
    return _to_frontend_contract(raw)


def _prplos_cs_module(sim_id: str, mod):
    if sim_id == "sim_be6500c":
        cs = sys.modules.get("simulators.sim_ONT_be6500c.src.config_store") or importlib.import_module("simulators.sim_ONT_be6500c.src.config_store")
    else:
        cs = sys.modules.get("simulators.ont_be6500c.src.config_store") or importlib.import_module("simulators.ont_be6500c.src.config_store")
    for env_key in ("FTC_BE6500C_MAX_USER_CACHES", "FTC_SIM_LIGHT_MAX_SESSIONS", "FTC_SIM_MAX_SESSIONS"):
        raw = os.environ.get(env_key)
        if raw and str(raw).strip().isdigit():
            desired = max(2500, int(str(raw).strip()))
            if hasattr(cs, "_MAX_USER_CACHES") and desired > int(getattr(cs, "_MAX_USER_CACHES") or 0):
                setattr(cs, "_MAX_USER_CACHES", desired)
            break
    return cs


def _prplos_dev_ip(dev: dict[str, Any]) -> str:
    ips = dev.get("ipAddresses") if isinstance(dev.get("ipAddresses"), list) else []
    for entry in ips:
        if isinstance(entry, dict) and entry.get("version") == 4 and entry.get("address"):
            return str(entry.get("address"))
    return str(dev.get("ipv4Address") or "")


def _prplos_state_sig(cs) -> tuple[Any, ...]:
    ssids = cs.doc("ssids") or []
    primary = [s for s in ssids if isinstance(s, dict) and s.get("type") == "Primary"] or ssids
    ssid_sig = tuple(
        sorted(
            (
                str(s.get("radio") or ""),
                str(s.get("name") or ""),
                str(s.get("passphrase") or ""),
                str(s.get("securityMode") or ""),
                bool(s.get("enabled", True)),
            )
            for s in primary
            if isinstance(s, dict)
        )
    )
    ifaces = cs.doc("interfaces/configurations") or []
    wan = next((i for i in ifaces if str(i.get("id") or i.get("name") or "").lower() == "wan"), {})
    wan6 = next((i for i in ifaces if str(i.get("id") or i.get("name") or "").lower() == "wan6"), {})
    lan = next((i for i in ifaces if str(i.get("id") or i.get("name") or "").lower() == "lan"), {})
    w4 = wan.get("ipv4Settings") or {}
    w6 = wan6.get("ipv6Settings") or {}
    em = cs.doc("easyMesh") or {}
    em_primary = next(
        (x for x in (em.get("ssidTypesConfigurations") or []) if isinstance(x, dict) and x.get("type") == "Primary"),
        {},
    )
    return (
        ssid_sig,
        bool(wan.get("enabled", True)),
        str(w4.get("protocol") or ""),
        str((w4.get("pppoe") or {}).get("username") or ""),
        str((w4.get("pppoe") or {}).get("password") or ""),
        str(w4.get("ipAddress") or ""),
        bool(wan6.get("enabled", False)) and bool(w6.get("enabled", False)),
        str((lan.get("ipv4Settings") or {}).get("ipAddress") or ""),
        bool(em.get("enabled", True)),
        str(em.get("role") or ""),
        bool(em_primary.get("separatedSsid", False)),
    )


def _prplos_untouched_violations(cs) -> list[str]:
    seed_fn = getattr(cs, "_seed", None)
    if not callable(seed_fn):
        return []
    seed = seed_fn() or {}
    violations: list[str] = []

    cur_ssids = [
        (s.get("id"), s.get("type"), bool(s.get("enabled", True)), s.get("name"), s.get("passphrase"), s.get("securityMode"), bool(s.get("broadcastEnabled", True)))
        for s in (cs.doc("ssids") or [])
        if isinstance(s, dict) and s.get("type") in ("Guest", "SmartHome")
    ]
    seed_ssids = [
        (s.get("id"), s.get("type"), bool(s.get("enabled", True)), s.get("name"), s.get("passphrase"), s.get("securityMode"), bool(s.get("broadcastEnabled", True)))
        for s in (seed.get("ssids") or [])
        if isinstance(s, dict) and s.get("type") in ("Guest", "SmartHome")
    ]
    cur_em_other = [
        (x.get("type"), bool(x.get("separatedSsid", False)), bool(x.get("mloEnabled", False)))
        for x in ((cs.doc("easyMesh") or {}).get("ssidTypesConfigurations") or [])
        if isinstance(x, dict) and x.get("type") in ("Guest", "SmartHome")
    ]
    seed_em_other = [
        (x.get("type"), bool(x.get("separatedSsid", False)), bool(x.get("mloEnabled", False)))
        for x in ((seed.get("easyMesh") or {}).get("ssidTypesConfigurations") or [])
        if isinstance(x, dict) and x.get("type") in ("Guest", "SmartHome")
    ]
    if sorted(cur_ssids) != sorted(seed_ssids) or sorted(cur_em_other) != sorted(seed_em_other):
        violations.append("Wi-Fi Guest / SmartHome")

    cur_radios = [
        (r.get("id"), bool(r.get("enabled", True)), bool(r.get("autoChannelEnabled", True)), r.get("channel"), r.get("bandwidth"), tuple(r.get("operatingStandards") or []))
        for r in (cs.doc("radios") or [])
        if isinstance(r, dict)
    ]
    seed_radios = [
        (r.get("id"), bool(r.get("enabled", True)), bool(r.get("autoChannelEnabled", True)), r.get("channel"), r.get("bandwidth"), tuple(r.get("operatingStandards") or []))
        for r in (seed.get("radios") or [])
        if isinstance(r, dict)
    ]
    if sorted(cur_radios) != sorted(seed_radios) or (cs.doc("mloEnabled") != seed.get("mloEnabled")):
        violations.append("Wi-Fi Advanced / Kênh & Băng thông")

    cur_ifaces = cs.doc("interfaces/configurations") or []
    seed_ifaces = seed.get("interfaces/configurations") or []
    cur_lan = next((i for i in cur_ifaces if str(i.get("id") or "").lower() == "lan"), {})
    seed_lan = next((i for i in seed_ifaces if str(i.get("id") or "").lower() == "lan"), {})
    lan_keys = ("enabled", "mtu", "autoDnsEnabled", "dnsServers")
    cur_lan_sig = (
        tuple(cur_lan.get(k) for k in lan_keys),
        cur_lan.get("ipv4Settings"),
        cur_lan.get("ipv6Settings"),
        cs.doc("dhcp/servers"),
    )
    seed_lan_sig = (
        tuple(seed_lan.get(k) for k in lan_keys),
        seed_lan.get("ipv4Settings"),
        seed_lan.get("ipv6Settings"),
        seed.get("dhcp/servers"),
    )
    if cur_lan_sig != seed_lan_sig:
        violations.append("Cấu hình LAN / DHCP")

    cur_wan = next((i for i in cur_ifaces if str(i.get("id") or "").lower() == "wan"), {})
    seed_wan = next((i for i in seed_ifaces if str(i.get("id") or "").lower() == "wan"), {})
    cur_wan6 = next((i for i in cur_ifaces if str(i.get("id") or "").lower() == "wan6"), {})
    seed_wan6 = next((i for i in seed_ifaces if str(i.get("id") or "").lower() == "wan6"), {})

    def _vlan_t(obj):
        v = obj.get("vlan") or {}
        return (bool(v.get("enabled", False)), bool(v.get("autoDetectionEnabled", False)), int(v.get("id") or 0))

    if _vlan_t(cur_wan) != _vlan_t(seed_wan):
        violations.append("WAN VLAN")
    if int(cur_wan.get("mtu") or 1500) != int(seed_wan.get("mtu") or 1500) or int(cur_wan6.get("mtu") or 1500) != int(seed_wan6.get("mtu") or 1500):
        violations.append("WAN MTU")
    def _dns_t(obj):
        return (
            bool(obj.get("autoDnsEnabled", False)),
            [str(x).strip() for x in (obj.get("dnsServers") or []) if str(x or "").strip()],
        )

    if _dns_t(cur_wan) != _dns_t(seed_wan) or _dns_t(cur_wan6) != _dns_t(seed_wan6):
        violations.append("WAN DNS")
    c6 = cur_wan6.get("ipv6Settings") or {}
    s6 = seed_wan6.get("ipv6Settings") or {}
    if (c6.get("protocol"), bool(c6.get("slaacEnabled", False)), c6.get("ipAddress") or "", c6.get("gateway") or "", c6.get("prefix") or "") != (
        s6.get("protocol"), bool(s6.get("slaacEnabled", False)), s6.get("ipAddress") or "", s6.get("gateway") or "", s6.get("prefix") or ""
    ):
        violations.append("WAN IPv6")

    for res_key in ("portForwarding/policies", "staticRouting/policies", "dmz/configurations", "ddns/configurations", "upnp", "firewall", "alg"):
        if cs.doc(res_key) != seed.get(res_key):
            violations.append("Cấu hình Nâng cao (NAT / Routing / Security)")
            break

    return violations


def _prplos_sync_devices_and_inet(sim_id: str, cs, cfg: dict[str, Any], em_enabled: bool) -> None:
    devs = copy.deepcopy(cs.doc("devices") or [])
    root_mac = str(cfg.get("rootMac") or "94:f7:17:a9:c1:50").lower()
    root_host = str(cfg.get("rootHostname") or "ONT-BE6500C-C150")
    lan_ip = str(cfg.get("lanIp") or cfg.get("rootLanIp") or "192.168.1.1")
    primary_ssid = str(cfg.get("ssid") or "FPT Telecom-C151")

    mesh_nodes = (cfg.get("meshNodes") or []) if em_enabled else []
    mesh_macs = {str(cl.get("mac") or "").lower() for cl in mesh_nodes if cl.get("mac")}
    client_nodes = cfg.get("clients") or []

    cleaned: list[dict[str, Any]] = []
    router_idx: int | None = None
    existing_by_mac: dict[str, int] = {}
    is_ap_meshed = (sim_id == "sim_be6500c" and em_enabled and bool(mesh_nodes) and bool(root_mac))
    root_lan_ip = str(cfg.get("rootLanIp") or ("192.168.1.1" if sim_id == "sim_be6500c" else lan_ip))

    for d in devs:
        if not isinstance(d, dict):
            continue
        dtype = str(d.get("type") or "")
        mac_l = str(d.get("macAddress") or d.get("id") or "").lower()
        if dtype == "Extender" and mac_l not in mesh_macs:
            continue
        if sim_id == "sim_be6500c" and dtype == "Router" and (not is_ap_meshed or mac_l != root_mac):
            continue
        if dtype == "Router":
            router_idx = len(cleaned)
        if mac_l:
            existing_by_mac[mac_l] = len(cleaned)
        cleaned.append(d)

    if is_ap_meshed and router_idx is None:
        router_rec = {
            "id": root_mac,
            "macAddress": root_mac,
            "hostname": root_host,
            "hostName": root_host,
            "type": "Router",
            "status": "Up",
            "upstreamId": "00:00:00:00:00:00",
            "capabilities": [
                {"type": "Ethernet"},
                {"radio": "2.4G", "type": "Wireless"},
                {"radio": "5G", "type": "Wireless"},
            ],
            "ipAddresses": [{"lifetime": 0, "lifetimeState": "Infinite", "version": 4, "address": root_lan_ip}],
            "ipv4Address": root_lan_ip,
            "connections": [],
        }
        if root_mac in existing_by_mac:
            router_idx = existing_by_mac[root_mac]
            cleaned[router_idx].update(router_rec)
        else:
            router_idx = len(cleaned)
            existing_by_mac[root_mac] = router_idx
            cleaned.append(router_rec)
    elif router_idx is not None:
        cleaned[router_idx]["hostname"] = root_host
        cleaned[router_idx]["status"] = "Up"
        cleaned[router_idx]["ipAddresses"] = [{"lifetime": 0, "lifetimeState": "Infinite", "version": 4, "address": root_lan_ip}]

    for cl in client_nodes:
        mac = str(cl.get("mac") or "").lower()
        if not mac:
            continue
        cl_ip = str(cl.get("ip") or "")
        is_wifi = str(cl.get("band") or "").lower() not in ("", "lan ethernet", "ethernet")
        conn = (
            {"type": "Wireless", "uptime": 120, "wireless": {"downlinkPhyRate": int(cl.get("rate_mbps") or 1200) * 1000000}}
            if is_wifi
            else {"type": "Ethernet", "uptime": 120, "ethernet": {"port": 2, "bitRate": int(cl.get("rate_mbps") or 1000) * 1000000}}
        )
        rec = {
            "id": mac,
            "macAddress": mac,
            "hostname": cl.get("name") or "Client-Device",
            "hostName": cl.get("name") or "Client-Device",
            "type": "Device",
            "status": "Up",
            "upstreamId": root_mac,
            "capabilities": [],
            "ipAddresses": ([{"lifetime": 43200, "lifetimeState": "Valid", "version": 4, "address": cl_ip}] if cl_ip else []),
            "ipv4Address": cl_ip,
            "connections": [conn],
        }
        if mac in existing_by_mac:
            cleaned[existing_by_mac[mac]].update(rec)
        else:
            existing_by_mac[mac] = len(cleaned)
            cleaned.append(rec)

    for cl in mesh_nodes:
        mac = str(cl.get("mac") or "").lower()
        if not mac:
            continue
        cl_ip = str(cl.get("ip") or cl.get("lanIp") or "192.168.1.2")
        bh = str(cl.get("backhaul") or "Ethernet")
        is_wifi = "wi-fi" in bh.lower() or "wifi" in bh.lower()
        speed_mbps = int(cl.get("speed_mbps") or (2400 if is_wifi else 1000))
        m_port = re.search(r"(\d+)", str(cl.get("local_port") or "1"))
        port_num = _parse_int(m_port.group(1) if m_port else "1", 1)
        conn = (
            {"type": "Wireless", "uptime": 120, "wireless": {"downlinkPhyRate": speed_mbps * 1000000}}
            if is_wifi
            else {"type": "Ethernet", "uptime": 120, "ethernet": {"port": port_num, "bitRate": speed_mbps * 1000000}}
        )
        rec = {
            "id": mac,
            "macAddress": mac,
            "hostname": cl.get("name") or cl.get("model") or "AP-BE6500C",
            "hostName": cl.get("name") or cl.get("model") or "AP-BE6500C",
            "type": "Extender",
            "status": "Up",
            "upstreamId": root_mac,
            "capabilities": [
                {"type": "Ethernet"},
                {"radio": "2.4G", "type": "Wireless"},
                {"radio": "5G", "type": "Wireless"},
            ],
            "ipAddresses": [{"lifetime": 0, "lifetimeState": "Infinite", "version": 4, "address": cl_ip}],
            "ipv4Address": cl_ip,
            "connections": [conn],
            "syncedSsid": primary_ssid,
            "interfaceType": bh,
        }
        if mac in existing_by_mac:
            cleaned[existing_by_mac[mac]].update(rec)
        else:
            existing_by_mac[mac] = len(cleaned)
            cleaned.append(rec)

    stale_ids = [
        d.get("id") for d in devs
        if isinstance(d, dict) and d.get("id") and (
            (d.get("type") == "Extender" and str(d.get("macAddress") or d.get("id") or "").lower() not in mesh_macs)
            or (sim_id == "sim_be6500c" and d.get("type") == "Router" and (not is_ap_meshed or str(d.get("macAddress") or d.get("id") or "").lower() != root_mac))
        )
    ]
    if stale_ids and hasattr(cs, "xoa"):
        cs.xoa("devices", {"ids": stale_ids})
    if cleaned:
        cs.ghi("devices", cleaned)

    if sim_id == "sim_ONT_be6500c":
        ifaces = cs.doc("interfaces/configurations") or []
        wan_obj = next((i for i in ifaces if str(i.get("id") or i.get("name") or "").lower() == "wan"), {})
        w4 = wan_obj.get("ipv4Settings") or {}
        pppoe_obj = w4.get("pppoe") or {}
        has_pppoe = (
            bool(wan_obj.get("enabled", True))
            and str(w4.get("protocol") or "").lower() == "pppoe"
            and bool(str(pppoe_obj.get("username") or "").strip())
            and bool(str(pppoe_obj.get("password") or "").strip())
        )
        has_static = (
            bool(wan_obj.get("enabled", True))
            and str(w4.get("protocol") or "").lower() == "static"
            and bool(str(w4.get("ipAddress") or "").strip())
        )
        has_dhcp = bool(wan_obj.get("enabled", True)) and str(w4.get("protocol") or "").lower() == "dhcp"
        cs.ghi("internetConnection", {"status": "Up" if (has_pppoe or has_static or has_dhcp) else "Down"})
    elif sim_id == "sim_be6500c":
        cs.ghi("internetConnection", {"status": "Up" if (is_ap_meshed and bool(cfg.get("internetUp"))) else "Down"})


def _write_prplos_be6500(sim_id: str, mod, session_key: str, cfg: dict[str, Any], mode: str) -> None:
    cs = _prplos_cs_module(sim_id, mod)
    cs.dat_nguoi_dung_hien_tai(session_key)
    ifaces = copy.deepcopy(cs.doc("interfaces/configurations") or [])

    if mode == "router_wan":
        updated_wan = False
        for iface in ifaces:
            iid = str(iface.get("id") or iface.get("name") or "").lower()
            if "wan" in iid:
                ipv4 = iface.setdefault("ipv4Settings", {})
                ipv4["ipAddress"] = cfg["wanIp"]
                ipv4["mask"] = cfg["wanMask"]
                ipv4["gateway"] = cfg["wanGateway"]
                ipv4["protocol"] = "dhcp"
                iface["dnsServers"] = [d for d in (cfg["wanDns1"], cfg["wanDns2"]) if d]
                updated_wan = True
        if not updated_wan:
            ifaces.append({
                "id": "wan", "name": "wan", "enabled": True,
                "dnsServers": [d for d in (cfg["wanDns1"], cfg["wanDns2"]) if d],
                "ipv4Settings": {
                    "ipAddress": cfg["wanIp"], "mask": cfg["wanMask"],
                    "gateway": cfg["wanGateway"], "protocol": "dhcp",
                },
            })
        cs.ghi("interfaces/configurations", ifaces)
        _prplos_sync_devices_and_inet(sim_id, cs, cfg, False)
        _meta_set(sim_id, session_key, cfg, {
            "wanIp": cfg["wanIp"], "wanMask": cfg["wanMask"], "wanGateway": cfg["wanGateway"],
            "wanDns1": cfg["wanDns1"], "wanDns2": cfg["wanDns2"], "opMode": cfg.get("opMode") or "router",
            "_adapterWrittenMode": mode, "_adapterSig": _prplos_state_sig(cs),
        })
        return

    preserve_source_webgui = (mode == "source") and bool(
        cfg.get("webguiTouched") or cfg.get("requireExplicitMeshMode") or cfg.get("_preserveSourceWebgui")
    )
    if preserve_source_webgui:
        em = cs.doc("easyMesh") or {}
        em_enabled = True if em.get("enabled") is None else bool(em.get("enabled"))
        _prplos_sync_devices_and_inet(sim_id, cs, cfg, em_enabled)
        _meta_set(sim_id, session_key, cfg)
        _meta_set(sim_id, session_key, cfg, patch_only={
            "meshNodes": copy.deepcopy(cfg.get("meshNodes") or []),
            "clients": copy.deepcopy(cfg.get("clients") or []),
            "rootMac": cfg.get("rootMac") or "",
            "rootHostname": cfg.get("rootHostname") or "",
            "rootLanIp": cfg.get("rootLanIp") or "",
            "rootModel": cfg.get("rootModel") or "",
            "webguiTouched": bool(cfg.get("webguiTouched", False)),
            "_adapterWrittenMode": mode,
        })
        return

    sec_mode = "WPA3-Personal" if cfg["security"] == "WPA3-SAE" else (
        "None" if cfg["security"] == "Open" else "WPA3-Personal-Transition"
    )
    ssids = copy.deepcopy(cs.doc("ssids") or [])
    has_typed_primary = any(isinstance(s, dict) and s.get("type") == "Primary" for s in ssids)
    for item in ssids:
        if not isinstance(item, dict):
            continue
        itype = str(item.get("type") or "")
        if has_typed_primary:
            if itype != "Primary":
                continue
        elif item.get("isGuest") or "guest" in str(item.get("name", "")).lower():
            continue
        radio = str(item.get("radio") or "")
        item["name"] = cfg["ssid"] if radio == "2.4G" else cfg["ssid5g"]
        item["passphrase"] = cfg["password"]
        item["securityMode"] = sec_mode
        item["enabled"] = True
    cs.ghi("ssids", ssids)

    radios = copy.deepcopy(cs.doc("radios") or [])
    is_auto = cfg["channel"].lower() == "auto"
    for r in radios:
        r["autoChannelEnabled"] = is_auto
        if not is_auto:
            ch_val = _parse_int(cfg["channel"] if r.get("band") == "2.4G" else cfg["channel5g"], 0)
            if ch_val:
                r["channel"] = ch_val
                r["channelInUse"] = ch_val
        r["bandwidth"] = "20MHz" if (r.get("band") == "2.4G" and "80" in cfg["bandwidth"]) else cfg["bandwidth"]
        r["bandwidthInUse"] = r["bandwidth"]
    cs.ghi("radios", radios)

    for iface in ifaces:
        if str(iface.get("id") or iface.get("name") or "").lower() == "lan":
            ipv4 = iface.setdefault("ipv4Settings", {})
            ipv4["ipAddress"] = cfg["lanIp"]
            ipv4["mask"] = cfg["netmask"]
            iface["dnsServers"] = [d for d in (cfg["dns1"], cfg["dns2"]) if d]
    cs.ghi("interfaces/configurations", ifaces)

    dhcps = copy.deepcopy(cs.doc("dhcp/servers") or [])
    for d in dhcps:
        if str(d.get("interfaceId") or "").lower() == "lan":
            ipv4 = d.setdefault("ipv4Settings", {})
            ipv4["enabled"] = cfg["dhcpEnable"]
            ipv4["startAddress"] = cfg["dhcpStart"]
            ipv4["endAddress"] = cfg["dhcpEnd"]
            ipv4["leaseTime"] = _parse_int(cfg["dhcpLease"], 86400)
            ipv4["dnsServers"] = [d_ip for d_ip in (cfg["dns1"], cfg["dns2"]) if d_ip]
            ipv4["autoDnsEnabled"] = False
    cs.ghi("dhcp/servers", dhcps)

    em = copy.deepcopy(cs.doc("easyMesh") or {})
    em_enabled = True if cfg.get("meshEnabled") is None else bool(cfg["meshEnabled"])
    em["enabled"] = em_enabled
    em["role"] = cfg["meshRole"]
    if cfg.get("vapDiffMode") is not None and isinstance(em.get("ssidTypesConfigurations"), list):
        for entry in em["ssidTypesConfigurations"]:
            if isinstance(entry, dict) and entry.get("type") == "Primary":
                entry["separatedSsid"] = bool(cfg["vapDiffMode"])
    cs.ghi("easyMesh", em)

    _prplos_sync_devices_and_inet(sim_id, cs, cfg, em_enabled)
    _meta_set(sim_id, session_key, cfg)
    _meta_set(sim_id, session_key, cfg, patch_only={
        "_adapterWrittenMode": mode,
        "_adapterSig": _prplos_state_sig(cs),
    })


def _read_prplos_be6500(sim_id: str, mod, session_key: str) -> dict[str, Any]:
    cs = _prplos_cs_module(sim_id, mod)
    cs.dat_nguoi_dung_hien_tai(session_key)
    meta = _meta_get(sim_id, session_key)
    ssids = cs.doc("ssids") or []
    radios = cs.doc("radios") or []
    ifaces = cs.doc("interfaces/configurations") or []
    dhcps = cs.doc("dhcp/servers") or []
    em = cs.doc("easyMesh") or {}
    devs = cs.doc("devices") or []

    primary_ssids = [s for s in ssids if isinstance(s, dict) and s.get("type") == "Primary"] or ssids
    s2 = next((s for s in primary_ssids if s.get("radio") == "2.4G"), primary_ssids[0] if primary_ssids else {})
    s5 = next((s for s in primary_ssids if s.get("radio") == "5G"), s2)
    r5 = next((r for r in radios if r.get("band") == "5G"), radios[0] if radios else {})
    lan_if = next((i for i in ifaces if str(i.get("id") or i.get("name") or "").lower() == "lan"), {}).get("ipv4Settings", {})
    wan_obj = next((i for i in ifaces if str(i.get("id") or i.get("name") or "").lower() == "wan"), {})
    wan6_obj = next((i for i in ifaces if str(i.get("id") or i.get("name") or "").lower() == "wan6"), {})
    wan_if = wan_obj.get("ipv4Settings", {})
    wan6_if = wan6_obj.get("ipv6Settings", {})
    dhcp_lan = next((d for d in dhcps if str(d.get("interfaceId") or "").lower() == "lan"), {}).get("ipv4Settings", {})
    dns_list = dhcp_lan.get("dnsServers") or []

    b4 = bool(wan_obj.get("enabled", True))
    b6 = bool(wan6_obj.get("enabled", False)) and bool(wan6_if.get("enabled", False))
    wan_ip_mode = "4" if (b4 and not b6) else ("6" if (not b4 and b6) else ("10" if (b4 and b6) else ""))
    wan_proto = str(wan_if.get("protocol") or "static").strip().lower()

    em_primary = next(
        (x for x in (em.get("ssidTypesConfigurations") or []) if isinstance(x, dict) and x.get("type") == "Primary"),
        {},
    )
    vap_diff_mode = bool(em_primary.get("separatedSsid", False))
    mesh_enabled = True if em.get("enabled") is None else bool(em.get("enabled"))
    ext_peers = [
        d for d in devs
        if isinstance(d, dict) and d.get("type") == "Extender" and str(d.get("status") or "").lower() == "up"
    ] if mesh_enabled else []
    topo_peers = [
        str(d.get("hostname") or d.get("hostName") or _prplos_dev_ip(d) or d.get("macAddress") or "AP BE6500C")
        for d in ext_peers
    ]

    seed_fn = getattr(cs, "_seed", None)
    cur_sig = _prplos_state_sig(cs)
    seed_sig: tuple[Any, ...] | None = None
    if callable(seed_fn):
        seed_data = seed_fn() or {}
        class _SeedView:
            @staticmethod
            def doc(k):
                return seed_data.get(k)
        seed_sig = _prplos_state_sig(_SeedView())

    adapter_sig = meta.get("_adapterSig")
    adapter_mode = meta.get("_adapterWrittenMode")
    if meta.get("webguiTouched"):
        webgui_touched = True
    elif seed_sig is not None and cur_sig != seed_sig and cur_sig != adapter_sig:
        webgui_touched = True
    else:
        webgui_touched = False

    violations: list[str] = []
    if sim_id == "sim_ONT_be6500c" and adapter_mode != "ap_mesh":
        violations = _prplos_untouched_violations(cs)
        if violations:
            webgui_touched = True

    clean_meta = {k: v for k, v in meta.items() if not str(k).startswith("_")}
    raw = {
        **clean_meta,
        "ssid": s2.get("name") or "FPT Telecom",
        "ssid5g": s5.get("name") or s2.get("name") or "FPT Telecom",
        "password": s2.get("passphrase") or "12345678",
        "password5g": s5.get("passphrase") or s2.get("passphrase") or "12345678",
        "security": _normalize_security(s2.get("securityMode")),
        "security2g": _normalize_security(s2.get("securityMode")),
        "security5g": _normalize_security(s5.get("securityMode")),
        "wifi2gDisabled": not bool(s2.get("enabled", True)),
        "wifi5gDisabled": not bool(s5.get("enabled", True)),
        "vapDiffMode": vap_diff_mode,
        "channel": "auto" if r5.get("autoChannelEnabled", True) else str(r5.get("channel") or r5.get("channelInUse") or "auto"),
        "bandwidth": r5.get("bandwidth") or r5.get("bandwidthInUse") or "80MHz",
        "lanIp": lan_if.get("ipAddress") or "192.168.1.1",
        "netmask": lan_if.get("mask") or "255.255.255.0",
        "dhcpEnable": dhcp_lan.get("enabled", True),
        "dhcpStart": dhcp_lan.get("startAddress") or "192.168.1.2",
        "dhcpEnd": dhcp_lan.get("endAddress") or "192.168.1.254",
        "dhcpLease": str(dhcp_lan.get("leaseTime") or "86400"),
        "dns1": dns_list[0] if len(dns_list) > 0 else "192.168.1.1",
        "dns2": dns_list[1] if len(dns_list) > 1 else "8.8.8.8",
        "wanProto": wan_proto,
        "wanIpMode": wan_ip_mode,
        "wanIp": wan_if.get("ipAddress") or "",
        "wanMask": wan_if.get("mask") or "",
        "wanGateway": wan_if.get("gateway") or "",
        "wanDns1": (wan_obj.get("dnsServers") or [""])[0] if wan_obj.get("dnsServers") else "",
        "pppoeUser": str((wan_if.get("pppoe") or {}).get("username") or wan_if.get("username") or "").strip(),
        "pppoePass": str((wan_if.get("pppoe") or {}).get("password") or wan_if.get("password") or "").strip(),
        "meshRole": em.get("role") or ("Controller" if sim_id == "sim_ONT_be6500c" else "Agent"),
        "meshEnabled": mesh_enabled,
        "internetUp": str((cs.doc("internetConnection") or {}).get("status") or "").lower() == "up",
        "topologyPeerCount": len(ext_peers),
        "topologyPeers": topo_peers,
        "untouchedViolations": violations,
        "webguiTouched": webgui_touched,
    }
    return _to_frontend_contract(raw)


def _write_ac1000f(mod, session_key: str, cfg: dict[str, Any], mode: str) -> None:
    st = mod.get_client_state(session_key)
    lock = getattr(mod, "_STATE_LOCK", contextlib.nullcontext())
    with lock:
        if mode == "router_wan":
            st["wan_ipaddr"] = cfg["wanIp"]
            st["wan_netmask"] = cfg["wanMask"]
            st["wan_gateway"] = cfg["wanGateway"]
            st["wan_dns1"] = cfg["wanDns1"]
            st["wan_dns2"] = cfg["wanDns2"]
            _meta_set("sim_ac1000f", session_key, cfg, {
                "wanIp": cfg["wanIp"], "wanMask": cfg["wanMask"], "wanGateway": cfg["wanGateway"],
                "wanDns1": cfg["wanDns1"], "wanDns2": cfg["wanDns2"], "opMode": cfg.get("opMode") or "router",
            })
            return

        st["ESSID"] = cfg["ssid"]
        st["PreSharedKey1"] = cfg["password"]
        st["uiViewIPAddr"] = cfg["lanIp"]
        st["uiViewNetMask"] = cfg["netmask"]
        st["dhcpTypeRadio"] = "1" if cfg["dhcpEnable"] else "0"
        st["StartIp"] = cfg["dhcpStart"]
        st["EndIp"] = cfg["dhcpEnd"]
        st["dhcp_LeaseTime"] = str(cfg["dhcpLease"])
        if cfg.get("hasExplicitDns") or cfg.get("PrimaryDns"):
            st["dnsTypeRadio"] = "1"
            st["PrimaryDns"] = cfg["dns1"]
            st["SecondDns"] = cfg["dns2"]
    _meta_set("sim_ac1000f", session_key, cfg)


def _read_ac1000f(mod, session_key: str) -> dict[str, Any]:
    st = mod.get_client_state(session_key)
    meta = _meta_get("sim_ac1000f", session_key)
    raw = {
        "ssid": st.get("ESSID") or "FPT_Telecom",
        "ssid5g": st.get("ESSID") or "FPT_Telecom",
        "password": st.get("PreSharedKey1") or "12345678",
        "lanIp": st.get("uiViewIPAddr") or "192.168.1.1",
        "netmask": st.get("uiViewNetMask") or "255.255.255.0",
        "dhcpEnable": st.get("dhcpTypeRadio", "1") != "0",
        "dhcpStart": st.get("StartIp") or "192.168.1.2",
        "dhcpEnd": st.get("EndIp") or "192.168.1.254",
        "dhcpLease": str(st.get("dhcp_LeaseTime") or "86400"),
        "dns1": st.get("PrimaryDns") or "192.168.1.1",
        "dns2": st.get("SecondDns") or "8.8.8.8",
        "wanIp": st.get("wan_ipaddr") or "",
        "wanGateway": st.get("wan_gateway") or "",
        "pppoeUser": str(st.get("wan_PPPUsername") or "").strip(),
        "pppoePass": str(st.get("wan_PPPPassword") or "").strip(),
        **meta,
    }
    return _to_frontend_contract(raw)


def _write_ax3000hv2(mod, session_key: str, cfg: dict[str, Any], mode: str) -> None:
    st = mod.get_client_state(session_key)
    lock = getattr(mod, "_STATE_LOCK", contextlib.nullcontext())
    with lock:
        if mode == "router_wan":
            st["wan_ipaddr"] = cfg["wanIp"]
            st["wan_netmask"] = cfg["wanMask"]
            st["wan_gateway"] = cfg["wanGateway"]
            st["wan_dns1"] = cfg["wanDns1"]
            st["wan_dns2"] = cfg["wanDns2"]
            _meta_set("sim_ax3000hv2", session_key, cfg, {
                "wanIp": cfg["wanIp"], "wanMask": cfg["wanMask"], "wanGateway": cfg["wanGateway"],
                "wanDns1": cfg["wanDns1"], "wanDns2": cfg["wanDns2"], "opMode": cfg.get("opMode") or "router",
            })
            return

        def _to_hv2_auth(sec_val: str, existing: str = "") -> str:
            s = _normalize_security(sec_val)
            if s == "Open":
                return "OPEN"
            if s == "WPA3-SAE":
                return "WPA3PSK"
            if s == "WPA2/WPA3-PSK":
                return "WPA2PSKWPA3PSK"
            if str(sec_val or "").strip().upper() in ("WPAPSK", "WPA-PSK"):
                return "WPAPSK"
            if existing in ("WPA2PSK", "WPAPSKWPA2PSK"):
                return existing
            return "WPAPSKWPA2PSK"

        preserve_source_webgui = (mode == "source") and (
            bool(cfg.get("webguiTouched") or cfg.get("requireExplicitMeshMode"))
            or (not cfg.get("hasKtvCustomConfig") and str(cfg.get("ssid") or "") in ("", "FPT Telecom-1691"))
        )
        if not preserve_source_webgui:
            st["ESSID"] = cfg["ssid"]
            st["ESSID_5g"] = cfg["ssid5g"]
            st["PreSharedKey"] = cfg["password"]
            st["PreSharedKey1"] = cfg["password"]
            st["PreSharedKey_5g"] = cfg.get("password5g") or cfg["password"]
            st["WEP_Selection"] = _to_hv2_auth(cfg.get("security2g") or cfg.get("security") or "", str(st.get("WEP_Selection") or ""))
            st["WEP_Selection_5g"] = _to_hv2_auth(cfg.get("security5g") or cfg.get("security") or "", str(st.get("WEP_Selection_5g") or ""))
            st["ESSID_HIDE_Selection"] = "1" if cfg.get("hideSsid2g") else "0"
            st["ESSID_HIDE_Selection_5g"] = "1" if cfg.get("hideSsid5g") else "0"
        if mode != "source":
            st["uiViewIPAddr"] = cfg["lanIp"]
            st["uiViewNetMask"] = cfg["netmask"]
            st["StartIp"] = cfg["dhcpStart"]
            st["PoolSize"] = str(_pool_size(cfg["dhcpStart"], cfg["dhcpEnd"]))
            st["dhcp_LeaseTime"] = str(cfg["dhcpLease"])
            if cfg.get("hasExplicitDns") or cfg.get("PrimaryDns"):
                st["dnsTypeRadio"] = "1"
                st["PrimaryDns"] = cfg["dns1"]
                st["SecondDns"] = cfg["dns2"]

        if not preserve_source_webgui:
            if "meshEnabled" in cfg and cfg["meshEnabled"] is not None:
                st["mesh_active"] = "1" if bool(cfg["meshEnabled"]) else "0"
            elif "mesh_active" not in st:
                st["mesh_active"] = "1"

        if cfg.get("rootMac"):
            st["_mesh_root_mac"] = str(cfg["rootMac"]).lower()
        if cfg.get("rootHostname"):
            st["_mesh_root_hostname"] = str(cfg["rootHostname"])

        # Populate live D3 Mesh Topology agents for mesh_topo.asp
        mesh_enabled = str(st.get("mesh_active", "1")) != "0"
        agents_out = []
        if mesh_enabled and isinstance(cfg.get("meshNodes"), list):
            for sl in cfg["meshNodes"]:
                if not isinstance(sl, dict):
                    continue
                if str(sl.get("role") or "Agent").lower() != "agent":
                    continue
                bh_raw = str(sl.get("backhaul") or "Ethernet").lower()
                is_wifi = ("wi-fi" in bh_raw or "wifi" in bh_raw or "5g" in bh_raw or "wlan" in bh_raw)
                bh_type = "5G" if is_wifi else "Ethernet"
                rssi_val = str(sl.get("rssi", -55)) if is_wifi else "N/A"
                phy_val = str(sl.get("speed_mbps", 2401)) if is_wifi else "N/A"
                ag_clients = [
                    {
                        "devname": str(c.get("name") or "Client"),
                        "mac": str(c.get("mac") or "d8:43:ae:2e:65:45").lower(),
                        "ip": str(c.get("ip") or ""),
                        "medium": "5G" if "5g" in str(c.get("band") or "").lower() else "eth",
                        "rssi": int(c.get("rssi") or 0),
                        "phyrate": str(c.get("rate_mbps") or "1000"),
                        "roamtime": "--",
                        "upstream": "0",
                        "downstream": "31",
                    }
                    for c in (cfg.get("clients") or [])
                    if isinstance(c, dict) and str(c.get("connected_to") or "") == str(sl.get("name") or "")
                ]
                agents_out.append({
                    "Role": "02",
                    "Distance": "1",
                    "Mac": str(sl.get("mac") or "30:60:0a:db:d5:8f").lower(),
                    "IP": str(sl.get("ip") or "192.168.1.100"),
                    "HostName": str(sl.get("name") or sl.get("model") or "AP-AX3000CV2"),
                    "BhType": bh_type,
                    "RSSI": rssi_val,
                    "BhPhyRate": phy_val,
                    "assocTime": str(sl.get("assocTime") or ("00:14:58" if is_wifi else "")),
                    "StaInfo": ag_clients,
                })
        st["_mesh_topo_agents"] = agents_out
        st["_mesh_root_clients"] = [
            {
                "devname": str(c.get("name") or "Client"),
                "mac": str(c.get("mac") or "d8:43:ae:2e:65:45").lower(),
                "ip": str(c.get("ip") or ""),
                "medium": "5G" if "5g" in str(c.get("band") or "").lower() else "eth",
                "rssi": int(c.get("rssi") or 0),
                "phyrate": str(c.get("rate_mbps") or "1000"),
                "roamtime": "--",
                "upstream": "0",
                "downstream": "31",
            }
            for c in (cfg.get("clients") or [])
            if isinstance(c, dict)
        ]
    _meta_set("sim_ax3000hv2", session_key, cfg)


def _read_ax3000hv2(mod, session_key: str) -> dict[str, Any]:
    st = mod.get_client_state(session_key)
    meta = _meta_get("sim_ax3000hv2", session_key)
    start_ip = st.get("StartIp") or "192.168.1.2"
    end_ip = _end_ip_from_pool_size(start_ip, st.get("PoolSize", 100)) or "192.168.1.200"
    sec2g = _normalize_security(st.get("WEP_Selection") or meta.get("security2g") or meta.get("security") or "WPAPSKWPA2PSK")
    sec5g = _normalize_security(st.get("WEP_Selection_5g") or meta.get("security5g") or sec2g)
    agents = st.get("_mesh_topo_agents") or []
    topo_peers = [str(a.get("HostName") or a.get("IP") or "Agent") for a in agents if isinstance(a, dict)]
    violations: list[str] = []
    if (st.get("uiViewIPAddr") and st.get("uiViewIPAddr") != "192.168.1.1") or (st.get("uiViewNetMask") and st.get("uiViewNetMask") != "255.255.255.0") or str(st.get("dhcpTypeRadio", "1")) == "0":
        violations.append("Cấu hình LAN / DHCP")
    if st.get("PrimaryDns") == "8.8.8.8" and st.get("SecondDns") == "8.8.4.4":
        violations.append("Cấu hình DNS LAN")
    if str(st.get("ESSID_IOT_Enable", "0")) == "1" or str(st.get("ESSID_IOT", "")).strip() == "FPT IoT":
        violations.append("Cấu hình Wi-Fi IoT")
    if st.get("virServ_list"):
        violations.append("Cấu hình Port Forwarding")
    mesh_saved = (
        bool(st.get("_mesh_setting_saved"))
        or str(st.get("Save_Flag", "0")) == "1"
        or str(st.get("SaveAll_Flag", "0")) == "1"
    )
    webgui_touched = bool(
        mesh_saved
        or st.get("_webgui_touched")
        or any(
            k in st
            for k in (
                "pppUserName", "pppPassword", "Username", "Password",
                "wan_PPPUsername", "saveFlag", "uiViewIPAddr", "StartIp", "PrimaryDns",
            )
        )
    )
    raw = {
        **meta,
        "ssid": st.get("ESSID") or meta.get("ssid") or "FPT Telecom-1691",
        "ssid5g": st.get("ESSID_5g") or st.get("ESSID") or meta.get("ssid5g") or "FPT Telecom-1691",
        "password": st.get("PreSharedKey") or meta.get("password") or "24BA7659",
        "password5g": st.get("PreSharedKey_5g") or st.get("PreSharedKey") or meta.get("password5g") or "24BA7659",
        "security": sec2g,
        "security2g": sec2g,
        "security5g": sec5g,
        "hideSsid2g": str(st.get("ESSID_HIDE_Selection", "0")) == "1",
        "hideSsid5g": str(st.get("ESSID_HIDE_Selection_5g", "0")) == "1",
        "lanIp": st.get("uiViewIPAddr") or meta.get("lanIp") or "192.168.1.1",
        "netmask": st.get("uiViewNetMask") or meta.get("netmask") or "255.255.255.0",
        "dhcpStart": start_ip,
        "dhcpEnd": meta.get("dhcpEnd") or end_ip,
        "dhcpLease": str(st.get("dhcp_LeaseTime") or meta.get("dhcpLease") or "86400"),
        "dns1": st.get("PrimaryDns") or meta.get("dns1") or "192.168.1.1",
        "dns2": st.get("SecondDns") or meta.get("dns2") or "8.8.8.8",
        "wanIp": st.get("wan_ipaddr") or meta.get("wanIp") or "",
        "wanGateway": st.get("wan_gateway") or meta.get("wanGateway") or "",
        "pppoeUser": str(st.get("wan_PPPUsername") or st.get("pppUserName") or st.get("username") or "").strip(),
        "pppoePass": str(st.get("wan_PPPPassword") or st.get("pppPassword") or st.get("password") or "").strip(),
        "meshEnabled": str(st.get("mesh_active", "1")) != "0",
        "topologyPeerCount": len(topo_peers),
        "topologyPeers": topo_peers,
        "untouchedViolations": violations,
        "webguiTouched": webgui_touched,
        "meshWebguiSaved": mesh_saved,
    }
    return _to_frontend_contract(raw)


def _write_ac1000hi(mod, session_key: str, cfg: dict[str, Any], mode: str) -> None:
    kho = mod.kho
    kho.dat_phien_hien_tai(session_key)
    if mode == "router_wan":
        wan = copy.deepcopy(kho.doc("home_wan") or {})
        wan["wan_StaticIPAddr"] = cfg["wanIp"]
        wan["wan_StaticIPSubMask"] = cfg["wanMask"]
        wan["wan_StaticIPGateway"] = cfg["wanGateway"]
        wan["wan_PrimaryDns"] = cfg["wanDns1"]
        wan["wan_SecondaryDns"] = cfg["wanDns2"]
        kho.ghi("home_wan", wan)
        _meta_set("sim_ac1000HI", session_key, cfg, {
            "wanIp": cfg["wanIp"], "wanMask": cfg["wanMask"], "wanGateway": cfg["wanGateway"],
            "wanDns1": cfg["wanDns1"], "wanDns2": cfg["wanDns2"], "opMode": cfg.get("opMode") or "router",
        })
        return

    lan = copy.deepcopy(kho.doc("lan") or {})
    lan["uiViewIPAddr"] = cfg["lanIp"]
    lan["uiViewNetMask"] = cfg["netmask"]
    lan["dhcpTypeRadio"] = "1" if cfg["dhcpEnable"] else "0"
    lan["StartIp"] = cfg["dhcpStart"]
    lan["PoolSize"] = str(_pool_size(cfg["dhcpStart"], cfg["dhcpEnd"]))
    lan["dhcp_LeaseTime"] = str(cfg["dhcpLease"])
    lan["dnsTypeRadio"] = "1"
    lan["PrimaryDns"] = cfg["dns1"]
    lan["SecondDns"] = cfg["dns2"]
    kho.ghi("lan", lan)

    for section, band_ssid, ch_val in (
        ("home_wireless", cfg["ssid"], cfg["channel"]),
        ("home_wireless_5g", cfg["ssid5g"], cfg["channel5g"]),
    ):
        wl = copy.deepcopy(kho.doc(section) or {})
        wl["wlan_APenable"] = "1"
        wl["ESSID"] = band_ssid
        wl["PreSharedKey1"] = cfg["password"]
        wl["CurrentChannel"] = "0" if ch_val == "auto" else ch_val
        wl["WLANChannelBandwidth"] = "1" if "40" in cfg["bandwidth"] or "80" in cfg["bandwidth"] else "0"
        kho.ghi(section, wl)

    if cfg["clients"]:
        leases = [
            {"ten": c.get("name") or "Client", "ip": c.get("ip") or "", "mac": c.get("mac") or "", "ngay": "0", "gio": "23:59:59"}
            for c in cfg["clients"]
        ]
        kho.ghi("dhcp_leases", leases)
    _meta_set("sim_ac1000HI", session_key, cfg)


def _read_ac1000hi(mod, session_key: str) -> dict[str, Any]:
    kho = mod.kho
    kho.dat_phien_hien_tai(session_key)
    meta = _meta_get("sim_ac1000HI", session_key)
    lan = kho.doc("lan") or {}
    w2 = kho.doc("home_wireless") or {}
    w5 = kho.doc("home_wireless_5g") or {}
    wan = kho.doc("home_wan") or {}
    start_ip = lan.get("StartIp") or "192.168.1.2"
    end_ip = _end_ip_from_pool_size(start_ip, lan.get("PoolSize", 100)) or "192.168.1.200"
    raw = {
        "ssid": w2.get("ESSID") or "FPT",
        "ssid5g": w5.get("ESSID") or w2.get("ESSID") or "FPT",
        "password": w2.get("PreSharedKey1") or meta.get("password") or "12345678",
        "lanIp": lan.get("uiViewIPAddr") or "192.168.1.1",
        "netmask": lan.get("uiViewNetMask") or "255.255.255.0",
        "dhcpEnable": lan.get("dhcpTypeRadio", "1") != "0",
        "dhcpStart": start_ip,
        "dhcpEnd": end_ip,
        "dhcpLease": str(lan.get("dhcp_LeaseTime") or "86400"),
        "dns1": lan.get("PrimaryDns") or "192.168.1.1",
        "dns2": lan.get("SecondDns") or "8.8.8.8",
        "wanIp": wan.get("wan_StaticIPAddr") or "",
        "wanGateway": wan.get("wan_StaticIPGateway") or "",
        **meta,
    }
    return _to_frontend_contract(raw)


def _write_ac1000cv2(mod, session_key: str, cfg: dict[str, Any], mode: str) -> None:
    kho = mod.KHO
    kho.bind(session_key)
    if mode == "router_wan":
        wan = copy.deepcopy(kho.doc("wan") or {})
        wan["ip"] = cfg["wanIp"]
        wan["netmask"] = cfg["wanMask"]
        wan["gateway"] = cfg["wanGateway"]
        wan["dns1"] = cfg["wanDns1"]
        wan["dns2"] = cfg["wanDns2"]
        kho.ghi("wan", wan)
        _meta_set("sim_ac1000cv2", session_key, cfg, {
            "wanIp": cfg["wanIp"], "wanMask": cfg["wanMask"], "wanGateway": cfg["wanGateway"],
            "wanDns1": cfg["wanDns1"], "wanDns2": cfg["wanDns2"], "opMode": cfg.get("opMode") or "router",
        })
        return

    kho.ghi("lan", {
        "ip": cfg["lanIp"], "mask": cfg["netmask"],
        "dhcp_enable": "1" if cfg["dhcpEnable"] else "0",
        "dhcp_start": cfg["dhcpStart"], "dhcp_end": cfg["dhcpEnd"],
        "dhcp_lease": str(cfg["dhcpLease"]),
        "dns_overwrite": "1", "dns_primary": cfg["dns1"], "dns_secondary": cfg["dns2"],
    })
    for sect, band_ssid, ch in (("wifi24", cfg["ssid"], cfg["channel"]), ("wifi5", cfg["ssid5g"], cfg["channel5g"])):
        w = copy.deepcopy(kho.doc(sect) or {})
        w["enable"] = "1"
        w["ssid"] = band_ssid
        w["password"] = cfg["password"]
        w["security"] = cfg["security"]
        w["channel"] = ch
        kho.ghi(sect, w)
    _meta_set("sim_ac1000cv2", session_key, cfg)


def _read_ac1000cv2(mod, session_key: str) -> dict[str, Any]:
    kho = mod.KHO
    kho.bind(session_key)
    meta = _meta_get("sim_ac1000cv2", session_key)
    lan = kho.doc("lan") or {}
    w2 = kho.doc("wifi24") or {}
    w5 = kho.doc("wifi5") or {}
    wan = kho.doc("wan") or {}
    raw = {
        "ssid": w2.get("ssid") or "FPT_Telecom_2.4G",
        "ssid5g": w5.get("ssid") or w2.get("ssid") or "FPT_Telecom_5G",
        "password": w2.get("password") or "12345678",
        "security": _normalize_security(w2.get("security")),
        "channel": w2.get("channel") or "auto",
        "lanIp": lan.get("ip") or "192.168.10.1",
        "netmask": lan.get("mask") or "255.255.255.0",
        "dhcpEnable": lan.get("dhcp_enable", "1") != "0",
        "dhcpStart": lan.get("dhcp_start") or "192.168.10.2",
        "dhcpEnd": lan.get("dhcp_end") or "192.168.10.254",
        "dhcpLease": str(lan.get("dhcp_lease") or "86400"),
        "dns1": lan.get("dns_primary") or lan.get("ip") or "192.168.10.1",
        "dns2": lan.get("dns_secondary") or "8.8.8.8",
        "wanIp": wan.get("ip") or "",
        "wanGateway": wan.get("gateway") or "",
        **meta,
    }
    return _to_frontend_contract(raw)


def _write_ax1800gz(mod, session_key: str, cfg: dict[str, Any], mode: str) -> None:
    kho = mod.KHO
    kho.bind(session_key)
    if mode == "router_wan":
        wans = copy.deepcopy(kho.doc("wan_instances") or [{}])
        if not isinstance(wans, list) or not wans:
            wans = [{}]
        wans[0].update({
            "IPAddress": cfg["wanIp"], "SubnetMask": cfg["wanMask"],
            "GateWay": cfg["wanGateway"], "DNS1": cfg["wanDns1"], "DNS2": cfg["wanDns2"],
            "TransType": "DHCP", "wantype": "dhcp", "mode": "route",
        })
        kho.ghi("wan_instances", wans)
        _meta_set("sim_ax1800gz", session_key, cfg, {
            "wanIp": cfg["wanIp"], "wanMask": cfg["wanMask"], "wanGateway": cfg["wanGateway"],
            "wanDns1": cfg["wanDns1"], "wanDns2": cfg["wanDns2"], "opMode": cfg.get("opMode") or "router",
        })
        return

    kho.ghi("lan", {
        "ip": cfg["lanIp"], "mask": cfg["netmask"],
        "dhcp_enable": "1" if cfg["dhcpEnable"] else "0",
        "dhcp_start": cfg["dhcpStart"], "dhcp_end": cfg["dhcpEnd"],
        "lease_time": str(cfg["dhcpLease"]),
        "dns_source": "1", "dns1": cfg["dns1"], "dns2": cfg["dns2"],
    })
    sec_fields = _zte_sec_tuple(cfg["security"])
    sec5_fields = _zte_sec_tuple(cfg.get("security5g") or cfg["security"])
    for sect, band_ssid, ch in (("wlan24", cfg["ssid"], cfg["channel"]), ("wlan5", cfg["ssid5g"], cfg["channel5g"])):
        w = copy.deepcopy(kho.doc(sect) or {})
        s_fields = sec5_fields if sect == "wlan5" else sec_fields
        w["enable"] = "1"
        w["ssid"] = band_ssid
        w["password"] = cfg.get("password5g") if (sect == "wlan5" and cfg.get("password5g")) else cfg["password"]
        w["security"] = cfg.get("security5g") if (sect == "wlan5" and cfg.get("security5g")) else cfg["security"]
        w["beacon_type"] = s_fields["BeaconType"]
        w["auth_11i"] = s_fields["11iAuthMode"]
        w["encrypt_11i"] = s_fields["11iEncryptType"]
        w["channel"] = ch
        w["bandwidth"] = cfg["bandwidth"]
        kho.ghi(sect, w)

    # EasyMesh Topology for AX1800GZ
    em_enabled = True if cfg.get("meshEnabled") is None else bool(cfg.get("meshEnabled"))
    slaves_raw = [] if not em_enabled else [
        sl for sl in (cfg.get("meshNodes") or [])
        if isinstance(sl, dict) and str(sl.get("role") or "").strip().lower() != "router"
    ]
    slave_entries = []
    for idx, sl in enumerate(slaves_raw, start=1):
        sl_name = str(sl.get("name") or "AX3000CV2")
        dev_name = "AX3000CV2" if "AX3000C" in str(sl.get("model") or sl_name).upper() else str(sl.get("model") or sl_name)
        sl_ip = str(sl.get("ip") or sl.get("lanIp") or "192.168.1.200")
        sl_mac = str(sl.get("mac") or f"5C:1A:6F:C3:A2:{0x60 + idx:02X}")
        sl_access = "ETH"
        bh = str(sl.get("backhaul") or "Ethernet")
        if "wi-fi" in bh.lower() or "wifi" in bh.lower():
            sl_access = "2" if "5g" in bh.lower() else "1"
        slave_entries.append({
            "instID": f"MESH.SLAVE{idx}",
            "DeviceName": dev_name,
            "SoftwareVer": "0.5.3",
            "MacAddr": sl_mac,
            "IpAddr": sl_ip,
            "AccessType": sl_access,
            "LinkSpeed": str(int(sl.get("speed_mbps") or 1000)),
            "BhStaDataUpBpsRate": "0",
            "BhStaDataDownBpsRate": "0",
            "BhStaRssi": "0",
            "AffStaNum": "0"
        })
    master_entry = {
        "instID": "MESH.CONTROLLER",
        "DeviceName": "ZTE:F6600",
        "SoftwareVer": "V9.0.11P2N15B",
        "MacAddr": cfg.get("mac") or "94:87:e0:66:00:18",
        "IpAddr": cfg.get("lanIp") or "192.168.1.1",
        "AccessType": "Connecting",
        "AffStaNum": "0",
        "LinkSpeed": "0"
    }
    topo_data = {
        "master": master_entry,
        "slave": slave_entries,
        "ad": {"MGET_INST_NUM": 0}
    }
    kho.ghi("topo_lua", topo_data)
    _meta_set("sim_ax1800gz", session_key, cfg)


def _read_ax1800gz(mod, session_key: str) -> dict[str, Any]:
    kho = mod.KHO
    kho.bind(session_key)
    meta = _meta_get("sim_ax1800gz", session_key)
    lan = kho.doc("lan") or {}
    w2 = kho.doc("wlan24") or {}
    w5 = kho.doc("wlan5") or {}
    wans = kho.doc("wan_instances") or []
    w0 = wans[0] if isinstance(wans, list) and wans else {}
    topo = kho.doc("topo_lua") or {}
    slaves = topo.get("slave") or []
    topo_peers = [str(s.get("DeviceName") or s.get("IpAddr") or "Agent") for s in slaves if isinstance(s, dict)]
    violations: list[str] = []
    if (lan.get("ip") and lan.get("ip") != "192.168.1.1") or (lan.get("mask") and lan.get("mask") != "255.255.255.0") or str(lan.get("dhcp_enable", "1")) == "0":
        violations.append("Cấu hình LAN / DHCP")
    if lan.get("dns1") == "8.8.8.8" or lan.get("dns2") == "8.8.4.4":
        violations.append("Cấu hình DNS LAN")
    raw = {
        **(meta or {}),
        "ssid": w2.get("ssid") or "FPT_AX1800GZ_2.4G",
        "ssid5g": w5.get("ssid") or w2.get("ssid") or "FPT_AX1800GZ_5G",
        "password": w2.get("password") or "12345678",
        "password5g": w5.get("password") or w2.get("password") or "12345678",
        "security": _normalize_security(w2.get("security")),
        "security2g": _normalize_security(w2.get("security")),
        "security5g": _normalize_security(w5.get("security") or w2.get("security")),
        "channel": w2.get("channel") or "auto",
        "bandwidth": w5.get("bandwidth") or w2.get("bandwidth") or "80MHz",
        "lanIp": lan.get("ip") or "192.168.1.1",
        "netmask": lan.get("mask") or "255.255.255.0",
        "dhcpEnable": lan.get("dhcp_enable", "1") != "0",
        "dhcpStart": lan.get("dhcp_start") or "192.168.1.2",
        "dhcpEnd": lan.get("dhcp_end") or "192.168.1.254",
        "dhcpLease": str(lan.get("lease_time") or "86400"),
        "dns1": lan.get("dns1") or "192.168.1.1",
        "dns2": lan.get("dns2") or "0.0.0.0",
        "wanIp": w0.get("IPAddress") or "",
        "wanGateway": w0.get("GateWay") or "",
        "pppoeUser": str(w0.get("UserName") or w0.get("username") or "").strip(),
        "pppoePass": str(w0.get("Password") or w0.get("password") or "").strip(),
        "wanNat": str(w0.get("IsNAT") if w0.get("IsNAT") is not None else "1"),
        "wanVlan": str(w0.get("VlanEnable") if w0.get("VlanEnable") is not None else "0"),
        "topologyPeerCount": len(topo_peers),
        "topologyPeers": topo_peers,
        "untouchedViolations": violations,
    }
    _meta_set("sim_ax1800gz", session_key, raw)
    return _to_frontend_contract(raw)


def _write_vigor2927(mod, session_key: str, cfg: dict[str, Any], mode: str) -> None:
    cs = mod.config_store
    cs.dat_nguoi_dung_hien_tai(session_key)
    if mode == "router_wan":
        # Router A -> Router B in Router mode: ONLY provision WAN1, never touch LAN or Wi-Fi!
        cs.dat("extra:/cgi-bin/v2x00.cgi:2031", "fields", {
            "wanIdx": "WAN1",
            "enIp": "1",
            "ipMode": "static" if cfg["wanIp"] else "dhcp",
            "ip": cfg["wanIp"],
            "mask": cfg["wanMask"],
            "gw": cfg["wanGateway"],
            "dns1": cfg["wanDns1"],
            "dns2": cfg["wanDns2"],
            "macClone": "",
        })
        _meta_set("sim_vigor2927", session_key, cfg, {
            "wanIp": cfg["wanIp"], "wanMask": cfg["wanMask"], "wanGateway": cfg["wanGateway"],
            "wanDns1": cfg["wanDns1"], "wanDns2": cfg["wanDns2"], "opMode": cfg.get("opMode") or "router",
        })
        return

    # AP/Bridge/Source mode on Vigor2927: update LAN1, DHCP Pool, DNS, and Dual-Band WLAN
    ary_ip = list(cs.lay("doc/ENET.SHT", "aryLanIp") or ["192.168.1.1"])
    ary_ip[0] = cfg["lanIp"]
    cs.dat("doc/ENET.SHT", "aryLanIp", ary_ip)
    ary_msk = list(cs.lay("doc/ENET.SHT", "aryLanMsk") or ["255.255.255.0"])
    ary_msk[0] = cfg["netmask"]
    cs.dat("doc/ENET.SHT", "aryLanMsk", ary_msk)
    ary_als = list(cs.lay("doc/enet1.htm", "aryLanAlsIp") or ["192.168.1.1"])
    ary_als[0] = cfg["lanIp"]
    cs.dat("doc/enet1.htm", "aryLanAlsIp", ary_als)
    ary_dhcp = list(cs.lay("doc/enet1.htm", "aryLanDhcp") or [1])
    ary_dhcp[0] = 1 if cfg["dhcpEnable"] else 0
    cs.dat("doc/enet1.htm", "aryLanDhcp", ary_dhcp)

    cs.dat("doc/ENET.SHT", "sLanIp", cfg["lanIp"])
    cs.dat("doc/ENET.SHT", "sLanMask", cfg["netmask"])
    cs.dat("doc/ENET.SHT", "sDHCP", "1" if cfg["dhcpEnable"] else "0")
    cs.dat("doc/ENET.SHT", "sDHCPStIP", cfg["dhcpStart"])
    cs.dat("doc/ENET.SHT", "iDHCPNo", str(_pool_size(cfg["dhcpStart"], cfg["dhcpEnd"])))
    cs.dat("doc/ENET.SHT", "sDHCPGwIP", cfg.get("gatewayIp") or cfg["lanIp"])
    cs.dat("doc/ENET.SHT", "sDHCPLsTime", str(cfg["dhcpLease"]))
    cs.dat("doc/ENET.SHT", "sDNSPri", cfg["dns1"])
    cs.dat("doc/ENET.SHT", "sDNSSnd", cfg["dns2"])

    for key_wl, s_val, ch_val in (
        ("extra:/cgi-bin/dualwl.cgi:0", cfg["ssid5g"], cfg["channel5g"]),
        ("extra:/cgi-bin/v2x00.cgi:2047", cfg["ssid"], cfg["channel"]),
    ):
        existing_wl = dict(cs.lay(key_wl, "fields") or {})
        existing_wl.update({"enWlan": "1", "ssid1": s_val, "channel": "0" if ch_val == "auto" else ch_val})
        cs.dat(key_wl, "fields", existing_wl)
    sec_norm = _normalize_security(cfg["security"])
    if sec_norm == "WPA3-SAE":
        sec_mode = "WPA3_SAE"
    elif "WPA3" in sec_norm:
        sec_mode = "WPA2_WPA3"
    elif sec_norm == "Open":
        sec_mode = "Disable"
    else:
        sec_mode = "WPA2_PSK"
    cs.dat("extra:/cgi-bin/dualwl.cgi:2", "fields", {
        "secMode": sec_mode, "encMode": "AES", "psk": cfg["password"],
    })
    _meta_set("sim_vigor2927", session_key, cfg)


def _read_vigor2927(mod, session_key: str) -> dict[str, Any]:
    cs = mod.config_store
    cs.dat_nguoi_dung_hien_tai(session_key)
    meta = _meta_get("sim_vigor2927", session_key)
    ary_ip = cs.lay("doc/ENET.SHT", "aryLanIp") or ["192.168.1.1"]
    lan_ip = cs.lay("doc/ENET.SHT", "sLanIp") or (ary_ip[0] if ary_ip else "192.168.1.1")
    ary_msk = cs.lay("doc/ENET.SHT", "aryLanMsk") or ["255.255.255.0"]
    netmask = cs.lay("doc/ENET.SHT", "sLanMask") or (ary_msk[0] if ary_msk else "255.255.255.0")
    start_ip = cs.lay("doc/ENET.SHT", "sDHCPStIP") or f"{'.'.join(str(lan_ip).split('.')[:3])}.10"
    pool_no = cs.lay("doc/ENET.SHT", "iDHCPNo") or "100"
    end_ip = _end_ip_from_pool_size(start_ip, pool_no) or f"{'.'.join(str(lan_ip).split('.')[:3])}.200"
    wan_2031 = cs.lay("extra:/cgi-bin/v2x00.cgi:2031", "fields") or {}
    wl5 = cs.lay("extra:/cgi-bin/dualwl.cgi:0", "fields") or {}
    wl2 = cs.lay("extra:/cgi-bin/v2x00.cgi:2047", "fields") or {}
    wl_sec = cs.lay("extra:/cgi-bin/dualwl.cgi:2", "fields") or {}
    raw = {
        "ssid": wl2.get("ssid1") or wl5.get("ssid1") or "Vigor2927_WiFi",
        "ssid5g": wl5.get("ssid1") or wl2.get("ssid1") or "Vigor2927_WiFi",
        "password": wl_sec.get("psk") or "12345678",
        "security": _normalize_security(wl_sec.get("secMode") or meta.get("security")),
        "lanIp": lan_ip,
        "netmask": netmask,
        "dhcpEnable": str(cs.lay("doc/ENET.SHT", "sDHCP") or "1") != "0",
        "dhcpStart": start_ip,
        "dhcpEnd": end_ip,
        "dhcpLease": str(cs.lay("doc/ENET.SHT", "sDHCPLsTime") or "86400"),
        "dns1": cs.lay("doc/ENET.SHT", "sDNSPri") or "8.8.8.8",
        "dns2": cs.lay("doc/ENET.SHT", "sDNSSnd") or "8.8.4.4",
        "wanIp": wan_2031.get("ip") or "",
        "wanMask": wan_2031.get("mask") or "",
        "wanGateway": wan_2031.get("gw") or "",
        "wanDns1": wan_2031.get("dns1") or "",
        "wanDns2": wan_2031.get("dns2") or "",
        **meta,
    }
    return _to_frontend_contract(raw)


def _mk_dns_scalar_val(dns_ips: list[str]) -> tuple[int, list[dict[str, Any]]]:
    entries = [
        {"the": [(1, 8, _ip_to_le_u32(d))], "dem": 0, "magic": True}
        for d in dns_ips
        if _is_ipv4(d)
    ]
    return (168, entries)


def _mk_read_tuple_val(entry: Any, default: Any = None) -> Any:
    if isinstance(entry, (tuple, list)) and len(entry) >= 2:
        return entry[1]
    return default


def _write_mikrotik(mod, session_key: str, cfg: dict[str, Any], mode: str) -> None:
    k_bare = session_key.replace("cookie:ktv_client_id:", "")
    target_keys = (k_bare, f"cookie:ktv_client_id:{k_bare}") if k_bare else (session_key,)
    for sk in target_keys:
        kho = mod._kho_cua_ktv(sk)
        if mode == "router_wan":
            # Router A -> MikroTik hEX S in Router mode: ONLY provision WAN (ether1, row 1) + upstream DNS!
            if _is_ipv4(cfg["wanIp"]):
                w_mask = cfg["wanMask"] if _is_ipv4(cfg["wanMask"]) else "255.255.255.0"
                w_net = str(_ip_network(cfg["wanIp"], w_mask).network_address)
                kho.sua_dong((20, 1), 1, {
                    1: (8, _ip_to_le_u32(cfg["wanIp"])),
                    2: (8, _ip_to_le_u32(w_net)),
                    3: (8, _ip_to_le_u32(w_mask)),
                })
            dns_ips = [d for d in (cfg["wanDns1"], cfg["wanDns2"]) if _is_ipv4(d)]
            if dns_ips:
                kho.dat_scalar((14, 2), {10: _mk_dns_scalar_val(dns_ips)})
            kho.luu()
            _meta_set("sim_mikrotik_hexs", sk, cfg, {
                "wanIp": cfg["wanIp"], "wanMask": cfg["wanMask"], "wanGateway": cfg["wanGateway"],
                "wanDns1": cfg["wanDns1"], "wanDns2": cfg["wanDns2"], "opMode": cfg.get("opMode") or "router",
            })
            continue

        # Bridge/AP or Router source mode: update bridge-LAN (row 2), DHCP pool (84,2), DHCP network (23,2), DNS (14,2)
        net_addr = str(_ip_network(cfg["lanIp"], cfg["netmask"]).network_address)
        kho.sua_dong((20, 1), 2, {
            1: (8, _ip_to_le_u32(cfg["lanIp"])),
            2: (8, _ip_to_le_u32(net_addr)),
            3: (8, _ip_to_le_u32(cfg["netmask"])),
        })
        if _is_ipv4(cfg["dhcpStart"]) and _is_ipv4(cfg["dhcpEnd"]):
            kho.sua_dong((84, 2), 1, {
                0xB: (136, [_ip_to_le_u32(cfg["dhcpStart"]), _ip_to_le_u32(cfg["dhcpEnd"])]),
            })
        dns_ips = [d for d in (cfg["dns1"], cfg["dns2"]) if _is_ipv4(d)]
        dns_list = [_ip_to_le_u32(d) for d in dns_ips]
        kho.sua_dong((23, 2), 1, {
            1: (8, _ip_to_le_u32(net_addr)),
            2: (8, _ip_to_le_u32(cfg["netmask"])),
            3: (136, [_ip_to_le_u32(cfg.get("gatewayIp") or cfg["lanIp"])]),
            4: (136, dns_list or [_ip_to_le_u32("8.8.8.8"), _ip_to_le_u32("8.8.4.4")]),
        })
        if dns_ips:
            kho.dat_scalar((14, 2), {10: _mk_dns_scalar_val(dns_ips)})
        kho.luu()
        _meta_set("sim_mikrotik_hexs", sk, cfg, {
            **cfg,
            "lanIp": cfg["lanIp"],
            "netmask": cfg["netmask"],
            "dhcpStart": cfg["dhcpStart"],
            "dhcpEnd": cfg["dhcpEnd"],
            "dns1": cfg["dns1"],
            "dns2": cfg["dns2"],
        })


def _read_mikrotik(mod, session_key: str) -> dict[str, Any]:
    k_bare = session_key.replace("cookie:ktv_client_id:", "")
    kho = mod._kho_cua_ktv(k_bare)
    if not getattr(kho, "bang", {}).get((20, 1)):
        kho_c = mod._kho_cua_ktv(f"cookie:ktv_client_id:{k_bare}")
        if getattr(kho_c, "bang", {}).get((20, 1)):
            kho = kho_c
    meta = _meta_get("sim_mikrotik_hexs", k_bare) or _meta_get("sim_mikrotik_hexs", session_key)
    addr_bang = kho.bang.get((20, 1), {})
    wan_row = addr_bang.get(1, {})
    lan_row = addr_bang.get(2, {})
    pool_row = kho.bang.get((84, 2), {}).get(1, {})
    dns_sc = kho.scalar.get((14, 2), {})

    lan_ip_raw = _mk_read_tuple_val(lan_row.get(1))
    mask_raw = _mk_read_tuple_val(lan_row.get(3))
    lan_ip = _le_u32_to_ip(lan_ip_raw) if isinstance(lan_ip_raw, int) else (meta.get("lanIp") or "192.168.1.1")
    netmask = _le_u32_to_ip(mask_raw) if isinstance(mask_raw, int) else (meta.get("netmask") or "255.255.255.0")

    pool_range = _mk_read_tuple_val(pool_row.get(0xB), [])
    dhcp_start = _le_u32_to_ip(pool_range[0]) if len(pool_range) > 0 else (meta.get("dhcpStart") or "192.168.1.10")
    dhcp_end = _le_u32_to_ip(pool_range[1]) if len(pool_range) > 1 else (meta.get("dhcpEnd") or "192.168.1.254")

    dns_entries = _mk_read_tuple_val(dns_sc.get(10), [])
    dns_ips = []
    for entry in (dns_entries or []):
        for tag_id, _k, val in (entry.get("the") or []):
            if tag_id == 1 and isinstance(val, int):
                dns_ips.append(_le_u32_to_ip(val))
    dns1 = dns_ips[0] if len(dns_ips) > 0 else (meta.get("dns1") or "8.8.8.8")
    dns2 = dns_ips[1] if len(dns_ips) > 1 else (meta.get("dns2") or "8.8.4.4")

    wan_raw = _mk_read_tuple_val(wan_row.get(1))
    wan_ip = _le_u32_to_ip(wan_raw) if isinstance(wan_raw, int) else (meta.get("wanIp") or "10.253.254.10")

    raw = {
        "ssid": meta.get("ssid") or "MikroTik-Router",
        "ssid5g": meta.get("ssid5g") or "MikroTik-Router",
        "password": meta.get("password") or "12345678",
        "lanIp": lan_ip,
        "netmask": netmask,
        "dhcpStart": dhcp_start,
        "dhcpEnd": dhcp_end,
        "dns1": dns1,
        "dns2": dns2,
        "wanIp": wan_ip,
        **meta,
    }
    return _to_frontend_contract(raw)


_ADAPTER_TABLE = {
    "sim_be12000": (_write_be12000, _read_be12000),
    "sim_be15000": (_write_be15000, _read_be15000),
    "sim_ax3000s": (_write_ax3000s, _read_ax3000s),
    "sim_ax3000gzv3": (_write_ax3000gzv3, _read_ax3000gzv3),
    "sim_ax3000gz": (_write_ax3000gz, _read_ax3000gz),
    "sim_ax3000gz_v2": (
        lambda m, s, c, mode: _write_zte_xml("sim_ax3000gz_v2", m, s, c, mode),
        lambda m, s: _read_zte_xml("sim_ax3000gz_v2", m, s),
    ),
    "sim_ac1000z": (
        lambda m, s, c, mode: _write_zte_xml("sim_ac1000z", m, s, c, mode),
        lambda m, s: _read_zte_xml("sim_ac1000z", m, s),
    ),
    "sim_ax3000c": (_write_ax3000c, _read_ax3000c),
    "sim_be6500c": (
        lambda m, s, c, mode: _write_prplos_be6500("sim_be6500c", m, s, c, mode),
        lambda m, s: _read_prplos_be6500("sim_be6500c", m, s),
    ),
    "sim_ONT_be6500c": (
        lambda m, s, c, mode: _write_prplos_be6500("sim_ONT_be6500c", m, s, c, mode),
        lambda m, s: _read_prplos_be6500("sim_ONT_be6500c", m, s),
    ),
    "sim_ac1000f": (_write_ac1000f, _read_ac1000f),
    "sim_ax3000hv2": (_write_ax3000hv2, _read_ax3000hv2),
    "sim_ac1000HI": (_write_ac1000hi, _read_ac1000hi),
    "sim_ac1000cv2": (_write_ac1000cv2, _read_ac1000cv2),
    "sim_ax1800gz": (_write_ax1800gz, _read_ax1800gz),
    "sim_ax3000s_ap": (_write_ax3000s_ap, _read_ax3000s_ap),
    "sim_vigor2927": (_write_vigor2927, _read_vigor2927),
    "sim_mikrotik_hexs": (_write_mikrotik, _read_mikrotik),
}


def write_node_backend_config(
    sim_id: str,
    session_key: str,
    raw_cfg: dict[str, Any],
    mode: str = "ap_mesh",
) -> dict[str, Any]:
    """Persist configuration into the specific simulator's per-node Python store."""
    entry = _ADAPTER_TABLE.get(sim_id)
    if not entry:
        raise ValueError(f"Unsupported sim_id: {sim_id!r}")
    mod = _get_sim_module(sim_id)
    if mod is None:
        raise RuntimeError(f"Simulator module not loaded for {sim_id!r}")
    norm = normalize_cfg(raw_cfg)
    if raw_cfg.get("_preserveSourceWebgui"):
        norm["_preserveSourceWebgui"] = True
    writer, _ = entry
    with _ktv_lock_for(session_key):
        writer(mod, session_key, norm, mode)
    return _to_frontend_contract(norm)


def read_node_backend_config(
    sim_id: str,
    session_key: str,
    fallback_cfg: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Read live normalized configuration from a simulator's per-node Python store."""
    entry = _ADAPTER_TABLE.get(sim_id)
    if not entry:
        return _to_frontend_contract(fallback_cfg)
    mod = _get_sim_module(sim_id)
    if mod is None:
        return _to_frontend_contract(fallback_cfg)
    _, reader = entry
    with _ktv_lock_for(session_key):
        return reader(mod, session_key)


def reset_node_backend(sim_id: str, session_key: str) -> None:
    """Reset one per-node simulator store back to factory defaults."""
    with _ktv_lock_for(session_key):
        with _META_LOCK:
            _NODE_META.pop((sim_id, session_key), None)
        mod = _get_sim_module(sim_id)
        if mod is None:
            return
        try:
            if sim_id == "sim_be12000":
                with mod._SIM_LOCK:
                    sim = mod._USER_SIMS.pop(session_key, None)
                    if sim and "store" in sim:
                        sim["store"].khoi_phuc_xuat_xuong()
            elif sim_id == "sim_be15000":
                import mesh_zte_engine
                mesh_zte_engine.reset_lab(session_id=session_key)
            elif sim_id in ("sim_ax3000s", "sim_ax3000gz"):
                mod.reset_client_state(session_key)
            elif sim_id == "sim_ax3000gzv3":
                if hasattr(mod, "_cs") and hasattr(mod._cs, "reset_user_store"):
                    mod._cs.reset_user_store(session_key)
            elif sim_id in ("sim_ax3000gz_v2", "sim_ac1000z", "sim_ax3000s_ap"):
                cs_mod = sys.modules[mod.STORE.__module__]
                if hasattr(cs_mod, "reset_user_store"):
                    cs_mod.reset_user_store(session_key)
                else:
                    cs_mod.bind_user(session_key)
                    cs_mod.get_user_store(session_key).reset()
            elif sim_id == "sim_ax3000c":
                kho_mod = _get_ax3000c_kho_mod()
                kho_mod._kho_cua_ktv(session_key).dat_lai() if hasattr(kho_mod._kho_cua_ktv(session_key), "dat_lai") else kho_mod._kho_cua_ktv(session_key).xoa_sach()
            elif sim_id in ("sim_be6500c", "sim_ONT_be6500c"):
                cs = _prplos_cs_module(sim_id, mod)
                cs.dat_nguoi_dung_hien_tai(session_key)
                cs.dat_lai_factory()
            elif sim_id in ("sim_ac1000f", "sim_ax3000hv2"):
                lock = getattr(mod, "_STATE_LOCK", contextlib.nullcontext())
                with lock:
                    if hasattr(mod, "_USER_STATES"):
                        mod._USER_STATES.pop(session_key, None)
                    if hasattr(mod, "USER_STATES"):
                        mod.USER_STATES.pop(session_key, None)
            elif sim_id == "sim_ac1000HI":
                mod.kho.dat_phien_hien_tai(session_key)
                mod.kho.dat_lai_factory()
            elif sim_id in ("sim_ac1000cv2", "sim_ax1800gz"):
                if hasattr(mod.KHO, "xoa_phien"):
                    mod.KHO.xoa_phien(session_key)
                else:
                    mod.KHO.bind(session_key)
                    mod.KHO.dat_lai()
            elif sim_id == "sim_vigor2927":
                mod.config_store.dat_lai_factory(session_key)
            elif sim_id == "sim_mikrotik_hexs":
                mod._kho_cua_ktv(session_key).xoa_sach()
        except Exception:
            pass


# ---------------------------------------------------------------------------
# Graph / Topology Propagation (Gateway/Controller -> AP/Router B)
# ---------------------------------------------------------------------------

def _root_priority(
    node: dict[str, Any],
    source_node_id: str | None,
    order_idx: int,
    has_wan_uplink: bool = False,
) -> tuple:
    cat = str(node.get("category") or "").lower()
    role = str(node.get("role") or "").lower()
    fw = node.get("firmwareConfig") if isinstance(node.get("firmwareConfig"), dict) else {}
    sim_id = str(node.get("simId") or "").strip()
    op_mode = str(node.get("opMode") or fw.get("opMode") or "").lower()
    mesh_role = str(node.get("meshRole") or fw.get("meshRole") or "").lower()

    score = 0
    if cat in ("infra", "core") or role == "core":
        score -= 300
    if node.get("hasInternet") or node.get("isGateway"):
        score += 100
    if has_wan_uplink and sim_id == "sim_ax3000c":
        score += 60
    if cat == "gateway":
        score += 70
    elif cat == "router":
        score += 45
    elif cat == "ap":
        score += 15
    elif cat == "switch":
        score += 5
    elif cat == "client":
        score -= 200

    if op_mode in ("ap", "agent", "bridge", "repeater", "mesh_agent") or mesh_role in ("agent", "ap", "bridge"):
        score -= 80
    elif op_mode in ("router", "gateway") or mesh_role == "controller":
        score += 30
    elif sim_id in GATEWAY_DEFAULT_SIM_IDS and cat != "ap":
        score += 20

    if source_node_id and node.get("id") == source_node_id and cat not in ("client", "infra", "core") and role != "core" and op_mode not in ("ap", "agent", "bridge"):
        score += 12
    return (score, -order_idx)


def _node_has_wan_uplink(
    nid: str,
    node_map: dict[str, dict[str, Any]],
    adj: dict[str, list[tuple[str, dict[str, Any]]]],
) -> bool:
    """Return True if node `nid` has its WAN port wired to an upstream OLT/core/gateway/router."""
    for peer_id, ln in adj.get(nid, []):
        peer = node_map.get(peer_id) or {}
        p_cat = str(peer.get("category") or "").lower()
        p_role = str(peer.get("role") or "").lower()
        if p_cat not in ("infra", "core", "gateway", "router") and p_role != "core":
            continue
        l_src = str(ln.get("srcId") or ln.get("fromNodeId") or ln.get("source") or "")
        my_port = str(ln.get("srcPort") or ln.get("fromPort") or "") if l_src == nid else str(ln.get("tgtPort") or ln.get("toPort") or "")
        if "WAN" in my_port.upper():
            return True
    return False


def _edge_info(link: dict[str, Any]) -> tuple[str, str, dict[str, Any]] | None:
    u = link.get("fromNodeId") or link.get("srcId") or link.get("a") or link.get("source")
    v = link.get("toNodeId") or link.get("tgtId") or link.get("b") or link.get("target")
    if not (u and v):
        return None
    if link.get("status") == "down":
        return None
    return str(u), str(v), link


def sync_all_nodes_backend(
    base_ktv_id: str,
    nodes: list[dict[str, Any]],
    links: list[dict[str, Any]],
    source_node_id: str | None = None,
    prefer_backend_source: bool = False,
    sync_seq: int | None = None,
) -> dict[str, Any]:
    """Thread-safe entrypoint serializing per-workspace sync and rejecting stale sequence numbers."""
    safe_ktv = sanitize_base_ktv_id(base_ktv_id)
    with _ktv_lock_for(safe_ktv):
        if sync_seq is not None:
            try:
                seq_val = int(sync_seq)
            except (TypeError, ValueError):
                seq_val = None
            if seq_val is not None:
                now = time.monotonic()
                with _META_LOCK:
                    ts = _LAST_SYNC_SEQ_TS.get(safe_ktv)
                    if ts is not None and (now - ts) > _LAST_SYNC_SEQ_TTL_SEC:
                        _LAST_SYNC_SEQ.pop(safe_ktv, None)
                        _LAST_SYNC_SEQ_TS.pop(safe_ktv, None)
                    prev_seq = _LAST_SYNC_SEQ.get(safe_ktv, -1)
                    if seq_val < prev_seq:
                        return {
                            "status": "stale_ignored",
                            "synced_count": 0,
                            "sync_modes": {},
                            "node_configs": {},
                        }
                    if safe_ktv not in _LAST_SYNC_SEQ:
                        _prune_sync_seq_unlocked(now)
                    _LAST_SYNC_SEQ[safe_ktv] = seq_val
                    _LAST_SYNC_SEQ.move_to_end(safe_ktv)
                    _LAST_SYNC_SEQ_TS[safe_ktv] = now
        return _sync_all_nodes_backend_impl(
            base_ktv_id,
            nodes,
            links,
            source_node_id=source_node_id,
            prefer_backend_source=prefer_backend_source,
        )


def _sync_all_nodes_backend_impl(
    base_ktv_id: str,
    nodes: list[dict[str, Any]],
    links: list[dict[str, Any]],
    source_node_id: str | None = None,
    prefer_backend_source: bool = False,
) -> dict[str, Any]:
    node_map: dict[str, dict[str, Any]] = {}
    node_order: list[str] = []
    for n in (nodes or []):
        nid = str(n.get("id") or "")
        if not nid or not is_valid_node_id(nid):
            continue
        node_map[nid] = n
        node_order.append(nid)

    adj: dict[str, list[tuple[str, dict[str, Any]]]] = {nid: [] for nid in node_map}
    for ln in (links or []):
        parsed = _edge_info(ln)
        if not parsed:
            continue
        u, v, raw_link = parsed
        if u in node_map and v in node_map:
            n_u, n_v = node_map[u], node_map[v]
            if n_u.get("power", True) is False or n_v.get("power", True) is False:
                continue
            adj[u].append((v, raw_link))
            adj[v].append((u, raw_link))

    visited: set[str] = set()
    node_configs: dict[str, dict[str, Any]] = {}
    sync_modes: dict[str, str] = {}
    synced_count = 0

    for root_candidate in node_order:
        if root_candidate in visited:
            continue
        # Collect connected component via BFS
        comp_ids: list[str] = []
        queue = [root_candidate]
        comp_seen = {root_candidate}
        while queue:
            cur = queue.pop(0)
            comp_ids.append(cur)
            for nxt, _ in adj.get(cur, []):
                if nxt not in comp_seen:
                    comp_seen.add(nxt)
                    queue.append(nxt)
        visited.update(comp_ids)

        if len(comp_ids) == 1:
            nid = comp_ids[0]
            n = node_map[nid]
            sim_id = str(n.get("simId") or "")
            if sim_id in _ADAPTER_TABLE:
                skey = make_node_session_key(base_ktv_id, nid)
                req_explicit = bool(n.get("requireExplicitMeshMode") or (n.get("firmwareConfig") or {}).get("requireExplicitMeshMode"))
                if sim_id == "sim_ax3000c" and req_explicit:
                    ensure_ax3000c_mesh_lesson_agent_default(skey)
                elif sim_id == "sim_ax3000s" and req_explicit:
                    ensure_ax3000s_mesh_lesson_default(skey)
                existing_b = read_node_backend_config(sim_id, skey, n.get("firmwareConfig")) if (req_explicit or sim_id in ("sim_ax3000c", "sim_ax3000hv2", "sim_ax3000s", "sim_ax3000s_ap", "sim_ax3000gzv3", "sim_be12000", "sim_be15000", "sim_ONT_be6500c", "sim_be6500c")) else {}
                is_ont65_preserve = (sim_id == "sim_ONT_be6500c" and not (n.get("firmwareConfig") or {}).get("hasKtvCustomConfig"))
                def _clear_isolated_prplos(sim_name: str, sk: str, base_cfg: dict[str, Any]) -> dict[str, Any]:
                    if sim_name in ("sim_ONT_be6500c", "sim_be6500c") and (
                        base_cfg.get("topologyPeerCount", 0) > 0 or bool(base_cfg.get("internetUp"))
                    ):
                        cfg_iso = dict(base_cfg)
                        cfg_iso["meshNodes"] = []
                        cfg_iso["clients"] = []
                        if sim_name == "sim_be6500c":
                            cfg_iso["internetUp"] = False
                        cfg_iso["_preserveSourceWebgui"] = True
                        return write_node_backend_config(sim_name, sk, cfg_iso, mode="source")
                    return base_cfg

                if (prefer_backend_source and nid == source_node_id) or req_explicit or existing_b.get("webguiTouched") or is_ont65_preserve:
                    base_iso = existing_b or read_node_backend_config(sim_id, skey, n.get("firmwareConfig"))
                    cfg = _clear_isolated_prplos(sim_id, skey, base_iso)
                elif sim_id == "sim_ax3000hv2" and not (n.get("firmwareConfig") or {}).get("hasKtvCustomConfig"):
                    cfg = existing_b or read_node_backend_config(sim_id, skey, n.get("firmwareConfig"))
                elif sim_id == "sim_be6500c" and not (n.get("firmwareConfig") or {}):
                    base_iso = existing_b or read_node_backend_config(sim_id, skey, n.get("firmwareConfig"))
                    cfg = _clear_isolated_prplos(sim_id, skey, base_iso)
                else:
                    fw = dict(n.get("firmwareConfig") or {})
                    if not fw.get("meshRole") and (n.get("meshRole") or str(n.get("category") or "").lower() == "ap"):
                        fw["meshRole"] = n.get("meshRole") or "Agent"
                    if n.get("ip") and not fw.get("lanIp"):
                        fw["lanIp"] = n["ip"]
                    cfg = write_node_backend_config(sim_id, skey, fw, mode="ap_mesh")
                node_configs[nid] = cfg
                sync_modes[nid] = "standalone"
            continue

        # Refresh live backend meshRole for nodes requiring explicit Web GUI Mesh configuration
        for cid in comp_ids:
            cn = node_map[cid]
            csim = str(cn.get("simId") or "")
            req_exp = bool(cn.get("requireExplicitMeshMode") or (cn.get("firmwareConfig") or {}).get("requireExplicitMeshMode"))
            if csim == "sim_ax3000c" and req_exp:
                try:
                    cskey = make_node_session_key(base_ktv_id, cid)
                    ensure_ax3000c_mesh_lesson_agent_default(cskey)
                    cb = read_node_backend_config(csim, cskey)
                    cn["meshRole"] = cb.get("meshRole") or "Agent"
                    if isinstance(cn.get("firmwareConfig"), dict):
                        cn["firmwareConfig"]["meshRole"] = cn["meshRole"]
                        cn["firmwareConfig"]["meshEnabled"] = cb.get("meshEnabled", True)
                except Exception:
                    pass
            elif csim == "sim_ax3000s_ap" and req_exp:
                try:
                    cskey = make_node_session_key(base_ktv_id, cid)
                    cb = read_node_backend_config(csim, cskey)
                    cn["meshRole"] = cb.get("meshRole") or "Agent"
                    if isinstance(cn.get("firmwareConfig"), dict):
                        cn["firmwareConfig"]["meshRole"] = cn["meshRole"]
                        cn["firmwareConfig"]["meshEnabled"] = cb.get("meshEnabled", True)
                        cn["firmwareConfig"]["meshExplicitAgent"] = bool(cb.get("meshExplicitAgent", False))
                        cn["firmwareConfig"]["meshRoleRaw"] = str(cb.get("meshRoleRaw") or "")
                except Exception:
                    pass
            elif csim == "sim_ax3000s" and req_exp:
                try:
                    cskey = make_node_session_key(base_ktv_id, cid)
                    ensure_ax3000s_mesh_lesson_default(cskey)
                except Exception:
                    pass

        # Choose component Root Gateway / Controller
        wan_uplink_ids = {
            cid for cid in comp_ids
            if _node_has_wan_uplink(cid, node_map, adj)
        }
        root_id = max(
            comp_ids,
            key=lambda cid: _root_priority(
                node_map[cid],
                source_node_id,
                node_order.index(cid),
                has_wan_uplink=(cid in wan_uplink_ids),
            ),
        )
        root_node = node_map[root_id]
        root_sim = str(root_node.get("simId") or "")
        root_skey = make_node_session_key(base_ktv_id, root_id)
        root_req_explicit = bool(root_node.get("requireExplicitMeshMode") or (root_node.get("firmwareConfig") or {}).get("requireExplicitMeshMode"))
        b_root_live = read_node_backend_config(root_sim, root_skey, root_node.get("firmwareConfig")) if root_sim in _ADAPTER_TABLE else {}

        is_ont65_root_preserve = (root_sim == "sim_ONT_be6500c" and not (root_node.get("firmwareConfig") or {}).get("hasKtvCustomConfig"))
        is_sap_unlinked_preserve = (
            root_sim == "sim_ax3000s_ap"
            and str(root_node.get("category") or "").lower() == "ap"
            and not (root_node.get("firmwareConfig") or {}).get("hasKtvCustomConfig")
        )
        if (prefer_backend_source and root_id == source_node_id and root_sim in _ADAPTER_TABLE) or root_req_explicit or b_root_live.get("webguiTouched") or is_ont65_root_preserve or is_sap_unlinked_preserve:
            root_cfg = dict(b_root_live)
            if root_sim == "sim_ONT_be6500c":
                root_cfg["_preserveSourceWebgui"] = True
            if is_sap_unlinked_preserve and str(b_root_live.get("meshRoleRaw") or "").strip().lower() == "auto":
                root_cfg["_preserveMeshRoleExchange"] = True
        else:
            raw_root = dict(root_node.get("firmwareConfig") or {})
            if root_node.get("ip") and not raw_root.get("lanIp"):
                raw_root["lanIp"] = root_node["ip"]
            if root_sim == "sim_ax3000c":
                if raw_root.get("lanIp") in ("", "192.168.1.200") and not raw_root.get("hasKtvCustomConfig"):
                    raw_root["lanIp"] = "192.168.100.1"
                    raw_root["dhcpStart"] = "192.168.100.100"
                    raw_root["dhcpEnd"] = "192.168.100.250"
            raw_root.setdefault("meshRole", "Controller")
            if (root_sim in ("sim_ax3000hv2", "sim_ax3000c", "sim_ax3000gzv3", "sim_ONT_be6500c") or (root_sim == "sim_be12000" and (root_req_explicit or b_root_live.get("webguiTouched")))) and "meshEnabled" not in raw_root:
                if "meshEnabled" in b_root_live and b_root_live["meshEnabled"] is not None:
                    raw_root["meshEnabled"] = b_root_live["meshEnabled"]
            root_cfg = normalize_cfg(raw_root)

        root_actual_role = str(root_cfg.get("meshRole") or "Controller")
        root_actual_mesh_enabled = True if root_cfg.get("meshEnabled") is None else bool(root_cfg.get("meshEnabled"))
        root_mesh_enabled = root_actual_mesh_enabled
        if ((root_req_explicit and root_sim in ("sim_ax3000c", "sim_ax3000s")) or root_sim == "sim_ONT_be6500c") and root_actual_role.lower() != "controller":
            root_mesh_enabled = False

        # Build topology & client tables per component before writing stores
        slaves_list: list[dict[str, Any]] = []
        clients_list: list[dict[str, Any]] = []

        # Spanning BFS from root_id
        bfs_queue = [(root_id, None, None)]
        bfs_seen = {root_id}
        parent_of: dict[str, str] = {}
        edge_of: dict[str, dict[str, Any]] = {}
        bfs_order: list[str] = [root_id]
        while bfs_queue:
            cur_id, par_id, ln = bfs_queue.pop(0)
            if par_id is not None:
                parent_of[cur_id] = par_id
                edge_of[cur_id] = ln or {}
                bfs_order.append(cur_id)
            for nxt_id, nxt_link in adj.get(cur_id, []):
                if nxt_id not in bfs_seen:
                    bfs_seen.add(nxt_id)
                    bfs_queue.append((nxt_id, cur_id, nxt_link))

        # Assign per-parent host slot offsets and prepare downstream configs
        slot_by_parent: dict[str, int] = {}
        effective_cfg: dict[str, dict[str, Any]] = {root_id: _to_frontend_contract(root_cfg)}

        for nid in bfs_order[1:]:
            par_id = parent_of[nid]
            if par_id not in effective_cfg:
                continue
            par_cfg = effective_cfg[par_id]
            child_node = node_map[nid]
            child_sim = str(child_node.get("simId") or "")
            child_cat = str(child_node.get("category") or "").lower()
            child_role = str(child_node.get("role") or "").lower()
            if child_cat in ("infra", "core") or child_role == "core":
                continue
            ln = edge_of.get(nid, {})
            slot = slot_by_parent.get(par_id, 0) + 1
            slot_by_parent[par_id] = slot

            is_wifi_link = str(ln.get("cableType") or ln.get("medium") or "").upper() in ("WIFI_MESH", "WIFI")
            backhaul = "Wi-Fi (MLO)" if is_wifi_link else "Ethernet"

            if child_cat == "client":
                cl_ip = _derive_subnet_ip(par_cfg["lanIp"], par_cfg["netmask"], slot + 50, str(child_node.get("ip") or ""))
                clients_list.append({
                    "nodeId": nid,
                    "name": child_node.get("name") or nid,
                    "mac": child_node.get("mac") or f"D8:43:AE:2E:65:{slot:02X}",
                    "ip": cl_ip,
                    "band": "5GHz + 6GHz (MLO)" if is_wifi_link else "LAN Ethernet",
                    "rssi": -42 if is_wifi_link else 0,
                    "rate_mbps": int(ln.get("speedMbps") or (2400 if is_wifi_link else 1000)),
                    "connected_to": node_map[par_id].get("name") or par_id,
                    "parentNodeId": par_id,
                    "lease": par_cfg["dhcpLease"],
                })
                effective_cfg[nid] = {
                    "lanIp": cl_ip, "gatewayIp": par_cfg["lanIp"],
                    "netmask": par_cfg["netmask"], "dns1": par_cfg["dns1"], "dns2": par_cfg["dns2"],
                    "ssid": par_cfg["ssid"], "wanIp": cl_ip, "wanGateway": par_cfg["lanIp"],
                }
                sync_modes[nid] = "client"
                continue

            child_port = ""
            parent_port = ""
            if ln:
                l_src = str(ln.get("srcId") or ln.get("fromNodeId") or ln.get("source") or "")
                if l_src == nid:
                    child_port = str(ln.get("srcPort") or ln.get("fromPort") or "")
                    parent_port = str(ln.get("tgtPort") or ln.get("toPort") or "")
                else:
                    child_port = str(ln.get("tgtPort") or ln.get("toPort") or "")
                    parent_port = str(ln.get("srcPort") or ln.get("fromPort") or "")

            hv2_cv2_pair = (root_sim == "sim_ax3000hv2" and child_sim == "sim_ax3000c" and child_cat == "ap")
            hv2_sap_pair = (root_sim == "sim_ax3000hv2" and child_sim == "sim_ax3000s_ap" and child_cat == "ap")
            cv2_cv2_pair = (root_sim == "sim_ax3000c" and child_sim == "sim_ax3000c" and child_cat == "ap")
            gzv2_cv2_pair = (root_sim == "sim_ax3000gz_v2" and child_sim == "sim_ax3000c" and child_cat == "ap")
            s_cv2_pair = (root_sim == "sim_ax3000s" and child_sim == "sim_ax3000c" and child_cat == "ap")
            s_sap_pair = (root_sim == "sim_ax3000s" and child_sim == "sim_ax3000s_ap" and child_cat == "ap")
            gzv3_cv2_pair = (root_sim == "sim_ax3000gzv3" and child_sim == "sim_ax3000c" and child_cat == "ap")
            ax1800gz_cv2_pair = (root_sim == "sim_ax1800gz" and child_sim == "sim_ax3000c" and child_cat == "ap")
            be12k_be15k_pair = (
                root_sim == "sim_be12000"
                and child_sim == "sim_be15000"
                and child_cat == "ap"
                and (root_req_explicit or bool(b_root_live.get("webguiTouched")))
            )
            ont65_ap65_pair = (
                root_sim == "sim_ONT_be6500c"
                and child_sim == "sim_be6500c"
                and child_cat == "ap"
            )
            is_managed_mesh_pair = hv2_cv2_pair or hv2_sap_pair or cv2_cv2_pair or gzv2_cv2_pair or s_cv2_pair or s_sap_pair or gzv3_cv2_pair or ax1800gz_cv2_pair or be12k_be15k_pair or ont65_ap65_pair
            hv2_wrong_wan_port = (
                (hv2_cv2_pair or hv2_sap_pair)
                and not is_wifi_link
                and "WAN" in child_port.upper()
            )
            cv2_wrong_wan_port = (
                cv2_cv2_pair
                and not is_wifi_link
                and ("WAN" in child_port.upper() or "WAN" in parent_port.upper())
            )
            gzv2_wrong_wan_port = (
                gzv2_cv2_pair
                and not is_wifi_link
                and "WAN" in child_port.upper()
            )
            s_wrong_wan_port = (
                (s_cv2_pair or s_sap_pair)
                and not is_wifi_link
                and "WAN" in child_port.upper()
            )
            gzv3_wrong_wan_port = (
                gzv3_cv2_pair
                and not is_wifi_link
                and "WAN" in child_port.upper()
            )
            ax1800gz_wrong_wan_port = (
                ax1800gz_cv2_pair
                and not is_wifi_link
                and "WAN" in child_port.upper()
            )
            hv2_mesh_off = (root_sim == "sim_ax3000hv2" and not root_mesh_enabled)
            cv2_mesh_off = (root_sim == "sim_ax3000c" and not root_mesh_enabled)
            gzv2_mesh_off = (root_sim == "sim_ax3000gz_v2" and not root_mesh_enabled)
            s_mesh_off = (root_sim == "sim_ax3000s" and not root_mesh_enabled)
            gzv3_mesh_off = (root_sim == "sim_ax3000gzv3" and not root_mesh_enabled)
            ax1800gz_mesh_off = (root_sim == "sim_ax1800gz" and not root_mesh_enabled)
            be12k_wrong_wan_port = (
                be12k_be15k_pair
                and not is_wifi_link
                and ("WAN" in child_port.upper() or "WAN" in parent_port.upper())
            )
            be12k_mesh_off = (be12k_be15k_pair and not root_mesh_enabled)
            ont65_wrong_wan_port = (
                ont65_ap65_pair
                and not is_wifi_link
                and ("WAN" in child_port.upper() or "WAN" in parent_port.upper() or "PON" in parent_port.upper())
            )
            ont65_mesh_off = (ont65_ap65_pair and not root_mesh_enabled)
            child_mesh_off = False
            child_req_exp = False
            child_b_check: dict[str, Any] = {}
            if child_sim in ("sim_ax3000c", "sim_ax3000s_ap", "sim_be6500c"):
                child_req_exp = bool(child_node.get("requireExplicitMeshMode") or (child_node.get("firmwareConfig") or {}).get("requireExplicitMeshMode"))
                child_b_check = read_node_backend_config(child_sim, make_node_session_key(base_ktv_id, nid))
                if child_req_exp or child_b_check.get("webguiTouched"):
                    if not bool(child_b_check.get("meshEnabled", True)) or str(child_b_check.get("meshRole") or "Agent").lower() != "agent":
                        child_mesh_off = True
                    elif child_sim == "sim_ax3000s_ap" and child_req_exp and not bool(child_b_check.get("meshExplicitAgent")):
                        child_mesh_off = True
            child_is_router = False if is_managed_mesh_pair else is_router_mode_node(child_node)

            if child_is_router or child_mesh_off or hv2_wrong_wan_port or cv2_wrong_wan_port or gzv2_wrong_wan_port or s_wrong_wan_port or gzv3_wrong_wan_port or ax1800gz_wrong_wan_port or be12k_wrong_wan_port or ont65_wrong_wan_port or hv2_mesh_off or cv2_mesh_off or gzv2_mesh_off or s_mesh_off or gzv3_mesh_off or ax1800gz_mesh_off or be12k_mesh_off or ont65_mesh_off:
                # Router A -> Router B (Router mode): ONLY provision WAN! Preserve B's own LAN & SSID.
                child_skey = make_node_session_key(base_ktv_id, nid) if child_sim in _ADAPTER_TABLE else ""
                backend_own = read_node_backend_config(child_sim, child_skey) if child_sim in _ADAPTER_TABLE else {}
                fw_own = child_node.get("firmwareConfig") if isinstance(child_node.get("firmwareConfig"), dict) else {}
                has_explicit_fw_lan_wifi = any(
                    bool(fw_own.get(k))
                    for k in ("ssid", "ssid5g", "lanIp", "dhcpStart", "dhcpStartIp", "dhcpEnd", "dhcpEndIp", "wpaKey", "password")
                )
                if prefer_backend_source and child_sim in _ADAPTER_TABLE:
                    b_own = normalize_cfg(backend_own)
                elif has_explicit_fw_lan_wifi:
                    merged_own = dict(backend_own)
                    fw_patch = dict(fw_own)
                    if fw_patch.get("ssid") and not fw_patch.get("ssid5g"):
                        fw_patch["ssid5g"] = fw_patch["ssid"]
                    if fw_patch.get("wpaKey") and not fw_patch.get("password"):
                        fw_patch["password"] = fw_patch["wpaKey"]
                    elif fw_patch.get("password") and not fw_patch.get("wpaKey"):
                        fw_patch["wpaKey"] = fw_patch["password"]
                    if fw_patch.get("primaryDns") and not fw_patch.get("dns1"):
                        fw_patch["dns1"] = fw_patch["primaryDns"]
                    if fw_patch.get("secondaryDns") and not fw_patch.get("dns2"):
                        fw_patch["dns2"] = fw_patch["secondaryDns"]
                    if fw_patch.get("subnetMask") and not fw_patch.get("netmask"):
                        fw_patch["netmask"] = fw_patch["subnetMask"]
                    if fw_patch.get("dhcpStartIp") and not fw_patch.get("dhcpStart"):
                        fw_patch["dhcpStart"] = fw_patch["dhcpStartIp"]
                    if fw_patch.get("dhcpEndIp") and not fw_patch.get("dhcpEnd"):
                        fw_patch["dhcpEnd"] = fw_patch["dhcpEndIp"]
                    if fw_patch.get("leaseTime") and not fw_patch.get("dhcpLease"):
                        fw_patch["dhcpLease"] = fw_patch["leaseTime"]
                    if fw_patch.get("securityMode") and not fw_patch.get("security"):
                        fw_patch["security"] = fw_patch["securityMode"]
                    merged_own.update(fw_patch)
                    b_own = normalize_cfg(merged_own)
                    if child_sim in _ADAPTER_TABLE:
                        seed_cfg = copy.deepcopy(b_own)
                        seed_cfg["meshNodes"] = []
                        seed_cfg["clients"] = []
                        if child_sim == "sim_ax3000s_ap" and child_req_exp and not bool(child_b_check.get("meshExplicitAgent")):
                            seed_cfg["_preserveMeshRoleExchange"] = True
                            seed_cfg["meshRoleRaw"] = "Auto"
                        write_node_backend_config(child_sim, child_skey, seed_cfg, mode="source")
                else:
                    b_own = normalize_cfg(backend_own)
                    if child_node.get("ip") and child_sim not in _ADAPTER_TABLE:
                        b_own["lanIp"] = str(child_node["ip"])
                        s0, e0 = _derive_pool_bounds(b_own["lanIp"], b_own["netmask"], b_own["dhcpStart"], b_own["dhcpEnd"])
                        b_own["dhcpStart"], b_own["dhcpEnd"] = s0, e0

                wan_ip = _derive_subnet_ip(par_cfg["lanIp"], par_cfg["netmask"], slot, b_own.get("wanIp") or "")
                b_own["wanIp"] = wan_ip
                b_own["wanMask"] = par_cfg["netmask"]
                b_own["wanGateway"] = par_cfg["lanIp"]
                b_own["wanDns1"] = par_cfg["dns1"] or par_cfg["lanIp"]
                b_own["wanDns2"] = par_cfg["dns2"]
                if not is_managed_mesh_pair:
                    b_own["opMode"] = b_own.get("opMode") or "router"
                else:
                    b_own["opMode"] = "ap"
                slaves_list.append({
                    "nodeId": nid,
                    "name": child_node.get("name") or nid,
                    "model": child_node.get("model") or child_sim or "Router",
                    "mac": child_node.get("mac") or f"94:F7:17:AA:00:{slot:02X}",
                    "ip": wan_ip,
                    "lanIp": b_own["lanIp"],
                    "role": "Router",
                    "backhaul": backhaul,
                    "speed_mbps": int(ln.get("speedMbps") or 1000),
                    "rssi": -25 if is_wifi_link else 0,
                    "upstream_port": parent_port or str(ln.get("fromPort") or ""),
                    "local_port": child_port or str(ln.get("toPort") or "WAN"),
                })
                effective_cfg[nid] = _to_frontend_contract(b_own)
                sync_modes[nid] = "router_wan"
            else:
                # AP Mesh / Switch / Repeater B: full inheritance from upstream parent A
                ip_slot = (199 + slot - 1) if (cv2_cv2_pair or hv2_cv2_pair or gzv2_cv2_pair or s_cv2_pair or s_sap_pair or gzv3_cv2_pair or ax1800gz_cv2_pair) else slot
                mgmt_ip = _derive_subnet_ip(par_cfg["lanIp"], par_cfg["netmask"], ip_slot, str(child_node.get("ip") or ""))
                b_cfg = copy.deepcopy(par_cfg)
                b_cfg["untouchedViolations"] = []
                b_cfg["webguiTouched"] = False
                b_cfg["meshWebguiSaved"] = False
                b_cfg["lanIp"] = mgmt_ip
                b_cfg["gatewayIp"] = par_cfg["lanIp"]
                b_cfg["meshRole"] = "Agent"
                if ont65_ap65_pair:
                    b_cfg["dhcpEnable"] = False
                if is_managed_mesh_pair or child_cat == "ap":
                    b_cfg["opMode"] = "ap"
                else:
                    b_cfg["opMode"] = str(
                        (child_node.get("firmwareConfig") or {}).get("opMode")
                        or child_node.get("opMode")
                        or "ap"
                    )
                slaves_list.append({
                    "nodeId": nid,
                    "name": child_node.get("name") or nid,
                    "model": "AX3000CV2" if child_sim == "sim_ax3000c" else ("AP AX3000S" if child_sim == "sim_ax3000s_ap" else ("BE15000Z" if child_sim == "sim_be15000" else ("AP BE6500C" if child_sim == "sim_be6500c" else (child_node.get("model") or child_sim or "AP")))),
                    "mac": child_node.get("mac") or f"5C:1A:6F:C3:A2:{0x60 + slot:02X}",
                    "ip": mgmt_ip,
                    "lanIp": mgmt_ip,
                    "role": "Agent",
                    "backhaul": backhaul,
                    "speed_mbps": int(ln.get("speedMbps") or ln.get("speed") or (1000 if (cv2_cv2_pair or gzv2_cv2_pair or hv2_cv2_pair or s_cv2_pair or s_sap_pair or gzv3_cv2_pair or ax1800gz_cv2_pair or be12k_be15k_pair or ont65_ap65_pair) and not is_wifi_link else (2500 if not is_wifi_link else 2400))),
                    "rssi": -28 if is_wifi_link else 0,
                    "upstream_port": parent_port or str(ln.get("fromPort") or ""),
                    "local_port": child_port or str(ln.get("toPort") or ""),
                    "parentNodeId": par_id,
                    "parentMac": str(node_map[par_id].get("mac") or ""),
                })
                effective_cfg[nid] = _to_frontend_contract(b_cfg)
                sync_modes[nid] = "ap_mesh"

        # Inject complete component meshNodes & clients into root + all ap_mesh nodes and persist to backends
        root_mac_default = "94:F7:17:24:0A:90" if root_sim == "sim_ax3000c" else ("84:3c:99:29:0e:a5" if root_sim == "sim_ax3000gz_v2" else ("D4:61:95:A4:B3:1F" if root_sim == "sim_ax3000gzv3" else ("94:87:E0:AA:BB:01" if root_sim == "sim_be12000" else ("94:87:E0:66:00:18" if root_sim == "sim_ax1800gz" else ("AC:9E:17:10:20:30" if root_sim == "sim_ax3000s" else ("94:F7:17:A9:C1:50" if root_sim == "sim_ONT_be6500c" else "20:be:b4:0b:16:91"))))))
        root_host_default = "AP-AX3000CV2-0A91" if root_sim == "sim_ax3000c" else ("ZTE:F6201B" if root_sim in ("sim_ax3000gz_v2", "sim_ax3000gzv3") else ("ZTE:F8728D" if root_sim == "sim_be12000" else ("ONT_AX1800GZ" if root_sim == "sim_ax1800gz" else ("AX3000S" if root_sim == "sim_ax3000s" else ("ONT-BE6500C-C150" if root_sim == "sim_ONT_be6500c" else "AX3000HV2-1691")))))
        comp_root_mac = str(root_node.get("mac") or root_mac_default)
        comp_root_host = str(root_node.get("name") or root_host_default)
        comp_root_ip = str(effective_cfg[root_id].get("lanIp") or "192.168.100.1")
        comp_root_model = (
            "ONT-AX3000HV2" if root_sim == "sim_ax3000hv2"
            else ("AP-AX3000CV2" if root_sim == "sim_ax3000c" else ("ONT BE12000Z" if root_sim == "sim_be12000" else ("ONT BE6500C" if root_sim == "sim_ONT_be6500c" else str(root_node.get("model") or root_host_default))))
        )

        for nid in bfs_order:
            if nid not in effective_cfg:
                continue
            n = node_map[nid]
            sim_id = str(n.get("simId") or "")
            mode = sync_modes.get(nid)
            cfg_out = effective_cfg[nid]
            if mode == "client":
                node_configs[nid] = cfg_out
                continue

            if nid == root_id or mode == "ap_mesh":
                cfg_out["meshNodes"] = copy.deepcopy(slaves_list) if root_mesh_enabled else []
                cfg_out["clients"] = copy.deepcopy(clients_list)
                cfg_out["rootMac"] = comp_root_mac
                cfg_out["rootHostname"] = comp_root_host
                cfg_out["rootLanIp"] = comp_root_ip
                cfg_out["rootModel"] = comp_root_model
                cfg_out["internetUp"] = bool(root_cfg.get("internetUp", False))
                if nid == root_id:
                    cfg_out["requireExplicitMeshMode"] = root_req_explicit
                    cfg_out["meshWebguiSaved"] = bool(root_cfg.get("meshWebguiSaved", False))
                    if root_cfg.get("_preserveSourceWebgui"):
                        cfg_out["_preserveSourceWebgui"] = True
                    if root_sim in ("sim_ax3000hv2", "sim_ax3000c", "sim_ax3000s", "sim_ax3000gzv3", "sim_ONT_be6500c") or (root_sim == "sim_be12000" and (root_req_explicit or root_cfg.get("webguiTouched"))):
                        cfg_out["meshEnabled"] = root_actual_mesh_enabled
                    if ((root_req_explicit and root_sim in ("sim_ax3000c", "sim_ax3000s")) or root_sim in ("sim_ONT_be6500c", "sim_ax3000s_ap")) and root_actual_role.lower() != "controller":
                        cfg_out["meshRole"] = root_actual_role
                    else:
                        cfg_out["meshRole"] = "Controller"
                    sync_modes[nid] = "source"
                    write_mode = "source"
                elif root_sim in ("sim_ax3000hv2", "sim_ax3000c", "sim_ax3000s", "sim_ax3000gzv3", "sim_ONT_be6500c") or (root_sim == "sim_be12000" and (root_req_explicit or root_cfg.get("webguiTouched"))):
                    cfg_out["meshEnabled"] = root_mesh_enabled
                    write_mode = "ap_mesh"
                else:
                    write_mode = "ap_mesh"
            else:
                # router_wan
                cfg_out["meshNodes"] = [s for s in slaves_list if s.get("nodeId") == nid]
                cfg_out["rootMac"] = str(n.get("mac") or "5C:1A:6F:C3:A2:61")
                cfg_out["rootHostname"] = str(n.get("name") or "AP-AX3000CV2")
                cfg_out["rootLanIp"] = str(cfg_out.get("lanIp") or "192.168.100.1")
                write_mode = "router_wan"

            if sim_id in _ADAPTER_TABLE:
                skey = make_node_session_key(base_ktv_id, nid)
                written = write_node_backend_config(sim_id, skey, cfg_out, mode=write_mode)
                node_configs[nid] = written
                synced_count += 1
            else:
                node_configs[nid] = cfg_out

    return {
        "status": "ok",
        "synced_count": synced_count,
        "sync_modes": sync_modes,
        "node_configs": node_configs,
    }


# ---------------------------------------------------------------------------
# Per-KTV Workspace Persistence (for F5 Refresh & Reset)
# ---------------------------------------------------------------------------

def _workspace_file(base_ktv_id: str) -> Path:
    safe = sanitize_base_ktv_id(base_ktv_id)
    return _WORKSPACE_DIR / f"ws-{safe}.json"


def _prune_workspaces_unlocked(now: float, incoming_key: str | None = None) -> None:
    stale = [
        k for k, v in _WORKSPACES.items()
        if now - float(v.get("updatedAt", now)) > _WORKSPACE_RAM_TTL_SEC
    ]
    for k in stale:
        _WORKSPACES.pop(k, None)
        _WORKSPACE_SIGNATURES.pop(k, None)
    while len(_WORKSPACES) > _WORKSPACE_RAM_MAX_ENTRIES or (
        incoming_key and incoming_key not in _WORKSPACES and len(_WORKSPACES) >= _WORKSPACE_RAM_MAX_ENTRIES
    ):
        evicted_key, _ = _WORKSPACES.popitem(last=False)
        _WORKSPACE_SIGNATURES.pop(evicted_key, None)


def _compute_workspace_signature(doc: dict[str, Any]) -> str:
    stable = {
        "nodes": doc.get("nodes", []),
        "links": doc.get("links", []),
        "activeDeviceWindowNodeId": doc.get("activeDeviceWindowNodeId"),
        "topologyPendingSync": doc.get("topologyPendingSync", False),
        "topologyRevision": doc.get("topologyRevision", 0),
        "isEmbeddedLesson": bool(doc.get("isEmbeddedLesson", False)),
        "labId": str(doc.get("labId") or ""),
        "scenario": str(doc.get("scenario") or ""),
    }
    raw = json.dumps(stable, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(raw.encode("utf-8", "ignore")).hexdigest()


def get_workspace(base_ktv_id: str) -> dict[str, Any] | None:
    """Return previously saved mesh-lab workspace for this KTV, or None."""
    safe_ktv = sanitize_base_ktv_id(base_ktv_id)
    now = time.time()
    with _WORKSPACE_LOCK:
        _prune_workspaces_unlocked(now)
        if safe_ktv in _WORKSPACES:
            _WORKSPACES.move_to_end(safe_ktv)
            return copy.deepcopy(_WORKSPACES[safe_ktv])
        fpath = _workspace_file(safe_ktv)

    # Read workspace JSON from disk OUTSIDE _WORKSPACE_LOCK under per-KTV file lock
    disk_data: dict[str, Any] | None = None
    with _workspace_file_lock_for(safe_ktv):
        if fpath.exists():
            try:
                parsed = json.loads(fpath.read_text(encoding="utf-8"))
                if isinstance(parsed, dict) and isinstance(parsed.get("nodes"), list):
                    if now - float(parsed.get("updatedAt", now)) <= _WORKSPACE_TTL_SEC:
                        disk_data = parsed
            except Exception:
                disk_data = None

    if disk_data is None:
        return None

    sig = _compute_workspace_signature(disk_data)
    with _WORKSPACE_LOCK:
        # Double-check in case a newer save_workspace() already populated RAM while we read disk
        if safe_ktv in _WORKSPACES:
            _WORKSPACES.move_to_end(safe_ktv)
            return copy.deepcopy(_WORKSPACES[safe_ktv])
        _prune_workspaces_unlocked(time.time(), incoming_key=safe_ktv)
        _WORKSPACES[safe_ktv] = disk_data
        _WORKSPACES.move_to_end(safe_ktv)
        _WORKSPACE_SIGNATURES[safe_ktv] = sig
        return copy.deepcopy(disk_data)


def save_workspace(base_ktv_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    """Persist per-KTV mesh-lab workspace to memory LRU and atomic disk JSON."""
    safe_ktv = sanitize_base_ktv_id(base_ktv_id)
    nodes = payload.get("nodes") if isinstance(payload.get("nodes"), list) else []
    links = payload.get("links") if isinstance(payload.get("links"), list) else []
    now = time.time()
    doc = {
        "nodes": copy.deepcopy(nodes[:64]),
        "links": copy.deepcopy(links[:128]),
        "activeDeviceWindowNodeId": payload.get("activeDeviceWindowNodeId") or None,
        "topologyPendingSync": bool(payload.get("topologyPendingSync", False)),
        "topologyRevision": int(payload.get("topologyRevision", 0) or 0),
        "isEmbeddedLesson": bool(payload.get("isEmbeddedLesson", False)),
        "labId": str(payload.get("labId") or "")[:96],
        "scenario": str(payload.get("scenario") or "")[:96],
        "updatedAt": now,
    }
    sig = _compute_workspace_signature(doc)
    serialized: str | None = None
    fpath: Path | None = None
    with _WORKSPACE_LOCK:
        _prune_workspaces_unlocked(now, incoming_key=safe_ktv)
        fpath = _workspace_file(safe_ktv)
        if _WORKSPACE_SIGNATURES.get(safe_ktv) == sig and fpath.exists():
            existing = _WORKSPACES.get(safe_ktv)
            if existing is not None:
                existing["updatedAt"] = now
                _WORKSPACES.move_to_end(safe_ktv)
                return copy.deepcopy(existing)
            _WORKSPACES[safe_ktv] = doc
            _WORKSPACES.move_to_end(safe_ktv)
            return copy.deepcopy(doc)
        _WORKSPACES[safe_ktv] = doc
        _WORKSPACES.move_to_end(safe_ktv)
        _WORKSPACE_SIGNATURES[safe_ktv] = sig
        serialized = json.dumps(doc, ensure_ascii=False, separators=(",", ":"))
    if serialized is not None and fpath is not None:
        with _workspace_file_lock_for(safe_ktv):
            try:
                fpath.parent.mkdir(parents=True, exist_ok=True)
                tmp_path = fpath.with_name(f".{fpath.name}.tmp.{threading.get_ident()}")
                tmp_path.write_text(serialized, encoding="utf-8")
                os.replace(tmp_path, fpath)
            except Exception:
                pass
    return copy.deepcopy(doc)


def reset_workspace(base_ktv_id: str, extra_nodes: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    """Clear KTV workspace and reset every node's simulator backend store."""
    safe_ktv = sanitize_base_ktv_id(base_ktv_id)
    targets: list[tuple[str, str]] = []
    with _WORKSPACE_LOCK:
        old = _WORKSPACES.pop(safe_ktv, None)
        _WORKSPACE_SIGNATURES.pop(safe_ktv, None)
        fpath = _workspace_file(safe_ktv)
        if old is None and fpath.exists():
            try:
                old = json.loads(fpath.read_text(encoding="utf-8"))
            except Exception:
                old = None
        if fpath.exists():
            try:
                fpath.unlink()
            except Exception:
                pass

    for node_list in ((old or {}).get("nodes") or [], extra_nodes or []):
        for n in node_list:
            if not isinstance(n, dict):
                continue
            nid = n.get("id")
            sid = n.get("simId") or ""
            if is_valid_node_id(nid) and sid in _ADAPTER_TABLE:
                targets.append((sid, make_node_session_key(safe_ktv, nid)))

    # Also reset any cached _NODE_META entries and common node-1..node-6 stores belonging to this KTV
    prefix = f"{safe_ktv}__mn_"
    with _META_LOCK:
        _LAST_SYNC_SEQ.pop(safe_ktv, None)
        for sim_id, skey in list(_NODE_META.keys()):
            if skey == safe_ktv or skey.startswith(prefix):
                targets.append((sim_id, skey))

    for def_sim in ("sim_ax3000hv2", "sim_ax3000c", "sim_ax3000gz_v2", "sim_ax3000gzv3", "sim_ax1800gz", "sim_ax3000s", "sim_be12000", "sim_be15000", "sim_ONT_be6500c", "sim_be6500c"):
        for idx in range(1, 7):
            targets.append((def_sim, make_node_session_key(safe_ktv, f"node-{idx}")))

    try:
        hv2_mod = _get_sim_module("sim_ax3000hv2")
        if hv2_mod is not None:
            hv2_lock = getattr(hv2_mod, "_STATE_LOCK", contextlib.nullcontext())
            with hv2_lock:
                user_states = getattr(hv2_mod, "USER_STATES", None)
                last_seen = getattr(hv2_mod, "_LAST_SEEN", None)
                if isinstance(user_states, dict):
                    for k in list(user_states.keys()):
                        if k == safe_ktv or str(k).startswith(prefix):
                            user_states.pop(k, None)
                            if isinstance(last_seen, dict):
                                last_seen.pop(k, None)
    except Exception:
        pass

    try:
        kho_mod = _get_ax3000c_kho_mod()
        kho_lock = getattr(kho_mod, "_KHO_LOCK", contextlib.nullcontext())
        cookie_prefix = f"cookie:{prefix}"
        with kho_lock:
            kho_map = getattr(kho_mod, "_KHO_THEO_KTV", None)
            kho_seen = getattr(kho_mod, "_KHO_LAST_SEEN", None)
            if isinstance(kho_map, dict):
                for k in list(kho_map.keys()):
                    ks = str(k)
                    if ks in (safe_ktv, f"cookie:{safe_ktv}") or ks.startswith(prefix) or ks.startswith(cookie_prefix):
                        kho_map.pop(k, None)
                        if isinstance(kho_seen, dict):
                            kho_seen.pop(k, None)
    except Exception:
        pass

    seen = set()
    reset_count = 0
    for sim_id, skey in targets:
        pair = (sim_id, skey)
        if pair in seen:
            continue
        seen.add(pair)
        reset_node_backend(sim_id, skey)
        reset_count += 1

    return {"status": "ok", "reset_nodes": reset_count}
