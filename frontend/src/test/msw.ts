import { setupServer } from 'msw/node'

/**
 * The MSW server for unit/component tests. It starts with no handlers; each
 * test adds what it needs with server.use(http.get(apiUrl('/api/v1/...'), ...)).
 */
export const server = setupServer()

/** Absolute URL of an API path as the client calls it under jsdom. */
export function apiUrl(path: string) {
  return `${window.location.origin}${path}`
}
