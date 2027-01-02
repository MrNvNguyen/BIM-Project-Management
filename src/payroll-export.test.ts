import { describe, expect, it } from 'vitest'
import {
  aggregatePayrollTimesheets,
  defaultPayrollSheetMeta,
  formatBankInfo,
  formatGenderVn,
  sortUsersByJoinDate,
  standardWorkDaysInMonth,
} from './payroll-export'

describe('standardWorkDaysInMonth', () => {
  it('computes daysInMonth minus Sundays', () => {
    // Oct 2026 has 31 days and 4 Sundays -> 27
    expect(standardWorkDaysInMonth(2026, 10)).toEqual({ daysInMonth: 31, sundays: 4, standardDays: 27 })
    // Nov 2026 has 30 days and 5 Sundays -> 25 (matches =30-5 in sheet 11.2026)
    expect(standardWorkDaysInMonth(2026, 11)).toEqual({ daysInMonth: 30, sundays: 5, standardDays: 25 })
  })
})

describe('defaultPayrollSheetMeta', () => {
  it('suggests next-month sheet name and handles December rollover', () => {
    expect(defaultPayrollSheetMeta(2026, 10)).toMatchObject({
      sheetName: '11.2026',
      title: 'BẢNG LƯƠNG THÁNG 10/2026 (CHUYỂN ĐỢT 10/11/2026)',
    })
    expect(defaultPayrollSheetMeta(2026, 12)).toMatchObject({
      sheetName: '01.2027',
      title: 'BẢNG LƯƠNG THÁNG 12/2026 (CHUYỂN ĐỢT 10/01/2027)',
    })
  })
})

describe('sortUsersByJoinDate', () => {
  it('sorts ascending by join_date with missing dates last', () => {
    const res = sortUsersByJoinDate([
      { full_name: 'C', join_date: null },
      { full_name: 'B', join_date: '2025-03-10' },
      { full_name: 'A', join_date: '01/02/2025' },
    ])
    expect(res.map((u) => u.full_name)).toEqual(['A', 'B', 'C'])
  })
})

describe('aggregatePayrollTimesheets', () => {
  it('counts half-day unpaid leave as 0.5 day even when the other half is worked', () => {
    const m = aggregatePayrollTimesheets([
      { user_id: 1, work_date: '2026-10-02', day_type: 'half_day_unpaid_am', overtime_hours: 0 },
      { user_id: 1, work_date: '2026-10-02', day_type: 'work', overtime_hours: 0 },
      { user_id: 1, work_date: '2026-10-03', day_type: 'half_day_unpaid_am', overtime_hours: 0 },
      { user_id: 1, work_date: '2026-10-03', day_type: 'half_day_unpaid_pm', overtime_hours: 0 },
      { user_id: 1, work_date: '2026-10-05', day_type: 'half_day_am', overtime_hours: 0 },
      { user_id: 1, work_date: '2026-10-06', day_type: 'unpaid_leave', overtime_hours: 0 },
    ])
    expect(m.get(1)?.unpaid_leave_days).toBe(2.5)
  })

  it('deduplicates same-day entries and sums overtime', () => {
    const m = aggregatePayrollTimesheets([
      { user_id: 1, work_date: '2026-10-02', day_type: 'business_trip', overtime_hours: 2 },
      { user_id: 1, work_date: '2026-10-02', day_type: 'business_trip', overtime_hours: 1.5 },
      { user_id: 1, work_date: '2026-10-05', day_type: 'unpaid_leave', overtime_hours: 0 },
      { user_id: 1, work_date: '2026-10-05', day_type: 'unpaid_leave', overtime_hours: 0 },
      { user_id: 1, work_date: '2026-10-06', day_type: 'annual_leave', overtime_hours: 0 },
    ])
    expect(m.get(1)).toEqual({
      unpaid_leave_days: 1,
      annual_leave_days: 1,
      sick_leave_days: 0,
      business_trip_days: 1,
      overtime_hours: 3.5,
    })
  })
})

describe('format helpers', () => {
  it('formats gender and bank info', () => {
    expect(formatGenderVn('male')).toBe('Nam')
    expect(formatGenderVn('female')).toBe('Nữ')
    expect(formatBankInfo('0973620967', 'Eximbank', 'An Sương')).toBe('0973620967 (Eximbank An Sương)')
    expect(formatBankInfo('123', '', '')).toBe('123')
  })
})
