import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { useLayoutEffect } from 'react'
import { createMockSupabase, withMockedSupabase, type MockSupabase } from './auth-harness'
import type { AuthContextValue, SignInResult } from '../auth/auth.types'
import type { PublicProfile } from '../types/database'

// Deferred local mocks control ordering explicitly; no timers or live accounts.
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (cause: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
const A = { id: 'user-a', email: 'a@example.test', email_confirmed_at: '2026-12-01' }
const B = { ...A, id: 'user-b', email: 'b@example.test' }
const profile = (id: string, name: string): PublicProfile => ({
  id, full_name: name, avatar_url: null, created_at: '2026-12-01', updated_at: '2026-12-01',
})
let mock: MockSupabase
let Provider: typeof import('../auth/AuthProvider').AuthProvider
let useAuth: typeof import('../auth/useAuth').useAuth
let service: typeof import('../auth/auth.service')
let auth: AuthContextValue
let renders: number
function Probe() {
  const value = useAuth()
  useLayoutEffect(() => { auth = value; renders += 1 })
  return null
}
function mount() { return render(<Provider><Probe /></Provider>) }
async function event(user: typeof A | null, name = 'SIGNED_IN') {
  await act(async () => { mock.__setUser(user); mock.__emit(name) })
}
beforeEach(async () => {
  vi.resetModules()
  mock = createMockSupabase()
  await withMockedSupabase(mock)
  service = await import('../auth/auth.service')
  vi.spyOn(service, 'fetchPublicProfile').mockImplementation(async id => profile(id, id))
  ;({ AuthProvider: Provider } = await import('../auth/AuthProvider'))
  ;({ useAuth } = await import('../auth/useAuth'))
  renders = 0
})
afterEach(() => { cleanup(); vi.doUnmock('../services/supabase'); vi.restoreAllMocks() })

it('discards late cached bootstrap after a newer sign-in', async () => {
  const session = deferred<Awaited<ReturnType<typeof mock.auth.getSession>>>()
  mock.auth.getSession.mockReturnValueOnce(session.promise)
  mount()
  await event(B)
  await act(async () => { session.resolve({ data: { session: { user: A } }, error: null }) })
  expect(auth.currentUser?.id).toBe(B.id)
  expect(auth.profile?.id).toBe(B.id)
  expect(auth.authLoading).toBe(false)
  expect(mock.auth.getUser).not.toHaveBeenCalled()
})

it('does not restore A when server verification completes after sign-out', async () => {
  mock.__setUser(A)
  const user = deferred<Awaited<ReturnType<typeof mock.auth.getUser>>>()
  mock.auth.getUser.mockReturnValueOnce(user.promise)
  mount()
  await waitFor(() => expect(mock.auth.getUser).toHaveBeenCalledTimes(1))
  await event(null, 'SIGNED_OUT')
  await act(async () => { user.resolve({ data: { user: A }, error: null }) })
  expect(auth.currentUser).toBeNull()
  expect(auth.profile).toBeNull()
  expect(auth.authLoading).toBe(false)
})

it('keeps the newest identity through overlapping A/B/A events and reversed profiles', async () => {
  const first = deferred<PublicProfile | null>()
  const second = deferred<PublicProfile | null>()
  const third = deferred<PublicProfile | null>()
  vi.mocked(service.fetchPublicProfile).mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise).mockReturnValueOnce(third.promise)
  mount()
  await waitFor(() => expect(auth.authLoading).toBe(false))
  await event(A)
  await event(B)
  await event(A)
  await act(async () => { third.resolve(profile(A.id, 'Current A')) })
  await act(async () => { second.resolve(profile(B.id, 'Old B')); first.resolve(profile(A.id, 'Old A')) })
  expect(auth.currentUser?.id).toBe(A.id)
  expect(auth.profile?.full_name).toBe('Current A')
  expect(auth.authLoading).toBe(false)
})

it('ignores an older same-user refresh after a newer profile refresh', async () => {
  mock.__setUser(A)
  mount()
  await waitFor(() => expect(auth.authLoading).toBe(false))
  const old = deferred<PublicProfile | null>()
  const newer = deferred<PublicProfile | null>()
  vi.mocked(service.fetchPublicProfile).mockReturnValueOnce(old.promise).mockReturnValueOnce(newer.promise)
  let oldRequest!: Promise<void>
  let newRequest!: Promise<void>
  act(() => { oldRequest = auth.refreshProfile() })
  act(() => { newRequest = auth.refreshProfile() })
  await act(async () => { newer.resolve(profile(A.id, 'New name')); await newRequest })
  await act(async () => { old.resolve(profile(A.id, 'Old name')); await oldRequest })
  expect(auth.profile?.full_name).toBe('New name')
  expect(auth.authLoading).toBe(false)
})

it('rejects retained A callbacks after switching users and after returning to A', async () => {
  mock.__setUser(A)
  mount()
  await waitFor(() => expect(auth.authLoading).toBe(false))
  const oldRefresh = auth.refreshProfile
  await event(B)
  const calls = vi.mocked(service.fetchPublicProfile).mock.calls.length
  await act(async () => { await oldRefresh() })
  expect(service.fetchPublicProfile).toHaveBeenCalledTimes(calls)
  expect(auth.profile?.id).toBe(B.id)
  await event(A)
  await act(async () => { await oldRefresh() })
  expect(service.fetchPublicProfile).toHaveBeenCalledTimes(calls + 1)
})

it('does not let an older failed refresh end the newer request loading state', async () => {
  mock.__setUser(A)
  mount()
  await waitFor(() => expect(auth.authLoading).toBe(false))
  const old = deferred<PublicProfile | null>()
  const newer = deferred<PublicProfile | null>()
  vi.mocked(service.fetchPublicProfile).mockReturnValueOnce(old.promise).mockReturnValueOnce(newer.promise)
  let oldRequest!: Promise<void>
  let newRequest!: Promise<void>
  act(() => { oldRequest = auth.refreshProfile() })
  act(() => { newRequest = auth.refreshProfile() })
  await act(async () => { old.reject(new Error('network')); await oldRequest })
  expect(auth.authLoading).toBe(true)
  await act(async () => { newer.resolve(profile(A.id, 'Latest')); await newRequest })
  expect(auth.authLoading).toBe(false)
  expect(auth.profile?.full_name).toBe('Latest')
})

it('settles loading when a null-session event invalidates a pending profile', async () => {
  const pending = deferred<PublicProfile | null>()
  vi.mocked(service.fetchPublicProfile).mockReturnValueOnce(pending.promise)
  mock.__setUser(A)
  mount()
  await waitFor(() => expect(auth.currentUser?.id).toBe(A.id))
  await event(null, 'TOKEN_REFRESHED')
  expect(auth.authLoading).toBe(false)
  await act(async () => { pending.resolve(profile(A.id, 'Stale')) })
  expect(auth.currentUser).toBeNull()
  expect(auth.profile).toBeNull()
})

it('does not continue bootstrap after unmount', async () => {
  const session = deferred<Awaited<ReturnType<typeof mock.auth.getSession>>>()
  mock.auth.getSession.mockReturnValueOnce(session.promise)
  const { unmount } = mount()
  unmount()
  await act(async () => { session.resolve({ data: { session: { user: A } }, error: null }) })
  expect(mock.auth.getUser).not.toHaveBeenCalled()
  expect(service.fetchPublicProfile).not.toHaveBeenCalled()
})

it('ignores pending profiles and retained refresh callbacks after unmount', async () => {
  const pending = deferred<PublicProfile | null>()
  vi.mocked(service.fetchPublicProfile).mockReturnValueOnce(pending.promise)
  mock.__setUser(A)
  const { unmount } = mount()
  await waitFor(() => expect(auth.currentUser?.id).toBe(A.id))
  const refresh = auth.refreshProfile
  unmount()
  const count = renders
  await act(async () => { pending.resolve(profile(A.id, 'Late')); await refresh() })
  expect(renders).toBe(count)
  expect(service.fetchPublicProfile).toHaveBeenCalledTimes(1)
})

it.each(['getSession', 'getUser'] as const)('terminates loading after rejected %s bootstrap', async method => {
  mock.__setUser(A)
  mock.auth[method].mockRejectedValueOnce(new Error('network unavailable'))
  mount()
  await waitFor(() => expect(auth.authLoading).toBe(false))
  expect(auth.currentUser).toBeNull()
  expect(auth.error?.code).toBe('NETWORK_ERROR')
})

it('restores a verified session once and avoids duplicate same-user event profile requests', async () => {
  mock.__setUser(A)
  mount()
  await waitFor(() => expect(auth.profile?.id).toBe(A.id))
  await event(A, 'INITIAL_SESSION')
  await event(A, 'SIGNED_IN')
  await event(A, 'TOKEN_REFRESHED')
  await event(A, 'USER_UPDATED')
  expect(mock.auth.getUser).toHaveBeenCalledTimes(1)
  expect(service.fetchPublicProfile).toHaveBeenCalledExactlyOnceWith(A.id)
  expect(auth.currentUser?.id).toBe(A.id)
  expect(auth.authLoading).toBe(false)
})

it('does not publish an older sign-in failure over a newer authenticated identity', async () => {
  const pending = deferred<SignInResult>()
  vi.spyOn(service, 'signInWithPassword').mockReturnValueOnce(pending.promise)
  mount()
  await waitFor(() => expect(auth.authLoading).toBe(false))
  let request!: Promise<SignInResult>
  act(() => { request = auth.signIn({ email: A.email, password: 'mock-only' }) })
  await event(B)
  await act(async () => {
    pending.resolve({ ok: false, error: { code: 'INVALID_CREDENTIALS', message: 'Old failure' } })
    await request
  })
  expect(auth.currentUser?.id).toBe(B.id)
  expect(auth.error).toBeNull()
})
