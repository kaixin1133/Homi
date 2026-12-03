import type { ReactNode } from 'react'
import { Loader2, Inbox, AlertCircle } from 'lucide-react'

export function LoadingIndicator({ label = 'Loading…' }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="flex flex-col items-center gap-3 py-8 text-forest/60">
      <Loader2 size={28} aria-hidden="true" className="animate-spin text-sage" />
      <p className="text-sm">{label}</p>
    </div>
  )
}

export interface EmptyStateProps {
  title: string
  description?: string
  /** Optional call to action rendered below the message. */
  action?: ReactNode
}

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-card border border-dashed border-forest/20 bg-surface px-4 py-8 text-center">
      <Inbox size={28} aria-hidden="true" className="text-forest/30" />
      <p className="text-sm font-semibold text-forest">{title}</p>
      {description && <p className="max-w-xs text-xs text-forest/60">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

export interface ErrorStateProps {
  title?: string
  description?: string
  action?: ReactNode
}

export function ErrorState({ title = 'Something went wrong', description, action }: ErrorStateProps) {
  return (
    <div role="alert" className="flex flex-col items-center gap-2 rounded-card border border-red-200 bg-red-50 px-4 py-8 text-center">
      <AlertCircle size={28} aria-hidden="true" className="text-red-600" />
      <p className="text-sm font-semibold text-red-900">{title}</p>
      {description && <p className="max-w-xs text-xs text-red-700">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}
