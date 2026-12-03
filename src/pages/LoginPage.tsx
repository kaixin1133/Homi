import { useLocation, Link } from 'react-router-dom'
import { Button, TextInput } from '../components/ui'

/**
 * Login page shell. Authentication logic (Supabase Auth) will be
 * implemented in Module 01 — the form renders but no sign-in occurs.
 */
export function LoginPage() {
  const location = useLocation()
  const redirectTo = (location.state as { from?: string } | null)?.from ?? '/home'

  return (
    <div className="flex flex-1 flex-col justify-center gap-6 py-8">
      <div className="text-center">
        <h1 className="text-2xl font-bold text-forest">Welcome back</h1>
        <p className="mt-1 text-sm text-forest/60">Log in to your homi. household.</p>
      </div>
      <form className="space-y-4" onSubmit={(e) => e.preventDefault()} aria-describedby="auth-notice">
        <TextInput label="Email" type="email" name="email" autoComplete="email" placeholder="you@example.edu" />
        <TextInput label="Password" type="password" name="password" autoComplete="current-password" />
        <Button type="submit" size="lg" className="w-full">
          Log in
        </Button>
      </form>
      <p id="auth-notice" className="rounded-control bg-amber-50 px-3 py-2 text-center text-xs text-amber-800">
        Development placeholder — authentication is not implemented yet. Signing in is not possible.
      </p>
      <p className="text-center text-sm text-forest/60">
        New to homi.?{' '}
        <Link to="/register" className="font-medium text-forest underline underline-offset-2">
          Create an account
        </Link>
      </p>
      <p className="sr-only">Successful login would redirect to {redirectTo}.</p>
    </div>
  )
}
