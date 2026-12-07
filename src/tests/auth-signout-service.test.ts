import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createMockSupabase, withMockedSupabase, type MockSupabase } from './auth-harness'

let mock: MockSupabase
let service: typeof import('../auth/auth.service')
const user = { id: 'user-a', email: 'a@example.test' }
beforeEach(async () => {
  vi.resetModules()
  mock = createMockSupabase()
  await withMockedSupabase(mock)
  service = await import('../auth/auth.service')
})
afterEach(() => { vi.restoreAllMocks(); vi.doUnmock('../services/supabase') })

it('propagates returned SDK errors and preserves their safe classification on repeated mapping', async () => {
  mock.auth.signOut.mockResolvedValueOnce({ error: { message: 'Failed to fetch: private detail' } })
  const error = await service.signOutEverywhere().catch(cause => cause)
  expect(error).toEqual({ code: 'NETWORK_ERROR', message: 'Cannot reach the server. Check your connection and try again.' })
  expect(service.classifyAuthError(error)).toEqual(error)
  expect(mock.auth.signOut).toHaveBeenCalledTimes(1)
})
it('classifies a thrown SDK error', async () => {
  mock.auth.signOut.mockRejectedValueOnce(new Error('Failed to fetch'))
  await expect(service.signOutEverywhere()).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
})
it('resolves only when the SDK reports successful sign-out', async () => {
  await expect(service.signOutEverywhere()).resolves.toBeUndefined()
})
it('treats absent SDK session as signed out without querying a user', async () => {
  expect(await service.inspectAuthSession()).toEqual({ state: 'signed-out' })
  expect(mock.auth.getUser).not.toHaveBeenCalled()
})
it('requires server verification before returning an authenticated identity', async () => {
  mock.__setUser(user)
  expect(await service.inspectAuthSession()).toEqual({ state: 'authenticated', user })
  expect(mock.auth.getSession).toHaveBeenCalledTimes(1)
  expect(mock.auth.getUser).toHaveBeenCalledTimes(1)
})
it.each(['getSession', 'getUser'] as const)('reports unconfirmed when %s returns an error', async method => {
  mock.__setUser(user)
  if (method === 'getSession') mock.auth.getSession.mockResolvedValueOnce({ data: { session: null }, error: { message: 'Offline' } } as never)
  else mock.auth.getUser.mockResolvedValueOnce({ data: { user: null }, error: { message: 'Offline' } })
  expect(await service.inspectAuthSession()).toMatchObject({ state: 'unconfirmed', error: { code: 'SESSION_UNCONFIRMED' } })
  expect(mock.__getUser()).toEqual(user)
  expect(mock.auth.signOut).not.toHaveBeenCalled()
})
it('does not adopt mismatched session and verification identities', async () => {
  mock.__setUser(user)
  mock.auth.getUser.mockResolvedValueOnce({ data: { user: { id: 'user-b', email: 'b@example.test' } }, error: null })
  expect(await service.inspectAuthSession()).toMatchObject({ state: 'unconfirmed' })
})
it('never silently succeeds when Supabase is not configured', async () => {
  vi.resetModules()
  const missing = createMockSupabase({ configured: false })
  await withMockedSupabase(missing)
  const unconfigured = await import('../auth/auth.service')
  await expect(unconfigured.signOutEverywhere()).rejects.toMatchObject({ code: 'CONFIG_MISSING' })
})
