#!/usr/bin/env python3
"""Đối chiếu trực tiếp 1-1 (chỉ đọc) giữa thiết bị thật AX3000S (https://192.168.1.1)
và bản giả lập Mức 4 (http://127.0.0.1:18100).

Cam kết an toàn:
- KHÔNG gọi bất kỳ API ghi/reboot/reset/upgrade nào lên thiết bị thật.
- Luôn GET /cgi-bin/luci/admin/logout khỏi thiết bị thật trong khối finally.
"""
from __future__ import annotations

import base64
import json
import os
import pathlib
import re
import subprocess
import sys
import time
import urllib.request
from typing import Any

import requests
import urllib3
from cryptography.hazmat.primitives import padding
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

DEV_DIR = pathlib.Path(__file__).resolve().parent
SRC_DIR = DEV_DIR / "src"
SPEC_DIR = DEV_DIR / "spec"
REF_DIR = DEV_DIR / "reference"

REAL_BASE = os.environ.get("AX3000S_REAL_URL", "https://192.168.1.1").rstrip("/")
USERNAME = os.environ.get("AX3000S_USER", "admin")
PASSWORD = os.environ.get("AX3000S_PASS", "admin123")

passed = 0
failed = 0


def check(name: str, cond: bool, detail: str = "") -> None:
    global passed, failed
    if cond:
        passed += 1
        print(f"[PASS] {name}" + (f" ({detail})" if detail else ""))
    else:
        failed += 1
        print(f"[FAIL] {name}" + (f" -> {detail}" if detail else ""))


def aes_b64(plaintext: str, key: str) -> str:
    padder = padding.PKCS7(128).padder()
    padded = padder.update(plaintext.encode("utf-8")) + padder.finalize()
    enc = Cipher(algorithms.AES(key.encode("utf-8")), modes.CBC(b"0" * 16)).encryptor()
    ct = enc.update(padded) + enc.finalize()
    return base64.b64encode(ct).decode("ascii")


def login_target(base: str, verify_tls: bool) -> tuple[requests.Session, str, str, requests.Response]:
    s = requests.Session()
    r_login = s.get(f"{base}/cgi-bin/luci/", verify=verify_tls, timeout=10)
    m_key = re.search(r'var\s+ifkey\s*=\s*"([^"]+)"', r_login.text)
    ifkey = m_key.group(1) if m_key else ""
    if not ifkey:
        raise RuntimeError(f"Không tìm thấy ifkey tại {base}/cgi-bin/luci/")
    enc = aes_b64(PASSWORD, ifkey)
    r_post = s.post(
        f"{base}/cgi-bin/luci",
        data={"action": "", "luci_username": USERNAME, "luci_password": enc},
        verify=verify_tls,
        allow_redirects=False,
        timeout=10,
    )
    sid = s.cookies.get("sysauth", "")
    if not sid and 'var is_maxed = "1"' in r_post.text:
        r_post = s.post(
            f"{base}/cgi-bin/luci",
            data={"action": "forceoffline", "luci_username": USERNAME, "luci_password": enc},
            verify=verify_tls,
            allow_redirects=False,
            timeout=10,
        )
        sid = s.cookies.get("sysauth", "")
    if not sid:
        raise RuntimeError(f"Đăng nhập thất bại tại {base} (HTTP {r_post.status_code})")
    return s, sid, ifkey, r_login


def extract_treemenu_views(html: str) -> dict[str, str]:
    m = re.search(r"var\s+treemenu\s*=\s*(\{.*?\});", html, flags=re.S)
    if not m:
        return {}
    tree = json.loads(m.group(1))
    out: dict[str, str] = {}

    def walk(node: dict, parts: list[str]) -> None:
        act = node.get("action", {})
        if act.get("type") == "skview" and act.get("path"):
            out["/" + "/".join(parts)] = act["path"]
        for k, v in (node.get("children") or {}).items():
            walk(v, parts + [k])

    for k, v in tree.items():
        if isinstance(v, dict):
            walk(v, [k])
    return out


def fetch_ubus_batch(
    s: requests.Session,
    base: str,
    sid: str,
    queries: list[tuple[int, str, str, dict[str, Any]]],
    verify_tls: bool,
) -> dict[int, dict[str, Any]]:
    results: dict[int, dict[str, Any]] = {}
    chunk_size = 25
    for start in range(0, len(queries), chunk_size):
        chunk = queries[start : start + chunk_size]
        payload = [
            {"jsonrpc": "2.0", "id": qid, "method": "call", "params": [sid, obj, meth, args]}
            for qid, obj, meth, args in chunk
        ]
        r = s.post(f"{base}/ubus", json=payload, verify=verify_tls, timeout=15)
        r.raise_for_status()
        for item in r.json():
            results[item["id"]] = item
    return results


def main() -> int:
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 18100
    sim_base = f"http://127.0.0.1:{port}"
    proc = subprocess.Popen(
        [sys.executable, str(SRC_DIR / "server.py"), str(port)],
        cwd=str(DEV_DIR),
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    s_real: requests.Session | None = None
    real_logged_in = False
    try:
        for _ in range(30):
            try:
                urllib.request.urlopen(f"{sim_base}/", timeout=1)
                break
            except Exception:
                time.sleep(0.15)

        # 1. GET /
        r_root_real = requests.get(f"{REAL_BASE}/", verify=False, timeout=10)
        r_root_sim = requests.get(f"{sim_base}/", timeout=5)
        check(
            "GET / cùng trạng thái 200 và chuyển hướng cgi-bin/luci/",
            r_root_real.status_code == r_root_sim.status_code == 200
            and "cgi-bin/luci/" in r_root_real.text
            and "cgi-bin/luci/" in r_root_sim.text,
        )

        # 2. Đăng nhập cả thiết bị thật và giả lập
        s_real, sid_real, ifkey_real, r_login_real = login_target(REAL_BASE, verify_tls=False)
        real_logged_in = True
        s_sim, sid_sim, ifkey_sim, r_login_sim = login_target(sim_base, verify_tls=True)
        check(
            "Trang login chưa xác thực: cùng X-LuCI-Login-Required=yes & ifkey 16 byte",
            r_login_real.headers.get("X-LuCI-Login-Required") == r_login_sim.headers.get("X-LuCI-Login-Required") == "yes"
            and len(ifkey_real) == 16
            and len(ifkey_sim) == 16,
            f"real_hdr={r_login_real.headers.get('X-LuCI-Login-Required')}, sim_hdr={r_login_sim.headers.get('X-LuCI-Login-Required')}",
        )
        check(
            "Đăng nhập AES-128-CBC thành công trên cả thiết bị thật và giả lập",
            len(sid_real) == 32 and len(sid_sim) == 32,
        )

        # 3. Main shell & treemenu routes
        r_main_real = s_real.get(f"{REAL_BASE}/cgi-bin/luci/", verify=False, timeout=10)
        r_main_sim = s_sim.get(f"{sim_base}/cgi-bin/luci/", timeout=5)
        views_real = extract_treemenu_views(r_main_real.text)
        views_sim = extract_treemenu_views(r_main_sim.text)
        check(
            "Main shell treemenu routes khớp 100%",
            len(views_real) > 0 and views_real == views_sim,
            f"real={len(views_real)}, sim={len(views_sim)}",
        )

        # 4. Wizard HTML
        r_wiz_real = s_real.get(f"{REAL_BASE}/cgi-bin/luci/admin/wizard", verify=False, timeout=10)
        r_wiz_sim = s_sim.get(f"{sim_base}/cgi-bin/luci/admin/wizard", timeout=5)
        check(
            "Wizard HTML cùng trạng thái 200 và gọi loadView('quickset')",
            r_wiz_real.status_code == r_wiz_sim.status_code == 200
            and 'loadView("quickset")' in r_wiz_real.text
            and 'loadView("quickset")' in r_wiz_sim.text,
        )

        # 5. translationssk/en & renew
        r_tr_real = s_real.get(f"{REAL_BASE}/cgi-bin/luci/admin/translationssk/en", verify=False, timeout=10)
        r_tr_sim = s_sim.get(f"{sim_base}/cgi-bin/luci/admin/translationssk/en", timeout=5)
        tr_real_keys = set(r_tr_real.json().keys())
        tr_sim_keys = set(r_tr_sim.json().keys())
        check(
            "Từ điển translationssk/en khớp 100% tập khóa",
            tr_real_keys == tr_sim_keys,
            f"keys={len(tr_real_keys)}",
        )

        r_ren_real = s_real.get(f"{REAL_BASE}/cgi-bin/luci/admin/renew", verify=False, timeout=10)
        r_ren_sim = s_sim.get(f"{sim_base}/cgi-bin/luci/admin/renew", timeout=5)
        check(
            "Renew session trả JSON khớp 1-1 ({'status': 1})",
            r_ren_real.status_code == r_ren_sim.status_code == 200
            and r_ren_real.json() == r_ren_sim.json() == {"status": 1},
            f"real={r_ren_real.status_code}:{r_ren_real.text!r}, sim={r_ren_sim.status_code}:{r_ren_sim.text!r}",
        )

        # 6. CGI-exec endpoints (chỉ đọc)
        r_u_real = s_real.post(f"{REAL_BASE}/cgi-bin/cgi-exec", data={"sessionid": sid_real, "command": "cat /tmp/usage.log"}, verify=False, timeout=10)
        r_u_sim = s_sim.post(f"{sim_base}/cgi-bin/cgi-exec", data={"sessionid": sid_sim, "command": "cat /tmp/usage.log"}, timeout=5)
        u_real_ok = r_u_real.status_code == 200 and all(len(ln.split(",")) == 3 for ln in r_u_real.text.strip().splitlines() if ln.strip())
        u_sim_ok = r_u_sim.status_code == 200 and all(len(ln.split(",")) == 3 for ln in r_u_sim.text.strip().splitlines() if ln.strip())
        check("cgi-exec usage.log khớp định dạng 3 cột CSV", u_real_ok and u_sim_ok)

        r_ct_real = s_real.post(f"{REAL_BASE}/cgi-bin/cgi-exec", data={"sessionid": sid_real, "command": "/usr/sbin/conntrack -L -f ipv4"}, verify=False, timeout=10)
        r_ct_sim = s_sim.post(f"{sim_base}/cgi-bin/cgi-exec", data={"sessionid": sid_sim, "command": "/usr/sbin/conntrack -L -f ipv4"}, timeout=5)
        check(
            "cgi-exec conntrack ipv4 đều trả danh sách phiên NAT",
            r_ct_real.status_code == r_ct_sim.status_code == 200
            and ("udp" in r_ct_real.text or "tcp" in r_ct_real.text)
            and ("udp" in r_ct_sim.text or "tcp" in r_ct_sim.text),
        )

        # 7. Toàn bộ 108 lệnh đọc /ubus trực tiếp trên thiết bị thật vs giả lập
        dump_records = json.loads((REF_DIR / "ubus" / "ubus_read_dump.json").read_text(encoding="utf-8"))
        queries = [(rec["id"], rec["object"], rec["method"], rec["args"]) for rec in dump_records]
        real_res_map = fetch_ubus_batch(s_real, REAL_BASE, sid_real, queries, verify_tls=False)
        sim_res_map = fetch_ubus_batch(s_sim, sim_base, sid_sim, queries, verify_tls=True)

        # Lấy getsyslog_path động từ kết quả thật để đối chiếu syslog
        syslog_cmd = real_res_map.get(11, {}).get("result", [None, {}])[1].get("getsyslog_path") if 11 in real_res_map else None
        for qid, obj, meth, _args in queries:
            if obj == "rtweb.system" and meth == "get_log_conf":
                syslog_cmd = real_res_map[qid].get("result", [None, {}])[1].get("getsyslog_path")
                break
        if syslog_cmd:
            r_sl_real = s_real.post(f"{REAL_BASE}/cgi-bin/cgi-exec", data={"sessionid": sid_real, "command": syslog_cmd}, verify=False, timeout=10)
            r_sl_sim = s_sim.post(f"{sim_base}/cgi-bin/cgi-exec", data={"sessionid": sid_sim, "command": syslog_cmd}, timeout=5)
            check(
                f"cgi-exec {syslog_cmd} trả syslog hợp lệ",
                r_sl_real.status_code == r_sl_sim.status_code == 200
                and len(r_sl_real.text.strip()) > 0
                and len(r_sl_sim.text.strip()) > 0,
            )

        error_mismatches = []
        schema_mismatches = []
        speedtest_urlcfg_documented = False

        for qid, obj, meth, _args in queries:
            rr = real_res_map.get(qid, {})
            sr = sim_res_map.get(qid, {})
            if obj == "diag.speedtest" and meth == "speedtest_urlcfg_get":
                # Đã ghi nhận trong ISSUES.md: thật trả -32002 Access denied; giả lập trả danh sách hợp lệ để tránh TypeError trên UI
                real_denied = rr.get("error", {}).get("code") == -32002
                sim_ok = isinstance(sr.get("result"), list) and len(sr["result"]) == 2 and "urllist" in sr["result"][1]
                speedtest_urlcfg_documented = real_denied and sim_ok
                continue

            if "error" in rr:
                if "error" not in sr or sr["error"].get("code") != rr["error"].get("code"):
                    error_mismatches.append(f"{obj}.{meth}: real={rr.get('error')}, sim={sr.get('error')}")
            elif "result" in rr:
                rres = rr["result"]
                sres = sr.get("result")
                if not isinstance(sres, list) or len(sres) == 0 or sres[0] != rres[0]:
                    schema_mismatches.append(f"{obj}.{meth}: rc real={rres[0]} vs sim={sres}")
                elif len(rres) > 1 and isinstance(rres[1], dict):
                    if not isinstance(sres, list) or len(sres) < 2 or not isinstance(sres[1], dict):
                        schema_mismatches.append(f"{obj}.{meth}: missing dict payload")
                    else:
                        missing = set(rres[1].keys()) - set(sres[1].keys())
                        if missing:
                            schema_mismatches.append(f"{obj}.{meth}: missing keys {sorted(missing)}")
                        for k, rv in rres[1].items():
                            if k in sres[1] and rv is not None and sres[1][k] is not None:
                                if type(rv) is not type(sres[1][k]):
                                    # int/float có thể tương đương ở thống kê động
                                    if not (isinstance(rv, (int, float)) and isinstance(sres[1][k], (int, float)) and not isinstance(rv, bool) and not isinstance(sres[1][k], bool)):
                                        schema_mismatches.append(f"{obj}.{meth}.{k}: type {type(rv).__name__} vs {type(sres[1][k]).__name__}")
            else:
                schema_mismatches.append(f"{obj}.{meth}: unexpected real response {rr}")

        check(
            "Toàn bộ lỗi /ubus (-32000 Object not found) khớp 1-1",
            len(error_mismatches) == 0,
            str(error_mismatches[:5]),
        )
        check(
            "107/107 lệnh đọc /ubus còn lại khớp 100% mã trả về, tập khóa và kiểu dữ liệu trực tiếp",
            len(schema_mismatches) == 0,
            str(schema_mismatches[:5]),
        )
        check(
            "Ngoại lệ đã ghi nhận (diag.speedtest.speedtest_urlcfg_get: thật -32002, giả lập trả schema chuẩn)",
            speedtest_urlcfg_documented,
        )

        # 8. Giá trị tĩnh cốt lõi khớp 1-1 (model, softver, hardver, mac, sn, board, feature)
        dev_real = next((real_res_map[q]["result"][1] for q, o, m, _ in queries if o == "rtweb.devinfo" and m == "get"), {})
        dev_sim = next((sim_res_map[q]["result"][1] for q, o, m, _ in queries if o == "rtweb.devinfo" and m == "get"), {})
        static_fields = ["devicetype", "softver", "innersoftver", "hardver", "compile_time", "sn", "mac", "wifi_mac", "ram_size", "flash_size"]
        field_diffs = [f"{k}: real={dev_real.get(k)} != sim={dev_sim.get(k)}" for k in static_fields if dev_real.get(k) != dev_sim.get(k)]
        check("Trường phần cứng/firmware tĩnh rtweb.devinfo.get khớp 100%", len(field_diffs) == 0, str(field_diffs))

        brd_real = next((real_res_map[q]["result"][1] for q, o, m, _ in queries if o == "system" and m == "board"), {})
        brd_sim = next((sim_res_map[q]["result"][1] for q, o, m, _ in queries if o == "system" and m == "board"), {})
        brd_diffs = [k for k in ("kernel", "hostname", "system", "model", "board_name") if brd_real.get(k) != brd_sim.get(k)]
        check("system.board khớp 100% thông số phần cứng & OpenWrt", len(brd_diffs) == 0, str(brd_diffs))

    finally:
        if s_real is not None and real_logged_in:
            try:
                r_out = s_real.get(f"{REAL_BASE}/cgi-bin/luci/admin/logout", verify=False, allow_redirects=False, timeout=5)
                print(f"[INFO] Đã logout thiết bị thật (HTTP {r_out.status_code})")
            except Exception as exc:
                print(f"[WARN] Lỗi logout thiết bị thật: {exc}", file=sys.stderr)
        proc.terminate()
        try:
            proc.wait(timeout=3)
        except Exception:
            proc.kill()

    total = passed + failed
    print(f"KET QUA DOI CHIEU THIET BI THAT AX3000S: {passed}/{total} PASS, {failed} FAIL")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
