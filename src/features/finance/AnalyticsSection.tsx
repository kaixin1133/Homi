/**
 * Production Analytics + Move-out sections (parity with preview).
 * Thin wrappers composing the existing MUJI components with real data mapped
 * from the FinancePage snapshot. No business logic duplicated.
 */
import { ChartNoAxesCombined, Calculator } from 'lucide-react'
import { PageHeader } from '../../components/ui/PageHeader'
import { AnalyticsView } from './ui/AnalyticsView'
import { MoveOutCalculator } from './ui/MoveOutCalculator'
import { aggregateAnalyticsBudgets, toAnalyticsObligations, toMoveOutObligations, budgetActualByCategory } from './financeAdapters'
import type { Budget } from './budgets'
import type { FinanceMember } from './financeContext'
import type { FinanceDataSnapshot } from './FinancePage'
import type { Payment } from './payments'

function todayMYT(): string {
  const myt = new Date(Date.now() + 8 * 60 * 60 * 1000)
  return myt.toISOString().slice(0, 10)
}

export interface AnalyticsSectionProps {
  members: FinanceMember[]
  snapshot: FinanceDataSnapshot
  payments: Payment[]
  budgets: Budget[]
  categoryLabel: (category: string) => string
}

export function AnalyticsSection({ members, snapshot, payments, budgets, categoryLabel }: AnalyticsSectionProps) {
  const budgetSummary = aggregateAnalyticsBudgets(budgets)
  return (
    <div className="space-y-4">
      <PageHeader title="Analytics" icon={ChartNoAxesCombined} />
      <AnalyticsView
        obligations={toAnalyticsObligations(snapshot)}
        payments={payments}
        budgets={budgetSummary.budgets}
        budgetActualByCategory={budgetActualByCategory(snapshot, budgets)}
        overlappingBudgetCategories={budgetSummary.overlappingCategories}
        memberNames={Object.fromEntries(members.map((m) => [m.userId, m.displayName]))}
        categoryLabel={categoryLabel}
        today={{ start: todayMYT(), end: todayMYT() }}
      />
    </div>
  )
}

export interface MoveOutSectionProps {
  householdId: string
  members: FinanceMember[]
  snapshot: FinanceDataSnapshot
  payments: Payment[]
}

export function MoveOutSection({ householdId, members, snapshot, payments }: MoveOutSectionProps) {
  const memberNames = Object.fromEntries(members.map((m) => [m.userId, m.displayName]))
  const obligationLabel = (type: 'expense' | 'utility_bill', id: string) => {
    if (type === 'expense') return snapshot.expenses.find((e) => e.id === id)?.title ?? id
    return snapshot.bills.find((b) => b.id === id)?.description ?? id
  }
  return (
    <div className="space-y-4">
      <PageHeader title="Move-out settlement" icon={Calculator} />
      <MoveOutCalculator
        members={members}
        householdId={householdId}
        obligations={toMoveOutObligations(snapshot)}
        payments={payments}
        memberNames={memberNames}
        obligationLabel={obligationLabel}
      />
    </div>
  )
}

