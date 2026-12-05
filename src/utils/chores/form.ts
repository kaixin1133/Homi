/**
 * Chore form validation (UI layer).
 *
 * Field-level validation for the create/edit chore form. Delegates the point
 * convention to the shared getPointValueError from the Prompt 03 core logic
 * instead of duplicating it.
 */
import type { ChoreFormErrors, ChoreFormValues } from '../../types/chores-ui'
import { isValidChoreDate } from './dates'
import { getPointValueError } from './contribution'

/** Validates raw form values; returns field errors (empty object = valid). */
export function validateChoreForm(values: ChoreFormValues): ChoreFormErrors {
  const errors: ChoreFormErrors = {}
  const title = values.title.trim()
  if (title === '') errors.title = 'Give the chore a title.'
  else if (title.length > 80) errors.title = 'Keep the title under 80 characters.'

  // Assignee is optional: an empty value creates an unassigned chore ("up
  // for grabs") represented by the absence of an assignment, never a fake id.

  if (!isValidChoreDate(values.dueDate)) {
    errors.dueDate = 'Enter a valid date (YYYY-MM-DD).'
  }

  const description = values.description.trim()
  if (description.length > 500) {
    errors.description = 'Keep the description under 500 characters.'
  }

  const points = Number(values.workloadPoints)
  if (values.workloadPoints.trim() === '') {
    errors.workloadPoints = 'Enter the workload points.'
  } else if (!Number.isFinite(points) || Number.isNaN(points)) {
    errors.workloadPoints = 'Workload points must be a number.'
  } else if (getPointValueError(points, 'Workload points') !== null) {
    errors.workloadPoints = 'Workload points must be a whole number of 0 or more.'
  }
  return errors
}
