import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Copy, Ban } from 'lucide-react'
import { Button, Card, PageHeader, SelectInput, TextInput, StatusIndicator, LoadingIndicator, EmptyState } from '../components/ui'
import { useAuth } from '../auth'
import { useActiveHousehold } from '../household/useActiveHousehold'
import {
  createInvitation,
  fetchInvitations,
  revokeInvitation,
  isHouseholdServiceError,
} from '../household'
import type { HouseholdInvitationRecord } from '../household'
import { formatDate, formatDateTime } from '../utils/datetime'

/**
 * Core-owned invitation management, integrated with the shared household
 * context. The selected household comes from the provider's validated
 * memberships (switching updates both). Only admin/owner memberships are
 * offered; the RPC/RLS remain authoritative. Invitation data is cleared
 * immediately when the household or identity changes.
 */
export function InvitationsPage() {
  const { authLoading } = useAuth()
  const { memberships, activeHouseholdId, status, role, switchHousehold, refreshMemberships } = useActiveHousehold()
  const [invitations, setInvitations] = useState<HouseholdInvitationRecord[] | null>(null)
  const [invitationsError, setInvitationsError] = useState<string | null>(null)

  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)
  const [createdCode, setCreatedCode] = useState<string | null>(null)
  const [copiedCode, setCopiedCode] = useState<string | null>(null)

  const [revokingId, setRevokingId] = useState<string | null>(null)

  // Households the caller can manage invitations for (verified memberships).
  const manageable = memberships.filter((m) => m.role === 'owner' || m.role === 'admin')

  // Load invitations for the ACTIVE household from the shared context.
  // Cleared immediately when the active household or identity changes.
  useEffect(() => {
    const hid = activeHouseholdId
    const load = async () => {
      if (!hid) {
        setInvitations(null)
        setInvitationsError(null)
        return
      }
      try {
        const rows = await fetchInvitations(hid)
        setInvitations(rows)
        setInvitationsError(null)
      } catch (error) {
        setInvitations(null)
        setInvitationsError(isHouseholdServiceError(error) ? error.message : 'Could not load invitations. Please try again.')
      }
    }
    void load()
  }, [activeHouseholdId])

  async function handleCreate() {
    if (creating || !activeHouseholdId) return
    setCreateError(null)
    setCreatedCode(null)
    setCopiedCode(null)
    setCreating(true)
    try {
      const code = await createInvitation({ householdId: activeHouseholdId })
      setCreatedCode(code)
      // Refresh the list for this household.
      const rows = await fetchInvitations(activeHouseholdId)
      setInvitations(rows)
    } catch (error) {
      setCreateError(isHouseholdServiceError(error) ? error.message : 'Something went wrong. Please try again.')
    } finally {
      setCreating(false)
    }
  }

  async function handleCopy(code: string) {
    setCopiedCode(null)
    try {
      await navigator.clipboard.writeText(code)
      setCopiedCode(code)
    } catch {
      setCopiedCode(null)
    }
  }

  async function handleRevoke(invitationId: string) {
    if (revokingId) return
    setRevokingId(invitationId)
    try {
      await revokeInvitation({ invitationId })
    } catch {
      // Refresh anyway so the true row state is shown.
    } finally {
      if (activeHouseholdId) {
        try { setInvitations(await fetchInvitations(activeHouseholdId)) } catch { /* list state kept */ }
      }
      setRevokingId(null)
    }
  }

  async function handleSwitch(householdId: string) {
    // Selection stays in the shared context; data clears via the effect.
    await switchHousehold(householdId)
  }

  if (authLoading) return <LoadingIndicator label="Loading invitations…" />

  if (status === 'error' || status === 'invalidated') {
    return (
      <>
        <PageHeader title="Invitations" />
        <Card>
          <div className="flex flex-col gap-3">
            <p role="alert" className="text-sm text-red-700">Could not load your household information.</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => void refreshMemberships()}>Retry</Button>
              <Link to="/profile"><Button variant="secondary">Go to profile</Button></Link>
            </div>
          </div>
        </Card>
      </>
    )
  }

  if (manageable.length === 0) {
    return (
      <>
        <PageHeader title="Invitations" />
        <EmptyState
          title="Nothing to manage"
          description="You need to be an admin or owner of a household to manage invitations."
        />
      </>
    )
  }

  return (
    <>
      <PageHeader title="Invitations" />
      <div className="space-y-4">
        <Card>
          <div className="space-y-4">
            <SelectInput
              label="Household"
              value={activeHouseholdId ?? ''}
              onChange={(e) => void handleSwitch(e.target.value)}
            >
              {manageable.map((m) => (
                <option key={m.householdId} value={m.householdId}>
                  {m.household.name || 'Untitled household'} ({m.role})
                </option>
              ))}
            </SelectInput>
            <div>
              <Button onClick={handleCreate} loading={creating} disabled={!activeHouseholdId}>
                Generate invitation code
              </Button>
              <p className="mt-1.5 text-xs text-forest/60">
                Codes expire after 7 days and can be used once.
                {role ? ` You are ${role === 'owner' ? 'the owner' : 'an admin'} of this household.` : ''}
              </p>
            </div>
            {createError && <p role="alert" className="rounded-control bg-red-50 px-3 py-2 text-sm text-red-700">{createError}</p>}
          </div>
        </Card>

        {createdCode && (
          <Card>
            <div className="space-y-3">
              <p className="text-sm font-semibold text-forest">Invitation created</p>
              <div className="flex items-center gap-2">
                <TextInput
                  label=""
                  name="createdCode"
                  value={createdCode}
                  readOnly
                  aria-label="Generated invitation code"
                />
                <Button variant="secondary" onClick={() => void handleCopy(createdCode)} className="shrink-0">
                  <Copy size={16} aria-hidden="true" />
                  Copy
                </Button>
              </div>
              <p aria-live="polite" className="text-xs text-forest/60">
                {copiedCode === createdCode ? 'Copied to clipboard.' : 'Copy the code and share it with your housemate. It is shown in the list below too.'}
              </p>
            </div>
          </Card>
        )}

        <Card>
          <div className="flex flex-col gap-3">
            <p className="text-sm font-semibold text-forest">Existing invitations</p>
            {invitationsError && <p role="alert" className="text-sm text-red-700">{invitationsError}</p>}
            {invitations === null && !invitationsError && <LoadingIndicator label="Loading invitations…" />}
            {invitations && invitations.length === 0 && (
              <p className="text-sm text-forest/60">No invitations yet for this household.</p>
            )}
            {invitations && invitations.length > 0 && (
              <ul className="space-y-3">
                {invitations.map((inv) => (
                  <li key={inv.id} className="flex flex-col gap-2 rounded-control border border-forest/10 bg-surface p-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="break-all font-mono text-sm font-semibold text-forest">{inv.invitation_code}</p>
                      <p className="text-xs text-forest/60">Expires {formatDateTime(new Date(inv.expires_at))} · Created {formatDate(new Date(inv.created_at))}</p>
                      {copiedCode === inv.invitation_code && (
                        <p aria-live="polite" className="text-xs text-sage">Copied to clipboard.</p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Button
                        variant="secondary"
                        aria-label={`Copy code ${inv.invitation_code}`}
                        onClick={() => void handleCopy(inv.invitation_code)}
                      >
                        <Copy size={16} aria-hidden="true" />
                        Copy
                      </Button>
                      {inv.revoked_at ? (
                        <StatusIndicator tone="danger">Revoked</StatusIndicator>
                      ) : inv.used_at ? (
                        <StatusIndicator tone="info">Used</StatusIndicator>
                      ) : new Date(inv.expires_at) <= new Date() ? (
                        <StatusIndicator tone="warning">Expired</StatusIndicator>
                      ) : (
                        <StatusIndicator tone="success">Active</StatusIndicator>
                      )}
                      {!inv.revoked_at && !inv.used_at && (
                        <Button
                          variant="secondary"
                          onClick={() => {
                            if (window.confirm('Revoke this invitation? It can no longer be used.')) void handleRevoke(inv.id)
                          }}
                          loading={revokingId === inv.id}
                          disabled={revokingId !== null && revokingId !== inv.id}
                        >
                          <Ban size={16} aria-hidden="true" />
                          Revoke
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>
      </div>
    </>
  )
}
