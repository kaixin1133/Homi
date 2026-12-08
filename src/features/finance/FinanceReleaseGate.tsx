import { Card, PageHeader } from '../../components/ui'
import { FinancePage } from './FinancePage'

/** Development acceptance only. Production activation needs a separate review. */
export function FinanceReleaseGate() {
  if (import.meta.env.DEV && import.meta.env.VITE_FINANCE_INTEGRATION_PREVIEW === '1') {
    return <FinancePage />
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Finance" />
      <Card title="Finance is awaiting release validation">
        <p className="text-sm text-forest/70">
          Finance is temporarily unavailable while database compatibility, payment permissions
          and Smart Scan are validated. No Finance data is loaded or changed from this page.
        </p>
      </Card>
    </div>
  )
}
