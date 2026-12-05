# Authentication and active-household context implementation plan

PLANNED ONLY. No providers/hooks/Auth UI are introduced by this database candidate. Current production guard still redirects to login; /dev previews remain isolated and unchanged.

## Shared contracts review

Core UUID/owner-admin-member/RPC-only mutation/public-profile conventions are coherent and backed by the completed A/B/C sequential live tests. User ID and membership ID are distinct. Database Profile contains email as a storage row type, but browser SELECT cannot read email: context must use PublicProfile plus Auth user.email/get_own_email for the current user, never Profile.select('*'). C-specific isolation passed. The tested sequential scope is complete; hosted concurrency and application Auth integration remain untested. See [the sanitised summary](LIVE_SUPABASE_VALIDATION_SUMMARY.md). Manual Database generic should be compared with generated schema types under separately approved tooling adoption; do not assume it encodes every runtime privilege/relationship.

## Future Auth provider

Reuse existing getSupabase() and safe null configuration handling. Proposed interface: currentUser, profile:PublicProfile|null, authLoading, error, signUp, signIn, signOut, refreshProfile. Initial getSession is bootstrap state; getUser/server-backed API is required for authoritative user checks where needed, with database RLS authoritative. Subscribe once to onAuthStateChange, clean up subscription, do not run blocking client operations inside synchronous Auth-event callbacks. Fetch safe profile fields after identity is known. Abort or discard stale profile requests when identity changes; reset errors/data on logout and never retain prior household data. Respect confirmation-required signup with no session; never fabricate authenticated status. Passwords/tokens must not be logged or put into profile/context persistence.

Handle initial loading without a login flash, explicit missing configuration and missing-profile errors, provider/transport failures and invalid credentials separately. Registration/profile creation relies on the deployed transactional trigger; browser code must not insert profiles. Implement redirect callback and approved Site URL/allowlist separately: localhost:3000 currently refuses frontend navigation, although genuine A/B/C confirmation and login verification succeeded. Do not alter remote settings as part of this plan.

## Future household provider

Mount below Auth provider. Proposed interface: activeHousehold, activeHouseholdId, currentMembership, members:SharedHouseholdMember[], role, loading, error, switchHousehold, refreshMembers. No provider available now. Load the caller's memberships using user_id=currentUser.id; use safe public-profile view fields for member display, no email. Map row id -> membershipId, user_id -> userId explicitly.

Persist only a preferred household UUID (if desired) keyed by user; validate against fresh membership before selection. Null/empty state leads to household setup, not a guessed identity. Switching households must immediately clear previous household data and invalidate/abort pending module requests. Use an identity/household generation token so a late response cannot populate the wrong household. Clear on logout/auth change. A stale or forged preferred ID must not bypass RLS. Role checks are UI affordances; RPCs/RLS enforce privileges. Refresh membership/role after create/join/transfer/member management; do not trust cached role or client-supplied user IDs for authorisation.

Feature hooks consume this context, accept one activeHouseholdId, gate queries while loading/null, and clear household-specific caches on switch. Query filters supplement RLS, not replace it. Feature schemas require approved cross-household FKs/validated RPCs before persistence work. Finance/Chores/Household implementations remain on their owning branches.

## Future implementation sequence and acceptance

1. Obtain explicit publication approval for the reviewed core contracts; use the isolated candidate without changing the original dirty worktree. The completed C results are in [the final summary](LIVE_SUPABASE_VALIDATION_SUMMARY.md).
2. Auth provider + genuine sign-in/out/confirmation callback, safe profile loading; component tests for configuration/loading/error/stale-response handling and subscription teardown.
3. Household provider/switcher/setup RPC adapters; test separate user versus membership UUIDs, no-membership state, switching, stale preferred ID and role refresh.
4. Wire production ProtectedRoute to provider only in the authorised Auth task, preserving /dev isolation. Test loading, unauthenticated redirect/intended-return path and authenticated navigation.
5. Real session tests for account switching/logout/cache isolation and three-user cross-household access. No simulated JWT as live proof. Run lint/typecheck/tests/build and production preview exclusion after that future implementation.
