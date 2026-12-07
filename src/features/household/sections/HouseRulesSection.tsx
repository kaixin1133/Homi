import { ResourceModal as Modal } from '../ResourceModal'
import { useResourceIdentity } from '../resource-identity';
import { useMemo, useState } from 'react';
import { Archive, ArchiveRestore, Check, Pencil, Plus, Scale, Search } from 'lucide-react';
import { Button, Card, EmptyState,  StatusIndicator, TextInput, SelectInput } from '../../../components/ui';
import { RULE_CATEGORIES, RULE_PRIORITIES, type DemoRule, type DemoRuleCategory, type DemoRulePriority, type DemoRuleRevision } from '../resource-model';
import type { HouseholdDemoStore } from '../resource-store.types';
import { Field, MemberName } from '../display';
import { formatDemoDate } from '../displayMeta';
/**
 * H-08 — House Rules section (demo). Revision history + acknowledgements.
 * Acknowledgement is a read receipt, never legal agreement or enforcement.
 * Admin affordances are for the demo owner (Amir); production rules stay
 * with the r5 unresolved decisions.
 */
type RuleFormValues = {
    title: string;
    text: string;
    category: DemoRuleCategory | '';
    priority: DemoRulePriority | '';
    effectiveDate: string;
    explanation: string;
};
function validateRuleForm(values: RuleFormValues): Partial<Record<'title' | 'text' | 'category' | 'priority' | 'effectiveDate', string>> {
    const errors: Partial<Record<'title' | 'text' | 'category' | 'priority' | 'effectiveDate', string>> = {};
    if (!values.title.trim())
        errors.title = 'Rule title is required.';
    if (!values.text.trim())
        errors.text = 'Rule text is required.';
    if (!values.category)
        errors.category = 'Select a category.';
    if (!values.priority)
        errors.priority = 'Select a priority.';
    if (!values.effectiveDate)
        errors.effectiveDate = 'Choose an effective date.';
    return errors;
}
interface RuleFormModalProps {
    open: boolean;
    onClose: () => void;
    onSubmit: (input: {
        title: string;
        text: string;
        category: DemoRuleCategory;
        priority: DemoRulePriority;
        effectiveDate: string;
        explanation: string;
    }) => Promise<boolean | void>;
    editing: DemoRule | null;
}
function RuleFormModal({ open, onClose, onSubmit, editing }: RuleFormModalProps) {
    const latest = editing?.revisions[editing.revisions.length - 1];
    const [values, setValues] = useState<RuleFormValues>(() => editing && latest
        ? { title: latest.title, text: latest.text, category: latest.category, priority: latest.priority, effectiveDate: latest.effectiveDate, explanation: latest.explanation }
        : { title: '', text: '', category: '', priority: '', effectiveDate: '', explanation: '' });
    const [errors, setErrors] = useState<ReturnType<typeof validateRuleForm>>({});
    const set = <K extends keyof RuleFormValues>(key: K, value: RuleFormValues[K]) => {
        setValues((previous) => ({ ...previous, [key]: value }));
        setErrors((previous) => ({ ...previous, [key]: undefined }));
    };
    const handleSubmit = async () => {
        const nextErrors = validateRuleForm(values);
        setErrors(nextErrors);
        if (Object.keys(nextErrors).length > 0)
            return;
        {
            if ((await onSubmit({
                title: values.title.trim(),
                text: values.text.trim(),
                category: values.category as DemoRuleCategory,
                priority: values.priority as DemoRulePriority,
                effectiveDate: values.effectiveDate,
                explanation: values.explanation.trim(),
            })) === false)
                return;
        }
        onClose();
    };
    return (<Modal open={open} onClose={onClose} title={editing ? `Edit rule — creates revision ${editing.currentRevision + 1}` : 'New rule'} confirmLabel={editing ? 'Save revision' : 'Create rule'} onConfirm={handleSubmit}>
      <div className="space-y-3">
        <TextInput label="Title" value={values.title} onChange={(event) => set('title', event.target.value)} error={errors.title} maxLength={120} placeholder="e.g. Quiet hours after 11pm"/>
        <TextInput label="Rule text" value={values.text} onChange={(event) => set('text', event.target.value)} error={errors.text} placeholder="What members agree to follow"/>
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectInput label="Category" value={values.category} onChange={(event) => set('category', event.target.value as DemoRuleCategory)} error={errors.category}>
            <option value="">Select category…</option>
            {RULE_CATEGORIES.map((category) => (<option key={category} value={category}>{category}</option>))}
          </SelectInput>
          <SelectInput label="Priority" value={values.priority} onChange={(event) => set('priority', event.target.value as DemoRulePriority)} error={errors.priority}>
            <option value="">Select priority…</option>
            {RULE_PRIORITIES.map((priority) => (<option key={priority} value={priority}>{priority === 'important' ? 'Important' : 'Normal'}</option>))}
          </SelectInput>
        </div>
        <TextInput label="Effective date" type="date" value={values.effectiveDate} onChange={(event) => set('effectiveDate', event.target.value)} error={errors.effectiveDate}/>
        <TextInput label="Explanation (optional)" value={values.explanation} onChange={(event) => set('explanation', event.target.value)} placeholder="Why this rule exists"/>
        <p className="text-xs text-forest/50">
          {editing ? 'Saving creates a new revision — members must acknowledge it again.' : 'Preview only — local demo state.'}
        </p>
      </div>
    </Modal>);
}
function RuleDetailModal({ rule, onClose, store }: {
    rule: DemoRule;
    onClose: () => void;
    store: HouseholdDemoStore;
}) {
    const { currentUserId: DEMO_CURRENT_USER_ID, members: DEMO_MEMBERS } = useResourceIdentity();
    const latest = rule.revisions[rule.revisions.length - 1];
    const myAck = rule.acknowledgements[DEMO_CURRENT_USER_ID];
    const needsAck = !rule.archivedAt && (!myAck || myAck.revision !== rule.currentRevision);
    const activeMembers = DEMO_MEMBERS.filter((member) => member.active);
    const acked = activeMembers.filter((member) => {
        const ack = rule.acknowledgements[member.userId];
        return ack && ack.revision === rule.currentRevision;
    });
    return (<Modal open onClose={onClose} title={`${latest.title}`}>
      <div className="space-y-2">
        <div className="flex flex-wrap gap-1.5">
          <StatusIndicator tone={latest.priority === 'important' ? 'warning' : 'neutral'}>{latest.priority === 'important' ? 'Important' : 'Normal'}</StatusIndicator>
          <StatusIndicator tone="neutral">{latest.category}</StatusIndicator>
          {rule.archivedAt && <StatusIndicator tone="danger">Archived</StatusIndicator>}
        </div>
        <p className="text-sm">{latest.text}</p>
        {latest.explanation && <Field label="Why">{latest.explanation}</Field>}
        <Field label="Effective from">{latest.effectiveDate}</Field>
        <Field label="Revision">{latest.revision} (edited by <MemberName userId={latest.editedBy}/>, {formatDemoDate(latest.editedAt)})</Field>

        {/* Acknowledgement status */}
        <div className="mt-3 rounded-card border border-forest/10 bg-cream px-3 py-2">
          <p className="text-xs font-medium text-forest">
            Acknowledged {acked.length}/{activeMembers.length} active members (revision {rule.currentRevision})
          </p>
          <ul className="mt-1 space-y-0.5">
            {activeMembers.map((member) => {
            const ack = rule.acknowledgements[member.userId];
            const current = ack && ack.revision === rule.currentRevision;
            return (<li key={member.userId} className="text-xs text-forest/70">
                  {member.fullName.replace(' (demo)', '')} —{' '}
                  {current ? <span className="font-medium text-forest">acknowledged {formatDemoDate(ack.acknowledgedAt)}</span> : ack ? <span className="text-amber-800">old revision — re-acknowledge</span> : 'not acknowledged'}
                </li>);
        })}
          </ul>
          {rule.archivedAt ? (<p className="mt-2 text-xs text-forest/50">Archived rules cannot receive new acknowledgements.</p>) : needsAck ? (<Button className="mt-2" onClick={async () => await store.actions.acknowledgeRule(rule.id)}>
              <Check size={14} aria-hidden="true"/> I have read this rule
            </Button>) : (<p className="mt-2 text-xs font-medium text-forest">You have acknowledged revision {rule.currentRevision}.</p>)}
        </div>

        {/* Revision history */}
        <div className="mt-3">
          <h3 className="text-sm font-semibold text-forest">Revision history</h3>
          <ol className="mt-2 space-y-2">
            {[...rule.revisions].reverse().map((revision: DemoRuleRevision) => (<li key={revision.revision} className="rounded-control border border-forest/10 bg-cream px-3 py-2 text-xs text-forest/70">
                <p className="font-medium text-forest">Revision {revision.revision} — {revision.title}</p>
                <p>{revision.text}</p>
                <p className="text-forest/50">by <MemberName userId={revision.editedBy}/> · {formatDemoDate(revision.editedAt)}</p>
              </li>))}
          </ol>
        </div>
      </div>
    </Modal>);
}
export function HouseRulesSection({ store }: {
    store: HouseholdDemoStore;
}) {
    const { currentUserId: DEMO_CURRENT_USER_ID } = useResourceIdentity();
    const { houseRules } = store.state;
    const [search, setSearch] = useState('');
    const [categoryFilter, setCategoryFilter] = useState<DemoRuleCategory | 'all'>('all');
    const [showArchived, setShowArchived] = useState(false);
    const [formOpen, setFormOpen] = useState(false);
    const [editing, setEditing] = useState<DemoRule | null>(null);
    const [archiving, setArchiving] = useState<DemoRule | null>(null);
    const [restoring, setRestoring] = useState<DemoRule | null>(null);
    const [detailId, setDetailId] = useState<string | null>(null);
    const [acknowledgedFeedback, setAcknowledgedFeedback] = useState<string | null>(null);
    const activeRules = useMemo(() => houseRules.filter((rule) => !rule.archivedAt), [houseRules]);
    const archivedRules = useMemo(() => houseRules.filter((rule) => rule.archivedAt), [houseRules]);
    const filtered = useMemo(() => activeRules.filter((rule) => {
        const latest = rule.revisions[rule.revisions.length - 1];
        const query = search.trim().toLowerCase();
        if (categoryFilter !== 'all' && latest.category !== categoryFilter)
            return false;
        if (query && !latest.title.toLowerCase().includes(query) && !latest.text.toLowerCase().includes(query))
            return false;
        return true;
    }), [activeRules, search, categoryFilter]);
    const importantCount = activeRules.filter((rule) => rule.revisions[rule.revisions.length - 1].priority === 'important').length;
    const awaiting = activeRules.filter((rule) => {
        const mine = rule.acknowledgements[DEMO_CURRENT_USER_ID];
        return !mine || mine.revision !== rule.currentRevision;
    });
    const detail = houseRules.find((rule) => rule.id === detailId) ?? null;
    return (<div className="space-y-4">
      {/* Overview */}
      <Card title="House rules overview" actions={(<Button onClick={() => { setEditing(null); setFormOpen(true); }}><Plus size={16} aria-hidden="true"/> New rule</Button>)}>
        <div className="flex flex-wrap gap-2">
          <StatusIndicator tone="info">{activeRules.length} active rules</StatusIndicator>
          <StatusIndicator tone={importantCount > 0 ? 'warning' : 'neutral'}>{importantCount} important</StatusIndicator>
          <StatusIndicator tone={awaiting.length > 0 ? 'warning' : 'success'}>
            {awaiting.length === 0 ? 'All rules acknowledged by you' : `${awaiting.length} awaiting your acknowledgement`}
          </StatusIndicator>
        </div>
        <p className="mt-2 text-xs text-forest/50">Acknowledgement is a read receipt — it is not legal agreement or enforcement.</p>
      </Card>

      {/* Search + filters */}
      <Card title="Rules">
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-forest/40"/>
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search rules…" aria-label="Search rules" className="w-full min-h-touch rounded-control border border-forest/25 bg-white pl-9 pr-3 text-sm text-forest placeholder:text-forest/40"/>
          </div>
          <select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value as DemoRuleCategory | 'all')} aria-label="Filter rules by category" className="min-h-touch w-full rounded-control border border-forest/25 bg-white px-3 text-sm text-forest sm:max-w-[45%]">
            <option value="all">All categories</option>
            {RULE_CATEGORIES.map((category) => (<option key={category} value={category}>{category}</option>))}
          </select>
        </div>
        {archivedRules.length > 0 && (<Button variant="secondary" className="mt-3" onClick={() => setShowArchived((previous) => !previous)}>
            <Archive size={14} aria-hidden="true"/> {showArchived ? 'Hide archived' : `Archived (${archivedRules.length})`}
          </Button>)}
      </Card>

      {/* Rule list */}
      {filtered.length === 0 ? (<EmptyState title={activeRules.length === 0 ? 'No house rules yet' : 'No rules match your search'} description={activeRules.length === 0 ? 'Admins can create the first house rule.' : 'Try a different search or category.'}/>) : (<ul className="space-y-3">
          {filtered.map((rule) => {
                const latest = rule.revisions[rule.revisions.length - 1];
                const mine = rule.acknowledgements[DEMO_CURRENT_USER_ID];
                const needsAck = !mine || mine.revision !== rule.currentRevision;
                return (<li key={rule.id}>
                <Card>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <button type="button" onClick={() => setDetailId(rule.id)} className="text-left text-sm font-semibold text-forest underline-offset-2 hover:underline">
                      {latest.title}
                    </button>
                    <div className="flex gap-1.5">
                      <StatusIndicator tone={latest.priority === 'important' ? 'warning' : 'neutral'}>{latest.priority === 'important' ? 'Important' : 'Normal'}</StatusIndicator>
                      <StatusIndicator tone="neutral">{latest.category}</StatusIndicator>
                    </div>
                  </div>
                  <p className="mt-1 text-xs text-forest/60">{latest.text}</p>
                  <p className="mt-1 text-xs text-forest/50">Revision {rule.currentRevision} · effective {latest.effectiveDate}</p>
                  <div className="mt-2">
                    {mine && mine.revision === rule.currentRevision
                        ? <StatusIndicator tone="success">You acknowledged revision {mine.revision}</StatusIndicator>
                        : <StatusIndicator tone="warning">Needs your acknowledgement</StatusIndicator>}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {needsAck && (<Button onClick={async () => { {
                        if ((await store.actions.acknowledgeRule(rule.id)) === false)
                            return;
                    } setAcknowledgedFeedback(`Acknowledged "${latest.title}" (revision ${rule.currentRevision}).`); }}>
                        <Check size={14} aria-hidden="true"/> Acknowledge
                      </Button>)}
                    <Button variant="secondary" onClick={() => { setEditing(rule); setFormOpen(true); }}>
                      <Pencil size={14} aria-hidden="true"/> Edit
                    </Button>
                    <Button variant="secondary" onClick={() => setArchiving(rule)}>
                      <Archive size={14} aria-hidden="true"/> Archive
                    </Button>
                  </div>
                </Card>
              </li>);
            })}
        </ul>)}

      {acknowledgedFeedback && (<p role="status" className="rounded-control border border-forest/10 bg-mint px-3 py-2 text-xs font-medium text-forest">{acknowledgedFeedback}</p>)}

      {/* Archived rules */}
      {showArchived && (<Card title={`Archived rules (${archivedRules.length})`}>
          {archivedRules.length === 0 ? (<EmptyState title="Nothing archived" description="Archived rules are kept here with their history and can be restored."/>) : (<ul className="space-y-2">
              {archivedRules.map((rule) => {
                    const latest = rule.revisions[rule.revisions.length - 1];
                    return (<li key={rule.id} className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-forest/10 bg-cream px-3 py-2">
                    <div className="min-w-0">
                      <button type="button" onClick={() => setDetailId(rule.id)} className="text-left text-sm font-semibold text-forest underline-offset-2 hover:underline">{latest.title}</button>
                      <p className="text-xs text-forest/50">{latest.category} · archived {formatDemoDate(rule.archivedAt!)} by <MemberName userId={rule.archivedBy!}/></p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusIndicator tone="neutral">Read-only</StatusIndicator>
                      <Button variant="secondary" onClick={() => setRestoring(rule)}>
                        <ArchiveRestore size={14} aria-hidden="true"/> Restore
                      </Button>
                    </div>
                  </li>);
                })}
            </ul>)}
        </Card>)}

      {/* Forms and confirmations */}
      <RuleFormModal open={formOpen} onClose={() => { setFormOpen(false); setEditing(null); }} onSubmit={async (input) => {
            if (editing) {
                if ((await store.actions.updateRule(editing.id, input)) === false)
                    return;
            }
            else {
                if ((await store.actions.createRule(input)) === false)
                    return;
            }
            setEditing(null);
        }} editing={editing}/>

      <Modal open={archiving !== null} onClose={() => setArchiving(null)} title="Archive rule" confirmLabel="Archive" onConfirm={async () => {
            if (archiving) {
                if ((await store.actions.archiveRule(archiving.id)) === false)
                    return;
            }
            setArchiving(null);
        }}>
        <p>Archive “{archiving?.revisions[archiving.revisions.length - 1].title}”? It will be hidden from active rules but kept with its revision history, and can be restored. Archived rules cannot receive new acknowledgements.</p>
      </Modal>

      <Modal open={restoring !== null} onClose={() => setRestoring(null)} title="Restore rule" confirmLabel="Restore" onConfirm={async () => {
            if (restoring) {
                if ((await store.actions.restoreRule(restoring.id)) === false)
                    return;
            }
            setRestoring(null);
        }}>
        <p>Restore “{restoring?.revisions[restoring.revisions.length - 1].title}” to the active rules? Members will see it again; re-acknowledgement depends on the current revision.</p>
      </Modal>

      {detail && <RuleDetailModal key={detail.id + detail.currentRevision} rule={detail} onClose={() => setDetailId(null)} store={store}/>}

      <p className="text-xs text-forest/50"><Scale size={12} className="mr-1 inline" aria-hidden="true"/> Demo note: rules and acknowledgements are read receipts only — they do not constitute legal agreement or enforcement.</p>
    </div>);
}
