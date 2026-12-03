import { Card, EmptyState, PageHeader, StatusIndicator } from '../components/ui'

/**
 * Development-only placeholder for a protected tab page (Home, Finance,
 * Chores, Household, Profile). Each of these modules will be implemented
 * in subsequent prompts; this placeholder exists only so the navigation
 * shell is functional and clearly labelled as not-yet-implemented.
 */
export function ModulePlaceholderPage({ module }: { module: string }) {
  return (
    <>
      <PageHeader title={module} />
      <div className="space-y-4">
        <Card>
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-forest">{module} module</p>
              <StatusIndicator tone="warning">Not implemented yet</StatusIndicator>
            </div>
            <p className="text-sm text-forest/60">
              This section is a development placeholder. The {module.toLowerCase()} module will be
              implemented in a later development stage.
            </p>
          </div>
        </Card>
        <EmptyState
          title="Nothing here yet"
          description="Content for this module has not been implemented."
        />
      </div>
    </>
  )
}
