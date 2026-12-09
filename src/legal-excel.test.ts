import { describe, expect, it } from 'vitest'
import {
  normalizeIsoDate,
  normalizeMoney,
  normalizePaymentStatus,
  normalizeSignedFlag,
  paymentUpsertKey,
} from './legal-excel'

describe('legal-excel helpers', () => {
  it('normalizes payment status from English and Vietnamese', () => {
    expect(normalizePaymentStatus('')).toBe('pending')
    expect(normalizePaymentStatus('Chờ thanh toán')).toBe('pending')
    expect(normalizePaymentStatus('Đang xử lý')).toBe('processing')
    expect(normalizePaymentStatus('Thanh toán 1 phần')).toBe('partial')
    expect(normalizePaymentStatus('Đã thanh toán')).toBe('paid')
    expect(normalizePaymentStatus('Đã hủy')).toBe('cancelled')
    expect(normalizePaymentStatus('paid')).toBe('paid')
    expect(normalizePaymentStatus('unknown_xyz')).toBeNull()
  })

  it('normalizes signed flag', () => {
    expect(normalizeSignedFlag('Đã ký')).toBe(1)
    expect(normalizeSignedFlag(1)).toBe(1)
    expect(normalizeSignedFlag(true)).toBe(1)
    expect(normalizeSignedFlag('Chưa ký')).toBe(0)
    expect(normalizeSignedFlag('')).toBe(0)
  })

  it('normalizes money values', () => {
    expect(normalizeMoney(1000000000)).toBe(1000000000)
    expect(normalizeMoney('1,000,000,000 đ')).toBe(1000000000)
    expect(normalizeMoney(-500)).toBe(0)
    expect(normalizeMoney('')).toBe(0)
  })

  it('normalizes ISO, DMY, and Excel serial dates', () => {
    expect(normalizeIsoDate('2026-12-09')).toBe('2026-12-09')
    expect(normalizeIsoDate('09/12/2026')).toBe('2026-12-09')
    expect(normalizeIsoDate('9-5-2026')).toBe('2026-05-09')
    expect(normalizeIsoDate(46000)).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(normalizeIsoDate('')).toBeNull()
  })

  it('builds stable payment upsert keys', () => {
    expect(paymentUpsertKey(4, 'DNTT-01', 'Đợt 1', 'Tạm ứng')).toBe('req:4:dntt-01')
    expect(paymentUpsertKey(4, null, 'Đợt 1', 'Tạm ứng')).toBe('desc:4:đợt 1:tạm ứng')
  })
})
