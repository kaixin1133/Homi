import { useRef, useState } from 'react'
import { Button } from '../components/ui'
import { signInWithGoogle } from './auth.service'
import './google-sign-in.css'

export function GoogleSignInButton({ disabled = false }: { disabled?: boolean }) {
  const pending = useRef(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleClick() {
    if (pending.current) return
    pending.current = true
    setLoading(true)
    setError(null)
    const result = await signInWithGoogle()
    // A successful start redirects; the AuthProvider verifies the resulting session.
    if (!result.ok) {
      pending.current = false
      setLoading(false)
      setError(result.error?.message ?? 'Google sign-in could not start. Please try again.')
    }
  }

  return (
    <div className="space-y-3">
      <Button variant="secondary" size="lg" className="google-sign-in w-full" disabled={disabled} loading={loading} onClick={handleClick}>
        {!loading && <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true" focusable="false" className="shrink-0">
          <path fill="#4285F4" d="M43.61 24.46c0-1.36-.12-2.66-.35-3.92H24v7.42h11a9.4 9.4 0 0 1-4.08 6.17v5h6.6c3.86-3.56 6.09-8.8 6.09-14.67Z" />
          <path fill="#34A853" d="M24 44c5.51 0 10.13-1.83 13.51-4.96l-6.6-5c-1.83 1.23-4.17 1.98-6.91 1.98-5.3 0-9.8-3.58-11.41-8.4H5.78v5.16A20.4 20.4 0 0 0 24 44Z" />
          <path fill="#FBBC05" d="M12.59 27.62A12.2 12.2 0 0 1 12 24c0-1.26.21-2.48.59-3.62v-5.16H5.78A20 20 0 0 0 3.6 24c0 3.23.78 6.28 2.18 8.78l6.81-5.16Z" />
          <path fill="#EA4335" d="M24 11.98c3.01 0 5.7 1.04 7.83 3.06l5.87-5.87A19.7 19.7 0 0 0 24 4a20.4 20.4 0 0 0-18.22 11.22l6.81 5.16c1.61-4.82 6.11-8.4 11.41-8.4Z" />
        </svg>}
        Continue with Google
      </Button>
      {error && <p role="alert" className="text-center text-sm text-red-700">{error}</p>}
    </div>
  )
}
