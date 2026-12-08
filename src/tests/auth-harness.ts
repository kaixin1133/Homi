import { vi } from 'vitest'

/**
 * Mocked-Supabase test harness (Prompt 03).
 *
 * ALL tests using this harness run against a MOCKED Supabase client — they
 * verify provider/UI wiring, state transitions and error mapping only, and
 * prove nothing about the live backend. Live authentication is verified
 * separately by the manual real-session browser test plan.
 *
 * The mock replaces the module-level client returned by getSupabase() so the
 * singleton in src/services/supabase.ts is never constructed with real
 * credentials in tests.
 */

export interface MockAuthUser {
  id: string
  email: string
  email_confirmed_at?: string | null
}

export interface MockProfile {
  id: string
  full_name: string
  avatar_url: string | null
  created_at: string
  updated_at: string
}

export interface MockMembership {
  id: string
  household_id: string
  user_id: string
  role: 'owner' | 'admin' | 'member'
  joined_at: string
}

export interface MockHousehold {
  id: string
  name: string
}

export interface MockInvitation {
  id: string
  household_id: string
  invitation_code: string
  created_by: string
  expires_at: string
  created_at: string
  used_at: string | null
  revoked_at: string | null
}

type AuthListener = (event: string, session: { user: MockAuthUser | null } | null) => void

export function createMockSupabase(options: { configured?: boolean } = {}) {
  const configured = options.configured ?? true
  const listeners: AuthListener[] = []
  let currentUser: MockAuthUser | null = null
  let profiles: MockProfile[] = []
  let memberships: MockMembership[] = []
  let households: MockHousehold[] = []
  let invitations: MockInvitation[] = []
  let householdCounter = 0

  const emit = (event: string) => {
    for (const listener of [...listeners]) listener(event, currentUser ? { user: currentUser } : null)
  }

  const mock = {
    configured,
    auth: {
      getSession: vi.fn(async () => ({ data: { session: currentUser ? { user: currentUser } : null }, error: null })),
      getUser: vi.fn(async () => ({ data: { user: currentUser }, error: currentUser ? null : { message: 'Auth session missing!' } })),
      signUp: vi.fn(async ({ email, password }: { email: string; password: string }): Promise<{
        data: { user: MockAuthUser | null; session: { user: MockAuthUser } | null }
        error: { message: string } | null
      }> => {
        if (password.length < 8) return { data: { user: null, session: null }, error: { message: 'Password should be at least 8 characters' } }
        if (email.endsWith('@taken.dev')) return { data: { user: null, session: null }, error: { message: 'User already registered' } }
        // Confirmation-required signup: user row, no session.
        currentUser = { id: `user-${email.split('@')[0]}`, email, email_confirmed_at: null }
        return { data: { user: currentUser, session: null }, error: null }
      }),
      signInWithPassword: vi.fn(async ({ email, password }: { email: string; password: string }) => {
        if (password === 'WrongPass1') return { data: { user: null, session: null }, error: { message: 'Invalid login credentials' } }
        if (email.endsWith('@unconfirmed.dev')) return { data: { user: null, session: null }, error: { message: 'Email not confirmed' } }
        currentUser = { id: `user-${email.split('@')[0]}`, email, email_confirmed_at: new Date().toISOString() }
        const session = { user: currentUser }
        emit('SIGNED_IN')
        return { data: { user: currentUser, session }, error: null }
      }),
      signOut: vi.fn(async (): Promise<{ error: { message: string } | null }> => {
        currentUser = null
        emit('SIGNED_OUT')
        return { error: null }
      }),
      onAuthStateChange: vi.fn((listener: AuthListener) => {
        listeners.push(listener)
        return { data: { subscription: { unsubscribe: vi.fn(() => {
          const idx = listeners.indexOf(listener)
          if (idx >= 0) listeners.splice(idx, 1)
        }) } } }
      }),
    },
    from: vi.fn((table: string) => {
      if (table === 'public_profiles') {
        return {
          select: vi.fn(() => {
            const eqChain = {
              eq: vi.fn(() => ({
                maybeSingle: vi.fn(async () => {
                  if (!currentUser) return { data: null, error: { message: 'row-level security' } }
                  const row = profiles.find((p) => p.id === currentUser!.id)
                  return { data: row ?? null, error: null }
                }),
              })),
            }
            const inChain = {
              // Batched display-field lookup for member lists.
              in: vi.fn((_col: string, values: string[]) => Promise.resolve({
                data: profiles.filter((p) => values.includes(p.id)).map((p) => ({ id: p.id, full_name: p.full_name, avatar_url: p.avatar_url })),
                error: null,
              })),
            }
            return { ...eqChain, ...inChain }
          }),
        }
      }
      if (table === 'household_members') {
        return {
          select: vi.fn(() => ({
            // The service awaits this chain directly (no maybeSingle for lists);
            // awaiting a plain object works, so no promise wrapper is needed.
            eq: vi.fn((col: string, value: string) => {
              if (col === 'user_id') {                return {
                  data: memberships
                    .filter((m) => m.user_id === value)
                    .map((m) => ({ ...m, households: households.find((h) => h.id === m.household_id) ?? null })),
                  error: null,
                }
              }
              // Members of a household (RLS: only when the caller is a member
              // of that household).
              if (col === 'household_id') {
                const isMember = memberships.some((m) => m.user_id === currentUser?.id && m.household_id === value)
                return {
                  data: isMember
                    ? memberships.filter((m) => m.household_id === value).map((m) => ({ ...m }))
                    : [],
                  error: null,
                }
              }
              return { data: [], error: null }
            }),
          })),
        }
      }
      if (table === 'households') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn((_col: string, value: string) => ({
              maybeSingle: vi.fn(async () => {
                const row = households.find((h) => h.id === value)
                return { data: row ?? null, error: null }
              }),
            })),
          })),
        }
      }
      if (table === 'household_invitations') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn((_col: string, value: string) => ({
              order: vi.fn(() => Promise.resolve((() => {
                // RLS: only admins/owners of the household see rows.
                const isAdmin = memberships.some(
                  (m) => m.user_id === currentUser?.id && m.household_id === value && (m.role === 'owner' || m.role === 'admin'),
                )
                const rows = isAdmin ? invitations.filter((i) => i.household_id === value) : []
                return { data: rows, error: null }
              })())),
            })),
          })),
        }
      }
      throw new Error(`Unexpected table in mock: ${table}`)
    }),
    rpc: vi.fn(async (fn: string, args: Record<string, unknown> = {}) => {
      if (!currentUser) {
        if (fn === 'create_household' || fn === 'accept_household_invitation' || fn === 'create_household_invitation' || fn === 'revoke_household_invitation' || fn === 'manage_household_member' || fn === 'transfer_ownership') {
          return { data: null, error: { message: 'AUTHENTICATION_REQUIRED' } }
        }
      }
      if (fn === 'create_household') {
        const name = String(args.p_household_name ?? '')
        if (name.trim().length < 1 || name.trim().length > 120) return { data: null, error: { message: 'INVALID_HOUSEHOLD_NAME' } }
        householdCounter += 1
        const hid = `hh-${householdCounter}`
        households.push({ id: hid, name })
        memberships.push({ id: `mem-${hid}-owner`, household_id: hid, user_id: currentUser!.id, role: 'owner', joined_at: new Date().toISOString() })
        return { data: hid, error: null }
      }
      if (fn === 'accept_household_invitation') {
        const code = String(args.p_invitation_code ?? '').trim().toUpperCase()
        if (!/^[A-Z0-9]{6,12}$/.test(code)) return { data: null, error: { message: 'INVALID_INVITATION_CODE' } }
        const inv = invitations.find((i) => i.invitation_code === code)
        if (!inv) return { data: null, error: { message: 'INVITATION_NOT_FOUND' } }
        if (inv.used_at) return { data: null, error: { message: 'INVITATION_ALREADY_USED' } }
        if (inv.revoked_at) return { data: null, error: { message: 'INVITATION_REVOKED' } }
        if (new Date(inv.expires_at) <= new Date()) return { data: null, error: { message: 'INVITATION_EXPIRED' } }
        if (memberships.some((m) => m.household_id === inv.household_id && m.user_id === currentUser!.id)) {
          return { data: null, error: { message: 'ALREADY_A_MEMBER' } }
        }
        memberships.push({ id: `mem-${inv.household_id}-${currentUser!.id}`, household_id: inv.household_id, user_id: currentUser!.id, role: 'member', joined_at: new Date().toISOString() })
        inv.used_at = new Date().toISOString()
        return { data: inv.household_id, error: null }
      }
      if (fn === 'create_household_invitation') {
        const hid = String(args.p_household_id ?? '')
        const isAdmin = memberships.some((m) => m.user_id === currentUser?.id && m.household_id === hid && (m.role === 'owner' || m.role === 'admin'))
        if (!isAdmin) return { data: null, error: { message: 'NOT_AUTHORISED' } }
        const code = Array.from({ length: 12 }, () => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[Math.floor(Math.random() * 32)]).join('')
        invitations.push({
          id: `inv-${hid}-${invitations.length + 1}`,
          household_id: hid,
          invitation_code: code,
          created_by: currentUser!.id,
          expires_at: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
          created_at: new Date().toISOString(),
          used_at: null,
          revoked_at: null,
        })
        return { data: code, error: null }
      }
      if (fn === 'revoke_household_invitation') {
        const iid = String(args.p_invitation_id ?? '')
        const inv = invitations.find((i) => i.id === iid)
        const isAdmin = inv && memberships.some((m) => m.user_id === currentUser?.id && m.household_id === inv.household_id && (m.role === 'owner' || m.role === 'admin'))
        if (!inv || !isAdmin) return { data: null, error: { message: 'NOT_AUTHORISED' } }
        inv.revoked_at = inv.revoked_at ?? new Date().toISOString()
        return { data: null, error: null }
      }
      if (fn === 'manage_household_member') {
        // Mirrors migration 00007: p_role XOR p_remove; target owner is
        // protected (LAST_OWNER); admin/owner for other targets, ANY member
        // may remove their own membership.
        const membershipId = String(args.p_membership_id ?? '')
        const role = args.p_role as string | null
        const remove = args.p_remove as boolean | null
        if (remove === null || (!remove && (role === null || (role !== 'admin' && role !== 'member'))) || (remove === true && role !== null)) {
          return { data: null, error: { message: 'INVALID_MEMBER_OPERATION' } }
        }
        const target = memberships.find((m) => m.id === membershipId)
        if (!target) return { data: null, error: { message: 'MEMBER_NOT_FOUND' } }
        if (target.role === 'owner') return { data: null, error: { message: 'LAST_OWNER' } }
        const caller = memberships.find((m) => m.user_id === currentUser!.id && m.household_id === target.household_id)
        const isCallerAdmin = caller?.role === 'owner' || caller?.role === 'admin'
        if (!isCallerAdmin && !(remove && target.user_id === currentUser!.id)) {
          return { data: null, error: { message: 'NOT_AUTHORISED' } }
        }
        if (remove) {
          memberships.splice(memberships.indexOf(target), 1)
          return { data: null, error: null }
        }
        target.role = role as 'admin' | 'member'
        return { data: null, error: null }
      }
      if (fn === 'transfer_ownership') {
        // Mirrors migration 00007: caller must be the owner; the new owner
        // must already be a member; the previous owner becomes an admin.
        const hid = String(args.p_household_id ?? '')
        const newOwnerUserId = String(args.p_new_owner_user_id ?? '')
        const caller = memberships.find((m) => m.user_id === currentUser!.id && m.household_id === hid)
        if (!caller || caller.role !== 'owner') return { data: null, error: { message: 'NOT_AUTHORISED' } }
        const target = memberships.find((m) => m.household_id === hid && m.user_id === newOwnerUserId)
        if (!target) return { data: null, error: { message: 'TARGET_NOT_A_MEMBER' } }
        if (newOwnerUserId === currentUser!.id) return { data: null, error: null }
        caller.role = 'admin'
        target.role = 'owner'
        return { data: null, error: null }
      }
      if (fn === 'household_resource_snapshot') {
        // Mirrors migration 00031's read RPC: members of the household get an
        // empty valid snapshot; anyone else is rejected. Enough for navigation
        // tests — the dedicated household-resources tests mock the service.
        const hid = String(args.p_household_id ?? '')
        const isMember = memberships.some((m) => m.user_id === currentUser?.id && m.household_id === hid)
        if (!currentUser || !isMember) return { data: null, error: { message: 'NOT_AUTHORISED' } }
        const empty = {
          items: [], requests: [], issues: [], activity: [], lists: [],
          shopping: [], facilities: [], bookings: [], rules: [], revisions: [], acknowledgements: [],
        }
        return { data: empty, error: null }
      }
      throw new Error(`Unexpected rpc in mock: ${fn}`)
    }),
    // Test-only control surface:
    __setUser: (user: MockAuthUser | null) => { currentUser = user },
    __setProfiles: (rows: MockProfile[]) => { profiles = rows },
    __setMemberships: (rows: MockMembership[]) => { memberships = rows },
    __setHouseholds: (rows: MockHousehold[]) => { households = rows },
    __setInvitations: (rows: MockInvitation[]) => { invitations = rows },
    __getUser: () => currentUser,
    __emit: emit,
  }
  return mock
}

export type MockSupabase = ReturnType<typeof createMockSupabase>

/**
 * Installs the mock as the getSupabase() singleton for one test. Call
 * `vi.resetModules()` and re-import modules under test afterwards. The
 * specifier is resolved relative to THIS file (src/tests/), matching
 * vi.doMock resolution semantics.
 */
export async function withMockedSupabase(mock: MockSupabase) {
  vi.doMock('../services/supabase', () => ({
    getSupabase: () => (mock.configured ? (mock as never) : null),
    isSupabaseConfigured: mock.configured,
    SUPABASE_CONFIG_ERROR: 'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file — see .env.example.',
  }))
}
