/**
 * Chuẩn bị dữ liệu xuất Bảng lương Excel (sheet "Thong tin nhan su" + sheet tháng "MM.YYYY")
 * từ bảng users và timesheets.
 */

export type PayrollUserRow = {
  id: number
  full_name: string
  department: string | null
  job_title: string | null
  gender: string | null
  birthday: string | null
  cccd: string | null
  cccd_issue_date: string | null
  cccd_issue_place: string | null
  social_insurance_number: string | null
  tax_number: string | null
  address: string | null
  current_address: string | null
  join_date: string | null
  email: string | null
  phone: string | null
  bank_account: string | null
  bank_name: string | null
  bank_branch: string | null
  salary_monthly: number | null
}

export type PayrollTimesheetRow = {
  user_id: number
  work_date: string
  day_type: string | null
  overtime_hours: number | null
}

export type PayrollUserTimesheetSummary = {
  unpaid_leave_days: number
  annual_leave_days: number
  sick_leave_days: number
  business_trip_days: number
  overtime_hours: number
}

/** Số ngày làm việc chuẩn trong tháng = tổng ngày trong tháng − số ngày Chủ nhật (giống công thức =30-5 ở sheet 11.2026). */
export function standardWorkDaysInMonth(year: number, month: number): {
  daysInMonth: number
  sundays: number
  standardDays: number
} {
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  let sundays = 0
  for (let d = 1; d <= daysInMonth; d++) {
    if (new Date(Date.UTC(year, month - 1, d)).getUTCDay() === 0) sundays++
  }
  return { daysInMonth, sundays, standardDays: daysInMonth - sundays }
}

/** Gợi ý tên sheet và tiêu đề theo quy ước file lương (timesheet tháng M → sheet tháng M+1). */
export function defaultPayrollSheetMeta(tsYear: number, tsMonth: number): {
  sheetName: string
  title: string
  payMonth: number
  payYear: number
} {
  const payMonth = tsMonth === 12 ? 1 : tsMonth + 1
  const payYear = tsMonth === 12 ? tsYear + 1 : tsYear
  const mStr = String(tsMonth).padStart(2, '0')
  const pmStr = String(payMonth).padStart(2, '0')
  return {
    sheetName: `${pmStr}.${payYear}`,
    title: `BẢNG LƯƠNG THÁNG ${mStr}/${tsYear} (CHUYỂN ĐỢT 10/${pmStr}/${payYear})`,
    payMonth,
    payYear,
  }
}

export function formatGenderVn(gender: string | null | undefined): string {
  const g = String(gender || '').trim().toLowerCase()
  if (g === 'male' || g === 'nam' || g === 'm') return 'Nam'
  if (g === 'female' || g === 'nữ' || g === 'nu' || g === 'f') return 'Nữ'
  return String(gender || '').trim()
}

export function formatBankInfo(
  account: string | null | undefined,
  bankName: string | null | undefined,
  branch: string | null | undefined,
): string {
  const acc = String(account || '').trim()
  const bank = [bankName, branch].map((x) => String(x || '').trim()).filter(Boolean).join(' ')
  if (acc && bank) return `${acc} (${bank})`
  return acc || bank || ''
}

function joinDateSortKey(d: string | null | undefined): string {
  const s = String(d || '').trim()
  if (!s) return '9999-99-99'
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s)
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`
  const dmy = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/.exec(s)
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`
  return '9999-99-99'
}

/** Sắp xếp nhân sự theo ngày vào công ty tăng dần (chưa có ngày vào xếp cuối), hòa theo họ tên. */
export function sortUsersByJoinDate<T extends { join_date?: string | null; full_name?: string | null }>(users: T[]): T[] {
  return [...users].sort((a, b) => {
    const ka = joinDateSortKey(a.join_date)
    const kb = joinDateSortKey(b.join_date)
    if (ka !== kb) return ka < kb ? -1 : 1
    return String(a.full_name || '').localeCompare(String(b.full_name || ''), 'vi', { sensitivity: 'base' })
  })
}

/**
 * Tổng hợp timesheet theo từng user trong tháng, chống đếm trùng ngày (khi 1 ngày chấm nhiều dự án):
 * - Mỗi work_date của 1 user chỉ tính tối đa 1 lần cho unpaid_leave / annual_leave / sick_leave / business_trip.
 * - Nếu trong cùng ngày vừa có dòng đi làm (`work`/`business_trip`) vừa có `unpaid_leave`, ưu tiên đi làm.
 * - `half_day_unpaid_am` / `half_day_unpaid_pm`: mỗi buổi tính 0.5 ngày không lương.
 * - `overtime_hours` cộng dồn tất cả các dòng, làm tròn 2 chữ số thập phân.
 */
export function aggregatePayrollTimesheets(rows: PayrollTimesheetRow[]): Map<number, PayrollUserTimesheetSummary> {
  const dayMap = new Map<number, Map<string, Set<string>>>()
  const otMap = new Map<number, number>()

  for (const r of rows) {
    const uid = Number(r.user_id)
    if (!uid) continue
    const dt = String(r.day_type || 'work').trim().toLowerCase()
    const day = String(r.work_date || '').slice(0, 10)
    if (day) {
      let byDay = dayMap.get(uid)
      if (!byDay) { byDay = new Map(); dayMap.set(uid, byDay) }
      let types = byDay.get(day)
      if (!types) { types = new Set(); byDay.set(day, types) }
      types.add(dt)
    }
    const ot = Number(r.overtime_hours) || 0
    if (ot > 0) otMap.set(uid, (otMap.get(uid) || 0) + ot)
  }

  const out = new Map<number, PayrollUserTimesheetSummary>()
  const allUids = new Set<number>([...dayMap.keys(), ...otMap.keys()])
  for (const uid of allUids) {
    let unpaid = 0
    let annual = 0
    let sick = 0
    let trip = 0
    const byDay = dayMap.get(uid)
    if (byDay) {
      for (const types of byDay.values()) {
        const hasWork = types.has('work') || types.has('business_trip')
        if (types.has('business_trip')) trip += 1
        if (!hasWork) {
          if (types.has('unpaid_leave')) unpaid += 1
          else if (types.has('annual_leave')) annual += 1
          else if (types.has('sick_leave')) sick += 1
        }
        // Nghỉ nửa ngày không lương: 0.5 ngày mỗi buổi, kể cả khi buổi còn lại có đi làm
        if (!types.has('unpaid_leave')) {
          if (types.has('half_day_unpaid_am')) unpaid += 0.5
          if (types.has('half_day_unpaid_pm')) unpaid += 0.5
        }
      }
    }
    const ot = Math.round((otMap.get(uid) || 0) * 100) / 100
    out.set(uid, {
      unpaid_leave_days: unpaid,
      annual_leave_days: annual,
      sick_leave_days: sick,
      business_trip_days: trip,
      overtime_hours: ot,
    })
  }
  return out
}
