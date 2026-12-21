import gzip
import hashlib
import http.client
import json
import re
import sys
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlencode

# Some legacy simulator modules read sys.argv[1] as a port at import time.
# Isolate the dispatcher import from unittest's module/discovery arguments.
_original_argv = sys.argv
_saved_api_timeout = os.environ.pop('API_PROXY_TIMEOUT_SECONDS', None) if 'os' in globals() else None
import os
_saved_api_timeout = os.environ.get('API_PROXY_TIMEOUT_SECONDS')
try:
    os.environ['API_PROXY_TIMEOUT_SECONDS'] = '25'
    sys.argv = [sys.argv[0]]
    _repo_root = str(Path(__file__).resolve().parent.parent)
    if _repo_root not in sys.path:
        sys.path.insert(0, _repo_root)
    import run_all
finally:
    sys.argv = _original_argv
    if _saved_api_timeout is None:
        os.environ.pop('API_PROXY_TIMEOUT_SECONDS', None)
    else:
        os.environ['API_PROXY_TIMEOUT_SECONDS'] = _saved_api_timeout


class DispatcherSecurityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(('127.0.0.1', 0), run_all.MasterDispatcher)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.port = cls.server.server_address[1]

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=5)

    def request(self, path, method='GET', headers=None, body=None):
        connection = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
        try:
            connection.request(method, path, body=body, headers=headers or {})
            response = connection.getresponse()
            resp_body = response.read()
            return response.status, dict(response.getheaders()), resp_body
        finally:
            connection.close()

    def test_public_portal_and_dashboard_assets_are_available(self):
        for path in (
            '/',
            '/portal.html',
            '/personal-dashboard.html',
            '/styles.css',
            '/assets/personal-dashboard.css',
            '/assets/personal-dashboard.js',
            '/dashboard/',
            '/dashboard/css/dashboard-professional.css',
            '/dashboard/js/app.js',
            '/dashboard/js/system_monitor.js',
            '/dashboard-authen/js/system_monitor.js',
            '/devices/ax3000s/data.js',
            '/devices/ax3000s_ap/data.js',
            '/devices/ax3000gzv3/data.js',
            '/sim_be6500c/login.html',
            '/sim_ONT_be6500c/login.html',
            '/sim_ONT_be6500c/wifi__general.html',
            '/sim_ONT_be6500c/advanced__lan.html',
        ):
            with self.subTest(path=path):
                status, _, _ = self.request(path)
                self.assertEqual(status, 200)

    def test_liveness_endpoint_does_not_depend_on_database_or_internal_api(self):
        status, headers, body = self.request('/health/live')
        normalized_headers = {key.lower(): value for key, value in headers.items()}

        self.assertEqual(status, 200)
        self.assertEqual(normalized_headers.get('content-type'), 'application/json; charset=utf-8')
        self.assertEqual(body, b'{"ok":true,"service":"dispatcher"}')

        status, _, body = self.request('/health/live', method='HEAD')
        self.assertEqual(status, 200)
        self.assertEqual(body, b'')

        # Backward-compatible alias for older monitors; Docker uses /health/live.
        status, _, _ = self.request('/healthz')
        self.assertEqual(status, 200)

    def test_every_active_device_has_a_non_empty_dispatcher_entry_page(self):
        paths = (
            '/sim_ac1000f/cgi-bin/index.asp?page=home_wan.asp',
            '/sim_ax3000c/',
            '/sim_ax3000gz/cgi-bin/luci/admin/internet/wan',
            '/sim_ax3000hv2/cgi-bin/index.asp?page=home_wan.asp',
            '/sim_ax3000s/app.html',
            '/sim_ax3000s_ap/cgi-bin/luci/',
            '/sim_ac1000HI/cgi-bin/index.asp?page=home_wan.asp',
            '/sim_be6500c/advanced__wan.html',
            '/sim_ONT_be6500c/advanced__wan.html',
        )
        for path in paths:
            with self.subTest(path=path):
                status, _, body = self.request(path)
                self.assertIn(status, (200, 401), path)
                self.assertGreater(len(body), 100, path)

    def test_legacy_frames_and_shared_lan_defaults_do_not_depend_on_mobile_referer(self):
        for simulator in ('sim_ac1000f', 'sim_ax3000hv2'):
            path = f'/{simulator}/cgi-bin/index.asp?page=home_wan.asp'
            status, _, body = self.request(path)
            self.assertEqual(status, 200)
            self.assertIn(f'src="/{simulator}/cgi-bin/'.encode(), body)

        status, _, body = self.request('/sim_ac1000f/cgi-bin/home_lan.asp')
        self.assertEqual(status, 200)
        compact = b' '.join(body.split())
        self.assertRegex(compact, rb'NAME="StartIp"[^>]*VALUE="192\.168\.1\.2"')
        self.assertRegex(compact, rb'NAME="EndIp"[^>]*VALUE="192\.168\.1\.254"')
        self.assertRegex(compact, rb'NAME="dhcp_LeaseTime"[^>]*VALUE="86400"')

    def test_device_rest_path_is_reserved_for_selected_be6500c_simulator(self):
        self.assertFalse(run_all.is_portal_path('/api/v1/data/system/info'))
        self.assertTrue(run_all.is_portal_path('/api/index.php/dashboard'))

        direct_status, _, _ = self.request('/api/v1/data/system/info')
        self.assertEqual(direct_status, 404)

        status, headers, body = self.request(
            '/api/v1/data/system/info',
            headers={'Referer': f'http://127.0.0.1:{self.port}/sim_ONT_be6500c/home__overview.html'},
        )
        self.assertEqual(status, 200)
        self.assertIn('application/json', headers.get('Content-Type', headers.get('content-type', '')))
        self.assertTrue(body)

    def test_dashboard_can_return_to_portal_on_same_keep_alive_connection(self):
        connection = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
        try:
            connection.request('GET', '/dashboard/')
            dashboard_response = connection.getresponse()
            dashboard_response.read()
            self.assertEqual(dashboard_response.status, 200)

            connection.request(
                'GET',
                '/portal.html',
                headers={'Referer': f'http://127.0.0.1:{self.port}/dashboard/'},
            )
            portal_response = connection.getresponse()
            portal_body = portal_response.read()

            self.assertEqual(portal_response.status, 200)
            self.assertIn(b'FTC device simulator portal', portal_body)
        finally:
            connection.close()

    def test_roster_template_download_is_an_attachment(self):
        template_path = '/templates/Mau_Import_KTV.xlsx'
        status, headers, body = self.request(template_path)
        normalized_headers = {key.lower(): value for key, value in headers.items()}

        self.assertEqual(status, 200)
        self.assertEqual(
            normalized_headers.get('content-type'),
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        self.assertTrue(normalized_headers.get('content-disposition', '').startswith('attachment;'))
        self.assertIn('filename="Mau_Import_KTV.xlsx"', normalized_headers['content-disposition'])
        self.assertNotIn('location', normalized_headers)
        self.assertTrue(body.startswith(b'PK\x03\x04'))

        status, headers, body = self.request(template_path, method='HEAD')
        normalized_headers = {key.lower(): value for key, value in headers.items()}
        self.assertEqual(status, 200)
        self.assertTrue(normalized_headers.get('content-disposition', '').startswith('attachment;'))
        self.assertEqual(body, b'')

    def test_directory_template_download_is_an_attachment(self):
        template_path = '/templates/Mau_Import_DanhBa_AdminCN.xlsx'
        status, headers, body = self.request(template_path)
        normalized_headers = {key.lower(): value for key, value in headers.items()}

        self.assertEqual(status, 200)
        self.assertEqual(
            normalized_headers.get('content-type'),
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        self.assertTrue(normalized_headers.get('content-disposition', '').startswith('attachment;'))
        self.assertIn('filename="Mau_Import_DanhBa_AdminCN.xlsx"', normalized_headers['content-disposition'])
        self.assertTrue(body.startswith(b'PK\x03\x04'))

    def test_login_dispatch_redirects_to_login_index_html(self):
        for request_path, expected_location in (
            ('/login', '/login/index.html'),
            ('/login/', '/login/index.html'),
            ('/login/?redirect=%2Fpersonal-dashboard.html', '/login/index.html?redirect=%2Fpersonal-dashboard.html'),
        ):
            with self.subTest(request_path=request_path):
                status, headers, _ = self.request(request_path)
                normalized_headers = {key.lower(): value for key, value in headers.items()}
                self.assertEqual(status, 302)
                self.assertEqual(normalized_headers.get('location'), expected_location)

        # Following the redirect serves the actual login page (no 404).
        status, _, body = self.request('/login/index.html?redirect=%2Fpersonal-dashboard.html')
        self.assertEqual(status, 200)
        self.assertIn(b'iam-login', body)

    def test_source_configuration_and_directory_listing_are_not_public(self):
        for path in (
            '/run_all.py',
            '/.env',
            '/composer.json',
            '/dashboard-authen/DATABASE_SCHEMA.md',
            '/devices/',
        ):
            with self.subTest(path=path):
                status, _, _ = self.request(path)
                self.assertEqual(status, 404)

    def test_encoded_parent_directory_cannot_bypass_public_prefix(self):
        status, _, _ = self.request('/devices/%2e%2e/composer.json')
        self.assertEqual(status, 404)

    def test_security_headers_and_head_are_supported(self):
        status, headers, body = self.request('/styles.css', method='HEAD')
        normalized_headers = {key.lower(): value for key, value in headers.items()}
        self.assertEqual(status, 200)
        self.assertEqual(body, b'')
        self.assertEqual(normalized_headers.get('x-content-type-options'), 'nosniff')
        self.assertEqual(normalized_headers.get('x-frame-options'), 'SAMEORIGIN')
        self.assertIn("frame-ancestors 'self'", normalized_headers.get('content-security-policy', ''))

        stylesheet = Path(run_all.BASE_DIR) / 'dashboard-authen' / 'css' / 'dashboard-professional.css'
        asset_version = hashlib.sha256(stylesheet.read_bytes()).hexdigest()[:16]
        status, headers, body = self.request(
            f'/dashboard/css/dashboard-professional.css?v={asset_version}',
            method='HEAD',
        )
        normalized_headers = {key.lower(): value for key, value in headers.items()}
        self.assertEqual(status, 200)
        self.assertEqual(body, b'')
        self.assertIn('immutable', normalized_headers.get('cache-control', ''))

        status, headers, _ = self.request(
            '/dashboard/css/dashboard-professional.css?v=legacy-manual-version',
            method='HEAD',
        )
        normalized_headers = {key.lower(): value for key, value in headers.items()}
        self.assertEqual(status, 200)
        self.assertEqual(normalized_headers.get('cache-control'), 'no-cache')

        status, headers, _ = self.request('/portal.html', method='HEAD')
        normalized_headers = {key.lower(): value for key, value in headers.items()}
        self.assertEqual(status, 200)
        self.assertEqual(normalized_headers.get('cache-control'), 'no-cache, must-revalidate')
        self.assertNotIn('no-store', normalized_headers.get('cache-control', ''))

        last_modified = normalized_headers.get('last-modified')
        self.assertTrue(last_modified)
        status, _, body = self.request(
            '/portal.html',
            headers={'If-Modified-Since': last_modified},
        )
        self.assertEqual(status, 304)
        self.assertEqual(body, b'')

    def test_ax3000cv2_static_assets_are_cacheable_but_state_endpoints_are_not(self):
        cookie = {'Cookie': 'ftc_session=cache-test-technician'}
        status, headers, body = self.request(
            '/sim_ax3000c/js/chunk-vendors.9b4ab5b7.1726822665278.js?v=' + run_all.ax3000c.ASSET_V,
            headers=cookie,
        )
        normalized_headers = {key.lower(): value for key, value in headers.items()}
        self.assertEqual(status, 200)
        self.assertTrue(body)
        self.assertIn('immutable', normalized_headers.get('cache-control', ''))
        self.assertNotIn('no-store', normalized_headers.get('cache-control', ''))
        self.assertNotIn('set-cookie', normalized_headers)

        # Requests WITHOUT cookies must NEVER emit Set-Cookie on static assets (so Cloudflare CDN caches them)
        status_no_ck, headers_no_ck, body_no_ck = self.request(
            '/sim_ax3000c/js/chunk-vendors.9b4ab5b7.1726822665278.js?v=' + run_all.ax3000c.ASSET_V,
        )
        headers_no_ck_lower = {key.lower(): value for key, value in headers_no_ck.items()}
        self.assertEqual(status_no_ck, 200)
        self.assertTrue(body_no_ck)
        self.assertNotIn('set-cookie', headers_no_ck_lower)
        self.assertIn('immutable', headers_no_ck_lower.get('cache-control', ''))

        status_css, headers_css, _ = self.request('/sim_ax3000c/css/app.06c49f94.css?v=' + run_all.ax3000c.ASSET_V)
        headers_css_lower = {key.lower(): value for key, value in headers_css.items()}
        self.assertEqual(status_css, 200)
        self.assertNotIn('set-cookie', headers_css_lower)
        self.assertIn('immutable', headers_css_lower.get('cache-control', ''))

        status_css_raw, headers_css_raw, _ = self.request('/sim_ax3000c/css/app.06c49f94.css')
        headers_css_raw_lower = {key.lower(): value for key, value in headers_css_raw.items()}
        self.assertEqual(status_css_raw, 200)
        self.assertNotIn('set-cookie', headers_css_raw_lower)

        status, headers, _ = self.request(
            '/sim_ax3000c/ftc-dat-bai?bai=2',
            headers=cookie,
        )
        normalized_headers = {key.lower(): value for key, value in headers.items()}
        self.assertEqual(status, 200)
        self.assertEqual(normalized_headers.get('cache-control'), 'no-store')

    def test_large_json_response_supports_gzip_without_compressing_workbooks(self):
        source = b'{"data":"' + (b'x' * 4096) + b'"}'
        encoded, compressed = run_all.encode_api_response(
            source,
            content_type='application/json; charset=utf-8',
            accept_encoding='br, gzip',
        )
        self.assertTrue(compressed)
        self.assertLess(len(encoded), len(source))
        self.assertEqual(gzip.decompress(encoded), source)

        workbook, workbook_compressed = run_all.encode_api_response(
            source,
            content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            accept_encoding='gzip',
        )
        self.assertFalse(workbook_compressed)
        self.assertEqual(workbook, source)

    def test_static_assets_support_gzip_compression_when_accepted(self):
        # Uncompressed request
        raw_status, raw_headers, raw_body = self.request('/styles.css')
        raw_headers_lower = {k.lower(): v for k, v in raw_headers.items()}
        self.assertEqual(raw_status, 200)
        self.assertNotIn('content-encoding', raw_headers_lower)

        # Gzip-compressed request
        gz_status, gz_headers, gz_body = self.request('/styles.css', headers={'Accept-Encoding': 'gzip, deflate'})
        gz_headers_lower = {k.lower(): v for k, v in gz_headers.items()}
        self.assertEqual(gz_status, 200)
        self.assertEqual(gz_headers_lower.get('content-encoding'), 'gzip')
        self.assertIn('Accept-Encoding', gz_headers_lower.get('vary', ''))
        self.assertLess(len(gz_body), len(raw_body))
        self.assertEqual(gzip.decompress(gz_body), raw_body)

        # Binary workbook is NOT compressed
        wb_status, wb_headers, _ = self.request(
            '/templates/Mau_Import_KTV.xlsx',
            headers={'Accept-Encoding': 'gzip'},
        )
        wb_headers_lower = {k.lower(): v for k, v in wb_headers.items()}
        self.assertEqual(wb_status, 200)
        self.assertNotIn('content-encoding', wb_headers_lower)

    def test_ax3000s_ap_dispatcher_routing_login_ubus_and_reset(self):
        ktv_id = 'disp-ax3000s-ap-test-1'
        base_cookie = f'ktv_client_id={ktv_id}; current_sim=sim_ax3000s_ap'

        # 1. Login page served via dispatcher prefix
        st_login, _, body_login = self.request('/sim_ax3000s_ap/cgi-bin/luci/', headers={'Cookie': base_cookie})
        self.assertEqual(st_login, 200)
        self.assertIn(b'id="fLogin"', body_login)
        self.assertIn(b'id="luci_username"', body_login)

        # 2. Authenticate via POST /sim_ax3000s_ap/cgi-bin/luci -> 302 Location + sysauth cookie
        form = urlencode({'luci_username': 'admin', 'luci_password': 'admin'})
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
        try:
            conn.request(
                'POST',
                '/sim_ax3000s_ap/cgi-bin/luci',
                body=form,
                headers={
                    'Cookie': base_cookie,
                    'Content-Type': 'application/x-www-form-urlencoded',
                },
            )
            resp_post = conn.getresponse()
            resp_post.read()
            st_post = resp_post.status
            loc = resp_post.getheader('Location', '')
            set_cookies = resp_post.headers.get_all('Set-Cookie', [])
        finally:
            conn.close()
        self.assertEqual(st_post, 302)
        self.assertIn('/sim_ax3000s_ap/cgi-bin/luci/', loc)
        joined_cookies = '; '.join(set_cookies)
        m_sid = re.search(r'sysauth=([a-fA-F0-9]{32})', joined_cookies)
        self.assertIsNotNone(m_sid, f'Expected 32-hex sysauth cookie, got {set_cookies!r}')
        sid = m_sid.group(1)

        auth_cookie = f'{base_cookie}; sysauth={sid}'
        st_main, _, body_main = self.request('/sim_ax3000s_ap/cgi-bin/luci/', headers={'Cookie': auth_cookie})
        self.assertEqual(st_main, 200)
        self.assertIn(b'ftc-ax3000s-ap-portal-shim', body_main)

        # 3. Direct /ubus request with current_sim=sim_ax3000s_ap cookie routes to sim_ax3000s_ap (not ax3000c)
        rpc_set = json.dumps({
            'jsonrpc': '2.0',
            'id': 1,
            'method': 'call',
            'params': [sid, 'rtweb.wifi', 'wlanBasicSet', {'bss': [{'band': '2.4G', 'index': 1, 'ssid': 'FPT_AP_DISP_TEST'}]}],
        })
        st_ubus, _, body_ubus = self.request(
            '/ubus',
            method='POST',
            headers={'Cookie': auth_cookie, 'Content-Type': 'application/json'},
            body=rpc_set,
        )
        self.assertEqual(st_ubus, 200)
        self.assertEqual(json.loads(body_ubus.decode('utf-8'))['result'][0], 0)

        rpc_get = json.dumps({
            'jsonrpc': '2.0',
            'id': 2,
            'method': 'call',
            'params': [sid, 'rtweb.wifi', 'wlanBasicGet', {'band': '2.4G'}],
        })
        st_get, _, body_get = self.request(
            '/ubus',
            method='POST',
            headers={'Cookie': auth_cookie, 'Content-Type': 'application/json'},
            body=rpc_get,
        )
        self.assertEqual(st_get, 200)
        self.assertEqual(json.loads(body_get.decode('utf-8'))['result'][1]['bss'][0]['ssid'], 'FPT_AP_DISP_TEST')

        # 4. Reset endpoint restores factory store for this KTV client
        st_rst, _, _ = self.request('/sim_ax3000s_ap/api/reset', method='POST', headers={'Cookie': base_cookie})
        self.assertEqual(st_rst, 200)
        st_get_after, _, body_get_after = self.request(
            '/ubus',
            method='POST',
            headers={'Cookie': base_cookie, 'Content-Type': 'application/json'},
            body=rpc_get,
        )
        self.assertEqual(st_get_after, 200)
        self.assertNotEqual(json.loads(body_get_after.decode('utf-8'))['result'][1]['bss'][0]['ssid'], 'FPT_AP_DISP_TEST')

    def test_ax3000gzv3_dispatcher_routing_login_ubus_reset_and_isolation(self):
        import base64
        from cryptography.hazmat.primitives import serialization
        from cryptography.hazmat.primitives.asymmetric import padding as asym_padding
        from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

        def login_via_dispatcher(ktv_id):
            base_cookie = f'ktv_client_id={ktv_id}; current_sim=sim_ax3000gzv3'
            st_unauth, _, body_unauth = self.request(
                '/sim_ax3000gzv3/cgi-bin/luci/',
                headers={'Cookie': base_cookie},
            )
            self.assertEqual(st_unauth, 403)
            self.assertIn(b'Welcome to F6201B. Please login.', body_unauth)

            st_pk, _, body_pk = self.request(
                '/sim_ax3000gzv3/cgi-bin/luci/get_pubkey',
                headers={'Cookie': base_cookie},
            )
            self.assertEqual(st_pk, 200)
            pubkey_pem = json.loads(body_pk.decode('utf-8'))['pubkey']
            pub_obj = serialization.load_pem_public_key(pubkey_pem.encode('ascii'))
            pwd_cipher = base64.b64encode(
                pub_obj.encrypt(b'admin', asym_padding.PKCS1v15())
            ).decode('ascii')

            form = urlencode({'luci_username': 'admin', 'luci_password': pwd_cipher})
            conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
            try:
                conn.request(
                    'POST',
                    '/sim_ax3000gzv3/cgi-bin/luci/',
                    body=form,
                    headers={
                        'Cookie': base_cookie,
                        'Content-Type': 'application/x-www-form-urlencoded',
                    },
                )
                resp_post = conn.getresponse()
                resp_post.read()
                st_post = resp_post.status
                loc = resp_post.getheader('Location', '')
                set_cookies = resp_post.headers.get_all('Set-Cookie', [])
            finally:
                conn.close()
            self.assertEqual(st_post, 302)
            self.assertIn('/sim_ax3000gzv3/cgi-bin/luci/', loc)
            m_sid = re.search(r'sysauth_http=([a-fA-F0-9]{32})', '; '.join(set_cookies))
            self.assertIsNotNone(m_sid, f'Expected sysauth_http cookie, got {set_cookies!r}')
            sid = m_sid.group(1)
            auth_cookie = f'{base_cookie}; sysauth_http={sid}'
            st_home, _, body_home = self.request(
                '/sim_ax3000gzv3/cgi-bin/luci/',
                headers={'Cookie': auth_cookie},
            )
            self.assertEqual(st_home, 200)
            self.assertIn(sid.encode('ascii'), body_home)
            return base_cookie, auth_cookie, sid

        def aes_dec(b64_str, key_str, iv_str):
            b_key = hashlib.sha256(key_str.encode('utf-8')).digest()
            b_iv = hashlib.sha256(iv_str.encode('utf-8')).digest()[:16]
            dec = Cipher(algorithms.AES(b_key), modes.CBC(b_iv)).decryptor()
            pt = dec.update(base64.b64decode(b64_str)) + dec.finalize()
            return pt.rstrip(b'\x00').decode('utf-8')

        base_a, auth_a, sid_a = login_via_dispatcher('disp-ax3000gzv3-a')
        base_b, auth_b, sid_b = login_via_dispatcher('disp-ax3000gzv3-b')

        # Unprefixed /ubus/ with current_sim=sim_ax3000gzv3 routes to sim_ax3000gzv3
        rpc_set = json.dumps([{
            'jsonrpc': '2.0',
            'id': 1,
            'method': 'call',
            'params': [sid_a, 'uci', 'set', {'config': 'network', 'section': 'wan', 'values': {'username': 'ktv-a-pppoe'}}],
        }])
        st_set, _, _ = self.request(
            '/ubus/',
            method='POST',
            headers={'Cookie': auth_a, 'Content-Type': 'application/json'},
            body=rpc_set,
        )
        self.assertEqual(st_set, 200)
        st_cfm, _, _ = self.request(
            f'/cgi-bin/luci/admin/uci/confirm?sid={sid_a}',
            method='POST',
            headers={'Cookie': auth_a},
            body=b'',
        )
        self.assertEqual(st_cfm, 200)

        def get_wan_user(cookie_hdr, sid):
            rpc_get = json.dumps([{
                'jsonrpc': '2.0',
                'id': 2,
                'method': 'call',
                'params': [sid, 'uci', 'get', {'config': 'network', 'section': 'wan', 'option': 'username'}],
            }])
            st_g, _, body_g = self.request(
                '/ubus/',
                method='POST',
                headers={'Cookie': cookie_hdr, 'Content-Type': 'application/json'},
                body=rpc_get,
            )
            self.assertEqual(st_g, 200)
            res = json.loads(body_g.decode('utf-8'))[0]['result']
            return json.loads(aes_dec(res[1], sid[:8], sid[-8:]))['value']

        self.assertEqual(get_wan_user(auth_a, sid_a), 'ktv-a-pppoe')
        self.assertNotEqual(get_wan_user(auth_b, sid_b), 'ktv-a-pppoe')

        # Prefix-preserving HTML, stale sysauth_http fallback, and LuCI tools/protocol modules
        st_wan, _, body_wan = self.request(
            '/sim_ax3000gzv3/cgi-bin/luci/admin/internet/wan',
            headers={'Cookie': f'sysauth_http=stale0000000000000000000000000000; {auth_a}'},
        )
        self.assertEqual(st_wan, 200)
        self.assertIn(rb'\/sim_ax3000gzv3\/cgi-bin\/luci', body_wan)
        self.assertIn(rb'\/sim_ax3000gzv3\/ubus\/', body_wan)
        for mod_path in (
            '/sim_ax3000gzv3/luci-static/resources/tools/widgets.js',
            '/sim_ax3000gzv3/luci-static/resources/tools/network.js',
            '/sim_ax3000gzv3/luci-static/resources/tools/firewall.js',
            '/sim_ax3000gzv3/luci-static/resources/tools/prng.js',
            '/sim_ax3000gzv3/luci-static/resources/protocol/wireguard.js',
        ):
            st_mod, _, _ = self.request(mod_path)
            self.assertEqual(st_mod, 200, f'Expected {mod_path} to return 200')

        # Resetting ktv-b must not affect ktv-a
        st_rst_b, _, _ = self.request('/sim_ax3000gzv3/sim-reset-session', method='POST', headers={'Cookie': base_b})
        self.assertEqual(st_rst_b, 200)
        self.assertEqual(get_wan_user(auth_a, sid_a), 'ktv-a-pppoe')

        # Resetting ktv-a invalidates old session and restores default state for ktv-a
        st_rst_a, _, _ = self.request('/sim_ax3000gzv3/sim-reset-session', method='POST', headers={'Cookie': base_a})
        self.assertEqual(st_rst_a, 200)
        st_after, _, _ = self.request('/sim_ax3000gzv3/cgi-bin/luci/', headers={'Cookie': auth_a})
        self.assertEqual(st_after, 403)
        _, auth_a2, sid_a2 = login_via_dispatcher('disp-ax3000gzv3-a')
        self.assertNotEqual(get_wan_user(auth_a2, sid_a2), 'ktv-a-pppoe')

    def test_mikrotik_webfig_and_jsproxy_routing(self):
        """WebFig, jsproxy, and MikroTik assets must route to sim_mikrotik_hexs without hijacking."""
        # 1. /webfig/ routes to MikroTik even with another device cookie
        st_webfig, _, body_webfig = self.request('/webfig/', headers={'Cookie': 'current_sim=sim_ax3000hv2'})
        self.assertEqual(st_webfig, 200)
        self.assertIn(b'WebFig', body_webfig)
        self.assertIn(b'Storage.prototype', body_webfig)
        self.assertIn(b'_ftcMkSafeClear', body_webfig)
        self.assertIn(b'_ftcMkInitSessionPatched', body_webfig)
        self.assertIn(b'_ftcMkStaticCache', body_webfig)
        self.assertIn(b'/sim_mikrotik_hexs/index.html', body_webfig)
        self.assertIn(b'_ftcMkExternalGuard', body_webfig)

        # 1a-ext. MikroTik login and license HTML must also include external navigation guard
        for mk_path in ('/sim_mikrotik_hexs/index.html', '/sim_mikrotik_hexs/help/license.html'):
            st_mk_html, _, body_mk_html = self.request(mk_path)
            self.assertEqual(st_mk_html, 200)
            self.assertIn(b'_ftcMkExternalGuard', body_mk_html)

        # 1a. Heavy WebFig schema (.jg ~795 KB raw) is gzipped in RAM and marked immutable
        st_jg, hdrs_jg, body_jg = self.request(
            '/webfig/roteros-6fb93413ec27.jg',
            headers={'Accept-Encoding': 'gzip'},
        )
        norm_jg = {k.lower(): v for k, v in hdrs_jg.items()}
        self.assertEqual(st_jg, 200)
        self.assertEqual(norm_jg.get('content-encoding'), 'gzip')
        self.assertIn('immutable', norm_jg.get('cache-control', ''))
        self.assertLess(len(body_jg), 150000)
        self.assertGreater(len(gzip.decompress(body_jg)), 750000)

        # 1b. Background reset of another device (e.g. ONT AC1000F on portal boot) must NOT overwrite current_sim cookie
        st_bg_reset, hdrs_bg_reset, _ = self.request(
            '/sim_ac1000f/api/reset',
            method='POST',
            headers={
                'Cookie': 'current_sim=sim_mikrotik_hexs; ktv_client_id=ktv_test_mk',
                'X-FTC-Simulator-Reset': 'current-session',
            },
        )
        self.assertEqual(st_bg_reset, 200)
        set_cookies = [v for k, v in hdrs_bg_reset.items() if k.lower() == 'set-cookie']
        self.assertFalse(
            any('current_sim=' in c for c in set_cookies),
            f'Background reset must not emit current_sim Set-Cookie: {set_cookies}',
        )

        # 2. Standalone MikroTik assets route to MikroTik without referer
        st_winbox, _, _ = self.request('/winbox.png')
        self.assertEqual(st_winbox, 200)

        # 3. Unit test detect_simulator directly for referer and jsproxy fallback
        handler = run_all.MasterDispatcher.__new__(run_all.MasterDispatcher)
        handler.path = '/jsproxy'
        handler.headers = {}
        self.assertEqual(handler.detect_simulator(), 'sim_mikrotik_hexs')

        handler.path = '/webfig/curve255-541e54a862be.js'
        handler.headers = {'Referer': 'http://127.0.0.1:8080/webfig/'}
        self.assertEqual(handler.detect_simulator(), 'sim_mikrotik_hexs')

    def test_dispatcher_timeout_and_no_ktv_cookie_on_health_or_api(self):
        self.assertEqual(run_all.MasterDispatcher.timeout, 15)
        self.assertLessEqual(run_all.DISPATCHER_KEEPALIVE_IDLE_TIMEOUT, 5.0)
        self.assertGreaterEqual(run_all.DISPATCHER_MAX_THREADS, 96)
        status, headers, _ = self.request('/health/live')
        normalized = {k.lower(): v for k, v in headers.items()}
        self.assertEqual(status, 200)
        self.assertNotIn('set-cookie', normalized)

    def test_portal_serves_single_immutable_device_bundle_over_http(self):
        status, headers, body = self.request('/portal.html', headers={'Accept-Encoding': 'gzip'})
        normalized = {k.lower(): v for k, v in headers.items()}
        self.assertEqual(status, 200)
        self.assertEqual(normalized.get('content-encoding'), 'gzip')
        html = gzip.decompress(body).decode('utf-8')
        self.assertNotIn('devices/ac1000f/lessons/bai1.js', html)
        self.assertIn('src="app.js?v=', html)
        m = re.search(r'<script src="(/assets/portal-devices-bundle\.[0-9a-f]{16}\.js)"></script>', html)
        self.assertIsNotNone(m, 'Served portal.html must reference the combined device bundle')
        bundle_url = m.group(1)

        b_status, b_headers, b_body = self.request(
            bundle_url,
            headers={'Accept-Encoding': 'gzip', 'Cookie': 'current_sim=sim_mikrotik_hexs'},
        )
        b_norm = {k.lower(): v for k, v in b_headers.items()}
        self.assertEqual(b_status, 200)
        self.assertEqual(b_norm.get('content-encoding'), 'gzip')
        self.assertIn('immutable', b_norm.get('cache-control', ''))
        self.assertNotIn('set-cookie', b_norm)
        bundle_js = gzip.decompress(b_body).decode('utf-8')
        self.assertIn('DEVICE_MIKROTIK_HEXS', bundle_js)
        self.assertIn('DEVICE_AX3000GZV3', bundle_js)
        self.assertIn('window.DEVICES', bundle_js)

        miss_status, _, _ = self.request('/assets/portal-devices-bundle.0000000000000000.js')
        self.assertEqual(miss_status, 404)

        fox_match = re.search(r'(/assets/fox-runner-sprite\.png\?v=[0-9a-f]{16})', html)
        self.assertIsNotNone(fox_match, 'Served portal.html must reference versioned fox-runner-sprite.png')
        f_status, f_headers, f_body = self.request(fox_match.group(1))
        f_norm = {k.lower(): v for k, v in f_headers.items()}
        self.assertEqual(f_status, 200)
        self.assertEqual(f_norm.get('content-type'), 'image/png')
        self.assertIn('immutable', f_norm.get('cache-control', ''))
        self.assertGreater(len(f_body), 1000)

    def test_end_headers_preserves_upstream_security_headers_without_duplicates(self):
        handler = run_all.MasterDispatcher.__new__(run_all.MasterDispatcher)
        handler.path = '/admin/'
        handler.headers = {}
        handler._ktv_id = 'test-client'
        handler._headers_buffer = [
            b'HTTP/1.1 200 OK\r\n',
            b'X-Frame-Options: DENY\r\n',
        ]
        added = []
        handler.send_header = lambda k, v: added.append((k, v))
        orig_end = run_all.SimpleHTTPRequestHandler.end_headers
        run_all.SimpleHTTPRequestHandler.end_headers = lambda self_: None
        try:
            handler.end_headers()
        finally:
            run_all.SimpleHTTPRequestHandler.end_headers = orig_end
        header_names = [k.lower() for k, _ in added]
        self.assertNotIn('x-frame-options', header_names)
        self.assertIn('x-content-type-options', header_names)
        self.assertNotIn('set-cookie', header_names)

    def test_proxy_streaming_decision_and_lru_gzip_cache(self):
        # Binary / workbook / already-encoded payloads stream directly instead of buffering.
        self.assertTrue(run_all._should_stream_proxy_response(
            content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            accept_encoding='gzip',
            method='GET',
            status=200,
        ))
        self.assertTrue(run_all._should_stream_proxy_response(
            content_type='application/json',
            content_encoding='gzip',
            accept_encoding='gzip',
            method='GET',
            status=200,
        ))
        # Compressible JSON with gzip-capable client stays on the compression path.
        self.assertFalse(run_all._should_stream_proxy_response(
            content_type='application/json; charset=utf-8',
            accept_encoding='br, gzip',
            method='GET',
            status=200,
        ))
        # Static gzip cache uses OrderedDict LRU eviction.
        self.assertIsInstance(run_all.STATIC_GZIP_CACHE, run_all.OrderedDict)

    def test_oversized_mesh_lab_request_body_returns_413(self):
        status, _, _ = self.request(
            '/api/mesh-lab/topology',
            method='POST',
            headers={
                'Content-Type': 'application/json',
                'Content-Length': str(run_all.MAX_PROXY_REQUEST_BODY_BYTES + 1),
            },
            body=b'',
        )
        self.assertEqual(status, 413)

    def test_free_tier_memory_and_pool_bounds(self):
        self.assertTrue(issubclass(run_all.DualStackServer, run_all._BoundedPoolHTTPServerMixin))
        self.assertLessEqual(run_all.STATIC_GZIP_CACHE_MAX_BYTES, 4 * 1024 * 1024)
        self.assertLessEqual(run_all.API_PROXY_TIMEOUT_SECONDS, 30)
        self.assertGreaterEqual(run_all.DJANGO_START_TIMEOUT_SECONDS, 20.0)
        self.assertTrue(callable(run_all.stop_lazy_django_admin))


if __name__ == '__main__':
    unittest.main()
