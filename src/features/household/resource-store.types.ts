import type { HouseholdDemoStore as PreviewStore } from '../../dev/household/useHouseholdDemoStore'
export type { AddItemInput } from '../../dev/household/useHouseholdDemoStore'

/** Presentation-compatible adapter for Developer 04's existing sections. */
export type HouseholdDemoStore = Omit<PreviewStore, 'actions'> & {
  actions: { [K in keyof PreviewStore['actions']]: (...args: Parameters<PreviewStore['actions'][K]>) => Promise<boolean> }
}
