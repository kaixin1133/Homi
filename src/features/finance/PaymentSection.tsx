/**
 * Production Payments section (parity with preview Payments tab).
 * Same screen structure as the preview: overview (progress + who-owes-whom +
 * suggested settlements + filters + list), record form, detail, edit and
 * delete — with real household data from the FinancePage snapshot.
 */
import { Plus, Wallet } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { EmptyState } from '../../components/ui/Feedback'
import { PageHeader } from '../../components/ui/PageHeader'
import { TextInput } from '../../components/ui/Input'
import { PaymentList, PaymentOverview, PaymentFilterBar, WhoOwesWhom, SuggestedSettlements } from './ui/PaymentViews'
import { PaymentForm } from './ui/PaymentForm'
import type { PaymentFormObligation } from './ui/paymentLabels'
import { PaymentDetail, DeletePaymentDialog } from './ui/PaymentDetail'
import { parseMYRToSen } from '../../utils/currency'
import {
  calculateHouseholdBalances,
  outstandingBalance,
  validateUpdatePaymentInput,
  validateEditedTotals,
  type ObligationSummary,
  type Payment,
} from './payments'
import { suggestSettlements, type SuggestedTransfer } from './settlements'
import { deletePayment, recordPayment, updatePayment } from './services/paymentService'
import type { FinanceDataSnapshot } from './FinancePage'
import type { FinanceMember } from './financeContext'

export interface PaymentSectionProps {
  householdId: string
  userId: string
  members: FinanceMember[]
  snapshot: FinanceDataSnapshot
  payments: Payment[]
  onDataChanged: () => void
  onError: (message: string) => void
  /** Fired when a scan detects a document of ANOTHER type: the parent
   * switches sections so the user lands in the matching form. */
  onScanSwitch?: (target: 'expense' | 'bills' | 'payments') => void
}

type Screen =
  | { name: 'overview' }
  | { name: 'form'; initial?: { type: ObligationSummary['type']; id: string; payerUserId?: string } }
  | { name: 'detail'; payment: Payment }
  | { name: 'edit'; payment: Payment }

export function PaymentSection({ householdId, userId, members, snapshot, payments, onDataChanged, onError, onScanSwitch }: PaymentSectionProps) {
  const [screen, setScreen] = useState<Screen>({ name: 'overview' })
  const [deletingPayment, setDeletingPayment] = useState<Payment | null>(null)
  const [typeFilter, setTypeFilter] = useState<ObligationSummary['type'] | 'all'>('all')
  const [memberFilter, setMemberFilter] = useState<string | 'all'>('all')

  // Obligations derive from the loaded snapshot; bill status comes from the
  // persisted rows (synced by the payment RPC), expense status derives from
  // recorded payments inside the UI components.
  const obligations: PaymentFormObligation[] = [
    ...snapshot.expenses.map((expense) => ({
      type: 'expense' as const,
      id: expense.id,
      householdId: expense.householdId,
      totalSen: expense.totalSen,
      paidByUserId: expense.paidByUserId,
      displayName: expense.title,
      category: expense.category,
      status: 'pending' as const,
      participantUserIds: expense.allocations.map((a) => a.userId),
      allocationUnavailable: expense.paidByUserId == null,
    })),
    ...snapshot.bills.map((bill) => ({
      type: 'utility_bill' as const,
      id: bill.id,
      householdId: bill.householdId,
      totalSen: bill.totalSen,
      paidByUserId: bill.paidByUserId,
      displayName: bill.description,
      utilityType: bill.utilityType,
      status: bill.status,
      participantUserIds: bill.participants.map((p) => p.userId),
      allocation: bill.allocations.length ? { allocations: bill.allocations.map((a) => ({ userId: a.userId, allocatedSen: a.allocatedSen })) } : null,
      allocationUnavailable: bill.allocationInputAvailable === false && bill.allocationSharesComplete !== true,
    })),
  ]
  const balances = calculateHouseholdBalances(obligations, payments)
  const settlements = suggestSettlements(balances)
  const memberNames = Object.fromEntries(members.map((m) => [m.userId, m.displayName]))
  const obligationLabel = (type: ObligationSummary['type'], id: string) => {
    if (type === 'expense') return snapshot.expenses.find((e) => e.id === id)?.title ?? id
    return snapshot.bills.find((b) => b.id === id)?.description ?? id
  }
  const remainingFor = (payment: Payment) => {
    const obligation = obligations.find((o) => o.type === payment.obligationType && o.id === payment.obligationId)
    if (!obligation) return 0
    const others = payments.filter(
      (x) => x.obligationType === obligation.type && x.obligationId === obligation.id && x.id !== payment.id,
    )
    return outstandingBalance(obligation.totalSen, [...others, payment])
  }

  const handleDelete = (payment: Payment) => {
    void deletePayment(householdId, payment.id).then((result) => {
      if ('error' in result) {
        onError(result.error.message)
        return
      }
      onDataChanged()
    })
  }

  if (screen.name === 'form') {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Record payment" icon={Wallet}
          actions={<Button variant="secondary" onClick={() => setScreen({ name: 'overview' })}>Cancel</Button>}
        />
        <PaymentForm
          members={members}
          householdId={householdId}
          onScanSwitch={onScanSwitch}
          currentUserId={userId}
          obligations={obligations}
          payments={payments}
          initialObligation={screen.initial}
          onSubmit={async (input) => {
            const result = await recordPayment(input)
            if ('error' in result) {
              onError(result.error.message)
              return
            }
            onDataChanged()
            setScreen({ name: 'overview' })
          }}
          onCancel={() => setScreen({ name: 'overview' })}
        />
      </div>
    )
  }

  if (screen.name === 'detail') {
    const isPayer = screen.payment.payerUserId === userId
    return (
      <div className="space-y-4">
        <PaymentDetail
          payment={screen.payment}
          obligation={obligations.find(
            (o) => o.type === screen.payment.obligationType && o.id === screen.payment.obligationId,
          )}
          remainingAfterSen={remainingFor(screen.payment)}
          memberNames={memberNames}
          onBack={() => setScreen({ name: 'overview' })}
          onEdit={isPayer ? () => setScreen({ name: 'edit', payment: screen.payment }) : undefined}
          onDelete={isPayer ? () => setDeletingPayment(screen.payment) : undefined}
        />
        <DeletePaymentDialog
          open={deletingPayment !== null}
          payment={deletingPayment}
          onCancel={() => setDeletingPayment(null)}
          onConfirm={() => {
            if (deletingPayment) handleDelete(deletingPayment)
            setDeletingPayment(null)
            setScreen({ name: 'overview' })
          }}
        />
      </div>
    )
  }

  if (screen.name === 'edit') {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Edit payment"
          actions={<Button variant="secondary" onClick={() => setScreen({ name: 'overview' })}>Cancel</Button>}
        />
        <Card title="Edit payment">
          <EditPaymentFields
            payment={screen.payment}
            onSave={(patch) => {
              const edited: Payment = { ...screen.payment, ...patch }
              const obligation = obligations.find(
                (o) => o.type === edited.obligationType && o.id === edited.obligationId,
              )
              if (!obligation) return
              if (!validateUpdatePaymentInput(screen.payment, patch, { obligation }).isValid) {
                onError('The edited payment is not valid for this obligation.')
                return
              }
              const siblings = payments.filter(
                (x) => x.obligationType === obligation.type && x.obligationId === obligation.id && x.id !== edited.id,
              )
              if (!validateEditedTotals(obligation, [...siblings, edited]).isValid) {
                onError('The edited amounts would overpay this obligation.')
                return
              }
              void updatePayment({
                householdId,
                paymentId: edited.id,
                amountSen: edited.amountSen,
                paymentDate: edited.paymentDate,
                method: edited.method,
                note: edited.note,
              }).then((result) => {
                if ('error' in result) {
                  onError(result.error.message)
                  return
                }
                onDataChanged()
                setScreen({ name: 'overview' })
              })
            }}
          />
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Payments" icon={Wallet}
        actions={<Button onClick={() => setScreen({ name: 'form' })}><Plus size={16} aria-hidden="true" /> Record payment</Button>}
      />
      <PaymentOverview obligations={obligations} payments={payments} memberNames={memberNames} />
      <Card title="Who owes whom">
        <WhoOwesWhom balances={balances} memberNames={memberNames} />
      </Card>
      <Card title="Suggested settlements">
        <SuggestedSettlements
          suggestions={settlements.suggestions}
          memberNames={memberNames}
          onRecordPayment={(suggestion: SuggestedTransfer) => {
            const obligation = obligations.find(
              (o) => o.paidByUserId === suggestion.toUserId && o.status !== 'settled',
            )
            setScreen({
              name: 'form',
              initial: obligation
                ? { type: obligation.type, id: obligation.id, payerUserId: suggestion.fromUserId }
                : undefined,
            })
          }}
        />
      </Card>
      <PaymentFilterBar
        obligationFilter={typeFilter}
        memberFilter={memberFilter}
        memberOptions={members}
        onObligationFilter={setTypeFilter}
        onMemberFilter={setMemberFilter}
      />
      <PaymentList
        payments={payments.filter(
          (x) =>
            (typeFilter === 'all' || x.obligationType === typeFilter) &&
            (memberFilter === 'all' || x.payerUserId === memberFilter),
        )}
        memberNames={memberNames}
        obligationLabel={obligationLabel}
        onSelect={(payment) => setScreen({ name: 'detail', payment })}
      />
      {payments.length === 0 && (
        <EmptyState
          title="No payments recorded"
          description="Use the Record payment button above to track a settlement toward an expense or utility bill."
        />
      )}
    </div>
  )
}

function EditPaymentFields({
  payment,
  onSave,
}: {
  payment: Payment | null
  onSave: (patch: { amountSen: number; paymentDate: string; method: string | null; note: string | null }) => void
}) {
  const [amountText, setAmountText] = useState(payment ? (payment.amountSen / 100).toFixed(2) : '')
  const [paymentDate, setPaymentDate] = useState(payment?.paymentDate ?? '')
  const [method, setMethod] = useState(payment?.method ?? '')
  const [note, setNote] = useState(payment?.note ?? '')
  const [error, setError] = useState<string | null>(null)
  const amountSen = parseMYRToSen(amountText)
  return (
    <div className="space-y-4">
      <TextInput
        label="Amount (RM)"
        type="text"
        inputMode="decimal"
        value={amountText}
        onChange={(e) => setAmountText(e.target.value)}
        error={amountText !== '' && amountSen === null ? 'Enter an amount like 123.45.' : undefined}
      />
      <TextInput label="Payment date" type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} />
      <TextInput label="Method (optional)" type="text" value={method} onChange={(e) => setMethod(e.target.value)} maxLength={40} />
      <TextInput label="Note (optional)" type="text" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
      <Button
        onClick={() => {
          if (amountSen === null || amountSen <= 0) {
            setError('Enter a valid payment amount.')
            return
          }
          setError(null)
          onSave({ amountSen, paymentDate, method: method === '' ? null : method, note: note === '' ? null : note })
        }}
      >
        Save changes
      </Button>
    </div>
  )
}
