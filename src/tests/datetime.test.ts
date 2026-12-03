import { describe, expect, it } from 'vitest'
import { daysUntil, formatDate, formatDateTime, formatMonth, parseDateOnly } from '../utils/datetime'

// Fixed reference point: 2026-12-02T12:00:00Z in every test.
const REF = new Date('2026-12-02T12:00:00Z')

describe('formatDate / formatDateTime / formatMonth', () => {
  it('formats a date in Asia/Kuala_Lumpur regardless of system timezone', () => {
    // 2026-12-02T12:00:00Z is 2026-12-02 20:00 in MYT.
    expect(formatDate(REF)).toBe('2 Dec 2026')
    expect(formatDateTime(REF)).toBe('2 Dec 2026, 8:00 pm')
    expect(formatMonth(REF)).toBe('Dec 2026')
  })

  it('rolls to the next MYT day for late-UTC times', () => {
    // 2026-12-02T23:30:00Z is 2026-12-03 07:30 in MYT.
    expect(formatDate(new Date('2026-12-02T23:30:00Z'))).toBe('3 Dec 2026')
  })
})

describe('daysUntil', () => {
  it('counts whole days to a future date', () => {
    expect(daysUntil(new Date('2026-12-05T12:00:00Z'), REF)).toBe(3)
  })

  it('is negative for past dates', () => {
    expect(daysUntil(new Date('2026-11-30T12:00:00Z'), REF)).toBe(-2)
  })

  it('is zero on the same instant', () => {
    expect(daysUntil(REF, REF)).toBe(0)
  })
})

describe('parseDateOnly', () => {
  it('parses a valid calendar date', () => {
    const date = parseDateOnly('2026-12-02')
    expect(date).not.toBeNull()
    expect(date!.getUTCFullYear()).toBe(2026)
    expect(date!.getUTCMonth()).toBe(11)
    expect(date!.getUTCDate()).toBe(2)
  })

  it('rejects malformed input', () => {
    expect(parseDateOnly('2026/12/02')).toBeNull()
    expect(parseDateOnly('2026-13-01')).toBeNull()
    expect(parseDateOnly('2026-12-32')).toBeNull()
    expect(parseDateOnly('')).toBeNull()
  })
})
