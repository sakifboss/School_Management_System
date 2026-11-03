import { http, HttpResponse } from 'msw'

import type { components } from '@/lib/api/schema'

import { apiUrl, server } from './msw'
import { apiError } from './render-app'

type Year = components['schemas']['AcademicYear']
type Klass = components['schemas']['Class']
type Section = components['schemas']['Section']
type Subject = components['schemas']['Subject']
type ClassSubject = components['schemas']['ClassSubject']

let seq = 0
const id = () => `01927a00-0000-7000-8000-${String(++seq).padStart(12, '0')}`
const now = '2026-01-01T00:00:00Z'

function list<T>(items: T[], url: URL) {
  const page = Number(url.searchParams.get('page') ?? 1)
  const size = Number(url.searchParams.get('page_size') ?? 20)
  const start = (page - 1) * size
  return {
    data: items.slice(start, start + size),
    meta: { page, page_size: size, total: items.length, total_pages: Math.max(1, Math.ceil(items.length / size)) },
  }
}

const total = (s: Omit<Subject, 'total_full_marks'>) => s.cq_full_marks + s.mcq_full_marks + s.practical_full_marks

/**
 * An in-memory academics API for component tests: requests change the state
 * below, with the same JSON shapes and 409 codes as openapi.yaml.
 */
export function fakeAcademicsApi() {
  const db = {
    years: [] as Year[],
    classes: [] as Klass[],
    subjects: [] as Subject[],
    classSubjects: new Map<string, { subject_id: string; is_optional: boolean }[]>(),
    /** Section / year ids that "have students" (delete -> 409). */
    inUse: new Set<string>(),
    calls: [] as string[],
  }

  const addYear = (name: string, start: string, end: string, active = false) => {
    const y: Year = {
      id: id(),
      name,
      start_date: start,
      end_date: end,
      is_active: active,
      created_at: now,
      updated_at: now,
    }
    db.years.unshift(y)
    return y
  }
  const addClass = (name: string, level: number, sections: string[] = []) => {
    const c: Klass = { id: id(), name, numeric_level: level, sections: [], created_at: now, updated_at: now }
    c.sections = sections.map((n) => ({
      id: id(),
      class_id: c.id,
      name: n,
      capacity: null,
      created_at: now,
      updated_at: now,
    }))
    db.classes.push(c)
    db.classes.sort((a, b) => a.numeric_level - b.numeric_level)
    return c
  }
  const addSubject = (code: string, name: string, parts: Partial<Subject> = {}) => {
    const base = {
      id: id(),
      code,
      name,
      name_bn: '',
      cq_full_marks: 100,
      cq_pass_marks: 33,
      mcq_full_marks: 0,
      mcq_pass_marks: 0,
      practical_full_marks: 0,
      practical_pass_marks: 0,
      created_at: now,
      updated_at: now,
      ...parts,
    }
    const s: Subject = { ...base, total_full_marks: total(base) }
    db.subjects.push(s)
    db.subjects.sort((a, b) => a.code.localeCompare(b.code))
    return s
  }
  const classSubjectRows = (classId: string): ClassSubject[] =>
    (db.classSubjects.get(classId) ?? []).flatMap((cs, i) => {
      const s = db.subjects.find((x) => x.id === cs.subject_id)
      return s ? [{ ...s, subject_id: s.id, is_optional: cs.is_optional, display_order: i }] : []
    })

  const duplicate = (field: string) => apiError(409, 'duplicate', { [field]: 'is already used' })

  server.use(
    // ---- years
    http.get(apiUrl('/api/v1/academic-years'), ({ request }) =>
      HttpResponse.json(list(db.years, new URL(request.url))),
    ),
    http.post(apiUrl('/api/v1/academic-years'), async ({ request }) => {
      const b = (await request.json()) as { name: string; start_date: string; end_date: string }
      db.calls.push('POST year')
      if (db.years.some((y) => y.name === b.name)) return duplicate('name')
      return HttpResponse.json(addYear(b.name, b.start_date, b.end_date), { status: 201 })
    }),
    http.put(apiUrl('/api/v1/academic-years/:id'), async ({ request, params }) => {
      const b = (await request.json()) as { name: string; start_date: string; end_date: string }
      const y = db.years.find((x) => x.id === params.id)
      if (!y) return apiError(404, 'academic_year_not_found')
      Object.assign(y, b)
      return HttpResponse.json(y)
    }),
    http.post(apiUrl('/api/v1/academic-years/:id/activate'), ({ params }) => {
      db.calls.push('activate')
      for (const y of db.years) y.is_active = y.id === params.id
      return HttpResponse.json(db.years.find((y) => y.id === params.id))
    }),
    http.delete(apiUrl('/api/v1/academic-years/:id'), ({ params }) => {
      const y = db.years.find((x) => x.id === params.id)
      if (!y) return apiError(404, 'academic_year_not_found')
      if (y.is_active) return apiError(409, 'academic_year_active')
      if (db.inUse.has(y.id)) return apiError(409, 'academic_year_in_use')
      db.years = db.years.filter((x) => x !== y)
      return new HttpResponse(null, { status: 204 })
    }),

    // ---- classes and sections
    http.get(apiUrl('/api/v1/classes'), ({ request }) => HttpResponse.json(list(db.classes, new URL(request.url)))),
    http.post(apiUrl('/api/v1/classes'), async ({ request }) => {
      const b = (await request.json()) as { name: string; numeric_level: number }
      if (db.classes.some((c) => c.name === b.name)) return duplicate('name')
      return HttpResponse.json(addClass(b.name, b.numeric_level), { status: 201 })
    }),
    http.put(apiUrl('/api/v1/classes/:id'), async ({ request, params }) => {
      const b = (await request.json()) as { name: string; numeric_level: number }
      const c = db.classes.find((x) => x.id === params.id)
      if (!c) return apiError(404, 'class_not_found')
      Object.assign(c, b)
      db.classes.sort((a, z) => a.numeric_level - z.numeric_level)
      return HttpResponse.json(c)
    }),
    http.delete(apiUrl('/api/v1/classes/:id'), ({ params }) => {
      const c = db.classes.find((x) => x.id === params.id)
      if (!c) return apiError(404, 'class_not_found')
      if (c.sections.length > 0) return apiError(409, 'class_has_sections')
      db.classes = db.classes.filter((x) => x !== c)
      return new HttpResponse(null, { status: 204 })
    }),
    http.post(apiUrl('/api/v1/classes/:id/sections'), async ({ request, params }) => {
      const b = (await request.json()) as { name: string; capacity?: number | null }
      const c = db.classes.find((x) => x.id === params.id)
      if (!c) return apiError(404, 'class_not_found')
      if (c.sections.some((s) => s.name === b.name)) return duplicate('name')
      const s: Section = {
        id: id(),
        class_id: c.id,
        name: b.name,
        capacity: b.capacity ?? null,
        created_at: now,
        updated_at: now,
      }
      c.sections.push(s)
      db.calls.push(`POST section ${JSON.stringify(b)}`)
      return HttpResponse.json(s, { status: 201 })
    }),
    http.put(apiUrl('/api/v1/sections/:id'), async ({ request, params }) => {
      const b = (await request.json()) as { name: string; capacity?: number | null }
      const s = db.classes.flatMap((c) => c.sections).find((x) => x.id === params.id)
      if (!s) return apiError(404, 'section_not_found')
      Object.assign(s, { name: b.name, capacity: b.capacity ?? null })
      db.calls.push(`PUT section ${JSON.stringify(b)}`)
      return HttpResponse.json(s)
    }),
    http.delete(apiUrl('/api/v1/sections/:id'), ({ params }) => {
      if (db.inUse.has(String(params.id))) return apiError(409, 'section_in_use')
      for (const c of db.classes) c.sections = c.sections.filter((s) => s.id !== params.id)
      return new HttpResponse(null, { status: 204 })
    }),

    // ---- subjects
    http.get(apiUrl('/api/v1/subjects'), ({ request }) => {
      const url = new URL(request.url)
      const q = (url.searchParams.get('q') ?? '').toLowerCase()
      const items = q
        ? db.subjects.filter((s) => [s.code, s.name, s.name_bn].some((v) => v.toLowerCase().includes(q)))
        : db.subjects
      db.calls.push(`GET subjects ${url.search}`)
      return HttpResponse.json(list(items, url))
    }),
    http.post(apiUrl('/api/v1/subjects'), async ({ request }) => {
      const b = (await request.json()) as Omit<Subject, 'id' | 'total_full_marks' | 'created_at' | 'updated_at'>
      if (db.subjects.some((s) => s.code === b.code)) return duplicate('code')
      db.calls.push(`POST subject ${JSON.stringify(b)}`)
      return HttpResponse.json(addSubject(b.code, b.name, b), { status: 201 })
    }),
    http.put(apiUrl('/api/v1/subjects/:id'), async ({ request, params }) => {
      const b = (await request.json()) as Omit<Subject, 'id' | 'total_full_marks' | 'created_at' | 'updated_at'>
      const s = db.subjects.find((x) => x.id === params.id)
      if (!s) return apiError(404, 'subject_not_found')
      Object.assign(s, b, { total_full_marks: total({ ...s, ...b }) })
      return HttpResponse.json(s)
    }),
    http.delete(apiUrl('/api/v1/subjects/:id'), ({ params }) => {
      const used = [...db.classSubjects.values()].some((l) => l.some((x) => x.subject_id === params.id))
      if (used) return apiError(409, 'subject_in_use')
      db.subjects = db.subjects.filter((s) => s.id !== params.id)
      return new HttpResponse(null, { status: 204 })
    }),

    // ---- class subjects
    http.get(apiUrl('/api/v1/classes/:id/subjects'), ({ params }) =>
      HttpResponse.json({ data: classSubjectRows(String(params.id)) }),
    ),
    http.put(apiUrl('/api/v1/classes/:id/subjects'), async ({ request, params }) => {
      const b = (await request.json()) as { subjects: { subject_id: string; is_optional?: boolean }[] }
      db.calls.push(`PUT class-subjects ${params.id} ${JSON.stringify(b.subjects)}`)
      db.classSubjects.set(
        String(params.id),
        b.subjects.map((s) => ({ subject_id: s.subject_id, is_optional: !!s.is_optional })),
      )
      return HttpResponse.json({ data: classSubjectRows(String(params.id)) })
    }),
  )

  return { db, addYear, addClass, addSubject }
}

/** Permissions of an admin and of a read-only teacher, for meBody(). */
export const ACADEMICS_ADMIN = ['academics:read', 'academics:write', 'dashboard:admin']
export const ACADEMICS_READER = ['academics:read']
