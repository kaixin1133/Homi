/**
 * MUJI interactive primitives (UX redesign).
 * Reusable visual controls shared by the Finance sections: progress bars,
 * comparison bars, number steppers, sliders, stat cards. All styling stays
 * inside the `finance-muji` scope conventions; every control is functional,
 * keyboard accessible, and touch-friendly (min 44px targets).
 */
import type { ReactNode } from 'react'

export interface MujiProgressProps {
  /** 0–100 (values above 100 clamp visually). */
  percent: number
  label: string
  /** Visual tone: within-budget (taupe), warning (sand-dark), over (terracotta). */
  tone?: 'ok' | 'warn' | 'over'
  /** Accessible detail appended to the aria label. */
  detail?: string
}

/** Animated budget/progress indicator with accessible semantics. */
export function MujiProgress({ percent, label, tone = 'ok', detail }: MujiProgressProps) {
  const clamped = Math.max(0, Math.min(100, percent))
  const barColour = tone === 'over' ? '#B87961' : tone === 'warn' ? '#8A7358' : '#A99A88'
  return (
    <div>
      <div
        className="h-2.5 w-full overflow-hidden rounded-full bg-[#D5C6B2]/60"
        role="progressbar"
        aria-valuenow={Math.round(clamped)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`${label}: ${Math.round(percent)}%${detail ? ` — ${detail}` : ''}`}
      >
        <div
          className="muji-status h-full rounded-full transition-[width] duration-300 ease-out"
          style={{ width: `${clamped}%`, backgroundColor: barColour }}
        />
      </div>
    </div>
  )
}

export interface MujiComparisonBarProps {
  label: string
  beforeSen: number
  afterSen: number
  format: (sen: number) => string
}

/** Before-and-after horizontal comparison bar (what-if results). */
export function MujiComparisonBar({ label, beforeSen, afterSen, format }: MujiComparisonBarProps) {
  const max = Math.max(Math.abs(beforeSen), Math.abs(afterSen), 1)
  const beforePct = (Math.abs(beforeSen) / max) * 100
  const afterPct = (Math.abs(afterSen) / max) * 100
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-forest/70">{label}</p>
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <span className="w-14 shrink-0 text-[10px] uppercase tracking-wide text-forest/50">Before</span>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#D5C6B2]/50">
            <div className="h-full rounded-full bg-[#A99A88]" style={{ width: `${beforePct}%` }} />
          </div>
          <span className="w-24 shrink-0 text-right text-xs font-medium">{format(beforeSen)}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-14 shrink-0 text-[10px] uppercase tracking-wide text-[#B87961]">After</span>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#D5C6B2]/50">
            <div className="h-full rounded-full bg-[#B87961] transition-[width] duration-300" style={{ width: `${afterPct}%` }} />
          </div>
          <span className="w-24 shrink-0 text-right text-xs font-semibold text-[#B87961]">{format(afterSen)}</span>
        </div>
      </div>
    </div>
  )
}

export interface MujiStepperProps {
  label: string
  valueSen: number
  onChange: (valueSen: number) => void
  /** Step size in sen (default RM 5). */
  stepSen?: number
  minSen?: number
  maxSen?: number
  format: (sen: number) => string
}

/** Accessible number stepper with −/+ buttons and a range slider. */
export function MujiStepper({ label, valueSen, onChange, stepSen = 500, minSen = 0, maxSen = 2_000_000, format }: MujiStepperProps) {
  const clamp = (v: number) => Math.max(minSen, Math.min(maxSen, v))
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-forest">{label}</span>
        <span className="text-sm font-bold text-[#B87961]">{format(valueSen)}</span>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={`Decrease ${label}`}
          className="min-h-touch w-12 rounded-control border border-[#A99A88]/50 bg-[#E9E1D4] text-lg font-semibold text-forest"
          onClick={() => onChange(clamp(valueSen - stepSen))}
        >
          −
        </button>
        <input
          type="range"
          className="h-touch min-h-touch flex-1 accent-[#B87961]"
          aria-label={label}
          min={minSen}
          max={maxSen}
          step={stepSen}
          value={Math.min(valueSen, maxSen)}
          onChange={(e) => onChange(clamp(Number(e.target.value)))}
        />
        <button
          type="button"
          aria-label={`Increase ${label}`}
          className="min-h-touch w-12 rounded-control border border-[#A99A88]/50 bg-[#E9E1D4] text-lg font-semibold text-forest"
          onClick={() => onChange(clamp(valueSen + stepSen))}
        >
          +
        </button>
      </div>
    </div>
  )
}

export interface MujiChoiceCardProps {
  title: string
  description: string
  example?: string
  selected?: boolean
  onSelect: () => void
}

/** Large selectable scenario/choice card with explanation. */
export function MujiChoiceCard({ title, description, example, selected, onSelect }: MujiChoiceCardProps) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`w-full rounded-card border p-4 text-left transition-colors duration-200 min-h-touch ${
        selected
          ? 'border-[#B87961] bg-[#B87961]/10 shadow-sm'
          : 'border-[#A99A88]/40 bg-[#E9E1D4] hover:bg-[#D5C6B2]/40'
      }`}
    >
      <p className="text-sm font-semibold text-forest">{title}</p>
      <p className="mt-1 text-xs text-forest/70">{description}</p>
      {example && <p className="mt-1.5 text-xs italic text-forest/50">e.g. {example}</p>}
    </button>
  )
}

export interface MujiStatCardProps {
  label: string
  value: string
  hint?: string
  tone?: 'default' | 'warn' | 'over' | 'good'
  onClick?: () => void
  navHint?: string
}

/** Summary stat card; becomes a navigation affordance when onClick is given. */
export function MujiStatCard({ label, value, hint, tone = 'default', onClick, navHint }: MujiStatCardProps) {
  const valueColour =
    tone === 'over' ? 'text-[#B87961]' : tone === 'warn' ? 'text-[#8A7358]' : tone === 'good' ? 'text-[#7C8A6E]' : 'text-forest'
  const inner = (
    <>
      <p className="text-xs font-medium uppercase tracking-wide text-forest/60">{label}</p>
      <p className={`mt-1 text-xl font-bold ${valueColour}`}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-forest/60">{hint}</p>}
      {onClick && navHint && <p className="mt-2 text-xs font-medium text-[#B87961]">{navHint} →</p>}
    </>
  )
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="w-full rounded-card border border-[#A99A88]/40 bg-[#E9E1D4] p-4 text-left transition-colors hover:bg-[#D5C6B2]/50 min-h-touch"
      >
        {inner}
      </button>
    )
  }
  return <div className="rounded-card border border-[#A99A88]/40 bg-[#E9E1D4] p-4">{inner}</div>
}

export interface MujiSectionIntroProps {
  title: string
  subtitle: string
  children?: ReactNode
}

/** Section intro block: purpose-first heading before any controls. */
export function MujiSectionIntro({ title, subtitle, children }: MujiSectionIntroProps) {
  return (
    <div className="muji-fade">
      <h2 className="text-lg font-semibold text-forest">{title}</h2>
      <p className="mt-0.5 text-sm text-forest/60">{subtitle}</p>
      {children}
    </div>
  )
}
