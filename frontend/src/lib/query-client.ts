import { QueryClient } from '@tanstack/react-query'

import { isApiError } from '@/lib/api/errors'

/**
 * One QueryClient for the app; it is also passed into the router context so
 * route loaders can call queryClient.ensureQueryData(...) before rendering.
 */
export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // Data is "fresh" for 30s: navigating back and forth doesn't refetch.
        staleTime: 30_000,
        // Retry once for network/5xx hiccups. A 4xx answer (validation,
        // 403, 404) won't change on retry, so fail fast.
        retry: (failures, error) => failures < 1 && !(isApiError(error) && error.isClientError),
        refetchOnWindowFocus: false,
      },
    },
  })
}
