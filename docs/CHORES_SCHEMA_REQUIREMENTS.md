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

This revision applies Developer 01's schema review (2026-12-06). It lists what the Chores
module (Developer 03) requires from the database. The concrete design that satisfies these
requirements is in `docs/CHORES_DATABASE_DESIGN_PROPOSAL.md`. The client side of every rule
below is already implemented in:
- `src/chores/operations.ts` (pure operations);
- `src/chores/repository-types.ts` (the `ChoresRepository` contract);
- the session-local repository.

## 1. Identity and scoping

- R1.1: Every row is scoped by `household_id`. Cross-household references are prevented by
  composite foreign keys, not only by filtering.
- R1.2: Member identity is the **auth user id** (`household_members.user_id` = `profiles.id`),
  never a membership id.
- R1.3: Authority comes from `auth.uid()` plus `household_members`. A client-supplied role or
  `scope.canManage` is never trusted.
- R1.4: Dates are calendar dates in Asia/Kuala_Lumpur. Points are non-negative integers.

## 2. Chores (definitions)

- R2.1: Title is 1–80 characters after trimming. Description is optional, 500 characters
  maximum, and stored as NULL when empty.
- R2.2: Recurrence is `one-time | daily | weekly | monthly`. `custom` is rejected.
- R2.3: **Any member** may create and edit a chore definition.
- R2.4: **Soft archive only, by owner/admin.** Archiving is one-way, retires the chore's open
  assignments, and keeps completed history. No hard delete exists.
- R2.5: Archived chores cannot be edited, assigned or completed.

## 3. Assignments (occurrences)

- R3.1: **Unconditional `UNIQUE (chore_id, due_date)`.** One permanent record per occurrence.
- R3.2: One assignee per occurrence. The assignee may be NULL only while the record is open
  (for example after its member left).
- R3.3: **Reassignment updates the existing open record** (same id). Completed and retired
  records are never reassigned, reopened or recreated.
- R3.4: States are open, completed and retired. Completed and retired are terminal,
  mutually exclusive, and immutable.
- R3.5: A member may assign an unassigned occurrence or reassign their own open assignment.
  Reassigning **another member's** open assignment, whether through edit, assign or
  allocation, requires owner/admin.
- R3.6: The server re-validates every assignment:
  - the date is a real occurrence of the chore's recurrence;
  - the assignee is a current member;
  - the assignee has no approved **excluded** availability on that date.
- R3.7: **Stale protection:** occurrence writes carry the expected current assignee, and
  chore edits carry the expected `updated_at`. A mismatch is rejected so the client refetches.
- R3.8: Records are created lazily on first assignment. Concurrent first-assignments must
  converge on one record.

## 4. Completion and points

- R4.1: Only the assignee completes, and only an open assignment of an active chore.
- R4.2: The **database generates the completion date** in Asia/Kuala_Lumpur. The client sends
  no date.
- R4.3: Points equal the record's `workload_points` and are **awarded exactly once**. A retry
  or concurrent completion never awards twice.
- R4.4: Attribution is fixed at completion (`credited_member_id`) and survives the member
  leaving.

## 5. Availability (including Lifestyle Mode, new for review)

- R5.1: States: `pending → approved | rejected`; `pending | approved → withdrawn` (by the
  requesting member); `approved → revoked` (by owner/admin).
- R5.2: Members submit only for themselves. Owners/admins approve, reject and revoke.
- R5.3: Only **approved** rows affect assignment.
- R5.4: `mode` is `exam | assignment | semester-break | away | other`, or NULL for legacy
  time away.
  - `exam` and `assignment` mean reduced load (still assignable).
  - All other values mean excluded.
  - `other` requires a reason; for the named modes the reason is an optional note of up to
    120 characters.
- R5.5: FK `(household_id, member_id) → household_members (household_id, user_id) ON DELETE
  CASCADE`. This uses the existing Core unique, and **no new Core constraint** is added.

## 6. Former members

- R6.1: Self-leave and admin removal must **never be blocked** by Chores data.
- R6.2: On removal, the member's availability is deleted (cascade) and their **open**
  assignments are released to unassigned, within the same transaction.
- R6.3: Completed and retired records are unchanged. The client will show a non-member's
  history as "Former member", because Core RLS hides their profile.

## 7. Concurrency

- R7.1: **Household-first lock order** in every write path: household row → membership
  re-check → chore → assignments → availability. The household lock uses the same statement
  as the Core membership RPCs.
- R7.2: Completion vs archive, assignment vs leave, and assignment vs approval are all
  serialised by the household lock.
- R7.3: Stable error codes (`28000`, `42501`, `22023`, `23503`, `P0001`–`P0004`) are mapped
  client-side, as in `src/household/household.errors.ts`.

## 8. Security and privileges

- R8.1: RLS is enabled, member SELECT policies are created, and privileges are revoked and
  granted **in the same migration that creates each table**.
- R8.2: Clients get SELECT only. Every write goes through SECURITY DEFINER RPCs with
  `set search_path = ''`.
- R8.3: A guard trigger rejects deletes and changes to terminal rows even for privileged
  paths.

## 9. Loading and totals

- R9.1: Occurrence loading may be windowed by date.
- R9.2: Contribution totals come from a separate all-time aggregate, and are never summed from
  a window.

## 10. Explicitly excluded

- A server-side allocation engine. Suggestions stay client-side, and only the applied
  assignment is validated server-side.
- `approval_status` on assignments (dropped).
- Chore Exchange (Module 09) was originally excluded from 00020–00029 (session-local only);
  it is now proposed and authored as migration 00024 (not deployed) under the approved
  decision E1 — see
  [CHORES_EXCHANGE_PERSISTENCE_PROPOSAL.md](CHORES_EXCHANGE_PERSISTENCE_PROPOSAL.md).
