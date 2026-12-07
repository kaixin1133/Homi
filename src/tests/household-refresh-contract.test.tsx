import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { useLayoutEffect } from 'react'
import { HouseholdProvider } from '../household/HouseholdProvider'
import { useActiveHousehold } from '../household/useActiveHousehold'
import type { HouseholdContextValue } from '../household/household-context.types'
import type { HouseholdRefreshResult, MembershipWithHousehold } from '../household/household.types'
import { householdError } from '../household/household.errors'

// Local service mocks only: no hosted Supabase calls or fixtures.
const services = vi.hoisted(() => ({
  fetchMyMemberships: vi.fn(), fetchHousehold: vi.fn(), fetchHouseholdMembers: vi.fn(),
  readPreferredHouseholdId: vi.fn(), writePreferredHouseholdId: vi.fn(),
  clearPreferredHouseholdId: vi.fn(),
}))
vi.mock('../household/household.service', () => services)
vi.mock('../auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'user-a' }, authLoading: false }),
}))

let context: HouseholdContextValue
function Probe() {
  const value = useActiveHousehold()
  useLayoutEffect(() => { context = value })
  return null
}
const memberships: MembershipWithHousehold[] = ['house-a', 'house-b'].map(id => ({
  membershipId: `membership-${id}`, householdId: id, userId: 'user-a',
  role: 'owner', joinedAt: '2026-12-01', household: { id, name: id },
}))

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

async function ready() {
  render(<HouseholdProvider><Probe /></HouseholdProvider>)
  await waitFor(() => expect(context.status).toBe('ready'))
}

beforeEach(() => {
  vi.resetAllMocks()
  services.fetchMyMemberships.mockResolvedValue(memberships)
  services.fetchHousehold.mockImplementation(async (id: string) => ({ id, name: id }))
  services.fetchHouseholdMembers.mockImplementation(async (id: string) => [{
    membershipId: `membership-${id}`, householdId: id, userId: 'user-a',
    role: 'owner', fullName: 'Test member',
  }])
})
afterEach(cleanup)

describe('Structured household refresh contract (mocked services)', () => {
  it.each(['NETWORK_ERROR', 'NOT_AUTHORISED'] as const)(
    'clears the previous scope when switch activation fails with %s', async code => {
      await ready()
      expect(context.activeHouseholdId).toBe('house-a')
      const error = householdError(code)
      services.fetchHousehold.mockRejectedValueOnce(error)
      await act(async () => { expect(await context.switchHousehold('house-b')).toBe(false) })
      expect(context.status).toBe(code === 'NOT_AUTHORISED' ? 'invalidated' : 'error')
      expect(context.error).toEqual(error)
      expect(context.activeHouseholdId).toBeNull()
      expect(context.activeHousehold).toBeNull()
      expect(context.members).toBeNull()
      expect(context.memberships).toEqual([])
      expect(context.currentMembership).toBeNull()
      expect(context.role).toBeNull()
    },
  )

  it('returns success after memberships and members are validated', async () => {
    await ready()
    await act(async () => {
      expect(await context.refreshMemberships()).toEqual({ ok: true })
    })
    expect(context.status).toBe('ready')
    await act(async () => {
      expect(await context.refreshMembers()).toEqual({ ok: true })
    })
    expect(context.activeHouseholdId).toBe('house-a')
  })

  it('returns a classified failure and clears validated scope', async () => {
    await ready()
    const error = householdError('NETWORK_ERROR')
    services.fetchMyMemberships.mockRejectedValueOnce(error)
    await act(async () => {
      expect(await context.refreshMemberships()).toEqual({ ok: false, reason: 'failed', error })
    })
    expect(context.status).toBe('error')
    expect(context.activeHouseholdId).toBeNull()
    expect(context.members).toBeNull()
    expect(context.error).toEqual(error)
  })

  it('returns superseded for an older refresh without overwriting the newer result', async () => {
    await ready()
    const old = deferred<MembershipWithHousehold[]>()
    services.fetchMyMemberships.mockReturnValueOnce(old.promise)
    let pending!: Promise<HouseholdRefreshResult>
    act(() => { pending = context.refreshMemberships() })
    await act(async () => { expect(await context.refreshMembers()).toEqual({ ok: true }) })
    await act(async () => {
      old.resolve([])
      expect(await pending).toEqual({ ok: false, reason: 'superseded' })
    })
    expect(context.status).toBe('ready')
    expect(context.activeHouseholdId).toBe('house-a')
  })

  it('does not restore an old refresh after a newer household selection', async () => {
    await ready()
    const old = deferred<MembershipWithHousehold[]>()
    services.fetchMyMemberships.mockReturnValueOnce(old.promise)
    let pending!: Promise<HouseholdRefreshResult>
    act(() => { pending = context.refreshMemberships() })
    await act(async () => { expect(await context.switchHousehold('house-b')).toBe(true) })
    await act(async () => {
      old.resolve(memberships)
      expect(await pending).toEqual({ ok: false, reason: 'superseded' })
    })
    expect(context.status).toBe('ready')
    expect(context.activeHouseholdId).toBe('house-b')
    expect(services.writePreferredHouseholdId).toHaveBeenLastCalledWith('user-a', 'house-b')
  })

  it('ignores a stale refresh failure after a newer selection', async () => {
    await ready()
    const old = deferred<MembershipWithHousehold[]>()
    services.fetchMyMemberships.mockReturnValueOnce(old.promise.then(() => {
      throw householdError('NETWORK_ERROR')
    }))
    let pending!: Promise<HouseholdRefreshResult>
    act(() => { pending = context.refreshMemberships() })
    await act(async () => { expect(await context.switchHousehold('house-b')).toBe(true) })
    await act(async () => {
      old.resolve([])
      expect(await pending).toEqual({ ok: false, reason: 'superseded' })
    })
    expect(context.activeHouseholdId).toBe('house-b')
    expect(context.error).toBeNull()
  })
})
