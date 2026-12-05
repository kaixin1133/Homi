import { useNavigate } from 'react-router-dom'
import { LogOut } from 'lucide-react'
import { Button, Card, PageHeader, StatusIndicator } from '../components/ui'
import { useAuth } from '../auth'
import { formatDate } from '../utils/datetime'

/**
 * Authenticated profile area: shows the signed-in identity from the auth
 * provider (safe public profile + Auth email) and hosts the logout action.
 * The richer profile/settings module arrives in a later development stage.
 */
export function ProfilePage() {
  const { profile, currentUser, signOut } = useAuth()
  const navigate = useNavigate()

  async function handleSignOut() {
    await signOut()
    // The provider reset makes /profile unauthenticated; navigate for an
    // immediate return to the public area instead of waiting for the guard.
    navigate('/login', { replace: true })
  }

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
        <Button variant="secondary" className="w-full" onClick={handleSignOut}>
          <LogOut size={16} aria-hidden="true" />
          Log out
        </Button>
      </div>
    </>
  )
}
