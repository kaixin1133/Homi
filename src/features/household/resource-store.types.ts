import type { HouseholdDemoStore as PreviewStore } from '../../dev/household/useHouseholdDemoStore'
export type { AddItemInput } from '../../dev/household/useHouseholdDemoStore'

/** Presentation-compatible adapter for Developer 04's existing sections. */
export type HouseholdDemoStore = Omit<PreviewStore, 'actions' | 'state'> & {
  state: import('./resource-model').DemoState
  actions: { [K in keyof PreviewStore['actions']]: (...args: Parameters<PreviewStore['actions'][K]>) => Promise<boolean> }
    & { reconcileDepartedLoan: (requestId: string, resolution: 'returned' | 'lost', note: string) => Promise<boolean> }
}
