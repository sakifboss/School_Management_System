import { keepPreviousData, queryOptions } from '@tanstack/react-query'

import { api } from '@/lib/api/client'
import { unwrap } from '@/lib/api/errors'
import type { components, paths } from '@/lib/api/schema'

export type ActivityItem = components['schemas']['ActivityItem']
export type ActivityListParams = NonNullable<paths['/api/v1/activity']['get']['parameters']['query']>
export type ActivityEntity = NonNullable<ActivityListParams['entity']>

/** The entity filter's choices (openapi.yaml listActivity). */
export const ENTITIES = [
  'student',
  'staff',
  'user',
  'attendance',
  'marks',
  'exam',
  'fee_structure',
  'invoice',
  'payment',
  'notice',
  'event',
] as const satisfies readonly ActivityEntity[]

/** Query keys: [module, entity, params] (CLAUDE.md rule 1). Read-only: nothing here invalidates. */
export const activityKeys = {
  all: ['activity'] as const,
  list: (params: ActivityListParams) => [...activityKeys.all, 'list', params] as const,
}

export function activityQuery(params: ActivityListParams) {
  return queryOptions({
    queryKey: activityKeys.list(params),
    queryFn: async () => unwrap(await api.GET('/api/v1/activity', { params: { query: params } })),
    placeholderData: keepPreviousData,
  })
}
