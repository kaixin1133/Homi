import type { ReactNode } from 'react'
import { StatusIndicator } from '../../components/ui'
import { useResourceIdentity } from './resource-identity'
import {
  ISSUE_PRIORITY_META,
  ISSUE_STATUS_META,
  REQUEST_STATUS_META,
  resolveStockStatus,
} from './displayMeta'

/**
 * Badge components and tiny presentational helpers for the Household
 * preview sections. Pure display — no data access.
 */

export function StockStatusBadge({ quantity, minimumStock }: { quantity: number; minimumStock: number }) {
  const meta = resolveStockStatus(quantity, minimumStock)
  return <StatusIndicator tone={meta.tone}>{meta.label}</StatusIndicator>
}

export function RequestStatusBadge({ status }: { status: keyof typeof REQUEST_STATUS_META }) {
  return <StatusIndicator tone={REQUEST_STATUS_META[status].tone}>{REQUEST_STATUS_META[status].label}</StatusIndicator>
}

export function IssueStatusBadge({ status }: { status: keyof typeof ISSUE_STATUS_META }) {
  return <StatusIndicator tone={ISSUE_STATUS_META[status].tone}>{ISSUE_STATUS_META[status].label}</StatusIndicator>
}

export function IssuePriorityBadge({ priority }: { priority: keyof typeof ISSUE_PRIORITY_META }) {
  return <StatusIndicator tone={ISSUE_PRIORITY_META[priority].tone}>{ISSUE_PRIORITY_META[priority].label}</StatusIndicator>
}

export function MemberName({ userId, suffix = ' (demo)' }: { userId: string; suffix?: string }) {
  const { memberName } = useResourceIdentity()
  return <>{memberName(userId).replace(' (demo)', suffix)}</>
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p className="text-sm text-forest/70">
      <span className="font-medium text-forest">{label}:</span> {children}
    </p>
  )
}
