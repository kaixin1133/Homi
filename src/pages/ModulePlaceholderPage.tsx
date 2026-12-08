import { Card, EmptyState, PageHeader } from '../components/ui'

/**
 * Placeholder for a protected tab page that is not implemented yet (Home,
 * Chores, Household). Shows a calm, user-facing empty state — no internal
 * development jargon.
 */
export function ModulePlaceholderPage({ module }: { module: string }) {
  return (
    <>
      <PageHeader title={module} />
      <div className="space-y-4">
        <Card>
          <p className="text-sm text-forest/70">
            {module} is coming soon. In the meantime, your household data stays safe and Finance is fully available.
          </p>
        </Card>
        <EmptyState
          title="Nothing here yet"
          description={`This area will fill in as ${module.toLowerCase()} features arrive.`}
        />
      </div>
    </>
  )
}
