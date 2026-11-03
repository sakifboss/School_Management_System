import createClient, { type Middleware } from 'openapi-fetch'

import { ApiError } from './errors'
import type { paths } from './schema'

/**
 * The typed API client. Paths, params, bodies and responses all come from
 * the generated schema.d.ts (`npm run gen:api`), so a renamed field in
 * openapi.yaml is a compile error here, not a runtime surprise.
 *
 * Only features/<module>/api.ts may import this (frontend rule: one place
 * calls the API). WEB 1 adds the auth middleware (Bearer token + refresh).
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

/** fetch rejects (offline, DNS, server down) become ApiError status 0. */
const networkErrors: Middleware = {
  onError({ error }) {
    if (error instanceof ApiError) return error
    return new ApiError(0, 'network_error', error instanceof Error ? error.message : 'network error')
  },
}

api.use(networkErrors)
