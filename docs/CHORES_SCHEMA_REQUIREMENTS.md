# Chores data requirements for the future Supabase schema

Status: **requirements only. Nothing here is implemented in the database, deployed, or
approved.** Reserved migration range: **00020–00029** (see docs/SHARED_CONTRACTS.md).
Migrations need Developer 01's approval, and no SQL files exist yet.

This version applies Developer 01's Revision 1 and Revision 2 reviews (2026-12-06). It lists
what the Chores module (Developer 03) requires from the database. The design that satisfies
these requirements is in `docs/CHORES_DATABASE_DESIGN_PROPOSAL.md`; section numbers like
§3.4 refer to that file.

The reviewed client implementation is `feature/chores-lifestyle-mode` @ `baa40a2`, which is
frozen. Requirements the client doesn't meet yet are marked **OUTSTANDING**, with their
register ID from proposal §11.

## 1. Identity and scoping

- R1.1: Every row is scoped by `household_id`. Cross-household references are prevented by
  composite foreign keys, not only by filtering.
- R1.2: Member identity is the **auth user id** (`household_members.user_id` = `profiles.id`),
  never a membership id.
- R1.3: Authority comes from `auth.uid()` plus `household_members`. A client-supplied role or
  `scope.canManage` is never trusted.
- R1.4: Dates are calendar dates in Asia/Kuala_Lumpur. Points are non-negative integers.
- R1.5: Person columns (`created_by`, `archived_by`, `assignee_id`, `credited_member_id`,
  `decided_by`) store the auth user id **without a foreign key to `profiles`** (decision D3).
  Write-time RPC checks require a current household member.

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
- R3.2: One assignee per occurrence. The assignee may be NULL only while the record is open.
- R3.3: **Reassignment updates the existing open record** (same id). Completed and retired
  records are never reassigned, reopened or recreated.
- R3.4: States are open, completed and retired. Completed and retired are terminal, mutually
  exclusive and immutable.
- R3.5: A member may assign an unassigned occurrence or reassign their own open assignment.
  Reassigning **another member's** open assignment (edit, assign or allocation) requires
  owner/admin.
- R3.6: The server re-validates **every create, edit and assignment**:
  - the date is a real occurrence of the chore's recurrence;
  - the assignee is a current member;
  - the assignee has no approved **excluded** availability on that date.

  Client: assignment and allocation are implemented. **OUTSTANDING (C2):** create and edit.
- R3.7: **Stale protection:** occurrence writes carry the expected current assignee, and chore
  edits carry the expected `updated_at`. A mismatch is rejected so the client refetches.
  Client: the expected assignee is implemented; the expected `updated_at` is planned (C6).
- R3.8: Records are created lazily on first assignment. Concurrent first-assignments converge
  on one record.

## 4. Completion and points

- R4.1: Only the assignee completes, and only an open assignment of an active chore.
- R4.2: The **database generates the completion date**:
  `(now() at time zone 'Asia/Kuala_Lumpur')::date`. The client sends no date.
- R4.3: Points equal the record's `workload_points` and are **awarded exactly once**.
- R4.4: Attribution (`credited_member_id`) is fixed at completion and survives the member
  leaving and their account being deleted.
  - Database invariant: on a completed row, `assignee_id` is non-null and
    `credited_member_id = assignee_id` (proposal constraint
    `chore_assignments_completed_assignee_ck`).

## 5. Availability and Lifestyle Mode (decision D2)

- R5.1: States: `pending → approved | rejected`; `pending | approved → withdrawn` (the
  requesting member); `approved → revoked` (owner/admin).
- R5.2: Members submit only for themselves. Owners/admins approve, reject and revoke.
- R5.3: Only **approved** rows affect assignment, for due dates inside the period (end date
  inclusive).
- R5.4: Modes:
  - `exam` and `assignment` mean reduced load: still eligible, `+30` load score, applied
    client-side.
  - `semester-break`, `away`, `other` and NULL (legacy) mean excluded.
  - `other` requires a reason. For the named modes the reason is an optional note of up to
    120 characters.
  - The rationale for `+30` and the test coverage are in §3.6.
- R5.5: The server stores and validates `mode` and enforces **exclusion only**. The `+30`
  penalty is a client allocation input and isn't stored.
- R5.6: FK `(household_id, member_id) → household_members (household_id, user_id) ON DELETE
  CASCADE`, using the existing Core unique key. **No new Core constraint** is added.

## 6. Former members and account deletion (decisions D1 and D3)

- R6.1: Membership removal must never be blocked by Chores data. Chores must not add foreign-key
  blockers to a future account-deletion flow. This does not imply that the existing Core schema
  already supports end-to-end account deletion; Core references must be handled by a separate
  account-deletion policy.
- R6.2 (D1): An `AFTER DELETE` trigger on `household_members` releases the member's **open**
  assignments (`assignee_id := null`) in the same transaction. The caller must lock the
  affected household row before DELETE; the trigger's household lock is a re-acquisition and
  cannot establish the order after the membership row has already been locked. A multi-household
  account-deletion path must lock all affected household rows in deterministic ascending UUID
  order before deleting any memberships. Availability is deleted by cascade (§3.4).
- R6.3 (D3): Completed and retired records remain unchanged. Chores person columns have no
  `profiles` FK, so Chores adds no account-deletion blocker and does not erase history. Core's
  existing `households.created_by` and `household_invitations.created_by` references to
  `profiles` can still block profile deletion and require a separate Core policy (§3.5).
- R6.4: Former members' completed history and points **must remain accessible** to the
  household, labelled "Former member".
  - Server: the totals RPC includes former members.
  - Client: **OUTSTANDING (C1).** The history and contribution lists currently drop
    non-members.

## 7. Concurrency and client consistency

- R7.1: **Household-first lock order** in every Chores write path: household row → membership
  re-check → chore → assignments → availability. Every membership-deletion caller must also
  lock the affected household row(s) before locking/deleting membership rows; multi-household
  deletion locks household ids in deterministic ascending UUID order. The D1 AFTER DELETE
  trigger cannot establish this order by itself (§3.4).
- R7.2: Completion vs archive, assignment vs departure, assignment or edit vs approval, and
  edit vs edit are all serialised by the household lock.
- R7.3: Stable error codes (`28000`, `42501`, `22023`, `23503`, `P0001`–`P0004`) are mapped
  client-side.
- R7.4: Household or user switching must discard stale asynchronous results and reject stale
  mutations. Client: implemented (PR #7).
- R7.5: A **committed mutation must stay distinguishable from a later refresh failure**, so the
  user never retries a write that succeeded. **OUTSTANDING (C3).**

## 8. Security and privileges

- R8.1: RLS is enabled, member SELECT policies are created, and privileges are revoked and
  granted **in the same migration that creates each table**.
- R8.2: Clients get SELECT only. Every write goes through SECURITY DEFINER RPCs with
  `set search_path = ''`.
- R8.3: A guard trigger rejects deletes and changes to terminal rows, even for privileged
  paths.

## 9. Loading and totals

- R9.1: Occurrence loading may be windowed by date.
- R9.2: Contribution totals come from a separate all-time aggregate (including former members)
  and are never summed from a window (planned contract addition C5).

## 10. Explicitly excluded

- **Chore Exchange (Module 09):** no table, RPC or migration in 00020–00029. It stays
  session-local. Its future proposal must include revalidating **availability** on acceptance
  (**OUTSTANDING (C4)**).
- **A server-side allocation engine.**
- **`approval_status` on assignments** (dropped).
