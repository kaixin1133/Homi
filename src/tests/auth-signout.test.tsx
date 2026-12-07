import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { useLayoutEffect } from 'react'
import { createMockSupabase, withMockedSupabase, type MockSupabase } from './auth-harness'
import type { AuthContextValue, AuthError } from '../auth/auth.types'
import type { HouseholdContextValue } from '../household'
import type { PublicProfile } from '../types/database'
import type { MembershipWithHousehold } from '../household/household.types'

// Controlled SDK/service promises only; no live auth/database requests.
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}
const A = { id: 'user-alice', email: 'alice@example.test', email_confirmed_at: '2026-12-01' }
const B = { ...A, id: 'user-bob', email: 'bob@example.test' }
const observe = (promise: Promise<void>) => promise.then(
  () => ({ ok: true as const }), error => ({ ok: false as const, error: error as AuthError }),
)
let mock: MockSupabase
let AuthProvider: typeof import('../auth/AuthProvider').AuthProvider
let HouseholdProvider: typeof import('../household/HouseholdProvider').HouseholdProvider
let useAuth: typeof import('../auth/useAuth').useAuth
let useHousehold: typeof import('../household/useActiveHousehold').useActiveHousehold
let service: typeof import('../auth/auth.service')
let auth: AuthContextValue
let household: HouseholdContextValue
let commits: number
function Probe() {
  const a = useAuth()
  const h = useHousehold()
  useLayoutEffect(() => { auth = a; household = h; commits += 1 })
  return null
}
function mount() { return render(<AuthProvider><HouseholdProvider><Probe /></HouseholdProvider></AuthProvider>) }
async function ready() {
  mount()
  await waitFor(() => expect(household.status).toBe('ready'))
}
function expectCleared() {
  expect(auth.currentUser).toBeNull()
  expect(auth.profile).toBeNull()
  expect(auth.authLoading).toBe(false)
  expect(household.activeHousehold).toBeNull()
  expect(household.activeHouseholdId).toBeNull()
  expect(household.members).toBeNull()
  expect(household.memberships).toEqual([])
  expect(household.role).toBeNull()
}
beforeEach(async () => {
  vi.resetModules()
  mock = createMockSupabase()
  await withMockedSupabase(mock)
  service = await import('../auth/auth.service')
  ;({ AuthProvider } = await import('../auth/AuthProvider'))
  ;({ HouseholdProvider } = await import('../household/HouseholdProvider'))
  ;({ useAuth } = await import('../auth/useAuth'))
  ;({ useActiveHousehold: useHousehold } = await import('../household/useActiveHousehold'))
  mock.__setUser(A)
  mock.__setHouseholds([{ id: 'house-a', name: 'House A' }, { id: 'house-b', name: 'House B' }])
  mock.__setMemberships([A, B].map((user, i) => ({
    id: `membership-${i}`, household_id: i ? 'house-b' : 'house-a', user_id: user.id,
    role: 'owner', joined_at: '2026-12-01',
  })))
  mock.__setProfiles([A, B].map(user => ({ id: user.id, full_name: user.id,
    avatar_url: null, created_at: '2026-12-01', updated_at: '2026-12-01' })))
  commits = 0
  window.localStorage.clear()
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.doUnmock('../services/supabase'); window.localStorage.clear() })

describe('Logout state and reconciliation (mocked SDK)', () => {
  it('clears user, profile and household after successful SDK logout', async () => {
    await ready()
    await act(async () => { expect(await observe(auth.signOut())).toEqual({ ok: true }) })
    expectCleared()
    expect(auth.signingOut).toBe(false)
    expect(mock.auth.signOut).toHaveBeenCalledTimes(1)
  })

  it('clears local scope even when a successful SDK call omits its event', async () => {
    await ready()
    mock.auth.signOut.mockImplementationOnce(async () => { mock.__setUser(null); return { error: null } })
    await act(async () => { expect(await observe(auth.signOut())).toEqual({ ok: true }) })
    expectCleared()
  })

  it.each(['returned', 'thrown'] as const)('rejects a %s SDK failure and retains a server-confirmed session', async mode => {
    await ready()
    if (mode === 'returned') mock.auth.signOut.mockResolvedValueOnce({ error: { message: 'Failed to fetch: private detail' } })
    else mock.auth.signOut.mockRejectedValueOnce(new Error('Failed to fetch: private detail'))
    await act(async () => {
      expect(await observe(auth.signOut())).toEqual({ ok: false, error: {
        code: 'NETWORK_ERROR', message: 'Cannot reach the server. Check your connection and try again.',
      } })
    })
    expect(auth.currentUser?.id).toBe(A.id)
    expect(household.activeHouseholdId).toBe('house-a')
    expect(mock.auth.getSession).toHaveBeenCalledTimes(2)
    expect(mock.auth.getUser).toHaveBeenCalledTimes(2)
    expect(auth.signingOut).toBe(false)
  })

  it('still reports failure when the SDK removed its session before returning an error', async () => {
    await ready()
    mock.auth.signOut.mockImplementationOnce(async () => {
      mock.__setUser(null); mock.__emit('SIGNED_OUT')
      return { error: { message: 'Failed to fetch' } }
    })
    await act(async () => { expect(await observe(auth.signOut())).toMatchObject({ ok: false, error: { code: 'NETWORK_ERROR' } }) })
    expectCleared()
    expect(auth.error?.code).toBe('NETWORK_ERROR')
  })

  it.each(['getSession', 'getUser'] as const)('fails closed when %s cannot confirm the session after failure', async method => {
    await ready()
    mock.auth.signOut.mockResolvedValueOnce({ error: { message: 'Failed to fetch' } })
    mock.auth[method].mockRejectedValueOnce(new Error('Offline'))
    await act(async () => { expect(await observe(auth.signOut())).toMatchObject({ ok: false, error: { code: 'SESSION_UNCONFIRMED' } }) })
    expectCleared()
    expect(auth.error?.code).toBe('SESSION_UNCONFIRMED')
    expect(mock.__getUser()?.id).toBe(A.id) // SDK storage was NOT deleted or retried.
    expect(mock.auth.signOut).toHaveBeenCalledTimes(1)
  })

  it('adopts a different server-confirmed SDK identity without restoring the old profile', async () => {
    await ready()
    mock.auth.signOut.mockImplementationOnce(async () => {
      mock.__setUser(B)
      return { error: { message: 'Failed to fetch' } }
    })
    await act(async () => { expect(await observe(auth.signOut())).toMatchObject({ ok: false, error: { code: 'NETWORK_ERROR' } }) })
    await waitFor(() => expect(household.activeHouseholdId).toBe('house-b'))
    expect(auth.currentUser?.id).toBe(B.id)
    expect(auth.profile?.id).toBe(B.id)
  })

  it('joins duplicate logout calls into exactly one pending SDK request', async () => {
    await ready()
    const sdk = deferred<Awaited<ReturnType<typeof mock.auth.signOut>>>()
    mock.auth.signOut.mockReturnValueOnce(sdk.promise)
    let first!: ReturnType<typeof observe>
    act(() => {
      const one = auth.signOut()
      expect(auth.signOut()).toBe(one)
      first = observe(one)
    })
    await waitFor(() => expect(mock.auth.signOut).toHaveBeenCalledTimes(1))
    expect(auth.signingOut).toBe(true)
    await act(async () => { mock.__setUser(null); sdk.resolve({ error: null }); await first })
    expectCleared()
    expect(auth.signingOut).toBe(false)
  })

  it('does not let a late profile restore state after logout', async () => {
    const pending = deferred<PublicProfile | null>()
    vi.spyOn(service, 'fetchPublicProfile').mockReturnValueOnce(pending.promise)
    mount()
    await waitFor(() => expect(auth.currentUser?.id).toBe(A.id))
    expect(auth.authLoading).toBe(true)
    await act(async () => { expect(await observe(auth.signOut())).toEqual({ ok: true }) })
    await act(async () => { pending.resolve({ id: A.id, full_name: 'Late A', avatar_url: null, created_at: 'x', updated_at: 'x' }) })
    expectCleared()
  })

  it('discards an outstanding household refresh after logout', async () => {
    await ready()
    const pending = deferred<MembershipWithHousehold[]>()
    const householdService = await import('../household/household.service')
    vi.spyOn(householdService, 'fetchMyMemberships').mockReturnValueOnce(pending.promise)
    let refresh!: ReturnType<HouseholdContextValue['refreshMemberships']>
    act(() => { refresh = household.refreshMemberships() })
    await act(async () => { expect(await observe(auth.signOut())).toEqual({ ok: true }) })
    await act(async () => { pending.resolve([]); expect(await refresh).toEqual({ ok: false, reason: 'superseded' }) })
    expectCleared()
  })

  it.each(['success', 'failure'] as const)('does not overwrite a newer sign-in event after old logout %s', async outcome => {
    await ready()
    const pending = deferred<Awaited<ReturnType<typeof mock.auth.signOut>>>()
    mock.auth.signOut.mockReturnValueOnce(pending.promise)
    let logout!: ReturnType<typeof observe>
    act(() => { logout = observe(auth.signOut()) })
    await waitFor(() => expect(mock.auth.signOut).toHaveBeenCalledTimes(1))
    await act(async () => { mock.__setUser(B); mock.__emit('SIGNED_IN') })
    await act(async () => { pending.resolve({ error: outcome === 'failure' ? { message: 'Failed to fetch' } : null }); expect(await logout).toMatchObject({ ok: false, error: { code: 'SUPERSEDED' } }) })
    expect(auth.currentUser?.id).toBe(B.id)
    expect(auth.error).toBeNull()
    await waitFor(() => expect(household.activeHouseholdId).toBe('house-b'))
  })

  it('invalidates a pending bootstrap immediately when logout is requested', async () => {
    const bootstrap = deferred<Awaited<ReturnType<typeof mock.auth.getSession>>>()
    mock.auth.getSession.mockReturnValueOnce(bootstrap.promise)
    mount()
    expect(auth.authLoading).toBe(true)
    await act(async () => { expect(await observe(auth.signOut())).toEqual({ ok: true }) })
    await act(async () => { bootstrap.resolve({ data: { session: { user: A } }, error: null }) })
    expectCleared()
    expect(mock.auth.getUser).not.toHaveBeenCalled()
  })

  it('still reports SDK failure when a same-user token refresh occurs during logout', async () => {
    await ready()
    const pending = deferred<Awaited<ReturnType<typeof mock.auth.signOut>>>()
    mock.auth.signOut.mockReturnValueOnce(pending.promise)
    let logout!: ReturnType<typeof observe>
    act(() => { logout = observe(auth.signOut()) })
    await waitFor(() => expect(mock.auth.signOut).toHaveBeenCalledTimes(1))
    await act(async () => { mock.__emit('TOKEN_REFRESHED') })
    await act(async () => {
      pending.resolve({ error: { message: 'Failed to fetch' } })
      expect(await logout).toMatchObject({ ok: false, error: { code: 'NETWORK_ERROR' } })
    })
    expect(auth.currentUser?.id).toBe(A.id)
    expect(auth.error?.code).toBe('NETWORK_ERROR')
    expect(household.activeHouseholdId).toBe('house-a')
  })

  it('retains newer same-user metadata while reporting failure after reconciliation', async () => {
    await ready()
    const verification = deferred<Awaited<ReturnType<typeof mock.auth.getUser>>>()
    mock.auth.signOut.mockResolvedValueOnce({ error: { message: 'Failed to fetch' } })
    mock.auth.getUser.mockReturnValueOnce(verification.promise)
    let logout!: ReturnType<typeof observe>
    act(() => { logout = observe(auth.signOut()) })
    await waitFor(() => expect(mock.auth.getUser).toHaveBeenCalledTimes(2))
    await act(async () => { mock.__setUser({ ...A, email: 'updated@example.test' }); mock.__emit('USER_UPDATED') })
    await act(async () => {
      verification.resolve({ data: { user: A }, error: null })
      expect(await logout).toMatchObject({ ok: false, error: { code: 'NETWORK_ERROR' } })
    })
    expect(auth.currentUser?.email).toBe('updated@example.test')
  })

  it('discards reconciliation that completes after a newer auth event', async () => {
    await ready()
    const inspection = deferred<Awaited<ReturnType<typeof mock.auth.getSession>>>()
    mock.auth.signOut.mockResolvedValueOnce({ error: { message: 'Failed to fetch' } })
    mock.auth.getSession.mockReturnValueOnce(inspection.promise)
    let logout!: ReturnType<typeof observe>
    act(() => { logout = observe(auth.signOut()) })
    await waitFor(() => expect(mock.auth.getSession).toHaveBeenCalledTimes(2))
    await act(async () => { mock.__setUser(B); mock.__emit('SIGNED_IN') })
    await act(async () => {
      inspection.resolve({ data: { session: { user: A } }, error: null })
      expect(await logout).toMatchObject({ ok: false, error: { code: 'SUPERSEDED' } })
    })
    expect(auth.currentUser?.id).toBe(B.id)
    expect(auth.profile?.id).toBe(B.id)
    expect(auth.error).toBeNull()
  })

  it('keeps authoritative sign-out during inspection and still reports the SDK failure', async () => {
    await ready()
    const verification = deferred<Awaited<ReturnType<typeof mock.auth.getUser>>>()
    mock.auth.signOut.mockResolvedValueOnce({ error: { message: 'Failed to fetch' } })
    mock.auth.getUser.mockReturnValueOnce(verification.promise)
    let logout!: ReturnType<typeof observe>
    act(() => { logout = observe(auth.signOut()) })
    await waitFor(() => expect(mock.auth.getUser).toHaveBeenCalledTimes(2))
    await act(async () => { mock.__setUser(null); mock.__emit('SIGNED_OUT') })
    await act(async () => {
      verification.resolve({ data: { user: A }, error: null })
      expect(await logout).toMatchObject({ ok: false, error: { code: 'NETWORK_ERROR' } })
    })
    expectCleared()
    expect(auth.error?.code).toBe('NETWORK_ERROR')
  })

  it('orders a new login after pending SDK logout and rejects stale logout completion', async () => {
    await ready()
    const pending = deferred<Awaited<ReturnType<typeof mock.auth.signOut>>>()
    mock.auth.signOut.mockReturnValueOnce(pending.promise)
    let logout!: ReturnType<typeof observe>
    let login!: ReturnType<AuthContextValue['signIn']>
    act(() => { logout = observe(auth.signOut()) })
    await waitFor(() => expect(mock.auth.signOut).toHaveBeenCalledTimes(1))
    act(() => { login = auth.signIn({ email: B.email, password: 'MockPassword1' }) })
    expect(mock.auth.signInWithPassword).not.toHaveBeenCalled()
    await act(async () => {
      mock.__setUser(null); mock.__emit('SIGNED_OUT'); pending.resolve({ error: null })
      expect(await logout).toMatchObject({ ok: false, error: { code: 'SUPERSEDED' } })
      expect(await login).toEqual({ ok: true })
    })
    expect(auth.currentUser?.id).toBe(B.id)
    expect(mock.auth.signInWithPassword).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(household.activeHouseholdId).toBe('house-b'))
  })

  it.each(['success', 'failure'] as const)('clears absent SDK scope without an event before a queued login after logout %s', async outcome => {
    await ready()
    const sdkLogout = deferred<Awaited<ReturnType<typeof mock.auth.signOut>>>()
    const sdkLogin = deferred<Awaited<ReturnType<typeof mock.auth.signInWithPassword>>>()
    mock.auth.signOut.mockReturnValueOnce(sdkLogout.promise)
    mock.auth.signInWithPassword.mockReturnValueOnce(sdkLogin.promise)
    let logout!: ReturnType<typeof observe>
    let login!: ReturnType<AuthContextValue['signIn']>
    act(() => { logout = observe(auth.signOut()) })
    await waitFor(() => expect(mock.auth.signOut).toHaveBeenCalledTimes(1))
    act(() => { login = auth.signIn({ email: B.email, password: 'MockPassword1' }) })
    await act(async () => {
      mock.__setUser(null) // SDK removed storage, but no SIGNED_OUT event arrived.
      sdkLogout.resolve({ error: outcome === 'failure' ? { message: 'Failed to fetch' } : null })
      expect(await logout).toMatchObject({ ok: false, error: { code: 'SUPERSEDED' } })
    })
    await waitFor(() => expect(mock.auth.signInWithPassword).toHaveBeenCalledTimes(1))
    expectCleared() // New login is still pending; A must no longer be visible.
    await act(async () => {
      mock.__setUser(B); mock.__emit('SIGNED_IN')
      sdkLogin.resolve({ data: { user: B, session: { user: B } }, error: null })
      expect(await login).toEqual({ ok: true })
    })
    expect(auth.currentUser?.id).toBe(B.id)
  })

  it('prevents a pending older login from publishing after logout was requested', async () => {
    mock.__setUser(null)
    mount()
    await waitFor(() => expect(auth.authLoading).toBe(false))
    const pending = deferred<Awaited<ReturnType<typeof mock.auth.signInWithPassword>>>()
    mock.auth.signInWithPassword.mockReturnValueOnce(pending.promise)
    let login!: ReturnType<AuthContextValue['signIn']>
    let logout!: ReturnType<typeof observe>
    act(() => { login = auth.signIn({ email: A.email, password: 'MockPassword1' }) })
    await waitFor(() => expect(mock.auth.signInWithPassword).toHaveBeenCalledTimes(1))
    act(() => { logout = observe(auth.signOut()) })
    await act(async () => {
      mock.__setUser(A); mock.__emit('SIGNED_IN')
      expect(auth.currentUser).toBeNull()
      pending.resolve({ data: { user: A, session: { user: A } }, error: null })
      expect(await login).toMatchObject({ ok: false, error: { code: 'SUPERSEDED' } })
      expect(await logout).toEqual({ ok: true })
    })
    expectCleared()
  })

  it('hides the previous household if a superseded login changes SDK identity before queued logout', async () => {
    await ready()
    const pending = deferred<Awaited<ReturnType<typeof mock.auth.signInWithPassword>>>()
    mock.auth.signInWithPassword.mockReturnValueOnce(pending.promise)
    let login!: ReturnType<AuthContextValue['signIn']>
    let logout!: ReturnType<typeof observe>
    act(() => { login = auth.signIn({ email: B.email, password: 'MockPassword1' }) })
    await waitFor(() => expect(mock.auth.signInWithPassword).toHaveBeenCalledTimes(1))
    act(() => { logout = observe(auth.signOut()) })
    await act(async () => { mock.__setUser(B); mock.__emit('SIGNED_IN') })
    expectCleared()
    expect(mock.auth.signOut).not.toHaveBeenCalled() // old login has not finished yet
    await act(async () => {
      pending.resolve({ data: { user: B, session: { user: B } }, error: null })
      expect(await login).toMatchObject({ ok: false, error: { code: 'SUPERSEDED' } })
      expect(await logout).toEqual({ ok: true })
    })
    expectCleared()
  })

  it('rejects retained logout callbacks from another identity without calling the SDK', async () => {
    await ready()
    const old = auth.signOut
    await act(async () => { mock.__setUser(B); mock.__emit('SIGNED_IN') })
    await act(async () => { expect(await observe(old())).toMatchObject({ ok: false, error: { code: 'SUPERSEDED' } }) })
    expect(mock.auth.signOut).not.toHaveBeenCalled()
    expect(auth.currentUser?.id).toBe(B.id)
  })

  it('does not reconcile or update an unmounted provider', async () => {
    const mounted = mount()
    await waitFor(() => expect(household.status).toBe('ready'))
    const pending = deferred<Awaited<ReturnType<typeof mock.auth.signOut>>>()
    mock.auth.signOut.mockReturnValueOnce(pending.promise)
    let logout!: ReturnType<typeof observe>
    act(() => { logout = observe(auth.signOut()) })
    await waitFor(() => expect(mock.auth.signOut).toHaveBeenCalledTimes(1))
    mounted.unmount()
    const count = commits
    await act(async () => { pending.resolve({ error: { message: 'Failed to fetch' } }); expect(await logout).toMatchObject({ ok: false, error: { code: 'SUPERSEDED' } }) })
    expect(commits).toBe(count)
    expect(mock.auth.getSession).toHaveBeenCalledTimes(1)
  })
})
