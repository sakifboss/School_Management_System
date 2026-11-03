import type { QueryClient } from '@tanstack/react-query'
import { createRouter, type RouterHistory } from '@tanstack/react-router'
import { toast } from 'sonner'

import i18n from '@/lib/i18n'
import { onSessionExpired } from '@/lib/auth/refresh'

import { routeTree } from './routeTree.gen'

/**
 * Builds the app router. main.tsx uses it with a real QueryClient; tests use
 * it with memory history to render real pages.
 */
// Only the history is configurable (tests use memory history). Accepting any
// router option here would widen the route tree type and silently turn off
// type checking of <Link to> and navigate().
export function createAppRouter(queryClient: QueryClient, options: { history?: RouterHistory } = {}) {
  const router = createRouter({
    routeTree,
    context: { queryClient },
    // Hovering a link starts loading the next page's data.
    defaultPreload: 'intent',
    // Let TanStack Query decide freshness; the router shouldn't cache loader
    // results on top of it.
    defaultPreloadStaleTime: 0,
    scrollRestoration: true,
    ...options,
  })
  return router
}

/**
 * The refresh cookie is gone (expired, revoked, signed out elsewhere):
 * forget everything cached for this user and re-run the route guards, which
 * send the user to /login?redirect=<where they were>. Returns unsubscribe.
 */
export function handleSessionExpiry(router: ReturnType<typeof createAppRouter>, queryClient: QueryClient) {
  return onSessionExpired(() => {
    queryClient.clear()
    toast.warning(i18n.t('auth.sessionExpired'))
    void router.invalidate()
  })
}

// Registers the router type globally so <Link to> and useParams are typed.
declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>
  }
}
