import { useMemo, useState } from 'react'
import '../../features/finance/ui/muji.css'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { EmptyState } from '../../components/ui/Feedback'
import { TextInput } from '../../components/ui/Input'
import { Calculator, ChartNoAxesCombined, ChartPie, Plus, Receipt, Wallet, Zap } from 'lucide-react'
import { PageHeader } from '../../components/ui/PageHeader'
import { ExpenseBrowser } from '../../features/finance/ui/ExpenseBrowser'
import { paymentsByExpenseMap } from '../../features/finance/financeAdapters'
import { ExpenseForm } from '../../features/finance/ui/ExpenseForm'
import { ExpenseDetail, DeleteExpenseDialog } from '../../features/finance/ui/ExpenseDetail'
import { validateCreateExpenseInput, validateUpdateExpenseInput } from '../../features/finance/expenses'
import { parseMYRToSen } from '../../utils/currency'
import { CATEGORY_LABELS, todayInMYT } from '../../features/finance/ui/display'
import type { CreateExpenseInput, Expense } from '../../features/finance/expenses'
import { UtilityBillList, UtilityFilterBar } from '../../features/finance/ui/UtilityBillViews'
import { BillSummary } from '../../features/finance/ui/BillSummary'
import { paymentsByBillMap } from '../../features/finance/financeAdapters'
import { formatDueLabel } from '../../features/finance/ui/display'
import { UtilityBillForm } from '../../features/finance/ui/UtilityBillForm'
import { UtilityBillDetail, DeleteUtilityBillDialog } from '../../features/finance/ui/UtilityBillDetail'
import {
  validateCreateUtilityBillInput,
  validateUpdateUtilityBillInput,
  validateUtilityBillDeletion,
} from '../../features/finance/utilityBills'
import type { CreateUtilityBillInput, UtilityBill, UtilityBillStatus, UtilityType } from '../../features/finance/utilityBills'
import {
  calculateHouseholdBalances,
  deriveStatusFromPayments,
  outstandingBalance,
  validateCreatePaymentInput,
  validateUpdatePaymentInput,
  validateEditedTotals,
  type CreatePaymentInput,
  type ObligationSummary,
  type Payment,
} from '../../features/finance/payments'
import { suggestSettlements, type SuggestedTransfer } from '../../features/finance/settlements'
import { PaymentList, PaymentOverview, PaymentFilterBar, WhoOwesWhom, SuggestedSettlements } from '../../features/finance/ui/PaymentViews'
import {
  calculateActualSpending,
  compareBudgets,
  isBudgetCategory,
  validateCreateBudgetInput,
  validateUpdateBudgetInput,
  type Budget,
  type BudgetCategory,
  type CreateBudgetInput,
} from '../../features/finance/budgets'
import { BudgetOverview, BudgetCategoryList } from '../../features/finance/ui/BudgetViews'
import { BudgetEditor } from '../../features/finance/ui/BudgetEditor'
import { WhatIfWorkspace } from '../../features/finance/ui/WhatIfWorkspace'
import { MoveOutCalculator } from '../../features/finance/ui/MoveOutCalculator'
import { AnalyticsView } from '../../features/finance/ui/AnalyticsView'
import { PaymentForm } from '../../features/finance/ui/PaymentForm'
import type { PaymentFormObligation } from '../../features/finance/ui/paymentLabels'
import { PaymentDetail, DeletePaymentDialog } from '../../features/finance/ui/PaymentDetail'

/**
 * DEV-only Finance preview (src/dev, DEV-gated route): F2 Expense Management
 * + F3 Smart Utility Splitting. Fictional demo data in component state —
 * no authentication, no household context, no database.
 */

const DEMO_MEMBERS = [
  { userId: 'demo-user-amy', displayName: 'Amy (demo)' },
  { userId: 'demo-user-ben', displayName: 'Ben (demo)' },
  { userId: 'demo-user-chai', displayName: 'Chai (demo)' },
]

const DEMO_MEMBER_NAMES: Record<string, string> = Object.fromEntries(
  DEMO_MEMBERS.map((m) => [m.userId, m.displayName]),
)

const DEMO_HOUSEHOLD_ID = 'preview-household'

const DEMO_EXPENSES: Expense[] = [
  {
    id: 'demo-expense-1',
    householdId: DEMO_HOUSEHOLD_ID,
    description: 'Cleaning supplies — December restock',
    category: 'household_supplies',
    totalSen: 18000,
    expenseDate: '2026-12-01',
    dueDate: '2026-12-15',
    paidByUserId: 'demo-user-amy',
    participants: [{ userId: 'demo-user-amy' }, { userId: 'demo-user-ben' }, { userId: 'demo-user-chai' }],
    status: 'pending',
    allocation: {
      method: 'equal',
      totalSen: 18000,
      allocations: [
        { userId: 'demo-user-amy', allocatedSen: 6000 },
        { userId: 'demo-user-ben', allocatedSen: 6000 },
        { userId: 'demo-user-chai', allocatedSen: 6000 },
      ],
    },
    createdAt: '2026-12-01T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
  },
  {
    id: 'demo-expense-2',
    householdId: DEMO_HOUSEHOLD_ID,
    description: 'Groceries — weekly run',
    category: 'groceries',
    totalSen: 12350,
    expenseDate: '2026-11-28',
    dueDate: null,
    paidByUserId: 'demo-user-ben',
    participants: [{ userId: 'demo-user-amy' }, { userId: 'demo-user-ben' }],
    status: 'partially_settled',
    allocation: {
      method: 'equal',
      totalSen: 12350,
      allocations: [
        { userId: 'demo-user-amy', allocatedSen: 6175 },
        { userId: 'demo-user-ben', allocatedSen: 6175 },
      ],
    },
    createdAt: '2026-11-28T15:00:00.000Z',
    updatedAt: '2026-11-29T10:00:00.000Z',
  },
]

const DEMO_BILLS: UtilityBill[] = [
  {
    id: 'demo-bill-1',
    householdId: DEMO_HOUSEHOLD_ID,
    utilityType: 'electricity',
    description: 'TNB — December',
    totalSen: 24000,
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31',
    issueDate: '2026-12-05',
    dueDate: '2026-12-20',
    paidByUserId: 'demo-user-amy',
    participants: [
      { userId: 'demo-user-amy', occupancyDays: 31 },
      { userId: 'demo-user-ben', occupancyDays: 31 },
      { userId: 'demo-user-chai', occupancyDays: 15 },
    ],
    allocation: {
      method: 'occupancy',
      totalSen: 24000,
      allocations: [
        { userId: 'demo-user-amy', allocatedSen: 9019 },
        { userId: 'demo-user-ben', allocatedSen: 9019 },
        { userId: 'demo-user-chai', allocatedSen: 5962 },
      ],
    },
    status: 'pending',
    createdAt: '2026-12-05T09:00:00.000Z',
    updatedAt: '2026-12-05T09:00:00.000Z',
  },
  {
    id: 'demo-bill-2',
    householdId: DEMO_HOUSEHOLD_ID,
    utilityType: 'internet',
    description: 'UniFi 100Mbps — December',
    totalSen: 13900,
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31',
    issueDate: '2026-12-02',
    dueDate: '2026-12-10',
    paidByUserId: 'demo-user-ben',
    participants: [{ userId: 'demo-user-amy' }, { userId: 'demo-user-ben' }, { userId: 'demo-user-chai' }],
    allocation: {
      method: 'equal',
      totalSen: 13900,
      allocations: [
        { userId: 'demo-user-amy', allocatedSen: 4634 },
        { userId: 'demo-user-ben', allocatedSen: 4633 },
        { userId: 'demo-user-chai', allocatedSen: 4633 },
      ],
    },
    status: 'settled',
    createdAt: '2026-12-02T10:00:00.000Z',
    updatedAt: '2026-12-10T08:00:00.000Z',
  },
]

const DEMO_PAYMENTS: Payment[] = [
  {
    id: 'demo-payment-1',
    householdId: DEMO_HOUSEHOLD_ID,
    obligationType: 'utility_bill',
    obligationId: 'demo-bill-2',
    payerUserId: 'demo-user-amy',
    recipientUserId: 'demo-user-ben',
    amountSen: 13900,
    paymentDate: '2026-12-10',
    method: 'Bank transfer',
    note: 'UniFi settlement',
    status: 'confirmed',
    createdAt: '2026-12-10T09:00:00.000Z',
    updatedAt: '2026-12-10T09:00:00.000Z',
  },
  {
    id: 'demo-payment-2',
    householdId: DEMO_HOUSEHOLD_ID,
    obligationType: 'expense',
    obligationId: 'demo-expense-2',
    payerUserId: 'demo-user-chai',
    recipientUserId: null,
    amountSen: 6175,
    paymentDate: '2026-11-29',
    method: 'Cash',
    note: null,
    status: 'confirmed',
    createdAt: '2026-11-29T10:00:00.000Z',
    updatedAt: '2026-11-29T10:00:00.000Z',
  },
]

const DEMO_BUDGETS: Budget[] = [
  {
    id: 'demo-budget-1',
    householdId: DEMO_HOUSEHOLD_ID,
    category: 'groceries',
    plannedSen: 12000,
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31',
    note: null,
    createdAt: '2026-12-01T08:00:00.000Z',
    updatedAt: '2026-12-01T08:00:00.000Z',
  },
  {
    id: 'demo-budget-2',
    householdId: DEMO_HOUSEHOLD_ID,
    category: 'utility:electricity',
    plannedSen: 25000,
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31',
    note: 'Aircon month',
    createdAt: '2026-12-01T08:05:00.000Z',
    updatedAt: '2026-12-01T08:05:00.000Z',
  },
  {
    id: 'demo-budget-3',
    householdId: DEMO_HOUSEHOLD_ID,
    category: 'internet',
    plannedSen: 15000,
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31',
    note: null,
    createdAt: '2026-12-01T08:10:00.000Z',
    updatedAt: '2026-12-01T08:10:00.000Z',
  },
]

const BUDGET_CATEGORY_OPTIONS: BudgetCategory[] = [
  'groceries',
  'rent',
  'internet',
  'household_supplies',
  'cleaning',
  'maintenance',
  'other',
  'utility:electricity',
  'utility:water',
  'utility:internet',
  'utility:other',
]

function budgetCategoryLabel(category: string): string {
  if (category.startsWith('utility:')) {
    const type = category.slice('utility:'.length)
    return `Utility — ${type.charAt(0).toUpperCase()}${type.slice(1)}`
  }
  return CATEGORY_LABELS[category as keyof typeof CATEGORY_LABELS] ?? category
}

type Section = 'expenses' | 'utilities' | 'payments' | 'budget' | 'moveout' | 'analytics'
const SECTION_LABELS: Record<Section, string> = {
  expenses: 'Expenses',
  utilities: 'Utility bills',
  payments: 'Payments',
  budget: 'Budget',
  moveout: 'Move-out',
  analytics: 'Analytics',
}
type BudgetScreen =
  | { name: 'overview' }
  | { name: 'editor'; budget?: Budget }
type PaymentScreen =
  | { name: 'overview' }
  | { name: 'form'; initial?: { type: ObligationSummary['type']; id: string; payerUserId?: string } }
  | { name: 'detail'; payment: Payment }
  | { name: 'edit'; payment: Payment }
type ExpenseScreen = { name: 'list' } | { name: 'form'; expense?: Expense } | { name: 'detail'; expense: Expense }
type BillScreen = { name: 'list' } | { name: 'form'; bill?: UtilityBill } | { name: 'detail'; bill: UtilityBill }

export default function FinancePreview() {
  const [section, setSection] = useState<Section>('expenses')
  const [expenses, setExpenses] = useState<Expense[]>(DEMO_EXPENSES)
  const [expenseScreen, setExpenseScreen] = useState<ExpenseScreen>({ name: 'list' })
  const [deletingExpense, setDeletingExpense] = useState<Expense | null>(null)
  const [bills, setBills] = useState<UtilityBill[]>(DEMO_BILLS)
  const [billScreen, setBillScreen] = useState<BillScreen>({ name: 'list' })
  const [deletingBill, setDeletingBill] = useState<UtilityBill | null>(null)
  const [typeFilter, setTypeFilter] = useState<UtilityType | 'all'>('all')
  const [billSearch, setBillSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<UtilityBillStatus | 'all'>('all')
  const [notice, setNotice] = useState<string | null>(null)
  const [payments, setPayments] = useState<Payment[]>(DEMO_PAYMENTS)
  const [paymentScreen, setPaymentScreen] = useState<PaymentScreen>({ name: 'overview' })
  const [deletingPayment, setDeletingPayment] = useState<Payment | null>(null)
  const [paymentTypeFilter, setPaymentTypeFilter] = useState<ObligationSummary['type'] | 'all'>('all')
  const [paymentMemberFilter, setPaymentMemberFilter] = useState<string | 'all'>('all')
  const [editingPayment, setEditingPayment] = useState<Payment | null>(null)
  const [budgets, setBudgets] = useState<Budget[]>(DEMO_BUDGETS)
  const [budgetScreen, setBudgetScreen] = useState<BudgetScreen>({ name: 'overview' })
  const [editingBudget, setEditingBudget] = useState<Budget | null>(null)

  const nextExpenseId = useMemo(() => `demo-expense-${expenses.length + 1}`, [expenses.length])
  const nextBillId = useMemo(() => `demo-bill-${bills.length + 1}`, [bills.length])

  const handleExpenseCreate = (input: CreateExpenseInput) => {
    if (!validateCreateExpenseInput(input).isValid) return
    const now = new Date().toISOString()
    const created: Expense = {
      ...input,
      dueDate: input.dueDate ?? null,
      id: nextExpenseId,
      status: 'pending',
      allocation: input.allocation ?? null,
      createdAt: now,
      updatedAt: now,
    }
    setExpenses((prev) => [created, ...prev])
    setExpenseScreen({ name: 'list' })
    setNotice('Expense saved to the demo store.')
  }

  const handleExpenseUpdate = (input: CreateExpenseInput) => {
    if (expenseScreen.name !== 'form' || !expenseScreen.expense) return
    const current = expenseScreen.expense
    if (!validateUpdateExpenseInput(current, input).isValid) return
    setExpenses((prev) =>
      prev.map((expense) =>
        expense.id === current.id
          ? { ...expense, ...input, allocation: input.allocation ?? expense.allocation, updatedAt: new Date().toISOString() }
          : expense,
      ),
    )
    setExpenseScreen({ name: 'list' })
    setNotice('Expense updated in the demo store.')
  }

  const handleBillCreate = (input: CreateUtilityBillInput) => {
    if (!validateCreateUtilityBillInput(input).isValid) return
    const now = new Date().toISOString()
    const created: UtilityBill = {
      ...input,
      dueDate: input.dueDate ?? null,
      id: nextBillId,
      status: 'pending',
      allocation: input.allocation ?? null,
      createdAt: now,
      updatedAt: now,
    }
    setBills((prev) => [created, ...prev])
    setBillScreen({ name: 'list' })
    setNotice('Utility bill saved to the demo store.')
  }

  const handleBillUpdate = (input: CreateUtilityBillInput) => {
    if (billScreen.name !== 'form' || !billScreen.bill) return
    const current = billScreen.bill
    if (!validateUpdateUtilityBillInput(current, input).isValid) return
    setBills((prev) =>
      prev.map((bill) =>
        bill.id === current.id
          ? { ...bill, ...input, allocation: input.allocation ?? bill.allocation, updatedAt: new Date().toISOString() }
          : bill,
      ),
    )
    setBillScreen({ name: 'list' })
    setNotice('Utility bill updated in the demo store.')
  }

  const deletionGate = deletingBill ? validateUtilityBillDeletion(deletingBill) : null

  // F4: obligations derive from the live F2/F3 demo records (no duplicated debt).
  const obligations: PaymentFormObligation[] = [
    ...expenses.map((expense) => ({
      type: 'expense' as const,
      id: expense.id,
      householdId: expense.householdId,
      totalSen: expense.totalSen,
      paidByUserId: expense.paidByUserId,
      displayName: expense.description,
      category: expense.category,
      status: expense.status,
      participantUserIds: expense.participants.map((p) => p.userId),
      allocation: expense.allocation,
    })),
    ...bills.map((bill) => ({
      type: 'utility_bill' as const,
      id: bill.id,
      householdId: bill.householdId,
      totalSen: bill.totalSen,
      paidByUserId: bill.paidByUserId,
      displayName: bill.description,
      utilityType: bill.utilityType,
      status: bill.status,
      participantUserIds: bill.participants.map((p) => p.userId),
      allocation: bill.allocation,
    })),
  ]
  const balances = calculateHouseholdBalances(obligations, payments)
  const settlements = suggestSettlements(balances)
  const obligationLabel = (type: ObligationSummary['type'], id: string) => {
    if (type === 'expense') return expenses.find((e) => e.id === id)?.description ?? id
    return bills.find((b) => b.id === id)?.description ?? id
  }
  const remainingFor = (payment: Payment) => {
    const obligation = obligations.find((o) => o.type === payment.obligationType && o.id === payment.obligationId)
    if (!obligation) return 0
    const others = payments.filter(
      (x) => x.obligationType === obligation.type && x.obligationId === obligation.id && x.id !== payment.id,
    )
    return outstandingBalance(obligation.totalSen, [...others, payment])
  }

  // Payment-synchronisation audit fix: payments are the authoritative source
  // of settlement status. After every payment mutation, re-derive the stored
  // status of every affected obligation so list screens never go stale.
  const syncStatuses = (nextPayments: Payment[]) => {
    const derive = (
      records: { type: 'expense' | 'utility_bill'; id: string; totalSen: number }[],
    ) =>
      records.reduce((acc, record) => {
        const paid = nextPayments
          .filter((x) => x.obligationType === record.type && x.obligationId === record.id)
          .reduce((acc2, x) => acc2 + x.amountSen, 0)
        acc.set(`${record.type}:${record.id}`, deriveStatusFromPayments(record.totalSen, [{ amountSen: paid }]))
        return acc
      }, new Map<string, 'pending' | 'partially_settled' | 'settled'>())
    const statuses = derive([
      ...expenses.map((expense) => ({ type: 'expense' as const, id: expense.id, totalSen: expense.totalSen })),
      ...bills.map((bill) => ({ type: 'utility_bill' as const, id: bill.id, totalSen: bill.totalSen })),
    ])
    setExpenses((prev) =>
      prev.map((expense) => {
        const derived = statuses.get(`expense:${expense.id}`)
        return derived && derived !== expense.status ? { ...expense, status: derived, updatedAt: new Date().toISOString() } : expense
      }),
    )
    setBills((prev) =>
      prev.map((bill) => {
        const derived = statuses.get(`utility_bill:${bill.id}`)
        return derived && derived !== bill.status ? { ...bill, status: derived, updatedAt: new Date().toISOString() } : bill
      }),
    )
  }

  const handlePaymentCreate = (input: CreatePaymentInput) => {
    const obligation = obligations.find((o) => o.type === input.obligationType && o.id === input.obligationId)
    if (!obligation) return
    const existing = payments.filter(
      (x) => x.obligationType === obligation.type && x.obligationId === obligation.id,
    )
    if (!validateCreatePaymentInput(input, { obligations, existingPayments: existing }).isValid) return
    const now = new Date().toISOString()
    const created: Payment = {
      ...input,
      recipientUserId: input.recipientUserId ?? null,
      method: input.method ?? null,
      note: input.note ?? null,
      id: `demo-payment-${payments.length + 1}`,
      status: 'confirmed',
      createdAt: now,
      updatedAt: now,
    }
    const next = [created, ...payments]
    setPayments(next)
    syncStatuses(next)
    setPaymentScreen({ name: 'overview' })
    setNotice('Payment recorded in the demo store.')
  }

  const handlePaymentEdit = (patch: { amountSen: number; paymentDate: string; note: string | null }) => {
    if (!editingPayment) return
    const obligation = obligations.find(
      (o) => o.type === editingPayment.obligationType && o.id === editingPayment.obligationId,
    )
    if (!obligation) return
    if (!validateUpdatePaymentInput(editingPayment, patch, { obligation }).isValid) return
    const merged = { ...editingPayment, ...patch, updatedAt: new Date().toISOString() }
    const siblings = payments.filter(
      (x) => x.obligationType === obligation.type && x.obligationId === obligation.id && x.id !== editingPayment.id,
    )
    if (!validateEditedTotals(obligation, [...siblings, merged]).isValid) return
    const next = payments.map((x) => (x.id === editingPayment.id ? merged : x))
    setPayments(next)
    syncStatuses(next)
    setEditingPayment(null)
    setPaymentScreen({ name: 'overview' })
    setNotice('Payment updated in the demo store.')
  }

  // F5 budget handlers
  const budgetObligations = [
    ...expenses.map((expense) => ({
      type: 'expense' as const,
      id: expense.id,
      incurredDate: expense.expenseDate,
      expenseCategory: expense.category,
      totalSen: expense.totalSen,
    })),
    ...bills.map((bill) => ({
      type: 'utility_bill' as const,
      id: bill.id,
      incurredDate: bill.issueDate,
      utilityType: bill.utilityType,
      totalSen: bill.totalSen,
    })),
  ]
  const periodFor = () => {
    // Documented simplification for the demo: budgets share one period, so
    // the aggregation window is the union of budget periods (first start,
    // last end). Production would aggregate per budget period.
    if (budgets.length === 0) return { start: todayInMYT(), end: todayInMYT() }
    const starts = budgets.map((b) => b.periodStart).sort()
    const ends = budgets.map((b) => b.periodEnd).sort()
    return { start: starts[0]!, end: ends[ends.length - 1]! }
  }
  const period = periodFor()
  const actualSpending = calculateActualSpending(budgetObligations, period.start, period.end)
  const comparisons = compareBudgets(budgets, actualSpending)
  const budgetCategories = BUDGET_CATEGORY_OPTIONS.filter(isBudgetCategory)

  const handleBudgetCreate = (input: CreateBudgetInput) => {
    if (!validateCreateBudgetInput(input, { existingBudgets: budgets }).isValid) return
    const now = new Date().toISOString()
    const created: Budget = {
      ...input,
      note: input.note ?? null,
      id: `demo-budget-${budgets.length + 1}`,
      createdAt: now,
      updatedAt: now,
    }
    setBudgets((prev) => [created, ...prev])
    setBudgetScreen({ name: 'overview' })
    setNotice('Budget created in the demo store.')
  }

  const handleBudgetUpdate = (input: CreateBudgetInput) => {
    if (!editingBudget) return
    if (!validateUpdateBudgetInput(editingBudget, input).isValid) return
    setBudgets((prev) =>
      prev.map((b) => (b.id === editingBudget.id ? { ...b, ...input, updatedAt: new Date().toISOString() } : b)),
    )
    setEditingBudget(null)
    setBudgetScreen({ name: 'overview' })
    setNotice('Budget updated in the demo store.')
  }

  const filteredBills = bills.filter(
    (bill) =>
      (typeFilter === 'all' || bill.utilityType === typeFilter) &&
      (statusFilter === 'all' || bill.status === statusFilter) &&
      (billSearch.trim() === '' ||
        `${bill.description} ${bill.utilityType} ${bill.periodStart} ${bill.periodEnd}`
          .toLowerCase()
          .includes(billSearch.trim().toLowerCase())),
  )

  return (
    <div className="finance-muji space-y-5">
      <header className="muji-fade">
        <p className="text-xs uppercase tracking-[0.2em] text-forest/60">Homi household finance</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-forest">Your household money, calmly organised</h1>
        <p className="mt-1 text-sm text-forest/60">Let's keep our household spending balanced.</p>
      </header>
      <div role="tablist" aria-label="Finance sections" className="flex flex-wrap gap-2">
        {(['expenses', 'utilities', 'payments', 'budget', 'moveout', 'analytics'] as Section[]).map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={section === value}
            onClick={() => setSection(value)}
            className={`min-h-touch rounded-full border px-5 text-sm transition-colors duration-200 ${section === value ? 'border-[#B87961] bg-[#B87961] text-[#F7F4ED]' : 'border-[#A99A88]/50 bg-[#E9E1D4] text-forest hover:bg-[#D5C6B2]'}`}
          >
            {SECTION_LABELS[value]}
          </button>
        ))}
      </div>

      {notice && (
        <p role="status" className="muji-fade rounded-control border border-[#A99A88]/40 bg-[#E9E1D4] px-4 py-2.5 text-sm text-forest">{notice}</p>
      )}

      {section === 'expenses' && (
        <>
          {expenseScreen.name === 'list' && (
            <>
              <PageHeader
                title="Expenses" icon={Receipt}
                actions={<Button onClick={() => setExpenseScreen({ name: 'form' })}><Plus size={16} aria-hidden="true" /> Add expense</Button>}
              />
              <ExpenseBrowser
                expenses={expenses}
                memberNames={DEMO_MEMBER_NAMES}
                paidByExpense={paymentsByExpenseMap(
                  payments.map((payment) => ({
                    obligationType: payment.obligationType,
                    obligationId: payment.obligationId,
                    amountSen: payment.amountSen,
                  })),
                )}
                onSelect={(expense) => setExpenseScreen({ name: 'detail', expense })}
                onAdd={() => setExpenseScreen({ name: 'form' })}
              />
            </>
          )}
          {expenseScreen.name === 'form' && (
            <>
              <PageHeader
                title={expenseScreen.expense ? 'Edit expense' : 'Add expense'}
                actions={<Button variant="secondary" onClick={() => setExpenseScreen({ name: 'list' })}>Cancel</Button>}
              />
              <ExpenseForm
                members={DEMO_MEMBERS}
                householdId={DEMO_HOUSEHOLD_ID}
                currentUserId={DEMO_MEMBERS[0]!.userId}
                expense={expenseScreen.expense}
                onSubmit={expenseScreen.expense ? handleExpenseUpdate : handleExpenseCreate}
                onCancel={() => setExpenseScreen({ name: 'list' })}
              />
            </>
          )}
          {expenseScreen.name === 'detail' && (
            <>
              <ExpenseDetail
                expense={expenseScreen.expense}
                memberNames={DEMO_MEMBER_NAMES}
                onBack={() => setExpenseScreen({ name: 'list' })}
                onEdit={() => setExpenseScreen({ name: 'form', expense: expenseScreen.expense })}
                onDelete={() => setDeletingExpense(expenseScreen.expense)}
              />
              <DeleteExpenseDialog
                open={deletingExpense !== null}
                expense={deletingExpense}
                onCancel={() => setDeletingExpense(null)}
                onConfirm={() => {
                  if (!deletingExpense) return
                  setExpenses((prev) => prev.filter((expense) => expense.id !== deletingExpense.id))
                  setDeletingExpense(null)
                  setExpenseScreen({ name: 'list' })
                  setNotice('Expense removed from the demo store.')
                }}
              />
            </>
          )}
        </>
      )}

      {section === 'utilities' && (
        <>
          {billScreen.name === 'list' && (
            <>
              <PageHeader
                title="Utility bills" icon={Zap}
                actions={<Button onClick={() => setBillScreen({ name: 'form' })}><Plus size={16} aria-hidden="true" /> Add bill</Button>}
              />
              <BillSummary
                bills={bills.map((bill) => ({
                  id: bill.id,
                  description: bill.description,
                  utilityType: bill.utilityType,
                  totalSen: bill.totalSen,
                  status: bill.status,
                  dueDate: bill.dueDate,
                  paidSen: paymentsByBillMap(
                    payments.map((payment) => ({
                      obligationType: payment.obligationType,
                      obligationId: payment.obligationId,
                      amountSen: payment.amountSen,
                    })),
                  ).get(bill.id) ?? 0,
                }))}
                overdueChecker={(bill) => {
                  const label = bill.dueDate ? formatDueLabel(bill.dueDate, new Date()) : null
                  return label?.startsWith('Overdue') ?? false
                }}
              />
              <input
                type="search"
                className="w-full min-h-touch rounded-control border border-[#A99A88]/55 bg-[#F7F4ED] px-3 text-sm"
                placeholder="Search by provider, description or period…"
                aria-label="Search utility bills"
                value={billSearch}
                onChange={(e) => setBillSearch(e.target.value)}
              />
              <UtilityFilterBar
                typeFilter={typeFilter}
                statusFilter={statusFilter}
                onTypeFilter={setTypeFilter}
                onStatusFilter={setStatusFilter}
              />
              <UtilityBillList
                bills={filteredBills}
                memberNames={DEMO_MEMBER_NAMES}
                onSelect={(bill) => setBillScreen({ name: 'detail', bill })}
              />
              {filteredBills.length === 0 && (
                <EmptyState
                  title="No bills match"
                  description={
                    bills.length === 0
                      ? 'Add your first utility bill to start smart splitting.'
                      : 'No bills match the selected filters. Try clearing them.'
                  }
                  action={<Button onClick={() => setBillScreen({ name: 'form' })}><Plus size={16} aria-hidden="true" /> Add bill</Button>}
                />
              )}
            </>
          )}
          {billScreen.name === 'form' && (
            <>
              <PageHeader
                title={billScreen.bill ? 'Edit utility bill' : 'Add utility bill'}
                actions={<Button variant="secondary" onClick={() => setBillScreen({ name: 'list' })}>Cancel</Button>}
              />
              <UtilityBillForm
                members={DEMO_MEMBERS}
                householdId={DEMO_HOUSEHOLD_ID}
                currentUserId={DEMO_MEMBERS[0]!.userId}
                bill={billScreen.bill}
                onSubmit={billScreen.bill ? handleBillUpdate : handleBillCreate}
                onCancel={() => setBillScreen({ name: 'list' })}
              />
            </>
          )}
          {billScreen.name === 'detail' && (
            <>
              <UtilityBillDetail
                bill={billScreen.bill}
                memberNames={DEMO_MEMBER_NAMES}
                onBack={() => setBillScreen({ name: 'list' })}
                onEdit={() => setBillScreen({ name: 'form', bill: billScreen.bill })}
                onDelete={() => setDeletingBill(billScreen.bill)}
              />
              <DeleteUtilityBillDialog
                open={deletingBill !== null}
                bill={deletingBill}
                canDelete={deletionGate?.isValid ?? false}
                blockReason={deletionGate?.issues[0]?.message}
                onCancel={() => setDeletingBill(null)}
                onConfirm={() => {
                  if (!deletingBill) return
                  setBills((prev) => prev.filter((bill) => bill.id !== deletingBill.id))
                  setDeletingBill(null)
                  setBillScreen({ name: 'list' })
                  setNotice('Utility bill removed from the demo store.')
                }}
              />
            </>
          )}
        </>
      )}

      {section === 'payments' && (
        <>
          <PageHeader
            title="Payments" icon={Wallet}
            actions={<Button onClick={() => setPaymentScreen({ name: 'form' })}><Plus size={16} aria-hidden="true" /> Record payment</Button>}
          />
          {paymentScreen.name === 'overview' && (
            <div className="space-y-4">
              <PaymentOverview obligations={obligations} payments={payments} memberNames={DEMO_MEMBER_NAMES} />
              <Card title="Who owes whom">
                <WhoOwesWhom balances={balances} memberNames={DEMO_MEMBER_NAMES} />
              </Card>
              <Card title="Suggested settlements">
                <SuggestedSettlements
                  suggestions={settlements.suggestions}
                  memberNames={DEMO_MEMBER_NAMES}
                  onRecordPayment={(suggestion: SuggestedTransfer) => {
                    const obligation = obligations.find(
                      (o) => o.paidByUserId === suggestion.toUserId && o.status !== 'settled',
                    )
                    setPaymentScreen({
                      name: 'form',
                      initial: obligation
                        ? { type: obligation.type, id: obligation.id, payerUserId: suggestion.fromUserId }
                        : undefined,
                    })
                  }}
                />
              </Card>
              <PaymentFilterBar
                obligationFilter={paymentTypeFilter}
                memberFilter={paymentMemberFilter}
                memberOptions={DEMO_MEMBERS}
                onObligationFilter={setPaymentTypeFilter}
                onMemberFilter={setPaymentMemberFilter}
              />
              <PaymentList
                payments={payments.filter(
                  (x) =>
                    (paymentTypeFilter === 'all' || x.obligationType === paymentTypeFilter) &&
                    (paymentMemberFilter === 'all' || x.payerUserId === paymentMemberFilter),
                )}
                memberNames={DEMO_MEMBER_NAMES}
                obligationLabel={obligationLabel}
                onSelect={(payment) => setPaymentScreen({ name: 'detail', payment })}
              />
              {payments.length === 0 && (
                <EmptyState
                  title="No payments recorded"
                  description="Record a payment toward an expense or utility bill to start tracking settlement."
                  action={<Button onClick={() => setPaymentScreen({ name: 'form' })}><Plus size={16} aria-hidden="true" /> Record payment</Button>}
                />
              )}
            </div>
          )}
          {paymentScreen.name === 'form' && (
            <>
              <PageHeader
                title="Record payment"
                actions={<Button variant="secondary" onClick={() => setPaymentScreen({ name: 'overview' })}>Cancel</Button>}
              />
              <PaymentForm
                members={DEMO_MEMBERS}
                householdId={DEMO_HOUSEHOLD_ID}
                currentUserId={DEMO_MEMBERS[0]!.userId}
                obligations={obligations}
                payments={payments}
                initialObligation={paymentScreen.initial}
                onSubmit={handlePaymentCreate}
                onCancel={() => setPaymentScreen({ name: 'overview' })}
              />
            </>
          )}
          {paymentScreen.name === 'detail' && (
            <>
              <PaymentDetail
                payment={paymentScreen.payment}
                obligation={obligations.find(
                  (o) => o.type === paymentScreen.payment.obligationType && o.id === paymentScreen.payment.obligationId,
                )}
                remainingAfterSen={remainingFor(paymentScreen.payment)}
                memberNames={DEMO_MEMBER_NAMES}
                onBack={() => setPaymentScreen({ name: 'overview' })}
                onEdit={() => {
                  setEditingPayment(paymentScreen.payment)
                  setPaymentScreen({ name: 'edit', payment: paymentScreen.payment })
                }}
                onDelete={() => setDeletingPayment(paymentScreen.payment)}
              />
              <DeletePaymentDialog
                open={deletingPayment !== null}
                payment={deletingPayment}
                onCancel={() => setDeletingPayment(null)}
                onConfirm={() => {
                  if (!deletingPayment) return
                  const next = payments.filter((x) => x.id !== deletingPayment.id)
                  setPayments(next)
                  syncStatuses(next)
                  setDeletingPayment(null)
                  setPaymentScreen({ name: 'overview' })
                  setNotice('Payment deleted; balances recalculated in the demo store.')
                }}
              />
            </>
          )}
          {paymentScreen.name === 'edit' && (
            <>
              <PageHeader
                title="Edit payment"
                actions={<Button variant="secondary" onClick={() => setPaymentScreen({ name: 'overview' })}>Cancel</Button>}
              />
              <Card title="Edit payment">
                <EditPaymentFields payment={editingPayment} onSave={handlePaymentEdit} />
              </Card>
            </>
          )}
        </>
      )}

      {section === 'budget' && (
        <>
          {budgetScreen.name === 'overview' && (
            <>
              <PageHeader
                title="Budget" icon={ChartPie}
                actions={<Button onClick={() => setBudgetScreen({ name: 'editor' })}><Plus size={16} aria-hidden="true" /> New budget</Button>}
              />
              <p className="text-xs text-forest/60">
                Demo notice — simulated figures only, no database. Actual spending comes from the demo expenses and
                utility bills (payments are settlements, not spending).
              </p>
              {budgets.length === 0 ? (
                <EmptyState
                  title="No budgets yet"
                  description="Create your first category budget to start comparing planned and actual spending."
                  action={<Button onClick={() => setBudgetScreen({ name: 'editor' })}><Plus size={16} aria-hidden="true" /> New budget</Button>}
                />
              ) : (
                <>
                  <BudgetOverview comparisons={comparisons} />
                  <BudgetCategoryList comparisons={comparisons} categoryLabel={budgetCategoryLabel} />
                </>
              )}
              <WhatIfWorkspace
                categories={budgetCategories}
                categoryLabel={budgetCategoryLabel}
                budgets={budgets.map((b) => ({ category: b.category, plannedSen: b.plannedSen }))}
                actualByCategory={actualSpending}
                memberCount={DEMO_MEMBERS.length}
              />
            </>
          )}
          {budgetScreen.name === 'editor' && (
            <>
              <PageHeader
                title={budgetScreen.budget ? 'Edit budget' : 'New budget'}
                actions={<Button variant="secondary" onClick={() => setBudgetScreen({ name: 'overview' })}>Cancel</Button>}
              />
              <BudgetEditor
                householdId={DEMO_HOUSEHOLD_ID}
                categories={budgetCategories}
                categoryLabel={budgetCategoryLabel}
                existingBudgets={budgets}
                budget={budgetScreen.budget}
                onSubmit={budgetScreen.budget ? handleBudgetUpdate : handleBudgetCreate}
                onCancel={() => setBudgetScreen({ name: 'overview' })}
              />
            </>
          )}
        </>
      )}

      {section === 'analytics' && (
        <>
          <PageHeader title="Analytics" icon={ChartNoAxesCombined} />
          <p className="text-xs text-forest/70">
            Demo notice — analytics over the fictional demo records only. Obligations (money owed) and payments (money
            recorded) are shown separately; simulations and move-out calculations are never counted here.
          </p>
          <AnalyticsView
            obligations={[
              ...expenses.map((expense) => ({
                type: 'expense' as const,
                id: expense.id,
                householdId: expense.householdId,
                totalSen: expense.totalSen,
                incurredDate: expense.expenseDate,
                category: expense.category,
                paidByUserId: expense.paidByUserId,
                participantUserIds: expense.participants.map((p) => p.userId),
                allocation: expense.allocation,
              })),
              ...bills.map((bill) => ({
                type: 'utility_bill' as const,
                id: bill.id,
                householdId: bill.householdId,
                totalSen: bill.totalSen,
                incurredDate: bill.issueDate,
                utilityType: bill.utilityType,
                paidByUserId: bill.paidByUserId,
                participantUserIds: bill.participants.map((p) => p.userId),
                allocation: bill.allocation,
              })),
            ]}
            payments={payments}
            budgets={budgets.map((b) => ({ category: b.category, plannedSen: b.plannedSen }))}
            budgetActualByCategory={actualSpending}
            memberNames={DEMO_MEMBER_NAMES}
            categoryLabel={budgetCategoryLabel}
            today={{ start: todayInMYT(), end: todayInMYT() }}
          />
        </>
      )}

      {section === 'moveout' && (
        <>
          <PageHeader title="Move-out settlement" icon={Calculator} />
          <p className="text-xs text-forest/70">
            Demo notice — calculated summaries only. Nothing is finalised, persisted, or removed from the household.
          </p>
          <MoveOutCalculator
            members={DEMO_MEMBERS}
            householdId={DEMO_HOUSEHOLD_ID}
            obligations={[
              ...expenses.map((expense) => ({
                type: 'expense' as const,
                id: expense.id,
                householdId: expense.householdId,
                totalSen: expense.totalSen,
                incurredDate: expense.expenseDate,
                paidByUserId: expense.paidByUserId,
                participantUserIds: expense.participants.map((p) => p.userId),
                allocation: expense.allocation,
              })),
              ...bills.map((bill) => ({
                type: 'utility_bill' as const,
                id: bill.id,
                householdId: bill.householdId,
                totalSen: bill.totalSen,
                incurredDate: bill.issueDate,
                paidByUserId: bill.paidByUserId,
                participantUserIds: bill.participants.map((p) => p.userId),
                allocation: bill.allocation,
              })),
            ]}
            payments={payments}
            memberNames={DEMO_MEMBER_NAMES}
            obligationLabel={obligationLabel}
          />
        </>
      )}
    </div>
  )
}

function EditPaymentFields({ payment, onSave }: { payment: Payment | null; onSave: (patch: { amountSen: number; paymentDate: string; note: string | null }) => void }) {
  const [amountText, setAmountText] = useState(payment ? (payment.amountSen / 100).toFixed(2) : '')
  const [paymentDate, setPaymentDate] = useState(payment?.paymentDate ?? '')
  const [note, setNote] = useState(payment?.note ?? '')
  const [error, setError] = useState<string | null>(null)
  const amountSen = parseMYRToSen(amountText)
  return (
    <div className="space-y-4">
      <TextInput label="Amount (RM)" type="text" inputMode="decimal" value={amountText}
        onChange={(e) => setAmountText(e.target.value)} error={amountText !== '' && amountSen === null ? 'Enter an amount like 123.45.' : undefined} />
      <TextInput label="Payment date" type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} />
      <TextInput label="Note (optional)" type="text" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
      <Button
        onClick={() => {
          if (amountSen === null || amountSen <= 0) {
            setError('Enter a valid payment amount.')
            return
          }
          setError(null)
          onSave({ amountSen, paymentDate, note: note === '' ? null : note })
        }}
      >
        Save changes
      </Button>
    </div>
  )
}
