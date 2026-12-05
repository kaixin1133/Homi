import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * MOCKED-Supabase tests: household service functions are exercised against
 * the mock client (see auth-harness.ts). They verify query filters, RPC
 * names/arguments and error mapping — nothing about the live database.
 */
import { createMockSupabase, withMockedSupabase, type MockSupabase } from './auth-harness'

let mock: MockSupabase
let household: typeof import('../household/household.service')

beforeEach(async () => {
  vi.resetModules()
  mock = createMockSupabase()
  await withMockedSupabase(mock)
  household = await import('../household/household.service')
})

afterEach(() => {
  vi.doUnmock('../services/supabase')
  vi.restoreAllMocks()
})

const USER = { id: 'user-alice', email: 'alice@example.edu', email_confirmed_at: '2026-12-01' }

describe('household.service (mocked Supabase)', () => {
  describe('fetchMyMemberships', () => {
    it('queries household_members filtered by user_id', async () => {
      mock.__setUser(USER)
      mock.__setHouseholds([{ id: 'hh-1', name: 'Rumah A' }])
      mock.__setMemberships([{
        id: 'mem-1', household_id: 'hh-1', user_id: 'user-alice', role: 'owner', joined_at: '2026-12-01T00:00:00Z',
      }])
      const rows = await household.fetchMyMemberships('user-alice')
      expect(mock.from).toHaveBeenCalledWith('household_members')
      // The eq filter used the auth user id, not a membership id.
      expect(rows).toEqual([{
        membershipId: 'mem-1',
        householdId: 'hh-1',
        userId: 'user-alice',
        role: 'owner',
        joinedAt: '2026-12-01T00:00:00Z',
        household: { id: 'hh-1', name: 'Rumah A' },
      }])
    })

    it('returns an empty array (not an error) for zero memberships', async () => {
      mock.__setUser(USER)
      const rows = await household.fetchMyMemberships('user-alice')
      expect(rows).toEqual([])
    })

    it('handles users with multiple households', async () => {
      mock.__setUser(USER)
      mock.__setHouseholds([{ id: 'hh-1', name: 'A' }, { id: 'hh-2', name: 'B' }])
      mock.__setMemberships([
        { id: 'mem-1', household_id: 'hh-1', user_id: 'user-alice', role: 'owner', joined_at: '2026-12-01T00:00:00Z' },
        { id: 'mem-2', household_id: 'hh-2', user_id: 'user-alice', role: 'member', joined_at: '2026-12-02T00:00:00Z' },
      ])
      const rows = await household.fetchMyMemberships('user-alice')
      expect(rows).toHaveLength(2)
      expect(rows.map((r) => r.membershipId).sort()).toEqual(['mem-1', 'mem-2'])
    })

    it('classifies transport/permission errors as QUERY_FAILED-style errors', async () => {
      mock.__setUser(USER)
      // Real client returns { data, error } — model that, not a sync throw.
      mock.from = vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({ data: null, error: { message: 'Failed to fetch' } })),
        })),
      })) as never
      await expect(household.fetchMyMemberships('user-alice')).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
    })
  })

  describe('createHousehold', () => {
    it('calls the create_household RPC with a normalised name', async () => {
      mock.__setUser(USER)
      const id = await household.createHousehold({ name: '  Rumah   Damai  ' })
      expect(mock.rpc).toHaveBeenCalledWith('create_household', { p_household_name: 'Rumah Damai' })
      expect(id).toBeTypeOf('string')
    })

    it('rejects an invalid name client-side before any RPC', async () => {
      mock.__setUser(USER)
      await expect(household.createHousehold({ name: '   ' })).rejects.toMatchObject({ code: 'INVALID_HOUSEHOLD_NAME' })
      expect(mock.rpc).not.toHaveBeenCalled()
    })

    it('maps RPC failures to the contract error', async () => {
      mock.__setUser(USER)
      mock.rpc.mockResolvedValueOnce({ data: null, error: { message: 'INVALID_HOUSEHOLD_NAME' } })
      await expect(household.createHousehold({ name: 'Anything' })).rejects.toMatchObject({ code: 'INVALID_HOUSEHOLD_NAME' })
    })

    it('throws CONFIG_MISSING when Supabase is not configured', async () => {
      vi.resetModules()
      const unconfigured = createMockSupabase({ configured: false })
      await withMockedSupabase(unconfigured)
      const svc = await import('../household/household.service')
      await expect(svc.createHousehold({ name: 'Rumah' })).rejects.toMatchObject({ code: 'CONFIG_MISSING' })
      vi.doUnmock('../services/supabase')
    })

    it('rejects unauthenticated callers', async () => {
      mock.__setUser(null)
      await expect(household.createHousehold({ name: 'Rumah' })).rejects.toMatchObject({ code: 'AUTHENTICATION_REQUIRED' })
    })
  })

  describe('joinHouseholdByInvitation', () => {
    it('normalises the code and calls accept_household_invitation', async () => {
      mock.__setUser(USER)
      mock.__setHouseholds([{ id: 'hh-1', name: 'A' }])
      mock.__setInvitations([{
        id: 'inv-1', household_id: 'hh-1', invitation_code: 'ABCDE234', created_by: 'other',
        expires_at: new Date(Date.now() + 3600_000).toISOString(), created_at: '2026-12-01T00:00:00Z',
        used_at: null, revoked_at: null,
      }])
      const hid = await household.joinHouseholdByInvitation({ invitationCode: ' abcde234 ' })
      expect(mock.rpc).toHaveBeenCalledWith('accept_household_invitation', { p_invitation_code: 'ABCDE234' })
      expect(hid).toBe('hh-1')
    })

    it('rejects an invalid format client-side', async () => {
      mock.__setUser(USER)
      await expect(household.joinHouseholdByInvitation({ invitationCode: 'short' })).rejects.toMatchObject({ code: 'INVALID_INVITATION_CODE' })
      expect(mock.rpc).not.toHaveBeenCalled()
    })

    it.each([
      ['INVITATION_NOT_FOUND', 'not-found code'],
      ['INVITATION_ALREADY_USED', 'used code'],
      ['INVITATION_EXPIRED', 'expired code'],
      ['INVITATION_REVOKED', 'revoked code'],
      ['ALREADY_A_MEMBER', 'membership exists'],
      ['AUTHENTICATION_REQUIRED', 'signed out'],
    ])('maps the %s RPC error', async (code) => {
      if (code === 'AUTHENTICATION_REQUIRED') mock.__setUser(null)
      else {
        mock.__setUser(USER)
        mock.rpc.mockResolvedValueOnce({ data: null, error: { message: code } })
      }
      await expect(household.joinHouseholdByInvitation({ invitationCode: 'ABCDE234' })).rejects.toMatchObject({ code })
    })

    it('maps a network failure', async () => {
      mock.__setUser(USER)
      mock.rpc.mockResolvedValueOnce({ data: null, error: { message: 'Failed to fetch' } })
      await expect(household.joinHouseholdByInvitation({ invitationCode: 'ABCDE234' })).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
    })
  })

  describe('invitations', () => {
    it('fetchInvitations queries by household_id', async () => {
      mock.__setUser({ ...USER, id: 'user-admin' })
      mock.__setHouseholds([{ id: 'hh-1', name: 'A' }])
      mock.__setMemberships([{ id: 'mem-1', household_id: 'hh-1', user_id: 'user-admin', role: 'admin', joined_at: '2026-12-01T00:00:00Z' }])
      mock.__setInvitations([{
        id: 'inv-1', household_id: 'hh-1', invitation_code: 'ABCDE234', created_by: 'user-admin',
        expires_at: new Date(Date.now() + 3600_000).toISOString(), created_at: '2026-12-01T00:00:00Z',
        used_at: null, revoked_at: null,
      }])
      const rows = await household.fetchInvitations('hh-1')
      expect(mock.from).toHaveBeenCalledWith('household_invitations')
      expect(rows).toHaveLength(1)
      expect(rows[0].invitation_code).toBe('ABCDE234')
    })

    it('returns an empty list for ordinary members (RLS simulation)', async () => {
      mock.__setUser(USER)
      mock.__setMemberships([{ id: 'mem-1', household_id: 'hh-1', user_id: 'user-alice', role: 'member', joined_at: '2026-12-01T00:00:00Z' }])
      const rows = await household.fetchInvitations('hh-1')
      expect(rows).toEqual([])
    })

    it('createInvitation calls the RPC and returns the code', async () => {
      mock.__setUser(USER)
      mock.__setMemberships([{ id: 'mem-1', household_id: 'hh-1', user_id: 'user-alice', role: 'owner', joined_at: '2026-12-01T00:00:00Z' }])
      const code = await household.createInvitation({ householdId: 'hh-1' })
      expect(mock.rpc).toHaveBeenCalledWith('create_household_invitation', { p_household_id: 'hh-1' })
      expect(code).toMatch(/^[A-Z2-7]{12}$/)
    })

    it('createInvitation passes an explicit expiry interval', async () => {
      mock.__setUser(USER)
      mock.__setMemberships([{ id: 'mem-1', household_id: 'hh-1', user_id: 'user-alice', role: 'owner', joined_at: '2026-12-01T00:00:00Z' }])
      await household.createInvitation({ householdId: 'hh-1', expiresInterval: '1 day' })
      expect(mock.rpc).toHaveBeenCalledWith('create_household_invitation', { p_household_id: 'hh-1', p_expires_interval: '1 day' })
    })

    it('createInvitation maps NOT_AUTHORISED for ordinary members', async () => {
      mock.__setUser(USER)
      mock.__setMemberships([{ id: 'mem-1', household_id: 'hh-1', user_id: 'user-alice', role: 'member', joined_at: '2026-12-01T00:00:00Z' }])
      await expect(household.createInvitation({ householdId: 'hh-1' })).rejects.toMatchObject({ code: 'NOT_AUTHORISED' })
    })

    it('revokeInvitation calls the RPC with the invitation id', async () => {
      mock.__setUser(USER)
      mock.__setHouseholds([{ id: 'hh-1', name: 'A' }])
      mock.__setMemberships([{ id: 'mem-1', household_id: 'hh-1', user_id: 'user-alice', role: 'owner', joined_at: '2026-12-01T00:00:00Z' }])
      mock.__setInvitations([{
        id: 'inv-1', household_id: 'hh-1', invitation_code: 'ABCDE234', created_by: 'user-alice',
        expires_at: new Date(Date.now() + 3600_000).toISOString(), created_at: '2026-12-01T00:00:00Z',
        used_at: null, revoked_at: null,
      }])
      await household.revokeInvitation({ invitationId: 'inv-1' })
      expect(mock.rpc).toHaveBeenCalledWith('revoke_household_invitation', { p_invitation_id: 'inv-1' })
    })

    it('revokeInvitation maps permission failures', async () => {
      mock.__setUser(USER)
      mock.rpc.mockResolvedValueOnce({ data: null, error: { message: 'NOT_AUTHORISED' } })
      await expect(household.revokeInvitation({ invitationId: 'inv-x' })).rejects.toMatchObject({ code: 'NOT_AUTHORISED' })
    })
  })

  describe('fetchHousehold', () => {
    it('returns the household record for members', async () => {
      mock.__setUser(USER)
      mock.__setHouseholds([{ id: 'hh-1', name: 'Rumah A' }])
      const hh = await household.fetchHousehold('hh-1')
      expect(hh).toEqual({ id: 'hh-1', name: 'Rumah A' })
    })

    it('throws NOT_AUTHORISED when the row is not visible', async () => {
      mock.__setUser(USER)
      await expect(household.fetchHousehold('hh-unknown')).rejects.toMatchObject({ code: 'NOT_AUTHORISED' })
    })
  })
})
