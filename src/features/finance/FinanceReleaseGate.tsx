import { Card, PageHeader } from '../../components/ui'
import { lazy, Suspense } from 'react'

// Production acceptance is explicitly opted in at build time; dev previews stay isolated.
const FinancePage = import.meta.env.DEV || import.meta.env.VITE_HOMI_RELEASE === '1'
  ? lazy(() => import('./FinancePage').then(module => ({ default: module.FinancePage })))
  : null

/** Build-time release opt-in; the default production build remains gated. */
export function FinanceReleaseGate() {
  if (((import.meta.env.DEV && import.meta.env.VITE_FINANCE_INTEGRATION_PREVIEW === '1') || (import.meta.env.PROD && import.meta.env.VITE_HOMI_RELEASE === '1')) && FinancePage) {
    return <Suspense fallback={<p role="status">Loading Finance acceptance preview.</p>}><FinancePage /></Suspense>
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
