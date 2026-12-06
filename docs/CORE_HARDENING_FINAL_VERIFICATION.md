# Core hardening final release verification

Date: 7 December 2026 (MYT).
Branch: `fix/core-auth-household-lifecycle`.
Pre-publication HEAD and verified remote main: `9277baf9615022c8cb7943deebb3758916d92284`.

## Acceptance and scope

Stages 1–4 and corrective findings C1–C3 passed independent review. Developer 01 explicitly authorised release preparation, commit, branch publication and a dedicated PR; merging remains unauthorised. This preparation changes documentation only and preserves all 28 approved runtime/test file hashes. No implementation was regenerated.

The implementation provides structured refresh outcomes; authentication/bootstrap/profile revision guards; sign-out error and session reconciliation; identity-owned household state, selection generations and scoped mutation follow-up. C1 binds readiness to identity epochs; C2 binds logout errors to identity generations; C3 separates revocation errors from list loading errors.

## Newly executed verification

| Command | Actual result |
|---|---|
| npm run test | PASS: 411/411 tests, 31 files |
| npm run lint | PASS |
| npm run typecheck | PASS |
| npm run build | PASS: 2302 modules |
| node scripts/verify-preview-exclusion.mjs | PASS |
| node scripts/build-database-bundle.mjs --check | PASS: seven migrations |
| git diff --check | PASS |

Focused C1–C3 rerun: four tests PASS across three files; 46 unrelated cases skipped by the name filter. The complete 411-test run above includes those cases without filtering.

Production JS: `index-B6knkb1Z.js`, 408.58 kB (gzip 124.03 kB). These are local unit/build checks; no new hosted validation was performed. The prior 120 live checks are historical evidence, not newly executed tests.

## Preservation and line endings

All 28 raw source/test SHA-256 values match the approved Stage 4 “Corrective final” checkpoint. The Stage 2, Stage 3 and Stage 4 receipts remain unchanged in the existing working tree. The original Stage 1 snapshot is unavailable; historical comparison against it remains unverifiable.

Git has core.autocrlf=true. Existing working files include CRLF and mixed line endings. Normal staging stores canonical LF bytes; original raw-byte receipts describe their original working-tree bytes, not a portable Git-blob baseline. No immutable migration or manifest is rewritten. The following additional canonical hashes make this distinction explicit. Staged and committed bytes must match the canonical column.

| Source/test path | Verified raw SHA-256 | Canonical LF SHA-256 |
|---|---|---|
| src/auth/AuthProvider.tsx | 6a8cef3e5e6a6496af6a58e90c934ded71cfa415c698ac9975ee8087f39d0d5b | 86e3498aafee76e5cac6a4ba4946c3441b84d7b140619de17605b6d18af5f583 |
| src/auth/auth.service.ts | 4f76bece22e415bc5f5852694b3942a70c479ca010d96a45bf866d2b054d27d3 | 77cd99aba090645a7485681ae4148ff90a09a8f5cbf5e60604c1f2c196a14405 |
| src/auth/auth.types.ts | 54e9f2e754feb7fc0c82c6794dc4c4ba73eb9d66c903305cc0654b612b2390d3 | e58bf4191a09e220404e5fdc966ae3360166f5cc7de5b3260b77d016fda51c96 |
| src/auth/useSignOutAction.ts | 6330531e25dde5b75543f9ab1f17bf152102f2a9fd2d624147840b6fb468c67f | 6330531e25dde5b75543f9ab1f17bf152102f2a9fd2d624147840b6fb468c67f |
| src/components/layout/HouseholdSwitcher.tsx | 21d06ee5f421e541e6fd7df461fee562228b105002d678e0b43166f42dc822fe | d76be31b7521553716ec82552d16ded52db4d3a006777eed9d65d66948c0a18c |
| src/household/HouseholdProvider.tsx | 58b79ff811d079cbcaeea1c05ecd8f4f8d3d4c099c6bff8851d4b1577ab3e35d | 28db415c31fc9f19592a6a0538c4f4cf480ec8d9ffc3a6a21c778baf94456abe |
| src/household/household-context.types.ts | 7c2ded2da069a1d18764ed3152906157684eaf8cf04a399413b393f5855d99d8 | 80551ae39279658e9300c70bb802979d89759be8c2e1cd0e34f37677423cfa22 |
| src/household/household.types.ts | 39d1b1a550b35a6d02d2fcc956f83211765d7ed8649f7310282f8e9541a5b1c7 | e330a082d7aee5be14b393c5df4e0867aeafc2ae5c6482c314ca4f5611c85be4 |
| src/household/index.ts | ae6eba6bc24e194a99889507f96d8c5e0713e6b9ce11f0645ffa5a47adcda992 | 724802e06b550ed8d01a87ea7f7cc4de622f6d26ec0be6aae0771837c46e9cd0 |
| src/household/useHouseholdOperation.ts | c85df4f5fa8bb4f8fa9911bfa91d2e2b8d5730f8267d4c491fbfaaac631ad9a6 | c85df4f5fa8bb4f8fa9911bfa91d2e2b8d5730f8267d4c491fbfaaac631ad9a6 |
| src/pages/HouseholdManagementPage.tsx | e713acd068ed44202d2e8c277b53ad478c978be7c5e5ce3475e9ea19d466c6a3 | 4ba9d2564782fc54aa60525780765beda5e123bd2a1e6f4bb59bc0d0a16d8662 |
| src/pages/HouseholdSetupPage.tsx | 58d91a998673ffc582fe4862e45b68ee645cc2ba2f533d2a34e1cebaeeecc18d | 3b073e415d007fd84652b1e09ddba87923bcc7118eda37a366f9c2445e905f04 |
| src/pages/InvitationsPage.tsx | b621ac501f71117a36fce76d21cc873862273b9208683b4f2404c43b8ff7cb32 | 22ad69e80657718b4f4947f15769ed53d058c00df3b56c152e1b08585562200a |
| src/pages/ProfilePage.tsx | 3da22e5793a5f3786522a236e668fb163289902ba63363ecf3b3df5198ae21c6 | 33d4a6aea5c20f6f37b623055f4ba92d22193c0104656524bd7830e10b2f1815 |
| src/routes/HouseholdRequiredRoute.tsx | b7eb183af59c49303b40e6c302793c37830a54a7a895196b48629a729711abc9 | 999d3ef89ca96fef5f916f8c291229c5b376760a22378d6e58abc7a8939299ee |
| src/tests/auth-harness.ts | 8bc18a2c2c60a34f71fc897ed8e8919e8532f00d4557182bd3cd4d61476095fe | 20505c1a3a40304e1b1817201083d3a6704ad1f01e8649d7be856919923564c3 |
| src/tests/auth-lifecycle-races.test.tsx | b4731074523e65666a3d54dcb2106430811e78d5adff205a8cac00fa4c2cdc55 | b4731074523e65666a3d54dcb2106430811e78d5adff205a8cac00fa4c2cdc55 |
| src/tests/auth-pages.test.tsx | a15b6bec1a048fc43c2edcf4d255f5784be6633fecbf20ba55c0e6af0e5f6613 | d9a1e87062bf6951e46e51b4efa6ccb966acdbc36e3ada8cd796c996b12e6158 |
| src/tests/auth-service.test.ts | 126c6501ab110f52aea92d2e68289de35d999e44c229f3b4625127cb4ad15a51 | 126c6501ab110f52aea92d2e68289de35d999e44c229f3b4625127cb4ad15a51 |
| src/tests/auth-signout-service.test.ts | b04539c8676a0119b67cd8d05cfffcb30eb02536d11e125edc98bdbee04045d2 | b04539c8676a0119b67cd8d05cfffcb30eb02536d11e125edc98bdbee04045d2 |
| src/tests/auth-signout-ui.test.tsx | d215bd076fb8d78364e603ac022151e3bad3823a43283c7c143999d20c426475 | d215bd076fb8d78364e603ac022151e3bad3823a43283c7c143999d20c426475 |
| src/tests/auth-signout.test.tsx | 4d64e8dc9135be2903ea6a871c7ee19de49d8d89fd124a2ae9c22af2c43d432d | 4d64e8dc9135be2903ea6a871c7ee19de49d8d89fd124a2ae9c22af2c43d432d |
| src/tests/contracts-compile.test.tsx | dde84e3bb84e8175f42f708f66bc1586a2e4117b17bf4be0ddbe193772e1e371 | 99103370b77e2856fff99a5c51d1d4ebb5b09bb0a46c9e341ecf600a13975fb9 |
| src/tests/household-integration.test.tsx | f1f137cb3e04f0c47f38a842221f05357ba4405ef7eaf35ede015d792ad7539b | b1da5417693fc565e47a86e00496818bee17a6512f0661b1648991f1a6f2ca77 |
| src/tests/household-lifecycle-races.test.tsx | ef796f71e1cdeff83085f6f5134decab6bccbae96db0a740fb3be4e63a2c10c2 | ef796f71e1cdeff83085f6f5134decab6bccbae96db0a740fb3be4e63a2c10c2 |
| src/tests/household-refresh-consumers.test.tsx | b3ddd1d3a3e1c56e1857be04fb54e2b38e06fef844fd182fe805be78e6812dbb | b3ddd1d3a3e1c56e1857be04fb54e2b38e06fef844fd182fe805be78e6812dbb |
| src/tests/household-refresh-contract.test.tsx | dded4abb9f9438ae4f52d768e17d5e27a0f7898688db9181ee196a6861d434ba | dded4abb9f9438ae4f52d768e17d5e27a0f7898688db9181ee196a6861d434ba |
| src/tests/invitations.test.tsx | 30653882eec48d9b6d74082ff2e1ab510a83a2303d2244b70666044d5f0bba56 | d4a6cd8761f73de78b4a270d1a36ef448894388d3bfcb7c5b09aa3314bbd0bff |

Seven migration Git blobs and the deployment bundle match all eight manifest SHA-256 entries. No migration, shared database type, dependency file or other developer module is in the publication inventory.

## Complete publication inventory

35 files: 21 modified, 14 added; 15 runtime files, 13 test files and 7 documentation files. The extra file relative to the approved 34-path corrective checkpoint is this release report.

- DEVELOPMENT_PROGRESS.md
- docs/CORE_HARDENING_STAGE2_SHA256_BASELINE.md
- docs/CORE_HARDENING_STAGE3_VERIFICATION.md
- docs/CORE_HARDENING_STAGE4_VERIFICATION.md
- docs/CORE_INTEGRATION_RELEASE_SUMMARY.md
- docs/SHARED_CONTRACTS.md
- src/auth/auth.service.ts
- src/auth/auth.types.ts
- src/auth/AuthProvider.tsx
- src/auth/useSignOutAction.ts
- src/components/layout/HouseholdSwitcher.tsx
- src/household/household-context.types.ts
- src/household/household.types.ts
- src/household/HouseholdProvider.tsx
- src/household/index.ts
- src/household/useHouseholdOperation.ts
- src/pages/HouseholdManagementPage.tsx
- src/pages/HouseholdSetupPage.tsx
- src/pages/InvitationsPage.tsx
- src/pages/ProfilePage.tsx
- src/routes/HouseholdRequiredRoute.tsx
- src/tests/auth-harness.ts
- src/tests/auth-lifecycle-races.test.tsx
- src/tests/auth-pages.test.tsx
- src/tests/auth-service.test.ts
- src/tests/auth-signout-service.test.ts
- src/tests/auth-signout-ui.test.tsx
- src/tests/auth-signout.test.tsx
- src/tests/contracts-compile.test.tsx
- src/tests/household-integration.test.tsx
- src/tests/household-lifecycle-races.test.tsx
- src/tests/household-refresh-consumers.test.tsx
- src/tests/household-refresh-contract.test.tsx
- src/tests/invitations.test.tsx
- docs/CORE_HARDENING_FINAL_VERIFICATION.md

## Publication safeguards and limitations

Review the exact staged allowlist, staged whitespace, source canonical hashes, immutable blob hashes, documentation links and credential/privacy inspection before creating the commit. GitHub CLI authentication is unavailable in this agent environment; the authenticated GitHub integration can publish Git objects. Require its tree SHA to equal the local index tree, then preserve the same resulting commit SHA locally and remotely. Recheck main immediately before publication. Never force-push or merge.

No live browser, hosted concurrency, new SQL, account/fixture creation, cleanup, migration reconciliation or Supabase setting change is included. Already-issued server mutations cannot be cancelled by client ownership checks. These tests do not establish complete security coverage. Historical test failures and original verification receipts remain preserved. Publication outcome is recorded in the PR and final handover, rather than claiming an uncreated commit in this pre-commit report.
