import type { ObligationSummary } from '../payments'
import { CATEGORY_LABELS, formatMYR, UTILITY_TYPE_LABELS } from './display'

export interface PaymentFormObligation extends ObligationSummary {
  /** Display-only label metadata; IDs remain the persisted obligation IDs. */
  displayName?: string | null
  category?: string | null
  utilityType?: string | null
}

function readableName(value: string | null | undefined, fallback: string): string {
  const name = value?.trim()
  return name || fallback
}

export function formatPaymentObligationLabel(obligation: PaymentFormObligation): string {
  if (obligation.type === 'expense') {
    const category = obligation.category && Object.prototype.hasOwnProperty.call(CATEGORY_LABELS, obligation.category)
      ? CATEGORY_LABELS[obligation.category as keyof typeof CATEGORY_LABELS]
      : 'Category unavailable'
    return `${readableName(obligation.displayName, 'Untitled expense')} (${category}) - ${formatMYR(obligation.totalSen)}`
  }

  const utilityType = obligation.utilityType && Object.prototype.hasOwnProperty.call(UTILITY_TYPE_LABELS, obligation.utilityType)
    ? UTILITY_TYPE_LABELS[obligation.utilityType as keyof typeof UTILITY_TYPE_LABELS]
    : 'Utility type unavailable'
  return `${readableName(obligation.displayName, 'Unnamed utility bill')} (${utilityType}) - ${formatMYR(obligation.totalSen)}`
}
