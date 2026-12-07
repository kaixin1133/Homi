# Developer 04 — Phase 2 Database Design: Facility Bookings (H-13)

Status: PROPOSED — documentation only. **REVISED per Developer 01's "APPROVED WITH REQUIRED CHANGES" review (H-15).**
Companion to the r5 proposal and mapping doc §3C. Date: 2026-12-06.
Supports the existing demo workflows (VERIFIED in `BookingsSection.tsx` + store).

---

## 1. Tables

### T1 — `facilities`

| Column | Type / constraints |
|---|---|
| `id` | `uuid PK default gen_random_uuid()` |
| `household_id` | `uuid not null references public.households (id)` |
| `name` | `text not null check (char_length(btrim(name)) between 1 and 120)` |
| `description` | `text null` |
| `available` | `boolean not null default true` — false = under maintenance |
| `created_by` | `uuid not null references public.profiles (id)` |
| `created_at` / `updated_at` | `timestamptz not null default now()` (+ trigger) |

- `unique (id, household_id)` — composite-isolation anchor.
- Duplicate-name policy: `unique (household_id, lower(btrim(name)))` — PROPOSED.

### T2 — `facility_bookings`

| Column | Type / constraints |
|---|---|
| `id` | `uuid PK default gen_random_uuid()` |
| `household_id` | `uuid not null` |
| `facility_id` | `uuid not null` — **composite FK `(facility_id, household_id) → facilities(id, household_id)`** |
| `booking_date` | `date not null` — **calendar date in Asia/Kuala_Lumpur (H-15 Correction C)**; slot start/end and past/started checks are computed in MYT, not the server timezone |
| `start_hour` | `integer not null check (start_hour between 9 and 21)` — 1-hour slot; `end = start + 1 hour` derived, never stored |
| `booked_by` | `uuid null references public.profiles (id) on delete set null` + `booked_by_name text not null` snapshot — **H-15 Correction B**: nullable + snapshot so account deletion cannot violate constraints |
| `notes` | `text null check (char_length(notes) <= 500)` |
| `status` | `text not null default 'upcoming' check (status in ('upcoming','cancelled')) — **H-15 Correction C:** `completed` is NOT persisted; it is derived on read when the one-hour slot has ended in Asia/Kuala_Lumpur (P7: read-time derivation) |
| `cancelled_by` | `uuid null references public.profiles (id) on delete set null` + `cancelled_by_name text null` — **H-15 Correction B**: nullable + snapshot (account-deletion safe) |
| `cancellation_reason` | `text null check (char_length(cancellation_reason) <= 200)` |
| `created_at` | `timestamptz not null default now()` |

CHECKs — **corrected per H-15 Correction B** (account deletion must not violate them): `status = 'cancelled' implies (cancellation_reason is not null or cancelled_by_name is not null)` — attribution survives via the snapshot even when the id nulls out. **`completed` is not persisted (H-15 Correction C)**: it is derived on read when `booking_date + (start_hour + 1)` hours has passed in Asia/Kuala_Lumpur.

**Overlap prevention (the core guarantee):**
```
create unique index facility_bookings_no_overlap
  on public.facility_bookings (facility_id, booking_date, start_hour)
  where status <> 'cancelled';
```
A partial **unique** index — correct here because slots are fixed 1-hour windows
(P2 decision), so `(facility_id, date, start_hour)` fully identifies occupancy.
Cancelled bookings are excluded by the predicate, so they never block. Concurrent
creates race on the index and one fails cleanly with a unique-violation mapped to
`BOOKING_SLOT_TAKEN`. An exclusion constraint (`tstzrange &&`) is the alternative
if variable-length slots are ever approved (P2/P3) — **NEEDS APPROVAL** on mechanism.

**Past prevention**: enforced in the booking RPCs (compare `booking_date` to the
server's current date) — a static CHECK cannot reference `now()` portably.

---

## 2. RLS and privileges

| Table | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| `facilities` | member | none — `add_facility` RPC | none — `update_facility` RPC | none |
| `facility_bookings` | member (own + household per policy choice — **NEEDS APPROVAL**: members seeing all household bookings matches the demo) | none — `create_facility_booking` RPC | none — `reschedule`/`cancel` RPCs | none |

No DELETE policy anywhere: cancellations are status transitions with recorded
reasons; history is preserved.

---

## 3. RPC functions (PROPOSED — 7)

| Function | Actor | Guards (after household → facility → booking locks) | History | Errors |
|---|---|---|---|---|
| `add_facility(p_household_id, p_name, p_description)` | Admin/owner | **`p_household_id` is an untrusted selector (H-15 Correction A):** lock the household, revalidate the actor's active admin/owner membership via `auth.uid()`; non-empty name; duplicate index | `facility_added` | `INVALID_FACILITY`, `NOT_AUTHORISED` |
| `update_facility(p_facility_id, p_name, p_description)` | Admin/owner | Lock; changed | `facility_updated` | `FACILITY_NOT_FOUND`, `NOT_AUTHORISED`, `INVALID_FACILITY` |
| `set_facility_availability(p_facility_id, p_available)` | Admin/owner | Lock; changed | `facility_availability_changed` | `FACILITY_NOT_FOUND`, `NOT_AUTHORISED` |
| `create_facility_booking(p_facility_id, p_date, p_start_hour, p_notes)` | Member | Facility available; **slot must not have already started** (MYT comparison of `booking_date + start_hour` vs current MYT time — H-15 Correction C); slot range; overlap index as backstop + explicit pre-check | `booking_created` | `FACILITY_UNAVAILABLE`, `BOOKING_IN_PAST`, `INVALID_SLOT`, `BOOKING_SLOT_TAKEN` |
| `reschedule_facility_booking(p_booking_id, p_date, p_start_hour, p_notes)` | Own booking only | Locks; own; **slot must not have started (MYT)** — rescheduling after start is refused (H-15 Correction C); facility available; overlap excluding self | `booking_updated` | `NOT_AUTHORISED`, `BOOKING_NOT_UPCOMING`, `BOOKING_SLOT_TAKEN`, … |
| `cancel_facility_booking(p_booking_id, p_reason)` | Own booking, or any upcoming booking for **admin/owner** — **H-15 Correction D: `p_admin` removed;** actor and role derived server-side via `auth.uid()` + household membership, never a client flag | Locks; upcoming; **slot must not have started (MYT)** — cancellation after start is refused; own-or-admin-role (derived); reason required when cancelling another member's booking | `booking_cancelled` (own) / `booking_admin_cancelled` (role-derived admin, distinct activity type) | `NOT_AUTHORISED`, `BOOKING_NOT_UPCOMING`, `REASON_REQUIRED` |
| — | — | *Slot-*level completion (`upcoming → completed`) is derived on read, not an RPC | — | — |

Departed members are refused by the shared membership revalidation on every
member-path RPC. Admin-path checks the actor's current admin role.

---

## 4. Concurrency

Household → facility → booking lock order (r5 §11 protocol). Overlap: partial
unique index is the authoritative backstop plus an explicit pre-check that gives
the friendly `BOOKING_SLOT_TAKEN` error. Reschedule excludes its own record from
the conflict check. Idempotency: repeat cancels are refused by the
`status = 'upcoming'` re-check (already cancelled → no-op).

## 4b. Indexes

- `facilities (household_id)`; partial unique on lower(btrim(name)).
- `facility_bookings (household_id)`; `(facility_id, booking_date, start_hour) WHERE status <> 'cancelled'` (overlap index, doubles as the common query path); `(booked_by)` for "my bookings"; `(booking_date)` for date filters.

## 5b. Activity/history persistence — CORRECTED (H-15 Correction E)

Phase 2 activity is persisted in the shared **`household_activity`** table
(design in section 5b below), written only by authorised SECURITY DEFINER RPCs
inside the mutating transaction. Booking/facility events are
`household_activity` rows tagged `module = 'facility_bookings'`.

### Shared `household_activity` table (PROPOSED — one table for all Phase 2 modules)

| Column | Type / constraints |
|---|---|
| `id` | `uuid PK default gen_random_uuid()` |
| `household_id` | `uuid not null references public.households (id)` |
| `module` | `text not null check (module in ('shopping','facility_bookings','house_rules'))` |
| `entity_type` | `text not null` (e.g. `facility_booking`, `shopping_item`, `house_rule`) |
| `entity_id` | `uuid not null` |
| `action` | `text not null` — typed event identifier (e.g. `booking_created`, `shopping_item_purchased`, `rule_acknowledged`) |
| `actor_id` | `uuid null references public.profiles (id) on delete set null` — **H-15 Correction B: nullable** |
| `actor_name` | `text not null` — immutable server-generated snapshot |
| `payload` | `jsonb not null default '{}'::jsonb` — event-specific data (deltas, reasons, statuses) |
| `created_at` | `timestamptz not null default now()` |

- **Append-only**: no UPDATE/DELETE grants or policies; no client INSERT grant — rows written only by authorised SECURITY DEFINER RPCs in the mutating transaction.
- **RLS**: SELECT for `is_household_member(household_id)`; INSERT/UPDATE/DELETE refused for all clients.
- **Privileges**: `revoke all from public, anon, authenticated`; `grant select to authenticated`; RPCs write as table owners.
- **Indexes**: `(household_id, created_at desc)`; `(household_id, module)`.
- **Migration**: `00046` — after all Phase 2 tables exist (Correction G).
- Phase 1 adoption option: Inventory/Issue activity MAY migrate here later — OPEN decision (P14).

## 6. Migration placement — CORRECTED (H-15 Correction G)

Agreed numbering (H-15 Correction G, range `00040–00049`): `00042` facilities + bookings tables + RLS/grants; `00043`
facility RPCs. `00046` (shared `household_activity`) must exist before any facility
RPC that writes activity. Depends on 00001, 00003 helpers, 00002 triggers.


## 7. Cross-module integrity

Bookings never dispatch into Finance or any other module — no cross-table
writes exist in the design. VERIFIED consistent with the demo reducer and the
H-09 audit.
