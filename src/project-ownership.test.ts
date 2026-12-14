import { describe, expect, it } from 'vitest'
import {
  DISCIPLINE_LEADER_GROUPS,
  membershipRoleForOwnership,
  mergeInferredDisciplineLeaders,
  normalizeOwnershipUserId,
} from './project-ownership'

describe('normalizeOwnershipUserId', () => {
  it('accepts positive integers and rejects empty', () => {
    expect(normalizeOwnershipUserId(12)).toBe(12)
    expect(normalizeOwnershipUserId('7')).toBe(7)
    expect(normalizeOwnershipUserId(null)).toBeNull()
    expect(normalizeOwnershipUserId('')).toBeNull()
    expect(normalizeOwnershipUserId(0)).toBeNull()
  })
})

describe('membershipRoleForOwnership', () => {
  it('prefers project_admin when the same person is admin and leader', () => {
    expect(membershipRoleForOwnership(5, { admin_id: 5, leader_id: 5 })).toBe('project_admin')
    expect(membershipRoleForOwnership(5, { admin_id: 5, leader_id: 9 })).toBe('project_admin')
    expect(membershipRoleForOwnership(9, { admin_id: 5, leader_id: 9 })).toBe('project_leader')
    expect(membershipRoleForOwnership(3, { admin_id: 5, leader_id: 9 })).toBeNull()
  })
})

describe('DISCIPLINE_LEADER_GROUPS', () => {
  it('covers the three board groups', () => {
    expect(DISCIPLINE_LEADER_GROUPS.map((g) => g.key)).toEqual(['architecture', 'structure', 'mepf'])
  })
})

describe('mergeInferredDisciplineLeaders', () => {
  it('fills empty board groups from Trưởng DA by department', () => {
    const merged = mergeInferredDisciplineLeaders(
      [],
      [
        { project_id: 1, user_id: 10, full_name: 'An KT', department: 'Kiến trúc', role: 'project_leader' },
        { project_id: 1, user_id: 11, full_name: 'Bình MEP', department: 'MEP', role: 'project_leader' },
        { project_id: 1, user_id: 12, full_name: 'Cường', department: 'Kiến trúc', role: 'member' },
      ]
    )
    expect(merged).toEqual(expect.arrayContaining([
      expect.objectContaining({ project_id: 1, board_group: 'architecture', leader_id: 10, source: 'inferred' }),
      expect.objectContaining({ project_id: 1, board_group: 'mepf', leader_id: 11, source: 'inferred' }),
    ]))
    expect(merged.find((r) => r.board_group === 'structure')).toBeUndefined()
  })

  it('keeps explicit leaders over inferred', () => {
    const merged = mergeInferredDisciplineLeaders(
      [{ project_id: 1, board_group: 'architecture', leader_id: 99, leader_name: 'Explicit' }],
      [{ project_id: 1, user_id: 10, full_name: 'An KT', department: 'Kiến trúc', role: 'project_leader' }]
    )
    expect(merged).toHaveLength(1)
    expect(merged[0]).toMatchObject({ leader_id: 99, source: 'explicit' })
  })
})
