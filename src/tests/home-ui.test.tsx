import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import ChoresPreview from '../dev/previews/ChoresPreview'
import { getGreeting } from '../pages/home/greeting'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-07T01:00:00Z'))
})
afterEach(() => vi.useRealTimers())

// The preview shell mounts the single Chores demo provider; the demo
// household is anchored at 2026-12-03 with Ben (member-2) signed in.

function renderPreview() {
  return render(
    <MemoryRouter initialEntries={['/dev/chores']}>
      <ChoresPreview />
    </MemoryRouter>,
  )
}

describe('App shell and navigation', () => {
  it('shows the household name, demo pill and avatar in the top bar', () => {
    renderPreview()
    expect(screen.getAllByText('Our home').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Demo').length).toBeGreaterThan(0)
    expect(screen.getByLabelText('Signed in as Ben')).toHaveTextContent('B')
  })

  it('renders four main destinations in the bottom navigation', () => {
    renderPreview()
    const nav = screen.getAllByRole('navigation', { name: 'Primary navigation' })
    const labels = nav.flatMap((n) => Array.from(n.querySelectorAll('span, button')))
      .map((el) => el.textContent)
      .filter((t): t is string => t !== null)
    for (const label of ['Home', 'Chores', 'Money', 'House']) {
      expect(labels).toContain(label)
    }
    // "Finance" must not be the user-facing label anywhere.
    expect(screen.queryByText('Finance')).not.toBeInTheDocument()
  })

  it('switches between all four destinations', async () => {
    const user = userEvent.setup()
    renderPreview()
    // Home is the landing view.
    expect(screen.getByTestId('today-summary')).toBeInTheDocument()
    // The desktop sidebar renders the same destinations; index [0] scopes to
    // the bottom navigation to avoid strict-mode collisions.
    await user.click(screen.getAllByRole('button', { name: /^Chores$/ })[0]!)
    expect(screen.getByRole('heading', { name: 'Chores', level: 1 })).toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: /^Money$/ })[0]!)
    expect(screen.getByText('Shared bills are coming soon')).toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: /^House$/ })[0]!)
    expect(screen.getByText('House notes are coming soon')).toBeInTheDocument()
  })
})

describe('Home screen', () => {
  it('greets the current member with a time-based greeting and date', () => {
    renderPreview()
    expect(screen.getByText('Good morning, Ben')).toBeInTheDocument()
    // ICU versions differ in comma punctuation; the MYT calendar date must match.
    expect(screen.getByText(/^Monday,? 7 Dec$/)).toBeInTheDocument()
  })

  it('shows the today card with a completion summary and chore rows', () => {
    renderPreview()
    const summary = screen.getByTestId('today-summary')
    expect(summary).toHaveTextContent(/of \d+ done/)
    // Ben's open chores due today or earlier include the overdue dishes.
    expect(screen.getByText('Wash the dishes')).toBeInTheDocument()
  })

  it('completes a chore from the today card and updates the summary once', async () => {
    const user = userEvent.setup()
    renderPreview()
    const before = screen.getByTestId('today-summary').textContent
    const boxes = screen.getAllByRole('checkbox', { name: 'Mark as completed' })
    await user.click(boxes[0])
    // Points earned feedback appears and the summary advances.
    expect(await screen.findByRole('status')).toHaveTextContent(/\+\d+ pts/)
    expect(screen.getByTestId('today-summary').textContent).not.toBe(before)
    // The completed row is struck through and shows earned points.
    expect(screen.getByText(/pts earned/i)).toBeInTheDocument()
  })

  it('does not award points when a completed row is pressed again', async () => {
    const user = userEvent.setup()
    renderPreview()
    const boxes = screen.getAllByRole('checkbox', { name: 'Mark as completed' })
    await user.click(boxes[0])
    const completed = await screen.findByRole('checkbox', { name: 'Completed' })
    const summaryAfterFirst = screen.getByTestId('today-summary').textContent
    await user.click(completed)
    expect(screen.getByTestId('today-summary').textContent).toBe(summaryAfterFirst)
  })

  it('shows the friendly Money and House empty states without invented data', () => {
    renderPreview()
    // Home cards themselves carry the coming-soon copy.
    expect(screen.getAllByText('Shared bills are coming soon').length).toBeGreaterThan(0)
    expect(screen.getAllByText('House notes are coming soon').length).toBeGreaterThan(0)
    expect(screen.queryByText(/no authentication session/i)).not.toBeInTheDocument()
  })
})

describe('MYT greeting boundaries', () => {
  it.each([
    ['2026-12-07T03:59:00Z', 'Good morning'],
    ['2026-12-07T04:00:00Z', 'Good afternoon'],
    ['2026-12-07T10:00:00Z', 'Good evening'],
  ])('uses Malaysian time for %s', (iso, expected) => {
    expect(getGreeting(new Date(iso))).toBe(expected)
  })
})
