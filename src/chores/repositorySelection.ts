import { createSessionLocalChoresRepository } from './sessionLocalChoresRepository'
import { createSupabaseChoresRepository } from './supabaseChoresRepository'
import { isSupabaseConfigured } from '../services/supabase'
import type { ChoresRepository } from './repository-types'

/** Hosted Chores schema is deployed. Opt in to the persistent adapter for the release build or development acceptance. */
const DEV_SUPABASE_ADAPTER_FLAG =
  (import.meta.env.PROD && import.meta.env.VITE_HOMI_RELEASE === '1') ||
  (import.meta.env.DEV &&
    (import.meta.env.VITE_CHORES_SUPABASE_ADAPTER === '1' || import.meta.env.VITE_CHORES_SUPABASE_ADAPTER === 'true'))

/** True when the release or development build explicitly opts into Supabase persistence. */
export const isChoresSupabaseAdapterEnabled = DEV_SUPABASE_ADAPTER_FLAG

export function createChoresRepositoryForEnvironment(): ChoresRepository {
  if (DEV_SUPABASE_ADAPTER_FLAG) {
    if (isSupabaseConfigured) return createSupabaseChoresRepository()
    // Misconfiguration guard: the flag without credentials must fail loudly
    // at the page's existing SUPABASE_CONFIG_ERROR gate rather than silently
    // falling back to session-local persistence.
    return createFailingConfigRepository()
  }
  return createSessionLocalChoresRepository()
}

/** Repository whose every operation surfaces the configuration error. */
function createFailingConfigRepository(): ChoresRepository {
  const message =
    'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file — see .env.example.'
  const fail = async () => ({ ok: false as const, message })
  return {
    kind: 'supabase-unconfigured',
    load: () => Promise.reject(new Error(message)),
    matchesScope: () => false,
    createChore: fail,
    updateChore: fail,
    archiveChore: fail,
    applyAllocation: fail,
    assignOccurrence: fail,
    completeChore: fail,
    submitAvailability: fail,
    decideAvailability: fail,
    withdrawAvailability: fail,
    revokeAvailability: fail,
    requestExchange: fail,
    acceptExchange: fail,
    rejectExchange: fail,
    cancelExchange: fail,
  }
}
