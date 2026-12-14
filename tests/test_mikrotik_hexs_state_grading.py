import http.client
import json
import sys
import threading
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import run_all
import simulators.mikrotik_hexs.src.server as mk_srv


def _ip_u32(ip_str: str) -> int:
    a, b, c, d = [int(x) for x in ip_str.split('.')]
    return a | (b << 8) | (c << 16) | (d << 24)


class MikroTikStateGradingTests(unittest.TestCase):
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

    def get_json(self, path, ktv_id):
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
        try:
            conn.request(
                'GET',
                path,
                headers={'Cookie': f'current_sim=sim_mikrotik_hexs; ktv_client_id={ktv_id}'},
            )
            resp = conn.getresponse()
            body = resp.read().decode('utf-8')
            return resp.status, {k.lower(): v for k, v in resp.getheaders()}, json.loads(body)
        finally:
            conn.close()

    def test_ftc_trang_thai_decodes_bai4_bai5_bai6_and_isolates_ktv(self):
        ktv_a = 'ktv_mk_state_A'
        ktv_b = 'ktv_mk_state_B'
        key_a = f'cookie:ktv_client_id:{ktv_a}'
        key_b = f'cookie:ktv_client_id:{ktv_b}'
        mk_srv.dat_lai_factory_ktv(key_a)
        mk_srv.dat_lai_factory_ktv(key_b)

        kho_a = mk_srv._kho_cua_ktv(key_a)

        # 1. Bai 5 out-of-order writes into KHO (simulate Apply without OK)
        id_wan2 = kho_a.them_dong(mk_srv.DD_BANG_DT, {0xFE0010: (33, b'ra-wan2'), 0x02: (1, True)}, 1026)
        id_wan1 = kho_a.them_dong(mk_srv.DD_BANG_DT, {0xFE0010: (33, b'ra-wan1'), 0x02: (1, True)}, 1026)

        # Routes added before Mangle
        kho_a.them_dong((44, 21), {
            0x105: (41, {'the': [(0xFEFF20, 8, 0), (0xFEFF25, 9, 0)]}),
            0x10D: (41, {'the': [(0xFEFF22, 9, 10)]}),  # pppoe-out2
            0x4F: (8, id_wan2),
        }, 2147483700)
        kho_a.them_dong((44, 21), {
            0x105: (41, {'the': [(0xFEFF20, 8, 0), (0xFEFF25, 9, 0)]}),
            0x10D: (41, {'the': [(0xFEFF22, 9, 9)]}),   # pppoe-out1
            0x4F: (8, id_wan1),
        }, 2147483700)

        # Mangle rules added after Routes
        kho_a.them_dong((20, 7), {
            0x27: (33, b'prerouting'),
            0x1A2: (1, True),
            0x32: (8, _ip_u32('192.168.1.101')),
            0x33: (8, 0xFFFFFFFF),
            0x28: (9, 36),
            0x3F0: (8, id_wan2),
        }, 10)
        kho_a.them_dong((20, 7), {
            0x27: (33, b'prerouting'),
            0x1A2: (1, True),
            0x32: (8, _ip_u32('192.168.1.100')),
            0x33: (8, 0xFFFFFFFF),
            0x28: (9, 36),
            0x3F0: (8, id_wan1),
        }, 10)

        # 2. Bai 4 writes into KHO (DHCP Network, IP Pool, Address)
        kho_a.sua_dong((23, 2), 1, {
            0x01: (8, _ip_u32('192.168.10.0')),
            0x02: (8, 0x00FFFFFF),
            0x03: (136, [_ip_u32('192.168.10.1')]),
        })
        kho_a.sua_dong((84, 2), 1, {
            0x0B: (136, [_ip_u32('192.168.10.10'), _ip_u32('192.168.10.254')]),
        })
        kho_a.sua_dong((20, 1), 2, {
            0x01: (8, _ip_u32('192.168.10.1')),
            0x03: (8, 0x00FFFFFF),
            0x02: (8, _ip_u32('192.168.10.0')),
        })

        # 3. Bai 6 writes into KHO (Hairpin first, then NAT Port)
        kho_a.them_dong((20, 5), {
            0x27: (33, b'srcnat'),
            0x1A2: (1, True), 0x32: (8, _ip_u32('192.168.1.0')), 0x33: (8, 0x00FFFFFF),
            0x1A3: (1, True), 0x34: (8, _ip_u32('192.168.1.10')), 0x35: (8, 0xFFFFFFFF),
            0x194: (1, True), 0x0B: (9, 6),
            0x1B8: (1, True), 0x63: (136, [8080, 8080]),
            0x28: (9, 21),
        }, 10)
        kho_a.them_dong((20, 5), {
            0xFE0009: (33, b'Camera'),
            0x27: (33, b'dstnat'),
            0x194: (1, True), 0x0B: (9, 6),
            0x1B8: (1, True), 0x63: (136, [8080, 8080]),
            0x190: (1, True), 0x01: (9, 9),  # pppoe-out1
            0x28: (9, 22),
            0x3EE: (1, True), 0x3E8: (8, _ip_u32('192.168.1.10')), 0x3E9: (8, 0xFFFFFFFF),
            0x3EF: (1, True), 0x3EA: (9, 8080), 0x3EB: (9, 8080),
        }, 10)

        st_a, hdr_a, data_a = self.get_json(f'/sim_mikrotik_hexs/ftc_trang_thai?_ktv={ktv_a}', ktv_a)
        self.assertEqual(st_a, 200)
        self.assertEqual(hdr_a.get('cache-control'), 'no-store')
        self.assertNotIn('set-cookie', hdr_a)

        # Verify Bai 5 decoded fields
        b5 = data_a['bai5']
        self.assertTrue(any(t['name'] == 'ra-wan1' and t['fib'] is True for t in b5['routing_tables']))
        self.assertTrue(any(t['name'] == 'ra-wan2' and t['fib'] is True for t in b5['routing_tables']))
        self.assertTrue(any(
            m['chain'] == 'prerouting' and m['src_address'] == '192.168.1.100/32'
            and m['action'] == 'mark-routing' and m['new_routing_mark'] == 'ra-wan1'
            for m in b5['mangle_rules']
        ))
        self.assertTrue(any(
            r['dst_address'] == '0.0.0.0/0' and r['gateway'] == '%pppoe-out2' and r['routing_table'] == 'ra-wan2'
            for r in b5['routes']
        ))

        # Verify Bai 4 decoded fields
        b4 = data_a['bai4']
        self.assertTrue(any(a['interface'] == 'bridge-LAN' and a['address'] == '192.168.10.1/24' and a['network'] == '192.168.10.0' for a in b4['addresses']))
        self.assertTrue(any(p['name'] == 'dhcp-pool-lan' and p['addresses'] == '192.168.10.10-192.168.10.254' for p in b4['pools']))
        self.assertTrue(any(n['address'] == '192.168.10.0/24' and n['gateway'] == '192.168.10.1' for n in b4['dhcp_networks']))

        # Verify Bai 6 decoded fields
        b6 = data_a['bai6']
        self.assertTrue(any(
            n['comment'] == 'Camera' and n['chain'] == 'dstnat' and n['protocol'] == 'tcp'
            and n['dst_port'] == '8080' and n['in_interface'] == 'pppoe-out1'
            and n['action'] == 'dst-nat' and n['to_addresses'] == '192.168.1.10' and n['to_ports'] == '8080'
            for n in b6['nat_rules']
        ))
        self.assertTrue(any(
            n['chain'] == 'srcnat' and n['src_address'] == '192.168.1.0/24'
            and n['dst_address'] == '192.168.1.10/32' and n['protocol'] == 'tcp'
            and n['dst_port'] == '8080' and n['action'] == 'masquerade'
            for n in b6['nat_rules']
        ))

        # Verify KTV B isolation
        st_b, _, data_b = self.get_json(f'/sim_mikrotik_hexs/ftc_trang_thai?bai=5&_ktv={ktv_b}', ktv_b)
        self.assertEqual(st_b, 200)
        self.assertFalse(any(t['name'] in ('ra-wan1', 'ra-wan2') for t in data_b['bai5']['routing_tables']))

    def post_json(self, path, payload, ktv_id):
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
        try:
            body = json.dumps(payload).encode('utf-8')
            conn.request(
                'POST',
                path,
                body=body,
                headers={
                    'Content-Type': 'application/json',
                    'Content-Length': str(len(body)),
                    'Cookie': f'current_sim=sim_mikrotik_hexs; ktv_client_id={ktv_id}',
                },
            )
            resp = conn.getresponse()
            resp_body = resp.read().decode('utf-8')
            return resp.status, {k.lower(): v for k, v in resp.getheaders()}, json.loads(resp_body)
        finally:
            conn.close()

    def test_range_network_decoding_and_bai5_pending_table_reconcile(self):
        # 1. Real WebFig range:1 [ip, ip] must NOT turn into /9 or /10
        self.assertEqual(mk_srv._dinh_dang_khoang_mang(_ip_u32('192.168.1.100'), _ip_u32('192.168.1.100')), '192.168.1.100')
        self.assertEqual(mk_srv._dinh_dang_khoang_mang(_ip_u32('192.168.1.101'), _ip_u32('192.168.1.101')), '192.168.1.101')
        self.assertEqual(mk_srv._dinh_dang_khoang_mang(_ip_u32('192.168.1.0'), _ip_u32('192.168.1.255')), '192.168.1.0/24')
        self.assertEqual(mk_srv._dinh_dang_khoang_mang(0, 0xFFFFFFFF), '0.0.0.0/0')
        self.assertEqual(mk_srv._dinh_dang_khoang_mang(_ip_u32('192.168.1.10'), _ip_u32('192.168.1.20')), '192.168.1.10-192.168.1.20')

        # 2. Reverse order (3 -> 2 -> 1) via pending tables + WebFig range:1 Mangle
        ktv_rev = 'ktv_mk_bai5_reverse_321'
        key_rev = f'cookie:ktv_client_id:{ktv_rev}'
        mk_srv.dat_lai_factory_ktv(key_rev)

        st1, hdr1, r1 = self.post_json(f'/sim_mikrotik_hexs/ftc_bang_cho?_ktv={ktv_rev}', {'name': 'ra-wan1'}, ktv_rev)
        st2, _, r2 = self.post_json(f'/sim_mikrotik_hexs/ftc_bang_cho?_ktv={ktv_rev}', {'name': 'ra-wan2'}, ktv_rev)
        st1_dup, _, r1_dup = self.post_json(f'/sim_mikrotik_hexs/ftc_bang_cho?_ktv={ktv_rev}', {'name': 'ra-wan1'}, ktv_rev)
        self.assertEqual(st1, 200)
        self.assertEqual(st2, 200)
        self.assertEqual(hdr1.get('cache-control'), 'no-store')
        self.assertTrue(r1['pending'])
        self.assertEqual(r1['id'], r1_dup['id'])
        self.assertNotEqual(r1['id'], r2['id'])

        kho = mk_srv._kho_cua_ktv(key_rev)
        # Step 3 first: IP > Routes using pending IDs
        kho.them_dong((44, 21), {
            0x105: (41, {'the': [(0xFEFF20, 8, 0), (0xFEFF25, 9, 0)]}),
            0x10D: (41, {'the': [(0xFEFF22, 9, 9)]}),
            0x4F: (8, r1['id']),
        }, 2147483700)
        kho.them_dong((44, 21), {
            0x105: (41, {'the': [(0xFEFF20, 8, 0), (0xFEFF25, 9, 0)]}),
            0x10D: (41, {'the': [(0xFEFF22, 9, 10)]}),
            0x4F: (8, r2['id']),
        }, 2147483700)

        # Step 2 second: IP > Firewall > Mangle with real WebFig [ip, ip] (range: 1)
        kho.them_dong((20, 7), {
            0x27: (33, b'prerouting'),
            0x1A2: (1, True),
            0x32: (8, _ip_u32('192.168.1.100')),
            0x33: (8, _ip_u32('192.168.1.100')),
            0x28: (9, 36),
            0x3F0: (8, r1['id']),
        }, 29)
        kho.them_dong((20, 7), {
            0x27: (33, b'prerouting'),
            0x1A2: (1, True),
            0x32: (8, _ip_u32('192.168.1.101')),
            0x33: (8, _ip_u32('192.168.1.101')),
            0x28: (9, 36),
            0x3F0: (8, r2['id']),
        }, 29)

        # Before Step 1: Routes & Mangle pass, Part 1 MUST NOT exist yet!
        _, _, st_mid = self.get_json(f'/sim_mikrotik_hexs/ftc_trang_thai?bai=5&_ktv={ktv_rev}', ktv_rev)
        b5_mid = st_mid['bai5']
        self.assertFalse(any(t['name'] in ('ra-wan1', 'ra-wan2') for t in b5_mid['routing_tables']))
        self.assertTrue(any(r['routing_table'] == 'ra-wan1' and r['gateway'] == '%pppoe-out1' for r in b5_mid['routes']))
        self.assertTrue(any(r['routing_table'] == 'ra-wan2' and r['gateway'] == '%pppoe-out2' for r in b5_mid['routes']))
        self.assertTrue(any(m['src_address'] == '192.168.1.100' and m['new_routing_mark'] == 'ra-wan1' for m in b5_mid['mangle_rules']))
        self.assertTrue(any(m['src_address'] == '192.168.1.101' and m['new_routing_mark'] == 'ra-wan2' for m in b5_mid['mangle_rules']))
        self.assertIn(str(r1['id']), b5_mid['pending_tables'])

        # Step 1 last: create ra-wan1 and ra-wan2 via _xu_ly_ghi -> reconciles pending IDs!
        mk_srv._KHO_CONTEXT.key = key_rev
        mk_srv._xu_ly_ghi(
            list(mk_srv.DD_BANG_DT),
            mk_srv.L_THEM_DONG,
            [(0xFE0010, 0x21, b'ra-wan1'), (0x02, 0x01, True)],
            1,
            0,
        )
        mk_srv._xu_ly_ghi(
            list(mk_srv.DD_BANG_DT),
            mk_srv.L_THEM_DONG,
            [(0xFE0010, 0x21, b'ra-wan2'), (0x02, 0x01, True)],
            2,
            0,
        )

        _, _, st_done = self.get_json(f'/sim_mikrotik_hexs/ftc_trang_thai?bai=5&_ktv={ktv_rev}', ktv_rev)
        b5_done = st_done['bai5']
        self.assertEqual(b5_done['pending_tables'], {})
        self.assertTrue(any(t['name'] == 'ra-wan1' and t['fib'] is True for t in b5_done['routing_tables']))
        self.assertTrue(any(t['name'] == 'ra-wan2' and t['fib'] is True for t in b5_done['routing_tables']))
        self.assertTrue(any(m['src_address'] == '192.168.1.100' and m['new_routing_mark'] == 'ra-wan1' and m['new_routing_mark_id'] < 0x40000000 for m in b5_done['mangle_rules']))
        self.assertTrue(any(r['gateway'] == '%pppoe-out2' and r['routing_table'] == 'ra-wan2' and r['routing_table_id'] < 0x40000000 for r in b5_done['routes']))

        # Reset b?i 5 clears bang_cho cleanly
        self.post_json(f'/sim_mikrotik_hexs/ftc_bang_cho?_ktv={ktv_rev}', {'name': 'tam-thoi'}, ktv_rev)
        self.get_json(f'/sim_mikrotik_hexs/ftc_dat_lai?bai=5&_ktv={ktv_rev}', ktv_rev)
        _, _, st_reset = self.get_json(f'/sim_mikrotik_hexs/ftc_trang_thai?bai=5&_ktv={ktv_rev}', ktv_rev)
        self.assertEqual(st_reset['bai5']['pending_tables'], {})


if __name__ == '__main__':
    unittest.main()
