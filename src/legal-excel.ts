/**
 * Chuẩn hóa dữ liệu xuất / import Excel cho Gói thầu (giá trị HĐ) và Tình trạng thanh toán.
 * Logic thuần — route trong src/index.tsx dùng để validate & upsert.
 */

export type PaymentStatus = 'pending' | 'processing' | 'partial' | 'paid' | 'cancelled'

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  pending: 'Chờ thanh toán',
  processing: 'Đang xử lý',
  partial: 'Thanh toán 1 phần',
  paid: 'Đã thanh toán',
  cancelled: 'Đã hủy',
}

function fold(s: unknown): string {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .trim()
}

export function normalizePaymentStatus(raw: unknown): PaymentStatus | null {
  const v = fold(raw)
  if (!v) return 'pending'
  if (v === 'pending' || v.includes('cho thanh toan') || v === 'chua thanh toan') return 'pending'
  if (v === 'processing' || v.includes('dang xu ly')) return 'processing'
  if (v === 'partial' || v.includes('1 phan') || v.includes('mot phan')) return 'partial'
  if (v === 'paid' || v.includes('da thanh toan') || v === 'hoan thanh') return 'paid'
  if (v === 'cancelled' || v === 'canceled' || v.includes('da huy') || v === 'huy') return 'cancelled'
  return null
}

export function normalizeSignedFlag(raw: unknown): 0 | 1 {
  if (raw === true || raw === 1) return 1
  const v = fold(raw)
  if (v === '1' || v === 'true' || v === 'da ky' || v === 'co' || v === 'yes' || v === 'x') return 1
  return 0
}

export function normalizeMoney(raw: unknown): number {
  if (raw == null || raw === '') return 0
  if (typeof raw === 'number') return Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : 0
  const cleaned = String(raw).trim().replace(/[,\s₫đVNDvnd]/g, '')
  const n = Number(cleaned)
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0
}

/** Chấp nhận YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, hoặc Excel serial date. Rỗng → null. */
export function normalizeIsoDate(raw: unknown): string | null {
  if (raw == null || raw === '') return null
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000 && raw < 90000) {
    const ms = Math.round((raw - 25569) * 86400 * 1000)
    const d = new Date(ms)
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10)
  }
  const s = String(raw).trim()
  if (!s) return null
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s)
  if (iso) {
    const [, y, m, d] = iso
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
  }
  const dmy = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/.exec(s)
  if (dmy) {
    const [, d, m, y] = dmy
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
  }
  return null
}

export function paymentUpsertKey(projectId: number, requestNumber: string | null, paymentPhase: string | null, description: string): string {
  const req = String(requestNumber || '').trim().toLowerCase()
  if (req) return `req:${projectId}:${req}`
  const phase = String(paymentPhase || '').trim().toLowerCase()
  const desc = String(description || '').trim().toLowerCase()
  return `desc:${projectId}:${phase}:${desc}`
}
