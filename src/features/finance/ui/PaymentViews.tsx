import { formatMYR } from '../../../utils/currency'
import { monetaryCompletionRate, recordCompletionRate } from '../analytics'
import { PieChart, Pie, Cell, Tooltip, Legend, ResponsiveContainer } from 'recharts'
import { MujiProgress } from './mujiControls'
import { Card } from '../../../components/ui/Card'
import { StatusIndicator } from '../../../components/ui/StatusIndicator'
import { Button } from '../../../components/ui/Button'
import {
  deriveStatusFromPayments,
  outstandingBalance,
  type ObligationSummary,
  type Payment,
} from '../payments'
import type { SuggestedTransfer } from '../settlements'
import { formatExpenseDate } from './display'

import { OBLIGATION_LABELS } from './display'

export interface PaymentListProps {
  payments: Payment[]
  memberNames: Record<string, string>
  obligationLabel: (type: ObligationSummary['type'], id: string) => string
  onSelect: (payment: Payment) => void
}

/** Payment history list (Part 9 view B). */
export function PaymentList({ payments, memberNames, obligationLabel, onSelect }: PaymentListProps) {
  const nameOf = (userId: string) => memberNames[userId] ?? userId
  return (
    <ul className="space-y-3" aria-label="Payments">
      {payments.map((p) => (
        <li key={p.id}>
          <Card className="transition-shadow hover:shadow-md">
            <button
              type="button"
              onClick={() => onSelect(p)}
              className="flex w-full flex-col gap-2 text-left"
              aria-label={`View payment of ${formatMYR(p.amountSen)}`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">
                    {nameOf(p.payerUserId)} → {obligationLabel(p.obligationType, p.obligationId)}
                  </p>
                  <p className="mt-0.5 text-xs text-forest/60">
                    {OBLIGATION_LABELS[p.obligationType]} · {formatExpenseDate(p.paymentDate)}
                    {p.recipientUserId && ` · to ${nameOf(p.recipientUserId)}`}
                  </p>
                </div>
                <p className="shrink-0 text-sm font-bold">{formatMYR(p.amountSen)}</p>
              </div>
              <StatusIndicator tone="success">Recorded</StatusIndicator>
            </button>
          </Card>
        </li>
      ))}
    </ul>
  )
}

export interface PaymentOverviewProps {
  obligations: ObligationSummary[]
  payments: Payment[]
  memberNames: Record<string, string>
}

/** Payment overview (Part 9 view A): totals, counts, household balances. */
export function PaymentOverview({ obligations, payments }: PaymentOverviewProps) {
  const paidByObligation = (o: ObligationSummary) =>
    payments.filter((p) => p.obligationType === o.type && p.obligationId === o.id)
  const totalPaid = payments.reduce((acc, p) => acc + p.amountSen, 0)
  const totalOutstanding = obligations.reduce(
    (acc, o) => acc + outstandingBalance(o.totalSen, paidByObligation(o)),
    0,
  )
  const statusOf = (o: ObligationSummary) => deriveStatusFromPayments(o.totalSen, paidByObligation(o))
  const counts = {
    pending: obligations.filter((o) => statusOf(o) === 'pending').length,
    partial: obligations.filter((o) => statusOf(o) === 'partially_settled').length,
    settled: obligations.filter((o) => statusOf(o) === 'settled').length,
  }
  const monetaryRate = monetaryCompletionRate(
    obligations.reduce((acc, o) => acc + o.totalSen, 0),
    payments.reduce((acc, p) => acc + p.amountSen, 0),
  )
  const totalObligationsSen = obligations.reduce((acc, o) => acc + o.totalSen, 0)
  const recordRate = recordCompletionRate(counts.settled, counts.settled + counts.pending + counts.partial)

  return (
    <div className="space-y-3">
      {/* Unified Payment progress card: summary figures, paid-vs-outstanding
          donut, progress bar and both completion rates in ONE card — same
          underlying calculations, no duplicated cards. */}
      <Card title="Payment progress">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-forest/60">Still to settle</p>
            <p className="text-lg font-bold">{formatMYR(totalOutstanding)}</p>
            <p className="mt-1 text-xs text-forest/60">
              {counts.pending} unpaid · {counts.partial} partial · {counts.settled} settled
            </p>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-forest/60">Paid so far</p>
            <p className="text-lg font-bold">{formatMYR(totalPaid)}</p>
            <p className="mt-1 text-xs text-forest/60">{payments.length} payments recorded</p>
          </div>
        </div>

        {totalObligationsSen === 0 ? (
          <p className="mt-4 text-sm text-forest/60">No obligations recorded yet.</p>
        ) : (
          <>
            <div className="mt-4 h-48 w-full" role="img" aria-label={`Payment completion donut: paid ${formatMYR(totalPaid)}, outstanding ${formatMYR(totalOutstanding)}`}>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={[
                      { name: 'Paid', value: totalPaid },
                      { name: 'Outstanding', value: totalOutstanding },
                    ].filter((slice) => slice.value > 0)}
                    dataKey="value"
                    nameKey="name"
                    innerRadius="50%"
                    outerRadius="80%"
                  >
                    {[
                      { name: 'Paid', value: totalPaid },
                      { name: 'Outstanding', value: totalOutstanding },
                    ]
                      .filter((slice) => slice.value > 0)
                      .map((slice) => (
                        <Cell key={slice.name} fill={slice.name === 'Paid' ? '#16A34A' : '#D97706'} />
                      ))}
                  </Pie>
                  <Tooltip formatter={(value) => formatMYR(Number(value))} />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <MujiProgress
              label="Monetary payment completion rate"
              percent={monetaryRate}
              tone={monetaryRate >= 80 ? 'ok' : monetaryRate >= 40 ? 'warn' : 'over'}
              detail={`${formatMYR(totalPaid)} paid of ${formatMYR(totalObligationsSen)}`}
            />
            <p className="mt-2 text-xs text-forest/60">
              Monetary completion {monetaryRate}% ({formatMYR(totalPaid)} of {formatMYR(totalObligationsSen)}) ·
              Record completion {recordRate}% ({counts.settled} of {counts.settled + counts.pending + counts.partial} obligations fully settled)
            </p>
          </>
        )}
      </Card>
    </div>
  )
}

export interface WhoOwesWhomProps {
  balances: { userId: string; netSen: number }[]
  memberNames: Record<string, string>
}

/** Plain-language household balances (Part 9 view E). */
export function WhoOwesWhom({ balances, memberNames }: WhoOwesWhomProps) {
  const nameOf = (userId: string) => memberNames[userId] ?? userId
  const active = balances.filter((b) => b.netSen !== 0)
  if (active.length === 0) {
    return <p className="text-sm text-forest/60">You're all caught up!</p>
  }
  return (
    <ul className="space-y-2" aria-label="Who owes whom">
      {active.map((b) => (
        <li key={b.userId} className="flex items-center justify-between gap-3 rounded-control bg-surface px-3 py-2.5 text-sm">
          <span>
            {b.netSen < 0
              ? `${nameOf(b.userId)} owes`
              : `${nameOf(b.userId)} should receive`}
          </span>
          <span className={`font-semibold ${b.netSen < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
            {formatMYR(Math.abs(b.netSen))}
          </span>
        </li>
      ))}
    </ul>
  )
}

export interface SuggestedSettlementsProps {
  suggestions: SuggestedTransfer[]
  memberNames: Record<string, string>
  onRecordPayment: (suggestion: SuggestedTransfer) => void
}

/** Suggested transfers (Part 9 view F) — proposals, never payments. */
export function SuggestedSettlements({ suggestions, memberNames, onRecordPayment }: SuggestedSettlementsProps) {
  const nameOf = (userId: string) => memberNames[userId] ?? userId
  if (suggestions.length === 0) {
    return <p className="text-sm text-forest/60">No suggested transfers — balances are already minimal.</p>
  }
  return (
    <ul className="space-y-3" aria-label="Suggested settlements">
      {suggestions.map((s, index) => (
        <li key={index} className="rounded-card border border-forest/10 bg-surface p-3">
          <p className="text-sm">
            <span className="font-semibold">{nameOf(s.fromUserId)}</span> should pay{' '}
            <span className="font-semibold">{nameOf(s.toUserId)}</span>{' '}
            <span className="font-bold">{formatMYR(s.amountSen)}</span>
          </p>
          <p className="mt-1 text-xs text-amber-800">Suggested settlement — not yet recorded as paid.</p>
          <Button
            variant="secondary"
            className="mt-2"
            onClick={() => onRecordPayment(s)}
            aria-label={`Start recording payment from ${nameOf(s.fromUserId)} to ${nameOf(s.toUserId)}`}
          >
            Record this payment
          </Button>
        </li>
      ))}
    </ul>
  )
}

export interface PaymentFilterBarProps {
  obligationFilter: ObligationSummary['type'] | 'all'
  memberFilter: string | 'all'
  memberOptions: { userId: string; displayName: string }[]
  onObligationFilter: (value: ObligationSummary['type'] | 'all') => void
  onMemberFilter: (value: string | 'all') => void
}

/** Payment history filters (Part 9 view B). */
export function PaymentFilterBar({
  obligationFilter,
  memberFilter,
  memberOptions,
  onObligationFilter,
  onMemberFilter,
}: PaymentFilterBarProps) {
  return (
    <div className="grid grid-cols-2 gap-3" role="group" aria-label="Filter payments">
      <label className="text-sm font-medium text-forest">
        Obligation type
        <select
          className="mt-1.5 w-full min-h-touch rounded-control border border-forest/25 bg-white px-3 text-sm"
          value={obligationFilter}
          onChange={(e) => onObligationFilter(e.target.value as ObligationSummary['type'] | 'all')}
        >
          <option value="all">All types</option>
          <option value="expense">Expenses</option>
          <option value="utility_bill">Utility bills</option>
        </select>
      </label>
      <label className="text-sm font-medium text-forest">
        Member
        <select
          className="mt-1.5 w-full min-h-touch rounded-control border border-forest/25 bg-white px-3 text-sm"
          value={memberFilter}
          onChange={(e) => onMemberFilter(e.target.value)}
        >
          <option value="all">All members</option>
          {memberOptions.map((m) => (
            <option key={m.userId} value={m.userId}>{m.displayName}</option>
          ))}
        </select>
      </label>
    </div>
  )
}
