import { describe, expect, it } from 'vitest'
import {
  boardProgressOf,
  buildDisciplineBoard,
  departmentToBoardGroup,
  isBoardGroupKey,
  nearestDeadlineOf,
  normalizeProjectPriority,
} from './discipline-board'

describe('departmentToBoardGroup', () => {
  it('maps free-text departments to the three board groups', () => {
    expect(departmentToBoardGroup('Kiến trúc')).toBe('architecture')
    expect(departmentToBoardGroup('Phòng Kiến Trúc')).toBe('architecture')
    expect(departmentToBoardGroup('Kết cấu')).toBe('structure')
    expect(departmentToBoardGroup('MEP')).toBe('mepf')
    expect(departmentToBoardGroup('MEPF')).toBe('mepf')
    expect(departmentToBoardGroup('Cơ điện')).toBe('mepf')
    expect(departmentToBoardGroup('Quản lý dự án')).toBeNull()
    expect(departmentToBoardGroup('')).toBeNull()
    expect(departmentToBoardGroup(null)).toBeNull()
  })
})

describe('normalizeProjectPriority', () => {
  it('defaults empty to medium and rejects unknown values', () => {
    expect(normalizeProjectPriority(undefined)).toBe('medium')
    expect(normalizeProjectPriority('')).toBe('medium')
    expect(normalizeProjectPriority('HIGH')).toBe('high')
    expect(normalizeProjectPriority('urgent')).toBeNull()
  })
})

describe('isBoardGroupKey', () => {
  it('accepts only the three discipline keys', () => {
    expect(isBoardGroupKey('architecture')).toBe(true)
    expect(isBoardGroupKey('structure')).toBe(true)
    expect(isBoardGroupKey('mepf')).toBe(true)
    expect(isBoardGroupKey('other')).toBe(false)
    expect(isBoardGroupKey(undefined)).toBe(false)
  })
})

describe('boardProgressOf', () => {
  it('progress uses task count first, weekly second', () => {
    expect(boardProgressOf({ total: 4, done: 1, overdue: 0 }, { total: 2, done: 2 })).toBe(25)
    expect(boardProgressOf({ total: 0, done: 0, overdue: 0 }, { total: 4, done: 1 })).toBe(25)
    expect(boardProgressOf({ total: 0, done: 0, overdue: 0 }, { total: 0, done: 0 })).toBeNull()
  })
})

describe('buildDisciplineBoard', () => {
  const users = [
    { id: 1, full_name: 'An Kiến', department: 'Kiến trúc' },
    { id: 2, full_name: 'Bình Kiến', department: 'Kiến trúc' },
    { id: 3, full_name: 'Cường Cấu', department: 'Kết cấu' },
    { id: 4, full_name: 'Dũng MEP', department: 'MEP' },
    { id: 5, full_name: 'Admin', department: 'Quản lý dự án' },
  ]
  const projects = [
    { id: 10, code: 'B-LOW', name: 'Dự án thấp', priority: 'low', leader_id: 1, end_date: '2026-12-31', can_edit: false, can_edit_priority: false },
    { id: 11, code: 'A-HIGH', name: 'Dự án cao', priority: 'high', leader_id: 1, end_date: '2026-12-20', can_edit: true, can_edit_priority: true },
    { id: 12, code: 'C-MID', name: 'Dự án trống', priority: null, leader_id: null, end_date: null, can_edit: false, can_edit_priority: false },
  ]
  const members = [
    { project_id: 11, user_id: 2, role: 'member' },
    { project_id: 11, user_id: 3, role: 'project_leader' },
    { project_id: 11, user_id: 4, role: 'member' },
    { project_id: 11, user_id: 5, role: 'project_admin' },
    { project_id: 10, user_id: 2, role: 'member' },
  ]
  const tasks = [
    { project_id: 11, assigned_to: 1, total: 4, done: 2, overdue: 0 },
    { project_id: 11, assigned_to: 3, total: 2, done: 2, overdue: 0 },
    { project_id: 10, assigned_to: 2, total: 1, done: 0, overdue: 1 },
  ]
  const weeklyItems = [
    { project_id: 11, assignee_ids: [1, 3], completed: true },
    { project_id: 11, assignee_ids: [2], completed: false },
  ]
  const statuses = [
    { project_id: 11, discipline: 'architecture' as const, status_text: 'Đang vẽ mặt bằng tầng 3' },
    { project_id: 11, discipline: 'mepf' as const, status_text: null },
  ]

  const board = buildDisciplineBoard({ projects, users, members, tasks, weeklyItems, statuses })
  const arch = board.find((g) => g.key === 'architecture')!
  const struct = board.find((g) => g.key === 'structure')!
  const mepf = board.find((g) => g.key === 'mepf')!

  it('lists every active project in each group, sorted by priority then code', () => {
    expect(arch.rows.map((r) => r.project_code)).toEqual(['A-HIGH', 'C-MID', 'B-LOW'])
    expect(arch.rows.map((r) => r.stt)).toEqual([1, 2, 3])
    expect(struct.rows).toHaveLength(3)
    expect(mepf.rows).toHaveLength(3)
  })

  it('project leader is main, plain members are supporters, per discipline', () => {
    const high = arch.rows[0]
    expect(high.leaders.map((p) => p.name)).toEqual(['An Kiến'])
    expect(high.supporters.map((p) => p.name)).toEqual(['Bình Kiến'])
    expect(struct.rows[0].leaders.map((p) => p.name)).toEqual(['Cường Cấu'])
    expect(struct.rows[0].supporters).toEqual([])
    expect(mepf.rows[0].leaders).toEqual([])
    expect(mepf.rows[0].supporters.map((p) => p.name)).toEqual(['Dũng MEP'])
  })

  it('does not treat project_admin as leader or supporter', () => {
    const everyone = [...arch.rows, ...struct.rows, ...mepf.rows]
      .flatMap((r) => [...r.leaders, ...r.supporters])
    expect(everyone.some((p) => p.name === 'Admin')).toBe(false)
  })

  it('aggregates tasks and weekly items by assignee discipline', () => {
    const high = arch.rows[0]
    expect(high.tasks).toEqual({ total: 4, done: 2, overdue: 0 })
    expect(high.weekly).toEqual({ total: 2, done: 1 })
    expect(high.progress_pct).toBe(50)
    expect(struct.rows[0].tasks).toEqual({ total: 2, done: 2, overdue: 0 })
  })

  it('carries the manually entered status and edit permission per row', () => {
    expect(arch.rows[0].status_text).toBe('Đang vẽ mặt bằng tầng 3')
    expect(arch.rows[0].can_edit).toBe(true)
    expect(arch.rows[0].can_edit_priority).toBe(true)
    expect(arch.rows[1].status_text).toBe('')
    expect(arch.rows[1].can_edit).toBe(false)
    expect(arch.rows[1].can_edit_priority).toBe(false)
    expect(mepf.rows[0].status_text).toBe('')
    expect(struct.rows[0].status_text).toBe('')
  })

  it('summary counts main vs support per person', () => {
    expect(arch.summary[0]).toMatchObject({ name: 'An Kiến', main: 2, support: 0 })
    expect(arch.summary.find((s) => s.name === 'Bình Kiến')).toMatchObject({ main: 0, support: 2 })
  })

  it('uses project end_date when there is no unfinished weekly deadline', () => {
    expect(arch.rows[0].deadline).toBe('2026-12-20')
    expect(arch.rows[0].deadline_source).toBe('project')
    expect(arch.rows[1].deadline).toBeNull()
    expect(arch.rows[2].deadline).toBe('2026-12-31')
    expect(arch.rows[2].deadline_source).toBe('project')
  })
})

describe('nearestDeadlineOf', () => {
  it('returns the earliest valid YYYY-MM-DD', () => {
    expect(nearestDeadlineOf(['2026-12-20', '2026-12-10', null, 'bad'])).toBe('2026-12-10')
    expect(nearestDeadlineOf([null, '', undefined])).toBeNull()
  })
})

describe('buildDisciplineBoard deadlines', () => {
  const users = [
    { id: 1, full_name: 'An Kiến', department: 'Kiến trúc' },
    { id: 3, full_name: 'Cường Cấu', department: 'Kết cấu' },
  ]
  const projects = [
    { id: 11, code: 'A-HIGH', name: 'Dự án cao', priority: 'high', leader_id: 1, end_date: '2026-12-20', can_edit: false, can_edit_priority: false },
  ]

  it('picks the nearer of weekly unfinished target_date and project end_date', () => {
    const board = buildDisciplineBoard({
      projects,
      users,
      members: [{ project_id: 11, user_id: 1, role: 'project_leader' }],
      tasks: [],
      weeklyItems: [],
      weeklyDeadlines: [
        { project_id: 11, assignee_ids: [1], target_date: '2026-12-15' },
        { project_id: 11, assignee_ids: [1], target_date: '2026-12-25' },
      ],
    })
    const row = board.find((g) => g.key === 'architecture')!.rows[0]
    expect(row.deadline).toBe('2026-12-15')
    expect(row.deadline_source).toBe('weekly')
  })

  it('keeps project deadline when it is earlier than weekly', () => {
    const board = buildDisciplineBoard({
      projects: [{ ...projects[0], end_date: '2026-12-10' }],
      users,
      members: [{ project_id: 11, user_id: 1, role: 'project_leader' }],
      tasks: [],
      weeklyItems: [],
      weeklyDeadlines: [{ project_id: 11, assignee_ids: [1], target_date: '2026-12-15' }],
    })
    const row = board.find((g) => g.key === 'architecture')!.rows[0]
    expect(row.deadline).toBe('2026-12-10')
    expect(row.deadline_source).toBe('project')
  })

  it('attributes weekly deadline only to assignee discipline', () => {
    const board = buildDisciplineBoard({
      projects: [{ ...projects[0], end_date: null }],
      users,
      members: [
        { project_id: 11, user_id: 1, role: 'project_leader' },
        { project_id: 11, user_id: 3, role: 'member' },
      ],
      tasks: [],
      weeklyItems: [],
      weeklyDeadlines: [{ project_id: 11, assignee_ids: [1], target_date: '2026-12-15' }],
    })
    expect(board.find((g) => g.key === 'architecture')!.rows[0].deadline).toBe('2026-12-15')
    expect(board.find((g) => g.key === 'structure')!.rows[0].deadline).toBeNull()
  })

  it('falls back to unfinished weeklyItems.target_date when weeklyDeadlines omitted', () => {
    const board = buildDisciplineBoard({
      projects: [{ ...projects[0], end_date: null }],
      users,
      members: [{ project_id: 11, user_id: 1, role: 'project_leader' }],
      tasks: [],
      weeklyItems: [
        { project_id: 11, assignee_ids: [1], completed: false, target_date: '2026-12-18' },
        { project_id: 11, assignee_ids: [1], completed: true, target_date: '2026-12-01' },
      ],
    })
    expect(board.find((g) => g.key === 'architecture')!.rows[0].deadline).toBe('2026-12-18')
    expect(board.find((g) => g.key === 'architecture')!.rows[0].deadline_source).toBe('weekly')
  })
})
