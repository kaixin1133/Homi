import type { SupabaseClient } from '@supabase/supabase-js'
import { getSupabase, SUPABASE_CONFIG_ERROR } from '../../services/supabase'
import type { Database } from '../../types/supabase'

export type ResourceValue = string | number | boolean | null | ResourceValue[] | { [key: string]: ResourceValue }
export interface ResourceRow {
  id: string
  household_id: string
  [key: string]: ResourceValue
}
export const RESOURCE_COLLECTIONS = ['items', 'requests', 'issues', 'activity', 'lists', 'shopping', 'facilities', 'bookings', 'rules', 'revisions', 'acknowledgements'] as const
export type ResourceSnapshot = Record<typeof RESOURCE_COLLECTIONS[number], ResourceRow[]>
type ResourcesDatabase = {
  public: Omit<Database['public'], 'Functions'> & { Functions: Database['public']['Functions'] & {
    household_resource_snapshot: { Args: { p_household_id: string }; Returns: ResourceValue }
    household_resource_action: { Args: { p_household_id: string; p_action: string; p_input: Record<string, ResourceValue> }; Returns: string }
  } }
}

export class ResourceError extends Error {
  constructor(public readonly code: 'SETUP_REQUIRED' | 'DENIED' | 'STALE' | 'INVALID' | 'UNKNOWN' | 'INSUFFICIENT_STOCK' | 'FACILITY_UNAVAILABLE', message: string) {
    super(message)
    this.name = 'ResourceError'
  }
}

export function resourceError(cause: unknown): ResourceError {
  if (cause instanceof ResourceError) return cause
  const code = typeof cause === 'object' && cause !== null && 'code' in cause ? String(cause.code) : ''
  const domain = typeof cause === 'object' && cause !== null && 'message' in cause ? String(cause.message) : ''
  if (domain === 'INSUFFICIENT_ASSET_STOCK') return new ResourceError('INSUFFICIENT_STOCK', 'Not enough asset units are available. Another request may have used the remaining stock. Refresh before borrowing.')
  if (domain === 'INSUFFICIENT_CONSUMABLE_STOCK') return new ResourceError('INSUFFICIENT_STOCK', 'Not enough consumable stock remains to fulfil this request. Refresh the stock before trying again.')
  if (domain === 'FACILITY_UNAVAILABLE') return new ResourceError('FACILITY_UNAVAILABLE', 'This facility is unavailable. New bookings and rescheduling are blocked; existing bookings remain recorded and may still be cancelled.')
  if (['PGRST202', 'PGRST205', '42P01', '42883'].includes(code)) return new ResourceError('SETUP_REQUIRED', 'Household Resources needs its database setup. Migrations 00030 and 00031 have not been confirmed deployed; existing household membership features remain available below.')
  if (['42501', '28000'].includes(code)) return new ResourceError('DENIED', 'You do not have permission for this action. Refresh your household access and try again.')
  if (['40001', '23505', '55000'].includes(code)) return new ResourceError('STALE', 'This record changed, the time slot is taken, or the action is no longer allowed. Refresh and check its current status.')
  if (['22023', '22007', '22008', '22P02', '23514', '23502', '22003'].includes(code)) return new ResourceError('INVALID', 'Check the fields, quantities, dates and required notes. Stock cannot fall below zero or outstanding loans.')
  return new ResourceError('UNKNOWN', 'The request could not be confirmed. Refresh to check whether it completed before trying again.')
}

function client() {
  const shared = getSupabase()
  if (!shared) throw new ResourceError('SETUP_REQUIRED', SUPABASE_CONFIG_ERROR)
  return shared as unknown as SupabaseClient<ResourcesDatabase>
}

export async function loadResources(householdId: string): Promise<ResourceSnapshot> {
  try {
    const { data, error } = await client().rpc('household_resource_snapshot', { p_household_id: householdId })
    if (error) throw error
    if (!data || Array.isArray(data) || typeof data !== 'object') throw new Error('Invalid resource snapshot')
    for (const key of RESOURCE_COLLECTIONS) {
      const rows = data[key]
      if (!Array.isArray(rows) || rows.some(row => !row || Array.isArray(row) || typeof row !== 'object' || typeof row.id !== 'string' || row.household_id !== householdId)) throw new Error('Invalid household scope')
    }
    return data as unknown as ResourceSnapshot
  } catch (error) { throw resourceError(error) }
}

export async function mutateResource(householdId: string, action: string, input: Record<string, ResourceValue>): Promise<string> {
  try {
    const { data, error } = await client().rpc('household_resource_action', { p_household_id: householdId, p_action: action, p_input: input })
    if (error) throw error
    if (typeof data !== 'string') throw new Error('Missing confirmation')
    return data
  } catch (error) { throw resourceError(error) }
}
