/**
 * Intelligent fair task allocation (pure functions, deterministic).
 *
 * Member Load Score = Completed Contribution Points
 *                   + Outstanding Workload Points
 *                   + Same-Chore Recency Penalty
 *                   + Reduced-Load Lifestyle Penalty (Module 10)
 *
 * Lower score = higher priority. The recency penalty is a flat, configurable
 * number of points applied when the member was assigned the same chore within
 * the recency window (in calendar days) of the allocation date. The lifestyle
 * penalty is a flat, configurable number of points applied while an approved
 * reduced-load lifestyle mode (e.g. Exam) covers the due date; members on an
 * approved excluded mode (e.g. Away) are not eligible at all.
 *
 * Tie-breaking (§5.4 of the prompt):
 * 1. The member who has gone the longest without receiving this chore.
 * 2. Stable member-id ordering (lexicographic ascending).
 *
 * The same inputs always produce the same result. Inputs are never mutated.
 */
import type {
  AllocationConfig,
  AllocationExplanation,
  AllocationInput,
  AllocationResult,
  ChoreDateOnly,
  ChoreMemberInput,
  ContributionSummary,
  MultiChoreAllocationInput,
  MultiChoreAllocationResult,
} from '../../types/chores'
import { compareChoreDates, daysBetween, isValidChoreDate } from './dates'
import { getPointValueError } from './contribution'
import { isExcludedOn, isLifestyleMode, isReducedOn } from './lifestyle'

/** Documented default tuning for the allocation algorithm. */
export const DEFAULT_ALLOCATION_CONFIG: AllocationConfig = {
  // Same-chore recency: a member assigned this chore within 7 calendar days
  // gets +20 points, roughly "two average chores" of extra load.
  sameChoreRecencyPenaltyPoints: 20,
  sameChoreRecencyWindowDays: 7,
  // Reduced-load lifestyle mode (Exam/Assignment): +30 points, enough to
  // prefer other members for typical chores without excluding the member.
  reducedLoadPenaltyPoints: 30,
}

function resolveConfig(overrides?: Partial<AllocationConfig>): AllocationConfig {
  return { ...DEFAULT_ALLOCATION_CONFIG, ...overrides }
}

/** Validates the configurable allocation values. Returns an error message or null. */
function getConfigError(config: AllocationConfig): string | null {
  const penaltyError = getPointValueError(config.sameChoreRecencyPenaltyPoints, 'sameChoreRecencyPenaltyPoints')
  if (penaltyError !== null) return penaltyError
  const window = config.sameChoreRecencyWindowDays
  if (!Number.isFinite(window) || !Number.isInteger(window) || window < 0) {
    return `sameChoreRecencyWindowDays must be a non-negative integer, received: ${window}`
  }
  return getPointValueError(config.reducedLoadPenaltyPoints, 'reducedLoadPenaltyPoints')
}

/**
 * Returns a member's last assignment date for a chore, or null when the entry
 * is absent or not a real calendar date. Malformed history never reaches date
 * comparison — it is rejected up front by validateAllocationInput instead.
 */
function getValidLastAssigned(member: ChoreMemberInput, choreId: string): ChoreDateOnly | null {
  const lastAssigned = member.lastAssignedByChore[choreId]
  if (lastAssigned === undefined) return null
  return isValidChoreDate(lastAssigned) ? lastAssigned : null
}

/** Validates one member's availability periods. Returns an error message or null. */
function getAvailabilityError(member: ChoreMemberInput): string | null {
  for (const period of member.availability) {
    const label = `Member "${member.memberId}" availability "${period.id}"`
    if (!isValidChoreDate(period.startDate)) {
      return `${label} has an invalid start date "${period.startDate}"; expected a real calendar date (YYYY-MM-DD).`
    }
    if (!isValidChoreDate(period.endDate)) {
      return `${label} has an invalid end date "${period.endDate}"; expected a real calendar date (YYYY-MM-DD).`
    }
    if (compareChoreDates(period.endDate, period.startDate) < 0) {
      return `${label} has an end date "${period.endDate}" earlier than its start date "${period.startDate}".`
    }
    if (period.mode !== undefined && !isLifestyleMode(period.mode)) {
      return `${label} has an unknown lifestyle mode "${String(period.mode)}".`
    }
  }
  return null
}

/** True when an APPROVED excluded-effect availability period covers the due date. */
function isUnavailable(member: ChoreMemberInput, dueDate: ChoreDateOnly): boolean {
  return isExcludedOn(member.availability, dueDate)
}

/** Flat penalty while an approved reduced-load lifestyle mode covers the due date. */
function lifestylePenalty(member: ChoreMemberInput, dueDate: ChoreDateOnly, config: AllocationConfig): number {
  return isReducedOn(member.availability, dueDate) ? config.reducedLoadPenaltyPoints : 0
}

/**
 * Flat recency penalty: applied when the member's most recent assignment of
 * this same chore is within the recency window of the allocation date.
 */
function recencyPenalty(
  member: ChoreMemberInput,
  choreId: string,
  allocationDate: ChoreDateOnly,
  config: AllocationConfig,
): number {
  const lastAssigned = getValidLastAssigned(member, choreId)
  if (lastAssigned === null) return 0
  const elapsed = daysBetween(lastAssigned, allocationDate)
  return elapsed >= 0 && elapsed <= config.sameChoreRecencyWindowDays ? config.sameChoreRecencyPenaltyPoints : 0
}

interface ScoredMember {
  member: ChoreMemberInput
  loadScore: number
  recency: number
  lifestyle: number
}

function validateAllocationInput(
  members: ChoreMemberInput[],
  workloadPoints: number,
  dueDate: ChoreDateOnly,
  allocationDate: ChoreDateOnly,
): string | null {
  if (!isValidChoreDate(dueDate)) return `Invalid chore due date "${dueDate}".`
  if (!isValidChoreDate(allocationDate)) return `Invalid allocation date "${allocationDate}".`
  const workloadError = getPointValueError(workloadPoints, 'Chore workloadPoints')
  if (workloadError !== null) return workloadError
  for (const member of members) {
    if (typeof member.memberId !== 'string' || member.memberId === '') {
      return 'Every member must have a non-empty memberId.'
    }
    const completedError = getPointValueError(member.completedPoints, `Member "${member.memberId}" completedPoints`)
    if (completedError !== null) return completedError
    const outstandingError = getPointValueError(member.outstandingPoints, `Member "${member.memberId}" outstandingPoints`)
    if (outstandingError !== null) return outstandingError
    const availabilityError = getAvailabilityError(member)
    if (availabilityError !== null) return availabilityError
    // Prior-assignment dates: every entry must be a real calendar date, or
    // tie-breaking comparisons could otherwise receive malformed values.
    for (const [choreId, lastAssigned] of Object.entries(member.lastAssignedByChore)) {
      if (!isValidChoreDate(lastAssigned)) {
        return `Member "${member.memberId}" has an invalid last-assigned date "${lastAssigned}" for chore "${choreId}"; expected a real calendar date (YYYY-MM-DD).`
      }
    }
  }
  return null
}

/** Builds the explanation message from the actual computed values only. */
function buildExplanation(chosen: ScoredMember, runnerUp: ScoredMember | null, eligibleCount: number): AllocationExplanation {
  const parts: string[] = []
  if (runnerUp === null) {
    parts.push('They are the only eligible member for this chore.')
  } else if (chosen.loadScore < runnerUp.loadScore) {
    parts.push(
      `their workload score of ${chosen.loadScore} is lower than the next best eligible member's score of ${runnerUp.loadScore}`,
    )
  } else {
    parts.push(
      `they tied with the next best eligible member at score ${chosen.loadScore} and had gone longer without this chore`,
    )
  }
  parts.push(`they have ${chosen.member.completedPoints} completed contribution points and ${chosen.member.outstandingPoints} outstanding workload points`)
  if (chosen.recency > 0) {
    parts.push('they received this chore recently, which was penalised in their score')
  } else {
    parts.push('they have not received this chore recently')
  }
  if (chosen.lifestyle > 0) {
    parts.push(`their approved lighter-load mode added ${chosen.lifestyle} points to their score`)
  }

  return {
    selectedMemberId: chosen.member.memberId,
    loadScore: chosen.loadScore,
    completedPoints: chosen.member.completedPoints,
    outstandingPoints: chosen.member.outstandingPoints,
    recencyPenalty: chosen.recency,
    lifestylePenalty: chosen.lifestyle,
    runnerUpMemberId: runnerUp?.member.memberId ?? null,
    runnerUpLoadScore: runnerUp?.loadScore ?? null,
    eligibleMemberCount: eligibleCount,
    message: `${chosen.member.memberId} was selected because ${parts.join('; ')}.`,
  }
}

/**
 * Allocates a single chore. Members with lower load scores get priority;
 * ties go to the member who has gone longest without this chore, then to
 * stable member-id order. Members covered by an approved availability period
 * on the due date are excluded.
 */
export function allocateChore(input: AllocationInput): AllocationResult {
  const config = resolveConfig(input.config)
  const configError = getConfigError(config)
  if (configError !== null) {
    return { choreId: input.choreId, assignedMemberId: null, outcome: 'no-eligible-members', explanation: null, reason: configError }
  }
  const invalid = validateAllocationInput(input.members, input.workloadPoints, input.dueDate, input.allocationDate)
  if (invalid !== null) {
    return { choreId: input.choreId, assignedMemberId: null, outcome: 'no-eligible-members', explanation: null, reason: invalid }
  }

  if (input.members.length === 0) {
    return {
      choreId: input.choreId,
      assignedMemberId: null,
      outcome: 'no-members',
      explanation: null,
      reason: 'No household members are available to allocate this chore to.',
    }
  }

  const eligible = input.members.filter((member) => !isUnavailable(member, input.dueDate))
  if (eligible.length === 0) {
    return {
      choreId: input.choreId,
      assignedMemberId: null,
      outcome: 'no-eligible-members',
      explanation: null,
      reason: 'All members are unavailable for this chore\'s due date, so no assignment was made.',
    }
  }

  const scored: ScoredMember[] = eligible.map((member) => {
    const recency = recencyPenalty(member, input.choreId, input.allocationDate, config)
    const lifestyle = lifestylePenalty(member, input.dueDate, config)
    return {
      member,
      recency,
      lifestyle,
      loadScore: member.completedPoints + member.outstandingPoints + recency + lifestyle,
    }
  })

  // Deterministic ordering: load score, then longest-without-this-chore
  // (earlier lastAssigned date first), then member id.
  const sorted = [...scored].sort((a, b) => {
    if (a.loadScore !== b.loadScore) return a.loadScore - b.loadScore
    const aLast = getValidLastAssigned(a.member, input.choreId)
    const bLast = getValidLastAssigned(b.member, input.choreId)
    if (aLast !== null && bLast !== null && aLast !== bLast) {
      return compareChoreDates(aLast, bLast)
    }
    // Never assigned (or unusable history) ranks as "gone longest".
    if (aLast === null && bLast !== null) return -1
    if (bLast === null && aLast !== null) return 1
    return a.member.memberId < b.member.memberId ? -1 : a.member.memberId > b.member.memberId ? 1 : 0
  })

  const chosen = sorted[0]
  const runnerUp = sorted[1] ?? null
  return {
    choreId: input.choreId,
    assignedMemberId: chosen.member.memberId,
    outcome: 'assigned',
    explanation: buildExplanation(chosen, runnerUp, eligible.length),
    reason: null,
  }
}

/** Projects a member set with one member's outstanding workload increased. */
function withAddedOutstanding(members: ChoreMemberInput[], memberId: string, points: number): ChoreMemberInput[] {
  return members.map((member) =>
    member.memberId === memberId
      ? { ...member, outstandingPoints: member.outstandingPoints + points }
      : member,
  )
}

/**
 * Allocates several chores in one deterministic batch. Each successful
 * allocation updates the simulated workload (and same-chore recency) of the
 * selected member before the next chore is allocated, so chores do not
 * concentrate on one member. Chores are processed in the given order; the
 * caller controls ordering for reproducibility. Input objects are never
 * mutated.
 */
export function allocateChores(input: MultiChoreAllocationInput): MultiChoreAllocationResult {
  const config = resolveConfig(input.config)
  let simulated = input.members.map((member) => ({ ...member }))
  const results: AllocationResult[] = []

  for (const chore of input.chores) {
    const result = allocateChore({ ...chore, allocationDate: input.allocationDate, members: simulated, config })
    results.push(result)
    if (result.outcome === 'assigned' && result.assignedMemberId !== null) {
      simulated = withAddedOutstanding(simulated, result.assignedMemberId, chore.workloadPoints)
      const chosenIndex = simulated.findIndex((m) => m.memberId === result.assignedMemberId)
      const chosen = simulated[chosenIndex]
      // Replace the record on the simulated copy — never write into the
      // caller's lastAssignedByChore object.
      simulated[chosenIndex] = {
        ...chosen,
        lastAssignedByChore: { ...chosen.lastAssignedByChore, [chore.choreId]: input.allocationDate },
      }
    }
  }

  const projectedSummaries: ContributionSummary[] = simulated.map((member) => ({
    memberId: member.memberId,
    completedPoints: member.completedPoints,
    outstandingPoints: member.outstandingPoints,
    totalAssignedPoints: member.completedPoints + member.outstandingPoints,
  }))

  return { results, projectedSummaries }
}
