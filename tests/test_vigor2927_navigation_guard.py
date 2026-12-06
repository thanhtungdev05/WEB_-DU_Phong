import http.client
import json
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
import simulators.sim_vigor2927.src.server as vg_srv


class Vigor2927NavigationGuardTests(unittest.TestCase):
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

    def get_text(self, path):
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
        try:
            conn.request(
                'GET',
                path,
                headers={'Cookie': 'current_sim=sim_vigor2927; ktv_client_id=ktv_vg_guard_test'},
            )
            resp = conn.getresponse()
            body = resp.read().decode('utf-8', errors='replace')
            return resp.status, body
        finally:
            conn.close()

    def test_http_pages_inject_guard_and_fix_ipv6_root_redirect(self):
        for path in (
            '/sim_vigor2927/weblogin.htm',
            '/sim_vigor2927/index.htm',
            '/sim_vigor2927/header.htm',
            '/sim_vigor2927/l_m.htm',
        ):
            status, body = self.get_text(path)
            self.assertEqual(status, 200, f'{path} status must be 200')
            self.assertIn('_ftcVgExternalGuard', body, f'{path} missing external guard')
            self.assertEqual(body.count('_ftcVgExternalGuard'), 2, f'{path} guard should not be duplicated')
            # Guard must sit before </head> so <frameset> pages (index.htm) execute it too
            head_close = body.lower().find('</head>')
            guard_pos = body.find('_ftcVgExternalGuard')
            self.assertGreater(head_close, 0)
            self.assertLess(guard_pos, head_close, f'{path} guard must be inside <head>')

        _, lm_body = self.get_text('/sim_vigor2927/l_m.htm')
        self.assertNotIn("bg.location='/'", lm_body)
        self.assertIn("bg.location='index.htm'", lm_body)

    def test_guard_js_blocks_external_draytek_and_allows_internal_popups(self):
        guard_inner = vg_srv._FTC_VG_EXTERNAL_LINK_GUARD_JS.decode('utf-8')
        guard_inner = re.sub(r'^<script>', '', guard_inner)
        guard_inner = re.sub(r'</script>\s*$', '', guard_inner)

        node_script = """
const assert = require('node:assert/strict');
const vm = require('node:vm');

const scriptInner = process.argv[1];
function makeAnchor(href) {
  const attrs = { href };
  return {
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
    setAttribute(k, v) { attrs[k] = String(v); },
    removeAttribute(k) { delete attrs[k]; },
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k); },
    closest() { return this; }
  };
}

const extAnchors = [
  makeAnchor('https://www.draytek.com'),
  makeAnchor('https://www.draytek.com/support/manuals/vigor2927'),
  makeAnchor('https://www.draytek.co.uk/support/downloads/vigor-2927')
];
const safeAnchors = [
  makeAnchor('#'),
  makeAnchor('/sim_vigor2927/doc/console.htm'),
  makeAnchor('/sim_vigor2927/cgi-bin/v2x00.cgi?sFormAuthStr=abc&fid=500')
];
const listeners = {};
let openCalls = 0;

const ctx = vm.createContext({
  URL,
  document: {
    readyState: 'complete',
    querySelectorAll() { return [...extAnchors, ...safeAnchors]; },
    addEventListener(ev, fn) { listeners[ev] = listeners[ev] || []; listeners[ev].push(fn); }
  },
  window: {
    location: { origin: 'http://127.0.0.1:8080', href: 'http://127.0.0.1:8080/sim_vigor2927/header.htm' },
    open(url) { openCalls += 1; return { opened: url }; }
  }
});
ctx.window.window = ctx.window;
ctx.window.document = ctx.document;
vm.runInContext(scriptInner, ctx);

for (const a of extAnchors) {
  assert.equal(a.getAttribute('href'), 'javascript:void(0)');
  assert.ok(a.hasAttribute('data-ftc-blocked-href'));
}
assert.equal(safeAnchors[0].getAttribute('href'), '#');
assert.equal(safeAnchors[1].getAttribute('href'), '/sim_vigor2927/doc/console.htm');

assert.equal(ctx.window.open('https://www.draytek.com', '_blank'), null);
assert.equal(ctx.window.open('https://www.draytek.com/support/manuals/vigor2927', '_blank'), null);
assert.equal(ctx.window.open('https://www.draytek.co.uk/support/downloads/vigor-2927', '_blank'), null);
assert.equal(ctx.window.open('///www.draytek.com/', '_blank'), null);
assert.equal(openCalls, 0);

const consoleWin = ctx.window.open('/doc/console.htm', 'WebConsole');
assert.equal(consoleWin.opened, '/doc/console.htm');
const helpWin = ctx.window.open('/cgi-bin/v2x00.cgi?sFormAuthStr=abc&fid=500', 'helpnote');
assert.equal(helpWin.opened, '/cgi-bin/v2x00.cgi?sFormAuthStr=abc&fid=500');
assert.equal(openCalls, 2);

let prevented = false;
let stopped = false;
listeners.click[0]({
  target: makeAnchor('https://www.draytek.com'),
  preventDefault() { prevented = true; },
  stopPropagation() { stopped = true; },
  stopImmediatePropagation() {}
});
assert.equal(prevented, true);
assert.equal(stopped, true);
console.log('OK_NODE_VG_GUARD');
"""
        res = subprocess.run(
            ['node', '-e', node_script, guard_inner],
            capture_output=True,
            text=True,
            encoding='utf-8',
            check=True,
        )
        self.assertIn('OK_NODE_VG_GUARD', res.stdout)


if __name__ == '__main__':
    unittest.main()
