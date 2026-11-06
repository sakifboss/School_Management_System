import { http, HttpResponse } from 'msw'

import type { components } from '@/lib/api/schema'

import { fakeAcademicsApi } from './academics-fake'
import { apiUrl, server } from './msw'
import { apiError } from './render-app'

type Notice = components['schemas']['Notice']
type Body = components['schemas']['NoticeRequest']

let seq = 9000
const id = () => `01928000-0000-7000-8000-${String(++seq).padStart(12, '0')}`

/**
 * In-memory notices API (same JSON shapes and error codes as openapi.yaml).
 * `now` decides scheduled / active / expired; managers see every notice,
 * everyone else only active ones (the real board also filters by role and
 * section, which these tests don't need).
 */
export function fakeNoticesApi({ now = '2026-03-10T06:00:00Z', manager = true } = {}) {
  const academics = fakeAcademicsApi()
  const six = academics.addClass('Class 6', 6, ['A', 'B'])
  const db = { notices: [] as Notice[], calls: [] as string[], files: new Map<string, Blob>() }

  const stateOf = (n: Pick<Notice, 'publish_at' | 'expires_at'>): Notice['state'] =>
    n.publish_at > now ? 'scheduled' : n.expires_at && n.expires_at <= now ? 'expired' : 'active'
  const iso = (v: string) => new Date(v).toISOString()

  function place(b: Partial<Body>) {
    const c = academics.db.classes.find((x) => x.id === b.class_id || x.sections.some((s) => s.id === b.section_id))
    const s = c?.sections.find((x) => x.id === b.section_id)
    return {
      class_id: c?.id ?? null,
      class_name: c?.name ?? '',
      section_id: s?.id ?? null,
      section_name: s?.name ?? '',
    }
  }

  function add(b: Partial<Body> & { title: string }) {
    const n: Notice = {
      id: id(),
      title: b.title,
      body: b.body ?? '',
      audience_roles: [...(b.audience_roles ?? [])].sort(),
      ...place(b),
      publish_at: iso(b.publish_at ?? now),
      expires_at: b.expires_at ? iso(b.expires_at) : null,
      is_pinned: b.is_pinned ?? false,
      state: 'active',
      created_by: null,
      attachments: [],
      created_at: now,
      updated_at: now,
    }
    n.state = stateOf(n)
    db.notices.push(n)
    return n
  }
  const sorted = () =>
    [...db.notices].sort(
      (a, b) => Number(b.is_pinned) - Number(a.is_pinned) || b.publish_at.localeCompare(a.publish_at),
    )
  const visible = (n: Notice) => manager || n.state === 'active'
  const find = (nid: unknown) => db.notices.find((n) => n.id === nid && visible(n))
  const invalid = (b: Partial<Body>) => {
    const d: Record<string, string> = {}
    if (!b.title?.trim()) d.title = 'is required (at most 200 characters)'
    if (b.expires_at && b.publish_at && iso(b.expires_at) <= iso(b.publish_at))
      d.expires_at = 'must be after publish_at'
    return Object.keys(d).length ? apiError(422, 'validation_failed', d) : null
  }

  server.use(
    http.get(apiUrl('/api/v1/notices'), ({ request }) => {
      const u = new URL(request.url)
      const state = u.searchParams.get('state')
      const board = !manager || u.searchParams.get('view') === 'board'
      const rows = sorted().filter((n) => (board ? n.state === 'active' : !state || n.state === state))
      db.calls.push(`GET notices ${u.search}`)
      const page = Number(u.searchParams.get('page') ?? 1)
      const size = Number(u.searchParams.get('page_size') ?? 20)
      return HttpResponse.json({
        data: rows.slice((page - 1) * size, page * size),
        meta: { page, page_size: size, total: rows.length, total_pages: Math.max(1, Math.ceil(rows.length / size)) },
      })
    }),
    http.post(apiUrl('/api/v1/notices'), async ({ request }) => {
      if (!manager) return apiError(403, 'forbidden')
      const b = (await request.json()) as Body
      db.calls.push(`POST notice ${JSON.stringify(b)}`)
      return invalid(b) ?? HttpResponse.json(add(b), { status: 201 })
    }),
    http.get(apiUrl('/api/v1/notices/:id'), ({ params }) => {
      const n = find(params.id)
      return n ? HttpResponse.json(n) : apiError(404, 'notice_not_found')
    }),
    http.put(apiUrl('/api/v1/notices/:id'), async ({ request, params }) => {
      const n = find(params.id)
      if (!n) return apiError(404, 'notice_not_found')
      const b = (await request.json()) as Body
      db.calls.push(`PUT notice ${JSON.stringify(b)}`)
      const bad = invalid({ ...b, publish_at: b.publish_at ?? n.publish_at })
      if (bad) return bad
      Object.assign(n, {
        title: b.title,
        body: b.body ?? '',
        audience_roles: [...(b.audience_roles ?? [])].sort(),
        ...place(b),
        publish_at: b.publish_at ? iso(b.publish_at) : n.publish_at,
        expires_at: b.expires_at ? iso(b.expires_at) : null,
        is_pinned: b.is_pinned ?? false,
      })
      n.state = stateOf(n)
      return HttpResponse.json(n)
    }),
    http.delete(apiUrl('/api/v1/notices/:id'), ({ params }) => {
      db.notices = db.notices.filter((n) => n.id !== params.id)
      db.calls.push('DELETE notice')
      return new HttpResponse(null, { status: 204 })
    }),
    http.post(apiUrl('/api/v1/notices/:id/attachments'), async ({ request, params }) => {
      const n = find(params.id)
      if (!n) return apiError(404, 'notice_not_found')
      if (n.attachments.length >= 5) return apiError(409, 'too_many_attachments')
      const file = (await request.formData()).get('file') as File
      db.calls.push(`POST attachment ${file.name}`)
      if (!['application/pdf', 'image/jpeg', 'image/png'].includes(file.type))
        return apiError(422, 'validation_failed', { file: 'must be a PDF, JPEG or PNG' })
      const a = {
        id: id(),
        file_name: file.name,
        content_type: file.type as 'application/pdf',
        size_bytes: file.size,
        created_at: now,
      }
      n.attachments.push(a)
      db.files.set(a.id, file)
      return HttpResponse.json(a, { status: 201 })
    }),
    http.get(apiUrl('/api/v1/notices/:id/attachments/:aid'), ({ params }) => {
      const a = find(params.id)?.attachments.find((x) => x.id === params.aid)
      if (!a) return apiError(404, 'attachment_not_found')
      return new HttpResponse(db.files.get(a.id) ?? 'x', {
        headers: { 'Content-Type': a.content_type, 'Content-Disposition': `attachment; filename=${a.file_name}` },
      })
    }),
    http.delete(apiUrl('/api/v1/notices/:id/attachments/:aid'), ({ params }) => {
      const n = find(params.id)
      if (n) n.attachments = n.attachments.filter((a) => a.id !== params.aid)
      db.calls.push('DELETE attachment')
      return new HttpResponse(null, { status: 204 })
    }),
  )

  return { academics, six, notices: db, add }
}

export const NOTICES_MANAGER = ['notices:read', 'notices:write', 'academics:read']
export const NOTICES_READER = ['notices:read']
