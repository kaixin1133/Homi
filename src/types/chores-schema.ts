/**
 * Supabase-js Database entries for the Chores schema, migrations 00020–00024
 * (Developer 03). These are the snake_case database row shapes — the Chores
 * module's camelCase domain types (src/types/chores.ts) are mapped from them
 * in src/chores/supabaseChoresRepository.ts, never re-declared here.
 *
 * NOT DEPLOYED: migrations 00020–00024 exist in the repository but have not
 * been applied to the hosted project. These entries are the prepared client
 * contract for the authorised client-integration gate (gate 4) and keep the
 * shared client (src/services/supabase.ts) typed in the meantime.
 *
 * Conventions (see the migrations):
 * - All Chores tables are RLS-gated with SELECT-only client privileges;
 *   every write goes through SECURITY DEFINER RPCs, hence Insert: never and
 *   Update: never.
 * - Person columns (assignee_id, credited_member_id, requester_id,
 *   target_member_id, …) hold AUTH user ids without profile foreign keys (D3).
 * - Date-only columns are "YYYY-MM-DD" in Asia/Kuala_Lumpur (MYT, fixed UTC+8);
 *   timestamptz columns are ISO strings.
 * - chore_exchanges is participant-only readable (E2); the base
 *   chore_availability table is not client-readable at all — reads go through
 *   the chore_availability_visible security-barrier view.
 */
import type { Database as CoreDatabase } from './supabase'

/** DB recurrence pattern; 'custom' is client-reserved (see types/chores.ts). */
export type ChoresRecurrencePatternDb = 'one-time' | 'daily' | 'weekly' | 'monthly'

export interface ChoresRow {
  id: string
  household_id: string
  title: string
  description: string | null
  workload_points: number
  start_date: string
  recurrence_pattern: ChoresRecurrencePatternDb
  archived_at: string | null
  archived_by: string | null
  created_by: string
  created_at: string
  updated_at: string
}

export interface ChoreAssignmentsRow {
  id: string
  household_id: string
  chore_id: string
  due_date: string
  assignee_id: string | null
  workload_points: number
  source: 'manual' | 'automatic'
  completed_date: string | null
  completed_at: string | null
  credited_member_id: string | null
  retired_date: string | null
  created_by: string
  created_at: string
  updated_at: string
}

export interface ChoreAvailabilityRow {
  id: string
  household_id: string
  member_id: string
  start_date: string
  end_date: string
  mode: 'exam' | 'assignment' | 'semester-break' | 'away' | 'other' | null
  reason: string | null
  status: 'pending' | 'approved' | 'rejected' | 'withdrawn' | 'revoked'
  decided_by: string | null
  decided_at: string | null
  created_at: string
  updated_at: string
}

/** Row of the chore_availability_visible view (the only availability read surface). */
export interface ChoreAvailabilityVisibleRow {
  id: string
  household_id: string
  member_id: string
  start_date: string
  end_date: string
  mode: ChoreAvailabilityRow['mode']
  /** Null for non-requester/non-admin readers, by design. */
  reason: string | null
  status: ChoreAvailabilityRow['status']
  decided_by: string | null
  decided_at: string | null
  created_at: string
  updated_at: string
}

export type ChoreExchangeStatusDb = 'pending' | 'accepted' | 'rejected' | 'cancelled' | 'expired'

export interface ChoreExchangesRow {
  id: string
  household_id: string
  requester_id: string
  target_member_id: string
  offered_assignment_id: string
  wanted_assignment_id: string | null
  status: ChoreExchangeStatusDb
  offered_due_date: string
  offered_workload_points: number
  wanted_due_date: string | null
  wanted_workload_points: number | null
  requested_date: string
  decided_date: string | null
  decided_at: string | null
  created_at: string
  updated_at: string
}

type NeverInsert = { Insert: never; Update: never; Relationships: [] }

type ChoresTables = {
  chores: { Row: ChoresRow } & NeverInsert
  chore_assignments: { Row: ChoreAssignmentsRow } & NeverInsert
  /** Not client-readable: use the chore_availability_visible view. */
  chore_availability: { Row: ChoreAvailabilityRow } & NeverInsert
  chore_exchanges: { Row: ChoreExchangesRow } & NeverInsert
}

type ChoresViews = {
  chore_availability_visible: { Row: ChoreAvailabilityVisibleRow; Relationships: [] }
}

type ChoresFunctionMap = {
  // 00021 — core
  create_chore: {
    Args: {
      p_household_id: string
      p_title: string
      p_description: string | null
      p_workload_points: number
      p_start_date: string
      p_recurrence_pattern: string
      p_assignee_id?: string | null
    }
    Returns: string
  }
  update_chore: {
    Args: {
      p_chore_id: string
      p_title: string
      p_description: string | null
      p_workload_points: number
      p_start_date: string
      p_recurrence_pattern: string
      p_assignee_id: string | null
      p_expected_updated_at: string
    }
    Returns: undefined
  }
  assign_chore_occurrence: {
    Args: {
      p_chore_id: string
      p_due_date: string
      p_assignee_id: string
      p_expected_assignee_id: string | null
      p_source?: 'manual' | 'automatic'
    }
    Returns: string
  }
  complete_chore_assignment: { Args: { p_assignment_id: string }; Returns: number }
  get_chore_contribution_totals: {
    Args: { p_household_id: string }
    Returns: {
      member_id: string
      completed_count: number
      completed_points: number
      outstanding_points: number
    }[]
  }
  // 00022 — availability / Lifestyle Mode
  submit_availability: {
    Args: {
      p_household_id: string
      p_start_date: string
      p_end_date: string
      p_mode: string | null
      p_reason: string | null
    }
    Returns: string
  }
  decide_availability: { Args: { p_availability_id: string; p_approve: boolean }; Returns: undefined }
  withdraw_availability: { Args: { p_availability_id: string }; Returns: undefined }
  revoke_availability: { Args: { p_availability_id: string }; Returns: undefined }
  // 00023 — archive
  archive_chore: { Args: { p_chore_id: string }; Returns: number }
  // 00024 — exchange
  request_chore_exchange: {
    Args: {
      p_offered_assignment_id: string
      p_target_member_id: string
      p_wanted_assignment_id?: string | null
    }
    Returns: string
  }
  accept_chore_exchange: { Args: { p_exchange_id: string }; Returns: string }
  reject_chore_exchange: { Args: { p_exchange_id: string }; Returns: undefined }
  cancel_chore_exchange: { Args: { p_exchange_id: string }; Returns: undefined }
}

/**
 * The Chores-extended Database shape, following the Finance extension
 * pattern (financeDatabase.types.ts): the shared Core Database generic stays
 * untouched; getChoresSupabase() (src/chores/choresClient.ts) returns the
 * shared client typed against this extension. When the project adopts
 * `supabase gen types` centrally, this should be folded into the generated
 * output.
 */
export interface ChoresDatabase {
  public: {
    Tables: CoreDatabase['public']['Tables'] & ChoresTables
    Views: CoreDatabase['public']['Views'] & ChoresViews
    Functions: CoreDatabase['public']['Functions'] & ChoresFunctionMap
    Enums: CoreDatabase['public']['Enums']
    CompositeTypes: CoreDatabase['public']['CompositeTypes']
  }
}
