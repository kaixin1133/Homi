# Prepared migration-history adoption — not executed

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
