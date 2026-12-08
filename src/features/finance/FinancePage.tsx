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
import './ui/muji.css'
import { useEffect, useRef, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { EmptyState, ErrorState, LoadingIndicator } from '../../components/ui/Feedback'
import { PageHeader } from '../../components/ui/PageHeader'
import { identityToken, useFinanceReadiness, type FinanceReadiness } from './financeContext'
import { listExpenses } from './services/expenseService'
import { ExpenseSection } from './ExpenseSection'
import { BillSection } from './BillSection'
import { paymentsByExpenseMap, paymentsByBillMap, toDomainBudget } from './financeAdapters'
import { listPayments } from './services/paymentService'
import { listUtilityBills } from './services/billBudgetService'
import type { FinanceServiceError } from './serviceErrors'
import type { ExpenseRow, ExpenseAllocationRow } from './services/expenseService'
import type { PaymentRow } from './services/paymentService'
import type { UtilityBillRow } from './services/billBudgetService'
import { BudgetSection } from './BudgetSection'
import { AnalyticsSection, MoveOutSection } from './AnalyticsSection'
import { PaymentSection } from './PaymentSection'
import { listBudgets } from './services/billBudgetService'

export interface FinanceDataSnapshot {
  expenses: (ExpenseRow & { allocations: ExpenseAllocationRow[] })[]
  payments: PaymentRow[]
  bills: UtilityBillRow[]
  budgets: import('./services/billBudgetService').BudgetRow[]
}

type FinanceSection = 'expenses' | 'bills' | 'payments' | 'budget' | 'moveout' | 'analytics'

type FinanceResource<T> =
  | { status: 'loading' }
  | { status: 'success'; data: T }
  | { status: 'error'; error: FinanceServiceError }

interface FinanceLoadState {
  kind: 'ready'
  token: string
  requestId: number
  expenses: FinanceResource<FinanceDataSnapshot['expenses']>
  payments: FinanceResource<FinanceDataSnapshot['payments']>
  bills: FinanceResource<FinanceDataSnapshot['bills']>
  budgets: FinanceResource<FinanceDataSnapshot['budgets']>
}

type LoadState = { kind: 'idle' | 'loading' } | FinanceLoadState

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
  const [reloadSequence, setReloadSequence] = useState(0)
  const [actionError, setActionError] = useState<{ token: string; message: string } | null>(null)
  const [activeSection, setActiveSection] = useState<FinanceSection>('expenses')
  // A scan that detects a DIFFERENT document type routes the user to the
  // matching section (e.g. a TNB bill scanned from Expenses → Utility bills).
  // ScanUpload reports ScanMode values ('utility_bill'/'payment') which must be
  // mapped to section keys — an unmapped value previously crashed
  // requiredResources[...] with undefined.
  const handleScanSwitch = (target: 'expense' | 'bills' | 'payments') => {
    const section: FinanceSection | null =
      target === 'bills' ? 'bills' : target === 'payments' ? 'payments' : null
    if (section) setActiveSection(section)
  }
  const sectionTabs: { key: FinanceSection; label: string }[] = [
    { key: 'expenses', label: 'Expenses' },
    { key: 'bills', label: 'Utility bills' },
    { key: 'payments', label: 'Payments' },
    { key: 'budget', label: 'Budget' },
    { key: 'moveout', label: 'Move-out' },
    { key: 'analytics', label: 'Analytics' },
  ]
  // Stale-response guard: async results from a previous user/household are
  // discarded when the identity token changes (Phase A requirement 10).
  const identityRef = useRef<string>(identityToken(readiness.userId, readiness.activeHouseholdId))
  const requestIdRef = useRef(0)

  const reloadData = () => {
    setActionError(null)
    setReloadSequence((current) => current + 1)
  }

  useEffect(() => {
    const token = identityToken(readiness.userId, readiness.activeHouseholdId)
    identityRef.current = token
    if (!readiness.isReady) {
      return
    }
    // A newly ready identity must load immediately. Returning on
    // identityChanged here strands the page in its loading state because the
    // loadState update does not change this effect's dependencies.
    const householdId = readiness.activeHouseholdId
    if (!householdId) return

    let cancelled = false
    const requestId = ++requestIdRef.current
    setLoadState({
      kind: 'ready', token, requestId,
      expenses: { status: 'loading' },
      payments: { status: 'loading' },
      bills: { status: 'loading' },
      budgets: { status: 'loading' },
    })

    const update = (apply: (current: FinanceLoadState) => FinanceLoadState) => {
      if (cancelled || identityRef.current !== token) return
      setLoadState((current) => current.kind === 'ready' && current.requestId === requestId ? apply(current) : current)
    }
    const failUnexpectedly = (resource: string): FinanceServiceError => ({
      code: 'NETWORK_ERROR', message: `${resource}: Could not load this Finance data. Check your connection and retry.`,
    })
    const run = <T extends object,>(
      resource: string,
      request: () => Promise<T | { error: FinanceServiceError }>,
      save: (current: FinanceLoadState, result: T) => FinanceLoadState,
      saveError: (current: FinanceLoadState, error: FinanceServiceError) => FinanceLoadState,
    ) => {
      void request().then((result) => {
        if ('error' in result) {
          const error = { ...result.error, message: `${resource}: ${result.error.message}` }
          update((current) => saveError(current, error))
        } else {
          update((current) => save(current, result))
        }
      }).catch(() => {
        update((current) => saveError(current, failUnexpectedly(resource)))
      })
    }

    run('expenses', () => listExpenses(householdId),
      (current, result) => ({ ...current, expenses: { status: 'success', data: result.expenses } }),
      (current, error) => ({ ...current, expenses: { status: 'error', error } }))
    run('payments', () => listPayments(householdId),
      (current, result) => ({ ...current, payments: { status: 'success', data: result.payments } }),
      (current, error) => ({ ...current, payments: { status: 'error', error } }))
    run('utility bills', () => listUtilityBills(householdId),
      (current, result) => ({ ...current, bills: { status: 'success', data: result.bills } }),
      (current, error) => ({ ...current, bills: { status: 'error', error } }))
    run('budgets', () => listBudgets(householdId),
      (current, result) => ({ ...current, budgets: { status: 'success', data: result.budgets } }),
      (current, error) => ({ ...current, budgets: { status: 'error', error } }))
    return () => {
      cancelled = true
    }
  }, [readiness.isReady, readiness.userId, readiness.activeHouseholdId, readiness.reason, reloadSequence])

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


  const currentToken = identityToken(readiness.userId, readiness.activeHouseholdId)
  const currentLoad = loadState.kind === 'ready' && loadState.token === currentToken ? loadState : null
  const expenseRows = currentLoad?.expenses.status === 'success' ? currentLoad.expenses.data : []
  const paymentRows = currentLoad?.payments.status === 'success' ? currentLoad.payments.data : []
  const billRows = currentLoad?.bills.status === 'success' ? currentLoad.bills.data : []
  const budgetRows = currentLoad?.budgets.status === 'success' ? currentLoad.budgets.data : []

  const financeObligations = [
    ...expenseRows.map((expense) => ({
      type: 'expense' as const,
      id: expense.id,
      householdId: expense.householdId,
      totalSen: expense.totalSen,
      incurredDate: expense.expenseDate,
      // Category drives budget aggregation (budgetCategoryFor) — without it
      // no expense would ever count toward any budget's actual spending.
      expenseCategory: expense.category,
      paidByUserId: expense.paidByUserId,
      status: 'pending' as const,
      participantUserIds: expense.allocations.map((a) => a.userId),
      allocationUnavailable: expense.paidByUserId == null,
      allocation: expense.allocations.length > 0
        ? { allocations: expense.allocations.map((a) => ({ userId: a.userId, allocatedSen: a.allocatedSen })) }
        : null,
    })),
    ...billRows.map((bill) => ({
      type: 'utility_bill' as const,
      id: bill.id,
      householdId: bill.householdId,
      totalSen: bill.totalSen,
      incurredDate: bill.issueDate,
      // Route each bill to its own utility budget category.
      utilityType: bill.utilityType,
      paidByUserId: bill.paidByUserId,
      status: bill.status,
      participantUserIds: bill.participants.map((p) => p.userId),
      allocation: bill.allocations.length ? { allocations: bill.allocations.map((a) => ({ userId: a.userId, allocatedSen: a.allocatedSen })) } : null,
      allocationUnavailable: bill.allocationInputAvailable === false && bill.allocationSharesComplete !== true,
    })),
  ]

  const requiredResources: Record<FinanceSection, { label: string; state: FinanceResource<unknown> }[]> = {
    expenses: [
      { label: 'Expenses', state: currentLoad?.expenses ?? { status: 'loading' } },
      { label: 'Payments', state: currentLoad?.payments ?? { status: 'loading' } },
    ],
    bills: [
      { label: 'Utility bills', state: currentLoad?.bills ?? { status: 'loading' } },
      { label: 'Payments', state: currentLoad?.payments ?? { status: 'loading' } },
    ],
    payments: [
      { label: 'Expenses', state: currentLoad?.expenses ?? { status: 'loading' } },
      { label: 'Utility bills', state: currentLoad?.bills ?? { status: 'loading' } },
      { label: 'Payments', state: currentLoad?.payments ?? { status: 'loading' } },
    ],
    budget: [{ label: 'Budgets', state: currentLoad?.budgets ?? { status: 'loading' } }],
    moveout: [
      { label: 'Expenses', state: currentLoad?.expenses ?? { status: 'loading' } },
      { label: 'Utility bills', state: currentLoad?.bills ?? { status: 'loading' } },
      { label: 'Payments', state: currentLoad?.payments ?? { status: 'loading' } },
    ],
    analytics: [
      { label: 'Expenses', state: currentLoad?.expenses ?? { status: 'loading' } },
      { label: 'Utility bills', state: currentLoad?.bills ?? { status: 'loading' } },
      { label: 'Payments', state: currentLoad?.payments ?? { status: 'loading' } },
    ],
  }
  const sectionResources = requiredResources[activeSection]
  const failedResource = sectionResources.find((resource) => resource.state.status === 'error')
  const pendingResource = sectionResources.find((resource) => resource.state.status === 'loading')
  const incompleteActuals = currentLoad !== null && (currentLoad.expenses.status !== 'success' || currentLoad.bills.status !== 'success')
  const budgetLoadError = currentLoad?.budgets.status === 'error'
  const analyticsBudgetError = currentLoad?.budgets.status === 'error'

  return (
    <div className="finance-muji space-y-5">
      <header className="muji-fade">
        <p className="text-xs uppercase tracking-[0.2em] text-forest/60">Homi household finance</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-forest">Your household money, calmly organised</h1>
        <p className="mt-1 text-sm text-forest/60">Let's keep our household spending balanced.</p>
      </header>
      <div role="tablist" aria-label="Finance sections" className="flex flex-wrap gap-2">
        {sectionTabs.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={activeSection === key}
            onClick={() => setActiveSection(key)}
            className={`min-h-touch rounded-full border px-5 text-sm transition-colors duration-200 ${
              activeSection === key
                ? 'border-[#B87961] bg-[#B87961] text-[#F7F4ED]'
                : 'border-[#A99A88]/50 bg-[#E9E1D4] text-forest hover:bg-[#D5C6B2]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {actionError?.token === currentToken && <p role="alert" className="rounded-card border border-amber/50 bg-amber/10 p-3 text-sm text-forest">{actionError.message}</p>}
      {currentLoad && expenseRows.length === 0 && paymentRows.length === 0 && billRows.length === 0
        && currentLoad.expenses.status === 'success' && currentLoad.payments.status === 'success' && currentLoad.bills.status === 'success' && (
          <EmptyState
            title="Nothing here yet"
            description="Your household has no expenses, bills or payments recorded yet. Use the Add buttons below to record your first expense, bill or payment."
          />
        )}
      {!currentLoad ? (
        <Card title="Loading your household finances…"><LoadingIndicator label="Starting Finance data requests…" /></Card>
      ) : failedResource ? (
        <ErrorState
          title={`${failedResource.label} could not load`}
          description={failedResource.state.status === 'error' ? failedResource.state.error.message : 'The request failed.'}
          action={<Button onClick={reloadData}>Retry this Finance load</Button>}
        />
      ) : pendingResource ? (
        <Card title={`Loading ${pendingResource.label.toLowerCase()}…`}><LoadingIndicator label="Loading this section…" /></Card>
      ) : (
        <div className="space-y-4">
          {activeSection === 'expenses' && (
            <>
              <ExpenseSection householdId={readiness.activeHouseholdId!} userId={readiness.userId!} members={readiness.members}
                expenses={expenseRows} paymentsByExpense={paymentsByExpenseMap(paymentRows)} onDataChanged={reloadData} onError={(message) => setActionError({ token: currentToken, message })}
                onScanSwitch={handleScanSwitch} />
            </>
          )}
          {activeSection === 'bills' && (
            <BillSection householdId={readiness.activeHouseholdId!} userId={readiness.userId!} members={readiness.members}
              bills={billRows} paymentsByBill={paymentsByBillMap(paymentRows)} onDataChanged={reloadData} onError={(message) => setActionError({ token: currentToken, message })}
              onScanSwitch={handleScanSwitch} />
          )}
          {activeSection === 'payments' && (
            <PaymentSection householdId={readiness.activeHouseholdId!} userId={readiness.userId!} members={readiness.members}
              snapshot={{ expenses: expenseRows, payments: paymentRows, bills: billRows, budgets: budgetRows }} payments={paymentRows as never}
              onDataChanged={reloadData} onError={(message) => setActionError({ token: currentToken, message })}
              onScanSwitch={handleScanSwitch} />
          )}
          {activeSection === 'budget' && (
            <>
              {incompleteActuals && <p role="status" className="rounded-card border border-amber/50 bg-amber/10 p-3 text-sm text-forest">Some expense or bill data did not load. Budget actuals are incomplete until those records load.</p>}
              {budgetLoadError && <p role="alert" className="rounded-card border border-amber/50 bg-amber/10 p-3 text-sm text-forest">{currentLoad.budgets.status === 'error' ? currentLoad.budgets.error.message : 'Budget data is unavailable.'}</p>}
              <BudgetSection householdId={readiness.activeHouseholdId!} members={readiness.members} obligations={financeObligations}
                budgets={budgetRows.map((row) => toDomainBudget(row, new Date().toISOString()))} onDataChanged={reloadData} onError={(message) => setActionError({ token: currentToken, message })} />
            </>
          )}
          {activeSection === 'moveout' && (
            <MoveOutSection householdId={readiness.activeHouseholdId!} members={readiness.members}
              snapshot={{ expenses: expenseRows, payments: paymentRows, bills: billRows, budgets: budgetRows }} payments={paymentRows as never} />
          )}
          {activeSection === 'analytics' && (
            <>
              {analyticsBudgetError && <p role="status" className="rounded-card border border-amber/50 bg-amber/10 p-3 text-sm text-forest">Budget analytics are unavailable because budget data did not load. Other loaded analytics remain available.</p>}
              <AnalyticsSection members={readiness.members}
                snapshot={{ expenses: expenseRows, payments: paymentRows, bills: billRows, budgets: budgetRows }} payments={paymentRows as never}
                budgets={budgetRows.map((row) => toDomainBudget(row, new Date().toISOString()))}
                categoryLabel={(category) => {
                  if (category.startsWith('utility:')) {
                    const t = category.slice('utility:'.length)
                    return `Utility — ${t.charAt(0).toUpperCase()}${t.slice(1)}`
                  }
                  return category.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
                }} />
            </>
          )}
        </div>
      )}
    </div>
  )
}
