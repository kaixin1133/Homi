import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button, TextInput, Card } from '../components/ui'
import { useAuth } from '../auth'
import { GoogleSignInButton } from '../auth/GoogleSignInButton'
import { validateEmail, validatePassword } from '../auth/auth.service'

/**
 * Registration backed by Supabase signup. The deployed handle_new_user()
 * trigger creates the profile row server-side (full_name metadata); browser
 * code never inserts profiles. A successful signup without a session means
 * email confirmation is required — no fabricated authenticated state.
 */
export function RegisterPage() {
  const { signUp, configMissing } = useAuth()
  const navigate = useNavigate()

  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState<{
    fullName?: string
    email?: string
    password?: string
    confirmPassword?: string
  }>({})
  const [submitting, setSubmitting] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [awaitingConfirmation, setAwaitingConfirmation] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (submitting) return
    setActionError(null)
    setAwaitingConfirmation(false)

    const nextErrors: typeof fieldErrors = {}
    const trimmedName = fullName.trim()
    if (trimmedName.length < 1 || trimmedName.length > 120) {
      nextErrors.fullName = 'Enter your full name (1–120 characters).'
    }
    if (!validateEmail(email)) nextErrors.email = 'Enter a valid email address.'
    if (!validatePassword(password)) nextErrors.password = 'Password must be at least 8 characters.'
    if (password !== confirmPassword) nextErrors.confirmPassword = 'Passwords do not match.'
    setFieldErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    setSubmitting(true)
    const result = await signUp({ fullName: trimmedName, email, password })
    setSubmitting(false)
    if (!result.ok) {
      setActionError(result.error?.message ?? 'Registration failed. Please try again.')
      return
    }
    if (result.confirmationRequired) {
      // No session exists; never route into protected areas from here.
      setAwaitingConfirmation(true)
    } else {
      // Session established: navigate home; the household-aware guard routes
      // the membership-less new user to household setup.
      navigate('/home', { replace: true })
    }
  }

  if (awaitingConfirmation) {
    return (
      <div className="flex flex-1 flex-col justify-center gap-6 py-8">
        <div className="text-center">
          <h1 className="text-2xl font-bold text-forest">Confirm your email</h1>
          <p className="mt-1 text-sm text-forest/60">One more step before you can sign in.</p>
        </div>
        <Card>
          <div className="space-y-3 text-sm text-forest/80">
            <p>
              We sent a confirmation link to <span className="font-semibold text-forest">{email}</span>.
              Open it in your browser to activate your account.
            </p>
            <p className="text-xs text-forest/60">
              The link must be opened on this device. After confirming, return here and log in.
            </p>
          </div>
        </Card>
        <p className="text-center text-sm text-forest/60">
          Already confirmed?{' '}
          <Link to="/login" className="font-medium text-forest underline underline-offset-2">
            Log in
          </Link>
        </p>
      </div>
    )
  }

  return (
    <div className="flex flex-1 flex-col justify-center gap-6 py-8">
      <div className="text-center">
        <h1 className="text-2xl font-bold text-forest">Create your account</h1>
        <p className="mt-1 text-sm text-forest/60">Join or start a homi. household.</p>
      </div>
      {configMissing && (
        <p role="alert" className="rounded-control bg-amber-50 px-3 py-2 text-center text-xs text-amber-800">
          Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file — see .env.example.
        </p>
      )}
      <GoogleSignInButton disabled={submitting || configMissing} />
      <form className="space-y-4" onSubmit={handleSubmit} noValidate>
        <TextInput
          label="Full name"
          name="name"
          autoComplete="name"
          placeholder="Your name"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          error={fieldErrors.fullName}
          disabled={submitting}
        />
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
          autoComplete="new-password"
          hint="Minimum 8 characters."
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={fieldErrors.password}
          disabled={submitting}
        />
        <TextInput
          label="Confirm password"
          type="password"
          name="confirmPassword"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          error={fieldErrors.confirmPassword}
          disabled={submitting}
        />
        <Button type="submit" size="lg" className="w-full" loading={submitting}>
          Create account
        </Button>
      </form>
      {actionError && (
        <p role="alert" className="rounded-control bg-red-50 px-3 py-2 text-center text-sm text-red-700">
          {actionError}
        </p>
      )}
      <p className="text-center text-sm text-forest/60">
        Already have an account?{' '}
        <Link to="/login" className="font-medium text-forest underline underline-offset-2">
          Log in
        </Link>
      </p>
    </div>
  )
}
