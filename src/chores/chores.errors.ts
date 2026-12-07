/**
 * Error mapping for Chores operations. The RPC error CONTRACTS come from
 * migrations 00021–00024 (not yet deployed — see docs/DEVELOPMENT_PROGRESS.md):
 * the codes below are exactly the exceptions those functions raise; nothing is
 * invented. PostgREST surfaces the raised message in `error.message`, so
 * classification matches on message text; the raw message is never shown to
 * users.
 */

export type ChoresErrorCode =
  // create_chore / update_chore / assign_chore_occurrence (00021)
  | 'AUTHENTICATION_REQUIRED'
  | 'INVALID_HOUSEHOLD'
  | 'INVALID_CHORE_TITLE'
  | 'INVALID_CHORE_DESCRIPTION'
  | 'INVALID_WORKLOAD_POINTS'
  | 'INVALID_CHORE_DATE'
  | 'INVALID_RECURRENCE'
  | 'CHORE_NOT_FOUND'
  | 'ASSIGNMENT_NOT_FOUND'
  | 'ASSIGNEE_NOT_A_MEMBER'
  | 'ASSIGNEE_UNAVAILABLE'
  | 'CHORE_ARCHIVED'
  | 'STALE_CHORE'
  | 'STALE_ASSIGNMENT'
  | 'ALREADY_COMPLETED'
  | 'OCCURRENCE_RETIRED'
  | 'NOT_AN_OCCURRENCE'
  | 'NOT_AUTHORISED'
  | 'NOT_AUTHORISED_REALLOCATION'
  | 'EXPECTED_VERSION_REQUIRED'
  // availability RPCs (00022)
  | 'INVALID_AVAILABILITY_DATES'
  | 'INVALID_LIFESTYLE_MODE'
  | 'INVALID_AVAILABILITY_REASON'
  | 'AVAILABILITY_REASON_REQUIRED'
  | 'AVAILABILITY_NOT_FOUND'
  | 'AVAILABILITY_NOT_PENDING'
  | 'AVAILABILITY_NOT_APPROVED'
  | 'AVAILABILITY_NOT_ACTIVE'
  | 'INVALID_DECISION'
  // archive_chore (00023)
  //   (AUTHENTICATION_REQUIRED, CHORE_NOT_FOUND, NOT_AUTHORISED — shared above)
  // exchange RPCs (00024)
  | 'INVALID_EXCHANGE'
  | 'EXCHANGE_NOT_FOUND'
  | 'EXCHANGE_NOT_PENDING'
  | 'EXCHANGE_CONFLICT'
  | 'SELF_EXCHANGE'
  | 'TARGET_NOT_A_MEMBER'
  | 'WANTED_NOT_TARGETS'
  | 'NOT_ASSIGNEE'
  // client-side conditions
  | 'CONFIG_MISSING'
  | 'NETWORK_ERROR'
  | 'QUERY_FAILED'
  | 'UNKNOWN'

export interface ChoresError {
  code: ChoresErrorCode
  /** User-safe message — never contains tokens, codes or household detail. */
  message: string
}

const MESSAGES: Record<ChoresErrorCode, string> = {
  AUTHENTICATION_REQUIRED: 'Please sign in again — your session may have expired.',
  INVALID_HOUSEHOLD: 'Your household is not available. Refresh and try again.',
  INVALID_CHORE_TITLE: 'Give the chore a title of 1–80 characters.',
  INVALID_CHORE_DESCRIPTION: 'Keep the description under 500 characters.',
  INVALID_WORKLOAD_POINTS: 'Workload points must be a whole number of 0 or more.',
  INVALID_CHORE_DATE: 'Enter a valid date (YYYY-MM-DD).',
  INVALID_RECURRENCE: 'That recurrence pattern is not supported.',
  CHORE_NOT_FOUND: 'That chore no longer exists. Refresh and try again.',
  ASSIGNMENT_NOT_FOUND: 'That chore occurrence no longer exists. Refresh and try again.',
  ASSIGNEE_NOT_A_MEMBER: 'That member is no longer in this household.',
  ASSIGNEE_UNAVAILABLE: 'That member is unavailable on this date.',
  CHORE_ARCHIVED: 'This chore is archived and can no longer be changed.',
  STALE_CHORE: 'This chore was changed by someone else. Refresh and try again.',
  STALE_ASSIGNMENT: 'This chore occurrence was changed by someone else. Refresh and try again.',
  ALREADY_COMPLETED: 'This chore is already completed — points were already awarded.',
  OCCURRENCE_RETIRED: 'This chore occurrence was retired with the archived chore.',
  NOT_AN_OCCURRENCE: 'That date is not an occurrence of this chore.',
  NOT_AUTHORISED: 'You are not allowed to do that in this household.',
  NOT_AUTHORISED_REALLOCATION: 'Only the assigned member, an owner or an admin can reassign this chore.',
  EXPECTED_VERSION_REQUIRED: 'This chore changed since you loaded it. Refresh and try again.',
  INVALID_AVAILABILITY_DATES: 'The end date cannot be before the start date.',
  INVALID_LIFESTYLE_MODE: 'That lifestyle mode is not supported.',
  INVALID_AVAILABILITY_REASON: 'Keep the reason under 120 characters.',
  AVAILABILITY_REASON_REQUIRED: 'Choose a recognised mode or describe your own in the reason.',
  AVAILABILITY_NOT_FOUND: 'That request no longer exists. Refresh and try again.',
  AVAILABILITY_NOT_PENDING: 'This request was already decided.',
  AVAILABILITY_NOT_APPROVED: 'Only approved requests can be revoked.',
  AVAILABILITY_NOT_ACTIVE: 'This request is no longer active.',
  INVALID_DECISION: 'That decision is not valid. Refresh and try again.',
  INVALID_EXCHANGE: 'That exchange request is not valid.',
  EXCHANGE_NOT_FOUND: 'That exchange request no longer exists. Refresh and try again.',
  EXCHANGE_NOT_PENDING: 'This exchange request was already decided.',
  EXCHANGE_CONFLICT: 'There is already an open exchange request for this chore.',
  SELF_EXCHANGE: 'You cannot exchange a chore with yourself.',
  TARGET_NOT_A_MEMBER: 'That member is no longer in this household.',
  WANTED_NOT_TARGETS: 'The chore you asked for in return is no longer assigned to that member.',
  NOT_ASSIGNEE: 'Only the member assigned this chore can offer it.',
  CONFIG_MISSING: 'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file — see .env.example.',
  NETWORK_ERROR: 'Cannot reach the server. Check your connection and try again.',
  QUERY_FAILED: 'Could not load your household chores. Please try again.',
  UNKNOWN: 'Something went wrong. Please try again.',
}

export function choresError(code: ChoresErrorCode): ChoresError {
  return { code, message: MESSAGES[code] }
}

/** Type guard for errors thrown by the Chores service layer. */
export function isChoresServiceError(error: unknown): error is ChoresError {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    'message' in error &&
    typeof (error as { code?: unknown }).code === 'string' &&
    Object.prototype.hasOwnProperty.call(MESSAGES, (error as { code: string }).code)
  )
}

/** Longest-code-first matching: STALE_ASSIGNMENT before STALE, etc. */
const CONTRACT_CODES: ChoresErrorCode[] = [
  'AUTHENTICATION_REQUIRED',
  'INVALID_AVAILABILITY_DATES',
  'INVALID_AVAILABILITY_REASON',
  'INVALID_LIFESTYLE_MODE',
  'AVAILABILITY_REASON_REQUIRED',
  'NOT_AUTHORISED_REALLOCATION',
  'AVAILABILITY_NOT_PENDING',
  'AVAILABILITY_NOT_APPROVED',
  'AVAILABILITY_NOT_ACTIVE',
  'AVAILABILITY_NOT_FOUND',
  'EXPECTED_VERSION_REQUIRED',
  'NOT_AN_OCCURRENCE',
  'INVALID_HOUSEHOLD',
  'INVALID_CHORE_TITLE',
  'INVALID_CHORE_DATE',
  'ASSIGNMENT_NOT_FOUND',
  'ASSIGNEE_NOT_A_MEMBER',
  'ASSIGNEE_UNAVAILABLE',
  'INVALID_EXCHANGE',
  'INVALID_DECISION',
  'OCCURRENCE_RETIRED',
  'INVALID_RECURRENCE',
  'EXCHANGE_NOT_FOUND',
  'EXCHANGE_NOT_PENDING',
  'EXCHANGE_CONFLICT',
  'TARGET_NOT_A_MEMBER',
  'ALREADY_COMPLETED',
  'WANTED_NOT_TARGETS',
  'STALE_ASSIGNMENT',
  'INVALID_CHORE_DESCRIPTION',
  'CHORE_NOT_FOUND',
  'INVALID_WORKLOAD_POINTS',
  'SELF_EXCHANGE',
  'NOT_ASSIGNEE',
  'STALE_CHORE',
  'CHORE_ARCHIVED',
  'NOT_AUTHORISED',
]

/** Maps a Supabase/PostgREST error to the undeployed RPC error contract. */
export function classifyChoresError(error: unknown): ChoresError {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message: unknown }).message)
        : ''
  const message = raw.toLowerCase()

  if (message.includes('fetch') || message.includes('network') || message.includes('failed to fetch')) {
    return choresError('NETWORK_ERROR')
  }
  for (const code of CONTRACT_CODES) {
    if (message.includes(code.toLowerCase())) return choresError(code)
  }
  return choresError('UNKNOWN')
}
