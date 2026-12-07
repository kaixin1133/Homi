/**
 * Production utility-bill management screen (Phase C).
 * Composes the MUJI UI components with persistence services. Same rules as
 * ExpenseSection: payment-derived status is never client-settable, allocation
 * reconciliation is validated before persistence, failures show errors.
 */
import { useMemo, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { EmptyState, LoadingIndicator } from '../../components/ui/Feedback'
import { UtilityBillList, UtilityFilterBar, UtilityOverview } from './ui/UtilityBillViews'
import { UtilityBillForm } from './ui/UtilityBillForm'
import { UtilityBillDetail, DeleteUtilityBillDialog } from './ui/UtilityBillDetail'
import { validateUtilityBillDeletion, type UtilityBill, type UtilityBillStatus, type UtilityType, type CreateUtilityBillInput } from './utilityBills'
import { toDomainBill, type FinanceMember } from './financeAdapters'
import { createUtilityBill, type UtilityBillRow } from './services/billBudgetService'
import { deleteUtilityBill } from './services/updateService'
import { updateUtilityBill } from './services/updateService'
import { formatMYR } from '../../utils/currency'

export interface BillSectionProps {
  householdId: string
  userId: string
  members: FinanceMember[]
  bills: UtilityBillRow[]
  paymentsByBill: Map<string, number>
  onDataChanged: () => void
  onError: (message: string) => void
}

type Screen =
  | { name: 'list' }
  | { name: 'form'; bill?: UtilityBill }
  | { name: 'detail'; bill: UtilityBill }

export function BillSection({ householdId, userId, members, bills, paymentsByBill, onDataChanged, onError }: BillSectionProps) {
  const [screen, setScreen] = useState<Screen>({ name: 'list' })
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<UtilityBill | null>(null)
  const [typeFilter, setTypeFilter] = useState<UtilityType | 'all'>('all')
  const [statusFilter, setStatusFilter] = useState<UtilityBillStatus | 'all'>('all')

  const memberNames = useMemo(
    () => Object.fromEntries(members.map((m) => [m.userId, m.displayName])),
    [members],
  )
  const financeMembers = useMemo(
    () => members.map((m) => ({ userId: m.userId, displayName: m.displayName })),
    [members],
  )
  const domainBills = useMemo(
    () =>
      bills.map((row) => ({
        ...toDomainBill(row, paymentsByBill.get(row.id) ?? 0),
        paidSen: paymentsByBill.get(row.id) ?? 0,
      })),
    [bills, paymentsByBill],
  )

  const filtered = domainBills.filter(
    (bill) => (typeFilter === 'all' || bill.utilityType === typeFilter) && (statusFilter === 'all' || bill.status === statusFilter),
  )

  const handleCreate = async (input: CreateUtilityBillInput) => {
    setSaving(true)
    const result = await createUtilityBill({
      householdId,
      createdBy: userId,
      utilityType: input.utilityType,
      description: input.description,
      totalSen: input.totalSen,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      issueDate: input.issueDate,
      dueDate: input.dueDate ?? null,
      paidByUserId: input.paidByUserId,
      participants: input.participants.map((p) => ({ userId: p.userId })),
      allocations: input.allocation
        ? input.allocation.allocations.map((a) => ({
            userId: a.userId,
            allocatedSen: a.allocatedSen,
            method: input.allocation!.method as 'equal' | 'custom' | 'percentage' | 'weighted' | 'occupancy' | 'hybrid',
          }))
        : [],
    })
    setSaving(false)
    if ('error' in result) {
      onError(result.error.message)
      return
    }
    setNotice('Utility bill saved.')
    setScreen({ name: 'list' })
    onDataChanged()
  }

  const handleUpdate = async (input: CreateUtilityBillInput) => {
    if (screen.name !== 'form' || !screen.bill) return
    setSaving(true)
    const result = await updateUtilityBill({
      householdId,
      billId: screen.bill.id,
      description: input.description,
      totalSen: input.totalSen,
      dueDate: input.dueDate ?? null,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      ...(input.allocation
        ? {
            allocations: input.allocation.allocations.map((a) => ({
              userId: a.userId,
              allocatedSen: a.allocatedSen,
              method: input.allocation!.method as 'equal' | 'custom' | 'percentage' | 'weighted' | 'occupancy' | 'hybrid',
            })),
          }
        : {}),
    })
    setSaving(false)
    if ('error' in result) {
      onError(result.error.message)
      return
    }
    setNotice('Utility bill updated.')
    setScreen({ name: 'list' })
    onDataChanged()
  }

  const deletionGate = deleting ? validateUtilityBillDeletion(deleting) : null

  return (
    <div className="space-y-4">
      {screen.name === 'list' && (
        <>
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Utility bills</h2>
            <Button onClick={() => setScreen({ name: 'form' })}>Add bill</Button>
          </div>
          {notice && (
            <p role="status" className="rounded-control border border-[#A99A88]/40 bg-[#E9E1D4] px-4 py-2.5 text-sm text-forest">
              {notice}
            </p>
          )}
          <UtilityOverview
            bills={domainBills.map(({ paidSen, ...bill }) => ({ ...bill, paidSen } as unknown as UtilityBill))}
          />
          <UtilityFilterBar
            typeFilter={typeFilter}
            statusFilter={statusFilter}
            onTypeFilter={setTypeFilter}
            onStatusFilter={setStatusFilter}
          />
          <UtilityBillList
            bills={filtered.map(({ paidSen, ...bill }) => ({ ...bill, paidSen } as unknown as UtilityBill))}
            memberNames={memberNames}
            onSelect={(bill) => setScreen({ name: 'detail', bill })}
          />
          {filtered.length === 0 && (
            <EmptyState
              title="Nothing here yet"
              description="Add your first utility bill to start smart splitting."
              action={<Button onClick={() => setScreen({ name: 'form' })}>Add bill</Button>}
            />
          )}
        </>
      )}

      {screen.name === 'form' && (
        <div className="space-y-4">
          <UtilityBillForm
            members={financeMembers}
            householdId={householdId}
            currentUserId={userId}
            bill={screen.bill}
            onSubmit={screen.bill ? handleUpdate : handleCreate}
            onCancel={() => setScreen({ name: 'list' })}
          />
          {saving && <LoadingIndicator label="Saving…" />}
        </div>
      )}

      {screen.name === 'detail' && (
        <>
          <UtilityBillDetail
            bill={screen.bill}
            memberNames={memberNames}
            onBack={() => setScreen({ name: 'list' })}
            onEdit={() => setScreen({ name: 'form', bill: screen.bill })}
            onDelete={() => setDeleting(screen.bill)}
          />
          <DeleteUtilityBillDialog
            open={deleting !== null}
            bill={deleting}
            canDelete={deletionGate?.isValid ?? false}
            blockReason={deletionGate?.issues[0]?.message}
            onCancel={() => setDeleting(null)}
            onConfirm={() => {
              if (deleting) {
                void deleteUtilityBill(householdId, deleting.id).then((result) => {
                  if ('error' in result) onError(result.error.message)
                })
              }
              setDeleting(null)
              setScreen({ name: 'list' })
              onDataChanged()
            }}
          />
        </>
      )}

      {bills.length === 0 && screen.name === 'list' && (
        <p className="text-xs text-forest/60">Total outstanding: {formatMYR(0)}</p>
      )}
    </div>
  )
}
