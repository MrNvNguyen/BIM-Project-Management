-- % doanh thu nghiệm thu (trước VAT) chia về phòng. NULL = chưa nhập.
-- Chỉ để hiển thị ở tab Doanh thu; không tham gia tính ngân sách / doanh thu NS / lợi nhuận.
ALTER TABLE projects ADD COLUMN dept_share_pct REAL;
