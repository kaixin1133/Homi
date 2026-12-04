/**
 * useChoresDemoState — container for the local Chores demo state.
 *
 * Holds the demo household in React state and performs every mutation through
 * the Prompt 03 core utilities, so the UI never re-implements status, points,
 * recurrence or allocation logic. Statuses are always derived (never stored);
 * points are awarded exactly once, at completion time, from the recorded
 * completion fact (getAssignmentPoints).
 *
 * Demo only: nothing is persisted. When Developer 01's household integration
 * lands, replace this hook's data source while keeping the component props.
 */
import { useCallback, useMemo, useState } from 'react'
import type {
  AllocationResult,
  Chore,
  ChoreAssignment,
  ChoreMemberInput,
  ChoreStatus,
  ContributionSummary,
} from '../types/chores'
import type {
  ChoreCardData,
  ChoreHistoryEntry,
  ContributionRow,
  DemoAvailability,
  DemoChoresState,
} from '../types/chores-ui'
import { DEMO_STATE, nextDemoId } from '../utils/chores/demo-data'
import { allocateChore, buildContributionSummaries, getAssignmentPoints, getAssignmentStatus } from '../utils/chores'
import { compareChoreDates } from '../utils/chores/dates'

export interface ChoreDraft {
  title: string
  description: string
  assigneeId: string
  dueDate: string
  workloadPoints: number
  recurrencePattern: Chore['recurrence']['pattern']
}

export type CompleteChoreResult =
  | { ok: true; awardedPoints: number }
  | { ok: false; message: string }

export type MutationResult = { ok: true } | { ok: false; message: string }

export interface UseChoresDemoStateReturn {
  state: DemoChoresState
  choreCards: ChoreCardData[]
  contributions: ContributionSummary[]
  contributionRows: ContributionRow[]
  history: ChoreHistoryEntry[]
  currentUserSummary: ContributionSummary
  memberName: (memberId: string) => string
  availabilityFor: (memberId: string) => DemoAvailability[]
  completeChore: (assignmentId: string) => CompleteChoreResult
  addChore: (draft: ChoreDraft) => MutationResult
  editChore: (choreId: string, draft: ChoreDraft) => MutationResult
  getChoreById: (choreId: string) => Chore | undefined
  getAssignmentById: (assignmentId: string) => ChoreAssignment | undefined
  /** Live member inputs for the allocation engine. */
  buildMemberInputs: () => ChoreMemberInput[]
  suggestAllocation: (choreId: string, dueDate: string) => AllocationResult
  applyAllocation: (result: AllocationResult, dueDate: string) => MutationResult
}

export function useChoresDemoState(): UseChoresDemoStateReturn {
  const [state, setState] = useState<DemoChoresState>(DEMO_STATE)

  const memberName = useCallback(
    (memberId: string): string =>
      state.members.find((m) => m.id === memberId)?.name ?? 'Unassigned',
    [state.members],
  )

  const availabilityFor = useCallback(
    (memberId: string): DemoAvailability[] => state.availability.filter((av) => av.memberId === memberId),
    [state.availability],
  )

  const choreCards = useMemo(() => {
    const cards: ChoreCardData[] = []
    for (const assignment of state.assignments) {
      const chore = state.chores.find((c) => c.id === assignment.choreId)
      if (chore === undefined) continue
      const outcome = getAssignmentStatus(assignment, state.currentDate)
      if (!outcome.valid) continue
      cards.push({ assignment, chore, status: outcome.status })
    }
    // Incomplete by earliest due date, completed at the end.
    return cards.sort((a, b) => {
      const rank = (s: ChoreStatus): number => (s === 'completed' ? 1 : 0)
      if (rank(a.status) !== rank(b.status)) return rank(a.status) - rank(b.status)
      return compareChoreDates(a.assignment.dueDate, b.assignment.dueDate)
    })
  }, [state.chores, state.assignments, state.currentDate])

  const contributions = useMemo(
    () => buildContributionSummaries(state.members.map((m) => ({ memberId: m.id })), state.assignments),
    [state.members, state.assignments],
  )

  const contributionRows = useMemo(
    () =>
      contributions
        .map((summary) => {
          const member = state.members.find((m) => m.id === summary.memberId)
          return member === undefined ? null : { member, summary }
        })
        .filter((r): r is ContributionRow => r !== null),
    [contributions, state.members],
  )

  const history = useMemo(() => {
    const entries = state.assignments
      .filter((a) => a.completedDate !== null)
      .map((assignment) => {
        const chore = state.chores.find((c) => c.id === assignment.choreId)
        const member = state.members.find((m) => m.id === assignment.assigneeId)
        return chore !== undefined && member !== undefined ? { assignment, chore, member } : null
      })
      .filter((e): e is ChoreHistoryEntry => e !== null)
    return entries.sort((a, b) => compareChoreDates(b.assignment.completedDate!, a.assignment.completedDate!))
  }, [state.chores, state.assignments, state.members])

  const currentUserSummary = useMemo(() => {
    const own = contributions.find((s) => s.memberId === state.currentUserId)
    return (
      own ?? {
        memberId: state.currentUserId,
        completedPoints: 0,
        outstandingPoints: 0,
        totalAssignedPoints: 0,
      }
    )
  }, [contributions, state.currentUserId])

  const completeChore = useCallback(
    (assignmentId: string): CompleteChoreResult => {
      const assignment = state.assignments.find((a) => a.id === assignmentId)
      if (assignment === undefined) return { ok: false, message: 'That chore no longer exists.' }
      if (assignment.completedDate !== null) {
        return { ok: false, message: 'This chore is already completed — points were already awarded.' }
      }
      // Points come from the recorded completion fact, awarded exactly once.
      const points = getAssignmentPoints(
        { ...assignment, completedDate: state.currentDate },
        state.currentDate,
      )
      if (!points.valid) return { ok: false, message: points.message }
      setState((prev) => ({
        ...prev,
        assignments: prev.assignments.map((a) =>
          a.id === assignmentId ? { ...a, completedDate: prev.currentDate } : a,
        ),
      }))
      return { ok: true, awardedPoints: points.points }
    },
    [state.assignments, state.currentDate],
  )

  const addChore = useCallback((draft: ChoreDraft): MutationResult => {
    const choreId = nextDemoId('chore')
    const chore: Chore = {
      id: choreId,
      title: draft.title,
      workloadPoints: draft.workloadPoints,
      startDate: draft.dueDate,
      recurrence: { pattern: draft.recurrencePattern },
    }
    const assignment: ChoreAssignment = {
      id: nextDemoId('asgn'),
      choreId,
      assigneeId: draft.assigneeId,
      dueDate: draft.dueDate,
      workloadPoints: draft.workloadPoints,
      completedDate: null,
      source: 'manual',
    }
    setState((prev) => ({
      ...prev,
      chores: [...prev.chores, chore],
      assignments: [...prev.assignments, assignment],
    }))
    return { ok: true }
  }, [])

  const editChore = useCallback(
    (choreId: string, draft: ChoreDraft): MutationResult => {
      if (!state.chores.some((c) => c.id === choreId)) {
        return { ok: false, message: 'That chore no longer exists.' }
      }
      setState((prev) => {
        const chores = prev.chores.map((c) =>
          c.id === choreId
            ? {
                ...c,
                title: draft.title,
                workloadPoints: draft.workloadPoints,
                startDate: draft.dueDate,
                recurrence: { pattern: draft.recurrencePattern },
              }
            : c,
        )
        // Keep the single open assignment in sync with the edited chore.
        const assignments = prev.assignments.map((a) =>
          a.choreId === choreId && a.completedDate === null
            ? {
                ...a,
                assigneeId: draft.assigneeId,
                dueDate: draft.dueDate,
                workloadPoints: draft.workloadPoints,
              }
            : a,
        )
        return { ...prev, chores, assignments }
      })
      return { ok: true }
    },
    [state.chores],
  )

  const getChoreById = useCallback(
    (choreId: string): Chore | undefined => state.chores.find((c) => c.id === choreId),
    [state.chores],
  )

  const getAssignmentById = useCallback(
    (assignmentId: string): ChoreAssignment | undefined => state.assignments.find((a) => a.id === assignmentId),
    [state.assignments],
  )

  const buildMemberInputs = useCallback((): ChoreMemberInput[] => {
    const summaries = buildContributionSummaries(state.members.map((m) => ({ memberId: m.id })), state.assignments)
    return state.members.map((member) => {
      const summary = summaries.find((s) => s.memberId === member.id)
      // Latest due date this member was assigned each chore.
      const lastAssignedByChore: Record<string, string> = {}
      for (const a of state.assignments) {
        if (a.assigneeId !== member.id) continue
        const existing = lastAssignedByChore[a.choreId]
        if (existing === undefined || compareChoreDates(a.dueDate, existing) > 0) {
          lastAssignedByChore[a.choreId] = a.dueDate
        }
      }
      return {
        memberId: member.id,
        completedPoints: summary?.completedPoints ?? 0,
        outstandingPoints: summary?.outstandingPoints ?? 0,
        availability: state.availability.filter((av) => av.memberId === member.id),
        lastAssignedByChore,
      }
    })
  }, [state.members, state.assignments, state.availability])

  const suggestAllocation = useCallback(
    (choreId: string, dueDate: string): AllocationResult => {
      const chore = state.chores.find((c) => c.id === choreId)
      if (chore === undefined) {
        return {
          choreId,
          assignedMemberId: null,
          outcome: 'no-eligible-members',
          explanation: null,
          reason: 'That chore no longer exists.',
        }
      }
      return allocateChore({
        choreId,
        workloadPoints: chore.workloadPoints,
        dueDate,
        allocationDate: state.currentDate,
        members: buildMemberInputs(),
      })
    },
    [state.chores, state.currentDate, buildMemberInputs],
  )

  const applyAllocation = useCallback(
    (result: AllocationResult, dueDate: string): MutationResult => {
      if (result.outcome !== 'assigned' || result.assignedMemberId === null) {
        return { ok: false, message: 'No member was assigned — nothing to apply.' }
      }
      const chore = state.chores.find((c) => c.id === result.choreId)
      if (chore === undefined) return { ok: false, message: 'That chore no longer exists.' }
      setState((prev) => {
        // Replace the open assignment for this chore+due date, if any.
        const kept = prev.assignments.filter(
          (a) => !(a.choreId === result.choreId && a.dueDate === dueDate && a.completedDate === null),
        )
        const applied: ChoreAssignment = {
          id: nextDemoId('asgn'),
          choreId: result.choreId,
          assigneeId: result.assignedMemberId!,
          dueDate,
          workloadPoints: chore.workloadPoints,
          completedDate: null,
          source: 'automatic',
        }
        return { ...prev, assignments: [...kept, applied] }
      })
      return { ok: true }
    },
    [state.chores],
  )

  return {
    state,
    choreCards,
    contributions,
    contributionRows,
    history,
    currentUserSummary,
    memberName,
    availabilityFor,
    completeChore,
    addChore,
    editChore,
    getChoreById,
    getAssignmentById,
    buildMemberInputs,
    suggestAllocation,
    applyAllocation,
  }
}
