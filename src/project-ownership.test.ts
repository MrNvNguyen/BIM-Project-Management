import { describe, expect, it } from 'vitest'
import {
  DISCIPLINE_LEADER_GROUPS,
  membershipRoleForOwnership,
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
