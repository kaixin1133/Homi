import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from '../../auth'
import { useActiveHousehold } from '../../household'
import { Button, Card, ErrorState, LoadingIndicator } from '../../components/ui'
import { loadResources, mutateResource, resourceError, type ResourceSnapshot, type ResourceValue } from './resources.service'
import { resourcePresentation, resourceActions } from './resource-adapter'
import { ResourceIdentityContext } from './resource-identity'
import { deriveStockStatus } from './resource-model'
import type { HouseholdDemoStore } from './resource-store.types'
import { OverviewSection } from './sections/OverviewSection'
import { SharedItemsSection } from './sections/SharedItemsSection'
import { SuppliesSection } from './sections/SuppliesSection'
import { RequestsSection } from './sections/RequestsSection'
import { IssuesSection } from './sections/IssuesSection'
import { ActivityHistorySection } from './sections/ActivityHistorySection'
import { ShoppingSection } from './sections/ShoppingSection'
import { BookingsSection } from './sections/BookingsSection'
import { HouseRulesSection } from './sections/HouseRulesSection'
export function HouseholdPage() {
  const scope = useActiveHousehold()
  const { currentUser } = useAuth()
  if (scope.status !== 'ready' || !scope.activeHouseholdId || !currentUser) return <LoadingIndicator label="Loading your household." />
  return <HouseholdResources key={`${currentUser.id}:${scope.activeHouseholdId}:${scope.scopeGeneration}`} householdId={scope.activeHouseholdId} userId={currentUser.id} />
}

function HouseholdResources({ householdId, userId }: { householdId: string; userId: string }) {
  const household = useActiveHousehold()
  const admin = household.role === 'owner' || household.role === 'admin'
  const [data, setData] = useState<ResourceSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [observedAt, setObservedAt] = useState(() => Date.now())
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const live = useRef(false)
  const revision = useRef(0)
  const writing = useRef(false)
  const { captureScope } = household

  const refresh = useCallback(async () => {
    const valid = captureScope(householdId)
    const request = ++revision.current
    // Defer the initial state transition outside the synchronous effect body.
    await Promise.resolve()
    if (!live.current || !valid(householdId)) return false
    setLoading(true)
    try {
      const next = await loadResources(householdId)
      if (!live.current || !valid(householdId) || revision.current !== request) return false
      setData(next)
      setObservedAt(Date.now())
      setError(null)
      return true
    } catch (cause) {
      if (live.current && valid(householdId) && revision.current === request) setError(resourceError(cause).message)
      return false
    } finally {
      if (live.current && valid(householdId) && revision.current === request) setLoading(false)
    }
  }, [captureScope, householdId])

  useEffect(() => {
    live.current = true
    void Promise.resolve().then(() => { if (live.current) void refresh() })
    return () => { live.current = false; revision.current += 1 }
  }, [refresh])

  async function run(action: string, input: Record<string, ResourceValue> = {}) {
    const valid = captureScope(householdId)
    if (writing.current || !live.current || !valid(householdId)) return false
    writing.current = true
    setPending(true)
    setNotice(null)
    setError(null)
    try {
      await mutateResource(householdId, action, input)
      if (!live.current || !valid(householdId)) return false
      const fresh = await refresh()
      if (live.current && valid(householdId)) setNotice(fresh ? 'Saved to your household.' : 'The change was saved, but refreshing failed. Reload before making another change; do not repeat the saved operation.')
      return true
    } catch (cause) {
      if (live.current && valid(householdId)) setError(resourceError(cause).message)
      return false
    } finally {
      writing.current = false
      if (live.current && valid(householdId)) setPending(false)
    }
  }

  const members = (household.members ?? []).map(m => ({ ...m, active: true }))
  const referencedUsers = new Set(data?.requests.map(r=>String(r.requested_by)) ?? [])
  for (const id of referencedUsers) if (!members.some(m=>m.userId===id)) members.push({ userId:id,membershipId:'departed:'+id,householdId,fullName:data?.activity.find(a=>a.actor_id===id)?.actor_name?.toString() ?? 'Former household member',avatarUrl:null,joinedAt:'',role:'member',active:false })
  const identity = {
    currentUserId: userId, members, canManage: admin, pending, error,
    memberName: (id: string) => members.find(m => m.userId === id)?.fullName ?? data?.activity.find(a => a.actor_id === id)?.actor_name?.toString() ?? 'Former household member',
    isMemberActive: (id: string) => members.some(m => m.userId === id && m.active),
  }
  const state = data ? resourcePresentation(data, observedAt) : null
  const activeItems = state?.items.filter(item => !item.archivedAt) ?? []
  const supplies = activeItems.filter(item => item.trackStock)
  const store: HouseholdDemoStore | null = state && data ? {
    state,
    summary: { totalItems: activeItems.filter(i => !i.trackStock).length, totalSupplies: supplies.length, pendingRequests: state.requests.filter(r => r.status === 'pending').length, openIssues: state.issues.filter(i => i.status === 'open' || i.status === 'in_progress').length, lowStockCount: supplies.filter(i => deriveStockStatus(i.quantity,i.minimumStock)==='low').length, outOfStockCount: supplies.filter(i => deriveStockStatus(i.quantity,i.minimumStock)==='out').length },
    actions: {
      addItem: (...args: Parameters<HouseholdDemoStore['actions']['addItem']>) => resourceActions(data, run).addItem(...args),
      updateItem: (...args: Parameters<HouseholdDemoStore['actions']['updateItem']>) => resourceActions(data, run).updateItem(...args),
      archiveItem: (...args: Parameters<HouseholdDemoStore['actions']['archiveItem']>) => resourceActions(data, run).archiveItem(...args),
      adjustStock: (...args: Parameters<HouseholdDemoStore['actions']['adjustStock']>) => resourceActions(data, run).adjustStock(...args),
      submitRequest: (...args: Parameters<HouseholdDemoStore['actions']['submitRequest']>) => resourceActions(data, run).submitRequest(...args),
      setRequestStatus: (...args: Parameters<HouseholdDemoStore['actions']['setRequestStatus']>) => resourceActions(data, run).setRequestStatus(...args),
      reportIssue: (...args: Parameters<HouseholdDemoStore['actions']['reportIssue']>) => resourceActions(data, run).reportIssue(...args),
      assignIssue: (...args: Parameters<HouseholdDemoStore['actions']['assignIssue']>) => resourceActions(data, run).assignIssue(...args),
      setIssueStatus: (...args: Parameters<HouseholdDemoStore['actions']['setIssueStatus']>) => resourceActions(data, run).setIssueStatus(...args),
      departMember: (...args: Parameters<HouseholdDemoStore['actions']['departMember']>) => resourceActions(data, run).departMember(...args),
      recoverDepartedRecords: (...args: Parameters<HouseholdDemoStore['actions']['recoverDepartedRecords']>) => resourceActions(data, run).recoverDepartedRecords(...args),
      reconcileDepartedLoan: (...args: Parameters<HouseholdDemoStore['actions']['reconcileDepartedLoan']>) => resourceActions(data, run).reconcileDepartedLoan(...args),
      createShoppingList: (...args: Parameters<HouseholdDemoStore['actions']['createShoppingList']>) => resourceActions(data, run).createShoppingList(...args),
      renameShoppingList: (...args: Parameters<HouseholdDemoStore['actions']['renameShoppingList']>) => resourceActions(data, run).renameShoppingList(...args),
      removeShoppingList: (...args: Parameters<HouseholdDemoStore['actions']['removeShoppingList']>) => resourceActions(data, run).removeShoppingList(...args),
      addShoppingItem: (...args: Parameters<HouseholdDemoStore['actions']['addShoppingItem']>) => resourceActions(data, run).addShoppingItem(...args),
      updateShoppingItem: (...args: Parameters<HouseholdDemoStore['actions']['updateShoppingItem']>) => resourceActions(data, run).updateShoppingItem(...args),
      removeShoppingItem: (...args: Parameters<HouseholdDemoStore['actions']['removeShoppingItem']>) => resourceActions(data, run).removeShoppingItem(...args),
      setShoppingItemStatus: (...args: Parameters<HouseholdDemoStore['actions']['setShoppingItemStatus']>) => resourceActions(data, run).setShoppingItemStatus(...args),
      toggleShoppingItemClaim: (...args: Parameters<HouseholdDemoStore['actions']['toggleShoppingItemClaim']>) => resourceActions(data, run).toggleShoppingItemClaim(...args),
      addFacility: (...args: Parameters<HouseholdDemoStore['actions']['addFacility']>) => resourceActions(data, run).addFacility(...args),
      updateFacility: (...args: Parameters<HouseholdDemoStore['actions']['updateFacility']>) => resourceActions(data, run).updateFacility(...args),
      setFacilityAvailability: (...args: Parameters<HouseholdDemoStore['actions']['setFacilityAvailability']>) => resourceActions(data, run).setFacilityAvailability(...args),
      createBooking: (...args: Parameters<HouseholdDemoStore['actions']['createBooking']>) => resourceActions(data, run).createBooking(...args),
      updateBooking: (...args: Parameters<HouseholdDemoStore['actions']['updateBooking']>) => resourceActions(data, run).updateBooking(...args),
      cancelBooking: (...args: Parameters<HouseholdDemoStore['actions']['cancelBooking']>) => resourceActions(data, run).cancelBooking(...args),
      createRule: (...args: Parameters<HouseholdDemoStore['actions']['createRule']>) => resourceActions(data, run).createRule(...args),
      updateRule: (...args: Parameters<HouseholdDemoStore['actions']['updateRule']>) => resourceActions(data, run).updateRule(...args),
      archiveRule: (...args: Parameters<HouseholdDemoStore['actions']['archiveRule']>) => resourceActions(data, run).archiveRule(...args),
      restoreRule: (...args: Parameters<HouseholdDemoStore['actions']['restoreRule']>) => resourceActions(data, run).restoreRule(...args),
      acknowledgeRule: (...args: Parameters<HouseholdDemoStore['actions']['acknowledgeRule']>) => resourceActions(data, run).acknowledgeRule(...args),
    },
  } : null
  const sections = [['','Overview'],['items','Shared Items'],['supplies','Supplies'],['requests','Requests'],['issues','Issues & Maintenance'],['activity','Activity History'],['shopping','Shopping Lists'],['bookings','Facility Booking'],['rules','House Rules']]
  return <ResourceIdentityContext.Provider value={identity}>
    <div className="space-y-4">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold text-forest">Household Resources</h1>
        <p className="text-sm text-forest/70">Shared items, supplies, requests and maintenance for <span className="font-medium">{household.activeHousehold?.name}</span>.</p>
      </header>
      <Card title="Household members">
        <p className="text-sm">{members.filter(m=>m.active).map(m => m.fullName+(m.userId===userId?' (you)':'')).join(' · ')}</p>
        <div className="mt-3 flex gap-4 text-sm underline"><Link to="/household/manage">Manage members</Link>{admin && <Link to="/household/invitations">Manage invitations</Link>}</div>
      </Card>
      <nav aria-label="Household sections" className="flex flex-wrap gap-2">
        {sections.map(([path,label])=><NavLink key={path} to={'/household'+(path?'/'+path:'')} end={!path} className={({isActive})=>'inline-flex min-h-touch items-center rounded-control px-3 text-sm font-medium transition-colors '+(isActive?'bg-forest text-cream':'bg-surface text-forest border border-forest/15 hover:bg-mint')}>{label}</NavLink>)}
      </nav>
      {notice && <p role="status" className="rounded-control bg-mint p-3 text-sm">{notice}</p>}
      {error && <ErrorState title="Household Resources unavailable" description={error} action={<Button disabled={pending || loading} onClick={()=>void refresh()}>Retry loading</Button>} />}
      {loading && <LoadingIndicator label="Loading household resources." />}
      {data && !loading && <fieldset disabled={pending} className="space-y-4 border-0 p-0">
        <div className="flex justify-end"><Button variant="secondary" onClick={()=>void refresh()}>Refresh resources</Button></div>
        <Routes>
          <Route index element={<OverviewSection store={store!} />} />
          <Route path="items" element={<SharedItemsSection store={store!} />} />
          <Route path="supplies" element={<SuppliesSection store={store!} />} />
          <Route path="requests" element={<RequestsSection store={store!} />} />
          <Route path="issues" element={<IssuesSection store={store!} />} />
          <Route path="activity" element={<ActivityHistorySection activity={state!.activity} />} />
          <Route path="shopping" element={<ShoppingSection store={store!} />} />
          <Route path="bookings" element={<BookingsSection store={store!} />} />
          <Route path="rules" element={<HouseRulesSection store={store!} />} />
          <Route path="*" element={<Navigate to="/household" replace />} />
        </Routes>
      </fieldset>}
    </div>
  </ResourceIdentityContext.Provider>
}
