# Homi database foundation — final deployed core

## Local Household Resources candidate (7 December 2026)

New, unconfirmed-deployed migrations 00030 and 00031 add Household Resources tables, member-read RLS and authorised snapshot/action RPCs. Existing migrations remain unchanged. See [integration status and limitations](../docs/HOUSEHOLD_RESOURCES_INTEGRATION.md). Do not replay the fresh-install bundle on the hosted project; deployment requires a separate controlled step. Historical Core evidence below does not validate these new feature migrations.

Seven initial migrations were manually deployed and subsequently exercised by genuine A/B/C sequential Supabase sessions. **Never replay the initial migrations or generated fresh-install bundle on the intended project.** Applied SQL is immutable; current source hashes are in [the manifest](../docs/DATABASE_MIGRATION_MANIFEST.json). This document describes the final cumulative result through 00007, not intermediate historical grants in 00003/00005.

## Schema and identities

| Resource | Purpose and integrity |
|---|---|
| profiles | One row per Auth user; id equals auth.users.id; full_name, private email, optional avatar, maintained timestamps; created transactionally by signup trigger |
| households | UUID/name/address/creator/timestamps; name constrained to 1–120 characters; one owner required |
| household_members | Separate membership UUID, household_id, user_id, role and joined_at; unique household/user; role text CHECK owner/admin/member |
| household_invitations | UUID/household/code/creator/creation/expiry/use/revocation; unique code; historical rows retained |
| public_profiles | Security-invoker safe profile view without email; caller RLS still applies |

Auth-user deletion cascades to its profile only. Household/member/invitation relationships do not silently cascade; all dependencies must be reviewed before controlled cleanup. Membership UUIDs and user UUIDs must never be interchanged.

## Final privileges and RLS

| Resource | Authenticated SELECT | Direct client mutation |
|---|---|---|
| profiles | Own/housemate permitted fields; email denied | Own full_name/avatar_url only; no direct INSERT |
| households | Members | Admin/owner name/address only; creation through RPC |
| household_members | Self/housemates | No direct INSERT/UPDATE/DELETE; RPC only |
| household_invitations | Household admins/owners | No direct INSERT/UPDATE/DELETE; RPC only |
| public_profiles | Invoker RLS and safe columns | None |

Six final RLS policies enforce this matrix. Anonymous access to protected reads and business RPCs is denied. Membership/admin helper predicates use fixed search paths; trigger/internal functions are not client APIs. Legacy can_manage_member/can_delete_member remain defined but lack client EXECUTE. Service-role access is privileged and must never be exposed to frontend code or used as evidence of ordinary-user RLS enforcement.

## Business RPCs

| Function | Parameters | Result / permission |
|---|---|---|
| create_household | p_household_name text | UUID; authenticated caller/profile; inserts sole owner atomically |
| create_household_invitation | p_household_id uuid, optional p_expires_interval interval | Text code; admin; expiry 1 minute–30 days; 100 creations/household/hour |
| accept_household_invitation | p_invitation_code text | Household UUID; authenticated bearer of a valid code; member role only |
| revoke_household_invitation | p_invitation_id uuid | Void; admin; historical row retained with revoked_at |
| manage_household_member | p_membership_id uuid, p_role text nullable, p_remove boolean | Void; admin role management/removal or permitted self-leave; last owner protected |
| transfer_ownership | p_household_id uuid, p_new_owner_user_id uuid | Void; owner; target must already be a member |
| get_own_email | None | Caller email only |

Generated codes use 12 Base32 characters from cryptographic randomness; collisions are retried with a bound. Validation still accepts the deployed constraint's uppercase alphanumeric input range. Used/revoked/expired codes are rejected. The one-owner partial unique index and deferred constraint checks enforce exactly one owner at transaction completion. Supported membership/invitation/ownership RPCs lock household rows before relevant member rows; arbitrary privileged SQL is not covered by a universal deadlock claim.

Common error families: authentication 28000, permission 42501, invalid input/expiry/revocation/expiration 22023, missing invitation/member P0002, used code/already member 23505, last owner/code-generation failure P0003, invalid target 23503, invitation quota 54000 and exact-owner constraint 23514. Preserve error codes/messages and distinguish transport/configuration blockers from security denials. Type signatures are manual contracts, not a substitute for runtime grants or generated relation metadata.

## Evidence, tooling and operations

[Sequential live validation](../docs/LIVE_SUPABASE_VALIDATION_SUMMARY.md): 32 preserved A/B groups + 87 hosted continuation checks + one local preservation check = 120 PASS, zero FAIL/current BLOCKED. Earlier suite summary is excluded. All three accounts authenticated/confirmed as expected; no tested vulnerability or unintended data modification was observed. Hosted concurrency was not tested.

[Local evidence](../docs/DATABASE_VALIDATION.md) and [the execution log](../docs/LOCAL_DATABASE_VALIDATION.log) cover actual PostgreSQL 17.12 behaviour and ten race schedules with simulated Auth. Local bootstrap/behavioural SQL must never run on the managed project. Read-only preflight.sql and verify.sql inspect catalogue/state; their outputs are not independent real-user RLS proof. The bundle is intentional fresh-install/local-test output; only --check is appropriate on this deployed-source release.

[Migration-history adoption](../docs/MIGRATION_HISTORY_PLAN.md) and [controlled cleanup](../docs/CONTROLLED_TEST_DATA_CLEANUP.md) remain prepared, unexecuted and separately authorised. Never change applied source files or invent ledger rows. Future feature migrations require central schema/RLS/cross-household integrity review. Frontend Auth/provider/context and feature persistence are not implemented here; see [shared contracts](../docs/SHARED_CONTRACTS.md) and [release review](../docs/DATABASE_RELEASE_REVIEW.md).

## Proposed Finance migrations (00010–00013)

Finance schema changes are present in the generated fresh-install bundle and manifest as **not deployed**. They add expense/bill allocations, utility bills, payments, budgets, and transaction-safe Finance RPCs. The authenticated client can read household Finance records; parent/child writes and payment mutations are constrained to the server-side RPC contracts.

The Finance proposal is not approved for deployment. Before any hosted execution, run the complete local PostgreSQL validation against a disposable cluster, including payment impersonation denial, overpayment races, allocation reconciliation, payment deletion/status recalculation, and RLS checks for two unrelated households. Do not run the fresh-install bundle on the existing managed Supabase project.

## Chores migrations 00020–00023 — authored for review, NOT deployed

Developer 03 authored these from the approved Chores design (Revision 2 final, decisions D1–D3 approved by Developer 01). **They have not been executed on Supabase and are not authorised for deployment.** Chore Exchange is excluded, and 00024–00029 stay reserved. Everything above this section describes the deployed Core (00001–00007) and is unchanged.

| File | Contents |
|---|---|
| 00020_chores_schema.sql | Tables `chores`, `chore_assignments`, `chore_availability`, constraints, indexes and guards; the D1 departure trigger; RLS; and a reason-masked `chore_availability_visible` view. Authenticated clients read the two ordinary Chores tables directly, but read availability only through the view. |
| 00021_chores_rpc_core.sql | Internal helpers (`chores_lock_household`, `chores_occurs_on`, `chores_member_excluded_on`, `chores_today_myt`, `chores_clean_text`, `chores_assert_chore_fields`), plus RPCs `create_chore`, `update_chore`, `assign_chore_occurrence`, `complete_chore_assignment` and `get_chore_contribution_totals` |
| 00022_chores_rpc_availability.sql | `submit_availability`, `decide_availability`, `withdraw_availability`, `revoke_availability` |
| 00023_chores_archive.sql | `archive_chore` (soft archive; retires open occurrences) |

Key rules:
- **One permanent record per occurrence:** `UNIQUE (chore_id, due_date)`. Reassignment updates the open record in place.
- **Completion is exactly once,** and the date is generated server-side in Asia/Kuala_Lumpur.
- **Household-first locking with membership re-check** in every write. This is the same lock statement as the Core membership RPCs.
- **Stale-write protection:** every assignment RPC call must provide the expected current assignee (`NULL` means observed unassigned); edits require expected `updated_at`.
- **Server-side recurrence and exclusion checks** on create, edit and assignment.
- **Owner/admin** for reallocating another member's occurrence, approving, rejecting, revoking and archiving.
- **Person columns** store auth user ids without `profiles` FKs (D3), so completed history survives departure and future account deletion.
- **Availability privacy:** all household members can read dates, mode and status through `chore_availability_visible`; only the requester and owners/admins see the free-text reason. Direct SELECT on `chore_availability` is revoked.
- **The availability FK** references the existing Core `unique (household_id, user_id)` with `ON DELETE CASCADE`. No Core constraint or Core migration is modified.

**For a future authorised deployment on the existing project,** apply only 00020–00023, in order, never the fresh-install bundle. The bundle (`deploy_fresh_database.sql`) was regenerated to include them, for fresh-install and local testing only.

**Local evidence:** `supabase/tests/chores_behavioral_tests.sql` runs after `tests/local_bootstrap.sql` and all migrations on a disposable database, and rolls back. It is single-session. `scripts/validate-postgresql.mjs` now runs six multi-session Chores races: assignment/departure, assignment/availability approval and completion/archive, each in both lock orders. The new race coverage is not yet executed or claimed as passing evidence; run the validator on a disposable local PostgreSQL cluster before deployment.

## Schema and identities

| Resource | Purpose and integrity |
|---|---|
| profiles | One row per Auth user; id equals auth.users.id; full_name, private email, optional avatar, maintained timestamps; created transactionally by signup trigger |
| households | UUID/name/address/creator/timestamps; name constrained to 1–120 characters; one owner required |
| household_members | Separate membership UUID, household_id, user_id, role and joined_at; unique household/user; role text CHECK owner/admin/member |
| household_invitations | UUID/household/code/creator/creation/expiry/use/revocation; unique code; historical rows retained |
| public_profiles | Security-invoker safe profile view without email; caller RLS still applies |

Auth-user deletion cascades to its profile only. Household/member/invitation relationships do not silently cascade; all dependencies must be reviewed before controlled cleanup. Membership UUIDs and user UUIDs must never be interchanged.

## Final privileges and RLS

| Resource | Authenticated SELECT | Direct client mutation |
|---|---|---|
| profiles | Own/housemate permitted fields; email denied | Own full_name/avatar_url only; no direct INSERT |
| households | Members | Admin/owner name/address only; creation through RPC |
| household_members | Self/housemates | No direct INSERT/UPDATE/DELETE; RPC only |
| household_invitations | Household admins/owners | No direct INSERT/UPDATE/DELETE; RPC only |
| public_profiles | Invoker RLS and safe columns | None |

Six final RLS policies enforce this matrix. Anonymous access to protected reads and business RPCs is denied. Membership/admin helper predicates use fixed search paths; trigger/internal functions are not client APIs. Legacy can_manage_member/can_delete_member remain defined but lack client EXECUTE. Service-role access is privileged and must never be exposed to frontend code or used as evidence of ordinary-user RLS enforcement.

## Business RPCs

| Function | Parameters | Result / permission |
|---|---|---|
| create_household | p_household_name text | UUID; authenticated caller/profile; inserts sole owner atomically |
| create_household_invitation | p_household_id uuid, optional p_expires_interval interval | Text code; admin; expiry 1 minute–30 days; 100 creations/household/hour |
| accept_household_invitation | p_invitation_code text | Household UUID; authenticated bearer of a valid code; member role only |
| revoke_household_invitation | p_invitation_id uuid | Void; admin; historical row retained with revoked_at |
| manage_household_member | p_membership_id uuid, p_role text nullable, p_remove boolean | Void; admin role management/removal or permitted self-leave; last owner protected |
| transfer_ownership | p_household_id uuid, p_new_owner_user_id uuid | Void; owner; target must already be a member |
| get_own_email | None | Caller email only |

Generated codes use 12 Base32 characters from cryptographic randomness; collisions are retried with a bound. Validation still accepts the deployed constraint's uppercase alphanumeric input range. Used/revoked/expired codes are rejected. The one-owner partial unique index and deferred constraint checks enforce exactly one owner at transaction completion. Supported membership/invitation/ownership RPCs lock household rows before relevant member rows; arbitrary privileged SQL is not covered by a universal deadlock claim.

Common error families: authentication 28000, permission 42501, invalid input/expiry/revocation/expiration 22023, missing invitation/member P0002, used code/already member 23505, last owner/code-generation failure P0003, invalid target 23503, invitation quota 54000 and exact-owner constraint 23514. Preserve error codes/messages and distinguish transport/configuration blockers from security denials. Type signatures are manual contracts, not a substitute for runtime grants or generated relation metadata.

## Evidence, tooling and operations

[Sequential live validation](../docs/LIVE_SUPABASE_VALIDATION_SUMMARY.md): 32 preserved A/B groups + 87 hosted continuation checks + one local preservation check = 120 PASS, zero FAIL/current BLOCKED. Earlier suite summary is excluded. All three accounts authenticated/confirmed as expected; no tested vulnerability or unintended data modification was observed. Hosted concurrency was not tested.

[Local evidence](../docs/DATABASE_VALIDATION.md) and [the execution log](../docs/LOCAL_DATABASE_VALIDATION.log) cover actual PostgreSQL 17.12 behaviour and ten race schedules with simulated Auth. Local bootstrap/behavioural SQL must never run on the managed project. Read-only preflight.sql and verify.sql inspect catalogue/state; their outputs are not independent real-user RLS proof. The bundle is intentional fresh-install/local-test output; only --check is appropriate on this deployed-source release.

[Migration-history adoption](../docs/MIGRATION_HISTORY_PLAN.md) and [controlled cleanup](../docs/CONTROLLED_TEST_DATA_CLEANUP.md) remain prepared, unexecuted and separately authorised. Never change applied source files or invent ledger rows. Future feature migrations require central schema/RLS/cross-household integrity review. Frontend Auth/provider/context and feature persistence are not implemented here; see [shared contracts](../docs/SHARED_CONTRACTS.md) and [release review](../docs/DATABASE_RELEASE_REVIEW.md).
