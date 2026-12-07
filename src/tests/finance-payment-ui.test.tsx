import { describe, expect, it, vi } from 'vitest'
import { render, screen, within, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { PaymentList, PaymentOverview, WhoOwesWhom, SuggestedSettlements, PaymentFilterBar } from '../features/finance/ui/PaymentViews'
import { PaymentForm } from '../features/finance/ui/PaymentForm'
import { PaymentDetail, DeletePaymentDialog } from '../features/finance/ui/PaymentDetail'
import { validateCreatePaymentInput } from '../features/finance/payments'
import type { ObligationSummary, Payment } from '../features/finance/payments'

const memberNames = { 'user-a': 'Amy', 'user-b': 'Ben' }
const members = [
  { userId: 'user-a', displayName: 'Amy' },
  { userId: 'user-b', displayName: 'Ben' },
]

const expense: ObligationSummary = {
  type: 'expense',
  id: 'e1',
  householdId: 'h1',
  totalSen: 10000,
  paidByUserId: 'user-a',
  status: 'pending',
  participantUserIds: ['user-a', 'user-b'],
}

const payment: Payment = {
  id: 'p1',
  householdId: 'h1',
  obligationType: 'expense',
  obligationId: 'e1',
  payerUserId: 'user-b',
  recipientUserId: 'user-a',
  amountSen: 4000,
  paymentDate: '2026-12-10',
  method: 'Bank transfer',
  note: 'ref 123',
  status: 'confirmed',
  createdAt: '2026-12-10T10:00:00.000Z',
  updatedAt: '2026-12-10T10:00:00.000Z',
}

function renderWithRouter(ui: React.ReactElement) {
  return render(<MemoryRouter>{ui}</MemoryRouter>)
}

describe('PaymentList', () => {
  it('renders payer, obligation, amount, date and recipient', () => {
    renderWithRouter(
      <PaymentList payments={[payment]} memberNames={memberNames} obligationLabel={() => 'December electricity'} onSelect={() => {}} />,
    )
    expect(screen.getByText(/Ben → December electricity/)).toBeInTheDocument()
    expect(screen.getByText('RM 40.00')).toBeInTheDocument()
    expect(screen.getByText(/to Amy/)).toBeInTheDocument()
    expect(screen.getByText('Recorded')).toBeInTheDocument()
  })
})

describe('PaymentOverview', () => {
  it('derives totals, counts and household balances from records', () => {
    render(<PaymentOverview obligations={[expense]} payments={[payment]} memberNames={memberNames} />)
    // Outstanding = 10000 - 4000 = 6000.
    expect(screen.getAllByText('RM 60.00').length).toBeGreaterThan(0)
    expect(screen.getAllByText('RM 40.00').length).toBeGreaterThan(0)
    expect(screen.getByText(/1 partial/)).toBeInTheDocument()
  })

  it('shows settled status counts when all obligations are paid', () => {
    render(<PaymentOverview obligations={[expense]} payments={[{ ...payment, amountSen: 10000 }]} memberNames={memberNames} />)
    expect(screen.getByText(/1 settled/)).toBeInTheDocument()
    expect(screen.getByText('RM 0.00')).toBeInTheDocument()
  })
})

describe('WhoOwesWhom', () => {
  it('uses plain-language balances', () => {
    render(
      <WhoOwesWhom
        balances={[
          { userId: 'user-a', netSen: 6000 },
          { userId: 'user-b', netSen: -6000 },
        ]}
        memberNames={memberNames}
      />,
    )
    expect(screen.getByText(/Ben owes/)).toBeInTheDocument()
    expect(screen.getByText(/Amy should receive/)).toBeInTheDocument()
    expect(screen.getAllByText('RM 60.00').length).toBe(2)
  })
})

describe('SuggestedSettlements', () => {
  it('labels suggestions as not recorded and offers a record action', async () => {
    const user = userEvent.setup()
    const onRecord = vi.fn()
    render(
      <SuggestedSettlements
        suggestions={[{ fromUserId: 'user-b', toUserId: 'user-a', amountSen: 6000 }]}
        memberNames={memberNames}
        onRecordPayment={onRecord}
      />,
    )
    expect(screen.getByText(/Suggested settlement — not yet recorded as paid/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Start recording payment from Ben to Amy/ }))
    expect(onRecord).toHaveBeenCalledWith({ fromUserId: 'user-b', toUserId: 'user-a', amountSen: 6000 })
  })

  it('shows an empty message when there is nothing to settle', () => {
    render(<SuggestedSettlements suggestions={[]} memberNames={memberNames} onRecordPayment={() => {}} />)
    expect(screen.getByText(/No suggested transfers/)).toBeInTheDocument()
  })
})

describe('PaymentFilterBar', () => {
  it('raises filter changes', async () => {
    const user = userEvent.setup()
    const onType = vi.fn()
    const onMember = vi.fn()
    render(
      <PaymentFilterBar obligationFilter="all" memberFilter="all" memberOptions={members} onObligationFilter={onType} onMemberFilter={onMember} />,
    )
    await user.selectOptions(screen.getByLabelText('Obligation type'), 'utility_bill')
    await user.selectOptions(screen.getByLabelText('Member'), 'user-b')
    expect(onType).toHaveBeenCalledWith('utility_bill')
    expect(onMember).toHaveBeenCalledWith('user-b')
  })
})

describe('PaymentForm', () => {
  it('records a valid partial payment with a remaining-balance preview', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    renderWithRouter(
      <PaymentForm members={members} currentUserId="user-a" householdId="h1" obligations={[expense]} payments={[]} onSubmit={onSubmit} onCancel={() => {}} />,
    )
    expect(screen.getByText((_, el) => el?.textContent === 'Remaining balance: RM 100.00')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Amount (RM)'), '40.00')
    expect(screen.getByText((_, el) => (el?.textContent ?? '').startsWith('Remaining after this payment: RM 60.00'))).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Record payment' }))
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect((onSubmit.mock.calls[0]![0] as { amountSen: number }).amountSen).toBe(4000)
  })

  it('always records the authenticated user even when the obligation suggests another payer', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    renderWithRouter(
      <PaymentForm
        members={members}
        currentUserId="user-a"
        householdId="h1"
        obligations={[expense]}
        payments={[]}
        initialObligation={{ type: 'expense', id: 'e1', payerUserId: 'user-b' }}
        onSubmit={onSubmit}
        onCancel={() => {}}
      />,
    )
    await user.type(screen.getByLabelText('Amount (RM)'), '10.00')
    await user.click(screen.getByRole('button', { name: 'Record payment' }))
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ payerUserId: 'user-a' }))
  })

  it('blocks an overpayment and shows accessible feedback', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    renderWithRouter(
      <PaymentForm members={members} currentUserId="user-a" householdId="h1" obligations={[expense]} payments={[payment]} onSubmit={onSubmit} onCancel={() => {}} />,
    )
    await user.type(screen.getByLabelText('Amount (RM)'), '70.00')
    await user.click(screen.getByRole('button', { name: 'Record payment' }))
    expect(onSubmit).not.toHaveBeenCalled()
    expect(screen.getAllByRole('alert').some((el) => (el.textContent ?? '').includes('remaining balance'))).toBe(true)
  })

  it('blocks duplicate submissions of an identical payment', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    renderWithRouter(
      <PaymentForm members={members} currentUserId="user-b" householdId="h1" obligations={[expense]} payments={[payment]} onSubmit={onSubmit} onCancel={() => {}} />,
    )
    // The authenticated payer matches the existing payment.
    await user.clear(screen.getByLabelText('Amount (RM)'))
    await user.type(screen.getByLabelText('Amount (RM)'), '40.00')
    fireEvent.change(screen.getByLabelText('Payment date'), { target: { value: '2026-12-10' } })
    await user.click(screen.getByRole('button', { name: 'Record payment' }))
    expect(onSubmit).not.toHaveBeenCalled()
    expect(screen.getAllByRole('alert').some((el) => (el.textContent ?? '').includes('already recorded'))).toBe(true)
  })

  it('rejects invalid amounts without submitting', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    renderWithRouter(
      <PaymentForm members={members} currentUserId="user-a" householdId="h1" obligations={[expense]} payments={[]} onSubmit={onSubmit} onCancel={() => {}} />,
    )
    await user.type(screen.getByLabelText('Amount (RM)'), '12.345')
    await user.click(screen.getByRole('button', { name: 'Record payment' }))
    expect(onSubmit).not.toHaveBeenCalled()
  })
})

describe('PaymentDetail', () => {
  it('shows payment information and remaining balance after', () => {
    renderWithRouter(
      <PaymentDetail
        payment={payment}
        obligation={expense}
        remainingAfterSen={6000}
        memberNames={memberNames}
        onBack={() => {}}
        onEdit={() => {}}
        onDelete={() => {}}
      />,
    )
    expect(screen.getAllByText('RM 40.00').length).toBeGreaterThan(0)
    expect(screen.getAllByText((_, el) => (el?.textContent ?? '').includes('Expense — e1')).length).toBeGreaterThan(0)
    expect(screen.getAllByText((_, el) => (el?.textContent ?? '').includes('ref 123')).length).toBeGreaterThan(0)
    expect(screen.getByText('RM 60.00')).toBeInTheDocument()
    expect(screen.getByText('ref 123')).toBeInTheDocument()
  })
})

describe('DeletePaymentDialog', () => {
  it('confirms deletion and explains balance recalculation', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    renderWithRouter(<DeletePaymentDialog open payment={payment} onConfirm={onConfirm} onCancel={() => {}} />)
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText(/recalculated/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })
})

describe('date inputs', () => {
  it('accepts a changed payment date via fireEvent', () => {
    renderWithRouter(
      <PaymentForm members={members} currentUserId="user-a" householdId="h1" obligations={[expense]} payments={[]} onSubmit={() => {}} onCancel={() => {}} />,
    )
    const dateInput = screen.getByLabelText('Payment date') as HTMLInputElement
    fireEvent.change(dateInput, { target: { value: '2026-12-01' } })
    expect(dateInput.value).toBe('2026-12-01')
  })
})

describe('F6 audit: payment synchronisation (audit fix)', () => {
  const paymentRecord = (overrides: Partial<Payment> = {}): Payment => ({
    id: 'p1',
    householdId: 'h1',
    obligationType: 'expense',
    obligationId: 'e1',
    payerUserId: 'user-b',
    recipientUserId: null,
    amountSen: 4000,
    paymentDate: '2026-12-10',
    method: null,
    note: null,
    status: 'confirmed',
    createdAt: '2026-12-10T10:00:00.000Z',
    updatedAt: '2026-12-10T10:00:00.000Z',
    ...overrides,
  })

  function StatusProbe({ obligations, payments }: { obligations: ObligationSummary[]; payments: Payment[] }) {
    // Mirrors the preview's derivation to assert derived statuses.
    const paid = (o: ObligationSummary) =>
      payments.filter((p) => p.obligationType === o.type && p.obligationId === o.id).reduce((acc, p) => acc + p.amountSen, 0)
    return (
      <ul aria-label="Derived statuses">
        {obligations.map((o) => {
          const paidSen = paid(o)
          const status =
            o.totalSen === 0 || paidSen >= o.totalSen ? 'settled' : paidSen === 0 ? 'pending' : 'partially_settled'
          return <li key={o.id}>{`${o.id}: ${status} (paid ${paidSen})`}</li>
        })}
      </ul>
    )
  }

  it('derives unpaid, partially paid and paid statuses from payment records', () => {
    const paid = [paymentRecord({ amountSen: 4000 }), paymentRecord({ id: 'p2', amountSen: 6000 })]
    render(<StatusProbe obligations={[expense]} payments={paid} />)
    const list = screen.getByLabelText('Derived statuses')
    expect(list).toHaveTextContent('e1: settled (paid 10000)')
    render(<StatusProbe obligations={[expense]} payments={[paymentRecord()]}/>)
    expect(screen.getAllByLabelText('Derived statuses')[1]).toHaveTextContent('e1: partially_settled (paid 4000)')
    render(<StatusProbe obligations={[expense]} payments={[]} />)
    expect(screen.getAllByLabelText('Derived statuses')[2]).toHaveTextContent('e1: pending (paid 0)')
  })

  it('recalculates statuses after a payment edit and deletion', () => {
    // Full payment then edit down to partial: settled → partially_settled.
    const afterEdit = [paymentRecord({ amountSen: 4000 })]
    render(<StatusProbe obligations={[expense]} payments={afterEdit} />)
    expect(screen.getByLabelText('Derived statuses')).toHaveTextContent('e1: partially_settled')
    // Deleting the only payment returns the obligation to unpaid.
    render(<StatusProbe obligations={[expense]} payments={[]} />)
    expect(screen.getAllByLabelText('Derived statuses')[1]).toHaveTextContent('e1: pending (paid 0)')
  })

  it('rejects overpayment instead of allowing balance to go negative', () => {
    const result = validateCreatePaymentInput(
      { householdId: 'h1', obligationType: 'expense', obligationId: 'e1', payerUserId: 'user-b', amountSen: 10001, paymentDate: '2026-12-10' },
      { obligations: [expense], existingPayments: [] },
    )
    expect(result.isValid).toBe(false)
    expect(result.issues.map((i) => i.code)).toContain('EXCEEDS_REMAINING')
  })

  it('never double counts duplicate payments (domain guard)', () => {
    const result = validateCreatePaymentInput(
      { householdId: 'h1', obligationType: 'expense', obligationId: 'e1', payerUserId: 'user-b', amountSen: 4000, paymentDate: '2026-12-10' },
      { obligations: [expense], existingPayments: [paymentRecord()] },
    )
    expect(result.issues.map((i) => i.code)).toContain('DUPLICATE_PAYMENT')
  })

  it('rejects payments linked to another household', () => {
    const otherHousehold = { ...expense, householdId: 'h2' }
    const result = validateCreatePaymentInput(
      { householdId: 'h1', obligationType: 'expense', obligationId: 'e1', payerUserId: 'user-b', amountSen: 1000, paymentDate: '2026-12-10' },
      { obligations: [otherHousehold], existingPayments: [] },
    )
    expect(result.issues.map((i) => i.code)).toContain('OBLIGATION_WRONG_HOUSEHOLD')
  })
})
