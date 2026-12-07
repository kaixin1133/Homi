import { CHORE_AVATAR_COLORS, CHORE_AVATAR_FALLBACK } from './avatar-colors'

/**
 * Member avatar for the Chores module — a small coloured circle with the
 * member's initial. Colours are fixed per member id (see avatar-colors.ts)
 * so they never vary between renders or screens. The current user gets a
 * subtle ring. Pure presentation: no profile-structure changes.
 */

export interface ChoreAvatarProps {
  memberId: string
  name: string
  /** Renders the subtle ring marking the signed-in member. */
  isCurrentUser?: boolean
  size?: 'sm' | 'md'
}

export function ChoreAvatar({ memberId, name, isCurrentUser = false, size = 'sm' }: ChoreAvatarProps) {
  const colors = CHORE_AVATAR_COLORS[memberId] ?? CHORE_AVATAR_FALLBACK
  const initial = name.trim().charAt(0).toUpperCase() || '?'
  const dimension = size === 'md' ? '2.25rem' : '1.75rem'
  const fontSize = size === 'md' ? '0.875rem' : '0.75rem'
  return (
    <span
      aria-hidden="true"
      className={isCurrentUser ? 'chore-avatar chore-avatar--me' : 'chore-avatar'}
      style={{
        width: dimension,
        height: dimension,
        fontSize,
        backgroundColor: colors.bg,
        color: colors.text,
      }}
    >
      {initial}
    </span>
  )
}
