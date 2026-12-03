import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey)

let client: SupabaseClient | null = null

/**
 * Returns the shared Supabase browser client, or null when credentials are
 * missing. Database-dependent features must check `getSupabase()` for null
 * (or `isSupabaseConfigured`) and surface a clear configuration error
 * instead of calling with invalid configuration.
 */
export function getSupabase(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null
  client ??= createClient(supabaseUrl!, supabaseAnonKey!)
  return client
}

export const SUPABASE_CONFIG_ERROR =
  'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file — see .env.example.'
