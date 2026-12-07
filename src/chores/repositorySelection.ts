import { createSessionLocalChoresRepository } from './sessionLocalChoresRepository'
import { createSupabaseChoresRepository } from './supabaseChoresRepository'
import { isSupabaseConfigured } from '../services/supabase'
import type { ChoresRepository } from './repository-types'

/**
 * Chores repository selection (integration seam, gate 4 preparation).
 *
 * PRODUCTION DEFAULT: the SESSION-LOCAL repository. Migrations 00020–00024
 * are not deployed on the hosted Supabase project, so the production /chores
 * adapter must not call the RPCs. Activating the Supabase repository as the
 * default is a separate, explicitly approved change after deployment is
 * verified in the dashboard.
 *
 * DEV-ONLY OPT-IN: setting VITE_CHORES_SUPABASE_ADAPTER=1 in the local
 * (git-ignored) .env selects the Supabase repository for a development
 * server, provided the shared Supabase client is configured. This exists so
 * the integration can be exercised against a real development database and
 * later real accounts, without touching the production configuration.
 *
 * The flag is read once per page load; it is not a runtime toggle.
 */

const DEV_SUPABASE_ADAPTER_FLAG =
  import.meta.env.DEV &&
  (import.meta.env.VITE_CHORES_SUPABASE_ADAPTER === '1' || import.meta.env.VITE_CHORES_SUPABASE_ADAPTER === 'true')

/** True only when the development build explicitly opts into Supabase persistence. */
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
