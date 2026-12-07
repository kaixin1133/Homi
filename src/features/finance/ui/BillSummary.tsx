/**
 * Utility Bills overview (matching the Expenses overview card structure):
 * summary stat cards, payment-status rows (green settled / amber partially
 * paid / red unpaid), a payment-completion progress bar with separately
 * labelled monetary and record completion rates, and a single donut chart
 * showing bill distribution by utility type. Built from ACTUAL calculated
 * values. The detailed bill list stays separate (rendered by the caller).
 */
import { PieChart, Pie, Cell, Tooltip, Legend, ResponsiveContainer } from 'recharts'
import { Card } from '../../../components/ui/Card'
import { MujiProgress, MujiStatCard } from './mujiControls'
import { formatMYR } from '../../../utils/currency'
import { chartColour } from './chartPalette'

export interface BillSummaryProps {
  bills: {
    id: string
    description: string
    utilityType: 'electricity' | 'water' | 'internet' | 'other'
    totalSen: number
    status: 'pending' | 'partially_settled' | 'settled'
    dueDate: string | null
    paidSen: number
  }[]
  overdueChecker: (bill: { status: string; dueDate: string | null }) => boolean
}

export function BillSummary({ bills, overdueChecker }: BillSummaryProps) {
  const outstandingBills = bills.filter((b) => b.status !== 'settled')
  const outstandingSen = bills.reduce((acc, b) => acc + Math.max(0, b.totalSen - b.paidSen), 0)
  const overdue = bills.filter((b) => b.status !== 'settled' && overdueChecker(b))
  const paidCount = bills.filter((b) => b.status === 'settled').length
  const totalCount = bills.length
  const recordPercent = totalCount === 0 ? 0 : Math.round((paidCount / totalCount) * 100)
  // Payment amounts actually APPLIED to each bill: min(paidSen, totalSen) so
  // an overpayment can never inflate monetary completion beyond 100%.
  const paidAppliedSen = bills.reduce((acc, b) => acc + Math.min(b.paidSen, b.totalSen), 0)
  // Denominator is the TOTAL bill obligations (sum of totalSen) — paid plus
  // outstanding collapses to 0 for fully paid bills, which produced a false
  // 0% completion. Overpayment is clamped per bill, so this never exceeds 100%.
  const totalBillSen = bills.reduce((acc, b) => acc + b.totalSen, 0)
  const monetaryPercent = totalBillSen === 0 ? 0 : Math.round((paidAppliedSen / totalBillSen) * 100)

  // Payment-status classification (matching the Expenses overview rows):
  // fully settled → outstanding 0 (incl. zero-total bills); partially paid →
  // some money applied but outstanding remains; unpaid → nothing applied.
  // Status amounts are the bill's TOTAL obligation in each bucket so the
  // three rows reconcile with totalBillSen.
  const statusSummary = (() => {
    const summary: Record<'settled' | 'partially_settled' | 'unpaid', { count: number; totalSen: number }> = {
      settled: { count: 0, totalSen: 0 },
      partially_settled: { count: 0, totalSen: 0 },
      unpaid: { count: 0, totalSen: 0 },
    }
    for (const bill of bills) {
      const applied = Math.min(bill.paidSen, bill.totalSen)
      const outstanding = Math.max(0, bill.totalSen - bill.paidSen)
      let bucket: 'settled' | 'partially_settled' | 'unpaid'
      if (bill.totalSen === 0 || outstanding === 0) bucket = 'settled'
      else if (applied > 0) bucket = 'partially_settled'
      else bucket = 'unpaid'
      summary[bucket].count += 1
      summary[bucket].totalSen += bill.totalSen
    }
    return summary
  })()

  // Per-utility-type distribution (task section 2C): grouped by the bill's
  // own utilityType, summed in integer sen, integer percent (safe division).
  const typeTotals = (() => {
    const totals = new Map<string, number>()
    for (const bill of bills) {
      const key = bill.utilityType
      totals.set(key, (totals.get(key) ?? 0) + bill.totalSen)
    }
    const grand = [...totals.values()].reduce((acc, v) => acc + v, 0)
    return [...totals.keys()].sort().map((type) => {
      const totalSen = totals.get(type) ?? 0
      const label = type.charAt(0).toUpperCase() + type.slice(1)
      return { type, label, totalSen, percent: grand === 0 ? 0 : Math.round((totalSen / grand) * 100) }
    })
  })()

  const typeDonutData = typeTotals.filter((slice) => slice.totalSen > 0)

  return (
    <div className="space-y-4">
      {/* Unified Utility Bills overview card (task section 2): summary,
          payment progress, then the per-utility-type distribution donut. */}
      <Card title="Utility Bills overview">
        {/* A. Summary — payments actually made (min of paid vs total per bill,
            so overpayment can never inflate completion past 100%). */}
        <div className="grid grid-cols-2 gap-3">
          <MujiStatCard
            label="Total utility bills"
            value={formatMYR(bills.reduce((acc, b) => acc + b.totalSen, 0))}
            hint={`${totalCount} recorded`}
          />
          <MujiStatCard
            label="Total paid"
            value={formatMYR(paidAppliedSen)}
            hint="Across all bills"
            tone="good"
          />
          <MujiStatCard
            label="Outstanding amount"
            value={formatMYR(outstandingSen)}
            hint={`${outstandingBills.length} open bills`}
            tone={outstandingSen > 0 ? 'warn' : 'good'}
          />
          <MujiStatCard
            label="Payment completion"
            value={`${monetaryPercent}%`}
            hint="Of total bill amount"
            tone={monetaryPercent >= 80 ? 'good' : monetaryPercent > 0 ? 'warn' : 'default'}
          />
        </div>

        {/* B. Payment progress — paid vs outstanding horizontal bar */}
        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between text-xs text-forest/60">
            <span>Paid {formatMYR(paidAppliedSen)}</span>
            <span>Outstanding {formatMYR(outstandingSen)}</span>
          </div>
          <MujiProgress
            label="Payment completion"
            percent={monetaryPercent}
            tone={monetaryPercent >= 80 ? 'ok' : monetaryPercent > 0 ? 'warn' : 'over'}
            detail={`${formatMYR(paidAppliedSen)} paid of ${formatMYR(totalBillSen)}${monetaryPercent === 100 ? ' — fully paid' : ''}`}
          />
          <p className="mt-2 text-xs text-forest/60">
            {monetaryPercent === 100
              ? 'All utility bills are fully paid.'
              : `Record completion: ${recordPercent}% (${paidCount} of ${totalCount} bills fully paid)`}
          </p>
        </div>

        {/* C. Payment-status rows — matching the Expenses overview design.
            Classification from ACTUAL linked payments per bill:
            fully settled → outstanding 0 (incl. zero-total bills);
            partially paid → some payment recorded, outstanding remains;
            unpaid → no payment recorded. Green/amber/red respectively. */}
        <div className="mt-4">
          <p className="mb-2 text-sm font-medium text-forest">Payment status</p>
          {bills.length === 0 ? (
            <p className="text-sm text-forest/60">No bills in the current view.</p>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3 rounded-control border border-[#7C8A6E]/40 bg-[#EAE9DC] px-3 py-2">
                <span className="text-sm font-medium text-[#5C6B50]">Fully settled</span>
                <span className="text-right text-sm">
                  <span className="font-bold text-[#5C6B50]">{formatMYR(statusSummary.settled.totalSen)}</span>
                  <span className="block text-xs text-forest/60">
                    {statusSummary.settled.count} of {bills.length} bills
                  </span>
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-control border border-[#8A7358]/40 bg-[#EFE7D8] px-3 py-2">
                <span className="text-sm font-medium text-[#8A7358]">Partially paid</span>
                <span className="text-right text-sm">
                  <span className="font-bold text-[#8A7358]">{formatMYR(statusSummary.partially_settled.totalSen)}</span>
                  <span className="block text-xs text-forest/60">
                    {statusSummary.partially_settled.count}{' '}
                    {statusSummary.partially_settled.count === 1 ? 'bill' : 'bills'}
                  </span>
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-control border border-[#B87961]/40 bg-[#F3E4DC] px-3 py-2">
                <span className="text-sm font-medium text-[#B87961]">Unpaid</span>
                <span className="text-right text-sm">
                  <span className="font-bold text-[#B87961]">{formatMYR(statusSummary.unpaid.totalSen)}</span>
                  <span className="block text-xs text-forest/60">
                    {statusSummary.unpaid.count}{' '}
                    {statusSummary.unpaid.count === 1 ? 'bill' : 'bills'}
                  </span>
                </span>
              </div>
            </div>
          )}
        </div>

        {/* D. Per-utility-type distribution donut — the ONLY donut in this section */}
        <div className="mt-4">
          <p className="mb-2 text-sm font-medium text-forest">Bill distribution by utility</p>
          {typeDonutData.length === 0 ? (
            <p className="text-sm text-forest/60">No bills recorded yet.</p>
          ) : (
            <>
              <div
                className="h-48 w-full"
                role="img"
                aria-label={`Utility bills by type: ${typeTotals.map((t) => `${t.label} ${formatMYR(t.totalSen)} (${t.percent}%)`).join('; ')}`}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={typeDonutData} dataKey="totalSen" nameKey="label" innerRadius="50%" outerRadius="80%">
                      {typeDonutData.map((slice, index) => (
                        <Cell key={slice.type} fill={chartColour(index)} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(value) => formatMYR(Number(value))} />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-3 text-xs text-forest/70">
                {typeTotals.map((t) => `${t.label}: ${formatMYR(t.totalSen)} (${t.percent}%)`).join('; ')}.
                Total {formatMYR(totalBillSen)}.
              </p>
            </>
          )}
        </div>
      </Card>

      {overdue.length > 0 && (
        <div className="rounded-card border border-[#B87961]/50 bg-[#F3E4DC] p-3 text-sm" role="alert">
          <p className="font-semibold text-[#B87961]">
            {overdue.length} bill{overdue.length === 1 ? ' is' : 's are'} overdue
          </p>
          <p className="mt-0.5 text-xs text-forest/70">{overdue.map((b) => b.description).join(', ')}</p>
        </div>
      )}

    </div>
  )
}
