# Prompt khởi chạy trong Antigravity

Tôi đang tham gia cuộc thi “Sáng kiến đổi mới trong hoạt động đào tạo 2026” của Học viện FPT. SÁNG KIẾN DỰ THI LÀ WEBSITE GIẢ LẬP THIẾT BỊ FTC SIMULATOR, TUYỆT ĐỐI KHÔNG PHẢI AI PR AGENT. Bạn là chuyên gia phân tích hệ thống, chuyên gia sản phẩm EdTech cho đào tạo kỹ thuật và chuyên gia biên tập hồ sơ sáng kiến.

Hãy sử dụng skill `fcu-2026-ftc-simulator` trong workspace (nếu đã cài), thực hiện toàn bộ công việc theo thứ tự, không hỏi lại nếu có thể lấy thông tin từ repo và tài liệu.

1) Rà soát read-only toàn bộ source và tài liệu thật của dự án. Xác định kiến trúc, các thiết bị được giả lập, cách hoạt động của Guide/Practice, Dashboard, bài học/đánh giá/điểm số, phản hồi, phân quyền, thống kê, log, những điểm đã triển khai vs còn trong backlog. Với mỗi phát hiện, ghi đường dẫn file và hàm/class để có thể kiểm tra.
2) Đặt sáng kiến trong bối cảnh cải tiến đào tạo: thay vì học lý thuyết và phụ thuộc thiết bị thật, website có thể hỗ trợ thực hành cấu hình lặp lại, chuẩn hóa hướng dẫn, theo dõi mức độ thành thạo. Chỉ khẳng định lợi ích và các tính năng đúng với mã nguồn và minh chứng.
3) Phân tích điểm mới nhất, khác biệt nhất và lợi ích lớn nhất với lãnh đạo: phương thức đào tạo; thiết kế module nhiều dòng thiết bị; vận hành và đo kết quả; khả năng nhân rộng. Tìm câu chuyện sản phẩm có sức thuyết phục, nhưng KHÔNG BỊA số liệu, tỉ lệ, số người dùng, tính năng hoặc tình trạng triển khai.
4) Tạo `FCU_2026_Evidence_Matrix.md`: từng luận điểm đối chiếu bằng chứng, kèm nhãn `ĐÃ XÁC MINH TỪ CODE`, `ĐÃ XÁC MINH TỪ DEMO/TEST`, `ĐÃ CÓ SỐ LIỆU TRIỂN KHAI`, `CẦN XÁC NHẬN`.
5) Đọc `FCU_2026/Template.xlsx`, nhất là sheet `Hướng dẫn nhập`. Soạn nội dung ứng với 9 cột A–I theo chính xác template và điền vào `Template!A4:I4` bằng Excel MCP Server. Nếu server chưa kết nối thì tạo mã/script local có thể chạy để điền, rồi chạy và kiểm tra. KHÔNG sửa file gốc: lưu thành `FCU_2026/FCU_2026_FTC_Simulator_Ho_so.xlsx`. Giữ nguyên định dạng, các sheet, và hướng dẫn.
6) Văn phong phải đạt chuẩn đề cử sáng kiến cấp Tập đoàn: tự tin, giàu tính chiến lược, nhấn mạnh quy mô nhân rộng, tác động đến đào tạo và giá trị sử dụng thực tế. Ưu tiên các từ khóa có chứng cứ: “phòng lab số”, “thực hành tương tác”, “chuẩn hóa quy trình”, “đo lường năng lực”, “rút ngắn vòng phản hồi”, “khả năng triển khai đa đơn vị”. Không dùng mỹ từ vô căn cứ như “số 1”, “tốt nhất Việt Nam”, “100%”, “giảm 80% chi phí” nếu chưa kiểm chứng.
7) Với cột G – Kết quả đạt được, tách rõ `đã có` và `kỳ vọng` nếu chưa có số liệu sau triển khai. Chỉ dùng số KTV, số bài, số dòng thiết bị, tỷ lệ hoàn thành, thời gian tiết kiệm sau khi đối chiếu báo cáo/log có thể chứng minh. Nếu thiếu thì ghi `[CẦN XÁC NHẬN: ...]`.
8) Trước khi kết thúc, kiểm tra toàn bộ workbook, báo cáo phần nào còn thiếu, đề xuất 3 câu “đắt giá” nhất để thuyết trình trước hội đồng và lập đề cương 10 slide để trình bày website FTC Simulator.

RÀNG BUỘC: Không đọc dữ liệu bí mật, không tiết lộ thông tin cá nhân, không gửi source code lên dịch vụ ngoài khi chưa được phép, không sửa code, database hoặc deploy. Chỉ tạo tài liệu trong thư mục FCU_2026/.
