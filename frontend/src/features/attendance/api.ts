import { keepPreviousData, queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api/client'
import { unwrap } from '@/lib/api/errors'
import { saveResponse } from '@/lib/api/download'
import type { components, paths } from '@/lib/api/schema'

import { applyRecords } from './register'

export type AttendanceRegister = components['schemas']['AttendanceRegister']
export type AttendanceEntry = components['schemas']['AttendanceEntry']
export type AttendanceCounts = components['schemas']['AttendanceCounts']
export type MarkRequest = components['schemas']['MarkAttendanceRequest']
export type AttendanceRecord = MarkRequest['records'][number]
export type DailyReport = components['schemas']['DailyAttendanceReport']
export type MonthlyReport = components['schemas']['MonthlyAttendanceReport']
export type StudentAttendance = components['schemas']['StudentAttendance']
export type DailyParams = NonNullable<paths['/api/v1/attendance/reports/daily']['get']['parameters']['query']>

/** Query keys: [module, entity, params] (CLAUDE.md rule 1). */
export const attendanceKeys = {
  all: ['attendance'] as const,
  register: (sectionId: string, date: string) => [...attendanceKeys.all, 'register', sectionId, date] as const,
  reports: () => [...attendanceKeys.all, 'reports'] as const,
  daily: (params: DailyParams) => [...attendanceKeys.reports(), 'daily', params] as const,
  monthly: (sectionId: string, month: string) => [...attendanceKeys.reports(), 'monthly', sectionId, month] as const,
  students: () => [...attendanceKeys.all, 'student'] as const,
  student: (enrollmentId: string, from: string, to: string) =>
    [...attendanceKeys.students(), enrollmentId, from, to] as const,
}

// ---------------------------------------------------------------- queries

/** One section's register for one day (dates are always sent, so the key is exact). */
export function registerQuery(sectionId: string, date: string) {
  return queryOptions({
    queryKey: attendanceKeys.register(sectionId, date),
    queryFn: async () =>
      unwrap(
        await api.GET('/api/v1/attendance/sections/{sectionId}', {
          params: { path: { sectionId }, query: { date } },
        }),
      ),
  })
}

export function dailyReportQuery(params: DailyParams) {
  return queryOptions({
    queryKey: attendanceKeys.daily(params),
    queryFn: async () => unwrap(await api.GET('/api/v1/attendance/reports/daily', { params: { query: params } })),
    placeholderData: keepPreviousData,
  })
}

export function monthlyReportQuery(sectionId: string, month: string) {
  return queryOptions({
    queryKey: attendanceKeys.monthly(sectionId, month),
    queryFn: async () =>
      unwrap(
        await api.GET('/api/v1/attendance/reports/monthly', {
          params: { query: { section_id: sectionId, month, format: 'json' } },
        }),
      ) as MonthlyReport,
    placeholderData: keepPreviousData,
  })
}

/** One student's days in a range (profile tab). */
export function studentAttendanceQuery(enrollmentId: string, from: string, to: string) {
  return queryOptions({
    queryKey: attendanceKeys.student(enrollmentId, from, to),
    queryFn: async () =>
      unwrap(
        await api.GET('/api/v1/attendance/enrollments/{id}', {
          params: { path: { id: enrollmentId }, query: { from, to } },
        }),
      ),
  })
}

/** The month's report as the API's CSV, saved under its filename (rule 10). */
export async function downloadMonthlyCsv(sectionId: string, month: string) {
  const { data, error, response } = await api.GET('/api/v1/attendance/reports/monthly', {
    params: { query: { section_id: sectionId, month, format: 'csv' } },
    parseAs: 'blob',
  })
  // Errors are still JSON (e.g. 403 section_not_assigned), so pass them on.
  unwrap({ data, error, response })
  saveResponse(data as Blob, response, `attendance-${month}.csv`)
}

// ---------------------------------------------------------------- marking

/**
 * Saves a whole register. Optimistic (the phase spec asks for it): the
 * register shows the new statuses at once; on failure it goes back to what
 * it was, and on success it becomes the API's answer (with its summary).
 * Reports and profile tabs that include this day are refreshed afterwards.
 */
export function useMarkAttendance(sectionId: string, date: string) {
  const qc = useQueryClient()
  const key = attendanceKeys.register(sectionId, date)
  return useMutation({
    mutationFn: async (records: AttendanceRecord[]) =>
      unwrap(
        await api.PUT('/api/v1/attendance/sections/{sectionId}', {
          params: { path: { sectionId } },
          body: { date, records },
        }),
      ),
    onMutate: async (records) => {
      await qc.cancelQueries({ queryKey: key })
      const previous = qc.getQueryData<AttendanceRegister>(key)
      if (previous) qc.setQueryData(key, applyRecords(previous, records))
      return { previous }
    },
    onError: (_err, _records, ctx) => {
      if (ctx?.previous) qc.setQueryData(key, ctx.previous)
    },
    onSuccess: (register) => {
      qc.setQueryData(key, register)
    },
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: attendanceKeys.reports() }),
        qc.invalidateQueries({ queryKey: attendanceKeys.students() }),
        qc.invalidateQueries({ queryKey: ['dashboard'] }), // today's attendance
      ]),
  })
}
