import { Link } from 'react-router-dom'
import { Button, TextInput } from '../components/ui'

/**
 * Registration page shell. Account creation (Supabase Auth) will be
 * implemented in Module 01 — the form renders but no registration occurs.
 */
export function RegisterPage() {
  return (
    <div className="flex flex-1 flex-col justify-center gap-6 py-8">
      <div className="text-center">
        <h1 className="text-2xl font-bold text-forest">Create your account</h1>
        <p className="mt-1 text-sm text-forest/60">Join or start a homi. household.</p>
      </div>
      <form className="space-y-4" onSubmit={(e) => e.preventDefault()} aria-describedby="auth-notice">
        <TextInput label="Full name" name="name" autoComplete="name" placeholder="Your name" />
        <TextInput label="Email" type="email" name="email" autoComplete="email" placeholder="you@example.edu" />
        <TextInput
          label="Password"
          type="password"
          name="password"
          autoComplete="new-password"
          hint="Minimum 8 characters."
        />
        <Button type="submit" size="lg" className="w-full">
          Create account
        </Button>
      </form>
      <p id="auth-notice" className="rounded-control bg-amber-50 px-3 py-2 text-center text-xs text-amber-800">
        Development placeholder — account creation is not implemented yet.
      </p>
      <p className="text-center text-sm text-forest/60">
        Already have an account?{' '}
        <Link to="/login" className="font-medium text-forest underline underline-offset-2">
          Log in
        </Link>
      </p>
    </div>
  )
}
