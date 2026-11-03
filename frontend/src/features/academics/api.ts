import { keepPreviousData, queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api/client'
import { unwrap } from '@/lib/api/errors'
import type { components } from '@/lib/api/schema'

export type AcademicYear = components['schemas']['AcademicYear']
export type AcademicYearInput = components['schemas']['AcademicYearRequest']
export type SchoolClass = components['schemas']['Class']
export type ClassInput = components['schemas']['ClassRequest']
export type Section = components['schemas']['Section']
export type SectionInput = components['schemas']['SectionRequest']
export type Subject = components['schemas']['Subject']
export type SubjectInput = components['schemas']['SubjectRequest']
export type ClassSubject = components['schemas']['ClassSubject']
export type ClassSubjectsInput = components['schemas']['ClassSubjectsRequest']

// A school has a handful of years and classes: load them all in one page.
const ALL = { page: 1, page_size: 100 }

/** Query keys: [module, entity, params] (CLAUDE.md rule 1). */
export const academicsKeys = {
  all: ['academics'] as const,
  years: () => [...academicsKeys.all, 'years'] as const,
  classes: () => [...academicsKeys.all, 'classes'] as const,
  subjects: (params: { page: number; page_size: number; q?: string }) =>
    [...academicsKeys.all, 'subjects', params] as const,
  allSubjects: () => [...academicsKeys.all, 'subjects', 'all'] as const,
  classSubjects: (classId: string) => [...academicsKeys.all, 'class-subjects', classId] as const,
}

// ---------------------------------------------------------------- queries

export const yearsQuery = queryOptions({
  queryKey: academicsKeys.years(),
  queryFn: async () => unwrap(await api.GET('/api/v1/academic-years', { params: { query: ALL } })).data,
})

export const classesQuery = queryOptions({
  queryKey: academicsKeys.classes(),
  queryFn: async () => unwrap(await api.GET('/api/v1/classes', { params: { query: ALL } })).data,
})

export function subjectsQuery(params: { page: number; page_size: number; q?: string }) {
  return queryOptions({
    queryKey: academicsKeys.subjects(params),
    queryFn: async () => unwrap(await api.GET('/api/v1/subjects', { params: { query: params } })),
    // Keep the old page on screen while the next one loads (no flash).
    placeholderData: keepPreviousData,
  })
}

/** Every subject (for the class-subject matrix). */
export const allSubjectsQuery = queryOptions({
  queryKey: academicsKeys.allSubjects(),
  queryFn: async () => unwrap(await api.GET('/api/v1/subjects', { params: { query: ALL } })).data,
})

export function classSubjectsQuery(classId: string) {
  return queryOptions({
    queryKey: academicsKeys.classSubjects(classId),
    queryFn: async () =>
      unwrap(await api.GET('/api/v1/classes/{id}/subjects', { params: { path: { id: classId } } })).data,
  })
}

// ---------------------------------------------------------------- years

export function useSaveYear() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, body }: { id?: string; body: AcademicYearInput }) =>
      id
        ? unwrap(await api.PUT('/api/v1/academic-years/{id}', { params: { path: { id } }, body }))
        : unwrap(await api.POST('/api/v1/academic-years', { body })),
    onSuccess: () => qc.invalidateQueries({ queryKey: academicsKeys.years() }),
  })
}

export function useActivateYear() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) =>
      unwrap(await api.POST('/api/v1/academic-years/{id}/activate', { params: { path: { id } } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: academicsKeys.years() }),
  })
}

export function useDeleteYear() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      unwrap(await api.DELETE('/api/v1/academic-years/{id}', { params: { path: { id } } }))
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: academicsKeys.years() }),
  })
}

// ---------------------------------------------------------------- classes and sections

export function useSaveClass() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, body }: { id?: string; body: ClassInput }) =>
      id
        ? unwrap(await api.PUT('/api/v1/classes/{id}', { params: { path: { id } }, body }))
        : unwrap(await api.POST('/api/v1/classes', { body })),
    onSuccess: () => qc.invalidateQueries({ queryKey: academicsKeys.classes() }),
  })
}

export function useDeleteClass() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      unwrap(await api.DELETE('/api/v1/classes/{id}', { params: { path: { id } } }))
    },
    onSuccess: (_d, id) => {
      qc.removeQueries({ queryKey: academicsKeys.classSubjects(id) })
      return qc.invalidateQueries({ queryKey: academicsKeys.classes() })
    },
  })
}

// Sections come embedded in GET /classes, so section changes refresh classes.
export function useSaveSection() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ classId, id, body }: { classId: string; id?: string; body: SectionInput }) =>
      id
        ? unwrap(await api.PUT('/api/v1/sections/{id}', { params: { path: { id } }, body }))
        : unwrap(await api.POST('/api/v1/classes/{id}/sections', { params: { path: { id: classId } }, body })),
    onSuccess: () => qc.invalidateQueries({ queryKey: academicsKeys.classes() }),
  })
}

export function useDeleteSection() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      unwrap(await api.DELETE('/api/v1/sections/{id}', { params: { path: { id } } }))
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: academicsKeys.classes() }),
  })
}

// ---------------------------------------------------------------- subjects

// Subject changes affect the subject lists and every class's subject list
// (names and marks are copied into ClassSubject rows).
function invalidateSubjects(qc: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: [...academicsKeys.all, 'subjects'] }),
    qc.invalidateQueries({ queryKey: [...academicsKeys.all, 'class-subjects'] }),
  ])
}

export function useSaveSubject() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, body }: { id?: string; body: SubjectInput }) =>
      id
        ? unwrap(await api.PUT('/api/v1/subjects/{id}', { params: { path: { id } }, body }))
        : unwrap(await api.POST('/api/v1/subjects', { body })),
    onSuccess: () => invalidateSubjects(qc),
  })
}

export function useDeleteSubject() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      unwrap(await api.DELETE('/api/v1/subjects/{id}', { params: { path: { id } } }))
    },
    onSuccess: () => invalidateSubjects(qc),
  })
}

// ---------------------------------------------------------------- class subjects

export function useSetClassSubjects() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ classId, body }: { classId: string; body: ClassSubjectsInput }) =>
      unwrap(await api.PUT('/api/v1/classes/{id}/subjects', { params: { path: { id: classId } }, body })).data,
    // The PUT returns the saved list: put it in the cache instead of refetching.
    onSuccess: (data, { classId }) => qc.setQueryData(academicsKeys.classSubjects(classId), data),
  })
}
