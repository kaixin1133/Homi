/**
 * Finance Database typing extension (Phase B).
 *
 * The shared `src/types/supabase.ts` Database generic covers the seven Core
 * migrations only. Finance tables (migrations 00010–00013, PROPOSED) are
 * typed here so Finance services get full type safety WITHOUT modifying the
 * shared Core file. When the project adopts `supabase gen types` centrally,
 * this extension should be folded into the generated output (flagged for
 * Developer 01).
 *
 * This module only extends typing — it does not create a second client.
 */
import type { Database as CoreDatabase } from '../../types/supabase'
import type { BudgetCategory, ExpenseCategory } from './domain.types'

// ---------------------------------------------------------------- row shapes

export type FinanceExpenseRow = {
  id: string
  household_id: string
  created_by: string
  paid_by_user_id: string
  title: string
  description: string | null
  total_sen: number
  currency: string
  category: ExpenseCategory
  expense_date: string
  due_date: string | null
  created_at: string
  updated_at: string
}

export type FinanceExpenseAllocationRow = {
  id: string
  expense_id: string
  household_id: string
  user_id: string
  allocated_sen: number
  allocation_method: 'equal' | 'custom' | 'percentage' | 'weighted' | 'occupancy' | 'hybrid'
  created_at: string
}

export type FinanceUtilityBillRow = {
  id: string
  household_id: string
  created_by: string
  utility_type: 'electricity' | 'water' | 'internet' | 'other'
  description: string
  total_sen: number
  period_start: string
  period_end: string
  issue_date: string
  due_date: string | null
  paid_by_user_id: string
  status: 'pending' | 'partially_settled' | 'settled'
  created_at: string
  updated_at: string
}

export type FinanceUtilityBillParticipantRow = {
  bill_id: string
  household_id: string
  user_id: string
  occupancy_days: number | null
}

export type FinanceUtilityBillAllocationRow = {
  id: string
  bill_id: string
  household_id: string
  user_id: string
  allocated_sen: number
  allocation_method: FinanceExpenseAllocationRow['allocation_method']
  created_at: string
}

export type FinancePaymentRow = {
  id: string
  household_id: string
  obligation_type: 'expense' | 'utility_bill'
  expense_id: string | null
  bill_id: string | null
  payer_user_id: string
  recipient_user_id: string | null
  amount_sen: number
  payment_date: string
  method: string | null
  note: string | null
  status: 'confirmed'
  idempotency_key: string
  created_at: string
  updated_at: string
}

export type FinanceBudgetRow = {
  id: string
  household_id: string
  category: BudgetCategory
  planned_sen: number
  period_start: string
  period_end: string
  note: string | null
  created_at: string
  updated_at: string
}

// ------------------------------------------------------------ table mapping

type FinTable<Row> = { Row: Row; Insert: Partial<Row>; Update: Partial<Row>; Relationships: [] }

type FinanceTables = {
  finance_expenses: FinTable<FinanceExpenseRow>
  finance_expense_allocations: FinTable<FinanceExpenseAllocationRow>
  finance_utility_bills: FinTable<FinanceUtilityBillRow>
  finance_utility_bill_participants: FinTable<FinanceUtilityBillParticipantRow>
  finance_utility_bill_allocations: FinTable<FinanceUtilityBillAllocationRow>
  finance_payments: FinTable<FinancePaymentRow>
  finance_budgets: FinTable<FinanceBudgetRow>
}

type FinanceViews = Record<string, { Row: Record<string, unknown>; Relationships: [] }>

type FinanceFunctions = {
  create_finance_expense: {
    Args: {
      p_household_id: string
      p_paid_by_user_id: string
      p_title: string
      p_description: string | null
      p_total_sen: number
      p_category: string
      p_expense_date: string
      p_due_date: string | null
      p_allocations: unknown
    }
    Returns: string
  }
  create_finance_utility_bill: {
    Args: {
      p_household_id: string
      p_utility_type: string
      p_description: string
      p_total_sen: number
      p_period_start: string
      p_period_end: string
      p_issue_date: string
      p_due_date: string | null
      p_paid_by_user_id: string
      p_participants: unknown
      p_allocations: unknown
    }
    Returns: string
  }
  update_finance_expense: {
    Args: { p_expense_id: string; p_household_id: string; p_patch: unknown; p_allocations?: unknown }
    Returns: string
  }
  update_finance_utility_bill: {
    Args: { p_bill_id: string; p_household_id: string; p_patch: unknown; p_allocations?: unknown }
    Returns: string
  }
  record_finance_payment: {
    Args: {
      p_obligation_type: string
      p_obligation_id: string
      p_amount_sen: number
      p_payment_date: string
      p_payer_user_id: string
      p_method?: string | null
      p_note?: string | null
    }
    Returns: string
  }
  delete_finance_payment: {
    Args: {
      p_payment_id: string
      p_household_id: string
    }
    Returns: undefined
  }
}

/**
 * The Finance-extended Database shape. Structurally satisfies supabase-js's
 * GenericSchema requirements, so Finance services can use a typed client:
 * `getFinanceSupabase()` returns a client typed against this extension.
 */
export interface FinanceDatabase {
  public: {
    Tables: CoreDatabase['public']['Tables'] & FinanceTables
    Views: CoreDatabase['public']['Views'] & FinanceViews
    Functions: CoreDatabase['public']['Functions'] & FinanceFunctions
    Enums: CoreDatabase['public']['Enums']
    CompositeTypes: CoreDatabase['public']['CompositeTypes']
  }
}
