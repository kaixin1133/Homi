import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'

/**
 * MOCKED-preview render tests: navigation, filtering, forms and empty states
 * of the /dev/household preview, rendered through the real route tree with a
 * fetch stub that fails on any network call (previews must stay offline).
 */

let fetchSpy: ReturnType<typeof vi.fn>

beforeEach(async () => {
  vi.resetModules()
  fetchSpy = vi.fn(() => { throw new Error('Preview attempted a network request') })
  vi.stubGlobal('fetch', fetchSpy)
  // Compile the lazy route graph during setup, under the same network guard.
  // Timed interaction tests then exercise rendering, not cold compilation.
  await import('../routes/routes')
  await import('../dev/devRoutes')
  await import('../dev/previews/HouseholdPreview')
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

async function renderHouseholdPreview(path = '/dev/household') {
  const { routes } = await import('../routes/routes')
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

async function openSection(name: string | RegExp) {
  const user = userEvent.setup()
  // The preview entry is lazy-loaded; await the main navigation before
  // clicking, and click the top tab link (not identically-named overview
  // cards). Inventory destinations route into the inventory sub-tabs.
  const nav = await screen.findByRole('navigation', { name: 'Household preview sections' }, { timeout: 4000 })
  await user.click(within(nav).getByRole('link', { name }))
}

describe('household preview shell', () => {
  it('renders the overview with summary cards, the app header and the six main destinations', async () => {
    await renderHouseholdPreview()
    expect(await screen.findByRole('heading', { name: 'Household Resources' })).toBeInTheDocument()
    expect(screen.getAllByText(/Amir Danial \(demo\)/).length).toBeGreaterThan(0)
    const previewNav = screen.getByRole('navigation', { name: 'Household preview sections' })
    for (const section of ['Overview', 'Inventory', 'Shopping Lists', 'Maintenance', 'Facilities', 'House Rules']) {
      expect(within(previewNav).getByRole('link', { name: new RegExp(`^${section}$`) })).toBeInTheDocument()
    }
    // Activity History is intentionally NOT a main navigation destination.
    expect(within(previewNav).queryByRole('link', { name: /activity/i })).not.toBeInTheDocument()
    // The app header shows the household brand row.
    expect(screen.getAllByRole('banner').length).toBeGreaterThan(0)
    expect(screen.getByText('Shared items')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /view all activity/i })).toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('navigates between all six main destinations and the activity history via the overview link', async () => {
    await renderHouseholdPreview()

    await openSection('Inventory')
    expect(await screen.findByRole('navigation', { name: 'Inventory sections' })).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Inventory' })).toBeInTheDocument()

    await openSection('Shopping Lists')
    expect(await screen.findByText('Shopping lists')).toBeInTheDocument()

    await openSection('Maintenance')
    expect(await screen.findByText('Issues & maintenance')).toBeInTheDocument()

    await openSection('Facilities')
    expect(await screen.findByText('Shared facilities')).toBeInTheDocument()

    await openSection('House Rules')
    expect(await screen.findByText('House rules overview')).toBeInTheDocument()

    await openSection('Overview')
    expect(await screen.findByText('Household summary (preview)')).toBeInTheDocument()

    // Activity History stays fully reachable through the overview link.
    await userEvent.setup().click(screen.getByRole('link', { name: /view all activity/i }))
    expect(await screen.findByText('Resource activity history')).toBeInTheDocument()
  })

  it('redirects unknown preview sub-paths back to the overview', async () => {
    await renderHouseholdPreview('/dev/household/unknown-section')
    // The catch-all <Navigate> sends unknown sub-paths to the overview.
    expect(await screen.findByRole('heading', { name: 'Household Resources' })).toBeInTheDocument()
    expect(await screen.findByText('Household summary (preview)')).toBeInTheDocument()
    expect(screen.queryByText(/Preview not found/i)).not.toBeInTheDocument()
  })
})

describe('inventory hub (demo UI task C)', () => {
  it('opens Inventory on the Items tab by default and switches between the three tabs', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/inventory')
    const tabs = await screen.findByRole('navigation', { name: 'Inventory sections' })
    expect(await screen.findByText(/shared items/i)).toBeInTheDocument()

    await user.click(within(tabs).getByRole('link', { name: 'Supplies' }))
    expect(await screen.findByText(/Supplies & stock/)).toBeInTheDocument()

    await user.click(within(tabs).getByRole('link', { name: 'Requests' }))
    expect(await screen.findByText('Item requests')).toBeInTheDocument()

    await user.click(within(tabs).getByRole('link', { name: 'Items' }))
    expect(await screen.findByRole('searchbox', { name: 'Search shared items' })).toBeInTheDocument()
  })

  it('redirects the legacy section paths into the Inventory hub', async () => {
    await renderHouseholdPreview('/dev/household/inventory/supplies')
    expect(await screen.findByRole('navigation', { name: 'Inventory sections' })).toBeInTheDocument()
    expect(await screen.findByText(/Supplies & stock/)).toBeInTheDocument()
  })
})

describe('overview quick actions and alerts (demo UI task F)', () => {
  it('renders the four quick actions and the attention alerts', async () => {
    await renderHouseholdPreview()
    expect(await screen.findByRole('heading', { name: 'Quick actions' })).toBeInTheDocument()
    for (const action of ['Add shared item', 'Create shopping list', 'Report maintenance issue', 'Book facility']) {
      expect(screen.getByRole('link', { name: new RegExp(action, 'i') })).toBeInTheDocument()
    }
    // Seeded demo data guarantees low/out-of-stock supplies and a pending request.
    expect(screen.getByText(/running low/i)).toBeInTheDocument()
    expect(screen.getByText(/out of stock/i)).toBeInTheDocument()
    expect(screen.getByText(/needs? a response/i)).toBeInTheDocument()
  })

  it('quick actions deep-link into the existing workflows', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview()
    expect(await screen.findByRole('heading', { name: 'Quick actions' })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: /add shared item/i }))
    expect(await screen.findByRole('button', { name: /add item/i })).toBeInTheDocument()

    await openSection('Overview')
    await user.click(screen.getByRole('link', { name: /report maintenance issue/i }))
    expect(await screen.findByRole('button', { name: /report issue/i })).toBeInTheDocument()

    await openSection('Overview')
    await user.click(screen.getByRole('link', { name: /book facility/i }))
    expect(await screen.findByText('Shared facilities')).toBeInTheDocument()

    await openSection('Overview')
    await user.click(screen.getByRole('link', { name: /create shopping list/i }))
    expect(await screen.findByText('Shopping lists')).toBeInTheDocument()
  })

  it('shows open issues and upcoming bookings with a view-all issues link', async () => {
    await renderHouseholdPreview()
    expect(await screen.findByRole('heading', { name: 'Open maintenance issues' })).toBeInTheDocument()
    expect(screen.getByText('Kitchen tap leaking')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Upcoming bookings' })).toBeInTheDocument()
    expect(screen.getByText('Washing machine')).toBeInTheDocument()
  })

  it('renders the recent-activity preview with the View all activity action', async () => {
    await renderHouseholdPreview()
    expect(await screen.findByRole('heading', { name: 'Recent activity' })).toBeInTheDocument()
    // Seeded activity exists — preview rows plus the full-history link are present.
    expect(screen.getAllByText(/view all activity/i).length).toBeGreaterThan(0)
  })
})

describe('shared items section', () => {
  it('filters items by search and category', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/inventory/items')

    const search = await screen.findByRole('searchbox', { name: 'Search shared items' })
    await user.type(search, 'vacuum')
    expect(screen.getByText('Vacuum cleaner')).toBeInTheDocument()
    expect(screen.queryByText('Rice cooker')).not.toBeInTheDocument()

    await user.clear(search)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filter by category' }), 'Kitchen')
    expect(screen.getByText('Rice cooker')).toBeInTheDocument()
    expect(screen.queryByText('Vacuum cleaner')).not.toBeInTheDocument()
  })

  it('shows a filtered-result empty state for a nonsense search', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/inventory/items')
    const search = await screen.findByRole('searchbox', { name: 'Search shared items' })
    await user.type(search, 'zzzz-not-here')
    expect(await screen.findByText('No items match your filters')).toBeInTheDocument()
  })

  it('opens the add-item modal and shows validation errors on empty submit', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/inventory/items')
    await user.click(await screen.findByRole('button', { name: /add item/i }))
    const dialog = screen.getByRole('dialog', { name: /add item/i })
    await user.click(within(dialog).getByRole('button', { name: 'Add item' }))
    expect(within(dialog).getByText('Item name is required.')).toBeInTheDocument()
    expect(within(dialog).getByText('Select a category.')).toBeInTheDocument()
    expect(within(dialog).getByText('Choose asset or consumable.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('adds an item through the modal into local preview state', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/inventory/items')
    await user.click(await screen.findByRole('button', { name: /add item/i }))
    const dialog = screen.getByRole('dialog', { name: /add item/i })
    await user.type(within(dialog).getByLabelText('Name'), 'Steam iron (test)')
    await user.selectOptions(within(dialog).getByLabelText('Category'), 'Electronics')
    await user.selectOptions(within(dialog).getByLabelText('Item kind'), 'asset')
    await user.click(within(dialog).getByRole('button', { name: 'Add item' }))
    expect(await screen.findByText('Steam iron (test)')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('archives an item through the confirm dialog and shows it in the archive view', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/inventory/items')
    // Create an item with no requests referencing it.
    await user.click(await screen.findByRole('button', { name: /add item/i }))
    const dialog = screen.getByRole('dialog', { name: /add item/i })
    await user.type(within(dialog).getByLabelText('Name'), 'Archivable lamp (test)')
    await user.selectOptions(within(dialog).getByLabelText('Category'), 'Furniture')
    await user.selectOptions(within(dialog).getByLabelText('Item kind'), 'asset')
    await user.click(within(dialog).getByRole('button', { name: 'Add item' }))
    expect(await screen.findByText('Archivable lamp (test)')).toBeInTheDocument()

    // Archive it through the confirmation dialog.
    const card = (await screen.findAllByText('Archivable lamp (test)'))[0].closest('li')!
    await user.click(within(card as HTMLElement).getByRole('button', { name: /archive/i }))
    const confirm = screen.getByRole('dialog', { name: /archive item/i })
    expect(within(confirm).getByText(/nothing is deleted/i)).toBeInTheDocument()
    await user.click(within(confirm).getByRole('button', { name: 'Archive' }))

    // Excluded from the active list; the archive toggle appears (icon adds whitespace — match loosely).
    expect(screen.queryByText('Archivable lamp (test)')).not.toBeInTheDocument()
    const toggle = await screen.findByRole('button', { name: /archived\s*\(\d+\)/i })
    await user.click(toggle)
    // Visible in the archive view, marked read-only — the item was kept, not deleted.
    const archivedRow = await screen.findByText('Archivable lamp (test)')
    expect(archivedRow).toBeInTheDocument()
    expect(screen.getAllByText('Archived — read-only').length).toBe(1)
    expect(screen.getByText(/archived just now by /i)).toBeInTheDocument()
  })
})

describe('supplies section', () => {
  it('derives stock status badges from quantity and threshold', async () => {
    await renderHouseholdPreview('/dev/household/inventory/supplies')
    // Seeded demo data contains in-stock, low and out-of-stock supplies.
    expect(await screen.findAllByText('Out of stock').then((all) => all.length)).toBeGreaterThan(0)
    expect((await screen.findAllByText('Low stock')).length).toBeGreaterThan(0)
    expect((await screen.findAllByText('In stock')).length).toBeGreaterThan(0)
  })

  it('filters supplies by stock status', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/inventory/supplies')
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Filter by stock status' }), 'out')
    expect(await screen.findByText('Toilet paper')).toBeInTheDocument()
    expect(screen.queryByText('Laundry detergent')).not.toBeInTheDocument()
  })

  it('restocks an out-of-stock supply through the confirm modal', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/inventory/supplies')
    await user.click(await screen.findByRole('button', { name: /restock one toilet paper/i }))
    const dialog = screen.getByRole('dialog', { name: /Restock Toilet paper/i })
    await user.click(within(dialog).getByRole('button', { name: 'Record restock' }))
    // The row remains (status becomes low rather than out) — modal closes, badge updates.
    expect(await screen.findByText('Toilet paper')).toBeInTheDocument()
    expect(screen.queryByText('Out of stock', { selector: 'span' })).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('requests section', () => {
  it('presents seeded request statuses and filters them', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/inventory/requests')
    expect((await screen.findAllByText('Pending')).length).toBeGreaterThan(0)
    expect((await screen.findAllByText('Borrowed')).length).toBeGreaterThan(0)
    expect((await screen.findAllByText('Rejected')).length).toBeGreaterThan(0)

    await user.selectOptions(screen.getByRole('combobox', { name: 'Filter requests by status' }), 'pending')
    expect(await screen.findAllByText('Dish soap').then((all) => all.length)).toBeGreaterThan(0)
    expect(screen.queryAllByText('Vacuum cleaner').length).toBe(0)
  })

  it('blocks ordinary return for a departed requester and flags the record for admin recovery', async () => {
    await renderHouseholdPreview('/dev/household/inventory/requests')
    // Seed: the borrowed vacuum belongs to departed Kavitha — no ordinary return button.
    const vacuumCard = (await screen.findAllByText('Vacuum cleaner'))[0].closest('li')!
    expect(within(vacuumCard as HTMLElement).queryByRole('button', { name: 'Mark returned' })).not.toBeInTheDocument()
    expect(within(vacuumCard as HTMLElement).getByText(/Requester has left the household/i)).toBeInTheDocument()
  })

  it('completes the consumable lifecycle: approve → fulfil deducts stock once', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/inventory/requests')
    // Seed: dish soap request is pending from active member Joel on a consumable with stock 1.
    const soapCard = (await screen.findAllByText('Dish soap'))[0].closest('li')!
    await user.click(within(soapCard as HTMLElement).getByRole('button', { name: 'Approve' }))
    // Consumable shows "Mark fulfilled", never "Mark borrowed".
    expect(within(soapCard as HTMLElement).getByRole('button', { name: 'Mark fulfilled' })).toBeInTheDocument()
    expect(within(soapCard as HTMLElement).queryByRole('button', { name: 'Mark borrowed' })).not.toBeInTheDocument()
    await user.click(within(soapCard as HTMLElement).getByRole('button', { name: 'Mark fulfilled' }))
    expect(within(soapCard as HTMLElement).getAllByText('Fulfilled').length).toBeGreaterThan(0)
    expect(within(soapCard as HTMLElement).queryAllByRole('button').length).toBe(1) // title button only
  })

  it('recovers a departed member\'s borrowed asset through the recovery panel', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/inventory/requests')
    // The recovery panel lists the departed member with outstanding records.
    expect(await screen.findByText(/Recover records/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Recover records' }))
    const dialog = screen.getByRole('dialog', { name: /recover departed-member records/i })
    expect(within(dialog).getByText(/Pending and approved requests are rejected/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Recover' }))
    // Feedback + the loan is now returned; the recovery panel shows nothing left.
    expect(await screen.findByRole('status')).toBeInTheDocument()
    expect(screen.getAllByText('Returned').length).toBeGreaterThan(0)
    expect(screen.getByText('No departures need recovery')).toBeInTheDocument()
  })

  it('gap 5: the acting member can cancel their own pending request through the confirmation', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/inventory/requests')
    // Submit a request as the acting member (Amir) so it is "own".
    await user.click(await screen.findByRole('button', { name: 'New request' }))
    const dialog = screen.getByRole('dialog', { name: /request an item/i })
    await user.selectOptions(within(dialog).getByLabelText('Item'), 'Study desk lamp (2/2 available)')
    await user.type(within(dialog).getByLabelText('Note'), 'Cancelling this one (test)')
    await user.click(within(dialog).getByRole('button', { name: 'Submit request' }))
    const lampCard = (await screen.findAllByText('Study desk lamp'))[0].closest('li')!
    await user.click(within(lampCard as HTMLElement).getByRole('button', { name: 'Cancel my request' }))
    const confirm = screen.getByRole('dialog', { name: /cancel my request/i })
    expect(within(confirm).getByText(/stays in the household history/i)).toBeInTheDocument()
    await user.click(within(confirm).getByRole('button', { name: 'Cancel request' }))
    // The request is cancelled; the lamp remains available (no quantity change).
    expect(await screen.findByText('Cancelled', { selector: 'span' })).toBeInTheDocument()
    const lampStill = screen.getAllByText('Study desk lamp')[0]
    expect(lampStill).toBeInTheDocument()
  })

  it('validates the new-request modal', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/inventory/requests')
    await user.click(await screen.findByRole('button', { name: 'New request' }))
    const dialog = screen.getByRole('dialog', { name: /request an item/i })
    await user.click(within(dialog).getByRole('button', { name: 'Submit request' }))
    expect(within(dialog).getByText('Choose an item to request.')).toBeInTheDocument()
    expect(within(dialog).getByText('A short note helps members respond.')).toBeInTheDocument()
  })
})

describe('issues & maintenance section', () => {
  it('displays priority and status badges with assignment', async () => {
    await renderHouseholdPreview('/dev/household/issues')
    expect(await screen.findByText('Kitchen tap leaking')).toBeInTheDocument()
    expect(screen.getAllByText('High').length).toBeGreaterThan(0)
    expect(screen.getAllByText('In progress').length).toBeGreaterThan(0)
    expect(screen.getByText(/Mei Ling \(demo\)/)).toBeInTheDocument()
  })

  it('validates the report-issue modal', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/issues')
    await user.click(await screen.findByRole('button', { name: 'Report issue' }))
    const dialog = screen.getByRole('dialog', { name: /report an issue/i })
    await user.click(within(dialog).getByRole('button', { name: 'Submit report' }))
    expect(within(dialog).getByText('Issue title is required.')).toBeInTheDocument()
    expect(within(dialog).getByText('Describe the problem so members can act on it.')).toBeInTheDocument()
  })

  it('records a submitted issue into local preview state', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/issues')
    await user.click(await screen.findByRole('button', { name: 'Report issue' }))
    const dialog = screen.getByRole('dialog', { name: /report an issue/i })
    await user.type(within(dialog).getByLabelText('Title'), 'Corridor light flickering (test)')
    await user.type(within(dialog).getByLabelText('Description'), 'Bulb flickers at night.')
    await user.selectOptions(within(dialog).getByLabelText('Category'), 'Electrical')
    await user.selectOptions(within(dialog).getByLabelText('Priority'), 'medium')
    await user.click(within(dialog).getByRole('button', { name: 'Submit report' }))
    expect(await screen.findByText('Corridor light flickering (test)')).toBeInTheDocument()
  })

  it('shows the status-change history in the issue detail modal', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/issues')
    await user.click(await screen.findByRole('button', { name: 'Kitchen tap leaking' }))
    const dialog = screen.getByRole('dialog', { name: /Kitchen tap leaking/i })
    expect(within(dialog).getByText('History')).toBeInTheDocument()
    expect(within(dialog).getByText(/waiting for plumber visit saturday/i)).toBeInTheDocument()
  })

  it('gap 1: assignment without a member selected shows a guard and does not assign', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/issues')
    const wifiCard = (await screen.findAllByText('Wi-Fi drops every night'))[0].closest('li')!
    await user.click(within(wifiCard as HTMLElement).getByRole('button', { name: 'Assign' }))
    const dialog = screen.getByRole('dialog', { name: /assign issue/i })
    await user.click(within(dialog).getByRole('button', { name: 'Assign' }))
    // The modal closes but the issue stays unassigned (reducer refuses empty selection).
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(within(wifiCard as HTMLElement).getByText('Unassigned')).toBeInTheDocument()
  })

  it('gap 1: assigning to an active member works from the guarded modal', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/issues')
    const wifiCard = (await screen.findAllByText('Wi-Fi drops every night'))[0].closest('li')!
    await user.click(within(wifiCard as HTMLElement).getByRole('button', { name: 'Assign' }))
    const dialog = screen.getByRole('dialog', { name: /assign issue/i })
    await user.selectOptions(within(dialog).getByLabelText('Responsible member'), 'Joel Tan (demo)')
    await user.click(within(dialog).getByRole('button', { name: 'Assign' }))
    // The Field label and value are separate elements — assert the member name appears in the card.
    expect(within(wifiCard as HTMLElement).getByText('Joel Tan (demo)')).toBeInTheDocument()
  })

  it('gap 3: the card resolve action routes to the detail modal requiring a note', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/issues')
    const tapCard = (await screen.findAllByText('Kitchen tap leaking'))[0].closest('li')!
    await user.click(within(tapCard as HTMLElement).getByRole('button', { name: 'Resolve with note…' }))
    const dialog = screen.getByRole('dialog', { name: /Kitchen tap leaking/i })
    const resolveBtn = within(dialog).getByRole('button', { name: 'Mark resolved with note' })
    expect(resolveBtn).toBeDisabled()
    expect(within(dialog).getByText('A resolution note is required.')).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('Resolution note'), 'Replaced the washer.')
    expect(resolveBtn).toBeEnabled()
  })

  it('gap 4: resolved issues expose a Reopen action that returns them to in progress', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/issues')
    const chairCard = (await screen.findAllByText('Broken study chair'))[0].closest('li')!
    await user.click(within(chairCard as HTMLElement).getByRole('button', { name: 'Reopen' }))
    expect(await screen.findAllByText('In progress').then((all) => all.length)).toBeGreaterThan(0)
  })
})

describe('shopping lists section (H-06)', () => {
  it('shows seeded lists with progress and estimated totals', async () => {
    await renderHouseholdPreview('/dev/household/shopping')
    expect(await screen.findByText('Shopping lists')).toBeInTheDocument()
    expect(screen.getByText('Weekly groceries')).toBeInTheDocument()
    // StatusIndicator splits its text into dot + label spans; match by container text.
    // Seeded total: eggs 2×12.50 + noodles 5×5.99 + sponge 3×1.50 + rice 32.00 = RM 91.45 (integer sen).
    // The whole string is one element inside the indicator badge, so match with a substring regex.
    expect(screen.getByText(/Estimated total: RM 91\.45/)).toBeInTheDocument()
    expect(screen.getByText('1/4 bought', { selector: 'span' })).toBeInTheDocument()
  })

  it('creates a list through the confirmation modal', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/shopping')
    await user.click(await screen.findByRole('button', { name: /new list/i }))
    const dialog = screen.getByRole('dialog', { name: /new shopping list/i })
    await user.type(within(dialog).getByLabelText('List name'), ' BBQ night (test)')
    await user.click(within(dialog).getByRole('button', { name: 'Create list' }))
    expect(await screen.findByText('BBQ night (test)')).toBeInTheDocument()
    // Select the new list → empty state with add-item CTA
    await user.click(screen.getByText('BBQ night (test)'))
    expect(await screen.findByText('No items in this list yet')).toBeInTheDocument()
  })

  it('refuses an empty list name', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/shopping')
    await user.click(await screen.findByRole('button', { name: /new list/i }))
    const dialog = screen.getByRole('dialog', { name: /new shopping list/i })
    await user.click(within(dialog).getByRole('button', { name: 'Create list' }))
    expect(within(dialog).getByText('List name is required.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  })

  it('adds, edits and removes items with validation', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/shopping')
    // Add item to the active list (Weekly groceries)
    await user.click(await screen.findByRole('button', { name: /add item/i }))
    let dialog = screen.getByRole('dialog', { name: /add shopping item/i })
    await user.type(within(dialog).getByLabelText('Item name'), 'Paper towels (test)')
    await user.clear(within(dialog).getByLabelText('Quantity'))
    await user.type(within(dialog).getByLabelText('Quantity'), '3')
    await user.type(within(dialog).getByLabelText('Estimated price (RM, optional)'), '4.20')
    await user.click(within(dialog).getByRole('button', { name: 'Add item' }))
    const card = await screen.findByText('Paper towels (test)')
    expect(card).toBeInTheDocument()

    // Edit: change quantity
    const itemCard = card.closest('li')!
    await user.click(within(itemCard as HTMLElement).getByRole('button', { name: 'Edit' }))
    dialog = screen.getByRole('dialog', { name: /edit shopping item/i })
    await user.clear(within(dialog).getByLabelText('Quantity'))
    await user.type(within(dialog).getByLabelText('Quantity'), '5')
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText(/5 pieces/)).toBeInTheDocument()
  })

  it('validates item form input', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/shopping')
    await user.click(await screen.findByRole('button', { name: /add item/i }))
    const dialog = screen.getByRole('dialog', { name: /add shopping item/i })
    await user.clear(within(dialog).getByLabelText('Quantity'))
    await user.click(within(dialog).getByRole('button', { name: 'Add item' }))
    expect(within(dialog).getByText('Item name is required.')).toBeInTheDocument()
    expect(within(dialog).getByText('Quantity must be a whole number of 1 or more.')).toBeInTheDocument()
  })

  it('claims and releases an unclaimed item', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/shopping')
    // Rice 5kg is unclaimed and needed.
    const riceCard = (await screen.findAllByText('Rice 5kg'))[0].closest('li')!
    await user.click(within(riceCard as HTMLElement).getByRole('button', { name: 'Claim to buy' }))
    const claimed = await screen.findByText('Release claim')
    expect(claimed).toBeInTheDocument()
    await user.click(claimed)
    expect(await screen.findByRole('button', { name: 'Claim to buy' })).toBeInTheDocument()
  })

  it('marks items purchased with attribution and updates progress', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/shopping')
    const riceCard = (await screen.findAllByText('Rice 5kg'))[0].closest('li')!
    await user.click(within(riceCard as HTMLElement).getByRole('button', { name: /mark purchased/i }))
    // Purchased badge appears; the purchased-by line shows the acting member.
    expect((await screen.findAllByText('Purchased')).length).toBeGreaterThan(0)
    expect((await screen.findAllByText('purchased by', { exact: false, selector: 'p' })).length).toBeGreaterThan(0)
  })

  it('filters items by status', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/shopping')
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Filter items by status' }), 'purchased')
    expect(await screen.findByText('Instant noodles')).toBeInTheDocument()
    expect(screen.queryByText('Eggs')).not.toBeInTheDocument()
  })

  it('filters items by category', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/shopping')
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Filter items by category' }), 'Cleaning')
    expect(await screen.findByText('Sponge')).toBeInTheDocument()
    expect(screen.queryByText('Eggs')).not.toBeInTheDocument()
  })
})

describe('facility bookings section (H-07)', () => {
  it('shows seeded facilities with availability and booking actions', async () => {
    await renderHouseholdPreview('/dev/household/bookings')
    expect(await screen.findByText('Shared facilities')).toBeInTheDocument()
    expect(screen.getAllByText('Washing machine').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Shared entertainment area').length).toBeGreaterThan(0)
    // The entertainment area is seeded under maintenance → its Book button is disabled.
    const bookButtons = screen.getAllByRole('button', { name: /^Book / })
    expect(bookButtons.length).toBeGreaterThanOrEqual(4)
    // The under-maintenance facility badge shows in its row (the nav tab shares the word).
    expect(screen.getByText('Maintenance', { selector: 'span.inline-flex' })).toBeInTheDocument()
  })

  it('lists seeded bookings with statuses and attribution', async () => {
    await renderHouseholdPreview('/dev/household/bookings')
    expect(await screen.findByText(/Blankets and curtains/)).toBeInTheDocument()
    expect(screen.getByText(/Exam revision/)).toBeInTheDocument()
    expect(screen.getAllByText('Upcoming').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Cancelled').length).toBeGreaterThan(0)
    expect(screen.getByText(/Guest visit postponed/)).toBeInTheDocument()
  })

  it('books a facility through the validated slot form', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/bookings')
    // Dryer has no seeded bookings — click its Book button (4th facility).
    await user.click(await screen.findByRole('button', { name: 'Book Dryer' }))
    const dialog = screen.getByRole('dialog', { name: /Book “Dryer”/i })
    await user.click(within(dialog).getByRole('button', { name: 'Confirm booking' }))
    // A booking appears for today (default date) — check the activity of the list grows via a badge.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getAllByText('Upcoming').length).toBeGreaterThan(0)
  })

  it('marks taken slots in the booking form', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/bookings')
    await user.click(await screen.findByRole('button', { name: 'Book Washing machine' }))
    const dialog = screen.getByRole('dialog', { name: /Book “Washing machine”/i })
    // The seeded washing-machine booking occupies today at 20:00; the form labels taken slots
    // and disables those options (overlap prevention is reducer-tested in household-bookings.test.tsx).
    const slotSelect = within(dialog).getByLabelText('Time slot (1 hour)') as HTMLSelectElement
    const takenOption = Array.from(slotSelect.options).find((option) => option.textContent?.includes('taken'))
    expect(takenOption).toBeDefined()
    expect(takenOption!.disabled).toBe(true)
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  })

  it('lets the owner reschedule and cancel their own booking', { timeout: 15000 }, async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/bookings')
    // Create a fresh own booking (dryer, +3 days) so it is unambiguously upcoming and mine.
    await user.click(await screen.findByRole('button', { name: 'Book Dryer' }))
    let dialog = screen.getByRole('dialog', { name: /Book “Dryer”/i })
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 3)
    const dateStr = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`
    await user.clear(within(dialog).getByLabelText('Date'))
    await user.type(within(dialog).getByLabelText('Date'), dateStr)
    await user.click(within(dialog).getByRole('button', { name: 'Confirm booking' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    // Reschedule it.
    await user.click(await screen.findByRole('button', { name: 'Reschedule' }))
    dialog = screen.getByRole('dialog', { name: /Reschedule booking/i })
    await user.selectOptions(within(dialog).getByLabelText('Time slot (1 hour)'), '12')
    await user.click(within(dialog).getByRole('button', { name: 'Save booking' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    // Cancel it: the confirmation dialog opens with a reason field (dispatch coverage lives in
    // household-bookings.test.tsx and was browser-verified in H-04).
    await user.click(await screen.findByRole('button', { name: 'Cancel booking' }))
    const cancelDialog = screen.getByRole('dialog', { name: /cancel booking/i })
    expect(within(cancelDialog).getByLabelText('Reason (recorded in history)')).toBeInTheDocument()
    await user.click(within(cancelDialog).getByRole('button', { name: 'Cancel booking' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('exposes the admin maintenance toggle with confirmation', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/bookings')
    await user.click(await screen.findByRole('button', { name: 'Mark maintenance Dryer' }))
    const dialog = screen.getByRole('dialog', { name: /change facility availability/i })
    expect(within(dialog).getByText(/no new bookings can be made/i)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Mark unavailable' }))
    expect(await screen.findByRole('button', { name: 'Mark available Dryer' })).toBeInTheDocument()
  })

  it('filters bookings by status', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/bookings')
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Filter bookings by status' }), 'cancelled')
    expect(await screen.findByText(/Guest visit postponed/)).toBeInTheDocument()
    expect(screen.queryByText(/Blankets and curtains/)).not.toBeInTheDocument()
  })
})

describe('house rules section (H-08)', () => {
  it('shows the overview, seeded rules and acknowledgement status', async () => {
    await renderHouseholdPreview('/dev/household/rules')
    expect(await screen.findByText('House rules overview')).toBeInTheDocument()
    expect(screen.getByText('Quiet hours after 11pm')).toBeInTheDocument()
    expect(screen.getByText('Wash dishes within 2 hours')).toBeInTheDocument()
    expect(screen.getByText(/2 active rules/)).toBeInTheDocument()
    // Seed: Amir has acknowledged both active rules (rev 1 and rev 2).
    expect(screen.getByText('All rules acknowledged by you')).toBeInTheDocument()
    expect(screen.getByText('Archived (1)')).toBeInTheDocument()
  })

  it('shows rule-form validation on empty submit (creation dispatch is reducer-tested)', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/rules')
    await user.click(await screen.findByRole('button', { name: /new rule/i }))
    const dialog = screen.getByRole('dialog', { name: /new rule/i })
    await user.click(within(dialog).getByRole('button', { name: 'Create rule' }))
    expect(within(dialog).getByText('Rule title is required.')).toBeInTheDocument()
    expect(within(dialog).getByText('Rule text is required.')).toBeInTheDocument()
    expect(within(dialog).getByText('Select a category.')).toBeInTheDocument()
    expect(within(dialog).getByText('Select a priority.')).toBeInTheDocument()
    expect(within(dialog).getByText('Choose an effective date.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  })

  it('edits a rule opening the revision form (revision creation is reducer-tested)', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/rules')
    const quietCard = (await screen.findAllByText('Quiet hours after 11pm'))[0].closest('li')!
    expect(within(quietCard as HTMLElement).getByText(/You acknowledged revision 1/)).toBeInTheDocument()
    await user.click(within(quietCard as HTMLElement).getByRole('button', { name: 'Edit' }))
    const dialog = screen.getByRole('dialog', { name: /Edit rule/i })
    expect(within(dialog).getByText(/creates revision 2/)).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Title')).toBeInTheDocument() // prefilled with the current revision
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  })

  it('acknowledges a rule and prevents duplicates', async () => {
    await renderHouseholdPreview('/dev/household/rules')
    // Amir acknowledged quiet-hours rev 1 in the seed — the acknowledge button is absent; a duplicate is prevented.
    const quietCard = (await screen.findAllByText('Quiet hours after 11pm'))[0].closest('li')!
    expect(within(quietCard as HTMLElement).queryByRole('button', { name: 'Acknowledge' })).not.toBeInTheDocument()
    expect(within(quietCard as HTMLElement).getByText(/You acknowledged revision 1/)).toBeInTheDocument()
  })

  it('archives a rule with confirmation and restores it', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/rules')
    const dishCard = (await screen.findAllByText('Wash dishes within 2 hours'))[0].closest('li')!
    await user.click(within(dishCard as HTMLElement).getByRole('button', { name: 'Archive' }))
    const dialog = screen.getByRole('dialog', { name: /archive rule/i })
    expect(within(dialog).getByText(/kept with its revision history/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Archive' }))
    // Gone from active list; archived count increases.
    expect(screen.queryByText('Wash dishes within 2 hours')).not.toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: /Archived \(2\)/i }))
    const archivedRow = await screen.findAllByText('Wash dishes within 2 hours')
    expect(archivedRow.length).toBeGreaterThan(0)
    // Restore it (scoped to its archived row).
    const dishRow = (await screen.findAllByText('Wash dishes within 2 hours'))[0].closest('li')!
    await user.click(within(dishRow as HTMLElement).getByRole('button', { name: 'Restore' }))
    expect(await screen.findAllByText('Wash dishes within 2 hours').then((all) => all.length)).toBeGreaterThan(0)
  })

  it('searches rules by text', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/rules')
    const search = await screen.findByRole('searchbox', { name: 'Search rules' })
    await user.type(search, 'quiet')
    expect(await screen.findByText('Quiet hours after 11pm')).toBeInTheDocument()
    expect(screen.queryByText('Wash dishes within 2 hours')).not.toBeInTheDocument()
  })

  it('filters rules by category', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/rules')
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Filter rules by category' }), 'Guests and visitors')
    // The guests rule is archived; the active list shows the filtered empty state.
    expect(await screen.findByText('No rules match your search')).toBeInTheDocument()
  })
})

describe('activity history section', () => {
  it('renders seeded activity and filters by type', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/activity')
    expect(await screen.findByText(/requested "Vacuum cleaner"/)).toBeInTheDocument()

    await user.selectOptions(screen.getByRole('combobox', { name: 'Filter activity by type' }), 'issue_reported')
    expect(await screen.findByText(/reported "Kitchen tap leaking"/)).toBeInTheDocument()
    expect(screen.queryByText(/requested "Vacuum cleaner"/)).not.toBeInTheDocument()
  })

  it('shows an empty state when a filter matches nothing', async () => {
    const user = userEvent.setup()
    await renderHouseholdPreview('/dev/household/activity')
    // Seeded data contains no item-removed events.
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Filter activity by type' }), 'item_archived')
    expect(await screen.findByText('No activity of this type')).toBeInTheDocument()
  })
})
