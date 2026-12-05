import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { useChoresDemoState, type ChoreDraft, type MutationResult, type UseChoresDemoStateReturn } from '../../hooks/useChoresDemoState'
import { ChoresPageContext, type ChoresPageContextValue, type Overlay } from './chores-page-context'

/**
 * Holds the household chore state and the overlay (create/edit/detail) state
 * shared by all Chores page tabs. The default data source is the demo state
 * (dev previews); the production page injects the household-context adapter
 * through `stateSource`. Nothing here is persisted.
 */
export function ChoresPageProvider({
  children,
  stateSource,
}: {
  children: ReactNode
  /** State source override (production /chores uses useHouseholdChoresState). */
  stateSource?: () => UseChoresDemoStateReturn
}) {
  const chores = (stateSource ?? useChoresDemoState)()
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
      openArchiveConfirm: (choreId: string) => setOverlay({ kind: 'archive-confirm', choreId }),
      openAssign: (choreId: string, dueDate: string, missed: boolean) =>
        setOverlay({ kind: 'assign', choreId, dueDate, missed }),
      closeOverlay: () => setOverlay({ kind: 'none' }),
      submitDraft,
      completeChore,
      applyAllocation: chores.applyAllocation,
      confirmArchive: () => {
        if (overlay.kind !== 'archive-confirm') return
        chores.archiveChore(overlay.choreId)
        setOverlay({ kind: 'none' })
      },
      assignTo: (memberId: string): MutationResult => {
        if (overlay.kind !== 'assign') return { ok: false, message: 'Nothing to assign.' }
        return chores.assignOccurrence(overlay.choreId, memberId, overlay.dueDate)
      },
    }),
    [chores, overlay, submitDraft, completeChore],
  )

  return <ChoresPageContext.Provider value={value}>{children}</ChoresPageContext.Provider>
}
