import { House } from 'lucide-react'

/**
 * House view for the development preview. The Household module (Developer 04)
 * is not integrated yet, so this shows a friendly empty state — no invented
 * household information.
 */
export function HouseView() {
  return (
    <div className="home-fade">
      <div className="home-card home-empty">
        <span className="home-tile" aria-hidden="true">
          <House size={22} strokeWidth={1.5} />
        </span>
        <p className="home-empty-title">House notes are coming soon</p>
        <p className="home-empty-text">Your shared home information will have a place here.</p>
      </div>
    </div>
  )
}
