# Core hardening Stage 4 - verification receipt

Status: Stage 4 scoped implementation and verification complete; ready for independent review. Uncommitted and unpublished.

Workspace: `C:/Users/HP/Downloads/Hackathon/Homi-core-hardening`.
Branch: `fix/core-auth-household-lifecycle`. HEAD: `9277baf9615022c8cb7943deebb3758916d92284`.
Date: 6 December 2026 (MYT).

## Preserved preflight evidence

The existing Stage 3 source checkpoint was freshly verified: 23/23 hashes matched before editing. The existing cumulative inventory was 28 paths (18 modified tracked, ten untracked), with no staged changes or deletions. Original Stage 1 historical hashes remain unavailable; this is a Stage 3-to-Stage 4 comparison, not a recovered Stage 1 snapshot.

The following raw-byte preflight hashes are saved here before implementation to survive execution-environment reconnection. Authorised Stage 4 changes will be distinguished from preserved files after verification. Historical Stage 2/3 baseline documents must remain unchanged.

| Preflight file | SHA-256 before Stage 4 |
| --- | --- |
| DEVELOPMENT_PROGRESS.md | e8e10c48569aa8182d07ec148c0310db857d72a4c088255a70a6911adb4ace44 |
| docs/CORE_HARDENING_STAGE2_SHA256_BASELINE.md | 6318acce6b990a7603148b7a0cf5ccdfe9cd89f8d2a578d984ea7de2ff436ac4 |
| docs/CORE_HARDENING_STAGE3_VERIFICATION.md | 79ad80c69f3ab68d489980d4b21bcce3a7b4c010ce023c24a2691d207e4bbad3 |
| docs/CORE_INTEGRATION_RELEASE_SUMMARY.md | 20cd5a56994f3890cc954788fbd9831852bd6c0340fc4576b0807c174242db5b |
| docs/SHARED_CONTRACTS.md | b9dd6693c62063fd43f3912c3b760e0fb81d8ddabea6b88765f50cb1cb4e6acb |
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

## Issues and corrections

1. Current-household selection returned before advancing request ownership, allowing older unknown discovery to win. Every selection now advances request, selection and scope counters before any no-op return.
2. Unknown-target rejection during an existing load could leave loading unsettled. Recovery now uses the fresh discovery rows, prefers a still-authorised previous household and revalidates its household/member list. It never republishes an old roster snapshot. Only a confirmed empty discovery becomes empty; query failures become error/invalidated with all exposed scope cleared.
3. Identity-only refresh closures and household-id comparisons were insufficient for household A -> B -> A. Published state now carries an identity epoch and data generation; retained refresh callbacks reject obsolete ownership before querying. Request revision gates every asynchronous success, error, preference write and loading completion. Identity/auth-loading transitions invalidate refs in layout and mask old data immediately; publication/bootstrap is deferred to an ownership-checked microtask, without adding timers or lint exemptions.
4. Page callbacks could finish in a different household or after unmount, refresh old data, expose invitation codes or navigate using pre-mutation membership counts. The additive useHouseholdOperation helper captures user/selection/data scope and component lifetime before work. Management validates operation targets in current members; callbacks check ownership before and after service work. Membership-removal recovery is provider/route-driven, not based on old membership counts. RPCs and their permission enforcement remain unchanged.
5. Route children, dialogs and switcher/invitation local state lacked generation ownership. HouseholdRequiredRoute now keys its ready subtree by scopeGeneration; invitations also key by account, status and active id, and order overlapping list requests independently. Setup forms are account-owned, with selection-guarded mutation follow-up and explicit clearing of superseded busy state.
6. Onboarding must survive its own successful refresh committing a new data generation. After verifying its original control ticket, it starts its own switch and captures the new selection synchronously using captureScope plus component lifetime. It never remints ownership after an unrelated intent. A regression commits the generation change before releasing the refresh result, so correctness does not depend on React batching.

## Ownership and consumer rules

- Identity epoch: changes on authenticated user/auth-loading lifecycle boundaries. Retained callbacks from a prior epoch cannot act after account A -> B -> A.
- Request revision: monotonically orders discovery, switch activation and both refresh methods. Only the latest request may publish; a stale error cannot clear a newer loading state or overwrite a newer success/error.
- Selection revision: changes on every explicit selection and identity boundary. Core onboarding/control-plane tickets may survive their own membership refresh but cannot survive another selection.
- Data scopeGeneration: changes on identity/selection, failed or empty invalidation and changed active household/member-role signatures. It protects same-id return paths and permission/roster changes. Identical successful revalidation may keep the data generation; non-ready state still blocks data guards.
- Household operations pass a ready non-null household id to useHouseholdOperation; capture before the request, check before mutations and after every await. No-id capture is reserved for Core control-plane flows, not feature mutations. Old render callbacks cannot mint tickets in a new data generation.
- Refresh methods retain the Stage 1 HouseholdRefreshResult union unchanged. Successful mutation plus failed refresh is not a rejected mutation; saved work is not automatically replayed. Superseded work never navigates or publishes old outcomes. Retry controls use current provider error/loading state.
- Loading refreshes still unmount household-required children. Draft/dialog state is intentionally reset across scope changes rather than carried into another scope. Setup owns its control-plane flow outside that route guard. No new state-management framework, service API, dependency or persistence was introduced.

## Deterministic regression coverage

Thirty new cases: 29 in src/tests/household-lifecycle-races.test.tsx plus one in the existing household-refresh-consumers.test.tsx. Existing assertions remain intact. Services/SDK are mocked locally; no live Supabase checks, fixtures or accounts are created.

| Required scenario | Evidence |
| --- | --- |
| Rapid A -> B and A -> B -> A | Older bootstrap/discovery and activation success/failure are released after the latest selection; active data and stored preference remain current. |
| Older success/failure and loading/error ownership | Deferred overlapping refreshes cannot settle newer loading, erase its error, or restore stale data. Existing refresh-contract tests also cover a newer successful switch. |
| Account change while loading | Auth-loading immediately masks household, memberships, members and role; old request resolves superseded after account B is ready. |
| Stale callbacks and same-id return | Captured operation tickets, old render callbacks and retained refresh methods remain invalid after B -> A. |
| Unmount | Pending provider refresh returns superseded without starting activation; component-only unmount invalidates tickets; onboarding unmount prevents follow-up refresh. |
| Failed revalidation/recovery | Network and authorisation errors clear exposed scope; explicit retry restores fresh data without reviving old tickets. Missing own membership fails closed. |
| Role/cache invalidation | Fresh role signature changes advance data generation, update role and invalidate data tickets while preserving current Core onboarding confirmation. |
| Unknown discovery recovery | Rejected targets settle initial loading to validated ready/confirmed empty; prior roster is freshly revalidated, including role changes. |
| Invitation isolation/order | Old-household success/failure cannot replace new list, late generated code is hidden, revoke cannot query old scope, overlapping same-scope lists are latest-request-wins. |
| Mutation follow-up | Create/join/member mutations completing after a switch cannot refresh/select/navigate; old confirmation dialog cannot survive A -> B -> A. Superseded onboarding loading settles. |
| Successful onboarding after committed refresh | Generation context changes before refresh resolves; current create flow still selects its result and navigates. Existing create/join integration tests also remain passing. |

## Known limitations

Already-issued service requests and server mutations are not cancelled or rolled back. The guards prevent obsolete follow-up/local effects, not database transaction completion. Database RPC/RLS remain authoritative; no hosted schema/history/security or concurrency verification was performed in Stage 4. There is no new real browser/multi-tab acceptance evidence. The original 120 live checks remain historical and were not rerun or counted as local tests. Feature persistence/integration remains outside this work.

Membership/role changes become known on explicit revalidation, not through a new realtime subscription. Unknown discovery may keep the currently confirmed household visible until fresh activation/recovery; failed activation/revalidation clears it. No timeout was added to SDK/service promises, so a never-settling request can remain pending. Independent review and later browser acceptance remain required; this work is not committed or published.

## Newly executed verification

All commands ran from the workspace above against the saved implementation. No previous Stage 3 result was counted as a new execution.

| Command | Actual final result |
| --- | --- |
| npm run test -- src/tests/household-lifecycle-races.test.tsx src/tests/household-provider.test.tsx src/tests/household-routing.test.tsx src/tests/household-refresh-contract.test.tsx src/tests/household-refresh-consumers.test.tsx src/tests/household-integration.test.tsx src/tests/member-admin.test.tsx src/tests/invitations.test.tsx | PASS: 107/107, eight files |
| npm run test | PASS: 407/407, 31 files; includes prior 377 plus 30 new cases |
| npm run lint | PASS: zero ESLint errors/warnings |
| npm run typecheck | PASS |
| npm run build | PASS: 2302 modules; JS index-DZcFGb-N.js, 408.08 kB (123.86 kB gzip) |
| node scripts/verify-preview-exclusion.mjs | PASS: production module graph and emitted JavaScript exclude development previews |
| node scripts/build-database-bundle.mjs --check | PASS: seven migrations and generated bundle consistent |
| git diff --check | PASS; Git autocrlf advisory messages are not whitespace failures |

Intermediate results are not final acceptance: the first lint run found set-state-in-effect on invitation loading; the effect now schedules its guarded async load through a microtask, with no rule suppression or timer. Initial focused suites passed 65/65 then 18/18 provider cases and 29/29 provider/page cases. A 106/106 targeted and 406/406 full run preceded the additional committed-refresh onboarding regression and correction. They were rerun on the final implementation: 107/107 and 407/407. No test assertion was removed/weakened. npm reported a pre-existing http-proxy configuration warning and update notice; no package/dependency change was made. Final tests emitted no React warning or unhandled rejection.

## Stage 1-3 preservation

All 28 preflight files still exist. Eighteen remain byte-identical; ten have necessary Stage 4 changes: the three current documentation files, HouseholdProvider, household-context.types, household/index, Setup and Management pages, the compile-contract fixture and refresh-consumer test fixture. Of the Stage 3 checkpoint's 23 source/test entries, 16 remain byte-identical and seven have those authorised Stage 4 source/fixture changes. The structured HouseholdRefreshResult type and original refresh-contract test are byte-identical; prior authentication/logout/profile implementation and tests remain byte-identical. All prior tests run in the final full suite.

The immutable Stage 2 baseline remains SHA-256 6318acce6b990a7603148b7a0cf5ccdfe9cd89f8d2a578d984ea7de2ff436ac4. The Stage 3 receipt remains 79ad80c69f3ab68d489980d4b21bcce3a7b4c010ce023c24a2691d207e4bbad3. These are current-to-preflight comparisons, not a fabricated original Stage 1 hash check. Necessary Stage 4 changes to shared household files are not claimed byte-identical.

Three previously clean tracked Core files are now modified: HouseholdSwitcher, InvitationsPage and HouseholdRequiredRoute. Three new files were added: this receipt, useHouseholdOperation and household-lifecycle-races.test.tsx. No pre-existing file was removed or renamed. The full inventory below distinguishes Stage 4 from preserved cumulative changes.

## Complete cumulative working-tree inventory

M = tracked modification; ?? = untracked. Stage 4 denotes a new/changed file in this stage; preserved denotes byte-identical to the preflight snapshot. No deleted files.

| Path | Git status | Stage 4 attribution |
| --- | --- | --- |
| DEVELOPMENT_PROGRESS.md | M | Stage 4 |
| docs/CORE_HARDENING_STAGE2_SHA256_BASELINE.md | ?? | Preserved Stage 1-3 |
| docs/CORE_HARDENING_STAGE3_VERIFICATION.md | ?? | Preserved Stage 1-3 |
| docs/CORE_HARDENING_STAGE4_VERIFICATION.md | ?? | Stage 4 |
| docs/CORE_INTEGRATION_RELEASE_SUMMARY.md | M | Stage 4 |
| docs/SHARED_CONTRACTS.md | M | Stage 4 |
| src/auth/auth.service.ts | M | Preserved Stage 1-3 |
| src/auth/auth.types.ts | M | Preserved Stage 1-3 |
| src/auth/AuthProvider.tsx | M | Preserved Stage 1-3 |
| src/auth/useSignOutAction.ts | ?? | Preserved Stage 1-3 |
| src/components/layout/HouseholdSwitcher.tsx | M | Stage 4 |
| src/household/household-context.types.ts | M | Stage 4 |
| src/household/household.types.ts | M | Preserved Stage 1-3 |
| src/household/HouseholdProvider.tsx | M | Stage 4 |
| src/household/index.ts | M | Stage 4 |
| src/household/useHouseholdOperation.ts | ?? | Stage 4 |
| src/pages/HouseholdManagementPage.tsx | M | Stage 4 |
| src/pages/HouseholdSetupPage.tsx | M | Stage 4 |
| src/pages/InvitationsPage.tsx | M | Stage 4 |
| src/pages/ProfilePage.tsx | M | Preserved Stage 1-3 |
| src/routes/HouseholdRequiredRoute.tsx | M | Stage 4 |
| src/tests/auth-harness.ts | M | Preserved Stage 1-3 |
| src/tests/auth-lifecycle-races.test.tsx | ?? | Preserved Stage 1-3 |
| src/tests/auth-pages.test.tsx | M | Preserved Stage 1-3 |
| src/tests/auth-service.test.ts | ?? | Preserved Stage 1-3 |
| src/tests/auth-signout-service.test.ts | ?? | Preserved Stage 1-3 |
| src/tests/auth-signout-ui.test.tsx | ?? | Preserved Stage 1-3 |
| src/tests/auth-signout.test.tsx | ?? | Preserved Stage 1-3 |
| src/tests/contracts-compile.test.tsx | M | Stage 4 |
| src/tests/household-integration.test.tsx | M | Preserved Stage 1-3 |
| src/tests/household-lifecycle-races.test.tsx | ?? | Stage 4 |
| src/tests/household-refresh-consumers.test.tsx | ?? | Stage 4 |
| src/tests/household-refresh-contract.test.tsx | ?? | Preserved Stage 1-3 |
| src/tests/invitations.test.tsx | M | Preserved Stage 1-3 |

## Final integrity and decision

Final read-only checks: 34 changed/untracked paths (21 modified, 13 untracked), zero deletions, empty index, unchanged branch/HEAD, 18/28 preflight files byte-identical and ten authorised updates. Zero credential-signature findings in changed tracked/untracked text; no private state, environment file, migration, shared database type, dependency, dashboard, development-preview or other developer module is in the inventory. All 18 local Markdown references in the four updated documents resolve.

This scan detects the documented credential signatures; it is not proof against every possible secret format. Existing synthetic test accounts/passwords are mock fixtures, not live credentials. No private validation state was opened for Stage 4. Git diff/name-status/content inspection and the source preservation hashes account for the cumulative change set. No existing work was discarded.

Stage 4 meets its scoped acceptance criteria. The cumulative Core hardening is ready for Developer 01 independent review, with browser/multi-tab acceptance and the limitations above explicitly outstanding. Nothing was staged, committed, pushed, merged, published, reset, stashed or cleaned. No branch/worktree replacement, hosted operation, SQL, live account/fixture operation, database cleanup, migration repair or additional stage was performed.

## Final source checkpoint

Raw SHA-256 after the final passing checks. This new Stage 4 checkpoint does not replace either historical baseline.

| Current source/test | Stage | Raw SHA-256 |
| --- | --- | --- |
| src/auth/auth.service.ts | Stage 4 final saved state | 4f76bece22e415bc5f5852694b3942a70c479ca010d96a45bf866d2b054d27d3 |
| src/auth/auth.types.ts | Stage 4 final saved state | 54e9f2e754feb7fc0c82c6794dc4c4ba73eb9d66c903305cc0654b612b2390d3 |
| src/auth/AuthProvider.tsx | Stage 4 final saved state | 6a8cef3e5e6a6496af6a58e90c934ded71cfa415c698ac9975ee8087f39d0d5b |
| src/auth/useSignOutAction.ts | Stage 4 final saved state | 3eaf38e8af30bdec298f69335c6df456fb4b5627cead8a3aa0b2993f85e3be85 |
| src/components/layout/HouseholdSwitcher.tsx | Stage 4 final saved state | 21d06ee5f421e541e6fd7df461fee562228b105002d678e0b43166f42dc822fe |
| src/household/household-context.types.ts | Stage 4 final saved state | 7c2ded2da069a1d18764ed3152906157684eaf8cf04a399413b393f5855d99d8 |
| src/household/household.types.ts | Stage 4 final saved state | 39d1b1a550b35a6d02d2fcc956f83211765d7ed8649f7310282f8e9541a5b1c7 |
| src/household/HouseholdProvider.tsx | Stage 4 final saved state | 9452c53955dceeaea307a862d0cfc0483b63b0e00fda8ecb3c25e6217030ec10 |
| src/household/index.ts | Stage 4 final saved state | ae6eba6bc24e194a99889507f96d8c5e0713e6b9ce11f0645ffa5a47adcda992 |
| src/household/useHouseholdOperation.ts | Stage 4 final saved state | c85df4f5fa8bb4f8fa9911bfa91d2e2b8d5730f8267d4c491fbfaaac631ad9a6 |
| src/pages/HouseholdManagementPage.tsx | Stage 4 final saved state | e713acd068ed44202d2e8c277b53ad478c978be7c5e5ce3475e9ea19d466c6a3 |
| src/pages/HouseholdSetupPage.tsx | Stage 4 final saved state | 58d91a998673ffc582fe4862e45b68ee645cc2ba2f533d2a34e1cebaeeecc18d |
| src/pages/InvitationsPage.tsx | Stage 4 final saved state | b3637d2f5ed0f32c7a344c4702a0eb94fd1c4e4f9e83141a7944bd96ca227672 |
| src/pages/ProfilePage.tsx | Stage 4 final saved state | 3da22e5793a5f3786522a236e668fb163289902ba63363ecf3b3df5198ae21c6 |
| src/routes/HouseholdRequiredRoute.tsx | Stage 4 final saved state | b7eb183af59c49303b40e6c302793c37830a54a7a895196b48629a729711abc9 |
| src/tests/auth-harness.ts | Stage 4 final saved state | 8bc18a2c2c60a34f71fc897ed8e8919e8532f00d4557182bd3cd4d61476095fe |
| src/tests/auth-lifecycle-races.test.tsx | Stage 4 final saved state | b4731074523e65666a3d54dcb2106430811e78d5adff205a8cac00fa4c2cdc55 |
| src/tests/auth-pages.test.tsx | Stage 4 final saved state | a15b6bec1a048fc43c2edcf4d255f5784be6633fecbf20ba55c0e6af0e5f6613 |
| src/tests/auth-service.test.ts | Stage 4 final saved state | 126c6501ab110f52aea92d2e68289de35d999e44c229f3b4625127cb4ad15a51 |
| src/tests/auth-signout-service.test.ts | Stage 4 final saved state | b04539c8676a0119b67cd8d05cfffcb30eb02536d11e125edc98bdbee04045d2 |
| src/tests/auth-signout-ui.test.tsx | Stage 4 final saved state | 0808eb20af5fec8c05e341f39eb5d9adf747714f23946d0edd66d50a0ee24c13 |
| src/tests/auth-signout.test.tsx | Stage 4 final saved state | 4d64e8dc9135be2903ea6a871c7ee19de49d8d89fd124a2ae9c22af2c43d432d |
| src/tests/contracts-compile.test.tsx | Stage 4 final saved state | dde84e3bb84e8175f42f708f66bc1586a2e4117b17bf4be0ddbe193772e1e371 |
| src/tests/household-integration.test.tsx | Stage 4 final saved state | f1f137cb3e04f0c47f38a842221f05357ba4405ef7eaf35ede015d792ad7539b |
| src/tests/household-lifecycle-races.test.tsx | Stage 4 final saved state | 3d0bafcb5983e36a5cdbba64579c02336b927d73616ae1634268ded3420e66fb |
| src/tests/household-refresh-consumers.test.tsx | Stage 4 final saved state | b3ddd1d3a3e1c56e1857be04fb54e2b38e06fef844fd182fe805be78e6812dbb |
| src/tests/household-refresh-contract.test.tsx | Stage 4 final saved state | dded4abb9f9438ae4f52d768e17d5e27a0f7898688db9181ee196a6861d434ba |
| src/tests/invitations.test.tsx | Stage 4 final saved state | 39fc7c864db5b3ae231b546d8b9d57aed1e48978b633b598e017d0caae19acf9 |

Read-only reproduction from the workspace: extract the path and final SHA-256 from this three-column table, then compare Get-FileHash -LiteralPath <path> -Algorithm SHA256. There are 28 current source/test entries. The earlier two-column table remains the separate immutable preflight comparison.

## Final corrective pass C1-C3 - independent-audit remediation

The earlier Stage 4 results and acceptance statement above are historical. A subsequent read-only audit reproduced three defects despite the 407 passing tests and recommended REQUEST CHANGES. This separately authorised corrective pass addresses only those findings. Independent acceptance review remains pending; earlier test counts do not certify these newly added cases.

### Corrective preflight and historical receipt preservation

Confirmed the existing workspace, branch fix/core-auth-household-lifecycle and HEAD 9277baf9615022c8cb7943deebb3758916d92284. The complete preflight inventory was 34 files: 21 modified, 13 untracked, zero deleted, empty index. All prior files and verification receipts were retained. No reset, clean, stash, worktree recreation or staging occurred.

The original Stage 4 receipt is preserved as the first 23116 raw bytes of this file; SHA-256 ab3f96836edc75ee439a950f63b46609218c0f203107d2e146a824613099f34e. This append-only correction does not replace any historical preflight/source hash table. The Stage 2/3 receipts remain byte-identical. Historical Stage 1 hashes remain unavailable.

| Corrective preflight path | Raw SHA-256 before C1-C3 |
| --- | --- |
| DEVELOPMENT_PROGRESS.md | 89b96412b2b2ac7281ed7d7a82e7d3d00a275deee66284da62ce3e6c84b2b913 |
| docs/CORE_HARDENING_STAGE2_SHA256_BASELINE.md | 6318acce6b990a7603148b7a0cf5ccdfe9cd89f8d2a578d984ea7de2ff436ac4 |
| docs/CORE_HARDENING_STAGE3_VERIFICATION.md | 79ad80c69f3ab68d489980d4b21bcce3a7b4c010ce023c24a2691d207e4bbad3 |
| docs/CORE_HARDENING_STAGE4_VERIFICATION.md | ab3f96836edc75ee439a950f63b46609218c0f203107d2e146a824613099f34e |
| docs/CORE_INTEGRATION_RELEASE_SUMMARY.md | ee2fb0f7370f94a70845a09bbd1dc216ab09869e8e04c1fa20b91e15bed95b4b |
| docs/SHARED_CONTRACTS.md | e315bef1d34d853d49d6a0ad57c096ff6b9a5a6d0fcb6c684c12b387b9a24f0d |
| src/auth/auth.service.ts | 4f76bece22e415bc5f5852694b3942a70c479ca010d96a45bf866d2b054d27d3 |
| src/auth/auth.types.ts | 54e9f2e754feb7fc0c82c6794dc4c4ba73eb9d66c903305cc0654b612b2390d3 |
| src/auth/AuthProvider.tsx | 6a8cef3e5e6a6496af6a58e90c934ded71cfa415c698ac9975ee8087f39d0d5b |
| src/auth/useSignOutAction.ts | 3eaf38e8af30bdec298f69335c6df456fb4b5627cead8a3aa0b2993f85e3be85 |
| src/components/layout/HouseholdSwitcher.tsx | 21d06ee5f421e541e6fd7df461fee562228b105002d678e0b43166f42dc822fe |
| src/household/household-context.types.ts | 7c2ded2da069a1d18764ed3152906157684eaf8cf04a399413b393f5855d99d8 |
| src/household/household.types.ts | 39d1b1a550b35a6d02d2fcc956f83211765d7ed8649f7310282f8e9541a5b1c7 |
| src/household/HouseholdProvider.tsx | 9452c53955dceeaea307a862d0cfc0483b63b0e00fda8ecb3c25e6217030ec10 |
| src/household/index.ts | ae6eba6bc24e194a99889507f96d8c5e0713e6b9ce11f0645ffa5a47adcda992 |
| src/household/useHouseholdOperation.ts | c85df4f5fa8bb4f8fa9911bfa91d2e2b8d5730f8267d4c491fbfaaac631ad9a6 |
| src/pages/HouseholdManagementPage.tsx | e713acd068ed44202d2e8c277b53ad478c978be7c5e5ce3475e9ea19d466c6a3 |
| src/pages/HouseholdSetupPage.tsx | 58d91a998673ffc582fe4862e45b68ee645cc2ba2f533d2a34e1cebaeeecc18d |
| src/pages/InvitationsPage.tsx | b3637d2f5ed0f32c7a344c4702a0eb94fd1c4e4f9e83141a7944bd96ca227672 |
| src/pages/ProfilePage.tsx | 3da22e5793a5f3786522a236e668fb163289902ba63363ecf3b3df5198ae21c6 |
| src/routes/HouseholdRequiredRoute.tsx | b7eb183af59c49303b40e6c302793c37830a54a7a895196b48629a729711abc9 |
| src/tests/auth-harness.ts | 8bc18a2c2c60a34f71fc897ed8e8919e8532f00d4557182bd3cd4d61476095fe |
| src/tests/auth-lifecycle-races.test.tsx | b4731074523e65666a3d54dcb2106430811e78d5adff205a8cac00fa4c2cdc55 |
| src/tests/auth-pages.test.tsx | a15b6bec1a048fc43c2edcf4d255f5784be6633fecbf20ba55c0e6af0e5f6613 |
| src/tests/auth-service.test.ts | 126c6501ab110f52aea92d2e68289de35d999e44c229f3b4625127cb4ad15a51 |
| src/tests/auth-signout-service.test.ts | b04539c8676a0119b67cd8d05cfffcb30eb02536d11e125edc98bdbee04045d2 |
| src/tests/auth-signout-ui.test.tsx | 0808eb20af5fec8c05e341f39eb5d9adf747714f23946d0edd66d50a0ee24c13 |
| src/tests/auth-signout.test.tsx | 4d64e8dc9135be2903ea6a871c7ee19de49d8d89fd124a2ae9c22af2c43d432d |
| src/tests/contracts-compile.test.tsx | dde84e3bb84e8175f42f708f66bc1586a2e4117b17bf4be0ddbe193772e1e371 |
| src/tests/household-integration.test.tsx | f1f137cb3e04f0c47f38a842221f05357ba4405ef7eaf35ede015d792ad7539b |
| src/tests/household-lifecycle-races.test.tsx | 3d0bafcb5983e36a5cdbba64579c02336b927d73616ae1634268ded3420e66fb |
| src/tests/household-refresh-consumers.test.tsx | b3ddd1d3a3e1c56e1857be04fb54e2b38e06fef844fd182fe805be78e6812dbb |
| src/tests/household-refresh-contract.test.tsx | dded4abb9f9438ae4f52d768e17d5e27a0f7898688db9181ee196a6861d434ba |
| src/tests/invitations.test.tsx | 39fc7c864db5b3ae231b546d8b9d57aed1e48978b633b598e017d0caae19acf9 |

### Corrections and regression tests

- C1: HouseholdProvider now keeps the current identity/auth-loading epoch in React state and matches published state to that epoch before exposing household fields or errors. Conditional identity-state adjustment invalidates the render before descendants commit; it does not read mutable refs for render ownership. Layout request invalidation and guarded microtask publication are preserved. Switch/refresh/scope capture also require the published ref state's matching epoch. Matching a returning user ID is insufficient.
- C2: useSignOutAction stores each failure's identity generation and checks it when displaying feedback. Render-owned identity generations hide obsolete failures immediately, including A -> B -> A, while the existing mounted/generation guards still reject late logout completions. SDK/session reconciliation and public auth contracts are unchanged.
- C3: InvitationsPage separates list-loading errors from invitation-targeted revocation errors. A successful list read cannot clear mutation feedback. A successful retry clears the error for that invitation; displayed active/revoked status still comes from fetched rows. Existing scope, loading and stale-callback guards remain.

Four added deterministic test cases, preserving all existing assertions:
- C1 keeps returned A unready before deferred invalidation (account transition).
- C1 keeps returned A unready before deferred invalidation (auth-loading transition).
- C2 never redisplays a stored logout failure after mounted identity A to B to A.
- C3 preserves revocation failure through successful list refresh and clears it on successful retry.

C1 uses flushSync for two committed transitions within one turn, holds fresh discovery on a controlled promise, verifies all old household fields are hidden and an old refresh is superseded, then validates a different fresh household. C2 retains the real logout hook under a changing AuthContext. C3 exercises the page/provider/service with the mocked SDK, waits for the follow-up read and settled loading, and verifies both persistent failure feedback and successful explicit retry. No arbitrary sleep, timer, weakened assertion or lint suppression was added.

Regression-first execution: the three affected test files returned 46 PASS / four FAIL before the runtime corrections, with failures at the intended assertions (two C1 variants, C2 stale error, C3 missing error). That intentionally failing C3 run also emitted an act warning during failure teardown. After the corrections, those same three files passed 50/50 with no React warning. Final complete-workspace results are recorded below once collected; earlier runs are not substituted for them.

### Final collected corrective verification

All commands executed anew in the same saved worktree. The final targeted and full suites were run sequentially, not at the same time as other heavy verification jobs. The six changed implementation/test hashes remained stable throughout final checks and documentation finalisation.

| Command | Actual final result |
| --- | --- |
| npm run test -- src/tests/auth-provider.test.tsx src/tests/auth-lifecycle-races.test.tsx src/tests/auth-service.test.ts src/tests/auth-signout.test.tsx src/tests/auth-signout-service.test.ts src/tests/auth-signout-ui.test.tsx src/tests/profile-page.test.tsx src/tests/household-provider.test.tsx src/tests/household-routing.test.tsx src/tests/household-integration.test.tsx src/tests/household-lifecycle-races.test.tsx src/tests/household-refresh-contract.test.tsx src/tests/household-refresh-consumers.test.tsx src/tests/household-setup.test.tsx src/tests/invitations.test.tsx src/tests/member-admin.test.tsx | PASS: 196/196, 16 files |
| npm run test | PASS: 411/411, 31 files (407 prior cases plus four new regressions) |
| npm run lint | PASS: exit 0, zero ESLint errors/warnings |
| npm run typecheck | PASS: exit 0 |
| npm run build | PASS: exit 0, 2302 modules; index-B6knkb1Z.js 408.58 kB / 124.03 kB gzip |
| node scripts/verify-preview-exclusion.mjs | PASS: production module graph and JavaScript exclude previews |
| node scripts/build-database-bundle.mjs --check | PASS: seven migrations/bundle consistent |
| git diff --check | PASS after final documentation |

Additional actual runs: the initial pre-fix affected suite returned 46 PASS / four FAIL; the first corrected affected suite passed 50/50. Initial overlapping targeted/full/build/lint processes produced setup-page waitFor timeouts: 194 PASS / two FAIL in the targeted suite, and 410 PASS / one FAIL in the full suite. The failing checks could not find the create-household option before their existing deadline and emitted teardown act warnings. With no source/test changes, both affected files passed 19/19 in isolation. Then sequential execution passed 196/196 targeted and 411/411 full, with no React warnings or unhandled rejection. The targeted run duration fell from 87.95s under overlap to 39.31s alone; full-suite duration fell from 118.11s to 65.98s. This supports a contention/timing explanation but does not instrument or prove the precise scheduler cause. No delays, retries in application logic, test timeout changes or warning suppression were introduced. Keep heavy suites sequential for this environment.

### Exact corrective changed-file inventory

These are changes relative to the preserved preflight snapshot, not a restatement of the entire cumulative diff:

| Path | Corrective purpose |
| --- | --- |
| src/household/HouseholdProvider.tsx | C1 render/publication identity-epoch ownership and consuming guards |
| src/auth/useSignOutAction.ts | C2 identity-generation-owned stored failure visibility |
| src/pages/InvitationsPage.tsx | C3 independent invitation-targeted revocation feedback |
| src/tests/household-lifecycle-races.test.tsx | Two C1 committed-transition regressions |
| src/tests/auth-signout-ui.test.tsx | C2 stored-error identity-cycle regression |
| src/tests/invitations.test.tsx | C3 failure/read/retry regression |
| DEVELOPMENT_PROGRESS.md | Current corrective progress and actual results |
| docs/CORE_INTEGRATION_RELEASE_SUMMARY.md | Current review handover, historical entries retained |
| docs/CORE_HARDENING_STAGE4_VERIFICATION.md | Append-only corrective receipt, baselines and limitations |

All 34 cumulative paths in the earlier inventory still exist, with the same 21 modified / 13 untracked status split and no staged changes or deletions. Twenty-five paths remain byte-identical to corrective preflight; only the nine paths above differ. The old Stage 4 source checkpoint is historical: 22/28 entries still match and six correspond to explicitly corrected runtime/test files. The new complete current source checkpoint below supersedes those six hashes for future current-byte comparison, without rewriting the old table.

### Remaining limitations and review handover

These are local mocked tests, not new live security coverage. Real browser/multi-tab timing, hosted/global revocation, server concurrency and the 120 prior live checks were not rerun. Issued server mutations cannot be cancelled or rolled back by local guards; never-settling requests have no new timeout. Heavy overlapping verification jobs showed timing-sensitive setup checks, while the unchanged sequential final suites passed. Original Stage 1 historical hash evidence remains unavailable.

The narrow corrective implementation and automated verification are complete and ready for independent review. No staging, commit, push, PR, merge, publication, SQL, migration replay/repair, database cleanup, authentication-setting change, new account, unrelated module implementation or subsequent stage was performed.

### Corrective final source checkpoint

Raw working-tree SHA-256. This table is a new current checkpoint, not a rewrite of either historical baseline or the original Stage 4 checkpoint. Exactly 28 source/test entries.

| Current source/test | Checkpoint | Raw SHA-256 |
| --- | --- | --- |
| src/auth/auth.service.ts | Corrective final | 4f76bece22e415bc5f5852694b3942a70c479ca010d96a45bf866d2b054d27d3 |
| src/auth/auth.types.ts | Corrective final | 54e9f2e754feb7fc0c82c6794dc4c4ba73eb9d66c903305cc0654b612b2390d3 |
| src/auth/AuthProvider.tsx | Corrective final | 6a8cef3e5e6a6496af6a58e90c934ded71cfa415c698ac9975ee8087f39d0d5b |
| src/auth/useSignOutAction.ts | Corrective final | 6330531e25dde5b75543f9ab1f17bf152102f2a9fd2d624147840b6fb468c67f |
| src/components/layout/HouseholdSwitcher.tsx | Corrective final | 21d06ee5f421e541e6fd7df461fee562228b105002d678e0b43166f42dc822fe |
| src/household/household-context.types.ts | Corrective final | 7c2ded2da069a1d18764ed3152906157684eaf8cf04a399413b393f5855d99d8 |
| src/household/household.types.ts | Corrective final | 39d1b1a550b35a6d02d2fcc956f83211765d7ed8649f7310282f8e9541a5b1c7 |
| src/household/HouseholdProvider.tsx | Corrective final | 58b79ff811d079cbcaeea1c05ecd8f4f8d3d4c099c6bff8851d4b1577ab3e35d |
| src/household/index.ts | Corrective final | ae6eba6bc24e194a99889507f96d8c5e0713e6b9ce11f0645ffa5a47adcda992 |
| src/household/useHouseholdOperation.ts | Corrective final | c85df4f5fa8bb4f8fa9911bfa91d2e2b8d5730f8267d4c491fbfaaac631ad9a6 |
| src/pages/HouseholdManagementPage.tsx | Corrective final | e713acd068ed44202d2e8c277b53ad478c978be7c5e5ce3475e9ea19d466c6a3 |
| src/pages/HouseholdSetupPage.tsx | Corrective final | 58d91a998673ffc582fe4862e45b68ee645cc2ba2f533d2a34e1cebaeeecc18d |
| src/pages/InvitationsPage.tsx | Corrective final | b621ac501f71117a36fce76d21cc873862273b9208683b4f2404c43b8ff7cb32 |
| src/pages/ProfilePage.tsx | Corrective final | 3da22e5793a5f3786522a236e668fb163289902ba63363ecf3b3df5198ae21c6 |
| src/routes/HouseholdRequiredRoute.tsx | Corrective final | b7eb183af59c49303b40e6c302793c37830a54a7a895196b48629a729711abc9 |
| src/tests/auth-harness.ts | Corrective final | 8bc18a2c2c60a34f71fc897ed8e8919e8532f00d4557182bd3cd4d61476095fe |
| src/tests/auth-lifecycle-races.test.tsx | Corrective final | b4731074523e65666a3d54dcb2106430811e78d5adff205a8cac00fa4c2cdc55 |
| src/tests/auth-pages.test.tsx | Corrective final | a15b6bec1a048fc43c2edcf4d255f5784be6633fecbf20ba55c0e6af0e5f6613 |
| src/tests/auth-service.test.ts | Corrective final | 126c6501ab110f52aea92d2e68289de35d999e44c229f3b4625127cb4ad15a51 |
| src/tests/auth-signout-service.test.ts | Corrective final | b04539c8676a0119b67cd8d05cfffcb30eb02536d11e125edc98bdbee04045d2 |
| src/tests/auth-signout-ui.test.tsx | Corrective final | d215bd076fb8d78364e603ac022151e3bad3823a43283c7c143999d20c426475 |
| src/tests/auth-signout.test.tsx | Corrective final | 4d64e8dc9135be2903ea6a871c7ee19de49d8d89fd124a2ae9c22af2c43d432d |
| src/tests/contracts-compile.test.tsx | Corrective final | dde84e3bb84e8175f42f708f66bc1586a2e4117b17bf4be0ddbe193772e1e371 |
| src/tests/household-integration.test.tsx | Corrective final | f1f137cb3e04f0c47f38a842221f05357ba4405ef7eaf35ede015d792ad7539b |
| src/tests/household-lifecycle-races.test.tsx | Corrective final | ef796f71e1cdeff83085f6f5134decab6bccbae96db0a740fb3be4e63a2c10c2 |
| src/tests/household-refresh-consumers.test.tsx | Corrective final | b3ddd1d3a3e1c56e1857be04fb54e2b38e06fef844fd182fe805be78e6812dbb |
| src/tests/household-refresh-contract.test.tsx | Corrective final | dded4abb9f9438ae4f52d768e17d5e27a0f7898688db9181ee196a6861d434ba |
| src/tests/invitations.test.tsx | Corrective final | 30653882eec48d9b6d74082ff2e1ab510a83a2303d2244b70666044d5f0bba56 |

Reproduce read-only: match rows with the three-column Corrective final marker and compare each path using Get-FileHash -LiteralPath <path> -Algorithm SHA256; require 28 entries. Historical receipt prefix verification hashes the first 23,116 bytes, never the entire now-extended document.

Final corrective integrity inspection executed after documentation: 28/28 current source checkpoint hashes match; 25/34 preflight paths remain byte-identical and exactly nine authorised paths changed; zero credential-signature findings; all 20 checked local documentation references resolve; index empty; branch and HEAD unchanged. The historical Stage 2/3 document hashes and original 23,116-byte Stage 4 prefix were independently rechecked and match. No protected database/type/dependency/feature paths changed. This scoped signature scan is not proof against every possible secret format.
