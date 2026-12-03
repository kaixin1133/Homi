import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { Button } from './Button'

export interface ModalProps {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  /** Optional confirm interaction for dialogs. Omit for plain modals. */
  confirmLabel?: string
  confirmVariant?: 'primary' | 'secondary'
  onConfirm?: () => void
  /** Disables the confirm button, e.g. while an action is in progress. */
  confirmLoading?: boolean
}

export function Modal({
  open,
  onClose,
  title,
  children,
  confirmLabel,
  confirmVariant = 'primary',
  onConfirm,
  confirmLoading = false,
}: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    dialogRef.current?.focus()

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
      if (event.key === 'Tab' && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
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
      className="fixed inset-0 z-50 flex items-end justify-center bg-forest/50 p-0 sm:items-center sm:p-6"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="w-full max-w-md rounded-t-card bg-surface shadow-xl outline-none sm:rounded-card"
      >
        <header className="flex items-center justify-between border-b border-forest/10 px-4 py-3">
          <h2 className="text-sm font-semibold text-forest">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="flex size-touch items-center justify-center rounded-control text-forest/60 hover:bg-cream hover:text-forest"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <div className="px-4 py-4 text-sm text-forest/80">{children}</div>
        {(confirmLabel || onConfirm) && (
          <footer className="flex justify-end gap-2 border-t border-forest/10 px-4 py-3">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            {confirmLabel && onConfirm && (
              <Button variant={confirmVariant} onClick={onConfirm} loading={confirmLoading}>
                {confirmLabel}
              </Button>
            )}
          </footer>
        )}
      </div>
    </div>
  )
}
