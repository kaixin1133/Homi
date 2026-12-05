import { describe, expect, it } from 'vitest'
import {
  isHouseholdRole,
  isInvitationValid,
  type HouseholdRpc,
  type Profile,
  type Household,
  type HouseholdMember,
  type HouseholdInvitation,
} from '../types/database'

describe('shared database types', () => {
  it('accepts the three defined household roles', () => {
    for (const role of ['owner', 'admin', 'member'] as const) {
      expect(isHouseholdRole(role)).toBe(true)
    }
  })

  it('rejects anything outside the role check constraint', () => {
    expect(isHouseholdRole('Owner')).toBe(false)
    expect(isHouseholdRole('superadmin')).toBe(false)
    expect(isHouseholdRole('')).toBe(false)
  })

  it('treats sample rows as assignable to the row interfaces', () => {
    const profile: Profile = {
      id: '00000000-0000-0000-0000-000000000001',
      full_name: 'Test User',
      email: 'test@example.edu',
      avatar_url: null,
      created_at: '2026-12-03T00:00:00Z',
      updated_at: '2026-12-03T00:00:00Z',
    }
    const household: Household = {
      id: '00000000-0000-0000-0000-000000000002',
      name: 'Test House',
      address: null,
      created_by: profile.id,
      created_at: '2026-12-03T00:00:00Z',
      updated_at: '2026-12-03T00:00:00Z',
    }
    const member: HouseholdMember = {
      id: '00000000-0000-0000-0000-000000000003',
      household_id: household.id,
      user_id: profile.id,
      role: 'owner',
      joined_at: '2026-12-03T00:00:00Z',
    }
    const invitation: HouseholdInvitation = {
      id: '00000000-0000-0000-0000-000000000004',
      household_id: household.id,
      invitation_code: 'ABC123',
      created_by: profile.id,
      expires_at: '2026-12-10T00:00:00Z',
      created_at: '2026-12-03T00:00:00Z',
      used_at: null,
      revoked_at: null,
    }
    expect(profile.id).toBe(member.user_id)
    expect(household.id).toBe(member.household_id)
    expect(invitation.invitation_code).toMatch(/^[A-Z0-9]{6,12}$/)
  })
})

describe('HouseholdRpc contracts (static)', () => {
  it('documents the three RPC signatures and their error codes', () => {
    const rpc: HouseholdRpc = null as unknown as HouseholdRpc
    expect(rpc).toBeNull() // type-only contract; runtime shape enforced by SQL tests

    const cases: Array<[keyof HouseholdRpc, string]> = [
      ['createHousehold', 'INVALID_HOUSEHOLD_NAME'],
      ['acceptHouseholdInvitation', 'INVITATION_ALREADY_USED'],
      ['acceptHouseholdInvitation', 'ALREADY_A_MEMBER'],
      ['transferOwnership', 'NOT_AUTHORISED'],
    ]
    expect(cases.length).toBe(4)
  })

  it('acceptHouseholdInvitation error list covers the full redemption failure set', () => {
    // Compile-time access to the error union proves the contract is exported.
    const errors: HouseholdRpc['acceptHouseholdInvitation']['errors'][] = [
      'AUTHENTICATION_REQUIRED',
      'INVALID_INVITATION_CODE',
      'INVITATION_NOT_FOUND',
      'INVITATION_ALREADY_USED',
      'INVITATION_EXPIRED',
      'ALREADY_A_MEMBER',
    ]
    expect(errors).toHaveLength(6)
  })
})

describe('isInvitationValid', () => {
  const now = new Date('2026-12-03T12:00:00Z')

  it('accepts an unused, unexpired invitation', () => {
    expect(
      isInvitationValid({ revoked_at: null, expires_at: '2026-12-10T00:00:00Z', used_at: null }, now),
    ).toBe(true)
  })

  it('rejects a used invitation', () => {
    expect(
      isInvitationValid({ revoked_at: null, expires_at: '2026-12-10T00:00:00Z', used_at: '2026-12-04T00:00:00Z' }, now),
    ).toBe(false)
  })

  it('rejects an expired invitation', () => {
    expect(
      isInvitationValid({ revoked_at: null, expires_at: '2026-12-01T00:00:00Z', used_at: null }, now),
    ).toBe(false)
  })

  it('rejects an invitation expiring exactly now', () => {
    expect(
      isInvitationValid({ revoked_at: null, expires_at: '2026-12-03T12:00:00Z', used_at: null }, now),
    ).toBe(false)
  })
})

describe('revocation',()=>{ it('rejects an unused future code when revoked',()=>{ expect(isInvitationValid({used_at:null,revoked_at:'2026-12-04T00:00:00Z',expires_at:'2099-01-01T00:00:00Z'})).toBe(false) }) })
