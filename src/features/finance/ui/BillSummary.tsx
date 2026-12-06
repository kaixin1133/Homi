/**
 * Utility bill summary visualisation (UX refinement section 3).
 * Differentiated status colours (green settled / amber outstanding / muted
 * red overdue / taupe informational), a settled-vs-outstanding donut chart
 * built from ACTUAL calculated values, and completion percentage.
 * The detailed bill list stays separate (rendered by the caller).
 */
import { PieChart, Pie, Cell, Tooltip, Legend, ResponsiveContainer } from 'recharts'
import { Card } from '../../../components/ui/Card'
import { MujiProgress } from './mujiControls'
import { formatMYR } from '../../../utils/currency'

export interface BillSummaryProps {
  bills: {
    id: string
    description: string
    totalSen: number
    status: 'pending' | 'partially_settled' | 'settled'
    dueDate: string | null
    paidSen: number
  }[]
  overdueChecker: (bill: { status: string; dueDate: string | null }) => boolean
}

const COLOURS = {
  settled: '#7C8A6E', // muted green
  outstanding: '#8A7358', // amber-taupe
  overdue: '#B87961', // muted red (terracotta)
} as const

export function BillSummary({ bills, overdueChecker }: BillSummaryProps) {
  const settledSen = bills.filter((b) => b.status === 'settled').reduce((acc, b) => acc + b.totalSen, 0)
  const outstandingBills = bills.filter((b) => b.status !== 'settled')
  const outstandingSen = bills.reduce((acc, b) => acc + Math.max(0, b.totalSen - b.paidSen), 0)
  const overdue = bills.filter((b) => b.status !== 'settled' && overdueChecker(b))
  const paidCount = bills.filter((b) => b.status === 'settled').length
  const totalCount = bills.length
  const recordPercent = totalCount === 0 ? 0 : Math.round((paidCount / totalCount) * 100)
  const monetaryPercent =
    settledSen + outstandingSen === 0 ? 0 : Math.round((settledSen / (settledSen + outstandingSen)) * 100)

  const donutData = [
    { name: 'Settled', value: settledSen },
    { name: 'Outstanding', value: outstandingSen },
  ].filter((slice) => slice.value > 0)

  return (
    <div className="space-y-4">
      {/* Differentiated status cards — NOT identical brown */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-card border border-[#7C8A6E]/40 bg-[#EAE9DC] p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-[#5C6B50]">Settled</p>
          <p className="mt-1 text-xl font-bold text-[#5C6B50]">{formatMYR(settledSen)}</p>
          <p className="mt-0.5 text-xs text-forest/60">{paidCount} of {totalCount} bills paid</p>
        </div>
        <div className="rounded-card border border-[#8A7358]/40 bg-[#EFE7D8] p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-[#8A7358]">Outstanding</p>
          <p className="mt-1 text-xl font-bold text-[#8A7358]">{formatMYR(outstandingSen)}</p>
          <p className="mt-0.5 text-xs text-forest/60">{outstandingBills.length} open bills</p>
        </div>
      </div>

      {overdue.length > 0 && (
        <div className="rounded-card border border-[#B87961]/50 bg-[#F3E4DC] p-3 text-sm" role="alert">
          <p className="font-semibold text-[#B87961]">
            {overdue.length} bill{overdue.length === 1 ? ' is' : 's are'} overdue
          </p>
          <p className="mt-0.5 text-xs text-forest/70">{overdue.map((b) => b.description).join(', ')}</p>
        </div>
      )}

      {/* Donut: settled vs outstanding, using actual calculated values */}
      <Card title="Bill status — settled versus outstanding">
        {donutData.length === 0 ? (
          <p className="text-sm text-forest/60">No bills recorded yet.</p>
        ) : (
          <>
            <div className="h-48 w-full" role="img" aria-label={`Utility bill settlement: settled ${formatMYR(settledSen)}, outstanding ${formatMYR(outstandingSen)}`}>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={donutData} dataKey="value" nameKey="name" innerRadius="50%" outerRadius="80%">
                    {donutData.map((slice) => (
                      <Cell key={slice.name} fill={slice.name === 'Settled' ? COLOURS.settled : COLOURS.outstanding} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(value) => formatMYR(Number(value))} />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            </div>
            {/* Monetary completion — money settled, distinct from record completion */}
            <MujiProgress
              label="Monetary payment completion"
              percent={monetaryPercent}
              tone={monetaryPercent >= 80 ? 'ok' : monetaryPercent >= 40 ? 'warn' : 'over'}
              detail={`${formatMYR(settledSen)} settled of ${formatMYR(settledSen + outstandingSen)}`}
            />
            <p className="mt-2 text-xs text-forest/60">
              Monetary completion {monetaryPercent}% ({formatMYR(settledSen)} of {formatMYR(settledSen + outstandingSen)}) ·
              Record completion {recordPercent}% ({paidCount} of {totalCount} bills fully paid)
            </p>
          </>
        )}
      </Card>
    </div>
  )
}
