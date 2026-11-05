import type { QueryClient } from '@tanstack/react-query'
import { createRootRouteWithContext, Link, Outlet } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/common/empty-state'
import { ErrorState } from '@/components/common/error-state'
import { Button } from '@/components/ui/button'
import { Toaster } from '@/components/ui/sonner'
import { loadMe } from '@/features/auth/session'

/** What every route's loader / beforeLoad receives (set in router.tsx). */
export type RouterContext = {
  queryClient: QueryClient
}

// Devtools are dev-only: import.meta.env.DEV is a build-time constant, so in
// production the lazy import is dropped from the bundle entirely.
const Devtools = import.meta.env.DEV
  ? lazy(async () => {
      const [{ TanStackRouterDevtools }, { ReactQueryDevtools }] = await Promise.all([
        import('@tanstack/react-router-devtools'),
        import('@tanstack/react-query-devtools'),
      ])
      return {
        default: () => (
          <>
            {/* Top-left (over the sidebar logo): bottom-right covered the Save
                buttons of the sticky save bars. */}
            <TanStackRouterDevtools position="top-left" />
            <ReactQueryDevtools buttonPosition="bottom-left" />
          </>
        ),
      }
    })
  : () => null

export const Route = createRootRouteWithContext<RouterContext>()({
  // Runs before every page: who is signed in? What this returns is merged
  // into the context of every child route, so guards read context.me.
  beforeLoad: async ({ context }) => ({ me: await loadMe(context.queryClient) }),
  component: RootLayout,
  notFoundComponent: NotFound,
  errorComponent: ({ reset }) => (
    <main className="mx-auto max-w-lg p-6">
      <ErrorState onRetry={reset} />
    </main>
  ),
})

function RootLayout() {
  return (
    <>
      <Outlet />
      <Toaster richColors closeButton />
      <Suspense>
        <Devtools />
      </Suspense>
    </>
  )
}

function NotFound() {
  const { t } = useTranslation()
  return (
    <main className="mx-auto max-w-lg p-6">
      <EmptyState
        title={t('errors.notFoundTitle')}
        description={t('errors.notFoundHint')}
        action={
          <Button asChild variant="outline">
            <Link to="/">{t('errors.goHome')}</Link>
          </Button>
        }
      />
    </main>
  )
}
