import { http, HttpResponse } from 'msw'

import type { components } from '@/lib/api/schema'

import { apiUrl, server } from './msw'
import { apiError } from './render-app'

type SchoolEvent = components['schemas']['Event']
type Body = components['schemas']['EventRequest']

export const EVENTS_MANAGER = ['events:read', 'events:write']
export const EVENTS_READER = ['events:read']

let seq = 9500
const id = () => `01928000-0000-7000-8000-${String(++seq).padStart(12, '0')}`

/**
 * In-memory events API (same JSON shapes and error codes as openapi.yaml):
 * GET /events?from&to&category returns every event overlapping the range,
 * by start date. Every write is recorded in `calls`.
 */
export function fakeEventsApi() {
  const db = { events: [] as SchoolEvent[], calls: [] as string[] }

  function build(b: Partial<Body> & { title: string; start_date: string }, prev?: SchoolEvent): SchoolEvent {
    const timed = !!b.start_time && !!b.end_time
    return {
      id: prev?.id ?? id(),
      title: b.title,
      description: b.description ?? '',
      category: b.category ?? 'other',
      start_date: b.start_date,
      end_date: b.end_date || b.start_date,
      all_day: !timed,
      start_time: timed ? b.start_time! : null,
      end_time: timed ? b.end_time! : null,
      location: b.location ?? '',
      audience_roles: [...(b.audience_roles ?? [])].sort(),
      created_by: null,
      created_at: prev?.created_at ?? '2026-03-01T04:00:00Z',
      updated_at: '2026-03-10T06:00:00Z',
    }
  }
  function add(b: Partial<Body> & { title: string; start_date: string }) {
    const e = build(b)
    db.events.push(e)
    return e
  }
  const invalid = (b: Partial<Body>) => {
    const d: Record<string, string> = {}
    if (!b.title?.trim()) d.title = 'is required (at most 200 characters)'
    if (b.end_date && b.start_date && b.end_date < b.start_date) d.end_date = 'must not be before start_date'
    return Object.keys(d).length ? apiError(422, 'validation_failed', d) : null
  }
  const find = (eid: unknown) => db.events.find((e) => e.id === eid)

  server.use(
    http.get(apiUrl('/api/v1/events'), ({ request }) => {
      const u = new URL(request.url)
      const from = u.searchParams.get('from') ?? ''
      const to = u.searchParams.get('to') ?? ''
      const category = u.searchParams.get('category')
      db.calls.push(`GET events ${from}..${to}${category ? ` ${category}` : ''}`)
      const data = db.events
        .filter((e) => e.start_date <= to && e.end_date >= from && (!category || e.category === category))
        .sort((a, b) => a.start_date.localeCompare(b.start_date))
      return HttpResponse.json({ data })
    }),
    http.post(apiUrl('/api/v1/events'), async ({ request }) => {
      const b = (await request.json()) as Body
      db.calls.push(`POST event ${JSON.stringify(b)}`)
      const bad = invalid(b)
      if (bad) return bad
      return HttpResponse.json(add(b), { status: 201 })
    }),
    http.put(apiUrl('/api/v1/events/:id'), async ({ params, request }) => {
      const prev = find(params.id)
      if (!prev) return apiError(404, 'event_not_found')
      const b = (await request.json()) as Body
      db.calls.push(`PUT event ${JSON.stringify(b)}`)
      const bad = invalid(b)
      if (bad) return bad
      const next = build(b, prev)
      db.events[db.events.indexOf(prev)] = next
      return HttpResponse.json(next)
    }),
    http.delete(apiUrl('/api/v1/events/:id'), ({ params }) => {
      const e = find(params.id)
      if (!e) return apiError(404, 'event_not_found')
      db.calls.push(`DELETE event ${e.title}`)
      db.events.splice(db.events.indexOf(e), 1)
      return new HttpResponse(null, { status: 204 })
    }),
  )
  return { db, add }
}
