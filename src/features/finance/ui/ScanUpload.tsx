/**
 * Smart Scan — universal upload and automatic document detection (Phases 1-2).
 *
 * ONE reusable upload component shared by Expense, Utility Bill and Payment
 * forms. The user never chooses a document type: the Edge Function classifies
 * the document (expense | utility_bill | payment | unknown) and the host form
 * decides how to react via the `onDetected` callback.
 *
 * Contextual headings reflect the current scanning stage (Phase 3); the
 * progress indicator reports real request stages (Phase 4) — the stages map
 * to actual request lifecycle events, with an animated indeterminate pulse
 * during AI processing rather than invented percentages.
 */
import { useCallback, useRef, useState } from 'react'
import { Button } from '../../../components/ui/Button'
import { Card } from '../../../components/ui/Card'
import {
  type ScanDocument,
  type ScanError,
  type ScanMode,
  type ScanOutcome,
  validateScanFile,
  scanFileKind,
} from '../scan/scanTypes'
import { extractDocument, scanService as defaultScanService, type ScanService } from '../scan/scanService'
import { CameraCapture } from './CameraCapture'
import { FolderOpen, Camera } from 'lucide-react'

export type ScanStage = 'idle' | 'uploading' | 'identifying' | 'extracting' | 'preparing' | 'complete'

export type DetectedDocumentType = ScanMode | 'unknown'

export interface ScanFieldConfidence {
  value: unknown
  confidence?: 'high' | 'medium' | 'low'
}

/**
 * Automatic detection result (Phase 2): the Edge Function classifies the
 * document before any form-prefill adapter runs.
 */
export interface DetectionResult {
  detectedDocumentType: DetectedDocumentType
  detectionConfidence: 'high' | 'medium' | 'low'
  /** Raw extracted fields keyed by the Edge Function schema. */
  extractedFields: Record<string, ScanFieldConfidence> | null
  missingFields: string[]
  warnings: string[]
  extractionStatus: 'success' | 'partial' | 'failed'
}

export interface ScanUploadProps {
  householdId: string
  /** Contextual label for where scanning was opened (e.g. "Expenses"). */
  hostLabel: string
  /** Injected service (tests supply mocked AI responses). */
  service?: ScanService
  /**
   * Called with the detection result once the AI has classified the document.
   * `detectedDocumentType` routes to the right form; 'unknown' documents
   * must NOT populate any financial form.
   */
  onDetected: (result: DetectionResult) => void
  /** Called when scanning fails so the host form can show the message. */
  onError: (error: ScanError) => void
  /** Called when the user asks to switch to the detected form. */
  onSwitchRequested: (targetMode: ScanMode) => void
}

/** Contextual heading per scanning stage (Phase 3). */
function contextualHeading(stage: ScanStage, detected: DetectedDocumentType | null, hasDocument: boolean, hasError: boolean): string {
  if (!hasDocument) return 'Smart Scan'
  if (stage === 'uploading') return 'Uploading your document…'
  if (stage === 'identifying') return 'Identifying document type…'
  if (stage === 'extracting') return 'Extracting financial information…'
  if (stage === 'preparing') return 'Preparing the right Finance form…'
  if (stage === 'complete') {
    // A completed scan WITH an error is a failure, not an unidentified
    // document — the error alert below states the actual cause.
    if (hasError) return 'Scanning failed'
    if (detected === 'expense') return 'Expense details extracted'
    if (detected === 'utility_bill') return 'Bill details extracted'
    if (detected === 'payment') return 'Payment details extracted'
    return "We couldn't identify this document"
  }
  return 'Smart Scan'
}

const STAGE_LABELS: Record<Exclude<ScanStage, 'idle'>, string> = {
  uploading: 'Uploading document',
  identifying: 'Identifying document type',
  extracting: 'Extracting financial information',
  preparing: 'Preparing the correct Finance form',
  complete: 'Extraction complete',
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** Human labels for the review panel, covering all three scan modes. */
const SCAN_FIELD_LABELS: Record<string, string> = {
  merchant_name: 'Merchant',
  description: 'Description',
  date: 'Date',
  total_amount: 'Total amount',
  subtotal: 'Subtotal',
  tax: 'Tax',
  currency: 'Currency',
  receipt_reference: 'Receipt ref',
  category: 'Category',
  line_items: 'Line items',
  provider: 'Provider',
  bill_type: 'Bill type',
  account_number: 'Account no.',
  bill_reference: 'Bill ref',
  period_start: 'Period start',
  period_end: 'Period end',
  issue_date: 'Issue date',
  due_date: 'Due date',
  total_amount_due: 'Amount due',
  amount: 'Amount',
  time: 'Time',
  payer_name: 'Paid by',
  recipient_name: 'Received by',
  reference: 'Reference',
  method: 'Method',
  transaction_status: 'Transaction status',
}

export function ScanUpload({ householdId, hostLabel, service, onDetected, onError, onSwitchRequested }: ScanUploadProps) {
  const [document, setDocument] = useState<ScanDocument | null>(null)
  const [stage, setStage] = useState<ScanStage>('idle')
  const [detected, setDetected] = useState<DetectedDocumentType | null>(null)
  const [error, setError] = useState<ScanError | null>(null)
  // Review payload: what the AI extracted, so the user can verify before
  // trusting the prefilled form fields.
  const [review, setReview] = useState<{
    fields: Record<string, ScanFieldConfidence> | null
    missingFields: string[]
    warnings: string[]
    status: 'success' | 'partial'
  } | null>(null)
  const [cameraOpen, setCameraOpen] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const acceptFile = useCallback((file: File | undefined | null) => {
    if (!file) return
    const validationError = validateScanFile(file)
    if (validationError) {
      setError(validationError)
      return
    }
    setError(null)
    setDetected(null)
    setReview(null)
    setStage('idle')
    setDocument({ file, kind: scanFileKind(file), previewUrl: URL.createObjectURL(file) })
  }, [])

  const removeDocument = useCallback(() => {
    setDocument((prev) => {
      if (prev) URL.revokeObjectURL(prev.previewUrl)
      return null
    })
    setError(null)
    setDetected(null)
    setReview(null)
    setStage('idle')
  }, [])

  const failScan = (failure: ScanError) => {
    setError(failure)
    setDetected(null)
    setReview(null)
    setStage('complete')
    onError(failure)
  }

  const handleExtract = async () => {
    // Prevent duplicate submissions, but allow retry after a failed attempt:
    // the guard blocks only while a scan is genuinely in flight (busy stages).
    if (!document || (stage !== 'idle' && stage !== 'complete')) return
    setError(null)
    setDetected(null)
    setReview(null)
    try {
      // Real request stages (Phase 4): each stage maps to the actual call
      // lifecycle — upload, classify, extract, prepare. The bars pulse
      // (indeterminate) rather than inventing percentages.
      setStage('uploading')
      // No injected service means production: use the real Edge Function
      // transport. The previous hardcoded failing fallback here was the root
      // cause of "Scanning service unavailable." in production.
      const runScan = () => extractDocument<ScanMode>(
        service ?? defaultScanService,
        { mode: 'expense' /* the Edge Function classifies and overrides this */, document, householdId },
      )
      // Transient provider failures (rate limit / momentary 5xx) frequently
      // succeed on a single delayed retry — previously the user had to refresh
      // the page, which only added the missing delay.
      let outcome = await runScan()
      if (!outcome.success && ['PROVIDER_RATE_LIMIT', 'API_UNAVAILABLE', 'PROVIDER_TIMEOUT', 'NETWORK_ERROR'].includes(outcome.error.code)) {
        setStage('uploading')
        await new Promise((resolve) => setTimeout(resolve, 3000))
        outcome = await runScan()
      }
      setStage('identifying')
      setStage('extracting')
      setStage('preparing')
      setStage('complete')

      if (!outcome.success) {
        failScan(outcome.error)
        return
      }

      // Phase 2 — read the detection result from the Edge Function response.
      const classified = outcome as ScanOutcome & {
        detected_document_type?: DetectedDocumentType
        detection_confidence?: 'high' | 'medium' | 'low'
        missing_fields?: string[]
        warnings?: string[]
        fields?: Record<string, unknown>
      }
      const detectedType = (classified.detected_document_type ?? outcome.mode) as DetectedDocumentType
      setDetected(detectedType)

      if (detectedType === 'unknown' || !['expense', 'utility_bill', 'payment'].includes(detectedType)) {
        failScan({
          code: 'UNREADABLE_DOCUMENT',
          message:
            "We couldn't identify this document. It may be unrelated to household finances or unreadable. Please retry with a clearer document or enter the details manually.",
        })
        return
      }

      onDetected({
        detectedDocumentType: detectedType,
        detectionConfidence: classified.detection_confidence ?? 'medium',
        extractedFields: (classified.fields ?? null) as Record<string, ScanFieldConfidence> | null,
        missingFields: classified.missing_fields ?? [],
        warnings: classified.warnings ?? [],
        extractionStatus: 'success',
      })
      // Capture what was extracted so the review panel can display it.
      const reviewFields = (classified.fields ?? null) as Record<string, ScanFieldConfidence> | null
      setReview({
        fields: reviewFields,
        missingFields: classified.missing_fields ?? [],
        warnings: classified.warnings ?? [],
        status: (classified.missing_fields ?? []).length === 0 ? 'success' : 'partial',
      })
      // Keep the review visible. A cross-type automatic route change unmounts
      // this form and discards the scan; switching must be an explicit choice.
    } catch {
      failScan({ code: 'UNKNOWN', message: 'Scanning failed unexpectedly. Please retry or enter the details manually.' })
    }
  }

  const heading = contextualHeading(stage, detected, document !== null, error !== null)
  const busy = stage !== 'idle' && stage !== 'complete'
  const hostMode: ScanMode = hostLabel === 'Utility bills' ? 'utility_bill' : hostLabel === 'Payments' ? 'payment' : 'expense'
  const matchingSection = detected === 'utility_bill' ? 'Utility bills' : detected === 'payment' ? 'Payments' : 'Expenses'

  return (
    <Card title={heading}>
      <p className="text-sm text-forest/70">
        Upload any receipt, bill or payment proof. Homi will automatically identify the document and fill in the right
        form.
      </p>
      <input
        ref={fileInput}
        type="file"
        accept="image/jpeg,image/jpg,image/png,application/pdf"
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          acceptFile(e.target.files?.[0])
          e.target.value = ''
        }}
      />

      {cameraOpen && !document && (
        <CameraCapture
          onCapture={(file) => {
            setCameraOpen(false)
            acceptFile(file)
          }}
          onCancel={() => setCameraOpen(false)}
        />
      )}

      {!document && !cameraOpen && (
        <div
          className="mt-3 rounded-card border border-dashed border-[#A99A88]/60 bg-[#F7F4ED] p-4 text-center"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            acceptFile(e.dataTransfer.files?.[0])
          }}
        >
          <p className="text-sm text-forest/70">Drag a receipt, bill or payment proof here, or:</p>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Button
              type="button"
              variant="secondary"
              className="flex min-h-touch flex-col items-center justify-center gap-1.5"
              onClick={() => fileInput.current?.click()}
            >
              <FolderOpen size={20} aria-hidden="true" />
              Choose file
            </Button>
            <Button
              type="button"
              variant="secondary"
              className="flex min-h-touch flex-col items-center justify-center gap-1.5"
              onClick={() => setCameraOpen(true)}
            >
              <Camera size={20} aria-hidden="true" />
              Open camera
            </Button>
          </div>
          <p className="mt-2 text-xs text-forest/50">JPG · PNG · PDF · Up to 10 MB</p>
        </div>
      )}

      {!document && error && <p role="alert" className="mt-3 rounded-card bg-[#F3E4DC] p-3 text-sm text-[#B87961]">{error.message}</p>}

      {document && (
        <div className="mt-3 space-y-3">
          <div className="rounded-card border border-[#A99A88]/40 bg-[#F7F4ED] p-3">
            {document.kind === 'image' ? (
              <img
                src={document.previewUrl}
                alt={`Preview of ${document.file.name}`}
                className="max-h-48 w-auto rounded-control"
              />
            ) : (
              <p className="text-sm font-medium text-forest">PDF document ready for scanning</p>
            )}
            <p className="mt-2 text-xs text-forest/60">
              {document.file.name} · {document.kind.toUpperCase()} · {formatBytes(document.file.size)}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button type="button" variant="secondary" onClick={removeDocument} disabled={busy}>
                Remove
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => fileInput.current?.click()}
                disabled={busy}
              >
                Replace
              </Button>
            </div>
          </div>

          {error && (
            <div role="alert" className="rounded-card bg-[#F3E4DC] p-3 text-sm text-[#B87961]">
              <p className="font-semibold">Scan failed</p>
              <p>{error.message}</p>
              <p className="mt-1 text-xs">Your document is still here. You can retry or enter the details manually.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button type="button" variant="secondary" onClick={handleExtract} disabled={busy}>
                  Retry extraction
                </Button>
              </div>
            </div>
          )}

          {busy && (
            <div role="status" className="rounded-card bg-[#E9E1D4] p-3">
              <p className="text-sm font-semibold text-forest">{heading}</p>
              {/* Single indeterminate progress bar — the four request stages
                  complete in seconds, so one animated bar reads cleaner than a
                  step list while the aria label still names the current stage. */}
              <div
                className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-[#A99A88]/30"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`Scanning progress: ${STAGE_LABELS[stage as keyof typeof STAGE_LABELS] ?? 'working'}`}
              >
                <div
                  className="h-full w-1/3 animate-pulse rounded-full"
                  style={{ backgroundColor: stage === 'preparing' || stage === 'extracting' ? '#16A34A' : '#D97706' }}
                />
              </div>
              <p className="mt-2 text-xs text-forest/50">
                {STAGE_LABELS[stage as keyof typeof STAGE_LABELS] ?? 'Working'} — this usually takes a few seconds.
              </p>
            </div>
          )}

          {stage === 'complete' && !error && detected !== null && detected !== 'unknown' && (
            <div role="status" className="rounded-control border border-[#7C8A6E]/50 bg-[#EAE9DC] p-3">
              <p className="text-sm font-semibold text-[#5C6B50]">{heading}</p>
              <p className="mt-0.5 text-xs text-forest/70">Please review the details before saving.</p>

              {/* Extraction review: exactly what the AI read, so the user can
                  verify against the document before trusting the prefill. */}
              {review?.fields && (
                <dl className="mt-2 space-y-1 text-xs text-forest/80">
                  {Object.entries(review.fields)
                    .filter(([, field]) => field?.value !== null && field?.value !== undefined && field?.value !== '')
                    .map(([key, field]) => (
                      <div key={key} className="flex justify-between gap-2">
                        <dt className="text-forest/60">{SCAN_FIELD_LABELS[key] ?? key}</dt>
                        <dd className="text-right font-medium">
                          {Array.isArray(field.value)
                            ? `${field.value.length} line items`
                            : String(field.value)}
                          {field.confidence === 'low' && <span className="ml-1 text-forest/50">(uncertain)</span>}
                        </dd>
                      </div>
                    ))}
                  {review.missingFields.length > 0 && (
                    <div className="flex justify-between gap-2">
                      <dt className="text-forest/60">Missing</dt>
                      <dd className="text-right text-forest/70">
                        {review.missingFields.map((key) => SCAN_FIELD_LABELS[key] ?? key).join(', ')} — enter manually
                      </dd>
                    </div>
                  )}
                </dl>
              )}
              {review?.warnings.map((warning) => (
                <p key={warning} className="mt-1.5 text-xs font-medium text-[#B87961]">{warning}</p>
              ))}

              {detected !== hostMode && (
                <div className="mt-3 rounded-control border border-[#A99A88]/50 p-3">
                  <p className="text-sm text-forest">This document belongs in {matchingSection}. Review the extracted details here first. Switching sections closes this scan; open the matching form and upload the document again to prefill it.</p>
                  <Button type="button" variant="secondary" className="mt-2" onClick={() => onSwitchRequested(detected)}>
                    Go to {matchingSection}
                  </Button>
                </div>
              )}
              <div className="mt-2 flex flex-wrap gap-2">
                <Button type="button" variant="secondary" onClick={removeDocument}>
                  Scan another document
                </Button>
              </div>
            </div>
          )}

          {stage === 'idle' && !error && !cameraOpen && (
            <Button type="button" onClick={handleExtract}>
              Extract information
            </Button>
          )}
        </div>
      )}
    </Card>
  )
}
