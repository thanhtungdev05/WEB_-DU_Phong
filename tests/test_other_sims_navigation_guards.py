import http.client
import re
import subprocess
import sys
import threading
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import run_all


class OtherSimsNavigationGuardTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.httpd = run_all.ThreadingHTTPServer(('127.0.0.1', 0), run_all.MasterDispatcher)
        cls.port = cls.httpd.server_address[1]
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def get(self, path, sim_id):
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
        try:
            conn.request(
                'GET',
                path,
                headers={'Cookie': f'current_sim={sim_id}; ktv_client_id=ktv_other_guard_test'},
            )
            resp = conn.getresponse()
            body = resp.read().decode('utf-8', errors='replace')
            return resp.status, body
        finally:
            conn.close()

    def test_ax3000s_and_ax3000s_ap_rewrite_top_location_and_guard_external_links(self):
        # sim_ax3000s HTML & static JS
        st, html = self.get('/sim_ax3000s/app.html', 'sim_ax3000s')
        self.assertEqual(st, 200)
        self.assertIn('_ftcAx3000sNavGuard', html)

        st_ua, ua_js = self.get('/sim_ax3000s/luci-static/resources/view/skgwfpt/useradmin.js', 'sim_ax3000s')
        self.assertEqual(st_ua, 200)
        self.assertNotIn('top.location.href', ua_js)
        self.assertIn('window.location.href="login.html"', ua_js)

        st_qs, qs_js = self.get('/sim_ax3000s/luci-static/skgwfpt/sk_quickset.js', 'sim_ax3000s')
        self.assertEqual(st_qs, 200)
        self.assertNotIn('top.location.href', qs_js)

        # sim_ax3000s_ap HTML & static JS
        st_ap, html_ap = self.get('/sim_ax3000s_ap/cgi-bin/luci/', 'sim_ax3000s_ap')
        self.assertEqual(st_ap, 200)
        self.assertIn('_LOGIN_PREFIX_JS' if False else 'ftc-ax3000s-ap-login-shim', html_ap)

        st_ap_ua, ap_ua_js = self.get('/sim_ax3000s_ap/luci-static/resources/view/skgwfpt/useradmin.js', 'sim_ax3000s_ap')
        self.assertEqual(st_ap_ua, 200)
        self.assertNotIn('top.location.href', ap_ua_js)
        self.assertIn('_ftcAx3000sApPrefix', ap_ua_js)

        st_ap_qs, ap_qs_js = self.get('/sim_ax3000s_ap/luci-static/skgwfpt/sk_quickset.js', 'sim_ax3000s_ap')
        self.assertEqual(st_ap_qs, 200)
        self.assertNotIn('top.location.href', ap_qs_js)

        # Verify ax3000s guard JS blocks cplusplus.com / wireguard.com / external window.open
        m = re.search(r'<script>(\(function\(\)\{try\{if\(window\._ftcAx3000sNavGuard[\s\S]*?)</script>', html)
        self.assertIsNotNone(m)
        node_test = """
const assert = require('node:assert/strict');
const vm = require('node:vm');
const listeners = {};
let opened = 0;
function mkA(href) {
  const attrs = { href };
  return {
    getAttribute(k) { return attrs[k] ?? null; },
    setAttribute(k, v) { attrs[k] = String(v); },
    removeAttribute(k) { delete attrs[k]; },
    closest() { return this; }
  };
}
const ctx = vm.createContext({
  URL,
  document: { addEventListener(e, fn) { listeners[e] = fn; } },
  window: {
    location: { origin: 'http://127.0.0.1:8080', href: 'http://127.0.0.1:8080/sim_ax3000s/app.html' },
    open(u) { opened += 1; return u; }
  }
});
ctx.window.window = ctx.window;
ctx.window.document = ctx.document;
vm.runInContext(process.argv[1], ctx);

let prevented = false;
listeners.click({
  target: mkA('http://www.cplusplus.com/reference/ctime/strftime/'),
  preventDefault() { prevented = true; },
  stopPropagation() {},
  stopImmediatePropagation() {}
});
assert.equal(prevented, true);
assert.equal(ctx.window.open('http://wireguard.com', '_blank'), null);
assert.equal(opened, 0);
assert.equal(ctx.window.open('/sim_ax3000s/app.html', '_self'), '/sim_ax3000s/app.html');
assert.equal(opened, 1);
console.log('OK_AX3000S_GUARD');
"""
        res = subprocess.run(['node', '-e', node_test, m.group(1)], capture_output=True, text=True, check=True)
        self.assertIn('OK_AX3000S_GUARD', res.stdout)

    def test_be12000_ax3000hv2_ac1000z_ax3000gzv2_guards(self):
        # sim_be12000 view no longer reloads window.top
        st_mlo, mlo_html = self.get('/sim_be12000/?_type=menuView&_tag=WLANMLO', 'sim_be12000')
        self.assertEqual(st_mlo, 200)
        self.assertNotIn('top.location.href = top.location.href', mlo_html)
        self.assertIn('window.location.reload()', mlo_html)

        # sim_be12000 index page includes window.open guard
        st_be, be_html = self.get('/sim_be12000/?autologin=1', 'sim_be12000')
        self.assertEqual(st_be, 200)
        self.assertIn('_ftcZteNavGuard', be_html)

        # sim_ax3000hv2 HTML includes window.open guard
        st_hv2, hv2_html = self.get('/sim_ax3000hv2/cgi-bin/login.asp', 'sim_ax3000hv2')
        self.assertEqual(st_hv2, 200)
        self.assertIn('_ftcHv2NavGuard', hv2_html)

        # ac1000z HTML includes window.open guard
        st_acz, acz_html = self.get('/sim_ac1000z/', 'sim_ac1000z')
        self.assertEqual(st_acz, 200)
        self.assertIn('_ftcAc1000zNavGuard', acz_html)

        # ax3000gz_v2 HTML includes window.open guard
        st_gz2, gz2_html = self.get('/sim_ax3000gz_v2/', 'sim_ax3000gz_v2')
        self.assertEqual(st_gz2, 200)
        self.assertIn('_ftcGzV2NavGuard', gz2_html)


    def test_ac1000hi_ax3000hv2_ax1800gz_strip_top_navigation_and_target_top(self):
        # sim_ac1000HI: login via /cgi-bin/reqLogin cookies then inspect access_auth.asp, tools_system.asp, status.asp & home_lan.asp
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
        try:
            conn.request(
                'GET',
                '/sim_ac1000HI/cgi-bin/reqLogin',
                headers={'Cookie': 'current_sim=sim_ac1000HI; ktv_client_id=ktv_other_guard_test; uid=admin; psw=admin'},
            )
            resp = conn.getresponse()
            resp.read()
            self.assertIn(resp.status, (200, 302))
            cookies = resp.headers.get_all('Set-Cookie') or []
            sid = None
            for c in cookies:
                m = re.search(r'SESSIONID=([^;]+)', c)
                if m:
                    sid = m.group(1)
            self.assertIsNotNone(sid)
        finally:
            conn.close()

        hi_cookie = f'current_sim=sim_ac1000HI; ktv_client_id=ktv_other_guard_test; SESSIONID={sid}'
        for hi_path in (
            '/sim_ac1000HI/cgi-bin/status.asp',
            '/sim_ac1000HI/cgi-bin/access_auth.asp',
            '/sim_ac1000HI/cgi-bin/tools_system.asp',
            '/sim_ac1000HI/cgi-bin/home_lan.asp',
        ):
            st_hi, hi_html = self.get_with_cookie(hi_path, hi_cookie)
            self.assertEqual(st_hi, 200, hi_path)
            self.assertNotRegex(hi_html, r'target\s*=\s*["\']?_top\b')
            self.assertNotRegex(hi_html, r'\b(?:window\.)?top\.(?:window\.)?location\b')
            self.assertNotRegex(hi_html, r'\b(?:window\.)?parent\.(?:window\.)?location\b')
            self.assertIn('_ftcAcHiNavGuard', hi_html)
            self.assertIn('__acHiRoot', hi_html)

        # Verify sim_ac1000HI guard blocks external window.open but allows same-origin popups
        _, hi_wizard_html = self.get_with_cookie('/sim_ac1000HI/cgi-bin/home_wizard.asp', hi_cookie)
        m_hi = re.search(r'<script data-achi-guard="1">([\s\S]*?)</script>', hi_wizard_html)
        self.assertIsNotNone(m_hi)

        # Also verify autologin + ?page= deep-link for Mesh Lab works cleanly with guard intact
        st_hi_auto, hi_auto_html = self.get('/sim_ac1000HI/cgi-bin/index.asp?autologin=1&page=home_lan.asp', 'sim_ac1000HI')
        self.assertEqual(st_hi_auto, 200)
        self.assertIn('/cgi-bin/home_lan.asp', hi_auto_html)
        self.assertIn('_ftcAcHiNavGuard', hi_auto_html)

        # sim_ax3000hv2: multi-ap pages no longer keep target=_top or :window.parent fallback
        hv2_server_src = (ROOT / 'simulators/sim_ax3000hv2/server2.py').read_text(encoding='utf-8')
        self.assertNotIn(':window.parent', hv2_server_src)
        for hv2_path in (
            '/sim_ax3000hv2/cgi-bin/wifi_multi_ap_basic.asp',
            '/sim_ax3000hv2/cgi-bin/wifi_multi_ap_status.asp',
        ):
            st_hv2, hv2_page = self.get(hv2_path, 'sim_ax3000hv2')
            self.assertEqual(st_hv2, 200)
            self.assertNotRegex(hv2_page, r'target\s*=\s*["\']?_top\b')
            self.assertRegex(hv2_page, r'target\s*=\s*["\']?_self\b')

        # sim_ax1800gz: root & views strip top.location/parent.location and guard window.open
        for gz_path in (
            '/sim_ax1800gz/?autologin=1',
            '/sim_ax1800gz/?_type=menuView&_tag=Wan3gConfig.html',
            '/sim_ax1800gz/?_type=menuView&_tag=dms.html',
            '/sim_ax1800gz/?_type=menuView&_tag=iplimit.html',
            '/sim_ax1800gz/?_type=menuView&_tag=mmTopology.html',
        ):
            st_gz, gz_html = self.get(gz_path, 'sim_ax1800gz')
            self.assertEqual(st_gz, 200, gz_path)
            self.assertNotRegex(gz_html, r'\b(?:window\.)?top\.(?:window\.)?location\b')
            self.assertNotRegex(gz_html, r'\b(?:window\.)?parent\.(?:window\.)?location\b')
            self.assertNotRegex(gz_html, r'target\s*=\s*["\']?_top\b')
            if 'autologin=1' in gz_path or 'mmTopology' in gz_path:
                self.assertIn('_ftcAx1800NavGuard', gz_html)

        # sim_ac1000f: strip top.location / parent.location / target=_top & guard window.open
        for f_path in (
            '/sim_ac1000f/cgi-bin/index.asp',
            '/sim_ac1000f/cgi-bin/status.asp',
            '/sim_ac1000f/cgi-bin/access_auth.asp',
            '/sim_ac1000f/cgi-bin/home_lan.asp',
        ):
            st_f, f_html = self.get(f_path, 'sim_ac1000f')
            self.assertEqual(st_f, 200, f_path)
            self.assertNotRegex(f_html, r'target\s*=\s*["\']?_top\b')
            self.assertNotRegex(f_html, r'\b(?:window\.)?top\.(?:window\.)?location\b')
            self.assertNotRegex(f_html, r'\b(?:window\.)?parent\.(?:window\.)?location\b')
            self.assertIn('_ftcAc1000fNavGuard', f_html)
            self.assertIn('__ac1kRoot', f_html)

        # Verify VM behavior of ac1000HI & ac1000f window.open guards
        m_f = re.search(r'<script>(\(function\(\)\{try\{if\(window\._ftcAc1000fNavGuard[\s\S]*?)</script>', f_html)
        self.assertIsNotNone(m_f)
        node_guard_test = """
const assert = require('node:assert/strict');
const vm = require('node:vm');
for (const code of [process.argv[1], process.argv[2]]) {
  let opened = 0;
  const ctx = vm.createContext({
    URL,
    document: { addEventListener() {} },
    location: { pathname: '/sim_test/cgi-bin/status.asp' },
    window: {
      location: { origin: 'http://127.0.0.1:8080', href: 'http://127.0.0.1:8080/sim_test/cgi-bin/status.asp', pathname: '/sim_test/cgi-bin/status.asp' },
      open(u) { opened += 1; return u; }
    }
  });
  ctx.window.window = ctx.window;
  ctx.window.document = ctx.document;
  ctx.window.parent = ctx.window;
  vm.runInContext(code, ctx);
  assert.equal(ctx.window.open('https://evil.example/escape', '_blank'), null);
  assert.equal(opened, 0);
  assert.equal(ctx.window.open('/sim_test/cgi-bin/wizardset.asp', 'Popup'), '/sim_test/cgi-bin/wizardset.asp');
  assert.equal(opened, 1);
}
console.log('OK_OPEN_GUARDS');
"""
        res_g = subprocess.run(['node', '-e', node_guard_test, m_hi.group(1), m_f.group(1)], capture_output=True, text=True, check=True)
        self.assertIn('OK_OPEN_GUARDS', res_g.stdout)

    def get_with_cookie(self, path, cookie_header):
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
        try:
            conn.request('GET', path, headers={'Cookie': cookie_header})
            resp = conn.getresponse()
            body = resp.read().decode('utf-8', errors='replace')
            return resp.status, body
        finally:
            conn.close()


if __name__ == '__main__':
    unittest.main()
