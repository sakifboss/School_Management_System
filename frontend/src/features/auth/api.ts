import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'

import { api } from '@/lib/api/client'
import { unwrap } from '@/lib/api/errors'
import type { components } from '@/lib/api/schema'
import { cookieApi } from '@/lib/auth/refresh'
import { clearAccessToken, getAccessToken, setAccessToken } from '@/lib/auth/token'

export type Me = components['schemas']['Me']
type LoginBody = components['schemas']['LoginRequest']
type ResetBody = components['schemas']['ResetPasswordRequest']
type ChangeBody = components['schemas']['ChangePasswordRequest']

export const authKeys = {
  all: ['auth'] as const,
  me: () => [...authKeys.all, 'me'] as const,
}

/** GET /me: the user, school, roles and flat permission list (CLAUDE.md rule 4). */
export const meQueryOptions = queryOptions({
  queryKey: authKeys.me(),
  queryFn: async () => unwrap(await api.GET('/api/v1/me')),
  staleTime: 5 * 60_000,
})

/**
 * The signed-in user inside _app / _portal (their beforeLoad guarantees the
 * data is cached). Disabled without a token so nothing fetches /me while
 * signed out.
 */
export function useMe() {
  return useQuery({ ...meQueryOptions, enabled: getAccessToken() !== null })
}

export function useLogin() {
  const queryClient = useQueryClient()
  const router = useRouter()
  return useMutation({
    mutationFn: async (body: LoginBody) => unwrap(await api.POST('/api/v1/auth/login', { body })),
    onSuccess: async (token) => {
      setAccessToken(token)
      // Drop anything cached for a previous user, then let the root
      // beforeLoad load /me for this one.
      queryClient.clear()
      await router.invalidate()
    },
  })
}

export function useLogout() {
  const queryClient = useQueryClient()
  const router = useRouter()
  return useMutation({
    // Logout always succeeds on the server; even if the call fails (offline)
    // we still forget the token locally.
    mutationFn: async () => {
      await cookieApi.POST('/api/v1/auth/logout').catch(() => undefined)
    },
    onSettled: async () => {
      clearAccessToken()
      queryClient.clear()
      await router.invalidate() // _app's beforeLoad now sends the user to /login
    },
  })
}

export function useForgotPassword() {
  return useMutation({
    mutationFn: async (email: string) => unwrap(await api.POST('/api/v1/auth/forgot-password', { body: { email } })),
  })
}

export function useResetPassword() {
  return useMutation({
    mutationFn: async (body: ResetBody) => {
      unwrap(await api.POST('/api/v1/auth/reset-password', { body }))
    },
  })
}

export function useChangePassword() {
  return useMutation({
    mutationFn: async (body: ChangeBody) => {
      unwrap(await api.POST('/api/v1/auth/change-password', { body }))
    },
  })
}
