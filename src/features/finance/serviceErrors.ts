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
  | 'SCHEMA_MISSING'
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
  const databaseCode = typeof error === 'object' && error !== null && 'code' in error
    ? String(error.code) : ''
  if (databaseCode === 'PGRST205' || databaseCode === '42P01' || databaseCode === 'PGRST202') {
    return { code: 'SCHEMA_MISSING', message: 'Finance is not available on this database yet. The project administrator needs to deploy the Finance database migrations before data can load.' }
  }
  // Supabase Postgrest errors are plain objects like { message, code, details },
  // not Error instances — unwrap the message so RPC/RLS codes are recognised.
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message: unknown }).message)
        : String(error)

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
  if (raw.includes('FINANCE_NOT_AUTHORISED') || raw.includes('row-level security') || raw.includes('42501')) {
    return { code: 'NOT_AUTHORISED', message: 'You are not a member of this household.' }
  }
  if (raw.includes('FINANCE_OBLIGATION_NOT_FOUND') || raw.includes('P0002')) {
    return { code: 'OBLIGATION_NOT_FOUND', message: 'That record no longer exists.' }
  }
  if (raw.includes('Failed to fetch') || raw.includes('network')) {
    return { code: 'NETWORK_ERROR', message: 'Could not reach the server. Check your connection and try again.' }
  }
  return { code: 'UNKNOWN', message: 'The finance request could not be completed. Please try again.' }
}
