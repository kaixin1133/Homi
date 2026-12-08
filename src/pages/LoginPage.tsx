import { HomiLogo } from '../components/HomiLogo'
import { useState, type FormEvent } from 'react'
import { useLocation, useNavigate, Link } from 'react-router-dom'
import { Button, TextInput } from '../components/ui'
import { useAuth } from '../auth'
import { validateEmail } from '../auth/auth.service'
import { safeRedirectTarget } from '../routes/safeRedirect'
import { GoogleSignInButton } from '../auth/GoogleSignInButton'

/**
 * Email/password login backed by the shared auth provider. Successful sign-in
 * navigates to the intended protected route (validated as an internal
 * destination); the household-aware guard then routes membership-less users
 * to household setup — the provider is the single source of household truth.
 */
export function LoginPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const { signIn, error: providerError, configMissing } = useAuth()
  const redirectTo = safeRedirectTarget((location.state as { from?: string } | null)?.from)

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({})
  const [submitting, setSubmitting] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (submitting) return
    setActionError(null)

    const nextErrors: { email?: string; password?: string } = {}
    if (!validateEmail(email)) nextErrors.email = 'Enter a valid email address.'
    if (!password) nextErrors.password = 'Enter your password.'
    setFieldErrors(nextErrors)
    if (nextErrors.email || nextErrors.password) return

    setSubmitting(true)
    const result = await signIn({ email, password })
    setSubmitting(false)
    if (!result.ok) {
      setActionError(result.error?.message ?? 'Sign-in failed. Please try again.')
      return
    }
    navigate(redirectTo, { replace: true })
  }

  return (
    <div className="flex flex-1 flex-col justify-center gap-6 py-8">
      <div className="text-center">
        <HomiLogo className="mx-auto mb-4 h-24 w-auto" />
        <h1 className="text-2xl font-bold text-forest">Welcome back</h1>
        <p className="mt-1 text-sm text-forest/60">Log in to your homi. household.</p>
      </div>
      {configMissing && (
        <p role="alert" className="rounded-control bg-amber-50 px-3 py-2 text-center text-xs text-amber-800">
          Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file — see .env.example.
        </p>
      )}
      <GoogleSignInButton disabled={submitting || configMissing} />
      <div className="flex items-center gap-3 text-xs text-forest/60">
        <span className="h-px flex-1 bg-sage/20" aria-hidden="true" />
        <span>or log in with email</span>
        <span className="h-px flex-1 bg-sage/20" aria-hidden="true" />
      </div>
      <form className="space-y-4" onSubmit={handleSubmit} noValidate>
        <TextInput
          label="Email"
          type="email"
          name="email"
          autoComplete="email"
          placeholder="you@example.edu"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={fieldErrors.email}
          disabled={submitting}
        />
        <TextInput
          label="Password"
          type="password"
          name="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={fieldErrors.password}
          disabled={submitting}
        />
        <Button type="submit" size="lg" className="w-full" loading={submitting}>
          Log in
        </Button>
      </form>
      {(actionError ?? providerError?.message) && (
        <p role="alert" className="rounded-control bg-red-50 px-3 py-2 text-center text-sm text-red-700">
          {actionError ?? providerError?.message}
        </p>
      )}
      <p className="text-center text-sm text-forest/60">
        New to homi.?{' '}
        <Link to="/register" className="font-medium text-forest underline underline-offset-2">
          Create an account
        </Link>
      </p>
    </div>
  )
}
