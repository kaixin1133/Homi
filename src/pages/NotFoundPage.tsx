import { Link } from 'react-router-dom'
import { Button, Card } from '../components/ui'

/** Route-not-found state. */
export function NotFoundPage() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 py-16 text-center">
      <p className="text-5xl font-bold text-forest/20">404</p>
      <div>
        <h1 className="text-xl font-bold text-forest">Page not found</h1>
        <p className="mt-1 text-sm text-forest/60">The page you are looking for does not exist.</p>
      </div>
      <Link to="/">
        <Button variant="secondary">Back to homi.</Button>
      </Link>
    </div>
  )
}

/** Development placeholder for /household/setup. Household creation/joining arrives in Module 01. */
export function HouseholdSetupPage() {
  return (
    <div className="flex flex-1 flex-col justify-center gap-4 py-8">
      <h1 className="text-center text-2xl font-bold text-forest">Set up your household</h1>
      <Card>
        <p className="text-sm text-forest/60">
          Development placeholder — creating or joining a household is not implemented yet. It will
          be implemented in Module 01 (Authentication and Household Management).
        </p>
      </Card>
      <p className="text-center text-sm text-forest/60">
        <Link to="/login" className="font-medium text-forest underline underline-offset-2">
          Back to login
        </Link>
      </p>
    </div>
  )
}
