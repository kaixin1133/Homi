/**
 * Intended-route restoration helpers. Only internal application paths are
 * ever accepted — external/absolute URLs are rejected to prevent
 * open-redirect behaviour via a forged `location.state.from`.
 */

/** Route prefixes a signed-in user may be redirected into. */
const INTERNAL_DESTINATIONS = [
  '/home',
  '/finance',
  '/chores',
  '/household',
  '/profile',
] as const

export const DEFAULT_AUTHENTICATED_REDIRECT = '/home'

export function isSafeInternalDestination(target: string | null | undefined): target is string {
  if (!target) return false
  // Must start with '/' (same-origin path), not '//' (protocol-relative) and
  // not a scheme/absolute URL.
  if (!target.startsWith('/')) return false
  if (target.startsWith('//')) return false
  return INTERNAL_DESTINATIONS.some((prefix) => target === prefix || target.startsWith(`${prefix}/`))
}

/**
 * Returns a safe redirect target from a router location state value, or the
 * default authenticated destination when unsafe/missing.
 */
export function safeRedirectTarget(from: unknown): string {
  const candidate = typeof from === 'string' ? from : null
  return isSafeInternalDestination(candidate) ? candidate : DEFAULT_AUTHENTICATED_REDIRECT
}
