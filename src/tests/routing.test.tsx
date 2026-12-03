import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { routes } from '../routes/routes'

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  return render(<RouterProvider router={router} />)
}

describe('Routing', () => {
  it('renders the landing page at /', () => {
    renderAt('/')
    expect(screen.getByText('Make room for better living.')).toBeInTheDocument()
  })

  it('renders the login page at /login', () => {
    renderAt('/login')
    expect(screen.getByRole('heading', { name: /welcome back/i })).toBeInTheDocument()
  })

  it('renders the register page at /register', () => {
    renderAt('/register')
    expect(screen.getByRole('heading', { name: /create your account/i })).toBeInTheDocument()
  })

  it('renders the household setup placeholder at /household/setup', () => {
    renderAt('/household/setup')
    expect(screen.getByRole('heading', { name: /set up your household/i })).toBeInTheDocument()
  })

  it('redirects protected routes to /login while unauthenticated', () => {
    renderAt('/finance')
    expect(screen.getByRole('heading', { name: /welcome back/i })).toBeInTheDocument()
    expect(screen.queryByText('Not implemented yet')).not.toBeInTheDocument()
  })

  it('shows the not-found state for unknown routes', () => {
    renderAt('/does-not-exist')
    expect(screen.getByRole('heading', { name: /page not found/i })).toBeInTheDocument()
  })
})
