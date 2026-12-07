import type { DemoIssuePriority, DemoIssueStatus, DemoRequestStatus, DemoStockStatus } from './resource-model'
import { deriveStockStatus } from './resource-model'

/**
 * Framework-free presentation constants shared by the Household preview
 * sections (react-refresh: kept separate from badge components).
 */

export const STOCK_STATUS_META: Record<DemoStockStatus, { label: string; tone: 'neutral' | 'success' | 'warning' | 'danger' | 'info' }> = {
  in_stock: { label: 'In stock', tone: 'success' },
  low: { label: 'Low stock', tone: 'warning' },
  out: { label: 'Out of stock', tone: 'danger' },
}

export const REQUEST_STATUS_META: Record<DemoRequestStatus, { label: string; tone: 'neutral' | 'success' | 'warning' | 'danger' | 'info' }> = {
  pending: { label: 'Pending', tone: 'warning' },
  approved: { label: 'Approved', tone: 'info' },
  borrowed: { label: 'Borrowed', tone: 'warning' },
  fulfilled: { label: 'Fulfilled', tone: 'success' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
  rejected: { label: 'Rejected', tone: 'danger' },
  returned: { label: 'Returned', tone: 'success' },
  lost: { label: 'Lost / not recovered', tone: 'danger' },
}

export const ISSUE_STATUS_META: Record<DemoIssueStatus, { label: string; tone: 'neutral' | 'success' | 'warning' | 'danger' | 'info' }> = {
  open: { label: 'Open', tone: 'info' },
  in_progress: { label: 'In progress', tone: 'warning' },
  resolved: { label: 'Resolved', tone: 'success' },
  closed: { label: 'Closed', tone: 'neutral' },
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
