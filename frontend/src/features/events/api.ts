import { keepPreviousData, queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api/client'
import { unwrap } from '@/lib/api/errors'
import type { components, paths } from '@/lib/api/schema'

export type SchoolEvent = components['schemas']['Event']
export type EventInput = components['schemas']['EventRequest']
export type EventCategory = components['schemas']['EventCategory']
export type EventListParams = paths['/api/v1/events']['get']['parameters']['query']

/** Query keys: [module, entity, params] (CLAUDE.md rule 1). */
export const eventKeys = {
  all: ['events'] as const,
  lists: () => [...eventKeys.all, 'list'] as const,
  list: (params: EventListParams) => [...eventKeys.lists(), params] as const,
  upcoming: (limit: number) => [...eventKeys.all, 'upcoming', limit] as const,
  detail: (id: string) => [...eventKeys.all, 'detail', id] as const,
}

/** Every event overlapping from..to (a calendar month): the API sends them all at once. */
export function eventsQuery(params: EventListParams) {
  return queryOptions({
    queryKey: eventKeys.list(params),
    queryFn: async () => unwrap(await api.GET('/api/v1/events', { params: { query: params } })).data,
    // Moving to the next month keeps the old month on screen until the new one arrives.
    placeholderData: keepPreviousData,
  })
}

/** Calendars and dashboards show events: refresh both after a change. */
function useEventsChanged() {
  const qc = useQueryClient()
  return () =>
    Promise.all([qc.invalidateQueries({ queryKey: eventKeys.all }), qc.invalidateQueries({ queryKey: ['dashboard'] })])
}

export function useSaveEvent() {
  const changed = useEventsChanged()
  return useMutation({
    mutationFn: async ({ id, body }: { id?: string; body: EventInput }) =>
      id
        ? unwrap(await api.PUT('/api/v1/events/{id}', { params: { path: { id } }, body }))
        : unwrap(await api.POST('/api/v1/events', { body })),
    onSuccess: () => changed(),
  })
}

export function useDeleteEvent() {
  const changed = useEventsChanged()
  return useMutation({
    mutationFn: async (id: string) => unwrap(await api.DELETE('/api/v1/events/{id}', { params: { path: { id } } })),
    onSuccess: () => changed(),
  })
}
