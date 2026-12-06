/**
 * Error mapping for household operations. The RPC error CONTRACTS come from
 * the deployed migrations (00007 final definitions) — codes below are exactly
 * the exceptions those functions raise; nothing is invented. PostgREST
 * surfaces the raised message in `error.message`, so classification matches
 * on message text; the raw message is never shown to users.
 */

export type HouseholdErrorCode =
  // create_household
  | 'AUTHENTICATION_REQUIRED'
  | 'PROFILE_REQUIRED'
  | 'INVALID_HOUSEHOLD_NAME'
  // accept_household_invitation
  | 'INVALID_INVITATION_CODE'
  | 'INVITATION_NOT_FOUND'
  | 'INVITATION_ALREADY_USED'
  | 'INVITATION_EXPIRED'
  | 'INVITATION_REVOKED'
  | 'ALREADY_A_MEMBER'
  // create_household_invitation / revoke_household_invitation
  | 'NOT_AUTHORISED'
  | 'INVALID_HOUSEHOLD'
  | 'INVALID_EXPIRY'
  | 'INVITATION_RATE_LIMIT'
  | 'CODE_GENERATION_FAILED'
  // manage_household_member / transfer_ownership
  | 'INVALID_MEMBER_OPERATION'
  | 'MEMBER_NOT_FOUND'
  | 'LAST_OWNER'
  | 'TARGET_NOT_A_MEMBER'
  | 'INTEGRITY_OWNER_REQUIRED'
  // client-side conditions
  | 'CONFIG_MISSING'
  | 'NETWORK_ERROR'
  | 'QUERY_FAILED'
  | 'UNKNOWN'

export interface HouseholdError {
  code: HouseholdErrorCode
  /** User-safe message — never contains tokens, codes or household detail. */
  message: string
}

const MESSAGES: Record<HouseholdErrorCode, string> = {
  AUTHENTICATION_REQUIRED: 'Please sign in again — your session may have expired.',
  PROFILE_REQUIRED: 'Your profile is not set up yet. Try signing out and back in.',
  INVALID_HOUSEHOLD_NAME: 'Enter a household name of 1–120 characters.',
  INVALID_INVITATION_CODE: 'That invitation code is not in a valid format. Check the code and try again.',
  INVITATION_NOT_FOUND: 'No household found for that code. Check it and try again.',
  INVITATION_ALREADY_USED: 'That invitation has already been used.',
  INVITATION_EXPIRED: 'That invitation has expired. Ask a household admin for a new one.',
  INVITATION_REVOKED: 'That invitation was cancelled by its household.',
  ALREADY_A_MEMBER: 'You are already a member of that household.',
  NOT_AUTHORISED: 'You are not allowed to do that in this household.',
  INVALID_HOUSEHOLD: 'That household is not available.',
  INVALID_EXPIRY: 'The invitation expiry is not valid.',
  INVITATION_RATE_LIMIT: 'Too many invitations were created recently. Try again later.',
  CODE_GENERATION_FAILED: 'Could not generate an invitation code. Please try again.',
  INVALID_MEMBER_OPERATION: 'That member operation is not valid. Refresh the member list and try again.',
  MEMBER_NOT_FOUND: 'That membership no longer exists. Refresh the member list and try again.',
  LAST_OWNER: 'The owner role cannot be changed or removed. Transfer ownership first.',
  TARGET_NOT_A_MEMBER: 'That person is not a member of this household.',
  INTEGRITY_OWNER_REQUIRED: 'The household must keep exactly one owner. Transfer ownership instead.',
  CONFIG_MISSING: 'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file — see .env.example.',
  NETWORK_ERROR: 'Cannot reach the server. Check your connection and try again.',
  QUERY_FAILED: 'Could not load your household information. Please try again.',
  UNKNOWN: 'Something went wrong. Please try again.',
}

export function householdError(code: HouseholdErrorCode): HouseholdError {
  return { code, message: MESSAGES[code] }
}

/** Type guard for errors thrown by this service layer. */
export function isHouseholdServiceError(error: unknown): error is HouseholdError {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    'message' in error &&
    typeof (error as { code?: unknown }).code === 'string' &&
    Object.prototype.hasOwnProperty.call(MESSAGES, (error as { code: string }).code)
  )
}

/** Maps a Supabase/PostgREST error to the deployed RPC error contract. */
export function classifyHouseholdError(error: unknown): HouseholdError {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message: unknown }).message)
        : ''
  const message = raw.toLowerCase()

  if (message.includes('fetch') || message.includes('network') || message.includes('failed to fetch')) {
    return householdError('NETWORK_ERROR')
  }
  const contractCodes: HouseholdErrorCode[] = [
    'AUTHENTICATION_REQUIRED',
    'PROFILE_REQUIRED',
    'INVALID_HOUSEHOLD_NAME',
    'INVALID_INVITATION_CODE',
    'INVITATION_NOT_FOUND',
    'INVITATION_ALREADY_USED',
    'INVITATION_EXPIRED',
    'INVITATION_REVOKED',
    'ALREADY_A_MEMBER',
    'NOT_AUTHORISED',
    'INVALID_HOUSEHOLD',
    'INVALID_EXPIRY',
    'INVITATION_RATE_LIMIT',
    'CODE_GENERATION_FAILED',
    'INVALID_MEMBER_OPERATION',
    'MEMBER_NOT_FOUND',
    'LAST_OWNER',
    'TARGET_NOT_A_MEMBER',
    'INTEGRITY_OWNER_REQUIRED',
  ]
  for (const code of contractCodes) {
    if (message.includes(code.toLowerCase())) return householdError(code)
  }
  return householdError('UNKNOWN')
}
