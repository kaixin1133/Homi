import { forwardRef, useId, type InputHTMLAttributes, type SelectHTMLAttributes } from 'react'

type FieldState = 'default' | 'error'

function fieldClasses(state: FieldState, hasError: boolean): string {
  const shared =
    'w-full min-h-touch rounded-control border bg-white px-3.5 py-2.5 text-sm text-forest ' +
    'placeholder:text-forest/40 focus-visible:outline-2 focus-visible:outline-offset-2 ' +
    'disabled:cursor-not-allowed disabled:bg-cream disabled:opacity-60 transition-colors'
  const normal = 'border-forest/25 focus-visible:outline-sage'
  const error = 'border-red-600 focus-visible:outline-red-600'
  return `${shared} ${state === 'error' || hasError ? error : normal}`
}

export interface TextInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'aria-invalid'> {
  label: string
  /** Optional hint text shown below the field. */
  hint?: string
  /** Validation error message. Renders the field in error state. */
  error?: string
}

export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(
  ({ label, hint, error, id, className = '', ...rest }, ref) => {
    const generatedId = useId()
    const fieldId = id ?? generatedId
    const errorId = `${fieldId}-error`
    const hintId = `${fieldId}-hint`
    const hasError = Boolean(error)

    return (
      <div className={className}>
        <label htmlFor={fieldId} className="mb-1.5 block text-sm font-medium text-forest">
          {label}
        </label>
        <input
          ref={ref}
          id={fieldId}
          aria-invalid={hasError || undefined}
          aria-describedby={error ? errorId : hint ? hintId : undefined}
          className={fieldClasses('default', hasError)}
          {...rest}
        />
        {hint && !error && (
          <p id={hintId} className="mt-1.5 text-xs text-forest/60">
            {hint}
          </p>
        )}
        {error && (
          <p id={errorId} role="alert" className="mt-1.5 text-xs font-medium text-red-700">
            {error}
          </p>
        )}
      </div>
    )
  },
)

TextInput.displayName = 'TextInput'

export interface SelectInputProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'aria-invalid'> {
  label: string
  hint?: string
  error?: string
  children: React.ReactNode
}

export const SelectInput = forwardRef<HTMLSelectElement, SelectInputProps>(
  ({ label, hint, error, id, className = '', children, ...rest }, ref) => {
    const generatedId = useId()
    const fieldId = id ?? generatedId
    const errorId = `${fieldId}-error`
    const hintId = `${fieldId}-hint`
    const hasError = Boolean(error)

    return (
      <div className={className}>
        <label htmlFor={fieldId} className="mb-1.5 block text-sm font-medium text-forest">
          {label}
        </label>
        <select
          ref={ref}
          id={fieldId}
          aria-invalid={hasError || undefined}
          aria-describedby={error ? errorId : hint ? hintId : undefined}
          className={fieldClasses('default', hasError)}
          {...rest}
        >
          {children}
        </select>
        {hint && !error && (
          <p id={hintId} className="mt-1.5 text-xs text-forest/60">
            {hint}
          </p>
        )}
        {error && (
          <p id={errorId} role="alert" className="mt-1.5 text-xs font-medium text-red-700">
            {error}
          </p>
        )}
      </div>
    )
  },
)

SelectInput.displayName = 'SelectInput'
