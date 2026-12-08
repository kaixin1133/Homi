# Homi database foundation — final deployed core

## Later hosted deployment update — 8 December 2026

The earlier observations below are historical, not a current ledger assertion. Household Resources sources 00030 and 00031 were deployed together as `20261208004056_homi_household_resources_00030_00031`; the application ledger was then observed to exist with that single recorded migration. Post-deployment catalogue verification confirmed 11 RLS-enabled Resources tables, 11 member-read policies and both Resources RPCs with authenticated access and no anonymous execute. Do not replay 00030/00031 or the fresh-install bundle. Core/Finance history remains unreconciled, Chores deployment remains separately gated, and the Finance ACL proposal remains unexecuted. A current ledger read and source/ACL review are required before any new hosted operation.



## Resources recovery acceptance (8 December 2026)

Local, NOT DEPLOYED migrations 00030/00031 include explicit insufficient-stock errors; admin-only physical return/loss reconciliation after departure; retained bookings during facility downtime; immutable previous purchase attribution on reopening; and idempotent rule acknowledgement with no replay history. These corrections do not change 00001–00024. See [the final recovery verification](../docs/CORE_RECOVERY_FINAL_VERIFICATION.md). Never replay the fresh bundle on an existing hosted database. Production adapter activation and hosted migration deployment remain separately gated.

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

### Finance source-to-hosted differences

The hosted Finance schema is not a verified match for migrations 00010–00013: `finance_expenses.paid_by_user_id` is absent; the payment idempotency uniqueness design differs; and hosted `record_finance_payment` is an eight-argument SECURITY DEFINER implementation rather than the seven-argument source function. Some hosted SECURITY DEFINER functions also use a non-empty search path, unlike the current source. Preserve hosted data and reconcile through a forward-only, reviewed change after schema export; do not edit historical migrations or replay them. Full details are in [the migration-history plan](../docs/MIGRATION_HISTORY_PLAN.md).


Unexecuted SQL review candidate: [`supabase/ops/finance_acl_hardening_proposal.sql`](ops/finance_acl_hardening_proposal.sql). It is an operator proposal, not a migration; it is excluded from the manifest and fresh-install bundle and must not be run without backup, review and explicit approval.

### Additional hosted Finance ACL finding — 8 December 2026

Read-only PostgreSQL privilege inspection found `TRUNCATE`, `REFERENCES`, `TRIGGER` and PostgreSQL 17 `MAINTAIN` granted to `anon`, `authenticated` and `service_role` on all seven hosted Finance tables. RLS does not constrain TRUNCATE. These are excessive privileges; do not attempt destructive validation. No hosted privileges were changed. A narrowly scoped remediation proposal and source-comparison caveats are recorded in [the migration-history plan](../docs/MIGRATION_HISTORY_PLAN.md). Keep the hosted project unchanged until backup, schema provenance review, independent review and explicit approval are complete.



### Backup prerequisite for migration reconciliation

The Homi Supabase organization is on the Free plan, so do not assume automatic daily backups are available. Obtain a private local logical export of roles, the public schema and public data using the pinned Supabase CLI `db dump` workflow before any ledger repair, ACL change or Chores DDL. Keep exports out of Git and do not share connection strings or data dumps. See [the migration-history plan](../docs/MIGRATION_HISTORY_PLAN.md) and the [Supabase backup documentation](https://supabase.com/docs/guides/platform/backups).


### Supabase advisor warnings to review

The 8 December 2026 warning-level project check reported leaked-password protection disabled, 15 authenticated-executable SECURITY DEFINER functions, five RLS init-plan performance findings, and two overlapping permissive SELECT-policy findings on Finance/Core tables. These are review items, not proof of exploitable vulnerabilities; many SECURITY DEFINER RPCs are intentional application APIs and must be assessed individually. No Auth settings, functions, policies or database objects were changed. See [the migration-history plan](../docs/MIGRATION_HISTORY_PLAN.md).


## Hosted migration-history reconciliation — updated 2026-12-08

A new read-only inspection found that the hosted project contains all seven Finance relations and non-zero Finance data, although migrations 00010–00013 remain listed as not reconciled in the repository manifest. The hosted `record_finance_payment` function has an eight-argument identity signature including `p_idempotency_key uuid`, while the current 00013 source defines seven arguments. The application migration ledger is absent and the Supabase migration-list API is empty.

Therefore, the manifest's `notDeployed` list must not be interpreted as proof that these hosted Finance objects are absent. Their origin and source parity are unknown. Preserve their data; do not replay Finance migrations, drop/alter Finance objects, or repair migration metadata until the hosted schema and data have been reconciled against reviewed immutable source. See [the migration-history plan](../docs/MIGRATION_HISTORY_PLAN.md) for the full read-only findings and stop conditions. Chores 00020–00024 remain absent and are not authorised for deployment.

## Chores migrations 00020–00024 — authored for review, NOT deployed

Developer 03 authored 00020–00023 from the approved Chores design (Revision 2 final, decisions D1–D3 approved by Developer 01), and 00024 from the approved Chore Exchange design (C4 revision 3, decisions E1–E6 approved by Developer 01). **None of them has been executed on Supabase, and none is authorised for deployment.** The 00020 header's statement that Chore Exchange is not part of 00020–00029 is historical; decision E1 places it in 00024. 00025–00029 stay reserved. Everything above this section describes the deployed Core (00001–00007) and is unchanged.

| File | Contents |
|---|---|
| 00020_chores_schema.sql | Tables `chores`, `chore_assignments`, `chore_availability`, constraints, indexes and guards; the D1 departure trigger; RLS; and a reason-masked `chore_availability_visible` view. Authenticated clients read the two ordinary Chores tables directly, but read availability only through the view. |
| 00021_chores_rpc_core.sql | Internal helpers (`chores_lock_household`, `chores_occurs_on`, `chores_member_excluded_on`, `chores_today_myt`, `chores_clean_text`, `chores_assert_chore_fields`), plus RPCs `create_chore`, `update_chore`, `assign_chore_occurrence`, `complete_chore_assignment` and `get_chore_contribution_totals` |
| 00022_chores_rpc_availability.sql | `submit_availability`, `decide_availability`, `withdraw_availability`, `revoke_availability` |
| 00023_chores_archive.sql | `archive_chore` (soft archive; retires open occurrences) |
| 00024_chores_exchange.sql | Table `chore_exchanges` (composite household FKs onto a new additive `chore_assignments (id, household_id)` unique key, partial unique indexes for pending offers), guard and `updated_at` triggers, the departure-expiry trigger on `household_members`, participant-only RLS, and RPCs `request_chore_exchange`, `accept_chore_exchange`, `reject_chore_exchange`, `cancel_chore_exchange`. Design: `docs/CHORES_EXCHANGE_PERSISTENCE_PROPOSAL.md`. |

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
- **Chore Exchange (00024):** only the current assignee offers an open occurrence; only the target accepts or rejects; only the requester cancels. Acceptance moves both owners in one transaction, or returns `'expired'` (committed, nothing moved) when a captured fact changed. An excluded mode at acceptance raises `ASSIGNEE_UNAVAILABLE` and leaves the offer pending. An occurrence is in at most one pending exchange, on either side. Removal through `manage_household_member` expires the member's pending exchanges. Only participants read exchange rows. Privileged roles must not write `chore_exchanges` or `chore_assignments` directly; the guard does not enforce RPC rules.

**For a future authorised deployment on the existing project,** apply only 00020–00024, in order, never the fresh-install bundle. The bundle (`deploy_fresh_database.sql`) was regenerated to include them, for fresh-install and local testing only.

**Local evidence:** `supabase/tests/chores_behavioral_tests.sql` and `supabase/tests/chores_exchange_behavioral_tests.sql` (cases B01–B22) run after `tests/local_bootstrap.sql` and all migrations on a disposable database, and roll back. They are single-session. `scripts/validate-postgresql.mjs` also runs six multi-session Chores races (assignment/departure, assignment/availability approval and completion/archive, each in both lock orders) and the Chore Exchange races R01–R17. The validator runs on Windows and macOS: it finds PostgreSQL through `HOMI_PG_BIN` or `PATH`, and creates its disposable cluster under the OS temporary directory (`HOMI_PG_TMP` overrides). Developer 03 ran it on 2026-12-07 with PostgreSQL 17.12 on macOS, and it passed for both the individual migrations and the bundle, including schema-dump equality. This is local evidence only; nothing was run on Supabase.

## Household Resources migrations 00030–00031 — authored for recovery, NOT deployed

Developer 04's Household Resources module, recovered by Developer 01 on the `fix/recover-google-household` branch. **Neither file has been executed on Supabase, and neither is authorised for deployment.** 00025–00029 remain reserved. Migrations 00020–00024 above are untouched by this work.

| File | Contents |
|---|---|
| `00030_household_resources.sql` | Eleven household-scoped tables (household_items, item_requests, household_issues, household_resource_activity, shopping_lists, shopping_items, household_facilities, facility_bookings, household_rules, household_rule_revisions, household_rule_acknowledgements) with composite household FKs, CHECK constraints, RLS enabled, member-only SELECT policy, all client writes revoked, `updated_at` triggers, and a partial unique index for active booking slots. |
| `00031_household_resource_actions.sql` | `household_resource_action(uuid,text,jsonb)` SECURITY DEFINER with `search_path=''`: one closed action vocabulary across items/requests/issues/shopping/facilities/bookings/rules plus `member.recover` departure cleanup; caller membership check with a `for update` household lock; stale-version (`expectedUpdatedAt`) guards; server-side actor identity; sanitised minimal activity history. Also `household_resource_snapshot(uuid)` security-invoker aggregate read. EXECUTE revoked then granted to `authenticated` only. |

Design note on `rule.acknowledge` (2026-12-07, confirmed intended by Developer 01): the idempotent-replay path returns early, so a repeated acknowledgement neither duplicates the acknowledgement row nor writes a duplicate activity-history entry. This is deliberate — duplicate requests must not create misleading history. A behavioural regression test asserts exactly one acknowledgement row and one history entry per (actor, action, entity) across replays. Design context: `docs/HOUSEHOLD_RESOURCES_INTEGRATION.md`.

**For a future authorised deployment on the existing project,** apply only 00030–00031 (after 00020–00024 if those are deployed first), in order, never the fresh-install bundle. The bundle was regenerated to include them (18 migrations) for fresh-install and local testing only. `supabase/tests/household_resources_behavioral_tests.sql` provides local behavioural coverage on a disposable database.

Manifest hashes for 00030/00031 and the regenerated bundle are recorded in [the manifest](../docs/DATABASE_MIGRATION_MANIFEST.json) as not deployed. 00007 is hashed over raw bytes (it contains one CRLF line); all other entries are LF-normalised.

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


## Chores hosted deployment and acceptance

Migrations 00020–00024 remain **not deployed** and require Developer 01's explicit approval. Do not replay the fresh-install bundle on the existing project. Before any authorised deployment, follow [the Chores deployment and real-account acceptance plan](../docs/CHORES_SUPABASE_DEPLOYMENT_AND_REAL_ACCOUNT_ACCEPTANCE.md). After the five migrations are deployed in order, run the read-only [Chores post-deployment verification script](chores_post_deployment_verify.sql) in Supabase SQL Editor. It verifies catalogue objects, RLS policies, effective client privileges, RPC signatures and triggers; it does not replace authenticated real-account acceptance.


## PR #24 Finance integration candidate — NOT DEPLOYED

00013 is preserved byte-for-byte from main. 00014/00015 and payment-upgrade scripts remain unapproved proposals. Do not replay the fresh-install bundle on an existing project. Production Finance is gated; schema/RPC/grant reconciliation and Smart Scan development acceptance remain outstanding. No Edge Function deployment or production activation is authorised.

Migrations 00010–00015 define the Finance schema and repair proposals. Migration 00015 adds transactional expense and bill creation, atomic payment edit and delete, and allocation metadata. Payment recording requires an obligation participant acting as themselves. Only the original payer can edit or delete a payment. Finance functions defined in 00014–00015 use a fixed `pg_catalog, pg_temp` search path and schema-qualified application objects. The fresh-install bundle is for empty databases only. See [Finance integration verification](../docs/FINANCE_CONFLICT_RESOLUTION.md) for local results and the hosted acceptance boundary.


## Combined Finance integration — 8 December 2026

Merged the latest main source tree into the verified Finance candidate, preserving Google sign-in, Household Resources, the warm theme, all predecessor migration blobs and the Finance production gate. The hosted Resources migrations were deployed together as `20261208004056_homi_household_resources_00030_00031`; 11 RLS-enabled tables, 11 policies and both RPC grants were verified. Do not replay them. Historical migration reconciliation remains outstanding. No hosted changes are part of this integration. Combined CI and disposable database verification remain pending; previous test counts are historical.

## Hosted deployment checkpoint — 8 December 2026

PR #25 merged at `dc037657f4d8f12345d66881d5d1980fe59a9f53`; combined application and disposable PostgreSQL CI run 47958692089 passed. Fresh roles/public schema/public data exports were confirmed by Developer 01; restore was not tested.

- Chores 00020–00024 applied in source order in one guarded migration, ledger `20261208011116_homi_chores_00020_00024`. Post-deployment catalogue assertions passed: four RLS tables, reason-masking view, policies, grants, 14 business RPCs, internal helper restrictions, triggers and constraints. Household/Finance record counts preserved. Production adapter still session-local; real-account acceptance pending.
- Finance ACL hardening applied as `20261208011150_homi_finance_acl_hardening`; all seven tables retain RLS and excess TRUNCATE/REFERENCES/TRIGGER/MAINTAIN privileges removed from anon/authenticated/service_role. Payment direct client writes denied.
- Three payment RPC definitions extracted from 00015, retaining the existing eight-argument record signature via CREATE OR REPLACE, applied as `20261208011418_homi_finance_payment_rpc_reconciliation`. Catalogue verification passed for fixed search paths and authenticated-only execution; payer-only edit/delete and household locks present. No full 00014/00015 replay or full Finance parity claim; real-account transaction tests pending.
- Historical ledger adoption is still incomplete. Do not run db push or replay fresh-install SQL on hosted Homi. Finance and Chores production activation, Smart Scan and Google OAuth acceptance remain separate gates.

### Hosted follow-up — 8 December 2026

The two transactional edit RPC definitions from 00014 and fixed search paths for eleven remaining Finance functions were applied as `20261208011808_homi_finance_edit_rpc_and_search_path_hardening`. Independent catalogue inspection confirmed all 14 Finance functions use `pg_catalog, pg_temp`, and none are executable by anon. Full historical migration reconciliation and real-account acceptance remain outstanding. Hosted Smart Scan v26 is ACTIVE, JWT verification enabled, and the retrieved entrypoint matches merged Git blob `357928d3e805893166e9396ae4aaeea6310463c6` after line-ending normalization. No new Edge deployment was performed by this check; provider runtime acceptance remains pending. Security advisor flags the owner-rights Chores availability view and intentional authenticated definer RPCs; do not blindly revoke access or switch the view to invoker because its base table intentionally denies authenticated SELECT. Real-account isolation/authorization acceptance remains required.
