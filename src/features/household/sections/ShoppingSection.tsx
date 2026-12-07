import { ResourceModal as Modal } from '../ResourceModal'
import { useResourceIdentity } from '../resource-identity';
import { useMemo, useState } from 'react';
import { Check, Pencil, Plus, ShoppingBasket, Trash2, X } from 'lucide-react';
import { Button, Card, EmptyState,  StatusIndicator, TextInput, SelectInput } from '../../../components/ui';
import { DEMO_CATEGORIES, type DemoCategory, type DemoShoppingItem, type DemoShoppingItemStatus, type DemoShoppingList } from '../resource-model';
import type { HouseholdDemoStore } from '../resource-store.types';
import { MemberName } from '../display';
import { formatDemoDate } from '../displayMeta';
/**
 * H-06 — Shared Shopping Lists section (demo). Deliberately separate from
 * inventory: purchasing here never changes stock, and no finance transactions
 * are created. Prices are integer sen, formatted here for preview only.
 */
function formatSen(sen: number | null): string {
    return sen === null ? '—' : `RM ${(sen / 100).toFixed(2)}`;
}
const STATUS_META: Record<DemoShoppingItemStatus, {
    label: string;
    tone: 'info' | 'success' | 'danger';
}> = {
    needed: { label: 'Needed', tone: 'info' },
    purchased: { label: 'Purchased', tone: 'success' },
    unavailable: { label: 'Unavailable', tone: 'danger' },
};
function StatusBadge({ status }: {
    status: DemoShoppingItemStatus;
}) {
    return <StatusIndicator tone={STATUS_META[status].tone}>{STATUS_META[status].label}</StatusIndicator>;
}
/** Estimated total in sen for a list (sum of quantity × unit price where estimated). */
function listEstimatedTotalSen(list: DemoShoppingList): number | null {
    const withPrice = list.items.filter((item) => item.estimatedPriceSen !== null);
    if (withPrice.length === 0)
        return null;
    return withPrice.reduce((total, item) => total + (item.estimatedPriceSen ?? 0) * item.quantity, 0);
}
interface ItemFormValues {
    name: string;
    quantity: string;
    unit: string;
    estimatedPrice: string;
    category: DemoCategory | '';
    notes: string;
}
function validateItemForm(values: ItemFormValues): {
    name?: string;
    quantity?: string;
    estimatedPrice?: string;
} {
    const errors: {
        name?: string;
        quantity?: string;
        estimatedPrice?: string;
    } = {};
    if (!values.name.trim())
        errors.name = 'Item name is required.';
    else if (values.name.trim().length > 120)
        errors.name = 'Item name must be 120 characters or fewer.';
    const qty = Number(values.quantity);
    if (!Number.isInteger(qty) || qty < 1)
        errors.quantity = 'Quantity must be a whole number of 1 or more.';
    if (values.estimatedPrice.trim() !== '') {
        const price = Number(values.estimatedPrice);
        if (!Number.isFinite(price) || price < 0)
            errors.estimatedPrice = 'Estimated price must be 0 or more.';
    }
    return errors;
}
interface ItemFormModalProps {
    open: boolean;
    onClose: () => void;
    onSubmit: (input: {
        name: string;
        quantity: number;
        unit: string;
        estimatedPriceSen: number | null;
        category: DemoCategory | null;
        notes: string;
    }) => Promise<boolean | void>;
    editing: DemoShoppingItem | null;
}
function ItemFormModal({ open, onClose, onSubmit, editing }: ItemFormModalProps) {
    const [values, setValues] = useState<ItemFormValues>(() => editing
        ? { name: editing.name, quantity: String(editing.quantity), unit: editing.unit, estimatedPrice: editing.estimatedPriceSen === null ? '' : String(editing.estimatedPriceSen / 100), category: editing.category ?? '', notes: editing.notes }
        : { name: '', quantity: '1', unit: 'pieces', estimatedPrice: '', category: '', notes: '' });
    const [errors, setErrors] = useState<ReturnType<typeof validateItemForm>>({});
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
                quantity: Number(values.quantity),
                unit: values.unit.trim() || 'pieces',
                estimatedPriceSen: values.estimatedPrice.trim() === '' ? null : Math.round(Number(values.estimatedPrice) * 100),
                category: values.category === '' ? null : values.category,
                notes: values.notes.trim(),
            })) === false)
                return;
        }
        onClose();
    };
    return (<Modal open={open} onClose={onClose} title={editing ? 'Edit shopping item' : 'Add shopping item'} confirmLabel={editing ? 'Save changes' : 'Add item'} onConfirm={handleSubmit}>
      <div className="space-y-3">
        <TextInput label="Item name" value={values.name} onChange={(event) => set('name', event.target.value)} error={errors.name} maxLength={120} placeholder="e.g. Eggs"/>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextInput label="Quantity" type="number" min={1} value={values.quantity} onChange={(event) => set('quantity', event.target.value)} error={errors.quantity}/>
          <TextInput label="Unit" value={values.unit} onChange={(event) => set('unit', event.target.value)} placeholder="e.g. packs, trays"/>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextInput label="Estimated price (RM, optional)" type="number" min={0} step="0.01" value={values.estimatedPrice} onChange={(event) => set('estimatedPrice', event.target.value)} error={errors.estimatedPrice} placeholder="per unit"/>
          <SelectInput label="Category (optional)" value={values.category} onChange={(event) => set('category', event.target.value as DemoCategory)}>
            <option value="">No category</option>
            {DEMO_CATEGORIES.map((category) => (<option key={category} value={category}>{category}</option>))}
          </SelectInput>
        </div>
        <TextInput label="Notes (optional)" value={values.notes} onChange={(event) => set('notes', event.target.value)} placeholder="Anything the buyer should know"/>
        <p className="text-xs text-forest/50">Preview only — saved to local demo state, not the database. Prices are estimates; buying here never changes inventory stock.</p>
      </div>
    </Modal>);
}
interface ListNameModalProps {
    open: boolean;
    onClose: () => void;
    onSubmit: (name: string) => Promise<boolean | void>;
    title: string;
    initialName?: string;
    confirmLabel: string;
}
function ListNameModal({ open, onClose, onSubmit, title, initialName = '', confirmLabel }: ListNameModalProps) {
    const [name, setName] = useState(initialName);
    const [error, setError] = useState<string | undefined>(undefined);
    return (<Modal open={open} onClose={onClose} title={title} confirmLabel={confirmLabel} onConfirm={async () => {
            if (!name.trim()) {
                setError('List name is required.');
                return;
            }
            {
                if ((await onSubmit(name.trim())) === false)
                    return;
            }
            onClose();
            setName('');
            setError(undefined);
        }}>
      <div className="space-y-3">
        <TextInput label="List name" value={name} onChange={(event) => { setName(event.target.value); setError(undefined); }} error={error} maxLength={120} placeholder="e.g. Weekly groceries"/>
        <p className="text-xs text-forest/50">Preview only — local demo state.</p>
      </div>
    </Modal>);
}
type StatusFilter = DemoShoppingItemStatus | 'all';
type CategoryFilter = DemoCategory | 'all';
export function ShoppingSection({ store }: {
    store: HouseholdDemoStore;
}) {
    const { currentUserId: DEMO_CURRENT_USER_ID, memberName: demoMemberName } = useResourceIdentity();
    const { shoppingLists } = store.state;
    const [activeListId, setActiveListId] = useState<string | null>(shoppingLists[0]?.id ?? null);
    const [createOpen, setCreateOpen] = useState(false);
    const [renaming, setRenaming] = useState<DemoShoppingList | null>(null);
    const [removingList, setRemovingList] = useState<DemoShoppingList | null>(null);
    const [itemFormOpen, setItemFormOpen] = useState(false);
    const [editingItem, setEditingItem] = useState<DemoShoppingItem | null>(null);
    const [removingItem, setRemovingItem] = useState<{
        listId: string;
        item: DemoShoppingItem;
    } | null>(null);
    const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
    const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
    const activeList = shoppingLists.find((entry) => entry.id === activeListId) ?? null;
    const filteredItems = useMemo(() => (activeList?.items ?? []).filter((item) => {
        if (statusFilter !== 'all' && item.status !== statusFilter)
            return false;
        if (categoryFilter !== 'all' && item.category !== categoryFilter)
            return false;
        return true;
    }), [activeList, statusFilter, categoryFilter]);
    const totalSen = activeList ? listEstimatedTotalSen(activeList) : null;
    const purchasedCount = activeList?.items.filter((item) => item.status === 'purchased').length ?? 0;
    return (<div className="space-y-4">
      {/* List management */}
      <Card title="Shopping lists" actions={<Button onClick={() => setCreateOpen(true)}><Plus size={16} aria-hidden="true"/> New list</Button>}>
        {shoppingLists.length === 0 ? (<EmptyState title="No shopping lists yet" description="Create a shared list so your household can plan purchases together." action={<Button onClick={() => setCreateOpen(true)}>Create list</Button>}/>) : (<ul className="space-y-2">
            {shoppingLists.map((list) => {
                const purchased = list.items.filter((item) => item.status === 'purchased').length;
                return (<li key={list.id} className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-forest/10 bg-cream px-3 py-2">
                  <button type="button" onClick={() => setActiveListId(list.id)} className={`text-left text-sm font-semibold underline-offset-2 hover:underline ${list.id === activeListId ? 'text-forest underline' : 'text-forest/70'}`}>
                    {list.name}
                  </button>
                  <div className="flex items-center gap-2">
                    <StatusIndicator tone="neutral">{purchased}/{list.items.length} bought</StatusIndicator>
                    <Button variant="secondary" aria-label={`Rename list ${list.name}`} onClick={() => setRenaming(list)}>
                      <Pencil size={14} aria-hidden="true"/>
                    </Button>
                    <Button variant="secondary" aria-label={`Remove list ${list.name}`} onClick={() => setRemovingList(list)}>
                      <Trash2 size={14} aria-hidden="true"/>
                    </Button>
                  </div>
                </li>);
            })}
          </ul>)}
      </Card>

      {activeList && (<>
          {/* Progress + estimated total */}
          <Card title={`Items in “${activeList.name}”`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <StatusIndicator tone="info">Progress: {purchasedCount}/{activeList.items.length} purchased</StatusIndicator>
              <StatusIndicator tone="success">Estimated total: {totalSen === null ? 'no estimates yet' : formatSen(totalSen)}</StatusIndicator>
            </div>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as StatusFilter)} aria-label="Filter items by status" className="min-h-touch w-full rounded-control border border-forest/25 bg-white px-3 text-sm text-forest sm:max-w-[45%]">
                <option value="all">All statuses</option>
                <option value="needed">Needed</option>
                <option value="purchased">Purchased</option>
                <option value="unavailable">Unavailable</option>
              </select>
              <select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value as CategoryFilter)} aria-label="Filter items by category" className="min-h-touch w-full rounded-control border border-forest/25 bg-white px-3 text-sm text-forest sm:max-w-[45%]">
                <option value="all">All categories</option>
                {DEMO_CATEGORIES.map((category) => (<option key={category} value={category}>{category}</option>))}
              </select>
              <Button className="sm:ml-auto" onClick={() => { setEditingItem(null); setItemFormOpen(true); }}><Plus size={16} aria-hidden="true"/> Add item</Button>
            </div>
          </Card>

          {/* Items */}
          {filteredItems.length === 0 ? (<EmptyState title={activeList.items.length === 0 ? 'No items in this list yet' : 'No items match your filters'} description={activeList.items.length === 0 ? 'Add the first item the household needs.' : 'Try a different status or category filter.'} action={activeList.items.length === 0 ? <Button onClick={() => { setEditingItem(null); setItemFormOpen(true); }}>Add item</Button> : undefined}/>) : (<ul className="space-y-3">
              {filteredItems.map((item) => (<li key={item.id}>
                  <Card>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className={`text-sm font-semibold ${item.status === 'purchased' ? 'text-forest/50 line-through' : 'text-forest'}`}>{item.name}</p>
                        <p className="text-xs text-forest/60">{item.quantity} {item.unit} · est. {formatSen(item.estimatedPriceSen)}{item.category ? ` · ${item.category}` : ''}</p>
                        {item.notes && <p className="mt-1 text-xs text-forest/60">“{item.notes}”</p>}
                        <p className="mt-1 text-xs text-forest/50">
                          Added by <MemberName userId={item.addedBy}/>
                          {item.claimedBy && <> · claimed by <MemberName userId={item.claimedBy}/></>}
                          {item.purchasedBy && <> · purchased by <MemberName userId={item.purchasedBy}/> {formatDemoDate(item.purchasedAt!)}</>}
                        </p>
                      </div>
                      <StatusBadge status={item.status}/>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {item.status === 'needed' && (item.claimedBy === DEMO_CURRENT_USER_ID ? (<Button variant="secondary" onClick={async () => await store.actions.toggleShoppingItemClaim(activeList.id, item.id)}>Release claim</Button>) : item.claimedBy === null ? (<Button variant="secondary" onClick={async () => await store.actions.toggleShoppingItemClaim(activeList.id, item.id)}>Claim to buy</Button>) : (<StatusIndicator tone="warning">Claimed by {demoMemberName(item.claimedBy).replace(' (demo)', '')}</StatusIndicator>))}
                      {item.status !== 'purchased' && (<Button onClick={async () => await store.actions.setShoppingItemStatus(activeList.id, item.id, 'purchased')}>
                          <Check size={14} aria-hidden="true"/> Mark purchased
                        </Button>)}
                      {item.status === 'purchased' && (<Button variant="secondary" onClick={async () => await store.actions.setShoppingItemStatus(activeList.id, item.id, 'needed')}>Mark needed again</Button>)}
                      {item.status === 'needed' && (<Button variant="secondary" onClick={async () => await store.actions.setShoppingItemStatus(activeList.id, item.id, 'unavailable')}>
                          <X size={14} aria-hidden="true"/> Unavailable
                        </Button>)}
                      <Button variant="secondary" onClick={() => { setEditingItem(item); setItemFormOpen(true); }}>
                        <Pencil size={14} aria-hidden="true"/> Edit
                      </Button>
                      <Button variant="secondary" onClick={() => setRemovingItem({ listId: activeList.id, item })}>
                        <Trash2 size={14} aria-hidden="true"/> Remove
                      </Button>
                    </div>
                  </Card>
                </li>))}
            </ul>)}
        </>)}

      {/* List creation / rename / removal */}
      <ListNameModal open={createOpen} onClose={() => setCreateOpen(false)} title="New shopping list" confirmLabel="Create list" onSubmit={async (name) => await store.actions.createShoppingList(name)}/>
      {renaming && (<ListNameModal key={renaming.id} open onClose={() => setRenaming(null)} title={`Rename “${renaming.name}”`} confirmLabel="Save name" initialName={renaming.name} onSubmit={async (name) => await store.actions.renameShoppingList(renaming.id, name)}/>)}
      <Modal open={removingList !== null} onClose={() => setRemovingList(null)} title="Remove shopping list" confirmLabel="Remove list" onConfirm={async () => {
            if (removingList) {
                {
                    if ((await store.actions.removeShoppingList(removingList.id)) === false)
                        return;
                }
                if (activeListId === removingList.id)
                    setActiveListId(shoppingLists.find((entry) => entry.id !== removingList.id)?.id ?? null);
            }
            setRemovingList(null);
        }}>
        <p>Remove “{removingList?.name}” and its {removingList?.items.length ?? 0} item(s)? This removes the list from the demo store — the removal itself is recorded in activity history.</p>
      </Modal>

      {/* Item form + removal */}
      <ItemFormModal open={itemFormOpen} onClose={() => setItemFormOpen(false)} editing={editingItem} onSubmit={async (input) => {
            if (!activeList)
                return;
            if (editingItem) {
                if ((await store.actions.updateShoppingItem(activeList.id, editingItem.id, input)) === false)
                    return;
            }
            else {
                if ((await store.actions.addShoppingItem(activeList.id, input)) === false)
                    return;
            }
        }}/>
      <Modal open={removingItem !== null} onClose={() => setRemovingItem(null)} title="Remove shopping item" confirmLabel="Remove item" onConfirm={async () => {
            if (removingItem) {
                if ((await store.actions.removeShoppingItem(removingItem.listId, removingItem.item.id)) === false)
                    return;
            }
            setRemovingItem(null);
        }}>
        <p>Remove “{removingItem?.item.name}” from “{shoppingLists.find((entry) => entry.id === removingItem?.listId)?.name}”? Its history entry stays in activity.</p>
      </Modal>

      <p className="text-xs text-forest/50"><ShoppingBasket size={12} className="mr-1 inline" aria-hidden="true"/> Demo note: purchasing shopping items never updates Shared Inventory stock and creates no finance records — the modules stay separate by design.</p>
    </div>);
}
