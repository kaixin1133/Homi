import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recordPayment } from '../features/finance/services/paymentService'

const rpcState = vi.hoisted(() => ({
  calls: [] as { name: string; args: Record<string, unknown> }[],
  result: { data: null as string | null, error: null as { code?: string; message: string; status?: number } | null },
}))

vi.mock('../features/finance/services/financeClient', () => ({
  getFinanceSupabase: () => ({
    rpc: (name: string, args: Record<string, unknown>) => {
      rpcState.calls.push({ name, args })
      return Promise.resolve(rpcState.result)
    },
  }),
}))

describe('recordPayment service contract (mocked RPC)', () => {
  beforeEach(() => {
    rpcState.calls = []
    rpcState.result = { data: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', error: null }
  })

  it('sends the stable request idempotency key to the transactional RPC', async () => {
    const command = {
      householdId: 'house-1', obligationType: 'expense' as const, obligationId: 'expense-1',
      payerUserId: 'user-1', amountSen: 4000, paymentDate: '2026-12-07', idempotencyKey: '11111111-1111-4111-8111-111111111111',
    }
    const first = await recordPayment(command)
    const retry = await recordPayment(command)
    expect(first).toEqual({ paymentId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' })
    expect(retry).toEqual({ paymentId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' })
    expect(rpcState.calls).toHaveLength(2)
    expect(rpcState.calls.map((call) => call.args.p_idempotency_key)).toEqual([command.idempotencyKey, command.idempotencyKey])
    expect(rpcState.calls.every((call) => call.name === 'record_finance_payment')).toBe(true)
  })

  it('returns the real RPC error instead of reporting success', async () => {
    rpcState.result = { data: null, error: { code: 'P0003', message: 'FINANCE_EXCEEDS_REMAINING' } }
    const result = await recordPayment({
      householdId: 'house-1', obligationType: 'utility_bill', obligationId: 'bill-1',
      payerUserId: 'user-1', amountSen: 100, paymentDate: '2026-12-07', idempotencyKey: '22222222-2222-4222-8222-222222222222',
    })
    expect('error' in result).toBe(true)
  })

  it('does not claim success when the RPC returns no valid payment ID', async () => {
    rpcState.result = { data: null, error: null }
    const result = await recordPayment({
      householdId: 'house-1', obligationType: 'expense', obligationId: 'expense-1',
      payerUserId: 'user-1', amountSen: 1000, paymentDate: '2026-12-07', idempotencyKey: '44444444-4444-4444-8444-444444444444',
    })
    expect('error' in result).toBe(true)
    if ('error' in result) expect(result.error.code).toBe('INVALID_RPC_RESPONSE')
  })

  it.each([
    ['missing production RPC signature', { code: 'PGRST202', message: 'function not found', status: 404 }, 'RPC_UNAVAILABLE'],
    ['household authorization rejection', { code: '42501', message: 'FINANCE_NOT_AUTHORISED', status: 403 }, 'PERMISSION_DENIED'],
    ['permission denial', { code: '42501', message: 'permission denied', status: 403 }, 'PERMISSION_DENIED'],
    ['network failure', { message: 'Failed to fetch' }, 'NETWORK_ERROR'],
    ['database duplicate rejection', { code: '23505', message: 'duplicate key' }, 'DUPLICATE_REQUEST'],
  ] as const)('classifies %s without claiming success', async (_label, error, expectedCode) => {
    rpcState.result = { data: null, error }
    const result = await recordPayment({
      householdId: 'house-1', obligationType: 'expense', obligationId: 'expense-1',
      payerUserId: 'user-1', amountSen: 1000, paymentDate: '2026-12-07', idempotencyKey: '33333333-3333-4333-8333-333333333333',
    })
    expect('error' in result).toBe(true)
    if ('error' in result) expect(result.error.code).toBe(expectedCode)
  })
})
