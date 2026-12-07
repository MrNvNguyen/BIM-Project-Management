-- Ưu tiên dự án (Dashboard: bảng task theo bộ môn). high | medium | low; NULL coi như medium.
ALTER TABLE projects ADD COLUMN priority TEXT DEFAULT 'medium';
