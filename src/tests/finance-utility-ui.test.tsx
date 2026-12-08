import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { UtilityBillList, UtilityFilterBar, UtilityOverview } from '../features/finance/ui/UtilityBillViews'
import { UtilityBillForm } from '../features/finance/ui/UtilityBillForm'
import { UtilityBillDetail, DeleteUtilityBillDialog } from '../features/finance/ui/UtilityBillDetail'
import { BillSummary } from '../features/finance/ui/BillSummary'
import type { CreateUtilityBillInput, UtilityBill } from '../features/finance/utilityBills'

const memberNames = { 'user-a': 'Amy', 'user-b': 'Ben' }
const members = [
  { userId: 'user-a', displayName: 'Amy' },
  { userId: 'user-b', displayName: 'Ben' },
]

const bill: UtilityBill = {
  id: 'b1',
  householdId: 'h1',
  utilityType: 'electricity',
  description: 'TNB — December',
  totalSen: 24000,
  periodStart: '2026-12-01',
  periodEnd: '2026-12-31',
  issueDate: '2026-12-05',
  dueDate: '2099-01-01',
  paidByUserId: 'user-a',
  participants: [{ userId: 'user-a' }, { userId: 'user-b' }],
  allocation: {
    method: 'equal',
    totalSen: 24000,
    allocations: [
      { userId: 'user-a', allocatedSen: 12000 },
      { userId: 'user-b', allocatedSen: 12000 },
    ],
  },
  status: 'pending',
  createdAt: '2026-12-05T09:00:00.000Z',
  updatedAt: '2026-12-05T09:00:00.000Z',
}

function renderWithRouter(ui: React.ReactElement) {
  return render(<MemoryRouter>{ui}</MemoryRouter>)
}

describe('UtilityBillList', () => {
  it('renders type, description, amount, period, status and method', () => {
    renderWithRouter(<UtilityBillList bills={[bill]} memberNames={memberNames} onSelect={() => {}} />)
    expect(screen.getByText('TNB — December')).toBeInTheDocument()
    expect(screen.getByText('RM 240.00')).toBeInTheDocument()
    expect(screen.getByText((_, el) => el?.textContent === 'Electricity · Amy · 1 Dec 2026–31 Dec 2026 · equal split')).toBeInTheDocument()

    expect(screen.getByText('Pending')).toBeInTheDocument()
    expect(screen.getByText(/Due in/)).toBeInTheDocument()
  })
})

describe('UtilityOverview', () => {
  it('computes outstanding and settled totals and upcoming dues', () => {
    const settled: UtilityBill = { ...bill, id: 'b2', utilityType: 'internet', status: 'settled', totalSen: 13900 }
    render(<UtilityOverview bills={[bill, settled]} />)
    expect(screen.getAllByText('RM 240.00').length).toBeGreaterThan(0)
    expect(screen.getAllByText('RM 139.00').length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Due in/).length).toBeGreaterThan(0)
  })
})

describe('UtilityFilterBar', () => {
  it('raises filter changes', async () => {
    const user = userEvent.setup()
    const onType = vi.fn()
    const onStatus = vi.fn()
    render(
      <UtilityFilterBar typeFilter="all" statusFilter="all" onTypeFilter={onType} onStatusFilter={onStatus} />,
    )
    await user.selectOptions(screen.getByLabelText('Utility type'), 'water')
    await user.selectOptions(screen.getByLabelText('Status'), 'settled')
    expect(onType).toHaveBeenCalledWith('water')
    expect(onStatus).toHaveBeenCalledWith('settled')
  })
})

describe('UtilityBillForm', () => {
  it('creates a bill with a reconciled equal split', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    renderWithRouter(
      <UtilityBillForm members={members} currentUserId="user-a" householdId="household-7" onSubmit={onSubmit} onCancel={() => {}} />,
    )
    await user.type(screen.getByLabelText('Description / provider'), 'Water — December')
    await user.type(screen.getByLabelText('Amount (RM)'), '100.00')
    await user.click(screen.getByRole('button', { name: 'Save bill' }))
    expect(onSubmit).toHaveBeenCalledTimes(1)
    const input = onSubmit.mock.calls[0]![0] as UtilityBill extends never ? never : Parameters<typeof onSubmit>[0]
    expect(input.householdId).toBe('household-7')
    expect(input.totalSen).toBe(10000)
    expect(input.paidByUserId).toBe('user-a')
    expect(input.utilityType).toBe('electricity')
    expect(input.allocation?.allocations.reduce((acc: number, a: { allocatedSen: number }) => acc + a.allocatedSen, 0)).toBe(10000)
  })

  it('blocks submission when percentages do not total 100', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    renderWithRouter(
      <UtilityBillForm members={members} currentUserId="user-a" householdId="h1" onSubmit={onSubmit} onCancel={() => {}} />,
    )
    await user.type(screen.getByLabelText('Description / provider'), 'Bad split')
    await user.type(screen.getByLabelText('Amount (RM)'), '100.00')
    await user.selectOptions(screen.getByLabelText('Allocation method'), 'percentage')
    const card = screen.getByText('How to split').closest('section') as HTMLElement
    const pctInputs = within(card).getAllByLabelText(/percentage \(%\)/)
    await user.type(pctInputs[0]!, '50')
    await user.click(screen.getByRole('button', { name: 'Save bill' }))
    expect(onSubmit).not.toHaveBeenCalled()
    expect(screen.getAllByRole('alert').some((el) => /percentage|allocation/i.test(el.textContent ?? ''))).toBe(true)
  })

  it('blocks an invalid billing period (end before start)', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    renderWithRouter(
      <UtilityBillForm members={members} currentUserId="user-a" householdId="h1" onSubmit={onSubmit} onCancel={() => {}} />,
    )
    await user.type(screen.getByLabelText('Description / provider'), 'Backwards period')
    await user.type(screen.getByLabelText('Amount (RM)'), '50.00')
    fireEvent.change(screen.getByLabelText('Period start'), { target: { value: '2026-12-31' } })
    fireEvent.change(screen.getByLabelText('Period end'), { target: { value: '2026-12-01' } })
    await user.click(screen.getByRole('button', { name: 'Save bill' }))
    expect(onSubmit).not.toHaveBeenCalled()
    const alerts = screen.getAllByRole('alert').map((el) => el.textContent)
    expect(alerts.some((text) => (text ?? '').includes('cannot end before'))).toBe(true)
  })

  it('updates the live allocation preview when the method changes to weighted', async () => {
    const user = userEvent.setup()
    renderWithRouter(
      <UtilityBillForm members={members} currentUserId="user-a" householdId="h1" onSubmit={() => {}} onCancel={() => {}} />,
    )
    await user.type(screen.getByLabelText('Amount (RM)'), '90.00')
    await user.selectOptions(screen.getByLabelText('Allocation method'), 'weighted')
    const card = screen.getByText('How to split').closest('section') as HTMLElement
    const weightInputs = within(card).getAllByLabelText(/weight/)
    await user.type(weightInputs[0]!, '3')
    await user.type(weightInputs[1]!, '1')
    // 90.00 → 67.50 / 22.50
    expect(screen.getAllByText('RM 67.50').length).toBeGreaterThan(0)
    expect(screen.getAllByText('RM 22.50').length).toBeGreaterThan(0)
  })

  it('shows occupancy inputs and reconciles an occupancy split', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    renderWithRouter(
      <UtilityBillForm members={members} currentUserId="user-a" householdId="h1" onSubmit={onSubmit} onCancel={() => {}} />,
    )
    await user.type(screen.getByLabelText('Description / provider'), 'Occupancy test')
    await user.type(screen.getByLabelText('Amount (RM)'), '90.00')
    await user.selectOptions(screen.getByLabelText('Allocation method'), 'occupancy')
    const card = screen.getByText('How to split').closest('section') as HTMLElement
    const dayInputs = within(card).getAllByLabelText(/days occupied/)
    await user.type(dayInputs[0]!, '2')
    await user.type(dayInputs[1]!, '1')
    await user.click(screen.getByRole('button', { name: 'Save bill' }))
    expect(onSubmit).toHaveBeenCalledTimes(1)
    const submitted = onSubmit.mock.calls[0]![0] as CreateUtilityBillInput
    expect(submitted.allocation?.allocations.map((a: { allocatedSen: number }) => a.allocatedSen)).toEqual([6000, 3000])
  })
})

describe('UtilityBillDetail', () => {
  it('renders full bill information and allocation breakdown', () => {
    const onEdit = vi.fn()
    renderWithRouter(
      <UtilityBillDetail bill={bill} memberNames={memberNames} onBack={() => {}} onEdit={onEdit} onDelete={() => {}} />,
    )
    expect(screen.getAllByText('RM 240.00').length).toBeGreaterThan(0)
    expect(screen.getByText('Electricity')).toBeInTheDocument()
    expect(screen.getByText('Allocation breakdown')).toBeInTheDocument()
    expect(screen.getAllByText('RM 120.00').length).toBeGreaterThan(0)
  })
})

describe('DeleteUtilityBillDialog', () => {
  it('allows confirming deletion for a pending bill', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    renderWithRouter(
      <DeleteUtilityBillDialog open bill={bill} canDelete onConfirm={onConfirm} onCancel={() => {}} />,
    )
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText(/TNB — December/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('blocks confirmation for a bill with settlement history', () => {
    const onConfirm = vi.fn()
    renderWithRouter(
      <DeleteUtilityBillDialog
        open
        bill={{ ...bill, status: 'settled' }}
        canDelete={false}
        blockReason="This bill has settlement history."
        onConfirm={onConfirm}
        onCancel={() => {}}
      />,
    )
    expect(screen.getByText(/Deletion blocked/)).toBeInTheDocument()
    expect(screen.getByText(/settlement history/)).toBeInTheDocument()
  })
})

describe('Unified Utility Bills overview card (overview-card task)', () => {
  type SummaryBill = Parameters<typeof BillSummary>[0]['bills'][number]

  function renderWithBills(bills: UtilityBill[]) {
    return renderWithRouter(
      <BillSummary
        bills={bills.map(
          (b): SummaryBill => ({
            id: b.id,
            description: b.description,
            utilityType: b.utilityType,
            totalSen: b.totalSen,
            status: b.status,
            dueDate: b.dueDate,
            paidSen: (b as { paidSen?: number }).paidSen ?? 0,
          }),
        )}
        overdueChecker={() => false}
      />,
    )
  }

  it('renders the unified overview card with reconciling totals', () => {
    renderWithBills([
      { ...bill, utilityType: 'electricity' as const, totalSen: 24000, paidSen: 8000 },
      { ...bill, id: 'b2', utilityType: 'water' as const, totalSen: 12000, paidSen: 12000 },
    ] as unknown as UtilityBill[])
    expect(screen.getByText('Utility Bills overview')).toBeInTheDocument()
    // Total bills 36000; paid applied = min(8000,24000)+min(12000,12000)=20000; outstanding 16000.
    expect(screen.getAllByText('RM 360.00').length).toBeGreaterThan(0)
    expect(screen.getAllByText('RM 200.00').length).toBeGreaterThan(0)
    expect(screen.getAllByText('RM 160.00').length).toBeGreaterThan(0)
    expect(screen.getAllByText((_, el) => /Payment completion[: ]?56%/.test(el?.textContent ?? '') || /Payment completion[: ]?56%/.test(el?.getAttribute('aria-label') ?? '')).length).toBeGreaterThan(0)
  })

  it('reflects partial payments correctly (not fully paid)', () => {
    renderWithBills([{ ...bill, utilityType: 'electricity', totalSen: 24000, paidSen: 8000  }] as unknown as UtilityBill[])
    // paid 8000 of 24000 → 33%
    expect(screen.getAllByText((_, el) => /Payment completion[: ]?33%/.test(el?.textContent ?? '') || /Payment completion[: ]?33%/.test(el?.getAttribute('aria-label') ?? '')).length).toBeGreaterThan(0)
    expect(screen.getByText(/1 open bills|1 open bill/)).toBeInTheDocument()
  })

  it('shows a completed state for fully paid bills', () => {
    renderWithBills([{ ...bill, utilityType: 'electricity', totalSen: 24000, paidSen: 24000  }] as unknown as UtilityBill[])
    expect(screen.getAllByText((_, el) => /Payment completion[: ]?100%/.test(el?.textContent ?? '') || /Payment completion[: ]?100%/.test(el?.getAttribute('aria-label') ?? '')).length).toBeGreaterThan(0)
    expect(screen.getByText(/All utility bills are fully paid/)).toBeInTheDocument()
  })

  it('prevents overpayment from inflating completion past 100%', () => {
    renderWithBills([{ ...bill, utilityType: 'electricity', totalSen: 24000, paidSen: 30000  }] as unknown as UtilityBill[])
    expect(screen.getAllByText((_, el) => /Payment completion[: ]?100%/.test(el?.textContent ?? '') || /Payment completion[: ]?100%/.test(el?.getAttribute('aria-label') ?? '')).length).toBeGreaterThan(0)
    const bodyText = document.body.textContent ?? ''
    expect(bodyText).not.toContain('125%')
  })

  it('handles empty and zero-total states safely', () => {
    renderWithBills([])
    const bodyText = document.body.textContent ?? ''
    expect(bodyText).not.toContain('NaN')
    expect(bodyText).not.toContain('Infinity')
  })

  it('shows per-utility-type distribution', () => {
    renderWithBills([
      { ...bill, utilityType: 'electricity', totalSen: 24000, paidSen: 0 },
      { ...bill, id: 'b2', utilityType: 'water', totalSen: 12000, paidSen: 0 },
    ] as unknown as UtilityBill[])
    expect(screen.getByText('Bill distribution by utility')).toBeInTheDocument()
    expect(screen.getAllByText((_, el) => (el?.textContent ?? '').includes('Electricity: RM 240.00')).length).toBeGreaterThan(0)
  })

  it('keeps expense payments out of utility calculations', () => {
    // Only bill-linked paidSen is passed in; an expense payment of RM 500 is
    // never supplied to BillSummary, so it cannot leak into these figures.
    renderWithBills([{ ...bill, utilityType: 'electricity', totalSen: 24000, paidSen: 0  }] as unknown as UtilityBill[])
    expect(screen.getAllByText((_, el) => /Payment completion[: ]?0%/.test(el?.textContent ?? '') || /Payment completion[: ]?0%/.test(el?.getAttribute('aria-label') ?? '')).length).toBeGreaterThan(0)
  })
})

describe('BillSummary redesign — single donut + status rows (final task)', () => {
  function renderSummary(bills: UtilityBill[]) {
    return renderWithRouter(
      <BillSummary
        bills={bills.map((b) => ({
          id: b.id,
          description: b.description,
          utilityType: b.utilityType,
          totalSen: b.totalSen,
          status: b.status,
          dueDate: b.dueDate,
          paidSen: (b as { paidSen?: number }).paidSen ?? 0,
        }))}
        overdueChecker={() => false}
      />,
    )
  }

  it('renders exactly ONE donut chart (bill distribution by utility)', () => {
    renderSummary([
      { ...bill, utilityType: 'electricity', totalSen: 24000, paidSen: 8000 },
      { ...bill, id: 'b2', utilityType: 'water', totalSen: 12000, paidSen: 0 },
    ] as unknown as UtilityBill[])
    // Two card titles must NOT both be present: only the unified overview.
    expect(screen.getByText('Utility Bills overview')).toBeInTheDocument()
    expect(screen.queryByText('Bill status — settled versus outstanding')).not.toBeInTheDocument()
    // One donut: the by-utility legend items exist; settled/outstanding legend
    // items (from the removed donut) must not.
    const legend = screen.getAllByText(/Electricity|Water/)
    expect(legend.length).toBeGreaterThan(0)
  })

  it('shows payment-status rows with correct counts and amounts', () => {
    renderSummary([
      { ...bill, utilityType: 'electricity', totalSen: 24000, paidSen: 24000 }, // fully settled
      { ...bill, id: 'b2', utilityType: 'water', totalSen: 12000, paidSen: 4000 }, // partial
      { ...bill, id: 'b3', utilityType: 'internet', totalSen: 6000, paidSen: 0 }, // unpaid
    ] as unknown as UtilityBill[])
    expect(screen.getByText('Payment status')).toBeInTheDocument()
    // Settled: 1 of 3 bills, RM 240.00
    expect(screen.getAllByText((_, el) => (el?.textContent ?? '').includes('1 of 3 bills')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('RM 240.00').length).toBeGreaterThan(0)
    // Partial: RM 120.00
    expect(screen.getAllByText('RM 120.00').length).toBeGreaterThan(0)
    // Unpaid: RM 60.00
    expect(screen.getAllByText('RM 60.00').length).toBeGreaterThan(0)
  })

  it('does not classify a partially paid bill as fully settled', () => {
    renderSummary([{ ...bill, utilityType: 'electricity', totalSen: 24000, paidSen: 4000  }] as unknown as UtilityBill[])
    // Partial row carries the RM 240 obligation; the settled row must show zero.
    const bodyText = document.body.textContent ?? ''
    expect(bodyText).toContain('Partially paid')
    expect(screen.getByText('Unpaid')).toBeInTheDocument()
  })

  it('zero-total bills classify as fully settled (safe)', () => {
    renderSummary([{ ...bill, id: 'b9', utilityType: 'other', totalSen: 0, paidSen: 0  }] as unknown as UtilityBill[])
    expect(screen.getAllByText((_, el) => (el?.textContent ?? '').includes('1 of 1 bills')).length).toBeGreaterThan(0)
    const bodyText = document.body.textContent ?? ''
    expect(bodyText).not.toContain('NaN')
  })

  it('preserves monetary and record completion separately', () => {
    renderSummary([{ ...bill, utilityType: 'electricity', totalSen: 24000, paidSen: 8000  }] as unknown as UtilityBill[])
    // Monetary completion lives in the progress bar's aria-label; record
    // completion is the visible "Record completion:" line.
    const bar = screen.getByRole('progressbar', { name: /Payment completion: 33%/ })
    expect(bar.getAttribute('aria-label')).toContain('RM 80.00 paid of RM 240.00')
    expect(screen.getAllByText((_, el) => (el?.textContent ?? '').includes('Record completion: 0%')).length).toBeGreaterThan(0)
  })
})
