interface DashboardGreetingProps {
  displayName: string | null
  householdName: string | null
}

/**
 * Personalised greeting for the dashboard. Uses only REAL provider
 * data: the auth profile's display name and the validated active
 * household name. When neither is available the fallback is an honest
 * neutral greeting — a user name is never fabricated.
 */
export function DashboardGreeting({ displayName, householdName }: DashboardGreetingProps) {
  return (
    <section className="rounded-card bg-forest px-4 py-5 text-cream">
      <p className="text-xs font-medium uppercase tracking-wide text-cream/70">homi.</p>
      <h2 className="mt-1 text-xl font-bold text-cream">
        {displayName ? `Welcome back, ${displayName}` : 'Welcome to homi.'}
      </h2>
      <p className="mt-1 text-sm text-cream/80">
        {householdName ? `You're in ${householdName}.` : 'Here is your household at a glance.'}
      </p>
    </section>
  )
}
