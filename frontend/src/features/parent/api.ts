import { queryOptions } from '@tanstack/react-query'

import { api } from '@/lib/api/client'
import { isApiError, unwrap } from '@/lib/api/errors'
import type { components } from '@/lib/api/schema'

export type ParentMe = components['schemas']['ParentPanelMe']
export type ParentChild = components['schemas']['ParentPanelChild']
export type ParentDashboard = components['schemas']['ParentPanelDashboard']
export type ChildDashboard = components['schemas']['StudentPanelDashboard']
export type ChildProfile = components['schemas']['StudentPanelProfile']
export type ChildAttendance = components['schemas']['StudentPanelAttendance']
export type ChildRoutine = components['schemas']['StudentPanelRoutine']
export type PanelEnrollment = components['schemas']['StudentPanelEnrollment']
export type PanelSummary = components['schemas']['StudentPanelSummary']

// Keys: ['parent', entity, params]. Every child page is keyed by the child,
// so switching children shows cached pages at once.
export const parentKeys = {
  all: ['parent'] as const,
  me: () => [...parentKeys.all, 'me'] as const,
  dashboard: (studentId: string | undefined) =>
    [...parentKeys.all, 'dashboard', { studentId: studentId ?? null }] as const,
  child: (id: string) => [...parentKeys.all, 'child', { id }] as const,
  attendance: (id: string, month: string | undefined) =>
    [...parentKeys.all, 'attendance', { id, month: month ?? null }] as const,
  routine: (id: string) => [...parentKeys.all, 'routine', { id }] as const,
}

/** The guardian and their linked children (GET /parent/me). */
export const parentMeQuery = queryOptions({
  queryKey: parentKeys.me(),
  queryFn: async () => unwrap(await api.GET('/api/v1/parent/me')),
})

/** Guardian, children and one child's day (no id: the API's first child). */
export function parentDashboardQuery(studentId: string | undefined) {
  return queryOptions({
    queryKey: parentKeys.dashboard(studentId),
    queryFn: async () =>
      unwrap(
        await api.GET('/api/v1/parent/dashboard', { params: { query: studentId ? { student_id: studentId } : {} } }),
      ),
  })
}

export function childQuery(id: string) {
  return queryOptions({
    queryKey: parentKeys.child(id),
    queryFn: async () => unwrap(await api.GET('/api/v1/parent/children/{id}', { params: { path: { id } } })),
  })
}

/**
 * A child's month. 404 not_enrolled (no enrollment this year) resolves to
 * null so the page can say so instead of showing an error.
 */
export function childAttendanceQuery(id: string, month: string | undefined) {
  return queryOptions({
    queryKey: parentKeys.attendance(id, month),
    queryFn: async () => {
      try {
        return unwrap(
          await api.GET('/api/v1/parent/children/{id}/attendance', {
            params: { path: { id }, query: month ? { month } : {} },
          }),
        )
      } catch (err) {
        if (isApiError(err) && err.code === 'not_enrolled') return null
        throw err
      }
    },
  })
}

/** A child's class routine; null when not enrolled this year (404 not_enrolled). */
export function childRoutineQuery(id: string) {
  return queryOptions({
    queryKey: parentKeys.routine(id),
    queryFn: async () => {
      try {
        return unwrap(await api.GET('/api/v1/parent/children/{id}/routine', { params: { path: { id } } }))
      } catch (err) {
        if (isApiError(err) && err.code === 'not_enrolled') return null
        throw err
      }
    },
  })
}

/** The child a page shows: the one in the URL if it is theirs, else the first. */
export function pickChild(children: readonly ParentChild[], wanted: string | undefined): ParentChild | undefined {
  return children.find((c) => c.id === wanted) ?? children[0]
}
