import { http, HttpResponse } from 'msw'

import type { components } from '@/lib/api/schema'

import { fakeAcademicsApi } from './academics-fake'
import { apiUrl, server } from './msw'
import { apiError } from './render-app'

type Student = components['schemas']['Student']
type Enrollment = components['schemas']['Enrollment']
type Guardian = components['schemas']['Guardian']
type Doc = components['schemas']['StudentDocument']

let seq = 1000
const id = () => `01927b00-0000-7000-8000-${String(++seq).padStart(12, '0')}`
const now = '2026-01-01T00:00:00Z'
const norm = (p: string) => p.replace(/[\s-]/g, '').replace(/^\+/, '').replace(/^880/, '0')

/**
 * In-memory students API on top of the academics fake (same JSON shapes and
 * error codes as openapi.yaml). Returns the db and helpers for test setup.
 */
export function fakeStudentsApi() {
  const academics = fakeAcademicsApi()
  const year = academics.addYear('2026', '2026-01-01', '2026-12-31', true)
  const next = academics.addYear('2027', '2027-01-01', '2027-12-31')
  const six = academics.addClass('Class 6', 6, ['A', 'B'])
  const seven = academics.addClass('Class 7', 7, ['A'])

  const db = {
    students: [] as Student[],
    enrollments: [] as Enrollment[],
    guardians: [] as Guardian[],
    links: [] as { student_id: string; guardian_id: string; relation: string; is_primary: boolean }[],
    /** Emails already used by a login (POST /guardians/{id}/account answers 409 email_taken). */
    takenEmails: ['admin@dms.edu.bd'] as string[],
    docs: new Map<string, Doc[]>(),
    calls: [] as string[],
    /** Sections the caller may see; null = all (sections:all). */
    allowedSections: null as string[] | null,
  }

  function placement(sectionId: string) {
    const c = academics.db.classes.find((x) => x.sections.some((s) => s.id === sectionId))!
    return {
      class_id: c.id,
      class_name: c.name,
      section_id: sectionId,
      section_name: c.sections.find((s) => s.id === sectionId)!.name,
    }
  }

  function admit(
    name: string,
    sectionId: string,
    roll: number,
    opts: { phone?: string; name_bn?: string; yearId?: string } = {},
  ) {
    const st: Student = {
      id: id(),
      student_code: `2026${String(db.students.length + 1).padStart(4, '0')}`,
      full_name: name,
      full_name_bn: opts.name_bn ?? '',
      date_of_birth: null,
      gender: 'male',
      blood_group: '',
      religion: '',
      birth_registration_no: '',
      phone: '',
      email: null,
      present_address: '',
      permanent_address: '',
      admission_date: '2026-01-05',
      status: 'active',
      has_login: false,
      has_photo: false,
      created_at: now,
      updated_at: now,
    }
    db.students.push(st)
    const y = academics.db.years.find((x) => x.id === (opts.yearId ?? year.id))!
    db.enrollments.push({
      id: id(),
      student_id: st.id,
      academic_year_id: y.id,
      academic_year_name: y.name,
      ...placement(sectionId),
      roll,
      status: 'active',
      promoted_from_id: null,
    })
    const g: Guardian = {
      id: id(),
      full_name: `${name} Sr`,
      full_name_bn: '',
      phone: opts.phone ?? `0171${String(seq).padStart(7, '0')}`,
      email: null,
      occupation: '',
      nid: '',
      address: '',
      has_login: false,
      created_at: now,
      updated_at: now,
    }
    db.guardians.push(g)
    db.links.push({ student_id: st.id, guardian_id: g.id, relation: 'father', is_primary: true })
    return st
  }

  const profile = (st: Student) => ({
    ...st,
    guardians: db.links
      .filter((l) => l.student_id === st.id)
      .map((l) => ({
        ...db.guardians.find((g) => g.id === l.guardian_id)!,
        relation: l.relation,
        is_primary: l.is_primary,
      })),
    enrollments: db.enrollments.filter((e) => e.student_id === st.id).reverse(),
    documents: db.docs.get(st.id) ?? [],
  })
  const activeEnrollment = (studentId: string, yearId = year.id) =>
    db.enrollments.find((e) => e.student_id === studentId && e.academic_year_id === yearId)
  const rollTaken = (sectionId: string, yearId: string, roll: number, except?: string) =>
    db.enrollments.some(
      (e) =>
        e.section_id === sectionId &&
        e.academic_year_id === yearId &&
        e.roll === roll &&
        e.id !== except &&
        e.status === 'active',
    )

  server.use(
    http.get(apiUrl('/api/v1/students'), ({ request }) => {
      const u = new URL(request.url)
      const p = (k: string) => u.searchParams.get(k) ?? undefined
      db.calls.push(`GET students ${u.search}`)
      const yearId = p('academic_year_id') ?? year.id
      if (db.allowedSections && p('section_id') && !db.allowedSections.includes(p('section_id')!)) {
        return apiError(403, 'section_not_assigned')
      }
      let rows = db.students.flatMap((s) => {
        const e =
          activeEnrollment(s.id, yearId) ??
          db.enrollments.find((x) => x.student_id === s.id && x.academic_year_id === yearId)
        return e ? [{ ...s, enrollment: e }] : []
      })
      if (db.allowedSections) rows = rows.filter((r) => db.allowedSections!.includes(r.enrollment.section_id))
      if (p('class_id')) rows = rows.filter((r) => r.enrollment.class_id === p('class_id'))
      if (p('section_id')) rows = rows.filter((r) => r.enrollment.section_id === p('section_id'))
      if (p('status')) rows = rows.filter((r) => r.status === p('status'))
      const q = p('q')?.toLowerCase()
      if (q)
        rows = rows.filter((r) =>
          [r.full_name, r.full_name_bn, r.student_code].some((v) => v.toLowerCase().includes(q)),
        )
      rows.sort((a, b) =>
        p('section_id') ? a.enrollment.roll - b.enrollment.roll : a.student_code.localeCompare(b.student_code),
      )
      const page = Number(p('page') ?? 1)
      const size = Number(p('page_size') ?? 20)
      return HttpResponse.json({
        data: rows.slice((page - 1) * size, page * size),
        meta: { page, page_size: size, total: rows.length, total_pages: Math.max(1, Math.ceil(rows.length / size)) },
      })
    }),

    http.get(apiUrl('/api/v1/students/:id'), ({ params }) => {
      const st = db.students.find((s) => s.id === params.id)
      const e = st && activeEnrollment(st.id)
      if (!st || (db.allowedSections && e && !db.allowedSections.includes(e.section_id)))
        return apiError(404, 'student_not_found')
      return HttpResponse.json(profile(st))
    }),
    http.put(apiUrl('/api/v1/students/:id'), async ({ request, params }) => {
      const st = db.students.find((s) => s.id === params.id)
      if (!st) return apiError(404, 'student_not_found')
      const b = (await request.json()) as Partial<Student>
      db.calls.push(`PUT student ${JSON.stringify(b)}`)
      Object.assign(st, b, { admission_date: b.admission_date ?? st.admission_date })
      return HttpResponse.json(st)
    }),
    http.delete(apiUrl('/api/v1/students/:id'), ({ params }) => {
      db.students = db.students.filter((s) => s.id !== params.id)
      return new HttpResponse(null, { status: 204 })
    }),

    http.post(apiUrl('/api/v1/students/admissions'), async ({ request }) => {
      type Body = {
        student_code?: string
        student: Partial<Student>
        guardians: { guardian_id?: string; guardian?: Partial<Guardian>; relation: string; is_primary?: boolean }[]
        enrollment: { class_id: string; section_id: string; roll: number; academic_year_id?: string }
      }
      const b = (await request.json()) as Body
      db.calls.push(`POST admission ${JSON.stringify(b)}`)
      const yearId = b.enrollment.academic_year_id ?? year.id
      if (rollTaken(b.enrollment.section_id, yearId, b.enrollment.roll)) {
        return apiError(409, 'roll_taken', { 'enrollment.roll': b.enrollment.roll })
      }
      for (const [i, g] of b.guardians.entries()) {
        const existing = g.guardian && db.guardians.find((x) => norm(x.phone) === norm(g.guardian!.phone ?? ''))
        if (existing)
          return apiError(409, 'guardian_phone_taken', {
            [`guardians[${i}].phone`]: 'is already registered',
            existing_guardian_id: existing.id,
          })
      }
      const st = admit(b.student.full_name!, b.enrollment.section_id, b.enrollment.roll, {
        name_bn: b.student.full_name_bn,
      })
      Object.assign(st, { ...b.student, email: b.student.email ?? null })
      if (b.student_code) st.student_code = b.student_code
      // replace the auto guardian with the requested ones
      const auto = db.links.find((l) => l.student_id === st.id)!
      db.links = db.links.filter((l) => l !== auto)
      db.guardians = db.guardians.filter((g) => g.id !== auto.guardian_id)
      const primaryIndex = Math.max(
        0,
        b.guardians.findIndex((g) => g.is_primary),
      )
      b.guardians.forEach((g, i) => {
        let gid = g.guardian_id
        if (!gid) {
          const ng: Guardian = {
            id: id(),
            full_name_bn: '',
            email: null,
            occupation: '',
            nid: '',
            address: '',
            has_login: false,
            created_at: now,
            updated_at: now,
            full_name: '',
            phone: '',
            ...g.guardian,
          } as Guardian
          db.guardians.push(ng)
          gid = ng.id
        }
        db.links.push({ student_id: st.id, guardian_id: gid, relation: g.relation, is_primary: i === primaryIndex })
      })
      return HttpResponse.json(profile(st), { status: 201 })
    }),

    http.get(apiUrl('/api/v1/guardians'), ({ request }) => {
      if (db.allowedSections) return apiError(403, 'forbidden')
      const q = (new URL(request.url).searchParams.get('q') ?? '').toLowerCase()
      const rows = db.guardians.filter((g) => g.full_name.toLowerCase().includes(q) || norm(g.phone).includes(norm(q)))
      return HttpResponse.json({ data: rows, meta: { page: 1, page_size: 10, total: rows.length, total_pages: 1 } })
    }),
    http.get(apiUrl('/api/v1/guardians/:id'), ({ params }) => {
      const g = db.guardians.find((x) => x.id === params.id)
      if (!g) return apiError(404, 'guardian_not_found')
      const students = db.links
        .filter((l) => l.guardian_id === g.id)
        .map((l) => {
          const st = db.students.find((s) => s.id === l.student_id)!
          return {
            id: st.id,
            student_code: st.student_code,
            full_name: st.full_name,
            full_name_bn: st.full_name_bn,
            relation: l.relation,
            is_primary: l.is_primary,
          }
        })
      return HttpResponse.json({ ...g, students })
    }),
    // Parents panel login: once per guardian; emails are unique across logins.
    http.post(apiUrl('/api/v1/guardians/:id/account'), async ({ request, params }) => {
      const g = db.guardians.find((x) => x.id === params.id)
      if (!g) return apiError(404, 'guardian_not_found')
      if (g.has_login) return apiError(409, 'account_exists')
      const body = (await request.json()) as { email: string; password: string }
      if (db.takenEmails.includes(body.email)) return apiError(409, 'email_taken')
      db.takenEmails.push(body.email)
      g.has_login = true
      return HttpResponse.json(g, { status: 201 })
    }),
    http.post(apiUrl('/api/v1/students/:id/guardians'), async ({ request, params }) => {
      const b = (await request.json()) as {
        guardian_id?: string
        guardian?: Partial<Guardian>
        relation: string
        is_primary?: boolean
      }
      db.calls.push(`POST link ${JSON.stringify(b)}`)
      let gid = b.guardian_id
      if (gid && db.links.some((l) => l.student_id === params.id && l.guardian_id === gid))
        return apiError(409, 'guardian_already_linked')
      if (!gid) {
        const ng = {
          id: id(),
          full_name_bn: '',
          email: null,
          occupation: '',
          nid: '',
          address: '',
          has_login: false,
          created_at: now,
          updated_at: now,
          full_name: '',
          phone: '',
          ...b.guardian,
        } as Guardian
        db.guardians.push(ng)
        gid = ng.id
      }
      if (b.is_primary) for (const l of db.links) if (l.student_id === params.id) l.is_primary = false
      db.links.push({
        student_id: String(params.id),
        guardian_id: gid,
        relation: b.relation,
        is_primary: !!b.is_primary,
      })
      return HttpResponse.json(profile(db.students.find((s) => s.id === params.id)!).guardians, { status: 201 })
    }),
    http.delete(apiUrl('/api/v1/students/:id/guardians/:gid'), ({ params }) => {
      const mine = db.links.filter((l) => l.student_id === params.id)
      if (mine.length <= 1) return apiError(409, 'last_guardian')
      const removed = mine.find((l) => l.guardian_id === params.gid)!
      db.links = db.links.filter((l) => l !== removed)
      if (removed.is_primary) db.links.find((l) => l.student_id === params.id)!.is_primary = true
      return HttpResponse.json(profile(db.students.find((s) => s.id === params.id)!).guardians)
    }),
    http.put(apiUrl('/api/v1/students/:id/guardians/:gid/primary'), ({ params }) => {
      for (const l of db.links) if (l.student_id === params.id) l.is_primary = l.guardian_id === params.gid
      return HttpResponse.json(profile(db.students.find((s) => s.id === params.id)!).guardians)
    }),

    http.put(apiUrl('/api/v1/enrollments/:id'), async ({ request, params }) => {
      const b = (await request.json()) as { section_id: string; roll: number }
      const e = db.enrollments.find((x) => x.id === params.id)
      if (!e) return apiError(404, 'enrollment_not_found')
      if (e.status !== 'active') return apiError(409, 'enrollment_not_active')
      if (rollTaken(b.section_id, e.academic_year_id, b.roll, e.id))
        return apiError(409, 'roll_taken', { roll: b.roll })
      Object.assign(e, placement(b.section_id), { roll: b.roll })
      db.calls.push(`PUT enrollment ${JSON.stringify(b)}`)
      return HttpResponse.json(e)
    }),

    http.post(apiUrl('/api/v1/students/:id/documents'), async ({ request, params }) => {
      const form = await request.formData()
      const file = form.get('file') as File
      const doc: Doc = {
        id: id(),
        kind: form.get('kind') as Doc['kind'],
        file_name: file.name,
        content_type: (file.type || 'application/pdf') as Doc['content_type'],
        size_bytes: file.size,
        created_at: now,
      }
      db.docs.set(String(params.id), [...(db.docs.get(String(params.id)) ?? []), doc])
      db.calls.push(`POST document ${doc.kind} ${doc.file_name}`)
      return HttpResponse.json(doc, { status: 201 })
    }),
    http.get(apiUrl('/api/v1/students/:id/documents/:docId'), ({ params }) => {
      const doc = db.docs.get(String(params.id))?.find((d) => d.id === params.docId)
      if (!doc) return apiError(404, 'document_not_found')
      return new HttpResponse('%PDF-1.4 fake', {
        headers: { 'Content-Type': doc.content_type, 'Content-Disposition': `attachment; filename="${doc.file_name}"` },
      })
    }),
    http.delete(apiUrl('/api/v1/students/:id/documents/:docId'), ({ params }) => {
      db.docs.set(
        String(params.id),
        (db.docs.get(String(params.id)) ?? []).filter((d) => d.id !== params.docId),
      )
      return new HttpResponse(null, { status: 204 })
    }),

    http.get(
      apiUrl('/api/v1/students/import/template'),
      () =>
        new HttpResponse('full_name,gender,class,section,roll,guardian_name,guardian_phone\n', {
          headers: {
            'Content-Type': 'text/csv',
            'Content-Disposition': 'attachment; filename="students-import-template.csv"',
          },
        }),
    ),
    http.post(apiUrl('/api/v1/students/import'), async ({ request }) => {
      const dry = new URL(request.url).searchParams.get('dry_run') === 'true'
      const text = await ((await request.formData()).get('file') as File).text()
      const lines = text.trim().split(/\r?\n/).slice(1)
      const errors = lines.flatMap((line, i) =>
        line.includes('BAD') ? [{ row: i + 2, field: 'gender', message: 'must be one of: male female other' }] : [],
      )
      db.calls.push(`POST import dry=${dry} rows=${lines.length}`)
      const result = {
        total_rows: lines.length,
        valid_rows: lines.length - errors.length,
        created: 0,
        dry_run: dry,
        errors,
      }
      if (dry) return HttpResponse.json(result)
      if (errors.length) {
        return apiError(422, 'import_failed', {
          total_rows: lines.length,
          valid_rows: lines.length - errors.length,
          rows: errors,
        })
      }
      lines.forEach((l, i) => admit(l.split(',')[0] ?? `Imported ${i}`, six.sections[1]!.id, 50 + i))
      return HttpResponse.json({ ...result, created: lines.length })
    }),

    http.post(apiUrl('/api/v1/enrollments/promote'), async ({ request }) => {
      const b = (await request.json()) as {
        to_academic_year_id: string
        to_class_id?: string
        to_section_id: string
        roll_mode: string
        items: { enrollment_id: string; roll?: number }[]
      }
      db.calls.push(`POST promote ${JSON.stringify(b)}`)
      const y = academics.db.years.find((x) => x.id === b.to_academic_year_id)!
      const created: Enrollment[] = []
      for (const [i, item] of b.items.entries()) {
        const old = db.enrollments.find((e) => e.id === item.enrollment_id)!
        if (db.enrollments.some((e) => e.student_id === old.student_id && e.academic_year_id === y.id)) {
          return apiError(409, 'already_enrolled')
        }
        const roll = b.roll_mode === 'keep' ? old.roll : b.roll_mode === 'manual' ? item.roll! : i + 1
        created.push({
          ...old,
          id: id(),
          academic_year_id: y.id,
          academic_year_name: y.name,
          ...placement(b.to_section_id),
          roll,
          promoted_from_id: old.id,
        })
      }
      for (const item of b.items) db.enrollments.find((e) => e.id === item.enrollment_id)!.status = 'promoted'
      db.enrollments.push(...created)
      return HttpResponse.json({ data: created }, { status: 201 })
    }),
  )

  return { db, academics, year, next, six, seven, admit }
}

export const STUDENTS_ADMIN = ['students:read', 'students:write', 'academics:read', 'sections:all']
export const STUDENTS_TEACHER = ['students:read', 'academics:read']
