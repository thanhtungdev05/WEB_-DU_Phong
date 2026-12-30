#!/usr/bin/env python3
"""Thu thập toàn bộ bằng chứng gốc (chỉ đọc) từ thiết bị thật AX3000S tại https://192.168.1.1/."""
from __future__ import annotations

import base64
import hashlib
import json
import os
import pathlib
import re
import sys
from typing import Any

import requests
import urllib3
from cryptography.hazmat.primitives import padding
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

BASE_URL = "https://192.168.1.1"
USERNAME = os.environ.get("AX3000S_USER", "admin")
PASSWORD = os.environ.get("AX3000S_PASS", "admin123")

ROOT_DIR = pathlib.Path(__file__).resolve().parent
REF_DIR = ROOT_DIR / "reference"
SRC_WWW_DIR = ROOT_DIR / "src" / "www"


def aes_encrypt_b64(plaintext: str, key: str) -> str:
    padder = padding.PKCS7(128).padder()
    padded = padder.update(plaintext.encode("utf-8")) + padder.finalize()
    cipher = Cipher(algorithms.AES(key.encode("utf-8")), modes.CBC(b"0" * 16))
    enc = cipher.encryptor()
    ct = enc.update(padded) + enc.finalize()
    return base64.b64encode(ct).decode("ascii")


def build_ubus_read_queries() -> list[tuple[str, str, dict[str, Any]]]:
    return [
        # Nhóm hệ thống & thiết bị
        ("rtweb.devinfo", "get", {}),
        ("rtweb.devinfo", "sysinfo", {}),
        ("system", "info", {}),
        ("system", "board", {}),
        ("basicControl.InfoSystem", "get", {}),
        ("diag.fem", "get_2G_status", {}),
        ("diag.fem", "get_5G_status", {}),
        ("skapi.feature", "get", {}),
        ("skapi.feature", "get", {"feature": "ft_pppoe_static_ip_support"}),
        ("rtweb.system", "get_log_conf", {}),
        ("rtweb.system", "get_led_status", {}),
        ("rtweb.system", "get_schrestart", {}),
        ("rtweb.system", "get_schwifi_fpt", {}),
        ("rtweb.system", "get_tmpfile", {"filename": "guide_book.pdf"}),
        ("rtweb.hidepage", "getCfg", {}),
        ("gwweb.account", "get_ssh", {}),
        ("gwweb.account", "get_telnet", {}),
        # Nhóm WAN / LAN / Network / QoS / Route / NTP
        ("gwweb.netstatus", "getNetStatus", {}),
        ("gwweb.pon.sfu", "get_onuType", {}),
        ("gwweb.portinfo", "show_portinfo", {}),
        ("gwweb.portinfo", "get_lanlist", {}),
        ("gwweb.wancfg", "status", {}),
        ("gwweb.wancfg", "getWanCfg", {}),
        ("gwweb.wancfg", "internet_status", {}),
        ("gwweb.wancfg", "phystatus", {}),
        ("network.device", "status", {"name": "br-lan"}),
        ("network.device", "status", {"name": "ae_wan"}),
        ("rtweb.lancfg", "getLanCfg", {}),
        ("rtweb.lancfg", "getLanStats", {}),
        ("rtweb.lanv6cfg", "get", {}),
        ("rtweb.dhcpserver", "get", {}),
        ("rtweb.dhcpserver", "get", {"mode": 1}),
        ("rtweb.dhcpserver", "get", {"mode": 2}),
        ("rtweb.staticip", "getStaticIP", {}),
        ("rtweb.sta", "getStaNum", {}),
        ("rtweb.sta", "getStaInfo", {}),
        ("rtweb.staticroute", "get_static_route", {}),
        ("rtweb.ntp", "getNtp", {}),
        ("gwweb.qos", "qoscom_get", {}),
        ("gwweb.qos", "qosqueue_get", {}),
        ("gwweb.qos", "qospolicer_get", {}),
        ("gwweb.qos", "qosclass_get", {}),
        ("gwweb.qos", "qosapp_get", {}),
        ("gwweb.qos", "qosflow_get", {}),
        ("rtweb.poninfo", "get_linkinfo", {}),
        ("rtweb.poninfo", "get_capsta", {}),
        ("rtweb.poninfo", "get_optinfo", {}),
        ("rtweb.poninfo", "get_txrxsta", {}),
        # Nhóm WLAN & Mesh
        ("rtweb.wifi", "wlanMLOGet", {}),
        ("rtweb.wifi", "wlanInfoGet", {}),
        ("rtweb.wifi", "wlanGlobalGet", {}),
        ("rtweb.wifi", "wlanApClientGet", {}),
        ("rtweb.wifi", "wlanBandSteeringGet", {}),
        ("rtweb.wifi", "wlanBandSteeringGet", {"index": 1}),
        ("rtweb.wifi", "wlanRadioGet", {}),
        ("rtweb.wifi", "wlanRadioGet", {"band": "2.4G"}),
        ("rtweb.wifi", "wlanRadioGet", {"band": "5G"}),
        ("rtweb.wifi", "wlanRadioGet", {"band": "all"}),
        ("rtweb.wifi", "wlanBasicGet", {"band": "2.4G", "index": 15}),
        ("rtweb.wifi", "wlanBasicGet", {"band": "5G", "index": 15}),
        ("rtweb.wifi", "wlanBasicGet", {"band": "all"}),
        ("rtweb.wifi", "wlanBasicStat", {"band": "all"}),
        ("rtweb.wifi", "wlanStaGet", {}),
        ("rtweb.wifi", "wlanWpsGet", {"band": "2.4G", "index": 1}),
        ("rtweb.wifi", "wlanWpsGet", {"band": "5G", "index": 1}),
        ("rtweb.wifi", "wlanScanResultGet", {"band": "2.4G"}),
        ("rtweb.wifi", "wlanScanResultGet", {"band": "5G"}),
        ("rtweb.wifi", "wlanPSQLimitGet", {}),
        ("rtweb.wifi.acl", "getWlanAcl", {}),
        ("rtweb.mesh", "MeshTopyGet", {}),
        ("rtweb.mesh", "wlanMeshGet", {}),
        # Nhóm Security / Firewall / Filter / Schedule / WAN Access
        ("rtweb.firewall", "getFwLevel", {}),
        ("rtweb.firewall", "getAclCfg", {"ipVersion": 4, "portType": "lan"}),
        ("rtweb.firewall", "getAclCfg", {"ipVersion": 4, "portType": "wan"}),
        ("rtweb.firewall", "getAclCfg", {"ipVersion": 6, "portType": "lan"}),
        ("rtweb.firewall", "getAclCfg", {"ipVersion": 6, "portType": "wan"}),
        ("rtweb.firewall", "getAlgCfg", {}),
        ("rtweb.firewall", "getDMZCfg", {}),
        ("rtweb.firewall", "getFullConeNatCfg", {}),
        ("rtweb.firewall", "getUPnPCfg", {}),
        ("rtweb.macfilter", "getMacFilter", {}),
        ("rtweb.urlfilter", "getUrlFilter", {}),
        ("rtweb.ipfilter", "getIpFilterBasic", {}),
        ("rtweb.ipfilter", "getIpFilterItem", {}),
        ("gwweb.schedule", "getSchedule", {}),
        ("rtweb.wanaccess", "getWanAccess", {}),
        # Nhóm Diagnostic / TR-069 / Advanced
        ("gwweb.tr069", "get_tr069_status", {}),
        ("gwweb.tr069", "get_acs_cfg", {}),
        ("gwweb.tr069", "get_acs_ssl_cfg", {}),
        ("gwweb.tr069", "get_stun_cfg", {}),
        ("diag.dns", "dns_conf_get", {"Taskid": 1}),
        ("diag.dns", "dns_result", {"Taskid": 1}),
        ("diag.ping", "ping_conf_get", {"Taskid": 1}),
        ("diag.ping", "ping_result", {"Taskid": 1}),
        ("diag.tracert", "tracert_conf_get", {"Taskid": 1}),
        ("diag.tracert", "tracert_result", {"Taskid": 1}),
        ("diag.speedtest", "speedtest_status_get", {}),
        ("diag.speedtest", "speedtest_result_get", {}),
        ("diag.speedtest", "speedtest_urlcfg_get", {}),
        ("diag.pktcap", "pktcapture_res_get", {}),
        ("diag.pktmirror", "pktmirror_conf_get", {}),
        ("gwweb.virserver", "get", {}),
        ("rtweb.iptv", "getIptvInfo", {}),
        ("luci.upnp", "get_status", {}),
        ("rtweb.ddns", "getCfg", {}),
        ("luci.ddns", "get_services_status", {}),
        ("gwweb.vpn", "get", {}),
        ("gwweb.vpn", "info", {}),
    ]


def write_sha256_manifest(ref_dir: pathlib.Path) -> None:
    manifest: dict[str, dict[str, Any]] = {}
    for f in sorted(ref_dir.rglob("*")):
        if f.is_file() and f.name != "sha256_manifest.json":
            rel = f.relative_to(ref_dir).as_posix()
            data = f.read_bytes()
            manifest[rel] = {
                "size": len(data),
                "sha256": hashlib.sha256(data).hexdigest(),
            }
    (ref_dir / "sha256_manifest.json").write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    print(f"[OK] Đã ghi sha256_manifest.json ({len(manifest)} file)")


def main() -> int:
    html_dir = REF_DIR / "html"
    ubus_dir = REF_DIR / "ubus"
    cgi_dir = REF_DIR / "cgi"
    html_dir.mkdir(parents=True, exist_ok=True)
    ubus_dir.mkdir(parents=True, exist_ok=True)
    cgi_dir.mkdir(parents=True, exist_ok=True)
    SRC_WWW_DIR.mkdir(parents=True, exist_ok=True)

    s = requests.Session()
    logged_in = False
    try:
        # 1. GET /
        r_root = s.get(f"{BASE_URL}/", verify=False, timeout=10)
        r_root.raise_for_status()
        (html_dir / "root_index.html").write_bytes(r_root.content)
        (SRC_WWW_DIR / "index.html").write_bytes(r_root.content)
        print(f"[OK] GET / -> {len(r_root.content)}B")

        # 2. GET /cgi-bin/luci/ (chưa đăng nhập)
        r_login_page = s.get(f"{BASE_URL}/cgi-bin/luci/", verify=False, timeout=10)
        r_login_page.raise_for_status()
        (html_dir / "login.html").write_bytes(r_login_page.content)
        m_key = re.search(r'var\s+ifkey\s*=\s*"([^"]+)"', r_login_page.text)
        if not m_key:
            raise RuntimeError("Không tìm thấy ifkey trong login.html")
        ifkey = m_key.group(1)
        print(f"[OK] GET /cgi-bin/luci/ (login) -> {len(r_login_page.content)}B, ifkey={ifkey}")

        # 3. POST /cgi-bin/luci (login)
        enc_pwd = aes_encrypt_b64(PASSWORD, ifkey)
        r_post_login = s.post(
            f"{BASE_URL}/cgi-bin/luci",
            data={"action": "", "luci_username": USERNAME, "luci_password": enc_pwd},
            verify=False,
            allow_redirects=False,
            timeout=10,
        )
        sid = s.cookies.get("sysauth")
        if not sid:
            # Kiểm tra nếu có modal_max
            if 'var is_maxed = "1"' in r_post_login.text:
                print("[INFO] Phát hiện is_maxed=1, gửi forceoffline để lấy phiên mới")
                r_post_login = s.post(
                    f"{BASE_URL}/cgi-bin/luci",
                    data={
                        "action": "forceoffline",
                        "luci_username": USERNAME,
                        "luci_password": enc_pwd,
                    },
                    verify=False,
                    allow_redirects=False,
                    timeout=10,
                )
                sid = s.cookies.get("sysauth")
        if not sid:
            raise RuntimeError(f"Đăng nhập thất bại: HTTP {r_post_login.status_code}")
        logged_in = True
        print(f"[OK] Đăng nhập thành công, sysauth={sid}")

        # 4. GET /cgi-bin/luci/ (main)
        r_main = s.get(f"{BASE_URL}/cgi-bin/luci/", verify=False, timeout=10)
        r_main.raise_for_status()
        (html_dir / "main.html").write_bytes(r_main.content)
        print(f"[OK] GET /cgi-bin/luci/ (main) -> {len(r_main.content)}B")

        # 5. GET /cgi-bin/luci/admin/wizard
        r_wiz = s.get(f"{BASE_URL}/cgi-bin/luci/admin/wizard", verify=False, timeout=10)
        r_wiz.raise_for_status()
        (html_dir / "wizard.html").write_bytes(r_wiz.content)
        print(f"[OK] GET /cgi-bin/luci/admin/wizard -> {len(r_wiz.content)}B")

        # 6. GET translationssk
        for lang in ("en", "vi"):
            r_tr = s.get(
                f"{BASE_URL}/cgi-bin/luci/admin/translationssk/{lang}",
                verify=False,
                timeout=10,
            )
            if r_tr.status_code == 200 and r_tr.content.strip().startswith(b"{"):
                (cgi_dir / f"translations_{lang}.json").write_bytes(r_tr.content)
                print(f"[OK] translationssk/{lang} -> {len(r_tr.content)}B")
            else:
                print(f"[INFO] translationssk/{lang} -> HTTP {r_tr.status_code}")

        # 7. Batch POST /ubus đọc toàn bộ trạng thái thiết bị thật
        queries = build_ubus_read_queries()
        payload = [
            {"jsonrpc": "2.0", "id": idx + 1, "method": "call", "params": [sid, obj, meth, args]}
            for idx, (obj, meth, args) in enumerate(queries)
        ]
        # Gửi theo từng chunk 25 call để tránh timeout hoặc quá tải uhttpd
        all_records = []
        chunk_size = 25
        for start in range(0, len(payload), chunk_size):
            chunk = payload[start : start + chunk_size]
            r_ubus = s.post(f"{BASE_URL}/ubus", json=chunk, verify=False, timeout=15)
            r_ubus.raise_for_status()
            resp_list = r_ubus.json()
            by_id = {item.get("id"): item for item in resp_list}
            for item in chunk:
                qid = item["id"]
                _, obj, meth, args = item["params"]
                raw_res = by_id.get(qid, {})
                rec = {
                    "id": qid,
                    "object": obj,
                    "method": meth,
                    "args": args,
                    "response": raw_res,
                }
                all_records.append(rec)
        (ubus_dir / "ubus_read_dump.json").write_text(
            json.dumps(all_records, indent=2, ensure_ascii=False), encoding="utf-8"
        )
        ok_cnt = sum(1 for r in all_records if "result" in r["response"])
        err_cnt = len(all_records) - ok_cnt
        print(f"[OK] Đã thu {len(all_records)} ubus read calls (result={ok_cnt}, error={err_cnt})")

        # Tìm getsyslog_path từ kết quả rtweb.system.get_log_conf
        syslog_script = None
        for r in all_records:
            if r["object"] == "rtweb.system" and r["method"] == "get_log_conf":
                res = r["response"].get("result")
                if isinstance(res, list) and len(res) >= 2 and isinstance(res[1], dict):
                    syslog_script = res[1].get("getsyslog_path")
                    break

        # 8. POST /cgi-bin/cgi-exec (chỉ đọc)
        cgi_commands = [
            ("usage.log", "cat /tmp/usage.log"),
            ("conntrack_ipv4.txt", "/usr/sbin/conntrack -L -f ipv4"),
        ]
        if syslog_script:
            cgi_commands.append(("syslog_sample.txt", syslog_script))

        for fname, cmd in cgi_commands:
            r_cgi = s.post(
                f"{BASE_URL}/cgi-bin/cgi-exec",
                data={"sessionid": sid, "command": cmd},
                verify=False,
                timeout=10,
            )
            (cgi_dir / fname).write_bytes(r_cgi.content)
            print(f"[OK] cgi-exec ({cmd}) -> {fname} ({len(r_cgi.content)}B)")

        # 9. Kiểm tra xác thực sai mật khẩu mẫu (chỉ để đối chiếu hành vi login thất bại? KHÔNG dùng pass sai nhiều lần kẻo bị lock)
        # Ghi sha256 manifest
        write_sha256_manifest(REF_DIR)
        return 0
    finally:
        if logged_in:
            try:
                r_out = s.get(
                    f"{BASE_URL}/cgi-bin/luci/admin/logout",
                    verify=False,
                    allow_redirects=False,
                    timeout=5,
                )
                print(f"[OK] Đã logout sạch khỏi thiết bị thật (HTTP {r_out.status_code})")
            except Exception as exc:
                print(f"[WARN] Lỗi khi logout: {exc}", file=sys.stderr)


if __name__ == "__main__":
    raise SystemExit(main())
