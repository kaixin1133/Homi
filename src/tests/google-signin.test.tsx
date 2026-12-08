import { beforeEach, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

const { oauth, getClient } = vi.hoisted(() => ({ oauth: vi.fn(), getClient: vi.fn() }))
vi.mock('../services/supabase', () => ({ getSupabase: getClient }))
import { signInWithGoogle } from '../auth/auth.service'
import { GoogleSignInButton } from '../auth/GoogleSignInButton'

beforeEach(() => {
  vi.resetAllMocks()
  getClient.mockReturnValue({ auth: { signInWithOAuth: oauth } })
})

it('starts Google OAuth with the current origin and fixed callback, without claiming a session', async () => {
  oauth.mockResolvedValue({ error: null })
  expect(await signInWithGoogle()).toEqual({ ok: true })
  expect(oauth).toHaveBeenCalledExactlyOnceWith({
    provider: 'google',
    options: { redirectTo: `${window.location.origin}/auth/callback?provider=google` },
  })
})

it('does not start OAuth without Supabase configuration', async () => {
  getClient.mockReturnValue(null)
  expect(await signInWithGoogle()).toMatchObject({ ok: false, error: { code: 'CONFIG_MISSING' } })
  expect(oauth).not.toHaveBeenCalled()
})

it('reports returned SDK errors without exposing provider details', async () => {
  oauth.mockResolvedValue({ error: { message: 'internal provider secret detail' } })
  expect(await signInWithGoogle()).toEqual({ ok: false, error: {
    code: 'UNKNOWN', message: 'Something went wrong. Please try again.',
  } })
})

it('reports rejected network requests and permits retry', async () => {
  oauth.mockRejectedValueOnce(new Error('Failed to fetch')).mockResolvedValueOnce({ error: null })
  render(<GoogleSignInButton />)
  fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the server')
  fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }))
  expect(oauth).toHaveBeenCalledTimes(2)
})

it('blocks duplicate OAuth clicks while the redirect is pending', () => {
  oauth.mockReturnValue(new Promise(() => {}))
  render(<GoogleSignInButton />)
  const button = screen.getByRole('button', { name: 'Continue with Google' })
  fireEvent.click(button)
  fireEvent.click(button)
  expect(button).toBeDisabled()
  expect(oauth).toHaveBeenCalledTimes(1)
})
