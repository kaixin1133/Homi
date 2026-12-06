import { Modal } from '../../components/ui'

/**
 * The member operation a confirmation dialog describes. Role words are
 * shown to the user, never sent to the database.
 */
export type MemberAdminOperation =
  | { kind: 'change-role'; membershipId: string; memberName: string; newRole: 'admin' | 'member' }
  | { kind: 'remove'; membershipId: string; memberName: string; isSelf: boolean }
  | {
      kind: 'transfer-ownership'
      householdId: string
      newOwnerUserId: string
      newOwnerName: string
    }

export interface MemberAdminDialogProps {
  operation: MemberAdminOperation
  loading: boolean
  onConfirm: () => void
  onCancel: () => void
}

function describe(operation: MemberAdminOperation): { title: string; body: string } {
  if (operation.kind === 'change-role') {
    return {
      title: 'Change role',
      body: `Make ${operation.memberName} ${operation.newRole === 'admin' ? 'an admin' : 'a member'} of this household? Admins can manage members and invitations.`,
    }
  }
  if (operation.kind === 'remove') {
    return {
      title: operation.isSelf ? 'Leave household' : 'Remove member',
      body: operation.isSelf
        ? 'You will lose access to this household immediately. You can only rejoin with a new invitation.'
        : `${operation.memberName} will be removed from this household immediately. They can only rejoin with a new invitation.`,
    }
  }
  return {
    title: 'Transfer ownership',
    body: `Make ${operation.newOwnerName} the owner of this household? You will become an admin. This affects who can manage the household.`,
  }
}

/**
 * Confirmation dialog for a destructive/authoritative membership
 * operation. Shows the affected member, the operation and its
 * consequences; the modal's confirm button is disabled while the
 * operation is in flight (duplicate-submission prevention).
 */
export function MemberAdminDialog({ operation, loading, onConfirm, onCancel }: MemberAdminDialogProps) {
  const { title, body } = describe(operation)
  return (
    <Modal
      open
      onClose={onCancel}
      title={title}
      confirmLabel={title}
      confirmVariant="primary"
      onConfirm={onConfirm}
      confirmLoading={loading}
    >
      <p>{body}</p>
      <p className="mt-2 text-xs text-forest/60">This action is confirmed with the household database.</p>
    </Modal>
  )
}
