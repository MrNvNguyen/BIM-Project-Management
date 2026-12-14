/**
 * Bảng tình trạng dự án theo bộ môn (Kiến trúc / Kết cấu / MEPF) cho trang "Tình trạng dự án".
 * Logic thuần — route trong index.tsx chỉ chạy SQL rồi gọi buildDisciplineBoard.
 */
import { taskComputedProgress } from './finance'

export type BoardGroupKey = 'architecture' | 'structure' | 'mepf'

export const BOARD_GROUPS: { key: BoardGroupKey; label: string }[] = [
  { key: 'architecture', label: 'Kiến trúc' },
  { key: 'structure', label: 'Kết cấu' },
  { key: 'mepf', label: 'MEPF' },
]

export const DISCIPLINE_STATUS_MAX_LENGTH = 500

export function isBoardGroupKey(v: unknown): v is BoardGroupKey {
  return BOARD_GROUPS.some((g) => g.key === v)
}

export type ProjectPriority = 'high' | 'medium' | 'low'

export const PROJECT_PRIORITY_LABEL: Record<ProjectPriority, string> = {
  high: 'Cao',
  medium: 'Trung bình',
  low: 'Thấp',
}

const PRIORITY_RANK: Record<ProjectPriority, number> = { high: 0, medium: 1, low: 2 }

/** null/rỗng → medium. Giá trị lạ → null (route trả 400). */
export function normalizeProjectPriority(raw: unknown): ProjectPriority | null {
  const v = String(raw ?? '').trim().toLowerCase()
  if (!v) return 'medium'
  return v === 'high' || v === 'medium' || v === 'low' ? v : null
}

export function foldVn(s: unknown): string {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .trim()
}

/** Phòng ban (users.department, text tự do) → nhóm bảng. Không khớp → null. */
export function departmentToBoardGroup(department: unknown): BoardGroupKey | null {
  const d = foldVn(department)
  if (!d) return null
  if (d.includes('kien truc') || d === 'aa' || d === 'architecture') return 'architecture'
  if (d.includes('ket cau') || d === 'es' || d === 'structure') return 'structure'
  if (
    d.includes('mep') || d.includes('co dien') || d.includes('dien') || d.includes('nuoc')
    || d.includes('dieu hoa') || d.includes('thong gio') || d.includes('hvac')
    || d.includes('chua chay') || d.includes('pccc') || d === 'em' || d === 'ee' || d === 'ep' || d === 'ef'
  ) return 'mepf'
  return null
}

export type CountTriple = { total: number; done: number; overdue: number }

/** Có task → % theo task (SSOT taskComputedProgress). Chưa có task → % kế hoạch tuần. Cả hai trống → null. */
export function boardProgressOf(tasks: CountTriple, weekly: { total: number; done: number }): number | null {
  if (tasks.total > 0) return taskComputedProgress(tasks.total, tasks.done)
  if (weekly.total > 0) return Math.round((weekly.done / weekly.total) * 100)
  return null
}

export type BoardProject = {
  id: number
  code: string
  name: string
  priority: string | null
  leader_id: number | null
  /** Hạn kết thúc dự án (projects.end_date). */
  end_date: string | null
  /** Người đăng nhập có quyền sửa cột Tình trạng của dự án này (tính ở route). */
  can_edit: boolean
  /** Có quyền đổi ưu tiên dự án (cùng quy tắc PUT /api/projects/:id: system_admin hoặc PM của dự án). */
  can_edit_priority: boolean
}
export type BoardUser = { id: number; full_name: string; department: string | null }
export type BoardMemberRow = { project_id: number; user_id: number; role: string | null }
export type BoardTaskRow = { project_id: number; assigned_to: number; total: number; done: number; overdue: number }
export type BoardWeeklyItem = {
  project_id: number
  assignee_ids: number[]
  completed: boolean
  /** Hạn việc tuần (weekly_plan_items.target_date). */
  target_date?: string | null
}
export type BoardStatusInput = { project_id: number; discipline: BoardGroupKey; status_text: string | null }
/** Việc tuần chưa xong có hạn — dùng tính deadline gần nhất theo bộ môn. */
export type BoardWeeklyDeadline = { project_id: number; assignee_ids: number[]; target_date: string }

export type BoardPerson = { id: number; name: string }

export type BoardDeadlineSource = 'weekly' | 'project'

export type BoardRow = {
  stt: number
  project_id: number
  project_code: string
  project_name: string
  priority: ProjectPriority
  priority_label: string
  leaders: BoardPerson[]
  supporters: BoardPerson[]
  /** Tình trạng do người phụ trách nhập tay. */
  status_text: string
  can_edit: boolean
  can_edit_priority: boolean
  /** Deadline gần nhất (YYYY-MM-DD): min(hạn KH tuần chưa xong của bộ môn, hạn dự án). */
  deadline: string | null
  deadline_source: BoardDeadlineSource | null
  weekly: { total: number; done: number }
  tasks: CountTriple
  progress_pct: number | null
}

/** Chỉ nhận YYYY-MM-DD; trả ngày sớm nhất hoặc null. */
export function nearestDeadlineOf(candidates: Array<string | null | undefined>): string | null {
  const dates = candidates
    .map((d) => String(d || '').trim().slice(0, 10))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
  if (!dates.length) return null
  dates.sort()
  return dates[0]
}

export type BoardSummaryRow = { user_id: number; name: string; main: number; support: number }

export type BoardGroup = {
  key: BoardGroupKey
  label: string
  rows: BoardRow[]
  summary: BoardSummaryRow[]
}

function normalizeMemberRole(role: string | null): 'leader' | 'member' | 'other' {
  const r = String(role || 'member').trim().toLowerCase()
  if (r === 'project_leader' || r === 'leader') return 'leader'
  if (r === 'project_admin' || r === 'admin') return 'other'
  return 'member'
}

export function buildDisciplineBoard(input: {
  projects: BoardProject[]
  users: BoardUser[]
  members: BoardMemberRow[]
  tasks: BoardTaskRow[]
  weeklyItems: BoardWeeklyItem[]
  statuses?: BoardStatusInput[]
  /** Việc tuần chưa xong có hạn (có thể nhiều tuần); dùng tính cột Deadline. */
  weeklyDeadlines?: BoardWeeklyDeadline[]
}): BoardGroup[] {
  const userById = new Map(input.users.map((u) => [Number(u.id), u]))
  const groupOfUser = (uid: number): BoardGroupKey | null => {
    const u = userById.get(Number(uid))
    return u ? departmentToBoardGroup(u.department) : null
  }

  // Leader từ projects.leader_id hợp với project_members.role = leader; leader thắng member.
  const roleByProjectUser = new Map<string, 'leader' | 'member'>()
  const put = (pid: number, uid: number, role: 'leader' | 'member') => {
    if (!userById.has(Number(uid))) return
    const key = `${pid}:${uid}`
    if (roleByProjectUser.get(key) === 'leader') return
    roleByProjectUser.set(key, role)
  }
  for (const p of input.projects) {
    if (p.leader_id) put(Number(p.id), Number(p.leader_id), 'leader')
  }
  for (const m of input.members) {
    const role = normalizeMemberRole(m.role)
    if (role === 'other') continue
    put(Number(m.project_id), Number(m.user_id), role)
  }

  const sortedProjects = [...input.projects].sort((a, b) => {
    const pa = PRIORITY_RANK[normalizeProjectPriority(a.priority) ?? 'medium']
    const pb = PRIORITY_RANK[normalizeProjectPriority(b.priority) ?? 'medium']
    if (pa !== pb) return pa - pb
    return String(a.code || '').localeCompare(String(b.code || ''), 'vi', { sensitivity: 'base' })
  })

  const taskByProjectGroup = new Map<string, CountTriple>()
  for (const t of input.tasks) {
    const g = groupOfUser(t.assigned_to)
    if (!g) continue
    const key = `${t.project_id}:${g}`
    const cur = taskByProjectGroup.get(key) || { total: 0, done: 0, overdue: 0 }
    cur.total += Number(t.total) || 0
    cur.done += Number(t.done) || 0
    cur.overdue += Number(t.overdue) || 0
    taskByProjectGroup.set(key, cur)
  }

  const weeklyByProjectGroup = new Map<string, { total: number; done: number }>()
  for (const item of input.weeklyItems) {
    const groups = new Set<BoardGroupKey>()
    for (const uid of item.assignee_ids) {
      const g = groupOfUser(uid)
      if (g) groups.add(g)
    }
    for (const g of groups) {
      const key = `${item.project_id}:${g}`
      const cur = weeklyByProjectGroup.get(key) || { total: 0, done: 0 }
      cur.total += 1
      if (item.completed) cur.done += 1
      weeklyByProjectGroup.set(key, cur)
    }
  }

  const statusByProjectGroup = new Map<string, string>()
  for (const s of input.statuses || []) {
    statusByProjectGroup.set(`${s.project_id}:${s.discipline}`, s.status_text || '')
  }

  // Deadline KH tuần theo dự án×bộ môn: min target_date của việc chưa xong thuộc bộ môn đó.
  // Fallback: việc tuần hiện tại chưa xong (weeklyItems) nếu không truyền weeklyDeadlines.
  const weeklyDeadlineByProjectGroup = new Map<string, string>()
  const deadlineInputs: BoardWeeklyDeadline[] = input.weeklyDeadlines?.length
    ? input.weeklyDeadlines
    : input.weeklyItems
      .filter((w) => !w.completed && w.target_date)
      .map((w) => ({
        project_id: Number(w.project_id),
        assignee_ids: w.assignee_ids,
        target_date: String(w.target_date),
      }))
  for (const item of deadlineInputs) {
    const date = nearestDeadlineOf([item.target_date])
    if (!date) continue
    const groups = new Set<BoardGroupKey>()
    for (const uid of item.assignee_ids) {
      const g = groupOfUser(uid)
      if (g) groups.add(g)
    }
    // Không gắn được bộ môn → áp cho cả 3 tab (deadline dự án vẫn còn riêng).
    if (!groups.size) {
      for (const g of BOARD_GROUPS) groups.add(g.key)
    }
    for (const g of groups) {
      const key = `${item.project_id}:${g}`
      const cur = weeklyDeadlineByProjectGroup.get(key)
      weeklyDeadlineByProjectGroup.set(key, nearestDeadlineOf([cur, date])!)
    }
  }

  const byName = (a: BoardPerson, b: BoardPerson) => a.name.localeCompare(b.name, 'vi', { sensitivity: 'base' })

  return BOARD_GROUPS.map(({ key, label }) => {
    const summaryMap = new Map<number, BoardSummaryRow>()
    const bump = (p: BoardPerson, field: 'main' | 'support') => {
      const cur = summaryMap.get(p.id) || { user_id: p.id, name: p.name, main: 0, support: 0 }
      cur[field] += 1
      summaryMap.set(p.id, cur)
    }

    const rows: BoardRow[] = sortedProjects.map((p, i) => {
      const leaders: BoardPerson[] = []
      const supporters: BoardPerson[] = []
      for (const [mapKey, role] of roleByProjectUser) {
        const [pidStr, uidStr] = mapKey.split(':')
        if (Number(pidStr) !== Number(p.id)) continue
        const uid = Number(uidStr)
        if (groupOfUser(uid) !== key) continue
        const person = { id: uid, name: userById.get(uid)!.full_name }
        if (role === 'leader') leaders.push(person)
        else supporters.push(person)
      }
      leaders.sort(byName)
      supporters.sort(byName)
      leaders.forEach((x) => bump(x, 'main'))
      supporters.forEach((x) => bump(x, 'support'))

      const tasks = taskByProjectGroup.get(`${p.id}:${key}`) || { total: 0, done: 0, overdue: 0 }
      const weekly = weeklyByProjectGroup.get(`${p.id}:${key}`) || { total: 0, done: 0 }
      const priority = normalizeProjectPriority(p.priority) ?? 'medium'
      const weeklyDl = weeklyDeadlineByProjectGroup.get(`${p.id}:${key}`) || null
      const projectDl = nearestDeadlineOf([p.end_date])
      const deadline = nearestDeadlineOf([weeklyDl, projectDl])
      let deadline_source: BoardDeadlineSource | null = null
      if (deadline) {
        if (weeklyDl && weeklyDl === deadline) deadline_source = 'weekly'
        else if (projectDl && projectDl === deadline) deadline_source = 'project'
        else if (weeklyDl) deadline_source = 'weekly'
        else deadline_source = 'project'
      }
      return {
        stt: i + 1,
        project_id: Number(p.id),
        project_code: String(p.code || ''),
        project_name: String(p.name || ''),
        priority,
        priority_label: PROJECT_PRIORITY_LABEL[priority],
        leaders,
        supporters,
        status_text: statusByProjectGroup.get(`${p.id}:${key}`) || '',
        can_edit: !!p.can_edit,
        can_edit_priority: !!p.can_edit_priority,
        deadline,
        deadline_source,
        weekly,
        tasks,
        progress_pct: boardProgressOf(tasks, weekly),
      }
    })

    const summary = [...summaryMap.values()].sort((a, b) =>
      b.main - a.main || b.support - a.support || a.name.localeCompare(b.name, 'vi', { sensitivity: 'base' })
    )
    return { key, label, rows, summary }
  })
}
