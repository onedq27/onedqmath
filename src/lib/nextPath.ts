// The page to return to after signing in. Google sign-in leaves the site, so the path
// is kept in sessionStorage across the round trip and used once the user has a profile.

const KEY = 'onedq.next'

/** Only same-site paths are allowed as a return target. */
export function safeNext(value: string | null): string {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : '/'
}

/** Remembers a safe path other than the home page; otherwise forgets any stored one. */
export function storeNext(value: string | null): void {
  const next = safeNext(value)
  try {
    if (next === '/') sessionStorage.removeItem(KEY)
    else sessionStorage.setItem(KEY, next)
  } catch {
    // storage unavailable: the user lands on the home page instead
  }
}

/** Returns the stored path once (it is deleted), or null when there is none or it is not safe. */
export function takeStoredNext(): string | null {
  try {
    const value = sessionStorage.getItem(KEY)
    sessionStorage.removeItem(KEY)
    return value !== null && safeNext(value) === value && value !== '/' ? value : null
  } catch {
    return null
  }
}
