import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Plus, KeyRound, Info } from 'lucide-react'
import { Button, Card, TextInput, LoadingIndicator, PageHeader } from '../components/ui'
import { useAuth } from '../auth'
import { useSignOutAction } from '../auth/useSignOutAction'
import { useActiveHousehold } from '../household/useActiveHousehold'
import { useHouseholdOperation } from '../household/useHouseholdOperation'
import { createHousehold, joinHouseholdByInvitation, isHouseholdServiceError } from '../household'

type Mode = 'choose' | 'create' | 'join'

/**
 * Authenticated household onboarding: create a household (owner membership is
 * established atomically by the create_household RPC) or join one by
 * invitation code (accept_household_invitation RPC). Uses the SHARED
 * HouseholdProvider for membership state and selection — no competing local
 * membership state. A successful mutation followed by a failed refresh shows
 * a distinct recovery message (the mutation itself succeeded).
 */
export function HouseholdSetupPage() {
  const { currentUser } = useAuth()
  return <HouseholdSetupContent key={currentUser?.id ?? 'signed-out'} />
}

function HouseholdSetupContent() {
  const { authLoading } = useAuth()
  const { signingOut, handleSignOut, logoutError } = useSignOutAction()
  const { memberships, status, scopeGeneration, captureScope, refreshMemberships, switchHousehold } = useActiveHousehold()
  const navigate = useNavigate()
  const location = useLocation()
  const showHouseholdRequired = status === 'empty' && location.state?.householdRequired === true
  const beginOperation = useHouseholdOperation()
  const mounted = useRef(false)
  useLayoutEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const [mode, setMode] = useState<Mode>('choose')

  // Create form
  const [householdName, setHouseholdName] = useState('')
  const [nameError, setNameError] = useState<string | undefined>()
  const [creating, setCreating] = useState(false)
  const [mutationOutcome, setMutationOutcome] = useState<
    | { kind: 'error'; message: string }
    | { kind: 'refresh-failed'; householdId: string; action: 'create' | 'join' }
    | null
  >(null)

  // Join form
  const [invitationCode, setInvitationCode] = useState('')
  const [codeError, setCodeError] = useState<string | undefined>()
  const [joining, setJoining] = useState(false)
  const [attempt, setAttempt] = useState<{ current: () => boolean } | null>(null)
  useEffect(() => {
    let disposed = false
    void Promise.resolve().then(() => {
      if (disposed || !attempt || attempt.current()) return
      setCreating(false)
      setJoining(false)
      setMutationOutcome(null)
      setAttempt(null)
    })
    return () => { disposed = true }
  }, [attempt, scopeGeneration])

  if (authLoading) {
    return <LoadingIndicator label="Loading your household information…" />
  }

  /**
   * After a successful RPC: refresh memberships through the provider, verify
   * the new household is accessible, then select it and navigate. A failed
   * refresh is reported distinctly from a failed mutation.
   */
  async function completeMutation(householdId: string, action: 'create' | 'join', current = beginOperation()): Promise<void> {
    if (!current()) return
    const refresh = await refreshMemberships()
    if (!current()) return
    if (!refresh.ok) {
      if (refresh.reason === 'superseded') return
      // refreshMemberships sets provider error state itself; surface a
      // recovery path without retrying the (already successful) mutation.
      setMutationOutcome({ kind: 'refresh-failed', householdId, action })
      return
    }
    // The provider revalidated memberships; switch to the new household.
    const switching = switchHousehold(householdId)
    // Capture the new selection synchronously, before another intent can win.
    // The successful refresh may have committed a new data generation. The
    // original control ticket above proves we still own the selection intent;
    // capture this explicit new intent without reusing an old render ticket.
    const selection = captureScope()
    const selected = (target?: string) => mounted.current && selection(target)
    setAttempt({ current: selected })
    const switched = await switching
    if (!selected()) return
    setCreating(false)
    setJoining(false)
    if (!switched) {
      setMutationOutcome({ kind: 'refresh-failed', householdId, action })
      return
    }
    if (selected(householdId)) navigate('/home', { replace: true })
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault()
    const current = beginOperation()
    if (creating || joining || !current()) return
    setAttempt({ current })
    setMutationOutcome(null)
    const name = householdName.trim().replace(/\s+/g, ' ')
    if (name.length < 1 || name.length > 120) {
      setNameError('Enter a household name of 1–120 characters.')
      return
    }
    setNameError(undefined)
    setCreating(true)
    try {
      const householdId = await createHousehold({ name })
      if (!current()) return
      await completeMutation(householdId, 'create', current)
    } catch (error) {
      if (!current()) return
      setMutationOutcome({
        kind: 'error',
        message: isHouseholdServiceError(error) ? error.message : 'Something went wrong. Please try again.',
      })
    } finally {
      if (current()) setCreating(false)
    }
  }

  async function handleJoin(e: FormEvent) {
    e.preventDefault()
    const current = beginOperation()
    if (joining || creating || !current()) return
    setAttempt({ current })
    setMutationOutcome(null)
    const code = invitationCode.trim().toUpperCase()
    if (!/^[A-Z0-9]{6,12}$/.test(code)) {
      setCodeError('Invitation codes are 6–12 letters and digits.')
      return
    }
    setCodeError(undefined)
    setJoining(true)
    try {
      const householdId = await joinHouseholdByInvitation({ invitationCode: code })
      if (!current()) return
      await completeMutation(householdId, 'join', current)
    } catch (error) {
      if (!current()) return
      setMutationOutcome({
        kind: 'error',
        message: isHouseholdServiceError(error) ? error.message : 'Something went wrong. Please try again.',
      })
    } finally {
      if (current()) setJoining(false)
    }
  }

  const hasMemberships = memberships.length > 0
  const lookupFailed = status === 'error' || status === 'invalidated'
  const lookupLoading = status === 'loading' || status === 'household-loading'

  return (
    <>
      <PageHeader title="Set up your household" />
      <div className="space-y-4">
        {showHouseholdRequired && (
          <div role="alert" className="flex items-start gap-3 rounded-card border border-sage/40 bg-mint p-4 text-forest">
            <Info size={20} aria-hidden="true" className="mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-semibold">Set up a household first</p>
              <p className="mt-1 text-sm">Create or join a household to access Home, Finance, Chores and Household features.</p>
            </div>
          </div>
        )}
        <Card>
          {lookupLoading ? (
            <LoadingIndicator label="Loading your households…" />
          ) : lookupFailed ? (
            <div className="flex flex-col gap-3">
              <p role="alert" className="text-sm text-red-700">
                Could not load your household information.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => void refreshMemberships()}>Retry</Button>
                <Link to="/profile"><Button variant="secondary">Go to profile</Button></Link>
              </div>
            </div>
          ) : (
            <>
              <p className="text-sm text-forest/70">
                {hasMemberships
                  ? 'You already belong to a household. Create or join another one, or continue to homi.'
                  : 'Create a household to become its owner, or join an existing one with an invitation code from your housemate.'}
              </p>
              {hasMemberships && (
                <ul className="mt-3 space-y-1">
                  {memberships.map((m) => (
                    <li key={m.membershipId} className="text-sm text-forest">
                      {m.household.name || 'Untitled household'}{' '}
                      <span className="text-xs text-forest/50">({m.role})</span>
                    </li>
                  ))}
                </ul>
              )}
              {hasMemberships && (
                <div className="mt-4">
                  <Link to="/home">
                    <Button variant="secondary" className="w-full">Continue to homi.</Button>
                  </Link>
                </div>
              )}
            </>
          )}
        </Card>

        {mutationOutcome?.kind === 'refresh-failed' && (
          <Card>
            <div className="flex flex-col gap-3">
              <p role="status" className="text-sm text-amber-800">
                {mutationOutcome.action === 'create'
                  ? 'Your household was created, but we could not confirm the details. Your membership is saved — retry below; do not create the household again.'
                  : 'You joined the household, but we could not confirm the details. Your membership is saved — retry below; do not redeem the code again.'}
              </p>
              <Button variant="secondary" onClick={() => void completeMutation(mutationOutcome.householdId, mutationOutcome.action)}>
                Retry confirmation
              </Button>
            </div>
          </Card>
        )}

        {mutationOutcome?.kind === 'error' && (
          <p role="alert" className="rounded-control bg-red-50 px-3 py-2 text-sm text-red-700">{mutationOutcome.message}</p>
        )}

        {!lookupFailed && !lookupLoading && mode === 'choose' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setMode('create')}
              className="flex min-h-touch flex-col items-start gap-2 rounded-card border border-sage/40 bg-surface p-4 text-left transition-colors hover:bg-mint"
            >
              <Plus size={24} aria-hidden="true" className="text-sage" />
              <span className="text-sm font-semibold text-forest">Create a household</span>
              <span className="text-xs text-forest/60">You become the household owner.</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('join')}
              className="flex min-h-touch flex-col items-start gap-2 rounded-card border border-sage/40 bg-surface p-4 text-left transition-colors hover:bg-mint"
            >
              <KeyRound size={24} aria-hidden="true" className="text-sage" />
              <span className="text-sm font-semibold text-forest">Join a household</span>
              <span className="text-xs text-forest/60">Redeem an invitation code from a housemate.</span>
            </button>
          </div>
        )}

        {mode === 'create' && (
          <Card>
            <form className="space-y-4" onSubmit={handleCreate} noValidate>
              <TextInput
                label="Household name"
                name="householdName"
                placeholder="e.g. Rumah Damai"
                value={householdName}
                onChange={(e) => setHouseholdName(e.target.value)}
                error={nameError}
                disabled={creating}
                hint="1–120 characters."
              />
              <div className="flex gap-2">
                <Button type="submit" loading={creating}>Create household</Button>
                <Button variant="secondary" onClick={() => setMode('choose')}>Back</Button>
              </div>
            </form>
          </Card>
        )}

        {mode === 'join' && (
          <Card>
            <form className="space-y-4" onSubmit={handleJoin} noValidate>
              <TextInput
                label="Invitation code"
                name="invitationCode"
                placeholder="e.g. ABCDE234"
                value={invitationCode}
                onChange={(e) => setInvitationCode(e.target.value.toUpperCase())}
                error={codeError}
                disabled={joining}
                hint="6–12 letters and digits from your housemate."
                autoComplete="off"
              />
              <div className="flex gap-2">
                <Button type="submit" loading={joining}>Join household</Button>
                <Button variant="secondary" onClick={() => setMode('choose')}>Back</Button>
              </div>
            </form>
          </Card>
        )}

        <div className="pt-2">
          {logoutError && <p role="alert" className="text-sm text-red-700">{logoutError}</p>}
          <Button variant="secondary" className="w-full" loading={signingOut} onClick={handleSignOut}>
            Log out
          </Button>
        </div>
      </div>
    </>
  )
}
