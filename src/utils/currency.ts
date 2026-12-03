/**
 * Monetary conventions (see PROJECT_CONTEXT.md §9):
 * - Currency: Malaysian Ringgit (MYR).
 * - Storage: integer sen (1 MYR = 100 sen).
 * - Avoid floating-point arithmetic for stored values.
 */

/** Converts a decimal MYR amount (e.g. 12.34) to integer sen (1234). */
export function myrToSen(amount: number): number {
  return Math.round(amount * 100)
}

/** Converts integer sen (1234) to a decimal MYR amount (12.34). */
export function senToMyr(sen: number): number {
  return sen / 100
}

/** Formats integer sen as a MYR string, e.g. 12345 -> "RM 123.45". */
export function formatMYR(sen: number, options?: { sign?: boolean }): string {
  if (!Number.isInteger(sen)) {
    throw new TypeError(`Amount must be integer sen, received: ${sen}`)
  }
  const sign = options?.sign ? (sen < 0 ? '-' : '+') : sen < 0 ? '-' : ''
  const absolute = Math.abs(sen)
  const ringgit = Math.floor(absolute / 100)
  const remainder = absolute % 100
  return `${sign}RM ${ringgit}.${String(remainder).padStart(2, '0')}`
}

/** Parses user text like "RM 12.30", "12.3", "0.05" into integer sen. */
export function parseMYRToSen(input: string): number | null {
  const cleaned = input.replace(/[Rr][Mm]\s?/g, '').trim()
  if (cleaned === '') return null
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null
  const [whole, fraction = ''] = cleaned.split('.')
  const sen = Number(whole) * 100 + Number((fraction + '00').slice(0, 2))
  return sen
}

/**
 * Splits an integer-sen total into `parts` near-equal shares, distributing
 * the rounding remainder deterministically to the lowest-indexed shares.
 * The sum of the result always equals the original total.
 */
export function splitEvenly(totalSen: number, parts: number): number[] {
  if (!Number.isInteger(totalSen) || totalSen < 0) {
    throw new TypeError(`Total must be a non-negative integer of sen, received: ${totalSen}`)
  }
  if (!Number.isInteger(parts) || parts <= 0) {
    throw new TypeError(`Parts must be a positive integer, received: ${parts}`)
  }
  const base = Math.floor(totalSen / parts)
  const remainder = totalSen % parts
  return Array.from({ length: parts }, (_, i) => base + (i < remainder ? 1 : 0))
}
