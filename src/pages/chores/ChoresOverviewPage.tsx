import { useMemo, useState } from 'react'
import { Info, Plus } from 'lucide-react'
import { Button, EmptyState, Modal, PageHeader } from '../../components/ui'
import {
  AllocationSuggestion,
  ChoreCard,
  ChoreDetail,
  ChoreFilters,
  ChoreForm,
  ChoresDashboard,
  ChoreHistory,
  ChoreSchedule,
  ContributionSummaryBoard,
  type ChoreFilter,
} from '../../components/chores'
import { useChoresPage, filterChoreCards } from './chores-page-context'
import { ChoresPageProvider } from './ChoresPageProvider'
import type { ChoreFormValues } from '../../types/chores-ui'
import type { ChoreDraft } from '../../hooks/useChoresDemoState'

type TabId = 'overview' | 'list' | 'schedule' | 'allocate' | 'contributions'

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'list', label: 'Chore list' },
  { id: 'schedule', label: 'Schedule' },
  { id: 'allocate', label: 'Allocate' },
  { id: 'contributions', label: 'Contributions' },
]

function DemoBanner() {
  return (
    <p
      role="note"
      className="flex items-start gap-2 rounded-control border border-amber/40 bg-amber/10 px-3 py-2 text-xs text-forest"
    >
      <Info size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
      <span>
        <strong className="font-semibold">Demo data.</strong> Fictional household (Amirah, Ben, Chloe,
        Dev) — changes here are not saved.
      </span>
    </p>
  )
}

function toDraft(values: ChoreFormValues): ChoreDraft {
  return {
    title: values.title,
    description: values.description,
    assigneeId: values.assigneeId,
    dueDate: values.dueDate,
    workloadPoints: Number(values.workloadPoints),
    recurrencePattern: values.recurrencePattern,
  }
}

function Overlays() {
  const page = useChoresPage()
  const { chores, overlay } = page
  if (overlay.kind === 'create' || overlay.kind === 'edit') {
    const editing = overlay.kind === 'edit' ? chores.getChoreById(overlay.choreId) : undefined
    const editingAssignment =
      editing !== undefined
        ? chores.state.assignments.find((a) => a.choreId === editing.id && a.completedDate === null)
        : undefined
    const initial: ChoreFormValues | undefined =
      editing === undefined
        ? undefined
        : {
            title: editing.title,
            description: '',
            assigneeId: editingAssignment?.assigneeId ?? '',
            dueDate: editing.startDate,
            workloadPoints: String(editing.workloadPoints),
            recurrencePattern: editing.recurrence.pattern,
          }
    return (
      <Modal
        open
        onClose={page.closeOverlay}
        title={overlay.kind === 'create' ? 'New chore' : 'Edit chore'}
      >
        <ChoreForm
          members={chores.state.members}
          initial={initial}
          submitLabel={overlay.kind === 'create' ? 'Create chore' : 'Save changes'}
          onSubmit={(values) => page.submitDraft(toDraft(values))}
          onCancel={page.closeOverlay}
        />
      </Modal>
    )
  }
  if (overlay.kind === 'detail') {
    const card = chores.choreCards.find((c) => c.assignment.id === overlay.assignmentId)
    if (card === undefined) return null
    return (
      <ChoreDetail
        card={card}
        assigneeName={chores.memberName(card.assignment.assigneeId)}
        currentDate={chores.state.currentDate}
        description={undefined}
        onClose={page.closeOverlay}
        onComplete={page.completeChore}
        onEdit={(choreId) => page.openEdit(choreId)}
      />
    )
  }
  return null
}

function OverviewTab() {
  const { chores } = useChoresPage()
  const { state, choreCards, currentUserSummary, history, memberName } = chores
  const pending = useMemo(() => choreCards.filter((c) => c.status === 'pending'), [choreCards])
  const overdue = useMemo(() => choreCards.filter((c) => c.status === 'overdue'), [choreCards])
  const completed = useMemo(() => choreCards.filter((c) => c.status === 'completed'), [choreCards])
  const upcoming = pending
  const allocationHint = useMemo(() => {
    const rows = chores.contributionRows
    if (rows.length === 0) return null
    const lightest = [...rows].sort((a, b) => a.summary.completedPoints + a.summary.outstandingPoints - (b.summary.completedPoints + b.summary.outstandingPoints))[0]
    return `${lightest.member.name} currently has the lightest workload (${lightest.summary.completedPoints + lightest.summary.outstandingPoints} points in total) — a new chore would be fairest for them.`
  }, [chores.contributionRows])
  return (
    <ChoresDashboard
      userName={memberName(state.currentUserId)}
      totalChores={choreCards.length}
      pendingCount={pending.length}
      completedCount={completed.length}
      overdueCount={overdue.length}
      currentUserSummary={currentUserSummary}
      upcoming={upcoming}
      assigneeName={memberName}
      currentDate={state.currentDate}
      recentActivity={history.slice(0, 4)}
      allocationHint={allocationHint}
    />
  )
}

function ListTab() {
  const { chores, openDetail, openCreate } = useChoresPage()
  const [filter, setFilter] = useState<ChoreFilter>({ scope: 'all', status: 'all' })
  const filtered = filterChoreCards(chores.choreCards, chores.state.currentUserId, filter.scope, filter.status)
  const counts = {
    all: chores.choreCards.length,
    mine: chores.choreCards.filter((c) => c.assignment.assigneeId === chores.state.currentUserId).length,
    pending: chores.choreCards.filter((c) => c.status === 'pending').length,
    completed: chores.choreCards.filter((c) => c.status === 'completed').length,
    overdue: chores.choreCards.filter((c) => c.status === 'overdue').length,
  }
  return (
    <div className="space-y-4">
      <ChoreFilters value={filter} onChange={setFilter} counts={counts} />
      {filtered.length === 0 ? (
        <EmptyState
          title="No chores match"
          description="Try a different filter, or create a new chore for the household."
          action={
            <Button onClick={openCreate}>
              <Plus size={16} aria-hidden="true" />
              New chore
            </Button>
          }
        />
      ) : (
        <ul className="space-y-3">
          {filtered.map((card) => (
            <li key={card.assignment.id}>
              <ChoreCard
                card={card}
                assigneeName={chores.memberName(card.assignment.assigneeId)}
                currentDate={chores.state.currentDate}
                onOpen={openDetail}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function ScheduleTab() {
  const { chores } = useChoresPage()
  return (
    <ChoreSchedule
      chores={chores.state.chores}
      assignments={chores.state.assignments}
      members={chores.state.members}
      currentDate={chores.state.currentDate}
      assigneeName={chores.memberName}
    />
  )
}

function AllocateTab() {
  const { chores, applyAllocation } = useChoresPage()
  return (
    <AllocationSuggestion
      chores={chores.state.chores}
      members={chores.state.members}
      memberInputs={chores.buildMemberInputs()}
      memberName={chores.memberName}
      currentDate={chores.state.currentDate}
      onSuggest={chores.suggestAllocation}
      onApply={applyAllocation}
    />
  )
}

function ContributionsTab() {
  const { chores } = useChoresPage()
  return (
    <div className="space-y-4">
      <ContributionSummaryBoard
        rows={chores.contributionRows}
        currentUserId={chores.state.currentUserId}
      />
      <ChoreHistory entries={chores.history} />
    </div>
  )
}

function ChoresOverviewInner() {
  const [tab, setTab] = useState<TabId>('overview')
  const page = useChoresPage()
  return (
    <>
      <PageHeader
        title="Chores"
        actions={
          <Button onClick={page.openCreate} size="md">
            <Plus size={16} aria-hidden="true" />
            New chore
          </Button>
        }
      />
      <DemoBanner />
      <div className="mt-4" role="tablist" aria-label="Chores sections">
        <div className="flex gap-1 overflow-x-auto rounded-control border border-forest/15 bg-surface p-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              type="button"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`min-h-touch whitespace-nowrap rounded-[calc(0.75rem-3px)] px-3 py-2 text-xs font-medium transition-colors ${
                tab === t.id ? 'bg-forest text-white' : 'text-forest/70 hover:bg-mint'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-4" role="tabpanel" aria-label={TABS.find((t) => t.id === tab)!.label}>
        {tab === 'overview' && <OverviewTab />}
        {tab === 'list' && <ListTab />}
        {tab === 'schedule' && <ScheduleTab />}
        {tab === 'allocate' && <AllocateTab />}
        {tab === 'contributions' && <ContributionsTab />}
      </div>
      <Overlays />
    </>
  )
}

/**
 * Chores page — demo-data UI over the Prompt 03 core logic. Self-contained on
 * purpose: routing integration (replacing the /chores placeholder) requires
 * Developer 01 approval and is NOT done here.
 */
export function ChoresOverviewPage() {
  return (
    <ChoresPageProvider>
      <ChoresOverviewInner />
    </ChoresPageProvider>
  )
}
