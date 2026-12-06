import { Crown } from 'lucide-react'
import { Button, StatusIndicator } from '../../components/ui'
import type { SharedHouseholdMember } from '../../types/database'
import type { MemberAdminOperation } from './MemberAdminDialog'

export interface MemberRowProps {
  member: SharedHouseholdMember
  isSelf: boolean
  /** True when the current user is owner/admin — UI guidance only. */
  isAdmin: boolean
  /** True when the current user is the owner — UI guidance only. */
  isOwner: boolean
  /** The operation pending confirmation, if this row's action started it. */
  pending: MemberAdminOperation | null
  loading: boolean
  onStart: (operation: MemberAdminOperation) => void
}

/**
 * One household member row in the management member list: display name,
 * role badge and the operations the DEPLOYED CONTRACT permits for the
 * current user's role. Every visible button routes through a
 * confirmation dialog before any RPC call.
 *
 * Contract basis (migration 00007):
 * - change role / remove another member: is_household_admin only.
 * - remove OWN membership: any member (self-leave).
 * - transfer ownership: owner only; target must be an existing member.
 */
export function MemberRow({ member, isSelf, isAdmin, isOwner, pending, loading, onStart }: MemberRowProps) {
  const busy = loading && pending !== null
  const canManageOther = isAdmin && !isSelf
  const canLeave = isSelf && member.role !== 'owner'

  return (
    <li className="flex flex-col gap-2 rounded-control border border-forest/10 bg-surface p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 truncate text-sm font-semibold text-forest">
          {member.fullName}
          {isSelf && <span className="ml-1 text-xs font-normal text-forest/50">(you)</span>}
        </p>
        <StatusIndicator tone={member.role === 'owner' ? 'success' : member.role === 'admin' ? 'info' : 'neutral'}>
          {member.role}
        </StatusIndicator>
        {member.role === 'owner' && (
          <span title="Owner" className="flex size-touch items-center justify-center text-amber-600">
            <Crown size={14} aria-hidden="true" />
          </span>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {isOwner && !isSelf && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() =>
              onStart({
                kind: 'transfer-ownership',
                householdId: member.householdId,
                newOwnerUserId: member.userId,
                newOwnerName: member.fullName,
              })
            }
          >
            Transfer ownership
          </Button>
        )}
        {canManageOther && member.role !== 'owner' && member.role !== 'admin' && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() =>
              onStart({ kind: 'change-role', membershipId: member.membershipId, memberName: member.fullName, newRole: 'admin' })
            }
          >
            Make admin
          </Button>
        )}
        {canManageOther && member.role === 'admin' && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() =>
              onStart({ kind: 'change-role', membershipId: member.membershipId, memberName: member.fullName, newRole: 'member' })
            }
          >
            Make member
          </Button>
        )}
        {canLeave && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() =>
              onStart({ kind: 'remove', membershipId: member.membershipId, memberName: member.fullName, isSelf: true })
            }
          >
            Leave household
          </Button>
        )}
        {canManageOther && member.role !== 'owner' && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() =>
              onStart({ kind: 'remove', membershipId: member.membershipId, memberName: member.fullName, isSelf: false })
            }
          >
            Remove
          </Button>
        )}
      </div>
    </li>
  )
}
