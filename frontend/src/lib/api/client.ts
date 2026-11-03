import createClient, { type Middleware } from 'openapi-fetch'

import { refreshAccessToken } from '@/lib/auth/refresh'
import { getAccessToken } from '@/lib/auth/token'

import { ApiError } from './errors'
import type { paths } from './schema'

/**
 * The typed API client. Paths, params, bodies and responses all come from
 * the generated schema.d.ts (`npm run gen:api`), so a renamed field in
 * openapi.yaml is a compile error here, not a runtime surprise.
 *
 * Only features/<module>/api.ts may import this (frontend rule: one place
 * calls the API).
 */
export const api = createClient<paths>({
  // The dev server proxies /api to the Go API, so the API is same-origin.
  // An explicit origin (instead of "") also works under jsdom in tests.
  baseUrl: import.meta.env.VITE_API_BASE_URL ?? window.location.origin,
  // Send the httpOnly refresh cookie (CLAUDE.md rule 3).
  credentials: 'include',
  // Look fetch up on every call instead of capturing it now, so tools that
  // patch window.fetch later (MSW in tests) are seen.
  fetch: (request) => globalThis.fetch(request),
})

/**
 * Endpoints that must not trigger a refresh on 401: a wrong password on
 * login is a 401 too. change-password is a normal Bearer call.
 */
function isPublicAuthPath(schemaPath: string) {
  return schemaPath.startsWith('/api/v1/auth/') && schemaPath !== '/api/v1/auth/change-password'
}

// A copy of each outgoing request (and the token it carried), so a request
// that got 401 can be sent again after the refresh. Keyed by openapi-fetch's
// per-request id; removed as soon as the response or error arrives.
const pending = new Map<string, { copy: Request; token: string | null }>()

/**
 * Bearer token + one silent refresh (CLAUDE.md rule 3):
 *  1. every request gets Authorization: Bearer <in-memory token>;
 *  2. on 401: if another request already refreshed meanwhile, just retry
 *     with the new token; otherwise refresh (one shared call) and retry once;
 *  3. if the refresh fails, the session is over and the app signs out.
 */
const auth: Middleware = {
  onRequest({ request, id, schemaPath }) {
    if (isPublicAuthPath(schemaPath)) return request
    const token = getAccessToken()
    if (token) request.headers.set('Authorization', `Bearer ${token}`)
    // clone() before fetch reads the body, so a POST can be replayed.
    pending.set(id, { copy: request.clone(), token })
    return request
  },

  async onResponse({ response, id, schemaPath }) {
    const sent = pending.get(id)
    pending.delete(id)
    if (response.status !== 401 || !sent || isPublicAuthPath(schemaPath)) return response

    const current = getAccessToken()
    const fresh = current && current !== sent.token ? current : await refreshAccessToken()
    // No new token: the session is over (refreshAccessToken has already told
    // the app, which signs the user out). Return the 401 as it is.
    if (!fresh) return response
    sent.copy.headers.set('Authorization', `Bearer ${fresh}`)
    return globalThis.fetch(sent.copy)
  },

  onError({ error, id }) {
    pending.delete(id)
    // fetch rejects (offline, DNS, server down) become ApiError status 0.
    if (error instanceof ApiError) return error
    return new ApiError(0, 'network_error', error instanceof Error ? error.message : 'network error')
  },
}

api.use(auth)
