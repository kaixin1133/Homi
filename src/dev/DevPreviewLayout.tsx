import { NavLink, Outlet } from 'react-router-dom'

export function DevPreviewLayout() {
  return (
    <div className="min-h-dvh bg-cream text-forest" data-dev-preview="HOMI_DEV_PREVIEW_ONLY">
      <header className="border-b border-forest/10 bg-mint">
        <div className="homi-container py-4">
          <p className="text-sm font-bold">Development preview · fictional demo data only</p>
          <p className="mt-1 text-sm">No authentication session. No database connection.</p>
          <nav aria-label="Development previews" className="mt-3 flex flex-wrap gap-2">
            {['', 'finance', 'chores', 'household'].map((feature) => (
              <NavLink key={feature} to={`/dev${feature ? `/${feature}` : ''}`} end
                className={({ isActive }) => `inline-flex min-h-touch items-center rounded-control px-3 text-sm font-medium ${isActive ? 'bg-amber text-forest' : 'bg-surface text-forest'}`}>
                {feature ? feature[0].toUpperCase() + feature.slice(1) : 'Directory'}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>
      <main className="homi-container py-6"><Outlet /></main>
    </div>
  )
}
