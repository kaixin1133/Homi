/**
 * Smart Scan — AI document-extraction types (Finance module).
 *
 * One shared contract for expense receipts, utility bills and payment
 * confirmations. The frontend never talks to the AI provider directly:
 * it calls a Supabase Edge Function (`extract-finance-document`) which
 * holds the API key server-side. All monetary amounts arrive as decimal
 * strings from the AI and are converted to integer sen with validation —
 * never floating-point arithmetic on saved values.
 */

export type ScanMode = 'expense' | 'utility_bill' | 'payment'

export type ScanFileKind = 'image' | 'pdf'

/** Supported upload formats. */
export const SCAN_ACCEPTED_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'application/pdf'] as const

/** 10 MB — generous for receipts/bills while protecting the Edge Function. */
export const SCAN_MAX_FILE_BYTES = 10 * 1024 * 1024

export type ScanErrorCode =
  | 'UNSUPPORTED_FILE_TYPE'
  | 'FILE_TOO_LARGE'
  | 'EMPTY_FILE'
  | 'UNREADABLE_DOCUMENT'
  | 'MISSING_AMOUNT'
  | 'AMBIGUOUS_DATE'
  | 'UNSUPPORTED_CURRENCY'
  | 'API_UNAVAILABLE'
  | 'PROVIDER_AUTH'
  | 'PROVIDER_MODEL'
  | 'PROVIDER_QUOTA'
  | 'PROVIDER_BILLING'
  | 'PROVIDER_RESTRICTED'
  | 'PROVIDER_RATE_LIMIT'
  | 'PROVIDER_INPUT'
  | 'PROVIDER_TIMEOUT'
  | 'PROVIDER_CONFIG'
  | 'INVALID_RESPONSE'
  | 'TIMEOUT'
  | 'NETWORK_ERROR'
  | 'CONFIG_MISSING'
  | 'UNKNOWN'

export interface ScanError {
  code: ScanErrorCode
  /** Human-readable, safe to display; never contains keys or raw AI output. */
  message: string
}

/** Field-level confidence where the AI provides it. */
export type ScanConfidence = 'high' | 'medium' | 'low'

export interface ScanField<T = string> {
  value: T | null
  confidence?: ScanConfidence
}

export interface ScanLineItem {
  description: string
  quantity: number | null
  priceSen: number
}

/** Extracted fields for an expense receipt. */
export interface ExpenseScanFields {
  merchantName: ScanField | null
  description: ScanField | null
  date: ScanField | null
  totalAmountSen: ScanField<number> | null
  subtotalSen: ScanField<number> | null
  taxSen: ScanField<number> | null
  currency: ScanField | null
  receiptReference: ScanField | null
  category: ScanField | null
  lineItems: ScanLineItem[] | null
}

/** Extracted fields for a utility bill. */
export interface UtilityBillScanFields {
  provider: ScanField | null
  billType: ScanField | null
  accountNumber: ScanField | null
  billReference: ScanField | null
  periodStart: ScanField | null
  periodEnd: ScanField | null
  issueDate: ScanField | null
  dueDate: ScanField | null
  totalAmountSen: ScanField<number> | null
  currency: ScanField | null
  previousBalanceSen: ScanField<number> | null
  currentChargesSen: ScanField<number> | null
  taxSen: ScanField<number> | null
}

/** Extracted fields for a payment confirmation. */
export interface PaymentScanFields {
  amountSen: ScanField<number> | null
  date: ScanField | null
  time: ScanField | null
  payerName: ScanField | null
  recipientName: ScanField | null
  reference: ScanField | null
  method: ScanField | null
  /** Transaction status as stated by the document — never treated as proof. */
  transactionStatus: ScanField<'successful' | 'pending' | 'failed' | 'unknown'> | null
  currency: ScanField | null
}

export type ScanFieldsByMode = {
  expense: ExpenseScanFields
  utility_bill: UtilityBillScanFields
  payment: PaymentScanFields
}

/** The successful Edge Function response for a given mode. */
export interface ScanResult<M extends ScanMode = ScanMode> {
  success: true
  mode: M
  fields: ScanFieldsByMode[M]
  warnings: string[]
  missingFields: string[]
}

export interface ScanFailure {
  success: false
  error: ScanError
}

export type ScanOutcome<M extends ScanMode = ScanMode> = ScanResult<M> | ScanFailure

/** A document selected for scanning (file + derived metadata). */
export interface ScanDocument {
  file: File
  kind: ScanFileKind
  /** Object URL for preview; revoked when the document is removed. */
  previewUrl: string
}

/** Classifies and validates a selected file before any upload. */
export function validateScanFile(file: File): ScanError | null {
  if (file.size === 0) {
    return { code: 'EMPTY_FILE', message: 'The selected file is empty. Please choose a valid receipt or bill.' }
  }
  if (file.size > SCAN_MAX_FILE_BYTES) {
    return {
      code: 'FILE_TOO_LARGE',
      message: 'That file is too large. Please choose a file under 10 MB, or a clearer photo of the document.',
    }
  }
  const mimeOk = (SCAN_ACCEPTED_TYPES as readonly string[]).includes(file.type)
  const extOk = /\.(jpe?g|png|pdf)$/i.test(file.name)
  if (!mimeOk && !extOk) {
    return {
      code: 'UNSUPPORTED_FILE_TYPE',
      message: 'Unsupported file type. Please upload a JPG, PNG or PDF document.',
    }
  }
  return null
}

export function scanFileKind(file: File): ScanFileKind {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name) ? 'pdf' : 'image'
}

/**
 * Converts a decimal amount string from the AI into integer sen.
 * Returns null for missing/unparseable values — never guesses.
 * Uses string parsing so no floating-point arithmetic reaches saved values.
 */
export function parseScanAmountToSen(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null
  const text = String(raw).replace(/[Rr][Mm]\s?|,/g, '').trim()
  if (!/^-?\d+(\.\d{1,2})?$/.test(text)) return null
  const negative = text.startsWith('-')
  const [whole, fraction = ''] = text.replace('-', '').split('.')
  const sen = Number(whole) * 100 + Number((fraction + '00').slice(0, 2))
  if (!Number.isSafeInteger(sen)) return null
  return negative ? -sen : sen
}

/**
 * Normalises an extracted date to YYYY-MM-DD. Accepts common receipt
 * formats (YYYY-MM-DD, DD/MM/YYYY, DD.MM.YYYY, "7 Dec 2026"). Returns null
 * when unparseable — the user then enters the date manually. No timezone
 * conversion is performed: date-only strings pass through unchanged so the
 * intended calendar date is preserved.
 */
export function normaliseScanDate(raw: string | null | undefined): string | null {
  if (!raw) return null
  const text = raw.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text
  const dmy = text.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/)
  if (dmy) {
    const [, d, m, y] = dmy
    return `${y}-${m!.padStart(2, '0')}-${d!.padStart(2, '0')}`
  }
  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
  const textual = text.match(/^(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{4})$/)
  if (textual) {
    const monthIndex = months.indexOf(textual[2]!.slice(0, 3).toLowerCase())
    if (monthIndex !== -1) {
      return `${textual[3]}-${String(monthIndex + 1).padStart(2, '0')}-${textual[1]!.padStart(2, '0')}`
    }
  }
  return null
}
