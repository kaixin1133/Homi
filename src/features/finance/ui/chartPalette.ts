/**
 * Shared chart palette (Finance).
 * One vivid, colour-blind-considerate set used by every Finance chart —
 * expense donuts, utility-bill donuts, analytics breakdowns and any future
 * per-series colouring. Distinct hues replace the earlier monochrome brown
 * series so adjacent categories are always distinguishable.
 *
 * The amber/green budget progress pair (spent/remaining) keeps its dedicated
 * colours in CategoryBudgetChart — those encode meaning, not category identity.
 */
export const CHART_PALETTE = [
  '#D97706', // amber 600 — warm orange
  '#0E7490', // cyan 700 — deep teal
  '#7C3AED', // violet 600 — purple
  '#16A34A', // green 600 — emerald
  '#DC2626', // red 600 — crimson
  '#2563EB', // blue 600 — royal blue
  '#DB2777', // pink 600 — magenta
  '#CA8A04', // yellow 600 — gold
  '#0D9488', // teal 600 — sea green
  '#EA580C', // orange 600 — tangerine
] as const

/** Stable colour for a category slice: index-based, wrapping safely. */
export function chartColour(index: number): string {
  return CHART_PALETTE[index % CHART_PALETTE.length]!
}
