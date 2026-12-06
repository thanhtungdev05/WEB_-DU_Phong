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


if __name__ == '__main__':
    unittest.main()
