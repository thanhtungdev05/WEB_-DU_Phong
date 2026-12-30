/**
 * devices/mikrotik_hexs/lessons/bai5.js
 * Bài 5: Cấu hình Policy Routing — MikroTik hEX S
 *
 * Cấu hình Policy Based Routing (PBR) 2-PC / 2-WAN chuẩn thực tế theo 3 phần:
 *   Phần 1: Routing > Tables: Tạo 2 bảng định tuyến ra-wan1 và ra-wan2 (tích chọn FIB).
 *   Phần 2: IP > Firewall > Mangle: Tạo 2 luật prerouting đánh dấu lưu lượng:
 *       • PC1 (192.168.1.100) -> New Routing Mark: ra-wan1 (Apply -> OK)
 *       • PC2 (192.168.1.101) -> New Routing Mark: ra-wan2 (Apply -> OK)
 *   Phần 3: IP > Routes: Tạo 2 Default Route (Dst. Address 0.0.0.0/0):
 *       • Dst. Address: 0.0.0.0/0 | Gateway: %pppoe-out1 | Routing Table: ra-wan1 (Apply -> OK)
 *       • Dst. Address: 0.0.0.0/0 | Gateway: %pppoe-out2 | Routing Table: ra-wan2 (Apply -> OK)
 */

window.DEVICE_MIKROTIK_HEXS_LESSONS = window.DEVICE_MIKROTIK_HEXS_LESSONS || [];

function mkBai5DocHash(doc) {
  try {
    const w = (doc && doc.defaultView) || window;
    return (w.location && w.location.hash) || (doc && doc.location && doc.location.hash) || '';
  } catch (e) { return ''; }
}

function mkBai5CacDong(doc, soOToiThieu) {
  const ds = [];
  try {
    for (const tr of doc.querySelectorAll('tr')) {
      if (tr.querySelector('th')) continue;
      const tds = tr.querySelectorAll('td');
      if (tds.length >= soOToiThieu) {
        ds.push(Array.from(tds).map(function (t) { return (t.textContent || '').trim(); }));
      }
    }
  } catch (e) { }
  return ds;
}

function mkBai5ChupBang(doc) {
  return mkBai5CacDong(doc, 3).map(function (o) {
    return {
      comment: o[2] || '',
      ten: (o[2] || o[3] || '').trim(),
      fib: (o[3] || o[4] || '').toLowerCase(),
      raw: o.join(' ')
    };
  }).filter(function (x) { return x.ten; });
}

function mkBai5ChupTuyen(doc) {
  return mkBai5CacDong(doc, 5).map(function (o) {
    return {
      dst: o[2] || o[3] || '',
      gateway: (o[3] || o[4] || '').trim(),
      distance: o[4] || o[5] || '',
      bang: (o[5] || o[6] || '').trim(),
      raw: o.join(' ')
    };
  }).filter(function (x) { return x.gateway; });
}

function mkBai5ChupMangle(doc) {
  return mkBai5CacDong(doc, 6).map(function (o) {
    return {
      action: (o[4] || '').toLowerCase(),
      chain: (o[5] || '').toLowerCase(),
      src: (o[6] || '').trim(),
      raw: o.join(' ')
    };
  }).filter(function (x) { return x.action; });
}

function mkBai5DocTruongForm(doc, nhan) {
  try {
    const nhanLower = nhan.toLowerCase();
    for (const tr of doc.querySelectorAll('tr')) {
      const lb = tr.querySelector('td.label, th, td:first-child');
      if (lb && lb.textContent.trim().toLowerCase() === nhanLower) {
        const o = tr.querySelector('input, select, textarea');
        if (!o) return null;
        let gt;
        if (o.type === 'checkbox') gt = o.checked ? 'yes' : 'no';
        else if (o.tagName === 'SELECT') {
          const op = o.options[o.selectedIndex];
          gt = op ? op.text.trim() : (o.value || '').trim();
        } else {
          gt = (o.value || '').trim();
        }
        return { gt: gt, batLen: !o.disabled };
      }
    }
  } catch (e) { }
  return null;
}

function mkBai5ChupTheoTrang(doc) {
  try {
    const h = mkBai5DocHash(doc);
    if (h.indexOf('#Routing:Tables') === 0 && h.indexOf('#Routing:Tables.') !== 0) {
      const ds = mkBai5ChupBang(doc);
      if (ds.length) {
        window._FTC_MK5_DS_BANG = ds;
        if (ds.some(function (b) { return b.ten === 'ra-wan1' || b.ten === 'ISP1'; })) {
          window._FTC_MK5_BANG1_SAVED = true;
        }
        if (ds.some(function (b) { return b.ten === 'ra-wan2'; })) {
          window._FTC_MK5_BANG2_SAVED = true;
        }
      }
    } else if (h.indexOf('#IP:Routes') === 0 && h.indexOf('#IP:Routes.') !== 0) {
      const ds = mkBai5ChupTuyen(doc);
      if (ds.length) {
        window._FTC_MK5_DS_TUYEN = ds;
        if (ds.some(function (t) {
          const gw = (t.gateway || '').toLowerCase();
          const bang = (t.bang || '').toLowerCase();
          return (gw.includes('pppoe-out1') || gw.includes('1.1.1.1') || gw.includes('ether1')) &&
            (bang.includes('ra-wan1') || bang.includes('isp1'));
        })) {
          window._FTC_MK5_ROUTE1_SAVED = true;
        }
        if (ds.some(function (t) {
          const gw = (t.gateway || '').toLowerCase();
          const bang = (t.bang || '').toLowerCase();
          return (gw.includes('pppoe-out2') || gw.includes('2.2.2.2') || gw.includes('ether2')) &&
            bang.includes('ra-wan2');
        })) {
          window._FTC_MK5_ROUTE2_SAVED = true;
        }
      }
    } else if (h.indexOf('#IP:Firewall.Mangle') === 0 && h.indexOf('#IP:Firewall.Mangle.') !== 0) {
      const ds = mkBai5ChupMangle(doc);
      if (ds.length) {
        window._FTC_MK5_DS_MANGLE = ds;
        if (ds.some(function (m) {
          const raw = (m.raw || '').toLowerCase();
          return (m.src === '192.168.1.100' || raw.includes('192.168.1.100')) &&
            (raw.includes('ra-wan1') || raw.includes('isp1') || m.action.includes('mark'));
        })) {
          window._FTC_MK5_MANGLE1_SAVED = true;
        }
        if (ds.some(function (m) {
          const raw = (m.raw || '').toLowerCase();
          return (m.src === '192.168.1.101' || raw.includes('192.168.1.101')) &&
            (raw.includes('ra-wan2') || m.action.includes('mark'));
        })) {
          window._FTC_MK5_MANGLE2_SAVED = true;
        }
      }
    }
  } catch (e) { }
}

if (typeof window !== 'undefined' && !window._ftcMoXemAnh) {
  window._ftcMoXemAnh = function (src) {
    try {
      let modal = document.getElementById('ftc-image-lightbox');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'ftc-image-lightbox';
        modal.style.cssText = 'display:none;position:fixed;top:0;left:0;width:100vw;height:100vh;background:rgba(15,23,42,0.86);backdrop-filter:blur(5px);-webkit-backdrop-filter:blur(5px);z-index:999999;align-items:center;justify-content:center;cursor:zoom-out;padding:16px;box-sizing:border-box;';
        modal.innerHTML = '<div style="position:relative;max-width:95vw;max-height:95vh;display:flex;align-items:center;justify-content:center;">' +
          '<img id="ftc-image-lightbox-img" src="" alt="Sơ đồ chi tiết" style="max-width:100%;max-height:92vh;border-radius:12px;box-shadow:0 25px 60px rgba(0,0,0,0.5);border:2px solid rgba(255,255,255,0.25);cursor:default;" onclick="event.stopPropagation()">' +
          '<button type="button" style="position:absolute;top:-14px;right:-14px;width:34px;height:34px;border-radius:50%;background:#ef4444;color:#fff;border:2px solid #fff;font-size:16px;font-weight:bold;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 14px rgba(0,0,0,0.4);line-height:1;" title="Đóng (Esc)">✕</button>' +
          '</div>';
        modal.onclick = function () { modal.style.display = 'none'; };
        const closeBtn = modal.querySelector('button');
        if (closeBtn) closeBtn.onclick = function () { modal.style.display = 'none'; };
        document.addEventListener('keydown', function (e) {
          if (e.key === 'Escape' && modal.style.display === 'flex') modal.style.display = 'none';
        });
        document.body.appendChild(modal);
      }
      const img = modal.querySelector('#ftc-image-lightbox-img');
      if (img) img.src = src;
      modal.style.display = 'flex';
    } catch (e) { }
  };
}

function mkBai5LaThucHanh() {
  return (typeof window.ftcLayCheDo === 'function') && window.ftcLayCheDo() === 'practice';
}

function mkBai5KtvId() {
  return (typeof window.getKtvClientId === 'function' ? window.getKtvClientId() : '') || 'ktv_default';
}

function mkBai5TimHangBangCho(doc) {
  try {
    const h = mkBai5DocHash(doc);
    let label = '';
    if (h.indexOf('#IP:Firewall.Mangle.') === 0) label = 'new routing mark';
    else if (h.indexOf('#IP:Routes.') === 0) label = 'routing table';
    else return null;

    for (const tr of doc.querySelectorAll('tr')) {
      const lb = tr.querySelector('td.label, th, td:first-child');
      if (!lb || lb.textContent.trim().toLowerCase() !== label) continue;
      const select = tr.querySelector('select');
      if (select) return { hash: h, tr: tr, select: select };
    }
  } catch (e) { }
  return null;
}

function mkBai5TimOptionTheoTen(select, name) {
  const opts = select && select.options ? select.options : [];
  for (let i = 0; i < opts.length; i++) {
    if ((opts[i].text || '').trim() === name) return opts[i];
  }
  return null;
}

function mkBai5ApDungOptionSelect(simWin, select, id, name, silent) {
  if (!select || !name) return false;
  let targetOpt = mkBai5TimOptionTheoTen(select, name);
  if (!targetOpt && id != null) {
    const opts = select.options || [];
    for (let i = 0; i < opts.length; i++) {
      if (String(opts[i].value) === String(id)) {
        targetOpt = opts[i];
        targetOpt.textContent = name;
        break;
      }
    }
  }
  if (!targetOpt && id != null) {
    targetOpt = select.ownerDocument.createElement('option');
    targetOpt.value = String(id);
    targetOpt.textContent = name;
    targetOpt.setAttribute('data-ftc-bang-cho', '1');
    select.appendChild(targetOpt);
  }
  if (!targetOpt) return false;
  if (select.selectedIndex !== targetOpt.index || String(select.value) !== String(targetOpt.value)) {
    select.selectedIndex = targetOpt.index;
    select.value = String(targetOpt.value);
    if (!silent) {
      select._ftcInternalChange = true;
      try {
        const Ev = (simWin && simWin.Event) || Event;
        select.dispatchEvent(new Ev('change', { bubbles: true }));
      } catch (e) { }
      select._ftcInternalChange = false;
    }
  }
  return true;
}

function mkBai5BocEnmDynamic(simWin) {
  try {
    if (!simWin._ftcMk5EnmWrapped && simWin.enm && simWin.enm.dynamic && typeof simWin.enm.dynamic.toString === 'function') {
      simWin._ftcMk5EnmWrapped = true;
      const origToString = simWin.enm.dynamic.toString;
      simWin.enm.dynamic.toString = function (val, attrs) {
        const res = origToString.apply(this, arguments);
        if (res != null) return res;
        try {
          if (mkBai5LaThucHanh() && attrs && Array.isArray(attrs.path) && attrs.path[0] === 44 && attrs.path[1] === 20) {
            const map = window._FTC_MK5_BANG_CHO_MAP;
            if (map && Object.prototype.hasOwnProperty.call(map, String(val))) {
              return map[String(val)];
            }
          }
        } catch (e) { }
        return null;
      };
    }
    if (!simWin._ftcMk5EnumLoadWrapped && simWin.EnumView && simWin.EnumView.prototype && typeof simWin.EnumView.prototype.load === 'function') {
      simWin._ftcMk5EnumLoadWrapped = true;
      const origEnumLoad = simWin.EnumView.prototype.load;
      simWin.EnumView.prototype.load = function () {
        const ret = origEnumLoad.apply(this, arguments);
        try {
          const attrId = this.attrs && this.attrs.id;
          if (mkBai5LaThucHanh() && (attrId === 'u3f0' || attrId === 'u4f') && this.ctrl && this.value != null) {
            const map = window._FTC_MK5_BANG_CHO_MAP;
            const key = String(this.value);
            if (map && Object.prototype.hasOwnProperty.call(map, key)) {
              mkBai5ApDungOptionSelect(simWin, this.ctrl, this.value, map[key], true);
            }
          }
        } catch (e) { }
        return ret;
      };
    }
  } catch (e) { }
}

function mkBai5DangKyBangCho(simWin, tableName) {
  const clean = String(tableName || '').trim();
  if (!clean) return Promise.resolve(null);
  window._FTC_MK5_BANG_CHO_MAP = window._FTC_MK5_BANG_CHO_MAP || {};
  window._FTC_MK5_BANG_CHO_CACHE = window._FTC_MK5_BANG_CHO_CACHE || {};
  window._FTC_MK5_BANG_CHO_INFLIGHT = window._FTC_MK5_BANG_CHO_INFLIGHT || {};

  if (window._FTC_MK5_BANG_CHO_CACHE[clean]) {
    return Promise.resolve(window._FTC_MK5_BANG_CHO_CACHE[clean]);
  }
  if (window._FTC_MK5_BANG_CHO_INFLIGHT[clean]) {
    return window._FTC_MK5_BANG_CHO_INFLIGHT[clean];
  }

  const url = '/sim_mikrotik_hexs/ftc_bang_cho?_ktv=' + encodeURIComponent(mkBai5KtvId()) + '&_t=' + Date.now();
  const req = simWin.fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: clean })
  }).then(function (res) {
    if (!res || !res.ok) return null;
    return res.json();
  }).then(function (data) {
    if (data && data.ok && data.id != null) {
      if (data.pending) {
        window._FTC_MK5_BANG_CHO_MAP[String(data.id)] = data.name;
        window._FTC_MK5_BANG_CHO_CACHE[data.name] = data;
      }
      return data;
    }
    return null;
  }).catch(function () {
    return null;
  }).finally(function () {
    if (window._FTC_MK5_BANG_CHO_INFLIGHT) {
      delete window._FTC_MK5_BANG_CHO_INFLIGHT[clean];
    }
  });

  window._FTC_MK5_BANG_CHO_INFLIGHT[clean] = req;
  return req;
}

function mkBai5DongBoBangChoTuMayChu(simWin) {
  const url = '/sim_mikrotik_hexs/ftc_trang_thai?bai=5&_ktv=' + encodeURIComponent(mkBai5KtvId()) + '&_t=' + Date.now();
  return simWin.fetch(url, { credentials: 'same-origin', cache: 'no-store' })
    .then(function (res) { return (res && res.ok) ? res.json() : null; })
    .then(function (data) {
      if (data && data.ok && data.bai5 && data.bai5.pending_tables) {
        window._FTC_MK5_BANG_CHO_MAP = Object.assign({}, data.bai5.pending_tables);
        const cache = {};
        Object.keys(data.bai5.pending_tables).forEach(function (k) {
          const nm = data.bai5.pending_tables[k];
          cache[nm] = { ok: true, id: Number(k), name: nm, pending: true };
        });
        window._FTC_MK5_BANG_CHO_CACHE = cache;
      }
      return data;
    })
    .catch(function () { return null; });
}

function mkBai5KhoiPhucDongDangSua(simWin, select, inputEl, hash) {
  const m = hash.match(/^#(?:IP:Firewall\.Mangle|IP:Routes)(?:\.[^.]+)*\.(\d+)$/);
  if (!m) return;
  const rowId = Number(m[1]);
  const isMangle = hash.indexOf('#IP:Firewall.Mangle.') === 0;
  mkBai5DongBoBangChoTuMayChu(simWin).then(function (data) {
    if (!data || !data.ok || !data.bai5) return;
    if (mkBai5DocHash(simWin.document) !== hash) return;
    const rows = isMangle ? (data.bai5.mangle_rules || []) : (data.bai5.routes || []);
    const row = rows.find(function (r) { return Number(r.id) === rowId; });
    if (!row) return;
    const tId = isMangle ? row.new_routing_mark_id : row.routing_table_id;
    const tName = isMangle ? row.new_routing_mark : row.routing_table;
    const pendingMap = data.bai5.pending_tables || {};
    if (tId != null && tName && Object.prototype.hasOwnProperty.call(pendingMap, String(tId))) {
      mkBai5ApDungOptionSelect(simWin, select, tId, tName);
      if (inputEl && !inputEl.value.trim()) inputEl.value = tName;
    }
  });
}

function mkBai5DongBoInputVaoSelectSync(simWin, select, val) {
  if (!val) return false;
  const realOpt = mkBai5TimOptionTheoTen(select, val);
  if (realOpt) {
    return mkBai5ApDungOptionSelect(simWin, select, realOpt.value, val);
  }
  const cache = window._FTC_MK5_BANG_CHO_CACHE;
  if (cache && cache[val] && cache[val].id != null) {
    return mkBai5ApDungOptionSelect(simWin, select, cache[val].id, val);
  }
  return false;
}

function mkBai5GanNhapBangCho(simWin, doc) {
  if (!mkBai5LaThucHanh()) return;
  mkBai5BocEnmDynamic(simWin);
  const rowInfo = mkBai5TimHangBangCho(doc);
  if (!rowInfo) return;
  const select = rowInfo.select;
  if (select._ftcBangChoBound && select._ftcBangChoInput) {
    const inp = select._ftcBangChoInput;
    inp.disabled = Boolean(select.disabled);
    const cur = inp.value.trim();
    if (cur && doc.activeElement !== inp) {
      const optCur = select.options && select.selectedIndex >= 0 ? select.options[select.selectedIndex] : null;
      if (!optCur || (optCur.text || '').trim() !== cur) {
        mkBai5DongBoInputVaoSelectSync(simWin, select, cur);
      }
    }
    if (select._ftcRestoredHash !== rowInfo.hash) {
      select._ftcRestoredHash = rowInfo.hash;
      mkBai5KhoiPhucDongDangSua(simWin, select, inp, rowInfo.hash);
    }
    return;
  }

  const td = select.closest('td');
  if (!td) return;
  const wrap = doc.createElement('div');
  wrap.className = 'ftc-bang-cho-wrap';
  wrap.style.cssText = 'margin-top:4px;display:flex;align-items:center;gap:6px;';
  const inp = doc.createElement('input');
  inp.type = 'text';
  inp.className = 'ftc-bang-cho-input';
  inp.placeholder = 'Hoặc gõ tên bảng (nếu chưa tạo ở Tables)...';
  inp.autocomplete = 'off';
  inp.spellcheck = false;
  inp.style.cssText = 'padding:2px 6px;font-size:12px;border:1px solid #94a3b8;border-radius:3px;min-width:210px;background:#fff;color:#0f172a;';
  inp.disabled = Boolean(select.disabled);
  wrap.appendChild(inp);
  td.appendChild(wrap);

  select._ftcBangChoBound = true;
  select._ftcBangChoInput = inp;
  select._ftcRestoredHash = rowInfo.hash;

  select.addEventListener('change', function () {
    if (select._ftcInternalChange) return;
    inp.value = '';
  });

  let debounceTimer = null;
  const apDungText = function (immediate) {
    if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null; }
    const val = inp.value.trim();
    if (!val) return;
    if (mkBai5DongBoInputVaoSelectSync(simWin, select, val)) return;
    const runFetch = function () {
      mkBai5DangKyBangCho(simWin, val).then(function (data) {
        if (!data || !data.ok) return;
        if (inp.value.trim() === val) {
          mkBai5ApDungOptionSelect(simWin, select, data.id, data.name);
        }
      });
    };
    if (immediate) runFetch();
    else debounceTimer = simWin.setTimeout(runFetch, 80);
  };

  inp.addEventListener('input', function () { apDungText(false); });
  inp.addEventListener('change', function () { apDungText(true); });
  inp.addEventListener('blur', function () { apDungText(true); });

  const pendMap = window._FTC_MK5_BANG_CHO_MAP;
  if (pendMap && select.value != null && Object.prototype.hasOwnProperty.call(pendMap, String(select.value))) {
    inp.value = pendMap[String(select.value)];
  }

  mkBai5KhoiPhucDongDangSua(simWin, select, inp, rowInfo.hash);
}

function mkBai5KhopIp(val, ip) {
  const s = String(val || '').trim();
  return s === ip || s === (ip + '/32');
}

function mkBai5LaDefaultDst(dst) {
  const d = String(dst || '').trim();
  return d === '' || d === '0.0.0.0/0';
}

function mkBai5KhopBang1(ten) { return ten === 'ra-wan1' || ten === 'ISP1'; }
function mkBai5KhopBang2(ten) { return ten === 'ra-wan2'; }

function mkBai5GhepCap(specs, rows, scoreFn) {
  let bestAssign = [null, null];
  let bestScore = -1;
  const n = rows.length;
  for (let i = -1; i < n; i++) {
    const r0 = i >= 0 ? rows[i] : null;
    const s0 = r0 ? (1 + scoreFn(r0, specs[0])) : 0;
    for (let j = -1; j < n; j++) {
      if (j >= 0 && j === i) continue;
      const r1 = j >= 0 ? rows[j] : null;
      const s1 = r1 ? (1 + scoreFn(r1, specs[1])) : 0;
      const total = (s0 + s1) * 100 + (r0 ? 1 : 0) + (r1 ? 1 : 0);
      if (total > bestScore) {
        bestScore = total;
        bestAssign = [r0, r1];
      }
    }
  }
  return bestAssign;
}

function mkBai5ChamBangKho(khoState) {
  const laBangMacDinh = function (t) {
    return t.dynamic || t.name === 'main' || t.name === 'to_WAN1' || t.name === 'to_WAN2';
  };
  const all = khoState.routing_tables || [];
  const active = all.filter(function (t) { return !t.disabled && !laBangMacDinh(t); });
  const disabled = all.filter(function (t) { return t.disabled && !laBangMacDinh(t); });
  const specs = [
    { key: 'b1', title: 'Bảng 1', name: 'ra-wan1', match: mkBai5KhopBang1, hint: /wan1|isp1/i },
    { key: 'b2', title: 'Bảng 2', name: 'ra-wan2', match: mkBai5KhopBang2, hint: /wan2/i }
  ];
  const paired = mkBai5GhepCap(specs, active, function (t, sp) {
    const nm = String(t.name || '').trim();
    if (sp.match(nm)) return 20;
    if (sp.hint.test(nm)) return 6;
    return 0;
  });
  const disabledPair = mkBai5GhepCap(specs, disabled, function (t, sp) {
    const nm = String(t.name || '').trim();
    return sp.match(nm) ? 20 : (sp.hint.test(nm) ? 6 : 0);
  });

  const out = [];
  specs.forEach(function (sp, idx) {
    const t = paired[idx];
    const dis = disabledPair[idx];
    const missingTxt = dis ? '(đang bị Disable — hãy Enable lại)' : '(chưa tạo bảng)';
    const nameOk = Boolean(t && sp.match(String(t.name || '').trim()));
    const fibOk = Boolean(t && t.fib === true);
    out.push({
      id: 'mk5_' + sp.key + '_name',
      name: '[Phần 1 - ' + sp.title + '] Tên bảng (Name)',
      expected: sp.name,
      actual: t ? (String(t.name || '').trim() || '(để trống)') : missingTxt,
      passed: nameOk,
      message: nameOk ? 'Chính xác' : ('Cần nhập Name = ' + sp.name + ' trong Routing > Tables')
    });
    out.push({
      id: 'mk5_' + sp.key + '_fib',
      name: '[Phần 1 - ' + sp.title + '] Tích chọn FIB',
      expected: 'Đã tích (yes)',
      actual: t ? (t.fib === true ? 'Đã tích (yes)' : 'Chưa tích (no)') : missingTxt,
      passed: fibOk,
      message: fibOk ? 'Chính xác' : ('Cần tích chọn ô FIB cho bảng ' + sp.name)
    });
  });
  return out;
}

function mkBai5ChamMangleKho(khoState) {
  const laMangleMacDinh = function (m) {
    const src = String(m.src_address || '').trim();
    const mk = String(m.new_routing_mark || '').trim();
    return m.id != null && Number(m.id) <= 29 && !src && (!mk || mk === 'to_WAN1' || mk === 'to_WAN2');
  };
  const all = (khoState.mangle_rules || []).filter(function (m) { return !m.dynamic && !laMangleMacDinh(m); });
  const active = all.filter(function (m) { return !m.disabled; });
  const disabled = all.filter(function (m) { return m.disabled; });
  const specs = [
    { key: 'm1', title: 'Mangle PC1', ip: '192.168.1.100', table: 'ra-wan1', matchMark: mkBai5KhopBang1, hint: /100|wan1|isp1/i },
    { key: 'm2', title: 'Mangle PC2', ip: '192.168.1.101', table: 'ra-wan2', matchMark: mkBai5KhopBang2, hint: /101|wan2/i }
  ];
  const scoreFn = function (m, sp) {
    let sc = 0;
    const ch = String(m.chain || '').trim().toLowerCase();
    const ac = String(m.action || '').trim().toLowerCase();
    const src = String(m.src_address || '').trim();
    const mk = String(m.new_routing_mark || '').trim();
    if (mkBai5KhopIp(src, sp.ip)) sc += 20;
    else if (sp.hint.test(src)) sc += 5;
    if (sp.matchMark(mk)) sc += 12;
    else if (sp.hint.test(mk)) sc += 5;
    if (ch === 'prerouting') sc += 2;
    if (ac.indexOf('mark') !== -1 && ac.indexOf('routing') !== -1) sc += 2;
    return sc;
  };
  const paired = mkBai5GhepCap(specs, active, scoreFn);
  const disabledPair = mkBai5GhepCap(specs, disabled, scoreFn);

  const out = [];
  specs.forEach(function (sp, idx) {
    const m = paired[idx];
    const dis = disabledPair[idx];
    const missingTxt = dis ? '(đang bị Disable — hãy Enable lại)' : '(chưa tạo luật)';
    const ch = m ? String(m.chain || '').trim() : '';
    const src = m ? String(m.src_address || '').trim() : '';
    const ac = m ? String(m.action || '').trim() : '';
    const mk = m ? String(m.new_routing_mark || '').trim() : '';

    const chOk = Boolean(m && ch.toLowerCase() === 'prerouting');
    const srcOk = Boolean(m && mkBai5KhopIp(src, sp.ip));
    const acOk = Boolean(m && ac.toLowerCase().indexOf('mark') !== -1 && ac.toLowerCase().indexOf('routing') !== -1);
    const mkOk = Boolean(m && sp.matchMark(mk));

    out.push({
      id: 'mk5_' + sp.key + '_chain',
      name: '[Phần 2 - ' + sp.title + '] Chain',
      expected: 'prerouting',
      actual: m ? (ch || '(để trống)') : missingTxt,
      passed: chOk,
      message: chOk ? 'Chính xác' : 'Cần chọn Chain = prerouting'
    });
    out.push({
      id: 'mk5_' + sp.key + '_src',
      name: '[Phần 2 - ' + sp.title + '] Src. Address',
      expected: sp.ip,
      actual: m ? (src || '(chưa mở khóa / để trống)') : missingTxt,
      passed: srcOk,
      message: srcOk ? 'Chính xác' : ('Cần nhập Src. Address = ' + sp.ip)
    });
    out.push({
      id: 'mk5_' + sp.key + '_action',
      name: '[Phần 2 - ' + sp.title + '] Action',
      expected: 'mark routing (mark-routing)',
      actual: m ? (ac || '(để trống)') : missingTxt,
      passed: acOk,
      message: acOk ? 'Chính xác' : 'Cần chọn Action = mark routing'
    });
    out.push({
      id: 'mk5_' + sp.key + '_mark',
      name: '[Phần 2 - ' + sp.title + '] New Routing Mark',
      expected: sp.table,
      actual: m ? (mk || '(chưa chọn / để trống)') : missingTxt,
      passed: mkOk,
      message: mkOk ? 'Chính xác' : ('Cần chọn/nhập New Routing Mark = ' + sp.table)
    });
  });
  return out;
}

function mkBai5ChamRouteKho(khoState) {
  const laRouteMacDinh = function (r) {
    return r.dynamic || (r.disabled && r.id != null && Number(r.id) <= 2147483654);
  };
  const all = (khoState.routes || []).filter(function (r) { return !laRouteMacDinh(r); });
  const active = all.filter(function (r) { return !r.disabled; });
  const disabled = all.filter(function (r) { return r.disabled; });
  const specs = [
    {
      key: 'r1',
      title: 'Route WAN1',
      expectedGw: '%pppoe-out1',
      matchGw: function (gw) {
        const g = String(gw || '').toLowerCase();
        return g.indexOf('pppoe-out1') !== -1 || g.indexOf('1.1.1.1') !== -1 || g.indexOf('ether1') !== -1;
      },
      table: 'ra-wan1',
      matchTable: mkBai5KhopBang1,
      hint: /out1|wan1|ether1|1\.1\.1\.1/i
    },
    {
      key: 'r2',
      title: 'Route WAN2',
      expectedGw: '%pppoe-out2',
      matchGw: function (gw) {
        const g = String(gw || '').toLowerCase();
        return g.indexOf('pppoe-out2') !== -1 || g.indexOf('2.2.2.2') !== -1 || g.indexOf('ether2') !== -1;
      },
      table: 'ra-wan2',
      matchTable: mkBai5KhopBang2,
      hint: /out2|wan2|ether2|2\.2\.2\.2/i
    }
  ];
  const scoreFn = function (r, sp) {
    let sc = 0;
    const gw = String(r.gateway || '').trim();
    const tb = String(r.routing_table || '').trim();
    if (sp.matchGw(gw)) sc += 20;
    else if (sp.hint.test(gw)) sc += 5;
    if (sp.matchTable(tb)) sc += 12;
    else if (sp.hint.test(tb)) sc += 5;
    if (mkBai5LaDefaultDst(r.dst_address)) sc += 2;
    return sc;
  };
  const paired = mkBai5GhepCap(specs, active, scoreFn);
  const disabledPair = mkBai5GhepCap(specs, disabled, scoreFn);

  const out = [];
  specs.forEach(function (sp, idx) {
    const r = paired[idx];
    const dis = disabledPair[idx];
    const missingTxt = dis ? '(đang bị Disable — hãy Enable lại)' : '(chưa tạo tuyến)';
    const dst = r ? String(r.dst_address || '').trim() : '';
    const gw = r ? String(r.gateway || '').trim() : '';
    const tb = r ? String(r.routing_table || '').trim() : '';

    const dstOk = Boolean(r && mkBai5LaDefaultDst(dst));
    const gwOk = Boolean(r && sp.matchGw(gw));
    const tbOk = Boolean(r && sp.matchTable(tb));

    out.push({
      id: 'mk5_' + sp.key + '_dst',
      name: '[Phần 3 - ' + sp.title + '] Dst. Address',
      expected: '0.0.0.0/0',
      actual: r ? (dst || '0.0.0.0/0') : missingTxt,
      passed: dstOk,
      message: dstOk ? 'Chính xác' : 'Cần nhập Dst. Address = 0.0.0.0/0'
    });
    out.push({
      id: 'mk5_' + sp.key + '_gw',
      name: '[Phần 3 - ' + sp.title + '] Gateway',
      expected: sp.expectedGw,
      actual: r ? (gw || '(chưa nhập)') : missingTxt,
      passed: gwOk,
      message: gwOk ? 'Chính xác' : ('Cần nhập Gateway = ' + sp.expectedGw)
    });
    out.push({
      id: 'mk5_' + sp.key + '_table',
      name: '[Phần 3 - ' + sp.title + '] Routing Table',
      expected: sp.table,
      actual: r ? (tb || '(chưa chọn / để trống)') : missingTxt,
      passed: tbOk,
      message: tbOk ? 'Chính xác' : ('Cần chọn/nhập Routing Table = ' + sp.table)
    });
  });
  return out;
}

window.DEVICE_MIKROTIK_HEXS_LESSONS.push({
  id: 'mikrotik_hexs-bai5',
  title: 'Cấu hình Policy Routing',
  subtitle: 'Định tuyến địa chỉ IP theo chính sách (Policy Based Routing)',
  instructions: [
    '<div class="ftc-pbr-diagram-wrap" style="text-align:center;margin:2px 0 6px;">' +
    '<img src="assets/mikrotik_pbr_diagram.jpg?v=605646a08a1986a2" ' +
    'alt="Sơ đồ Bài thực hành Policy Based Routing (PBR)" ' +
    'style="max-width:100%;height:auto;border-radius:10px;box-shadow:0 3px 12px rgba(15,23,42,0.12);border:1px solid #e2e8f0;cursor:pointer;display:block;margin:0 auto;transition:transform 0.2s ease;" ' +
    'onmouseover="this.style.transform=\'scale(1.01)\'" onmouseout="this.style.transform=\'scale(1)\'" ' +
    'onclick="window._ftcMoXemAnh && window._ftcMoXemAnh(this.src)" ' +
    'title="Nhấp vào để phóng to toàn màn hình">' +
    '<div style="font-size:11.5px;color:#64748b;margin-top:6px;display:flex;align-items:center;justify-content:center;gap:4px;cursor:pointer;" onclick="window._ftcMoXemAnh && window._ftcMoXemAnh(\'assets/mikrotik_pbr_diagram.jpg?v=605646a08a1986a2\')">' +
    '<span>🔍</span> <i>Nhấp vào ảnh để phóng to toàn màn hình</i>' +
    '</div>' +
    '</div>',
    '<b>Yêu cầu đề bài:</b>',
    '• <b>PC 1 (192.168.1.100)</b>: Định tuyến ra đường <b>%pppoe-out1</b> (bảng ra-wan1).',
    '• <b>PC 2 (192.168.1.101)</b>: Định tuyến ra đường <b>%pppoe-out2</b> (bảng ra-wan2).',
  ],
  practiceUrl: '/sim_mikrotik_hexs/index.html',

  syncStateForGrading: function (device, lesson, mode) {
    if (mode !== 'practice' || typeof window.mkDongBoTrangThaiKho !== 'function') return null;
    return window.mkDongBoTrangThaiKho(5);
  },

  grading: {
    description: 'Kiểm tra Policy Routing 2-PC / 2-WAN (Routing Tables + Firewall Mangle + IP Routes) trên MikroTik hEX S',
    rules: [
      { id: 'mk5_bang', name: 'Tạo 2 bảng định tuyến ra-wan1 và ra-wan2 (tích chọn FIB)', selector: 'tr', expected: 'ra-wan1', type: 'text_contains', required: true },
      { id: 'mk5_mangle', name: 'Tạo 2 luật Mangle mark routing cho PC1 (192.168.1.100) và PC2 (192.168.1.101)', selector: 'tr', expected: '192.168.1.100', type: 'text_contains', required: true },
      { id: 'mk5_route', name: 'Tạo 2 Default Route ra 2 WAN qua bảng ra-wan1 và ra-wan2', selector: 'tr', expected: '0.0.0.0/0', type: 'text_contains', required: true }
    ],

    customGrading: function (allDocs) {
      const laThucHanh = (typeof window.ftcLayCheDo === 'function') && window.ftcLayCheDo() === 'practice';
      const khoState = laThucHanh && window._ftcMkKhoState ? window._ftcMkKhoState.bai5 : null;

      if (laThucHanh && khoState) {
        const details = []
          .concat(mkBai5ChamBangKho(khoState))
          .concat(mkBai5ChamMangleKho(khoState))
          .concat(mkBai5ChamRouteKho(khoState));

        const soDung = details.filter(function (d) { return d.passed; }).length;
        const datCaBai = soDung === details.length;
        return {
          passed: datCaBai,
          score: datCaBai ? 100 : Math.round((soDung / details.length) * 100),
          passedCount: soDung,
          totalRules: details.length,
          details: details,
          trangHienTaiDat: true,
          daVaoTrangCuoi: datCaBai
        };
      }

      let doc = null;
      for (const d of allDocs) {
        try {
          if (mkBai5DocHash(d)) { doc = d; break; }
        } catch (e) { }
      }
      if (doc) mkBai5ChupTheoTrang(doc);

      const h = doc ? mkBai5DocHash(doc) : '';
      const dangOHopThoai = h.indexOf('#Routing:Tables.') === 0 || h.indexOf('#IP:Routes.') === 0 || h.indexOf('#IP:Firewall.Mangle.') === 0;

      const dsBang = window._FTC_MK5_DS_BANG || [];
      const dsTuyen = window._FTC_MK5_DS_TUYEN || [];
      const dsMangle = window._FTC_MK5_DS_MANGLE || [];

      const b1Saved = !!window._FTC_MK5_BANG1_SAVED || dsBang.some(function (b) { return b.ten === 'ra-wan1' || b.ten === 'ISP1'; });
      const b2Saved = !!window._FTC_MK5_BANG2_SAVED || dsBang.some(function (b) { return b.ten === 'ra-wan2'; });
      const bangDat = b1Saved && b2Saved;

      const m1Saved = !!window._FTC_MK5_MANGLE1_SAVED || dsMangle.some(function (m) {
        const raw = (m.raw || '').toLowerCase();
        return (m.src === '192.168.1.100' || raw.includes('192.168.1.100')) &&
          (raw.includes('ra-wan1') || raw.includes('isp1') || m.action.includes('mark'));
      });
      const m2Saved = !!window._FTC_MK5_MANGLE2_SAVED || dsMangle.some(function (m) {
        const raw = (m.raw || '').toLowerCase();
        return (m.src === '192.168.1.101' || raw.includes('192.168.1.101')) &&
          (raw.includes('ra-wan2') || m.action.includes('mark'));
      });
      const mangleDat = m1Saved && m2Saved;

      const r1Saved = !!window._FTC_MK5_ROUTE1_SAVED || dsTuyen.some(function (t) {
        const gw = (t.gateway || '').toLowerCase();
        const bang = (t.bang || '').toLowerCase();
        return (gw.includes('pppoe-out1') || gw.includes('1.1.1.1') || gw.includes('ether1')) &&
          (bang.includes('ra-wan1') || bang.includes('isp1'));
      });
      const r2Saved = !!window._FTC_MK5_ROUTE2_SAVED || dsTuyen.some(function (t) {
        const gw = (t.gateway || '').toLowerCase();
        const bang = (t.bang || '').toLowerCase();
        return (gw.includes('pppoe-out2') || gw.includes('2.2.2.2') || gw.includes('ether2')) &&
          bang.includes('ra-wan2');
      });
      const routeDat = r1Saved && r2Saved;

      const details = [];

      // Tiêu chí 1: Routing Tables (ra-wan1 và ra-wan2 đều có FIB)
      details.push({
        id: 'mk5_rule_bang',
        name: 'Phần 1: Bảng định tuyến ra-wan1 và ra-wan2 (FIB đã bật)',
        expected: 'Tạo đủ 2 bảng: ra-wan1 và ra-wan2 (tích chọn FIB)',
        actual: bangDat ? 'Đã tạo đủ 2 bảng ra-wan1 và ra-wan2' : (b1Saved ? 'Mới tạo bảng ra-wan1, còn thiếu ra-wan2' : 'Chưa tạo đủ 2 bảng định tuyến'),
        passed: bangDat,
        message: bangDat ? 'Chính xác' : 'Cần vào Routing > Tables tạo 2 bảng ra-wan1 và ra-wan2, tích chọn ô FIB'
      });

      // Tiêu chí 2: Firewall Mangle (prerouting mark routing cho 2 PC)
      details.push({
        id: 'mk5_rule_mangle',
        name: 'Phần 2: Mangle Rule đánh dấu luồng cho PC1 (100) và PC2 (101)',
        expected: 'PC1 192.168.1.100 -> ra-wan1 | PC2 192.168.1.101 -> ra-wan2',
        actual: mangleDat ? 'Đã tạo đủ 2 luật Mangle cho PC1 và PC2' : (m1Saved ? 'Mới tạo luật cho PC1 (192.168.1.100), còn thiếu PC2' : 'Chưa tạo luật Mangle'),
        passed: mangleDat,
        message: mangleDat ? 'Chính xác' : 'Cần vào IP > Firewall > Mangle tạo 2 luật prerouting mark routing cho 192.168.1.100 (ra-wan1) và 192.168.1.101 (ra-wan2)'
      });

      // Tiêu chí 3: IP Routes (2 Default Route trỏ đúng 2 bảng)
      details.push({
        id: 'mk5_rule_route',
        name: 'Phần 3: Default Route 0.0.0.0/0 trỏ 2 bảng ra-wan1 và ra-wan2',
        expected: 'Gateway %pppoe-out1 trỏ ra-wan1 | Gateway %pppoe-out2 trỏ ra-wan2',
        actual: routeDat ? 'Đã tạo đủ 2 tuyến Default Route ra 2 WAN' : (r1Saved ? 'Mới tạo tuyến cho ra-wan1, còn thiếu ra-wan2' : 'Chưa tạo tuyến Route ra 2 WAN'),
        passed: routeDat,
        message: routeDat ? 'Chính xác' : 'Cần vào IP > Routes tạo 2 tuyến 0.0.0.0/0: %pppoe-out1 vào ra-wan1 và %pppoe-out2 vào ra-wan2'
      });

      const soDung = details.filter(function (d) { return d.passed; }).length;
      const datCaBai = (soDung === details.length) && !dangOHopThoai;

      return {
        passed: datCaBai,
        score: datCaBai ? 100 : Math.round((soDung / details.length) * 100),
        passedCount: soDung,
        totalRules: details.length,
        details: details,
        trangHienTaiDat: true,
        daVaoTrangCuoi: datCaBai
      };
    }
  },

  onSimLoad: function (simWin) {
    try {
      const doc = simWin.document;
      const laTrangLogin = doc && doc.querySelector('input#name') && doc.querySelector('input#password');
      const attemptId = (typeof window !== 'undefined' && window._ftcCurrentAttemptId) || '';
      const daKhoiTaoPhien = Boolean(attemptId && window._FTC_MK5_ATTEMPT_ID === attemptId);
      const coDuLieu = Boolean(
        window._FTC_MK5_BANG1_SAVED || window._FTC_MK5_BANG2_SAVED ||
        window._FTC_MK5_ROUTE1_SAVED || window._FTC_MK5_ROUTE2_SAVED ||
        window._FTC_MK5_MANGLE1_SAVED || window._FTC_MK5_MANGLE2_SAVED ||
        window._FTC_MK5_BANG1_APPLIED || window._FTC_MK5_BANG2_APPLIED ||
        window._FTC_MK5_ROUTE1_APPLIED || window._FTC_MK5_ROUTE2_APPLIED ||
        window._FTC_MK5_MANGLE1_APPLIED || window._FTC_MK5_MANGLE2_APPLIED
      );
      const chuaKhoiTao = attemptId ? !daKhoiTaoPhien : !coDuLieu;

      if ((laTrangLogin && !daKhoiTaoPhien) || chuaKhoiTao) {
        if (attemptId) window._FTC_MK5_ATTEMPT_ID = attemptId;
        if (window._ftcMkKhoState) delete window._ftcMkKhoState.bai5;
        window._FTC_MK5_BANG_SAVED = false;
        window._FTC_MK5_ROUTE_SAVED = false;
        window._FTC_MK5_MANGLE_SAVED = false;
        window._FTC_MK5_BANG1_SAVED = false;
        window._FTC_MK5_BANG2_SAVED = false;
        window._FTC_MK5_ROUTE1_SAVED = false;
        window._FTC_MK5_ROUTE2_SAVED = false;
        window._FTC_MK5_MANGLE1_SAVED = false;
        window._FTC_MK5_MANGLE2_SAVED = false;
        window._FTC_MK5_BANG1_APPLIED = false;
        window._FTC_MK5_BANG2_APPLIED = false;
        window._FTC_MK5_ROUTE1_APPLIED = false;
        window._FTC_MK5_ROUTE2_APPLIED = false;
        window._FTC_MK5_MANGLE1_APPLIED = false;
        window._FTC_MK5_MANGLE2_APPLIED = false;
        window._FTC_MK5_DS_BANG = null;
        window._FTC_MK5_DS_TUYEN = null;
        window._FTC_MK5_DS_MANGLE = null;
        try {
          const ktvId = (typeof window.getKtvClientId === 'function' ? window.getKtvClientId() : '') || 'ktv_default';
          simWin.fetch('/sim_mikrotik_hexs/ftc_dat_lai?bai=5&_ktv=' + encodeURIComponent(ktvId) + '&_t=' + Date.now());
        } catch (e) { }
      }

      if (!simWin._ftcMkBai5TheoDoiLuu) {
        simWin._ftcMkBai5TheoDoiLuu = true;

        simWin.setInterval(function () {
          try {
            const d = simWin.document;
            if (d) {
              mkBai5ChupTheoTrang(d);
              mkBai5GanNhapBangCho(simWin, d);
            }
          } catch (e) { }
        }, 250);
        try {
          const dNow = simWin.document;
          if (dNow) mkBai5GanNhapBangCho(simWin, dNow);
        } catch (e) { }

        const batNutLuu = function (e) {
          try {
            const btn = e.target && e.target.closest && e.target.closest('a, button, input');
            if (!btn) return;
            const txt = (btn.textContent || btn.value || '').trim().toLowerCase();
            if (!/^(ok|apply)$/.test(txt)) return;

            const d = simWin.document;
            const h = mkBai5DocHash(d);
            const laThucHanhLuu = (typeof window.ftcLayCheDo === 'function') && window.ftcLayCheDo() === 'practice';
            if (h.indexOf('#Routing:Tables') === 0) {
              const nameField = mkBai5DocTruongForm(d, 'Name');
              if (nameField) {
                if (nameField.gt === 'ra-wan1' || nameField.gt === 'ISP1') {
                  if (txt === 'apply') {
                    window._FTC_MK5_BANG1_APPLIED = true;
                    if (laThucHanhLuu) window._FTC_MK5_BANG1_SAVED = true;
                  }
                  if (txt === 'ok') { window._FTC_MK5_BANG1_APPLIED = true; window._FTC_MK5_BANG1_SAVED = true; }
                }
                if (nameField.gt === 'ra-wan2') {
                  if (txt === 'apply') {
                    window._FTC_MK5_BANG2_APPLIED = true;
                    if (laThucHanhLuu) window._FTC_MK5_BANG2_SAVED = true;
                  }
                  if (txt === 'ok') { window._FTC_MK5_BANG2_APPLIED = true; window._FTC_MK5_BANG2_SAVED = true; }
                }
              }
              if (txt === 'ok') {
                simWin.setTimeout(function () {
                  try {
                    const curH = (simWin.location && simWin.location.hash) || '';
                    if (curH.indexOf('#Routing:Tables.') === 0 || curH === '#Routing:Tables.new') {
                      if (typeof simWin.openContent === 'function') simWin.openContent('#Routing:Tables');
                      else simWin.location.hash = '#Routing:Tables';
                    }
                  } catch (e2) { }
                }, 140);
              }
            } else if (h.indexOf('#IP:Routes') === 0) {
              const rtField = mkBai5DocTruongForm(d, 'Routing Table');
              if (rtField) {
                if (rtField.gt === 'ra-wan1' || rtField.gt === 'ISP1') {
                  if (txt === 'apply') {
                    window._FTC_MK5_ROUTE1_APPLIED = true;
                    if (laThucHanhLuu) window._FTC_MK5_ROUTE1_SAVED = true;
                  }
                  if (txt === 'ok') { window._FTC_MK5_ROUTE1_APPLIED = true; window._FTC_MK5_ROUTE1_SAVED = true; }
                }
                if (rtField.gt === 'ra-wan2') {
                  if (txt === 'apply') {
                    window._FTC_MK5_ROUTE2_APPLIED = true;
                    if (laThucHanhLuu) window._FTC_MK5_ROUTE2_SAVED = true;
                  }
                  if (txt === 'ok') { window._FTC_MK5_ROUTE2_APPLIED = true; window._FTC_MK5_ROUTE2_SAVED = true; }
                }
              }
              if (txt === 'ok') {
                simWin.setTimeout(function () {
                  try {
                    const curH = (simWin.location && simWin.location.hash) || '';
                    if (curH.indexOf('#IP:Routes.') === 0 || curH === '#IP:Routes.new') {
                      if (typeof simWin.openContent === 'function') simWin.openContent('#IP:Routes');
                      else simWin.location.hash = '#IP:Routes';
                    }
                  } catch (e2) { }
                }, 140);
              }
            } else if (h.indexOf('#IP:Firewall.Mangle') === 0) {
              const srcField = mkBai5DocTruongForm(d, 'Src. Address');
              const markField = mkBai5DocTruongForm(d, 'New Routing Mark');
              const s = srcField ? srcField.gt : '';
              const m = markField ? markField.gt : '';
              if (s === '192.168.1.100' || m === 'ra-wan1' || m === 'ISP1') {
                if (txt === 'apply') {
                  window._FTC_MK5_MANGLE1_APPLIED = true;
                  if (laThucHanhLuu) window._FTC_MK5_MANGLE1_SAVED = true;
                }
                if (txt === 'ok') { window._FTC_MK5_MANGLE1_APPLIED = true; window._FTC_MK5_MANGLE1_SAVED = true; }
              }
              if (s === '192.168.1.101' || m === 'ra-wan2') {
                if (txt === 'apply') {
                  window._FTC_MK5_MANGLE2_APPLIED = true;
                  if (laThucHanhLuu) window._FTC_MK5_MANGLE2_SAVED = true;
                }
                if (txt === 'ok') { window._FTC_MK5_MANGLE2_APPLIED = true; window._FTC_MK5_MANGLE2_SAVED = true; }
              }
              if (txt === 'ok') {
                simWin.setTimeout(function () {
                  try {
                    const curH = (simWin.location && simWin.location.hash) || '';
                    if (curH.indexOf('#IP:Firewall.Mangle.') === 0 || curH === '#IP:Firewall.Mangle.new') {
                      if (typeof simWin.openContent === 'function') simWin.openContent('#IP:Firewall.Mangle');
                      else simWin.location.hash = '#IP:Firewall.Mangle';
                    }
                  } catch (e2) { }
                }, 140);
              }
            }
          } catch (err) { }
        };

        const onPointerDownNutLuu = function (e) {
          try {
            if (mkBai5LaThucHanh()) {
              const btn = e.target && e.target.closest && e.target.closest('a, button, input');
              const txt = btn ? (btn.textContent || btn.value || '').trim().toLowerCase() : '';
              if (/^(ok|apply)$/.test(txt)) {
                const rowInfo = mkBai5TimHangBangCho(simWin.document);
                const inp = rowInfo && rowInfo.select && rowInfo.select._ftcBangChoInput;
                const val = inp && !inp.disabled ? inp.value.trim() : '';
                if (val && !mkBai5DongBoInputVaoSelectSync(simWin, rowInfo.select, val)) {
                  mkBai5DangKyBangCho(simWin, val);
                  return;
                }
              }
            }
          } catch (err2) { }
          batNutLuu(e);
        };

        const onClickNutLuu = function (e) {
          try {
            if (mkBai5LaThucHanh()) {
              const btn = e.target && e.target.closest && e.target.closest('a, button, input');
              const txt = btn ? (btn.textContent || btn.value || '').trim().toLowerCase() : '';
              if (btn && /^(ok|apply)$/.test(txt) && !btn._ftcBypassBangCho) {
                const rowInfo = mkBai5TimHangBangCho(simWin.document);
                const inp = rowInfo && rowInfo.select && rowInfo.select._ftcBangChoInput;
                const val = inp && !inp.disabled ? inp.value.trim() : '';
                if (val) {
                  if (!mkBai5DongBoInputVaoSelectSync(simWin, rowInfo.select, val)) {
                    e.preventDefault();
                    e.stopPropagation();
                    if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
                    mkBai5DangKyBangCho(simWin, val).then(function (data) {
                      if (data && data.ok) {
                        mkBai5ApDungOptionSelect(simWin, rowInfo.select, data.id, data.name);
                      }
                      btn._ftcBypassBangCho = true;
                      try { btn.click(); } finally { btn._ftcBypassBangCho = false; }
                    });
                    return;
                  }
                }
              }
              if (/^(ok|apply)$/.test(txt)) {
                simWin.setTimeout(function () { mkBai5DongBoBangChoTuMayChu(simWin); }, 180);
              }
            }
          } catch (err3) { }
          batNutLuu(e);
        };

        try {
          simWin.document.addEventListener('pointerdown', onPointerDownNutLuu, true);
          simWin.document.addEventListener('click', onClickNutLuu, true);
        } catch (err) { }
      }
    } catch (e) { }
  },

  guidePopups: (window.TOOLTIPS_MIKROTIK_HEXS
    && window.TOOLTIPS_MIKROTIK_HEXS['mikrotik_hexs-bai5']) || []
});

window.mkBai5Reset = function () {
  window._FTC_MK5_BANG_SAVED = false;
  window._FTC_MK5_ROUTE_SAVED = false;
  window._FTC_MK5_MANGLE_SAVED = false;
  window._FTC_MK5_BANG1_SAVED = false;
  window._FTC_MK5_BANG2_SAVED = false;
  window._FTC_MK5_ROUTE1_SAVED = false;
  window._FTC_MK5_ROUTE2_SAVED = false;
  window._FTC_MK5_MANGLE1_SAVED = false;
  window._FTC_MK5_MANGLE2_SAVED = false;
  window._FTC_MK5_BANG1_APPLIED = false;
  window._FTC_MK5_BANG2_APPLIED = false;
  window._FTC_MK5_ROUTE1_APPLIED = false;
  window._FTC_MK5_ROUTE2_APPLIED = false;
  window._FTC_MK5_MANGLE1_APPLIED = false;
  window._FTC_MK5_MANGLE2_APPLIED = false;
  window._FTC_MK5_DS_BANG = null;
  window._FTC_MK5_DS_TUYEN = null;
  window._FTC_MK5_DS_MANGLE = null;
  window._FTC_MK5_ATTEMPT_ID = null;
  window._FTC_MK5_BANG_CHO_MAP = {};
  window._FTC_MK5_BANG_CHO_CACHE = {};
  window._FTC_MK5_BANG_CHO_INFLIGHT = {};
  if (window._ftcMkKhoState) delete window._ftcMkKhoState.bai5;
};
