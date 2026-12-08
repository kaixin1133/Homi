import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

/**
 * MOCKED-Supabase shell tests: the app shell renders inside the auth and
 * household providers against a mock client. Navigation behaviour is purely
 * client-side. All modules are imported dynamically after the mock is
 * installed so module identity is consistent.
 */
import { createMockSupabase, withMockedSupabase, type MockSupabase } from './auth-harness'

let mock: MockSupabase
let AuthProvider: typeof import('../auth/AuthProvider').AuthProvider
let HouseholdProvider: typeof import('../household/HouseholdProvider').HouseholdProvider
let AppLayout: typeof import('../components/layout/AppLayout').AppLayout

function renderShell(initialRoute = '/home') {
  return render(
    <MemoryRouter initialEntries={[initialRoute]}>
      <AuthProvider>
        <HouseholdProvider>
          <AppLayout />
        </HouseholdProvider>
      </AuthProvider>
    </MemoryRouter>,
  )
}

beforeEach(async () => {
  vi.resetModules()
  mock = createMockSupabase()
  await withMockedSupabase(mock)
  ;({ AuthProvider } = await import('../auth/AuthProvider'))
  ;({ HouseholdProvider } = await import('../household/HouseholdProvider'))
  ;({ AppLayout } = await import('../components/layout/AppLayout'))
})

afterEach(() => {
  vi.doUnmock('../services/supabase')
  vi.restoreAllMocks()
})

describe('App shell', () => {
  it('renders all five primary navigation items', () => {
    renderShell('/home')
    for (const label of ['Home', 'Finance', 'Chores', 'Household', 'Profile']) {
      expect(screen.getAllByRole('link', { name: new RegExp(`^${label}$`) }).length).toBeGreaterThan(0)
    }
  })

  it('marks the active tab with aria-current="page"', () => {
    renderShell('/chores')
    const active = screen.getAllByRole('link', { name: /^Chores$/ }).find(
      (el) => el.getAttribute('aria-current') === 'page',
    )
    expect(active).toBeDefined()
  })

  it('shows the Homi logo in the application shell', () => {
    renderShell('/home')
    expect(screen.getAllByRole('img', { name: 'Homi' }).length).toBeGreaterThan(0)
  })

  it('has touch-friendly (>=44px height) navigation links', () => {
    renderShell('/home')
    const links = screen.getAllByRole('link', { name: /^Home$|^Finance$|^Chores$|^Household$|^Profile$/ })
    for (const link of links) {
      expect(link).toHaveClass('min-h-touch')
    }
  })

  it('renders navigation as an accessible navigation landmark', () => {
    renderShell('/home')
    const navs = screen.getAllByRole('navigation', { name: /primary navigation/i })
    expect(navs.length).toBeGreaterThan(0)
  })
})

describe('Navigation behaviour', () => {
  it('navigates to another tab on click', async () => {
    const user = userEvent.setup()
    renderShell('/home')
    const financeLink = screen.getAllByRole('link', { name: /^Finance$/ }).at(-1)!
    await user.click(financeLink)
    expect(financeLink).toHaveAttribute('aria-current', 'page')
  })

  it('updates the page heading when switching tabs', async () => {
    const user = userEvent.setup()
    renderShell('/home')
    const choresLink = screen.getAllByRole('link', { name: /^Chores$/ }).at(-1)!
    await user.click(choresLink)
    // The sr-only heading updates to the new tab.
    expect(screen.getAllByRole('heading', { name: 'Chores' }).length).toBeGreaterThan(0)
  })
})
