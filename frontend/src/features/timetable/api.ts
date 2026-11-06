import { keepPreviousData, queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api/client'
import { saveResponse } from '@/lib/api/download'
import { isApiError, unwrap } from '@/lib/api/errors'
import type { components, paths } from '@/lib/api/schema'

export type Period = components['schemas']['Period']
export type PeriodInput = components['schemas']['PeriodRequest']
export type Room = components['schemas']['Room']
export type RoomInput = components['schemas']['RoomRequest']
export type Entry = components['schemas']['TimetableEntry']
export type EntryInput = components['schemas']['TimetableEntryRequest']
export type TimetableView = components['schemas']['TimetableView']
export type Day = Entry['day']
export type ViewFilter = NonNullable<paths['/api/v1/timetable']['get']['parameters']['query']>

/** One conflict of a 409 timetable_clash (details.conflicts). */
export type Conflict = { kind: 'section' | 'teacher' | 'room'; message: string; entry: Entry }

/** The conflicts of a timetable_clash error, else []. */
export function conflictsOf(err: unknown): Conflict[] {
  if (!isApiError(err) || err.code !== 'timetable_clash') return []
  const list = err.details.conflicts
  return Array.isArray(list) ? (list as Conflict[]) : []
}

/** Query keys: [module, entity, params] (CLAUDE.md rule 1). */
export const timetableKeys = {
  all: ['timetable'] as const,
  periods: () => [...timetableKeys.all, 'periods'] as const,
  rooms: () => [...timetableKeys.all, 'rooms'] as const,
  views: () => [...timetableKeys.all, 'view'] as const,
  view: (f: ViewFilter) => [...timetableKeys.views(), f] as const,
}

export const periodsQuery = queryOptions({
  queryKey: timetableKeys.periods(),
  queryFn: async () => unwrap(await api.GET('/api/v1/periods')).data,
})

export const roomsQuery = queryOptions({
  queryKey: timetableKeys.rooms(),
  queryFn: async () => unwrap(await api.GET('/api/v1/rooms')).data,
})

/** One routine: a section's, a teacher's or a room's (exactly one id). */
export function timetableQuery(f: ViewFilter) {
  return queryOptions({
    queryKey: timetableKeys.view(f),
    queryFn: async () => unwrap(await api.GET('/api/v1/timetable', { params: { query: f } })),
    placeholderData: keepPreviousData,
  })
}

/** A class moved or added changes the section's, the teacher's and the room's routines. */
function useViewsChanged() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: timetableKeys.views() })
}

/** Adds a class (no id) or moves / changes one (with id); 409 timetable_clash names the conflicts. */
export function useSaveEntry() {
  const changed = useViewsChanged()
  return useMutation({
    mutationFn: async ({ id, body }: { id?: string; body: EntryInput }) =>
      id
        ? unwrap(await api.PUT('/api/v1/timetable/entries/{id}', { params: { path: { id } }, body }))
        : unwrap(await api.POST('/api/v1/timetable/entries', { body })),
    onSettled: changed,
  })
}

export function useDeleteEntry() {
  const changed = useViewsChanged()
  return useMutation({
    mutationFn: async (id: string) =>
      unwrap(await api.DELETE('/api/v1/timetable/entries/{id}', { params: { path: { id } } })),
    onSettled: changed,
  })
}

// ---------------------------------------------------------------- setup

export function useSavePeriod() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, body }: { id?: string; body: PeriodInput }) =>
      id
        ? unwrap(await api.PUT('/api/v1/periods/{id}', { params: { path: { id } }, body }))
        : unwrap(await api.POST('/api/v1/periods', { body })),
    // Views carry the periods (columns) and entries show period names.
    onSuccess: () => qc.invalidateQueries({ queryKey: timetableKeys.all }),
  })
}

export function useDeletePeriod() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => unwrap(await api.DELETE('/api/v1/periods/{id}', { params: { path: { id } } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: timetableKeys.all }),
  })
}

export function useSaveRoom() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, body }: { id?: string; body: RoomInput }) =>
      id
        ? unwrap(await api.PUT('/api/v1/rooms/{id}', { params: { path: { id } }, body }))
        : unwrap(await api.POST('/api/v1/rooms', { body })),
    onSuccess: () => qc.invalidateQueries({ queryKey: timetableKeys.all }),
  })
}

export function useDeleteRoom() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => unwrap(await api.DELETE('/api/v1/rooms/{id}', { params: { path: { id } } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: timetableKeys.all }),
  })
}

/** The routine as the API's PDF, saved under its filename (rule 10). */
export async function downloadTimetablePdf(f: ViewFilter) {
  const { data, error, response } = await api.GET('/api/v1/timetable/pdf', {
    params: { query: f },
    parseAs: 'blob',
  })
  unwrap({ data, error, response })
  saveResponse(data as Blob, response, 'routine.pdf')
}
