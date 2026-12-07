import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { useChoresDemoState, type ChoreDraft, type MutationResult, type UseChoresDemoStateReturn } from '../../hooks/useChoresDemoState'
import { ChoresPageContext, openAssigneeId, type ChoresPageContextValue, type Overlay } from './chores-page-context'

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
  const [mutationError, setMutationError] = useState<string | null>(null)

  const submitDraft = useCallback(
    async (draft: ChoreDraft) => {
      const result = overlay.kind === 'edit'
        ? await chores.editChore(overlay.choreId, draft, overlay.observedVersion)
        : await chores.addChore(draft)
      if (!result.ok) { setMutationError(result.message); return }
      setMutationError(null)
      setOverlay({ kind: 'none' })
    },
    [overlay, chores],
  )

  const completeChore = useCallback(
    async (assignmentId: string): Promise<boolean> => {
      // Records the completion (awards points exactly once). The overlay is
      // NOT closed here: ChoreDetail plays the completion beat and closes
      // itself, so the parent stays out of the animation choreography.
      const result = await chores.completeChore(assignmentId)
      if (!result.ok) { setMutationError(result.message); return false }
      setMutationError(null)
      return true
    },
    [chores],
  )

  const value = useMemo<ChoresPageContextValue>(
    () => ({
      chores,
      overlay,
      mutationError,
      openCreate: () => setOverlay({ kind: 'create' }),
      // The observed version is captured NOW, when the form opens: the
      // submit compares against what the user actually saw, not whatever a
      // background refresh has since loaded.
      openEdit: (choreId: string) => setOverlay({
        kind: 'edit',
        choreId,
        observedVersion: chores.getChoreById(choreId)?.expectedUpdatedAt,
      }),
      openDetail: (assignmentId: string) => setOverlay({ kind: 'detail', assignmentId }),
      openArchiveConfirm: (choreId: string) => setOverlay({ kind: 'archive-confirm', choreId }),
      openAssign: (choreId: string, dueDate: string, missed: boolean) =>
        setOverlay({
          kind: 'assign',
          choreId,
          dueDate,
          missed,
          expectedAssigneeId: openAssigneeId(chores.state.assignments, choreId, dueDate),
        }),
      closeOverlay: () => setOverlay({ kind: 'none' }),
      submitDraft,
      completeChore,
      applyAllocation: chores.applyAllocation,
      confirmArchive: async () => {
        if (overlay.kind !== 'archive-confirm') return
        const result = await chores.archiveChore(overlay.choreId)
        if (!result.ok) { setMutationError(result.message); return }
        setMutationError(null)
        setOverlay({ kind: 'none' })
      },
      assignTo: async (memberId: string): Promise<MutationResult> => {
        if (overlay.kind !== 'assign') return { ok: false, message: 'Nothing to assign.' }
        const result = await chores.assignOccurrence(overlay.choreId, memberId, overlay.dueDate, overlay.expectedAssigneeId)
        setMutationError(result.ok ? null : result.message)
        return result
      },
    }),
    [chores, overlay, submitDraft, completeChore, mutationError],
  )

  return <ChoresPageContext.Provider value={value}>{mutationError && <p role="alert" className="mx-auto max-w-lg rounded-card bg-red-50 p-3 text-sm text-red-800">{mutationError}</p>}{children}</ChoresPageContext.Provider>
}
