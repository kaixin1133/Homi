# finance review remediation

Date: 7 December 2026 (MYT).

Focused Finance refresh/readiness tests: 16/16 PASS. An existing account-switch test now rerenders the same mounted page instead of leaving two independent pages mounted. The update mapper now imports FinanceExpenseRow and preserves paidByUserId separately from createdBy, with an assertion for a distinct payer. Local PostgreSQL 17.12: deny-by-default after 00010/11/12, transactional expense creation, reconciliation, member payment, outsider RLS, overpayment rejection and payer-only deletion PASS. The first disposable fixture attempt omitted a transaction and was correctly rejected by Core EXACTLY_ONE_OWNER_REQUIRED; the helper now seeds household and owner together. Reproduce with HOMI_PG_BIN configured and node scripts/validate-finance-review.mjs. No hosted operation.

Original developer branches/worktrees and historical records are preserved. This isolated candidate will also be verified in the combined Core-hardening/module integration tree. Full-suite release results are recorded in the integration report and PR after execution, not inferred from these focused checks.
