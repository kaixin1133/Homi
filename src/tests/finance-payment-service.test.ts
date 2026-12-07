import { beforeEach, describe, expect, it, vi } from 'vitest'

const rpcMock = vi.hoisted(() => vi.fn())
vi.mock('../features/finance/services/financeClient', () => ({
  getFinanceSupabase: () => ({ rpc: rpcMock }),
}))

import { deletePayment, recordPayment } from '../features/finance/services/paymentService'

beforeEach(() => {
  rpcMock.mockReset()
  rpcMock.mockResolvedValue({ data: 'payment-1', error: null })
})

describe('payment service RPC boundary', () => {
  it('records payments through the server-side transaction and sends the caller identity', async () => {
    const result = await recordPayment({
      householdId: 'house-1',
      obligationType: 'expense',
      obligationId: 'expense-1',
      payerUserId: 'user-1',
      amountSen: 2500,
      paymentDate: '2026-12-07',
    })

    expect(result).toEqual({ paymentId: 'payment-1' })
    expect(rpcMock).toHaveBeenCalledWith('record_finance_payment', {
      p_obligation_type: 'expense',
      p_obligation_id: 'expense-1',
      p_amount_sen: 2500,
      p_payment_date: '2026-12-07',
      p_payer_user_id: 'user-1',
      p_method: null,
      p_note: null,
    })
  })

  it('deletes payments only through the settlement-aware RPC', async () => {
    const result = await deletePayment('house-1', 'payment-1')

    expect(result).toEqual({ ok: true })
    expect(rpcMock).toHaveBeenCalledWith('delete_finance_payment', {
      p_payment_id: 'payment-1',
      p_household_id: 'house-1',
    })
  })

  it('surfaces a server-side payment deletion denial', async () => {
    rpcMock.mockResolvedValueOnce({ data: null, error: { message: 'FINANCE_NOT_AUTHORISED: only payer' } })

    const result = await deletePayment('house-1', 'payment-1')

    expect('error' in result && result.error.code).toBe('NOT_AUTHORISED')
  })
})
