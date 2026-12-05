# Prepared database foundation publication — not executed

Publication requires the user's explicit approval after final remediation checks. Branch creation, staging, commit, push and PR creation below have **not** been executed. Merge needs its own explicit approval; no merge command is included.

Worktree: C:/Users/HP/Downloads/Hackathon/Homi-database-review (currently detached). Original dirty foundation worktree/branch and other developer refs must remain untouched.

Release branch: **release/database-foundation**. Base: **b015178591efd2c23c3754e0b36fcbd6e3c6a004**. User-provided successful CMD fetch/rev-parse/ls-remote evidence established remote main at this SHA at that verification time; locally cached main and candidate HEAD match. The agent did not repeat authentication. Recheck before publication; stop on any advanced main or existing release branch rather than rebase/reset/overwrite.

Commit message: **feat(database): add validated Supabase household foundation**.

## Exact proposed commit contents

40 paths (9 modified + 31 additions relative to the verified main). Three additions since the 37-file review are the sanitised summary, public cleanup plan and this publication plan. The complete 40-file allowlist is embedded in the command block below; no glob/git add . is used. No new non-documentation source was added by remediation. [Source manifest](DATABASE_MIGRATION_MANIFEST.json), [current review](DATABASE_RELEASE_REVIEW.md) and [validation summary](LIVE_SUPABASE_VALIDATION_SUMMARY.md) define the evidence.

Important byte-preservation detail: existing .gitattributes enables text normalisation; migration 00007 retains CRLF bytes in the reviewed deployment manifest. Ordinary git add can normalise that blob. The future staging recipe explicitly stages all eight immutable manifest files without filters and checks each staged SHA-256, preserving the applied files rather than editing SQL or the manifest. No index/object write was performed while preparing this documentation.

## Future PowerShell commands — only after publication approval

~~~powershell
Set-Location 'C:/Users/HP/Downloads/Hackathon/Homi-database-review'
$approvedBase = 'b015178591efd2c23c3754e0b36fcbd6e3c6a004'
git fetch origin
if ($LASTEXITCODE -ne 0) { throw 'Fetch failed; stop' }
if ((git rev-parse origin/main).Trim() -ne $approvedBase) { throw 'Main advanced; stop for compatibility review' }
if ((git rev-parse HEAD).Trim() -ne $approvedBase) { throw 'Candidate HEAD changed; stop' }
git diff --cached --quiet
if ($LASTEXITCODE -ne 0) { throw 'Unexpected staged changes; stop' }
$localRelease = @(git branch --list release/database-foundation)
if ($LASTEXITCODE -ne 0 -or $localRelease.Count -gt 0) { throw 'Local branch exists/inspection failed' }
$remoteRelease = @(git ls-remote --heads origin refs/heads/release/database-foundation)
if ($LASTEXITCODE -ne 0 -or $remoteRelease.Count -gt 0) { throw 'Remote branch exists/inspection failed' }
git switch -c release/database-foundation
if ($LASTEXITCODE -ne 0) { throw 'Branch creation failed' }

$releaseFiles = @(
    'AGENTS.md',
    'DEVELOPMENT_PROGRESS.md',
    'README.md',
    'docs/ACCOUNT_C_REMAINING_TESTS.md',
    'docs/AUTH_HOUSEHOLD_IMPLEMENTATION_PLAN.md',
    'docs/CONTROLLED_TEST_DATA_CLEANUP.md',
    'docs/DATABASE_MIGRATION_MANIFEST.json',
    'docs/DATABASE_PUBLICATION_PLAN.md',
    'docs/DATABASE_RELEASE_REVIEW.md',
    'docs/DATABASE_VALIDATION.md',
    'docs/LIVE_SUPABASE_VALIDATION_SUMMARY.md',
    'docs/LOCAL_DATABASE_VALIDATION.log',
    'docs/MIGRATION_HISTORY_PLAN.md',
    'docs/SHARED_CONTRACTS.md',
    'docs/TEAM_DEVELOPMENT_RULES.md',
    'package-lock.json',
    'package.json',
    'scripts/build-database-bundle.mjs',
    'scripts/validate-postgresql.mjs',
    'src/services/supabase.ts',
    'src/tests/database-types.test.ts',
    'src/tests/migrations.test.ts',
    'src/tests/supabase-config.test.ts',
    'src/types/database.ts',
    'src/types/index.ts',
    'src/types/supabase.ts',
    'supabase/README.md',
    'supabase/behavioral_tests.sql',
    'supabase/deploy_fresh_database.sql',
    'supabase/migrations/00001_core_tables.sql',
    'supabase/migrations/00002_updated_at_triggers.sql',
    'supabase/migrations/00003_rls_policies.sql',
    'supabase/migrations/00004_auto_profile.sql',
    'supabase/migrations/00005_security_corrections.sql',
    'supabase/migrations/00006_hardened_profile_trigger.sql',
    'supabase/migrations/00007_database_recovery.sql',
    'supabase/preflight.sql',
    'supabase/tests/local_bootstrap.sql',
    'supabase/verify.sql',
    'tsconfig.app.json'
)
git add -- $releaseFiles
if ($LASTEXITCODE -ne 0) { throw 'Staging failed' }

# Preserve exact deployed-source/bundle bytes despite text-normalisation attributes.
$manifest = Get-Content docs/DATABASE_MIGRATION_MANIFEST.json -Raw | ConvertFrom-Json
foreach ($entry in $manifest.files) {
    if ((Get-FileHash -LiteralPath $entry.path -Algorithm SHA256).Hash.ToLowerInvariant() -ne $entry.sha256) {
        throw "Working source hash mismatch: $($entry.path)"
    }
    $blob = (git hash-object -w --no-filters -- $entry.path).Trim()
    if ($LASTEXITCODE -ne 0) { throw 'Raw source blob creation failed' }
    $cacheEntry = "100644,$blob,$($entry.path)"
    git update-index --add --cacheinfo $cacheEntry
    if ($LASTEXITCODE -ne 0) { throw 'Immutable-source staging failed' }
}
$staged = @(git diff --cached --name-only)
if ($LASTEXITCODE -ne 0 -or (Compare-Object ($releaseFiles | Sort-Object) ($staged | Sort-Object))) {
    throw 'Staged allowlist mismatch'
}
node --input-type=module -e 'import fs from "node:fs"; import crypto from "node:crypto"; import cp from "node:child_process"; const m=JSON.parse(fs.readFileSync("docs/DATABASE_MIGRATION_MANIFEST.json","utf8")); for(const f of m.files){const bytes=cp.execFileSync("git",["show",":"+f.path]); if(crypto.createHash("sha256").update(bytes).digest("hex")!==f.sha256)throw Error("Staged migration/bundle hash mismatch");} console.log("Staged immutable hashes PASS");'
if ($LASTEXITCODE -ne 0) { throw 'Staged source verification failed' }
git -c core.whitespace=blank-at-eol,blank-at-eof,space-before-tab,cr-at-eol diff --cached --check
if ($LASTEXITCODE -ne 0) { throw 'Staged whitespace failed' }
# Re-run the approved credential/private-identifier scan on staged blobs and built output;
# stop before displaying the diff if that scan reports any match.
git diff --cached --stat
git diff --cached --name-status
git diff --cached
foreach ($check in @('lint','typecheck','test','build')) {
    npm.cmd run $check
    if ($LASTEXITCODE -ne 0) { throw "Check failed: $check" }
}
node scripts/verify-preview-exclusion.mjs
if ($LASTEXITCODE -ne 0) { throw 'Preview exclusion failed' }
node scripts/build-database-bundle.mjs --check
if ($LASTEXITCODE -ne 0) { throw 'Bundle check failed' }
# Re-run the documented local reference check and confirm exactly 40 staged paths.
git fetch origin
if ($LASTEXITCODE -ne 0) { throw 'Final fetch failed' }
if ((git rev-parse origin/main).Trim() -ne $approvedBase) { throw 'Main advanced; stop' }

# Commit/push only within the explicitly approved publication operation.
git commit -m 'feat(database): add validated Supabase household foundation'
if ($LASTEXITCODE -ne 0) { throw 'Commit failed' }
git show --stat --oneline HEAD
git push --set-upstream origin release/database-foundation
if ($LASTEXITCODE -ne 0) { throw 'Push failed; never force-push' }

# GitHub CLI is available locally, but authentication must be checked by the operator.
gh auth status
if ($LASTEXITCODE -ne 0) { throw 'GitHub CLI auth unavailable; stop before PR creation' }
$prBody = @'
Adds the shared profiles, households, membership and invitation database foundation. Signup creates profiles transactionally; household operations use authorised RPCs, RLS and column privileges. Safe public profiles exclude email, and ownership changes preserve exactly one owner. Shared TypeScript contracts and the typed client support later feature integration.

The seven migrations were already deployed manually. This PR publishes their reviewed source and supporting documentation/tooling; merging must not replay initial migrations or the fresh-install bundle. Source and bundle hashes are preserved, including original migration bytes.

Validation: 120 grouped checks passed (32 preserved A/B groups, 87 actual hosted continuation checks, one local preservation check), with zero FAIL/current BLOCKED. The earlier suite-summary entry is excluded. All three test accounts passed confirmed password-session/server identity verification. Hosted concurrency was not tested; ten previous race scenarios were actual local PostgreSQL with simulated Auth. The candidate passes lint, typecheck, 102/102 unit tests, production build, development-preview exclusion, documentation-reference checks, credential scanning and manifest verification.

User-provided authenticated CMD fetch/ref verification confirmed main at b015178591efd2c23c3754e0b36fcbd6e3c6a004; local cached main and candidate base match. The branch is rechecked before publication and stops if main advances. Documentation includes the completed sanitised validation summary and the final RPC-only privilege matrix.

Scope: core SQL, shared types/client, database tests/tooling, small Node dev-type support and relevant documentation. Existing preview modules and other developers' features are unchanged. Private identifiers/state/credentials, fixture-targeting data, local database binaries and generated build output are excluded. Frontend Auth/provider/callback, active-household context and feature schemas/persistence remain future work.

Migration-history adoption and revised controlled cleanup are preparation only and require separate approval. CLI 2.122.1 is pinned in the history plan; tooling rehearsal/current ledger verification remain future gates. Cleanup preparation accounts for three users, three households, four memberships and four invitations. No history write, cleanup, Auth-setting change or database DDL is performed by this PR.
'@
$prFile = Join-Path $env:TEMP 'Homi_Database_Foundation_PR_Body.md'
[System.IO.File]::WriteAllText($prFile, $prBody, [System.Text.UTF8Encoding]::new($false))
gh pr create --repo kaixin1133/Homi --base main --head release/database-foundation --title 'Add validated Supabase database foundation for Homi' --body-file $prFile
if ($LASTEXITCODE -ne 0) { throw 'PR creation failed/uncertain; inspect before any retry' }
# Stop for review. No merge, cleanup or migration-history operation.
~~~

## PR and merge review

PR title: **Add validated Supabase database foundation for Homi**. The exact final body is in the prepared command's multiline prBody value. It describes database source publication, not a new deployment or complete frontend release.

Before any separately approved merge: confirm latest-main compatibility, exact 40-file scope and staged immutable hashes; scan staged/committed files for private content; verify 120-count derivation and 102 unit results; confirm all documentation links and operational disclaimers; inspect the final PR commit and require explicit owner approval. Do not publish exact private cleanup targets or raw original validation state/evidence.

After an approved merge, fetch and record the merged SHA in a new detached verification worktree, leaving original/candidate worktrees intact. Check the committed source/bundle bytes against the manifest before considering any checkout line-ending differences. Install the exact lockfile using documented setup and run lint/typecheck/unit/build/exclusion/bundle/ref/credential checks. Inspect actual merged scope and production route behaviour; the Auth guard/context still awaits implementation. Do not run account-creating test harnesses or replay migrations. History adoption and cleanup keep their own approval gates.

See [the validation summary](LIVE_SUPABASE_VALIDATION_SUMMARY.md), [history preparation](MIGRATION_HISTORY_PLAN.md) and [cleanup preparation](CONTROLLED_TEST_DATA_CLEANUP.md). No commands in this document were executed during remediation.
