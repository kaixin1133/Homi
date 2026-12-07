import { Info } from 'lucide-react'
import { useAuth } from '../../auth'
import { useActiveHousehold } from '../../household'
import { LoadingIndicator } from '../../components/ui'
import { ChoresOverviewInner } from './ChoresOverviewPage'
import { ChoresPageProvider } from './ChoresPageProvider'
import { useHouseholdChoresState } from './useHouseholdChoresState'
import { isChoresSupabaseAdapterEnabled } from '../../chores/repositorySelection'

/**
 * Production /chores page (Stage 2).
 *
 * Wraps the existing Chores view with the shared auth and active-household
 * context. The route guards already ensure a signed-in user and a validated
 * active household; this page still follows the documented ready-state
 * pattern (SHARED_CONTRACTS.md): the household adapter is mounted only after
 * `status === 'ready'` with a non-null activeHouseholdId (ReadyChores below),
 * and error / invalidated are surfaced as errors with a retry — never
 * treated as an empty household.
 *
 * Production persistence remains session-local. Migrations 00020–00024 are
 * present in the repository but have not been deployed to the hosted project.
 * A development-only opt-in can select the Supabase repository for controlled
 * integration testing after those migrations are deployed and verified.
 */
export function ChoresPage() {
  const { authLoading, configMissing } = useAuth()
  const { status, activeHouseholdId, activeHousehold, role, error, refreshMemberships } = useActiveHousehold()

  if (authLoading || status === 'auth-loading' || status === 'loading' || status === 'household-loading') {
    return <LoadingIndicator label="Preparing your household…" />
  }

  if (configMissing) {
    return <Notice label="Supabase is not configured — chores cannot load until the app is configured." />
  }

  if (status === 'unauthenticated') {
    return <Notice label="Please sign in to see your household chores." />
  }

  if (status === 'error' || status === 'invalidated') {
    return (
      <div role="alert" className="flex flex-col items-center gap-2 py-8 text-center">
        <p className="text-sm font-semibold text-red-700">Could not load your household.</p>
        <p className="max-w-xs text-xs text-forest/60">{error?.message ?? 'Please try again.'}</p>
        <button
          type="button"
          className="min-h-touch rounded-control bg-forest px-4 py-2 text-sm text-cream"
          onClick={() => void refreshMemberships()}
        >
          Retry
        </button>
      </div>
    )
  }

  if (status === 'empty') {
    // HouseholdRequiredRoute normally redirects to /household/setup; this
    // covers the provider transitioning to empty while the page is mounted.
    return <Notice label="Join a household to use chores." />
  }

  if (activeHouseholdId === null) {
    // Defensive: 'ready' without an id must never reach data loading.
    return <LoadingIndicator label="Preparing your household…" />
  }

  // keying on the household id remounts the whole subtree (including the
  // adapter and its overlay state) when the household switches.
  return <ReadyChores key={activeHouseholdId} householdName={activeHousehold?.name ?? null} role={role} />
}

function ReadyChores({ householdName, role }: { householdName: string | null; role: 'owner' | 'admin' | 'member' | null }) {
  // Mounted ONLY when status === 'ready' with a validated household: the
  // adapter never loads data outside a ready context.
  const chores = useHouseholdChoresState()
  return (
    <div className="chores-scope">
      <ChoresPageProvider stateSource={() => chores}>
        <ChoresOverviewInner footer={<HouseholdFooter householdName={householdName} role={role} />} />
      </ChoresPageProvider>
    </div>
  )
}

function HouseholdFooter({ householdName, role }: { householdName: string | null; role: string | null }) {
  return (
    <p className="chore-info-tip mt-4 flex items-center justify-center gap-1.5" data-household={householdName}>
      <span className="text-xs text-[var(--chores-text-faint)]">{householdName ?? 'Your household'}</span>
      {role !== null && (
        <span data-role={role} className="rounded-full bg-[var(--chores-mint)] px-2 py-0.5 text-[10px] text-[var(--chores-green)]">
          {role}
        </span>
      )}
      <button type="button" className="flex min-h-touch items-center text-[var(--chores-taupe)]" aria-label="About chores data">
        <Info size={14} aria-hidden="true" />
      </button>
      <span className="chore-info-tip__bubble" role="tooltip">
        {isChoresSupabaseAdapterEnabled
          ? 'Development-only Supabase adapter selected. Chore persistence works only when migrations 00020–00024 are deployed and the configured Supabase project is reachable.'
          : 'Production Chores remain session-local for now — changes are held in memory and will be lost when you leave or refresh this page.'}
      </span>
    </p>
  )
}

function Notice({ label }: { label: string }) {
  return (
    <div role="status" className="flex items-center justify-center py-16 text-center">
      <p className="max-w-xs text-sm text-forest/60">{label}</p>
    </div>
  )
}
