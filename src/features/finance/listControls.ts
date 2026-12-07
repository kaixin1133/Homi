/**
 * Finance list filtering/search/sorting primitives (UX refinement).
 * Pure functions — every Finance section uses these so behaviour is
 * consistent and testable. No component code here (react-refresh rule).
 */

export type SortDirection = 'asc' | 'desc'

export interface SortOption<T> {
  key: string
  label: string
  compare: (a: T, b: T) => number
}

/** Generic filter+sort pipeline for Finance lists. */
export function applyListControls<T>(
  records: T[],
  options: {
    search?: string
    searchFields?: (record: T) => string[]
    filters?: ((record: T) => boolean)[]
    sort?: { compare: (a: T, b: T) => number; direction: SortDirection }
  },
): T[] {
  let result = records
  const search = options.search?.trim().toLowerCase()
  if (search && options.searchFields) {
    result = result.filter((record) =>
      options.searchFields!(record).some((field) => field.toLowerCase().includes(search)),
    )
  }
  for (const filter of options.filters ?? []) {
    result = result.filter(filter)
  }
  if (options.sort) {
    const dir = options.sort.direction === 'desc' ? -1 : 1
    result = [...result].sort((a, b) => options.sort!.compare(a, b) * dir)
  }
  return result
}

/** Convenience comparators for common Finance fields. */
export const byStringField = <T,>(get: (r: T) => string) => (a: T, b: T) => get(a).localeCompare(get(b))
export const byNumberField = <T,>(get: (r: T) => number) => (a: T, b: T) => get(a) - get(b)
