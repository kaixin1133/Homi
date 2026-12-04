import { Link } from 'react-router-dom'
import { Card } from '../components/ui/Card'
import { previewFeatures } from './previewFeatures'

export function DevPreviewHome() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Feature preview directory</h1>
      <p className="text-sm text-forest/70">Preview entries are isolated from the production application. Feature implementations must be registered on their owning branches.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {previewFeatures.map(({ path, title, status }) => (
          <Card key={path} title={title}>
            <p className="text-sm text-forest/70">{status}</p>
            <Link to={`/dev/${path}`} className="mt-3 inline-flex min-h-touch items-center font-medium underline underline-offset-2">Open {title.toLowerCase()}</Link>
          </Card>
        ))}
      </div>
    </div>
  )
}
