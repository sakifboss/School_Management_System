import { keepPreviousData, queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api/client'
import { saveResponse } from '@/lib/api/download'
import { unwrap } from '@/lib/api/errors'
import type { components, paths } from '@/lib/api/schema'

export type Notice = components['schemas']['Notice']
export type NoticeInput = components['schemas']['NoticeRequest']
export type NoticeAttachment = components['schemas']['NoticeAttachment']
export type NoticeListParams = NonNullable<paths['/api/v1/notices']['get']['parameters']['query']>

/** Query keys: [module, entity, params] (CLAUDE.md rule 1). */
export const noticeKeys = {
  all: ['notices'] as const,
  lists: () => [...noticeKeys.all, 'list'] as const,
  list: (params: NoticeListParams) => [...noticeKeys.lists(), params] as const,
  detail: (id: string) => [...noticeKeys.all, 'detail', id] as const,
}

/**
 * Managers (notices:write) get every notice (optionally by state); everyone
 * else gets their own board. view=board gives managers their board too.
 */
export function noticesQuery(params: NoticeListParams) {
  return queryOptions({
    queryKey: noticeKeys.list(params),
    queryFn: async () => unwrap(await api.GET('/api/v1/notices', { params: { query: params } })),
    placeholderData: keepPreviousData,
  })
}

export function noticeQuery(id: string) {
  return queryOptions({
    queryKey: noticeKeys.detail(id),
    queryFn: async () => unwrap(await api.GET('/api/v1/notices/{id}', { params: { path: { id } } })),
  })
}

/** Lists, boards and dashboards all show notices. */
function useNoticesChanged() {
  const qc = useQueryClient()
  return (notice?: Notice) => {
    if (notice) qc.setQueryData(noticeKeys.detail(notice.id), notice)
    return Promise.all([
      qc.invalidateQueries({ queryKey: noticeKeys.lists() }),
      qc.invalidateQueries({ queryKey: ['dashboard'] }),
    ])
  }
}

export function useSaveNotice() {
  const changed = useNoticesChanged()
  return useMutation({
    mutationFn: async ({ id, body }: { id?: string; body: NoticeInput }) =>
      id
        ? unwrap(await api.PUT('/api/v1/notices/{id}', { params: { path: { id } }, body }))
        : unwrap(await api.POST('/api/v1/notices', { body })),
    onSuccess: (notice) => changed(notice),
  })
}

export function useDeleteNotice() {
  const qc = useQueryClient()
  const changed = useNoticesChanged()
  return useMutation({
    mutationFn: async (id: string) => unwrap(await api.DELETE('/api/v1/notices/{id}', { params: { path: { id } } })),
    onSuccess: async (_d, id) => {
      qc.removeQueries({ queryKey: noticeKeys.detail(id) })
      await changed()
    },
  })
}

export function useUploadAttachment(noticeId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData()
      form.append('file', file)
      return unwrap(
        await api.POST('/api/v1/notices/{id}/attachments', {
          params: { path: { id: noticeId } },
          // openapi-fetch sends FormData as-is (the browser sets the boundary).
          body: form as never,
          bodySerializer: (b) => b as unknown as FormData,
        }),
      )
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: noticeKeys.detail(noticeId) }),
  })
}

export function useDeleteAttachment(noticeId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (attachmentId: string) =>
      unwrap(
        await api.DELETE('/api/v1/notices/{id}/attachments/{attachmentId}', {
          params: { path: { id: noticeId, attachmentId } },
        }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: noticeKeys.detail(noticeId) }),
  })
}

/** An attachment as a blob, saved under its own name (rule 10). */
export async function downloadAttachment(noticeId: string, a: NoticeAttachment) {
  const { data, error, response } = await api.GET('/api/v1/notices/{id}/attachments/{attachmentId}', {
    params: { path: { id: noticeId, attachmentId: a.id } },
    parseAs: 'blob',
  })
  unwrap({ data, error, response })
  saveResponse(data as Blob, response, a.file_name)
}
