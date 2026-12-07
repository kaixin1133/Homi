import { describe, expect, it } from 'vitest'
import { getOccurrences, validateRecurrence } from '../utils/chores/recurrence'
import type { Chore } from '../types/chores'

// Test fixture chores — clearly identifiable test data.
function chore(id: string, startDate: string, pattern: Chore['recurrence']['pattern']): Chore {
  return { id, title: `Test chore ${id}`, workloadPoints: 10, startDate, recurrence: { pattern } }
}

describe('validateRecurrence', () => {
  it('accepts the four supported patterns', () => {
    for (const pattern of ['one-time', 'daily', 'weekly', 'monthly'] as const) {
      expect(validateRecurrence('2026-12-01', { pattern })).toBeNull()
    }
  })

  it('rejects a custom pattern with a clear reason', () => {
    const error = validateRecurrence('2026-12-01', { pattern: 'custom' })
    expect(error).not.toBeNull()
    expect(error!.message).toContain('not supported')
  })

  it('rejects an invalid start date', () => {
    const error = validateRecurrence('2026-02-30', { pattern: 'daily' })
    expect(error).not.toBeNull()
    expect(error!.message).toContain('start date')
  })
})

describe('getOccurrences — one-time', () => {
  it('returns the start date when it falls inside the window', () => {
    const outcome = getOccurrences(chore('c1', '2026-12-10', 'one-time'), '2026-12-01', '2026-12-31')
    expect(outcome.valid).toBe(true)
    if (outcome.valid) expect(outcome.occurrences).toEqual(['2026-12-10'])
  })

  it('returns no occurrences when the start date is outside the window', () => {
    const outcome = getOccurrences(chore('c1', '2026-11-15', 'one-time'), '2026-12-01', '2026-12-31')
    expect(outcome.valid).toBe(true)
    if (outcome.valid) expect(outcome.occurrences).toEqual([])
  })

  it('includes the start date on exact window boundaries', () => {
    const edgeStart = getOccurrences(chore('c1', '2026-12-01', 'one-time'), '2026-12-01', '2026-12-31')
    const edgeEnd = getOccurrences(chore('c2', '2026-12-31', 'one-time'), '2026-12-01', '2026-12-31')
    expect(edgeStart.valid && edgeStart.occurrences).toEqual(['2026-12-01'])
    expect(edgeEnd.valid && edgeEnd.occurrences).toEqual(['2026-12-31'])
  })
})

describe('getOccurrences — daily', () => {
  it('returns every calendar day in the window', () => {
    const outcome = getOccurrences(chore('c1', '2026-12-01', 'daily'), '2026-12-01', '2026-12-04')
    expect(outcome.valid && outcome.occurrences).toEqual(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'])
  })

  it('starts mid-cycle aligned to the start date', () => {
    const outcome = getOccurrences(chore('c1', '2026-11-28', 'daily'), '2026-12-02', '2026-12-03')
    expect(outcome.valid && outcome.occurrences).toEqual(['2026-12-02', '2026-12-03'])
  })

  it('crosses month boundaries correctly', () => {
    const outcome = getOccurrences(chore('c1', '2026-01-30', 'daily'), '2026-01-30', '2026-02-02')
    expect(outcome.valid && outcome.occurrences).toEqual(['2026-01-30', '2026-01-31', '2026-02-01', '2026-02-02'])
  })
})

describe('getOccurrences — weekly', () => {
  it('returns weekly occurrences on the same weekday', () => {
    // 2026-12-01 is a Tuesday.
    const outcome = getOccurrences(chore('c1', '2026-12-01', 'weekly'), '2026-12-01', '2026-12-22')
    expect(outcome.valid && outcome.occurrences).toEqual(['2026-12-01', '2026-12-08', '2026-12-15', '2026-12-22'])
  })

  it('keeps the start weekday when the window begins mid-cycle', () => {
    const outcome = getOccurrences(chore('c1', '2026-11-17', 'weekly'), '2026-12-01', '2026-12-09')
    // Start Tuesdays: 17 Nov, 24 Nov, 1 Dec, 8 Dec — window captures 1 & 8 Dec.
    expect(outcome.valid && outcome.occurrences).toEqual(['2026-12-01', '2026-12-08'])
  })

  it('crosses February without weekday drift', () => {
    // 2028-02-01 is a Tuesday; 2028 is a leap year, so 29 days follow.
    const outcome = getOccurrences(chore('c1', '2028-02-01', 'weekly'), '2028-02-01', '2028-03-07')
    expect(outcome.valid && outcome.occurrences).toEqual(['2028-02-01', '2028-02-08', '2028-02-15', '2028-02-22', '2028-02-29', '2028-03-07'])
  })
})

describe('getOccurrences — monthly', () => {
  it('returns monthly occurrences on the same day-of-month', () => {
    const outcome = getOccurrences(chore('c1', '2026-01-15', 'monthly'), '2026-01-01', '2026-04-30')
    expect(outcome.valid && outcome.occurrences).toEqual(['2026-01-15', '2026-02-15', '2026-03-15', '2026-04-15'])
  })

  it('clamps month-end dates in shorter months', () => {
    const outcome = getOccurrences(chore('c1', '2026-01-31', 'monthly'), '2026-01-01', '2026-04-30')
    expect(outcome.valid && outcome.occurrences).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30'])
  })

  it('includes leap-year February 29', () => {
    const outcome = getOccurrences(chore('c1', '2028-01-31', 'monthly'), '2028-01-01', '2028-03-31')
    expect(outcome.valid && outcome.occurrences).toEqual(['2028-01-31', '2028-02-29', '2028-03-31'])
  })

  it('does not drift after a clamped month (Jan 31 anchor keeps Mar 31)', () => {
    // Anchored derivation: Feb clamps to 28, but March returns to 31.
    const outcome = getOccurrences(chore('c1', '2026-01-31', 'monthly'), '2026-02-01', '2026-03-31')
    expect(outcome.valid && outcome.occurrences).toEqual(['2026-02-28', '2026-03-31'])
  })

  it('returns February 28 in a non-leap year', () => {
    const outcome = getOccurrences(chore('c1', '2026-01-31', 'monthly'), '2026-01-01', '2026-02-28')
    expect(outcome.valid && outcome.occurrences).toEqual(['2026-01-31', '2026-02-28'])
  })
})

describe('getOccurrences — window and validation errors', () => {
  it('rejects a window whose start is after its end', () => {
    const outcome = getOccurrences(chore('c1', '2026-12-01', 'daily'), '2026-12-10', '2026-12-01')
    expect(outcome.valid).toBe(false)
    if (!outcome.valid) expect(outcome.message).toContain('must not be after')
  })

  it('rejects malformed window bounds', () => {
    const badStart = getOccurrences(chore('c1', '2026-12-01', 'daily'), 'not-a-date', '2026-12-31')
    const badEnd = getOccurrences(chore('c1', '2026-12-01', 'daily'), '2026-12-01', '2026-13-01')
    expect(badStart.valid).toBe(false)
    expect(badEnd.valid).toBe(false)
  })

  it('rejects an invalid recurrence configuration', () => {
    const outcome = getOccurrences(chore('c1', '2026-02-30', 'daily'), '2026-12-01', '2026-12-31')
    expect(outcome.valid).toBe(false)
  })

  it('never produces duplicate occurrences', () => {
    const outcome = getOccurrences(chore('c1', '2026-01-31', 'monthly'), '2025-12-31', '2027-03-31')
    expect(outcome.valid).toBe(true)
    if (outcome.valid) {
      const unique = new Set(outcome.occurrences)
      expect(unique.size).toBe(outcome.occurrences.length)
      // 15 month-end dates: Jan 2026 (start) through Mar 2027 inclusive.
      expect(outcome.occurrences.length).toBe(15)
    }
  })
})
