-- % VAT, % phí quản lý, % doanh thu về phòng khai theo từng gói thầu (trước đây khai trên dự án).
-- Gói hiện có nhận đúng giá trị đang khai trên dự án, nên số liệu sau migration không đổi.
ALTER TABLE legal_packages ADD COLUMN vat_pct REAL DEFAULT 0;
ALTER TABLE legal_packages ADD COLUMN management_fee_pct REAL DEFAULT 0;
ALTER TABLE legal_packages ADD COLUMN dept_share_pct REAL;

UPDATE legal_packages
SET vat_pct = COALESCE((SELECT p.vat_pct FROM projects p WHERE p.id = legal_packages.project_id), 0),
    management_fee_pct = COALESCE((SELECT p.management_fee_pct FROM projects p WHERE p.id = legal_packages.project_id), 0),
    dept_share_pct = (SELECT p.dept_share_pct FROM projects p WHERE p.id = legal_packages.project_id);

-- % phí quản lý áp cho từng phiếu thanh toán (lấy theo gói thầu của phiếu, giống vat_pct).
ALTER TABLE payment_requests ADD COLUMN fee_pct REAL;

UPDATE payment_requests
SET fee_pct = COALESCE((SELECT p.management_fee_pct FROM projects p WHERE p.id = payment_requests.project_id), 0);
