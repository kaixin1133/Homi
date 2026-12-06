import { useNavigate, Link } from 'react-router-dom'
import { LogOut, Plus, UserPlus, Settings2 } from 'lucide-react'
import { Button, Card, PageHeader, StatusIndicator, LoadingIndicator } from '../components/ui'
import { useAuth } from '../auth'
import { useActiveHousehold } from '../household/useActiveHousehold'
import { formatDate } from '../utils/datetime'

/**
 * Profile area: the signed-in identity from the auth provider (safe
 * public profile + Auth email — no fabricated personal data) plus the
 * active household context and Core household actions. Account
 * verification reflects the auth user's confirmed-at state. Profile
 * editing, avatars and password changes are NOT part of the current
 * authorised contracts and are deliberately omitted.
 */
export function ProfilePage() {
  const { profile, currentUser, authLoading, signOut } = useAuth()
  const { activeHousehold, memberships, role, status, loading: householdLoading } = useActiveHousehold()
  const navigate = useNavigate()

  async function handleSignOut() {
    await signOut()
    // The provider reset makes /profile unauthenticated; navigate for an
    // immediate return to the public area instead of waiting for the guard.
    navigate('/login', { replace: true })
  }

  if (authLoading) {
    return <LoadingIndicator label="Loading your profile…" />
  }

  const emailVerified = currentUser?.emailConfirmed ?? false
  const isAdmin = role === 'owner' || role === 'admin'
  const householdReady = status === 'ready'

  return (
    <>
      <PageHeader title="Profile" />
      <div className="space-y-4">
        <Card>
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-forest">{profile?.full_name ?? 'homi. user'}</p>
              <StatusIndicator tone="info">Signed in</StatusIndicator>
            </div>
            <dl className="space-y-2 text-sm">
              <div className="flex flex-col gap-0.5">
                <dt className="text-xs font-medium text-forest/60">Email</dt>
                <dd className="text-forest">{currentUser?.email ?? '—'}</dd>
              </div>
              <div className="flex flex-col gap-0.5">
                <dt className="text-xs font-medium text-forest/60">Email verified</dt>
                <dd className="text-forest">{emailVerified ? 'Yes' : 'Not confirmed yet'}</dd>
              </div>
              <div className="flex flex-col gap-0.5">
                <dt className="text-xs font-medium text-forest/60">Member since</dt>
                <dd className="text-forest">
                  {profile?.created_at ? (formatDate(new Date(profile.created_at))) : '—'}
                </dd>
              </div>
            </dl>
            {profile === null && (
              <p className="text-xs text-amber-800">
                Your profile could not be loaded. It may still be initialising — refresh in a moment.
              </p>
            )}
          </div>
        </Card>

        <Card title="Household">
          <div className="flex flex-col gap-3">
            {householdLoading ? (
              <LoadingIndicator label="Loading your household…" />
            ) : householdReady ? (
              <>
                <dl className="space-y-2 text-sm">
                  <div className="flex flex-col gap-0.5">
                    <dt className="text-xs font-medium text-forest/60">Active household</dt>
                    <dd className="text-forest">{activeHousehold?.name || 'Untitled household'}</dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="text-xs font-medium text-forest/60">Your role</dt>
                    <dd className="text-forest">{role ?? '—'}</dd>
                  </div>
                </dl>
                <Link to="/household/manage">
                  <Button variant="secondary" className="w-full">
                    <Settings2 size={16} aria-hidden="true" />
                    Manage household
                  </Button>
                </Link>
              </>
            ) : (
              <p className="text-sm text-forest/60">
                {status === 'empty'
                  ? 'You do not belong to a household yet. Create or join one below to start using homi.'
                  : 'Household information is unavailable right now.'}
              </p>
            )}
            <div className="flex flex-col gap-2 sm:flex-row">
              <Link to="/household/setup" className="flex-1">
                <Button variant="secondary" className="w-full">
                  <Plus size={16} aria-hidden="true" />
                  Create or join household
                </Button>
              </Link>
            </div>
            {memberships.length > 1 && (
              <p className="text-xs text-forest/50">
                You belong to {memberships.length} households — switch from the household switcher at the top of the app.
              </p>
            )}
          </div>
        </Card>

        {isAdmin && householdReady && (
          <Card title="Invitations">
            <div className="flex flex-col gap-2">
              <p className="text-sm text-forest/60">
                Generate or revoke invitation codes for {activeHousehold?.name || 'your household'}.
              </p>
              <Link to="/household/invitations">
                <Button variant="secondary" className="w-full">
                  <UserPlus size={16} aria-hidden="true" />
                  Manage invitations
                </Button>
              </Link>
            </div>
          </Card>
        )}

        <Button variant="secondary" className="w-full" onClick={handleSignOut}>
          <LogOut size={16} aria-hidden="true" />
          Log out
        </Button>
      </div>
    </>
  )
}
