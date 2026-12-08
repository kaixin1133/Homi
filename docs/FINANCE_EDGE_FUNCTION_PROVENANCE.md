# Finance Edge Function — deployed source snapshot

**Purpose:** preserve the currently deployed `extract-finance-document` Edge Function source in version control for review and reproducibility.

## Capture metadata

- Supabase project: `fftzeorgratpytjdntiw` (Homi)
- Function: `extract-finance-document`
- Captured deployed version: **25**
- Supabase deployment source hash: `6b0e3b54f6f65c6b3ac9a52b83f08ff6a3e12002356157e994b83d3d00a733bf`
- Capture date: 8 December 2026
- Captured file: `supabase/functions/extract-finance-document/index.ts`
- Capture method: Supabase function source read operation; no secrets or request payloads were retrieved.

## Important status

This is a **source snapshot only**. It does not deploy, update, disable, or otherwise modify the live Edge Function. Do not run `supabase functions deploy` from this branch without a separate reviewed change and explicit deployment approval.

The deployed source contains an introductory comment describing the file as a proposal/not deployed, although Supabase reports this function as ACTIVE version 25. The comment is therefore stale or misleading and must be corrected in a future reviewed source change before deployment.

The source also contains diagnostic logging of the configured provider-key presence/length and a `_debug_shape` response field. These do not reveal the key value, but should be reviewed and removed or explicitly justified in a separate hardening PR.

## Runtime health observation

At capture time, Supabase reported a critical Edge Function 5xx-rate alert. Logs showed Gemini provider HTTP 503 `PROVIDER_UNAVAILABLE` responses, followed by successful provider responses on the same deployed version. The configured Gemini key was present. This points to intermittent upstream provider unavailability in the observed sample; it does not prove the cause of every 5xx. Re-check the health advisor and provider logs before any production release.

## Required future work

1. Review the exact snapshot against the intended Finance scan contract.
2. Remove or justify the diagnostic key-length log and debug response field.
3. Confirm current provider/model availability and add bounded retry/backoff only if appropriate for Gemini 503 responses.
4. Add/update Edge Function tests and CI coverage.
5. Update the stale proposal comment.
6. Deploy only after independent review and explicit approval.


## Integration source reconciliation

The exact version-25 snapshot remains available in Git at commit `9ea7417bab991c6fb93426a08bec3181e13367b3`, path `supabase/functions/extract-finance-document/index.ts`, blob `45ddc7f65404999b9991998bcdd38f3a1c358e41`. The Finance integration candidate retains the proposed removal of `_debug_shape`; no live Edge Function change was made. Key-presence/length logging, real-provider acceptance and any deployment remain separate review items.

### Hosted follow-up — 8 December 2026

The two transactional edit RPC definitions from 00014 and fixed search paths for eleven remaining Finance functions were applied as `20261208011808_homi_finance_edit_rpc_and_search_path_hardening`. Independent catalogue inspection confirmed all 14 Finance functions use `pg_catalog, pg_temp`, and none are executable by anon. Full historical migration reconciliation and real-account acceptance remain outstanding. Hosted Smart Scan v26 is ACTIVE, JWT verification enabled, and the retrieved entrypoint matches merged Git blob `357928d3e805893166e9396ae4aaeea6310463c6` after line-ending normalization. No new Edge deployment was performed by this check; provider runtime acceptance remains pending. Security advisor flags the owner-rights Chores availability view and intentional authenticated definer RPCs; do not blindly revoke access or switch the view to invoker because its base table intentionally denies authenticated SELECT. Real-account isolation/authorization acceptance remains required.
