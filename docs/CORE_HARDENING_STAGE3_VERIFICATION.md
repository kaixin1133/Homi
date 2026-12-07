# Core hardening Stage 3 - verification and preservation receipt

Date: 6 December 2026 (MYT). Workspace: `C:/Users/HP/Downloads/Hackathon/Homi-core-hardening`.
Branch: `fix/core-auth-household-lifecycle`. HEAD: `9277baf9615022c8cb7943deebb3758916d92284`.
Status: Stage 3 scoped acceptance PASS after fresh final verification and integrity checks. No Stage 4, publication or hosted database operation is authorised by this receipt.

## Saved implementation and resumed scope

The interrupted Stage 3 implementation was preserved. This resume changes documentation only and adds this receipt; no application or test implementation was regenerated.

The SDK adapter propagates returned/thrown sign-out errors using safe idempotent classification. AuthProvider reconciles failures through SDK getSession and server getUser, preserves Stage 2 lifecycle/profile guards, joins duplicate logout calls, and orders provider-managed auth mutations. Profile and Setup share a guarded logout action with loading, safe feedback, explicit retry and current-operation navigation.

| Outcome | Actual implementation contract |
| --- | --- |
| Successful current logout | Clear verified user/profile; existing HouseholdProvider masks and clears active household, memberships, members and role. |
| SDK failure, verified current identity | Retain that identity and its validated scope; reject with safe error. No automatic logout retry. |
| SDK failure, verified different identity | Invalidate old profile/scope, adopt verified identity and load its own data; still reject logout. |
| SDK failure, absent SDK session | Clear verified scope, but reject and report the SDK failure rather than claim success. |
| Session inspection/verification fails or identities mismatch | Fail closed: clear verified identity/scope, reject SESSION_UNCONFIRMED; do not delete SDK storage. |
| Newer sign-in/action | Discard obsolete error/result and reject old logout with SUPERSEDED; old UI callbacks cannot navigate over newer identity. |
| Same-user token/metadata update | Do not suppress a genuine logout error or overwrite newer metadata with stale verification. |
| Missing SIGNED_OUT while new login is queued | Clear confirmed absent SDK scope before queued login; reject old caller as superseded. |
| SIGNED_OUT during failure inspection | Keep authoritative signed-out scope; discard stale verified-user response and report current SDK failure. |

Required additive contract: `AuthContextValue.signingOut: boolean`; safe errors `SUPERSEDED` and `SESSION_UNCONFIRMED`. Existing `signOut(): Promise<void>` rejects on failure/supersession. HouseholdRefreshResult and shared database types are unchanged by Stage 3.

## Fresh verification commands and collected results

These are newly executed against the saved final implementation during this resume. Older 374/376-suite checkpoints and the disconnected final run are not counted as fresh verification.

| Command | Result |
| --- | --- |
| `npm run test` | PASS - 377/377 tests, 30 files, exit 0 |
| Targeted command below | PASS - 128/128 tests, 12 files, exit 0 |
| `npm run lint` | PASS - exit 0 |
| `npm run typecheck` | PASS - exit 0 |
| `npm run build` | PASS - exit 0 |
| `node scripts/verify-preview-exclusion.mjs` | PASS - production graph/JavaScript excludes development previews, exit 0 |
| `node scripts/build-database-bundle.mjs --check` | PASS - seven migrations, exit 0 |
| `git diff --check` | PASS - exit 0, including final documentation |

```powershell
npm run test -- src/tests/auth-signout.test.tsx src/tests/auth-signout-service.test.ts src/tests/auth-signout-ui.test.tsx src/tests/auth-provider.test.tsx src/tests/auth-lifecycle-races.test.tsx src/tests/auth-service.test.ts src/tests/profile-page.test.tsx src/tests/household-integration.test.tsx src/tests/household-provider.test.tsx src/tests/household-routing.test.tsx src/tests/household-refresh-consumers.test.tsx src/tests/household-setup.test.tsx
```

The 377 tests comprise the previous 338 cases plus 39 Stage 3 regressions (25 provider, nine service, five UI). All authentication/database integration tests here use mocks; no new live account, fixture, SQL or hosted Supabase check was performed.

Historical initial Stage 3 run: 42 PASS / 3 FAIL from the provider-free refresh consumer fixture lacking the newly shared logout action's direct auth-hook mock. That fixture was corrected without removing assertions. This is historical, not a failure of the resumed verification.

Raw verification output was also collected to uniquely named Homi-stage3-tests-* and Homi-stage3-build-* logs in the execution environment's temporary directory. Logs are diagnostic artifacts outside the repository, not publication files or long-term evidence guarantees.

## Stage 2 preservation

The original Stage 1 snapshot remains unavailable; no historical Stage 1 byte identity is claimed. The separate [Stage 2 corrective baseline](CORE_HARDENING_STAGE2_SHA256_BASELINE.md) is preserved and was not rewritten.

Stage 2 baseline document SHA-256: `6318acce6b990a7603148b7a0cf5ccdfe9cd89f8d2a578d984ea7de2ff436ac4`.

Fresh comparison of its 16 entries: 11 remain byte-identical, including HouseholdProvider, household contracts and barrel exports, management page and Stage 2 lifecycle/service regression files. Five differ for authorised Stage 3 dependencies:

| File | Reason |
| --- | --- |
| src/auth/AuthProvider.tsx | Logout reconciliation, auth mutation ordering and guarded state transitions. |
| src/auth/auth.service.ts | SDK failure propagation, safe classification and session inspection. |
| src/pages/HouseholdSetupPage.tsx | Shared logout feedback/loading/navigation action. |
| src/tests/contracts-compile.test.tsx | Required signingOut context fixture and key assertion. |
| src/tests/household-refresh-consumers.test.tsx | Direct auth-hook mock for the shared logout action; refresh assertions preserved. |

The earlier 16/16 pre-Stage-3 match is historical preflight evidence, not a claim that all entries still match after authorised Stage 3 edits. All five original untracked files remain present; the consumer fixture has the disclosed compatible mock addition.

## Complete cumulative changed-file inventory

28 paths: 18 modified tracked files, ten new untracked files, zero deletions, no staged changes. This includes prior Stage 1/2 work; it is not a 28-file Stage 3 rewrite.

| Status | File | Scope |
| --- | --- | --- |
| Modified | DEVELOPMENT_PROGRESS.md | Stage 3 implementation/documentation |
| New, untracked | docs/CORE_HARDENING_STAGE2_SHA256_BASELINE.md | Preserved prior work |
| New, untracked | docs/CORE_HARDENING_STAGE3_VERIFICATION.md | Stage 3 implementation/documentation |
| Modified | docs/CORE_INTEGRATION_RELEASE_SUMMARY.md | Stage 3 implementation/documentation |
| Modified | docs/SHARED_CONTRACTS.md | Stage 3 implementation/documentation |
| Modified | src/auth/auth.service.ts | Stage 3 implementation/documentation |
| Modified | src/auth/auth.types.ts | Stage 3 implementation/documentation |
| Modified | src/auth/AuthProvider.tsx | Stage 3 implementation/documentation |
| New, untracked | src/auth/useSignOutAction.ts | Stage 3 implementation/documentation |
| Modified | src/household/household-context.types.ts | Preserved prior work |
| Modified | src/household/household.types.ts | Preserved prior work |
| Modified | src/household/HouseholdProvider.tsx | Preserved prior work |
| Modified | src/household/index.ts | Preserved prior work |
| Modified | src/pages/HouseholdManagementPage.tsx | Preserved prior work |
| Modified | src/pages/HouseholdSetupPage.tsx | Stage 3 implementation/documentation |
| Modified | src/pages/ProfilePage.tsx | Stage 3 implementation/documentation |
| Modified | src/tests/auth-harness.ts | Stage 3 implementation/documentation |
| New, untracked | src/tests/auth-lifecycle-races.test.tsx | Preserved prior work |
| Modified | src/tests/auth-pages.test.tsx | Preserved prior work |
| New, untracked | src/tests/auth-service.test.ts | Preserved prior work |
| New, untracked | src/tests/auth-signout-service.test.ts | Stage 3 implementation/documentation |
| New, untracked | src/tests/auth-signout-ui.test.tsx | Stage 3 implementation/documentation |
| New, untracked | src/tests/auth-signout.test.tsx | Stage 3 implementation/documentation |
| Modified | src/tests/contracts-compile.test.tsx | Stage 3 implementation/documentation |
| Modified | src/tests/household-integration.test.tsx | Preserved prior work |
| New, untracked | src/tests/household-refresh-consumers.test.tsx | Stage 3 implementation/documentation |
| New, untracked | src/tests/household-refresh-contract.test.tsx | Preserved prior work |
| Modified | src/tests/invitations.test.tsx | Preserved prior work |

## Current source/test byte checkpoint

23 changed source/test files. Raw working-tree SHA-256 values follow; documentation and this receipt are excluded to avoid self-reference. Git line-ending conversion can alter these hashes; investigate mismatches rather than silently replacing the checkpoint.

| File | SHA-256 |
| --- | --- |
| src/auth/auth.service.ts | 4f76bece22e415bc5f5852694b3942a70c479ca010d96a45bf866d2b054d27d3 |
| src/auth/auth.types.ts | 54e9f2e754feb7fc0c82c6794dc4c4ba73eb9d66c903305cc0654b612b2390d3 |
| src/auth/AuthProvider.tsx | 6a8cef3e5e6a6496af6a58e90c934ded71cfa415c698ac9975ee8087f39d0d5b |
| src/auth/useSignOutAction.ts | 3eaf38e8af30bdec298f69335c6df456fb4b5627cead8a3aa0b2993f85e3be85 |
| src/household/household-context.types.ts | 6ede2727c50ce962a4aec988e0035852fe517ee1baae103142c9636dd2a670f4 |
| src/household/household.types.ts | 39d1b1a550b35a6d02d2fcc956f83211765d7ed8649f7310282f8e9541a5b1c7 |
| src/household/HouseholdProvider.tsx | 285eb29c8141d82df8c32e5906ad56636a0cd84f5df9d9e6c95eba2ba1499f6b |
| src/household/index.ts | 76afb1310577e823c82803d3bd6d96f3e9d9e3a25feac3f1cc8e8546f05896d8 |
| src/pages/HouseholdManagementPage.tsx | c5fdb4ef3988ad1add4cb0c987954f1cc36da54d32e2f80418d56fe3c4cd48cd |
| src/pages/HouseholdSetupPage.tsx | 8039c721973826722d8f2ac217a3a44ee43104112a7c2e933b5e847aa5e4e27b |
| src/pages/ProfilePage.tsx | 3da22e5793a5f3786522a236e668fb163289902ba63363ecf3b3df5198ae21c6 |
| src/tests/auth-harness.ts | 8bc18a2c2c60a34f71fc897ed8e8919e8532f00d4557182bd3cd4d61476095fe |
| src/tests/auth-lifecycle-races.test.tsx | b4731074523e65666a3d54dcb2106430811e78d5adff205a8cac00fa4c2cdc55 |
| src/tests/auth-pages.test.tsx | a15b6bec1a048fc43c2edcf4d255f5784be6633fecbf20ba55c0e6af0e5f6613 |
| src/tests/auth-service.test.ts | 126c6501ab110f52aea92d2e68289de35d999e44c229f3b4625127cb4ad15a51 |
| src/tests/auth-signout-service.test.ts | b04539c8676a0119b67cd8d05cfffcb30eb02536d11e125edc98bdbee04045d2 |
| src/tests/auth-signout-ui.test.tsx | 0808eb20af5fec8c05e341f39eb5d9adf747714f23946d0edd66d50a0ee24c13 |
| src/tests/auth-signout.test.tsx | 4d64e8dc9135be2903ea6a871c7ee19de49d8d89fd124a2ae9c22af2c43d432d |
| src/tests/contracts-compile.test.tsx | 4e5ecfdd87b273cbf1a228d685492a7fed42820e8a9623cab907c6cb27758bd4 |
| src/tests/household-integration.test.tsx | f1f137cb3e04f0c47f38a842221f05357ba4405ef7eaf35ede015d792ad7539b |
| src/tests/household-refresh-consumers.test.tsx | c5a5280ccdee5e02041e08727e0ad749b3f4b8479bc1b4ac2f9c396676895e62 |
| src/tests/household-refresh-contract.test.tsx | dded4abb9f9438ae4f52d768e17d5e27a0f7898688db9181ee196a6861d434ba |
| src/tests/invitations.test.tsx | 39fc7c864db5b3ae231b546d8b9d57aed1e48978b633b598e017d0caae19acf9 |

Read-only future comparison, run from the verified worktree:

```powershell
$ErrorActionPreference = 'Stop'
$receiptCount = 0
Get-Content -LiteralPath 'docs/CORE_HARDENING_STAGE3_VERIFICATION.md' | ForEach-Object {
  if ($_ -match '^\| (src/[^|]+) \| ([0-9a-f]{64}) \|$') {
    $receiptPath = $Matches[1]
    $expectedHash = $Matches[2]
    if ((Get-FileHash -LiteralPath $receiptPath -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expectedHash) {
      throw "Source hash mismatch: $receiptPath"
    }
    $receiptCount += 1
  }
}
if ($receiptCount -ne 23) { throw "Unexpected source checkpoint count: $receiptCount" }
Write-Output "PASS: $receiptCount source/test hashes match"
```

## Integrity review and known limitations

Final resumed integrity checks passed: 23/23 source/test hashes match this receipt; the exact 28-file working-tree inventory is accounted for; 17 local Markdown links across the updated documents resolve; credential signature findings are zero; the index is empty; branch/HEAD remain unchanged; final whitespace check exits 0. The Stage 2 baseline document hash remains the value recorded above. Documentation-only finalisation followed the successful test/build runs; the 23 source/test hash matches confirm no implementation changed after those runs.

Changed-file allowlist inspection found no unrelated feature modules, demo implementation, migrations, shared database types, dependency changes or sensitive/generated files. Credential signature scanning of changed tracked and untracked text found no matches for JWT/private-key, Supabase secret, GitHub-token or AWS-key signatures. Synthetic test passwords/accounts are test fixtures, not live credentials; this is a scoped scan, not proof that every possible secret format is detectable.

No SQL, Supabase deployment/settings change, live fixture creation, cleanup, reconciliation, commit, push, merge, reset, stash or branch/worktree replacement was executed. The seven-migration bundle consistency check does not independently verify current hosted schema/history.

A never-settling SDK request can keep the operation and queue pending; no arbitrary timeout was introduced. Provider queue guarantees apply to provider-managed mutations, not direct SDK callers or other tabs. Unconfirmed inspection intentionally hides a possibly valid SDK identity until an authoritative event or explicit authentication verifies scope. Global server revocation semantics and real multi-tab timing were not newly live-tested. Stage 4 household switching races remain outside this stage.

Stage 3 meets its scoped acceptance criteria. No current test, lint, typecheck or build failure remains. The working tree is safe to preserve for separately authorised Stage 4 work; this is not publication approval or certification of complete Core hardening. Stage 4 requires explicit authorisation and has not begun.
