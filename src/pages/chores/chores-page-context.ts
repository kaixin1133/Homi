/**
 * Chores page state contract and helpers (non-component exports).
 *
 * Split from ChoresPageProvider.tsx so react-refresh rules stay satisfied:
 * this file holds only types, the context, and the pure filter helper.
 */
import { createContext, useContext } from 'react'
import type { ChoreCardData } from '../../types/chores-ui'
import type { ChoreDraft, UseChoresDemoStateReturn } from '../../hooks/useChoresDemoState'

export type Overlay =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; choreId: string }
  | { kind: 'detail'; assignmentId: string }

export interface ChoresPageContextValue {
  chores: UseChoresDemoStateReturn
  overlay: Overlay
  openCreate: () => void
  openEdit: (choreId: string) => void
  openDetail: (assignmentId: string) => void
  closeOverlay: () => void
  submitDraft: (draft: ChoreDraft) => void
  completeChore: (assignmentId: string) => void
  applyAllocation: UseChoresDemoStateReturn['applyAllocation']
}

export const ChoresPageContext = createContext<ChoresPageContextValue | null>(null)

/** Access to the shared chores page state (demo household + overlays). */
export function useChoresPage(): ChoresPageContextValue {
  const value = useContext(ChoresPageContext)
  if (value === null) throw new Error('useChoresPage must be used within ChoresPageProvider')
  return value
}

/** Filters chore cards by scope (all/mine) and status. */
export function filterChoreCards(
  cards: ChoreCardData[],
  currentUserId: string,
  scope: 'all' | 'mine',
  status: 'all' | 'pending' | 'completed' | 'overdue',
): ChoreCardData[] {
  return cards.filter((card) => {
    if (scope === 'mine' && card.assignment.assigneeId !== currentUserId) return false
    if (status !== 'all' && card.status !== status) return false
    return true
  })
}
