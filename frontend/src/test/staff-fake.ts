import { http, HttpResponse } from 'msw'

import type { components } from '@/lib/api/schema'

import { fakeAcademicsApi } from './academics-fake'
import { apiUrl, server } from './msw'
import { apiError } from './render-app'

type Staff = components['schemas']['Staff']
type Assignment = components['schemas']['TeacherAssignment']
type ClassTeacher = components['schemas']['ClassTeacher']

let seq = 5000
const id = () => `01927c00-0000-7000-8000-${String(++seq).padStart(12, '0')}`
const now = '2026-01-01T00:00:00Z'

/**
 * In-memory staff API on top of the academics fake (same JSON shapes and
 * error codes as openapi.yaml): staff records, logins, teaching assignments
 * and class teachers. Returns the db and helpers for test setup.
 */
export function fakeStaffApi() {
  const academics = fakeAcademicsApi()
  const year = academics.addYear('2026', '2026-01-01', '2026-12-31', true)
  const next = academics.addYear('2027', '2027-01-01', '2027-12-31')
  const six = academics.addClass('Class 6', 6, ['A', 'B'])
  const seven = academics.addClass('Class 7', 7, ['A'])
  const bangla = academics.addSubject('101', 'Bangla')
  const english = academics.addSubject('107', 'English')
  const math = academics.addSubject('109', 'Mathematics')
  academics.db.classSubjects.set(six.id, [
    { subject_id: bangla.id, is_optional: false },
    { subject_id: english.id, is_optional: false },
    { subject_id: math.id, is_optional: false },
  ])
  academics.db.classSubjects.set(seven.id, [
    { subject_id: bangla.id, is_optional: false },
    { subject_id: math.id, is_optional: false },
  ])

  const db = {
    staff: [] as Staff[],
    assignments: [] as Assignment[],
    classTeachers: [] as ClassTeacher[],
    /** Emails that already have a login (POST account -> 409 email_taken). */
    takenEmails: new Set<string>(['admin@dms.edu.bd']),
    calls: [] as string[],
    /** The caller's own record for /staff/me (null = the login has no staff record). */
    meId: null as string | null,
    /** Uploaded photos by staff id. */
    photos: new Map<string, File>(),
  }

  function addStaff(name: string, staff_type: Staff['staff_type'] = 'teacher', over: Partial<Staff> = {}) {
    const s: Staff = {
      id: id(),
      user_id: null,
      has_login: false,
      employee_code: `T-${String(db.staff.length + 1).padStart(3, '0')}`,
      full_name: name,
      full_name_bn: '',
      staff_type,
      designation: '',
      gender: 'male',
      phone: '',
      email: null,
      date_of_birth: null,
      joining_date: null,
      nid: '',
      qualification: '',
      address: '',
      status: 'active',
      has_photo: false,
      created_at: now,
      updated_at: now,
      ...over,
    }
    db.staff.push(s)
    db.staff.sort((a, b) => a.full_name.localeCompare(b.full_name))
    return s
  }

  function where(sectionId: string) {
    const c = academics.db.classes.find((x) => x.sections.some((s) => s.id === sectionId))!
    return {
      class_id: c.id,
      class_name: c.name,
      section_id: sectionId,
      section_name: c.sections.find((s) => s.id === sectionId)!.name,
    }
  }

  function assign(staffId: string, sectionId: string, subjectId: string, yearId = year.id) {
    const sub = academics.db.subjects.find((s) => s.id === subjectId)!
    const a: Assignment = {
      id: id(),
      staff_id: staffId,
      staff_name: db.staff.find((s) => s.id === staffId)!.full_name,
      academic_year_id: yearId,
      ...where(sectionId),
      subject_id: subjectId,
      subject_code: sub.code,
      subject_name: sub.name,
    }
    db.assignments.push(a)
    return a
  }

  function makeClassTeacher(staffId: string, sectionId: string, yearId = year.id) {
    db.classTeachers = db.classTeachers.filter((c) => !(c.section_id === sectionId && c.academic_year_id === yearId))
    const c: ClassTeacher = {
      id: id(),
      staff_id: staffId,
      staff_name: db.staff.find((s) => s.id === staffId)!.full_name,
      academic_year_id: yearId,
      ...where(sectionId),
    }
    db.classTeachers.push(c)
    return c
  }

  const yearOf = (u: URL) => u.searchParams.get('academic_year_id') ?? year.id
  const teacherError = (staffId: string) => {
    const s = db.staff.find((x) => x.id === staffId)
    if (!s) return 'staff member not found'
    if (s.staff_type !== 'teacher' && s.staff_type !== 'admin') return 'only teachers (or admin staff) can be assigned'
    if (s.status !== 'active') return 'staff member is not active'
    return null
  }
  const profile = (s: Staff) => ({
    ...s,
    assignments: db.assignments.filter((a) => a.staff_id === s.id && a.academic_year_id === year.id),
    class_teacher_of: db.classTeachers.filter((c) => c.staff_id === s.id && c.academic_year_id === year.id),
  })
  const codeUsed = (code: string, except?: string) =>
    db.staff.some((s) => s.employee_code === code.trim() && s.id !== except)

  const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']
  const setPhoto = async (s: Staff, request: Request) => {
    const file = (await request.formData()).get('file') as File
    db.calls.push(`PUT photo ${s.full_name} ${file.name}`)
    if (!PHOTO_TYPES.includes(file.type))
      return apiError(422, 'validation_failed', { file: 'must be a JPEG, PNG or WebP image' })
    db.photos.set(s.id, file)
    Object.assign(s, { has_photo: true })
    return HttpResponse.json(s)
  }
  const clearPhoto = (s: Staff) => {
    db.calls.push(`DELETE photo ${s.full_name}`)
    db.photos.delete(s.id)
    Object.assign(s, { has_photo: false })
    return HttpResponse.json(s)
  }
  const me = () => db.staff.find((s) => s.id === db.meId)

  server.use(
    // /staff/me first: in one server.use call the earlier handler wins over /staff/:id.
    http.get(apiUrl('/api/v1/staff/me'), () => {
      const s = me()
      return s ? HttpResponse.json(profile(s)) : apiError(404, 'not_staff')
    }),
    http.put(apiUrl('/api/v1/staff/me'), async ({ request }) => {
      const s = me()
      if (!s) return apiError(404, 'not_staff')
      const b = (await request.json()) as { phone?: string; address?: string; qualification?: string }
      db.calls.push(`PUT me ${JSON.stringify(b)}`)
      if ((b.phone ?? '').startsWith('999'))
        return apiError(422, 'validation_failed', { phone: 'is not a phone number' })
      Object.assign(s, b)
      return HttpResponse.json(profile(s))
    }),
    http.put(apiUrl('/api/v1/staff/me/photo'), ({ request }) => {
      const s = me()
      return s ? setPhoto(s, request) : apiError(404, 'not_staff')
    }),
    http.delete(apiUrl('/api/v1/staff/me/photo'), () => {
      const s = me()
      return s ? clearPhoto(s) : apiError(404, 'not_staff')
    }),
    http.get(apiUrl('/api/v1/staff/:id/photo'), ({ params }) => {
      const file = db.photos.get(String(params.id))
      return file
        ? new HttpResponse(file, { headers: { 'Content-Type': file.type } })
        : apiError(404, 'photo_not_found')
    }),
    http.put(apiUrl('/api/v1/staff/:id/photo'), ({ request, params }) => {
      const s = db.staff.find((x) => x.id === params.id)
      return s ? setPhoto(s, request) : apiError(404, 'staff_not_found')
    }),
    http.delete(apiUrl('/api/v1/staff/:id/photo'), ({ params }) => {
      const s = db.staff.find((x) => x.id === params.id)
      return s ? clearPhoto(s) : apiError(404, 'staff_not_found')
    }),
    http.get(apiUrl('/api/v1/staff'), ({ request }) => {
      const u = new URL(request.url)
      const p = (k: string) => u.searchParams.get(k) ?? undefined
      db.calls.push(`GET staff ${u.search}`)
      let rows = db.staff
      if (p('staff_type')) rows = rows.filter((s) => s.staff_type === p('staff_type'))
      if (p('status')) rows = rows.filter((s) => s.status === p('status'))
      const q = p('q')?.toLowerCase()
      if (q) rows = rows.filter((s) => [s.full_name, s.employee_code, s.phone].some((v) => v.toLowerCase().includes(q)))
      const page = Number(p('page') ?? 1)
      const size = Number(p('page_size') ?? 20)
      return HttpResponse.json({
        data: rows.slice((page - 1) * size, page * size),
        meta: { page, page_size: size, total: rows.length, total_pages: Math.max(1, Math.ceil(rows.length / size)) },
      })
    }),
    http.post(apiUrl('/api/v1/staff'), async ({ request }) => {
      const b = (await request.json()) as Partial<Staff>
      db.calls.push(`POST staff ${JSON.stringify(b)}`)
      if (codeUsed(b.employee_code ?? '')) return apiError(409, 'duplicate', { employee_code: 'is already used' })
      const s = addStaff(b.full_name!, b.staff_type, { ...b, status: 'active' } as Partial<Staff>)
      return HttpResponse.json(s, { status: 201 })
    }),
    http.get(apiUrl('/api/v1/staff/:id'), ({ params }) => {
      const s = db.staff.find((x) => x.id === params.id)
      return s ? HttpResponse.json(profile(s)) : apiError(404, 'staff_not_found')
    }),
    http.put(apiUrl('/api/v1/staff/:id'), async ({ request, params }) => {
      const s = db.staff.find((x) => x.id === params.id)
      if (!s) return apiError(404, 'staff_not_found')
      const b = (await request.json()) as Partial<Staff>
      db.calls.push(`PUT staff ${JSON.stringify(b)}`)
      if (codeUsed(b.employee_code ?? '', s.id)) return apiError(409, 'duplicate', { employee_code: 'is already used' })
      Object.assign(s, b, { status: b.status ?? s.status })
      for (const a of db.assignments) if (a.staff_id === s.id) a.staff_name = s.full_name
      return HttpResponse.json(s)
    }),
    http.delete(apiUrl('/api/v1/staff/:id'), ({ params }) => {
      if (
        db.assignments.some((a) => a.staff_id === params.id) ||
        db.classTeachers.some((c) => c.staff_id === params.id)
      )
        return apiError(409, 'staff_has_assignments')
      db.staff = db.staff.filter((s) => s.id !== params.id)
      db.calls.push(`DELETE staff ${String(params.id)}`)
      return new HttpResponse(null, { status: 204 })
    }),
    http.post(apiUrl('/api/v1/staff/:id/account'), async ({ request, params }) => {
      const s = db.staff.find((x) => x.id === params.id)
      if (!s) return apiError(404, 'staff_not_found')
      const b = (await request.json()) as { email: string; password: string }
      db.calls.push(`POST account ${b.email}`)
      if (s.has_login) return apiError(409, 'account_exists')
      if (s.staff_type === 'support')
        return apiError(422, 'validation_failed', { staff_type: "support staff don't get a login" })
      if (db.takenEmails.has(b.email)) return apiError(409, 'email_taken')
      db.takenEmails.add(b.email)
      Object.assign(s, { has_login: true, user_id: id() })
      return HttpResponse.json(s, { status: 201 })
    }),

    http.get(apiUrl('/api/v1/teacher-assignments'), ({ request }) => {
      const u = new URL(request.url)
      const p = (k: string) => u.searchParams.get(k) ?? undefined
      db.calls.push(`GET assignments ${u.search}`)
      let rows = db.assignments.filter((a) => a.academic_year_id === yearOf(u))
      if (p('class_id')) rows = rows.filter((a) => a.class_id === p('class_id'))
      if (p('section_id')) rows = rows.filter((a) => a.section_id === p('section_id'))
      if (p('staff_id')) rows = rows.filter((a) => a.staff_id === p('staff_id'))
      return HttpResponse.json({ data: rows })
    }),
    http.put(apiUrl('/api/v1/teacher-assignments/sections/:sectionId'), async ({ request, params }) => {
      const sectionId = String(params.sectionId)
      const b = (await request.json()) as {
        academic_year_id?: string
        items: { subject_id: string; staff_id: string | null }[]
      }
      db.calls.push(`PUT section ${where(sectionId).class_name} ${where(sectionId).section_name} ${JSON.stringify(b)}`)
      const yearId = b.academic_year_id ?? year.id
      for (const [i, it] of b.items.entries()) {
        const problem = it.staff_id && teacherError(it.staff_id)
        if (problem) return apiError(422, 'validation_failed', { [`items[${i}].staff_id`]: problem })
      }
      // One transaction: replace the whole section.
      db.assignments = db.assignments.filter((a) => !(a.section_id === sectionId && a.academic_year_id === yearId))
      const created = b.items.flatMap((it) =>
        it.staff_id ? [assign(it.staff_id, sectionId, it.subject_id, yearId)] : [],
      )
      return HttpResponse.json({ data: created })
    }),

    http.get(apiUrl('/api/v1/class-teachers'), ({ request }) => {
      const u = new URL(request.url)
      return HttpResponse.json({ data: db.classTeachers.filter((c) => c.academic_year_id === yearOf(u)) })
    }),
    http.put(apiUrl('/api/v1/class-teachers/:sectionId'), async ({ request, params }) => {
      const b = (await request.json()) as { staff_id: string; academic_year_id?: string }
      db.calls.push(`PUT class-teacher ${where(String(params.sectionId)).section_name} ${JSON.stringify(b)}`)
      const problem = teacherError(b.staff_id)
      if (problem) return apiError(422, 'validation_failed', { staff_id: problem })
      return HttpResponse.json(makeClassTeacher(b.staff_id, String(params.sectionId), b.academic_year_id ?? year.id))
    }),
    http.delete(apiUrl('/api/v1/class-teachers/:sectionId'), ({ request, params }) => {
      const yearId = yearOf(new URL(request.url))
      const before = db.classTeachers.length
      db.classTeachers = db.classTeachers.filter(
        (c) => !(c.section_id === params.sectionId && c.academic_year_id === yearId),
      )
      db.calls.push(`DELETE class-teacher ${where(String(params.sectionId)).section_name}`)
      if (db.classTeachers.length === before) return apiError(404, 'class_teacher_not_found')
      return new HttpResponse(null, { status: 204 })
    }),
  )

  return { db, academics, year, next, six, seven, bangla, english, math, addStaff, assign, makeClassTeacher }
}

/** Permissions of an admin, and of an accountant (can look, can't change). */
export const STAFF_ADMIN = ['staff:read', 'staff:write', 'academics:read', 'academics:write', 'sections:all']
export const STAFF_READER = ['staff:read', 'academics:read', 'sections:all']
