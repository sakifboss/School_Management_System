import { http, HttpResponse } from 'msw'

import type { components } from '@/lib/api/schema'

import { apiUrl, server } from './msw'
import { apiError } from './render-app'
import { fakeStaffApi } from './staff-fake'

type Period = components['schemas']['Period']
type Room = components['schemas']['Room']
type Entry = components['schemas']['TimetableEntry']
type Body = components['schemas']['TimetableEntryRequest']

let seq = 8000
const id = () => `01928100-0000-7000-8000-${String(++seq).padStart(12, '0')}`
const now = '2026-03-01T04:00:00Z'
const DAYS = ['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri'] as const
const DAY_NAME: Record<string, string> = {
  sat: 'Saturday',
  sun: 'Sunday',
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
}

/**
 * In-memory timetable API on top of the staff fake (same JSON shapes, clash
 * rules and error codes as openapi.yaml): one slot holds a section, a
 * teacher and a room only once.
 */
export function fakeTimetableApi() {
  const staff = fakeStaffApi()
  const { academics, year } = staff
  const db = {
    periods: [] as Period[],
    rooms: [] as Room[],
    entries: [] as Entry[],
    calls: [] as string[],
    /** The caller's staff record for /staff/me (null = not staff). */
    me: null as null | string,
    pdfUnavailable: false,
  }

  const addPeriod = (name: string, start: string, end: string, isBreak = false) => {
    const p: Period = {
      id: id(),
      name,
      start_time: start,
      end_time: end,
      is_break: isBreak,
      created_at: now,
      updated_at: now,
    }
    db.periods.push(p)
    db.periods.sort((a, b) => a.start_time.localeCompare(b.start_time))
    return p
  }
  const addRoom = (name: string) => {
    const r: Room = { id: id(), name, capacity: null, created_at: now, updated_at: now }
    db.rooms.push(r)
    return r
  }
  const where = (sectionId: string) => {
    const c = academics.db.classes.find((x) => x.sections.some((s) => s.id === sectionId))
    return c ? { c, s: c.sections.find((s) => s.id === sectionId)! } : null
  }

  function toEntry(entryId: string, b: Body): Entry {
    const p = db.periods.find((x) => x.id === b.period_id)!
    const w = where(b.section_id)!
    const sub = academics.db.subjects.find((x) => x.id === b.subject_id)!
    const st = staff.db.staff.find((x) => x.id === b.staff_id)!
    const room = db.rooms.find((x) => x.id === b.room_id)
    return {
      id: entryId,
      academic_year_id: year.id,
      day: b.day,
      period_id: p.id,
      period_name: p.name,
      start_time: p.start_time,
      end_time: p.end_time,
      class_id: w.c.id,
      class_name: w.c.name,
      section_id: w.s.id,
      section_name: w.s.name,
      subject_id: sub.id,
      subject_code: sub.code,
      subject_name: sub.name,
      staff_id: st.id,
      staff_name: st.full_name,
      room_id: room?.id ?? null,
      room_name: room?.name ?? '',
    }
  }

  /** Test setup: put a class straight in (no checks). */
  function place(b: Body) {
    const e = toEntry(id(), b)
    db.entries.push(e)
    return e
  }

  function check(b: Body, exclude?: string) {
    const d: Record<string, string> = {}
    if (!(DAYS as readonly string[]).includes(b.day)) d.day = 'must be one of: sat sun mon tue wed thu fri'
    const p = db.periods.find((x) => x.id === b.period_id)
    if (!p) d.period_id = 'period not found'
    else if (p.is_break) d.period_id = "is a break; classes can't be put in it"
    const w = where(b.section_id)
    if (!w) d.section_id = 'section not found'
    else if (!(academics.db.classSubjects.get(w.c.id) ?? []).some((cs) => cs.subject_id === b.subject_id))
      d.subject_id = 'is not a subject of this class'
    if (Object.keys(d).length) return apiError(422, 'validation_failed', d)
    const conflicts = db.entries
      .filter((e) => e.id !== exclude && e.day === b.day && e.period_id === b.period_id)
      .flatMap((e) => {
        const slot = `${DAY_NAME[e.day]}, ${e.period_name}`
        const sec = `${e.class_name} · ${e.section_name}`
        const out = []
        if (e.staff_id === b.staff_id)
          out.push({
            kind: 'teacher',
            message: `${e.staff_name} already teaches ${sec} (${e.subject_name}) on ${slot}`,
            entry: e,
          })
        if (b.room_id && e.room_id === b.room_id)
          out.push({
            kind: 'room',
            message: `${e.room_name} is already used by ${sec} (${e.subject_name}) on ${slot}`,
            entry: e,
          })
        if (e.section_id === b.section_id)
          out.push({
            kind: 'section',
            message: `${sec} already has ${e.subject_name} with ${e.staff_name} on ${slot}`,
            entry: e,
          })
        return out
      })
    if (conflicts.length)
      return HttpResponse.json(
        {
          error: {
            code: 'timetable_clash',
            message: conflicts.map((c) => c.message).join('; '),
            details: { conflicts },
          },
        },
        { status: 409 },
      )
    return null
  }

  function view(u: URL) {
    const sectionId = u.searchParams.get('section_id')
    const staffId = u.searchParams.get('staff_id')
    const roomId = u.searchParams.get('room_id')
    if ([sectionId, staffId, roomId].filter(Boolean).length !== 1)
      return apiError(422, 'validation_failed', { section_id: 'give exactly one of section_id, staff_id or room_id' })
    let kind = 'section'
    let vid = sectionId!
    let name: string
    if (sectionId) {
      const w = where(sectionId)
      if (!w) return apiError(404, 'section_not_found')
      name = `${w.c.name} · ${w.s.name}`
    } else if (staffId) {
      kind = 'teacher'
      vid = staffId
      name = staff.db.staff.find((s) => s.id === staffId)?.full_name ?? '?'
    } else {
      kind = 'room'
      vid = roomId!
      name = db.rooms.find((r) => r.id === roomId)?.name ?? '?'
    }
    const entries = db.entries
      .filter((e) => (sectionId ? e.section_id === sectionId : staffId ? e.staff_id === staffId : e.room_id === roomId))
      .sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day) || a.start_time.localeCompare(b.start_time))
    return HttpResponse.json({
      academic_year_id: year.id,
      kind,
      id: vid,
      name,
      days: entries.some((e) => e.day === 'fri') ? [...DAYS] : DAYS.slice(0, 6),
      periods: db.periods,
      entries,
    })
  }

  server.use(
    http.get(apiUrl('/api/v1/staff/me'), () => {
      const me = staff.db.staff.find((s) => s.id === db.me)
      if (!me) return apiError(404, 'not_staff')
      return HttpResponse.json({ ...me, assignments: [], class_teacher_of: [] })
    }),
    http.get(apiUrl('/api/v1/periods'), () => HttpResponse.json({ data: db.periods })),
    http.post(apiUrl('/api/v1/periods'), async ({ request }) => {
      const b = (await request.json()) as { name: string; start_time: string; end_time: string; is_break?: boolean }
      db.calls.push(`POST period ${JSON.stringify(b)}`)
      if (db.periods.some((p) => p.name.toLowerCase() === b.name.toLowerCase()))
        return apiError(409, 'duplicate', { name: 'is already used' })
      return HttpResponse.json(addPeriod(b.name, b.start_time, b.end_time, b.is_break), { status: 201 })
    }),
    http.put(apiUrl('/api/v1/periods/:id'), async ({ request, params }) => {
      const p = db.periods.find((x) => x.id === params.id)
      if (!p) return apiError(404, 'period_not_found')
      Object.assign(p, (await request.json()) as object)
      return HttpResponse.json(p)
    }),
    http.delete(apiUrl('/api/v1/periods/:id'), ({ params }) => {
      if (db.entries.some((e) => e.period_id === params.id)) return apiError(409, 'period_in_use')
      db.periods = db.periods.filter((p) => p.id !== params.id)
      return new HttpResponse(null, { status: 204 })
    }),
    http.get(apiUrl('/api/v1/rooms'), () => HttpResponse.json({ data: db.rooms })),
    http.post(apiUrl('/api/v1/rooms'), async ({ request }) => {
      const b = (await request.json()) as { name: string; capacity?: number | null }
      db.calls.push(`POST room ${JSON.stringify(b)}`)
      if (db.rooms.some((r) => r.name.toLowerCase() === b.name.toLowerCase()))
        return apiError(409, 'duplicate', { name: 'is already used' })
      const r = addRoom(b.name)
      r.capacity = b.capacity ?? null
      return HttpResponse.json(r, { status: 201 })
    }),
    http.delete(apiUrl('/api/v1/rooms/:id'), ({ params }) => {
      if (db.entries.some((e) => e.room_id === params.id)) return apiError(409, 'room_in_use')
      db.rooms = db.rooms.filter((r) => r.id !== params.id)
      return new HttpResponse(null, { status: 204 })
    }),
    http.get(apiUrl('/api/v1/timetable'), ({ request }) => {
      const u = new URL(request.url)
      db.calls.push(`GET timetable ${u.search}`)
      return view(u)
    }),
    http.get(apiUrl('/api/v1/timetable/pdf'), ({ request }) => {
      db.calls.push('GET pdf')
      if (db.pdfUnavailable) return apiError(503, 'pdf_unavailable')
      const sectionId = new URL(request.url).searchParams.get('section_id')
      const w = sectionId ? where(sectionId) : null
      const slug = w ? `${w.c.name}-${w.s.name}`.toLowerCase().replace(/[^a-z0-9]+/g, '-') : 'routine'
      return new HttpResponse('%PDF-1.4', {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename=routine-${slug}.pdf`,
        },
      })
    }),
    http.post(apiUrl('/api/v1/timetable/entries'), async ({ request }) => {
      const b = (await request.json()) as Body
      db.calls.push(`POST entry ${JSON.stringify(b)}`)
      const bad = check(b)
      if (bad) return bad
      return HttpResponse.json(place(b), { status: 201 })
    }),
    http.put(apiUrl('/api/v1/timetable/entries/:id'), async ({ request, params }) => {
      const i = db.entries.findIndex((e) => e.id === params.id)
      if (i < 0) return apiError(404, 'timetable_entry_not_found')
      const b = (await request.json()) as Body
      db.calls.push(`PUT entry ${JSON.stringify(b)}`)
      const bad = check(b, String(params.id))
      if (bad) return bad
      db.entries[i] = toEntry(String(params.id), b)
      return HttpResponse.json(db.entries[i])
    }),
    http.delete(apiUrl('/api/v1/timetable/entries/:id'), ({ params }) => {
      const before = db.entries.length
      db.entries = db.entries.filter((e) => e.id !== params.id)
      db.calls.push('DELETE entry')
      return before === db.entries.length
        ? apiError(404, 'timetable_entry_not_found')
        : new HttpResponse(null, { status: 204 })
    }),
  )

  return { ...staff, timetable: db, addPeriod, addRoom, place }
}

export const TIMETABLE_ADMIN = ['timetable:read', 'timetable:write', 'staff:read', 'academics:read', 'sections:all']
export const TIMETABLE_TEACHER = ['timetable:read', 'academics:read']
