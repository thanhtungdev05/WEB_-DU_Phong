/**
 * tests/test_mikrotik_hexs_bai5.js
 * Kiểm thử chi tiết Bài 5: Cấu hình Policy Routing (MikroTik hEX S)
 * - 45 bước tooltip tuần tự theo mô hình PBR 2-PC / 2-WAN thực tế
 * - Kiểm tra quy trình chuẩn: Nhấn Apply lưu cấu hình trước, sau đó nhấn OK đóng form
 * - Kiểm tra bước nhập Dst. Address: 0.0.0.0/0 và Gateway: %pppoe-out1 / %pppoe-out2
 * - Đầy đủ 3 phần cấu hình:
 *     + Phần 1: Routing > Tables (Tạo 2 bảng ra-wan1 và ra-wan2, FIB = yes)
 *     + Phần 2: IP > Firewall > Mangle (Tạo 2 luật Mangle mark routing: PC1 100 -> ra-wan1, PC2 101 -> ra-wan2)
 *     + Phần 3: IP > Routes (Tạo 2 Default Route: 0.0.0.0/0 qua %pppoe-out1 và %pppoe-out2)
 * - Cơ chế chấm điểm customGrading (3 tiêu chí)
 * - Cơ chế đặt lại phiên (session reset) qua mkBai5Reset() và app.js
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT_DIR = path.resolve(__dirname, '..');

// 1. Nạp code bài học và tooltip
const lessonCode = fs.readFileSync(path.join(ROOT_DIR, 'devices/mikrotik_hexs/lessons/bai5.js'), 'utf8');
const tooltipCode = fs.readFileSync(path.join(ROOT_DIR, 'devices/mikrotik_hexs/tooltips/bai5.js'), 'utf8');

const sandbox = {
  window: {},
  document: {
    querySelectorAll: () => [],
    querySelector: () => null
  },
  setInterval: () => 1,
  setTimeout: () => 1
};
sandbox.window = sandbox;

vm.createContext(sandbox);
vm.runInContext(tooltipCode, sandbox);
vm.runInContext(lessonCode, sandbox);

console.log('--- TEST 1: NẠP VÀ KIỂM TRA METADATA BÀI 5 ---');
const lesson = sandbox.window.DEVICE_MIKROTIK_HEXS_LESSONS.find(l => l.id === 'mikrotik_hexs-bai5');
assert.ok(lesson, 'Bài mikrotik_hexs-bai5 phải được đăng ký vào DEVICE_MIKROTIK_HEXS_LESSONS');
assert.equal(lesson.title, 'Cấu hình Policy Routing');
assert.ok(lesson.instructions.some(txt => txt.includes('mikrotik_pbr_diagram.jpg')), 'Hướng dẫn bài học phải có ảnh sơ đồ mikrotik_pbr_diagram.jpg');
assert.ok(lesson.instructions.some(txt => txt.includes('192.168.1.100')), 'Hướng dẫn bài học phải chứa yêu cầu PC 1 (192.168.1.100)');
assert.ok(lesson.instructions.some(txt => txt.includes('192.168.1.101')), 'Hướng dẫn bài học phải chứa yêu cầu PC 2 (192.168.1.101)');
assert.ok(lesson.instructions.some(txt => txt.includes('%pppoe-out1')), 'Hướng dẫn bài học phải chứa %pppoe-out1');
assert.ok(lesson.instructions.some(txt => txt.includes('%pppoe-out2')), 'Hướng dẫn bài học phải chứa %pppoe-out2');
console.log('✔ Metadata và hướng dẫn bài 5 chuẩn xác.');

console.log('\n--- TEST 2: KIỂM TRA 45 BƯỚC TOOLTIPS TUẦN TỰ (APPLY -> OK, DST. ADDRESS, %PPPOE-OUT) ---');
const tooltips = sandbox.window.TOOLTIPS_MIKROTIK_HEXS['mikrotik_hexs-bai5'];
assert.ok(Array.isArray(tooltips), 'Danh sách tooltips phải là mảng');
console.log(`- Tổng số tooltips: ${tooltips.length}`);

const stepTexts = tooltips.map(t => t.text);

// Phần 1: Bước 1 đến Bước 12 (Routing > Tables)
assert.ok(stepTexts.includes('Bước 1: Chọn menu Routing'), 'Có Bước 1: Chọn menu Routing');
assert.ok(stepTexts.includes('Bước 2: Chọn mục Tables'), 'Có Bước 2: Chọn mục Tables');
assert.ok(stepTexts.includes('Bước 3: Chọn Add New để tạo bảng định tuyến 1 (ra-wan1)'), 'Có Bước 3: Add New bảng 1');
assert.ok(stepTexts.includes('Bước 4: Nhập Name: ra-wan1'), 'Có Bước 4: Nhập Name: ra-wan1');
assert.ok(stepTexts.includes('Bước 5: Tích chọn ô FIB'), 'Có Bước 5: Tích chọn ô FIB');
assert.ok(stepTexts.includes('Bước 6: Nhấn Apply để lưu bảng ra-wan1'), 'Có Bước 6: Nhấn Apply lưu bảng 1');
assert.ok(stepTexts.includes('Bước 7: Nhấn OK để đóng cửa sổ bảng ra-wan1'), 'Có Bước 7: Nhấn OK đóng bảng 1');
assert.ok(stepTexts.includes('Bước 8: Tiếp tục chọn Add New để tạo bảng định tuyến 2 (ra-wan2)'), 'Có Bước 8: Add New bảng 2');
assert.ok(stepTexts.includes('Bước 9: Nhập Name: ra-wan2'), 'Có Bước 9: Nhập Name: ra-wan2');
assert.ok(stepTexts.includes('Bước 10: Tích chọn ô FIB'), 'Có Bước 10: Tích chọn ô FIB');
assert.ok(stepTexts.includes('Bước 11: Nhấn Apply để lưu bảng ra-wan2'), 'Có Bước 11: Nhấn Apply lưu bảng 2');
assert.ok(stepTexts.includes('Bước 12: Nhấn OK để đóng cửa sổ bảng ra-wan2'), 'Có Bước 12: Nhấn OK đóng bảng 2');

// Phần 2: Bước 13 đến Bước 31 (IP > Firewall > Mangle)
assert.ok(stepTexts.includes('Bước 13: Chọn menu IP'), 'Có Bước 13: Chọn menu IP');
assert.ok(stepTexts.includes('Bước 14: Chọn mục Firewall'), 'Có Bước 14: Chọn mục Firewall');
assert.ok(stepTexts.includes('Bước 15: Chọn tab Mangle'), 'Có Bước 15: Chọn tab Mangle');
assert.ok(stepTexts.includes('Bước 16: Chọn Add New để tạo luật Mangle cho PC 1'), 'Có Bước 16: Add New Mangle PC 1');
assert.ok(stepTexts.includes('Bước 17: Bấm mở khóa ô Src. Address'), 'Có Bước 17: Mở khóa Src. Address PC 1');
assert.ok(stepTexts.includes('Bước 18: Nhập Src. Address: 192.168.1.100'), 'Có Bước 18: Nhập Src. Address 192.168.1.100');
assert.ok(stepTexts.includes('Bước 19: Nhấn khối Action để mở rộng tùy chọn Action'), 'Có Bước 19: Mở khối Action PC 1');
assert.ok(stepTexts.includes('Bước 20: Chọn Action: mark routing'), 'Có Bước 20: Chọn Action mark routing');
assert.ok(stepTexts.includes('Bước 21: Chọn New Routing Mark: ra-wan1'), 'Có Bước 21: Chọn New Routing Mark: ra-wan1');
assert.ok(stepTexts.includes('Bước 22: Nhấn Apply để lưu cấu hình luật PC 1'), 'Có Bước 22: Nhấn Apply lưu Mangle PC 1');
assert.ok(stepTexts.includes('Bước 23: Nhấn OK để đóng cửa sổ luật Mangle PC 1'), 'Có Bước 23: Nhấn OK đóng Mangle PC 1');

assert.ok(stepTexts.includes('Bước 24: Tiếp tục chọn Add New để tạo luật Mangle cho PC 2'), 'Có Bước 24: Add New Mangle PC 2');
assert.ok(stepTexts.includes('Bước 25: Bấm mở khóa ô Src. Address'), 'Có Bước 25: Mở khóa Src. Address PC 2');
assert.ok(stepTexts.includes('Bước 26: Nhập Src. Address: 192.168.1.101'), 'Có Bước 26: Nhập Src. Address 192.168.1.101');
assert.ok(stepTexts.includes('Bước 27: Nhấn khối Action để mở rộng tùy chọn Action'), 'Có Bước 27: Mở khối Action PC 2');
assert.ok(stepTexts.includes('Bước 28: Chọn Action: mark routing'), 'Có Bước 28: Chọn Action mark routing');
assert.ok(stepTexts.includes('Bước 29: Chọn New Routing Mark: ra-wan2'), 'Có Bước 29: Chọn New Routing Mark: ra-wan2');
assert.ok(stepTexts.includes('Bước 30: Nhấn Apply để lưu cấu hình luật PC 2'), 'Có Bước 30: Nhấn Apply lưu Mangle PC 2');
assert.ok(stepTexts.includes('Bước 31: Nhấn OK để đóng cửa sổ luật Mangle PC 2'), 'Có Bước 31: Nhấn OK đóng Mangle PC 2');

// Phần 3: Bước 32 đến Bước 45 (IP > Routes)
assert.ok(stepTexts.includes('Bước 32: Chọn menu IP'), 'Có Bước 32: Chọn menu IP');
assert.ok(stepTexts.includes('Bước 33: Chọn mục Routes'), 'Có Bước 33: Chọn mục Routes');
assert.ok(stepTexts.includes('Bước 34: Chọn Add New để tạo tuyến đường cho WAN 1'), 'Có Bước 34: Add New Route WAN 1');
assert.ok(stepTexts.includes('Bước 35: Nhập Dst. Address: 0.0.0.0/0'), 'Có Bước 35: Nhập Dst. Address 0.0.0.0/0 WAN 1');
assert.ok(stepTexts.includes('Bước 36: Nhập Gateway: %pppoe-out1'), 'Có Bước 36: Nhập Gateway: %pppoe-out1');
assert.ok(stepTexts.includes('Bước 37: Chọn Routing Table: ra-wan1'), 'Có Bước 37: Routing Table ra-wan1');
assert.ok(stepTexts.includes('Bước 38: Nhấn Apply để lưu cấu hình tuyến WAN 1'), 'Có Bước 38: Nhấn Apply tuyến WAN 1');
assert.ok(stepTexts.includes('Bước 39: Nhấn OK để đóng cửa sổ tuyến WAN 1'), 'Có Bước 39: Nhấn OK tuyến WAN 1');

assert.ok(stepTexts.includes('Bước 40: Tiếp tục chọn Add New để tạo tuyến đường cho WAN 2'), 'Có Bước 40: Add New Route WAN 2');
assert.ok(stepTexts.includes('Bước 41: Nhập Dst. Address: 0.0.0.0/0'), 'Có Bước 41: Nhập Dst. Address 0.0.0.0/0 WAN 2');
assert.ok(stepTexts.includes('Bước 42: Nhập Gateway: %pppoe-out2'), 'Có Bước 42: Nhập Gateway: %pppoe-out2');
assert.ok(stepTexts.includes('Bước 43: Chọn Routing Table: ra-wan2'), 'Có Bước 43: Routing Table ra-wan2');
assert.ok(stepTexts.includes('Bước 44: Nhấn Apply để lưu cấu hình tuyến WAN 2'), 'Có Bước 44: Nhấn Apply tuyến WAN 2');
assert.ok(stepTexts.includes('Bước 45: Nhấn OK để đóng cửa sổ tuyến WAN 2 và hoàn thành bài tập'), 'Có Bước 45: Nhấn OK tuyến WAN 2');

console.log('✔ Toàn bộ 45 bước hướng dẫn Apply -> OK, Dst. Address và %pppoe-out được định nghĩa chuẩn xác.');

console.log('\n--- TEST 3: KIỂM TRA CHẤM ĐIỂM CUSTOMGRADING VÀ LƯU TRẠNG THÁI ---');
const customGrading = lesson.grading.customGrading;
assert.equal(typeof customGrading, 'function', 'customGrading phải là hàm');

// Trạng thái 1: Chưa cấu hình gì
sandbox.window.mkBai5Reset();
let resInitial = customGrading([]);
assert.equal(resInitial.passed, false, 'Chưa làm gì thì passed phải là false');
assert.equal(resInitial.score, 0, 'Chưa làm gì thì score = 0');
assert.equal(resInitial.passedCount, 0, 'passedCount = 0');
console.log('✔ Trạng thái ban đầu: chưa đạt, điểm = 0%.');

// Trạng thái 2: Đã lưu bảng ra-wan1 và ra-wan2 (Phần 1)
sandbox.window._FTC_MK5_BANG1_SAVED = true;
sandbox.window._FTC_MK5_BANG2_SAVED = true;
let resPart1 = customGrading([]);
assert.equal(resPart1.passed, false, 'Chỉ xong Phần 1 thì chưa đạt');
assert.equal(resPart1.passedCount, 1, 'passedCount = 1');
assert.equal(resPart1.score, 33, 'Xong Phần 1 điểm = 33%');
console.log('✔ Xong Phần 1 (Routing Tables ra-wan1 & ra-wan2): 1/3 tiêu chí, điểm = 33%.');

// Trạng thái 3: Đã lưu luật Mangle cho cả 2 PC (Phần 2)
sandbox.window._FTC_MK5_MANGLE1_SAVED = true;
sandbox.window._FTC_MK5_MANGLE2_SAVED = true;
let resPart2 = customGrading([]);
assert.equal(resPart2.passed, false, 'Chỉ xong Phần 1 + 2 thì chưa đạt');
assert.equal(resPart2.passedCount, 2, 'passedCount = 2');
assert.equal(resPart2.score, 67, 'Xong Phần 1 + 2 điểm = 67%');
console.log('✔ Xong Phần 2 (Firewall Mangle PC1 & PC2): 2/3 tiêu chí, điểm = 67%.');

// Trạng thái 4: Đã lưu cả 2 tuyến Default Route (Phần 3)
sandbox.window._FTC_MK5_ROUTE1_SAVED = true;
sandbox.window._FTC_MK5_ROUTE2_SAVED = true;
let resPart3 = customGrading([]);
assert.equal(resPart3.passed, true, 'Xong cả 3 phần thì passed = true');
assert.equal(resPart3.passedCount, 3, 'passedCount = 3');
assert.equal(resPart3.score, 100, 'Xong cả 3 phần điểm = 100%');
console.log('✔ Xong Phần 3 (IP Routes WAN1 & WAN2): 3/3 tiêu chí, điểm = 100%, PASSED.');

console.log('\n--- TEST 4: KIỂM TRA ĐẶT LẠI PHIÊN (SESSION RESET) ---');
sandbox.window.mkBai5Reset();
assert.equal(sandbox.window._FTC_MK5_BANG1_SAVED, false, '_FTC_MK5_BANG1_SAVED đã reset về false');
assert.equal(sandbox.window._FTC_MK5_BANG2_SAVED, false, '_FTC_MK5_BANG2_SAVED đã reset về false');
assert.equal(sandbox.window._FTC_MK5_MANGLE1_SAVED, false, '_FTC_MK5_MANGLE1_SAVED đã reset về false');
assert.equal(sandbox.window._FTC_MK5_MANGLE2_SAVED, false, '_FTC_MK5_MANGLE2_SAVED đã reset về false');
assert.equal(sandbox.window._FTC_MK5_ROUTE1_SAVED, false, '_FTC_MK5_ROUTE1_SAVED đã reset về false');
assert.equal(sandbox.window._FTC_MK5_ROUTE2_SAVED, false, '_FTC_MK5_ROUTE2_SAVED đã reset về false');
assert.equal(sandbox.window._FTC_MK5_ROUTE1_APPLIED, false, '_FTC_MK5_ROUTE1_APPLIED đã reset về false');
assert.equal(sandbox.window._FTC_MK5_ROUTE2_APPLIED, false, '_FTC_MK5_ROUTE2_APPLIED đã reset về false');
assert.equal(sandbox.window._FTC_MK5_MANGLE1_APPLIED, false, '_FTC_MK5_MANGLE1_APPLIED đã reset về false');
assert.equal(sandbox.window._FTC_MK5_MANGLE2_APPLIED, false, '_FTC_MK5_MANGLE2_APPLIED đã reset về false');
assert.equal(sandbox.window._FTC_MK5_DS_BANG, null, '_FTC_MK5_DS_BANG đã reset về null');
assert.equal(sandbox.window._FTC_MK5_DS_TUYEN, null, '_FTC_MK5_DS_TUYEN đã reset về null');
assert.equal(sandbox.window._FTC_MK5_DS_MANGLE, null, '_FTC_MK5_DS_MANGLE đã reset về null');
console.log('✔ Hàm mkBai5Reset() xóa sạch trạng thái phiên làm việc.');

console.log('\n--- TEST 5: KIỂM TRA TÍCH HỢP TRONG APP.JS VÀ PORTAL.HTML ---');
const appJsCode = fs.readFileSync(path.join(ROOT_DIR, 'app.js'), 'utf8');
assert.ok(appJsCode.includes('mkBai5Reset'), 'app.js phải gọi mkBai5Reset() khi reset phiên');
assert.ok(appJsCode.includes('_FTC_MK5_BANG1_SAVED = false'), 'app.js phải xóa biến cờ Bài 5 khi reset');

const portalCode = fs.readFileSync(path.join(ROOT_DIR, 'portal.html'), 'utf8');
assert.ok(portalCode.includes('devices/mikrotik_hexs/tooltips/bai5.js'), 'portal.html phải nhúng tooltips/bai5.js');
assert.ok(portalCode.includes('devices/mikrotik_hexs/lessons/bai5.js'), 'portal.html phải nhúng lessons/bai5.js');
console.log('✔ app.js và portal.html đã tích hợp đầy đủ.');

console.log('\n--- TEST 6: CHẾ ĐỘ THỰC HÀNH CHẤM THEO KHO THẬT (MỌI THỨ TỰ, APPLY/OK, KHÔNG MẤT DỮ LIỆU) ---');
sandbox.window.ftcLayCheDo = () => 'practice';
sandbox.window.mkBai5Reset();
sandbox.window._ftcCurrentAttemptId = 'attempt-pbr-001';

// 6a. Giả lập làm phần 2 (ra-wan2) trước rồi reload iframe trong cùng phiên -> KHÔNG được gọi ftc_dat_lai
let resetCalls = 0;
sandbox.window._FTC_MK5_ATTEMPT_ID = 'attempt-pbr-001';
sandbox.window._FTC_MK5_BANG2_SAVED = true;
const mockSimWin = {
  location: { hash: '#Routing:Tables' },
  document: {
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {}
  },
  setInterval: () => 1,
  fetch: () => { resetCalls += 1; return Promise.resolve({ ok: true }); }
};
lesson.onSimLoad(mockSimWin);
assert.equal(resetCalls, 0, 'Làm ra-wan2 trước trong cùng phiên không được reset dữ liệu');
assert.equal(sandbox.window._FTC_MK5_BANG2_SAVED, true, 'Cờ _FTC_MK5_BANG2_SAVED phải được giữ nguyên');

// 6b. KHO thiếu FIB trên ra-wan1 dù đủ Routes + Mangle vẫn phải FAIL
sandbox.window._ftcMkKhoState = {
  bai5: {
    routing_tables: [
      { id: 1001, name: 'ra-wan2', fib: true, disabled: false },
      { id: 1002, name: 'ra-wan1', fib: false, disabled: false }
    ],
    routes: [
      { id: 2001, dst_address: '0.0.0.0/0', gateway: '%pppoe-out2', routing_table: 'ra-wan2', disabled: false, dynamic: false },
      { id: 2002, dst_address: '0.0.0.0/0', gateway: '%pppoe-out1', routing_table: 'ra-wan1', disabled: false, dynamic: false }
    ],
    mangle_rules: [
      { id: 3001, chain: 'prerouting', src_address: '192.168.1.101/32', action: 'mark-routing', new_routing_mark: 'ra-wan2', disabled: false, dynamic: false },
      { id: 3002, chain: 'prerouting', src_address: '192.168.1.100/32', action: 'mark-routing', new_routing_mark: 'ra-wan1', disabled: false, dynamic: false }
    ]
  }
};
let resNoFib = customGrading([{ location: { hash: '#IP:Routes.new' }, querySelectorAll: () => [] }]);
assert.equal(resNoFib.passed, false, 'Thiếu tích FIB trên ra-wan1 phải chấm FAIL');
assert.equal(resNoFib.totalRules, 18, 'Bài 5 thực hành phải chấm chi tiết 18 tiêu chí ô nhập');
assert.equal(resNoFib.passedCount, 17, 'Chỉ thiếu 1 ô FIB phải đạt 17/18');
const failedFib = resNoFib.details.find(d => d.id === 'mk5_b1_fib');
assert.equal(failedFib.passed, false);
assert.ok(failedFib.actual.includes('Chưa tích'), 'Cột thực tế phải chỉ rõ Chưa tích (no)');

// 6c. KHO đủ hết (dù làm ngược Routes trước Mangle, WAN2 trước WAN1, và đang mở dialog) -> PHẢI PASS 100%
sandbox.window._ftcMkKhoState.bai5.routing_tables[1].fib = true;
let resKhoPass = customGrading([{ location: { hash: '#IP:Firewall.Mangle.new' }, querySelectorAll: () => [] }]);
assert.equal(resKhoPass.passed, true, 'Thực hành chấm theo KHO phải PASS bất kể thứ tự bước hay đang mở dialog');
assert.equal(resKhoPass.score, 100);
assert.equal(resKhoPass.passedCount, 18);
console.log('✔ Chế độ Thực hành Bài 5 chấm KHO chuẩn: kiểm tra đủ FIB/prerouting/mark-routing/gateway và chấp nhận mọi thứ tự.');

console.log('\n--- TEST 7: MỞ KHÓA CẢ 6 THỨ TỰ TRONG THỰC HÀNH & BÁO LỖI CHI TIẾT TỪNG Ô ---');
function taoKhoMau(co1, co2, co3) {
  return {
    routing_tables: [
      { id: 0, name: 'main', fib: true, dynamic: true, disabled: false },
      { id: 1024, name: 'to_WAN1', fib: true, dynamic: false, disabled: false },
      { id: 1025, name: 'to_WAN2', fib: true, dynamic: false, disabled: false }
    ].concat(co1 ? [
      { id: 1026, name: 'ra-wan1', fib: true, disabled: false },
      { id: 1027, name: 'ra-wan2', fib: true, disabled: false }
    ] : []),
    mangle_rules: [
      { id: 10, chain: 'prerouting', src_address: '', action: 'mark-routing', new_routing_mark: 'to_WAN1', disabled: false, dynamic: false },
      { id: 11, chain: 'prerouting', src_address: '', action: 'mark-routing', new_routing_mark: 'to_WAN2', disabled: false, dynamic: false }
    ].concat(co2 ? [
      { id: 30, chain: 'prerouting', src_address: '192.168.1.100', action: 'mark-routing', new_routing_mark: 'ra-wan1', disabled: false, dynamic: false },
      { id: 31, chain: 'prerouting', src_address: '192.168.1.101', action: 'mark-routing', new_routing_mark: 'ra-wan2', disabled: false, dynamic: false }
    ] : []),
    routes: [
      { id: 2147483649, dst_address: '0.0.0.0/0', gateway: '%pppoe-out1', routing_table: 'to_WAN1', disabled: true, dynamic: false },
      { id: 2147483651, dst_address: '0.0.0.0/0', gateway: '%pppoe-out1', routing_table: 'main', disabled: false, dynamic: true }
    ].concat(co3 ? [
      { id: 2147483701, dst_address: '0.0.0.0/0', gateway: '%pppoe-out1', routing_table: 'ra-wan1', disabled: false, dynamic: false },
      { id: 2147483702, dst_address: '0.0.0.0/0', gateway: '%pppoe-out2', routing_table: 'ra-wan2', disabled: false, dynamic: false }
    ] : [])
  };
}

const perms = [
  [1, 2, 3], [1, 3, 2],
  [2, 1, 3], [2, 3, 1],
  [3, 1, 2], [3, 2, 1]
];
sandbox.window.ftcLayCheDo = () => 'practice';
for (const perm of perms) {
  const done = { 1: false, 2: false, 3: false };
  for (let step = 0; step < perm.length; step++) {
    done[perm[step]] = true;
    sandbox.window._ftcMkKhoState = { bai5: taoKhoMau(done[1], done[2], done[3]) };
    const res = customGrading([]);
    const p1AllOk = res.details.slice(0, 4).every(d => d.passed);
    const p2AllOk = res.details.slice(4, 12).every(d => d.passed);
    const p3AllOk = res.details.slice(12, 18).every(d => d.passed);
    assert.equal(p1AllOk, done[1], `Thu tu ${perm.join(',')} buoc ${step + 1}: Phan 1`);
    assert.equal(p2AllOk, done[2], `Thu tu ${perm.join(',')} buoc ${step + 1}: Phan 2`);
    assert.equal(p3AllOk, done[3], `Thu tu ${perm.join(',')} buoc ${step + 1}: Phan 3`);
    assert.equal(res.passed, step === 2, `Thu tu ${perm.join(',')} chi dat ca bai o buoc cuoi`);
    if (!done[1]) {
      assert.equal(res.details[0].actual, '(chưa tạo bảng)', 'Khong nhan nham bang mac dinh main/to_WAN1');
    }
    if (!done[2]) {
      assert.equal(res.details[4].actual, '(chưa tạo luật)', 'Khong nhan nham mangle mac dinh id<=29');
    }
    if (!done[3]) {
      assert.equal(res.details[12].actual, '(chưa tạo tuyến)', 'Khong nhan nham route mac dinh');
    }
  }
}

// 7b. Sai chi tiết từng ô nhập -> phải chỉ đúng tên ô và giá trị thực tế KTV đã nhập
sandbox.window._ftcMkKhoState = {
  bai5: {
    routing_tables: [
      { id: 1026, name: 'ra-wan3', fib: true, disabled: false },
      { id: 1027, name: 'ra-wan2', fib: false, disabled: false }
    ],
    mangle_rules: [
      { id: 30, chain: 'prerouting', src_address: '192.168.1.101', action: 'mark-routing', new_routing_mark: 'ra-wan2', disabled: false, dynamic: false },
      { id: 31, chain: 'forward', src_address: '192.168.1.10', action: 'accept', new_routing_mark: 'ra-wan1', disabled: false, dynamic: false }
    ],
    routes: [
      { id: 2147483701, dst_address: '192.168.1.0/24', gateway: '2.2.2.9', routing_table: 'sai-ten', disabled: false, dynamic: false },
      { id: 2147483702, dst_address: '0.0.0.0/0', gateway: '%pppoe-out1', routing_table: 'ra-wan1', disabled: false, dynamic: false }
    ]
  }
};
const resWrong = customGrading([]);
assert.equal(resWrong.passed, false);
const byId = Object.fromEntries(resWrong.details.map(d => [d.id, d]));
assert.equal(byId.mk5_b1_name.passed, false);
assert.equal(byId.mk5_b1_name.actual, 'ra-wan3');
assert.equal(byId.mk5_b1_fib.passed, true, 'FIB cua Bang 1 van cham dung doc lap');
assert.equal(byId.mk5_b2_name.passed, true);
assert.equal(byId.mk5_b2_fib.passed, false);
assert.equal(byId.mk5_b2_fib.actual, 'Chưa tích (no)');
assert.equal(byId.mk5_m2_src.passed, true, 'Best-match ghep dung PC2 du tao truoc PC1');
assert.equal(byId.mk5_m1_chain.passed, false);
assert.equal(byId.mk5_m1_chain.actual, 'forward');
assert.equal(byId.mk5_m1_src.passed, false);
assert.equal(byId.mk5_m1_src.actual, '192.168.1.10');
assert.equal(byId.mk5_m1_action.passed, false);
assert.equal(byId.mk5_m1_action.actual, 'accept');
assert.equal(byId.mk5_m1_mark.passed, true);
assert.equal(byId.mk5_r1_gw.passed, true, 'Best-match ghep dung WAN1 du tao sau WAN2');
assert.equal(byId.mk5_r2_dst.passed, false);
assert.equal(byId.mk5_r2_dst.actual, '192.168.1.0/24');
assert.equal(byId.mk5_r2_gw.passed, false);
assert.equal(byId.mk5_r2_gw.actual, '2.2.2.9');
assert.equal(byId.mk5_r2_table.passed, false);
assert.equal(byId.mk5_r2_table.actual, 'sai-ten');

// 7c. Kiểm tra tách biệt Hướng dẫn vs Thực hành đối với ô nhập tên bảng chờ
let guideAppended = 0;
let guideOrigToStrCalls = 0;
const fakeSelectGuide = {
  disabled: false, options: [], selectedIndex: -1, value: '',
  closest: () => ({ appendChild: () => { guideAppended += 1; } }),
  addEventListener: () => {}
};
const fakeDocGuide = {
  defaultView: { location: { hash: '#IP:Routes.new' } },
  querySelectorAll: () => [{
    querySelector: (sel) => sel.includes('label') ? { textContent: 'Routing Table' } : fakeSelectGuide
  }],
  createElement: () => ({ style: {}, addEventListener: () => {} })
};
sandbox.window.ftcLayCheDo = () => 'guide';
sandbox.window.mkBai5GanNhapBangCho({ enm: { dynamic: { toString: () => { guideOrigToStrCalls += 1; return null; } } } }, fakeDocGuide);
assert.equal(guideAppended, 0, 'Che do Huong dan KHONG duoc chen o nhap bang cho');

// Chế độ Thực hành phải chèn đúng 1 ô nhập ở Routing Table và wrap enm.dynamic.toString
let practiceAppended = 0;
let appendedInput = null;
const fakeOpts = [{ value: '0', text: 'main' }];
const fakeSelectPrac = {
  disabled: false,
  options: fakeOpts,
  selectedIndex: 0,
  value: '0',
  ownerDocument: null,
  closest: () => ({ appendChild: (el) => { practiceAppended += 1; appendedInput = el.children[0]; } }),
  appendChild: (opt) => { opt.index = fakeOpts.length; fakeOpts.push(opt); },
  dispatchEvent: () => {},
  addEventListener: () => {}
};
const fakeDocPrac = {
  defaultView: { location: { hash: '#IP:Routes.new' } },
  activeElement: null,
  querySelectorAll: () => [{
    querySelector: (sel) => sel.includes('label') ? { textContent: 'Routing Table' } : fakeSelectPrac
  }],
  createElement: (tag) => ({
    tagName: tag.toUpperCase(),
    children: [],
    style: {},
    setAttribute: () => {},
    addEventListener: () => {},
    appendChild: function (child) { this.children.push(child); }
  })
};
fakeSelectPrac.ownerDocument = fakeDocPrac;
const fakeSimPrac = {
  Event: function (t) { this.type = t; },
  document: fakeDocPrac,
  setTimeout: () => 1,
  fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true, bai5: { pending_tables: {} } }) }),
  enm: { dynamic: { toString: () => null } }
};
sandbox.window.ftcLayCheDo = () => 'practice';
sandbox.window._FTC_MK5_BANG_CHO_MAP = { '1073741825': 'ra-wan1' };
sandbox.window.mkBai5GanNhapBangCho(fakeSimPrac, fakeDocPrac);
assert.equal(practiceAppended, 1, 'Che do Thuc hanh phai chen o nhap bang cho o Routes/Mangle');
assert.equal(appendedInput.placeholder.includes('ra-wan1'), false, 'Placeholder KHONG duoc lam lo dap an ra-wan1');
assert.equal(fakeSimPrac.enm.dynamic.toString(1073741825, { path: [44, 20] }), 'ra-wan1', 'enm.dynamic.toString phai hien ten bang cho trong Thuc hanh');
sandbox.window.ftcLayCheDo = () => 'guide';
assert.equal(fakeSimPrac.enm.dynamic.toString(1073741825, { path: [44, 20] }), null, 'Chuyen ve Huong dan khong duoc resolve bang cho');
console.log('✔ Cả 6 hoán vị (1,2,3)..(3,2,1) & tách biệt Thực hành/Hướng dẫn đều đạt chuẩn.');

console.log('\n================================================================');
console.log('TẤT CẢ CÁC BÀI KIỂM THỬ BÀI 5 POLICY ROUTING ĐỀU ĐẠT 100%!');
console.log('================================================================');
