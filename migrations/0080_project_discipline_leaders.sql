-- Trưởng bộ môn theo nhóm bảng tình trạng (Kiến trúc / Kết cấu / MEPF)
CREATE TABLE IF NOT EXISTS project_discipline_leaders (
  project_id INTEGER NOT NULL,
  board_group TEXT NOT NULL CHECK (board_group IN ('architecture', 'structure', 'mepf')),
  leader_id INTEGER NOT NULL,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (project_id, board_group),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  FOREIGN KEY (leader_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_pdl_leader ON project_discipline_leaders(leader_id);
CREATE INDEX IF NOT EXISTS idx_pdl_project ON project_discipline_leaders(project_id);
