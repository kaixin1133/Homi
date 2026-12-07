# Submission readiness — 7 December 2026

Based on the owner's uploaded ILMUcode: Jom Bina Terms and Conditions, sections 8–10 and 16. Recheck registered-team notices for amendments; the public site did not expose readable current rules during this review.

## Required submission

- Section 9.1: submit by **8 December 2026, 11:59 AM MYT**. The timeline also says noon; use the earlier deadline and submit with a buffer.
- Working public live URL, repository with intact history and judge access, a video no longer than two minutes, and genuine proof of use by a person outside the team.
- English or Bahasa Melayu. Keep the live URL working through 14 December, and through Finals Day if shortlisted.
- ILMUcode use is required; other tools are allowed. Retain actual ILMUcode work evidence. Most code must have been written during Build Week. Do not fabricate usage or alter history.
- Obtain the real user's agreement before recording or submitting evidence. Avoid collecting bank-account/identity-card details or showing personal information without clear agreement. Credit permitted third-party components and assets.

These requirements have been read, but overall eligibility, registration, actual ILMUcode usage, third-party attribution and real-user consent are not independently certified here.

## Release order

1. Freeze additions. Review teammate updates and reconcile in a controlled integration branch.
2. Resolve database deployment blockers through a separately approved procedure; never replay the fresh-install bundle on the existing database.
3. Run automated gates and real multi-account flows: login/logout, household creation/join/switch, permissions and each submitted feature's create/edit/complete flow. Check errors, empty states and mobile layouts. Automated tests alone are insufficient.
4. Deploy to an HTTPS website with SPA route fallback, public Supabase frontend configuration and production OAuth/redirect allowlists. Test direct route reload and Google login from the public domain. No service-role key in frontend hosting variables.
5. Add and verify web-app manifest, icons and home-screen launch behaviour. This inspected checkout has no manifest link in index.html and no PWA plugin in vite.config.ts; installable-app readiness is not yet verified. Test on Android and iPhone. Do not cache authenticated API responses as public offline content.
6. Have an outside-team user use the deployed app with consent, retain genuine evidence, then record the stable build.
7. Submit links before the deadline and keep the website available. Do not wait for app-store publication; the uploaded terms require a live URL rather than an app-store listing.

## Two-minute video outline

- 0–15 seconds: user and shared-living problem.
- 15–35: sign in and household context.
- 35–95: two or three genuinely working flows that solve the user's problem.
- 95–110: real-use evidence and observed benefit, with consent.
- 110–120: public URL and concise closing. Do not describe unimplemented or undeployed paths as working.

Working product and real-world usefulness total 70% of the documented judging weight. Prioritise reliable deployed flows over further animation or feature expansion. No public deployment or hosted configuration change is authorised by this document.

## Login presentation verification

Executed for the Google logo/pill and email-divider change: five Google sign-in tests passed; lint, typecheck, production build and git diff --check passed. Build retains its large-chunk warning. The local `/login` URL returned HTTP 200; no real OAuth sign-in was initiated during this UI change. No complete app-suite PASS is claimed by these focused checks. No commit, push, merge, database change or public deployment occurred.
