import type { ReactNode } from 'react'
import { StatusIndicator } from '../../components/ui'
import { demoMemberName } from './demoData'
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
  return <StatusIndicator tone={meta.tone} icon={meta.statusIcon}>{meta.label}</StatusIndicator>
}

export function RequestStatusBadge({ status }: { status: keyof typeof REQUEST_STATUS_META }) {
  return <StatusIndicator tone={REQUEST_STATUS_META[status].tone} icon={REQUEST_STATUS_META[status].statusIcon}>{REQUEST_STATUS_META[status].label}</StatusIndicator>
}

export function IssueStatusBadge({ status }: { status: keyof typeof ISSUE_STATUS_META }) {
  return <StatusIndicator tone={ISSUE_STATUS_META[status].tone} icon={ISSUE_STATUS_META[status].statusIcon}>{ISSUE_STATUS_META[status].label}</StatusIndicator>
}

export function IssuePriorityBadge({ priority }: { priority: keyof typeof ISSUE_PRIORITY_META }) {
  const meta = ISSUE_PRIORITY_META[priority]
  return <StatusIndicator tone={meta.tone} icon={priority === 'urgent' || priority === 'high' ? 'warning' : 'dot'}>{meta.label}</StatusIndicator>
}

export function MemberName({ userId, suffix = ' (demo)' }: { userId: string; suffix?: string }) {
  return <>{demoMemberName(userId).replace(' (demo)', suffix)}</>
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p className="text-sm text-forest/70">
      <span className="font-medium text-forest">{label}:</span> {children}
    </p>
  )
}
