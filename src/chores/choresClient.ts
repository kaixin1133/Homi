/**
 * Typed Supabase client for Chores tables (migrations 00020–00024).
 * Follows the Finance pattern (features/finance/services/financeClient.ts):
 * wraps the shared getSupabase() client and extends its Database generic with
 * the Chores table shapes (see ../types/chores-schema.ts). No second Supabase
 * connection is created — the same browser client instance is reused, only
 * more precisely typed for Chores tables. The shared Core Database type is
 * NOT modified.
 */
import { getSupabase, SUPABASE_CONFIG_ERROR } from '../services/supabase'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { ChoresDatabase } from '../types/chores-schema'
import { choresError } from './chores.errors'

export type ChoresSupabaseClient = SupabaseClient<ChoresDatabase>

/**
 * Returns the shared client typed for Chores tables, or throws the
 * CONFIG_MISSING ChoresError that the repository translates to a mutation
 * failure message. Callers must catch it.
 */
export function getChoresSupabase(): ChoresSupabaseClient {
  const client = getSupabase()
  if (!client) {
    throw choresError('CONFIG_MISSING')
  }
  void SUPABASE_CONFIG_ERROR
  // Structural typing: the runtime client is identical; ChoresDatabase only
  // extends the type-level schema with the (not-yet-deployed) Chores tables.
  return client as unknown as ChoresSupabaseClient
}
