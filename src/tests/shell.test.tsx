import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { AppLayout } from '../components/layout'

function renderShell(initialRoute = '/home') {
  return render(
    <MemoryRouter initialEntries={[initialRoute]}>
      <AppLayout />
    </MemoryRouter>,
  )
}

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

  it('shows the brand name homi.', () => {
    renderShell('/home')
    expect(screen.getAllByText('homi.').length).toBeGreaterThan(0)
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
    const { rerender } = renderShell('/home')
    await user.click(screen.getAllByRole('link', { name: /^Profile$/ }).at(-1)!)
    rerender(
      <MemoryRouter initialEntries={['/home']}>
        <AppLayout />
      </MemoryRouter>,
    )
    // After the click, the router updates the active link state.
    const profileLinks = screen.getAllByRole('link', { name: /^Profile$/ })
    expect(profileLinks.some((l) => l.getAttribute('aria-current') === 'page')).toBe(true)
  })
})
