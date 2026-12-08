// supabase/functions/extract-finance-document/index.ts
// PROPOSAL — NOT DEPLOYED. Requires team-leader authorisation plus AI provider
// secrets configured via `supabase secrets set` before any deployment. This
// file documents the intended Edge Function contract so the frontend service
// (src/features/finance/scan/scanService.ts) has a stable interface to code
// against.
//
// Security requirements (see FINANCE_SMART_SCAN.md):
// - AI API keys live ONLY in Supabase Edge Function secrets.
// - No CORS-widening: only the Homi app origin may call this function.
// - Household-scoped authorisation: verify the caller's JWT and household
//   membership before invoking the AI provider.
// - Never log API keys or full document contents.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const AI_PROVIDER = (Deno.env.get('SCAN_AI_PROVIDER') ?? 'openai').toLowerCase()
// Provider-aware default model: SCAN_AI_MODEL overrides; otherwise each
// provider gets a sane vision-capable default (a Gemini endpoint cannot
// receive an OpenAI model name and vice versa).
const DEFAULT_MODELS: Record<string, string> = {
  openai: 'gpt-4o-mini',
  openrouter: 'openai/gpt-4o-mini',
  gemini: 'gemini-3.5-flash-lite',
}
const AI_MODEL = Deno.env.get('SCAN_AI_MODEL') ?? DEFAULT_MODELS[AI_PROVIDER] ?? DEFAULT_MODELS.openai!
const SUPPORTED_PROVIDERS = new Set(['openai', 'openrouter', 'gemini'])


interface ScanRequestBody {
  mode: 'expense' | 'utility_bill' | 'payment'
  household_id: string
  file_payload: string // base64
  file_kind: 'image' | 'pdf'
  file_name: string
}

interface ScanFieldResponse {
  value: string | number | null
  confidence?: 'high' | 'medium' | 'low'
}

const SCHEMAS: Record<string, { required: string[]; properties: Record<string, unknown> }> = {
  expense: {
    required: ['total_amount'],
    properties: {
      merchant_name: { type: 'string' },
      description: { type: 'string' },
      date: { type: 'string', format: 'date' },
      total_amount: { type: 'number' },
      subtotal: { type: 'number' },
      tax: { type: 'number' },
      currency: { type: 'string' },
      receipt_reference: { type: 'string' },
      category: { type: 'string', enum: ['groceries', 'household_supplies', 'cleaning', 'maintenance', 'other'] },
      line_items: { type: 'array' },
    },
  },
  utility_bill: {
    required: ['total_amount_due'],
    properties: {
      provider: { type: 'string' },
      bill_type: { type: 'string', enum: ['electricity', 'water', 'internet', 'other'] },
      account_number: { type: 'string' },
      bill_reference: { type: 'string' },
      period_start: { type: 'string' },
      period_end: { type: 'string' },
      issue_date: { type: 'string' },
      due_date: { type: 'string' },
      total_amount_due: { type: 'number' },
      currency: { type: 'string' },
    },
  },
  payment: {
    required: ['amount', 'date'],
    properties: {
      amount: { type: 'number' },
      date: { type: 'string' },
      time: { type: 'string' },
      payer_name: { type: 'string' },
      recipient_name: { type: 'string' },
      reference: { type: 'string' },
      method: { type: 'string' },
      transaction_status: { type: 'string', enum: ['successful', 'pending', 'failed', 'unknown'] },
      currency: { type: 'string' },
    },
  },
}

// Allowed app origins: local dev ports. The browser blocks every response
// without Access-Control-Allow-Origin, so EVERY response — including the
// OPTIONS preflight and all error paths — must carry CORS headers or the
// frontend sees net::ERR_FAILED regardless of what the function did.
const LOCAL_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:5175',
  'http://127.0.0.1:5173',
]

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') ?? ''
  const configuredOrigin = Deno.env.get('APP_PUBLIC_URL')
  const allowed = new Set(LOCAL_ORIGINS)
  if (configuredOrigin) {
    try { allowed.add(new URL(configuredOrigin).origin) } catch { /* invalid optional origin denies that origin */ }
  }
  return {
    ...(allowed.has(origin) ? { 'Access-Control-Allow-Origin': origin } : {}),
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  }
}

const MAX_FILE_BYTES = 10 * 1024 * 1024
const MAX_BODY_BYTES = 14 * 1024 * 1024

async function readBoundedJson(req: Request): Promise<ScanRequestBody> {
  const length = Number(req.headers.get('Content-Length') ?? 0)
  if (length > MAX_BODY_BYTES) throw new Error('BODY_TOO_LARGE')
  if (!req.body) throw new Error('INVALID_BODY')
  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > MAX_BODY_BYTES) { await reader.cancel(); throw new Error('BODY_TOO_LARGE') }
    chunks.push(value)
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
  return JSON.parse(new TextDecoder().decode(bytes)) as ScanRequestBody
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

function validFilePayload(body: ScanRequestBody): boolean {
  if (typeof body.file_payload !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(body.file_payload)) return false
  const bytes = Uint8Array.from(atob(body.file_payload), (char) => char.charCodeAt(0))
  if (!bytes.byteLength || bytes.byteLength > MAX_FILE_BYTES) return false
  if (body.file_kind === 'pdf') return new TextDecoder().decode(bytes.slice(0, 5)) === '%PDF-'
  if (body.file_kind !== 'image') return false
  return (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    || (bytes[0] === 0x89 && new TextDecoder().decode(bytes.slice(1, 4)) === 'PNG')
}

function providerCategory(status: number | null): string {
  if (status === null) return 'NETWORK_FAILURE'
  if (status === 504) return 'TIMEOUT'
  if (status === 401) return 'AUTHENTICATION'
  if (status === 402) return 'BILLING'
  if (status === 403) return 'ACCOUNT_RESTRICTED'
  if (status === 404) return 'MODEL_NOT_FOUND'
  if (status === 429) return 'RATE_LIMITED'
  if (status === 400 || status === 413) return 'INPUT_REJECTED'
  if (status >= 500) return 'PROVIDER_UNAVAILABLE'
  return 'OTHER_PROVIDER_ERROR'
}

async function safeProviderCategory(response: Response): Promise<string> {
  try {
    const payload = await response.clone().json()
    const code = typeof payload?.error?.code === 'string' ? payload.error.code.toLowerCase() : ''
    const type = typeof payload?.error?.type === 'string' ? payload.error.type.toLowerCase() : ''
    const known = `${code} ${type}`
    if (/invalid_api_key|api_key_invalid|api_key_not_valid/.test(known)) return 'AUTHENTICATION'
    if (/insufficient_quota|billing_hard_limit|billing_not_active|quota_exceeded|resource_exhausted/.test(known)) return 'BILLING'
    if (/organization_deactivated|account_deactivated|model_not_allowed|permission_denied/.test(known)) return 'ACCOUNT_RESTRICTED'
    if (/model_not_found|not_found/.test(known)) return 'MODEL_NOT_FOUND'
    if (/rate_limit|resource_exhausted_rate|too_many_requests/.test(known)) return 'RATE_LIMITED'
    if (/invalid_image|unsupported_file|unsupported_format|invalid_request|invalid_argument/.test(known)) return 'INPUT_REJECTED'
  } catch { /* provider body is optional; never return or log it */ }
  return providerCategory(response.status)
}

function json(req: Request, payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders(req) },
  })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })
  const origin = req.headers.get('Origin')
  if (origin && !corsHeaders(req)['Access-Control-Allow-Origin']) return json(req, { success: false, error: { code: 'ORIGIN_DENIED', message: 'Origin not allowed' } }, 403)
  if (req.method !== 'POST') return json(req, { success: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'POST required' } }, 405)

  try {
    // Authorisation: verify the caller's JWT.
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return json(req, { success: false, error: { message: 'Missing authorization header' } }, 401)
    }
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: authHeader } } },
    )
    const { data: authData } = await supabase.auth.getUser()
    if (!authData?.user) {
      return json(req, { success: false, error: { message: 'Unauthorised' } }, 401)
    }

    let body: ScanRequestBody
    try { body = await readBoundedJson(req) } catch (err) {
      const oversized = err instanceof Error && err.message === 'BODY_TOO_LARGE'
      return json(req, { success: false, error: { code: oversized ? 'FILE_TOO_LARGE' : 'INVALID_REQUEST', message: oversized ? 'Document exceeds the 10 MB limit' : 'Invalid request body' } }, oversized ? 413 : 400)
    }
    // Safe diagnostics: mode/kind/size only — never payload contents.
    if (!body || typeof body !== 'object') return json(req, { success: false, error: { code: 'INVALID_REQUEST', message: 'Invalid request body' } }, 400)
    console.log('scan request', JSON.stringify({
      mode: body.mode,
      file_kind: body.file_kind,
      payload_bytes: body.file_payload?.length ?? 0,
    }))
    if (!body.mode || !SCHEMAS[body.mode]) {
      return json(req, { success: false, error: { message: 'Unknown extraction mode' } }, 400)
    }
    if (!isUuid(body.household_id) || !validFilePayload(body) || typeof body.file_name !== 'string' || body.file_name.length > 160) {
      return json(req, { success: false, error: { code: 'INVALID_FILE', message: 'Invalid household or document payload' } }, 400)
    }
    const { data: membership, error: membershipError } = await supabase.from('household_members')
      .select('user_id').eq('household_id', body.household_id).eq('user_id', authData.user.id).maybeSingle()
    if (membershipError || !membership) {
      return json(req, { success: false, error: { code: 'NOT_AUTHORIZED', message: 'You are not a member of this household' } }, 403)
    }

    if (!SUPPORTED_PROVIDERS.has(AI_PROVIDER)) {
      return json(req, { success: false, error: { code: 'PROVIDER_CONFIG', message: 'The configured AI provider is unsupported. The administrator needs to set SCAN_AI_PROVIDER to a supported provider.' } }, 503)
    }


    const openaiKey = Deno.env.get('OPENAI_API_KEY')
    const openrouterKey = Deno.env.get('OPENROUTER_API_KEY')
    const geminiKey = Deno.env.get('GEMINI_API_KEY')

    console.log('Gemini env diagnostic', {
      exists: Deno.env.get('GEMINI_API_KEY') !== undefined,
      length: Deno.env.get('GEMINI_API_KEY')?.length ?? 0,
      names: Object.keys(Deno.env.toObject()).filter(
        (name) => name.includes('GEMINI')
      ),
    })

    const apiKey =
      AI_PROVIDER === 'openrouter'
        ? openrouterKey
        : AI_PROVIDER === 'gemini'
          ? geminiKey
          : openaiKey

    // Safe config diagnostic: provider/model/key-presence only — never values.
    console.log('scan config', JSON.stringify({
      provider: AI_PROVIDER,
      model: AI_MODEL,
      has_provider_key: Boolean(apiKey),
    }))
    if (!apiKey) {
      return json(
        req,
        {
          success: false,
          error: {
            code: 'CONFIG_MISSING',
            message: `AI scanning is not configured on the server (provider: ${AI_PROVIDER}, key missing).`,
          },
        },
        503,
      )
    }

    const schema = SCHEMAS[body.mode]!
    // One-pass extraction: the model sees ALL mode schemas and fills the block
    // matching what the document actually is. Classification picks the type;
    // validation below runs against the detected type's schema.
    // Detection schema: document_type is always requested so the frontend can
    // route to the correct form. Unrelated documents are classified 'unknown'.
    const detectionSchema = {
      document_type: { type: 'string', enum: ['expense', 'utility_bill', 'payment', 'unknown'] },
      document_type_confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    }
    const allSchemas = {
      document_type: detectionSchema,
      expense: SCHEMAS.expense.properties,
      utility_bill: SCHEMAS.utility_bill.properties,
      payment: SCHEMAS.payment.properties,
    }
    // The AI must always classify the document before extraction so the
    // frontend can route to the correct form (Phase 2).
    const rawBytes = Uint8Array.from(atob(body.file_payload), (char) => char.charCodeAt(0))
    const isPng = rawBytes[0] === 0x89 && new TextDecoder().decode(rawBytes.slice(1, 4)) === 'PNG'
    const dataUrl = body.file_kind === 'pdf'
      ? `data:application/pdf;base64,${body.file_payload}`
      : `data:image/${isPng ? 'png' : 'jpeg'};base64,${body.file_payload}`

    // Provider dispatch: OpenAI Chat Completions or OpenRouter (same schema,
    // different endpoint and optional attribution headers). Both receive the
    // document as a data URL and must return strict JSON.

const aiUrl =
  AI_PROVIDER === 'openrouter'
    ? 'https://openrouter.ai/api/v1/chat/completions'
    : AI_PROVIDER === 'gemini'
      ? `https://generativelanguage.googleapis.com/v1beta/models/${AI_MODEL}:generateContent`
      : 'https://api.openai.com/v1/chat/completions'

const aiHeaders: Record<string, string> =
  AI_PROVIDER === 'gemini'
    ? {
        'x-goog-api-key': apiKey,
        'Content-Type': 'application/json',
      }
    : {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      }

    if (AI_PROVIDER === 'openrouter') {
      // Optional attribution headers per OpenRouter documentation.
      aiHeaders['HTTP-Referer'] = Deno.env.get('APP_PUBLIC_URL') ?? 'https://homi.app'
      aiHeaders['X-Title'] = 'Homi Smart Scan'
    }

    const providerStartedAt = Date.now()

    // Provider dispatch.
    //  - OpenAI / OpenRouter: Chat Completions with a data-URL image part
    //    (or a file part for PDFs) and strict-JSON response_format.
    //  - Gemini: generateContent with inline_data parts (real bytes, not a
    //    data URL) — image/jpeg, image/png and application/pdf are all
    //    supported inline documents. Response JSON comes back in
    //    candidates[0].content.parts[0].text.
    const geminiMime = body.file_kind === 'pdf'
      ? 'application/pdf'
      : isPng ? 'image/png' : 'image/jpeg'

    let requestBody: string
    if (AI_PROVIDER === 'gemini') {
      requestBody = JSON.stringify({
        systemInstruction: {
          parts: [{ text:
            `You are a Malaysian household finance document reader. First classify the document type using ${JSON.stringify(detectionSchema)}. Then extract fields from the attached document as JSON matching this shape: ${JSON.stringify(allSchemas)}. ` +
            'Include ONLY the fields of the detected document type; omit the other blocks entirely. ' +
            'Return a monetary amount only when its currency is clear; never assume a currency. Dates use DD/MM/YYYY on Malaysian receipts — return them as YYYY-MM-DD. ' +
            'Never invent values: return null for fields you cannot read confidently. Return strict JSON only.',
          }],
        },
        contents: [{
          role: 'user',
          parts: [
            { text: `Extract the ${body.mode} fields from this document.` },
            { inline_data: { mime_type: geminiMime, data: body.file_payload } },
          ],
        }],
        generationConfig: { responseMimeType: 'application/json' },
      })
    } else {
      requestBody = JSON.stringify({
        model: AI_MODEL,
        messages: [
        {
          role: 'system',
          content:
            `You are a Malaysian household finance document reader. First classify the document type using ${JSON.stringify(detectionSchema)}. Then extract fields from the attached document as JSON matching this shape: ${JSON.stringify(allSchemas)}. ` +
            'Include ONLY the fields of the detected document type; omit the other blocks entirely. ' +
            'Return a monetary amount only when its currency is clear; never assume a currency. Dates use DD/MM/YYYY on Malaysian receipts — return them as YYYY-MM-DD. ' +
            'Never invent values: return null for fields you cannot read confidently. Return strict JSON only.',
        },
        {
          role: 'user',
          content: [
            { type: 'text', text: `Extract the ${body.mode} fields from this document.` },
            body.file_kind === 'pdf'
              ? { type: 'file', file: { filename: 'document.pdf', file_data: dataUrl } }
              : { type: 'image_url', image_url: { url: dataUrl } },
          ],
        },
        ],
        response_format: { type: 'json_object' },
      })
    }

    let aiResponse: Response
    try {
      aiResponse = await fetch(aiUrl, {
        method: 'POST',
        headers: aiHeaders,
        signal: AbortSignal.timeout(25_000),
        body: requestBody,
      })
    } catch (error) {
      const timedOut = error instanceof Error && error.name === 'TimeoutError'
      console.error('AI request transport failure', JSON.stringify({
        provider: AI_PROVIDER, model: AI_MODEL, status: null, category: timedOut ? 'TIMEOUT' : 'NETWORK_FAILURE',
        duration_ms: Date.now() - providerStartedAt,
        mime_type: body.file_kind === 'pdf' ? 'application/pdf' : isPng ? 'image/png' : 'image/jpeg',
        file_bytes: rawBytes.byteLength,
        error_type: error instanceof Error ? error.name : typeof error,
      }))
      return json(req, { success: false, error: { code: timedOut ? 'PROVIDER_TIMEOUT' : 'API_UNAVAILABLE', message: timedOut ? 'The AI provider took too long to respond. Please retry.' : 'Could not reach the AI provider. Please try again later.' } }, timedOut ? 504 : 502)
    }
    console.info('AI request completed', JSON.stringify({
      provider: AI_PROVIDER, model: AI_MODEL, status: aiResponse.status,
      category: aiResponse.ok ? 'SUCCESS' : providerCategory(aiResponse.status),
      duration_ms: Date.now() - providerStartedAt,
      mime_type: body.file_kind === 'pdf' ? 'application/pdf' : isPng ? 'image/png' : 'image/jpeg',
      file_bytes: rawBytes.byteLength,
    }))

    if (!aiResponse.ok) {
      // Read only a whitelisted provider error category; never log or return
      // the provider body, which might contain request/document details.
      const providerCategoryCode = await safeProviderCategory(aiResponse)
      console.error('AI request rejected', JSON.stringify({ provider: AI_PROVIDER, model: AI_MODEL, status: aiResponse.status, category: providerCategoryCode }))
      // Distinguish config-type failures (key/model) from transient provider
      // outages so the UI shows an actionable message instead of a generic
      // "try again later". The provider error body is NOT returned — only a
      // sanitised class derived from the HTTP status.
      const providerClass = providerCategoryCode === 'AUTHENTICATION' ? 'PROVIDER_AUTH'
        : providerCategoryCode === 'ACCOUNT_RESTRICTED' ? 'PROVIDER_RESTRICTED'
          : providerCategoryCode === 'MODEL_NOT_FOUND' ? 'PROVIDER_MODEL'
            : providerCategoryCode === 'BILLING' ? 'PROVIDER_BILLING'
              : providerCategoryCode === 'RATE_LIMITED' ? 'PROVIDER_RATE_LIMIT'
                : providerCategoryCode === 'INPUT_REJECTED' ? 'PROVIDER_INPUT'
                  : 'PROVIDER_ERROR'
      return json(
        req,
        {
          success: false,
          error: {
            code: providerClass === 'PROVIDER_ERROR' ? 'API_UNAVAILABLE' : providerClass,
            message:
              providerClass === 'PROVIDER_AUTH'
                ? `The AI provider rejected its configured key. The administrator needs to check the ${AI_PROVIDER === 'openrouter' ? 'OPENROUTER_API_KEY' : AI_PROVIDER === 'gemini' ? 'GEMINI_API_KEY' : 'OPENAI_API_KEY'} secret.`
                : providerClass === 'PROVIDER_RESTRICTED'
                  ? 'The AI provider denied this account or model. The administrator needs to review the provider account access and model permissions.'
                : providerClass === 'PROVIDER_MODEL'
                  ? `The configured AI model (${AI_MODEL}) was not accepted by the provider. The administrator needs to set a valid vision-capable SCAN_AI_MODEL.`
                  : providerClass === 'PROVIDER_BILLING'
                    ? 'The AI provider reported a billing or credit issue. The administrator needs to review provider billing.'
                    : providerClass === 'PROVIDER_RATE_LIMIT'
                      ? 'The AI provider is rate limiting requests. Wait briefly and try again.'
                      : providerClass === 'PROVIDER_INPUT'
                        ? 'The AI provider rejected this document format or request. The administrator needs to verify the selected model supports this input.'
                        : 'AI provider temporarily unavailable',
          },
        },
        providerClass === 'PROVIDER_ERROR' ? 502 : providerClass === 'PROVIDER_RATE_LIMIT' ? 429 : providerClass === 'PROVIDER_INPUT' ? 400 : 503,
      )
    }

    const aiJson = await aiResponse.json()
    // Response shapes: OpenAI/OpenRouter → choices[0].message.content;
    // Gemini → candidates[0].content.parts[*].text (concatenated).
    const content = AI_PROVIDER === 'gemini'
      ? (Array.isArray(aiJson?.candidates?.[0]?.content?.parts)
          ? aiJson.candidates[0].content.parts
              .map((part: { text?: unknown }) => (typeof part?.text === 'string' ? part.text : ''))
              .join('')
          : undefined)
      : aiJson.choices?.[0]?.message?.content
    if (!content) {
      console.error('AI response missing content', JSON.stringify({ provider: AI_PROVIDER, model: AI_MODEL }))
      return json(req, { success: false, error: { code: 'INVALID_RESPONSE', message: 'AI returned no content' } }, 502)
    }

    let parsed: Record<string, unknown>
    try {
      // Models may wrap strict JSON in markdown fences despite instructions.
      const cleaned = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
      parsed = JSON.parse(cleaned)
    } catch {
      console.error('AI content unparseable', JSON.stringify({ provider: AI_PROVIDER, model: AI_MODEL }))
      return json(req, { success: false, error: { code: 'INVALID_RESPONSE', message: 'AI returned unreadable content' } }, 502)
    }
    // Robust shape handling: models place document_type at the top level or
    // inside a classification block, and fields at the top level or in a
    // block keyed by the type. Accept both.
    // Gemini may return document_type as a string OR as a nested
    // classification object: { document_type: { document_type: ..., ..._confidence: ... } }.
    const rawDt = parsed.document_type as unknown
    const dtObject = rawDt !== null && typeof rawDt === 'object' ? rawDt as Record<string, unknown> : null
    const nested = (parsed as { document?: Record<string, unknown>; classification?: Record<string, unknown> })
    const typeSource = (typeof rawDt === 'string' ? parsed
      : dtObject && typeof dtObject.document_type === 'string' ? { ...parsed, document_type: dtObject.document_type, document_type_confidence: dtObject.document_type_confidence }
      : typeof nested.document?.document_type === 'string' ? nested.document
      : typeof nested.classification?.document_type === 'string' ? nested.classification
      : parsed) as Record<string, unknown>
    const detectedType = ['expense', 'utility_bill', 'payment', 'unknown'].includes(typeSource.document_type as string)
      ? (typeSource.document_type as string)
      : 'unknown'
    // Fields: prefer the block keyed by the detected type, else top-level keys
    // that aren't classification metadata, else the whole parsed object.
    const knownMeta = new Set(['document_type', 'document_type_confidence', 'document', 'classification'])
    const fieldCandidates = (detectedType !== 'unknown' && parsed[detectedType] && typeof parsed[detectedType] === 'object')
      ? parsed[detectedType] as Record<string, unknown>
      : Object.fromEntries(Object.entries(parsed).filter(([k]) => !knownMeta.has(k)))
    const detectedFields: Record<string, unknown> = fieldCandidates
    // Field-level validation against the DETECTED document's schema. A scan
    // started in one section may capture another document type (e.g. a TNB
    // bill scanned from Expenses) — the AI classifies first, so extraction
    // targets what the document actually IS. The frontend routes the result
    // to the matching form; cross-type scans are never suppressed.
    const warnings: string[] = []
    const missingFields: string[] = []
    const fields: Record<string, ScanFieldResponse> = {}
    const effectiveSchema = detectedType !== 'unknown' && SCHEMAS[detectedType] ? SCHEMAS[detectedType]! : schema
    for (const [key, spec] of Object.entries(effectiveSchema.properties)) {
      if (detectedType === 'unknown') {
        fields[key] = { value: null, confidence: 'low' }
        if ((effectiveSchema.required as string[]).includes(key) && !missingFields.includes(key)) missingFields.push(key)
        continue
      }
      const value = detectedFields[key] ?? null
      if (value === null || value === undefined || value === '') {
        if ((effectiveSchema.required as string[]).includes(key) && !missingFields.includes(key)) missingFields.push(key)
        fields[key] = { value: null }
        continue
      }
      if (spec.type === 'number' && (typeof value !== 'number' || !Number.isFinite(value) || value < 0)) {
        warnings.push(`${key} could not be validated as a non-negative amount; enter it manually`)
        if ((effectiveSchema.required as string[]).includes(key) && !missingFields.includes(key)) missingFields.push(key)
        fields[key] = { value: null, confidence: 'low' }
        continue
      }
      if (spec.format === 'date' && (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`)) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value)) {
        warnings.push(`${key} could not be validated as a date; enter it manually`)
        if ((effectiveSchema.required as string[]).includes(key) && !missingFields.includes(key)) missingFields.push(key)
        fields[key] = { value: null, confidence: 'low' }
        continue
      }
      fields[key] = { value, confidence: 'low' }
    }

    // Phase 2 — automatic document detection: classify before extraction.
    // The AI returns a document_type alongside the fields; 'unknown' means
    // the document could not be reliably classified.
    const detectionConfidence = typeof parsed.document_type_confidence === 'string'
      && ['high', 'medium', 'low'].includes(parsed.document_type_confidence)
      ? (parsed.document_type_confidence === 'high' ? 'medium' : parsed.document_type_confidence)
      : 'medium'

    // Amount key follows the DETECTED document type, not the requested mode.
    const primaryAmountKey = detectedType === 'expense' || (detectedType === 'unknown' && body.mode === 'expense')
      ? 'total_amount'
      : detectedType === 'utility_bill' || (detectedType === 'unknown' && body.mode === 'utility_bill')
        ? 'total_amount_due'
        : 'amount'
    const currency = typeof detectedFields.currency === 'string' ? detectedFields.currency.trim().toUpperCase() : ''
    if (!['MYR', 'RM', 'MALAYSIAN RINGGIT'].includes(currency) && fields[primaryAmountKey]?.value !== null) {
      fields[primaryAmountKey] = { value: null, confidence: 'low' }
      if (!missingFields.includes(primaryAmountKey)) missingFields.push(primaryAmountKey)
      warnings.push('Currency is missing or not verified as MYR; enter the amount and currency manually.')
    }

    return json(req, {
      success: true,
      mode: body.mode,
      _debug_shape: {
        top_keys: Object.keys(parsed).slice(0, 10),
        dt_typeof: typeof parsed.document_type,
        dt_value: typeof parsed.document_type === 'string' ? parsed.document_type : JSON.stringify(parsed.document_type)?.slice(0, 60),
        nested_keys: detectedType !== 'unknown' && parsed[detectedType] && typeof parsed[detectedType] === 'object'
          ? Object.keys(parsed[detectedType] as Record<string, unknown>).slice(0, 10)
          : null,
      },
      detected_document_type: detectedType,
      detection_confidence: detectionConfidence,
      extraction_status: detectedType === 'unknown' ? 'failed' : missingFields.length === 0 ? 'success' : 'partial',
      fields,
      warnings,
      missing_fields: missingFields,
    })
  } catch (err) {
    // Safe diagnostic: error class only, never tokens or document data.
    console.error('extract-finance-document error', JSON.stringify({
      type: err instanceof Error ? err.name : typeof err,
      message: err instanceof Error ? err.message.slice(0, 200) : 'unknown',
      code: err instanceof Error && ['BODY_TOO_LARGE', 'INVALID_BODY'].includes(err.message) ? err.message : 'UNEXPECTED',
    }))
    return json(req, { success: false, error: { code: 'UNKNOWN', message: 'Scanning failed' } }, 500)
  }
})
