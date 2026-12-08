import type { ReactNode } from 'react'
import { ChevronLeft, type LucideIcon } from 'lucide-react'
import { useNavigate } from 'react-router-dom'

export interface PageHeaderProps {
  title: string
  /** Optional icon rendered before the title (aria-hidden; the title carries the meaning). */
  icon?: LucideIcon
  /** Renders a back button that navigates back in history. */
  back?: boolean
  /** Content rendered right-aligned in the header row. */
  actions?: ReactNode
}

export function PageHeader({ title, icon: Icon, back = false, actions }: PageHeaderProps) {
  const navigate = useNavigate()
  return (
    <header className="flex items-center gap-2 pb-4 pt-2">
      {back && (
        <button
          type="button"
          onClick={() => navigate(-1)}
          aria-label="Go back"
          className="-ml-2 flex size-touch shrink-0 items-center justify-center rounded-control text-forest hover:bg-mint"
        >
          <ChevronLeft size={20} aria-hidden="true" />
        </button>
      )}
      {Icon && <Icon size={22} aria-hidden="true" className="shrink-0 text-forest/70" />}
      <h1 className="min-w-0 flex-1 truncate text-xl font-bold text-forest">{title}</h1>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  )
}
