import type { UtilityBillRow } from '../services/billBudgetService'

export function AllocationDataWarning({ bills }: { bills: Pick<UtilityBillRow, 'id' | 'description' | 'allocationInputAvailable' | 'allocationSharesComplete' | 'allocations'>[] }) {
  const affected = bills.filter((bill) => bill.allocationInputAvailable === false)
  if (affected.length === 0) return null

  return (
    <div role="status" className="rounded-card border border-amber/50 bg-amber/10 p-3 text-sm text-forest">
      <p className="font-semibold">Some utility bill allocation inputs are unavailable.</p>
      <ul className="mt-1 list-inside list-disc space-y-1">
        {affected.map((bill) => (
          <li key={bill.id}>
            <span className="font-medium">{bill.description}:</span>{' '}
            {bill.allocationSharesComplete === true
              ? 'complete saved per-member amounts are preserved, but the original allocation inputs cannot be reconstructed.'
              : bill.allocations.length > 0
                ? 'saved per-member amounts are incomplete, so this bill is omitted from per-person calculations.'
                : 'no saved per-member amounts are available, so this bill is omitted from per-person calculations.'}
          </li>
        ))}
      </ul>
    </div>
  )
}
