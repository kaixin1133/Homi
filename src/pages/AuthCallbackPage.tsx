import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Button, Card, LoadingIndicator } from '../components/ui'
import { useAuth } from '../auth'
import { DEFAULT_AUTHENTICATED_REDIRECT } from '../routes/safeRedirect'

/**
 * Email-confirmation and OAuth callback. The browser client runs the implicit flow with
 * detectSessionInUrl, so the shared Supabase client itself consumes tokens
 * from the URL fragment; this page then waits for the resulting session,
 * reports errors passed as query parameters (Supabase error codes), strips
 * the sensitive fragment/query from the visible URL, and continues into the
 * app. No tokens are read, logged or rendered by this component.
 */
export function AuthCallbackPage() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const { currentUser, authLoading, configMissing } = useAuth()

  // Immediate provider-reported errors (e.g. expired link) arrive as query
  // parameters: ?error=access_denied&error_code=otp_expired&error_description=…
  const [fragmentError] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('error'))
  const providerError = searchParams.get('error') ?? fragmentError
  const providerErrorDescription = searchParams.get('error_description')
  const providerErrorCode = searchParams.get('error_code')
  const googleSignIn = searchParams.get('provider') === 'google'

  // Strip callback params only after auth bootstrap settles: the shared client
  // must consume the implicit-flow fragment first. Replaces history so
  // the sensitive URL cannot reappear via the back button.
  useEffect(() => {
    // Child effects run before AuthProvider's effect creates the shared client.
    // Preserve the callback until SDK bootstrap has consumed it.
    if (authLoading) return
    window.history.replaceState(null, '', window.location.pathname)
  }, [authLoading])

  // All display state is DERIVED from the provider state / query params:
  //  - provider-reported error -> error view
  //  - missing configuration -> error view
  //  - settled session -> success view
  //  - settled no-session (tokens consumed, nothing resulted) -> error view
  const providerExpired =
    providerErrorCode === 'otp_expired' || /expired/i.test(providerErrorDescription ?? '')
  const settled = !authLoading

  let status: 'processing' | 'success' | 'error'
  let message: string
  if (providerError) {
    status = 'error'
    message = googleSignIn ? 'Google sign-in was cancelled or could not be completed. Please try again.' : providerExpired
      ? 'This confirmation link has expired. Request a new one by logging in, or register again.'
      : 'The confirmation link is invalid or has already been used. Try logging in.'
  } else if (configMissing) {
    status = 'error'
    message = 'Supabase is not configured — the confirmation cannot be processed.'
  } else if (!settled || (settled && !currentUser)) {
    status = 'processing'
    message = ''
  } else if (currentUser) {
    status = 'success'
    message = ''
  } else {
    status = 'error'
    message = 'No active session resulted from this link. Try logging in.'
  }

  // Edge case: auth has settled with no session and no provider error — the
  // tokens were consumed but nothing resulted; that is an error, not endless
  // processing. Derived above via settled-no-user only while loading.
  if (settled && !currentUser && !providerError && !configMissing) {
    status = 'error'
    message = 'No active session resulted from this link. Try logging in.'
  }

  if (status === 'processing') {
    return <LoadingIndicator label="Confirming your email…" />
  }

  if (status === 'success') {
    return (
      <div className="flex flex-1 flex-col justify-center gap-6 py-8">
        <div className="text-center">
          <h1 className="text-2xl font-bold text-forest">{googleSignIn ? 'Signed in with Google' : 'Email confirmed'}</h1>
          <p className="mt-1 text-sm text-forest/60">Welcome to homi. — you&apos;re signed in.</p>
        </div>
        <Button size="lg" className="w-full" onClick={() => navigate(DEFAULT_AUTHENTICATED_REDIRECT, { replace: true })}>
          Continue to homi.
        </Button>
      </div>
    )
  }

  return (
    <div className="flex flex-1 flex-col justify-center gap-6 py-8">
      <div className="text-center">
        <h1 className="text-2xl font-bold text-forest">{googleSignIn ? 'Sign-in problem' : 'Confirmation problem'}</h1>
        <p className="mt-1 text-sm text-forest/60">The link could not be used.</p>
      </div>
      <Card>
        <p role="alert" className="text-sm text-forest/80">
          {message}
        </p>
      </Card>
      <div className="flex flex-col gap-2">
        <Link to="/login">
          <Button variant="secondary" className="w-full">
            Go to login
          </Button>
        </Link>
        <Link to="/register">
          <Button variant="secondary" className="w-full">
            Register again
          </Button>
        </Link>
      </div>
    </div>
  )
}
