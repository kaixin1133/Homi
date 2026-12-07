import { Wallet } from 'lucide-react'

/**
 * Money view for the development preview. The Finance module (Developer 02)
 * is not integrated yet, so this shows a friendly empty state — no invented
 * balances or sample transactions. When Developer 02's module lands, the
 * section names below (Overview / Bills / Expenses / Payments / History) are
 * the user-facing vocabulary; internal Finance naming stays untouched.
 */
export function MoneyView() {
  const sections = [
    { label: 'Overview', note: 'Household spending at a glance' },
    { label: 'Bills', note: 'Utilities, rent and recurring bills' },
    { label: 'Expenses', note: 'Shared purchases and spending records' },
    { label: 'Payments', note: 'Who has paid and who still owes' },
    { label: 'History', note: 'Previous transactions' },
  ]
  return (
    <div className="home-fade space-y-4">
      <div className="home-card home-empty">
        <span className="home-tile home-tile--accent" aria-hidden="true">
          <Wallet size={22} strokeWidth={1.5} />
        </span>
        <p className="home-empty-title">Shared bills are coming soon</p>
        <p className="home-empty-text">
          Keep track of household spending together, all in one place.
        </p>
      </div>
      <ul className="space-y-2">
        {sections.map((section) => (
          <li key={section.label} className="home-card flex items-center justify-between gap-3 px-4 py-3">
            <span className="text-sm text-[var(--home-charcoal)]">{section.label}</span>
            <span className="text-xs text-[var(--home-text-faint)]">{section.note}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
