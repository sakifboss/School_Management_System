import { keepPreviousData, queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api/client'
import { unwrap } from '@/lib/api/errors'
import type { components, paths } from '@/lib/api/schema'

export type Staff = components['schemas']['Staff']
export type StaffInput = components['schemas']['StaffInput']
export type CreateStaffInput = components['schemas']['CreateStaffRequest']
export type StaffProfile = components['schemas']['StaffProfile']
export type TeacherAssignment = components['schemas']['TeacherAssignment']
export type ClassTeacher = components['schemas']['ClassTeacher']
export type StaffType = Staff['staff_type']

export type StaffListParams = NonNullable<paths['/api/v1/staff']['get']['parameters']['query']>
export type AssignmentParams = NonNullable<paths['/api/v1/teacher-assignments']['get']['parameters']['query']>
export type AccountInput = NonNullable<
  paths['/api/v1/staff/{id}/account']['post']['requestBody']
>['content']['application/json']
export type SectionAssignmentsInput = NonNullable<
  paths['/api/v1/teacher-assignments/sections/{sectionId}']['put']['requestBody']
>['content']['application/json']

/** Query keys: [module, entity, params] (CLAUDE.md rule 1). */
export const staffKeys = {
  all: ['staff'] as const,
  lists: () => [...staffKeys.all, 'list'] as const,
  list: (params: StaffListParams) => [...staffKeys.lists(), params] as const,
  details: () => [...staffKeys.all, 'detail'] as const,
  detail: (id: string) => [...staffKeys.details(), id] as const,
  teachers: () => [...staffKeys.all, 'teachers'] as const,
  assignments: () => [...staffKeys.all, 'assignments'] as const,
  assignmentList: (params: AssignmentParams) => [...staffKeys.assignments(), params] as const,
  classTeachers: () => [...staffKeys.all, 'class-teachers'] as const,
  classTeacherList: (yearId: string | undefined) => [...staffKeys.classTeachers(), yearId ?? 'active'] as const,
}

// ---------------------------------------------------------------- queries

export function staffListQuery(params: StaffListParams) {
  return queryOptions({
    queryKey: staffKeys.list(params),
    queryFn: async () => unwrap(await api.GET('/api/v1/staff', { params: { query: params } })),
    placeholderData: keepPreviousData,
  })
}

export function staffQuery(id: string) {
  return queryOptions({
    queryKey: staffKeys.detail(id),
    queryFn: async () => unwrap(await api.GET('/api/v1/staff/{id}', { params: { path: { id } } })),
  })
}

/**
 * Everyone who can be given a class: active staff of type teacher or admin
 * (the API's rule for assignments and class teachers). The list endpoint
 * pages at most 100 rows, so this reads every page.
 */
export const teachersQuery = queryOptions({
  queryKey: staffKeys.teachers(),
  queryFn: async () => {
    const out: Staff[] = []
    for (let page = 1; ; page++) {
      const res = unwrap(
        await api.GET('/api/v1/staff', { params: { query: { status: 'active', page, page_size: 100 } } }),
      )
      out.push(...res.data.filter((s) => s.staff_type === 'teacher' || s.staff_type === 'admin'))
      if (page >= res.meta.total_pages) return out
    }
  },
  staleTime: 30_000,
})

/** Teaching assignments (the API defaults to the active year). */
export function assignmentsQuery(params: AssignmentParams) {
  return queryOptions({
    queryKey: staffKeys.assignmentList(params),
    queryFn: async () => unwrap(await api.GET('/api/v1/teacher-assignments', { params: { query: params } })).data,
  })
}

export function classTeachersQuery(yearId: string | undefined) {
  return queryOptions({
    queryKey: staffKeys.classTeacherList(yearId),
    queryFn: async () =>
      unwrap(
        await api.GET('/api/v1/class-teachers', {
          params: { query: yearId ? { academic_year_id: yearId } : {} },
        }),
      ).data,
  })
}

// ---------------------------------------------------------------- staff records

/** A changed person shows up in lists, their profile and the teacher pickers. */
function invalidatePerson(qc: ReturnType<typeof useQueryClient>, id?: string) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: staffKeys.lists() }),
    qc.invalidateQueries({ queryKey: staffKeys.teachers() }),
    id ? qc.invalidateQueries({ queryKey: staffKeys.detail(id) }) : undefined,
  ])
}

export function useCreateStaff() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (body: CreateStaffInput) => unwrap(await api.POST('/api/v1/staff', { body })),
    onSuccess: () => invalidatePerson(qc),
  })
}

export function useUpdateStaff(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (body: StaffInput) =>
      unwrap(await api.PUT('/api/v1/staff/{id}', { params: { path: { id } }, body })),
    // Names also appear in assignment and class-teacher rows.
    onSuccess: () =>
      Promise.all([
        invalidatePerson(qc, id),
        qc.invalidateQueries({ queryKey: staffKeys.assignments() }),
        qc.invalidateQueries({ queryKey: staffKeys.classTeachers() }),
      ]),
  })
}

export function useDeleteStaff() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      unwrap(await api.DELETE('/api/v1/staff/{id}', { params: { path: { id } } }))
    },
    onSuccess: (_d, id) => {
      qc.removeQueries({ queryKey: staffKeys.detail(id) })
      return invalidatePerson(qc)
    },
  })
}

export function useCreateStaffAccount(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (body: AccountInput) =>
      unwrap(await api.POST('/api/v1/staff/{id}/account', { params: { path: { id } }, body })),
    onSuccess: () => invalidatePerson(qc, id),
  })
}

// ---------------------------------------------------------------- duties

/** Duties show on every profile, so a change refreshes the profiles too. */
function invalidateDuties(qc: ReturnType<typeof useQueryClient>, key: readonly unknown[]) {
  return Promise.all([qc.invalidateQueries({ queryKey: key }), qc.invalidateQueries({ queryKey: staffKeys.details() })])
}

/** Replaces one section's whole subject -> teacher list (one transaction). */
export function useSetSectionAssignments() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ sectionId, body }: { sectionId: string; body: SectionAssignmentsInput }) =>
      unwrap(
        await api.PUT('/api/v1/teacher-assignments/sections/{sectionId}', {
          params: { path: { sectionId } },
          body,
        }),
      ).data,
    onSuccess: () => invalidateDuties(qc, staffKeys.assignments()),
  })
}

export function useSetClassTeacher() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ sectionId, staffId, yearId }: { sectionId: string; staffId: string; yearId?: string }) =>
      unwrap(
        await api.PUT('/api/v1/class-teachers/{sectionId}', {
          params: { path: { sectionId } },
          body: { staff_id: staffId, ...(yearId ? { academic_year_id: yearId } : {}) },
        }),
      ),
    onSuccess: () => invalidateDuties(qc, staffKeys.classTeachers()),
  })
}

export function useRemoveClassTeacher() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ sectionId, yearId }: { sectionId: string; yearId?: string }) => {
      unwrap(
        await api.DELETE('/api/v1/class-teachers/{sectionId}', {
          params: { path: { sectionId }, query: yearId ? { academic_year_id: yearId } : {} },
        }),
      )
    },
    onSuccess: () => invalidateDuties(qc, staffKeys.classTeachers()),
  })
}
