import { keepPreviousData, queryOptions } from '@tanstack/react-query'

import { api } from '@/lib/api/client'
import { isApiError, unwrap } from '@/lib/api/errors'
import type { components, paths } from '@/lib/api/schema'

type Ok<P extends keyof paths> = paths[P] extends {
  get: { responses: { 200: { content: { 'application/json': infer T } } } }
}
  ? T
  : never

export type AdminDashboard = Ok<'/api/v1/dashboard/admin'>
/** The fee-collection period: both dates, or neither (= this month so far). */
export type AdminDashboardParams = { from?: string; to?: string }
export type TeacherDashboard = Ok<'/api/v1/dashboard/teacher'>
export type AccountantDashboard = Ok<'/api/v1/dashboard/accountant'>
export type FeesSnapshot = components['schemas']['FeesSnapshot']
export type AttendanceToday = components['schemas']['AttendanceToday']

/** Query keys: [module, entity] (CLAUDE.md rule 1). Notices and payments invalidate ['dashboard']. */
export const dashboardKeys = {
  all: ['dashboard'] as const,
  admin: (params: AdminDashboardParams) => [...dashboardKeys.all, 'admin', params] as const,
  teacher: () => [...dashboardKeys.all, 'teacher'] as const,
  accountant: () => [...dashboardKeys.all, 'accountant'] as const,
}

// Dashboards are "today" numbers: refetch when the tab comes back after a minute.
const fresh = { staleTime: 60_000, refetchOnWindowFocus: true } as const

export function adminDashboardQuery(params: AdminDashboardParams) {
  return queryOptions({
    queryKey: dashboardKeys.admin(params),
    queryFn: async () => unwrap(await api.GET('/api/v1/dashboard/admin', { params: { query: params } })),
    // A new fee period keeps the old numbers on screen until the new ones arrive.
    placeholderData: keepPreviousData,
    ...fresh,
  })
}

/** The teacher's day; null when the login has no staff record (404 not_staff). */
export const teacherDashboardQuery = queryOptions({
  queryKey: dashboardKeys.teacher(),
  queryFn: async () => {
    try {
      return unwrap(await api.GET('/api/v1/dashboard/teacher'))
    } catch (err) {
      if (isApiError(err) && err.code === 'not_staff') return null
      throw err
    }
  },
  ...fresh,
})

export const accountantDashboardQuery = queryOptions({
  queryKey: dashboardKeys.accountant(),
  queryFn: async () => unwrap(await api.GET('/api/v1/dashboard/accountant')),
  ...fresh,
})
