import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createMockSupabase, withMockedSupabase, type MockSupabase } from './auth-harness'

let mock: MockSupabase
let service: typeof import('../auth/auth.service')
beforeEach(async () => {
  vi.resetModules()
  mock = createMockSupabase()
  await withMockedSupabase(mock)
  service = await import('../auth/auth.service')
})
afterEach(() => { vi.doUnmock('../services/supabase'); vi.restoreAllMocks() })

it('loads only safe profile columns filtered by the requested identity', async () => {
  const row = { id: 'user-a', full_name: 'Test A', avatar_url: null,
    created_at: '2026-12-01', updated_at: '2026-12-01' }
  const maybeSingle = vi.fn().mockResolvedValue({ data: row, error: null })
  const eq = vi.fn(() => ({ maybeSingle }))
  const select = vi.fn(() => ({ eq }))
  mock.from = vi.fn(() => ({ select })) as never
  expect(await service.fetchPublicProfile('user-a')).toEqual(row)
  expect(mock.from).toHaveBeenCalledExactlyOnceWith('public_profiles')
  expect(select).toHaveBeenCalledExactlyOnceWith('id, full_name, avatar_url, created_at, updated_at')
  expect(eq).toHaveBeenCalledExactlyOnceWith('id', 'user-a')
})

it('returns null for a confirmed missing public profile', async () => {
  mock.__setUser({ id: 'user-a', email: 'a@example.test' })
  expect(await service.fetchPublicProfile('user-a')).toBeNull()
})

it('classifies a returned profile transport error without exposing provider details', async () => {
  mock.from = vi.fn(() => ({ select: () => ({ eq: () => ({
    maybeSingle: async () => ({ data: null, error: { message: 'Failed to fetch: internal detail' } }),
  }) }) })) as never
  await expect(service.fetchPublicProfile('user-a')).rejects.toEqual({
    code: 'NETWORK_ERROR', message: 'Cannot reach the server. Check your connection and try again.',
  })
})

it('classifies rejected credentials through the existing sign-in service contract', async () => {
  expect(await service.signInWithPassword({ email: 'a@example.test', password: 'WrongPass1' }))
    .toEqual({ ok: false, error: { code: 'INVALID_CREDENTIALS', message: 'Incorrect email or password.' } })
})
