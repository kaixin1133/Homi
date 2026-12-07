import { ChoresOverviewPage } from './ChoresOverviewPage'

/**
 * Standalone Chores list page — the same demo-data interface as
 * ChoresOverviewPage, hosted as a separate export for a future dedicated
 * route (requires Developer 01 approval). Reuses the overview page wholesale
 * so both entry points share one state implementation.
 */
export function ChoresListPage() {
  return <ChoresOverviewPage />
}
