# Chores data requirements for the future Supabase schema

Status: **historical requirements (Revision 1).** The current schema is defined by migrations
00020–00023 and [CHORES_CURRENT_DATABASE_CONTRACT.md](CHORES_CURRENT_DATABASE_CONTRACT.md),
which take precedence over this document wherever they differ:
- **Lifestyle Mode schema is already authored in migration 00020.** `chore_availability.mode`
  allows `exam`, `assignment`, `semester-break`, `away` and `other` (NULL = legacy period); a
  reason of at most 120 characters is required for `other`. No further Lifestyle Mode
  migration is needed.
- **Migrations 00020–00023 have not been deployed** to the hosted Supabase project.
  Deployment requires separate authorisation from Developer 01.
- **Chore Exchange persistence is outside the current schema.** It requires a separate proposal:
  [CHORES_EXCHANGE_PERSISTENCE_PROPOSAL.md](CHORES_EXCHANGE_PERSISTENCE_PROPOSAL.md).

Reserved migration range: **00020–00029** (see docs/SHARED_CONTRACTS.md). Creating migrations,
tables, RPCs or RLS policies requires Developer 01's approval.

This document records what the Chores module (Developer 03) needs from the future database so
the schema review has a concrete consumer contract. It derives from the implemented code:
business logic in `src/utils/chores/` (allocation, recurrence, status, contribution), pure state
operations in `src/chores/operations.ts`, and the data-access interface
`src/chores/repository-types.ts` (`ChoresRepository`), currently satisfied by the clearly
labelled session-local repository (no persistence).

## 1. Identity and scoping

- Every chores row is scoped by `household_id` (UUID, `households.id`).
- Assignee identity is the **AUTH user id** (`household_members.user_id` = `auth.users.id` =
  `profiles.id`). Membership ids (`household_members.id`) are never stored as assignees.
- The acting user is the authenticated caller; authorisation derives from their household
  membership (never client-supplied role claims).
- Rows must be UUID-keyed, `household_id` indexed, `timestamptz` (UTC) storage with
  Asia/Kuala_Lumpur display, integer points (no floating-point).

## 2. Proposed tables (names indicative, for schema review)

### chores
- `id` UUID PK, `household_id` UUID FK, `title` text (1–80 chars, trimmed), `workload_points`
  integer ≥ 0, `start_date` date (first occurrence / one-time due date), `recurrence_pattern`
  enum (`one-time` | `daily` | `weekly` | `monthly`; `custom` reserved, rejected by the engine),
  `created_by` UUID (auth user), `created_at`/`updated_at` timestamptz.
- Household-scoped; members may create; edits follow the same rule (all members, per current
  UI affordances — confirm during schema review).

### chore_assignments
- `id` UUID PK, `chore_id` UUID FK, `household_id` UUID FK (composite for cross-household
  integrity — household filtering alone is insufficient), `assignee_id` UUID (auth user id,
  must be a member of the household), `due_date` date, `workload_points` integer copied from
  the chore at assignment time, `completed_date` date NULL, `source` (`automatic` | `manual`),
  `approval_status` (`pending` | `approved` | `rejected`, reserved).
- **Recurrence occurrence identity: UNIQUE `(chore_id, due_date)` for open assignments** —
  a recurring chore has at most one open assignment per occurrence date. This is the
  application's existing rule (`applyAllocationToState` replaces the open assignment for a
  chore+due date) and must be a database constraint so concurrent clients cannot create
  duplicates. Completed rows are history and must be preserved (never deleted on edit).
- **Duplicate completion prevention: `completed_date` transitions NULL → date exactly once.**
  The completion RPC must be idempotent: completing an already-completed assignment is a
  no-op returning the already-awarded state (mirrors `completeChoreInState`'s message:
  "points were already awarded").

### chore_availability
- `id` UUID PK, `household_id` UUID FK, `member_id` UUID (auth user id), `start_date`/`end_date`
  date (inclusive), `approved` boolean, `reason` text optional, reviewed/created timestamps.
  *(Superseded: 00020 uses `status` and `mode` instead of `approved`; see the status note above.)*
- Only **approved** periods affect allocation (engine rule). Approval is a household
  admin/owner action; the member themselves submits requests (Module 08/10 workflow —
  pending approval).

### Contribution history
- No separate table required: contributions are **derived** from completed assignments
  (`buildContributionSummaries`), preserving history. If a materialised summary is ever
  wanted for performance, it must be maintained transactionally — see §4.

## 3. RPC requirements (SECURITY DEFINER, execute granted to authenticated)

Client code must never write assignments/completions directly with business rules enforced
only in the browser. Required RPCs (names indicative):

1. `create_chore(p_household, p_draft…)` — validates title/points/date/recurrence server-side
   (same rules as `utils/chores/form.ts` + `operations.ts`), inserts the chore and its first
   assignment atomically, validates assignee membership.
2. `update_chore(p_chore_id, p_draft…)` — updates the chore and its **open** assignment only;
   completed history immutable; re-validates membership.
3. `apply_chore_allocation(p_chore_id, p_due_date, p_assignee_id)` — enforces the
   open-assignment-per-occurrence rule transactionally (INSERT … ON CONFLICT or
   SELECT … FOR UPDATE); validates assignee membership and availability approval state.
4. `complete_chore_assignment(p_assignment_id, p_completion_date)` — atomic completion:
   re-checks `completed_date IS NULL` under lock, sets it, awards points exactly once.
   Concurrent duplicate calls resolve to one award.
5. Availability submit/approve/revoke RPCs with role checks (member submits, admin/owner
   approves).

All RPCs re-validate the caller's household membership server-side (mirroring
`ChoresRepository.matchesScope` semantics at the interface level: household + user scope).

Error contract: raise stable codes (e.g. `NOT_AUTHORISED`, `INVALID_CHORE`, `ASSIGNMENT_NOT_OPEN`,
`MEMBER_NOT_IN_HOUSEHOLD`, `DUPLICATE_COMPLETION`) surfaced via PostgREST messages and mapped
client-side — same pattern as the household RPC error contract in
`src/household/household.errors.ts`.

## 4. Concurrency and consistency requirements

- **Concurrent assignment changes**: two clients applying allocation or editing the same
  chore+occurrence must serialise; the loser receives a revalidation error and re-fetches.
  Server-side: row locks or unique-constraint conflict handling inside the RPC.
- **Atomic contribution-point updates**: points are always derived from the completed
  assignment row within the same transaction as the completion. If a summary table is
  introduced, its update must be in that transaction — never a separate client step.
- **Occurrence identity**: `(chore_id, due_date)` is the natural key of an occurrence; the
  week view derives occurrences from the recurrence engine (`getOccurrences`) and matches
  recorded assignments by `(choreId, dueDate)` — the schema must keep that correspondence
  exact.
- **Stale-response behaviour (client contract, already implemented)**: the adapter keys all
  state by `(currentUserId, activeHouseholdId)`; a scope switch discards in-flight responses
  (generation + localRevision guards); optimistic mutations are rejected when the repository
  scope no longer matches; failed server writes must surface an error and trigger a re-fetch
  rather than silently reverting. The future server repository returns conflict errors the
  adapter maps to user-visible retry affordances.
- **Retry**: RPC retries are safe only because of the idempotent completion contract and
  occurrence uniqueness; the client must not retry non-idempotent drafts (create) without a
  user action.

## 5. RLS requirements

- All three tables: `USING public.is_household_member(household_id)` for SELECT;
  writes restricted to members (`INSERT … WITH CHECK`), with availability approval and any
  admin-gated operations via `public.is_household_admin(household_id)` where the workflow
  demands it (follow the existing household tables' RLS pattern — see AGENTS.md).
- No direct client INSERT/UPDATE/DELETE on `chore_assignments.completed_date` outside the
  completion RPC (rule enforcement in RPC + trigger guard).
- Cross-household reads impossible by RLS; the client scope key is convenience, never the
  security boundary.

## 6. Client integration seam (implemented, ready)

- `src/chores/repository-types.ts` — `ChoresRepository` interface: `load`, `matchesScope`,
  `createChore`, `updateChore`, `applyAllocation`, `completeChore` (all scoped).
- `src/chores/operations.ts` — pure single-source business operations shared by demo and
  production; the server repository can reuse the same validation semantics server-side.
- `src/chores/sessionLocalChoresRepository.ts` — current, clearly non-persistent
  implementation (concurrency contract mirrors the server requirements: scope re-validation,
  atomic state replacement, duplicate-completion rejection).
- A Supabase implementation would call the RPCs above, map error codes, and re-fetch on
  conflict; the adapter (`src/pages/chores/useHouseholdChoresState.ts`) needs no changes
  beyond the repository constructor.

## 7. Open questions for Developer 01 / schema review

1. May ordinary members edit/delete chores, or is that admin/owner-gated? (Current UI allows
   member edits of their household's chores.)
2. Should `chore_assignments` allow multiple assignees per occurrence (shared chores) or stay
   single-assignee (current model)?
3. Availability approval workflow granularity (member-submitted + admin-approved is assumed).
4. Exchange workflow (Module 09) tables — deliberately out of scope here; now proposed in
   [CHORES_EXCHANGE_PERSISTENCE_PROPOSAL.md](CHORES_EXCHANGE_PERSISTENCE_PROPOSAL.md).
5. Whether completed assignments are immutable (assumed yes — history preservation).
