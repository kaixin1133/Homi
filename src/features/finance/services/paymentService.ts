/**
 * Finance persistence service — payments (Phase B/D).
 * Uses the atomic `record_finance_payment` RPC (migration 00013) so the
 * payment insert, overpayment rejection, duplicate rejection and obligation
 * status update happen in ONE database transaction. An obligation is never
 * marked settled unless the payment transaction persisted successfully.
 */
import { getFinanceSupabase } from './financeClient'
import { classifyFinanceError, type FinanceServiceError } from '../serviceErrors'
import type { FinancePaymentRow } from '../financeDatabase.types'

export type ObligationType = 'expense' | 'utility_bill'

export interface PaymentRow {
  id: string
  householdId: string
  obligationType: ObligationType
  obligationId: string
  payerUserId: string
  recipientUserId: string | null
  amountSen: number
  paymentDate: string
  method: string | null
  note: string | null
  createdAt: string
}

export interface RecordPaymentCommand {
  householdId: string
  obligationType: ObligationType
  obligationId: string
  payerUserId: string
  amountSen: number
  paymentDate: string
  method?: string | null
  note?: string | null
  /** Stable across retries of this same form submission. */
  idempotencyKey: string
}

function toPaymentRow(db: FinancePaymentRow): PaymentRow {
  return {
    id: db.id,
    householdId: db.household_id,
    obligationType: db.obligation_type,
    obligationId: db.obligation_type === 'expense' ? db.expense_id! : db.bill_id!,
    payerUserId: db.payer_user_id,
    recipientUserId: db.recipient_user_id,
    amountSen: db.amount_sen,
    paymentDate: db.payment_date,
    method: db.method,
    note: db.note,
    createdAt: db.created_at,
  }
}

function requireClient() {
  return getFinanceSupabase()
}

function logPaymentFailure(error: unknown, operation: string): void {
  const raw = typeof error === 'object' && error !== null ? error as Record<string, unknown> : {}
  // Error messages and request values can contain user or financial data. Log
  // only the operation, stable database/network code, and HTTP status.
  console.error('[finance-payment]', {
    operation,
    code: typeof raw.code === 'string' ? raw.code.slice(0, 40) : undefined,
    status: typeof raw.status === 'number' ? raw.status : undefined,
    errorType: error instanceof Error ? error.name : typeof error,
  })
}

/**
 * Records a payment atomically via the record_finance_payment RPC.
 * Rejects overpayments and duplicates; validates household membership
 * server-side. Returns the persisted payment id.
 */
export async function recordPayment(
  command: RecordPaymentCommand,
): Promise<{ paymentId: string } | { error: FinanceServiceError }> {
  try {
    const client = requireClient()
    const { data, error } = await client.rpc('record_finance_payment', {
      p_obligation_type: command.obligationType,
      p_obligation_id: command.obligationId,
      p_amount_sen: command.amountSen,
      p_payment_date: command.paymentDate,
      p_payer_user_id: command.payerUserId,
      p_method: command.method ?? null,
      p_note: command.note ?? null,
      p_idempotency_key: command.idempotencyKey,
    })
    if (error) throw error
    if (typeof data !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(data)) {
      throw Object.assign(new Error('Invalid payment RPC response'), { code: 'INVALID_RPC_RESPONSE' })
    }
    return { paymentId: data }
  } catch (error) {
    logPaymentFailure(error, 'record')
    return { error: classifyFinanceError(error) }
  }
}

/** Lists payments for one household, newest first (household-scoped query). */
export async function listPayments(
  householdId: string,
): Promise<{ payments: PaymentRow[] } | { error: FinanceServiceError }> {
  try {
    const client = requireClient()
    const { data, error } = await client
      .from('finance_payments')
      .select('*')
      .eq('household_id', householdId)
      .order('payment_date', { ascending: false })
    if (error) throw error
    return { payments: (data ?? []).map((db) => toPaymentRow(db)) }
  } catch (error) {
    logPaymentFailure(error, 'delete')
    return { error: classifyFinanceError(error) }
  }
}

/** Deletes a payment household-scoped; obligation status re-derives from the remaining payments. */
export async function deletePayment(
  householdId: string,
  paymentId: string,
): Promise<{ ok: true } | { error: FinanceServiceError }> {
  try {
    const client = requireClient()
    const { error } = await client.rpc('delete_finance_payment', {
      p_payment_id: paymentId,
      p_household_id: householdId,
    })
    if (error) throw error
    return { ok: true }
  } catch (error) {
    logPaymentFailure(error, 'update')
    return { error: classifyFinanceError(error) }
  }
}

export async function updatePayment(
  command: { householdId: string; paymentId: string; amountSen: number; paymentDate: string; method: string | null; note: string | null },
): Promise<{ ok: true } | { error: FinanceServiceError }> {
  try {
    const client = requireClient()
    const { error } = await client.rpc('update_finance_payment', {
      p_payment_id: command.paymentId,
      p_household_id: command.householdId,
      p_amount_sen: command.amountSen,
      p_payment_date: command.paymentDate,
      p_method: command.method,
      p_note: command.note,
    })
    if (error) throw error
    return { ok: true }
  } catch (error) {
    return { error: classifyFinanceError(error) }
  }
}
