/**
 * Fixed avatar colours for the Chores module (non-component exports, per the
 * react-refresh rule). Demo-member ids come from the existing demo data;
 * unknown ids fall back to taupe. Colours never vary between renders.
 */

export const CHORE_AVATAR_COLORS: Record<string, { bg: string; text: string }> = {
  'member-1': { bg: '#e8a08a', text: '#7c3a26' }, // Amirah — coral
  'member-2': { bg: '#a7c4de', text: '#2c5170' }, // Ben — blue
  'member-3': { bg: '#b3cbb0', text: '#3d5c3b' }, // Chloe — green
  'member-4': { bg: '#e6cf9a', text: '#7a5b1e' }, // Dev — amber
}

export const CHORE_AVATAR_FALLBACK = { bg: '#d5c6b2', text: '#6e675d' } // taupe

/** Accessible text alternative for avatar-only presentations. */
export function memberAriaLabel(name: string, isCurrentUser: boolean): string {
  return isCurrentUser ? `${name} (you)` : name
}
