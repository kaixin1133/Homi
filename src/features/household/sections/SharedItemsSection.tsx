import { ResourceModal as Modal } from '../ResourceModal'
import { useMemo, useState } from 'react';
import { Archive, Pencil, Plus, Search } from 'lucide-react';
import { Button, Card, EmptyState,  StatusIndicator, TextInput, SelectInput } from '../../../components/ui';
import { DEMO_CATEGORIES, ITEM_KINDS, type DemoCategory, type DemoItem, type DemoItemKind } from '../resource-model';
import type { AddItemInput, HouseholdDemoStore } from '../resource-store.types';
import { MemberName, Field } from '../display';
import { formatDemoDate } from '../displayMeta';
import { validateItemForm, type ItemFormErrors, type ItemFormValues } from '../formValidation';
/**
 * Shared Items section — browse/search/filter shared household items and
 * manage them in local preview state. All mutations are household-scoped.
 */
const CATEGORY_TONE: Record<DemoCategory, 'neutral' | 'info' | 'success' | 'warning'> = {
    Kitchen: 'info',
    Cleaning: 'success',
    Electronics: 'warning',
    Furniture: 'neutral',
    Bathroom: 'info',
    Other: 'neutral',
};
interface ItemFormModalProps {
    open: boolean;
    onClose: () => void;
    onSubmit: (input: AddItemInput) => Promise<boolean | void>;
    editing: DemoItem | null;
}
function ItemFormModal({ open, onClose, onSubmit, editing }: ItemFormModalProps) {
    const [values, setValues] = useState<ItemFormValues>(() => editing
        ? { name: editing.name, description: editing.description, category: editing.category, location: editing.location, itemKind: editing.itemKind, quantity: String(editing.quantity), minimumStock: String(editing.minimumStock) }
        : { name: '', description: '', category: '', location: '', itemKind: '', quantity: '1', minimumStock: '0' });
    const [errors, setErrors] = useState<ItemFormErrors>({});
    const set = <K extends keyof ItemFormValues>(key: K, value: ItemFormValues[K]) => {
        setValues((previous) => ({ ...previous, [key]: value }));
        setErrors((previous) => ({ ...previous, [key]: undefined }));
    };
    const handleSubmit = async () => {
        const nextErrors = validateItemForm(values);
        setErrors(nextErrors);
        if (Object.keys(nextErrors).length > 0)
            return;
        {
            if ((await onSubmit({
                name: values.name.trim(),
                description: values.description.trim(),
                category: values.category as DemoCategory,
                location: values.location.trim(),
                itemKind: values.itemKind as DemoItemKind,
                quantity: Number(values.quantity),
                minimumStock: values.itemKind === 'consumable' ? Number(values.minimumStock) : 0,
            })) === false)
                return;
        }
        onClose();
    };
    return (<Modal open={open} onClose={onClose} title={editing ? 'Edit item' : 'Add item'} confirmLabel={editing ? 'Save changes' : 'Add item'} onConfirm={handleSubmit}>
      <div className="space-y-3">
        <TextInput label="Name" value={values.name} onChange={(event) => set('name', event.target.value)} error={errors.name} maxLength={120} placeholder="e.g. Rice cooker"/>
        <TextInput label="Description" value={values.description} onChange={(event) => set('description', event.target.value)} placeholder="Short description (optional)"/>
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectInput label="Category" value={values.category} onChange={(event) => set('category', event.target.value as DemoCategory)} error={errors.category}>
            <option value="">Select category…</option>
            {DEMO_CATEGORIES.map((category) => (<option key={category} value={category}>{category}</option>))}
          </SelectInput>
          <SelectInput label="Item kind" disabled={editing !== null} value={values.itemKind} onChange={(event) => set('itemKind', event.target.value as DemoItemKind)} error={errors.itemKind}>
            <option value="">Select kind…</option>
            {ITEM_KINDS.map((kind) => (<option key={kind} value={kind}>{kind === 'asset' ? 'Asset (borrowable)' : 'Consumable (used up)'}</option>))}
          </SelectInput>
        </div>
        <TextInput label="Location" value={values.location} onChange={(event) => set('location', event.target.value)} placeholder="e.g. Kitchen shelf"/>
        {values.itemKind === 'asset' && (<TextInput label="Total quantity" type="number" min={0} value={values.quantity} onChange={(event) => set('quantity', event.target.value)} error={errors.quantity} hint="Currently borrowable units default to this total"/>)}
        {values.itemKind === 'consumable' && (<div className="grid gap-3 sm:grid-cols-2">
            <TextInput label="Stock quantity" disabled={editing !== null} type="number" min={0} value={values.quantity} onChange={(event) => set('quantity', event.target.value)} error={errors.quantity}/>
            <TextInput label="Minimum stock" type="number" min={0} value={values.minimumStock} onChange={(event) => set('minimumStock', event.target.value)} error={errors.minimumStock} hint="Low-stock alert threshold"/>
          </div>)}
        <p className="text-xs text-forest/50">Preview only — this saves to local demo state, not the database.</p>
      </div>
    </Modal>);
}
export function SharedItemsSection({ store }: {
    store: HouseholdDemoStore;
}) {
    const { items } = store.state;
    const [search, setSearch] = useState('');
    const [categoryFilter, setCategoryFilter] = useState<DemoCategory | 'all'>('all');
    const [formOpen, setFormOpen] = useState(false);
    const [editing, setEditing] = useState<DemoItem | null>(null);
    const [archiving, setArchiving] = useState<DemoItem | null>(null);
    const [showArchived, setShowArchived] = useState(false);
    const [detailId, setDetailId] = useState<string | null>(null);
    const filtered = useMemo(() => {
        const query = search.trim().toLowerCase();
        return items
            .filter((item) => item.itemKind === 'asset' && !item.archivedAt)
            .filter((item) => categoryFilter === 'all' || item.category === categoryFilter)
            .filter((item) => !query || item.name.toLowerCase().includes(query) || item.description.toLowerCase().includes(query) || item.location.toLowerCase().includes(query));
    }, [items, search, categoryFilter]);
    const archivedItems = useMemo(() => items.filter((item) => item.archivedAt), [items]);
    const archivedCount = archivedItems.length;
    const detail = items.find((item) => item.id === detailId) ?? null;
    return (<div className="space-y-4">
      <Card title="Shared items" actions={<div className="flex items-center gap-2">
            {archivedCount > 0 && (<Button size="md" variant="secondary" onClick={() => setShowArchived((previous) => !previous)}>
                <Archive size={16} aria-hidden="true"/> {showArchived ? 'Hide archived' : `Archived (${archivedCount})`}
              </Button>)}
            <Button size="md" onClick={() => { setEditing(null); setFormOpen(true); }}>
              <Plus size={16} aria-hidden="true"/> Add item
            </Button>
          </div>}>
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-forest/40"/>
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search items…" aria-label="Search shared items" className="w-full min-h-touch rounded-control border border-forest/25 bg-white pl-9 pr-3 text-sm text-forest placeholder:text-forest/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage"/>
          </div>
          <select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value as DemoCategory | 'all')} aria-label="Filter by category" className="min-h-touch rounded-control border border-forest/25 bg-white px-3 text-sm text-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage">
            <option value="all">All categories</option>
            {DEMO_CATEGORIES.map((category) => (<option key={category} value={category}>{category}</option>))}
          </select>
        </div>
      </Card>

      {filtered.length === 0 ? (<EmptyState title={items.some((item) => item.itemKind === 'asset') ? 'No items match your filters' : 'No shared items yet'} description={items.some((item) => item.itemKind === 'asset') ? 'Try a different search or category.' : 'Add the first shared item for your household.'} action={<Button onClick={() => { setEditing(null); setFormOpen(true); }}>Add item</Button>}/>) : (<ul className="grid gap-3 sm:grid-cols-2">
          {filtered.map((item) => (<li key={item.id}>
              <Card>
                <div className="flex items-start justify-between gap-2">
                  <button type="button" onClick={() => setDetailId(item.id)} className="text-left text-sm font-semibold text-forest underline-offset-2 hover:underline">
                    {item.name}
                  </button>
                  <StatusIndicator tone={item.availableQuantity > 0 ? 'success' : 'neutral'}>{item.availableQuantity > 0 ? 'Available' : 'All in use'}</StatusIndicator>
                </div>
                <p className="mt-1 line-clamp-2 text-xs text-forest/60">{item.description || 'No description'}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <StatusIndicator tone={CATEGORY_TONE[item.category]}>{item.category}</StatusIndicator>
                  <StatusIndicator tone="neutral">{item.itemKind === 'asset' ? `${item.availableQuantity}/${item.quantity} available` : 'Asset'}</StatusIndicator>
                  <span className="text-xs text-forest/50">{item.location}</span>
                </div>
                <div className="mt-3 flex gap-2">
                  <Button variant="secondary" onClick={() => { setEditing(item); setFormOpen(true); }}>
                    <Pencil size={14} aria-hidden="true"/> Edit
                  </Button>
                  <Button variant="secondary" onClick={() => setArchiving(item)}>
                    <Archive size={14} aria-hidden="true"/> Archive
                  </Button>
                </div>
              </Card>
            </li>))}
        </ul>)}

      {/* Archived items view — history access; read-only, never deleted. */}
      {showArchived && (<Card title={`Archived items (${archivedCount})`}>
          {archivedCount === 0 ? (<EmptyState title="Nothing archived yet" description="Archived items are kept here with their history — never deleted."/>) : (<ul className="space-y-2">
              {archivedItems.map((item) => (<li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-forest/10 bg-cream px-3 py-2">
                  <div className="min-w-0">
                    <button type="button" onClick={() => setDetailId(item.id)} className="text-left text-sm font-semibold text-forest underline-offset-2 hover:underline">
                      {item.name}
                    </button>
                    <p className="text-xs text-forest/50">
                      {item.itemKind} · archived {formatDemoDate(item.archivedAt!)} by <MemberName userId={item.archivedBy!}/>
                    </p>
                  </div>
                  <StatusIndicator tone="neutral">Archived — read-only</StatusIndicator>
                </li>))}
            </ul>)}
        </Card>)}

      <ItemFormModal open={formOpen} onClose={() => setFormOpen(false)} editing={editing} onSubmit={async (input) => {
            if (editing) {
                if ((await store.actions.updateItem(editing.id, input)) === false)
                    return;
            }
            else {
                if ((await store.actions.addItem(input)) === false)
                    return;
            }
        }}/>

      <Modal open={archiving !== null} onClose={() => setArchiving(null)} title="Archive item" confirmLabel="Archive" confirmVariant="primary" onConfirm={async () => {
            if (archiving) {
                if ((await store.actions.archiveItem(archiving.id)) === false)
                    return;
            }
            setArchiving(null);
        }}>
        <p>
          Archive “{archiving?.name}”? It will be hidden from active lists but kept with its full history — nothing is deleted.
          Items with pending requests or outstanding loans cannot be archived.
        </p>
      </Modal>

      <Modal open={detail !== null} onClose={() => setDetailId(null)} title={detail ? `${detail.name}` : 'Item'}>
        {detail && (<div className="space-y-2">
            <p className="text-sm">{detail.description || 'No description provided.'}</p>
            <Field label="Kind">{detail.itemKind === 'asset' ? 'Asset (borrowable)' : 'Consumable (used up)'}</Field>
            <Field label="Category">{detail.category}</Field>
            <Field label="Location">{detail.location || 'Not set'}</Field>
            {detail.itemKind === 'asset' ? (<Field label="Availability">{detail.availableQuantity} of {detail.quantity} unit(s) available</Field>) : (<Field label="Stock">{detail.quantity} on hand (minimum {detail.minimumStock})</Field>)}
            <Field label="Added by"><MemberName userId={detail.createdBy}/></Field>
            <Field label="Added">{formatDemoDate(detail.createdAt)}</Field>
            <p className="text-xs text-forest/50">Request this item from the Requests section.</p>
          </div>)}
      </Modal>
    </div>);
}
