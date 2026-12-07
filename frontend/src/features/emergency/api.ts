import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api/client'
import { unwrap } from '@/lib/api/errors'
import type { components } from '@/lib/api/schema'

export type EmergencyList = components['schemas']['EmergencyContactList']
export type EmergencyContact = components['schemas']['EmergencyContact']
export type NationalContact = components['schemas']['NationalEmergencyContact']
export type EmergencyCategory = components['schemas']['EmergencyCategory']
export type EmergencyInput = components['schemas']['EmergencyContactRequest']

/** The categories, in the order the form offers them (openapi.yaml EmergencyCategory). */
export const CATEGORIES: EmergencyCategory[] = [
  'school',
  'police',
  'fire',
  'hospital',
  'ambulance',
  'helpline',
  'emergency',
  'other',
]

/** Query keys: [module, entity, params] (CLAUDE.md rule 1). */
export const emergencyKeys = {
  all: ['emergency'] as const,
  list: () => [...emergencyKeys.all, 'list'] as const,
}

/**
 * The national numbers and the school's own. They rarely change, so the
 * list stays fresh for 10 minutes: the topbar button and the dashboard
 * card share one request.
 */
export const emergencyQuery = queryOptions({
  queryKey: emergencyKeys.list(),
  queryFn: async () => unwrap(await api.GET('/api/v1/emergency-contacts')),
  staleTime: 10 * 60 * 1000,
})

/** Every change refreshes the one list (topbar, cards and the admin page read it). */
function useChanged() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: emergencyKeys.all })
}

export function useSaveContact() {
  const changed = useChanged()
  return useMutation({
    mutationFn: async ({ id, body }: { id?: string; body: EmergencyInput }) =>
      id
        ? unwrap(await api.PUT('/api/v1/emergency-contacts/{id}', { params: { path: { id } }, body }))
        : unwrap(await api.POST('/api/v1/emergency-contacts', { body })),
    onSuccess: () => changed(),
  })
}

export function useDeleteContact() {
  const changed = useChanged()
  return useMutation({
    mutationFn: async (id: string) =>
      unwrap(await api.DELETE('/api/v1/emergency-contacts/{id}', { params: { path: { id } } })),
    onSuccess: () => changed(),
  })
}

export function useReorderContacts() {
  const changed = useChanged()
  return useMutation({
    mutationFn: async (ids: string[]) =>
      unwrap(await api.PUT('/api/v1/emergency-contacts/order', { body: { ids } })).data,
    onSuccess: () => changed(),
  })
}

/** "tel:" link target: the digits and a leading + only ("02-955 5555" → "tel:029555555"). */
export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, '')}`
}

/** The name in the user's language: the Bangla name when there is one and the UI is Bangla. */
export function contactName(c: { name: string; name_bn: string }, lang: string): string {
  return lang.startsWith('bn') && c.name_bn ? c.name_bn : c.name
}

/** ids with the item at `from` moved one place up (-1) or down (+1). */
export function moved(ids: string[], from: number, by: -1 | 1): string[] {
  const to = from + by
  if (to < 0 || to >= ids.length) return ids
  const out = [...ids]
  ;[out[from], out[to]] = [out[to]!, out[from]!]
  return out
}
