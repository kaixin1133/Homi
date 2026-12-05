import { useMemo, useState } from 'react'
import { ChevronDown, Info, Plus } from 'lucide-react'
import {
  AllocationSuggestion,
  ChoreCard,
  ChoreDetail,
  ChoreFilters,
  ChoreForm,
  ContributionSummaryBoard,
  ChoreHistory,
  type ChoreFilter,
} from '../../components/chores'
import { ChoreButton, ChoreSheet, ChoreAvatar } from '../../components/chores/ui'
import '../../components/chores/ui/chores.css'
import { useChoresPage, filterChoreCards, collapseRecurringOpenCards } from './chores-page-context'
import { ChoresPageProvider } from './ChoresPageProvider'
import { WeekView } from './WeekView'
import type { ChoreFormValues } from '../../types/chores-ui'
import type { ChoreDraft } from '../../hooks/useChoresDemoState'
import type { ChoreCardData } from '../../types/chores-ui'
import { getChoreDayDiff } from '../../utils/chores/display'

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
    assigneeId: values.assigneeId,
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
            description: '',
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
        description={undefined}
        onClose={page.closeOverlay}
        onComplete={page.completeChore}
        onEdit={(choreId) => page.openEdit(choreId)}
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
                  assigneeId={card.assignment.assigneeId}
                  currentDate={chores.state.currentDate}
                  currentUserId={currentUserId}
                  missedNote={missedNotes[card.assignment.id]}
                  onOpen={onOpen}
                  onToggle={variant === 'done' ? undefined : onToggle}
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
  const { chores, openDetail, completeChore } = page
  const [filter, setFilter] = useState<ChoreFilter>({ scope: 'all', status: 'all' })
  const [view, setView] = useState<'list' | 'week'>('list')

  const counts = {
    all: chores.choreCards.length,
    mine: chores.choreCards.filter((c) => c.assignment.assigneeId === chores.state.currentUserId).length,
    pending: chores.choreCards.filter((c) => c.status === 'pending').length,
    completed: chores.choreCards.filter((c) => c.status === 'completed').length,
    overdue: chores.choreCards.filter((c) => c.status === 'overdue').length,
  }
  const filtered = filterChoreCards(chores.choreCards, chores.state.currentUserId, filter.scope, 'all')
  // Presentation-only collapse of missed daily/weekly occurrences.
  const { cards: collapsedCards, missedNotes } = useMemo(
    () => collapseRecurringOpenCards(filtered, chores.state.currentDate),
    [filtered, chores.state.currentDate],
  )
  const groups = useMemo(
    () => groupCards(collapsedCards, chores.state.currentDate),
    [collapsedCards, chores.state.currentDate],
  )

  const handleToggle = (assignmentId: string): void => {
    completeChore(assignmentId)
  }

  const openCreateWithDate = (prefillDate?: string): void => {
    createPrefillDate = prefillDate ?? null
    page.openCreate()
  }

  return (
    <div className="chores-fade space-y-4">
      <div className="flex items-center justify-between gap-2">
        {view === 'list' ? (
          <ChoreFilters value={filter} onChange={setFilter} counts={counts} />
        ) : (
          <span />
        )}
        <div className="chore-chips" role="group" aria-label="Chores view">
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
        onApply={applyAllocation}
      />
    </div>
  )
}

function TeamSection() {
  const { chores } = useChoresPage()
  return (
    <div className="chores-fade space-y-4">
      <ContributionSummaryBoard
        rows={chores.contributionRows}
        currentUserId={chores.state.currentUserId}
      />
      <ChoreHistory entries={chores.history} />
    </div>
  )
}

function ChoresOverviewInner() {
  const [section, setSection] = useState<SectionId>('todo')
  const page = useChoresPage()
  return (
    <>
      <header className="flex items-center justify-between gap-3 pb-3 pt-1">
        <h1 className="text-2xl font-medium tracking-tight text-[var(--chores-green)]">Chores</h1>
        <div className="flex items-center gap-3">
          <ChoreButton
            onClick={page.openCreate}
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
      <div role="tabpanel" aria-label={SECTIONS.find((s) => s.id === section)!.label}>
        {section === 'todo' && <TodoSection />}
        {section === 'next' && <NextSection />}
        {section === 'team' && <TeamSection />}
      </div>
      <p className="chore-info-tip mt-4 flex items-center justify-center gap-1.5">
        <span className="text-xs text-[var(--chores-text-faint)]">Demo household</span>
        <button type="button" className="flex min-h-touch items-center text-[var(--chores-taupe)]" aria-label="About demo data">
          <Info size={14} aria-hidden="true" />
        </button>
        <span className="chore-info-tip__bubble" role="tooltip">
          Fictional household — changes are not saved.
        </span>
      </p>
      <Overlays />
    </>
  )
}

/**
 * Chores view — demo-data UI over the Prompt 03 core logic. Renders inside
 * an existing ChoresPageProvider (see ChoresOverviewPage / the preview shell).
 * Routing integration (replacing the /chores placeholder) requires Developer 01
 * approval and is NOT done here.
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
