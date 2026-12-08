/**
 * Smart Scan client service (Phase B).
 *
 * Calls the `extract-finance-document` Supabase Edge Function through the
 * shared getSupabase() client. The AI provider key lives ONLY in Edge
 * Function secrets — never in frontend code or VITE_ variables.
 *
 * The service is injectable: callers may supply a `transport` override so
 * tests and offline previews can use mocked AI responses without a live
 * API key. Manual form entry remains fully functional when Supabase or the
 * AI configuration is unavailable.
 */
import { getSupabase } from '../../../services/supabase'
import {
  type ScanMode,
  type ScanOutcome,
  type ScanDocument,
  type ScanError,
  type ScanErrorCode,
} from './scanTypes'

/** Suggested Homi categories the AI may map to (never creates new ones). */
export const SCAN_SUGGESTED_CATEGORIES = [
  'groceries',
  'household_supplies',
  'cleaning',
  'maintenance',
  'other',
] as const

export interface ScanTransportContext {
  mode: ScanMode
  document: ScanDocument
  /** Authoritative active household; required by the server membership check. */
  householdId?: string
  /** Optional hint text to help the model (e.g. known household members). */
  hint?: string
}

/** Transport signature — the real implementation uses supabase.functions.invoke. */
export type ScanTransport = (context: ScanTransportContext) => Promise<ScanOutcome>

const SCAN_FUNCTION_NAME = 'extract-finance-document'
const SCAN_TIMEOUT_MS = 30_000

function classifyFunctionError(message: string, code?: string, status?: number): ScanError {
  const text = `${message} ${code ?? ''}`
  // Distinct user-facing messages per failure class (task §5). Status codes
  // from the Edge Function take priority where present.
  if (status === 404 || /not deployed|function not found/i.test(text)) {
    return {
      code: 'API_UNAVAILABLE',
      message: 'Smart Scan is not connected yet. Please contact the Homi administrator.',
    }
  }
  // Provider-config failures surfaced by the Edge Function (sanitised codes).
  if (/PROVIDER_AUTH/.test(text)) {
    return {
      code: 'PROVIDER_AUTH',
      message: 'Scanning is temporarily unavailable: the AI provider rejected the configured key. Please contact the Homi administrator.',
    }
  }
  if (/PROVIDER_CONFIG/.test(text)) {
    return { code: 'PROVIDER_CONFIG', message: 'Smart Scan has an unsupported provider configuration. The administrator needs to check SCAN_AI_PROVIDER.' }
  }
  if (/PROVIDER_MODEL/.test(text)) {
    return {
      code: 'PROVIDER_MODEL',
      message: 'Scanning is temporarily unavailable: the configured AI model is not valid. Please contact the Homi administrator.',
    }
  }
  if (/PROVIDER_QUOTA/.test(text)) {
    return {
      code: 'PROVIDER_QUOTA',
      message: 'Scanning is temporarily unavailable: the AI provider account needs attention. Please contact the Homi administrator.',
    }
  }
  if (/PROVIDER_BILLING/.test(text)) {
    return { code: 'PROVIDER_BILLING', message: 'The AI provider reports a billing or credit issue. The administrator needs to review the provider account.' }
  }
  if (/PROVIDER_RESTRICTED/.test(text)) {
    return { code: 'PROVIDER_RESTRICTED', message: 'The AI provider denied access to the configured account or model. The administrator needs to review provider access.' }
  }
  if (/PROVIDER_RATE_LIMIT/.test(text) || status === 429) {
    return { code: 'PROVIDER_RATE_LIMIT', message: 'The AI provider is receiving too many requests. Wait briefly and try again.' }
  }
  if (/PROVIDER_INPUT/.test(text)) {
    return { code: 'PROVIDER_INPUT', message: 'The AI provider rejected this document or request format. The administrator needs to verify model input support.' }
  }
  if (/PROVIDER_TIMEOUT/.test(text) || status === 504) {
    return { code: 'PROVIDER_TIMEOUT', message: 'The AI provider took too long to respond. Retry the scan or enter the details manually.' }
  }
  if (status === 503 || /config missing|not configured on the server|AI scanning is not configured/i.test(text)) {
    return {
      code: 'CONFIG_MISSING',
      message: 'AI scanning is not configured yet. The administrator needs to configure the AI service.',
    }
  }
  if (/timeout|timed out/i.test(text)) {
    return { code: 'TIMEOUT', message: 'Reading the document took too long. Please try again or enter the details manually.' }
  }
  // Provider-side failure classes (sanitised codes appended by the transport).
  if (/API_UNAVAILABLE|provider error|AI provider/i.test(text)) {
    return { code: 'API_UNAVAILABLE', message: 'Document scanning is temporarily unavailable. Please try again later.' }
  }
  if (/Failed to fetch/i.test(text)) {
    return { code: 'API_UNAVAILABLE', message: 'Smart Scan is not connected yet. Please contact the Homi administrator.' }
  }
  if (/network error|network failure|offline/i.test(text)) {
    return { code: 'NETWORK_ERROR', message: 'Unable to connect. Check your internet connection and try again.' }
  }
  if (/schema|invalid response|unexpected/i.test(text)) {
    return { code: 'INVALID_RESPONSE', message: 'The scanning service returned an unexpected response. Please try again or enter the details manually.' }
  }
  if (/unsupported currency/i.test(text)) {
    return { code: 'UNSUPPORTED_CURRENCY', message: 'This document uses a currency Homi does not support yet. Please enter the details manually in MYR.' }
  }
  if (/unreadable|blurry|cannot read|could not be identified/i.test(text)) {
    return { code: 'UNREADABLE_DOCUMENT', message: "We couldn't recognise this document. Try a clearer photo or enter the details manually." }
  }
  if (/missing amount|no amount/i.test(text)) {
    return { code: 'MISSING_AMOUNT', message: 'No amount could be found on this document. Please enter the amount manually.' }
  }
  if (/ambiguous date/i.test(text)) {
    return { code: 'AMBIGUOUS_DATE', message: 'The date on this document is unclear. Please enter it manually.' }
  }
  return { code: 'UNKNOWN', message: 'Scanning failed. Please enter the details manually.' }
}

/**
 * Default transport: invokes the Edge Function with the document as a base64
 * data payload plus the extraction mode. Catches everything and maps to the
 * shared error taxonomy.
 */
export const defaultScanTransport: ScanTransport = async ({ mode, document, householdId }) => {
  if (!householdId) {
    return { success: false, error: { code: 'UNKNOWN', message: 'Select a household before scanning.' } }
  }
  const client = getSupabase()
  if (!client) {
    return {
      success: false,
      error: {
        code: 'CONFIG_MISSING',
        message: 'Scanning is unavailable because Supabase is not configured. You can still fill the form manually.',
      },
    }
  }
  const base64 = await fileToBase64Payload(document.file)
  const { data, error } = await client.functions.invoke(SCAN_FUNCTION_NAME, {
    body: {
      mode,
      household_id: householdId,
      file_payload: base64,
      file_kind: document.kind,
      file_name: document.file.name,
    },
  })
  if (error) {
    // FunctionsHttpError carries the full Response as `context` — extract the
    // status and the function's sanitised error code (never the raw body
    // text, which could contain provider details) for precise classification.
    const context = error as { context?: unknown }
    let status: number | undefined
    let fnCode: string | undefined
    if (context.context instanceof Response) {
      status = context.context.status
      try {
        const body = (await context.context.json()) as { error?: { code?: string } }
        fnCode = typeof body?.error?.code === 'string' ? body.error.code : undefined
      } catch {
        // body unreadable — classification falls back to status only
      }
    } else if (typeof context.context === 'number') {
      status = context.context
    }
    throw Object.assign(new Error(fnCode ? `${error.message} ${fnCode}` : error.message), { scanStatus: status })
  }
  // Minimal structural validation of the Edge Function response — the full
  // per-mode schema is validated by the callers via the scan result helpers.
  if (!data || typeof data !== 'object' || !('success' in data)) {
    throw new Error('Invalid response: unexpected scanning result shape')
  }
  return data as ScanOutcome
}

async function fileToBase64Payload(file: File): Promise<string> {
  const buffer = await file.arrayBuffer()
  let binary = ''
  const bytes = new Uint8Array(buffer)
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!)
  return btoa(binary)
}

export interface ScanService {
  transport: ScanTransport
}

/**
 * Runs extraction for a document. Uses the injected transport (or the
 * default Edge Function transport) and normalises failures into ScanFailure.
 */
export async function extractDocument<M extends ScanMode>(
  service: ScanService,
  context: ScanTransportContext,
): Promise<ScanOutcome<M>> {
  try {
    const outcome = await Promise.race([
      service.transport(context),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Scanning timed out after 30 seconds')), SCAN_TIMEOUT_MS),
      ),
    ])
    return outcome as ScanOutcome<M>
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const status = (error as { scanStatus?: number }).scanStatus
    const mapped = classifyFunctionError(message, undefined, status)
    return { success: false, error: mapped }
  }
}

/** Default service instance using the Edge Function transport. */
export const scanService: ScanService = { transport: defaultScanTransport }

export type { ScanErrorCode }
