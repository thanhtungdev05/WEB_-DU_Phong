#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Verification test for MikroTik hEX S routing, fallback dispatch, and anti-collision in MasterDispatcher."""

import http.client
import sys
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent

_orig_argv = sys.argv
try:
    sys.argv = [sys.argv[0]]
    if str(REPO_ROOT) not in sys.path:
        sys.path.insert(0, str(REPO_ROOT))
    import run_all
finally:
    sys.argv = _orig_argv


class MikrotikRoutingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), run_all.MasterDispatcher)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.port = cls.server.server_address[1]

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=5)

    def request(self, path, method="GET", body=None, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        req_headers = dict(headers or {})
        conn.request(method, path, body=body, headers=req_headers)
        resp = conn.getresponse()
        raw = resp.read()
        conn.close()
        return resp.status, raw

    def test_01_direct_sim_prefix(self):
        status, body = self.request("/sim_mikrotik_hexs/index.html")
        self.assertEqual(status, 200)
        self.assertIn(b"RouterOS", body)

    def test_02_webfig_fallback_without_cookies(self):
        status, body = self.request("/webfig/")
        self.assertEqual(status, 200)
        self.assertIn(b"WebFig", body)

    def test_03_jsproxy_routed_to_mikrotik_not_404(self):
        # Even with no cookies and referer /webfig/, jsproxy must reach mikrotik (returns 400 or 200, never 404)
        status, body = self.request("/jsproxy", method="POST", body=b"test", headers={"Referer": f"http://127.0.0.1:{self.port}/webfig/"})
        self.assertNotEqual(status, 404, "POST /jsproxy must not return 404")
        self.assertEqual(status, 400, "Mikrotik server returns 400 for invalid binary jsproxy payload")

    def test_04_anti_collision_with_other_sim_cookie(self):
        # If student has another simulator open in another tab, current_sim is ax3000hv2
        headers = {
            "Cookie": "current_sim=sim_ax3000hv2",
            "Referer": f"http://127.0.0.1:{self.port}/webfig/"
        }
        status, body = self.request("/webfig/", headers=headers)
        self.assertEqual(status, 200)
        self.assertIn(b"WebFig", body)

        status_post, _ = self.request("/jsproxy", method="POST", body=b"test", headers=headers)
        self.assertNotEqual(status_post, 404, "/jsproxy must not collide into sim_ax3000hv2")
        self.assertEqual(status_post, 400)

    def test_05_mikrotik_assets(self):
        for asset in ["/winbox.png", "/mikrotik_logo.png", "/license.png"]:
            status, body = self.request(asset)
            self.assertEqual(status, 200, f"{asset} should be served successfully")
            self.assertGreater(len(body), 50)


if __name__ == "__main__":
    unittest.main()
