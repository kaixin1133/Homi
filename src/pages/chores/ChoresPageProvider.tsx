import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { useChoresDemoState, type ChoreDraft } from '../../hooks/useChoresDemoState'
import { ChoresPageContext, type ChoresPageContextValue, type Overlay } from './chores-page-context'

/**
 * Holds the demo household state and the overlay (create/edit/detail) state
 * shared by all Chores page tabs. Demo only — nothing is persisted.
 */
export function ChoresPageProvider({ children }: { children: ReactNode }) {
  const chores = useChoresDemoState()
  const [overlay, setOverlay] = useState<Overlay>({ kind: 'none' })

  const submitDraft = useCallback(
    (draft: ChoreDraft) => {
      if (overlay.kind === 'edit') {
        chores.editChore(overlay.choreId, draft)
      } else {
        chores.addChore(draft)
      }
      setOverlay({ kind: 'none' })
    },
    [overlay, chores],
  )

  const completeChore = useCallback(
    (assignmentId: string): void => {
      // Records the completion (awards points exactly once). The overlay is
      // NOT closed here: ChoreDetail plays the completion beat and closes
      // itself, so the parent stays out of the animation choreography.
      chores.completeChore(assignmentId)
    },
    [chores],
  )

  const value = useMemo<ChoresPageContextValue>(
    () => ({
      chores,
      overlay,
      openCreate: () => setOverlay({ kind: 'create' }),
      openEdit: (choreId: string) => setOverlay({ kind: 'edit', choreId }),
      openDetail: (assignmentId: string) => setOverlay({ kind: 'detail', assignmentId }),
      closeOverlay: () => setOverlay({ kind: 'none' }),
      submitDraft,
      completeChore,
      applyAllocation: chores.applyAllocation,
    }),
    [chores, overlay, submitDraft, completeChore],
  )

  return <ChoresPageContext.Provider value={value}>{children}</ChoresPageContext.Provider>
}
