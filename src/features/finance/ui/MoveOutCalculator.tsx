import { useState } from 'react'
import { Button } from '../../../components/ui/Button'
import { Card } from '../../../components/ui/Card'
import { SelectInput, TextInput } from '../../../components/ui/Input'
import { StatusIndicator } from '../../../components/ui/StatusIndicator'
import { formatMYR } from '../../../utils/currency'
import { calculateMoveOutSettlement, moveOutOutcome, validateMoveOutInput, type MoveOutSettlement } from '../moveOut'
import type { MoveOutObligation } from '../moveOut'
import type { Payment } from '../payments'
import { formatExpenseDate } from './display'

export interface MoveOutCalculatorProps {
  members: { userId: string; displayName: string }[]
  householdId: string
  obligations: MoveOutObligation[]
  payments: Payment[]
  memberNames: Record<string, string>
  obligationLabel: (type: 'expense' | 'utility_bill', id: string) => string
}

type Screen =
  | { name: 'select' }
  | { name: 'result'; member: string; date: string; settlement: MoveOutSettlement }

/** Move-out settlement workflow (Part 8): select → calculate → review. */
export function MoveOutCalculator({ members, householdId, obligations, payments, memberNames, obligationLabel }: MoveOutCalculatorProps) {
  const [member, setMember] = useState('')
  const [date, setDate] = useState('')
  const [issues, setIssues] = useState<{ message: string }[]>([])
  const [screen, setScreen] = useState<Screen>({ name: 'select' })

  const handleCalculate = () => {
    const input = { householdId, departingUserId: member, settlementDate: date, obligations, payments }
    const validation = validateMoveOutInput(input)
    if (!validation.isValid) {
      // Filter to issues relevant to the selection (membership/household issues
      // on excluded obligations would be misleading here).
      const relevant = validation.issues.filter(
        (issue) => issue.code !== 'MEMBER_NOT_PARTICIPANT' && issue.code !== 'OBLIGATION_WRONG_HOUSEHOLD',
      )
      const participantIssues = validation.issues.filter((issue) => issue.code === 'MEMBER_NOT_PARTICIPANT')
      setIssues(relevant.length > 0 ? relevant : participantIssues)
      return
    }
    setIssues([])
    const { settlement } = calculateMoveOutSettlement(input)
    setScreen({ name: 'result', member, date, settlement })
  }

  if (screen.name === 'result') {
    const { settlement } = screen
    const outcome = moveOutOutcome(settlement.netSen)
    const nameOf = (userId: string) => memberNames[userId] ?? userId
    return (
      <div className="space-y-4">
        <PageHeaderWithBack onBack={() => setScreen({ name: 'select' })} />
        <Card title="Move-out settlement">
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-forest/60">Departing member</dt>
              <dd className="font-medium">{nameOf(settlement.departingUserId)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-forest/60">Settlement date</dt>
              <dd>{formatExpenseDate(settlement.settlementDate)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-forest/60">Included obligations</dt>
              <dd>{settlement.lines.length}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-forest/60">Total allocated responsibility</dt>
              <dd>{formatMYR(settlement.totalResponsibilitySen)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-forest/60">Payments made by member</dt>
              <dd>{formatMYR(settlement.totalMemberPaidSen)}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-forest/60">Status</dt>
              <dd>
                <StatusIndicator tone="info">Calculated — not finalised</StatusIndicator>
              </dd>
            </div>
          </dl>
        </Card>

        <Card title="Breakdown">
          {settlement.lines.length === 0 ? (
            <p className="text-sm text-forest/60">No obligations include this member before the move-out date.</p>
          ) : (
            <ul className="divide-y divide-forest/10">
              {settlement.lines.map((line) => (
                <li key={`${line.type}:${line.id}`} className="py-2.5 text-sm">
                  <div className="flex justify-between gap-3">
                    <span className="truncate">{obligationLabel(line.type, line.id)}</span>
                    <span className="shrink-0 text-forest/60">
                      {formatMYR(line.memberShareSen)} share · {formatMYR(line.outstandingSen)} outstanding
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Where things stand">
          {outcome.kind === 'owes' && (
            <p className="text-lg font-bold text-red-700">{nameOf(settlement.departingUserId)} owes {formatMYR(outcome.amountSen)}</p>
          )}
          {outcome.kind === 'receives' && (
            <p className="text-lg font-bold text-emerald-700">{nameOf(settlement.departingUserId)} should receive {formatMYR(outcome.amountSen)}</p>
          )}
          {outcome.kind === 'settled' && (
            <p className="text-lg font-bold">All settled — nothing left to exchange.</p>
          )}
          <p className="mt-2 text-xs text-forest/60">
            How this is calculated: allocated shares (F1 allocations when available, otherwise equal shares) minus the
            member's recorded payments, plus amounts other members still owe the member for obligations they advanced.
            This is a financial summary — no payment has been recorded and the household membership is unchanged.
          </p>
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <Card title="Calculate move-out settlement">
        <div className="space-y-4">
          <SelectInput
            label="Departing member"
            value={member}
            onChange={(e) => setMember(e.target.value)}
          >
            <option value="">Select…</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>{m.displayName}</option>
            ))}
          </SelectInput>
          <TextInput
            label="Move-out date"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
          <Button onClick={handleCalculate} disabled={member === '' || date === ''}>
            Calculate settlement
          </Button>
          {issues.length > 0 && (
            <div role="alert" className="rounded-card bg-red-50 p-3 text-sm text-red-800">
              {issues.map((issue, index) => (
                <p key={index}>{issue.message}</p>
              ))}
            </div>
          )}
          <p className="text-xs text-forest/60">
            Obligations incurred after the move-out date are excluded. Bills issued before the move-out date count in
            full (no proration). Nothing is finalised or deleted by calculating.
          </p>
        </div>
      </Card>
    </div>
  )
}

function PageHeaderWithBack({ onBack }: { onBack: () => void }) {
  return (
    <div className="flex items-center justify-between">
      <h1 className="text-xl font-bold">Move-out settlement</h1>
      <Button variant="secondary" onClick={onBack}>Back</Button>
    </div>
  )
}
