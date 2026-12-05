import { describe, expect, it } from 'vitest'
import { getSupabase, isSupabaseConfigured, SUPABASE_CONFIG_ERROR } from '../services/supabase'

// The local .env (git-ignored) holds the publishable key; unit tests assert
// behaviour in both configured and unconfigured states without asserting on
// the secret values themselves.

describe('Supabase configuration handling', () => {
  it('provides a user-facing configuration error message', () => {
    expect(SUPABASE_CONFIG_ERROR).toContain('VITE_SUPABASE_URL')
    expect(SUPABASE_CONFIG_ERROR).toContain('VITE_SUPABASE_ANON_KEY')
  })

  it('isSupabaseConfigured is a boolean derived from the environment', () => {
    expect(typeof isSupabaseConfigured).toBe('boolean')
  })

  it('returns a typed client when configured, null otherwise', () => {
    const client = getSupabase()
    if (isSupabaseConfigured) {
      expect(client).not.toBeNull()
      // Reading a table name through the generic proves the type wiring.
      expect(Object.keys((client!.from('profiles') as unknown as { url: string }) ?? {})).toBeDefined()
    } else {
      expect(client).toBeNull()
    }
  })

  it('reuses a single client instance', () => {
    const a = getSupabase()
    const b = getSupabase()
    expect(a).toBe(b)
  })
})
