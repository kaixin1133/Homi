import type { DemoCategory, DemoIssueCategory, DemoIssuePriority, DemoIssueStatus, DemoItemKind, DemoRequestStatus } from './resource-model'

/**
 * Pure form-validation helpers for the Household preview. Same rules the
 * future production forms should enforce; kept framework-free for direct
 * unit testing.
 */

export interface ItemFormValues {
  name: string
  description: string
  category: DemoCategory | ''
  location: string
  itemKind: DemoItemKind | ''
  quantity: string
  minimumStock: string
}

export type ItemFormErrors = Partial<Record<'name' | 'category' | 'itemKind' | 'quantity' | 'minimumStock', string>>

export function validateItemForm(values: ItemFormValues): ItemFormErrors {
  const errors: ItemFormErrors = {}
  const name = values.name.trim()
  if (!name) errors.name = 'Item name is required.'
  else if (name.length > 120) errors.name = 'Item name must be 120 characters or fewer.'

  if (!values.category) errors.category = 'Select a category.'
  if (!values.itemKind) errors.itemKind = 'Choose asset or consumable.'

  const quantity = Number(values.quantity)
  if (!Number.isInteger(quantity) || quantity < 0) errors.quantity = 'Quantity must be a whole number of 0 or more.'
  if (values.itemKind === 'consumable') {
    const minimumStock = Number(values.minimumStock)
    if (!Number.isInteger(minimumStock) || minimumStock < 0) errors.minimumStock = 'Minimum stock must be a whole number of 0 or more.'
    else if (!errors.quantity && quantity > 0 && minimumStock > quantity) errors.minimumStock = 'Minimum stock cannot exceed the current quantity.'
  }
  return errors
}

export interface RequestFormValues {
  itemId: string
  quantity: string
  note: string
}

export type RequestFormErrors = Partial<Record<'itemId' | 'quantity' | 'note', string>>

/** Maximum quantity available for the selected item (stock for consumables, availability for assets). */
export function maxRequestableQuantity(item: { itemKind: DemoItemKind; quantity: number; availableQuantity: number }): number {
  return item.itemKind === 'consumable' ? item.quantity : item.availableQuantity
}

export function validateRequestForm(values: RequestFormValues, item?: { itemKind: DemoItemKind; quantity: number; availableQuantity: number }): RequestFormErrors {
  const errors: RequestFormErrors = {}
  if (!values.itemId) errors.itemId = 'Choose an item to request.'
  const quantity = Number(values.quantity)
  if (!Number.isInteger(quantity) || quantity < 1) errors.quantity = 'Quantity must be a whole number of 1 or more.'
  else if (item && quantity > maxRequestableQuantity(item)) errors.quantity = `Only ${maxRequestableQuantity(item)} unit(s) available.`
  const note = values.note.trim()
  if (!note) errors.note = 'A short note helps members respond.'
  else if (note.length > 200) errors.note = 'Note must be 200 characters or fewer.'
  return errors
}

export interface IssueFormValues {
  title: string
  description: string
  category: DemoIssueCategory | ''
  priority: DemoIssuePriority | ''
}

export type IssueFormErrors = Partial<Record<'title' | 'description' | 'category' | 'priority', string>>

export function validateIssueForm(values: IssueFormValues): IssueFormErrors {
  const errors: IssueFormErrors = {}
  const title = values.title.trim()
  if (!title) errors.title = 'Issue title is required.'
  else if (title.length > 120) errors.title = 'Title must be 120 characters or fewer.'
  const description = values.description.trim()
  if (!description) errors.description = 'Describe the problem so members can act on it.'
  if (!values.category) errors.category = 'Select a category.'
  if (!values.priority) errors.priority = 'Select a priority.'
  return errors
}

export const REQUEST_STATUS_FILTERS: Array<DemoRequestStatus | 'all'> = ['all', 'pending', 'approved', 'borrowed', 'fulfilled', 'cancelled', 'rejected', 'returned']
export const ISSUE_STATUS_FILTERS: Array<DemoIssueStatus | 'all'> = ['all', 'open', 'in_progress', 'resolved', 'closed']
