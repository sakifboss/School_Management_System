import { QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { onTestFinished } from 'vitest'

import { TooltipProvider } from '@/components/ui/tooltip'
import { resetSessionProbe } from '@/features/auth/session'
import { clearAccessToken } from '@/lib/auth/token'
import { createQueryClient } from '@/lib/query-client'
import { createAppRouter, handleSessionExpiry } from '@/router'

import { apiUrl, server } from './msw'

export const tokenBody = (t = 'token-1') => ({
  access_token: t,
  token_type: 'Bearer' as const,
  expires_in: 900,
  expires_at: '2030-01-01T00:00:00Z',
})

export function meBody(over: { roles?: string[]; permissions?: string[]; name?: string } = {}) {
  return {
    user: {
      id: '01926f3a-1c2b-7d4e-8f90-123456789abc',
      email: 'admin@dms.edu.bd',
      full_name: over.name ?? 'Rahim Uddin',
      phone: '',
      locale: 'bn' as const,
      last_login_at: null,
    },
    school: {
      id: '01926f3a-0000-7000-8000-abcdefabcdef',
      name: 'Dhaka Model School',
      code: 'dms',
      address: '',
      phone: '',
      email: null,
      timezone: 'Asia/Dhaka',
    },
    roles: over.roles ?? ['school_admin'],
    permissions: over.permissions ?? ['dashboard:admin'],
  }
}

export const apiError = (status: number, code: string, details: Record<string, unknown> = {}) =>
  HttpResponse.json({ error: { code, message: code, details } }, { status })

/**
 * Backend handlers for a session: `signedIn` decides whether the refresh
 * cookie still works. /me answers for any Bearer token.
 */
export function sessionHandlers({ signedIn = false, me = meBody() } = {}) {
  let cookie = signedIn
  server.use(
    http.post(apiUrl('/api/v1/auth/refresh'), () =>
      cookie ? HttpResponse.json(tokenBody('restored')) : apiError(401, 'invalid_refresh_token'),
    ),
    http.get(apiUrl('/api/v1/me'), ({ request }) =>
      request.headers.get('Authorization') ? HttpResponse.json(me) : apiError(401, 'unauthorized'),
    ),
    http.post(apiUrl('/api/v1/auth/login'), async ({ request }) => {
      const body = (await request.json()) as { email: string; password: string }
      if (body.password !== 'Admin@12345') return apiError(401, 'invalid_credentials')
      cookie = true
      return HttpResponse.json(tokenBody())
    }),
    http.post(apiUrl('/api/v1/auth/logout'), () => {
      cookie = false
      return new HttpResponse(null, { status: 204 })
    }),
  )
}

/** Renders the real app (all routes, guards, layouts) at `path`. */
export function renderApp(path: string) {
  clearAccessToken()
  resetSessionProbe()
  const queryClient = createQueryClient()
  const router = createAppRouter(queryClient, {
    history: createMemoryHistory({ initialEntries: [path] }),
  })
  // Unsubscribe when the test ends, so old routers don't react to later tests.
  onTestFinished(handleSessionExpiry(router, queryClient))
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>,
  )
  return { ...utils, router, queryClient }
}
