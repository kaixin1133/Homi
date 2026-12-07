/**
 * Smart Scan Edge Function — Gemini provider tests.
 * Exercises the function source's provider dispatch, Gemini request
 * formatting, response-contract compatibility and error classification via
 * source-level assertions and extracted pure logic (the same regexes the
 * function uses). No network calls, no secrets.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const source = readFileSync('supabase/functions/extract-finance-document/index.ts', 'utf8')

describe('Gemini provider selection (extract-finance-document)', () => {
  it('accepts gemini as a supported provider alongside openai and openrouter', () => {
    expect(source).toMatch(/SUPPORTED_PROVIDERS = new Set\(\['openai', 'openrouter', 'gemini'\]\)/)
  })

  it('reads SCAN_AI_PROVIDER and GEMINI_API_KEY from Deno env (never the frontend)', () => {
    expect(source).toContain("Deno.env.get('SCAN_AI_PROVIDER')")
    expect(source).toContain("Deno.env.get('GEMINI_API_KEY')")
    expect(source).toContain("Deno.env.get('OPENROUTER_API_KEY')")
    expect(source).toContain("Deno.env.get('OPENAI_API_KEY')")
  })

  it('selects the Gemini API key when SCAN_AI_PROVIDER=gemini', () => {
    expect(source).toMatch(/AI_PROVIDER === 'gemini'\s*\n\s*\? geminiKey/)
  })

  it('defaults the model per provider — gemini-3.5-flash-lite for Gemini', () => {
    expect(source).toContain("gemini: 'gemini-3.5-flash-lite'")
    // An explicit SCAN_AI_MODEL still wins.
    expect(source).toMatch(/Deno\.env\.get\('SCAN_AI_MODEL'\) \?\? DEFAULT_MODELS\[AI_PROVIDER\]/)
  })

  it('dispatches Gemini to the official generateContent REST endpoint', () => {
    expect(source).toContain('https://generativelanguage.googleapis.com/v1beta/models/')
    expect(source).toContain(':generateContent')
  })

  it('authenticates Gemini with the x-goog-api-key header (key never in URL or body)', () => {
    expect(source).toContain("'x-goog-api-key': apiKey")
    // The key must not be appended to the endpoint URL.
    expect(source).not.toMatch(/generativelanguage.*\$\{apiKey\}/)
  })
})

describe('Gemini request formatting', () => {
  it('sends the document as inline_data bytes — never a data URL, never text-only', () => {
    expect(source).toContain('inline_data')
    expect(source).toContain('mime_type: geminiMime')
    expect(source).toContain('data: body.file_payload')
    // The Gemini request branch must not use OpenAI image_url/file parts.
    // Slice from the gemini branch marker to the FIRST requestBody build.
    const geminiStart = source.indexOf("if (AI_PROVIDER === 'gemini') {")
    const geminiEnd = source.indexOf("} else {", geminiStart)
    const geminiBranch = source.slice(geminiStart, geminiEnd)
    expect(geminiBranch).not.toContain('image_url')
    expect(geminiBranch).not.toContain("type: 'file'")
  })

  it('supports image (jpeg/png) and PDF MIME types for Gemini', () => {
    expect(source).toMatch(/geminiMime = body\.file_kind === 'pdf'\s*\n\s*\? 'application\/pdf'/)
    expect(source).toContain("? 'image/png' : 'image/jpeg'")
  })

  it('preserves the system instruction and per-mode extraction prompt', () => {
    expect(source).toContain('Malaysian household finance document reader')
    expect(source).toContain('Extract the ${body.mode} fields from this document.')
    expect(source).toContain('document_type_confidence')
  })

  it('requests strict JSON via generationConfig responseMimeType', () => {
    expect(source).toContain("responseMimeType: 'application/json'")
  })
})

describe('Extraction response compatibility (contract preserved)', () => {
  it('parses Gemini candidates[0].content.parts and OpenAI choices[0].message.content', () => {
    expect(source).toContain('candidates')
    expect(source).toContain("aiJson.choices?.[0]?.message?.content")
  })

  it('returns the existing ScanOutcome contract fields', () => {
    for (const field of ['success', 'mode', 'detected_document_type', 'detection_confidence', 'extraction_status', 'fields', 'warnings', 'missing_fields']) {
      expect(source).toContain(field)
    }
  })

  it('keeps the user-confirmation flow: scanning never persists anything', () => {
    // No insert/update/delete against Finance tables in the function.
    expect(source).not.toMatch(/from\('finance_(expenses|utility_bills|payments|budgets)'\)\s*\.\s*(insert|update|delete)/)
    // Only the membership SELECT exists.
    expect(source).toMatch(/from\('household_members'\)/)
  })
})

describe('Error handling (safe, per-failure class)', () => {
  it('maps Gemini error codes to the sanitised provider categories', () => {
    expect(source).toMatch(/api_key_invalid|api_key_not_valid/)
    expect(source).toMatch(/resource_exhausted/)
    expect(source).toMatch(/permission_denied/)
    expect(source).toMatch(/invalid_argument/)
  })

  it('names the correct secret per provider in actionable errors', () => {
    expect(source).toContain("AI_PROVIDER === 'openrouter' ? 'OPENROUTER_API_KEY' : AI_PROVIDER === 'gemini' ? 'GEMINI_API_KEY' : 'OPENAI_API_KEY'")
  })

  it('returns CONFIG_MISSING with provider context when the key is absent', () => {
    expect(source).toContain('CONFIG_MISSING')
    expect(source).toContain('key missing')
  })

  it('never logs keys, tokens, base64 payloads or document contents', () => {
    // All console log calls must be JSON.stringify of whitelisted scalars.
    const logCalls = source.match(/console\.(log|info|error)\([^)]*\)/g) ?? []
    for (const call of logCalls) {
      // Whitelisted diagnostics reference names/booleans/lengths only.
      // The check forbids value-bearing expressions (the key variable, the raw
      // base64 payload, or header objects) inside log calls.
      expect(call).not.toMatch(/authHeader|headers\.|apiKey:|payload: base64|file_payload: body/)
    }
  })
})

// The same pure predicate the function uses for file validation.
const base64Pattern = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/

describe('File payload validation (shared with Gemini path)', () => {
  const decode = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))

  function isValidPayload(b64: string, kind: 'image' | 'pdf'): boolean {
    if (!base64Pattern.test(b64)) return false
    const bytes = decode(b64)
    if (!bytes.byteLength) return false
    if (kind === 'pdf') return new TextDecoder().decode(bytes.slice(0, 5)) === '%PDF-'
    return (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
      || (bytes[0] === 0x89 && new TextDecoder().decode(bytes.slice(1, 4)) === 'PNG')
  }

  const jpegB64 = '/9j/4AAQ' // JPEG magic
  const pngB64 = 'iVBORw0K' // PNG magic (89 50 4E 47)
  const pdfB64 = 'JVBERi0=' // %PDF-

  it('accepts JPEG and PNG images for the Gemini vision path', () => {
    expect(isValidPayload(jpegB64, 'image')).toBe(true)
    expect(isValidPayload(pngB64, 'image')).toBe(true)
  })

  it('accepts PDFs with the %PDF- magic for Gemini inline documents', () => {
    expect(isValidPayload(pdfB64, 'pdf')).toBe(true)
  })

  it('rejects non-base64 payloads, empty files and mismatched kinds', () => {
    expect(isValidPayload('not base64!!!', 'image')).toBe(false)
    expect(isValidPayload('', 'image')).toBe(false)
    expect(isValidPayload(jpegB64, 'pdf')).toBe(false)
  })
})

describe('One-pass all-schemas extraction (bills & payments fix)', () => {
  it('prompt includes ALL three mode schemas so bills/payments can extract', () => {
    expect(source).toContain('const allSchemas = {')
    expect(source).toContain('expense: SCHEMAS.expense.properties')
    expect(source).toContain('utility_bill: SCHEMAS.utility_bill.properties')
    expect(source).toContain('payment: SCHEMAS.payment.properties')
    // Both OpenAI and Gemini prompt branches use it
    expect(source.match(/JSON\.stringify\(allSchemas\)/g)?.length).toBe(2)
  })

  it('validation reads fields from the DETECTED type block (parsed.utility_bill / parsed.payment)', () => {
    expect(source).toContain('parsed[detectedType]')
    // Old expense-only reads are gone
    expect(source).not.toMatch(/const value = parsed\[key\]/)
  })

  it('an old prompt asking for ONLY the requested mode schema is gone', () => {
    expect(source).not.toContain('JSON.stringify(schema.properties)')
  })
})
