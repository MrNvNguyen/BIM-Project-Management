/**
 * Đồng bộ projects.admin_id / leader_id với project_members.role
 * (project_admin / project_leader), và trưởng bộ môn (KT / KC / MEPF).
 */

import {
  BOARD_GROUPS,
  departmentToBoardGroup,
  isBoardGroupKey,
  type BoardGroupKey,
} from './discipline-board'

export type ProjectOwnershipIds = {
  admin_id: number | null
  leader_id: number | null
}

export type DisciplineLeaderRow = {
  project_id: number
  board_group: BoardGroupKey
  leader_id: number
  leader_name?: string | null
  /** explicit = bảng project_discipline_leaders; inferred = suy từ Trưởng DA theo phòng ban */
  source?: 'explicit' | 'inferred'
}

export type DisciplineLeaderMemberHint = {
  project_id: number
  user_id: number
  full_name?: string | null
  department?: string | null
  role?: string | null
}

export const DISCIPLINE_LEADER_GROUPS = BOARD_GROUPS

function isProjectLeaderRole(role: unknown): boolean {
  const r = String(role || '').trim().toLowerCase()
  return r === 'project_leader' || r === 'leader'
}

/**
 * Ghép leader đã lưu + suy luận từ thành viên role Trưởng DA / projects.leader_id
 * theo users.department → KT / KC / MEPF. Explicit thắng inferred.
 */
export function mergeInferredDisciplineLeaders(
  explicit: DisciplineLeaderRow[],
  members: DisciplineLeaderMemberHint[]
): DisciplineLeaderRow[] {
  const byKey = new Map<string, DisciplineLeaderRow>()
  for (const row of explicit || []) {
    if (!isBoardGroupKey(row.board_group)) continue
    const leaderId = normalizeOwnershipUserId(row.leader_id)
    if (!leaderId) continue
    const pid = Number(row.project_id)
    if (!pid) continue
    byKey.set(`${pid}:${row.board_group}`, {
      project_id: pid,
      board_group: row.board_group,
      leader_id: leaderId,
      leader_name: row.leader_name ?? null,
      source: 'explicit',
    })
  }

  const candidates = (members || [])
    .filter((m) => isProjectLeaderRole(m.role))
    .map((m) => ({
      project_id: Number(m.project_id),
      user_id: normalizeOwnershipUserId(m.user_id),
      full_name: m.full_name ?? null,
      department: m.department ?? null,
    }))
    .filter((m) => m.project_id && m.user_id)
    .sort((a, b) =>
      String(a.full_name || '').localeCompare(String(b.full_name || ''), 'vi', { sensitivity: 'base' })
    )

  for (const m of candidates) {
    const group = departmentToBoardGroup(m.department)
    if (!group) continue
    const key = `${m.project_id}:${group}`
    if (byKey.has(key)) continue
    byKey.set(key, {
      project_id: m.project_id,
      board_group: group,
      leader_id: m.user_id!,
      leader_name: m.full_name,
      source: 'inferred',
    })
  }

  return [...byKey.values()].sort(
    (a, b) =>
      a.project_id - b.project_id
      || BOARD_GROUPS.findIndex((g) => g.key === a.board_group)
        - BOARD_GROUPS.findIndex((g) => g.key === b.board_group)
  )
}

/** DDL đồng bộ migrations/0080 — chỉ dùng khi ALLOW_PREVIEW (local). */
export const PROJECT_DISCIPLINE_LEADERS_DDL = `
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
`

export async function ensureProjectDisciplineLeadersTable(db: DbLike): Promise<void> {
  // D1 prepare/run từng câu — tách theo ;
  for (const stmt of PROJECT_DISCIPLINE_LEADERS_DDL.split(';').map((s) => s.trim()).filter(Boolean)) {
    await db.prepare(stmt).bind(...[]).run()
  }
}

/** Chuẩn hóa id người dùng từ JSON/DB; null/0/NaN → null. */
export function normalizeOwnershipUserId(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null
  const n = Number(raw)
  if (!Number.isFinite(n) || n <= 0) return null
  return Math.trunc(n)
}

/**
 * Vai trò membership tương ứng ownership:
 * - admin thắng nếu cùng một người
 * - chỉ leader → project_leader
 */
export function membershipRoleForOwnership(
  userId: number,
  ownership: ProjectOwnershipIds
): 'project_admin' | 'project_leader' | null {
  const uid = Number(userId)
  if (ownership.admin_id != null && uid === Number(ownership.admin_id)) return 'project_admin'
  if (ownership.leader_id != null && uid === Number(ownership.leader_id)) return 'project_leader'
  return null
}

type DbLike = {
  prepare: (sql: string) => {
    bind: (...args: unknown[]) => {
      run: () => Promise<unknown>
      first: <T = unknown>() => Promise<T | null>
      all: <T = unknown>() => Promise<{ results?: T[] }>
    }
  }
}

/**
 * Ghi projects.admin_id / leader_id (các field được truyền) rồi upsert/demote project_members.
 * `patch` chỉ chứa field cần đổi; field bỏ qua giữ nguyên giá trị hiện tại.
 */
export async function applyProjectOwnership(
  db: DbLike,
  projectId: number,
  patch: { admin_id?: number | null; leader_id?: number | null }
): Promise<ProjectOwnershipIds> {
  const pid = Number(projectId)
  const current = (await db
    .prepare('SELECT admin_id, leader_id FROM projects WHERE id = ?')
    .bind(pid)
    .first<{ admin_id?: number | null; leader_id?: number | null }>()) as
    | { admin_id?: number | null; leader_id?: number | null }
    | null
  if (!current) throw new Error('Project not found')

  const next: ProjectOwnershipIds = {
    admin_id: Object.prototype.hasOwnProperty.call(patch, 'admin_id')
      ? normalizeOwnershipUserId(patch.admin_id)
      : normalizeOwnershipUserId(current.admin_id),
    leader_id: Object.prototype.hasOwnProperty.call(patch, 'leader_id')
      ? normalizeOwnershipUserId(patch.leader_id)
      : normalizeOwnershipUserId(current.leader_id),
  }

  await db
    .prepare(
      'UPDATE projects SET admin_id = ?, leader_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
    )
    .bind(next.admin_id, next.leader_id, pid)
    .run()

  await syncProjectOwnershipMembers(db, pid, next, {
    prev_admin_id: normalizeOwnershipUserId(current.admin_id),
    prev_leader_id: normalizeOwnershipUserId(current.leader_id),
  })

  return next
}

/**
 * Đảm bảo admin/leader có đúng role trong project_members;
 * hạ cấp người cũ nếu không còn là admin/leader.
 */
export async function syncProjectOwnershipMembers(
  db: DbLike,
  projectId: number,
  ownership: ProjectOwnershipIds,
  previous?: { prev_admin_id: number | null; prev_leader_id: number | null }
): Promise<void> {
  const pid = Number(projectId)
  const adminId = normalizeOwnershipUserId(ownership.admin_id)
  const leaderId = normalizeOwnershipUserId(ownership.leader_id)

  const demoteIfNeeded = async (uid: number | null) => {
    if (!uid) return
    if (uid === adminId || uid === leaderId) return
    if (await isProjectDisciplineLeader(db, pid, uid)) return
    const mem = await db
      .prepare('SELECT role FROM project_members WHERE project_id = ? AND user_id = ?')
      .bind(pid, uid)
      .first<{ role?: string }>()
    if (!mem) return
    const role = String(mem.role || '').toLowerCase()
    if (role === 'project_admin' || role === 'project_leader' || role === 'admin' || role === 'leader') {
      await db
        .prepare('UPDATE project_members SET role = ? WHERE project_id = ? AND user_id = ?')
        .bind('member', pid, uid)
        .run()
    }
  }

  if (previous) {
    await demoteIfNeeded(previous.prev_admin_id)
    await demoteIfNeeded(previous.prev_leader_id)
  }

  const upsert = async (uid: number | null, role: 'project_admin' | 'project_leader') => {
    if (!uid) return
    await db
      .prepare(
        'INSERT OR REPLACE INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)'
      )
      .bind(pid, uid, role)
      .run()
  }

  // Admin trước (ưu tiên cao hơn nếu trùng leader)
  await upsert(adminId, 'project_admin')
  if (leaderId && leaderId !== adminId) await upsert(leaderId, 'project_leader')
}

export async function isProjectDisciplineLeader(
  db: DbLike,
  projectId: number,
  userId: number
): Promise<boolean> {
  const row = await db
    .prepare(
      'SELECT 1 AS ok FROM project_discipline_leaders WHERE project_id = ? AND leader_id = ? LIMIT 1'
    )
    .bind(Number(projectId), Number(userId))
    .first<{ ok?: number }>()
  return !!row
}

/** Gán / xóa trưởng bộ môn; đồng bộ project_members.role = project_leader. */
export async function applyProjectDisciplineLeader(
  db: DbLike,
  projectId: number,
  boardGroup: BoardGroupKey,
  leaderIdRaw: unknown
): Promise<{ board_group: BoardGroupKey; leader_id: number | null }> {
  if (!isBoardGroupKey(boardGroup)) throw new Error('Bộ môn không hợp lệ')
  const pid = Number(projectId)
  const nextLeaderId = normalizeOwnershipUserId(leaderIdRaw)

  const prev = await db
    .prepare(
      'SELECT leader_id FROM project_discipline_leaders WHERE project_id = ? AND board_group = ?'
    )
    .bind(pid, boardGroup)
    .first<{ leader_id?: number }>()
  const prevLeaderId = normalizeOwnershipUserId(prev?.leader_id)

  if (nextLeaderId == null) {
    await db
      .prepare('DELETE FROM project_discipline_leaders WHERE project_id = ? AND board_group = ?')
      .bind(pid, boardGroup)
      .run()
  } else {
    await db
      .prepare(
        `INSERT INTO project_discipline_leaders (project_id, board_group, leader_id, updated_at)
         VALUES (?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(project_id, board_group) DO UPDATE SET
           leader_id = excluded.leader_id,
           updated_at = CURRENT_TIMESTAMP`
      )
      .bind(pid, boardGroup, nextLeaderId)
      .run()
  }

  const proj = await db
    .prepare('SELECT admin_id, leader_id FROM projects WHERE id = ?')
    .bind(pid)
    .first<{ admin_id?: number | null; leader_id?: number | null }>()

  const adminId = normalizeOwnershipUserId(proj?.admin_id)
  const overallLeaderId = normalizeOwnershipUserId(proj?.leader_id)

  const upsertLeaderMember = async (uid: number | null) => {
    if (!uid) return
    if (uid === adminId) {
      await db
        .prepare(
          'INSERT OR REPLACE INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)'
        )
        .bind(pid, uid, 'project_admin')
        .run()
      return
    }
    await db
      .prepare(
        'INSERT OR REPLACE INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)'
      )
      .bind(pid, uid, 'project_leader')
      .run()
  }

  await upsertLeaderMember(nextLeaderId)

  if (prevLeaderId && prevLeaderId !== nextLeaderId) {
    if (
      prevLeaderId !== adminId
      && prevLeaderId !== overallLeaderId
      && !(await isProjectDisciplineLeader(db, pid, prevLeaderId))
    ) {
      const mem = await db
        .prepare('SELECT role FROM project_members WHERE project_id = ? AND user_id = ?')
        .bind(pid, prevLeaderId)
        .first<{ role?: string }>()
      const role = String(mem?.role || '').toLowerCase()
      if (role === 'project_leader' || role === 'leader') {
        await db
          .prepare('UPDATE project_members SET role = ? WHERE project_id = ? AND user_id = ?')
          .bind('member', pid, prevLeaderId)
          .run()
      }
    }
  }

  return { board_group: boardGroup, leader_id: nextLeaderId }
}
