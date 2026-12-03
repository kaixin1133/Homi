import { describe, expect, it } from 'vitest'
import { formatMYR, myrToSen, parseMYRToSen, senToMyr, splitEvenly } from '../utils/currency'

describe('formatMYR', () => {
  it('formats integer sen as MYR', () => {
    expect(formatMYR(12345)).toBe('RM 123.45')
  })

  it('pads single-digit sen', () => {
    expect(formatMYR(5)).toBe('RM 0.05')
    expect(formatMYR(100)).toBe('RM 1.00')
  })

  it('formats negative amounts with a minus sign', () => {
    expect(formatMYR(-250)).toBe('-RM 2.50')
  })

  it('adds an explicit sign when requested', () => {
    expect(formatMYR(250, { sign: true })).toBe('+RM 2.50')
    expect(formatMYR(-250, { sign: true })).toBe('-RM 2.50')
  })

  it('rejects non-integer sen', () => {
    expect(() => formatMYR(12.5)).toThrow(TypeError)
  })
})

describe('myrToSen / senToMyr', () => {
  it('round-trips typical amounts', () => {
    expect(myrToSen(12.34)).toBe(1234)
    expect(senToMyr(1234)).toBe(12.34)
  })

  it('rounds floating-point noise deterministically', () => {
    expect(myrToSen(0.1 + 0.2)).toBe(30)
  })

  it('handles zero', () => {
    expect(myrToSen(0)).toBe(0)
    expect(formatMYR(0)).toBe('RM 0.00')
  })
})

describe('parseMYRToSen', () => {
  it('parses plain decimals', () => {
    expect(parseMYRToSen('12.34')).toBe(1234)
    expect(parseMYRToSen('12.3')).toBe(1230)
    expect(parseMYRToSen('5')).toBe(500)
  })

  it('parses the RM prefix', () => {
    expect(parseMYRToSen('RM 12.30')).toBe(1230)
    expect(parseMYRToSen('rm9.99')).toBe(999)
  })

  it('rejects invalid input', () => {
    expect(parseMYRToSen('abc')).toBeNull()
    expect(parseMYRToSen('12.345')).toBeNull()
    expect(parseMYRToSen('-5')).toBeNull()
    expect(parseMYRToSen('')).toBeNull()
  })
})

describe('splitEvenly', () => {
  it('splits evenly when divisible', () => {
    expect(splitEvenly(900, 3)).toEqual([300, 300, 300])
  })

  it('distributes the remainder deterministically to the earliest shares', () => {
    expect(splitEvenly(1000, 3)).toEqual([334, 333, 333])
    expect(splitEvenly(101, 4)).toEqual([26, 25, 25, 25])
  })

  it('always reconciles to the original total', () => {
    const shares = splitEvenly(1237, 5)
    expect(shares.reduce((a, b) => a + b, 0)).toBe(1237)
  })

  it('rejects invalid inputs', () => {
    expect(() => splitEvenly(-100, 3)).toThrow(TypeError)
    expect(() => splitEvenly(100, 0)).toThrow(TypeError)
    expect(() => splitEvenly(10.5, 2)).toThrow(TypeError)
  })
})
