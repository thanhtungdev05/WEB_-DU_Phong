#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
MAY CHU GIA LAP — MikroTik hEX S (RouterOS/WebFig 7.14.3)
==========================================================

CACH CHAY:
    python server.py            (mac dinh cong 8080)
    python server.py 9000
Roi mo trinh duyet vao  http://localhost:8080/

NGUYEN TAC (xem CLAUDE.md muc 4.1):
  - Tai nguyen tinh trong src/www/ phuc vu NGUYEN VAN, trung sha256 voi
    reference/. TUYET DOI khong sua master-min.js / .jg / curve255.js.
  - Moi khac biet nam o tang may chu: /jsproxy tra gi.

LUONG /jsproxy:
  1. Goi 40 byte bat dau bang 8 byte 0  -> BAT TAY (chua ma hoa):
     tra [id u32 BE][4 byte 0][khoa cong may chu 32 byte]
  2. Cac goi sau -> giai ma RC4, doc khung M2, dieu phoi theo duong dan lenh,
     tra khung M2 da ma hoa.

TRANG THAI HIEN TAI: phat lai khung tra loi THAT da thu tu thiet bi
(src/du_lieu_goc/), chi thay lai id phien va so hieu yeu cau. Day la MUC 3
(dung hop dong giao tiep). Muc 4 (kho cau hinh) se noi o GD4.
"""
import gzip
import json
import os
import struct
import sys
import threading
import time
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import m2                      # noqa: E402
import mat_ma                  # noqa: E402
import kho_cau_hinh            # noqa: E402

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer  # noqa: E402
from http.cookies import SimpleCookie  # noqa: E402
from urllib.parse import unquote  # noqa: E402

_HERE = os.path.dirname(os.path.abspath(__file__))
WWW = os.path.join(_HERE, "www")
DU_LIEU = os.path.join(_HERE, "du_lieu_goc")
CONG = int(sys.argv[1]) if (len(sys.argv) > 1 and str(sys.argv[1]).isdigit()) else 8080

# The he thong trong khung M2 (xac nhan tu ma goc + 46 khung that)
T_PHIEN = 0xFF0001     # mang u32 — [id phien]  (trong YEU CAU: duong dan)
T_DUONG_DAN = 0xFF0002  # mang u32 — duong dan lenh
T_LOAI = 0xFF0003      # u8
T_LENH = 0xFF0007      # u32 — ma lenh
T_SO_HIEU = 0xFF0006   # u32 — so hieu yeu cau, may chu vong lai
T_DU_LIEU = 0xFE0002   # mang khung con — cac dong du lieu
T_ID = 0xFE0001        # u8/u32 — id cua mot dong trong bang

# Ma lenh GHI — rut tu ma goc, da do that tren thiet bi 2026-08-25
L_SUA_MUC = 0xFE000E    # ObjectHolder.setObject
L_SUA_DONG = 0xFE0003   # ObjectMap.setObject (co ufe0001)
L_THEM_DONG = 0xFE0005  # ObjectMap.setObject (khong ufe0001)
L_XOA_DONG = 0xFE0006   # ObjectMap.removeObject
L_DOI_CHO = 0xFE0007    # ObjectMap.moveObjectAfter (ufe0005 = id dong ke sau)
LOI_KHONG_CO = 0xFE0004   # "object doesn't exist" — do that L1/L2
LOI_THIEU_TRUONG = 0xFE0006  # do that L3, kem sff0009 'name or regexp required'

L_BAT_DAU = 0xFE000F    # ObjectQuery.start  — cap id phien truy van
L_HUY_TV = 0xFE0011     # ObjectQuery.stop   — huy phien truy van

# TERMINAL — duong dan [76]. Ma lenh rut tu Terminal.prototype.* trong ma goc,
# da do that tren thiet bi 2026-08-25 (reference/khung_terminal/).
DD_TERMINAL = (76,)
L_TERM_MO = 0xA0065     # login : s7='vt102', u5=rong, u6=cao -> ACK + ufe0001
L_TERM_DONG = 0xA0066    # close : ufe0001
L_TERM_GO = 0xA0067      # input : r2=[byte], u3=so byte da nhan, ufe0001
L_TERM_CO = 0xA0068      # winch : u5/u6 khi doi kich thuoc cua so

# LENH HANH DONG (`doit`) — Doit.prototype.doit trong ma goc:
#     req = {...cac truong...}; req.Uff0001 = path; req.uff0007 = attrs.cmd
# `cmd` la so NHO (1,2,5,6,7,9...) rieng cho tung duong dan, KHONG phai ma
# lenh chung. Do that 2026-08-25 (reference/khung_doit/):
#   [82] cmd 1 Wake on LAN -> ACK tran 4 the, 51 byte
#   [138,1] cmd 1 WPS tren thiet bi khong co WiFi -> loi 0xfe0004
DOIT_CMD_TOI_DA = 0x100     # cmd cua doit luon la so nho; phan biet voi ma lenh

# Nhung viec KHONG duoc phep thi hanh — ke ca tren ban gia lap, vi hoc vien
# bam nham thi mat sach trang thai hoc tap. Tra dung khung ACK nhu that
# nhung KHONG dong vao kho. Ghi ro trong ISSUES.md.
DOIT_CHAN = {
    (24,): {5: "Reboot", 6: "Shutdown", 7: "Reset Configuration",
            9: "Confirm Reboot"},
    (67,): {2: "Restore"},
    (19, 3): {2: "Revoke certificate"},
}

L_DANG_KY = 0xFE0012    # subscribe
L_HUY_DANG_KY = 0xFE0013  # unsubscribe

_KHO_LOCK = threading.RLock()
_KHO_THEO_KTV = {}
_KHO_LAST_SEEN = {}
_KHO_CONTEXT = threading.local()
_KHO_TTL_SECONDS = max(60, int(os.environ.get("FTC_SIM_SESSION_TTL", "3600") or 3600))
_KHO_MAX_SESSIONS = max(
    50,
    int(
        os.environ.get(
            "FTC_MIKROTIK_MAX_SESSIONS",
            os.environ.get("FTC_SIM_LIGHT_MAX_SESSIONS", "1500"),
        )
        or 1500
    ),
)
_PHIEN_MAX_SESSIONS = _KHO_MAX_SESSIONS


def _kho_cua_ktv(key):
    """Return an in-memory configuration store isolated to one portal session."""
    now = time.time()
    with _KHO_LOCK:
        stale = [session_key for session_key, seen_at in _KHO_LAST_SEEN.items()
                 if now - seen_at > _KHO_TTL_SECONDS]
        for session_key in stale:
            _KHO_THEO_KTV.pop(session_key, None)
            _KHO_LAST_SEEN.pop(session_key, None)
        if key not in _KHO_THEO_KTV:
            if len(_KHO_THEO_KTV) >= _KHO_MAX_SESSIONS:
                excess = len(_KHO_THEO_KTV) - _KHO_MAX_SESSIONS + 1
                oldest_keys = [k for k, _ in sorted(_KHO_LAST_SEEN.items(), key=lambda kv: kv[1])[:excess]]
                for old_key in oldest_keys:
                    _KHO_THEO_KTV.pop(old_key, None)
                    _KHO_LAST_SEEN.pop(old_key, None)
            # Never load the legacy shared cau_hinh.json: every KTV starts clean.
            _KHO_THEO_KTV[key] = kho_cau_hinh.KhoCauHinh(tu_dia=False)
            _KHO_THEO_KTV[key].sua_dong((20, 0), 9, {6: (33, b"fpt"), 5: (33, b"123")})
        _KHO_LAST_SEEN[key] = now
        return _KHO_THEO_KTV[key]


def dat_lai_factory_ktv(key):
    """Đặt lại hoàn toàn cấu hình KTV về trạng thái xuất xưởng sạch 100%."""
    with _KHO_LOCK:
        moi = kho_cau_hinh.KhoCauHinh(tu_dia=False)
        # Khởi tạo mặc định: PPPoE User/Pass
        moi.sua_dong((20, 0), 9, {6: (33, b"fpt"), 5: (33, b"123")})
        _KHO_THEO_KTV[key] = moi
        _KHO_LAST_SEEN[key] = time.time()
        return moi


class _KhoTheoKTV:
    """Compatibility proxy so existing protocol code keeps using ``KHO``."""
    def _current(self):
        return _kho_cua_ktv(getattr(_KHO_CONTEXT, "key", "anonymous"))

    @property
    def khoa(self):
        return self._current().khoa

    def luu(self):
        # Session state is intentionally memory-only; writing one shared file
        # would leak a technician's answer into another technician's lab.
        return None

    def __getattr__(self, name):
        return getattr(self._current(), name)


KHO = _KhoTheoKTV()

MIME = {
    ".html": "text/html", ".js": "application/javascript", ".css": "text/css",
    ".png": "image/png", ".svg": "image/svg+xml", ".gif": "image/gif",
    ".jg": "text/plain", ".ttf": "font/ttf",
}
_COMPRESSIBLE_MIMES = {
    "text/html", "application/javascript", "text/css", "text/plain", "image/svg+xml",
}
_WWW_CACHE_LOCK = threading.Lock()
_WWW_STATIC_CACHE = {}  # p -> (raw_bytes, gzip_bytes_or_none, kieu)

# Chan dieu huong ra lien ket ngoai (mikrotik.com, mt.lv, help.mikrotik.com) ben trong iframe
# gia lap (dac biet khi KTV cham nham logo tren man hinh dien thoai/Zalo). Khong dung file
# reference/root/index.html hay src/www/* de giu nguyen SHA256 goc.
_FTC_MK_EXTERNAL_LINK_GUARD_JS = (
    b'<script>(function(){try{'
    b'if(window._ftcMkExternalGuard)return;window._ftcMkExternalGuard=true;'
    b'var isExt=function(href){'
    b'if(!href)return false;var s=String(href).trim();'
    b'if(!s||s.charAt(0)==="#"||/^(?:javascript|mailto|tel|sms):/i.test(s))return false;'
    b'try{var u=new URL(s,window.location.href);'
    b'return u.origin!==window.location.origin||/(?:^|\\.)(?:mikrotik\\.com|mt\\.lv)$/i.test(u.hostname);'
    b'}catch(_eu){return /^https?:/i.test(s);}};'
    b'var neutralize=function(root){try{'
    b'var list=(root||document).querySelectorAll("a[href],area[href]");'
    b'for(var i=0;i<list.length;i++){var a=list[i],h=a.getAttribute("href");'
    b'if(isExt(h)){a.setAttribute("data-ftc-blocked-href",h);a.setAttribute("href","javascript:void(0)");a.removeAttribute("target");a.style.cursor="default";}'
    b'}}catch(_en){}};'
    b'var stopExt=function(ev){try{'
    b'var a=ev&&ev.target&&ev.target.closest?ev.target.closest("a[href],area[href]"):null;'
    b'if(!a)return;var h=a.getAttribute("href");'
    b'if(isExt(h)||a.hasAttribute("data-ftc-blocked-href")){'
    b'ev.preventDefault();ev.stopPropagation();if(typeof ev.stopImmediatePropagation==="function")ev.stopImmediatePropagation();return false;'
    b'}}catch(_es){}};'
    b'document.addEventListener("click",stopExt,true);'
    b'document.addEventListener("auxclick",stopExt,true);'
    b'if(document.readyState==="loading"){document.addEventListener("DOMContentLoaded",function(){neutralize(document);});}else{neutralize(document);}'
    b'if(typeof window.open==="function"&&!window._ftcMkOrigOpen){'
    b'window._ftcMkOrigOpen=window.open;'
    b'window.open=function(u){try{if(u&&isExt(u))return null;}catch(_eo){}return window._ftcMkOrigOpen.apply(window,arguments);};}'
    b'}catch(_eg){}})();</script>\n'
)


def _inject_external_link_guard(raw_html):
    """Chen guard chan click/redirect ra domain ngoai vao moi tai lieu HTML phuc vu tu WWW."""
    if b'</body>' in raw_html:
        return raw_html.replace(b'</body>', _FTC_MK_EXTERNAL_LINK_GUARD_JS + b'</body>', 1)
    if b'<script' in raw_html:
        return raw_html.replace(b'<script', _FTC_MK_EXTERNAL_LINK_GUARD_JS + b'<script', 1)
    return raw_html + _FTC_MK_EXTERNAL_LINK_GUARD_JS

NHAT_KY = os.path.join(_HERE, "nhat_ky.log")
_khoa_ky = threading.Lock()
_MIKROTIK_DEBUG_LOG = os.environ.get("MIKROTIK_DEBUG_LOG", "0").strip() == "1"


def _ghi(dong):
    """In ra man hinh VA ghi vao src/nhat_ky.log khi bat MIKROTIK_DEBUG_LOG=1."""
    if not _MIKROTIK_DEBUG_LOG:
        return
    print("  " + dong)
    try:
        with _khoa_ky, open(NHAT_KY, "a", encoding="utf-8") as f:
            f.write(f"{time.strftime('%H:%M:%S')} {dong}\n")
    except Exception:
        pass


_khoa = threading.Lock()
_phien = {}          # id -> PhienMayChu
_id_ke_tiep = [7]    # thiet bi that cap id nho tang dan; bat dau tu 7
_lan_quet_phien_cuoi = [0.0]


def _nap_du_lieu():
    """
    Nap khung tra loi that theo tung duong dan lenh.

    Hai kieu ten tep:
      <duong-dan>.bin            — tra loi mot lan
      <duong-dan>__p<N>.bin      — tra loi NHIEU TRANG, trang thu N (0,1,2...)

    VI SAO CO TRANG (2026-08-25): doc ObjectMap.prototype.getall trong
    master-min.js:
        else if((rep.ufe0003!=null || rep.mfe0015) && !me.block){
            if(rep.ufe0003!=null) req.ufe0003 = rep.ufe0003;
            post(req, onreply);          // <- XIN TRANG TIEP NGAY
        }
    Tuc khung nao con the 0xfe0003 (con tro trang) thi trinh duyet lap tuc
    hoi tiep. Phat lai TINH mai mot khung co con tro -> VONG LAP VO HAN,
    tab treo cung. Da vap that o [17] History, [3,4] Log, [123,2] Cloud.
    """
    kho, kho_trang, kho_map = {}, {}, {}
    if not os.path.isdir(DU_LIEU):
        return kho, kho_trang, kho_map
    for ten in os.listdir(DU_LIEU):
        if not ten.endswith(".bin"):
            continue
        goc = ten[:-4]
        if "__p" in goc:
            phan, so = goc.split("__p")
            duong_dan = tuple(int(x) for x in phan.split("-"))
            kho_trang.setdefault(duong_dan, {})[int(so)] = Path(DU_LIEU, ten).read_bytes()
        elif goc.endswith("__map"):
            duong_dan = tuple(int(x) for x in goc[:-5].split("-"))
            kho_map[duong_dan] = Path(DU_LIEU, ten).read_bytes()
        else:
            duong_dan = tuple(int(x) for x in goc.split("-"))
            kho[duong_dan] = Path(DU_LIEU, ten).read_bytes()
    # doi dict{so:byte} -> list theo thu tu trang
    kho_trang = {k: [v[i] for i in sorted(v)] for k, v in kho_trang.items()}
    return kho, kho_trang, kho_map


# KHO_MAP — tep `<duong-dan>__map.bin`
# ------------------------------------
# MOT duong dan co the tra ve HAI kieu khung khac han nhau, tuy LENH hoi:
#
#   0xfe000d (fetch / item) -> mot doi tuong don
#   0xfe0004 (getall / map) -> mot DAY dong
#
# `[24, 2]` la vi du: hoi kieu item thi ra thong tin may (RB760iGS, hEX S,
# mmips, 7.14.3); hoi kieu map thi ra **4 dong cpu0..cpu3**.
#
# Do la duong dan CPU ma trang Tools >> Profile dung de dung o chon:
#     values: {type:'pair', c:[
#        {type:'static', map:{'4294967293':'total','4294967294':'all'}},
#        {type:'dynamic', path:[24,2]} ]}
#
# Dot thu 2026-08-24 chi hoi moi duong dan MOT kieu (theo `kieu` trong
# spec/duong-dan-lenh.json), nen chi co ban item. Hau qua: o chon CPU tren
# ban gia lap chi co `all total`, trong khi thiet bi that co
# `all cpu0 cpu1 cpu2 cpu3 total`.
#
# **Bo doi chieu GIAO DIEN tim ra cho nay** — bo kiem may chu 92/92 khong he
# thay, vi khung item van dung tuyet doi. Dung nghia "phep do ket qua cuoi".
KHO_TRA_LOI, KHO_TRANG, KHO_MAP = _nap_du_lieu()

DU_LIEU_TV = os.path.join(_HERE, "du_lieu_query")


def _nap_query():
    """
    Nap cac khung THAT cua mot phien TRUY VAN (query) — Ping, Torch, Traceroute...

    CO CHE — do that tren hEX S 2026-08-25, khung goc o reference/khung_query/:

      1. Bam Start -> uff0007 = startcmd (Ping: 0xfe000f)
         Thiet bi tra ACK + **ufe0001 = id phien truy van**.
      2. May khach goi getall (0xfe0004) KEM ufe0001 = id do.
         MOI khung tra ve MOT dong ket qua, kem **ufe0003 = con tro**.
      3. May khach phai hoi TIEP NGAY kem con tro ay. Day chinh la co che
         "ket qua chay ve": dung y het co che phan trang cua History/Log.
      4. Khong hoi tiep -> thiet bi DONG phien; hoi lai bang id cu se bi
         loi 0xfe0004. Da do that: cho 1,2 giay la mat phien.
      5. Bam Stop -> uff0007 = cancelcmd (Ping: 0xfe0011) kem ufe0001.

    Thu muc: src/du_lieu_query/<duong-dan>/g0.bin, g1.bin, ...
    """
    kho = {}
    if not os.path.isdir(DU_LIEU_TV):
        return kho
    for ten in sorted(os.listdir(DU_LIEU_TV)):
        thu_muc = os.path.join(DU_LIEU_TV, ten)
        if not os.path.isdir(thu_muc):
            continue
        dd = tuple(int(x) for x in ten.split("-"))
        tep = sorted((f for f in os.listdir(thu_muc) if f.endswith(".bin")),
                     key=lambda f: int(f[1:-4]))
        kho[dd] = [Path(thu_muc, f).read_bytes() for f in tep]
    return kho


KHO_QUERY = _nap_query()


def _nap_lenh_truy_van():
    """
    Bang startcmd / cancelcmd cua tung cong cu, boc tu cac tep .jg goc.

    KHONG duoc gia dinh moi cong cu dung 0xfe000f: Torch dung **0x1**,
    IP Scan **0x1**, RoMON Ping **0x7**, Latency Distribution **0xffffffff**.
    Da vap that: Torch bam Start khong ra gi vi may chu chi nhan 0xfe000f.
    """
    import json as _json
    p = os.path.join(_HERE, "..", "spec", "truy-van.json")
    if not os.path.exists(p):
        return {}
    return {tuple(int(x) for x in k.split("-")): v
            for k, v in _json.loads(Path(p).read_text(encoding="utf-8")).items()}


LENH_TRUY_VAN = _nap_lenh_truy_van()


def _nap_loi_truy_van():
    """
    Cong cu nao thiet bi TU CHOI ngay khi bam Start, va tu choi bang loi gi.

    DO THAT tren hEX S 2026-08-25 (reference/khung_query_loi/):

      [138,2] [138,3] [138,21]  0xfe0004  — may khong co radio WiFi
      [20,61]                   0xfe0004  — khong co modem LTE
      [135,8]                   0xfe0005  + "required parametrs missing"
                                            (loi chinh ta la CUA MikroTik)
      [127,2] [127,4]           0xfe0006  + "RoMON not running"

    TRUOC KHI CO BANG NAY bo giai lap tra ACK + id cho MOI cong cu — tuc bao
    "chay duoc" trong khi thiet bi that tu choi. Do la BIA, khong phai thieu
    du lieu. Bat duoc nho di do tung cai thay vi suy tu Ping.
    """
    import json as _json
    p = os.path.join(_HERE, "..", "spec", "truy-van-loi.json")
    if not os.path.exists(p):
        return {}
    ra = {}
    for k, v in _json.loads(Path(p).read_text(encoding="utf-8")).items():
        ra[tuple(int(x) for x in k.split("-"))] = (
            v.get("ma_loi"),
            v["mo_ta"].encode("latin-1") if v.get("mo_ta") else None)
    return ra


LOI_TRUY_VAN = _nap_loi_truy_van()

DU_LIEU_WIZARD = os.path.join(_HERE, "du_lieu_wizard")


def _nap_wizard():
    """
    Nap khung cua cac duong dan kieu `setup` (wizard nhieu buoc).

    CO CHE — do that tren hEX S 2026-08-28, khung goc o reference/khung_action/:

      Wizard KHAC han query. Khong co id phien, khong co con tro. May khach
      bam Next, thiet bi tra ve MOT khung mang hai the moi:

        0xfe000e = SO BUOC hien tai (2, 3, 4, ... 9)
        0xfe000f = TRANG THAI TICH LUY — mot ban tin M2 LONG NHAU chua moi
                   gia tri da nhap tu dau wizard toi gio, cong don dan.

      Vi du Hotspot Setup [63] tren hEX S:
        buoc 2: {0x0b: 16885952 (=192.168.1.1, little-endian), 0x01: 8, 0x0c: ...}
        buoc 3: them 0x0e (dai dia chi pool), 0x0d (Masquerade=True)
        buoc 4: them 0x49 (chung chi SSL)
        buoc 5: neu chon 'import other certificate' ma khong co khoa rieng thi
                thiet bi tra LOI THAT:
                "None of certificates has decrypted private key. ..."

    Thu muc: src/du_lieu_wizard/<duong-dan>/b0.bin, b1.bin, ...
    May chu phat lai dung day nay theo THU TU, dem theo PHIEN.

    GIOI HAN DA BIET (ghi ro trong ISSUES.md, KHONG bia):
      Chi thu duoc toi buoc 9. Buoc cuoi ("Create local HotSpot user") va
      buoc bam Next tren no — tuc buoc GHI CAU HINH THAT — CO Y khong thu,
      vi se tao Hotspot server that tren thiet bi cua anh Huynn.
    """
    kho = {}
    if not os.path.isdir(DU_LIEU_WIZARD):
        return kho
    for ten in sorted(os.listdir(DU_LIEU_WIZARD)):
        tm = os.path.join(DU_LIEU_WIZARD, ten)
        if not os.path.isdir(tm):
            continue
        dd = tuple(int(x) for x in ten.split("-"))
        kho[dd] = [Path(tm, f).read_bytes()
                   for f in sorted(os.listdir(tm),
                                   key=lambda s: int(s[1:-4]))]
    return kho


KHO_WIZARD = _nap_wizard()

DU_LIEU_TERM = os.path.join(_HERE, "du_lieu_terminal")


def _nap_terminal():
    """
    Nap dau ra THAT cua Terminal RouterOS (byte VT102, con nguyen ma mau).

    HOP DONG — doc tu Terminal.prototype.* trong master-min.js, do that
    2026-08-25 (khung goc o reference/khung_terminal/):

      mo   : uff0007 = 0xa0065, s7='vt102', u5=rong, u6=cao
             -> ACK + ufe0001 = id terminal
      go   : uff0007 = 0xa0067, r2 = [byte go], u3 = so byte da nhan, ufe0001
      co   : uff0007 = 0xa0068, u5/u6 (doi kich thuoc cua so)
      dong : uff0007 = 0xa0066, ufe0001

    DAU RA KHONG nam trong khung tra loi. Thiet bi DAY ve tren duong dan [76]
    qua kenh cho dai; byte VT102 nam trong the r2 (0x000002). May khach dang
    ky bang `subscribers[[76]] = this` trong Terminal.listen().
    """
    kho = {}
    ml = os.path.join(DU_LIEU_TERM, "muc_luc.json")
    if not os.path.exists(ml):
        return kho
    import json as _json
    for lenh, ten in _json.loads(Path(ml).read_text(encoding="utf-8")).items():
        p = os.path.join(DU_LIEU_TERM, ten + ".bin")
        if os.path.exists(p):
            kho[lenh] = Path(p).read_bytes()
    return kho


KHO_TERM = _nap_terminal()


def _the_thanh_dict(the):
    return {ten: gt for ten, kieu, gt in the}


# Khung `rosmode` trong tra loi dang nhap — DOC THANG tu sysres.rosmode cua
# thiet bi that (2026-08-24). U6d la BITMASK TINH NANG, ham hasFeature() doc
# no de quyet dinh menu nao hien: hasFeature(f) = !!(U6d[f>>5] & (1<<(f%32))).
# Sai bitmask nay -> cay menu khac thiet bi that. Khong duoc dat bua.
_ROSMODE = [
    (0x00006D, 0x88, [541594755, 2684373084, 0]),   # U6d — bitmask tinh nang
    (0x00000B, 0x00, False), (0x00000C, 0x01, True), (0x00000D, 0x01, True),
    (0x00000E, 0x01, True),  (0x00000F, 0x01, True), (0x000010, 0x01, True),
    (0x000011, 0x01, True),  (0x000012, 0x01, True), (0x000013, 0x01, True),
    (0x000014, 0x01, True),  (0x000015, 0x01, True), (0x000016, 0x01, True),
    (0x000017, 0x01, True),  (0x000018, 0x01, True), (0x000019, 0x01, True),
    (0x00001A, 0x01, True),  (0x00001B, 0x01, True), (0x00001C, 0x00, False),
    (0x000065, 0x00, False), (0x000066, 0x00, False),
    (0x000069, 0x09, 0), (0x00006A, 0x09, 4), (0x00006B, 0x09, 6),
    (0x00006C, 0x09, 3), (0x000064, 0x09, 0),
    (0x000068, 0x10, 4054740387507), (0x000067, 0x10, 55),
]


def _tra_loi_dang_nhap(so_hieu, ma_phien):
    """
    Tra loi cho lenh DANG NHAP.

    Hop dong doc TAN MAT tu ham doAuth() trong master-min.js:
        post({s1:user, s3:pwd}, function(rep){
          sysres.policy    = rep.uff000b;   // u32     the 0xff000b
          sysres.skin      = rep.sfe0009;   // chuoi   the 0xfe0009
          sysres.haspwd    = rep.b1c;       // bool    the 0x00001c
          sysres.arch      = rep.s11;       // chuoi   the 0x000011
          sysres.boardname = rep.s15;       // chuoi   the 0x000015
          sysres.board     = rep.s17;       // chuoi   the 0x000017
          sysres.defconf   = rep.b13;       // bool    the 0x000013
          sysres.expiredPwd= rep.b26;       // bool    the 0x000026
          sysres.rosmode   = rep.m28;       // khung   the 0x000028
        }, () => logout('Authentication failed...'))

    MOI GIA TRI DUOI DAY DOC THANG TU THIET BI THAT (2026-08-24): dang nhap
    that roi doc `sysres` trong trinh duyet. KHONG doan mot gia tri nao.

    Luc dau em DOAN 3 cho va SAI ca 3, ghi lai de doi sau khong lap:
      - policy: doan 0xFFFFFFFF (bat het) -> that ra 655358
      - skin  : doan rong                 -> that ra "default"
      - boardname / board: em de NGUOC NHAU. That ra boardname="RB760iGS"
        (ma san pham) va board="RBM"; "hEX S" la ten thuong goi, KHONG phai
        gia tri cua the nay.
    """
    return [
        (T_PHIEN, 0x88, [ma_phien]),
        (0xFF000B, 0x08, 655358),        # policy    — do that
        (0xFE0009, 0x21, b"default"),    # skin      — do that
        (0x00001C, 0x01, True),          # haspwd = 1
        (0x000011, 0x21, b"mmips"),      # arch      — do that
        (0x000015, 0x21, b"RB760iGS"),   # boardname — do that
        (0x000017, 0x21, b"RBM"),        # board     — do that
        (0x000013, 0x00, False),         # defconf = 0
        (0x000026, 0x00, False),         # expiredPwd = 0
        (0x000028, 0x29, {"magic": True, "the": _ROSMODE}),
        (T_LOAI, 0x09, 2),
        (T_SO_HIEU, 0x08, so_hieu),
    ]


# ==========================================================================
# LEASE GIA LAP CHO BAI 3 (Bind IP to MAC)
#
# Bang "IP > DHCP Server > Leases" [23,1] thu tu thiet bi that CHI CO 1 DONG
# (Admin-PC 192.168.1.254) vi luc do chi co dung 1 may cam vao. Bai 3 can
# nhin thay may tram dang duoc cap IP de chon ra cap IP/MAC ma gan tinh —
# nhung ban gia lap chay tren may tinh, KHONG co thiet bi that cam vao nen
# bang nay se mai chi co 1 dong.
#
# Anh Huynn yeu cau 2026-09-19 (kem anh chup Winbox that co 2 may PC1/PC2):
# them 2 dong mo ta 2 may dang ket noi. Cach lam an toan nhat: NHAN BAN dong
# THAT roi chi doi cac truong DINH DANH (id, Address, MAC, Client ID, ten
# may, thoi gian con lai) — moi truong khac giu nguyen y het dong that, nen
# cac cot con lai (Server, Bridge Port, trang thai...) van hien dung nhu
# thiet bi that, KHONG bia cau truc moi.
#
# KHONG sua `du_lieu_goc/23-1.bin` (bang chung thu tu thiet bi that) — chi
# them vao luc PHAT LAI khung tra loi.
# Cot "Bridge Port" cua bang Leases KHONG nam trong dong lease — giao dien
# tra nguoc bang HOST CAU [16,3] theo dia chi MAC (do that: dong Admin-PC o
# [16,3] co cong id 6, dung bang cot "ether5" hien tren Leases). Vi vay moi
# may gia lap phai co ca 2 noi: 1 dong lease [23,1] + 1 dong host cau [16,3].
# Ma cong doc tu du_lieu_goc/20-55.bin: ether1=2, ether2=3, ether3=4,
# ether4=5, ether5=6.
# Moi may gia lap phai co mat o BA bang de du lieu nhat quan nhu thiet bi
# that: lease [23,1] + host cau [16,3] (cot Bridge Port) + ARP [20,8] (may
# xin DHCP xong thi router hoc luon IP<->MAC vao ARP). Bai 3 dung tinh nang
# "Make Static" tren dong lease nen ARP phai co san mucding cua may do.
LEASE_GIA_LAP = [
    {"ma": 2, "ma_host": 4, "ma_arp": 2, "cong": 4,          # ether3
     "ip": "192.168.1.249", "mac": b"\x00\x50\x79\x66\x68\x00",
     "ten_may": b"PC1", "ma_khach": b"1:0:50:79:66:68:0", "con_lai": 9840},
    {"ma": 3, "ma_host": 5, "ma_arp": 3, "cong": 5,          # ether4
     "ip": "192.168.1.248", "mac": b"\x00\x50\x79\x66\x68\x01",
     "ten_may": b"PC2", "ma_khach": b"1:0:50:79:66:68:1", "con_lai": 9210},
]
DD_LEASE = (23, 1)
DD_HOST_CAU = (16, 3)
DD_ARP = (20, 8)
MAC_ADMIN_PC = b"\xd8\x43\xae\x2e\x65\x45"   # may that trong khung da thu
T_HOST_MAC = 0x02            # dia chi MAC trong bang host cau
T_HOST_CONG = (0x01, 0x65)   # ma cong (2 the cung mang gia tri nay)
T_ARP_IP = 0x01              # dia chi IP trong bang IP > ARP
T_ARP_MAC = 0x02             # dia chi MAC trong bang IP > ARP
T_ARP_TRANG_THAI = 0x09      # cot "Status" (roteros.jg: {name:'Status',id:'s9'})
ARP_TINH = b"permanent"      # trang thai cua muc ARP TINH tren RouterOS
T_DONG = 0xFE0007            # co "dynamic" (D) — master-min.js: obj.bfe0007
CMD_LEASE_MAKE_STATIC = 3    # doc tu dhcp-*.jg: {name:'Make Static',cmd:3}

# ---- Routing > Tables ----------------------------------------------------
# Duong dan bang dinh tuyen, doc tu roteros-*.jg:
#     {name:'Routing Table',title:'Tables',type:'map',path:[44,20],
#      nameval:'Name', c:[{name:'Name',id:'sfe0010'},{name:'FIB',id:'b2'},...]}
# Trang IP > Routes [44,21] hien cot "Routing Table" bang cach TRA NGUOC vao
# bang nay:
#     {name:'Routing Table',type:'enm',id:'u4f',
#      values:{type:'dynamic',path:[44,20]}}
# tuc gia tri `u4f` cua moi tuyen la ID cua dong trong [44,20]. Khong tim thay
# id do thi giao dien in ra chu **"unknown"**.
DD_BANG_DT = (44, 20)
ID_BANG_MAIN = 0             # dong `main` trong du_lieu_goc/44-20.bin

# LOI DA TRA GIA (anh Huynn bao 2026-09-20, Bai 7 Policy Routing): dong `main`
# bi XOA khoi kho (`da_xoa["44-20"]` co id 0) nen 4 tuyen thuoc bang main
# (u4f = 0) deu hien "unknown" o cot Routing Table. `main` la bang DUNG SAN,
# co co dynamic (0xFE0007 = True) trong khung that — RouterOS that KHONG cho
# xoa. Ban gia lap truoc day khong chan, bam Remove la mat vinh vien (kho luu
# ben). Nay chan o nhanh L_XOA_DONG ben duoi.

# Ten the trong mot dong lease — doc duoc bang cach giai ma 23-1.bin
T_LEASE_IP = 0x65          # Address
T_LEASE_IP_HD = 0x6F       # Active Address
T_LEASE_MAC = 0x70         # MAC Address (chuoi byte tho)
T_LEASE_MAC_HD = 0x64      # Active MAC Address
T_LEASE_TEN_MAY = 0x73     # Active Host Name
T_LEASE_MA_KHACH = 0x6C    # Client ID
T_LEASE_MA_KHACH2 = 0x7B   # Client ID (the thu hai, chi khi kieu chuoi 33)
T_LEASE_CON_LAI = (0x67, 0x77)   # thoi gian con lai -> cot "Expires After"


def _ip_sang_so(ip):
    """'192.168.1.249' -> so nguyen dung thu tu byte nhu khung that."""
    p = [int(x) for x in ip.split(".")]
    return p[0] | (p[1] << 8) | (p[2] << 16) | (p[3] << 24)


def _doi_truong_lease(t, k, v, mo_ta):
    if t == T_ID:
        return (t, k, mo_ta["ma"])
    if t in (T_LEASE_IP, T_LEASE_IP_HD):
        return (t, k, _ip_sang_so(mo_ta["ip"]))
    if t in (T_LEASE_MAC, T_LEASE_MAC_HD):
        return (t, k, mo_ta["mac"])
    if t == T_LEASE_TEN_MAY:
        return (t, k, mo_ta["ten_may"])
    if t == T_LEASE_MA_KHACH or (t == T_LEASE_MA_KHACH2 and k == 0x21):
        return (t, k, mo_ta["ma_khach"])
    if t in T_LEASE_CON_LAI:
        return (t, k, mo_ta["con_lai"])
    return (t, k, v)


def _dong_co_mac(ds, the_mac, mac):
    """Tim dong co dia chi MAC cho truoc; khong thay thi lay dong cuoi."""
    for m in ds:
        for t, k, v in m.get("the", []):
            if t == the_mac and v == mac:
                return m
    return ds[-1]


def _nhan_ban_dong(the, doi):
    """Nhan ban 1 dong, thay cac the theo ham `doi(t, k, v)`."""
    return {"the": [doi(t, k, v) for t, k, v in the]}


def _them_dong_gia_lap(the, khoa_ma, mac_mau, the_mac, doi_truong):
    """
    Chen cac dong may tram gia lap vao mot bang, dua tren dong THAT lam mau.
    `khoa_ma` = ten truong chua id cua dong trong `LEASE_GIA_LAP`.
    """
    ra = []
    so_dong = None
    for ten, kieu, gt in the:
        if ten != T_DU_LIEU or not isinstance(gt, list) or not gt:
            ra.append((ten, kieu, gt))
            continue
        ds = list(gt)
        dang_co = set()
        for m in ds:
            dang_co.add(next((v for t, k, v in m.get("the", []) if t == T_ID), None))
        mau = _dong_co_mac(ds, the_mac, mac_mau).get("the", [])
        for mo_ta in LEASE_GIA_LAP:
            if mo_ta[khoa_ma] in dang_co:
                continue
            ds.append(_nhan_ban_dong(mau, lambda t, k, v, d=mo_ta: doi_truong(t, k, v, d)))
        so_dong = len(ds)
        ra.append((ten, kieu, ds))
    # ufe0019 = objCount. Quen cap nhat thi giao dien hien "3 items out of 1"
    # (da vap that 2026-09-19). `_ap_kho` chi tinh lai so nay khi duong dan da
    # co lop phu, nen o day phai tu dat.
    if so_dong is not None:
        ra = [(t, k, so_dong) if t == 0xFE0019 else (t, k, v) for t, k, v in ra]
    return ra


def _doi_truong_host_cau(t, k, v, mo_ta):
    if t == T_ID:
        return (t, k, mo_ta["ma_host"])
    if t == T_HOST_MAC:
        return (t, k, mo_ta["mac"])
    if t in T_HOST_CONG:
        return (t, k, mo_ta["cong"])
    return (t, k, v)


def _doi_truong_arp(t, k, v, mo_ta):
    # Giao dien ARP gan voi interface `bridge-LAN` (ma 8) — giu nguyen nhu
    # dong that, chi doi id/IP/MAC.
    if t == T_ID:
        return (t, k, mo_ta["ma_arp"])
    if t == T_ARP_IP:
        return (t, k, _ip_sang_so(mo_ta["ip"]))
    if t == T_ARP_MAC:
        return (t, k, mo_ta["mac"])
    return (t, k, v)


def _tra_loi_cho(duong_dan, so_hieu, ma_phien, ph=None, co_con_tro=False,
                 lenh=None, chi_id=None):
    """
    Dung khung tra loi cho mot duong dan lenh.
    Lay khung THAT da thu tu thiet bi roi thay lai id phien + so hieu.
    Chua co du lieu that -> tra khung rong dung dinh dang (khong bia noi dung).

    `chi_id` (2026-09-18, do tren master-min-*.js that): ObjectMap.prototype.
    fetch() — sau khi Apply/OK sua xong mot dong bang, neu attrs.refetchon
    change thi trinh duyet TU GUI THEM 1 yeu cau rieng uff0007=0xfe0002 (=
    T_DU_LIEU, dung lai chinh ma the "cac dong du lieu" lam ma lenh "lay MOT
    dong theo id") kem ufe0001=id, RIENG VOI vong poll getall (0xfe0004)
    dinh ky. Ham fetch() lam `update(obj, rep)`: `update()` XOA SACH truong
    cu cua obj roi CHEP DE truong CAP CAO NHAT cua rep — tuc client mong
    khung tra ve la CAC TRUONG CUA DUNG 1 DOI TUONG o cap cao nhat (id + cac
    field), KHONG boc trong the T_DU_LIEU/mang nhu getall. Neu tra sai dang
    (ca bang, hoac boc trong danh sach) thi obj bi xoa sach truong roi gan
    mot truong vo nghia -> giao dien hien lai gia tri rong "0.0.0.0/0" —
    tai hien that tren giao dien 2026-09-18 (anh Huynn bao). Chi thay o bang
    nhieu hon 1 dong (vd [20,1] IP > Addresses: id 1 la WAN, id 2 la
    bridge-LAN) vi bang 1 dong (vd [23,2] DHCP Networks) tinh co giong nhau
    du dung/sai dang. Phai LOC dung 1 dong theo id VA BOC PHANG cac truong
    cua no len cap cao nhat truoc khi tra ve.
    """
    # Duong dan [120] — SPA hoi ngay sau khi dang nhap:
    #   post({Uff0001:[120], uff0007:5}, rep => { sysres.qscaps = rep.u1||0; ... })
    # Gia tri that do duoc tren thiet bi: sysres.qscaps = 64.
    if list(duong_dan) == [120]:
        return [
            (T_PHIEN, 0x88, [ma_phien]),
            (T_DUONG_DAN, 0x88, [120]),
            (0x000001, 0x08, 64),          # qscaps — do that
            (T_LOAI, 0x09, 2),
            (T_SO_HIEU, 0x08, so_hieu),
        ]

    # Duong dan [24,1] — Identity.
    # 2026-08-25: DA CO KHUNG THAT. Goi thiet bi tu day xuong sau khi ghi
    # (reference/khung_ghi/B_identity_set__day0.bin) cho thay day du 3 truong:
    #     0x0c = 'FPT'      (Identity, dac ta roteros.jg id "sc")
    #     0x0d = '7.14.3'   (Version,  id "sd" — danh dau nonpublic nen giao
    #                        dien khong hien, nhung thiet bi VAN gui)
    #     0x0e = False
    # Truoc day em chi dat 0x0c va tu ghi "chua co bang chung cho 0x0d".
    # Gio co roi thi dat dung ca ba.
    if list(duong_dan) == [24, 1]:
        return _ap_kho(duong_dan, [
            (T_PHIEN, 0x88, [ma_phien]),
            (T_DUONG_DAN, 0x88, [24, 1]),
            (0x00000E, 0x00, False),
            (0x00000C, 0x21, b"FPT"),
            (0x00000D, 0x21, b"7.14.3"),
            (T_LOAI, 0x09, 2),
            (T_SO_HIEU, 0x08, so_hieu),
        ])

    # --- Duong dan tra loi NHIEU TRANG ---
    # Dem trang giu THEO PHIEN, khong tra theo gia tri con tro: co duong dan
    # (vi du [123,2]) tra ve cung mot con tro o moi trang nen tra theo gia tri
    # se lai lap vo han. Yeu cau KHONG co the 0xfe0003 nghia la bat dau lai.
    trang = KHO_TRANG.get(tuple(duong_dan))
    if trang is not None and ph is not None:
        khoa = tuple(duong_dan)
        i = (ph.trang.get(khoa, -1) + 1) if co_con_tro else 0
        if i >= len(trang):
            i = len(trang) - 1          # het trang -> giu trang cuoi (khong con tro)
        ph.trang[khoa] = i
        goc = trang[i]
    elif lenh == 0xFE0004 and tuple(duong_dan) in KHO_MAP:
        # Cung mot duong dan, hoi kieu MAP thi khung khac han kieu ITEM.
        # Xem chu thich o KHO_MAP.
        goc = KHO_MAP[tuple(duong_dan)]
    else:
        goc = KHO_TRA_LOI.get(tuple(duong_dan))
    if goc is None:
        return [
            (T_PHIEN, 0x88, [ma_phien]),
            (T_DUONG_DAN, 0x88, list(duong_dan)),
            (T_LOAI, 0x09, 2),
            (T_SO_HIEU, 0x08, so_hieu),
        ]
    kq = m2.giai_ma(goc)
    ra = []
    for ten, kieu, gt in kq["the"]:
        if ten == T_PHIEN:
            gt = [ma_phien]
        elif ten == T_SO_HIEU:
            gt = so_hieu
        ra.append((ten, kieu, gt))
    # Them 2 may tram gia lap (xem chu thich o LEASE_GIA_LAP): 1 dong o bang
    # DHCP Leases va 1 dong o bang host cau (de co cot "Bridge Port").
    # Phai chen TRUOC `_ap_kho` de lop phu cua hoc vien van trum len dung
    # dong theo id, va so dong (ufe0019) tu tinh lai cho dung.
    if tuple(duong_dan) == DD_LEASE:
        ra = _them_dong_gia_lap(ra, "ma", MAC_ADMIN_PC, T_LEASE_MAC, _doi_truong_lease)
    elif tuple(duong_dan) == DD_HOST_CAU:
        ra = _them_dong_gia_lap(ra, "ma_host", MAC_ADMIN_PC, T_HOST_MAC, _doi_truong_host_cau)
    elif tuple(duong_dan) == DD_ARP:
        ra = _them_dong_gia_lap(ra, "ma_arp", MAC_ADMIN_PC, T_ARP_MAC, _doi_truong_arp)
    ra = _ap_kho(duong_dan, ra)
    if chi_id is not None:
        # DO THAT tren master-min.js (2026-09-18): ObjectMap.prototype.fetch
        # gui uff0007=0xfe0002 roi lam `update(obj, rep)` — ham update() XOA
        # SACH cac truong cu cua obj roi CHEP DE cac truong TRONG rep. `rep`
        # o day la cac THE O CAP CAO NHAT cua khung tra loi (KHONG phai mang
        # con trong mot the fe0002 nhu getall) — client KHONG tu "moc" vao
        # mang do. Neu van tra nguyen dang bang (du da loc con 1 dong) thi
        # `update()` xoa Address/Network/... cua obj va thay bang mot truong
        # "Mfe0002" vo nghia -> giao dien hien lai "0.0.0.0/0". Phai BOC
        # PHANG cac truong cua dung 1 dong (id + field) len cap cao nhat,
        # BO HAN the T_DU_LIEU/objCount (chi hop le cho getall).
        dong = None
        for ten, kieu, gt in ra:
            if ten == T_DU_LIEU and isinstance(gt, list):
                dong = next((m for m in gt
                             if next((v for t, k, v in m.get("the", [])
                                      if t == T_ID), None) == chi_id), None)
                break
        moi = []
        for ten, kieu, gt in ra:
            if ten == T_DU_LIEU:
                moi += list(dong["the"]) if dong else []
            elif ten != 0xFE0019:
                moi.append((ten, kieu, gt))
        ra = moi
    return ra


# ==========================================================================
# KHO CAU HINH — lop dat CHONG LEN khung goc
#
# Nguyen tac: duong dan nao CHUA bi ghi thi tra ve nguyen khung that, khong
# dong vao mot byte. Chi khi co thay doi trong kho moi vao sua.
# ==========================================================================

def _kieu_id(ma):
    return 0x09 if ma < 256 else 0x08


def _ap_kho(duong_dan, the):
    """Dat lop kho len danh sach the cua mot khung tra loi."""
    if not KHO.co_thay_doi(duong_dan):
        return the
    scalar = KHO.lop_phu_scalar(duong_dan)
    sua, xoa = KHO.lop_phu_bang(duong_dan)
    thu_tu = KHO.lop_phu_thu_tu(duong_dan)

    ra, da_dat, co_bang, so_dong = [], set(), False, None
    for ten, kieu, gt in the:
        if ten == T_DU_LIEU and isinstance(gt, list):
            co_bang = True
            moi_ds = _ap_bang(gt, sua, xoa, thu_tu)
            so_dong = len(moi_ds)
            ra.append((ten, kieu, moi_ds))
        elif ten in scalar:
            k, v = scalar[ten]
            ra.append((ten, k, v))
            da_dat.add(ten)
        else:
            ra.append((ten, kieu, gt))

    # Truong scalar moi (khung goc chua tung co) — chen truoc 2 the cuoi
    # (T_LOAI, T_SO_HIEU) de giu dung thu tu nhu thiet bi that.
    moi = [(t, k, v) for t, (k, v) in scalar.items() if t not in da_dat]
    if moi:
        cho = max(0, len(ra) - 2)
        ra = ra[:cho] + moi + ra[cho:]

    # Bang truoc do RONG (khung goc khong co the fe0002) ma gio co dong moi
    if not co_bang and sua:
        ds_moi = _ap_bang([], sua, xoa, thu_tu)
        so_dong = len(ds_moi)
        cho = max(0, len(ra) - 2)
        ra = ra[:cho] + [(T_DU_LIEU, 0xA8, ds_moi)] + ra[cho:]

    # ufe0019 = objCount. Trong MOI khung that da thu, gia tri nay luon bang
    # dung so dong ([20,3] 34/34, [13,1] 1/1, [20,35] 0/0). Quen cap nhat thi
    # giao dien hien "1 item out of 0" — da vap that 2026-08-25.
    if so_dong is not None:
        ra = [(t, (0x08 if t == 0xFE0019 else k), (so_dong if t == 0xFE0019 else v))
              for t, k, v in ra]
        if all(t != 0xFE0019 for t, k, v in ra):
            cho = max(0, len(ra) - 2)
            ra = ra[:cho] + [(0xFE0019, 0x08, so_dong)] + ra[cho:]
    return ra


def _ap_bang(ds_goc, sua, xoa, thu_tu=()):
    """
    Ghep dong goc + dong sua + dong them, bo dong da xoa.

    `thu_tu` la thu tu do lenh 0xfe0007 quyet dinh. Dong nao co trong
    `thu_tu` thi xep theo do; dong nao khong co (den tu khung goc, chua bi
    keo tha bao gio) thi giu nguyen vi tri tuong doi o cuoi.
    """
    ra, da_co = [], set()
    for m in ds_goc:
        cac = list(m.get("the", []))
        ma = next((v for t, k, v in cac if t == T_ID), None)
        da_co.add(ma)
        if ma in xoa:
            continue
        if ma in sua:
            th = dict(sua[ma])
            trong, dat = [], set()
            for t, k, v in cac:
                if t in th:
                    k2, v2 = th[t]
                    trong.append((t, k2, v2))
                    dat.add(t)
                else:
                    trong.append((t, k, v))
            trong += [(t, k2, v2) for t, (k2, v2) in th.items() if t not in dat]
            cac = trong
        ra.append({"the": cac})

    for ma, th in sorted(sua.items()):
        if ma in da_co or ma in xoa:
            continue
        ra.append({"the": [(T_ID, _kieu_id(ma), ma)]
                          + [(t, k, v) for t, (k, v) in th.items()]})

    if thu_tu:
        # THU TU HIEN THI — sua 2026-09-20 theo yeu cau anh Huynn cho GIONG
        # ROUTEROS THAT: lenh `add` luon dua dong moi xuong CUOI danh sach.
        #
        # Truoc day: dong co trong `thu_tu` (= moi dong hoc vien them) xep
        # TRUOC, dong goc xep SAU -> luat firewall/mangle moi luon nhay len
        # DAU bang, nguoc voi thiet bi that (hoc vien ra may that se thay luat
        # minh them nam duoi cung). Voi bang Mangle, thu tu luat la NGHIA cua
        # cau hinh, nen sai lech nay khong the de nguyen.
        #
        # Nay: dong goc CHUA TUNG bi keo (khong co trong thu_tu) giu nguyen
        # vi tri goc va dung TRUOC; dong co trong thu_tu xep theo thu_tu va
        # dung SAU. Khi `doi_cho` da "vat chat hoa" thu_tu thanh thu tu day
        # du (goc + moi) thi moi dong deu co trong thu_tu -> xep hoan toan
        # theo thu_tu, keo dong goc len/xuong deu duoc.
        vt = {ma: i for i, ma in enumerate(thu_tu)}
        def khoa_sap(p):
            i, m = p
            ma = next((v for t, k, v in m["the"] if t == T_ID), None)
            return (1, vt[ma]) if ma in vt else (0, i)
        ra = [m for i, m in sorted(enumerate(ra), key=khoa_sap)]
    return ra


def _ids_goc(duong_dan):
    """Danh sach id cua cac dong GOC (khung that) theo dung thu tu hien thi."""
    goc = KHO_TRA_LOI.get(tuple(duong_dan))
    if goc is None:
        return []
    ids = []
    try:
        for ten, kieu, gt in m2.giai_ma(goc)["the"]:
            if ten == T_DU_LIEU and isinstance(gt, list):
                for m in gt:
                    ma = next((v for t, k, v in m.get("the", []) if t == T_ID), None)
                    if ma is not None:
                        ids.append(ma)
    except Exception:
        return []
    return ids


def _b_str(val):
    if isinstance(val, (bytes, bytearray)):
        return bytes(val).decode("utf-8", "replace")
    return "" if val is None else str(val)


def _u32_sang_ip(num):
    if not isinstance(num, int):
        return ""
    n = num & 0xFFFFFFFF
    return f"{n & 0xFF}.{(n >> 8) & 0xFF}.{(n >> 16) & 0xFF}.{(n >> 24) & 0xFF}"


def _u32_mask_sang_cidr(mask_u32):
    if not isinstance(mask_u32, int):
        return None
    return bin(mask_u32 & 0xFFFFFFFF).count("1")


def _dinh_dang_mang(ip_u32, mask_u32):
    ip = _u32_sang_ip(ip_u32)
    if not ip:
        return ""
    cidr = _u32_mask_sang_cidr(mask_u32)
    return f"{ip}/{cidr}" if cidr is not None else ip


def _u32_ntohl(num):
    n = num & 0xFFFFFFFF
    return (
        ((n & 0xFF) << 24)
        | (((n >> 8) & 0xFF) << 16)
        | (((n >> 16) & 0xFF) << 8)
        | ((n >> 24) & 0xFF)
    )


_VALID_LE_NETMASKS = {
    _u32_ntohl((0xFFFFFFFF << (32 - _c)) & 0xFFFFFFFF): _c
    for _c in range(33)
}


def _dinh_dang_khoang_mang(ip_u32, mask_or_end_u32):
    """Giai ma truong `type:'network', range:1` trong Mangle [20,7] va NAT [20,5].

    WebFig gui [start_u32, end_u32] (host-single => start == end; CIDR => [addr&mask, addr|~mask]).
    Van giu tuong thich nguoc neu test/caller truyen (ip_u32, subnet_mask_u32).
    """
    ip = _u32_sang_ip(ip_u32)
    if not ip:
        return ""
    if not isinstance(mask_or_end_u32, int):
        return ip
    start_le = ip_u32 & 0xFFFFFFFF
    end_le = mask_or_end_u32 & 0xFFFFFFFF
    if start_le == end_le:
        return "0.0.0.0/0" if start_le == 0 else ip
    start_be = _u32_ntohl(start_le)
    end_be = _u32_ntohl(end_le)
    if start_be < end_be:
        for i in range(31, -1, -1):
            host_mask = (1 << (32 - i)) - 1
            if (start_be & host_mask) == 0 and (start_be | host_mask) == end_be:
                return f"{ip}/{i}"
    if end_le in _VALID_LE_NETMASKS and (end_le != 0 or start_le == 0):
        cidr = _VALID_LE_NETMASKS[end_le]
        if (start_le & (~end_le & 0xFFFFFFFF)) == 0:
            return f"{ip}/{cidr}"
    if start_be < end_be:
        return f"{ip}-{_u32_sang_ip(end_le)}"
    return _dinh_dang_mang(ip_u32, mask_or_end_u32)


def _giai_ma_nrl_m2(arr):
    if not isinstance(arr, (list, tuple)) or not arr:
        return ""
    parts = []
    for i in range(0, len(arr) - 1, 2):
        lo, hi = int(arr[i]), int(arr[i + 1])
        parts.append(str(lo) if lo == hi else f"{lo}-{hi}")
    if len(arr) % 2 == 1:
        parts.append(str(int(arr[-1])))
    return ",".join(parts)


def _lay_cac_dong_da_ap(duong_dan):
    """Tra ve danh sach dict {tag_id: value} cua bang `duong_dan` trong KHO hien tai."""
    dd = tuple(duong_dan)
    goc = KHO_TRA_LOI.get(dd)
    the_goc = []
    if goc is not None:
        try:
            the_goc = m2.giai_ma(goc)["the"]
        except Exception:
            the_goc = []
    the_kq = _ap_kho(dd, the_goc)
    ds = []
    for ten, _kieu, gt in the_kq:
        if ten == T_DU_LIEU and isinstance(gt, list):
            for dong in gt:
                row_map = {}
                for t, _tk, tv in dong.get("the", []):
                    row_map[t] = tv
                ds.append(row_map)
    return ds


def _ten_interface_map():
    iface_map = {
        16777216: "all ethernet",
        16777217: "all wireless",
        16777218: "all vlan",
        16777219: "all ppp",
    }
    for row in _lay_cac_dong_da_ap((20, 0)):
        ma = row.get(T_ID)
        ten = _b_str(row.get(0x10006) or row.get(0xFE0010) or row.get(0x10031)).strip()
        if ma is not None and ten:
            iface_map[ma] = ten
    return iface_map


def _ten_bang_dinh_tuyen_map(bao_gom_bang_cho=False):
    rt_map = {}
    if bao_gom_bang_cho:
        kho_cur = KHO._current()
        with kho_cur.khoa:
            rt_map.update(getattr(kho_cur, "bang_cho", {}))
    for row in _lay_cac_dong_da_ap(DD_BANG_DT):
        ma = row.get(T_ID)
        ten = _b_str(row.get(0xFE0010)).strip()
        if ma is not None and ten:
            rt_map[ma] = ten
    return rt_map


def _giai_ma_addr_m2(val, iface_map=None, mac_dinh=""):
    if val is None:
        return mac_dinh
    if isinstance(val, dict) and "the" in val:
        sub = {t: tv for t, _tk, tv in val.get("the", [])}
    elif isinstance(val, dict):
        sub = val
    else:
        return _b_str(val) or mac_dinh

    if not sub:
        return mac_dinh

    ip_u32 = sub.get(0xFEFF20)
    if ip_u32 is None:
        ip_u32 = sub.get(0xFF0020)
    prefix = sub.get(0xFEFF25)
    if prefix is None:
        prefix = sub.get(0xFF0025)
    iface_id = sub.get(0xFEFF22)
    if iface_id is None:
        iface_id = sub.get(0xFF0022)

    ip_str = _u32_sang_ip(ip_u32) if ip_u32 is not None else ""
    out = ip_str
    if prefix is not None and ip_str:
        out = f"{ip_str}/{int(prefix)}"
    if iface_id is not None:
        iface_name = (iface_map or {}).get(iface_id, str(iface_id))
        out = f"{out}%{iface_name}" if out and out != "0.0.0.0" else f"%{iface_name}"
    return out or mac_dinh


_MANGLE_ACTION_MAP = {
    0: "accept", 1: "jump", 2: "return", 3: "log", 4: "passthrough",
    30: "mark-packet", 31: "mark-connection", 36: "mark-routing",
    40: "fasttrack-connection", 41: "route",
}
_NAT_ACTION_MAP = {
    0: "accept", 20: "src-nat", 21: "masquerade", 22: "dst-nat",
    23: "redirect", 24: "same", 25: "netmap",
}
_PROTO_MAP = {1: "icmp", 6: "tcp", 17: "udp"}


def _trang_thai_kho_bai(bai=""):
    """Doc trang thai NVRAM that trong KHO (da ap lop phu KTV) cho cac bai nhieu trang."""
    iface_map = _ten_interface_map()
    rt_map = _ten_bang_dinh_tuyen_map(bao_gom_bang_cho=True)
    want = str(bai or "").strip()
    out = {"ok": True}

    if want in ("", "all", "4"):
        addrs = []
        for r in _lay_cac_dong_da_ap((20, 1)):
            addrs.append({
                "id": r.get(T_ID),
                "address": _dinh_dang_mang(r.get(0x01), r.get(0x03)),
                "network": _u32_sang_ip(r.get(0x02)),
                "interface": iface_map.get(r.get(0x0A), ""),
                "dynamic": bool(r.get(0xFE0007, False)),
                "disabled": bool(r.get(0xFE0008, False)),
                "comment": _b_str(r.get(0xFE0009)),
            })
        pools = []
        for r in _lay_cac_dong_da_ap((84, 2)):
            ub = r.get(0x0B) or []
            ranges = []
            for i in range(0, len(ub) - 1, 2):
                s_ip, e_ip = _u32_sang_ip(ub[i]), _u32_sang_ip(ub[i + 1])
                if s_ip and e_ip:
                    ranges.append(f"{s_ip}-{e_ip}")
            pools.append({
                "id": r.get(T_ID),
                "name": _b_str(r.get(0x0A)),
                "addresses": ",".join(ranges),
                "dynamic": bool(r.get(0xFE0007, False)),
                "disabled": bool(r.get(0xFE0008, False)),
                "comment": _b_str(r.get(0xFE0009)),
            })
        nets = []
        for r in _lay_cac_dong_da_ap((23, 2)):
            gws = [_u32_sang_ip(x) for x in (r.get(0x03) or []) if _u32_sang_ip(x)]
            dns = [_u32_sang_ip(x) for x in (r.get(0x04) or []) if _u32_sang_ip(x)]
            nets.append({
                "id": r.get(T_ID),
                "address": _dinh_dang_mang(r.get(0x01), r.get(0x02)),
                "gateway": ",".join(gws),
                "dns_servers": ",".join(dns),
                "dynamic": bool(r.get(0xFE0007, False)),
                "disabled": bool(r.get(0xFE0008, False)),
                "comment": _b_str(r.get(0xFE0009)),
            })
        out["bai4"] = {"addresses": addrs, "pools": pools, "dhcp_networks": nets}

    if want in ("", "all", "5", "7"):
        tables = []
        for r in _lay_cac_dong_da_ap(DD_BANG_DT):
            tables.append({
                "id": r.get(T_ID),
                "name": _b_str(r.get(0xFE0010)),
                "fib": bool(r.get(0x02, False)),
                "dynamic": bool(r.get(0xFE0007, False)),
                "disabled": bool(r.get(0xFE0008, False)),
                "comment": _b_str(r.get(0xFE0009)),
            })
        mangles = []
        for r in _lay_cac_dong_da_ap((20, 7)):
            act_code = r.get(0x28)
            src_addr = ""
            if r.get(0x1A2, True) is not False and r.get(0x32) is not None:
                src_addr = _dinh_dang_khoang_mang(r.get(0x32), r.get(0x33))
            mark_id = r.get(0x3F0)
            mangles.append({
                "id": r.get(T_ID),
                "chain": _b_str(r.get(0x27)),
                "src_address": src_addr,
                "action": _MANGLE_ACTION_MAP.get(act_code, str(act_code) if act_code is not None else ""),
                "new_routing_mark": rt_map.get(mark_id, _b_str(mark_id)),
                "new_routing_mark_id": mark_id,
                "passthrough": bool(r.get(0x3F1, True)),
                "dynamic": bool(r.get(0xFE0007, False)),
                "disabled": bool(r.get(0xFE0008, False)),
                "comment": _b_str(r.get(0xFE0009)),
            })
        routes = []
        for r in _lay_cac_dong_da_ap((44, 21)):
            rt_id = r.get(0x4F)
            routes.append({
                "id": r.get(T_ID),
                "dst_address": _giai_ma_addr_m2(r.get(0x105), iface_map, mac_dinh="0.0.0.0/0"),
                "gateway": _giai_ma_addr_m2(r.get(0x10D), iface_map, mac_dinh=""),
                "routing_table": rt_map.get(rt_id, _b_str(rt_id)),
                "routing_table_id": rt_id,
                "distance": r.get(0x107),
                "dynamic": bool(r.get(0xFE0007, False)),
                "disabled": bool(r.get(0xFE0008, False)),
                "comment": _b_str(r.get(0xFE0009)),
            })
        kho_cur = KHO._current()
        with kho_cur.khoa:
            bang_cho_snapshot = {str(k): v for k, v in getattr(kho_cur, "bang_cho", {}).items()}
        out["bai5"] = {
            "routing_tables": tables,
            "mangle_rules": mangles,
            "routes": routes,
            "pending_tables": bang_cho_snapshot,
        }

    if want in ("", "all", "6"):
        nats = []
        for r in _lay_cac_dong_da_ap((20, 5)):
            act_code = r.get(0x28)
            proto_code = r.get(0x0B)
            proto = ""
            if r.get(0x194, True) is not False and proto_code is not None:
                proto = _PROTO_MAP.get(proto_code, str(proto_code))
            src_addr = _dinh_dang_khoang_mang(r.get(0x32), r.get(0x33)) if (r.get(0x1A2, True) is not False and r.get(0x32) is not None) else ""
            dst_addr = _dinh_dang_khoang_mang(r.get(0x34), r.get(0x35)) if (r.get(0x1A3, True) is not False and r.get(0x34) is not None) else ""
            dst_port = _giai_ma_nrl_m2(r.get(0x63)) if r.get(0x1B8, True) is not False else ""
            in_iface = iface_map.get(r.get(0x01), "") if (r.get(0x190, True) is not False and r.get(0x01) is not None) else ""
            to_addr = ""
            if r.get(0x3EE, True) is not False and r.get(0x3E8) is not None:
                to_addr = _u32_sang_ip(r.get(0x3E8))
            to_ports = ""
            if r.get(0x3EF, True) is not False and r.get(0x3EA) is not None:
                p_lo = int(r.get(0x3EA))
                p_hi = int(r.get(0x3EB)) if r.get(0x3EB) is not None else p_lo
                to_ports = str(p_lo) if p_lo == p_hi else f"{p_lo}-{p_hi}"
            nats.append({
                "id": r.get(T_ID),
                "chain": _b_str(r.get(0x27)),
                "src_address": src_addr,
                "dst_address": dst_addr,
                "protocol": proto,
                "dst_port": dst_port,
                "in_interface": in_iface,
                "action": _NAT_ACTION_MAP.get(act_code, str(act_code) if act_code is not None else ""),
                "to_addresses": to_addr,
                "to_ports": to_ports,
                "dynamic": bool(r.get(0xFE0007, False)),
                "disabled": bool(r.get(0xFE0008, False)),
                "comment": _b_str(r.get(0xFE0009)),
            })
        out["bai6"] = {"nat_rules": nats}

    return out


def _id_lon_nhat_goc(duong_dan):
    """id lon nhat dang co trong khung THAT — de cap id moi khong dung."""
    goc = KHO_TRA_LOI.get(tuple(duong_dan))
    if goc is None:
        return 0
    lon = 0
    for ten, kieu, gt in m2.giai_ma(goc)["the"]:
        if ten == T_DU_LIEU and isinstance(gt, list):
            for m in gt:
                for t, k, v in m.get("the", []):
                    if t == T_ID and isinstance(v, int):
                        lon = max(lon, v)
    # Cac dong may tram gia lap khong nam trong khung goc nhung VAN dang
    # chiem id — khong tinh vao day thi dong moi them se trung id voi chung.
    khoa = {DD_LEASE: "ma", DD_HOST_CAU: "ma_host", DD_ARP: "ma_arp"}.get(tuple(duong_dan))
    if khoa and LEASE_GIA_LAP:
        lon = max([lon] + [x[khoa] for x in LEASE_GIA_LAP])
    return lon


def _day_terminal(ph, ma_phien, byte_ra):
    """Day byte dau ra terminal ve may khach, dung khung nhu thiet bi that."""
    if byte_ra:
        ph.them_goi_day([(T_PHIEN, 0x88, [ma_phien]),
                         (T_DUONG_DAN, 0x88, list(DD_TERMINAL)),
                         (T_ID, 0x09, 0),
                         (T_LENH, 0x08, L_TERM_GO),
                         (0x000002, 0x30, byte_ra)])


DOIT_BIET = {(82,), (138, 1), (24,), (67,), (19, 3), (24, 25), (20, 106),
             (27, 53), (63,), (138, 11),
             # Bang DHCP Leases: nut "Make Static" (cmd 3) va "Check Status"
             # (cmd 2) deu la lenh `doit` — Bai 3 dung "Make Static".
             DD_LEASE}


def _xu_ly_doit(duong_dan, cmd, so_hieu, ma_phien, t=None):
    """
    Lenh HANH DONG (`doit`). Hop dong do that 2026-08-25:
      thanh cong -> ACK tran 4 the
      khong ho tro tren phan cung nay -> loi 0xfe0004

    Cac viec pha trang thai (Reboot/Shutdown/Reset/Restore/Revoke) nam trong
    DOIT_CHAN: tra ACK dung nhu thiet bi that nhung KHONG lam gi. Ban gia lap
    la de hoc, hoc vien bam nham khong duoc mat sach.

    `t` = cac the cua yeu cau — can de biet lenh dang tac dong len DONG NAO
    (vd "Make Static" gui kem ufe0001 = id cua lease).
    """
    dd = tuple(duong_dan)

    # "Make Static" tren bang DHCP Leases (Bai 3): bien lease DONG thanh
    # TINH — dung nghia la bo co `dynamic`. Doc tu master-min.js:
    # `types.dynamic.get = obj.bfe0007`, nen chi can ghi de the 0xfe0007
    # thanh False; kieu 0x00 chinh la "bool false" trong khung M2 (kieu 0x01
    # la "bool true" — xem cac dong that trong du_lieu_goc/23-1.bin).
    if dd == DD_LEASE and cmd == CMD_LEASE_MAKE_STATIC:
        ma_dong = (t or {}).get(T_ID)
        if ma_dong is None or not _co_dong(duong_dan, ma_dong):
            return _khung_loi(duong_dan, so_hieu, ma_phien, LOI_KHONG_CO)
        KHO.sua_dong(DD_LEASE, ma_dong, {T_DONG: (0x00, False)})
        KHO.luu()
        # PHAI DAY thay doi xuong may khach thi giao dien moi doi.
        # Khac lenh GHI: khi ghi, may khach tu cap nhat mo hinh cua no nen
        # may chu loai tru chinh phien do (`tru_phien`). Con `doit` thi
        # `Doit.prototype.doit` trong master-min.js CHI xu ly loi, KHONG tu
        # doc lai doi tuong — nen phai day cho CA phien vua bam, neu khong
        # the "dynamic" van sang va nut "Make Static" van con (da do that).
        _day_cho_cac_phien(DD_LEASE, {T_ID: (_kieu_id(ma_dong), ma_dong),
                                      T_DONG: (0x00, False)})
        _ghi(f"[doit] Make Static lease id {ma_dong} -> bo co dynamic")
        return _ack(duong_dan, so_hieu, ma_phien)

    ten = (DOIT_CHAN.get(dd) or {}).get(cmd)
    if ten:
        _ghi(f"[doit] CHAN '{ten}' ({'/'.join(map(str, dd))} cmd {cmd}) "
             f"— tra ACK nhung khong thi hanh")
        return _ack(duong_dan, so_hieu, ma_phien)
    # Nhung duong dan can phan cung khong co tren hEX S -> loi that
    if dd in {(138, 1), (138, 11), (20, 106)}:
        return _khung_loi(duong_dan, so_hieu, ma_phien, LOI_KHONG_CO)
    _ghi(f"[doit] {'/'.join(map(str, dd))} cmd {cmd} -> ACK")
    return _ack(duong_dan, so_hieu, ma_phien)


def _xu_ly_terminal(lenh, t, so_hieu, ma_phien, ph):
    """
    Bo dieu phoi Terminal.

    Bo giai lap PHAT LAI dau ra THAT da thu. Go lenh co trong kho thi ra dung
    ket qua that; go lenh khac thi tra dung thong bao loi that cua RouterOS
    ('bad command name ...'). KHONG bia ket qua cho lenh chua do.
    """
    if lenh == L_TERM_MO:
        ph.term_dem = b""
        _day_terminal(ph, ma_phien, KHO_TERM.get("__mo__", b""))
        _ghi("[terminal] mo phien")
        return _ack(DD_TERMINAL, so_hieu, ma_phien, 0)

    if lenh == L_TERM_DONG:
        ph.term_dem = b""
        _ghi("[terminal] dong phien")
        return _ack(DD_TERMINAL, so_hieu, ma_phien)

    if lenh == L_TERM_CO:
        return _ack(DD_TERMINAL, so_hieu, ma_phien)

    # go phim
    goc = t.get(0x000002) or b""
    dem = getattr(ph, "term_dem", b"") + bytes(goc)
    while b"\r" in dem:
        dong, dem = dem.split(b"\r", 1)
        cau = dong.decode("latin-1").strip()
        ra = KHO_TERM.get(cau)
        if ra is None:
            ra = KHO_TERM.get("__khong_biet__", b"")
        _ghi(f"[terminal] go: {cau!r} -> {len(ra)} byte")
        _day_terminal(ph, ma_phien, ra)
    ph.term_dem = dem
    return _ack(DD_TERMINAL, so_hieu, ma_phien)


def _xu_ly_wizard(duong_dan, so_hieu, ma_phien, ph):
    """
    Phat lai mot buoc wizard (duong dan kieu `setup`, vi du [63] Hotspot Setup).

    Dem buoc giu THEO PHIEN — giong het cach dem trang cua History/Log, va vi
    cung mot ly do: khung tra ve khong mang thong tin du de tra cuu, nen phai
    tu nho dang o buoc thu may.

    Het day khung that -> tra khung TRAN (khong co 0xfe000e). May khach hieu
    la wizard khong di tiep duoc. KHONG bia them buoc: xem chu thich
    _nap_wizard() ve ly do buoc cuoi cung co y khong duoc thu.
    """
    dd = tuple(duong_dan)
    day = KHO_WIZARD.get(dd) or []
    khoa = ("wizard", dd)
    i = ph.trang.get(khoa, -1) + 1
    if i >= len(day):
        _ghi(f"[wizard] {'/'.join(map(str, dd))} het khung that o buoc {i}")
        return [(T_PHIEN, 0x88, [ma_phien]), (T_DUONG_DAN, 0x88, list(dd)),
                (T_LOAI, 0x09, 2), (T_SO_HIEU, 0x08, so_hieu)]
    ph.trang[khoa] = i
    ra = []
    for ten, kieu, gt in m2.giai_ma(day[i])["the"]:
        if ten == T_PHIEN:
            gt = [ma_phien]
        elif ten == T_SO_HIEU:
            gt = so_hieu
        ra.append((ten, kieu, gt))
    _ghi(f"[wizard] {'/'.join(map(str, dd))} buoc {i}/{len(day) - 1}")
    return ra


_THE_HE_THONG_TV = {0xFF0001, 0xFF0002, 0xFF0003, 0xFF0004,
                    0xFF0006, 0xFF0007, 0xFF0008, 0xFE0003}


def _bo_qua_ack_dau(dd):
    """
    Tra ve chi so khung dau tien DUNG DE POLL cho duong dan `dd`.

    LY DO — do that 2026-08-28 khi noi [77] Ping Speed:
    Tren thiet bi that, bam Start tra ACK (co ufe0001 = id phien), roi lan
    poll DAU TIEN moi tra khung du lieu. Nhung khi thu bang chung, khung ACK
    ay cung duoc luu thanh g0 trong kho. May chu lai TU SINH ACK o
    L_BAT_DAU — nen neu poll bat dau tu g0 thi may khach nhan ACK HAI LAN,
    lech mot nhip so voi thiet bi that.

    Ra soat ca kho (khong chi [77]): 7 duong dan dinh loi nay —
      [24,25] Supout · [26] Traceroute · [29] Bandwidth · [29,2] Speed Test
      · [45,5] Torch · [49] Profile · [77] Ping Speed
    Con [22] Ping, [101,1] IP Scan, [27,15] PPPoE Scan thi g0 DA la du lieu
    that (co ufe0002), khong duoc bo qua.

    Nhan dien bang NOI DUNG khung chu khong bang danh sach cung: khung dau la
    ACK khi no CO ufe0001 va KHONG mang truong du lieu nao ngoai the he thong.
    Lam vay thi lan sau them cong cu moi khong phai nho sua danh sach.
    """
    day = KHO_QUERY.get(dd) or []
    if not day:
        return 0
    try:
        the = {a: c for a, k, c in m2.giai_ma(day[0])["the"]}
    except Exception:
        return 0
    if 0xFE0001 not in the:
        return 0
    con_lai = [k for k in the if k not in _THE_HE_THONG_TV and k != 0xFE0001]
    return 1 if not con_lai else 0


def _xu_ly_truy_van(duong_dan, lenh, t, so_hieu, ma_phien, ph):
    """
    Bo dieu phoi cho cac duong dan kieu `query` (Ping, Torch, Traceroute...).

    Xem chu thich day du o _nap_query(). Tom tat vong doi:
        start  -> ACK + ufe0001 = id
        getall -> mot dong + ufe0003 = con tro; hoi tiep bang con tro do
        cancel -> ACK tran; id thanh vo hieu

    Bo giai lap PHAT LAI dung day khung THAT da thu (Ping -> 127.0.0.1, thiet
    bi that tra 'no route to host'). Het day thi tra khung KHONG CON con tro,
    may khach hieu la xong va dung — khac thiet bi that o cho thiet bi chay
    mai den khi bam Stop. Ghi ro trong ISSUES.md, KHONG bia them dong.
    """
    dd = tuple(duong_dan)
    if lenh == L_BAT_DAU:
        # Thiet bi that tu choi ngay mot so cong cu — tra dung loi do
        if dd in LOI_TRUY_VAN:
            ma, mo = LOI_TRUY_VAN[dd]
            _ghi(f"[truy van] {'/'.join(map(str, dd))} -> thiet bi tu choi "
                 f"0x{ma:x}" + (f" '{mo.decode()}'" if mo else ""))
            return _khung_loi(duong_dan, so_hieu, ma_phien, ma, mo)
        with ph.dieu_kien_day:
            ph.tv_id_ke_tiep = getattr(ph, "tv_id_ke_tiep", 0) + 1
            ma = ph.tv_id_ke_tiep
            # BAT DAU tu khung nao? Xem _la_khung_ack() — 7 cong cu co khung
            # dau trong kho la ACK Start, ma may chu DA tu sinh ACK ngay duoi
            # day. Neu khong bo qua thi lan poll dau tra ACK LAN HAI: lech mot
            # nhip so voi thiet bi that. Do that 2026-08-28 tren [77].
            ph.truy_van[ma] = {"duong_dan": dd, "i": _bo_qua_ack_dau(dd)}
        _ghi(f"[truy van] BAT DAU {'/'.join(map(str, dd))} -> id {ma}")
        return _ack(duong_dan, so_hieu, ma_phien, ma)

    ma = t.get(T_ID)
    if lenh == L_HUY_TV:
        ph.truy_van.pop(ma, None)
        _ghi(f"[truy van] HUY {'/'.join(map(str, dd))} id {ma}")
        return _ack(duong_dan, so_hieu, ma_phien)

    # getall trong mot phien truy van
    tv = ph.truy_van.get(ma)
    if tv is None or tv["duong_dan"] != dd:
        # Thiet bi that tra dung loi nay khi id khong con — da do that
        return _khung_loi(duong_dan, so_hieu, ma_phien, LOI_KHONG_CO)

    day = KHO_QUERY.get(dd) or []
    i = tv["i"]
    if i >= len(day):
        # Het khung that -> tra khung RONG, KHONG con tro => may khach dung
        return [(T_PHIEN, 0x88, [ma_phien]), (T_DUONG_DAN, 0x88, list(dd)),
                (T_LOAI, 0x09, 2), (T_SO_HIEU, 0x08, so_hieu)]
    tv["i"] = i + 1
    ra = []
    for ten, kieu, gt in m2.giai_ma(day[i])["the"]:
        if ten == T_PHIEN:
            gt = [ma_phien]
        elif ten == T_SO_HIEU:
            gt = so_hieu
        ra.append((ten, kieu, gt))
    return ra


def _day_cho_cac_phien(duong_dan, truong, tru_phien=None):
    """
    Day doi tuong vua doi cho MOI phien dang dang ky duong dan nay.

    DO THAT (B_identity_set__day0.bin): goi day gom
        Uff0001 = [id phien nhan]     <- KHONG phai duong dan
        Uff0002 = [duong dan bi doi]
        ... cac truong da doi ...
        uff0003 = 2
        uff0006 = so hieu
    Luc do thiet bi KHONG day goi nao cho [20,35] vi khong phien nao dang ky
    duong dan ay — nen o day cung chi day cho ai da dang ky.
    """
    if not truong:
        return
    dd = tuple(duong_dan)
    nguon_key = getattr(_KHO_CONTEXT, "key", "anonymous")
    with _khoa:
        cac = list(_phien.items())
    for ma, p in cac:
        if ma == tru_phien or dd not in p.dang_ky:
            continue
        ph_key = getattr(p, "client_key", None)
        if ph_key is not None and ph_key != nguon_key:
            continue
        p.them_goi_day([(T_PHIEN, 0x88, [ma]),
                        (T_DUONG_DAN, 0x88, list(dd))]
                       + [(t, k, v) for t, (k, v) in truong.items()])


def _khung_loi(duong_dan, so_hieu, ma_phien, ma_loi, mo_ta=None):
    """
    Khung LOI. DO THAT tren [14,3] ngay 2026-08-25
    (reference/khung_ghi/L1_*.bin 68 byte, L3_*.bin 96 byte):

        Uff0001 = [id phien]
        Uff0002 = [duong dan]
        uff0008 = MA LOI          <- 0xfe0004 "khong co doi tuong"
                                     0xfe0006 "thieu truong bat buoc"
        uff0003 = 2
        uff0004 = 2               <- CHI xuat hien o khung loi, khong co o ACK
        uff0006 = so hieu
        [sff0009 = mo ta chu]     <- chi co khi thiet bi co loi giai thich,
                                     vi du 'name or regexp required'
    """
    the = [(T_PHIEN, 0x88, [ma_phien]),
           (T_DUONG_DAN, 0x88, list(duong_dan)),
           (0xFF0008, 0x08, ma_loi),
           (T_LOAI, 0x09, 2),
           (0xFF0004, 0x09, 2),
           (T_SO_HIEU, 0x08, so_hieu)]
    if mo_ta is not None:
        the.append((0xFF0009, 0x21, mo_ta))
    return the


def _ack(duong_dan, so_hieu, ma_phien, ma_moi=None):
    """
    Khung tra loi cho mot thao tac GHI.

    DO THAT (reference/khung_ghi/): B/D/E__tl0.bin deu dung 4 the va 55 byte;
    rieng C__tl0.bin (them dong) co them ufe0001 = id moi, 60 byte.
    KHONG duoc them bot the nao khac.
    """
    the = [(T_PHIEN, 0x88, [ma_phien]),
           (T_DUONG_DAN, 0x88, list(duong_dan))]
    if ma_moi is not None:
        the.append((T_ID, _kieu_id(ma_moi), ma_moi))
    the += [(T_LOAI, 0x09, 2), (T_SO_HIEU, 0x08, so_hieu)]
    return the


def _arp_dong_theo_ip(ip_so):
    """Tim id cac dong ARP dang co cung mot dia chi IP (khung goc + dong gia lap)."""
    ra = []
    goc = KHO_TRA_LOI.get(DD_ARP)
    if goc is not None:
        for ten, kieu, gt in m2.giai_ma(goc)["the"]:
            if ten != T_DU_LIEU or not isinstance(gt, list):
                continue
            for m in gt:
                the = m.get("the", [])
                ma = next((v for t, k, v in the if t == T_ID), None)
                ip = next((v for t, k, v in the if t == T_ARP_IP), None)
                if ma is not None and ip == ip_so:
                    ra.append(ma)
    for x in LEASE_GIA_LAP:
        if _ip_sang_so(x["ip"]) == ip_so:
            ra.append(x["ma_arp"])
    return ra


def _arp_hoa_tinh(ma_moi, truong):
    """
    Hoan tat thao tac "Make Static" tren bang IP > ARP.

    WebFig lam viec nay bang cach THEM MOT DONG MOI voi IP/MAC/Interface cua
    dong dang chon (do that 2026-09-19: bam "Make Static" gui lenh 0xfe0005
    len 20/8). Con thiet bi that thi ket qua nhin thay la:
      - muc ARP do tro thanh TINH — cot Status hien `permanent`;
      - va CHI CON MOT dong cho dia chi IP do (dong dong cu bi thay the).
    Bo giai lap phai lam not 2 viec nay, neu khong se ra 2 dong trung IP va
    cot Status bo trong.
    """
    kieu_ip, ip_so = truong.get(T_ARP_IP, (None, None))
    KHO.sua_dong(DD_ARP, ma_moi, {T_ARP_TRANG_THAI: (0x21, ARP_TINH)})
    if ip_so is None:
        return
    for ma_cu in _arp_dong_theo_ip(ip_so):
        if ma_cu != ma_moi:
            KHO.xoa_dong(DD_ARP, ma_cu)
    _ghi(f"[arp] Make Static {ip_so} -> dong {ma_moi} (permanent), "
         f"bo dong dong cu {[m for m in _arp_dong_theo_ip(ip_so) if m != ma_moi]}")


def _dong_bo_bang_cho_sau_khi_luu_bang(ma_bang, truong):
    """Chuyen Mangle/Route dang tro toi pending_id cung ten ve `ma_bang` trong [44,20]."""
    if ma_bang is None or 0xFE0010 not in truong:
        return
    ten_moi = _b_str(truong[0xFE0010][1]).strip()
    if not ten_moi:
        return
    kho_cur = KHO._current()
    with kho_cur.khoa:
        matched_ids = [
            pid for pid, pname in list(getattr(kho_cur, "bang_cho", {}).items())
            if pname == ten_moi
        ]
    if not matched_ids:
        return
    matched_set = set(matched_ids)
    for dd_target, tag_target in (((20, 7), 0x3F0), ((44, 21), 0x4F)):
        for row in _lay_cac_dong_da_ap(dd_target):
            row_id = row.get(T_ID)
            if row_id is not None and row.get(tag_target) in matched_set:
                patch = {tag_target: (0x08, ma_bang)}
                KHO.sua_dong(dd_target, row_id, patch)
                push_fields = dict(patch)
                push_fields[T_ID] = (_kieu_id(row_id), row_id)
                _day_cho_cac_phien(dd_target, push_fields, tru_phien=None)
    for pid in matched_ids:
        kho_cur.xoa_bang_cho(pid)


def _xu_ly_ghi(duong_dan, lenh, cac_the, so_hieu, ma_phien):
    """
    Thi hanh mot lenh ghi len kho. Tra ve (the_tra_loi, truong_da_doi).

    `truong_da_doi` dung de DAY cho cac phien khac dang dang ky duong dan nay.
    """
    truong = {t: (k, v) for t, k, v in cac_the
              if t not in kho_cau_hinh.HE_THONG and t != T_ID}
    ma_dong = next((v for t, k, v in cac_the if t == T_ID), None)

    if lenh == L_SUA_MUC:
        KHO.dat_scalar(duong_dan, truong)
        day = truong
        tl = _ack(duong_dan, so_hieu, ma_phien)
    elif lenh == L_SUA_DONG:
        if not _co_dong(duong_dan, ma_dong):
            return _khung_loi(duong_dan, so_hieu, ma_phien, LOI_KHONG_CO), None
        KHO.sua_dong(duong_dan, ma_dong, truong)
        if tuple(duong_dan) == DD_BANG_DT:
            _dong_bo_bang_cho_sau_khi_luu_bang(ma_dong, truong)
        day = dict(truong)
        day[T_ID] = (_kieu_id(ma_dong), ma_dong)
        tl = _ack(duong_dan, so_hieu, ma_phien)
    elif lenh == L_THEM_DONG:
        ma_moi = KHO.them_dong(duong_dan, truong, _id_lon_nhat_goc(duong_dan))
        if tuple(duong_dan) == DD_ARP:
            _arp_hoa_tinh(ma_moi, truong)
        elif tuple(duong_dan) == DD_BANG_DT:
            _dong_bo_bang_cho_sau_khi_luu_bang(ma_moi, truong)
        day = dict(truong)
        day[T_ID] = (_kieu_id(ma_moi), ma_moi)
        tl = _ack(duong_dan, so_hieu, ma_phien, ma_moi)
    elif lenh == L_XOA_DONG:
        if not _co_dong(duong_dan, ma_dong):
            return _khung_loi(duong_dan, so_hieu, ma_phien, LOI_KHONG_CO), None
        # Bang dinh tuyen `main` la bang DUNG SAN cua RouterOS (co dynamic
        # trong khung that) — thiet bi that KHONG cho xoa. Truoc day ban gia
        # lap cho xoa, ma kho lai LUU BEN, nen chi mot lan bam Remove la moi
        # tuyen thuoc bang main hien "unknown" o cot Routing Table mai mai
        # (anh Huynn bao 2026-09-20 o Bai 7). Xem chu thich o DD_BANG_DT.
        # Luu y: chua do duoc CAU CHU loi that cua thiet bi cho truong hop
        # nay, nen chi dung mo ta chung — ma loi thi dung dung bo ma da do.
        if tuple(duong_dan) == DD_BANG_DT and ma_dong == ID_BANG_MAIN:
            _ghi("[xoa] chan xoa bang dinh tuyen 'main' (bang dung san)")
            return _khung_loi(duong_dan, so_hieu, ma_phien, LOI_KHONG_CO,
                              b"cannot remove built-in routing table"), None
        KHO.xoa_dong(duong_dan, ma_dong)
        # Ma goc: ObjectMap.remove dat obj.ufe0013 = 1 de danh dau da xoa
        day = {T_ID: (_kieu_id(ma_dong), ma_dong), 0xFE0013: (0x09, 1)}
        tl = _ack(duong_dan, so_hieu, ma_phien)
    elif lenh == L_DOI_CHO:
        ma_sau = next((v for t, k, v in cac_the if t == 0xFE0005), 0xFFFFFFFF)
        if not KHO.doi_cho(duong_dan, ma_dong, ma_sau, _ids_goc(duong_dan)):
            return _khung_loi(duong_dan, so_hieu, ma_phien, LOI_KHONG_CO), None
        day = None      # thiet bi that khong day gi cho lenh doi cho
        tl = _ack(duong_dan, so_hieu, ma_phien)
    else:
        return None, None
    KHO.luu()
    return tl, day


def _co_dong(duong_dan, ma_dong):
    """Dong `ma_dong` co ton tai khong (tinh ca khung goc lan kho)."""
    if ma_dong is None:
        return False
    sua, xoa = KHO.lop_phu_bang(duong_dan)
    if ma_dong in xoa:
        return False
    if ma_dong in sua:
        return True
    # Cac dong may tram gia lap khong nam trong khung goc nhung VAN la dong
    # co that voi may khach — khong tinh o day thi "Make Static" tren PC1/PC2
    # se bi tra loi "object doesn't exist".
    khoa = {DD_LEASE: "ma", DD_HOST_CAU: "ma_host", DD_ARP: "ma_arp"}.get(tuple(duong_dan))
    if khoa and any(x[khoa] == ma_dong for x in LEASE_GIA_LAP):
        return True
    goc = KHO_TRA_LOI.get(tuple(duong_dan))
    if goc is None:
        return False
    for ten, kieu, gt in m2.giai_ma(goc)["the"]:
        if ten == T_DU_LIEU and isinstance(gt, list):
            for m in gt:
                if any(t == T_ID and v == ma_dong for t, k, v in m.get("the", [])):
                    return True
    return False


class H(BaseHTTPRequestHandler):
    def _client_key(self):
        hdr = (self.headers.get("X-KTV-Session-ID", "") or "").strip()
        if hdr:
            return f"cookie:ktv_client_id:{hdr}"
        if "?_ktv=" in getattr(self, "path", "") or "&_ktv=" in getattr(self, "path", ""):
            try:
                from urllib.parse import parse_qs, urlparse
                q = parse_qs(urlparse(self.path).query)
                if "_ktv" in q and q["_ktv"][0]:
                    return f"cookie:ktv_client_id:{q['_ktv'][0].strip()}"
            except Exception:
                pass
        try:
            cookie = SimpleCookie(self.headers.get("Cookie", ""))
            for name in ("ftc_session", "PHPSESSID", "ktv_client_id"):
                if name in cookie and cookie[name].value:
                    return f"cookie:{name}:{cookie[name].value}"
        except Exception:
            pass
        ref = self.headers.get("Referer", "")
        if ref and "_ktv=" in ref:
            try:
                from urllib.parse import parse_qs, urlparse
                q = parse_qs(urlparse(ref).query)
                if "_ktv" in q and q["_ktv"][0]:
                    return f"cookie:ktv_client_id:{q['_ktv'][0].strip()}"
            except Exception:
                pass
        forwarded = (self.headers.get("X-FTC-Client-IP", "") or "").strip()
        if forwarded:
            return f"ip:{forwarded}"
        address = getattr(self, "client_address", None)
        return f"ip:{address[0] if address else 'anonymous'}"

    def _bind_kho_context(self):
        _KHO_CONTEXT.key = self._client_key()
        _kho_cua_ktv(_KHO_CONTEXT.key)

    protocol_version = "HTTP/1.1"
    server_version = "Mikrotik HttpProxy"
    sys_version = ""

    # ---------------------------------------------------------------- tinh
    def _tra(self, ma, than, kieu="text/html", than_gzip=None):
        gui = than
        da_nen = False
        if than_gzip is not None:
            chap_nhan = (self.headers.get("Accept-Encoding", "") or "").lower()
            if "gzip" in chap_nhan and "gzip;q=0" not in chap_nhan.replace(" ", ""):
                gui = than_gzip
                da_nen = True
        self.send_response(ma)
        self.send_header("Content-Type", kieu)
        if da_nen:
            self.send_header("Content-Encoding", "gzip")
        if than_gzip is not None:
            self.send_header("Vary", "Accept-Encoding")
        self.send_header("Content-Length", str(len(gui)))
        self.end_headers()
        try:
            self.wfile.write(gui)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_GET(self):
        self._bind_kho_context()
        p = self.path.split("?", 1)[0]
        if p == "/":
            p = "/index.html"
        elif p == "/webfig" or p == "/webfig/":
            p = "/webfig/index.html"
        # Menu ☰ cua WebFig co 8 muc; hai muc tro toi trang RIENG, khong phai
        # SPA. Do that 2026-08-28 tren hEX S:
        #     GET /graphs            -> 200 text/html 225 byte (goi /graph.css)
        #     GET /help/license.html -> 200 text/html 17 890 byte
        # `/graphs` KHONG co duoi tep nen phai anh xa tay, neu khong bang MIME
        # tra application/octet-stream va trinh duyet TAI VE thay vi hien.
        elif p == "/graphs" or p == "/graphs/":
            p = "/graphs.html"
        # `/files/` thiet bi that tra **403**, khong phai 404 — cung do that
        # cung dot. Tra 404 la sai hop dong.
        elif p.rstrip("/") == "/files":
            return self._tra(403, b"403 Forbidden", "text/html")

        # --- BO SUNG CHO HE THONG BAI HOC FTC (khong thuoc giao thuc WebFig) ---
        # Dat lai cau hinh ve trang thai dau bai. Can thiet vi kho cau hinh luu
        # BEN: hoc vien truoc lam xong se de lai san dap an cho hoc vien sau.
        # Da do thuc te: khong the dat lai bang JS phia trinh duyet, vi WebFig
        # dong bo lien tuc tu may chu nen ghi de lai sau ~4 giay.
        elif p in ("/ftc_dat_lai", "/api/reset"):
            from urllib.parse import urlparse, parse_qs
            bai = (parse_qs(urlparse(self.path).query).get("bai") or [""])[0]
            if bai in ("", "all"):
                dat_lai_factory_ktv(getattr(_KHO_CONTEXT, "key", "anonymous"))
                return self._tra(200, b'{"ok":true,"reset":"all"}', "application/json")
            if bai == "1":
                # [20,0] = bang interface PPP; dong 9 = pppoe-out1;
                # truong 6 = User, truong 5 = Password (kieu 33 = chuoi byte).
                #
                # PHAI XOA HET lop phu cua dong nay truoc, roi moi dat lai 2
                # truong can thiet. Neu chi ghi de User/Password thi cac truong
                # khac (vd Dial On Demand) van giu nguyen thay doi cua hoc vien
                # truoc do -> "gia tri mac dinh" khong con co dinh, khong the
                # cham tieu chi "giu nguyen mac dinh" duoc.
                # Xoa lop phu = tra ve dung gia tri GOC doc tu du_lieu_goc/*.bin
                # (bang chung thiet bi that).
                with KHO.khoa:
                    if (20, 0) in KHO.bang:
                        KHO.bang[(20, 0)].pop(9, None)
                KHO.sua_dong((20, 0), 9, {6: (33, b"fpt"), 5: (33, b"123")})
                KHO.luu()
                return self._tra(200, b'{"ok":true,"bai":1}', "application/json")
            if bai == "2":
                # [20,9] = bang Queues > Simple Queues. Bai 2 la thao tac THEM
                # DONG MOI (Add New) chu khong sua dong co san — do that
                # 2026-09-19: bam Apply sinh lenh 0xfe0005 (them dong) len
                # duong dan 20/9, dong moi nhan id 1.
                # Vi vay dat lai = XOA SACH lop phu cua bang nay (ke ca thu tu
                # va danh sach da xoa) -> tra ve dung danh sach goc cua thiet
                # bi, va bo dem id cung ve dau nen lan sau van la id 1.
                # Neu khong xoa: queue cua hoc vien truoc con nguyen, hoc vien
                # sau vao la thay bai da lam san.
                with KHO.khoa:
                    KHO.bang.pop((20, 9), None)
                    KHO.thu_tu.pop((20, 9), None)
                    KHO.da_xoa.pop((20, 9), None)
                KHO.luu()
                return self._tra(200, b'{"ok":true,"bai":2}', "application/json")
            if bai == "3":
                # Bai 3 dung tinh nang "Make Static" tren bang DHCP Leases
                # [23,1] — thao tac do ghi co `dynamic` = false vao kho. Kho
                # luu BEN nen khong xoa thi hoc vien sau vao da thay lease
                # thanh static san, khong con nut "Make Static" de bam (da
                # vap that khi kiem thu 2026-09-19).
                # Xoa luon lop phu bang ARP [20,8] (hoc vien "Make Static" o
                # day) va rieng DONG bridge-LAN cua bang interface [20,0]
                # (hoc vien doi o ARP sang `reply-only`). Chi xoa dung dong 8
                # chu KHONG xoa ca bang [20,0] — bang do con chua cau hinh
                # PPPoE cua Bai 1.
                with KHO.khoa:
                    for dd in (DD_LEASE, DD_ARP):
                        KHO.bang.pop(dd, None)
                        KHO.thu_tu.pop(dd, None)
                        KHO.da_xoa.pop(dd, None)
                    if (20, 0) in KHO.bang:
                        KHO.bang[(20, 0)].pop(8, None)
                KHO.luu()
                return self._tra(200, b'{"ok":true,"bai":3}', "application/json")
            if bai == "4":
                # [23,2] = DHCP Server Networks (192.168.1.0/24 / 192.168.1.1);
                # [20,1] = IP Addresses (bridge-LAN: 192.168.1.1/24 / 192.168.1.0);
                # [84,2] = IP Pool (dhcp-pool-lan: 192.168.1.10-192.168.1.254).
                # XOA SACH toan bo lop phu cua 3 bang nay de tro ve gia tri GOC xuat xuong.
                with KHO.khoa:
                    for dd in ((20, 1), (84, 2), (23, 2)):
                        KHO.bang.pop(dd, None)
                        KHO.thu_tu.pop(dd, None)
                        KHO.da_xoa.pop(dd, None)
                KHO.luu()
                return self._tra(200, b'{"ok":true,"bai":4}', "application/json")
            if bai in ("5", "7"):
                # Bai 5 Policy Routing (truoc day la Bai 7): hoc vien THEM bang vao
                # Routing > Tables [44,20], them tuyen vao IP > Routes [44,21], va them luat
                # danh dau o IP > Firewall > Mangle [20,7].
                with KHO.khoa:
                    for dd in (DD_BANG_DT, (44, 21), (44, 18), (20, 7)):
                        KHO.bang.pop(dd, None)
                        KHO.thu_tu.pop(dd, None)
                        KHO.da_xoa.pop(dd, None)
                    KHO._current().xoa_bang_cho()
                KHO.luu()
                return self._tra(200, b'{"ok":true,"bai":5}', "application/json")
            if bai == "6":
                # Bai 6 NAT Port (IP > Firewall > NAT [20, 5]):
                with KHO.khoa:
                    KHO.bang.pop((20, 5), None)
                    KHO.thu_tu.pop((20, 5), None)
                    KHO.da_xoa.pop((20, 5), None)
                KHO.luu()
                return self._tra(200, b'{"ok":true,"bai":6}', "application/json")
            return self._tra(400, b'{"ok":false}', "application/json")

        elif p == "/ftc_trang_thai":
            from urllib.parse import urlparse, parse_qs
            bai = (parse_qs(urlparse(self.path).query).get("bai") or [""])[0]
            payload = json.dumps(_trang_thai_kho_bai(bai), ensure_ascii=False).encode("utf-8")
            return self._tra(200, payload, "application/json")

        # GET /jsproxy/?<uri da ma hoa> = ham fetchFile() trong master-min.js,
        # dung de tai tep phu (vd skins/default.json).
        # Ma goc: if(status==200) cb(text) else cb(null) — nen tra 404 la SPA
        # van chay tiep binh thuong, CHI CAN TRA LOI NGAY.
        # LOI DA MAC: truoc do em cho 20 giay roi moi tra 204 -> loadSkin()
        # khong goi duoc callback -> man hinh dung o chu "Loading".
        if p.startswith("/jsproxy"):
            # !!! PHAI GIAI MA CA GOI NAY, du sau do tra 404 !!!
            # fetchFile() dung Session.encryptURI(), ma ham do CUNG tieu thu
            # dong khoa RC4 chieu len VA tang txseq:
            #     var seq=this.txseq; this.txseq += str.length+8;
            #     return word2str(id)+word2str(seq)
            #            + txEnc.encrypt(str) + txEnc.encrypt(padding);
            # Neu may chu bo qua, dong khoa RC4 hai ben lech vinh vien va moi
            # goi POST sau do deu hong. Trieu chung trong nhat ky:
            #     [tep] GET /jsproxy/ -> 404
            #     [loi] goi co seq=606 nhung dang doi seq=580
            # (580 chinh la goi GET nay — no khong bao gio duoc tieu thu).
            #
            # Chuoi truy van: encodeURIComponent(decodeZeros(...)), tuc moi
            # BYTE thanh mot ky tu rồi ma hoa UTF-8. Giai nguoc: bo phan tram
            # -> chuoi -> lay ma tung ky tu lam byte.
            ten_tep = "(khong ro)"
            if "?" in self.path:
                try:
                    chuoi = unquote(self.path.split("?", 1)[1])
                    goi = bytes(ord(c) & 0xFF for c in chuoi)
                    ma_phien = struct.unpack(">I", goi[:4])[0]
                    ph = _phien.get(ma_phien)
                    if ph is not None:
                        _, _, tho = ph.giai_goi(goi)
                        ten_tep = tho.decode("utf-8", "replace")
                except Exception as e:
                    _ghi(f"[tep] GET khong giai duoc: {e}")
            _ghi(f"[tep] xin tep {ten_tep!r} -> 404 (khong co, SPA van chay tiep)")
            return self._tra(404, b"", "text/plain")

        cached_entry = _WWW_STATIC_CACHE.get(p)
        if cached_entry is not None:
            raw, raw_gz, kieu = cached_entry
            return self._tra(200, raw, kieu, than_gzip=raw_gz)

        duong_dan = os.path.normpath(os.path.join(WWW, p.lstrip("/")))
        if not duong_dan.startswith(WWW) or not os.path.isfile(duong_dan):
            return self._tra(404, b"404 Not Found", "text/plain")
        kieu = MIME.get(os.path.splitext(duong_dan)[1], "application/octet-stream")
        with open(duong_dan, "rb") as f:
            raw = f.read()
        if p == "/index.html":
            login_guard = (
                b'<script>(function(){try{'
                b'var mem={};var ok=false;'
                b'try{if(window.sessionStorage){window.sessionStorage.getItem("__t");ok=true;}}catch(_e){ok=false;}'
                b'if(!ok){try{Object.defineProperty(window,"sessionStorage",{configurable:true,value:{'
                b'getItem:function(k){return Object.prototype.hasOwnProperty.call(mem,k)?mem[k]:null;},'
                b'setItem:function(k,v){mem[k]=String(v);},'
                b'removeItem:function(k){delete mem[k];},'
                b'clear:function(){mem={};}'
                b'}});}catch(_e2){}}'
                b'document.addEventListener("submit",function(ev){try{'
                b'var f=ev.target;if(f&&f.id==="login"){'
                b'var u=document.getElementById("name"),pw=document.getElementById("password");'
                b'if(u&&pw){window.name="login="+u.value+"|"+pw.value;}'
                b'}}catch(_s){}},true);'
                b'}catch(_err){}})();</script>\n'
            )
            raw = raw.replace(
                b'<script src="script.js"></script>',
                login_guard + b'<script src="script.js"></script>',
                1,
            )
        elif p == "/webfig/index.html":
            raw = raw.replace(
                b'if (location.pathname.endsWith("/webfig")) location.href = "/webfig/";',
                b'if (location.pathname.endsWith("/webfig")) location.replace(location.pathname + "/" + location.search + location.hash);',
            )
            webfig_guard = (
                b'\n<script>(function(){try{'
                b'var mem={};var st=null;'
                b'try{st=window.sessionStorage;if(st)st.getItem("__t");}catch(_se){st=null;}'
                b'if(!st){st={getItem:function(k){return Object.prototype.hasOwnProperty.call(mem,k)?mem[k]:null;},'
                b'setItem:function(k,v){mem[k]=String(v);},removeItem:function(k){delete mem[k];},clear:function(){mem={};}};'
                b'try{Object.defineProperty(window,"sessionStorage",{configurable:true,value:st});}catch(_d){}}'
                b'try{var initU=st.getItem("name"),initP=st.getItem("password");'
                b'if(initU!=null&&initP!=null){window._ftcMkUser=initU;window._ftcMkPass=initP;}'
                b'else if(window.name&&window.name.indexOf("login=")===0){'
                b'var parts=window.name.slice(6).split("|");if(parts.length>=2){window._ftcMkUser=parts[0];window._ftcMkPass=parts.slice(1).join("|");}}'
                b'}catch(_i){}'
                b'if(location.search.indexOf("autologin=1")!==-1&&!st.getItem("name")){'
                b'try{st.setItem("name","admin");st.setItem("password","admin");window._ftcMkUser="admin";window._ftcMkPass="admin";}catch(_a0){}}'
                b'var sp=window.Storage&&window.Storage.prototype;'
                b'var mkSafeClear=function(orig){return function(){'
                b'var tgt=(this&&typeof this.getItem==="function")?this:st;'
                b'var keepKtv=null,keepIam=null,u=null,pw=null;'
                b'try{keepKtv=tgt.getItem("ktv_client_id");keepIam=tgt.getItem("ftc_consumed_iam_state");'
                b'u=tgt.getItem("name");pw=tgt.getItem("password");'
                b'if(u!=null&&pw!=null){window._ftcMkUser=u;window._ftcMkPass=pw;}}catch(_e){}'
                b'orig.call(tgt);'
                b'try{if(keepKtv!=null)tgt.setItem("ktv_client_id",keepKtv);'
                b'if(keepIam!=null)tgt.setItem("ftc_consumed_iam_state",keepIam);}catch(_e2){}}};'
                b'if(sp&&typeof sp.clear==="function"&&!sp._ftcMkSafeClear){'
                b'var origProtoClear=sp.clear;sp._ftcMkSafeClear=true;sp.clear=mkSafeClear(origProtoClear);}'
                b'if(st&&!st._ftcMkSafeClear){'
                b'try{var origClear=st.clear.bind(st);st._ftcMkSafeClear=true;st.clear=mkSafeClear(origClear);}catch(_e3){}}'
                b'window._ftcMkWebfigTpl="<!doctype html><html lang=en><meta charset=\\"utf-8\\"><title>WebFig</title><div id=\\"startup\\"><h1 id=\\"startup_progress\\">Connecting</h1></div><div id=\\"page\\"></div></html>";'
                b'window._ftcMkStaticCache=window._ftcMkStaticCache||{};'
                b'if(typeof window.fetch==="function"&&!window._ftcMkFetchPatched){'
                b'window._ftcMkFetchPatched=true;var origFetch=window.fetch.bind(window);'
                b'var fetchTextCached=function(pathKey,rawInput,rawInit){'
                b'var c=window._ftcMkStaticCache;if(c[pathKey])return c[pathKey].then(function(txt){return new Response(txt,{status:200,headers:{"Content-Type":"text/plain"}});});'
                b'var loadOnce=function(attempt){return origFetch(rawInput,rawInit).then(function(r){if(!r.ok)throw new Error("HTTP "+r.status);return r.text();}).catch(function(err){'
                b'if(attempt<1)return new Promise(function(res){setTimeout(res,350);}).then(function(){return loadOnce(attempt+1);});'
                b'delete c[pathKey];throw err;});};'
                b'c[pathKey]=loadOnce(0);'
                b'if(pathKey==="/webfig/list"){c[pathKey].then(function(listTxt){try{'
                b'var re=/unique:\\s*"([^"]+\\.jg)"/g,m;while((m=re.exec(listTxt))!==null){var jgPath="/webfig/"+m[1];if(!c[jgPath])fetchTextCached(jgPath,jgPath);}'
                b'}catch(_pf){}}).catch(function(){});}'
                b'return c[pathKey].then(function(txt){return new Response(txt,{status:200,headers:{"Content-Type":"text/plain"}});});};'
                b'window.fetch=function(input,init){'
                b'var u=(typeof input==="string")?input:((input&&input.url)||"");'
                b'var pathOnly=String(u).split("?",1)[0];'
                b'var isWebfigFetch=(pathOnly==="/webfig"||pathOnly==="/webfig/");'
                b'if(isWebfigFetch&&window._ftcMkWebfigTpl&&typeof Response==="function"){'
                b'return Promise.resolve(new Response(window._ftcMkWebfigTpl,{status:200,headers:{"Content-Type":"text/html"}}));}'
                b'if(typeof Response==="function"&&(pathOnly==="/webfig/list"||(pathOnly.indexOf("/webfig/")===0&&pathOnly.slice(-3)===".jg"))){'
                b'return fetchTextCached(pathOnly,input,init);}'
                b'return origFetch(input,init);};}'
                b'if(window.XMLHttpRequest&&!window.XMLHttpRequest.prototype._ftcMkPaced){'
                b'var xp=window.XMLHttpRequest.prototype;xp._ftcMkPaced=true;'
                b'var xo=xp.open,xs=xp.send;'
                b'xp.open=function(m,u){this._ftcIsJsproxy=(typeof u==="string"&&u.indexOf("/jsproxy")===0);return xo.apply(this,arguments);};'
                b'xp.send=function(){if(this._ftcIsJsproxy){try{this.setRequestHeader("X-Mk-Paced","1");}catch(_xh){}}return xs.apply(this,arguments);};}'
                b'if(typeof window.receive==="function"&&typeof window.post_notification_request==="function"&&!window._ftcMkNotifPatched){'
                b'window._ftcMkNotifPatched=true;window._ftcMkNotifTimer=0;window._ftcMkImmediateNotif=true;'
                b'var origReceive=window.receive,origPostNotif=window.post_notification_request,origPost=window.post,origDisconnect=window.disconnect;'
                b'window.receive=function(msg){if(msg&&msg.Uff0002)window._ftcMkImmediateNotif=true;return origReceive.apply(this,arguments);};'
                b'window.post_notification_request=function(){'
                b'if(window._ftcMkNotifTimer){clearTimeout(window._ftcMkNotifTimer);window._ftcMkNotifTimer=0;}'
                b'if(!window.session)return;'
                b'if(window._ftcMkImmediateNotif){window._ftcMkImmediateNotif=false;return origPostNotif.apply(this,arguments);}'
                b'var delay=document.hidden?6000:2500;'
                b'window._ftcMkNotifTimer=setTimeout(function(){window._ftcMkNotifTimer=0;if(window.session)origPostNotif();},delay);};'
                b'if(typeof origPost==="function"){window.post=function(req,cb,errCb){'
                b'var res=origPost.apply(this,arguments);'
                b'if(cb!==window.receive&&req&&(req.Uff0001||req.uff0007!=null)&&window._ftcMkNotifTimer){'
                b'clearTimeout(window._ftcMkNotifTimer);window._ftcMkNotifTimer=setTimeout(function(){window._ftcMkNotifTimer=0;if(window.session)origPostNotif();},25);}'
                b'return res;};}'
                b'if(typeof origDisconnect==="function"){window.disconnect=function(){'
                b'if(window._ftcMkNotifTimer){clearTimeout(window._ftcMkNotifTimer);window._ftcMkNotifTimer=0;}'
                b'window._ftcMkImmediateNotif=true;var dres=origDisconnect.apply(this,arguments);'
                b'try{var spEl=document.getElementById("startup_progress");if(spEl&&!spEl.innerText)spEl.innerText="Connecting";}catch(_sp){}'
                b'return dres;};}}'
                b'if(typeof window.initSession==="function"&&!window._ftcMkInitSessionPatched){'
                b'window._ftcMkInitSessionPatched=true;var origInitSession=window.initSession;'
                b'window.initSession=function(){try{var p=origInitSession.apply(this,arguments);'
                b'if(p&&typeof p.catch==="function")p.catch(function(err){if(typeof window.disconnect==="function")window.disconnect(err);});'
                b'return p;}catch(err2){if(typeof window.disconnect==="function")window.disconnect(err2);}};}'
                b'if(typeof window.autoLogin==="function"){'
                b'var origAuto=window.autoLogin;'
                b'window.autoLogin=function(){'
                b'try{if(st){var curU=st.getItem("name"),curP=st.getItem("password");'
                b'if(curU!=null&&curP!=null){window._ftcMkUser=curU;window._ftcMkPass=curP;}'
                b'else if(window._ftcMkUser!=null&&window._ftcMkPass!=null){'
                b'st.setItem("name",window._ftcMkUser);st.setItem("password",window._ftcMkPass);}'
                b'else if(location.search.indexOf("autologin=1")!==-1){'
                b'st.setItem("name","admin");st.setItem("password","admin");}}}catch(_e){}'
                b'return origAuto.apply(this,arguments);};}'
                b'if(typeof window.logout==="function"){'
                b'window.logout=function(error){'
                b'try{if(error){if(st)st.setItem("error",error);window.name="error="+error;}'
                b'else{window.name="";window._ftcMkUser=null;window._ftcMkPass=null;}}catch(_e){}'
                b'window.location.replace("/sim_mikrotik_hexs/index.html"+(window.location.hash||""));};}'
                b'}catch(_err){}})();</script>'
            )
            raw = raw.replace(
                b'<script src="master-min-99e951c770b2.js"></script>',
                b'<script src="master-min-99e951c770b2.js"></script>' + webfig_guard,
                1,
            )
        if kieu == "text/html":
            raw = _inject_external_link_guard(raw)
        raw_gz = None
        if kieu in _COMPRESSIBLE_MIMES and len(raw) >= 512:
            raw_gz = gzip.compress(raw, compresslevel=6)
        with _WWW_CACHE_LOCK:
            _WWW_STATIC_CACHE[p] = (raw, raw_gz, kieu)
        self._tra(200, raw, kieu, than_gzip=raw_gz)

    # ------------------------------------------------------------- jsproxy
    def do_POST(self):
        self._bind_kho_context()
        p = self.path.split("?", 1)[0]
        if p in ("/api/reset", "/ftc_dat_lai"):
            return self.do_GET()
        if p == "/ftc_bang_cho":
            n = int(self.headers.get("Content-Length", 0) or 0)
            if n <= 0 or n > 4096:
                return self._tra(400, b'{"ok":false,"error":"invalid_length"}', "application/json")
            try:
                raw_body = self.rfile.read(n)
                data = json.loads(raw_body.decode("utf-8"))
                name = str((data or {}).get("name") or "").strip()
            except Exception:
                return self._tra(400, b'{"ok":false,"error":"invalid_json"}', "application/json")
            if not name or len(name) > 64:
                return self._tra(400, b'{"ok":false,"error":"invalid_name"}', "application/json")
            for r in _lay_cac_dong_da_ap(DD_BANG_DT):
                if _b_str(r.get(0xFE0010)).strip() == name and r.get(T_ID) is not None:
                    payload = json.dumps(
                        {"ok": True, "id": r.get(T_ID), "name": name, "pending": False},
                        ensure_ascii=False,
                    ).encode("utf-8")
                    return self._tra(200, payload, "application/json")
            pending_id = KHO._current().dang_ky_bang_cho(name)
            payload = json.dumps(
                {"ok": True, "id": pending_id, "name": name, "pending": True},
                ensure_ascii=False,
            ).encode("utf-8")
            return self._tra(200, payload, "application/json")
        if p != "/jsproxy":
            return self._tra(404, b"404 Not Found", "text/plain")

        n = int(self.headers.get("Content-Length", 0))
        goi = self.rfile.read(n)

        # --- Bat tay: 40 byte, 8 byte dau bang 0 ---
        if len(goi) == 40 and goi[:8] == b"\x00" * 8:
            khoa_cong_khach = goi[8:40]
            khoa_rieng = os.urandom(32)
            # Tinh toan X25519 ben ngoai khoa toan cuc `_khoa` de nhieu KTV
            # dang nhap song song khong chan nhau tren Render Free (0.1 CPU).
            khoa_cong_may_chu = mat_ma.khoa_cong(khoa_rieng)
            ph_moi = mat_ma.PhienMayChu(
                0,
                khoa_rieng,
                khoa_cong_khach,
                client_key=getattr(_KHO_CONTEXT, "key", "anonymous"),
            )
            with _khoa:
                now = time.time()
                if now - _lan_quet_phien_cuoi[0] >= 15.0 or len(_phien) >= _PHIEN_MAX_SESSIONS:
                    _lan_quet_phien_cuoi[0] = now
                    expired_ids = [
                        sid for sid, ph_obj in _phien.items()
                        if now - getattr(ph_obj, "last_seen", now) > 1800
                    ]
                    for old_id in expired_ids:
                        _phien.pop(old_id, None)
                    if len(_phien) >= _PHIEN_MAX_SESSIONS:
                        evict_count = max(60, len(_phien) - _PHIEN_MAX_SESSIONS + 1)
                        oldest = sorted(
                            _phien.items(),
                            key=lambda kv: getattr(kv[1], "last_seen", 0.0),
                        )[:evict_count]
                        for old_id, _ in oldest:
                            _phien.pop(old_id, None)
                ma_phien = _id_ke_tiep[0]
                _id_ke_tiep[0] += 1
                ph_moi.ma_phien = ma_phien
                _phien[ma_phien] = ph_moi
            than = struct.pack(">I", ma_phien) + b"\x00" * 4 + khoa_cong_may_chu
            _ghi(f"[bat tay] cap id phien {ma_phien}")
            return self._tra(200, than, "msg")

        # --- Goi da ma hoa ---
        if len(goi) < 16:
            return self._tra(400, b"", "msg")
        ma_phien = struct.unpack(">I", goi[:4])[0]
        ph = _phien.get(ma_phien)
        if ph is None:
            _ghi(f"[loi] khong co phien {ma_phien}")
            return self._tra(400, b"", "msg")

        # giai_goi() tu cho den luot theo `seq` — xem chu thich trong mat_ma.py
        try:
            _, seq_goi, tho = ph.giai_goi(goi)
        except Exception as e:
            _ghi(f"[loi] giai goi that bai (phien {ma_phien}): {e}")
            return self._tra(400, b"", "msg")

        try:
            yc = m2.giai_ma_than(tho)
        except Exception as e:
            _ghi(f"[loi] doc khung M2 that bai: {e}")
            return self._tra(400, b"", "msg")

        t = _the_thanh_dict(yc["the"])
        so_hieu = t.get(T_SO_HIEU, 0)
        duong_dan = t.get(T_PHIEN) or []          # trong YEU CAU, ff0001 = duong dan
        lenh = t.get(T_LENH)

        # Lenh DANG NHAP nhan ra bang the 0x000001 (ten) + 0x000003 (mat khau),
        # va KHONG co duong dan — xem ham doAuth() trong master-min.js.
        la_dang_nhap = (0x000001 in t and 0x000003 in t and not duong_dan)

        # KENH CHO DAI: ham post_notification_request() gui yeu cau RONG
        # (chi co the Sff001c ma post() tu them). Thiet bi that GIU ket noi
        # den khi co du lieu moi. Neu tra loi ngay thi ham do tu goi lai
        # chinh no lien tuc -> trinh duyet quay vong khong nghi.
        # Nhan biet: khong duong dan, khong lenh, khong phai dang nhap.
        la_kenh_cho = (not duong_dan and lenh is None and not la_dang_nhap)

        if la_kenh_cho:
            # Khi trinh duyet da co bo dieu nhip X-Mk-Paced=1 (setTimeout 2.5s phia client),
            # chi cho toi da 40ms de lay goi day va tra thread ve pool ngay lap tuc
            # (thay vi giu cung 1 thread tren server suot 10s cho moi tab KTV).
            cho_day = 0.04 if self.headers.get("X-Mk-Paced") == "1" else 1.2
            the = ph.lay_goi_day(cho_day, so_hieu)
            if the is None:
                the = [(T_PHIEN, 0x88, [ma_phien]), (T_LOAI, 0x09, 2),
                       (T_SO_HIEU, 0x08, so_hieu)]
        elif la_dang_nhap:
            _ghi(f"[dang nhap] tai khoan={t.get(0x000001, b'')!r}")
            the = _tra_loi_dang_nhap(so_hieu, ma_phien)
        else:
            mo_ta = "/".join(map(str, duong_dan)) or "(khong co duong dan)"
            _ghi(f"[yc] seq={seq_goi} duong_dan={mo_ta} lenh={lenh} "
                 f"so_hieu={so_hieu} ({len(yc['the'])} the)")
            if lenh == L_DANG_KY:
                ph.dang_ky.add(tuple(duong_dan))
            elif lenh == L_HUY_DANG_KY:
                ph.dang_ky.discard(tuple(duong_dan))

            tv = LENH_TRUY_VAN.get(tuple(duong_dan))
            if tv and lenh in (tv.get("start"), tv.get("cancel")):
                the = _xu_ly_truy_van(
                    duong_dan,
                    L_BAT_DAU if lenh == tv.get("start") else L_HUY_TV,
                    t, so_hieu, ma_phien, ph)
            # Cong cu kieu ACTION ([24,25] Supout, [29] Bandwidth, [29,2] Speed
            # Test, [27,53] Import .ovpn) HOI TIEN DO bang `pollcmd` RIENG cua
            # no, khong phai getall 0xfe0004. Do that 2026-08-28: Supout dung
            # 0xfe0010, Bandwidth/Speed Test dung 0x1, Import .ovpn dung 0x193.
            # Thieu nhanh nay thi bam Start xong thanh tien do dung im.
            elif tv and lenh == tv.get("poll") and T_ID in t:
                the = _xu_ly_truy_van(duong_dan, None, t, so_hieu, ma_phien, ph)
            elif tuple(duong_dan) in KHO_WIZARD and lenh is None:
                the = _xu_ly_wizard(duong_dan, so_hieu, ma_phien, ph)
            elif (lenh is not None and 0 < lenh < DOIT_CMD_TOI_DA
                    and tuple(duong_dan) in DOIT_BIET):
                the = _xu_ly_doit(duong_dan, lenh, so_hieu, ma_phien, t)
            elif lenh in (L_TERM_MO, L_TERM_DONG, L_TERM_GO, L_TERM_CO):
                the = _xu_ly_terminal(lenh, t, so_hieu, ma_phien, ph)
            elif lenh in (L_BAT_DAU, L_HUY_TV) or (
                    lenh is None or lenh == 0xFE0004) and (
                    tuple(duong_dan) in KHO_QUERY and T_ID in t):
                the = _xu_ly_truy_van(duong_dan, lenh, t, so_hieu, ma_phien, ph)
            elif lenh in (L_SUA_MUC, L_SUA_DONG, L_THEM_DONG, L_XOA_DONG,
                          L_DOI_CHO):
                the, day = _xu_ly_ghi(duong_dan, lenh, yc["the"], so_hieu, ma_phien)
                if day:
                    _day_cho_cac_phien(duong_dan, day, tru_phien=ma_phien)
                _ghi(f"[ghi] duong_dan={mo_ta} lenh=0x{lenh:x} "
                     f"-> {len(day) if day else 0} truong day di")
            else:
                # 0xfe0003 co trong YEU CAU = trinh duyet dang xin TRANG TIEP
                # 0xfe0002 (=T_DU_LIEU) + T_ID = ObjectMap.getObject(id): lay
                # DUY NHAT 1 dong theo id, khong phai ca bang (xem chu thich
                # `chi_id` trong _tra_loi_cho).
                the = _tra_loi_cho(duong_dan, so_hieu, ma_phien, ph,
                                   co_con_tro=(0xFE0003 in t or 0xFE0015 in t),
                                   lenh=lenh,
                                   chi_id=(t.get(T_ID) if lenh == T_DU_LIEU else None))

        # QUAN TRONG — magic=False:
        # Than goi tra ve la MOT DAY khung, moi khung mo dau bang 2 BYTE DO DAI
        # (big-endian, TINH CA 2 byte do). Ham buffer2msgs() trong ma goc:
        #     len = (arr[pos]<<8)|arr[pos+1];
        #     arr[pos]=0x4d; arr[pos+1]=0x32;      // GHI DE thanh 'M2'
        #     buffer2msg(...); pos += len;
        # Tuc tren day KHONG BAO GIO co 'M2' o tang ngoai cung — chinh client
        # ghi de vao. Do la ly do cac khung em bat duoc luc truoc lai thay 'M2':
        # em bat SAU khi client da sua tai cho (lai dung cai bay do 1 lan nua).
        # Neu may chu gui 'M2' that thi client doc do dai = 0x4d32 = 19762 va
        # nem 'RangeError: Invalid typed array length: 19762'.
        # RIENG khung LONG NHAU thi VAN co 'M2' that (buffer2msg kiem
        # arr[0]==0x4d && arr[1]==0x32) — nen chi doi o tang ngoai cung.
        noi_dung = m2.dung_than(the, magic=False)
        with ph.khoa_gui:
            goi_ra = ph.dung_goi(noi_dung)
        return self._tra(200, goi_ra, "msg")

    def log_message(self, *a):
        pass


def main():
    try:
        if os.path.exists(NHAT_KY):
            os.remove(NHAT_KY)
    except Exception:
        pass
    print("=" * 64)
    print("  GIA LAP MikroTik hEX S — RouterOS/WebFig 7.14.3")
    print("=" * 64)
    print(f"  Dia chi   : http://localhost:{CONG}/")
    print(f"  Tai nguyen: {WWW}")
    print(f"  Du lieu   : {len(KHO_TRA_LOI)} duong dan lenh co du lieu that")
    print("  Dang nhap : admin / admin")
    print(f"  Nhat ky   : {NHAT_KY}")
    print("  (Ctrl+C de dung)")
    print("=" * 64)
    try:
        with ThreadingHTTPServer(("0.0.0.0", CONG), H) as srv:
            srv.serve_forever()
    except KeyboardInterrupt:
        print("\n  Dung.")


if __name__ == "__main__":
    main()
