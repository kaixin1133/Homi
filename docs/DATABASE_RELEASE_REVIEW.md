# Database foundation — final documentation remediation

Current decision: **GO for source publication readiness, subject to the final checks below passing on this documentation-only candidate. Publication itself is not authorised.** This is readiness for the tested database foundation scope, not a complete production application/security claim.

## Base verification and provenance

User-provided evidence: authenticated Windows CMD git fetch origin succeeded; git rev-parse origin/main and git ls-remote origin refs/heads/main both returned b015178591efd2c23c3754e0b36fcbd6e3c6a004. Local cached origin/main and candidate base/HEAD independently match that SHA. This records remote identity at the time of the user's manual verification, not a new agent-performed fetch. No environment-limited authentication retry was made. No rebase or reconstruction is required for that verified base.

The unrelated Developer 03 cached branch advanced to 54d1913; it was not merged, edited or incorporated. Original feature/database-foundation remains at 06230fc with its dirty worktree/private evidence intact. The candidate remains detached until explicit publication approval. If remote main advances later, stop for the narrowly scoped compatibility review specified in [the publication plan](DATABASE_PUBLICATION_PLAN.md); do not silently synchronise.

## Remediation scope and implementation integrity

Only Markdown documentation was modified in this remediation. Current status/counts, missing references, final 00007 privileges, operational gates and application dependencies were corrected. Added [the sanitised final summary](LIVE_SUPABASE_VALIDATION_SUMMARY.md), [the cleanup plan](CONTROLLED_TEST_DATA_CLEANUP.md) and [the exact publication plan](DATABASE_PUBLICATION_PLAN.md).

All existing non-documentation files must byte-match the pre-remediation candidate snapshot, including SQL, types, application source, tests, dependency files, local execution log and deployment manifest. All seven source/bundle hashes must match original/deployment evidence. Inherited preview files/routes/guards and other developers' implementations remain unchanged. Generated ignored build output is verification output only.

## Evidence and final verification

The recorded suite is 32 A/B groups + 87 actual hosted checks + one local preservation check = 120 PASS, zero FAIL/current BLOCKED. The earlier summary is excluded. A/B/C genuine authentication and expected database isolation/permission/integrity paths passed; original evidence remains preserved. Hosted concurrency was not tested; ten earlier scenarios were local PostgreSQL with simulated Auth. [Detailed scope and limits](LIVE_SUPABASE_VALIDATION_SUMMARY.md).

Final gates for this remediation: lint, typecheck, 102/102 unit tests, production build, preview exclusion, credential/identifier scan of source/build, all local documentation references, Git diff inspection, non-documentation hash preservation, and seven-source/bundle verification. The final execution receipt is recorded in the external remediation report; if any gate fails, the GO decision above does not apply.

## Separate future operations and application dependencies

[History adoption](MIGRATION_HISTORY_PLAN.md): pinned CLI 2.122.1 and exact seven-version map prepared; tooling rehearsal/current ledger inspection/repair not executed and require separate approval before future automated migrations.

[Cleanup](CONTROLLED_TEST_DATA_CLEANUP.md): three-user/three-household/four-membership/four-invitation recorded scope reconciled, including four previously omitted identifiers; exact private targeting is prepared outside the candidate. Fresh live inventory/dependency review and separate execution approval remain mandatory. The SQL rehearsal, COMMIT and Auth deletion have not run.

Auth UI/providers/callback and active-household context/loaders remain unimplemented; Finance/Chores/Household feature schemas/persistence await independent work. Manual Database types are not generated relationship/permission guarantees. Do not replay deployed migrations, expose private fixture data, or implement features as part of publication.

Proposed branch: release/database-foundation. Proposed commit: feat(database): add validated Supabase household foundation. [Exact allowlist, commands, PR body and verification gates](DATABASE_PUBLICATION_PLAN.md). No commit, push, PR creation, merge, history write, cleanup, Auth setting change or new registration occurred in this remediation.
