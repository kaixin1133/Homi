# Shared contracts

Status: database interfaces are implemented and live-validated (see [the final evidence summary](LIVE_SUPABASE_VALIDATION_SUMMARY.md)). Authentication, household setup, invitations and the active-household provider are implemented. Basic frontend login/navigation was reported by Developer 01; full frontend acceptance remains pending. Stage 1/2/3/4 hardening is unpublished and verified using local mocked tests, not new live Supabase validation. Reuse `getSupabase()` and its null/configuration handling.

## Active-household provider contract for feature developers (implemented, Prompt 05)

- Provider: `src/household/HouseholdProvider.tsx`, mounted in `src/main.tsx` below `<AuthProvider>` and above the router.
- Hook: `import { useActiveHousehold } from '../household'` (throws outside the provider).
- Import path for everything: `src/household` (barrel) — provider, hook, services, types, error guards.

Context fields (`HouseholdContextValue`):

- `memberships: MembershipWithHousehold[]` - validated current-user memberships, exposed only when ready; otherwise an empty array. Each row contains `membershipId` (household_members.id), `userId` (auth user id), `role`, `householdId`, `household.name` and `joinedAt`.
- `activeHousehold: { id, name } | null` and `activeHouseholdId: string | null` — the VALIDATED active household; non-null only when `status === 'ready'`. Never a guess: selection is validated against fresh memberships before it is exposed.
- `currentMembership: MembershipWithHousehold | null` — the current user's own membership row in the ACTIVE household; non-null only when ready.
- `members: SharedHouseholdMember[] | null` — the active household's member list with safe display fields from `public_profiles` (fullName placeholder 'homi. member' when a profile row is missing; identity is never misattributed). `membershipId`/`userId` stay distinct.
- `role: HouseholdRole | null` — derived from the actual membership record of the current user in the active household; non-null only when ready.
- `status: HouseholdStatus` - explicit discriminator: `auth-loading | unauthenticated | loading | error | empty | household-loading | ready | invalidated`. Retrieval failure is never treated as confirmed empty membership. `invalidated` denotes failed authorisation revalidation with cleared scope; recovery requires an explicit refresh/retry, not an automatic background refresh.
- `loading: boolean` — true while `auth-loading`/`loading`/`household-loading`.
- `error: HouseholdError | null` — classified retrieval failure.
- `switchHousehold(householdId: string): Promise<boolean>` - switching to a different target returns true only after fresh membership validation and household/member activation. Every selection intent cancels older requests, including selecting the already-ready household without refetching. Activation or retrieval failures clear validated scope and expose `error`/`invalidated`; cached scope is never restored after failure. Rejected unknown-target discovery settles interrupted loading by selecting from fresh memberships and revalidating household/members. A still-authorised previous household is preferred for this recovery; only confirmed zero memberships produce `empty`. Superseded switches return false without publishing state or preferences. Retry through `refreshMemberships()` after failure.
- `refreshMemberships(): Promise<HouseholdRefreshResult>` - re-fetches memberships and revalidates/reselects the active household; only confirmed zero memberships lead to the empty state.
- `refreshMembers(): Promise<HouseholdRefreshResult>` - revalidates members and the caller's own membership/role through the same refresh lifecycle.
- `HouseholdRefreshResult` (exported from `src/household`) is `{ ok: true }`, `{ ok: false; reason: 'superseded' }`, or `{ ok: false; reason: 'failed'; error: HouseholdError }`. Expected retrieval failures resolve as results rather than rejecting. Superseded work must not publish an outcome or navigate over newer scope. Mutation callers must inspect the result: a saved mutation followed by failed refresh is not a rejected mutation and must not automatically replay the mutation. Retry-only controls may rely on provider loading/error state; they must not interpret promise resolution as success. This type is separate from `HouseholdResult<T>`.

Selection order (documented): explicit switch → stored preferred household UUID (persisted per-user under `homi:preferred-household:<userId>` as an UNTRUSTED hint, always revalidated) → deterministic fallback = smallest household id among memberships. Member lists, roles, invitation codes and tokens are never persisted. Sign-out clears household state and the stored preference.

Household state invalidation rules: identity change or auth loading masks all previous validated scope immediately. Known switches clear scope before retrieval; unknown-target discovery may retain an existing ready scope until fresh activation/recovery or failure. Request revisions discard superseded success, error, loading completion and preference writes. Feature consumers must clear caches on identity change, readiness loss or scope generation change and must never query outside ready state.

Stage 4 lifecycle contract (unpublished, 2026-12-06):

- `scopeGeneration: number` is a monotonic data-scope boundary, not a household id. Identity/auth-loading transitions, every selection intent (including A -> B -> A and current-household selection), failure/empty invalidation and changed validated household/member-role signatures advance it. Refresh request ordering is separate; identical successful revalidation need not change the data generation. Retained refresh callbacks from a different data generation return `superseded` before querying.
- `captureScope(householdId?)` captures ownership BEFORE asynchronous work and returns a guard. With a household id it requires a ready scope at capture and use, the same authenticated identity epoch, selection intent and data generation. Its optional guard argument additionally requires that target to be ready/active. Capture once before the request, check before issuing mutations and after every await, and ignore obsolete results. Never capture a replacement ticket after an unrelated intent to legitimise old work.
- Use the exported `useHouseholdOperation()` helper for component callbacks. It also rejects retained callbacks from an obsolete render generation and checks component lifetime. Example: `const begin = useHouseholdOperation(); const current = begin(activeHouseholdId); if (!current()) return; await operation(); if (!current()) return;`. This example requires a non-null ready household id; do not pass undefined for feature operations.
- No-id guards are reserved for Core onboarding/control-plane follow-up: they survive their own membership refresh discovering a new household or role, but fail on another selection/authentication intent. Core captures the ticket for its own switch synchronously when starting that switch, then requires the expected target before navigation. Feature data and mutations must pass their household id.
- `HouseholdRequiredRoute` renders children only in `ready` and keys the subtree by data generation. Loading refreshes unmount that subtree; retry/error/empty navigation remains provider-driven. Invitations additionally own their list request revision, code, copy and mutation state by scope. Setup owns forms by account and ignores superseded mutation follow-up; it clears obsolete busy state without replaying a saved mutation. Membership removal recovery does not navigate using a pre-mutation membership snapshot.
- A mutation already sent to the service can still complete after a switch/unmount. Guards prevent new follow-up queries, local publication and navigation into the new scope; they cannot cancel or roll back a server transaction. RPC/RLS remain authoritative. No speculative retry, new persistence or database interface is introduced.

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

Feature consumers must invalidate old caches as soon as identity, readiness or scopeGeneration changes; do not compare household ids alone or wait for switch success. Fetch again only with ready state and the validated activeHouseholdId, and guard follow-up with captured ownership.

## Household service contract for feature developers (implemented, Prompt 04)

Import from `../household` (or `src/household/index.ts`). All mutations run through the deployed SECURITY DEFINER RPCs; reads are RLS-gated. Stateless services are used by the implemented HouseholdProvider and can be reused by approved consumers.

- `fetchMyMemberships(userId: string): Promise<MembershipWithHousehold[]>` — the caller's own rows from `household_members` (filter `user_id`, embedded household name). Empty array is valid (no households); errors throw a classified `HouseholdError`.
- `fetchHousehold(householdId: string): Promise<{ id, name }>` — a household record the caller is authorised to see; `NOT_AUTHORISED` when not visible.
- `createHousehold(input: { name: string }): Promise<string>` — `create_household` RPC; the database atomically inserts the caller's **owner** membership; returns the new household id.
- `joinHouseholdByInvitation(input: { invitationCode: string }): Promise<string>` — `accept_household_invitation` RPC (code normalised upper/trim, 6–12 alphanumeric); returns the joined household id.
- `fetchInvitations(householdId: string): Promise<HouseholdInvitationRecord[]>` — rows visible per RLS (admin/owner only; ordinary members get an empty list, not an error).
- `createInvitation(input: { householdId: string; expiresInterval?: string }): Promise<string>` - `create_household_invitation` RPC; returns the generated code. Admin/owner invitation retrieval can also return the code through the existing invitation row contract.
- `revokeInvitation(input: { invitationId: string }): Promise<void>` — `revoke_household_invitation` RPC.
- `fetchHouseholdMembers(householdId: string): Promise<SharedHouseholdMember[]>` — **Prompt 05**: member rows from `household_members` (RLS: caller must be a member) plus display fields from `public_profiles` in ONE batched in-list query (no N+1, never `profiles.select('*')`, no email).
- `readPreferredHouseholdId(userId)` / `writePreferredHouseholdId(userId, householdId)` / `clearPreferredHouseholdId(userId)` — **Prompt 05**: untrusted per-user preference hints (UUID-validated on read; soft-fail on unavailable storage).
- **Prompt 06 member administration** (all through the two deployed SECURITY DEFINER RPCs — never direct `household_members` writes): `changeMemberRole(input: { membershipId, role: 'admin' | 'member' })` — `manage_household_member(p_membership_id, p_role, p_remove=false)`; `removeMember(input: { membershipId })` — `manage_household_member(p_membership_id, p_role=null, p_remove=true)` (admin/owner for others, ANY member for their own row, owner protected by LAST_OWNER); `transferOwnership(input: { householdId, newOwnerUserId })` — `transfer_ownership(p_household_id, p_new_owner_user_id)` (owner-only; takes the TARGET USER id, not a membership id; the previous owner becomes admin). New shared error codes: `INVALID_MEMBER_OPERATION`, `MEMBER_NOT_FOUND`, `LAST_OWNER`, `TARGET_NOT_A_MEMBER`, `INTEGRITY_OWNER_REQUIRED`.
- `isHouseholdServiceError(x)` / `classifyHouseholdError(x)` — error guards; `HouseholdError.code` values are exactly the deployed RPC error contract (e.g. `INVITATION_EXPIRED`, `ALREADY_A_MEMBER`, `NOT_AUTHORISED`), plus client-side `CONFIG_MISSING`/`NETWORK_ERROR`/`QUERY_FAILED`/`UNKNOWN`.
- Refresh behaviour: after any successful mutation, re-fetch memberships/invitations before navigating — never locally synthesise rows.
- `MembershipWithHousehold` carries **`membershipId` (household_members.id) and `userId` (auth user id) as distinct fields** — never interchange them.

## Auth contract for feature developers (implemented, Prompt 03)

Stage 2 lifecycle hardening (unpublished, 2026-12-06): bootstrap results are revision-guarded and cannot overwrite newer authoritative auth events. `INITIAL_SESSION` is a cached hint handled by the explicit bootstrap/server verification path. Identity changes invalidate profile requests; same-user profile refreshes use latest-request-wins ordering. Retained refresh callbacks are bound to their identity generation, including A -> B -> A transitions, and become no-ops after invalidation/unmount. Profile retrieval failures remain non-fatal (null profile, loading settles); they do not invalidate an authenticated SDK identity. Same-user sign-in/token/user-update events preserve the profile without duplicate retrieval. Delayed sign-in/up result errors cannot overwrite newer action/event state. No public auth interface changed. Consumers must still scope their own asynchronous work by user and household. This paragraph records Stage 2; the Stage 3 logout contract below supersedes its earlier logout limitations. Stage 4 household lifecycle rules are documented above.

- Provider: `src/auth/AuthProvider.tsx`, mounted once in `src/main.tsx` above the router.
- Hook: `import { useAuth } from '../auth'` (throws outside the provider).
- `currentUser`: `{ id: string; email: string | null; emailConfirmed: boolean } | null` - verified SDK identity. Bootstrap verifies cached identity with getUser; SDK auth events remain authoritative. Null also represents an unconfirmed identity after failed logout reconciliation, not proof that SDK storage was removed. `currentUser.id` is the auth user id (profiles.id / household_members.user_id), never a membership id.
- `profile`: `PublicProfile | null` — safe columns from the `public_profiles` view (no email). Do not read `profiles` directly.
- `authLoading`: true during session bootstrap/profile loading — gate UI on it to avoid flashing.
- `error`: last classified bootstrap or auth-action error (`{ code, message }`); raw provider errors are never exposed. Profile retrieval failure is non-fatal and clears the profile rather than populating this action-error field.
- `configMissing`: true when Supabase env is absent; render a configuration error, not a redirect loop.
- `signUp`/`signIn`/`signOut`/`refreshProfile`: async actions. Provider-managed sign-in, sign-up and sign-out SDK mutations are ordered; a newer intent supersedes old results. `signOut(): Promise<void>` resolves only for a successful, still-current logout. SDK failure always rejects, even if the SDK session is already absent. SUPERSEDED rejects an obsolete logout without navigating or publishing its error into newer identity state. Profile/Setup use the shared Core logout action for loading, duplicate prevention, safe feedback and guarded navigation.
- `signingOut: boolean` - shared pending logout state, including queue wait and failure reconciliation. Duplicate current-intent calls join the same promise and issue one SDK sign-out request. Sign-out alone does not set authLoading or prematurely clear a verified household.
- Logout failure reconciliation reads SDK getSession and, when present, verifies getUser. Confirmed identity is retained/adopted; absent session clears local identity; failed or mismatched verification clears verified identity/profile/household scope and reports SESSION_UNCONFIRMED without deleting SDK storage or reporting logout success. A later authoritative auth event or explicit sign-in may restore verified scope. No automatic logout retry occurs.
- Reconciliation and page callbacks are guarded against newer identities/actions and unmount. Same-user token/profile updates do not suppress a real logout error or get overwritten by stale verification metadata. Use provider actions rather than direct SDK auth mutations for this ordering guarantee; events from external callers/tabs remain SDK-authoritative. The existing SDK has no application-added timeout; a never-settling SDK request can keep an operation pending.
- A confirmed absent SDK session clears the previous verified scope even if SIGNED_OUT was omitted and a newer login is queued. The old caller still receives SUPERSEDED, so it cannot navigate over that login. An authoritative SIGNED_OUT during failure inspection prevents stale getUser restoration while the current SDK failure remains reported.
- Session persistence/token refresh is handled entirely by the shared Supabase client; never store tokens or passwords in app-managed storage.
- The household ids, membership ids, member lists and household roles come from `useActiveHousehold()` (see the provider contract above). Do not fabricate them.

## Developer handover notes (Prompt 05)

**Developer 02 — Finance:** use `useAuth().currentUser.id` (payer identity), `useActiveHousehold().activeHouseholdId` (household scoping for every query), `members` for participant selection (`membershipId` vs `userId` distinction as above), `role` for UI guidance (admin/owner affordances only — RLS/RPC remain authoritative). Clear finance caches when `activeHouseholdId` changes or `currentUser.id` changes; never fetch without a non-null `activeHouseholdId` (gate on `status === 'ready'`). Money: integer sen via `src/utils/currency.ts` — no floating-point arithmetic. Finance-specific tables/RPCs remain pending central schema approval (00010–00019 range reserved).

**Developer 03 — Chores:** `activeHouseholdId` scopes all chore queries; `members` provides assignee display names and identifiers (assign by `userId`; membership administration uses `membershipId`); `role` gates admin affordances; `switchHousehold` invalidates chore caches — key chore state by authenticated identity and scopeGeneration, and guard asynchronous follow-up. Availability/contribution-point tables remain pending schema approval (00020–00029 reserved).

**Developer 04 — Household resources:** `activeHouseholdId` + `currentMembership` + `members`/`role` as above; shared items/issues must scope by `activeHouseholdId` and clear on household switch. Core owns household creation/joining/invitations/membership context (`/household/setup`, `/household/invitations`, `HouseholdSwitcher`) — resource features build on top, not beside them. Shared item/issue schemas await approval (00030–00039 reserved).

All three: consume `src/household` through the barrel only; do not redeclare row types; DEV previews stay isolated from these providers (they remain demo-adapter based until integration prompts).

UUID userId = auth.users.id = profiles.id = household_members.user_id. membershipId = household_members.id; never interchange these. Household RPC membership administration takes membershipId; ownership transfer takes userId.

### Dashboard feature-summary integration boundary (Prompt 06, for Developers 02/03/04)

The Core dashboard (`/home`, `src/pages/HomePage.tsx` + `src/dashboard/`) renders reusable `FeatureSummaryCard`s for Finance, Chores and Household resources. Today they display an honest pending-integration state — NO statistics are invented. When your module is approved and integrated, provide a household-scoped summary matching the documented contract in `src/dashboard/feature-summaries.types.ts` (`FinanceSummary`, `ChoresSummary`, `HouseholdResourcesSummary`): fetch only with a non-null `activeHouseholdId`, clear/refetch when that id or the user identity changes, return `null` while loading, throw on failure, money as integer sen, dates via `src/utils/datetime.ts`. The Core dashboard will never query feature tables itself — consume the summary provider, nothing else. Until then the cards remain in the pending state.

Shared member: implemented as `SharedHouseholdMember` (`{ membershipId, userId, householdId, fullName, avatarUrl, role, joinedAt }`, see src/types/database.ts). No email. Retrieve own email through Auth or get_own_email(). Query public_profiles with explicit safe fields, never profiles.select('*').

Active-household context: IMPLEMENTED (Prompt 05) — see the provider contract above. All feature queries take `activeHouseholdId` from this context; a forged selection never replaces RLS.

Roles: member reads household/shared data, redeems invitations and leaves via RPC. Admin additionally edits approved household fields, creates/revokes invitations, manages non-owner members. Owner additionally transfers ownership. Nobody directly writes invitations or memberships.

Tables use UUID keys, indexed household_id, timestamptz UTC storage and Asia/Kuala_Lumpur display, integer sen for money. RLS is mandatory; cross-household relations need composite foreign keys or validated transactional RPCs. Household filtering alone does not ensure relational integrity. Preserve history; document consistent RPC errors.

/chores remains PENDING integration. Developer 03 branch/proposal availability requires a separate current review; earlier unpushed-status notes are historical, not a verified current finding.

Distribution readiness: authentication providers and active-household context are implemented; these contracts may be shared with Developers 02-04. Stages 1-4 hardening remains unpublished and awaits independent review. Feature schemas require central review/approval. See [migration-history prerequisites](MIGRATION_HISTORY_PLAN.md) and [the release review](DATABASE_RELEASE_REVIEW.md) for database operational gates; those historical documents do not certify current application readiness.


Manual SDK schema signatures do not grant EXECUTE. Legacy can_manage_member/can_delete_member signatures remain in the schema typings but final migration 00007 denies client execution; feature code uses manage_household_member. Relationships arrays are intentionally ungenerated. No type source was changed by documentation remediation.
