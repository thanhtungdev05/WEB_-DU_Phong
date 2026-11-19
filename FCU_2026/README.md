# FTC Simulator – FCU 2026 – Antigravity Starter Kit

1. Mở thư mục SOURCE GỐC của FTC Simulator trong Antigravity IDE.
2. Tạo thư mục `FCU_2026` trong root, đặt bản gốc `Template.xlsx` vào đó.
3. Chép thư mục `.agents/skills/fcu-2026-ftc-simulator` trong kit vào `.agents/skills/` của workspace. Antigravity hỗ trợ skill theo workspace.
4. Để điền Excel tự động, cài `uv` trên Windows với `winget install --id=astral-sh.uv -e`; kiểm tra `uvx --version`.
5. Trong Antigravity: Agent panel → `...` → MCP Servers → Manage MCP Servers → View raw config. Thêm JSON config từ `mcp_config.example.json`, thay `D:/FTC-Simulator/FCU_2026` bằng ĐƯỜNG DẪN THẬT tới thư mục `FCU_2026` trên máy của bạn. Giữ lại các cấu hình MCP khác đã có, nếu có. Sau đó refresh MCP Servers.
6. Mở `PROMPT_ANTIGRAVITY.md`, copy toàn bộ prompt vào Agent chat. Tùy chọn: dùng `/goal` trước yêu cầu dài.
7. Xem và duyệt Evidence Matrix → mở file Excel do AI tạo bằng Excel/LibreOffice → điền dữ liệu cá nhân và link minh chứng còn thiếu → kiểm duyệt nội bộ.

## Nguyên tắc quan trọng
- Sáng kiến là chính website FTC Simulator, không phải AI Agent.
- Không “nổ” số liệu thiếu bằng chứng. Tập trung mô tả công nghệ và giá trị đào tạo một cách mạnh mẽ.
- Chỉ dùng bản copy template, không ghi đè bản gốc.
- Không cho phép upload code/dữ liệu nội bộ lên công cụ bên ngoài nếu chưa được phê duyệt.

Nguồn kỹ thuật: https://antigravity.google/docs/mcp?tab=ide ; https://github.com/haris-musa/excel-mcp-server ; https://codelabs.developers.google.com/getting-started-agy-ide
