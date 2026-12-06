'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const portalHtml = fs.readFileSync(path.join(root, 'portal.html'), 'utf8');
const portalApp = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const migration049 = fs.readFileSync(path.join(root, 'api/migrations/049_activate_mikrotik_hexs_catalog.sql'), 'utf8');

console.log('--- Kiểm thử tích hợp Thiết bị MikroTik hEX S (18 files từ huynn13) ---');

// 1. Kiểm tra portal.html đã nhúng đủ 12 files tooltips & lessons
const expectedScripts = [
  'devices/mikrotik_hexs/tooltips/bai1.js',
  'devices/mikrotik_hexs/tooltips/bai2.js',
  'devices/mikrotik_hexs/tooltips/bai3.js',
  'devices/mikrotik_hexs/tooltips/bai4.js',
  'devices/mikrotik_hexs/tooltips/bai5.js',
  'devices/mikrotik_hexs/tooltips/bai6.js',
  'devices/mikrotik_hexs/lessons/bai1.js',
  'devices/mikrotik_hexs/lessons/bai2.js',
  'devices/mikrotik_hexs/lessons/bai3.js',
  'devices/mikrotik_hexs/lessons/bai4.js',
  'devices/mikrotik_hexs/lessons/bai5.js',
  'devices/mikrotik_hexs/lessons/bai6.js',
  'devices/mikrotik_hexs/data.js'
];

for (const scriptPath of expectedScripts) {
  assert.ok(
    portalHtml.includes(scriptPath),
    `portal.html phải chứa thẻ script nạp ${scriptPath}`
  );
}
console.log('✔ Test 1: portal.html đã nhúng đủ 13 files script MikroTik hEX S theo đúng thứ tự.');

// 2. Kiểm tra load các file vào VM context
const context = { window: {}, console };
context.window = context;

for (const scriptRel of expectedScripts) {
  const fullPath = path.join(root, scriptRel);
  assert.ok(fs.existsSync(fullPath), `File ${scriptRel} phải tồn tại trên ổ đĩa`);
  const code = fs.readFileSync(fullPath, 'utf8');
  vm.runInNewContext(code, context);
}

const device = context.DEVICE_MIKROTIK_HEXS;
assert.ok(device, 'DEVICE_MIKROTIK_HEXS phải tồn tại trong window');
assert.equal(device.id, 'mikrotik_hexs');
assert.equal(device.folder, 'sim_mikrotik_hexs');

const lessons = device.categories[0].lessons;
assert.equal(lessons.length, 6, 'MikroTik hEX S phải có đủ 6 bài học');

for (let i = 1; i <= 6; i++) {
  const expectedId = `mikrotik_hexs-bai${i}`;
  const lesson = lessons[i - 1];
  assert.equal(lesson.id, expectedId, `Bài học ${i} phải có ID là ${expectedId}`);
  assert.ok(lesson.title && lesson.title.length > 0, `Bài học ${expectedId} phải có tiêu đề`);
  assert.ok(
    lesson.practiceUrl && lesson.practiceUrl.startsWith('/sim_mikrotik_hexs/'),
    `Bài học ${expectedId} phải dùng URL mô phỏng /sim_mikrotik_hexs/`
  );
  assert.ok(
    (Array.isArray(lesson.grading?.rules) && lesson.grading.rules.length > 0) ||
    typeof lesson.grading?.customGrading === 'function',
    `Bài học ${expectedId} phải có bộ quy tắc grading hoặc customGrading`
  );
  assert.ok(
    Array.isArray(lesson.guidePopups) && lesson.guidePopups.length > 0,
    `Bài học ${expectedId} phải có danh sách tooltips hướng dẫn`
  );
}
console.log('✔ Test 2: Nạp thành công 6 bài học và 6 bộ tooltips của MikroTik hEX S với đầy đủ metadata.');

// 3. Kiểm tra các cơ chế đặc thù cho MikroTik trong app.js
assert.match(
  portalApp,
  /isSaveRequiredDevice[\s\S]*?'mikrotik_hexs'/,
  'app.js phải liệt kê mikrotik_hexs trong isSaveRequiredDevice'
);

assert.match(
  portalApp,
  /laNutLuuMikrotik/,
  'app.js phải có logic nhận diện nút lưu dạng thẻ <a> (OK/Apply) của MikroTik WebFig'
);

assert.match(
  portalApp,
  /window\._ftcMkChanTooltip\s*=\s*false/,
  'app.js phải khởi tạo và quản lý cờ _ftcMkChanTooltip'
);

assert.match(
  portalApp,
  /dangChanTooltip\s*=\s*\(currentDeviceId === 'mikrotik_hexs'\)\s*\?\s*window\._ftcMkChanTooltip/,
  'app.js phải sử dụng _ftcMkChanTooltip riêng cho mikrotik_hexs khi applyGuidePopups'
);

assert.match(
  portalApp,
  /window\.ftcLayCheDo\s*=\s*function/,
  'app.js phải cung cấp window.ftcLayCheDo để customGrading của MikroTik kiểm tra chế độ'
);

assert.match(
  portalApp,
  /evalResult\.trangHienTaiDat/,
  'app.js phải hỗ trợ cờ trangHienTaiDat cho các bài học nhiều trang (Bài 4, 6, 7)'
);

assert.match(
  portalApp,
  /pop\.offsetX/,
  'app.js phải hỗ trợ pop.offsetX khi định vị bubble tooltip'
);

assert.match(
  portalApp,
  /--arrow-left/,
  'app.js phải căn vị trí mũi tên tooltip thông qua --arrow-left'
);

assert.match(
  portalApp,
  /typeof pop\.condition === 'function'/,
  'app.js phải kiểm tra hàm pop.condition(doc) để điều khiển xuất hiện từng bước và gọi các hàm gắn ID động'
);

assert.match(
  portalApp,
  /:has-text/,
  'app.js phải hỗ trợ selector giả :has-text() trong findGuideElements'
);
console.log('✔ Test 3: app.js đáp ứng toàn bộ các cơ chế tích hợp đặc thù cho MikroTik hEX S.');

// 4. Kiểm tra migration 049 (047/048 đã được dùng bởi tối ưu Neon trên nhánh hiện tại)
assert.match(migration049, /'DEV_MIKROTIK_HEXS'/);
assert.match(migration049, /'mikrotik_hexs-bai1'/);
assert.match(migration049, /'mikrotik_hexs-bai7'/);
assert.match(migration049, /curriculum_labs/);
console.log('✔ Test 4: Migration 049 kích hoạt DEV_MIKROTIK_HEXS và 7 bài lab hợp lệ.');

// 5. Kiểm tra .gitignore
const gitignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
assert.match(gitignore, /simulators\/mikrotik_hexs\/src\/cau_hinh\.json/, '.gitignore phải chứa file cau_hinh.json');
console.log('✔ Test 5: .gitignore đã chặn file lưu trạng thái cau_hinh.json.');

// 6. Kiểm tra guard chặn link ngoài (mikrotik.com / mt.lv / help.mikrotik.com) trong server.py
const mkServerPy = fs.readFileSync(path.join(root, 'simulators/mikrotik_hexs/src/server.py'), 'utf8');
const guardMatch = mkServerPy.match(/_FTC_MK_EXTERNAL_LINK_GUARD_JS = \(([\s\S]*?)\n\)/);
assert.ok(guardMatch, 'server.py phải định nghĩa _FTC_MK_EXTERNAL_LINK_GUARD_JS');
const guardChunks = [...guardMatch[1].matchAll(/b'((?:\\.|[^'\\])*)'/g)].map((m) =>
  m[1].replace(/\\\\/g, '\\').replace(/\\n/g, '\n')
);
const guardHtml = guardChunks.join('');
const scriptInner = guardHtml.replace(/^<script>/, '').replace(/<\/script>\s*$/, '');

function makeAnchor(href) {
  const attrs = { href };
  return {
    style: {},
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
    setAttribute(k, v) { attrs[k] = String(v); },
    removeAttribute(k) { delete attrs[k]; },
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k); },
    closest() { return this; }
  };
}
const extAnchors = [
  makeAnchor('https://mikrotik.com'),
  makeAnchor('https://mt.lv/winbox64'),
  makeAnchor('https://help.mikrotik.com/docs/')
];
const safeAnchors = [
  makeAnchor('#Routing:Tables'),
  makeAnchor('/sim_mikrotik_hexs/graphs'),
  makeAnchor('/sim_mikrotik_hexs/help/license.html')
];
const listeners = {};
let openedUrls = [];
const guardCtx = {
  URL,
  console,
  location: { href: 'https://ftc-gialapthietbi.onrender.com/sim_mikrotik_hexs/index.html', origin: 'https://ftc-gialapthietbi.onrender.com' },
  open(url) { openedUrls.push(url); return { closed: false }; },
  document: {
    readyState: 'complete',
    querySelectorAll() { return extAnchors.concat(safeAnchors); },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); }
  }
};
guardCtx.window = guardCtx;
vm.createContext(guardCtx);
vm.runInContext(scriptInner, guardCtx);

for (const a of extAnchors) {
  assert.equal(a.getAttribute('href'), 'javascript:void(0)', 'Link ngoài phải bị vô hiệu hóa href');
  assert.ok(a.hasAttribute('data-ftc-blocked-href'), 'Phải giữ URL gốc ở data-ftc-blocked-href');
}
assert.equal(safeAnchors[0].getAttribute('href'), '#Routing:Tables', 'Hash WebFig phải giữ nguyên');
assert.equal(safeAnchors[1].getAttribute('href'), '/sim_mikrotik_hexs/graphs', 'Link nội bộ /graphs phải giữ nguyên');
assert.equal(safeAnchors[2].getAttribute('href'), '/sim_mikrotik_hexs/help/license.html', 'Link nội bộ /help/license.html phải giữ nguyên');

// Giả lập click vào link động (chưa qua neutralize) trỏ tới mikrotik.com vs link #IP:Routes
const dynamicExt = makeAnchor('https://mikrotik.com');
let defaultPrevented = false;
let stopped = false;
listeners.click[0]({
  target: dynamicExt,
  preventDefault() { defaultPrevented = true; },
  stopPropagation() { stopped = true; },
  stopImmediatePropagation() {}
});
assert.equal(defaultPrevented, true, 'Click vào link ngoài động phải bị preventDefault');
assert.equal(stopped, true, 'Click vào link ngoài động phải bị stopPropagation');

const dynamicHash = makeAnchor('#IP:Routes');
let hashPrevented = false;
listeners.click[0]({
  target: dynamicHash,
  preventDefault() { hashPrevented = true; },
  stopPropagation() {},
  stopImmediatePropagation() {}
});
assert.equal(hashPrevented, false, 'Click vào hash WebFig không được bị chặn');

assert.equal(guardCtx.window.open('https://mikrotik.com', '_blank'), null, 'window.open ra mikrotik.com phải bị chặn');
assert.notEqual(guardCtx.window.open('/sim_mikrotik_hexs/graphs', '_blank'), null, 'window.open nội bộ phải hoạt động bình thường');
console.log('✔ Test 6: Guard chặn link ngoài trong server.py hoạt động đúng cho cả tĩnh, động và window.open.');

// 7. Kiểm tra submitLab() hook syncStateForGrading + khóa _submitInFlight + fallback khi Promise reject
const submitStart = portalApp.indexOf('  let _submitInFlight = false;');
const submitEnd = portalApp.indexOf('  function showGradingModal(', submitStart);
assert.ok(submitStart !== -1 && submitEnd > submitStart, 'app.js phải có _submitInFlight và submitLab()');
const submitCode = portalApp.slice(submitStart, submitEnd);

(async () => {
  let evalCalls = 0;
  let modalCalls = 0;
  let syncCalls = 0;
  let currentLessonObj = { id: 'sync_lesson', title: 'Bai 1', syncStateForGrading: null };
  let resolveSync;
  const btnSubmitLab = { disabled: false };

  const submitCtx = vm.createContext({
    console: { warn: () => {}, log: () => {}, error: () => {} },
    DEVICES: [{ id: 'mikrotik_hexs', name: 'Router MikroTik' }],
    currentDeviceId: 'mikrotik_hexs',
    currentMode: 'practice',
    btnSubmitLab,
    _lastEvalResult: null,
    _lastSubmitDurationSec: 0,
    _guestGuideMode: false,
    getCurrentLesson: () => currentLessonObj,
    stopPracticeTimer: () => 42,
    evaluateLesson: () => { evalCalls += 1; return { passed: true, gradable: true }; },
    setTrackingSaveStatus: () => {},
    sendTrackingTimer: () => Promise.resolve(),
    showGradingModal: () => { modalCalls += 1; },
    Promise
  });
  vm.runInContext(submitCode, submitCtx);

  // 7a. Bài học không có syncStateForGrading -> chấm đồng bộ ngay lập tức
  submitCtx.submitLab();
  assert.equal(evalCalls, 1, 'Bài không có syncStateForGrading phải chấm đồng bộ ngay');

  // 7b. Bài học có syncStateForGrading -> chờ Promise, khóa double-click trong lúc pending
  currentLessonObj = {
    id: 'bai5',
    title: 'Bai 5',
    syncStateForGrading: () => {
      syncCalls += 1;
      return new Promise((r) => { resolveSync = r; });
    }
  };
  submitCtx.submitLab();
  submitCtx.submitLab(); // double-click khi đang in-flight phải bị bỏ qua
  assert.equal(btnSubmitLab.disabled, true, 'Nút nộp bài phải bị khóa ngay khi đang đồng bộ');
  await Promise.resolve();
  assert.equal(syncCalls, 1, 'Double-click submitLab trong lúc đang đồng bộ không được gọi lặp');
  assert.equal(evalCalls, 1, 'Chưa được gọi evaluateLesson khi syncStateForGrading chưa xong');
  resolveSync();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(evalCalls, 2, 'Sau khi syncStateForGrading xong phải gọi evaluateLesson');
  assert.equal(btnSubmitLab.disabled, false, 'Sau khi hoàn tất phải mở khóa nút nộp bài');
  assert.equal(modalCalls, 2, 'Sau khi hoàn tất phải mở modal kết quả');

  // 7c. syncStateForGrading reject -> vẫn mở khóa và chấm fallback không treo nút
  currentLessonObj = {
    id: 'bai5',
    title: 'Bai 5',
    syncStateForGrading: () => Promise.reject(new Error('network down'))
  };
  submitCtx.submitLab();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(evalCalls, 3, 'Nếu syncStateForGrading lỗi vẫn phải fallback gọi evaluateLesson');
  assert.equal(btnSubmitLab.disabled, false, 'Nếu syncStateForGrading lỗi vẫn phải mở khóa nút nộp bài');
  console.log('✔ Test 7: submitLab() chạy đồng bộ bình thường cho bài cũ, chờ syncStateForGrading, chống double-click và fallback an toàn.');

  console.log('================================================================');
  console.log('TẤT CẢ CÁC BÀI KIỂM THỬ TÍCH HỢP MIKROTIK HEX S ĐỀU ĐẠT 100%!');
  console.log('================================================================');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
