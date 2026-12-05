import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../types/supabase'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

/** True when both required env vars are present (values never logged). */
export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey)

let client: SupabaseClient<Database> | null = null

/**
 * Returns the shared Supabase browser client, or null when credentials are
 * missing. Database-dependent features must check `getSupabase()` for null
 * (or `isSupabaseConfigured`) and surface a clear configuration error
 * instead of calling with invalid configuration.
 */
export function getSupabase(): SupabaseClient<Database> | null {
  if (!isSupabaseConfigured) return null
  client ??= createClient<Database>(supabaseUrl!, supabaseAnonKey!)
  return client
}

export const SUPABASE_CONFIG_ERROR =
  'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file — see .env.example.'
