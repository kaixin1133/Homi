import { useMemo, useState } from 'react'
import { CheckCircle2, Play, Plus, RotateCcw, UserCog, XCircle } from 'lucide-react'
import { Button, Card, EmptyState, Modal, SelectInput, TextInput } from '../../../components/ui'
import {
  DEMO_MEMBERS,
  ISSUE_CATEGORIES,
  ISSUE_PRIORITIES,
  demoMemberName,
  isDemoMemberActive,
  type DemoIssue,
  type DemoIssueCategory,
  type DemoIssuePriority,
  type DemoIssueStatus,
} from '../demoData'
import type { HouseholdDemoStore } from '../useHouseholdDemoStore'
import { Field, IssuePriorityBadge, IssueStatusBadge, MemberName } from '../display'
import { formatDemoDate } from '../displayMeta'
import { ISSUE_STATUS_FILTERS, validateIssueForm, type IssueFormErrors, type IssueFormValues } from '../formValidation'

/**
 * Issues & Maintenance section (preview). Members report household issues,
 * assign responsibility, move status and read the change history. All demo.
 */

const ISSUE_CATEGORY_LABEL: Record<DemoIssueCategory, string> = Object.fromEntries(
  ISSUE_CATEGORIES.map((category) => [category, category]),
) as Record<DemoIssueCategory, string>

const PRIORITY_ORDER: Record<DemoIssuePriority, number> = { urgent: 0, high: 1, medium: 2, low: 3 }

interface IssueFormModalProps {
  open: boolean
  onClose: () => void
  onSubmit: (input: { title: string; description: string; category: DemoIssueCategory; priority: DemoIssuePriority }) => void
}

function IssueFormModal({ open, onClose, onSubmit }: IssueFormModalProps) {
  const [values, setValues] = useState<IssueFormValues>({ title: '', description: '', category: '', priority: '' })
  const [errors, setErrors] = useState<IssueFormErrors>({})

  const set = <K extends keyof IssueFormValues>(key: K, value: IssueFormValues[K]) => {
    setValues((previous) => ({ ...previous, [key]: value }))
    setErrors((previous) => ({ ...previous, [key]: undefined }))
  }

  const handleSubmit = () => {
    const nextErrors = validateIssueForm(values)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return
    onSubmit({
      title: values.title.trim(),
      description: values.description.trim(),
      category: values.category as DemoIssueCategory,
      priority: values.priority as DemoIssuePriority,
    })
    onClose()
    setValues({ title: '', description: '', category: '', priority: '' })
  }

  return (
    <Modal open={open} onClose={onClose} title="Report an issue (preview)" confirmLabel="Submit report" onConfirm={handleSubmit}>
      <div className="space-y-3">
        <TextInput label="Title" value={values.title} onChange={(event) => set('title', event.target.value)} error={errors.title} maxLength={120} placeholder="e.g. Kitchen tap leaking" />
        <TextInput label="Description" value={values.description} onChange={(event) => set('description', event.target.value)} error={errors.description} placeholder="What is wrong, where, since when?" />
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectInput label="Category" value={values.category} onChange={(event) => set('category', event.target.value as DemoIssueCategory)} error={errors.category}>
            <option value="">Select category…</option>
            {ISSUE_CATEGORIES.map((category) => (
              <option key={category} value={category}>{ISSUE_CATEGORY_LABEL[category]}</option>
            ))}
          </SelectInput>
          <SelectInput label="Priority" value={values.priority} onChange={(event) => set('priority', event.target.value as DemoIssuePriority)} error={errors.priority}>
            <option value="">Select priority…</option>
            {ISSUE_PRIORITIES.map((priority) => (
              <option key={priority} value={priority}>{priority[0].toUpperCase() + priority.slice(1)}</option>
            ))}
          </SelectInput>
        </div>
        <p className="text-xs text-forest/50">Preview only — reports stay in local demo state.</p>
      </div>
    </Modal>
  )
}

const NEXT_STATUS: Record<DemoIssueStatus, DemoIssueStatus | null> = {
  open: 'in_progress',
  in_progress: 'resolved',
  resolved: 'closed',
  closed: null,
}

export function IssuesSection({ store }: { store: HouseholdDemoStore }) {
  const { issues } = store.state
  const [statusFilter, setStatusFilter] = useState<DemoIssueStatus | 'all'>('all')
  const [formOpen, setFormOpen] = useState(false)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [assigning, setAssigning] = useState<DemoIssue | null>(null)
  const [assigneeId, setAssigneeId] = useState('')
  const [statusNote, setStatusNote] = useState('')

  const filtered = useMemo(
    () =>
      issues
        .filter((issue) => statusFilter === 'all' || issue.status === statusFilter)
        .sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || b.createdAt.localeCompare(a.createdAt)),
    [issues, statusFilter],
  )

  const detail = issues.find((issue) => issue.id === detailId) ?? null

  return (
    <div className="space-y-4">
      <Card
        title="Issues & maintenance"
        actions={<Button onClick={() => setFormOpen(true)}><Plus size={16} aria-hidden="true" /> Report issue</Button>}
      >
        <select
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value as DemoIssueStatus | 'all')}
          aria-label="Filter issues by status"
          className="min-h-touch w-full rounded-control border border-forest/25 bg-white px-3 text-sm text-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage sm:max-w-xs"
        >
          {ISSUE_STATUS_FILTERS.map((status) => (
            <option key={status} value={status}>{status === 'all' ? 'All statuses' : status === 'in_progress' ? 'In progress' : status[0].toUpperCase() + status.slice(1)}</option>
          ))}
        </select>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          title={issues.length === 0 ? 'No issues reported' : 'No issues match this filter'}
          description={issues.length === 0 ? 'Report broken or faulty things so the household can fix them together.' : 'Try another status.'}
          action={issues.length === 0 ? <Button onClick={() => setFormOpen(true)}><Plus size={14} aria-hidden="true" /> Report issue</Button> : undefined}
        />
      ) : (
        <ul className="space-y-3">
          {filtered.map((issue) => {
            const next = NEXT_STATUS[issue.status]
            return (
              <li key={issue.id}>
                <Card>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <button type="button" onClick={() => setDetailId(issue.id)} className="text-left text-sm font-semibold text-forest underline-offset-2 hover:underline">
                      {issue.title}
                    </button>
                    <div className="flex gap-1.5">
                      <IssuePriorityBadge priority={issue.priority} />
                      <IssueStatusBadge status={issue.status} />
                    </div>
                  </div>
                  <p className="mt-1 text-xs text-forest/60">
                    {issue.category} · <MemberName userId={issue.reportedBy} /> · {formatDemoDate(issue.createdAt)}
                  </p>
                  <Field label="Assigned to">
                    {issue.assignedTo ? <MemberName userId={issue.assignedTo} /> : 'Unassigned'}
                  </Field>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {issue.status !== 'closed' && (
                      <Button variant="secondary" onClick={() => { setAssigning(issue); setAssigneeId(issue.assignedTo ?? ''); setStatusNote('') }}>
                        <UserCog size={14} aria-hidden="true" /> {issue.assignedTo ? 'Reassign' : 'Assign'}
                      </Button>
                    )}
                    {/* Gap 3: resolving requires a note — route through the detail modal, never silently from the card. */}
                    {next === 'in_progress' && (
                      <Button onClick={() => store.actions.setIssueStatus(issue.id, next, '')}>
                        <Play size={14} aria-hidden="true" /> Start progress
                      </Button>
                    )}
                    {next === 'resolved' && (
                      <Button onClick={() => setDetailId(issue.id)}>
                        <CheckCircle2 size={14} aria-hidden="true" /> Resolve with note…
                      </Button>
                    )}
                    {next === 'closed' && (
                      <Button onClick={() => store.actions.setIssueStatus(issue.id, next, '')}>
                        <XCircle size={14} aria-hidden="true" /> Close
                      </Button>
                    )}
                    {/* Gap 4: reopen affordance for resolved issues. */}
                    {issue.status === 'resolved' && (
                      <Button variant="secondary" onClick={() => store.actions.setIssueStatus(issue.id, 'in_progress', '')}>
                        <RotateCcw size={14} aria-hidden="true" /> Reopen
                      </Button>
                    )}
                  </div>
                </Card>
              </li>
            )
          })}
        </ul>
      )}

      <IssueFormModal open={formOpen} onClose={() => setFormOpen(false)} onSubmit={(input) => store.actions.reportIssue(input)} />

      {/* Assignment — gap 1: confirm is disabled until an active member is selected. */}
      <Modal
        open={assigning !== null}
        onClose={() => setAssigning(null)}
        title={`Assign issue (preview)`}
        confirmLabel="Assign"
        onConfirm={() => {
          if (assigning && assigneeId && isDemoMemberActive(assigneeId)) store.actions.assignIssue(assigning.id, assigneeId)
          setAssigning(null)
        }}
      >
        <div className="space-y-3">
          <SelectInput label="Responsible member" value={assigneeId} onChange={(event) => setAssigneeId(event.target.value)} error={assigneeId === '' ? 'Select a responsible member before assigning.' : undefined}>
            <option value="">Select member…</option>
            {DEMO_MEMBERS.filter((member) => member.active).map((member) => (
              <option key={member.userId} value={member.userId}>{demoMemberName(member.userId)}</option>
            ))}
          </SelectInput>
          {!assigneeId && <p className="text-xs font-medium text-red-700">Choose a responsible member to enable assignment.</p>}
          <p className="text-xs text-forest/50">Preview only — assignment stays in local demo state.</p>
        </div>
      </Modal>

      {/* Detail + history */}
      <Modal open={detail !== null} onClose={() => setDetailId(null)} title={detail ? `${detail.title} (preview)` : 'Issue'}>
        {detail && (
          <div className="space-y-2">
            <p className="text-sm">{detail.description}</p>
            <div className="flex gap-1.5">
              <IssuePriorityBadge priority={detail.priority} />
              <IssueStatusBadge status={detail.status} />
            </div>
            <Field label="Category">{detail.category}</Field>
            <Field label="Reported by"><MemberName userId={detail.reportedBy} /></Field>
            <Field label="Assigned to">{detail.assignedTo ? <MemberName userId={detail.assignedTo} /> : 'Unassigned'}</Field>
            <Field label="Reported">{formatDemoDate(detail.createdAt)}</Field>
            {detail.resolvedAt && <Field label="Resolved">{formatDemoDate(detail.resolvedAt)}</Field>}

            <div className="mt-3">
              <h3 className="text-sm font-semibold text-forest">History</h3>
              {detail.updates.length === 0 ? (
                <p className="mt-1 text-xs text-forest/50">No status changes recorded yet.</p>
              ) : (
                <ol className="mt-2 space-y-2">
                  {[...detail.updates].reverse().map((update) => (
                    <li key={update.id} className="rounded-control border border-forest/10 bg-cream px-3 py-2 text-xs text-forest/70">
                      <p className="font-medium text-forest">
                        {update.action.replace('_', ' ')}
                        {update.fromStatus && update.toStatus ? `: ${update.fromStatus.replace('_', ' ')} → ${update.toStatus.replace('_', ' ')}` : ''}
                      </p>
                      {update.note && <p>“{update.note}”</p>}
                      <p className="text-forest/50"><MemberName userId={update.authorId} /> · {formatDemoDate(update.createdAt)}</p>
                    </li>
                  ))}
                </ol>
              )}
            </div>

            {detail.status === 'in_progress' && (
              <div className="mt-3 space-y-2">
                <TextInput
                  label="Resolution note"
                  value={statusNote}
                  onChange={(event) => setStatusNote(event.target.value)}
                  error={statusNote.trim() === '' ? 'A resolution note is required.' : undefined}
                  placeholder="What was done?"
                  maxLength={200}
                />
                <Button
                  disabled={statusNote.trim() === ''}
                  onClick={() => {
                    store.actions.setIssueStatus(detail.id, 'resolved', statusNote.trim())
                    setStatusNote('')
                    setDetailId(null)
                  }}
                >
                  <CheckCircle2 size={14} aria-hidden="true" /> Mark resolved with note
                </Button>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  )
}
