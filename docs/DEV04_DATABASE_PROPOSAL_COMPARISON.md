# Developer 04 — Database Proposal Comparison (H-12)

Status: DOCUMENTATION — comparison prepared for Developer 01's formal review.
Date: 2026-12-06. Reserved migration range: `00030–00039` (unchanged).

## 1. Documents compared

| Document | Location | Status line |
|---|---|---|
| Latest available proposal | `docs/DEV04_PHASE1_DATABASE_DESIGN_PROPOSAL.md` | "REVISED PROPOSAL (r5)" |
| Earlier design | The same document's r1–r4 content (single tracked file, revised in place) | Historical revisions in-file |

**VERIFIED:** the repository contains exactly one proposal document
(`DEV04_PHASE1_DATABASE_DESIGN_PROPOSAL.md`). No separate newer proposal file
exists. The "earlier r5 design" and the "latest available proposal" are
therefore the same artefact: r5 is the current and final revision.

## 2. Comparison result

**The two documents are identical. No differences are documented or invented.**

Specifically:

- **Tables, columns, relationships, constraints** — unchanged between r5 and
  the latest proposal: five tables (`household_items`, `item_requests`,
  `item_activity`, `household_issues`, `issue_updates`) with the r4/r5
  definitions (composite FKs via `UNIQUE (id, household_id)` on the two feature
  parent tables, split `item_kind` lifecycles, nullable actor references with
  server-generated `*_name` snapshots, archival fields).
- **RPC functions** — unchanged: 17 RPCs (list in
  `DEV04_FIVE_MODULE_DATABASE_MAPPING.md` §2). No functions added, removed,
  renamed or modified since r5.
- **RLS policies and privileges** — unchanged: RLS + least-privilege grants
  created atomically with each table; no direct client write path to any
  feature table (all mutations RPC-only).
- **Authorisation matrix** — unchanged (18 actions × member/admin/owner).
- **Transaction handling and concurrency** — unchanged: household → parent →
  child locking order, post-lock revalidation, conditional quantity updates;
  the direct-membership-DELETE race remains documented as unresolved, not
  silently resolved.
- **Migration ordering and dependencies** — unchanged: five migrations in
  `00030–00034`, each table's security created with the table, RPCs last.
- **Unresolved technical decisions** — unchanged: the §16 decision register
  carries the same open items (restated in
  `DEV04_OUTSTANDING_TECHNICAL_DECISIONS.md`).

## 3. What has changed around the proposal since r5 (context, not proposal changes)

These are **VERIFIED** environment changes that do not alter the proposal:

1. **Core baseline advanced** from `49c8a6a` to `9277baf` (PR #6, core
   dashboard/navigation). Developer 04-relevant additions to Core:
   `changeMemberRole`, `removeMember`, `transferOwnership` service functions
   in `src/household/household.service.ts`. The proposal's reserved range and
   design are unaffected; these Core RPCs handle membership administration the
   proposal explicitly leaves to Core.
2. Developer 04 demo modules for **Shopping Lists, Facility Bookings and House
   Rules** (H-06/H-07/H-08) were implemented with local demo state. These
   modules are **not covered** by the r5 proposal — new schema proposals are
   required (see `DEV04_FIVE_MODULE_DATABASE_MAPPING.md` §3).
3. Demo implementation revealed two design-relevant clarifications that should
   be folded into the proposal at the next revision (**PROPOSED**, not applied):
   - `demoId` namespace collisions (H-04.6) justify the proposal's
     `gen_random_uuid()` PK choice — no change needed, but worth an explicit
     note.
   - The departed-member "active flag" demo model maps to the Core
     `household_members` row removal, consistent with r5 §8.2 — no change
     needed.
4. Developer 01 has confirmed (H-12 context): the 17-RPC count is not subject
   to an arbitrary limit; each RPC needs function-by-function justification
   (delivered in `DEV04_FIVE_MODULE_DATABASE_MAPPING.md` §2).

## 4. Conclusion

The r5 proposal remains the authoritative working design. Any future revision
(r6) should be driven by Developer 01's decisions on the outstanding register
and by the new Phase 2 schema proposals for the three unmapped modules.
