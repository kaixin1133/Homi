import { forwardRef, type FormEvent, useImperativeHandle, useRef, useState } from 'react'
import { ChoreButton, ChoreField, ChoreSelect } from './ui'
import type { ChoreRecurrencePattern } from '../../types/chores'
import type { ChoreFormErrors, ChoreFormValues, DemoMember } from '../../types/chores-ui'
import { validateChoreForm } from '../../utils/chores/form'

export interface ChoreFormHandle {
  /** Focuses the first field (title). */
  focus: () => void
}

export interface ChoreFormProps {
  members: DemoMember[]
  initial?: ChoreFormValues
  submitLabel: string
  onSubmit: (values: ChoreFormValues) => void
  onCancel: () => void
}

const PATTERN_OPTIONS: Array<{ value: ChoreRecurrencePattern; label: string }> = [
  { value: 'one-time', label: 'One-time' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
]

const EMPTY_VALUES: ChoreFormValues = {
  title: '',
  description: '',
  assigneeId: '',
  dueDate: '',
  workloadPoints: '',
  recurrencePattern: 'one-time',
}

export const ChoreForm = forwardRef<ChoreFormHandle, ChoreFormProps>(
  ({ members, initial, submitLabel, onSubmit, onCancel }, ref) => {
    const [values, setValues] = useState<ChoreFormValues>(initial ?? EMPTY_VALUES)
    const [errors, setErrors] = useState<ChoreFormErrors>({})
    const titleRef = useRef<HTMLInputElement>(null)

    useImperativeHandle(ref, () => ({
      focus: () => titleRef.current?.focus(),
    }))

    const setField = (field: keyof ChoreFormValues, value: string): void => {
      setValues((prev) => ({ ...prev, [field]: value }))
      setErrors((prev) => ({ ...prev, [field]: undefined }))
    }

    const handleSubmit = (e: FormEvent): void => {
      e.preventDefault()
      const nextErrors = validateChoreForm(values)
      setErrors(nextErrors)
      if (Object.values(nextErrors).some((message) => message !== undefined)) return
      onSubmit({ ...values, title: values.title.trim(), description: values.description.trim() })
    }

    return (
      <form className="space-y-4" onSubmit={handleSubmit} noValidate>
        <ChoreField
          ref={titleRef}
          label="Chore title"
          required
          value={values.title}
          onChange={(e) => setField('title', e.target.value)}
          error={errors.title}
          placeholder="e.g. Wash the dishes"
        />
        <ChoreField
          label="Description (optional)"
          value={values.description}
          onChange={(e) => setField('description', e.target.value)}
          error={errors.description}
          placeholder="Any extra details for the assignee"
        />
        <ChoreSelect
          label="Assigned member"
          value={values.assigneeId}
          onChange={(e) => setField('assigneeId', e.target.value)}
          error={errors.assigneeId}
          hint="Optional — leave unassigned to put the chore up for grabs."
        >
          <option value="">Up for grabs (no one yet)</option>
          {members.map((member) => (
            <option key={member.id} value={member.id}>
              {member.name}
            </option>
          ))}
        </ChoreSelect>
        <div className="grid gap-4 sm:grid-cols-2">
          <ChoreField
            label="Due date"
            required
            type="date"
            value={values.dueDate}
            onChange={(e) => setField('dueDate', e.target.value)}
            error={errors.dueDate}
            hint="First occurrence for recurring chores."
          />
          <ChoreField
            label="Workload points"
            required
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            value={values.workloadPoints}
            onChange={(e) => setField('workloadPoints', e.target.value)}
            error={errors.workloadPoints}
            hint="Awarded to the assignee on completion."
          />
        </div>
        <ChoreSelect
          label="Recurrence"
          required
          value={values.recurrencePattern}
          onChange={(e) => setField('recurrencePattern', e.target.value)}
          error={errors.recurrencePattern}
          hint="Daily, weekly and monthly chores repeat from the due date."
        >
          {PATTERN_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </ChoreSelect>
        <div className="flex justify-end gap-2 pt-1">
          <ChoreButton type="button" variant="quiet" onClick={onCancel}>
            Cancel
          </ChoreButton>
          <ChoreButton type="submit">{submitLabel}</ChoreButton>
        </div>
      </form>
    )
  },
)

ChoreForm.displayName = 'ChoreForm'
