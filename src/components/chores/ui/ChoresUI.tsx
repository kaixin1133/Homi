import { forwardRef, useEffect, useRef, type ButtonHTMLAttributes, type ReactElement, type ReactNode, type SelectHTMLAttributes, type InputHTMLAttributes } from 'react'
import { ChevronDown, X } from 'lucide-react'

/**
 * Chores-local presentation primitives for the MUJI-inspired redesign.
 *
 * Deliberately Chores-scoped: the shared src/components/ui library and the
 * global design tokens stay untouched. Styling lives in ./chores.css.
 */

export type ChoreButtonVariant = 'primary' | 'quiet' | 'ghost'

export interface ChoreButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ChoreButtonVariant
}

export function ChoreButton({ variant = 'primary', className = '', type = 'button', children, ...rest }: ChoreButtonProps) {
  return (
    <button type={type} className={`chore-btn chore-btn--${variant} ${className}`} {...rest}>
      {children}
    </button>
  )
}

export interface ChorePanelProps {
  /** Optional small uppercase label above the content. */
  label?: ReactNode
  children: ReactNode
  className?: string
  /** Renders on the lighter paper background. */
  paper?: boolean
}

export function ChorePanel({ label, children, className = '', paper = false }: ChorePanelProps) {
  return (
    <section className={`chore-panel ${paper ? 'chore-panel--paper' : ''} ${className}`}>
      {label !== undefined && <p className="chore-panel-title px-4 pt-3.5">{label}</p>}
      <div className="px-4 py-4">{children}</div>
    </section>
  )
}

export type ChoreStatusPill = 'pending' | 'completed' | 'overdue'

export interface ChorePillProps {
  variant: ChoreStatusPill | 'attention' | 'away' | 'you'
  children: ReactNode
}

export function ChorePill({ variant, children }: ChorePillProps) {
  const showDot = variant === 'pending' || variant === 'completed' || variant === 'overdue'
  return (
    <span className={`chore-pill chore-pill--${variant}`}>
      {showDot && <span aria-hidden="true" className="chore-pill-dot" />}
      {children}
    </span>
  )
}

/** Small round points token, e.g. "+8 pts". */
export function ChorePointsChip({ points, earned = false }: { points: number; earned?: boolean }) {
  return (
    <span className={`chore-chip ${earned ? '' : 'chore-chip--quiet'}`}>
      {earned ? '+' : ''}{points} pts
    </span>
  )
}

export interface ChoreSheetProps {
  open: boolean
  onClose: () => void
  /** Plain string becomes the h2; a ReactNode replaces it (same slot). */
  title: ReactNode
  /** Extra classes for the title node when a string title is used. */
  titleClassName?: string
  children: ReactNode
}

/**
 * Mobile-first bottom sheet (centred card from 640px up) with a fade-in
 * overlay, slide-up entrance, Escape/backdrop close, focus trap and body
 * scroll lock — the Chores replacement for the shared Modal so the shared
 * component stays untouched. Unmounts when closed; no exit animation is
 * attempted (keeps closes instant and tests deterministic).
 */
export function ChoreSheet({ open, onClose, title, titleClassName = '', children }: ChoreSheetProps) {
  const sheetRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    sheetRef.current?.focus()

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
      if (event.key === 'Tab' && sheetRef.current) {
        const focusables = sheetRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        )
        if (focusables.length === 0) return
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }

    document.addEventListener('keydown', onKeyDown)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = ''
      previous?.focus()
    }
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="chore-sheet-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
        tabIndex={-1}
        className="chore-sheet outline-none"
      >
        <header className="flex items-center justify-between border-b border-[var(--chores-hairline)] px-4 py-3">
          <h2 className={`text-base font-medium text-[var(--chores-charcoal)] ${titleClassName}`}>{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="flex size-touch items-center justify-center rounded-full text-[var(--chores-text-faint)] transition-colors hover:bg-[var(--chores-sand-tint)] hover:text-[var(--chores-charcoal)]"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <div className="px-4 py-4">{children}</div>
      </div>
    </div>
  )
}

type FieldState = 'default' | 'error'

function fieldClasses(state: FieldState): string {
  return `chore-input ${state === 'error' ? 'chore-input--error' : ''}`
}

export interface ChoreFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'aria-invalid'> {
  label: string
  hint?: string
  error?: string
}

export const ChoreField = forwardRef<HTMLInputElement, ChoreFieldProps>(
  ({ label, hint, error, id, ...rest }, ref) => {
  const generatedId = `chore-field-${label}`
  const fieldId = id ?? generatedId
  const errorId = `${fieldId}-error`
  const hintId = `${fieldId}-hint`
  const hasError = Boolean(error)
  return (
    <div>
      <label htmlFor={fieldId} className="mb-1.5 block text-sm font-medium text-[var(--chores-charcoal)]">
        {label}
      </label>
      <input
        ref={ref}
        id={fieldId}
        aria-invalid={hasError || undefined}
        aria-describedby={error ? errorId : hint ? hintId : undefined}
        className={fieldClasses(hasError ? 'error' : 'default')}
        {...rest}
      />
      {hint && !error && (
        <p id={hintId} className="mt-1.5 text-xs text-[var(--chores-text-faint)]">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="mt-1.5 text-xs font-medium text-[var(--chores-error)]">
          {error}
        </p>
      )}
    </div>
  )
},
)

ChoreField.displayName = 'ChoreField'

export interface ChoreSelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'aria-invalid'> {
  label: string
  hint?: string
  error?: string
  children: ReactNode
}

export const ChoreSelect = ({ label, hint, error, id, children, ...rest }: ChoreSelectProps) => {
  const generatedId = `chore-select-${label}`
  const fieldId = id ?? generatedId
  const errorId = `${fieldId}-error`
  const hintId = `${fieldId}-hint`
  const hasError = Boolean(error)
  return (
    <div className="chore-field-wrap">
      <label htmlFor={fieldId} className="mb-1.5 block text-sm font-medium text-[var(--chores-charcoal)]">
        {label}
      </label>
      <div className="chore-select-control">
        <select
          id={fieldId}
          aria-invalid={hasError || undefined}
          aria-describedby={error ? errorId : hint ? hintId : undefined}
          className={`${fieldClasses(hasError ? 'error' : 'default')} chore-select`}
          {...rest}
        >
          {children}
        </select>
        <ChevronDown className="chore-select-icon" size={17} aria-hidden="true" />
      </div>
      {hint && !error && (
        <p id={hintId} className="mt-1.5 text-xs text-[var(--chores-text-faint)]">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="mt-1.5 text-xs font-medium text-[var(--chores-error)]">
          {error}
        </p>
      )}
    </div>
  )
}

export interface ChoreEmptyProps {
  title: string
  description?: string
  /** Small hand-drawn line illustration. */
  art?: 'box' | 'leaf' | 'calendar' | 'sprout'
  action?: ReactNode
}

const ART_PATHS: Record<NonNullable<ChoreEmptyProps['art']>, ReactElement> = {
  box: (
    <svg width="56" height="44" viewBox="0 0 56 44" fill="none" aria-hidden="true">
      <path d="M10 18 28 8l18 10v16L28 44 10 34V18Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M10 18l18 10 18-10M28 28v16" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  ),
  leaf: (
    <svg width="56" height="44" viewBox="0 0 56 44" fill="none" aria-hidden="true">
      <path d="M12 36C12 20 24 8 44 8c0 20-12 28-32 28Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M12 36C20 26 30 18 40 12" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  ),
  calendar: (
    <svg width="56" height="44" viewBox="0 0 56 44" fill="none" aria-hidden="true">
      <rect x="10" y="10" width="36" height="30" rx="3" stroke="currentColor" strokeWidth="1.4" />
      <path d="M10 20h36M20 4v8M36 4v8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="28" cy="29" r="3" className="chore-art-accent" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  ),
  sprout: (
    <svg width="56" height="44" viewBox="0 0 56 44" fill="none" aria-hidden="true">
      <path d="M28 40V22" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M28 22c0-8 6-14 14-14 0 8-6 14-14 14Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M28 28c0-6-4-10-10-10 0 6 4 10 10 10Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  ),
}

export function ChoreEmpty({ title, description, art = 'box', action }: ChoreEmptyProps) {
  return (
    <div className="chores-fade flex flex-col items-center gap-2.5 rounded-xl border border-dashed border-[var(--chores-line)] bg-[var(--chores-sand-tint)] px-4 py-8 text-center">
      <span className="chores-art">{ART_PATHS[art]}</span>
      <p className="text-sm font-medium text-[var(--chores-charcoal)]">{title}</p>
      {description && <p className="max-w-xs text-xs leading-relaxed text-[var(--chores-text-soft)]">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}
