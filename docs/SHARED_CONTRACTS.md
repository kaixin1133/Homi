# Shared contracts

Status: database interfaces are implemented and live-validated (see [the final evidence summary](LIVE_SUPABASE_VALIDATION_SUMMARY.md)). **Authentication is implemented at the automation level (Prompt 03; live login confirmed by Developer 01)**. **Household setup and invitation management are implemented (Prompt 04)** through the service layer below. **The active-household provider and shared member context are implemented (Prompt 05)** — see the HouseholdProvider contract below. Live browser verification of Prompts 04–05 is pending. Reuse `getSupabase()` and its null/configuration handling.

## Active-household provider contract for feature developers (implemented, Prompt 05)

- Provider: `src/household/HouseholdProvider.tsx`, mounted in `src/main.tsx` below `<AuthProvider>` and above the router.
- Hook: `import { useActiveHousehold } from '../household'` (throws outside the provider).
- Import path for everything: `src/household` (barrel) — provider, hook, services, types, error guards.

Context fields (`HouseholdContextValue`):

- `memberships: MembershipWithHousehold[]` — all of the current user's memberships (`membershipId` = household_members.id, `userId` = auth user id, `role`, `householdId`, `household.name`, `joinedAt`).
- `activeHousehold: { id, name } | null` and `activeHouseholdId: string | null` — the VALIDATED active household; non-null only when `status === 'ready'`. Never a guess: selection is validated against fresh memberships before it is exposed.
- `currentMembership: MembershipWithHousehold | null` — the current user's own membership row in the ACTIVE household; non-null only when ready.
- `members: SharedHouseholdMember[] | null` — the active household's member list with safe display fields from `public_profiles` (fullName placeholder 'homi. member' when a profile row is missing; identity is never misattributed). `membershipId`/`userId` stay distinct.
- `role: HouseholdRole | null` — derived from the actual membership record of the current user in the active household; non-null only when ready.
- `status: HouseholdStatus` — explicit discriminator: `'auth-loading' | 'unauthenticated' | 'loading' | 'error' | 'empty' | 'household-loading' | 'ready' | 'invalidated'`. A retrieval FAILURE is `error` — never treated as `empty` (zero memberships). `invalidated` means the previously active household is no longer authorised; memberships refresh.
- `loading: boolean` — true while `auth-loading`/`loading`/`household-loading`.
- `error: HouseholdError | null` — classified retrieval failure.
- `switchHousehold(householdId: string): Promise<boolean>` — validates the id against the user's memberships (refreshing them if unknown); true only after the household + member list loaded. A FAILED switch (load or revalidation failure) CLEARS the active household and exposes the error — previously validated data is never restored after failed revalidation; recovery is via refreshMemberships()/retry. Unauthorised ids change nothing.
- `refreshMemberships(): Promise<void>` — re-fetches memberships; revalidates the active household; on membership loss reselects deterministically; only confirmed zero memberships lead to the empty state.
- `refreshMembers(): Promise<void>` — re-fetches the active household's member list; if the current user's own membership vanished, the provider transitions to `invalidated` and refreshes memberships.

Selection order (documented): explicit switch → stored preferred household UUID (persisted per-user under `homi:preferred-household:<userId>` as an UNTRUSTED hint, always revalidated) → deterministic fallback = smallest household id among memberships. Member lists, roles, invitation codes and tokens are never persisted. Sign-out clears household state and the stored preference.

Household state invalidation rules: identity change, sign-out, and household switch synchronously clear `activeHousehold*`/`members`; generation tokens discard late responses for previous identities/households (tested: late membership response after logout, late invitation response after switch, account switch without leakage).

### Route access model (Prompt 05, extended by Prompt 06)

- Authentication only: `/household/setup`, `/profile` (reachable even when household retrieval fails — logout/account functions stay available).
- Authentication + validated active household (`HouseholdRequiredRoute`): `/home` (functional Core dashboard since Prompt 06), `/finance`, `/chores`, `/household` (Developer 04's resource module), `/household/manage` (Core-owned household MEMBERSHIP administration, Prompt 06), `/household/invitations`.
- Role-specific UI (invitation management controls, member administration controls) is guidance derived from `memberships`/`role`; RPC/RLS stay authoritative.

### Feature-consumer example (compilable, no feature tables required)

```tsx
import { useAuth } from '../auth'
import { useActiveHousehold } from '../household'
import { LoadingIndicator, ErrorState, EmptyState } from '../components/ui'

export function ExampleFeaturePanel() {
  const { currentUser, authLoading } = useAuth()
  const { status, activeHouseholdId, members, role, switchHousehold, error } = useActiveHousehold()

  if (authLoading) return <LoadingIndicator />
  if (!currentUser) return null // route guard handles unauthenticated users

  // Wait for household readiness BEFORE any data access.
  if (status === 'loading' || status === 'household-loading' || status === 'auth-loading') {
    return <LoadingIndicator label="Preparing your household…" />
  }
  if (status === 'error' || status === 'invalidated') {
    return <ErrorState description={error?.message} />
  }
  if (status === 'empty' || !activeHouseholdId) {
    return <EmptyState title="No household" description="Join a household to use this feature." />
  }

  // Query ONLY with activeHouseholdId; gate on it; never store it yourself.
  return (
    <div>
      <p>Active household: {activeHouseholdId}</p>
      <p>Your role: {role}</p>
      {members?.map((m) => (
        // m.membershipId for membership administration RPCs;
        // m.userId only where the AUTH user id is meant.
        <p key={m.membershipId}>{m.fullName} ({m.role})</p>
      ))}
    </div>
  )
}
```

On household switch (`switchHousehold` resolves true), clear feature-local caches derived from the old `activeHouseholdId` before refetching; treat a changed `activeHouseholdId` as a full data reset.

## Household service contract for feature developers (implemented, Prompt 04)

Import from `../household` (or `src/household/index.ts`). All mutations run through the deployed SECURITY DEFINER RPCs; reads are RLS-gated. Services hold no React state — reusable directly by the future HouseholdProvider.

- `fetchMyMemberships(userId: string): Promise<MembershipWithHousehold[]>` — the caller's own rows from `household_members` (filter `user_id`, embedded household name). Empty array is valid (no households); errors throw a classified `HouseholdError`.
- `fetchHousehold(householdId: string): Promise<{ id, name }>` — a household record the caller is authorised to see; `NOT_AUTHORISED` when not visible.
- `createHousehold(input: { name: string }): Promise<string>` — `create_household` RPC; the database atomically inserts the caller's **owner** membership; returns the new household id.
- `joinHouseholdByInvitation(input: { invitationCode: string }): Promise<string>` — `accept_household_invitation` RPC (code normalised upper/trim, 6–12 alphanumeric); returns the joined household id.
- `fetchInvitations(householdId: string): Promise<HouseholdInvitationRecord[]>` — rows visible per RLS (admin/owner only; ordinary members get an empty list, not an error).
- `createInvitation(input: { householdId: string; expiresInterval?: string }): Promise<string>` — `create_household_invitation` RPC; returns the code once (only moment it is available in full to the caller).
- `revokeInvitation(input: { invitationId: string }): Promise<void>` — `revoke_household_invitation` RPC.
- `fetchHouseholdMembers(householdId: string): Promise<SharedHouseholdMember[]>` — **Prompt 05**: member rows from `household_members` (RLS: caller must be a member) plus display fields from `public_profiles` in ONE batched in-list query (no N+1, never `profiles.select('*')`, no email).
- `readPreferredHouseholdId(userId)` / `writePreferredHouseholdId(userId, householdId)` / `clearPreferredHouseholdId(userId)` — **Prompt 05**: untrusted per-user preference hints (UUID-validated on read; soft-fail on unavailable storage).
- **Prompt 06 member administration** (all through the two deployed SECURITY DEFINER RPCs — never direct `household_members` writes): `changeMemberRole(input: { membershipId, role: 'admin' | 'member' })` — `manage_household_member(p_membership_id, p_role, p_remove=false)`; `removeMember(input: { membershipId })` — `manage_household_member(p_membership_id, p_role=null, p_remove=true)` (admin/owner for others, ANY member for their own row, owner protected by LAST_OWNER); `transferOwnership(input: { householdId, newOwnerUserId })` — `transfer_ownership(p_household_id, p_new_owner_user_id)` (owner-only; takes the TARGET USER id, not a membership id; the previous owner becomes admin). New shared error codes: `INVALID_MEMBER_OPERATION`, `MEMBER_NOT_FOUND`, `LAST_OWNER`, `TARGET_NOT_A_MEMBER`, `INTEGRITY_OWNER_REQUIRED`.
- `isHouseholdServiceError(x)` / `classifyHouseholdError(x)` — error guards; `HouseholdError.code` values are exactly the deployed RPC error contract (e.g. `INVITATION_EXPIRED`, `ALREADY_A_MEMBER`, `NOT_AUTHORISED`), plus client-side `CONFIG_MISSING`/`NETWORK_ERROR`/`QUERY_FAILED`/`UNKNOWN`.
- Refresh behaviour: after any successful mutation, re-fetch memberships/invitations before navigating — never locally synthesise rows.
- `MembershipWithHousehold` carries **`membershipId` (household_members.id) and `userId` (auth user id) as distinct fields** — never interchange them.

## Auth contract for feature developers (implemented, Prompt 03)

- Provider: `src/auth/AuthProvider.tsx`, mounted once in `src/main.tsx` above the router.
- Hook: `import { useAuth } from '../auth'` (throws outside the provider).
- `currentUser`: `{ id: string; email: string | null; emailConfirmed: boolean } | null` — the server-verified Supabase auth user. **`currentUser.id` is the auth user id, equal to `profiles.id` and `household_members.user_id`.** It is NOT a membership id.
- `profile`: `PublicProfile | null` — safe columns from the `public_profiles` view (no email). Do not read `profiles` directly.
- `authLoading`: true during session bootstrap/profile loading — gate UI on it to avoid flashing.
- `error`: last classified auth action error (`{ code, message }`); raw provider errors are never exposed.
- `configMissing`: true when Supabase env is absent; render a configuration error, not a redirect loop.
- `signUp`/`signIn`/`signOut`/`refreshProfile`: async actions. Sign-out resets all provider state synchronously; the future Household provider must reset its own state on identity change (watch `currentUser.id` transitions or consume a generation event supplied then).
- Session persistence/token refresh is handled entirely by the shared Supabase client; never store tokens or passwords in app-managed storage.
- The household ids, membership ids, member lists and household roles come from `useActiveHousehold()` (see the provider contract above). Do not fabricate them.

## Developer handover notes (Prompt 05)

**Developer 02 — Finance:** use `useAuth().currentUser.id` (payer identity), `useActiveHousehold().activeHouseholdId` (household scoping for every query), `members` for participant selection (`membershipId` vs `userId` distinction as above), `role` for UI guidance (admin/owner affordances only — RLS/RPC remain authoritative). Clear finance caches when `activeHouseholdId` changes or `currentUser.id` changes; never fetch without a non-null `activeHouseholdId` (gate on `status === 'ready'`). Money: integer sen via `src/utils/currency.ts` — no floating-point arithmetic. Finance-specific tables/RPCs remain pending central schema approval (00010–00019 range reserved).

**Developer 03 — Chores:** `activeHouseholdId` scopes all chore queries; `members` provides assignee display names and identifiers (assign by `userId`; membership administration uses `membershipId`); `role` gates admin affordances; `switchHousehold` invalidates chore caches — key chore state by household id. Availability/contribution-point tables remain pending schema approval (00020–00029 reserved).

**Developer 04 — Household resources:** `activeHouseholdId` + `currentMembership` + `members`/`role` as above; shared items/issues must scope by `activeHouseholdId` and clear on household switch. Core owns household creation/joining/invitations/membership context (`/household/setup`, `/household/invitations`, `HouseholdSwitcher`) — resource features build on top, not beside them. Shared item/issue schemas await approval (00030–00039 reserved).

All three: consume `src/household` through the barrel only; do not redeclare row types; DEV previews stay isolated from these providers (they remain demo-adapter based until integration prompts).

UUID userId = auth.users.id = profiles.id = household_members.user_id. membershipId = household_members.id; never interchange these. Household RPC membership administration takes membershipId; ownership transfer takes userId.

### Dashboard feature-summary integration boundary (Prompt 06, for Developers 02/03/04)

The Core dashboard (`/home`, `src/pages/HomePage.tsx` + `src/dashboard/`) renders reusable `FeatureSummaryCard`s for Finance, Chores and Household resources. Today they display an honest pending-integration state — NO statistics are invented. When your module is approved and integrated, provide a household-scoped summary matching the documented contract in `src/dashboard/feature-summaries.types.ts` (`FinanceSummary`, `ChoresSummary`, `HouseholdResourcesSummary`): fetch only with a non-null `activeHouseholdId`, clear/refetch when that id or the user identity changes, return `null` while loading, throw on failure, money as integer sen, dates via `src/utils/datetime.ts`. The Core dashboard will never query feature tables itself — consume the summary provider, nothing else. Until then the cards remain in the pending state.

Proposed shared member: implemented as `SharedHouseholdMember` (`{ membershipId, userId, householdId, fullName, avatarUrl, role, joinedAt }`, see src/types/database.ts). No email. Retrieve own email through Auth or get_own_email(). Query public_profiles with explicit safe fields, never profiles.select('*').

Active-household context: IMPLEMENTED (Prompt 05) — see the provider contract above. All feature queries take `activeHouseholdId` from this context; a forged selection never replaces RLS.

Roles: member reads household/shared data, redeems invitations and leaves via RPC. Admin additionally edits approved household fields, creates/revokes invitations, manages non-owner members. Owner additionally transfers ownership. Nobody directly writes invitations or memberships.

Tables use UUID keys, indexed household_id, timestamptz UTC storage and Asia/Kuala_Lumpur display, integer sen for money. RLS is mandatory; cross-household relations need composite foreign keys or validated transactional RPCs. Household filtering alone does not ensure relational integrity. Preserve history; document consistent RPC errors.

/chores remains PENDING integration. Developer 03 branch/proposal availability requires a separate current review; earlier unpushed-status notes are historical, not a verified current finding.

Distribution readiness: these contracts may be shared with Developers 02–04 as local implementation contracts. Authentication providers and active-household context remain planned; feature schemas await central review/approval. See [migration-history prerequisites](MIGRATION_HISTORY_PLAN.md) and [the current release review](DATABASE_RELEASE_REVIEW.md) for operational gates.


Manual SDK schema signatures do not grant EXECUTE. Legacy can_manage_member/can_delete_member signatures remain in the schema typings but final migration 00007 denies client execution; feature code uses manage_household_member. Relationships arrays are intentionally ungenerated. No type source was changed by documentation remediation.
