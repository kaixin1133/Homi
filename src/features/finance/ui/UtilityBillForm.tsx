import { useMemo, useState } from 'react'
import { Button } from '../../../components/ui/Button'
import { Card } from '../../../components/ui/Card'
import { SelectInput, TextInput } from '../../../components/ui/Input'
import {
  calculateBillAllocation,
  UTILITY_TYPES,
  validateCreateUtilityBillInput,
  validateUpdateUtilityBillInput,
  type CreateUtilityBillInput,
  type UtilityBill,
  type UtilityBillParticipant,
  type UtilityBillValidationIssue,
  type UtilityType,
} from '../utilityBills'
import type { AllocationResult } from '../types'
import { formatMYR, parseMYRToSen, todayInMYT } from './display'
import { AllocationBreakdown } from './AllocationBreakdown'
import { UTILITY_TYPE_LABELS } from './display'
import { ScanUpload } from './ScanUpload'
import { parseScanAmountToSen, normaliseScanDate, type ScanOutcome } from '../scan/scanTypes'
import type { ExpenseFormMember } from './ExpenseForm'

export interface UtilityBillFormProps {
  members: ExpenseFormMember[]
  householdId: string
  /** Caller identity retained for existing consumers; payer selection remains explicit. */
  currentUserId?: string
  /** Optional Smart Scan service override for tests/previews. */
  scanService?: unknown
  bill?: UtilityBill
  /** Fired when the scanned document is of ANOTHER type. */
  onScanSwitch?: (target: 'expense' | 'bills' | 'payments') => void
  onSubmit: (input: CreateUtilityBillInput) => void
  onCancel: () => void
}

type SplitMethod = 'equal' | 'custom' | 'percentage' | 'weighted' | 'occupancy' | 'hybrid' | 'none'

interface FormState {
  utilityType: UtilityType
  description: string
  amountText: string
  periodStart: string
  periodEnd: string
  issueDate: string
  dueDate: string
  paidByUserId: string
  participantIds: string[]
  method: SplitMethod
  fixedText: string
  /** Per-userId method inputs, keyed by userId. */
  percentage: Record<string, string>
  weight: Record<string, string>
  occupancyDays: Record<string, string>
  customAmount: Record<string, string>
  variableWeight: Record<string, string>
}

function defaultState(members: ExpenseFormMember[], bill?: UtilityBill): FormState {
  const today = todayInMYT()
  return {
    utilityType: bill?.utilityType ?? 'electricity',
    description: bill?.description ?? '',
    amountText: bill ? (bill.totalSen / 100).toFixed(2) : '',
    periodStart: bill?.periodStart ?? today,
    periodEnd: bill?.periodEnd ?? today,
    issueDate: bill?.issueDate ?? today,
    dueDate: bill?.dueDate ?? '',
    paidByUserId: bill?.paidByUserId ?? members[0]?.userId ?? '',
    participantIds: bill?.participants.map((p) => p.userId) ?? members.map((m) => m.userId),
    method: bill?.allocation?.method ?? 'equal',
    fixedText: '',
    percentage: Object.fromEntries((bill?.participants ?? []).filter((p) => p.percentage !== undefined).map((p) => [p.userId, String(p.percentage)])),
    weight: Object.fromEntries((bill?.participants ?? []).filter((p) => p.weight !== undefined).map((p) => [p.userId, String(p.weight)])),
    occupancyDays: Object.fromEntries((bill?.participants ?? []).filter((p) => p.occupancyDays !== undefined).map((p) => [p.userId, String(p.occupancyDays)])),
    customAmount: Object.fromEntries((bill?.allocation?.allocations ?? []).map((a) => [a.userId, (a.allocatedSen / 100).toFixed(2)])),
    variableWeight: Object.fromEntries((bill?.participants ?? []).filter((p) => p.variableWeight !== undefined).map((p) => [p.userId, String(p.variableWeight)])),
  }
}

/**
 * Create/edit utility bill form (PROJECT_CONTEXT.md Module 04). Live
 * allocation preview runs through the F1 engine; submission is blocked
 * when the allocation cannot be built or fails validation.
 */
type BillScanOutcome = ScanOutcome<'utility_bill'>

export function UtilityBillForm({ members, householdId, bill, scanService, onScanSwitch, onSubmit, onCancel }: UtilityBillFormProps) {
  const [state, setState] = useState<FormState>(() => defaultState(members, bill))
  const [submittedIssues, setSubmittedIssues] = useState<UtilityBillValidationIssue[]>([])

  const totalSen = parseMYRToSen(state.amountText)
  const amountInvalid = state.amountText !== '' && totalSen === null
  const fixedSen = state.method === 'hybrid' ? parseMYRToSen(state.fixedText) : null

  const buildParticipants = (): UtilityBillParticipant[] =>
    state.participantIds.map((userId) => ({
      userId,
      percentage: state.percentage[userId] === undefined ? undefined : Number(state.percentage[userId]),
      weight: state.weight[userId] === undefined ? undefined : Number(state.weight[userId]),
      occupancyDays: state.occupancyDays[userId] === undefined ? undefined : Number(state.occupancyDays[userId]),
      amountSen: state.customAmount[userId] === undefined
        ? undefined
        : (parseMYRToSen(state.customAmount[userId] ?? '') ?? -1),
      variableWeight: state.variableWeight[userId] === undefined ? undefined : Number(state.variableWeight[userId]),
    }))

  const preview: { allocation: AllocationResult | null; error: string | null } = useMemo(() => {
    if (totalSen === null || totalSen < 0 || state.participantIds.length === 0 || state.method === 'none') {
      return { allocation: null, error: null }
    }
    if (state.method === 'hybrid' && fixedSen === null) {
      return { allocation: null, error: null }
    }
    try {
      return {
        allocation: calculateBillAllocation(
          state.method,
          totalSen,
          buildParticipants(),
          state.method === 'hybrid' ? fixedSen! : undefined,
        ),
        error: null,
      }
    } catch (error) {
      return { allocation: null, error: error instanceof Error ? error.message : 'Unable to build the allocation.' }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totalSen, fixedSen, state.method, state.participantIds, state.percentage, state.weight, state.occupancyDays, state.customAmount, state.variableWeight])

  const toggleParticipant = (userId: string) => {
    setState((prev) => {
      const has = prev.participantIds.includes(userId)
      const next = has ? prev.participantIds.filter((id) => id !== userId) : [...prev.participantIds, userId]
      const clear = (record: Record<string, string>) => {
        const copy = { ...record }
        if (!has) delete copy[userId]
        return copy
      }
      return {
        ...prev,
        participantIds: next,
        percentage: clear(prev.percentage),
        weight: clear(prev.weight),
        occupancyDays: clear(prev.occupancyDays),
        customAmount: clear(prev.customAmount),
        variableWeight: clear(prev.variableWeight),
      }
    })
  }

  const methodInputFor = (method: SplitMethod, userId: string, label: string, placeholder: string) => (
    <TextInput
      key={userId}
      label={label}
      type="text"
      inputMode={method === 'occupancy' ? 'numeric' : 'decimal'}
      value={
        method === 'percentage' ? state.percentage[userId] ?? ''
        : method === 'weighted' ? state.weight[userId] ?? ''
        : method === 'occupancy' ? state.occupancyDays[userId] ?? ''
        : method === 'custom' ? state.customAmount[userId] ?? ''
        : state.variableWeight[userId] ?? ''
      }
      onChange={(e) => {
        const value = e.target.value
        setState((prev) => {
          if (method === 'percentage') return { ...prev, percentage: { ...prev.percentage, [userId]: value } }
          if (method === 'weighted') return { ...prev, weight: { ...prev.weight, [userId]: value } }
          if (method === 'occupancy') return { ...prev, occupancyDays: { ...prev.occupancyDays, [userId]: value } }
          if (method === 'custom') return { ...prev, customAmount: { ...prev.customAmount, [userId]: value } }
          return { ...prev, variableWeight: { ...prev.variableWeight, [userId]: value } }
        })
      }}
      placeholder={placeholder}
    />
  )

  // Smart Scan prefill (Part 3): populates provider, type, period, dates and
  // amount. NEVER touches participants, payer, allocation or settlement status.
  // A scanned bill is an obligation — it never creates a payment record.
  const handleBillScanError = (error: { code: string; message: string }) => {
    setSubmittedIssues((prev) => [
      ...prev,
      { code: 'SCAN_ERROR', field: 'scan', message: error.message } as never,
    ])
  }

  const handleBillScanDetected = (result: { detectedDocumentType: string; extractedFields: Record<string, { value: unknown }> | null }) => {
    if (result.detectedDocumentType !== 'utility_bill') return
    const f = result.extractedFields ?? {}
    handleBillScan({
      success: true,
      mode: 'utility_bill',
      fields: {
        provider: { value: (f.provider?.value as string | null) ?? null },
        billType: { value: (f.bill_type?.value as string | null) ?? null },
        accountNumber: { value: (f.account_number?.value as string | null) ?? null },
        billReference: { value: (f.bill_reference?.value as string | null) ?? null },
        periodStart: { value: (f.period_start?.value as string | null) ?? null },
        periodEnd: { value: (f.period_end?.value as string | null) ?? null },
        issueDate: { value: (f.issue_date?.value as string | null) ?? null },
        dueDate: { value: (f.due_date?.value as string | null) ?? null },
        totalAmountSen: { value: (f.total_amount_due?.value as number | null) ?? null },
        currency: { value: (f.currency?.value as string | null) ?? null },
        previousBalanceSen: { value: null },
        currentChargesSen: { value: null },
        taxSen: { value: null },
      } as never,
      warnings: [],
      missingFields: [],
    } as never)
  }

  const handleBillScan = (outcome: BillScanOutcome) => {
    if (!outcome.success) return
    const fields = outcome.fields
    const scanAmount = parseScanAmountToSen(fields.totalAmountSen?.value ?? null)
    const scanPeriodStart = normaliseScanDate(fields.periodStart?.value)
    const scanPeriodEnd = normaliseScanDate(fields.periodEnd?.value)
    const scanIssue = normaliseScanDate(fields.issueDate?.value)
    const scanDue = normaliseScanDate(fields.dueDate?.value)
    const scanProvider = fields.provider?.value ?? ''
    const scanType = fields.billType?.value
    const knownTypes = ['electricity', 'water', 'internet', 'other']
    setState((prev) => ({
      ...prev,
      description: scanProvider || prev.description,
      amountText: scanAmount !== null ? (scanAmount / 100).toFixed(2) : prev.amountText,
      periodStart: scanPeriodStart ?? prev.periodStart,
      periodEnd: scanPeriodEnd ?? prev.periodEnd,
      issueDate: scanIssue ?? prev.issueDate,
      dueDate: scanDue ?? prev.dueDate,
      utilityType:
        scanType && knownTypes.includes(scanType)
          ? (scanType as UtilityType)
          : prev.utilityType,
    }))
  }

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (totalSen === null) {
      setSubmittedIssues([{ code: 'INVALID_TOTAL', field: 'totalSen', message: 'Enter a valid amount in MYR.' }])
      return
    }
    if (state.method !== 'none' && !preview.allocation) {
      setSubmittedIssues([
        { code: 'INVALID_ALLOCATION_INPUT', field: 'allocation', message: preview.error ?? 'Complete the allocation inputs before saving.' },
      ])
      return
    }
    const input: CreateUtilityBillInput = {
      householdId,
      utilityType: state.utilityType,
      description: state.description,
      totalSen,
      periodStart: state.periodStart,
      periodEnd: state.periodEnd,
      issueDate: state.issueDate,
      dueDate: state.dueDate === '' ? null : state.dueDate,
      paidByUserId: state.paidByUserId,
      participants: buildParticipants(),
      allocation: preview.allocation ? { ...preview.allocation, totalSen } : undefined,
    }
    const result = bill ? validateUpdateUtilityBillInput(bill, input) : validateCreateUtilityBillInput(input)
    if (!result.isValid) {
      setSubmittedIssues(result.issues)
      return
    }
    setSubmittedIssues([])
    onSubmit(input)
  }

  const issueFor = (field: string) => submittedIssues.find((issue) => issue.field === field)?.message
  const memberName = (userId: string) => members.find((m) => m.userId === userId)?.displayName ?? userId

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <ScanUpload
        householdId={householdId}
        hostLabel='Utility bills'
        service={scanService as never}
        onDetected={handleBillScanDetected}
        onError={handleBillScanError}
        onSwitchRequested={(target) => onScanSwitch?.(target === 'utility_bill' ? 'bills' : target === 'payment' ? 'payments' : 'expense')}
      />

      <Card title={bill ? 'Edit utility bill' : 'New utility bill'}>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <SelectInput
              label="Utility type"
              value={state.utilityType}
              onChange={(e) => setState((prev) => ({ ...prev, utilityType: e.target.value as UtilityType }))}
              error={issueFor('utilityType')}
            >
              {UTILITY_TYPES.map((type) => (
                <option key={type} value={type}>{UTILITY_TYPE_LABELS[type]}</option>
              ))}
            </SelectInput>
            <TextInput
              label="Amount (RM)"
              type="text"
              inputMode="decimal"
              value={state.amountText}
              onChange={(e) => setState((prev) => ({ ...prev, amountText: e.target.value }))}
              error={amountInvalid ? 'Enter an amount like 123.45.' : issueFor('totalSen')}
              placeholder="0.00"
              required
            />
          </div>
          <TextInput
            label="Description / provider"
            value={state.description}
            onChange={(e) => setState((prev) => ({ ...prev, description: e.target.value }))}
            error={issueFor('description')}
            placeholder="e.g. TNB — December"
            maxLength={120}
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <TextInput
              label="Period start"
              type="date"
              value={state.periodStart}
              onChange={(e) => setState((prev) => ({ ...prev, periodStart: e.target.value }))}
              error={issueFor('periodStart')}
              required
            />
            <TextInput
              label="Period end"
              type="date"
              value={state.periodEnd}
              onChange={(e) => setState((prev) => ({ ...prev, periodEnd: e.target.value }))}
              error={issueFor('periodEnd')}
              required
            />
            <TextInput
              label="Issue date"
              type="date"
              value={state.issueDate}
              onChange={(e) => setState((prev) => ({ ...prev, issueDate: e.target.value }))}
              error={issueFor('issueDate')}
              required
            />
            <TextInput
              label="Due date (optional)"
              type="date"
              value={state.dueDate}
              onChange={(e) => setState((prev) => ({ ...prev, dueDate: e.target.value }))}
              error={issueFor('dueDate')}
            />
          </div>
        </div>
      </Card>

      <Card title="Who was involved">
        <div className="space-y-4">
          <SelectInput
            label="Paid by"
            value={state.paidByUserId}
            onChange={(e) => setState((prev) => ({ ...prev, paidByUserId: e.target.value }))}
            error={issueFor('paidByUserId')}
          >
            {members.map((member) => (
              <option key={member.userId} value={member.userId}>{member.displayName}</option>
            ))}
          </SelectInput>
          <fieldset>
            <legend className="mb-1.5 block text-sm font-medium text-forest">Participants</legend>
            <div className="space-y-2">
              {members.map((member) => (
                <label key={member.userId} className="flex min-h-touch items-center gap-3 text-sm">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-[#183B32]"
                    checked={state.participantIds.includes(member.userId)}
                    onChange={() => toggleParticipant(member.userId)}
                  />
                  {member.displayName}
                </label>
              ))}
            </div>
            {issueFor('participants') && <p className="mt-1 text-xs text-red-600">{issueFor('participants')}</p>}
          </fieldset>
        </div>
      </Card>

      <Card title="How to split">
        <div className="space-y-4">
          <SelectInput
            label="Allocation method"
            value={state.method}
            onChange={(e) => setState((prev) => ({ ...prev, method: e.target.value as SplitMethod }))}
          >
            <option value="equal">Split equally</option>
            <option value="custom">Custom amounts</option>
            <option value="percentage">By percentage</option>
            <option value="weighted">By weight</option>
            <option value="occupancy">By days occupied</option>
            <option value="hybrid">Hybrid (fixed + variable)</option>
            <option value="none">Decide later</option>
          </SelectInput>

          {state.method === 'hybrid' && (
            <TextInput
              label="Fixed portion (RM)"
              type="text"
              inputMode="decimal"
              value={state.fixedText}
              onChange={(e) => setState((prev) => ({ ...prev, fixedText: e.target.value }))}
              placeholder="0.00"
            />
          )}

          {state.method === 'percentage' && (
            <div className="space-y-3">
              {state.participantIds.map((userId) =>
                methodInputFor('percentage', userId, `${memberName(userId)} — percentage (%)`, '33.33'),
              )}
            </div>
          )}
          {state.method === 'weighted' && (
            <div className="space-y-3">
              {state.participantIds.map((userId) =>
                methodInputFor('weighted', userId, `${memberName(userId)} — weight`, '1'),
              )}
            </div>
          )}
          {state.method === 'occupancy' && (
            <div className="space-y-3">
              {state.participantIds.map((userId) =>
                methodInputFor('occupancy', userId, `${memberName(userId)} — days occupied`, '30'),
              )}
            </div>
          )}
          {state.method === 'custom' && (
            <div className="space-y-3">
              {state.participantIds.map((userId) =>
                methodInputFor('custom', userId, `${memberName(userId)} — amount (RM)`, '0.00'),
              )}
            </div>
          )}
          {state.method === 'hybrid' && fixedSen !== null && (
            <div className="space-y-3">
              {state.participantIds.map((userId) =>
                methodInputFor('hybrid', userId, `${memberName(userId)} — variable weight`, '1'),
              )}
            </div>
          )}

          {preview.error && <p className="text-xs text-red-600">{preview.error}</p>}
          {preview.allocation && (
            <AllocationBreakdown
              allocation={preview.allocation}
              memberNames={Object.fromEntries(members.map((m) => [m.userId, m.displayName]))}
            />
          )}
        </div>
      </Card>

      {submittedIssues.length > 0 && (
        <div role="alert" className="rounded-card bg-red-50 p-3 text-sm text-red-800">
          <p className="font-semibold">Please fix the following:</p>
          <ul className="mt-1 list-disc pl-5">
            {submittedIssues.map((issue, index) => (
              <li key={index}>{issue.message}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex gap-3">
        <Button type="submit" className="flex-1">{bill ? 'Save changes' : 'Save bill'}</Button>
        <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>
      </div>
      {totalSen !== null && totalSen >= 0 && (
        <p className="text-center text-xs text-forest/60">Total: {formatMYR(totalSen)}</p>
      )}
    </form>
  )
}
