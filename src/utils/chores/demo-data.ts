/**
 * Chores demo data (Developer 03, Prompt 04).
 *
 * DEMONSTRATION DATA ONLY — fictional members and chores. This exists because
 * Developer 01's authentication, household membership and database integration
 * are not implemented yet. It must be replaced by real Supabase data later;
 * nothing here is persisted, and the UI labels it as demo data.
 *
 * All dates are MYT calendar dates ("YYYY-MM-DD") anchored around the fixed
 * demo observation date 2026-12-03, so statuses stay deterministic in tests.
 */
import type { Chore, ChoreAssignment, ChoreAvailability, ChoreExchange } from '../../types/chores'
import type { DemoChoresState } from '../../types/chores-ui'

/** Fixed observation date — statuses are derived relative to this day. */
export const DEMO_CURRENT_DATE = '2026-12-03'

/** Fictional "signed-in" user. */
export const DEMO_CURRENT_USER_ID = 'member-2'

const DEMO_MEMBERS: DemoChoresState['members'] = [
  { id: 'member-1', name: 'Amirah' },
  { id: 'member-2', name: 'Ben' },
  { id: 'member-3', name: 'Chloe' },
  { id: 'member-4', name: 'Dev' },
]

const DEMO_CHORES: Chore[] = [
  {
    id: 'chore-dishes',
    title: 'Wash the dishes',
    workloadPoints: 10,
    startDate: '2026-11-02',
    recurrence: { pattern: 'daily' },
  },
  {
    id: 'chore-trash',
    title: 'Take out the trash',
    workloadPoints: 5,
    startDate: '2026-11-03',
    recurrence: { pattern: 'daily' },
  },
  {
    id: 'chore-bathroom',
    title: 'Clean the bathroom',
    workloadPoints: 30,
    startDate: '2026-11-08',
    recurrence: { pattern: 'weekly' },
  },
  {
    id: 'chore-vacuum',
    title: 'Vacuum the living room',
    workloadPoints: 20,
    startDate: '2026-11-08',
    recurrence: { pattern: 'weekly' },
  },
  {
    id: 'chore-laundry',
    title: 'Wash shared towels',
    workloadPoints: 10,
    startDate: '2026-11-28',
    recurrence: { pattern: 'weekly' },
  },
  {
    id: 'chore-descale',
    title: 'Descale the kettle',
    workloadPoints: 15,
    startDate: '2026-10-01',
    recurrence: { pattern: 'monthly' },
  },
  {
    id: 'chore-fridge',
    title: 'Deep-clean the fridge',
    workloadPoints: 40,
    startDate: '2026-10-15',
    recurrence: { pattern: 'monthly' },
  },
  {
    id: 'chore-xfan',
    title: 'Wash the fan covers',
    workloadPoints: 25,
    startDate: '2026-12-04',
    recurrence: { pattern: 'one-time' },
    description: 'Soak in soapy water, dry on the balcony before refitting.',
  },
  {
    id: 'chore-inbox',
    title: 'Clear the hallway pigeonhole',
    workloadPoints: 8,
    startDate: '2026-12-05',
    recurrence: { pattern: 'one-time' },
  },
]

const DEMO_ASSIGNMENTS: ChoreAssignment[] = [
  // Completed history (varied completion dates, oldest first).
  { id: 'asgn-1', choreId: 'chore-dishes', assigneeId: 'member-1', dueDate: '2026-11-28', workloadPoints: 10, completedDate: '2026-11-28' },
  { id: 'asgn-2', choreId: 'chore-vacuum', assigneeId: 'member-4', dueDate: '2026-11-22', workloadPoints: 20, completedDate: '2026-11-23' },
  { id: 'asgn-3', choreId: 'chore-descale', assigneeId: 'member-3', dueDate: '2026-11-01', workloadPoints: 15, completedDate: '2026-10-31' },
  { id: 'asgn-4', choreId: 'chore-trash', assigneeId: 'member-2', dueDate: '2026-12-01', workloadPoints: 5, completedDate: '2026-12-02' },
  { id: 'asgn-5', choreId: 'chore-laundry', assigneeId: 'member-1', dueDate: '2026-11-28', workloadPoints: 10, completedDate: '2026-11-27' },
  { id: 'asgn-6', choreId: 'chore-fridge', assigneeId: 'member-2', dueDate: '2026-11-15', workloadPoints: 40, completedDate: '2026-11-14' },
  { id: 'asgn-7', choreId: 'chore-bathroom', assigneeId: 'member-3', dueDate: '2026-11-22', workloadPoints: 30, completedDate: '2026-11-22' },
  // Overdue (due before 2026-12-03, incomplete).
  { id: 'asgn-8', choreId: 'chore-dishes', assigneeId: 'member-2', dueDate: '2026-12-02', workloadPoints: 10, completedDate: null },
  { id: 'asgn-9', choreId: 'chore-bathroom', assigneeId: 'member-1', dueDate: '2026-11-29', workloadPoints: 30, completedDate: null },
  { id: 'asgn-10', choreId: 'chore-descale', assigneeId: 'member-4', dueDate: '2026-12-01', workloadPoints: 15, completedDate: null },
  // Pending (due today or later).
  { id: 'asgn-11', choreId: 'chore-dishes', assigneeId: 'member-3', dueDate: '2026-12-03', workloadPoints: 10, completedDate: null },
  { id: 'asgn-12', choreId: 'chore-trash', assigneeId: 'member-4', dueDate: '2026-12-03', workloadPoints: 5, completedDate: null },
  { id: 'asgn-13', choreId: 'chore-vacuum', assigneeId: 'member-3', dueDate: '2026-12-06', workloadPoints: 20, completedDate: null },
  { id: 'asgn-14', choreId: 'chore-laundry', assigneeId: 'member-2', dueDate: '2026-12-05', workloadPoints: 10, completedDate: null },
  { id: 'asgn-15', choreId: 'chore-fridge', assigneeId: 'member-1', dueDate: '2026-12-15', workloadPoints: 40, completedDate: null },
  { id: 'asgn-16', choreId: 'chore-xfan', assigneeId: 'member-2', dueDate: '2026-12-04', workloadPoints: 25, completedDate: null },
  { id: 'asgn-17', choreId: 'chore-inbox', assigneeId: 'member-1', dueDate: '2026-12-05', workloadPoints: 8, completedDate: null },
]

/** Demo availability period with an owning member (UI-layer association). */
export interface DemoAvailability extends ChoreAvailability {
  memberId: string
}

const DEMO_AVAILABILITY: DemoAvailability[] = [
  // APPROVED Exam mode (Module 10) — Ben stays eligible for chores due
  // 2026-12-10..17 but carries the reduced-load penalty, so others go first.
  { id: 'avail-1', memberId: 'member-2', startDate: '2026-12-10', endDate: '2026-12-17', approved: true, status: 'approved', mode: 'exam', reason: 'Final exams' },
  // PENDING Internship/Away — must never affect allocation until approved.
  { id: 'avail-2', memberId: 'member-4', startDate: '2026-12-01', endDate: '2026-12-20', approved: false, status: 'pending', mode: 'away', reason: 'Internship in Penang' },
]

const DEMO_EXCHANGES: ChoreExchange[] = [
  // Pending incoming SWAP for the demo user (Ben): Chloe gives Ben her
  // dishes (asgn-11, 10 pts, due today) and takes Ben's fan covers
  // (asgn-16, 25 pts, due 4 Dec). Facts are captured exactly as the
  // request flow does, so acceptance validates them like a real offer.
  {
    id: 'exch-1',
    requesterId: 'member-3',
    requesterAssignmentId: 'asgn-11',
    targetMemberId: 'member-2',
    status: 'pending',
    requestedDate: '2026-12-02',
    decidedDate: null,
    requestedAssigneeId: 'member-3',
    requestedDueDate: '2026-12-03',
    requestedWorkloadPoints: 10,
    targetAssignmentId: 'asgn-16',
    requestedTargetDueDate: '2026-12-04',
    requestedTargetWorkloadPoints: 25,
  },
]

/** Initial demo household state. */
export const DEMO_STATE: DemoChoresState = {
  members: DEMO_MEMBERS,
  chores: DEMO_CHORES,
  assignments: DEMO_ASSIGNMENTS,
  availability: DEMO_AVAILABILITY,
  exchanges: DEMO_EXCHANGES,
  currentDate: DEMO_CURRENT_DATE,
  currentUserId: DEMO_CURRENT_USER_ID,
}

let demoSequence = 100

/** Simple id generator for locally created demo entities. */
export function nextDemoId(prefix: string): string {
  demoSequence += 1
  return `${prefix}-${demoSequence}`
}
