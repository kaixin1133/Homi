import { ResourceModal as Modal } from '../ResourceModal'
import { useMemo, useState } from 'react';
import { Minus, Plus, Search } from 'lucide-react';
import { Button, Card, EmptyState,  TextInput } from '../../../components/ui';
import type { HouseholdDemoStore } from '../resource-store.types';
import { StockStatusBadge } from '../display';
/**
 * Supplies & stock tracking section. Stock status is DERIVED from quantity
 * and minimum-stock threshold (never stored or edited) — matching the rule
 * proposed for the production schema. Adjustments are household-scoped.
 */
interface AdjustModalState {
    itemId: string;
    itemName: string;
    delta: 1 | -1;
}
export function SuppliesSection({ store }: {
    store: HouseholdDemoStore;
}) {
    const { items } = store.state;
    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState<'all' | 'in_stock' | 'low' | 'out'>('all');
    const [adjusting, setAdjusting] = useState<AdjustModalState | null>(null);
    const [reason, setReason] = useState('');
    const supplies = useMemo(() => {
        const query = search.trim().toLowerCase();
        return items
            .filter((item) => item.itemKind === 'consumable')
            .filter((item) => {
            if (statusFilter === 'all')
                return true;
            if (statusFilter === 'out')
                return item.quantity <= 0;
            if (statusFilter === 'low')
                return item.quantity > 0 && item.quantity <= item.minimumStock;
            return item.quantity > item.minimumStock;
        })
            .filter((item) => !query || item.name.toLowerCase().includes(query) || item.location.toLowerCase().includes(query));
    }, [items, search, statusFilter]);
    const totalSupplies = items.filter((item) => item.itemKind === 'consumable').length;
    return (<div className="space-y-4">
      <Card title="Supplies & stock">
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-forest/40"/>
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search supplies…" aria-label="Search supplies" className="w-full min-h-touch rounded-control border border-forest/25 bg-white pl-9 pr-3 text-sm text-forest placeholder:text-forest/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage"/>
          </div>
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)} aria-label="Filter by stock status" className="min-h-touch rounded-control border border-forest/25 bg-white px-3 text-sm text-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage">
            <option value="all">All stock statuses</option>
            <option value="in_stock">In stock</option>
            <option value="low">Low stock</option>
            <option value="out">Out of stock</option>
          </select>
        </div>
        <p className="mt-3 text-xs text-forest/50">
          {totalSupplies === 0
            ? 'Add consumables from the Shared Items section to track them here.'
            : 'Stock status is derived from quantity and the minimum-stock threshold — it is never edited directly. Preview adjustments update local demo state only.'}
        </p>
      </Card>

      {supplies.length === 0 ? (<EmptyState title={totalSupplies === 0 ? 'No tracked supplies yet' : 'No supplies match your filters'} description={totalSupplies === 0 ? 'Consumables like dish soap or toilet paper can be tracked here once added.' : 'Try a different search or stock-status filter.'}/>) : (<ul className="space-y-3">
          {supplies.map((item) => (<li key={item.id}>
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-forest">{item.name}</p>
                    <p className="text-xs text-forest/50">{item.location}</p>
                  </div>
                  <StockStatusBadge quantity={item.quantity} minimumStock={item.minimumStock}/>
                </div>
                <div className="mt-3 flex items-center justify-between gap-3">
                  <p className="text-sm text-forest/70">
                    Quantity <span className="font-semibold text-forest">{item.quantity}</span> · minimum{' '}
                    <span className="font-semibold text-forest">{item.minimumStock}</span>
                  </p>
                  <div className="flex gap-2">
                    <Button variant="secondary" aria-label={`Use one ${item.name}`} onClick={() => setAdjusting({ itemId: item.id, itemName: item.name, delta: -1 })}>
                      <Minus size={14} aria-hidden="true"/> Use 1
                    </Button>
                    <Button aria-label={`Restock one ${item.name}`} onClick={() => setAdjusting({ itemId: item.id, itemName: item.name, delta: 1 })}>
                      <Plus size={14} aria-hidden="true"/> Restock 1
                    </Button>
                  </div>
                </div>
              </Card>
            </li>))}
        </ul>)}

      <Modal open={adjusting !== null} onClose={() => setAdjusting(null)} title={adjusting?.delta === 1 ? `Restock ${adjusting?.itemName}` : `Record usage of ${adjusting?.itemName}`} confirmLabel={adjusting?.delta === 1 ? 'Record restock' : 'Record usage'} onConfirm={async () => {
            if (adjusting) {
                if ((await store.actions.adjustStock({ itemId: adjusting.itemId, delta: adjusting.delta, reason: reason.trim() })) === false)
                    return;
            }
            setAdjusting(null);
            setReason('');
        }}>
        <div className="space-y-3">
          <p>
            {adjusting?.delta === 1
            ? `Adds 1 to the quantity of “${adjusting?.itemName}”.`
            : `Subtracts 1 from the quantity of “${adjusting?.itemName}” (never below zero).`}
          </p>
          <TextInput label="Reason (optional)" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={120} placeholder="e.g. weekly groceries"/>
          <p className="text-xs text-forest/50">Preview only — no database update.</p>
        </div>
      </Modal>
    </div>);
}
