import { Link } from 'react-router-dom'
import { Button } from '../components/ui'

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
