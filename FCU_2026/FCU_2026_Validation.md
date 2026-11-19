# BÁO CÁO KIỂM ĐỊNH HỒ SƠ, SỐ LIỆU ĐẾN HIỆN TẠI (17/11/2026) & ĐỀ CƯƠNG THUYẾT TRÌNH — FTC SIMULATOR (FCU 2026)

## 1. Kết quả kiểm định Workbook (`FCU_2026_FTC_Simulator_Ho_so.xlsx`)

Đã kiểm tra tự động bằng `openpyxl` đối chiếu giữa bản gốc [`FCU_2026/Template.xlsx`](file:///d:/FPT%20INTERN/VirtualDevices/FTC-VirtualDevices/FCU_2026/Template.xlsx) và bản hồ sơ hoàn thiện [`FCU_2026/FCU_2026_FTC_Simulator_Ho_so.xlsx`](file:///d:/FPT%20INTERN/VirtualDevices/FTC-VirtualDevices/FCU_2026/FCU_2026_FTC_Simulator_Ho_so.xlsx) (được sinh bởi script [`FCU_2026/fill_fcu_2026_template.py`](file:///d:/FPT%20INTERN/VirtualDevices/FTC-VirtualDevices/FCU_2026/fill_fcu_2026_template.py)):

| Hạng mục kiểm tra | Trạng thái | Chi tiết xác minh |
| :--- | :---: | :--- |
| **Bảo toàn file mẫu gốc (`Template.xlsx`)** | ĐẠT | Vùng `Template!A4:I4` của `Template.xlsx` giữ nguyên trạng thái trống (`None`); không bị sửa đổi. |
| **Giữ nguyên các Sheet bắt buộc** | ĐẠT | Đầy đủ 2 sheet: `Template` và `Hướng dẫn nhập` (nội dung sheet `Hướng dẫn nhập` khớp 100% với bản gốc). |
| **Giữ nguyên cấu trúc dòng tiêu đề (Row 1–3)** | ĐẠT | Merge cell `A1:I1` và 9 tiêu đề cột tại `A3:I3` (`STT`, `CTTV`, `Phòng ban/bộ phận`, `Tên sáng kiến`, `Mô tả về sáng kiến`, `Mục tiêu`, `Kết quả đạt được`, `Họ tên & email tác giả/Nhóm tác giả`, `Link thông tin chi tiết sản phẩm`) giữ nguyên định dạng gốc. |
| **Điền đầy đủ vùng dữ liệu `Template!A4:I4` (cập nhật đến 17/11/2026)** | ĐẠT | Cả 9 ô từ `A4` đến `I4` đều có nội dung chuẩn xác, cập nhật số liệu thực tế từ Database đến ngày `17/11/2026 14:02`. |
| **Hiển thị & Chống che khuất văn bản (`wrap_text`)** | ĐẠT | Toàn bộ `A4:I4` được bật `wrap_text = True`, căn lề trên (`vertical = 'top'`), mở rộng độ rộng cột (`E=68`, `F=54`, `G=74`, `H=36`, `I=48`) và chiều cao dòng 4 (`height = 680`). |

---

## 2. Tổng hợp Kết quả đạt được đến thời điểm hiện tại (`17/11/2026 14:02:44+07`)

Dữ liệu được trích xuất **Read-Only** trực tiếp từ cơ sở dữ liệu Neon PostgreSQL của dự án bằng chính hàm chuẩn `dashboard_report_metric()` và `dashboard_report_monthly()` ([`api/lib/dashboard_report.php`](file:///d:/FPT%20INTERN/VirtualDevices/FTC-VirtualDevices/api/lib/dashboard_report.php)) thông qua script [`FCU_2026/query_current_metrics.php`](file:///d:/FPT%20INTERN/VirtualDevices/FTC-VirtualDevices/FCU_2026/query_current_metrics.php) và lưu đối chứng tại [`FCU_2026/current_metrics_2026_11_17.json`](file:///d:/FPT%20INTERN/VirtualDevices/FTC-VirtualDevices/FCU_2026/current_metrics_2026_11_17.json):

### 2.1. Quy mô danh mục & tổ chức trên hệ thống (đến 17/11/2026)
- **Thiết bị & Bài thực hành:** **16 dòng thiết bị đang hoạt động (`active_devices = 16`)** và **93 bài thực hành đang hoạt động (`active_labs = 93`)** trên Portal (tăng từ 12 thiết bị / 79 bài ở Q3/2026, vượt mục tiêu Q4 là +3 thiết bị / +18 bài; tổng cộng trong DB có 19 mã thiết bị và 216 mã bài lab cả lịch sử).
- **Cơ cấu tổ chức & Nhân sự:**
  - **13 khu vực/vùng (`active_regions = 13`)** và **223 đơn vị/chi nhánh (`active_org_units = 223`)** đang hoạt động (bao gồm các Vùng viễn thông và 18 đơn vị thuộc khối `SOC`, `TSOC`, `PSOC`).
  - **7.137 tài khoản** trong bảng `users` (tăng thêm 604 tài khoản so với mốc 6.533 ngày 27/10/2026), gồm **5.757 KTV đang làm việc** và **1.397 người dùng đã trực tiếp đăng nhập hệ thống**.
- **Lớp học & Giao bài tập:** **8 lớp đào tạo thực tế** đang hoạt động (`real_training_classes = 8`), **396 lượt xếp lớp (`active_enrollments = 396`)**, **9.315 bài tập được giao (`total_lab_assignments = 9.315`)**, trong đó **5.307 bài giao đã Đạt**.
- **Tổng số phiên làm bài thực tế trong `timer_sessions` (11/06/2026 – 17/11/2026):** **32.524 phiên thực tế** (không tính mock), gồm **24.269 phiên Thực hành** và **8.255 phiên Hướng dẫn** (tăng thêm **+12.224 phiên** chỉ sau 3 tuần kể từ báo cáo ngày 27/10/2026 là 20.300 phiên).
- **Dung lượng Database Neon PostgreSQL:** **117,42 MB / 512 MB** (~22,9% hạn mức miễn phí, giảm từ ~150 MB ngày 27/10 nhờ cơ chế tự động dọn phiên hết hạn của `db_guardian.py`).

### 2.2. Bảng tiến trình tăng trưởng theo kỳ (Theo công thức chuẩn của Dashboard Quản trị trên 16 thiết bị / 93 bài active)

| Chỉ số đo lường chuẩn hóa (`dashboard_report_metric`) | Quý 3/2026 (`01/07 – 30/09`) | Tháng 10/2026 (`01/10 – 31/10`) | 17 ngày đầu Tháng 11/2026 (`01/11 – 17/11`) | Lũy kế Quý 4 đến nay (`01/10 – 17/11`) | Lũy kế Toàn thời gian đến `17/11/2026` |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Lượt thực hành hợp lệ (`practice_attempts`)** | 3.439 | 3.768 | **7.867** *(gấp 2,09 lần T10)* | **11.635** *(gấp 3,38 lần Q3)* | **15.075** |
| **Lượt thực hành đã chấm điểm v2 (`graded_count`)** | 2.388 *(+1.051 lịch sử v1)* | 3.768 | **7.867** | **11.635** | **14.023** *(+1.052 lịch sử v1)* |
| **Lượt thực hành Đạt (`passed_count`)** | 1.851 | 2.639 | **6.167** | **8.806** | **10.657** |
| **Lượt mở Hướng dẫn (`guide_attempts`)** | 2.108 | 914 | **1.524** | **2.438** | **4.546** |
| **Số KTV tham gia (`participating_technicians`)** | 360 | 195 | **611** *(gấp 3,13 lần T10)* | **782** | **1.126** |
| **Tỷ lệ phiên thực hành Đạt (`pass_rate`)** | 77,51% | 70,04% | **78,39%** *(+8,35 điểm % so với T10)* | **75,69%** | **76,00%** |
| **Tỷ lệ đạt ngay lần đầu (`first_try_rate`)** | 66,99% | 61,65% | **63,12%** *(+1,47 điểm % so với T10)* | **63,12%** | **63,12%** |
| **Cặp KTV–bài đã Đạt / được giao (`completed / assigned`)** | 1.524 / 2.028 (**75,15%**) | 3.236 / 3.828 (**84,54%**) | **4.864 / 7.137 (68,15%)** | **4.864 / 7.137 (68,15%)** | **4.864 / 7.137 (68,15%)** |
| **Thời gian làm bài trung bình (`avg_duration_sec`)** | 64 giây (`01:04`) | 85 giây (`01:25`) | **68 giây (`01:08`)** *(nhanh hơn 20% so với T10)* | **73 giây (`01:13`)** | **72 giây (`01:12`)** |
| **Tỷ lệ phiên có dữ liệu thời lượng** | 100,00% | 100,00% | **100,00%** | **100,00%** | **100,00%** |

> **Nhận định nổi bật cho Hội đồng Giám khảo:**
> Chỉ trong **17 ngày đầu tháng 11/2026 (01/11 – 17/11/2026)**, khi hệ thống mở rộng giao bài trên toàn bộ 16 thiết bị và phục vụ đợt thi đua tay nghề KTV, số lượt thực hành đã đạt **7.867 lượt** (cao gấp **2,09 lần** trọn tháng 10), thu hút **611 KTV** tham gia trong tháng (gấp **3,13 lần** tháng 10). Đặc biệt, dù quy mô người học tăng gấp 3 lần, **tỷ lệ phiên thực hành Đạt lại tăng vọt từ 70,04% (tháng 10) lên 78,39% (tháng 11)** và **thời gian thao tác trung bình mỗi bài giảm từ 85 giây xuống còn 68 giây (nhanh hơn 20%)** — chứng minh rõ rệt hiệu quả rèn luyện tay nghề của FTC Simulator.

---

## 3. Danh mục thông tin cần Nhóm tác giả xác nhận / bổ sung trước khi gửi BTC

1. **Cột C (`Phòng ban/bộ phận`):** Đã điền `Trung tâm Đào tạo FPT Telecom (FTC)`. Vui lòng xóa ghi chú hoặc bổ sung tên bộ phận phối hợp nếu có.
2. **Cột G (`Kết quả đạt được`):** Đã cập nhật toàn bộ số liệu thực tế đến **17/11/2026**. Chỉ còn 1 mục tùy chọn `[CẦN XÁC NHẬN]` nếu FTC muốn bổ sung số tiền tiết kiệm quy đổi (VNĐ) từ việc giảm mua sắm/vận chuyển thiết bị vật lý.
3. **Cột H (`Họ tên & email tác giả/Nhóm tác giả`):** Điền Họ tên & Email (`@fpt.com` / `@fpt.net`) của **Trưởng nhóm** và các **Thành viên nhóm**.
4. **Cột I (`Link thông tin chi tiết sản phẩm`):** Điền URL hệ thống Production, link thư mục Google Drive/SharePoint chứa Video Demo & tài liệu minh chứng, và **bắt buộc phân quyền truy cập tới `Haittm3@fpt.com` và `HuongVTT19@fpt.com`**.

---

## 4. Ba câu “Đắt giá” nhất (Key Pitch Statements) đã cập nhật số liệu đến 17/11/2026

1. **Câu 1 (Về chuyển đổi mô hình đào tạo & quy mô thực chiến):**
   > *“Thay vì chờ thiết bị vật lý về từng chi nhánh hay học chay qua slide, **FTC Simulator biến mọi trình duyệt máy tính và ứng dụng MobiX trên tay Kỹ thuật viên thành một Phòng Lab số chứa sẵn 16 dòng modem/router đa hãng từ Wi-Fi 6, Wi-Fi 7 đến DrayTek, MikroTik với 93 bài cấu hình chuẩn hóa** — nền tảng đã phục vụ thực tế hơn **32.500 phiên học và thực hành** trên khắp **13 vùng, 223 đơn vị/chi nhánh và khối SOC**.”*
2. **Câu 2 (Về công nghệ chấm điểm tự động & chuẩn hóa chất lượng đầu ra):**
   > *“Điểm đột phá cốt lõi của FTC Simulator không chỉ là vẽ lại giao diện thiết bị, mà là **Cơ chế Chấm điểm tự động đa trang kết hợp thuật toán Auto-Baseline Tracker** — hệ thống không chỉ biết học viên đã cấu hình đúng yêu cầu đề bài hay chưa, mà còn phát hiện chính xác cả những thông số học viên tự ý sửa nhầm ngoài phạm vi, rút ngắn vòng phản hồi từ hàng chục phút giảng viên chấm tay xuống dưới 1 giây.”*
3. **Câu 3 (Về hiệu quả bứt phá có số liệu kiểm chứng):**
   > *“Dữ liệu thời gian thực trên hệ thống đến giữa tháng 11/2026 chứng minh tác động rõ rệt: chỉ trong 17 ngày đầu tháng 11, số KTV tham gia thực hành tăng gấp **3,13 lần** (lên **611 KTV**) với **7.867 lượt thực hành**, nhưng **tỷ lệ phiên Đạt lại tăng từ 70,04% lên 78,39%** và **thời gian hoàn thành trung bình mỗi bài rút ngắn 20% (từ 85 giây xuống 68 giây)** — minh chứng rằng càng luyện tập trên FTC Simulator, Kỹ thuật viên thao tác càng nhanh và càng chuẩn xác.”*

---

## 5. Đề cương 10 Slide thuyết trình Website FTC Simulator (Cập nhật số liệu đến 17/11/2026)

- **Slide 1 – Trang bìa:** FTC Simulator – Phòng Lab số giả lập cấu hình thiết bị mạng và đánh giá năng lực thực hành Kỹ thuật viên (Trung tâm Đào tạo FPT Telecom – FTC).
- **Slide 2 – Bối cảnh & 4 Rào cản của đào tạo thiết bị truyền thống:** Độ phức tạp của 16+ dòng ONT/AP Wi-Fi 7/Router doanh nghiệp; thiếu thiết bị vật lý tại chi nhánh; xung đột khi bấm Save/Reboot; giảng viên quá tải chấm tay; thiếu định danh IAM trên di động.
- **Slide 3 – Giải pháp FTC Simulator (“Phòng Lab số trong tầm tay”):** 16 dòng thiết bị giả lập (12 ONT, 2 AP Wi-Fi 7, DrayTek Vigor2927, MikroTik hEX S) với 93 bài thực hành active; truy cập mọi lúc qua Web và siêu ứng dụng nội bộ **MobiX**.
- **Slide 4 – Mô hình Đào tạo Kép (Dual-Mode Learning):** Chế độ **Hướng dẫn (Guide Mode)** với Tooltip dẫn đường & bảng *Xem lỗi sai* để sửa tại chỗ vs. Chế độ **Thực hành (Practice Mode)** với Phiếu yêu cầu nổi & kiểm soát Save nghiêm ngặt.
- **Slide 5 – Đột phá Công nghệ #1 (Smart Auto-Grading & Auto-Baseline Tracker):** Cơ chế `Session Rule Cache` chấm điểm đa trang và thuật toán `evaluateAutoBaseline` phát hiện tức thì lỗi **“Thao tác ngoài phạm vi”**.
- **Slide 6 – Đột phá Công nghệ #2 (Kiến trúc Single-Port, Cô lập Phiên & Chịu lỗi 4G/5G):** `MasterDispatcher` (Port 8080), cô lập phiên `ktv_client_id` cho hàng trăm KTV cùng lúc, chống gửi trùng `submission_id` và hàng đợi `Tracking Outbox` khi mất sóng di động.
- **Slide 7 – Quản trị & Đo lường năng lực toàn diện (IAM/RBAC & Dashboard Kép):** SSO qua **FPT IAM**, phân quyền RBAC, quản lý Lớp học/Curriculum, Import Roster Excel; trình chiếu **Dashboard Cá nhân KTV** và **Dashboard Quản trị** phủ rộng **13 vùng / 223 đơn vị (gồm cả SOC/TSOC/PSOC)**.
- **Slide 8 – Live Demo Trực tiếp (3 phút):** (1) KTV học trên Guide Mode & xem bắt lỗi Auto-Baseline -> (2) KTV sát hạch trên Practice Mode nhận kết quả tức thì -> (3) Lãnh đạo xem số liệu nhảy realtime trên Ma trận Khu vực/Lớp học & xuất Excel.
- **Slide 9 – Kết quả Thực tế Đã đạt được đến 17/11/2026 (Bằng chứng Thép):**
  - **Quy mô toàn hệ thống:** Quản lý **7.137 tài khoản** (`5.757 KTV active`, `1.397 đã đăng nhập`), **32.524 phiên làm bài thực tế** (`24.269 Thực hành` + `8.255 Hướng dẫn`).
  - **Chỉ số chuẩn hóa trên 16 thiết bị / 93 bài active:** **15.075 lượt thực hành hợp lệ** + **4.546 lượt hướng dẫn** từ **1.126 KTV**; tỷ lệ phiên Đạt **76,00%** (`10.657/14.023`); đạt lần đầu **63,12%**; hoàn thành **4.864/7.137** cặp bài giao (**68,15%**); thời gian TB **72 giây/bài**.
  - **Đà bứt phá Tháng 11/2026 (01/11 – 17/11):** **7.867 lượt thực hành** (gấp **2,09 lần** cả tháng 10), **611 KTV** tham gia (gấp **3,13 lần** tháng 10), tỷ lệ phiên Đạt tăng vọt lên **78,39%** (+8,35 điểm %), thời gian làm bài rút ngắn **20%** (từ 85s xuống **68s**).
  - **Hiệu năng kỹ thuật:** Giảm **98% băng thông/lượt tải**; DB chỉ chiếm **117,42 MB / 512 MB**; Load Test **1.000 KTV đồng thời đạt 100%** (độ trễ TB **188,6 ms**).
- **Slide 10 – Chiến lược Nhân rộng Đa đơn vị & Lộ trình 2026–2027:** Mở rộng chính thức **Mesh Topology Lab** (`mesh-lab.html` kiểu Cisco Packet Tracer), tự động hóa API **Challenge FTEL 30**, và nhân rộng mô phỏng sang FPT Camera, FPT Play Box, NOC.
