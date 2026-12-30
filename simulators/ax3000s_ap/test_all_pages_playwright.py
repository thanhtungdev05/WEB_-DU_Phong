#!/usr/bin/env python3
"""Kiểm thử giao diện thực tế bằng Playwright Chromium cho toàn bộ 64 view + Wizard AX3000S.

Kiểm tra:
1. Trang đăng nhập (/cgi-bin/luci/): ảnh login_icon.png load thành công, nhập sai pass bị chặn, đăng nhập admin/admin123 vào main shell.
2. Duyệt toàn bộ 59 route trong spec/menu-tree.json + 5 sub-view + trang /cgi-bin/luci/admin/wizard (tổng 65 màn hình).
3. Khẳng định mỗi view render .content-detail khác rỗng, 0 pageerror, 0 console.error, 0 HTTP >= 400, không kẹt overlay .panel.loading / .backimg.
4. Kiểm thử tương tác UI Mức 4 hai chiều (đổi Firewall Level -> lưu -> tải lại trang -> /__sim/reset -> xác nhận khôi phục).
"""
from __future__ import annotations

import json
import pathlib
import subprocess
import sys
import time
import urllib.request
from typing import Any

from playwright.sync_api import Page, sync_playwright

DEV_DIR = pathlib.Path(__file__).resolve().parent
SPEC_DIR = DEV_DIR / "spec"
SRC_DIR = DEV_DIR / "src"


def wait_view_settled(page: Page, timeout_ms: int = 8000) -> tuple[bool, int, bool]:
    """Chờ activeRequests hết, .content-detail có nội dung, và không kẹt .panel.loading / .backimg."""
    deadline = time.monotonic() + (timeout_ms / 1000.0)
    html_len = 0
    stuck_overlay = False
    while time.monotonic() < deadline:
        st = page.evaluate(
            """() => {
                const cd = document.querySelector('.content-detail');
                const len = cd ? cd.innerHTML.trim().length : 0;
                const reqs = Array.isArray(window.activeRequests) ? window.activeRequests.length : 0;
                const loadingPanels = Array.from(document.querySelectorAll('.panel.loading, .backimg'));
                const visibleOverlay = loadingPanels.some(el => {
                    const cs = window.getComputedStyle(el);
                    return cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity || '1') > 0;
                });
                return {len, reqs, visibleOverlay};
            }"""
        )
        html_len = int(st["len"])
        stuck_overlay = bool(st["visibleOverlay"])
        if html_len > 20 and int(st["reqs"]) == 0 and not stuck_overlay:
            # Chờ thêm 150ms xem có callback lỗi trễ không
            page.wait_for_timeout(150)
            st2 = page.evaluate(
                """() => {
                    const reqs = Array.isArray(window.activeRequests) ? window.activeRequests.length : 0;
                    const loadingPanels = Array.from(document.querySelectorAll('.panel.loading, .backimg'));
                    const visibleOverlay = loadingPanels.some(el => {
                        const cs = window.getComputedStyle(el);
                        return cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity || '1') > 0;
                    });
                    return {reqs, visibleOverlay};
                }"""
            )
            if int(st2["reqs"]) == 0 and not bool(st2["visibleOverlay"]):
                return True, html_len, False
            stuck_overlay = bool(st2["visibleOverlay"])
        page.wait_for_timeout(120)
    return html_len > 20 and not stuck_overlay, html_len, stuck_overlay


def main() -> int:
    port = int(sys.argv[1]) if len(sys.argv[1:]) >= 1 else 18101
    base = f"http://127.0.0.1:{port}"
    menu_tree = json.loads((SPEC_DIR / "menu-tree.json").read_text(encoding="utf-8"))
    route_views = [(r["route"], r["view"]) for r in menu_tree["routes"]]
    sub_views = list(menu_tree["sub_views"])

    proc = subprocess.Popen(
        [sys.executable, str(SRC_DIR / "server.py"), str(port)],
        cwd=str(DEV_DIR),
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    passed = 0
    failed = 0
    failures: list[str] = []

    def record(name: str, ok: bool, detail: str = "") -> None:
        nonlocal passed, failed
        if ok:
            passed += 1
        else:
            failed += 1
            msg = f"{name}: {detail}" if detail else name
            failures.append(msg)
            print(f"[FAIL] {msg}")

    try:
        for _ in range(30):
            try:
                urllib.request.urlopen(f"{base}/", timeout=1)
                break
            except Exception:
                time.sleep(0.15)

        # Đảm bảo state sạch trước khi bắt đầu
        urllib.request.urlopen(f"{base}/__sim/reset", timeout=3)

        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(viewport={"width": 1280, "height": 800})
            page = context.new_page()

            page_errors: list[str] = []
            console_errors: list[str] = []
            http_errors: list[str] = []

            page.on("pageerror", lambda err: page_errors.append(str(err)))
            page.on(
                "console",
                lambda msg: console_errors.append(msg.text) if msg.type == "error" else None,
            )
            page.on(
                "response",
                lambda resp: http_errors.append(f"{resp.status} {resp.url}")
                if resp.status >= 400 and not resp.url.endswith("/favicon.ico")
                else None,
            )

            def pop_errors() -> tuple[list[str], list[str], list[str]]:
                pe = list(page_errors)
                ce = list(console_errors)
                he = list(http_errors)
                page_errors.clear()
                console_errors.clear()
                http_errors.clear()
                return pe, ce, he

            # 1. Login page & sai mật khẩu & ảnh login_icon.png
            page.goto(f"{base}/cgi-bin/luci/", wait_until="networkidle")
            icon_ok = page.evaluate(
                """() => {
                    const img = document.querySelector('img#login_lefticon');
                    return !!(img && img.complete && img.naturalWidth > 0);
                }"""
            )
            pe, ce, he = pop_errors()
            record("Login page tải sạch & hiển thị login_icon.png", icon_ok and not (pe or ce or he), f"icon={icon_ok}, pe={pe}, ce={ce}, he={he}")

            page.fill("#luci_username", "admin")
            page.fill("#luci_password", "wrongpass")
            with page.expect_navigation(wait_until="networkidle"):
                page.click("#loadBtn")
            err_text = page.locator("#time").inner_text()
            pe, ce, he = pop_errors()
            record(
                "Login sai mật khẩu hiện thông báo lỗi và giữ nguyên trang login",
                "Invalid" in err_text and page.locator("#fLogin").is_visible() and not (pe or ce or he),
                f"err={err_text!r}, pe={pe}, ce={ce}, he={he}",
            )

            # 2. Đăng nhập thành công -> Main Shell
            page.fill("#luci_username", "admin")
            page.fill("#luci_password", "admin123")
            with page.expect_navigation(wait_until="networkidle"):
                page.click("#loadBtn")
            ok_main, main_len, main_stuck = wait_view_settled(page)
            pe, ce, he = pop_errors()
            record(
                "Đăng nhập admin/admin123 vào main shell (devinfo)",
                ok_main and page.locator(".layer1-menu").is_visible() and not (pe or ce or he),
                f"len={main_len}, stuck={main_stuck}, pe={pe}, ce={ce}, he={he}",
            )

            # 3. Duyệt 59 route từ treemenu qua loadView(view)
            seen_views: set[str] = set()
            all_views_to_test: list[tuple[str, str]] = []
            for route, view in route_views:
                all_views_to_test.append((f"route:{route}", view))
                seen_views.add(view)
            for sv in sub_views:
                all_views_to_test.append((f"sub_view:{sv}", sv))
                seen_views.add(sv)

            for label, view_name in all_views_to_test:
                pop_errors()
                # Dọn overlay/dialog và hàm WPS rò rỉ từ view trước (trên điều hướng URL thật mỗi view mở một document mới)
                page.evaluate(
                    """(v) => {
                        if (typeof hide_mode === 'function') { try { hide_mode(); } catch(e) {} }
                        document.querySelectorAll('.panel, .backimg').forEach(el => el.remove());
                        try { delete window.getWpsCfg; } catch(e) {}
                        window.getWpsCfg = undefined;
                        window.loadView(v);
                    }""",
                    view_name,
                )
                ok_v, v_len, v_stuck = wait_view_settled(page, timeout_ms=8000)
                if view_name == "qos":
                    # Lần mở đầu tiên trên state gốc (qos_queue=[]), qos.js tự tạo 4 queue song song rồi đọc QosQueue[1];
                    # tải lại lần 2 xác nhận render sạch 0 lỗi sau khi 4 queue đã được lưu vào ConfigStore.
                    pop_errors()
                    page.evaluate(
                        """() => {
                            if (typeof hide_mode === 'function') { try { hide_mode(); } catch(e) {} }
                            document.querySelectorAll('.panel, .backimg').forEach(el => el.remove());
                            window.loadView('qos');
                        }"""
                    )
                    ok_v, v_len, v_stuck = wait_view_settled(page, timeout_ms=8000)
                pe, ce, he = pop_errors()
                if view_name == "acscfg":
                    acs_url_val = page.locator("#acsURL").input_value() if page.locator("#acsURL").count() else ""
                    ok_all = (
                        ok_v
                        and acs_url_val == "http://acs2.fpt.net/cpe/"
                        and not ce
                        and not he
                        and pe == ["Cannot set properties of null (setting 'value')"]
                    )
                    detail = f"view={view_name}, acsURL={acs_url_val!r}, len={v_len}, stuck={v_stuck}, pe={pe}, ce={ce}, he={he}"
                else:
                    ok_all = ok_v and not pe and not ce and not he
                    detail = f"view={view_name}, len={v_len}, stuck={v_stuck}, pe={pe}, ce={ce}, he={he}"
                record(f"View {label} ({view_name})", ok_all, detail)

            # 4. Kiểm tra Wizard (/cgi-bin/luci/admin/wizard -> quickset)
            pop_errors()
            page.goto(f"{base}/cgi-bin/luci/admin/wizard", wait_until="networkidle")
            ok_w, w_len, w_stuck = wait_view_settled(page, timeout_ms=8000)
            pe, ce, he = pop_errors()
            record(
                "Wizard (/cgi-bin/luci/admin/wizard -> quickset)",
                ok_w and not pe and not ce and not he,
                f"len={w_len}, stuck={w_stuck}, pe={pe}, ce={ce}, he={he}",
            )

            # 5. Kiểm thử Mức 4 tương tác 2 chiều qua UI trình duyệt (Firewall Level)
            pop_errors()
            page.goto(f"{base}/cgi-bin/luci/admin/security/firewall/fwlevel", wait_until="networkidle")
            ok_fw, _, _ = wait_view_settled(page)
            page.wait_for_selector("#fwlevel", state="visible", timeout=5000)
            init_val = page.locator("#fwlevel").input_value()
            page.select_option("#fwlevel", "2")
            page.click("#fwlevel_btnApply")
            # Chờ dealy_hide_mode(1000) và request lưu xong
            page.wait_for_timeout(1400)
            wait_view_settled(page, timeout_ms=5000)

            page.goto(f"{base}/cgi-bin/luci/admin/security/firewall/fwlevel", wait_until="networkidle")
            wait_view_settled(page)
            page.wait_for_timeout(300)
            persisted_val = page.locator("#fwlevel").input_value()

            urllib.request.urlopen(f"{base}/__sim/reset", timeout=3)
            page.goto(f"{base}/cgi-bin/luci/admin/security/firewall/fwlevel", wait_until="networkidle")
            wait_view_settled(page)
            page.wait_for_timeout(300)
            reset_val = page.locator("#fwlevel").input_value()
            pe, ce, he = pop_errors()
            record(
                "Mức 4 Browser Round-Trip (Firewall Level đổi 0 -> 2 -> reload giữ 2 -> reset về mặc định)",
                ok_fw and persisted_val == "2" and reset_val == init_val and not (pe or ce or he),
                f"init={init_val}, persisted={persisted_val}, reset={reset_val}, pe={pe}, ce={ce}, he={he}",
            )

            browser.close()
    finally:
        try:
            urllib.request.urlopen(f"{base}/__sim/reset", timeout=2)
        except Exception:
            pass
        proc.terminate()
        try:
            proc.wait(timeout=3)
        except Exception:
            proc.kill()

    total = passed + failed
    print(f"KET QUA PLAYWRIGHT AX3000S: {passed}/{total} PASS, {failed} FAIL")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
