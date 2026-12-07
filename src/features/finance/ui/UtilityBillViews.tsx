import { formatMYR } from '../../../utils/currency'
import { Card } from '../../../components/ui/Card'
import { StatusIndicator } from '../../../components/ui/StatusIndicator'
import type { UtilityBill, UtilityBillStatus, UtilityType } from '../utilityBills'
import { formatDueLabel, formatExpenseDate } from './display'

import { UTILITY_TYPE_LABELS, UTILITY_STATUS_LABELS, UTILITY_STATUS_TONES } from './display'
const STATUS_TONES = UTILITY_STATUS_TONES

export interface UtilityBillListProps {
  bills: UtilityBill[]
  memberNames: Record<string, string>
  onSelect: (bill: UtilityBill) => void
}

/** Utility bill list rows (PROJECT_CONTEXT.md Module 04 management view). */
export function UtilityBillList({ bills, memberNames, onSelect }: UtilityBillListProps) {
  const nameOf = (userId: string) => memberNames[userId] ?? userId
  return (
    <ul className="space-y-3" aria-label="Utility bills">
      {bills.map((bill) => {
        const dueLabel = formatDueLabel(bill.dueDate)
        const overdue = bill.status !== 'settled' && dueLabel?.startsWith('Overdue')
        return (
          <li key={bill.id}>
            <Card className="transition-shadow hover:shadow-md">
              <button
                type="button"
                onClick={() => onSelect(bill)}
                className="flex w-full flex-col gap-2 text-left"
                aria-label={`View bill ${bill.description}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{bill.description}</p>
                    <p className="mt-0.5 text-xs text-forest/60">
                      {UTILITY_TYPE_LABELS[bill.utilityType]} · {nameOf(bill.paidByUserId)} ·{' '}
                      {formatExpenseDate(bill.periodStart)}–{formatExpenseDate(bill.periodEnd)}
                      {bill.allocation && ` · ${bill.allocation.method} split`}
                    </p>
                  </div>
                  <p className="shrink-0 text-sm font-bold">{formatMYR(bill.totalSen)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusIndicator tone={STATUS_TONES[bill.status]}>
                    {UTILITY_STATUS_LABELS[bill.status]}
                  </StatusIndicator>
                  {dueLabel && (
                    <span className={`text-xs ${overdue ? 'font-semibold text-red-700' : 'text-forest/60'}`}>
                      {dueLabel}
                    </span>
                  )}
                </div>
              </button>
            </Card>
          </li>
        )
      })}
    </ul>
  )
}

export interface UtilityFilterBarProps {
  typeFilter: UtilityType | 'all'
  statusFilter: UtilityBillStatus | 'all'
  onTypeFilter: (value: UtilityType | 'all') => void
  onStatusFilter: (value: UtilityBillStatus | 'all') => void
}

/** Type + status filters for the utility bill history. */
export function UtilityFilterBar({ typeFilter, statusFilter, onTypeFilter, onStatusFilter }: UtilityFilterBarProps) {
  return (
    <div className="grid grid-cols-2 gap-3" role="group" aria-label="Filter bills">
      <label className="text-sm font-medium text-forest">
        Utility type
        <select
          className="mt-1.5 w-full min-h-touch rounded-control border border-forest/25 bg-white px-3 text-sm"
          value={typeFilter}
          onChange={(e) => onTypeFilter(e.target.value as UtilityType | 'all')}
        >
          <option value="all">All types</option>
          {(Object.keys(UTILITY_TYPE_LABELS) as UtilityType[]).map((type) => (
            <option key={type} value={type}>{UTILITY_TYPE_LABELS[type]}</option>
          ))}
        </select>
      </label>
      <label className="text-sm font-medium text-forest">
        Status
        <select
          className="mt-1.5 w-full min-h-touch rounded-control border border-forest/25 bg-white px-3 text-sm"
          value={statusFilter}
          onChange={(e) => onStatusFilter(e.target.value as UtilityBillStatus | 'all')}
        >
          <option value="all">All statuses</option>
          {(Object.keys(UTILITY_STATUS_LABELS) as UtilityBillStatus[]).map((status) => (
            <option key={status} value={status}>{UTILITY_STATUS_LABELS[status]}</option>
          ))}
        </select>
      </label>
    </div>
  )
}

export interface UtilityOverviewProps {
  bills: UtilityBill[]
}

/** Overview totals (Part 5 screen 1): outstanding, settled, upcoming dues. */
export function UtilityOverview({ bills }: UtilityOverviewProps) {
  const outstandingSen = bills
    .filter((b) => b.status !== 'settled')
    .reduce((acc, b) => acc + b.totalSen, 0)
  const settledSen = bills
    .filter((b) => b.status === 'settled')
    .reduce((acc, b) => acc + b.totalSen, 0)
  const upcoming = bills
    .filter((b) => b.status !== 'settled' && b.dueDate)
    .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''))
    .slice(0, 3)

  return (
    <div className="grid grid-cols-2 gap-3">
      <Card title="Still to settle">
        <p className="text-lg font-bold">{formatMYR(outstandingSen)}</p>
        <p className="mt-1 text-xs text-forest/60">{bills.filter((b) => b.status !== 'settled').length} open bills</p>
      </Card>
      <Card title="All settled">
        <p className="text-lg font-bold">{formatMYR(settledSen)}</p>
        <p className="mt-1 text-xs text-forest/60">{bills.filter((b) => b.status === 'settled').length} bills paid</p>
      </Card>
      <div className="col-span-2">
        <Card title="Bills coming up">
          {upcoming.length === 0 ? (
            <p className="text-sm text-forest/60">Nothing due right now.</p>
          ) : (
            <ul className="space-y-1.5">
              {upcoming.map((bill) => (
                <li key={bill.id} className="flex justify-between gap-3 text-sm">
                  <span className="truncate">{bill.description}</span>
                  <span className="shrink-0 text-forest/60">{formatDueLabel(bill.dueDate)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  )
}
