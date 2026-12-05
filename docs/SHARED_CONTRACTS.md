# Shared contracts

Status: database interfaces are implemented and PostgreSQL-validated locally; remote core deployment was reported by Developer 01 and the A/B/C sequential live API suite passed. See [the final evidence summary](LIVE_SUPABASE_VALIDATION_SUMMARY.md). Authentication/household React providers are PLANNED, not available. Reuse getSupabase() and its null/configuration handling.

UUID userId = auth.users.id = profiles.id = household_members.user_id. membershipId = household_members.id; never interchange these. Household RPC membership administration takes membershipId; ownership transfer takes userId.

Proposed shared member: { membershipId, userId, householdId, fullName, avatarUrl, role, joinedAt }. No email. Retrieve own email through Auth or get_own_email(). Query public_profiles with explicit safe fields, never profiles.select('*').

Planned context: currentUser, profile, authLoading, activeHousehold, activeHouseholdId, currentMembership, members, role, loading, error, switchHousehold(id), refreshMembers(). All feature queries take activeHouseholdId from this context; a forged selection never replaces RLS. No provider implemented by this recovery task.

Roles: member reads household/shared data, redeems invitations and leaves via RPC. Admin additionally edits approved household fields, creates/revokes invitations, manages non-owner members. Owner additionally transfers ownership. Nobody directly writes invitations or memberships.

Tables use UUID keys, indexed household_id, timestamptz UTC storage and Asia/Kuala_Lumpur display, integer sen for money. RLS is mandatory; cross-household relations need composite foreign keys or validated transactional RPCs. Household filtering alone does not ensure relational integrity. Preserve history; document consistent RPC errors.

/chores remains PENDING integration. Developer 03 branch/proposal availability requires a separate current review; earlier unpushed-status notes are historical, not a verified current finding.

Distribution readiness: these contracts may be shared with Developers 02–04 as local implementation contracts. Authentication providers and active-household context remain planned; feature schemas await central review/approval. See [migration-history prerequisites](MIGRATION_HISTORY_PLAN.md) and [the current release review](DATABASE_RELEASE_REVIEW.md) for operational gates.


Manual SDK schema signatures do not grant EXECUTE. Legacy can_manage_member/can_delete_member signatures remain in the schema typings but final migration 00007 denies client execution; feature code uses manage_household_member. Relationships arrays are intentionally ungenerated. No type source was changed by documentation remediation.
