/**
 * Chores UI types (Developer 03, Prompt 04).
 *
 * UI-layer extensions on top of src/types/chores.ts. Kept in a separate file
 * so the Prompt 03 core types stay untouched. "Demo*" types hold the local
 * demonstration state until Developer 01's household/auth integration lands.
 */
import type {
  Chore,
  ChoreAssignment,
  ChoreAvailability,
  ChoreDateOnly,
  ChoreExchange,
  ChoreStatus,
  ContributionSummary,
} from './chores'

/** Demo availability period, associated with a demo member for display. */
export interface DemoAvailability extends ChoreAvailability {
  memberId: string
}

/** A fictional household member for the demo data (no real user data). */
export interface DemoMember {
  id: string
  name: string
}

/** Demo household state: members, chore definitions, assignments and availability. */
export interface DemoChoresState {
  members: DemoMember[]
  chores: Chore[]
  assignments: ChoreAssignment[]
  availability: DemoAvailability[]
  /** Chore exchange requests (Module 09 demo). */
  exchanges: ChoreExchange[]
  /** Fixed MYT calendar date the demo state is observed at. */
  currentDate: ChoreDateOnly
  /** Fictional member id of the "signed-in" demo user. */
  currentUserId: string
}

/** A chore with its derived status for display (status is never stored). */
export interface ChoreCardData {
  assignment: ChoreAssignment
  chore: Chore
  status: ChoreStatus
}

/** Chore form values; strings mirror raw form input before validation. */
export interface ChoreFormValues {
  title: string
  description: string
  assigneeId: string
  /** "YYYY-MM-DD" from the date input, validated on submit. */
  dueDate: string
  /** Raw workload-points input, validated as an integer on submit. */
  workloadPoints: string
  recurrencePattern: Chore['recurrence']['pattern']
}

/** Errors per chore form field, keyed by field name. */
export type ChoreFormErrors = Partial<Record<keyof ChoreFormValues, string>>

/** One completion record for history display. */
export interface ChoreHistoryEntry {
  assignment: ChoreAssignment
  chore: Chore
  member: DemoMember
}

/** A member's contribution row including their derived summary. */
export interface ContributionRow {
  member: DemoMember
  summary: ContributionSummary
}

/** A chore shown in swap UI: one assignment with its chore title (display only). */
export interface SwapChoreOption {
  assignmentId: string
  title: string
  workloadPoints: number
  dueDate: ChoreDateOnly
}
