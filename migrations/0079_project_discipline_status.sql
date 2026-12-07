-- Tình trạng dự án theo bộ môn (nhập tay), trang "Tình trạng dự án" trên sidebar.
CREATE TABLE IF NOT EXISTS project_discipline_status (
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  discipline TEXT NOT NULL CHECK (discipline IN ('architecture', 'structure', 'mepf')),
  status_text TEXT,
  updated_by INTEGER,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (project_id, discipline)
);
