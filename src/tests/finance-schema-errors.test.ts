import { expect, it } from 'vitest'
import { classifyFinanceError } from '../features/finance/serviceErrors'

it.each(['PGRST205', '42P01', 'PGRST202'])('identifies unavailable Finance schema or RPC (%s) without exposing provider details', (code) => {
  const result = classifyFinanceError({ code, message: 'private database detail' })
  expect(result.code).toBe('SCHEMA_MISSING')
  expect(result.message).toContain('deploy the Finance database migrations')
  expect(result.message).not.toContain('private database detail')
})

it('does not describe an unknown read failure as a successful write attempt', () => {
  const result = classifyFinanceError(new Error('private failure'))
  expect(result.code).toBe('UNKNOWN')
  expect(result.message).not.toContain('saving')
  expect(result.message).not.toContain('private failure')
})
