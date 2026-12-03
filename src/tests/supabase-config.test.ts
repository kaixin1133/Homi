import { describe, expect, it } from 'vitest'
import { getSupabase, isSupabaseConfigured, SUPABASE_CONFIG_ERROR } from '../services/supabase'

describe('Supabase configuration handling', () => {
  it('reports unconfigured state when env vars are missing', () => {
    // No .env is loaded during unit tests, so credentials are absent.
    expect(import.meta.env.VITE_SUPABASE_URL ?? '').toBe('')
    expect(import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').toBe('')
    expect(isSupabaseConfigured).toBe(false)
  })

  it('returns null client instead of a misconfigured one', () => {
    expect(getSupabase()).toBeNull()
  })

  it('provides a user-facing configuration error message', () => {
    expect(SUPABASE_CONFIG_ERROR).toContain('VITE_SUPABASE_URL')
    expect(SUPABASE_CONFIG_ERROR).toContain('VITE_SUPABASE_ANON_KEY')
  })
})
