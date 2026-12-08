/**
 * Finance error taxonomy for the service layer (Phase B).
 * Maps Postgres/Supabase errors (including the Finance RPC codes raised by
 * migrations 00010–00013) to stable, displayable codes. Never exposes
 * credentials or raw provider internals to the UI.
 */

export type FinanceServiceErrorCode =
  | 'CONFIG_MISSING'
  | 'AUTH_REQUIRED'
  | 'NOT_AUTHORISED'
  | 'OBLIGATION_NOT_FOUND'
  | 'ALLOCATION_MISMATCH'
  | 'EXCEEDS_REMAINING'
  | 'DUPLICATE_PAYMENT'
  | 'INVALID_AMOUNT'
  | 'INVALID_INPUT'
  | 'NETWORK_ERROR'
  | 'RPC_UNAVAILABLE'
  | 'PERMISSION_DENIED'
  | 'DUPLICATE_REQUEST'
  | 'RATE_LIMITED'
  | 'INVALID_RPC_RESPONSE'
  | 'UNKNOWN'

export interface FinanceServiceError {
  code: FinanceServiceErrorCode
  /** Human-readable, safe to display; never contains tokens or SQL. */
  message: string
}

export class FinanceServiceFailure extends Error {
  readonly code: FinanceServiceErrorCode

  constructor(code: FinanceServiceErrorCode, message: string) {
    super(message)
    this.name = 'FinanceServiceFailure'
    this.code = code
  }
}

/**
 * Classifies a raw error into the Finance service taxonomy. Recognises the
 * RPC message prefixes raised by migrations 00010–00013.
 */
export function classifyFinanceError(error: unknown): FinanceServiceError {
  if (error instanceof FinanceServiceFailure) {
    return { code: error.code, message: error.message }
  }
  // Supabase Postgrest errors are plain objects like { message, code, details },
  // not Error instances — unwrap the message so RPC/RLS codes are recognised.
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message: unknown }).message)
        : String(error)
  const errorCode = typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code: unknown }).code)
    : ''

  if (errorCode === 'PGRST202') {
    return { code: 'RPC_UNAVAILABLE', message: 'Saving is unavailable because a required database function is missing. Your record was not saved.' }
  }
  if (errorCode === 'INVALID_RPC_RESPONSE') {
    return { code: 'INVALID_RPC_RESPONSE', message: 'Supabase did not confirm the payment result. Refresh Payments before retrying; your form is still available.' }
  }
  if (errorCode === '42501' || /row-level security|permission denied/i.test(raw)) {
    return { code: 'PERMISSION_DENIED', message: 'Supabase rejected this payment request. Confirm that you are still a member of this household and contact the administrator if the problem continues.' }
  }
  if (errorCode === '23505') {
    return { code: 'DUPLICATE_REQUEST', message: 'The database rejected this as a duplicate payment request. Refresh Payments to confirm the saved records before trying again.' }
  }
  if (errorCode === 'PGRST301' || /failed to fetch|network|timeout|timed out/i.test(raw)) {
    return { code: 'NETWORK_ERROR', message: 'Could not confirm the payment with Supabase. Check Payments before retrying; the form remains available.' }
  }

  // Finance tables are feature proposals until migrations 00010+ are applied.
  // Surface PostgREST's missing-relation codes so a schema setup issue does
  // not look like an unexplained save failure.
  if (errorCode === 'PGRST205' || errorCode === '42P01') {
    return { code: 'UNKNOWN', message: 'Finance tables are not available in this Supabase project yet. Apply the reviewed Finance migrations to a development project, then reload.' }
  }
  if (errorCode === 'PGRST204' || errorCode === '42703') {
    return { code: 'UNKNOWN', message: 'The Finance database schema is out of date for this app version. Update the development schema, then reload.' }
  }

  if (raw.includes('FINANCE_ALLOCATION_MISMATCH') || raw.includes('FINANCE_BILL_ALLOCATION_MISMATCH')) {
    return { code: 'ALLOCATION_MISMATCH', message: 'Allocated amounts must add up exactly to the obligation total.' }
  }
  if (raw.includes('FINANCE_EXCEEDS_REMAINING')) {
    return { code: 'EXCEEDS_REMAINING', message: 'This payment is more than the amount still owed.' }
  }
  if (raw.includes('duplicate key value') || raw.includes('FINANCE_DUPLICATE')) {
    return { code: 'DUPLICATE_PAYMENT', message: 'This payment was already recorded.' }
  }
  if (raw.includes('FINANCE_INVALID_AMOUNT') || raw.includes('FINANCE_INVALID_TYPE')) {
    return { code: 'INVALID_AMOUNT', message: 'That payment amount or type is not valid.' }
  }
  if (raw.includes('FINANCE_NOT_AUTHORISED')) {
    return { code: 'NOT_AUTHORISED', message: 'You are not a member of this household.' }
  }
  if (raw.includes('FINANCE_OBLIGATION_NOT_FOUND') || raw.includes('P0002')) {
    return { code: 'OBLIGATION_NOT_FOUND', message: 'That record no longer exists.' }
  }
  return { code: 'UNKNOWN', message: 'Something went wrong saving your finance data. Please try again.' }
}
