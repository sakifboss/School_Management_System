import type { QueryClient } from '@tanstack/react-query'

import { isApiError } from '@/lib/api/errors'
import { refreshAccessToken } from '@/lib/auth/refresh'
import { getAccessToken } from '@/lib/auth/token'

import { meQueryOptions, type Me } from './api'

// After a page load we try the refresh cookie once. If there is no session
// we remember that, so moving between public pages (login, forgot password)
// doesn't call /auth/refresh again and again.
let probed = false

/**
 * Who is signed in, for the root route's beforeLoad (CLAUDE.md rule 4).
 * Returns null when signed out. /me is cached in TanStack Query, so running
 * this on every navigation costs nothing after the first time.
 */
export async function loadMe(queryClient: QueryClient): Promise<Me | null> {
  if (!getAccessToken()) {
    if (probed) return null
    probed = true
    if (!(await refreshAccessToken())) return null
  }
  try {
    return await queryClient.ensureQueryData(meQueryOptions)
  } catch (err) {
    if (isApiError(err) && err.status === 401) return null
    throw err // server down etc.: the root error page offers a retry
  }
}

/** For tests: forget that the session was already probed. */
export function resetSessionProbe() {
  probed = false
}
