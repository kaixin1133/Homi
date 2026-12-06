import { Link } from 'react-router-dom'
import { ChevronRight, Users } from 'lucide-react'
import { Card, StatusIndicator } from '../components/ui'
import type { HouseholdRole, SharedHouseholdMember } from '../types/database'
import { MANAGE_ACTION, MEMBER_PREVIEW_LIMIT } from './dashboard-config'

interface HouseholdOverviewCardProps {
  householdName: string
  memberCount: number
  role: HouseholdRole | null
  members: SharedHouseholdMember[]
  currentUserId: string
}

/**
 * Household overview on the dashboard: actual active household name,
 * actual member count from the provider's member list, the current
 * user's role and a safe member preview (display names only — never
 * other members' emails).
 */
export function HouseholdOverviewCard({
  householdName,
  memberCount,
  role,
  members,
  currentUserId,
}: HouseholdOverviewCardProps) {
  const preview = members.slice(0, MEMBER_PREVIEW_LIMIT)
  const overflow = memberCount - preview.length

  return (
    <Card
      title={householdName}
      actions={<StatusIndicator tone="info">{role ?? 'member'}</StatusIndicator>}
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2 text-sm text-forest">
          <Users size={16} aria-hidden="true" className="text-sage" />
          <span>
            <span className="font-semibold text-forest">{memberCount}</span>{' '}
            {memberCount === 1 ? 'member' : 'members'}
          </span>
        </div>
        <ul className="flex flex-wrap gap-2">
          {preview.map((member) => (
            <li
              key={member.membershipId}
              className="flex items-center gap-1.5 rounded-full bg-mint px-2.5 py-1 text-xs text-forest"
            >
              <span aria-hidden="true" className="size-1.5 rounded-full bg-sage" />
              <span className="max-w-40 truncate">
                {member.userId === currentUserId ? `${member.fullName} (you)` : member.fullName}
              </span>
            </li>
          ))}
          {overflow > 0 && (
            <li className="flex items-center rounded-full bg-cream px-2.5 py-1 text-xs text-forest/60">
              and {overflow} more
            </li>
          )}
        </ul>
        <Link
          to={MANAGE_ACTION.to}
          className="flex min-h-touch items-center justify-between gap-2 rounded-control border border-sage/40 px-3 py-2 text-sm font-medium text-sage transition-colors hover:bg-mint"
        >
          {MANAGE_ACTION.label}
          <ChevronRight size={16} aria-hidden="true" />
        </Link>
      </div>
    </Card>
  )
}
