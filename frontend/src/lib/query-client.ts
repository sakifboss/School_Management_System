import { QueryClient } from '@tanstack/react-query'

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
        // Retry once for network/5xx hiccups. 4xx answers (validation, 403,
        // 404) won't change on retry; the API client marks them in WEB 0 part 3.
        retry: 1,
        refetchOnWindowFocus: false,
      },
    },
  })
}
