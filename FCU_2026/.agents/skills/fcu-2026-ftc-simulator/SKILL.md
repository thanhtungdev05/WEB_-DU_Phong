---
name: fcu-2026-ftc-simulator
description: Audit the FTC Simulator website repository, extract verified functionality and training impact, then draft and fill the FPT FCU 2026 innovation submission Excel template with persuasive, evidence-based Vietnamese copy. Use when preparing FCU 2026 innovation application, product evidence, or presentation.
---

# FCU 2026: FTC Simulator innovation submission

## MANDATORY POSITIONING
- The innovation being submitted is **FTC Simulator: web-based network device simulation and practical training/evaluation platform**. **It is NOT an AI marketing/PR agent**. AI is only a tool to review the repository and help write the submission.
- The target is an impressive, rigorous competition submission with demonstrable, concrete differentiation.
- Draft in polished Vietnamese, emphasize transformation of technical training, consistency of guides, hands-on practice, quality measurement, and scalability **only insofar as evidenced**.

## WORKFLOW
1. First inspect `Template.xlsx`, including the `Template` and `Hướng dẫn nhập` worksheets. Data starts on `Template!A4:I4`. Keep both sheets intact.
2. Inventory the repository **read-only**: README, docs, Django urls/views/models, frontend templates/components/JS, simulator device code, Guide/Practice modes, Dashboard, assessment/ranking/logs, migrations, tests, Git history (if available). Avoid `node_modules`, `venv`, build outputs, `.git` object bodies, and duplicate vendored code.
3. Produce `FCU_2026_Evidence_Matrix.md` with columns: claim, feature/value, evidence path + function/class/line, verification level, qualification, recommended use in submission. Use explicit status labels: VERIFIED IN SOURCE; VERIFIED IN TEST/SCREEN; LIVE/IMPACT CONFIRMED BY OWNER; PROPOSED/NOT YET VERIFIED. Source code alone does not prove production deployment, usage, or effectiveness.
4. Extract competitive differentiation as an integrated story: device configuration simulation accessible via browser; guided walkthroughs vs independent practice; progressive evaluation or feedback if implemented; cross-device modularity; dashboard/analytics if implemented; training standardization and reach. Do NOT assert any feature merely because it appears in this list: check code and docs.
5. Draft two to three striking titles and choose the best truthful one. Examples to adapt: `FTC Simulator – Số hóa phòng lab đào tạo kỹ thuật viên bằng nền tảng giả lập cấu hình thiết bị mạng`; `FTC Simulator: Từ đào tạo lý thuyết đến thực hành cấu hình thiết bị trên một nền tảng số`.
6. Fill exactly the FCU columns:
   A STT; B CTTV; C Phòng ban/bộ phận; D Tên sáng kiến; E Mô tả về sáng kiến [context/problem; novel solution; implementation/tools and learners; scope/status]; F Mục tiêu [measurable KPIs]; G Kết quả đạt được [verified results only, separation of expectation]; H Họ tên & email tác giả/Nhóm tác giả; I Link thông tin chi tiết sản phẩm.
   Never invent B/C/H/I or numeric claims. Use `[CẦN BỔ SUNG]` when unknown, not realistic-looking fabrications.
7. Use Excel MCP server if configured (or a local spreadsheet editing tool) to save a **new** workbook `FCU_2026_FTC_Simulator_Ho_so.xlsx`, retaining both sheets and original styling. Never overwrite `Template.xlsx`.
8. Check that the Excel opens, sheets and header row remain unchanged, contents are in A4:I4, no text clipped, and the instructions sheet remains. Produce an accompanying `FCU_2026_Validation.md` summarizing evidence, open questions, and unverified claims.
9. Offer a 10-slide oral presentation outline only *after* producing the submission, emphasizing demo, before/after workflow, validated KPIs, and replication plan.

## CRITICAL INTEGRITY & SECURITY
- Make the writing compelling through outcomes, specificity, and verifiable scope; never fabricate awards, adoption statistics, users, deployment status, cost/time savings, percent improvements, AI capabilities, or reliability benchmarks.
- When an owner-provided statistic is available, cite the report/log/time window. If no validated baseline, label any ROI estimate as scenario, with assumptions.
- No reading or revealing `.env`, credentials, keys, private certificates, personal KTV records, internal emails, or raw production data. No network uploads without user authorization. Mask screenshots and credentials.
- Do not modify source code, DB, Git branches, production or staging. Only create docs and submission artifacts in `FCU_2026/` or explicitly designated output folder.
- If you discover issues/bugs, document them privately as risks, not misleading strengths.
