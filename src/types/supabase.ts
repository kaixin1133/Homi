/**
 * Supabase-js generics require the full generated Database shape. Until the
 * schema is generated with `supabase gen types`, this placeholder keeps the
 * public schema typed as the known core tables (src/types/database.ts holds
 * the human-facing row types; keep them in sync with the migrations).
 */
import type {
  Household,
  HouseholdInvitation,
  HouseholdMember,
  Profile,
} from './database'

type Row = Record<string, unknown>

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: Profile
        Insert: never
        /**
         * No Insert shape: direct client INSERTs are disabled at the
         * privilege level (00005) — profiles are created transactionally
         * with signup by the handle_new_user() trigger.
         */
        Update: Partial<Pick<Profile, 'full_name' | 'avatar_url'>>
        Relationships: []
      }
      households: {
        Row: Household
        Insert: never
        Update: Partial<Pick<Household, 'name' | 'address'>>
        Relationships: []
      }
      household_members: {
        Row: HouseholdMember
        Insert: never
        Update: never
        Relationships: []
      }
      household_invitations: {
        Row: HouseholdInvitation
        Insert: never
        Update: never
        Relationships: []
      }
    }
    Views: { public_profiles: { Row: Omit<Profile, 'email'>; Relationships: [] } }
    Functions: {
      revoke_household_invitation: { Args: { p_invitation_id: string }; Returns: undefined }
      manage_household_member: { Args: { p_membership_id: string; p_role?: 'admin' | 'member' | null; p_remove?: boolean }; Returns: undefined }
      is_household_member: { Args: { household: string }; Returns: boolean }
      is_household_admin: { Args: { household: string }; Returns: boolean }
      can_manage_member: { Args: { member_row_id: string }; Returns: boolean }
      can_delete_member: { Args: { member_row_id: string }; Returns: boolean }
      create_household: { Args: { p_household_name: string }; Returns: string }
      accept_household_invitation: { Args: { p_invitation_code: string }; Returns: string }
      transfer_ownership: {
        Args: { p_household_id: string; p_new_owner_user_id: string }
        Returns: undefined
      }
      create_household_invitation: {
        Args: { p_household_id: string; p_expires_interval?: string }
        Returns: string
      }
      get_own_email: { Args: Record<string, never>; Returns: string }
    }
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}

/** Rows of any core table, for generic helpers. */
export type CoreTableRow = Profile | Household | HouseholdMember | HouseholdInvitation | Row
