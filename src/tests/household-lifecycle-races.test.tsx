import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { useLayoutEffect } from 'react'
import { flushSync } from 'react-dom'
import { HouseholdProvider } from '../household/HouseholdProvider'
import { useActiveHousehold } from '../household/useActiveHousehold'
import { useHouseholdOperation } from '../household/useHouseholdOperation'
import type { HouseholdContextValue } from '../household/household-context.types'
import type { HouseholdRefreshResult, MembershipWithHousehold } from '../household/household.types'
import { householdError } from '../household/household.errors'
import { HouseholdSetupPage } from '../pages/HouseholdSetupPage'
import { HouseholdManagementPage } from '../pages/HouseholdManagementPage'
import { InvitationsPage } from '../pages/InvitationsPage'
import { HouseholdRequiredRoute } from '../routes/HouseholdRequiredRoute'

const mocks = vi.hoisted(() => ({
  auth: { currentUser: { id: 'user-a' }, authLoading: false },
  fetchMyMemberships: vi.fn(), fetchHousehold: vi.fn(), fetchHouseholdMembers: vi.fn(),
  readPreferredHouseholdId: vi.fn(), writePreferredHouseholdId: vi.fn(), clearPreferredHouseholdId: vi.fn(),
  createHousehold: vi.fn(), joinHouseholdByInvitation: vi.fn(), createInvitation: vi.fn(),
  fetchInvitations: vi.fn(), revokeInvitation: vi.fn(), removeMember: vi.fn(),
  changeMemberRole: vi.fn(), transferOwnership: vi.fn(),
}))
vi.mock('../auth/useAuth', () => ({ useAuth: () => mocks.auth }))
vi.mock('../auth', () => ({ useAuth: () => mocks.auth }))
vi.mock('../household/household.service', () => mocks)
vi.mock('../household', async () => ({ ...mocks, ...(await import('../household/household.errors')) }))

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
function rows(uid = 'user-a'): MembershipWithHousehold[] {
  return ['a', 'b'].map(id => ({ membershipId: `${uid}-${id}`, householdId: id, userId: uid,
    role: 'owner', joinedAt: '2026-12-01', household: { id, name: id } }))
}
let context: HouseholdContextValue
let begin: ReturnType<typeof useHouseholdOperation>
function Probe() {
  const value = useActiveHousehold()
  const operation = useHouseholdOperation()
  useLayoutEffect(() => { context = value; begin = operation })
  return null
}
function tree(show = true) { return <HouseholdProvider>{show && <Probe />}</HouseholdProvider> }
async function ready() {
  const view = render(tree())
  await waitFor(() => expect(context.status).toBe('ready'))
  return view
}
beforeEach(() => {
  vi.resetAllMocks()
  mocks.auth.currentUser = { id: 'user-a' }
  mocks.auth.authLoading = false
  mocks.fetchMyMemberships.mockImplementation(async (uid: string) => rows(uid))
  mocks.fetchHousehold.mockImplementation(async (id: string) => ({ id, name: id }))
  mocks.fetchHouseholdMembers.mockImplementation(async (id: string) => [{
    membershipId: `${mocks.auth.currentUser.id}-${id}`, householdId: id, userId: mocks.auth.currentUser.id,
    role: 'owner', fullName: 'Fixture member',
  }])
})
afterEach(cleanup)

describe('Stage 4 household ownership (local mocked services)', () => {
  it.each(['account', 'auth-loading'] as const)('C1 keeps returned A unready before deferred invalidation (%s transition)', async transition => {
    const view = await ready()
    const fresh = deferred<MembershipWithHousehold[]>()
    mocks.fetchMyMemberships.mockReturnValueOnce(fresh.promise)
    const oldRefresh = context.refreshMembers
    act(() => {
      if (transition === 'account') mocks.auth.currentUser = { id: 'user-b' }
      else mocks.auth.authLoading = true
      flushSync(() => view.rerender(tree()))
      mocks.auth.currentUser = { id: 'user-a' }
      mocks.auth.authLoading = false
      // Two real commits in one turn: deferred reset publication cannot run yet.
      flushSync(() => view.rerender(tree()))
      expect(context.status).toBe('loading')
      expect(context.activeHousehold).toBeNull()
      expect(context.activeHouseholdId).toBeNull()
      expect(context.memberships).toEqual([])
      expect(context.currentMembership).toBeNull()
      expect(context.members).toBeNull()
      expect(context.role).toBeNull()
      expect(context.captureScope('a')()).toBe(false)
    })
    await waitFor(() => expect(mocks.fetchMyMemberships).toHaveBeenCalledTimes(2))
    await act(async () => {
      expect(await oldRefresh()).toEqual({ ok: false, reason: 'superseded' })
      fresh.resolve(rows().filter(m => m.householdId === 'b'))
    })
    expect(context.status).toBe('ready')
    expect(context.activeHouseholdId).toBe('b')
    expect(context.memberships.map(m => m.householdId)).toEqual(['b'])
  })

  it.each(['success', 'failure'] as const)('A to B to A discards older B activation %s', async outcome => {
    await ready()
    const old = deferred<{ id: string; name: string }>()
    mocks.fetchHousehold.mockReturnValueOnce(old.promise)
    let switching!: Promise<boolean>
    act(() => { switching = context.switchHousehold('b') })
    await waitFor(() => expect(mocks.fetchHousehold).toHaveBeenCalledWith('b'))
    await act(async () => { expect(await context.switchHousehold('a')).toBe(true) })
    await act(async () => {
      if (outcome === 'success') old.resolve({ id: 'b', name: 'Old B' })
      else old.reject(householdError('NETWORK_ERROR'))
      expect(await switching).toBe(false)
    })
    expect(context.activeHouseholdId).toBe('a')
    expect(context.loading).toBe(false)
    expect(context.error).toBeNull()
    expect(mocks.writePreferredHouseholdId).toHaveBeenLastCalledWith('user-a', 'a')
  })

  it('a current-household selection cancels an older unknown-target discovery', async () => {
    await ready()
    const old = deferred<MembershipWithHousehold[]>()
    mocks.fetchMyMemberships.mockReturnValueOnce(old.promise)
    let switching!: Promise<boolean>
    act(() => { switching = context.switchHousehold('unknown') })
    const generation = context.scopeGeneration
    await act(async () => { expect(await context.switchHousehold('a')).toBe(true) })
    expect(context.scopeGeneration).toBeGreaterThan(generation)
    await act(async () => { old.resolve(rows()); expect(await switching).toBe(false) })
    expect(context.activeHouseholdId).toBe('a')
    expect(context.error).toBeNull()
  })

  it('rapid A to B discovery supersedes the older initial load', async () => {
    const old = deferred<MembershipWithHousehold[]>()
    mocks.fetchMyMemberships.mockReturnValueOnce(old.promise)
    render(tree())
    await waitFor(() => expect(mocks.fetchMyMemberships).toHaveBeenCalledTimes(1))
    await act(async () => { expect(await context.switchHousehold('b')).toBe(true) })
    await act(async () => { old.resolve([]) })
    expect(context.activeHouseholdId).toBe('b')
  })

  it.each([true, false])('rejected discovery settles an interrupted bootstrap (empty=%s)', async empty => {
    const old = deferred<MembershipWithHousehold[]>()
    mocks.fetchMyMemberships.mockReturnValueOnce(old.promise)
    render(tree())
    await waitFor(() => expect(mocks.fetchMyMemberships).toHaveBeenCalledTimes(1))
    mocks.fetchMyMemberships.mockResolvedValueOnce(empty ? [] : rows())
    await act(async () => { expect(await context.switchHousehold('unknown')).toBe(false) })
    expect(context.status).toBe(empty ? 'empty' : 'ready')
    expect(context.loading).toBe(false)
    await act(async () => { old.resolve(rows('old-user')) })
    expect(context.status).toBe(empty ? 'empty' : 'ready')
  })

  it('unknown rejection revalidates the previous household rather than restoring its cached roster', async () => {
    await ready()
    mocks.fetchHouseholdMembers.mockResolvedValueOnce([{ membershipId: 'user-a-a', householdId: 'a',
      userId: 'user-a', fullName: 'Fresh name', role: 'member' }])
    await act(async () => { expect(await context.switchHousehold('unknown')).toBe(false) })
    expect(context.activeHouseholdId).toBe('a')
    expect(context.role).toBe('member')
    expect(context.members?.[0]?.fullName).toBe('Fresh name')
  })

  it.each(['success', 'failure'] as const)('older refresh %s cannot clear a newer loading state', async outcome => {
    await ready()
    const old = deferred<MembershipWithHousehold[]>()
    const latest = deferred<MembershipWithHousehold[]>()
    mocks.fetchMyMemberships.mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise)
    let first!: Promise<HouseholdRefreshResult>
    let second!: Promise<HouseholdRefreshResult>
    act(() => { first = context.refreshMemberships() })
    act(() => { second = context.refreshMembers() })
    await act(async () => {
      if (outcome === 'success') old.resolve([])
      else old.reject(householdError('NETWORK_ERROR'))
      expect(await first).toEqual({ ok: false, reason: 'superseded' })
    })
    expect(context.loading).toBe(true)
    expect(context.error).toBeNull()
    expect(context.members).toBeNull()
    await act(async () => { latest.resolve(rows()); expect(await second).toEqual({ ok: true }) })
    expect(context.activeHouseholdId).toBe('a')
  })

  it('an old success cannot erase the latest failure', async () => {
    await ready()
    const old = deferred<MembershipWithHousehold[]>()
    mocks.fetchMyMemberships.mockReturnValueOnce(old.promise)
    let first!: Promise<HouseholdRefreshResult>
    act(() => { first = context.refreshMemberships() })
    mocks.fetchMyMemberships.mockRejectedValueOnce(householdError('NETWORK_ERROR'))
    await act(async () => { await context.refreshMembers() })
    await act(async () => { old.resolve(rows()); expect(await first).toEqual({ ok: false, reason: 'superseded' }) })
    expect(context.status).toBe('error')
    expect(context.activeHouseholdId).toBeNull()
  })

  it('old refresh functions and mutation callbacks cannot operate after B to A', async () => {
    await ready()
    const oldRefresh = context.refreshMemberships
    const oldBegin = begin
    const ticket = begin('a')
    await act(async () => { await context.switchHousehold('b'); await context.switchHousehold('a') })
    const calls = mocks.fetchMyMemberships.mock.calls.length
    expect(ticket()).toBe(false)
    expect(oldBegin('a')()).toBe(false)
    await act(async () => { expect(await oldRefresh()).toEqual({ ok: false, reason: 'superseded' }) })
    expect(mocks.fetchMyMemberships).toHaveBeenCalledTimes(calls)
  })

  it('account change while auth-loading masks old data and invalidates pending work', async () => {
    const view = await ready()
    const old = deferred<MembershipWithHousehold[]>()
    mocks.fetchMyMemberships.mockReturnValueOnce(old.promise)
    let refresh!: Promise<HouseholdRefreshResult>
    const ticket = begin('a')
    act(() => { refresh = context.refreshMembers() })
    mocks.auth.currentUser = { id: 'user-b' }
    mocks.auth.authLoading = true
    view.rerender(tree())
    expect(context.activeHousehold).toBeNull()
    expect(context.memberships).toEqual([])
    expect(context.members).toBeNull()
    expect(context.role).toBeNull()
    expect(ticket()).toBe(false)
    mocks.auth.authLoading = false
    view.rerender(tree())
    await waitFor(() => expect(context.status).toBe('ready'))
    await act(async () => { old.resolve(rows()); expect(await refresh).toEqual({ ok: false, reason: 'superseded' }) })
    expect(context.memberships.every(m => m.userId === 'user-b')).toBe(true)
  })

  it('unmount invalidates pending refresh and page tickets without issuing activation queries', async () => {
    const view = await ready()
    const old = deferred<MembershipWithHousehold[]>()
    mocks.fetchMyMemberships.mockReturnValueOnce(old.promise)
    let refresh!: Promise<HouseholdRefreshResult>
    const ticket = begin('a')
    act(() => { refresh = context.refreshMembers() })
    const calls = mocks.fetchHousehold.mock.calls.length
    view.unmount()
    expect(ticket()).toBe(false)
    await act(async () => { old.resolve(rows()); expect(await refresh).toEqual({ ok: false, reason: 'superseded' }) })
    expect(mocks.fetchHousehold).toHaveBeenCalledTimes(calls)
  })

  it('page unmount invalidates its callback even while the provider stays mounted', async () => {
    const view = await ready()
    const ticket = begin('a')
    view.rerender(tree(false))
    expect(ticket()).toBe(false)
  })

  it.each(['NETWORK_ERROR', 'NOT_AUTHORISED'] as const)('failed revalidation clears scope and retry cannot revive an old ticket (%s)', async code => {
    await ready()
    const ticket = begin('a')
    mocks.fetchHousehold.mockRejectedValueOnce(householdError(code))
    await act(async () => { expect((await context.refreshMembers()).ok).toBe(false) })
    expect(context.status).toBe(code === 'NOT_AUTHORISED' ? 'invalidated' : 'error')
    expect(context.members).toBeNull()
    expect(context.memberships).toEqual([])
    expect(context.role).toBeNull()
    await act(async () => { expect(await context.refreshMembers()).toEqual({ ok: true }) })
    expect(context.activeHouseholdId).toBe('a')
    expect(ticket()).toBe(false)
  })

  it('fresh role changes invalidate data tickets without invalidating onboarding confirmation', async () => {
    await ready()
    const ticket = begin('a')
    const confirmation = begin()
    const generation = context.scopeGeneration
    mocks.fetchHouseholdMembers.mockResolvedValueOnce([{ membershipId: 'user-a-a', householdId: 'a',
      userId: 'user-a', role: 'member', fullName: 'Fixture member' }])
    await act(async () => { await context.refreshMembers() })
    expect(context.scopeGeneration).toBeGreaterThan(generation)
    expect(context.role).toBe('member')
    expect(ticket()).toBe(false)
    expect(confirmation('a')).toBe(true)
  })

  it('membership removal fails closed instead of exposing an empty or cached member list', async () => {
    await ready()
    mocks.fetchHouseholdMembers.mockResolvedValueOnce([])
    await act(async () => { await context.refreshMembers() })
    expect(context.status).toBe('invalidated')
    expect(context.activeHouseholdId).toBeNull()
    expect(context.members).toBeNull()
  })
})

async function page(path: 'setup' | 'invitations' | 'manage') {
  const element = path === 'setup' ? <HouseholdSetupPage />
    : <HouseholdRequiredRoute>{path === 'invitations' ? <InvitationsPage /> : <HouseholdManagementPage />}</HouseholdRequiredRoute>
  const router = createMemoryRouter([
    { path: `/${path}`, element }, { path: '/home', element: <div>Home destination</div> },
  ], { initialEntries: [`/${path}`] })
  const view = render(<HouseholdProvider><Probe /><RouterProvider router={router} /></HouseholdProvider>)
  await waitFor(() => expect(context.status).toBe('ready'))
  return { ...view, router, user: userEvent.setup() }
}
function invitation(id: string) {
  return { id, household_id: 'a', invitation_code: id, created_by: 'user-a',
    created_at: '2026-12-01T00:00:00Z', expires_at: '2099-01-01T00:00:00Z', used_at: null, revoked_at: null }
}

describe('Stage 4 page follow-up (local mocked services)', () => {
  beforeEach(() => {
    mocks.fetchInvitations.mockResolvedValue([])
    mocks.fetchHouseholdMembers.mockImplementation(async (id: string) => [
      { membershipId: `user-a-${id}`, householdId: id, userId: 'user-a', role: 'owner', fullName: 'Owner' },
      { membershipId: `other-${id}`, householdId: id, userId: 'other', role: 'member', fullName: `Member ${id}` },
    ])
  })

  it.each(['create', 'join'] as const)('a saved %s cannot refresh, select or navigate after an external household switch', async action => {
    const pending = deferred<string>()
    const mutation = action === 'create' ? mocks.createHousehold : mocks.joinHouseholdByInvitation
    mutation.mockReturnValueOnce(pending.promise)
    const { user, router } = await page('setup')
    await user.click(screen.getByRole('button', { name: action === 'create' ? /create a household/i : /join a household/i }))
    await user.type(screen.getByLabelText(action === 'create' ? /household name/i : /invitation code/i), action === 'create' ? 'New home' : 'ABCDEF12')
    await user.click(screen.getByRole('button', { name: action === 'create' ? /^create household$/i : /^join household$/i }))
    expect(mutation).toHaveBeenCalledTimes(1)
    await act(async () => { await context.switchHousehold('b') })
    const calls = mocks.fetchMyMemberships.mock.calls.length
    await act(async () => { pending.resolve('new-household') })
    expect(mocks.fetchMyMemberships).toHaveBeenCalledTimes(calls)
    expect(context.activeHouseholdId).toBe('b')
    expect(router.state.location.pathname).toBe('/setup')
    expect(screen.queryByText(/was created, but/i)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: action === 'create' ? /^create household$/i : /^join household$/i })).toBeEnabled()
  })

  it('a superseded mutation refresh does not navigate or activate its new household', async () => {
    mocks.createHousehold.mockResolvedValueOnce('new-household')
    const pending = deferred<MembershipWithHousehold[]>()
    const { user, router } = await page('setup')
    mocks.fetchMyMemberships.mockReturnValueOnce(pending.promise)
    await user.click(screen.getByRole('button', { name: /create a household/i }))
    await user.type(screen.getByLabelText(/household name/i), 'New home')
    await user.click(screen.getByRole('button', { name: /^create household$/i }))
    expect(context.loading).toBe(true)
    await act(async () => { await context.switchHousehold('b') })
    await act(async () => { pending.resolve(rows()) })
    expect(context.activeHouseholdId).toBe('b')
    expect(router.state.location.pathname).toBe('/setup')
    expect(mocks.fetchHousehold).not.toHaveBeenCalledWith('new-household')
  })

  it('an onboarding mutation resolving after page unmount cannot start a refresh', async () => {
    const pending = deferred<string>()
    mocks.createHousehold.mockReturnValueOnce(pending.promise)
    const { user, router } = await page('setup')
    await user.click(screen.getByRole('button', { name: /create a household/i }))
    await user.type(screen.getByLabelText(/household name/i), 'New home')
    await user.click(screen.getByRole('button', { name: /^create household$/i }))
    await act(async () => { await router.navigate('/home') })
    const calls = mocks.fetchMyMemberships.mock.calls.length
    await act(async () => { pending.resolve('new-household') })
    expect(mocks.fetchMyMemberships).toHaveBeenCalledTimes(calls)
    expect(router.state.location.pathname).toBe('/home')
  })

  it.each(['success', 'failure'] as const)('an older invitation list %s cannot replace the newer household list', async outcome => {
    const pending = deferred<ReturnType<typeof invitation>[]>()
    mocks.fetchInvitations.mockReturnValueOnce(pending.promise).mockResolvedValue([invitation('LATESTBCODE')])
    await page('invitations')
    await waitFor(() => expect(mocks.fetchInvitations).toHaveBeenCalledWith('a'))
    await act(async () => { await context.switchHousehold('b') })
    expect(await screen.findByText('LATESTBCODE')).toBeInTheDocument()
    await act(async () => {
      if (outcome === 'success') pending.resolve([invitation('OLDCODE')])
      else pending.reject(householdError('NETWORK_ERROR'))
    })
    expect(screen.getByText('LATESTBCODE')).toBeInTheDocument()
    expect(screen.queryByText('OLDCODE')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('an older invitation fetch cannot overwrite a newer mutation follow-up in the same scope', async () => {
    const pending = deferred<ReturnType<typeof invitation>[]>()
    mocks.fetchInvitations.mockReturnValueOnce(pending.promise).mockResolvedValue([invitation('NEWCODE')])
    mocks.createInvitation.mockResolvedValueOnce('NEWCODE')
    const { user } = await page('invitations')
    await user.click(screen.getByRole('button', { name: /generate invitation code/i }))
    expect(await screen.findByText('NEWCODE')).toBeInTheDocument()
    await act(async () => { pending.resolve([invitation('OLDCODE')]) })
    expect(screen.getByText('NEWCODE')).toBeInTheDocument()
    expect(screen.queryByText('OLDCODE')).not.toBeInTheDocument()
  })

  it('an invitation created for A after switching to B is neither displayed nor followed by an A query', async () => {
    const pending = deferred<string>()
    mocks.createInvitation.mockReturnValueOnce(pending.promise)
    const { user } = await page('invitations')
    await user.click(screen.getByRole('button', { name: /generate invitation code/i }))
    await act(async () => { await context.switchHousehold('b') })
    const calls = mocks.fetchInvitations.mock.calls.length
    await act(async () => { pending.resolve('PRIVATEACODE') })
    expect(screen.queryByDisplayValue('PRIVATEACODE')).not.toBeInTheDocument()
    expect(mocks.fetchInvitations).toHaveBeenCalledTimes(calls)
    expect(mocks.createInvitation).toHaveBeenCalledExactlyOnceWith({ householdId: 'a' })
  })

  it('a revoke finishing after household switching does not refresh or report errors in B', async () => {
    const pending = deferred<void>()
    mocks.fetchInvitations.mockResolvedValueOnce([invitation('ACODE')])
    mocks.revokeInvitation.mockReturnValueOnce(pending.promise)
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    try {
      const { user } = await page('invitations')
      await user.click(await screen.findByRole('button', { name: /^revoke$/i }))
      await act(async () => { await context.switchHousehold('b') })
      const calls = mocks.fetchInvitations.mock.calls.length
      await act(async () => { pending.reject(householdError('NETWORK_ERROR')) })
      expect(mocks.fetchInvitations).toHaveBeenCalledTimes(calls)
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    } finally { confirm.mockRestore() }
  })

  it('a member mutation finishing after a switch cannot refresh the new household or navigate', async () => {
    const pending = deferred<void>()
    mocks.removeMember.mockReturnValueOnce(pending.promise)
    const { user, router } = await page('manage')
    await user.click(await screen.findByRole('button', { name: /^remove$/i }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^remove member$/i }))
    expect(mocks.removeMember).toHaveBeenCalledExactlyOnceWith({ membershipId: 'other-a' })
    await act(async () => { await context.switchHousehold('b') })
    const calls = mocks.fetchMyMemberships.mock.calls.length
    await act(async () => { pending.resolve() })
    expect(mocks.fetchMyMemberships).toHaveBeenCalledTimes(calls)
    expect(screen.getByText('Member b')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/manage')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('a confirmation dialog cannot survive A to B to A and submit an old operation', async () => {
    const { user } = await page('manage')
    await user.click(await screen.findByRole('button', { name: /^remove$/i }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await act(async () => { await context.switchHousehold('b') })
    await act(async () => { await context.switchHousehold('a') })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(mocks.removeMember).not.toHaveBeenCalled()
  })
})
