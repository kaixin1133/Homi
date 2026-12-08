# Prepared migration-history adoption — not executed

## Later hosted deployment update — 8 December 2026

The earlier observations below are historical, not a current ledger assertion. Household Resources sources 00030 and 00031 were deployed together as `20261208004056_homi_household_resources_00030_00031`; the application ledger was then observed to exist with that single recorded migration. Post-deployment catalogue verification confirmed 11 RLS-enabled Resources tables, 11 member-read policies and both Resources RPCs with authenticated access and no anonymous execute. Do not replay 00030/00031 or the fresh-install bundle. Core/Finance history remains unreconciled, Chores deployment remains separately gated, and the Finance ACL proposal remains unexecuted. A current ledger read and source/ACL review are required before any new hosted operation.


## New read-only hosted findings — 8 December 2026 (STOP / reconcile before adoption)

A fresh read-only inspection of the connected Supabase project **Homi** (PostgreSQL 17.12, `ap-northeast-1`) found additional schema state that was not represented by the previous seven-migration-only adoption narrative.

Observed directly:

- Supabase's migration-list API returned an empty application migration list.
- `to_regclass('supabase_migrations.schema_migrations')` returned NULL; the standard Supabase CLI application migration ledger relation is absent.
- Relations named `auth.schema_migrations`, `realtime.schema_migrations` and `storage.migrations` exist in their respective managed schemas. Do not mistake these subsystem relations for the missing application migration ledger.
- All seven Finance relations currently exist in `public`: `finance_expenses`, `finance_expense_allocations`, `finance_utility_bills`, `finance_utility_bill_participants`, `finance_utility_bill_allocations`, `finance_payments` and `finance_budgets`. All seven have RLS enabled.
- These Finance relations contain non-zero row counts (4 expenses, 4 expense allocations, 2 utility bills, 2 bill participants, 2 bill allocations, 1 payment and 5 budgets). No row contents were read, modified or deleted.
- Finance RPCs and trigger/helper functions also exist, including `record_finance_payment`.
- The hosted `record_finance_payment` identity signature has eight arguments and includes `p_idempotency_key uuid`. The current repository migration `00013_finance_budgets_and_rpc.sql` defines a seven-argument signature ending at `p_note text`. This is a concrete source-to-hosted signature discrepancy.
- The Chores relations `chores`, `chore_assignments`, `chore_availability`, `chore_availability_visible` and `chore_exchanges` remain absent.

Interpretation and required response:

1. The earlier statement that only 00001–00007 were manually deployed is not sufficient to describe the current hosted schema. Finance objects and user data are present even though the repository manifest still lists 00010–00013 as not deployed.
2. The Finance objects may have been created by a later manual deployment or by separately applied SQL; their provenance and exact source identity are not established by this read-only inspection.
3. Do **not** mark 00010–00013 applied, replay them, drop/recreate them, alter their functions, or clean their data as part of Chores deployment preparation.
4. Do **not** proceed with the earlier seven-version ledger-repair procedure until the Finance objects, their data, the eight-argument payment RPC and the actual deployed SQL provenance have been reconciled against immutable repository sources.
5. Preserve all hosted Finance data. No table rows or schema objects were changed during this inspection.
6. Chores 00020–00024 remain absent and undeployed. Their deployment remains blocked until a complete, reviewed application migration baseline and safe ledger adoption plan exist.

This is a **read-only observation**, not a determination that any Finance feature is safe, correct or production-accepted. It is a newly discovered migration-history/schema-drift blocker. Obtain a schema-only backup/export and investigate source provenance before any metadata repair or DDL.


This is a future metadata-only operation requiring separate explicit authorisation. Seven migrations were manually deployed as the reviewed bundle. Missing hosted history does not mean an empty schema. Do not replay DDL, run reset, perform an unreviewed pull/push, rename applied sources or manually INSERT fabricated ledger rows.

## Required tooling pin and version verification

The required version for this prepared procedure is **Supabase CLI 2.122.1 exactly**. Do not use latest, a floating v2 channel or v3 with this procedure. The official [2.122.1 maintenance release](https://github.com/supabase/cli/releases/tag/v2.122.1) exists; [the v3 migration notice](https://supabase.com/changelog/supabase-cli-v3) documents changed target/default/confirmation behaviour, which is why this plan pins an explicit v2 version. The pin is a preparation decision, not a claim that this version is installed or has passed the repository's short-identifier rehearsal. No CLI is currently available on PATH in this session.

In a separately approved operator/tooling environment, obtain the trusted official 2.122.1 executable, record its publisher archive checksum and verify the extracted binary/version. No package/dependency/configuration installation was made in the candidate. Before any project access, run only version/help inspection and require:

~~~powershell
$cli = '<absolute path to the verified Supabase 2.122.1 executable>'
if ((& $cli --version).Trim() -ne '2.122.1') { throw 'Wrong CLI version; stop' }
& $cli migration list --help
& $cli migration repair --help
& $cli db push --help
~~~

Review help/target semantics and controlled environment variables privately. A newer CLI or changed flag syntax requires a revised approved plan; do not improvise around a mismatch. General [migration repair documentation](https://supabase.com/docs/reference/cli/supabase-migration-repair) explains applied/reverted metadata operations, but its current default-version examples must not override the pinned binary's verified help. No repair command below is authorised now.

## Exact intended source-to-ledger map

| Repository identifier | Immutable filename | Intended hosted version string | SHA-256 |
|---|---|---|---|
| 00001 | 00001_core_tables.sql | 00001 (subject to pinned-tool rehearsal) | 1348250cd2300ec3256af38b63e34951a8e0809852305a9ebdd580a67fa8a753 |
| 00002 | 00002_updated_at_triggers.sql | 00002 (subject to pinned-tool rehearsal) | 6756e2086f4d4dc2033c127ad721f32063b1b825c7074e5f77bad5d45257ec93 |
| 00003 | 00003_rls_policies.sql | 00003 (subject to pinned-tool rehearsal) | faa984ec9425f40a673106e7e142bf6a4ed31f951e3021f40866ac23a3ffebd7 |
| 00004 | 00004_auto_profile.sql | 00004 (subject to pinned-tool rehearsal) | 3d1350980a84cceb4cb8cf7cc0bf631ebbf2dba7b5e18a5afc83d491af56518c |
| 00005 | 00005_security_corrections.sql | 00005 (subject to pinned-tool rehearsal) | 5e381d0de6b0a816579b784443e2391d813e69d851882e8e06c2fc6529975bf2 |
| 00006 | 00006_hardened_profile_trigger.sql | 00006 (subject to pinned-tool rehearsal) | cb47a427e9ff19e3889029693f9ca0fad1ef1dc57ab914f3f4ff0a7a0847141e |
| 00007 | 00007_database_recovery.sql | 00007 (subject to pinned-tool rehearsal) | 186485b1eb48e45a26e3427cad2cae5ccc4def37ed59e341f6acf511176cb47a |

Each intended version is text with leading zeros preserved. The hosted ledger must be inspected; these are intended mappings, not a claim about its current rows. No timestamp aliases are invented. [The bundle/source manifest](DATABASE_MIGRATION_MANIFEST.json) is the source-identity evidence.

## Prerequisites and current ledger inspection

1. Verify the intended hosted project identity with the operator; preserve deployment/catalogue evidence and all eight hashes. Use a separate tooling checkout/work area; protect the original/candidate and local configuration.
2. Read current schema, extensions, effective RLS/grants/functions and constraints using the approved read-only catalogue procedure. Inspect whether supabase_migrations.schema_migrations exists and, if present, its actual version/name rows. If absent, record that fact without creating it merely to inspect. Do not use db pull as a read-only shortcut.
3. Pin/check 2.122.1, then rehearse its parsing/listing/repair semantics for these seven short filenames on a disposable environment. Require that strings 00001–00007 are recognised distinctly and sorted correctly. If date parsing or normalisation strips/changes identifiers, stop and obtain an explicit baseline-map decision; do not rename sources.
4. Review project linkage requirements, credentials and config side effects separately. Neither publication approval nor this documentation authorises linking, login, installing tooling or changing remote metadata. Never put credentials in arguments/output committed to the repository.
5. Compare local source identity, actual hosted schema and actual ledger. Existing unexpected versions, divergent schema or ambiguous deployment evidence require investigation, not repair to conceal differences. Calculate only missing verified-applied versions; do not blindly rewrite entries already correct.

## Separately approved reconciliation and verification

After the exact target/version map and missing rows are approved, use only the pinned CLI's supported migration repair applied-status operation for those missing versions. This is a ledger metadata write and may create the history table; it must execute no application DDL. Do not mark unexecuted feature migrations applied, revert unrelated versions, squash sources or issue raw ledger INSERTs. Capture a private pre-change ledger export and sanitised exact-version execution record.

After successful adoption, inspect the actual ledger and supported migration list again. Require a one-to-one match for the seven deployed versions/hashes and preserve any separately understood legitimate later history. Run a reviewed supported db push dry-run only after its target/read-only semantics are confirmed: it must propose **no initial 00001–00007 DDL**, seeds, roles or other unexpected changes. Recheck schema/grants against the preserved baseline. No actual push is part of adoption.

Immediate stop: wrong target or CLI; failed short-ID rehearsal; altered source/bundle hash; unknown/missing schema; unexpected ledger rows; credential/authentication problem; request for initial replay/reset; repair proposes DDL or unapproved versions; partial/uncertain metadata result; dry-run proposes initial or unrelated changes. Preserve evidence and inspect partial state before another attempt. Do not assume the CLI operation is atomic across all versions or that a history edit rolls back schema changes.

Status: procedure prepared, exact pin/map documented; installation/rehearsal/current hosted ledger/repair remain NOT RUN and separately authorised. This is a future operational gate, not a blocker to publishing already-deployed source. Coordinate adoption before future automated feature migrations; cleanup is independent. See [release review](DATABASE_RELEASE_REVIEW.md) and [cleanup plan](CONTROLLED_TEST_DATA_CLEANUP.md).


## Additional security finding — Finance table grants (read-only, 8 December 2026)

The hosted Finance tables are owned by `postgres`. Direct privilege inspection using `has_table_privilege` and `pg_class.relacl` found the following effective privileges on **all seven** Finance tables:

- `anon`: `TRUNCATE`, `REFERENCES`, `TRIGGER`, and PostgreSQL 17 `MAINTAIN` are granted; row-level SELECT/INSERT/UPDATE/DELETE are not granted.
- `authenticated`: `TRUNCATE`, `REFERENCES`, `TRIGGER`, and `MAINTAIN` are granted on all seven tables. Row-level DML privileges also vary by table; for example, `finance_payments` has SELECT but not INSERT/UPDATE/DELETE.
- `service_role`: `TRUNCATE`, `REFERENCES`, `TRIGGER`, and `MAINTAIN` are granted.

The `postgres` default table ACL in the hosted public schema grants `Dxtm` to `anon` and `service_role`, and `arwdDxtm` to `authenticated`. In PostgreSQL ACL notation, `D` is TRUNCATE, `x` is REFERENCES, `t` is TRIGGER, and `m` is MAINTAIN. This default ACL is a likely source of the unexpected grants for objects created by `postgres`.

**Security significance:** RLS does not filter or constrain the TRUNCATE privilege. These grants violate least privilege and must be removed from client-facing roles. This inspection proves the PostgreSQL privileges exist; it does not prove that a particular Supabase HTTP endpoint exposes arbitrary TRUNCATE statements. Do not test by attempting a destructive operation.

**Source comparison:** repository migrations 00010–00012 revoke table privileges from `public` and `anon`, while migration 00013 selectively grants ordinary row-level privileges and revokes some DML. The hosted ACLs still contain the extra privileges above, and hosted table/function state differs from the repository source. Exact deployment provenance remains unknown. Treat the hosted schema as drifted until a complete schema-only dump and source comparison are reviewed.

**Prepared but unexecuted SQL proposal:** `supabase/ops/finance_acl_hardening_proposal.sql`. It has explicit preflight checks for the seven expected tables, their `postgres` ownership and RLS status; it revokes only `TRUNCATE, REFERENCES, TRIGGER, MAINTAIN`; and it verifies those privileges are gone. It does not alter ordinary row-level DML grants, policies, functions or data. The script has not been executed or validated against a disposable PostgreSQL instance. It is not a migration and is not included in the migration manifest or fresh-install bundle.

**Required remediation proposal (NOT EXECUTED):**

1. Prepare a reviewed, narrowly scoped ACL-hardening migration for the seven existing Finance tables that revokes `TRUNCATE, REFERENCES, TRIGGER, MAINTAIN` from `anon`, `authenticated`, and `service_role`, preserving existing SELECT/INSERT/UPDATE/DELETE grants and all RLS policies.
2. Review default privileges for the actual object-creating role. Do not globally alter defaults until Core, Finance, and Chores migration grant expectations have been checked.
3. Verify the final privilege matrix using `has_table_privilege` and confirm all intended row-level grants and RPC execution grants remain unchanged.
4. Apply only after schema/data backup, source reconciliation, independent review and explicit deployment approval.

No privilege changes or other hosted SQL were executed during this inspection.

### Additional source-to-hosted Finance differences — 8 December 2026

A targeted read-only comparison of repository migrations 00010–00013 against hosted catalog metadata found further differences:

- `public.finance_expenses` in repository migration 00010 defines a required `paid_by_user_id uuid` column and a corresponding index. The hosted relation has no `paid_by_user_id` column and no matching index.
- Repository migration 00012 defines a globally unique `idempotency_key` and two semantic uniqueness indexes for (expense, payer, amount, date) and (bill, payer, amount, date). Hosted `finance_payments` instead has a unique `(household_id, idempotency_key)` index; the two semantic uniqueness indexes are absent.
- Hosted `record_finance_payment` is an eight-argument SECURITY DEFINER function with idempotent replay handling and parent-row locking. Repository migration 00013 defines a seven-argument version and does not contain that exact implementation.
- Hosted helper/RPC SECURITY DEFINER functions include `search_path=public` or `pg_catalog, public` settings, whereas the repository's 00013 source uses an empty search path for these functions. The public schema currently grants USAGE but not CREATE to `anon`, `authenticated`, or `service_role`; this reduces the immediate schema-object shadowing risk, but the source-to-hosted hardening mismatch still requires review.

These are confirmed catalog/source differences. They do not identify who made the changes or when. Do not attempt to make either side match the other by guessing. Preserve the hosted data and obtain a schema-only export plus the exact SQL/change provenance before preparing a forward-only reconciliation migration. Do not edit the historical 00010–00013 files in place.



## Supabase security/performance advisor snapshot — 8 December 2026

The Supabase project issue checks completed successfully for security, performance and health categories. The warning-level snapshot included:

- **Auth configuration:** leaked-password protection is disabled. Enable it in Supabase Auth password-security settings after product-owner confirmation; no Auth configuration was changed during this inspection.
- **SECURITY DEFINER RPCs:** 15 functions in the exposed `public` schema are executable by `authenticated`. Several are intended application operations (household invitation, membership, Finance writes, and helper RPCs), so the linter warning is not by itself proof of an exploit. Review each function's authorization checks, fixed search path, schema qualification, and whether direct RPC execution is part of the intended API. The Finance functions `record_finance_payment`, `delete_finance_payment`, `update_finance_payment`, `update_finance_expense_allocations`, `update_finance_bill_allocations`, and `is_finance_household_member` are among the affected functions.
- **RLS performance:** five policies on Finance/Core tables re-evaluate auth/current-setting expressions per row; the linter recommends scalar subquery wrapping where semantically correct.
- **Multiple permissive policies:** two allocation tables have overlapping authenticated SELECT policies. Review for redundant policy evaluation; do not merge policies without proving equivalent semantics.

No policy, function, Auth setting, or database object was changed. These warnings are a review queue, not an instruction to indiscriminately revoke expected application RPCs. The complete issue output should be rechecked after any approved schema change.



## Backup prerequisite — Homi Free plan (8 December 2026)

The connected Supabase organization reports the Homi project is on the **Free** plan. Supabase's current backup documentation states that automatic daily database backups are provided for Pro, Team and Enterprise projects; Free projects should maintain manual exports. Therefore, no daily restore point is assumed available for this project.

Before any migration-ledger repair, ACL remediation or Chores DDL:

1. In the Supabase Dashboard, confirm the project reference is `fftzeorgratpytjdntiw` and open **Connect** to obtain the database connection details. Do not paste the database password or connection URI into GitHub, ChatGPT, Codex prompts, logs or committed files.
2. In a trusted local Windows environment, use the pinned/verified Supabase CLI and Docker Desktop to create a logical export using `supabase db dump`. The CLI's dump command filters Supabase-managed schemas; do not substitute a raw whole-project `pg_dump` and assume the same filtering.
3. Produce separate role, public-schema and public-data exports. Store them outside the repository in an access-controlled backup folder. Record the CLI version, export time, project reference, file sizes and SHA-256 checksums. Do not commit the exports.
4. Inspect the schema export for the exact hosted Finance table, index, policy, trigger and function definitions. Inspect the public-data export only locally; do not upload personal or household data into GitHub.
5. Confirm the files are non-empty and can be read/inspected. A dump file existing is not equivalent to a tested restore. If practical, restore to an isolated disposable PostgreSQL 17 database and verify schema/data counts before authorising production changes.
6. Preserve a separate copy of the exports and keep the existing hosted project untouched until the reconciliation plan is independently reviewed.

Suggested command shape (run locally, substitute the connection URI privately, and keep all outputs outside the repository):

~~~powershell
supabase --version
docker info
supabase db dump --db-url "<PRIVATE_CONNECTION_URI>" -f "C:\Homi-backups\roles.sql" --role-only
supabase db dump --db-url "<PRIVATE_CONNECTION_URI>" -f "C:\Homi-backups\public-schema.sql" --schema public
supabase db dump --db-url "<PRIVATE_CONNECTION_URI>" -f "C:\Homi-backups\public-data.sql" --schema public --data-only --use-copy
~~~

The command syntax must first be confirmed against the installed, pinned CLI's `supabase db dump --help`. Do not put the URI literally in a saved script or shell history. Use a secure local credential method appropriate to the installed CLI; if it cannot avoid exposing the URI in process arguments, use a secure terminal session and clear the session afterwards.

Supabase documentation:
- [Database Backups](https://supabase.com/docs/guides/platform/backups)
- [Backup and Restore using the CLI](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)
- [Supabase CLI db dump](https://supabase.com/docs/reference/cli/supabase-db-dump)

**Current status:** backup export NOT obtained; no hosted restore point or export has been verified in this session. The Free-plan finding is why the backup step is an external operator prerequisite, not something the database connector can complete.



### Repository history cross-check — Finance deployment provenance remains unknown

The merged integration review PR #13 (`fix/integration: resolve Finance, Chores and Household review findings`) explicitly states that the Finance migrations 00010–00013 were proposals and that no hosted SQL or migration deployment was performed at that point. The original Developer 02 PR #11 likewise states that no production database migration/deployment was performed. The current hosted project nevertheless contains Finance tables, policies, functions and non-zero Finance data.

This establishes a conflict between the documented deployment history and current hosted state. It does **not** establish whether the objects were subsequently created manually, by another tool/session, or by an unrecorded deployment. Do not attribute the objects to a particular developer or process without evidence. Preserve them and obtain the schema-only export plus deployment/operator history before any migration-ledger repair.

