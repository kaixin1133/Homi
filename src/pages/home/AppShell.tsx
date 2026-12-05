import { useState, type ReactNode } from 'react'
import { Home, House, ListChecks, Wallet, type LucideIcon } from 'lucide-react'
import { ChoreAvatar } from '../../components/chores/ui'
import { DEMO_CURRENT_USER_ID } from '../../utils/chores/demo-data'

/**
 * Development-preview app shell (Developer 03): MUJI-styled top bar, mobile
 * bottom navigation and desktop sidebar. This is a preview-owned navigation
 * INSIDE /dev/chores — it does not duplicate or modify the shared production
 * AppLayout/BottomNav/SidebarNav or their routes; the shared preview banner
 * (Developer 01) still frames the preview. When the real household shell is
 * approved for production, this styling should move into the shared layout.
 *
 * Desktop (>=1024px): the brand and current user live in the sidebar (user at
 * the bottom); the slim top bar is hidden because it would duplicate them.
 * Mobile: the top bar (Our home + avatar) and bottom navigation show; the
 * sidebar is display:none.
 */

export type ShellView = 'home' | 'chores' | 'money' | 'house'

interface ShellTab {
  id: ShellView
  label: string
  icon: LucideIcon
}

const SHELL_TABS: ShellTab[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'chores', label: 'Chores', icon: ListChecks },
  { id: 'money', label: 'Money', icon: Wallet },
  { id: 'house', label: 'House', icon: House },
]

export interface AppShellProps {
  /** Display name of the current member (from the existing demo state). */
  userName: string
  /** Renders the content for the active shell view. */
  renderView: (view: ShellView) => ReactNode
}

export function AppShell({ userName, renderView }: AppShellProps) {
  const [view, setView] = useState<ShellView>('home')

  return (
    <div className="homi-app">
      {/* Mobile-only top bar. On desktop this is hidden (display:none in
          home.css) — the brand and user live in the sidebar instead. */}
      {view === 'home' && (
        <header className="homi-topbar">
          <div className="homi-topbar-inner">
            <span className="homi-app-title">Our home</span>
            <span className="home-demo-pill">Demo</span>
            <span className="flex-1" />
            <span aria-label={`Signed in as ${userName}`}>
              <ChoreAvatar memberId={DEMO_CURRENT_USER_ID} name={userName} isCurrentUser size="md" />
            </span>
          </div>
        </header>
      )}

      <nav aria-label="Primary navigation" className="homi-sidebar">
        <span className="homi-sidebar-brand">
          <ChoreAvatar memberId={DEMO_CURRENT_USER_ID} name={userName} size="md" />
          <span className="homi-app-title">Our home</span>
          <span className="home-demo-pill">Demo</span>
        </span>
        {SHELL_TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setView(id)}
            aria-current={view === id ? 'page' : undefined}
            className="text-left"
          >
            <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
            {label}
          </button>
        ))}
        <span className="homi-sidebar-foot">
          <ChoreAvatar memberId={DEMO_CURRENT_USER_ID} name={userName} isCurrentUser />
          <span className="homi-sidebar-foot-name">{userName}</span>
        </span>
      </nav>

      <main className="homi-app-body" data-shell-view={view}>
        {renderView(view)}
      </main>

      <nav aria-label="Primary navigation" className="homi-bottomnav">
        <ul>
          {SHELL_TABS.map(({ id, label, icon: Icon }) => (
            <li key={id} className="flex-1">
              <button
                type="button"
                onClick={() => setView(id)}
                aria-current={view === id ? 'page' : undefined}
                className="w-full"
              >
                <Icon size={20} strokeWidth={view === id ? 2.2 : 1.7} aria-hidden="true" />
                <span>{label}</span>
                <span className="home-nav-dot" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}
