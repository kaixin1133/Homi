import type { ReactNode } from 'react'

export type StatusTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info'

export interface StatusIndicatorProps {
  tone: StatusTone
  children: ReactNode
  /** Accessible label for screen readers when the dot alone carries meaning. */
  srLabel?: string
}

const tones: Record<StatusTone, { dot: string; badge: string }> = {
  neutral: { dot: 'bg-forest/40', badge: 'bg-cream text-forest/70' },
  success: { dot: 'bg-emerald-600', badge: 'bg-emerald-50 text-emerald-800' },
  warning: { dot: 'bg-amber-500', badge: 'bg-amber-50 text-amber-800' },
  danger: { dot: 'bg-red-600', badge: 'bg-red-50 text-red-800' },
  info: { dot: 'bg-sage', badge: 'bg-mint text-forest' },
}

export function StatusIndicator({ tone, children, srLabel }: StatusIndicatorProps) {
  const { dot, badge } = tones[tone]
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${badge}`}
    >
      <span aria-hidden="true" className={`size-2 rounded-full ${dot}`} />
      {srLabel && <span className="sr-only">{srLabel}</span>}
      {children}
    </span>
  )
}
