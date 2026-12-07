/**
 * Typed Supabase client for Finance tables (Phase B).
 * Wraps the shared getSupabase() client and extends its Database generic
 * with the Finance table shapes (see ../financeDatabase.types.ts). No second
 * Supabase connection is created — the same browser client instance is
 * reused, only more precisely typed for Finance tables.
 */
import { getSupabase, SUPABASE_CONFIG_ERROR } from '../../../services/supabase'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { FinanceDatabase } from '../financeDatabase.types'
import { FinanceServiceFailure } from '../serviceErrors'

export type FinanceSupabaseClient = SupabaseClient<FinanceDatabase>

/**
 * Returns the shared client typed for Finance tables, or throws the
 * CONFIG_MISSING failure that Finance services translate to a configuration
 * state. Callers must catch FinanceServiceFailure.
 */
export function getFinanceSupabase(): FinanceSupabaseClient {
  const client = getSupabase()
  if (!client) {
    throw new FinanceServiceFailure('CONFIG_MISSING', SUPABASE_CONFIG_ERROR)
  }
  // Structural typing: the runtime client is identical; FinanceDatabase only
  // extends the type-level schema with the proposed Finance tables.
  return client as unknown as FinanceSupabaseClient
}
