/**
 * Production Finance page (Phase A/E).
 * Consumes the shared Core auth/household contexts via useFinanceReadiness()
 * and the Finance persistence services. Renders explicit loading, empty,
 * configuration-missing and error states. NEVER displays demo data — demo
 * content lives only in the isolated /dev/finance preview.
 *
 * MUJI styling is inherited from the finance-muji scope applied by the app
 * layout wrapper (FinanceContent) so production and preview share one theme.
 */
import { useEffect, useRef, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { EmptyState, ErrorState, LoadingIndicator } from '../../components/ui/Feedback'
import { PageHeader } from '../../components/ui/PageHeader'
import { identityToken, useFinanceReadiness, type FinanceReadiness } from './financeContext'
import { listExpenses } from './services/expenseService'
import { ExpenseSection } from './ExpenseSection'
import { BillSection } from './BillSection'
import { paymentsByExpenseMap, paymentsByBillMap } from './financeAdapters'
import { listPayments } from './services/paymentService'
import { listUtilityBills } from './services/billBudgetService'
import type { FinanceServiceError } from './serviceErrors'
import type { ExpenseRow, ExpenseAllocationRow } from './services/expenseService'
import type { PaymentRow } from './services/paymentService'
import type { UtilityBillRow } from './services/billBudgetService'
import { formatMYR } from '../../utils/currency'
import './ui/muji.css'

export interface FinanceDataSnapshot {
  expenses: (ExpenseRow & { allocations: ExpenseAllocationRow[] })[]
  payments: PaymentRow[]
  bills: UtilityBillRow[]
}

type LoadState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ready'; data: FinanceDataSnapshot }
  | { kind: 'error'; error: FinanceServiceError }

const REASON_MESSAGES: Record<string, { title: string; description: string }> = {
  'auth-loading': { title: 'Signing you in…', description: 'Your finance data will appear once your session is ready.' },
  unauthenticated: { title: 'Sign in required', description: 'Sign in to see your household finances.' },
  'household-loading': { title: 'Loading your household…', description: 'Finance data loads once your household is ready.' },
  empty: { title: 'No household yet', description: 'Create or join a household to start tracking shared expenses.' },
  'config-missing': {
    title: 'Configuration needed',
    description: 'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file — finance data cannot load without it.',
  },
  invalidated: { title: 'Household changed', description: 'Your household access was refreshed. Reloading finance data…' },
}

export function FinancePage() {
  const readiness = useFinanceReadiness()
  // A new identity gets a new request/state owner, even for A -> B -> A.
  return <FinanceScope key={`${identityToken(readiness.userId, readiness.activeHouseholdId)}:${readiness.isReady}`} readiness={readiness} />
}

function FinanceScope({ readiness }: { readiness: FinanceReadiness }) {
  const [loadState, setLoadState] = useState<LoadState>({ kind: 'idle' })
  const [reloadRevision, setReloadRevision] = useState(0)
  const reload = () => {
    setLoadState({ kind: 'idle' })
    setReloadRevision(revision => revision + 1)
  }
  // Stale-response guard: async results from a previous user/household are
  // discarded when the identity token changes (Phase A requirement 10).
  const identityRef = useRef<string>(identityToken(readiness.userId, readiness.activeHouseholdId))

  useEffect(() => {
    const token = identityToken(readiness.userId, readiness.activeHouseholdId)
    identityRef.current = token
    if (!readiness.isReady) {
      // The keyed scope remount has already invalidated the previous data.
      return
    }
    const householdId = readiness.activeHouseholdId
    if (!householdId) return

    let cancelled = false
    Promise.resolve().then(() => {
      if (!cancelled) setLoadState({ kind: 'loading' })
    })
    Promise.all([listExpenses(householdId), listPayments(householdId), listUtilityBills(householdId)])
      .then(([expenses, payments, bills]) => {
        if (cancelled || identityRef.current !== token) return // stale response
        const firstError = [expenses, payments, bills].find((r) => 'error' in r)
        if (firstError && 'error' in firstError) {
          setLoadState({ kind: 'error', error: firstError.error })
        } else {
          setLoadState({
            kind: 'ready',
            data: {
              expenses: 'expenses' in expenses ? expenses.expenses : [],
              payments: 'payments' in payments ? payments.payments : [],
              bills: 'bills' in bills ? bills.bills : [],
            },
          })
        }
      })
      .catch(() => {
        if (!cancelled && identityRef.current === token) {
          setLoadState({ kind: 'error', error: { code: 'NETWORK_ERROR', message: 'Could not load finance data.' } })
        }
      })
    return () => {
      cancelled = true
    }
  }, [readiness.isReady, readiness.userId, readiness.activeHouseholdId, readiness.reason, reloadRevision])

  if (!readiness.isReady) {
    if (readiness.reason === 'error') {
      return (
        <ErrorState
          title="Household data could not load"
          description={readiness.householdError ?? 'Please try again later.'}
          action={<Button onClick={() => window.location.reload()}>Retry</Button>}
        />
      )
    }
    const message = REASON_MESSAGES[readiness.reason] ?? { title: 'Loading…', description: '' }
    return (
      <div className="space-y-4">
        <PageHeader title="Finance" />
        <Card title={message.title}>
          <p className="text-sm text-forest/70">{message.description}</p>
          {readiness.reason === 'auth-loading' || readiness.reason === 'household-loading' ? (
            <div className="mt-3"><LoadingIndicator /></div>
          ) : null}
        </Card>
      </div>
    )
  }

  return (
    <div className="finance-muji space-y-4">
      <PageHeader
        title="Finance"
        actions={
          readiness.activeHouseholdName && (
            <span className="text-xs text-forest/60">{readiness.activeHouseholdName}</span>
          )
        }
      />
      {loadState.kind === 'loading' || loadState.kind === 'idle' ? (
        <Card title="Loading your household finances…">
          <LoadingIndicator label="Loading finance data…" />
        </Card>
      ) : loadState.kind === 'error' ? (
        <ErrorState
          title="Finance data could not load"
          description={loadState.error.message}
          action={<Button onClick={reload}>Retry</Button>}
        />
      ) : (
        <div className="space-y-4">
          {loadState.data.expenses.length === 0 && loadState.data.payments.length === 0 && loadState.data.bills.length === 0 && (
            <EmptyState title="Nothing here yet" description="Your household has no expenses, bills or payments recorded yet. Add your first expense below." />
          )}
          <FinanceSummary data={loadState.data} memberNames={Object.fromEntries(readiness.members.map((m) => [m.userId, m.displayName]))} />
          <ExpenseSection
            householdId={readiness.activeHouseholdId!}
            userId={readiness.userId!}
            members={readiness.members}
            expenses={loadState.data.expenses}
            paymentsByExpense={paymentsByExpenseMap(loadState.data.payments)}
            onDataChanged={reload}
            onError={(message) => setLoadState({ kind: 'error', error: { code: 'UNKNOWN', message } })}
          />
          <BillSection
            householdId={readiness.activeHouseholdId!}
            userId={readiness.userId!}
            members={readiness.members}
            bills={loadState.data.bills}
            paymentsByBill={paymentsByBillMap(loadState.data.payments)}
            onDataChanged={reload}
            onError={(message) => setLoadState({ kind: 'error', error: { code: 'UNKNOWN', message } })}
          />
        </div>
      )}
    </div>
  )
}

function FinanceSummary({ data, memberNames }: { data: FinanceDataSnapshot; memberNames: Record<string, string> }) {
  const obligationSen =
    data.expenses.reduce((acc, e) => acc + e.totalSen, 0) + data.bills.reduce((acc, b) => acc + b.totalSen, 0)
  const paidSen = data.payments.reduce((acc, p) => acc + p.amountSen, 0)
  return (
    <div className="grid grid-cols-2 gap-3">
      <Card title="Household spending">
        <p className="text-lg font-bold">{formatMYR(obligationSen)}</p>
        <p className="mt-1 text-xs text-forest/60">{data.expenses.length + data.bills.length} obligations recorded</p>
      </Card>
      <Card title="Payments made">
        <p className="text-lg font-bold">{formatMYR(paidSen)}</p>
        <p className="mt-1 text-xs text-forest/60">{data.payments.length} payments recorded</p>
      </Card>
      <div className="col-span-2">
        <Card title="Still to settle">
          <p className="text-lg font-bold">{formatMYR(Math.max(0, obligationSen - paidSen))}</p>
          <p className="mt-1 text-xs text-forest/60">
            {memberNames ? `Across ${Object.keys(memberNames).length} household members` : ''}
          </p>
        </Card>
      </div>
    </div>
  )
}
