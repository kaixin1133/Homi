# Homi database foundation — final deployed core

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
