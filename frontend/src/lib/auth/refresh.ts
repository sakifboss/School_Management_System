import createClient from 'openapi-fetch'

import type { paths } from '@/lib/api/schema'

import { clearAccessToken, getAccessToken, setAccessToken } from './token'

/**
 * A second client WITHOUT the auth middleware, for the endpoints that work
 * with the refresh cookie (refresh, logout). Using the main client here
 * would make a 401 from /auth/refresh try to refresh again, forever.
 */
export const cookieApi = createClient<paths>({
  baseUrl: import.meta.env.VITE_API_BASE_URL ?? window.location.origin,
  credentials: 'include',
  fetch: (request) => globalThis.fetch(request),
})

let inflight: Promise<string | null> | null = null

/**
 * Gets a new access token with the refresh cookie. All callers share ONE
 * in-flight request: if five queries hit 401 at once, the API sees a single
 * POST /auth/refresh. That matters because refresh tokens rotate: a second
 * refresh with the old cookie would look like token theft and the backend
 * would revoke the whole session.
 *
 * Resolves to the new token, or null when the session is over (no cookie,
 * expired, revoked) or the server can't be reached. A signed-in user whose
 * session is over is reported once to onSessionExpired listeners.
 */
export function refreshAccessToken(): Promise<string | null> {
  inflight ??= (async () => {
    const hadToken = getAccessToken() !== null
    try {
      const { data, response } = await cookieApi.POST('/api/v1/auth/refresh')
      if (!response.ok || !data) {
        clearAccessToken()
        // Once per failed refresh, however many requests were waiting on it.
        if (hadToken) notifySessionExpired()
        return null
      }
      setAccessToken(data)
      return data.access_token
    } catch {
      return null // network error: keep the current state, report "no token"
    } finally {
      inflight = null
    }
  })()
  return inflight
}

type Listener = () => void
const expiredListeners = new Set<Listener>()

/** Called when a signed-in user's session can't be refreshed any more. */
export function onSessionExpired(listener: Listener): () => void {
  expiredListeners.add(listener)
  return () => expiredListeners.delete(listener)
}

export function notifySessionExpired() {
  expiredListeners.forEach((l) => l())
}
