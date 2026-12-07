import type { ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Clock, Info, XCircle } from 'lucide-react'

export type StatusTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info'

export interface StatusIndicatorProps {
  tone: StatusTone
  children: ReactNode
  /** Accessible label for screen readers when the dot alone carries meaning. */
  srLabel?: string
  /**
   * Optional status icon rendered inside the badge (icon + text, per the
   * icon audit task). "dot" (default) keeps the small colour dot for
   * generic badges; semantic keys render a matching status icon.
   */
  icon?: 'dot' | 'check' | 'warning' | 'danger' | 'info' | 'clock'
}

const tones: Record<StatusTone, { dot: string; badge: string }> = {
  neutral: { dot: 'bg-forest/40', badge: 'bg-cream text-forest/70' },
  success: { dot: 'bg-emerald-600', badge: 'bg-emerald-50 text-emerald-800' },
  warning: { dot: 'bg-amber-500', badge: 'bg-amber-50 text-amber-800' },
  danger: { dot: 'bg-red-600', badge: 'bg-red-50 text-red-800' },
  info: { dot: 'bg-sage', badge: 'bg-mint text-forest' },
}

const statusIcons: Record<NonNullable<StatusIndicatorProps['icon']>, { glyph: ReactNode; className: string }> = {
  dot: { glyph: null, className: '' },
  check: { glyph: <CheckCircle2 size={12} aria-hidden="true" />, className: '' },
  warning: { glyph: <AlertTriangle size={12} aria-hidden="true" />, className: '' },
  danger: { glyph: <XCircle size={12} aria-hidden="true" />, className: '' },
  info: { glyph: <Info size={12} aria-hidden="true" />, className: '' },
  clock: { glyph: <Clock size={12} aria-hidden="true" />, className: '' },
}

export function StatusIndicator({ tone, children, srLabel, icon = 'dot' }: StatusIndicatorProps) {
  const { dot, badge } = tones[tone]
  const statusIcon = statusIcons[icon]
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${badge}`}
    >
      {icon === 'dot' ? (
        <span aria-hidden="true" className={`size-2 rounded-full ${dot}`} />
      ) : (
        statusIcon.glyph
      )}
      {srLabel && <span className="sr-only">{srLabel}</span>}
      {children}
    </span>
  )
}
