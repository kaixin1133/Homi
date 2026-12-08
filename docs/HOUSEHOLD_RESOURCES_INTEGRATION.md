# Household Resources integration — 7 December 2026

**Current recovery status (8 December):** the historical runs below are preserved. The A1–A5 corrections and authoritative final verification are recorded in [Core recovery finalisation](CORE_RECOVERY_FINAL_VERIFICATION.md). Departure cleanup no longer returns physical assets: borrowed items stay outstanding until an admin records confirmed physical recovery or loss with evidence. Unavailable facilities retain bookings and allow cancellation, but reject new bookings/rescheduling. Reopened purchases preserve prior attribution in client-immutable activity. Rule acknowledgement replay intentionally creates no new acknowledgement or activity row.

The production `/household/*` page adapts Developer 04's nine existing Household preview sections. Original files under `src/dev/household/` and the preview entry remain unchanged. Production copies live in `src/features/household/sections/`; data and asynchronous action boundaries are adapted for Supabase. This is not an independent visual design.

Core authentication, active-household context and membership administration remain authoritative. Production uses real members and repository snapshots, with no demo fixture fallback. Legacy `Demo*` type names are presentation compatibility names only. Type-only preview imports are erased; production preview exclusion was executed successfully.

The adapter includes request-generation and household-scope guards, duplicate-write protection and server-confirmed mutations. Rejected writes keep forms and drafts open. Saved mutations followed by failed refreshes are reported separately. Server permissions remain authoritative.

## Deployment boundary

Migrations `00030_household_resources.sql` and `00031_household_resource_actions.sql` are local, **not confirmed deployed**. Existing migrations are unchanged. Never replay the fresh-install bundle on the existing project. The external `Homi-release-review/Deploy_Household_Resources_Only.sql` is prepared and unexecuted, with preflight guards and only these two migrations. Hosted deployment and real-user validation remain outstanding. Until then the live page reports setup requirements instead of fabricated data.

## Verification record

- Production build, typecheck, preview exclusion, 17-migration bundle consistency and whitespace checks passed during integration.
- Original Developer 04 preview UI tests: 50 passed in the focused combined run.
- Production adapter: five tests passed before adding a further failed-write/draft-preservation regression. Final focused/full-suite results are recorded below when available.
- Latest disposable PostgreSQL run applied all migrations and passed Resources behavioural checks and Core races on the individual-migration database. It stopped with `Chores concurrency barrier failed: homi-chores-assignment-before-departure`. This is not a full database-validation PASS; bundle schema comparison was not reached. No hosted SQL ran.
- Earlier successful database evidence predates the latest adapter-alignment SQL changes and does not replace final validation.
- Build retains a large-chunk warning. Mocked component tests do not verify live authentication or hosted Resources behaviour.

No commit, push, merge, account operation or hosted settings change was performed.

### Final integration check results

The six production adapter tests passed, including failed mutation feedback with draft preservation. Lint and typecheck passed. A fresh production build passed (large-chunk warning retained). Preview exclusion, bundle consistency and whitespace checks passed. All 18 manifest entries match raw bytes or LF-normalised checkout bytes; 14 existing migration checkouts differ solely through Windows line-ending conversion. A targeted sensitive-pattern scan of new Resources sources, tests and migrations returned zero findings; this is not a proof of comprehensive secret detection.

The first complete app run reported 1,150 passed and 11 failed out of 1,161 tests: ten timeouts in authentication, Chores and preview tests, plus a Core navigation assertion still expecting the removed Household placeholder. The navigation assertion now checks the actual Resources heading and management link. A serial full-suite rerun was started; no full-suite PASS is claimed until its result is collected. No timing thresholds or unrelated feature implementations were changed to mask failures.

The corrected Core navigation test file was rerun independently: 9/9 passed. The server responded HTTP 200 at `/household` on port 5183. This HTTP response confirms availability, not authenticated browser or hosted database behaviour.
