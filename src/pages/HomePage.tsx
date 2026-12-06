import { Wallet, ListChecks, Users } from 'lucide-react'
import { LoadingIndicator } from '../components/ui'
import { useAuth } from '../auth'
import { useActiveHousehold } from '../household/useActiveHousehold'
import { DashboardGreeting } from '../dashboard/DashboardGreeting'
import { HouseholdOverviewCard } from '../dashboard/HouseholdOverviewCard'
import { DashboardQuickActions } from '../dashboard/DashboardQuickActions'
import { FeatureSummaryCard } from '../dashboard/FeatureSummaryCard'
import {
  MANAGE_ACTION,
  SETUP_ACTION,
  PROFILE_ACTION,
  HOUSEHOLD_TAB_DESCRIPTION,
} from '../dashboard/dashboard-config'
import type { QuickAction } from '../dashboard/dashboard-config'

/**
 * Core-owned Home Dashboard. Every piece of household data comes from
 * the shared Auth/Household providers — nothing is fabricated. The
 * Finance/Chores/Household-resource summary cards show an honest
 * pending-integration state until those modules provide household-scoped
 * summaries (see src/dashboard/feature-summaries.types.ts).
 *
 * Route states (loading/error/empty) are handled by
 * HouseholdRequiredRoute; inside this page the provider is re-checked so
 * a mid-session invalidation can never render stale household data.
 */
export function HomePage() {
  const { currentUser, profile, authLoading, configMissing } = useAuth()
  const { activeHousehold, activeHouseholdId, members, role, status } = useActiveHousehold()

  if (authLoading || status !== 'ready' || !activeHouseholdId || !members || !currentUser) {
    return <LoadingIndicator label="Loading your dashboard…" />
  }

  const isAdmin = role === 'owner' || role === 'admin'
  const memberCount = members.length

  const quickActions: QuickAction[] = [
    { to: '/finance', label: 'Finance', description: 'Expenses and shared costs' },
    { to: '/chores', label: 'Chores', description: 'Household tasks' },
    { to: '/household', label: 'Household', description: HOUSEHOLD_TAB_DESCRIPTION },
    MANAGE_ACTION,
    SETUP_ACTION,
  ]
  if (isAdmin) quickActions.push({ to: '/household/invitations', label: 'Invitations', description: 'Invite a housemate' })
  quickActions.push(PROFILE_ACTION)

  return (
    <div className="space-y-4">
      <DashboardGreeting displayName={profile?.full_name ?? null} householdName={activeHousehold?.name ?? null} />

      <HouseholdOverviewCard
        householdName={activeHousehold?.name || 'Untitled household'}
        memberCount={memberCount}
        role={role}
        members={members}
        currentUserId={currentUser.id}
      />

      <DashboardQuickActions actions={quickActions} />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <FeatureSummaryCard
          title="Finance"
          description="Shared expenses and balances"
          to="/finance"
          icon={Wallet}
          rows={[]}
        />
        <FeatureSummaryCard
          title="Chores"
          description="Tasks and contributions"
          to="/chores"
          icon={ListChecks}
          rows={[]}
        />
        <FeatureSummaryCard
          title="Household"
          description={HOUSEHOLD_TAB_DESCRIPTION}
          to="/household"
          icon={Users}
          rows={[]}
        />
      </div>

      {configMissing && (
        <p role="alert" className="rounded-control bg-red-50 px-3 py-2 text-sm text-red-700">
          Supabase is not configured — household information cannot be loaded. Set VITE_SUPABASE_URL and
          VITE_SUPABASE_ANON_KEY in your .env file.
        </p>
      )}
    </div>
  )
}
