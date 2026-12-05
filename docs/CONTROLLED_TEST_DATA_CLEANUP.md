# Controlled test-data cleanup — revised preparation only

**NOT EXECUTED.** Neither this document nor source publication authorises privileged rehearsal, DELETE, COMMIT or Auth-user deletion. Exact private targets were prepared outside every release/development worktree; no real account identifier, email, invitation code, credential or ignored state is included here.

## Verified recorded inventory

Recorded private state and the exact-ID manifest agree on **3 users, 3 households, 4 memberships and 4 invitations** (14 unique identifiers); three profile IDs equal the three Auth IDs. This is a verified recorded inventory, not a fresh privileged live census. The earlier A/B-only proposal omitted C's user, household, membership and invitation; the revised private procedure includes all four. The older procedure remains preserved and must not be executed as the current scope.

| Household label | Expected recorded members | Invitations |
|---|---|---|
| A-created | A admin, B sole owner | Three historical rows: used, revoked, naturally expired |
| B-created | B sole owner | None captured |
| C-created | C sole owner | One unused/unrevoked row at final validation; expiry may change naturally |

All exact private target UUIDs, household/member/creator relationships, expected final roles and three Auth UUIDs are in the operator's private prepared procedure. Its SQL is review text inside a local private document, not an executed script. It ends ROLLBACK. The private file is deliberately not linked or copied into the publication allowlist.

## Preconditions and stop conditions

Obtain separate approval for the precise target/project, rehearsal and any later COMMIT/Auth deletion. Freshly inspect actual users/profiles, all target households, memberships, invitations and every dependent foreign key/trigger/feature table. Match private scope and role/creator relationships exactly. Stop if records are missing/changed, a target user belongs to an unrelated household, unknown members/invitations exist in target households, target-user-owned records exist outside scope, external feature references appear, or schema/trigger behaviour is unexplained. A new active non-test member invalidates the plan.

The prepared SQL takes bounded target-profile and household row locks before inspecting membership rows, checks exact ID sets and target relationships, aborts for newly introduced external referencing tables, and rechecks all sets inside the transaction. Timeout/deadlock aborts rather than broadening scope. A fresh catalogue review is still required for non-FK dependencies, custom triggers, jobs and external systems; lock/guard code is not a universal dependency proof.

## Dependency-aware operation order after separate approval

1. Export private exact-target rows and current catalogue/ledger evidence, confirm recovery/backup availability and stop concurrent test activity. Avoid sharing account secrets or embedding them in commands.
2. Use the prepared application-data transaction only after its current preflight/guards are reviewed. Expected deletion counts: **4 invitations, 4 memberships, 3 households**, in that order. Assert every affected-row count and use only exact allowlisted UUIDs with relationship predicates. Profiles/Auth rows are not deleted in this transaction.
3. Force deferred ownership constraints to be checked after target households are gone and verify zero target application rows, while the three Auth users/profiles still exist. Default ROLLBACK is a rehearsal; row locks and other side effects still make even rehearsal a privileged separately approved operation. Do not disable constraints/triggers/RLS, TRUNCATE or use broad/pattern deletes.
4. A final COMMIT requires explicit execution approval after successful rehearsal and a fresh locked inventory; no automatic replacement of ROLLBACK. If committed, verify exact target rows are gone and unrelated rows unchanged before moving on.
5. Separately delete exactly the three approved Auth UUIDs through a supported administrative workflow; profile rows cascade only after remaining FKs are resolved. Expected Auth/profile removal counts are three each, verified individually. Do not use frontend RLS access or an unreviewed direct auth.users DELETE as an administrative substitute.
6. Post-check target accounts/profiles/application rows absent, unrelated rows retained, and update private fixture status while preserving sanitised evidence. Do not delete the development worktrees or original evidence.

## Transaction and recovery limits

The application SQL transaction is rollback-capable only until COMMIT. Auth deletion is a separate API/admin operation and is not atomic with SQL cleanup; a partial Auth deletion must be inventoried before continuing and must not be retried blindly. Recreating an account would not restore the same UUID/session/history and is not a recovery procedure. Database backups/PITR/operator recovery and external side effects require separate planning. Stop on every unexpected row count, permission/network failure or uncertain result; no broad compensating action.

The refreshed private procedure was prepared and statically inspected only; it has not been parsed or executed against the hosted database. Cleanup is independent of [history adoption](MIGRATION_HISTORY_PLAN.md) and not required to publish source. See [validation scope](LIVE_SUPABASE_VALIDATION_SUMMARY.md) and [release review](DATABASE_RELEASE_REVIEW.md).
