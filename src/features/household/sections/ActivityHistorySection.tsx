import { useMemo, useState } from 'react';
import { Card, EmptyState, StatusIndicator, type StatusTone } from '../../../components/ui';
import type { DemoActivity } from '../resource-model';
import { MemberName } from '../display';
import { formatDemoDate } from '../displayMeta';
/**
 * Resource activity history — a chronological feed of preview demo events
 * (item changes, requests, issues). Read-only display of the demo store's
 * activity log.
 */
const ACTIVITY_META: Record<DemoActivity['type'], {
    label: string;
    tone: StatusTone;
}> = {
    item_created: { label: 'Item added', tone: 'info' },
    item_updated: { label: 'Item updated', tone: 'info' },
    stock_changed: { label: 'Stock change', tone: 'warning' },
    item_removed: { label: 'Item removed (legacy)', tone: 'danger' },
    item_archived: { label: 'Item archived', tone: 'warning' },
    request_submitted: { label: 'Request submitted', tone: 'info' },
    request_resolved: { label: 'Request approved', tone: 'success' },
    request_rejected: { label: 'Request rejected', tone: 'danger' },
    request_fulfilled: { label: 'Request fulfilled', tone: 'success' },
    request_returned: { label: 'Item returned', tone: 'success' },
    issue_reported: { label: 'Issue reported', tone: 'danger' },
    issue_assigned: { label: 'Issue assigned', tone: 'warning' },
    issue_status_changed: { label: 'Issue status', tone: 'info' },
    member_departure_recovered: { label: 'Departure recovery', tone: 'warning' },
    shopping_list_created: { label: 'List created', tone: 'info' },
    shopping_list_updated: { label: 'List updated', tone: 'info' },
    shopping_list_removed: { label: 'List removed', tone: 'danger' },
    shopping_item_added: { label: 'Item added', tone: 'info' },
    shopping_item_updated: { label: 'Item updated', tone: 'info' },
    shopping_item_removed: { label: 'Item removed', tone: 'danger' },
    shopping_item_status_changed: { label: 'Status change', tone: 'info' },
    shopping_item_claimed: { label: 'Item claimed', tone: 'warning' },
    shopping_item_released: { label: 'Claim released', tone: 'info' },
    shopping_item_purchased: { label: 'Purchased', tone: 'success' },
    facility_added: { label: 'Facility added', tone: 'info' },
    facility_updated: { label: 'Facility updated', tone: 'info' },
    facility_availability_changed: { label: 'Availability change', tone: 'warning' },
    booking_created: { label: 'Booking created', tone: 'info' },
    booking_updated: { label: 'Booking rescheduled', tone: 'info' },
    booking_cancelled: { label: 'Booking cancelled', tone: 'danger' },
    booking_admin_cancelled: { label: 'Admin cancellation', tone: 'danger' },
    rule_created: { label: 'Rule created', tone: 'info' },
    rule_updated: { label: 'Rule updated', tone: 'warning' },
    rule_archived: { label: 'Rule archived', tone: 'danger' },
    rule_restored: { label: 'Rule restored', tone: 'success' },
    rule_acknowledged: { label: 'Rule acknowledged', tone: 'success' },
};
type ActivityFilter = DemoActivity['type'] | 'all';
const FILTER_OPTIONS: Array<{
    value: ActivityFilter;
    label: string;
}> = [
    { value: 'all', label: 'All activity' },
    { value: 'item_created', label: 'Items added' },
    { value: 'item_updated', label: 'Items updated' },
    { value: 'item_archived', label: 'Items archived' },
    { value: 'stock_changed', label: 'Stock changes' },
    { value: 'request_submitted', label: 'Requests submitted' },
    { value: 'request_resolved', label: 'Requests approved' },
    { value: 'request_rejected', label: 'Requests rejected' },
    { value: 'request_fulfilled', label: 'Requests fulfilled' },
    { value: 'request_returned', label: 'Items returned' },
    { value: 'issue_reported', label: 'Issues reported' },
    { value: 'issue_assigned', label: 'Issues assigned' },
    { value: 'issue_status_changed', label: 'Issue status changes' },
    { value: 'member_departure_recovered', label: 'Departure recoveries' },
    { value: 'shopping_list_created', label: 'Lists created' },
    { value: 'shopping_item_added', label: 'Shopping items added' },
    { value: 'shopping_item_purchased', label: 'Shopping purchases' },
    { value: 'booking_created', label: 'Bookings created' },
    { value: 'booking_updated', label: 'Bookings rescheduled' },
    { value: 'booking_cancelled', label: 'Bookings cancelled' },
    { value: 'booking_admin_cancelled', label: 'Admin cancellations' },
    { value: 'facility_availability_changed', label: 'Facility availability' },
    { value: 'rule_created', label: 'Rules created' },
    { value: 'rule_updated', label: 'Rules updated' },
    { value: 'rule_archived', label: 'Rules archived' },
    { value: 'rule_acknowledged', label: 'Rule acknowledgements' },
];
export function ActivityHistorySection({ activity }: {
    activity: DemoActivity[];
}) {
    const [filter, setFilter] = useState<ActivityFilter>('all');
    const filtered = useMemo(() => activity.filter((entry) => filter === 'all' || entry.type === filter), [activity, filter]);
    return (<div className="space-y-4">
      <Card title="Resource activity history">
        <select value={filter} onChange={(event) => setFilter(event.target.value as ActivityFilter)} aria-label="Filter activity by type" className="min-h-touch w-full rounded-control border border-forest/25 bg-white px-3 text-sm text-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage sm:max-w-xs">
          {FILTER_OPTIONS.map((option) => (<option key={option.value} value={option.value}>{option.label}</option>))}
        </select>
        <p className="mt-2 text-xs text-forest/50">Preview demo events only; production history will come from the approved database schema.</p>
      </Card>

      {filtered.length === 0 ? (<EmptyState title={activity.length === 0 ? 'No activity yet' : 'No activity of this type'} description={activity.length === 0 ? 'Household resource actions will appear here.' : 'Try another filter.'}/>) : (<ol className="space-y-2">
          {filtered.map((entry) => (<li key={entry.id}>
              <Card className="!px-0">
                <div className="px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <StatusIndicator tone={ACTIVITY_META[entry.type].tone}>{ACTIVITY_META[entry.type].label}</StatusIndicator>
                    <time className="text-xs text-forest/50">{formatDemoDate(entry.createdAt)}</time>
                  </div>
                  <p className="mt-1.5 text-sm text-forest/80">{entry.message}</p>
                  <p className="mt-0.5 text-xs text-forest/50">
                    by <MemberName userId={entry.actorId}/>
                  </p>
                </div>
              </Card>
            </li>))}
        </ol>)}
    </div>);
}
