/**
 * Category budget stacked bar chart (budget redesign).
 * One horizontal bar per budget category. The SPENT segment gets a vivid
 * per-category accent colour (same palette family as the Analytics charts —
 * distinguishable from the beige page background) and the REMAINING segment
 * is a soft tinted track, so usage reads at a glance. Full bar length =
 * planned budget. Over-budget categories fill the whole bar and report the
 * excess separately — a remaining segment is never rendered negative.
 */
import { Card } from '../../../components/ui/Card'
import { Bar, BarChart, Cell, LabelList, ResponsiveContainer, XAxis, YAxis } from 'recharts'
import { formatMYR } from '../../../utils/currency'
import type { BudgetCategory } from '../budgets'

/** Vivid per-category accents (vibrant but warm — same family as the
 * Analytics donut palette, saturated enough to stand out on ivory/oat). */
const CATEGORY_ACCENTS: Record<string, string> = {
  groceries: '#E09738', // amber orange
  rent: '#B87961', // terracotta
  internet: '#5B7FA6', // steel blue
  household_supplies: '#7C8A6E', // moss green
  cleaning: '#9B6BA3', // plum
  maintenance: '#C25B4E', // brick red
  other: '#A8722E', // ochre brown
  'utility:electricity': '#D9A441', // electric amber
  'utility:water': '#4E93B8', // water blue
  'utility:internet': '#5B7FA6', // steel blue
  'utility:other': '#8A9A5B', // sage
}
const FALLBACK_ACCENTS = ['#E09738', '#5B7FA6', '#9B6BA3', '#C25B4E', '#7C8A6E', '#B87961']
const REMAINING_TRACK = '#DCE4D4' // soft tinted green track for remaining

function accentFor(category: string, index: number): string {
  return CATEGORY_ACCENTS[category] ?? FALLBACK_ACCENTS[index % FALLBACK_ACCENTS.length]!
}

export interface CategoryBarDatum {
  category: BudgetCategory
  plannedSen: number
  spentSen: number
  remainingSen: number
}

export interface CategoryBudgetChartProps {
  /** Bars in display order. */
  data: CategoryBarDatum[]
  categoryLabel: (category: string) => string
  /** Empty state when the household has no budgets. */
}

/** Single category row: label + amounts + stacked bar. */
function CategoryBarRow({ datum, label, accent }: { datum: CategoryBarDatum; label: string; accent: string }) {
  const over = datum.spentSen > datum.plannedSen
  const spentWidth = datum.plannedSen === 0 ? 0 : Math.min(100, (datum.spentSen / datum.plannedSen) * 100)
  const remainingWidth = Math.max(0, 100 - spentWidth)
  const usagePercent = datum.plannedSen === 0 ? null : Math.round((datum.spentSen / datum.plannedSen) * 100)
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="flex items-center gap-2 text-sm font-semibold text-forest">
          <span aria-hidden="true" className="inline-block size-3 rounded-sm" style={{ backgroundColor: accent }} />
          {label}
          {over && <span className="font-bold text-[#B87961]">Over budget</span>}
        </p>
        <p className="text-xs text-forest/60">Planned {formatMYR(datum.plannedSen)}</p>
      </div>
      <div
        className="flex h-6 w-full overflow-hidden rounded-control border border-[#A99A88]/30 bg-[#EFEAD9]"
        role="img"
        aria-label={`${label}: spent ${formatMYR(datum.spentSen)}, remaining ${formatMYR(Math.max(0, datum.remainingSen))}${over ? `, over budget by ${formatMYR(-datum.remainingSen)}` : ''} of planned ${formatMYR(datum.plannedSen)}`}
      >
        <div className="h-full" style={{ width: `${spentWidth}%`, backgroundColor: accent }} />
        <div className="h-full" style={{ width: `${remainingWidth}%`, backgroundColor: REMAINING_TRACK }} />
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs">
        <span className="font-semibold" style={{ color: accent }}>
          Spent {formatMYR(datum.spentSen)}
        </span>
        <span className="text-forest/70">
          {over
            ? <>Over by <span className="font-semibold text-[#B87961]">{formatMYR(-datum.remainingSen)}</span></>
            : <>Remaining {formatMYR(datum.remainingSen)}</>}
          {usagePercent !== null && <span className="ml-2 text-forest/50">{usagePercent}% used</span>}
        </span>
      </div>
    </div>
  )
}

/**
 * Budget categories overview. Div-based bars (keyboard/screen-reader
 * friendly) so every segment is text-describable; each category keeps its
 * own accent colour across sessions and matches the Analytics palette.
 */
export function CategoryBudgetChart({ data, categoryLabel }: CategoryBudgetChartProps) {
  if (data.length === 0) return null
  return (
    <Card title="Category budgets">
      <div className="space-y-4">
        {data.map((datum, index) => (
          <CategoryBarRow
            key={datum.category}
            datum={datum}
            label={categoryLabel(datum.category)}
            accent={accentFor(datum.category, index)}
          />
        ))}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[#A99A88]/30 pt-3 text-xs text-forest/70">
          <span className="text-forest/60">Bar = planned budget ·</span>
          <span>coloured segment = spent ·</span>
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block size-3 rounded-sm" style={{ backgroundColor: REMAINING_TRACK }} /> pale track = remaining
          </span>
        </div>
        <p className="text-xs text-forest/60">
          {data.map((d) => `${categoryLabel(d.category)}: spent ${formatMYR(d.spentSen)}, remaining ${formatMYR(Math.max(0, d.remainingSen))} of ${formatMYR(d.plannedSen)}`).join('; ')}.
        </p>
      </div>
    </Card>
  )
}

/** Recharts horizontal stacked bar — kept for potential future chart use; the
 * accessible div-based rows above are the rendered default. */
export function CategoryBudgetChartRecharts({ data, categoryLabel }: CategoryBudgetChartProps) {
  const rows = data.map((d) => ({
    name: categoryLabel(d.category),
    spent: Math.min(d.spentSen, d.plannedSen),
    remaining: Math.max(0, d.remainingSen),
    accent: accentFor(d.category, data.indexOf(d)),
  }))
  return (
    <ResponsiveContainer width="100%" height={rows.length * 48 + 40}>
      <BarChart data={rows} layout="vertical" margin={{ left: 8, right: 8 }}>
        <XAxis type="number" hide />
        <YAxis type="category" dataKey="name" width={120} tick={{ fontSize: 12 }} />
        <Bar dataKey="spent" stackId="b" radius={[0, 0, 0, 0]}>
          {rows.map((row) => (
            <Cell key={row.name} fill={row.accent} />
          ))}
        </Bar>
        <Bar dataKey="remaining" stackId="b" fill={REMAINING_TRACK}>
          <LabelList dataKey="remaining" formatter={(label: unknown) => (typeof label === 'number' && label > 0 ? formatMYR(label) : '')} />
        </Bar>
        {rows.map((row) => (
          <Cell key={`${row.name}-track`} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  )
}
