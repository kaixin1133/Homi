import type { ReactNode } from 'react'

export interface CardProps {
  /** Optional heading rendered at the top of the card. */
  title?: ReactNode
  /** Optional actions rendered in the header row, right-aligned. */
  actions?: ReactNode
  children: ReactNode
  className?: string
}

export function Card({ title, actions, children, className = '' }: CardProps) {
  return (
    <section className={`rounded-card bg-surface border border-forest/10 shadow-sm ${className}`}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 border-b border-forest/10 px-4 py-3">
          {typeof title === 'string' ? (
            <h2 className="text-sm font-semibold text-forest">{title}</h2>
          ) : (
            title
          )}
          {actions}
        </header>
      )}
      <div className="px-4 py-4">{children}</div>
    </section>
  )
}
