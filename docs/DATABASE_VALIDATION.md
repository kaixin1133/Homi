# Database validation — current evidence and safe reproduction

The seven sources were manually deployed to the intended Homi project. Sequential hosted validation completed: 120 grouped PASS, zero FAIL/current BLOCKED; [count derivation and scope](LIVE_SUPABASE_VALIDATION_SUMMARY.md). Actual Auth/PostgREST tests are distinct from static unit checks and local simulated Auth. No migration, Auth operation or hosted test is rerun merely by publishing source.

## Local PostgreSQL evidence

The included [execution log](LOCAL_DATABASE_VALIDATION.log) records PostgreSQL 17.12: all seven individual sources, separate generated-bundle installation, effective privilege/catalogue assertions, restricted-role behaviour, identical schema dumps, and ten concurrency schedules (five on each disposable database). The original 00005 role-type compilation failure was reproduced and repaired with %TYPE before deployment; the applied source is now immutable. The cluster was stopped.

For a separately authorised local reproduction, set HOMI_PG_BIN to a trusted portable PostgreSQL installation and run scripts/validate-postgresql.mjs from the candidate root. The runner creates a random-password SCRAM loopback-only cluster at its configured local temporary path, two databases and independent race sessions, then stops the cluster. It must never consume production credentials. This Windows-specific path is a portability limitation, not a hosted configuration instruction. No binaries or temporary clusters are included in publication.

The bootstrap simulates auth.users/auth.uid() and restricted roles; it does not verify GoTrue, JWT signatures, email confirmation, PostgREST or managed platform configuration. The previously recorded ten races cover Core invitation generation/redemption, competing owner transfers, and removal/transfer in both orders. PR #12 extends the runner with six Chores races: assignment versus member departure, assignment versus availability approval, and completion versus archive, each in both lock orders. These new Chores schedules are code coverage only until the updated runner is executed and a fresh log is reviewed; they are not included in the earlier ten-race evidence. The race assertions check final state and expected errors, not universal deadlock freedom.

## Candidate checks

Run lint, typecheck, unit tests (102 expected), production build, scripts/verify-preview-exclusion.mjs and scripts/build-database-bundle.mjs --check. Unit migration tests include historical-source/static assertions; the final security matrix comes from the cumulative sequence through 00007 and actual database evidence. Check all immutable source/bundle hashes against [the manifest](DATABASE_MIGRATION_MANIFEST.json).

Credential inspection covers source and production output, exact privately retained values and token/private-key/connection patterns. No private state, accounts, fixture IDs or local binaries belong in the candidate. Generated dist output remains ignored.

## Managed-project precautions

Do not run deploy_fresh_database.sql or the initial migrations on the already-deployed project. Local bootstrap and behavioural SQL are exclusively disposable-local fixtures. supabase/verify.sql is read-only catalogue/effective-privilege output with partial assertions; review every result grid rather than treating it as exhaustive RLS proof. Any future hosted access must target the verified project and respect its own authorisation.

Hosted concurrency was not tested. Failed invitation abuse controls, frontend Auth/callback/context and feature-specific RLS/schema work remain outside this tested scope. [History adoption](MIGRATION_HISTORY_PLAN.md) and [test-data cleanup](CONTROLLED_TEST_DATA_CLEANUP.md) are prepared only and require separate approval. See [release review](DATABASE_RELEASE_REVIEW.md).
