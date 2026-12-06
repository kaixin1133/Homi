/**
 * Quick actions for the dashboard. Finance, Chores and the Household
 * tab are owned by other developers — their destinations are the
 * existing module routes, and their summary cards carry the pending
 * state until their modules integrate.
 */
export interface QuickAction {
  to: string
  label: string
  description: string
}

export const MANAGE_ACTION: QuickAction = {
  to: '/household/manage',
  label: 'Manage household',
  description: 'Members, roles and invitations',
}

export const SETUP_ACTION: QuickAction = {
  to: '/household/setup',
  label: 'Create or join household',
  description: 'Add another household',
}

export const PROFILE_ACTION: QuickAction = {
  to: '/profile',
  label: 'Profile',
  description: 'Account and settings',
}

/**
 * The household tab card's description. The Household route belongs to
 * Developer 04's household-resource module; Core links to it without
 * implementing resource features.
 */
export const HOUSEHOLD_TAB_DESCRIPTION = 'Shared resources and household tools'

/**
 * Default member preview length before "and N more".
 */
export const MEMBER_PREVIEW_LIMIT = 4
