import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api/client'
import { saveResponse } from '@/lib/api/download'
import { unwrap } from '@/lib/api/errors'
import type { components, paths } from '@/lib/api/schema'

export type Exam = components['schemas']['Exam']
export type ExamSubject = components['schemas']['ExamSubject']
export type MarksGrid = components['schemas']['MarksGrid']
export type MarksRow = MarksGrid['rows'][number]
export type SectionResults = components['schemas']['SectionResults']
export type ResultRow = SectionResults['data'][number]
export type Marksheet = components['schemas']['Marksheet']
export type MarksheetSubject = Marksheet['subjects'][number]
export type ExamListParams = NonNullable<paths['/api/v1/exams']['get']['parameters']['query']>
export type CreateExamInput = paths['/api/v1/exams']['post']['requestBody']['content']['application/json']
export type UpdateExamInput = paths['/api/v1/exams/{id}']['put']['requestBody']['content']['application/json']
export type ExamSubjectInput = NonNullable<
  paths['/api/v1/exams/{id}/subjects/{examSubjectId}']['put']['requestBody']
>['content']['application/json']
export type MarksInput = paths['/api/v1/exams/{id}/marks']['put']['requestBody']['content']['application/json']
export type MarksRowInput = MarksInput['rows'][number]
export type PublishSummary =
  paths['/api/v1/exams/{id}/publish']['post']['responses']['200']['content']['application/json']
export type StudentResult =
  paths['/api/v1/student-results/{enrollmentId}']['get']['responses']['200']['content']['application/json']['data'][number]

/** Query keys: [module, entity, params] (CLAUDE.md rule 1). */
export const examKeys = {
  all: ['exams'] as const,
  lists: () => [...examKeys.all, 'list'] as const,
  list: (params: ExamListParams) => [...examKeys.lists(), params] as const,
  details: () => [...examKeys.all, 'detail'] as const,
  detail: (id: string) => [...examKeys.details(), id] as const,
  /** Everything computed from one exam's marks (grids, merit lists, marksheets). */
  exam: (id: string) => [...examKeys.all, 'of', id] as const,
  marks: (id: string, examSubjectId: string, sectionId: string) =>
    [...examKeys.exam(id), 'marks', examSubjectId, sectionId] as const,
  results: (id: string, sectionId: string) => [...examKeys.exam(id), 'results', sectionId] as const,
  marksheet: (id: string, enrollmentId: string) => [...examKeys.exam(id), 'marksheet', enrollmentId] as const,
  studentResults: () => [...examKeys.all, 'student-results'] as const,
  studentResult: (enrollmentId: string) => [...examKeys.studentResults(), enrollmentId] as const,
}

// ---------------------------------------------------------------- queries

/** Exams of a year (the active one by default), optionally one class. No pagination in the API. */
export function examsQuery(params: ExamListParams) {
  return queryOptions({
    queryKey: examKeys.list(params),
    queryFn: async () => unwrap(await api.GET('/api/v1/exams', { params: { query: params } })).data,
  })
}

/** One exam with its subjects and marks schemes. */
export function examQuery(id: string) {
  return queryOptions({
    queryKey: examKeys.detail(id),
    queryFn: async () => unwrap(await api.GET('/api/v1/exams/{id}', { params: { path: { id } } })),
  })
}

/** One subject's marks for one section (the spreadsheet grid). */
export function marksQuery(id: string, examSubjectId: string, sectionId: string) {
  return queryOptions({
    queryKey: examKeys.marks(id, examSubjectId, sectionId),
    queryFn: async () =>
      unwrap(
        await api.GET('/api/v1/exams/{id}/marks', {
          params: { path: { id }, query: { exam_subject_id: examSubjectId, section_id: sectionId } },
        }),
      ),
  })
}

/** A section's merit list (published exams only; 409 exam_not_published otherwise). */
export function resultsQuery(id: string, sectionId: string) {
  return queryOptions({
    queryKey: examKeys.results(id, sectionId),
    queryFn: async () =>
      unwrap(
        await api.GET('/api/v1/exams/{id}/results', { params: { path: { id }, query: { section_id: sectionId } } }),
      ),
  })
}

/** One student's marksheet. GPA, grades and positions come only from here (rule 11). */
export function marksheetQuery(id: string, enrollmentId: string) {
  return queryOptions({
    queryKey: examKeys.marksheet(id, enrollmentId),
    queryFn: async () =>
      unwrap(await api.GET('/api/v1/exams/{id}/results/{enrollmentId}', { params: { path: { id, enrollmentId } } })),
  })
}

/** Published results of one enrollment, oldest first (profile tab). */
export function studentResultsQuery(enrollmentId: string) {
  return queryOptions({
    queryKey: examKeys.studentResult(enrollmentId),
    queryFn: async () =>
      unwrap(await api.GET('/api/v1/student-results/{enrollmentId}', { params: { path: { enrollmentId } } })).data,
  })
}

/** The marksheet PDF, saved under the API's filename (rule 10). */
export async function downloadMarksheetPdf(id: string, enrollmentId: string) {
  const { data, error, response } = await api.GET('/api/v1/exams/{id}/results/{enrollmentId}/marksheet.pdf', {
    params: { path: { id, enrollmentId } },
    parseAs: 'blob',
  })
  // Errors are still JSON ({"error": {"code": "pdf_unavailable"}}), so pass them on.
  unwrap({ data, error, response })
  saveResponse(data as Blob, response, 'marksheet.pdf')
}

// ---------------------------------------------------------------- exams

export function useCreateExam() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (body: CreateExamInput) => unwrap(await api.POST('/api/v1/exams', { body })),
    onSuccess: async (exam) => {
      qc.setQueryData(examKeys.detail(exam.id), exam)
      await qc.invalidateQueries({ queryKey: examKeys.lists() })
    },
  })
}

export function useUpdateExam(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (body: UpdateExamInput) =>
      unwrap(await api.PUT('/api/v1/exams/{id}', { params: { path: { id } }, body })),
    onSuccess: async (exam) => {
      qc.setQueryData(examKeys.detail(id), exam)
      await qc.invalidateQueries({ queryKey: examKeys.lists() })
    },
  })
}

export function useDeleteExam() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => unwrap(await api.DELETE('/api/v1/exams/{id}', { params: { path: { id } } })),
    onSuccess: async (_data, id) => {
      qc.removeQueries({ queryKey: examKeys.detail(id) })
      qc.removeQueries({ queryKey: examKeys.exam(id) })
      await qc.invalidateQueries({ queryKey: examKeys.lists() })
    },
  })
}

/** Date and marks scheme of one exam subject; the exam in the cache gets the new subject. */
export function useUpdateExamSubject(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ examSubjectId, body }: { examSubjectId: string; body: ExamSubjectInput }) =>
      unwrap(
        await api.PUT('/api/v1/exams/{id}/subjects/{examSubjectId}', {
          params: { path: { id, examSubjectId } },
          body,
        }),
      ),
    onSuccess: async (subject) => {
      qc.setQueryData<Exam>(
        examKeys.detail(id),
        (exam) => exam && { ...exam, subjects: exam.subjects.map((s) => (s.id === subject.id ? subject : s)) },
      )
      // Grids carry the subject's scheme.
      await qc.invalidateQueries({ queryKey: examKeys.exam(id) })
    },
  })
}

// ---------------------------------------------------------------- marks

/**
 * Saves ONE student's marks (per-row autosave). The API answers with the
 * whole grid, but only that student's row is taken from it: with several
 * rows saving at once, a slower answer must not undo a faster one.
 */
export function useSaveMarksRow(id: string, examSubjectId: string, sectionId: string) {
  const qc = useQueryClient()
  const key = examKeys.marks(id, examSubjectId, sectionId)
  return useMutation({
    mutationFn: async (row: MarksRowInput) =>
      unwrap(
        await api.PUT('/api/v1/exams/{id}/marks', {
          params: { path: { id } },
          body: { exam_subject_id: examSubjectId, section_id: sectionId, rows: [row] },
        }),
      ),
    onSuccess: (grid, row) => {
      const saved = grid.rows.find((r) => r.enrollment_id === row.enrollment_id)
      qc.setQueryData<MarksGrid>(key, (old) =>
        old && saved
          ? { ...old, rows: old.rows.map((r) => (r.enrollment_id === saved.enrollment_id ? saved : r)) }
          : grid,
      )
    },
  })
}

// ---------------------------------------------------------------- publishing

/** Publishing and unlocking change everything computed from the marks. */
async function afterStatusChange(qc: ReturnType<typeof useQueryClient>, exam: Exam) {
  qc.setQueryData(examKeys.detail(exam.id), exam)
  await Promise.all([
    qc.invalidateQueries({ queryKey: examKeys.lists() }),
    qc.invalidateQueries({ queryKey: examKeys.exam(exam.id) }),
    qc.invalidateQueries({ queryKey: examKeys.studentResults() }),
  ])
}

export function usePublishExam(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (allowMissing: boolean) =>
      unwrap(
        await api.POST('/api/v1/exams/{id}/publish', {
          params: { path: { id } },
          body: allowMissing ? { allow_missing: true } : {},
        }),
      ),
    onSuccess: (summary) => afterStatusChange(qc, summary.exam),
  })
}

export function useUnlockExam(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (reason: string) =>
      unwrap(await api.POST('/api/v1/exams/{id}/unlock', { params: { path: { id } }, body: { reason } })),
    onSuccess: (exam) => afterStatusChange(qc, exam),
  })
}
