import { describe, expect, it } from 'vitest'
import { DEMO_MEMBERS, createInitialDemoState, DEMO_CURRENT_USER_ID } from '../dev/household/demoData'
import { reducer } from '../dev/household/useHouseholdDemoStore'

describe('demo reducer — shared shopping lists (H-06)', () => {
  const admin = DEMO_CURRENT_USER_ID
  const member = DEMO_MEMBERS[3].userId // Joel — active

  function newList() {
    const state = createInitialDemoState()
    const withList = reducer(state, { type: 'shopping_list_created', name: 'Test list', actorId: admin })
    return { withList, listId: withList.shoppingLists[withList.shoppingLists.length - 1].id }
  }

  function withItem(overrides: Partial<{ name: string; quantity: number; estimatedPriceSen: number | null }> = {}) {
    const { withList, listId } = newList()
    const item = { name: 'Milk', quantity: 2, unit: 'bottles', estimatedPriceSen: 500, category: 'Kitchen' as const, notes: '' }
    const added = reducer(withList, { type: 'shopping_item_added', listId, item: { ...item, ...overrides }, actorId: member })
    return { added, listId, itemId: added.shoppingLists[added.shoppingLists.length - 1].items[0].id }
  }

  it('creates a list with an activity record; empty names are refused', () => {
    const state = createInitialDemoState()
    const next = reducer(state, { type: 'shopping_list_created', name: 'Party snacks', actorId: member })
    expect(next.shoppingLists.some((list) => list.name === 'Party snacks')).toBe(true)
    expect(next.shoppingLists.find((list) => list.name === 'Party snacks')!.createdBy).toBe(member)
    expect(next.activity[0].type).toBe('shopping_list_created')
    expect(reducer(next, { type: 'shopping_list_created', name: '   ', actorId: member })).toBe(next)
  })

  it('renames a list and records the change; identical/empty renames are no-ops', () => {
    const { withList, listId } = newList()
    const renamed = reducer(withList, { type: 'shopping_list_updated', listId, name: 'Renamed list', actorId: admin })
    expect(renamed.shoppingLists.find((list) => list.id === listId)!.name).toBe('Renamed list')
    expect(renamed.activity[0].type).toBe('shopping_list_updated')
    expect(renamed.activity[0].message).toContain('Renamed list')
    expect(reducer(renamed, { type: 'shopping_list_updated', listId, name: 'Renamed list', actorId: admin })).toBe(renamed)
    expect(reducer(renamed, { type: 'shopping_list_updated', listId, name: '  ', actorId: admin })).toBe(renamed)
  })

  it('removes a list and records the removal', () => {
    const { withList, listId } = newList()
    const removed = reducer(withList, { type: 'shopping_list_removed', listId, actorId: admin })
    expect(removed.shoppingLists.some((list) => list.id === listId)).toBe(false)
    expect(removed.activity[0].type).toBe('shopping_list_removed')
  })

  it('adds items with addedBy attribution; invalid items are refused', () => {
    const { withList, listId } = newList()
    const added = reducer(withList, { type: 'shopping_item_added', listId, item: { name: 'Milk', quantity: 2, unit: 'bottles', estimatedPriceSen: 500, category: 'Kitchen', notes: '' }, actorId: member })
    const item = added.shoppingLists.find((list) => list.id === listId)!.items[0]
    expect(item.addedBy).toBe(member)
    expect(item.status).toBe('needed')
    expect(added.activity[0].type).toBe('shopping_item_added')
    expect(reducer(added, { type: 'shopping_item_added', listId, item: { name: '  ', quantity: 2, unit: 'bottles', estimatedPriceSen: null, category: null, notes: '' }, actorId: member })).toBe(added)
    expect(reducer(added, { type: 'shopping_item_added', listId, item: { name: 'X', quantity: 0, unit: '', estimatedPriceSen: null, category: null, notes: '' }, actorId: member })).toBe(added)
  })

  it('edits and removes items with activity records', () => {
    const { added, listId, itemId } = withItem()
    const edited = reducer(added, { type: 'shopping_item_updated', listId, itemId, patch: { quantity: 4, notes: 'lactose free' }, actorId: admin })
    const item = edited.shoppingLists.find((list) => list.id === listId)!.items.find((entry) => entry.id === itemId)!
    expect(item.quantity).toBe(4)
    expect(item.notes).toBe('lactose free')
    expect(edited.activity[0].type).toBe('shopping_item_updated')
    expect(reducer(added, { type: 'shopping_item_updated', listId, itemId, patch: { name: ' ' }, actorId: admin })).toBe(added)
    const removed = reducer(edited, { type: 'shopping_item_removed', listId, itemId, actorId: admin })
    expect(removed.shoppingLists.find((list) => list.id === listId)!.items.some((entry) => entry.id === itemId)).toBe(false)
    expect(removed.activity[0].type).toBe('shopping_item_removed')
  })

  it('marks purchased with buyer attribution; un-purchasing clears attribution; inventory untouched', () => {
    const { added, listId, itemId } = withItem()
    const inventoryBefore = added.items
    const purchased = reducer(added, { type: 'shopping_item_status_set', listId, itemId, status: 'purchased', actorId: member })
    const item = purchased.shoppingLists.find((list) => list.id === listId)!.items.find((entry) => entry.id === itemId)!
    expect(item.status).toBe('purchased')
    expect(item.purchasedBy).toBe(member)
    expect(item.purchasedAt).not.toBeNull()
    expect(purchased.activity[0].type).toBe('shopping_item_status_changed')
    // Inventory is never touched by shopping purchases.
    expect(purchased.items).toEqual(inventoryBefore)
    const reset = reducer(purchased, { type: 'shopping_item_status_set', listId, itemId, status: 'needed', actorId: admin })
    const resetItem = reset.shoppingLists.find((list) => list.id === listId)!.items.find((entry) => entry.id === itemId)!
    expect(resetItem.purchasedBy).toBeNull()
    expect(resetItem.purchasedAt).toBeNull()
  })

  it('supports claiming and releasing; other members cannot claim a taken item', () => {
    const { added, listId, itemId } = withItem()
    const claimed = reducer(added, { type: 'shopping_item_claim_toggled', listId, itemId, actorId: member })
    expect(claimed.shoppingLists.find((list) => list.id === listId)!.items.find((entry) => entry.id === itemId)!.claimedBy).toBe(member)
    expect(claimed.activity[0].type).toBe('shopping_item_claimed')
    expect(reducer(claimed, { type: 'shopping_item_claim_toggled', listId, itemId, actorId: admin })).toBe(claimed)
    const released = reducer(claimed, { type: 'shopping_item_claim_toggled', listId, itemId, actorId: member })
    expect(released.shoppingLists.find((list) => list.id === listId)!.items.find((entry) => entry.id === itemId)!.claimedBy).toBeNull()
    expect(released.activity[0].type).toBe('shopping_item_released')
    const purchased = reducer(added, { type: 'shopping_item_status_set', listId, itemId, status: 'purchased', actorId: member })
    expect(reducer(purchased, { type: 'shopping_item_claim_toggled', listId, itemId, actorId: member })).toBe(purchased)
  })

  it('cost calculation sums quantity × price in sen and reports nothing when no estimates', () => {
    const { added, listId } = withItem({ quantity: 3, estimatedPriceSen: 250 })
    const list = added.shoppingLists.find((entry) => entry.id === listId)!
    const priced = list.items.filter((item) => item.estimatedPriceSen !== null)
    expect(priced.length).toBeGreaterThan(0)
    const total = priced.reduce((sum, item) => sum + (item.estimatedPriceSen ?? 0) * item.quantity, 0)
    expect(total).toBe(750) // 3 × 250 sen, integer arithmetic
    const { withList, listId: emptyListId } = newList()
    expect(withList.shoppingLists.find((entry) => entry.id === emptyListId)!.items.filter((item) => item.estimatedPriceSen !== null).length).toBe(0)
  })
})
