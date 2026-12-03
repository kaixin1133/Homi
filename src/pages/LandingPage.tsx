import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { Button } from '../components/ui'

/**
 * Public landing page. Marketing content and the authenticated dashboard
 * will be implemented in later modules — this page only establishes the
 * route and brand presentation.
 */
export function LandingPage() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 py-16 text-center">
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="flex size-14 items-center justify-center rounded-card bg-forest text-xl font-bold text-cream">
          h
        </span>
        <span className="text-4xl font-bold text-forest">homi.</span>
      </div>
      <p className="max-w-sm text-base text-forest/70">Make room for better living.</p>
      <div className="flex flex-col gap-3 sm:flex-row">
        <Link to="/login">
          <Button size="lg" className="w-full sm:w-auto">
            Log in <ArrowRight size={18} aria-hidden="true" />
          </Button>
        </Link>
        <Link to="/register">
          <Button size="lg" variant="secondary" className="w-full sm:w-auto">
            Create account
          </Button>
        </Link>
      </div>
    </div>
  )
}
