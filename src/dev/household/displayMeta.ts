import type { DemoIssuePriority, DemoIssueStatus, DemoRequestStatus, DemoStockStatus } from './demoData'
import { deriveStockStatus } from './demoData'

/**
 * Framework-free presentation constants shared by the Household preview
 * sections (react-refresh: kept separate from badge components).
 */

/** Status icon keys for StatusIndicator (icon + text combinations). */
export type StatusIconKey = 'dot' | 'check' | 'warning' | 'danger' | 'info' | 'clock'

const STOCK_STATUS_META: Record<DemoStockStatus, { label: string; tone: 'neutral' | 'success' | 'warning' | 'danger' | 'info'; statusIcon: StatusIconKey }> = {
  in_stock: { label: 'In stock', tone: 'success', statusIcon: 'check' },
  low: { label: 'Low stock', tone: 'warning', statusIcon: 'warning' },
  out: { label: 'Out of stock', tone: 'danger', statusIcon: 'danger' },
}

export const REQUEST_STATUS_META: Record<DemoRequestStatus, { label: string; tone: 'neutral' | 'success' | 'warning' | 'danger' | 'info'; statusIcon: StatusIconKey }> = {
  pending: { label: 'Pending', tone: 'warning', statusIcon: 'clock' },
  approved: { label: 'Approved', tone: 'info', statusIcon: 'check' },
  borrowed: { label: 'Borrowed', tone: 'warning', statusIcon: 'info' },
  fulfilled: { label: 'Fulfilled', tone: 'success', statusIcon: 'check' },
  cancelled: { label: 'Cancelled', tone: 'neutral', statusIcon: 'danger' },
  rejected: { label: 'Rejected', tone: 'danger', statusIcon: 'danger' },
  returned: { label: 'Returned', tone: 'success', statusIcon: 'check' },
}

export const ISSUE_STATUS_META: Record<DemoIssueStatus, { label: string; tone: 'neutral' | 'success' | 'warning' | 'danger' | 'info'; statusIcon: StatusIconKey }> = {
  open: { label: 'Open', tone: 'info', statusIcon: 'info' },
  in_progress: { label: 'In progress', tone: 'warning', statusIcon: 'clock' },
  resolved: { label: 'Resolved', tone: 'success', statusIcon: 'check' },
  closed: { label: 'Closed', tone: 'neutral', statusIcon: 'check' },
}

export const ISSUE_PRIORITY_META: Record<DemoIssuePriority, { label: string; tone: 'neutral' | 'success' | 'warning' | 'danger' | 'info' }> = {
  low: { label: 'Low', tone: 'neutral' },
  medium: { label: 'Medium', tone: 'info' },
  high: { label: 'High', tone: 'warning' },
  urgent: { label: 'Urgent', tone: 'danger' },
}

export function resolveStockStatus(quantity: number, minimumStock: number) {
  return STOCK_STATUS_META[deriveStockStatus(quantity, minimumStock)]
}

export function formatDemoDate(iso: string): string {
  // Preview-only relative formatting; production will use src/utils/datetime.ts.
  const deltaMinutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000)
  if (deltaMinutes < 1) return 'just now'
  if (deltaMinutes < 60) return `${deltaMinutes} min ago`
  const hours = Math.round(deltaMinutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  return `${days} d ago`
}
