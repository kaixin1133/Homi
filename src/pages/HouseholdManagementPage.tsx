import { useCallback, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, RefreshCw, UserPlus } from 'lucide-react'
import { Button, Card, PageHeader, StatusIndicator, LoadingIndicator } from '../components/ui'
import { useAuth } from '../auth'
import { useActiveHousehold } from '../household/useActiveHousehold'
import { useHouseholdOperation } from '../household/useHouseholdOperation'
import {
  changeMemberRole,
  removeMember,
  transferOwnership,
  isHouseholdServiceError,
} from '../household'
import { MemberAdminDialog, type MemberAdminOperation } from './member-admin/MemberAdminDialog'
import { MemberRow } from './member-admin/MemberRow'

type MutationOutcome =
  | { kind: 'error'; message: string }
  | { kind: 'refresh-failed'; description: string }
  | null

/**
 * Core-owned household MEMBERSHIP administration. Distinct from the
 * /household tab (Developer 04's household-resource module): this page
 * manages members, roles and ownership of the ACTIVE household only.
 *
 * All mutations run through the two authorised RPCs
 * (manage_household_member / transfer_ownership) behind a confirmation
 * dialog; the provider refreshes memberships, members and the role after
 * each mutation. The RPC/RLS layer remains authoritative — the per-role
 * buttons here are UI guidance only.
 */
export function HouseholdManagementPage() {
  const { currentUser } = useAuth()
  const {
    memberships,
    activeHousehold,
    activeHouseholdId,
    members,
    role,
    status,
    refreshMemberships,
    refreshMembers,
    switchHousehold,
  } = useActiveHousehold()
  const beginOperation = useHouseholdOperation()

  const [pending, setPending] = useState<MemberAdminOperation | null>(null)
  const [mutating, setMutating] = useState(false)
  const [outcome, setOutcome] = useState<MutationOutcome>(null)
  /** After a self-leave, block further mutations on this page. */
  const [selfLeft, setSelfLeft] = useState(false)

  const isAdmin = role === 'owner' || role === 'admin'

  const closeDialog = useCallback(() => {
    if (mutating) return // no mid-flight cancellation of a submitted mutation
    setPending(null)
    setOutcome(null)
  }, [mutating])

  /**
   * Runs the confirmed operation. After RPC SUCCESS the provider refresh
   * distinguishes clean recovery from a failed refresh — a distinct
   * message is shown for the latter and the mutation is never retried.
   */
  const runMutation = useCallback(
    async (operation: MemberAdminOperation): Promise<void> => {
      const current = beginOperation(activeHouseholdId ?? undefined)
      if (mutating || selfLeft || !activeHouseholdId || !current()) return
      if (operation.kind === 'transfer-ownership'
        ? operation.householdId !== activeHouseholdId || !members?.some(m => m.userId === operation.newOwnerUserId)
        : !members?.some(m => m.membershipId === operation.membershipId)) return
      setMutating(true)
      setOutcome(null)
      try {
        if (operation.kind === 'change-role') {
          await changeMemberRole({ membershipId: operation.membershipId, role: operation.newRole })
        } else if (operation.kind === 'remove') {
          await removeMember({ membershipId: operation.membershipId })
        } else {
          await transferOwnership({ householdId: operation.householdId, newOwnerUserId: operation.newOwnerUserId })
        }
      } catch (cause) {
        if (!current()) return
        // Mutation FAILED: show the classified error; the dialog stays open
        // so the consequence is visible. No retry of uncertain destructive
        // mutations — the user can read the error and choose.
        setOutcome({
          kind: 'error',
          message: isHouseholdServiceError(cause) ? cause.message : 'Something went wrong. Please try again.',
        })
        setMutating(false)
        return
      }

      if (!current()) return
      if (operation.kind === 'remove' && operation.isSelf) setSelfLeft(true)

      // Mutation SUCCEEDED. Refresh through the provider: memberships,
      // member list and the caller's own role are revalidated together.
      const refresh = await refreshMemberships()
      if (!current()) return
      // A newer identity/selection owns recovery; do not navigate or publish
      // the old operation's outcome into that scope.
      if (!refresh.ok && refresh.reason === 'superseded') return
      if (!refresh.ok) {
        setOutcome({
          kind: 'refresh-failed',
          description:
            'The change was saved, but we could not confirm the latest household information. Refresh the page to see the current state.',
        })
        setMutating(false)
        setPending(null)
        return
      }
      setMutating(false)
      setPending(null)
      // A failed refresh is reported above; on clean success the provider
      // state drives everything rendered below. If the caller's own
      // membership was lost, the provider reselected (possibly empty →
      // the route guard redirects to setup) — nothing stale renders.
      // Route/provider ownership selects recovery; never navigate using the
      // pre-mutation membership snapshot after a self-removal.
    },
    [mutating, selfLeft, refreshMemberships, beginOperation, activeHouseholdId, members],
  )

  // The route guard handles loading/error/empty; inside AppLayout this page
  // only renders for a validated ready household, but the provider state is
  // re-checked so a mid-session invalidation never renders stale members.
  if (status !== 'ready' || !activeHouseholdId || !members || !currentUser) {
    return <LoadingIndicator label="Loading household management…" />
  }

  const ownMembershipLeft = !members.some((m) => m.userId === currentUser.id)

  return (
    <>
      <PageHeader title="Household management" back />
      <div className="space-y-4">
        <Card>
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-forest">{activeHousehold?.name || 'Untitled household'}</p>
              <StatusIndicator tone="info">{role ?? 'member'}</StatusIndicator>
            </div>
            <dl className="grid grid-cols-2 gap-2 text-sm">
              <div>
                <dt className="text-xs font-medium text-forest/60">Members</dt>
                <dd className="text-forest">{members.length}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-forest/60">Your role</dt>
                <dd className="text-forest">{role ?? '—'}</dd>
              </div>
            </dl>
            <p className="text-xs text-forest/50">
              Manage memberships, roles and ownership. Shared resources live under the Household tab.
            </p>
          </div>
        </Card>

        {selfLeft && !ownMembershipLeft && (
          <Card>
            <p role="status" className="text-sm text-amber-800">
              Your membership removal is being processed. Refresh to see the current state.
            </p>
          </Card>
        )}

        {outcome?.kind === 'error' && (
          <p role="alert" className="rounded-control bg-red-50 px-3 py-2 text-sm text-red-700">{outcome.message}</p>
        )}
        {outcome?.kind === 'refresh-failed' && (
          <p role="status" className="rounded-control bg-amber-50 px-3 py-2 text-sm text-amber-800">
            {outcome.description}
          </p>
        )}

        <Card
          title="Members"
          actions={
            <Button variant="secondary" onClick={() => void refreshMembers()} aria-label="Refresh member list">
              <RefreshCw size={16} aria-hidden="true" />
              Refresh
            </Button>
          }
        >
          <ul className="space-y-3">
            {members.map((member) => (
              <MemberRow
                key={member.membershipId}
                member={member}
                isSelf={member.userId === currentUser.id}
                isAdmin={isAdmin}
                isOwner={role === 'owner'}
                pending={pending}
                loading={mutating}
                onStart={(operation) => {
                  if (mutating || !beginOperation(activeHouseholdId)()) return
                  setOutcome(null)
                  setPending(operation)
                }}
              />
            ))}
          </ul>
        </Card>

        {isAdmin && (
          <Card title="Invitations">
            <div className="flex flex-col gap-2">
              <p className="text-sm text-forest/60">
                Invite a housemate with a code they can redeem on the setup page.
              </p>
              <Link to="/household/invitations">
                <Button variant="secondary" className="w-full">
                  <UserPlus size={16} aria-hidden="true" />
                  Manage invitations
                </Button>
              </Link>
            </div>
          </Card>
        )}

        <Card title="More households">
          <div className="flex flex-col gap-2">
            {memberships.length > 1 && (
              <p className="text-sm text-forest/60">
                Switch households from the switcher at the top of the app, or:
              </p>
            )}
            <div className="flex flex-col gap-2">
              {memberships
                .filter((m) => m.householdId !== activeHouseholdId)
                .map((m) => (
                  <Button
                    key={m.membershipId}
                    variant="secondary"
                    disabled={mutating}
                    onClick={() => {
                      if (beginOperation(activeHouseholdId)()) void switchHousehold(m.householdId)
                    }}
                  >
                    Switch to {m.household.name || 'Untitled household'} ({m.role})
                  </Button>
                ))}
              <Link to="/household/setup">
                <Button variant="secondary" className="w-full">
                  <Plus size={16} aria-hidden="true" />
                  Create or join another household
                </Button>
              </Link>
            </div>
          </div>
        </Card>
      </div>

      {pending && (
        <MemberAdminDialog
          operation={pending}
          loading={mutating}
          onConfirm={() => void runMutation(pending)}
          onCancel={closeDialog}
        />
      )}
    </>
  )
}
