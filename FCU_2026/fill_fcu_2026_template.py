#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Script tạo hồ sơ dự thi FCU 2026 cho sáng kiến FTC Simulator.
- Đọc bản gốc FCU_2026/Template.xlsx (TUYỆT ĐỐI KHÔNG GHI ĐÈ BẢN GỐC).
- Giữ nguyên 100% các sheet ('Template', 'Hướng dẫn nhập'), cấu trúc tiêu đề và định dạng gốc.
- Điền dữ liệu chuẩn xác (cập nhật kết quả lũy kế đến thời điểm hiện tại 17/11/2026) vào vùng Template!A4:I4
  và lưu thành FCU_2026/FCU_2026_FTC_Simulator_Ho_so.xlsx.
"""

import os
import shutil
import openpyxl
from openpyxl.styles import Alignment, Border, Font, Side

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
TEMPLATE_PATH = os.path.join(BASE_DIR, "Template.xlsx")
OUTPUT_PATH = os.path.join(BASE_DIR, "FCU_2026_FTC_Simulator_Ho_so.xlsx")


def build_submission_row() -> dict[str, object]:
    col_a_stt = 1

    col_b_cttv = "FPT Telecom (FTEL)"

    col_c_dept = (
        "Trung tâm Đào tạo FPT Telecom (FTC)\n"
        "[CẦN XÁC NHẬN: Bổ sung tên Phòng/Bộ phận phối hợp thuộc TIN / PNC / CS / SOC nếu đăng ký liên đơn vị]"
    )

    col_d_title = (
        "FTC Simulator – Phòng Lab số giả lập cấu hình thiết bị mạng "
        "và đánh giá năng lực thực hành Kỹ thuật viên"
    )

    col_e_description = (
        "1. Bối cảnh & Vấn đề hiện tại:\n"
        "- Trong đào tạo Kỹ thuật viên (KTV) viễn thông và nhân sự vận hành kỹ thuật (TIN, PNC, CS/SOC), "
        "học viên phải nắm vững thao tác cấu hình trên hàng chục chủng loại modem/router (ONT, AP Wi-Fi 6/Wi-Fi 7, Router cân bằng tải) của nhiều hãng (ZTE, DrayTek, MikroTik, Internet Hub...).\n"
        "- Cách làm truyền thống phụ thuộc vào thiết bị vật lý tại phòng lab tập trung hoặc học qua tài liệu tĩnh (slide/video): "
        "(i) Thiếu thiết bị vật lý (đặc biệt các dòng Wi-Fi 7, Router doanh nghiệp đắt tiền) khiến KTV ở các chi nhánh tỉnh ít cơ hội thực hành lặp lại; "
        "(ii) Khi bấm Save/Apply trên thiết bị thật thường gây khởi động lại hoặc mất kết nối, tốn thời gian chờ và dễ xung đột khi nhiều người cùng thao tác; "
        "(iii) Giảng viên phải kiểm tra chéo từng màn hình cấu hình bằng tay, thiếu công cụ đo lường năng lực tự động và đồng bộ về hệ thống quản trị; "
        "(iv) Khi nhúng qua ứng dụng di động nội bộ (MobiX) trước đây chưa định danh tập trung được tài khoản IAM của KTV để gắn kết quả với đơn vị/lớp học.\n\n"
        "2. Giải pháp & Điểm đổi mới (FTC Simulator):\n"
        "- Xây dựng nền tảng 'Phòng Lab số' (Web-based Network Device Simulator) mô phỏng nguyên bản giao diện quản trị WebUI/Firmware của 16 dòng thiết bị mạng thực tế với 93 bài thực hành cấu hình chuẩn hóa.\n"
        "- Chuyển đổi phương thức đào tạo với Mô hình Kép (Dual-Mode): "
        "(1) Chế độ Hướng dẫn (Guide Mode) tích hợp bong bóng chỉ dẫn (Tooltips) bám sát từng bước qua các trang con và bảng báo lỗi chi tiết ('Xem lỗi sai') giúp KTV tự học, sửa lỗi tại chỗ; "
        "(2) Chế độ Thực hành/Sát hạch (Practice Mode) ẩn toàn bộ gợi ý, hiển thị Phiếu yêu cầu thực hành dạng bong bóng nổi để kiểm tra tay nghề độc lập.\n"
        "- Tự động hóa chấm điểm và rút ngắn vòng phản hồi: Cơ chế Smart Auto-Grading đọc trực tiếp DOM đa trang kết hợp Session Rule Cache và thuật toán Auto-Baseline Tracker (phát hiện cả lỗi KTV tự ý sửa nhầm thông số ngoài phạm vi đề bài), trả kết quả Đạt/Chưa đạt kèm bảng đối chiếu chi tiết từng tiêu chí ngay lập tức.\n"
        "- Cô lập phiên đa người dùng (Session Isolation): Mỗi KTV có không gian trạng thái thiết bị độc lập (ktv_client_id / X-KTV-Session-ID), cho phép hàng trăm KTV cùng cấu hình, bấm Save hoặc Reset đồng thời trên 1 cổng dịch vụ mà không ghi đè dữ liệu của nhau.\n\n"
        "3. Cách thức triển khai, Công cụ sử dụng & Đối tượng áp dụng:\n"
        "- Kiến trúc kỹ thuật: Thiết kế Single-Port Multi-Tier (Port 8080) hợp nhất Python Master Dispatcher, 16 mô-đun giả lập thiết bị, PHP 8.2 REST API, Django 5.2 Admin Portal và cơ sở dữ liệu đám mây PostgreSQL (Neon), hỗ trợ triển khai linh hoạt bằng Docker/Nginx hoặc Cloud Render.\n"
        "- Quản trị & Bảo mật: Tích hợp đăng nhập tập trung FPT IAM (Keycloak OAuth2 SSO), phân quyền RBAC 3 vai trò (KTV, ADMIN, DEV), quản lý chương trình học (Curriculum), giao bài theo lớp, đồng bộ danh bạ nhân sự từ Excel (Roster Import) và xuất báo cáo XLSX chuẩn hóa.\n"
        "- Truy cập đa nền tảng: KTV truy cập trực tiếp qua trình duyệt máy tính hoặc qua ứng dụng di động nội bộ MobiX (tối ưu giao diện xoay ngang, cảm ứng iOS/Android và hàng đợi Outbox tự động gửi bù kết quả khi rớt sóng 4G/5G).\n"
        "- Đối tượng áp dụng: KTV lắp đặt - bảo trì, nhân sự hỗ trợ kỹ thuật/SOC (TIN, PNC, CS, SOC/TSOC/PSOC), Giảng viên và Cán bộ quản lý đào tạo tại FTC.\n\n"
        "4. Phạm vi & Trạng thái triển khai (cập nhật đến 17/11/2026):\n"
        "- Trạng thái: ĐÃ TRIỂN KHAI VẬN HÀNH THỰC TẾ trên quy mô toàn hệ thống với 13 vùng/khu vực, 223 đơn vị/chi nhánh (bao gồm khối SOC/TSOC/PSOC), quản lý 7.137 tài khoản và ghi nhận 32.524 phiên làm bài thực tế; đồng thời đã tích hợp luồng hướng dẫn phục vụ sân chơi thi đua tay nghề KTV (Challenge Guide) ngay trên Portal.\n"
        "- Tính năng mở rộng đang thử nghiệm (Beta): Phòng thực hành đấu nối sơ đồ mạng Mesh Topology Lab kiểu Cisco Packet Tracer (ZTE BE12000 + AP BE15000, hiện mở giới hạn cho role DEV) và API kết nối tự động bảng xếp hạng Challenge FTEL 30."
    )

    col_f_objectives = (
        "1. Chuẩn hóa quy trình và nội dung thực hành cấu hình thiết bị trên toàn hệ thống:\n"
        "- Số hóa 100% kịch bản cấu hình cốt lõi (PPPoE, Wi-Fi 6/Wi-Fi 7 MLO, Band Steering, Wi-Fi IoT, DNS, DHCP, Port Forwarding/NAT, EasyMesh, Bandwidth Limit, Bind IP to MAC, Failover/Load Balancing, Policy Routing) trên các dòng thiết bị thực tế của FPT Telecom.\n"
        "- Chỉ số đo lường: Số dòng thiết bị được mô phỏng (mục tiêu >= 15 dòng thiết bị); Số bài thực hành chuẩn hóa trên hệ thống (mục tiêu >= 85 bài lab).\n\n"
        "2. Nâng cao năng lực thực hành độc lập và chất lượng đầu ra của Kỹ thuật viên:\n"
        "- Giúp KTV rèn luyện thao tác lặp lại không giới hạn số lần qua chế độ Hướng dẫn trước khi bước vào sát hạch Thực hành, giảm sai sót cấu hình ngoài phạm vi khi đi hiện trường.\n"
        "- Chỉ số đo lường: Tỷ lệ lượt thực hành Đạt yêu cầu (Pass Rate, mục tiêu >= 75–85%); Tỷ lệ đạt ngay từ lần thực hành đầu tiên (First-try Pass Rate); Tỷ lệ hoàn thành bài tập được giao theo lớp (Assignment Completion Rate); Thời gian hoàn thành trung bình mỗi bài thực hành (duration_sec).\n\n"
        "3. Rút ngắn vòng phản hồi đánh giá và tự động hóa công tác quản trị đào tạo:\n"
        "- Thay thế hoàn toàn việc giảng viên chấm tay từng màn hình bằng cơ chế chấm tự động tức thì (< 1 giây sau khi bấm Nộp bài) và hệ thống báo cáo thời gian thực từ cấp cá nhân (Dashboard KTV) đến cấp Lớp học / Chi nhánh / Vùng (Dashboard Quản trị).\n"
        "- Chỉ số đo lường: Thời gian trả kết quả và chi tiết lỗi cấu hình cho học viên; Tỷ lệ phiên thực hành có đầy đủ dữ liệu thời lượng và log tiêu chí chấm (mục tiêu 100%).\n\n"
        "4. Tối ưu chi phí vận hành phòng lab và sẵn sàng nhân rộng đa đơn vị:\n"
        "- Giảm phụ thuộc vào việc mua sắm/vận chuyển thiết bị vật lý cho từng điểm đào tạo địa phương; tối ưu băng thông và tài nguyên đám mây để phục vụ các đợt sát hạch và thi đua tay nghề quy mô lớn trên toàn quốc.\n"
        "- Chỉ số đo lường: Khả năng chịu tải đồng thời (CCU) và độ trễ phản hồi (ms); Dung lượng băng thông tiêu thụ trên mỗi lượt KTV truy cập."
    )

    col_g_results = (
        "A. KẾT QUẢ THỰC TẾ ĐÃ ĐẠT ĐƯỢC ĐẾN THỜI ĐIỂM HIỆN TẠI (CẬP NHẬT ĐẾN 17/11/2026 – ĐỐI CHIẾU TRỰC TIẾP TỪ DATABASE & MÃ NGUỒN):\n"
        "1. Về sản phẩm & quy mô danh mục đào tạo (Vượt mục tiêu đề ra):\n"
        "- Đã triển khai 16 dòng thiết bị giả lập đang hoạt động (tăng từ 12 thiết bị ở Q3/2026; gồm: ONT AC1000F, ONT AC1000C V2, ONT AX3000CV2, ONT AX3000GZ, ONT AX3000GZ V2, ONT AX3000HV2, ONT AX3000S, ONT AC1000HI, ONT AC1000Z, ONT AX1800GZ, ONT BE1200Z Wi-Fi 7, AP BE1500Z Wi-Fi 7, AP BE6500C, ONT BE6500C, DrayTek Vigor2927, Router MikroTik hEX S) với 93 bài thực hành active trên Portal (tăng từ 79 bài ở Q3/2026; tổng 102 file bài học trong kho mã nguồn).\n"
        "- Đã đồng bộ danh mục tổ chức trên toàn hệ thống với 13 vùng/khu vực (regions) và 223 đơn vị/chi nhánh (org_units) đang hoạt động, bao gồm đầy đủ các Vùng viễn thông và khối SOC/TSOC/PSOC (18 đơn vị hỗ trợ kỹ thuật).\n\n"
        "2. Về quy mô người dùng & số liệu vận hành lũy kế đến ngày 17/11/2026 (Truy vấn trực tiếp từ Database Neon PostgreSQL):\n"
        "- Quy mô nhân sự & lớp học trên hệ thống: Quản lý 7.137 tài khoản trong bảng users (gồm 5.757 KTV đang làm việc và 1.397 người dùng đã trực tiếp đăng nhập hệ thống); 8 lớp đào tạo thực tế đang hoạt động với 396 lượt xếp lớp (class_enrollments) và 9.315 bài tập được giao (lab_assignments), trong đó 5.307 bài giao đã Đạt.\n"
        "- Tổng số phiên làm bài thực tế toàn hệ thống (từ 11/06/2026 đến 17/11/2026): Đạt 32.524 phiên làm bài thực tế (không tính dữ liệu test/mock), bao gồm 24.269 phiên Thực hành (practice) và 8.255 phiên Hướng dẫn (guide) — tăng thêm 12.224 phiên chỉ sau 3 tuần kể từ mốc báo cáo ngày 27/10/2026 (20.300 phiên).\n"
        "- Chỉ số chuẩn hóa trên Dashboard Quản trị (tính riêng trên 16 thiết bị / 93 bài active của khối KTV thuộc diện báo cáo lũy kế đến 17/11/2026): Ghi nhận 15.075 lượt thực hành hợp lệ (14.023 lượt chấm điểm chi tiết v2 + 1.052 lượt đạt lịch sử v1) và 4.546 lượt mở hướng dẫn từ 1.126 KTV tham gia.\n"
        "  + Tỷ lệ phiên thực hành Đạt (Pass Rate): Đạt 76,00% lũy kế toàn kỳ (10.657 / 14.023 lượt thực hành đã chấm đạt 100% tiêu chí).\n"
        "  + Tỷ lệ đạt ngay lần đầu (First-try Pass Rate): Đạt 63,12% lũy kế toàn kỳ.\n"
        "  + Tiến độ hoàn thành cặp KTV–bài được giao (Completion Rate): Đạt 68,15% lũy kế (4.864 / 7.137 cặp KTV–bài đã hoàn thành Đạt; nhiều học viên mới được giao bài bổ sung trong tháng 11 đang tiếp tục thực hiện).\n"
        "  + Thời gian hoàn thành trung bình: 72 giây (01 phút 12 giây) / bài thực hành, với 100% (14.023/14.023) phiên có dữ liệu thời lượng đầy đủ.\n\n"
        "3. Sự bứt phá mạnh mẽ qua các giai đoạn (So sánh Q3/2026 – Tháng 10/2026 – Tháng 11/2026 đến 17/11/2026):\n"
        "- Quý 3/2026 (01/07 – 30/09/2026): 3.439 lượt thực hành + 2.108 lượt hướng dẫn từ 360 KTV; tỷ lệ phiên Đạt 77,51% (1.851/2.388 lượt chấm v2); đạt lần đầu 66,99%; hoàn thành bài giao 75,15% (1.524/2.028); thời gian TB 64 giây. (Riêng nhóm lớp chuẩn hóa tại báo cáo snapshot 28/09/2026 với 48 KTV đạt 81,1% tỷ lệ phiên Đạt và 92,51% hoàn thành bài giao).\n"
        "- Tháng 10/2026: 3.768 lượt thực hành + 914 lượt hướng dẫn từ 195 KTV; 2.639 lượt Đạt (tỷ lệ phiên Đạt 70,04%, đạt lần đầu 61,65%); tỷ lệ hoàn thành bài giao trong tháng đạt 84,54% (3.236/3.828); thời gian TB 85 giây.\n"
        "- Tháng 11/2026 (chỉ trong 17 ngày đầu tháng, 01/11 – 17/11/2026): Tăng trưởng bùng nổ với 7.867 lượt thực hành (gấp 2,09 lần cả tháng 10) + 1.524 lượt hướng dẫn; thu hút 611 KTV tham gia (gấp 3,13 lần tháng 10); đạt 6.167 lượt Đạt — kéo tỷ lệ phiên Đạt tăng vọt lên 78,39% (+8,35 điểm phần trăm so với tháng 10), tỷ lệ đạt lần đầu tăng lên 63,12%, và thời gian cấu hình trung bình rút ngắn từ 85 giây (tháng 10) xuống còn 68 giây (nhanh hơn 20%).\n"
        "- Lũy kế Quý 4/2026 đến 17/11/2026 (48 ngày): Đạt 11.635 lượt thực hành + 2.438 lượt hướng dẫn từ 782 KTV (8.806 lượt Đạt – 75,69%), gấp 3,38 lần tổng lượt thực hành của cả Quý 3/2026.\n"
        "- Các dòng thiết bị được thực hành nhiều nhất đến 17/11/2026: ONT AX3000HV2 (6.808 lượt thực hành / 2.807 lượt hướng dẫn), ONT AC1000F (4.578 / 1.998), ONT AX3000CV2 (3.076 / 1.703), ONT AX3000GZ V2 (1.182 / 380), ONT AX3000GZ (587 / 353), ONT AC1000HI (491 / 132), DrayTek Vigor2927 (411 / 364), ONT AX3000S (342 / 196), Router MikroTik (283 / 168), ONT BE1200Z Wi-Fi 7 (277 / 60).\n\n"
        "4. Về hiệu năng kỹ thuật & tối ưu hạ tầng:\n"
        "- Nén Gzip + Cache tĩnh immutable và tích hợp Cloudflare CDN giúp giảm dung lượng tải mỗi lượt KTV từ ~25 MB xuống dưới 0,5 MB (tiết kiệm ~98% băng thông outbound); cơ chế db_guardian tự động dọn dẹp phiên hết hạn giúp dung lượng DB tại ngày 17/11/2026 chỉ chiếm 117,42 MB / 512 MB (~22,9% hạn mức miễn phí).\n"
        "- Kiểm thử chịu tải mô phỏng (simulate_1000_ktv.py): Xử lý thành công 100% yêu cầu với 1.000 KTV thao tác đồng thời, độ trễ phản hồi trung bình 188,6 ms, cô lập phiên tuyệt đối.\n"
        "[CẦN XÁC NHẬN: Nếu đơn vị có số liệu quy đổi chi phí tiết kiệm mua sắm thiết bị vật lý/chi phí tổ chức phòng lab bằng tiền (VNĐ), vui lòng bổ sung kèm bảng tính của FTC].\n\n"
        "B. KẾT QUẢ KỲ VỌNG TRONG GIAI ĐOẠN TIẾP THEO (LỘ TRÌNH MỞ RỘNG):\n"
        "- Duy trì tỷ lệ phiên thực hành Đạt toàn hệ thống >= 80–85% và hoàn thành > 90% bài giao cho các khóa đào tạo cuối Quý 4/2026 và năm 2027.\n"
        "- Đưa từ nhánh Beta (DEV) ra vận hành chính thức Phòng thực hành đấu nối sơ đồ mạng Mesh Topology Lab (mesh-lab.html) và hoàn tất kết nối API tự động cho sân chơi Challenge FTEL 30.\n"
        "- Mở rộng mô hình 'Phòng Lab số' sang giả lập cấu hình FPT Camera, đầu ghi Cloud, FPT Play Box và công cụ tra cứu NOC trên cùng kiến trúc Monorepo Dispatcher."
    )

    col_h_authors = (
        "[CẦN BỔ SUNG: Ghi rõ Họ tên & Email chính thức của Nhóm tác giả theo quy định BTC]\n"
        "- Trưởng nhóm: [CẦN BỔ SUNG: Họ và tên – Email @fpt.com / @fpt.net]\n"
        "- Thành viên nhóm: [CẦN BỔ SUNG: Họ và tên các thành viên – Email @fpt.com / @fpt.net]\n"
        "(Ghi chú từ tài liệu kho mã nguồn: Đơn vị thực hiện là Team Kỹ thuật FTC – Trung tâm Đào tạo FPT Telecom; "
        "tài liệu URD ghi mã tác giả HuyNN13 – cần chủ sở hữu xác nhận danh sách đăng ký chính thức)."
    )

    col_i_links = (
        "[CẦN BỔ SUNG: Đính kèm link Google Drive / URL hệ thống Production & Video Demo chính thức]\n"
        "- Link truy cập hệ thống FTC Simulator (Portal & Dashboard): [CẦN BỔ SUNG URL chính thức]\n"
        "- Link thư mục tài liệu đặc tả (URD v2.0, SYS Specification, Báo cáo Q3/2026 & Số liệu 17/11/2026, Video Demo): [CẦN BỔ SUNG Link Google Drive/SharePoint]\n"
        "- Link kho mã nguồn (ghi nhận trong file đặc tả SYS): https://github.com/thienbao2507/FTC-VirtualDevices\n"
        "(*) LƯU Ý BẮT BUỘC TỪ BTC: Vui lòng phân quyền xem/truy cập toàn bộ tài liệu & link minh chứng tới Haittm3@fpt.com và HuongVTT19@fpt.com trước khi nộp."
    )

    return {
        "A4": col_a_stt,
        "B4": col_b_cttv,
        "C4": col_c_dept,
        "D4": col_d_title,
        "E4": col_e_description,
        "F4": col_f_objectives,
        "G4": col_g_results,
        "H4": col_h_authors,
        "I4": col_i_links,
    }


def main() -> None:
    if not os.path.exists(TEMPLATE_PATH):
        raise FileNotFoundError(f"Không tìm thấy file mẫu tại: {TEMPLATE_PATH}")

    wb = openpyxl.load_workbook(TEMPLATE_PATH)
    if "Template" not in wb.sheetnames or "Hướng dẫn nhập" not in wb.sheetnames:
        raise RuntimeError(f"Workbook thiếu sheet bắt buộc: {wb.sheetnames}")

    ws = wb["Template"]
    row_data = build_submission_row()

    thin_side = Side(style="thin", color="D9D9D9")
    cell_border = Border(left=thin_side, right=thin_side, top=thin_side, bottom=thin_side)
    body_font = Font(name="Arial", size=10, bold=False)
    title_font = Font(name="Arial", size=10, bold=True)

    for coord, value in row_data.items():
        cell = ws[coord]
        cell.value = value
        col_letter = coord[0]
        cell.font = title_font if col_letter == "D" else body_font
        cell.border = cell_border
        cell.alignment = Alignment(
            horizontal="center" if col_letter == "A" else "left",
            vertical="top",
            wrap_text=True,
        )

    # Mở rộng hợp lý độ rộng các cột nội dung dài và chiều cao dòng 4 để không bị che khuất chữ (no text clipped)
    recommended_widths = {
        "A": 8.0,
        "B": 18.0,
        "C": 28.0,
        "D": 34.0,
        "E": 68.0,
        "F": 54.0,
        "G": 74.0,
        "H": 36.0,
        "I": 48.0,
    }
    for col_letter, width in recommended_widths.items():
        current_width = ws.column_dimensions[col_letter].width or 0
        if width > current_width:
            ws.column_dimensions[col_letter].width = width

    # Đặt chiều cao dòng 4 đủ rộng để hiển thị toàn bộ nội dung nhiều đoạn của cột E và G
    ws.row_dimensions[4].height = 680

    fallback_path = os.path.join(BASE_DIR, "FCU_2026_FTC_Simulator_Ho_so_Cap_nhat_17_11_2026.xlsx")
    try:
        wb.save(OUTPUT_PATH)
        print(f"Đã cập nhật thành công hồ sơ Excel tại: {OUTPUT_PATH}")
    except PermissionError:
        wb.save(fallback_path)
        print(
            f"Lưu ý: File {OUTPUT_PATH} đang được mở trong Excel nên bị khóa ghi. "
            f"Đã lưu bản cập nhật mới nhất tại: {fallback_path}"
        )


if __name__ == "__main__":
    main()
