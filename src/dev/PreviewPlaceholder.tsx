import { Card } from '../components/ui/Card'

export function PreviewPlaceholder({ feature }: { feature: string }) {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{feature} preview</h1>
      <Card title="Not integrated in this working tree">
        <p className="text-sm text-forest/70">This is a preview placeholder, not a working {feature.toLowerCase()} module. The feature developer can mount their existing page and isolated demo provider in this preview entry.</p>
      </Card>
    </div>
  )
}
