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
export type ContactInput = components['schemas']['StaffContactRequest']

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
  me: () => [...staffKeys.all, 'me'] as const,
  photos: () => [...staffKeys.all, 'photo'] as const,
  photo: (id: string) => [...staffKeys.photos(), id] as const,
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

// ---------------------------------------------------------------- my profile and photos

/** Photo types and size the API accepts (it checks the bytes, this only saves a round trip). */
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export const MAX_PHOTO_BYTES = 2 << 20

/** Reads a Blob as a data: URL (an <img src> that needs no cleanup, unlike object URLs). */
function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error ?? new Error('could not read the photo'))
    r.readAsDataURL(blob)
  })
}

/**
 * A staff photo as a data: URL. GET /staff/{id}/photo needs the Bearer
 * token, so an <img src> can't point at the API directly. Photos are at
 * most 2 MB, so keeping the encoded copy in the query cache is fine.
 */
export function staffPhotoQuery(id: string) {
  return queryOptions({
    queryKey: staffKeys.photo(id),
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/staff/{id}/photo', {
        params: { path: { id } },
        parseAs: 'blob',
      })
      unwrap({ data, error, response })
      return toDataUrl(data as Blob)
    },
    staleTime: 5 * 60_000, // the API caches it for 5 minutes too
    retry: false,
  })
}

/** My record changed: my profile, the dashboard header and (for admins) the staff pages. */
function invalidateMe(qc: ReturnType<typeof useQueryClient>, id: string, photo = false) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: staffKeys.me() }),
    qc.invalidateQueries({ queryKey: ['dashboard', 'teacher'] }),
    invalidatePerson(qc, id),
    photo ? qc.invalidateQueries({ queryKey: staffKeys.photo(id) }) : undefined,
  ])
}

/** PUT /staff/me: the fields a staff member may change themselves. */
export function useUpdateMyContact() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (body: ContactInput) => unwrap(await api.PUT('/api/v1/staff/me', { body })),
    onSuccess: (p) => invalidateMe(qc, p.id),
  })
}

export function useUploadMyPhoto() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData()
      form.append('file', file)
      return unwrap(
        await api.PUT('/api/v1/staff/me/photo', {
          // openapi-fetch sends FormData as-is (the browser sets the boundary).
          body: form as never,
          bodySerializer: (b) => b as unknown as FormData,
        }),
      )
    },
    onSuccess: (s) => invalidateMe(qc, s.id, true),
  })
}

export function useDeleteMyPhoto() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async () => unwrap(await api.DELETE('/api/v1/staff/me/photo')),
    onSuccess: (s) => invalidateMe(qc, s.id, true),
  })
}

/** An admin sets someone else's photo (staff:write). */
export function useSetStaffPhoto(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData()
      form.append('file', file)
      return unwrap(
        await api.PUT('/api/v1/staff/{id}/photo', {
          params: { path: { id } },
          body: form as never,
          bodySerializer: (b) => b as unknown as FormData,
        }),
      )
    },
    onSuccess: () => invalidateMe(qc, id, true),
  })
}

export function useDeleteStaffPhoto(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async () => unwrap(await api.DELETE('/api/v1/staff/{id}/photo', { params: { path: { id } } })),
    onSuccess: () => invalidateMe(qc, id, true),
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
