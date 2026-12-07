# Current Chores database contract

Date: 7 December 2026. Proposed source only; NOT deployed. Core 00001–00007 remain immutable.

The historical Revision 1 proposal is retained for audit history, not as the contract for these migrations. Current source is 00020 (schema), 00021 (core RPCs), 00022 (availability RPCs), and 00023 (archive).

- Tables: chores, chore_assignments and chore_availability. Client writes go through RPCs; no direct client DML.
- Occurrences have one permanent (chore_id, due_date) record; completed/retired rows and credited contribution attribution are immutable.
- Every write locks the household first and rechecks membership. Member removal releases only open assignments; approved-period rows cascade with membership removal.
- Client availability reads use chore_availability_visible. All current members see periods/mode/status; only the requester and owners/admins see free-text reasons. The base table has no authenticated SELECT grant.
- assign_chore_occurrence(p_chore_id, p_due_date, p_assignee_id, p_expected_assignee_id, p_source default 'manual') requires a last-seen assignee. NULL means observed unassigned, never bypass. Updates also require the expected updated_at and revalidate every open occurrence against approved excluded periods.
- Client RPCs: create_chore, update_chore, assign_chore_occurrence, complete_chore_assignment, get_chore_contribution_totals, submit_availability, decide_availability, withdraw_availability, revoke_availability and archive_chore. See SQL for exact parameter types and order; do not infer them from historical prose.
- SQLSTATE 55000 denotes prerequisite-state conflicts; P0004 is not used for that purpose.
- Approved exam/assignment periods reduce allocation preference in a future Lifestyle frontend; semester-break/away/other/legacy periods exclude assignments. Pending/rejected/withdrawn/revoked periods do not exclude. The current PR #7 frontend remains session-local and does not claim Supabase or Lifestyle Mode persistence.

Local disposable PostgreSQL evidence is separate from hosted Supabase acceptance. New migrations must not be replayed over an already-applied ledger; deployment and migration-history operations require separate authorisation.
