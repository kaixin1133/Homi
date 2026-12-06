# Core hardening Stage 2 - new SHA-256 baseline

Established 6 December 2026 after the final corrective pass, on branch `fix/core-auth-household-lifecycle` at HEAD `9277baf9615022c8cb7943deebb3758916d92284`. The implementation remains uncommitted.

## Historical limitation

The original Stage 1 hash snapshot is unavailable. Its original-byte comparison is unverifiable now. An earlier successful comparison was reported during Stage 2, but the transient snapshot did not survive the workspace reconnection. This new baseline is not a recovered original, proof of historical byte identity, or evidence that the earlier snapshot was independently revalidated.

## Scope and byte semantics

These 16 source/test files comprise the current changed Stage 1/2 implementation, including preserved earlier partial hardening. This baseline includes the authorised test-probe correction, two switch-failure regression cases and household contract comment corrections. No executable application logic changed during the corrective pass.

Hashes are SHA-256 of raw working-tree bytes, not normalised Git blobs. Git line-ending conversion can change these hashes without changing executable semantics; investigate any mismatch rather than silently normalising files or replacing this baseline. Documentation, generated output, dependencies, ignored private state, credentials and this audit document itself are excluded.

| File | SHA-256 (raw working-tree bytes) |
| --- | --- |
| src/auth/auth.service.ts | 668a31eaef985a34d72ea601bed13fb4d3c2c688c4d1fb136070e7720b0bc759 |
| src/auth/AuthProvider.tsx | 9f8d579625f3ce04816a898a5180ebf23d74ef46d11a68d59f69ceb9a5cba4dd |
| src/household/household-context.types.ts | 6ede2727c50ce962a4aec988e0035852fe517ee1baae103142c9636dd2a670f4 |
| src/household/household.types.ts | 39d1b1a550b35a6d02d2fcc956f83211765d7ed8649f7310282f8e9541a5b1c7 |
| src/household/HouseholdProvider.tsx | 285eb29c8141d82df8c32e5906ad56636a0cd84f5df9d9e6c95eba2ba1499f6b |
| src/household/index.ts | 76afb1310577e823c82803d3bd6d96f3e9d9e3a25feac3f1cc8e8546f05896d8 |
| src/pages/HouseholdManagementPage.tsx | c5fdb4ef3988ad1add4cb0c987954f1cc36da54d32e2f80418d56fe3c4cd48cd |
| src/pages/HouseholdSetupPage.tsx | 32af33f61db529d604fb571693d4ee77f4645472869e00348eee9c16f2a737b7 |
| src/tests/auth-lifecycle-races.test.tsx | b4731074523e65666a3d54dcb2106430811e78d5adff205a8cac00fa4c2cdc55 |
| src/tests/auth-pages.test.tsx | a15b6bec1a048fc43c2edcf4d255f5784be6633fecbf20ba55c0e6af0e5f6613 |
| src/tests/auth-service.test.ts | 126c6501ab110f52aea92d2e68289de35d999e44c229f3b4625127cb4ad15a51 |
| src/tests/contracts-compile.test.tsx | f0457c118ccc14ee841afcd9aa10303f74a760fcc7c0b462b1f92a1879ca1aad |
| src/tests/household-integration.test.tsx | f1f137cb3e04f0c47f38a842221f05357ba4405ef7eaf35ede015d792ad7539b |
| src/tests/household-refresh-consumers.test.tsx | 41b46c9775d8bb4a06833fd67c74265a92022b3904a02d4dd594164d2371c201 |
| src/tests/household-refresh-contract.test.tsx | dded4abb9f9438ae4f52d768e17d5e27a0f7898688db9181ee196a6861d434ba |
| src/tests/invitations.test.tsx | 39fc7c864db5b3ae231b546d8b9d57aed1e48978b633b598e017d0caae19acf9 |

## Future comparison

Run in the verified `Homi-core-hardening` worktree. This reads files only, fails on a mismatch or missing file, and never updates this baseline.

```powershell
$ErrorActionPreference = 'Stop'
$baselineCount = 0
Get-Content -LiteralPath 'docs/CORE_HARDENING_STAGE2_SHA256_BASELINE.md' | ForEach-Object {
  if ($_ -match '^\| (src/[^|]+) \| ([0-9a-f]{64}) \|$') {
    $baselinePath = $Matches[1]
    $expectedHash = $Matches[2]
    $actualHash = (Get-FileHash -LiteralPath $baselinePath -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actualHash -ne $expectedHash) { throw "Hash mismatch: $baselinePath" }
    $baselineCount += 1
  }
}
if ($baselineCount -ne 16) { throw "Unexpected baseline entry count: $baselineCount" }
Write-Output "PASS: $baselineCount current-baseline hashes match"
```

Stages 3 (logout failure handling) and 4 (household switching hardening) remain pending. A matching hash does not certify those unresolved behaviours or live Supabase security.
