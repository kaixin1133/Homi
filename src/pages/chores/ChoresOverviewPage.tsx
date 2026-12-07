import { useMemo, useState } from 'react'
import { ChevronDown, Info, Plus } from 'lucide-react'
import {
  AllocationSuggestion,
  ArchiveChoreSheet,
  AssignOccurrenceSheet,
  AvailabilityPanel,
  ChoreCard,
  ChoreDetail,
  ChoreFilters,
  ChoreForm,
  ContributionSummaryBoard,
  ChoreHistory,
  ExchangePanel,
  type ChoreFilter,
} from '../../components/chores'
import { ChoreButton, ChoreSheet, ChoreAvatar } from '../../components/chores/ui'
import '../../components/chores/ui/chores.css'
import { useChoresPage, filterChoreCards, collapseRecurringOpenCards, openAssigneeId } from './chores-page-context'
import { ChoresPageProvider } from './ChoresPageProvider'
import { WeekView } from './WeekView'
import type { ChoreFormValues } from '../../types/chores-ui'
import type { ChoreDraft, UseChoresDemoStateReturn } from '../../hooks/useChoresDemoState'
import type { ChoreCardData, SwapChoreOption } from '../../types/chores-ui'
import { getChoreDayDiff } from '../../utils/chores/display'
import * as ops from '../../chores/operations'

/** Date-only +days helper for the open-occurrence window. */
function addDaysStr(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number)
  const ms = Date.UTC(y!, m! - 1, d!) + days * 86_400_000
  const next = new Date(ms)
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-${String(next.getUTCDate()).padStart(2, '0')}`
}

/**
 * An open (unassigned) occurrence as a display row: a synthetic assignment
 * with id `open-<choreId>-<dueDate>` and a null assignee, so the existing
 * ChoreCard renders it "up for grabs". The id is stable per occurrence, so
 * navigating views cannot duplicate it; nothing is persisted.
 */
function toOpenOccurrenceCard(occ: ops.OpenOccurrence, currentDate: string): { card: ChoreCardData; missed: boolean } {
  const status = compareChoreDatesLocal(occ.dueDate, currentDate) < 0 ? 'overdue' : 'pending'
  return {
    missed: occ.missed,
    card: {
      assignment: {
        id: `open-${occ.chore.id}-${occ.dueDate}`,
        choreId: occ.chore.id,
        assigneeId: null,
        dueDate: occ.dueDate,
        workloadPoints: occ.chore.workloadPoints,
        completedDate: null,
        source: 'manual',
      },
      chore: occ.chore,
      status,
    },
  }
}

/** Display facts (chore title, points, due date) for one assignment — swap UI. */
function describeAssignment(chores: UseChoresDemoStateReturn, assignmentId: string): SwapChoreOption | undefined {
  const assignment = chores.getAssignmentById(assignmentId)
  if (assignment === undefined) return undefined
  return {
    assignmentId: assignment.id,
    title: chores.getChoreById(assignment.choreId)?.title ?? 'Chore',
    workloadPoints: assignment.workloadPoints,
    dueDate: assignment.dueDate,
  }
}

function compareChoreDatesLocal(a: string, b: string): number {
  const toTime = (date: string): number => {
    const [y, m, d] = date.split('-').map(Number)
    return Date.UTC(y!, m! - 1, d!)
  }
  return toTime(a) - toTime(b)
}

type SectionId = 'todo' | 'next' | 'team'

const SECTIONS: Array<{ id: SectionId; label: string }> = [
  { id: 'todo', label: 'To do' },
  { id: 'next', label: "Who's next?" },
  { id: 'team', label: 'Team' },
]

/**
 * Date prefilled into the create form when opened from the Week View's
 * "Add chore" action. Module-scoped because the overlay state has no
 * payload slot; cleared after use.
 */
let createPrefillDate: string | null = null

/** Takes and clears the pending prefill date for the next create form. */
function takeCreatePrefill(): string | null {
  const value = createPrefillDate
  createPrefillDate = null
  return value
}

function toDraft(values: ChoreFormValues): ChoreDraft {
  return {
    title: values.title,
    description: values.description,
    // Empty assignee = "up for grabs": null, never a fake member id.
    assigneeId: values.assigneeId === '' ? null : values.assigneeId,
    dueDate: values.dueDate,
    workloadPoints: Number(values.workloadPoints),
    recurrencePattern: values.recurrencePattern,
  }
}

const EMPTY_CREATE_VALUES: ChoreFormValues = {
  title: '',
  description: '',
  assigneeId: '',
  dueDate: '',
  workloadPoints: '',
  recurrencePattern: 'one-time',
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
      overlay.kind === 'edit' && editing !== undefined
        ? {
            title: editing.title,
            description: editing.description ?? '',
            assigneeId: editingAssignment?.assigneeId ?? '',
            dueDate: editing.startDate,
            workloadPoints: String(editing.workloadPoints),
            recurrencePattern: editing.recurrence.pattern,
          }
        : overlay.kind === 'create' && createPrefillDate !== null
          ? { ...EMPTY_CREATE_VALUES, dueDate: createPrefillDate }
          : undefined
    if (overlay.kind === 'create') {
      // Consume the prefill the first time the create sheet opens.
      takeCreatePrefill()
    }
    return (
      <ChoreSheet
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
      </ChoreSheet>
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
        description={card.chore.description}
        onClose={page.closeOverlay}
        onComplete={page.completeChore}
        onEdit={(choreId) => page.openEdit(choreId)}
        onArchive={(choreId) => page.openArchiveConfirm(choreId)}
        onOffer={(assignmentId, targetMemberId, targetAssignmentId) => chores.requestExchange(assignmentId, targetMemberId, targetAssignmentId)}
        getSwapOptions={(memberId) =>
          chores.swapCandidates(memberId).flatMap((a) => describeAssignment(chores, a.id) ?? [])
        }
        members={chores.state.members}
        currentUserId={chores.state.currentUserId}
      />
    )
  }
  if (overlay.kind === 'archive-confirm') {
    const chore = chores.getChoreById(overlay.choreId)
    if (chore === undefined) return null
    return (
      <ArchiveChoreSheet
        chore={chore}
        openAssignments={chores.state.assignments.filter(
          (a) => a.choreId === chore.id && a.completedDate === null,
        )}
        assigneeName={(memberId) => (memberId === null ? 'Unassigned' : chores.memberName(memberId))}
        onClose={page.closeOverlay}
        onConfirm={page.confirmArchive}
      />
    )
  }
  if (overlay.kind === 'assign') {
    const chore = chores.getChoreById(overlay.choreId)
    if (chore === undefined) return null
    return (
      <AssignOccurrenceSheet
        chore={chore}
        dueDate={overlay.dueDate}
        missed={overlay.missed}
        members={chores.state.members}
        memberInputs={chores.buildMemberInputs()}
        memberName={chores.memberName}
        currentDate={chores.state.currentDate}
        suggest={() => chores.suggestAllocation(overlay.choreId, overlay.dueDate)}
        onAssign={(memberId) => page.assignTo(memberId)}
        onClose={page.closeOverlay}
      />
    )
  }
  return null
}

interface Group {
  id: 'late' | 'today' | 'week' | 'done'
  title: string
  cards: ChoreCardData[]
}

/** Groups open chores by due window; completed chores never count as late. */
function groupCards(cards: ChoreCardData[], currentDate: string): Group[] {
  const late: ChoreCardData[] = []
  const today: ChoreCardData[] = []
  const week: ChoreCardData[] = []
  const later: ChoreCardData[] = []
  const done: ChoreCardData[] = []
  for (const card of cards) {
    if (card.status === 'completed') {
      done.push(card)
      continue
    }
    const diff = getChoreDayDiff(card.assignment.dueDate, currentDate)
    if (diff < 0) late.push(card)
    else if (diff === 0) today.push(card)
    else if (diff <= 7) week.push(card)
    else later.push(card)
  }
  const groups: Group[] = [
    { id: 'late', title: 'Late', cards: late },
    { id: 'today', title: 'Today', cards: today },
    { id: 'week', title: 'This week', cards: [...week, ...later] },
    { id: 'done', title: 'Done', cards: done },
  ]
  return groups.filter((g) => g.cards.length > 0)
}

function ChoreGroupSection({
  title,
  cards,
  variant,
  chores,
  currentUserId,
  missedNotes,
  onOpen,
  onToggle,
  onAssign,
  collapsible,
  startCollapsed = false,
}: {
  title: string
  cards: ChoreCardData[]
  variant: 'late' | 'today' | 'week' | 'done'
  chores: ReturnType<typeof useChoresPage>['chores']
  currentUserId: string
  missedNotes: Record<string, string>
  onOpen: (id: string) => void
  onToggle?: (id: string) => void
  onAssign?: (choreId: string, dueDate: string) => void
  collapsible?: boolean
  startCollapsed?: boolean
}) {
  const [open, setOpen] = useState(!startCollapsed)
  const count = cards.length
  // Small sentence-case heading OUTSIDE the white card; the card contains
  // only chore rows. "Late" uses soft red.
  const headingClass = `chore-list-heading ${variant === 'late' ? 'chore-list-heading--late' : ''}`
  return (
    <section className="chore-group-wrap">
      {collapsible ? (
        <button
          type="button"
          className={`chore-list-heading-btn ${headingClass}`}
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
          aria-label={open ? `Collapse ${title.toLowerCase()}` : `Expand ${title.toLowerCase()}`}
        >
          <span>{title}</span>
          <span className="chore-list-heading-count">{count}</span>
          <ChevronDown size={14} aria-hidden="true" className="chore-group-caret" />
        </button>
      ) : (
        <div className={headingClass}>
          <span>{title}</span>
          <span className="chore-list-heading-count">{count}</span>
        </div>
      )}
      <div className={`chore-group ${variant === 'done' ? 'chores-fade' : 'chores-rise'}`}>
        {open && (
            <ul>
            {cards.map((card) => (
              <li key={card.assignment.id} className="list-none">
                <ChoreCard
                  card={card}
                  assigneeName={chores.memberName(card.assignment.assigneeId)}
                  assigneeId={card.assignment.assigneeId ?? ''}
                  currentDate={chores.state.currentDate}
                  currentUserId={currentUserId}
                  missedNote={missedNotes[card.assignment.id]}
                  onOpen={onOpen}
                  onToggle={variant === 'done' || card.assignment.assigneeId === null ? undefined : onToggle}
                  onAssign={card.assignment.assigneeId === null ? onAssign : undefined}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

function TodoSection() {
  const page = useChoresPage()
  const { chores, openDetail, completeChore, openAssign } = page
  const [filter, setFilter] = useState<ChoreFilter>({ scope: 'all' })
  const [view, setView] = useState<'list' | 'week'>('list')

  // Open (unassigned) occurrences of active chores, rendered as "up for
  // grabs" rows with an explicit Assign action (Phase 1/3). MISSED
  // occurrences (7-day lookback) are each shown — they need attention. FUTURE
  // occurrences collapse to the NEXT one per recurring chore (the Week View
  // is the surface for the far future; the list stays scannable). Nothing is
  // created by deriving these; the synthetic ids
  // (open-<choreId>-<dueDate>) never reach completeChore.
  const openRows = useMemo(() => {
    if (filter.scope === 'mine') return []
    const all = ops.openOccurrences(
      chores.state,
      addDaysStr(chores.state.currentDate, -7),
      addDaysStr(chores.state.currentDate, 7),
    )
    const shown: ops.OpenOccurrence[] = []
    const seenFuture = new Set<string>()
    for (const occ of all) {
      if (occ.missed) {
        shown.push(occ)
        continue
      }
      // One upcoming unassigned occurrence per recurring chore (all for
      // one-time chores — each is a distinct task).
      const key =
        occ.chore.recurrence.pattern === 'one-time'
          ? `one-${occ.chore.id}-${occ.dueDate}`
          : `rec-${occ.chore.id}`
      if (seenFuture.has(key)) continue
      seenFuture.add(key)
      shown.push(occ)
    }
    return shown.map((occ) => toOpenOccurrenceCard(occ, chores.state.currentDate))
  }, [filter.scope, chores.state])

  const counts = {
    all: chores.choreCards.length + openRows.length,
    mine: chores.choreCards.filter((c) => c.assignment.assigneeId === chores.state.currentUserId).length,
  }
  const filtered = filterChoreCards(chores.choreCards, chores.state.currentUserId, filter.scope)
  // Presentation-only collapse of missed daily/weekly occurrences.
  const { cards: collapsedCards, missedNotes } = useMemo(
    () => collapseRecurringOpenCards(filtered, chores.state.currentDate),
    [filtered, chores.state.currentDate],
  )
  const groups = useMemo(
    () => groupCards([...collapsedCards, ...openRows.map((r) => r.card)], chores.state.currentDate),
    [collapsedCards, openRows, chores.state.currentDate],
  )

  const handleToggle = (assignmentId: string): void => {
    void completeChore(assignmentId)
  }

  const openCreateWithDate = (prefillDate?: string): void => {
    createPrefillDate = prefillDate ?? null
    page.openCreate()
  }

  return (
    <div className="chores-fade space-y-4">
      <div className="todo-view-toolbar">
        <div className="todo-view-toolbar__filters">
          <ChoreFilters value={filter} onChange={setFilter} counts={counts} />
        </div>
        <div className="todo-view-toolbar__switch" role="group" aria-label="Chores view">
          <button
            type="button"
            aria-pressed={view === 'list'}
            onClick={() => setView('list')}
            className="chore-chip-btn"
          >
            List
          </button>
          <button
            type="button"
            aria-pressed={view === 'week'}
            onClick={() => setView('week')}
            className="chore-chip-btn"
          >
            Week
          </button>
        </div>
      </div>
      {view === 'week' ? (
        <WeekView
          chores={chores}
          onOpen={openDetail}
          onToggle={handleToggle}
          openCreate={openCreateWithDate}
          scope={filter.scope}
          currentUserId={chores.state.currentUserId}
          onAssign={(choreId, dueDate, missed) => openAssign(choreId, dueDate, missed)}
        />
      ) : groups.length === 0 ? (
        <p className="py-8 text-center text-sm text-[var(--chores-text-soft)]">All caught up!</p>
      ) : (
        groups.map((group) => (
          <ChoreGroupSection
            key={group.id}
            title={group.title}
            cards={group.cards}
            variant={group.id}
            chores={chores}
            currentUserId={chores.state.currentUserId}
            missedNotes={missedNotes}
            onOpen={openDetail}
            onToggle={handleToggle}
            onAssign={(choreId, dueDate) => openAssign(choreId, dueDate, getChoreDayDiff(dueDate, chores.state.currentDate) < 0)}
            collapsible={group.id === 'done'}
            startCollapsed={group.id === 'done'}
          />
        ))
      )}
    </div>
  )
}

function NextSection() {
  const { chores, applyAllocation } = useChoresPage()
  return (
    <div className="chores-fade">
      <AllocationSuggestion
        chores={chores.state.chores}
        members={chores.state.members}
        memberInputs={chores.buildMemberInputs()}
        memberName={chores.memberName}
        currentDate={chores.state.currentDate}
        onSuggest={chores.suggestAllocation}
        getOpenAssigneeId={(choreId, dueDate) => openAssigneeId(chores.state.assignments, choreId, dueDate)}
        onApply={applyAllocation}
      />
    </div>
  )
}

function TeamSection() {
  const { chores } = useChoresPage()
  const isAdmin = chores.canDecideAvailability()
  const ownRequests = chores.availabilityFor(chores.state.currentUserId)
  const requests = isAdmin
    ? chores.state.availability
    : ownRequests
  return (
    <div className="chores-fade space-y-4">
      <ContributionSummaryBoard
        rows={chores.contributionRows}
        currentUserId={chores.state.currentUserId}
        authoritativeTotals={chores.authoritativeTotals}
      />
      <ChoreHistory entries={chores.history} />
      <ExchangePanel
        exchanges={chores.visibleExchanges()}
        describeAssignment={(id) => describeAssignment(chores, id)}
        members={chores.state.members}
        memberName={chores.memberName}
        currentUserId={chores.state.currentUserId}
        currentDate={chores.state.currentDate}
        onAccept={(id) => chores.acceptExchange(id)}
        onReject={(id) => chores.rejectExchange(id)}
        onCancel={(id) => chores.cancelExchange(id)}
      />
      <AvailabilityPanel
        requests={requests}
        ownRequests={ownRequests}
        members={chores.state.members}
        memberName={chores.memberName}
        currentUserId={chores.state.currentUserId}
        currentDate={chores.state.currentDate}
        canDecide={isAdmin}
        canDecideNote={
          isAdmin
            ? 'You can approve or reject household members\' lifestyle mode requests.'
            : 'Only the household owner or an admin can approve requests.'
        }
        onSubmit={(draft) => chores.submitAvailability(draft)}
        onDecide={(id, approved) => chores.decideAvailability(id, approved)}
        onWithdraw={(id) => chores.withdrawAvailability(id)}
        onRevoke={(id) => chores.revokeAvailability(id)}
      />
    </div>
  )
}

/** The view body — exported for the production page (ChoresPage.tsx). */
export function ChoresOverviewInner({ footer }: { footer?: React.ReactNode }) {
  const [section, setSection] = useState<SectionId>('todo')
  const page = useChoresPage()
  return (
    <>
      <header className="flex items-center justify-between gap-3 pb-3 pt-1">
        <h1 className="text-2xl font-medium tracking-tight text-[var(--chores-green)]">Chores</h1>
        <div className="flex items-center gap-3">
          <ChoreButton
            onClick={page.openCreate}
            disabled={page.chores.loadPhase === 'loading' || page.chores.loadPhase === 'error'}
            aria-label="Add chore"
            className="chore-btn--round"
            style={{ borderRadius: 999, padding: 0, width: 44, height: 44, minWidth: 44 }}
          >
            <Plus size={20} strokeWidth={2} aria-hidden="true" />
          </ChoreButton>
          <span title={page.chores.memberName(page.chores.state.currentUserId)}>
            <ChoreAvatar
              memberId={page.chores.state.currentUserId}
              name={page.chores.memberName(page.chores.state.currentUserId)}
              isCurrentUser
            />
          </span>
        </div>
      </header>
      {page.chores.loadPhase === 'loading' && (
        <div role="status" className="chore-panel mb-3 py-3 text-center text-sm text-[var(--chores-text-soft)]">
          Loading your household chores…
        </div>
      )}
      {page.chores.loadPhase === 'error' && (
        <div role="alert" className="chore-panel mb-3 flex flex-col items-center gap-2 py-4 text-center">
          <p className="text-sm font-semibold text-[var(--chores-error)]">
            Could not load your household chores.
          </p>
          <p className="max-w-xs text-xs text-[var(--chores-text-faint)]">
            Your chores could not be loaded. Changes are disabled until the view loads successfully.
          </p>
          <button
            type="button"
            className="chore-btn chore-btn--primary min-h-touch px-4 py-2 text-sm"
            onClick={() => page.chores.retryLoad?.()}
          >
            Retry loading chores
          </button>
        </div>
      )}
      <div role="tablist" aria-label="Chores sections" className="pb-3">
        <div className="chore-sections">
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              role="tab"
              type="button"
              aria-selected={section === s.id}
              onClick={() => setSection(s.id)}
              className="chore-section-btn"
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>
      {page.chores.loadPhase === 'loading' || page.chores.loadPhase === 'error' ? null : (
        <div role="tabpanel" aria-label={SECTIONS.find((s) => s.id === section)!.label}>
          {section === 'todo' && <TodoSection />}
          {section === 'next' && <NextSection />}
          {section === 'team' && <TeamSection />}
        </div>
      )}
      {footer ?? (
        <p className="chore-info-tip mt-4 flex items-center justify-center gap-1.5">
          <span className="text-xs text-[var(--chores-text-faint)]">Demo household</span>
          <button type="button" className="flex min-h-touch items-center text-[var(--chores-taupe)]" aria-label="About demo data">
            <Info size={14} aria-hidden="true" />
          </button>
          <span className="chore-info-tip__bubble" role="tooltip">
            Fictional household — changes are not saved.
          </span>
        </p>
      )}
      <Overlays />
    </>
  )
}

/**
 * Chores view — demo-data UI over the Prompt 03 core logic. Renders inside
 * an existing ChoresPageProvider (see ChoresOverviewPage / the preview shell).
 * The production /chores page (ChoresPage.tsx) reuses this view with the
 * household-context state source.
 */
export function ChoresOverviewView() {
  return <ChoresOverviewInner />
}

/** Chores page — same view with its own provider, for standalone use. */
export function ChoresOverviewPage() {
  return (
    <div className="chores-scope">
      <ChoresPageProvider>
        <ChoresOverviewInner />
      </ChoresPageProvider>
    </div>
  )
}
