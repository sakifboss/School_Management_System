import { keepPreviousData, queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api/client'
import { toDataUrl } from '@/lib/api/data-url'
import { unwrap } from '@/lib/api/errors'
import type { components, paths } from '@/lib/api/schema'
import { saveResponse } from '@/lib/api/download'

export type Student = components['schemas']['Student']
export type StudentInput = components['schemas']['StudentInput']
export type StudentListItem = components['schemas']['StudentListItem']
export type StudentProfile = components['schemas']['StudentProfile']
export type Enrollment = components['schemas']['Enrollment']
export type Guardian = components['schemas']['Guardian']
export type GuardianInput = components['schemas']['GuardianInput']
export type LinkedGuardian = components['schemas']['LinkedGuardian']
export type AdmissionRequest = components['schemas']['AdmissionRequest']
export type StudentDocument = components['schemas']['StudentDocument']
export type PromotionRequest = components['schemas']['PromotionRequest']
export type ImportResult = components['schemas']['ImportResult']
export type GuardianLinkInput = NonNullable<
  paths['/api/v1/students/{id}/guardians']['post']['requestBody']
>['content']['application/json']

export type StudentListParams = NonNullable<paths['/api/v1/students']['get']['parameters']['query']>

export const studentKeys = {
  all: ['students'] as const,
  lists: () => [...studentKeys.all, 'list'] as const,
  list: (params: StudentListParams) => [...studentKeys.lists(), params] as const,
  detail: (id: string) => [...studentKeys.all, 'detail', id] as const,
  guardianSearch: (q: string) => [...studentKeys.all, 'guardians', q] as const,
  photo: (id: string) => [...studentKeys.all, 'photo', id] as const,
}

export type AccountInput = NonNullable<
  paths['/api/v1/guardians/{id}/account']['post']['requestBody']
>['content']['application/json']

/**
 * A student photo as a data: URL. GET /students/{id}/photo needs the Bearer
 * token, so an <img src> can't point at the API directly. The API answers
 * the office (in scope), the student themself and their guardians.
 */
export function studentPhotoQuery(id: string) {
  return queryOptions({
    queryKey: studentKeys.photo(id),
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/students/{id}/photo', {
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

/** Office: give a guardian a Parents panel login; the student's guardian cards show it. */
export function useCreateGuardianAccount(studentId: string, guardianId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (body: AccountInput) =>
      unwrap(await api.POST('/api/v1/guardians/{id}/account', { params: { path: { id: guardianId } }, body })),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: studentKeys.detail(studentId) }),
        qc.invalidateQueries({ queryKey: [...studentKeys.all, 'guardian', guardianId] }),
      ]),
  })
}

// ---------------------------------------------------------------- queries

export function studentsQuery(params: StudentListParams) {
  return queryOptions({
    queryKey: studentKeys.list(params),
    queryFn: async () => unwrap(await api.GET('/api/v1/students', { params: { query: params } })),
    placeholderData: keepPreviousData,
  })
}

export function studentQuery(id: string) {
  return queryOptions({
    queryKey: studentKeys.detail(id),
    queryFn: async () => unwrap(await api.GET('/api/v1/students/{id}', { params: { path: { id } } })),
  })
}

/** Guardian directory search (needs sections:all; teachers get 403). */
export function guardianSearchQuery(q: string) {
  return queryOptions({
    queryKey: studentKeys.guardianSearch(q),
    queryFn: async () =>
      unwrap(await api.GET('/api/v1/guardians', { params: { query: { q, page: 1, page_size: 10 } } })).data,
    enabled: q.trim().length >= 2,
    staleTime: 10_000,
  })
}

/** One guardian (e.g. the existing one a 409 guardian_phone_taken points to). */
export function guardianQuery(id: string) {
  return queryOptions({
    queryKey: [...studentKeys.all, 'guardian', id] as const,
    queryFn: async () => unwrap(await api.GET('/api/v1/guardians/{id}', { params: { path: { id } } })),
  })
}

// ---------------------------------------------------------------- admission and edits

export function useAdmitStudent() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (body: AdmissionRequest) => unwrap(await api.POST('/api/v1/students/admissions', { body })),
    onSuccess: (profile) => {
      qc.setQueryData(studentKeys.detail(profile.id), profile)
      return qc.invalidateQueries({ queryKey: studentKeys.lists() })
    },
  })
}

export function useUpdateStudent(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (body: StudentInput) =>
      unwrap(await api.PUT('/api/v1/students/{id}', { params: { path: { id } }, body })),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: studentKeys.detail(id) }),
        qc.invalidateQueries({ queryKey: studentKeys.lists() }),
      ]),
  })
}

export function useDeleteStudent() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      unwrap(await api.DELETE('/api/v1/students/{id}', { params: { path: { id } } }))
    },
    onSuccess: (_d, id) => {
      qc.removeQueries({ queryKey: studentKeys.detail(id) })
      return qc.invalidateQueries({ queryKey: studentKeys.lists() })
    },
  })
}

/** Changes to one student's guardians, enrollment or documents refresh that profile (and lists). */
function useProfileMutation<TVars, TData>(studentId: string, fn: (vars: TVars) => Promise<TData>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: studentKeys.detail(studentId) }),
        qc.invalidateQueries({ queryKey: studentKeys.lists() }),
      ]),
  })
}

export function useLinkGuardian(studentId: string) {
  return useProfileMutation(studentId, async (body: GuardianLinkInput) =>
    unwrap(await api.POST('/api/v1/students/{id}/guardians', { params: { path: { id: studentId } }, body })),
  )
}

export function useUnlinkGuardian(studentId: string) {
  return useProfileMutation(studentId, async (guardianId: string) =>
    unwrap(
      await api.DELETE('/api/v1/students/{id}/guardians/{guardianId}', {
        params: { path: { id: studentId, guardianId } },
      }),
    ),
  )
}

export function useSetPrimaryGuardian(studentId: string) {
  return useProfileMutation(studentId, async (guardianId: string) =>
    unwrap(
      await api.PUT('/api/v1/students/{id}/guardians/{guardianId}/primary', {
        params: { path: { id: studentId, guardianId } },
      }),
    ),
  )
}

export function useUpdatePlacement(studentId: string) {
  return useProfileMutation(
    studentId,
    async ({ enrollmentId, section_id, roll }: { enrollmentId: string; section_id: string; roll: number }) =>
      unwrap(
        await api.PUT('/api/v1/enrollments/{id}', {
          params: { path: { id: enrollmentId } },
          body: { section_id, roll },
        }),
      ),
  )
}

export function useUploadDocument(studentId: string) {
  return useProfileMutation(studentId, async ({ file, kind }: { file: File; kind: StudentDocument['kind'] }) => {
    const form = new FormData()
    form.append('file', file)
    form.append('kind', kind)
    return unwrap(
      await api.POST('/api/v1/students/{id}/documents', {
        params: { path: { id: studentId } },
        // openapi-fetch sends FormData as-is (the browser sets the boundary).
        body: form as never,
        bodySerializer: (b) => b as unknown as FormData,
      }),
    )
  })
}

export function useDeleteDocument(studentId: string) {
  return useProfileMutation(studentId, async (docId: string) => {
    unwrap(await api.DELETE('/api/v1/students/{id}/documents/{docId}', { params: { path: { id: studentId, docId } } }))
  })
}

/** Downloads a document as a blob and saves it under its own filename (rule 10). */
export async function downloadDocument(studentId: string, doc: StudentDocument) {
  const { data, error, response } = await api.GET('/api/v1/students/{id}/documents/{docId}', {
    params: { path: { id: studentId, docId: doc.id } },
    parseAs: 'blob',
  })
  // Errors are still JSON, so pass them on (a 404 keeps its code).
  unwrap({ data, error, response })
  saveResponse(data as Blob, response, doc.file_name)
}

// ---------------------------------------------------------------- import and promotion

export async function downloadImportTemplate() {
  const { data, error, response } = await api.GET('/api/v1/students/import/template', { parseAs: 'blob' })
  unwrap({ data, error, response })
  saveResponse(data as Blob, response, 'students-import-template.csv')
}

export function useImportStudents() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ file, academicYearId, dryRun }: { file: File; academicYearId?: string; dryRun: boolean }) => {
      const form = new FormData()
      form.append('file', file)
      if (academicYearId) form.append('academic_year_id', academicYearId)
      return unwrap(
        await api.POST('/api/v1/students/import', {
          params: { query: { dry_run: dryRun } },
          body: form as never,
          bodySerializer: (b) => b as unknown as FormData,
        }),
      )
    },
    onSuccess: (result) => {
      if (!result.dry_run) return qc.invalidateQueries({ queryKey: studentKeys.lists() })
    },
  })
}

export function usePromote() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (body: PromotionRequest) => unwrap(await api.POST('/api/v1/enrollments/promote', { body })).data,
    // Every promoted student's profile and every list changed.
    onSuccess: () => qc.invalidateQueries({ queryKey: studentKeys.all }),
  })
}
