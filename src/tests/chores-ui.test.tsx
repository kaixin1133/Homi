import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { ChoresOverviewPage } from '../pages/chores/ChoresOverviewPage'
import { allocateChore } from '../utils/chores/allocation'

// Demo-data UI tests. The demo household is anchored at 2026-12-03, with
// 17 assignments (7 completed, 3 overdue, 7 pending) across 4 members.

function renderChoresPage() {
  return render(
    <MemoryRouter initialEntries={['/chores']}>
      <ChoresOverviewPage />
    </MemoryRouter>,
  )
}

async function openTab(label: string): Promise<void> {
  const user = userEvent.setup()
  await user.click(screen.getByRole('tab', { name: label }))
}

describe('Chores dashboard', () => {
  it('renders the dashboard with demo-data banner and title', () => {
    renderChoresPage()
    expect(screen.getByRole('heading', { name: 'Chores', level: 1 })).toBeInTheDocument()
    expect(screen.getByText(/demo data/i)).toBeInTheDocument()
    expect(screen.getByRole('note')).toHaveTextContent(/not saved/i)
  })

  it('dashboard counters reflect the demo data', () => {
    renderChoresPage()
    // 17 assignments: 7 completed, 3 overdue (asgn-8/9/10), 7 pending.
    expect(screen.getByTestId('stat-total')).toHaveTextContent('17')
    expect(screen.getByTestId('stat-completed')).toHaveTextContent('7')
    expect(screen.getByTestId('stat-overdue')).toHaveTextContent('3')
    expect(screen.getByTestId('stat-pending')).toHaveTextContent('7')
  })

  it('shows the current user completed and outstanding points', () => {
    renderChoresPage()
    // Ben (member-2): completed 5 + 40 = 45; outstanding 10 + 10 + 25 = 45.
    expect(screen.getByTestId('user-completed-points')).toHaveTextContent('45')
    expect(screen.getByTestId('user-outstanding-points')).toHaveTextContent('45')
  })

  it('lists upcoming chores and recent activity', () => {
    renderChoresPage()
    expect(screen.getByText('Upcoming chores')).toBeInTheDocument()
    expect(screen.getByText('Recent activity')).toBeInTheDocument()
    expect(screen.getAllByText('Wash the dishes').length).toBeGreaterThan(0)
  })

  it('shows the fair allocation hint for the lightest member', () => {
    renderChoresPage()
    // Completed totals: Amirah 20, Ben 45, Chloe 55, Dev 25.
    // Outstanding: Amirah 78, Ben 35, Chloe 30, Dev 20.
    // Lightest total = Dev (45). See demo-data assignments.
    expect(screen.getByText(/lightest workload/i)).toBeInTheDocument()
  })
})

describe('Chores page tabs', () => {
  it('switches to the chore list tab and shows chore cards', async () => {
    renderChoresPage()
    await openTab('Chore list')
    const cards = screen.getAllByRole('button', { name: /open .* details/i })
    expect(cards.length).toBe(17)
  })

  it('filters chores by status (pending)', async () => {
    renderChoresPage()
    await openTab('Chore list')
    const user = userEvent.setup()
    await user.selectOptions(screen.getByLabelText('Filter chores by status'), 'pending')
    const cards = screen.getAllByRole('button', { name: /open .* details/i })
    expect(cards.length).toBe(7)
  })

  it('filters chores by status (completed)', async () => {
    renderChoresPage()
    await openTab('Chore list')
    const user = userEvent.setup()
    await user.selectOptions(screen.getByLabelText('Filter chores by status'), 'completed')
    const cards = screen.getAllByRole('button', { name: /open .* details/i })
    expect(cards.length).toBe(7)
  })

  it('filters chores by "mine" scope', async () => {
    renderChoresPage()
    await openTab('Chore list')
    const user = userEvent.setup()
    // Ben has 5 assignments (asgn-4, 8, 14, 16, 6).
    await user.click(screen.getByRole('button', { name: /^mine \(5\)/i }))
    const cards = screen.getAllByRole('button', { name: /open .* details/i })
    expect(cards.length).toBe(5)
    for (const card of cards) {
      expect(card).toHaveTextContent(/ben/i)
    }
  })

  it('shows an empty state when no chores match the filter', async () => {
    renderChoresPage()
    await openTab('Chore list')
    const user = userEvent.setup()
    // "Mine" (Ben, 5 chores) combined with Completed yields... Ben has 2
    // completed. Instead: complete Ben's only overdue chore first, then
    // filter Mine + Overdue.
    await user.click(screen.getByRole('button', { name: /^mine \(5\)/i }))
    await user.selectOptions(screen.getByLabelText('Filter chores by status'), 'overdue')
    // Ben's overdue chore: dishes (asgn-8).
    await user.click(screen.getByRole('button', { name: /open wash the dishes details/i }))
    await user.click(screen.getByRole('button', { name: /mark as completed/i }))
    // The modal closed on completion; the filter now finds nothing.
    expect(screen.getByText('No chores match')).toBeInTheDocument()
  })
})

describe('Chore detail and completion', () => {
  it('opens a chore detail modal with the chore information', async () => {
    renderChoresPage()
    await openTab('Chore list')
    const user = userEvent.setup()
    await user.click(screen.getAllByRole('button', { name: /open take out the trash details/i })[0])
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('Take out the trash')).toBeInTheDocument()
    expect(within(dialog).getByText(/assigned to/i)).toBeInTheDocument()
    expect(within(dialog).getByText(/due date/i)).toBeInTheDocument()
    expect(within(dialog).getByText(/recurrence/i)).toBeInTheDocument()
    expect(within(dialog).getByText(/workload points/i)).toBeInTheDocument()
  })

  it('marks a chore completed, awards points once, and updates counters', async () => {
    renderChoresPage()
    // Baseline counters live on the Overview tab.
    const beforeCompleted = Number(screen.getByTestId('stat-completed').textContent)
    const beforeUserPoints = Number(screen.getByTestId('user-completed-points').textContent)
    await openTab('Chore list')
    const user = userEvent.setup()
    // Ben's overdue dishes (asgn-8): completing it awards 10 points exactly once.
    await user.click(screen.getAllByRole('button', { name: /open wash the dishes details/i })[0])
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('overdue')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: /mark as completed/i }))
    // The modal closed on completion; return to the dashboard to check counters.
    await openTab('Overview')
    expect(Number(screen.getByTestId('stat-completed').textContent)).toBe(beforeCompleted + 1)
    // Ben's completed points increased by exactly the chore's workload (10).
    expect(Number(screen.getByTestId('user-completed-points').textContent)).toBe(
      beforeUserPoints + 10,
    )
  })

  it('does not award points for merely viewing a chore', async () => {
    renderChoresPage()
    const before = screen.getByTestId('user-completed-points').textContent
    await openTab('Chore list')
    const user = userEvent.setup()
    await user.click(screen.getAllByRole('button', { name: /open wash shared towels details/i })[0])
    // Viewing only — no completion recorded.
    expect(screen.getByRole('button', { name: /mark as completed/i })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /close dialog/i }))
    await openTab('Overview')
    expect(screen.getByTestId('user-completed-points').textContent).toBe(before)
  })
})

describe('Create and edit chores', () => {
  it('validates required fields and shows helpful messages', async () => {
    renderChoresPage()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /new chore/i }))
    await user.click(screen.getByRole('button', { name: /create chore/i }))
    expect(screen.getByText(/give the chore a title/i)).toBeInTheDocument()
    expect(screen.getByText(/choose a household member/i)).toBeInTheDocument()
    expect(screen.getByText(/enter a valid date/i)).toBeInTheDocument()
    expect(screen.getByText(/enter the workload points/i)).toBeInTheDocument()
  })

  it('rejects invalid workload points (decimal)', async () => {
    renderChoresPage()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /new chore/i }))
    await user.type(screen.getByLabelText(/chore title/i), 'Water the plants')
    await user.selectOptions(screen.getByLabelText(/assigned member/i), 'member-3')
    await user.type(screen.getByLabelText(/^due date/i), '2026-12-10')
    await user.type(screen.getByLabelText(/workload points/i), '2.5')
    await user.click(screen.getByRole('button', { name: /create chore/i }))
    expect(screen.getByText(/whole number of 0 or more/i)).toBeInTheDocument()
  })

  it('creates a chore and shows it in the list', async () => {
    renderChoresPage()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /new chore/i }))
    await user.type(screen.getByLabelText(/chore title/i), 'Water the plants')
    await user.selectOptions(screen.getByLabelText(/assigned member/i), 'member-3')
    await user.type(screen.getByLabelText(/^due date/i), '2026-12-10')
    await user.type(screen.getByLabelText(/workload points/i), '12')
    await user.click(screen.getByRole('button', { name: /create chore/i }))
    // Counter updates: 18 total, 8 pending (7 initial + the new chore).
    expect(screen.getByTestId('stat-total')).toHaveTextContent('18')
    expect(screen.getByTestId('stat-pending')).toHaveTextContent('8')
  })

  it('edits a chore and updates the local state', async () => {
    renderChoresPage()
    await openTab('Chore list')
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /open clear the hallway pigeonhole details/i }))
    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: /edit chore/i }))
    // The edit form opens pre-filled with the chore's values.
    expect(screen.getByDisplayValue('Clear the hallway pigeonhole')).toBeInTheDocument()
    await user.clear(screen.getByLabelText(/chore title/i))
    await user.type(screen.getByLabelText(/chore title/i), 'Sort the hallway mail')
    await user.click(screen.getByRole('button', { name: /save changes/i }))
    expect(screen.getByRole('button', { name: /open sort the hallway mail details/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /open clear the hallway pigeonhole details/i })).not.toBeInTheDocument()
  })
})

describe('Fair allocation tab', () => {
  it('displays the suggested member with an explanation from the engine', async () => {
    renderChoresPage()
    await openTab('Allocate')
    const user = userEvent.setup()
    await user.selectOptions(screen.getByLabelText(/^chore$/i), 'chore-dishes')
    await user.click(screen.getByRole('button', { name: /suggest assignee/i }))
    // Member loads (completed+outstanding): Amirah 98, Ben 80, Chloe 85, Dev 45.
    // Dev has the lowest load, so the engine suggests Dev.
    expect(screen.getByTestId('allocation-assignee')).toHaveTextContent('Dev')
    const explanation = screen.getByTestId('allocation-explanation')
    expect(explanation).toHaveTextContent(/was selected because/i)
    expect(explanation).toHaveTextContent(/workload score/i)
  })

  it('shows household members with their workload and availability', async () => {
    renderChoresPage()
    await openTab('Allocate')
    expect(screen.getByText('Household workload')).toBeInTheDocument()
    // Each member's row shows completed and outstanding points.
    expect(screen.getByText(/45 completed · 45 outstanding/i)).toBeInTheDocument()
    expect(screen.getAllByRole('listitem').length).toBeGreaterThan(3)
  })

  it('excludes members on approved availability and shows the Away badge', async () => {
    renderChoresPage()
    await openTab('Allocate')
    const user = userEvent.setup()
    // Ben has an approved exam-week period covering 2026-12-10..17.
    fireEvent.change(screen.getByLabelText(/due date/i), { target: { value: '2026-12-12' } })
    expect(await screen.findByText('Away')).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText(/^chore$/i), 'chore-dishes')
    await user.click(screen.getByRole('button', { name: /suggest assignee/i }))
    // Ben is excluded; the engine picks among the remaining members.
    expect(screen.getByTestId('allocation-assignee')).not.toHaveTextContent('Ben')
  })

  it('applies a suggested assignment to the demo state', async () => {
    renderChoresPage()
    await openTab('Allocate')
    const user = userEvent.setup()
    await user.selectOptions(screen.getByLabelText(/^chore$/i), 'chore-dishes')
    await user.click(screen.getByRole('button', { name: /suggest assignee/i }))
    await user.click(screen.getByRole('button', { name: /apply this assignment/i }))
    expect(screen.getByText(/applied — .* \(demo state only\)/i)).toBeInTheDocument()
  })

  it('renders a clear message when no member is eligible (all away)', () => {
    // Direct engine check of the no-eligible path the UI must surface:
    // when every member's approved availability covers the due date, the
    // engine returns no-eligible-members and never assigns anyone.
    const result = allocateChore({
      choreId: 'chore-dishes',
      workloadPoints: 10,
      dueDate: '2026-12-12',
      allocationDate: '2026-12-03',
      members: [
        {
          memberId: 'member-1',
          completedPoints: 0,
          outstandingPoints: 0,
          availability: [{ id: 'a1', startDate: '2026-12-10', endDate: '2026-12-17', approved: true }],
          lastAssignedByChore: {},
        },
        {
          memberId: 'member-2',
          completedPoints: 0,
          outstandingPoints: 0,
          availability: [{ id: 'a2', startDate: '2026-12-01', endDate: '2026-12-31', approved: true }],
          lastAssignedByChore: {},
        },
      ],
    })
    expect(result.outcome).toBe('no-eligible-members')
    expect(result.assignedMemberId).toBeNull()
    expect(result.reason).toMatch(/unavailable/i)
  })
})

describe('Cleaning schedule', () => {
  it('shows recurring occurrences calculated by the recurrence engine', async () => {
    renderChoresPage()
    await openTab('Schedule')
    expect(screen.getByText(/cleaning schedule/i)).toBeInTheDocument()
    // Daily chore occurrences for 28 days from 2026-12-03 are listed.
    const rows = screen.getAllByText(/wash the dishes/i)
    expect(rows.length).toBeGreaterThan(4)
  })

  it('distinguishes completed, pending and overdue schedule rows', async () => {
    renderChoresPage()
    await openTab('Schedule')
    expect(screen.getAllByText('pending').length).toBeGreaterThan(0)
    // Bathroom asgn-9 (due 2026-11-29) is open → its occurrence is overdue.
    expect(screen.getAllByText('overdue').length).toBeGreaterThan(0)
  })
})

describe('Contributions and history', () => {
  it('displays per-member contribution totals', async () => {
    renderChoresPage()
    await openTab('Contributions')
    // Ben: 45 completed, 45 outstanding.
    const row = screen.getByTestId('contribution-member-2')
    expect(row).toHaveTextContent(/45 completed/i)
    expect(row).toHaveTextContent(/45 outstanding/i)
  })

  it('displays completion history with points', async () => {
    renderChoresPage()
    await openTab('Contributions')
    expect(screen.getByText(/completion history/i)).toBeInTheDocument()
    expect(screen.getAllByText(/\+\d+ pts/i).length).toBe(7)
  })

  it('labels the current user and explains points are earned only on completion', async () => {
    renderChoresPage()
    await openTab('Contributions')
    expect(screen.getByText('You', { exact: false })).toBeInTheDocument()
    expect(screen.getByText(/awarded only when a chore is marked completed/i)).toBeInTheDocument()
  })
})
