import { expect, test as base, type Page } from '@playwright/test'

/**
 * A tiny fake of the auth API for browser tests (CI has no Go API here):
 * one user, a refresh "cookie" kept in this object, and the same JSON shapes
 * as openapi.yaml. Test code only; the app always talks to the real API.
 */
export async function mockAuthApi(
  page: Page,
  { signedIn = false, roles = ['school_admin'], permissions = ['dashboard:admin'] } = {},
) {
  const state = { cookie: signedIn, refreshCalls: 0 }
  const json = (status: number, body: unknown) => ({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  })
  const token = { access_token: 'e2e-token', token_type: 'Bearer', expires_in: 900, expires_at: '2030-01-01T00:00:00Z' }
  const me = {
    user: {
      id: 'u1',
      email: 'admin@dms.edu.bd',
      full_name: 'Rahim Uddin',
      phone: '',
      locale: 'bn',
      last_login_at: null,
    },
    school: {
      id: 's1',
      name: 'Dhaka Model School',
      code: 'dms',
      address: '',
      phone: '',
      email: null,
      timezone: 'Asia/Dhaka',
    },
    roles,
    permissions,
  }
  const err = (status: number, code: string) => json(status, { error: { code, message: code, details: {} } })

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    if (path === '/api/v1/auth/refresh') {
      state.refreshCalls++
      return route.fulfill(state.cookie ? json(200, token) : err(401, 'invalid_refresh_token'))
    }
    if (path === '/api/v1/auth/login') {
      const body = req.postDataJSON() as { password: string }
      if (body.password !== 'Admin@12345') return route.fulfill(err(401, 'invalid_credentials'))
      state.cookie = true
      return route.fulfill(json(200, token))
    }
    if (path === '/api/v1/auth/logout') {
      state.cookie = false
      return route.fulfill({ status: 204 })
    }
    if (path === '/api/v1/me') {
      return route.fulfill(
        req.headers()['authorization'] === 'Bearer e2e-token' ? json(200, me) : err(401, 'unauthorized'),
      )
    }
    return route.fulfill(err(404, 'not_mocked'))
  })
  return state
}

type Year = {
  id: string
  name: string
  start_date: string
  end_date: string
  is_active: boolean
  created_at: string
  updated_at: string
}
type SectionRow = {
  id: string
  class_id: string
  name: string
  capacity: number | null
  created_at: string
  updated_at: string
}
type ClassRow = {
  id: string
  name: string
  numeric_level: number
  sections: SectionRow[]
  created_at: string
  updated_at: string
}

/**
 * A small in-memory academics API for the WEB 2 flow: years (create,
 * activate), classes with sections, subjects and class subject lists. Call it
 * after mockAuthApi; paths it does not handle fall through to that mock.
 */
export async function mockAcademicsApi(page: Page) {
  let n = 0
  const id = () => `00000000-0000-7000-8000-${String(++n).padStart(12, '0')}`
  const now = '2026-01-01T00:00:00Z'
  const db = {
    years: [] as Year[],
    classes: [] as ClassRow[],
    subjects: [
      { code: '101', name: 'Bangla' },
      { code: '109', name: 'Mathematics' },
    ].map((s) => ({
      id: id(),
      ...s,
      name_bn: '',
      cq_full_marks: 100,
      cq_pass_marks: 33,
      mcq_full_marks: 0,
      mcq_pass_marks: 0,
      practical_full_marks: 0,
      practical_pass_marks: 0,
      total_full_marks: 100,
      created_at: now,
      updated_at: now,
    })),
    classSubjects: new Map<string, { subject_id: string; is_optional: boolean }[]>(),
    puts: [] as unknown[],
  }
  const json = (status: number, body: unknown) => ({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  })
  const page1 = <T>(data: T[]) => ({ data, meta: { page: 1, page_size: 100, total: data.length, total_pages: 1 } })

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const method = req.method()
    let m: RegExpMatchArray | null

    if (path === '/api/v1/academic-years' && method === 'GET') return route.fulfill(json(200, page1(db.years)))
    if (path === '/api/v1/academic-years' && method === 'POST') {
      const b = req.postDataJSON() as Pick<Year, 'name' | 'start_date' | 'end_date'>
      const y: Year = { id: id(), ...b, is_active: false, created_at: now, updated_at: now }
      db.years.unshift(y)
      return route.fulfill(json(201, y))
    }
    if ((m = path.match(/^\/api\/v1\/academic-years\/([^/]+)\/activate$/))) {
      const target = m[1]
      for (const y of db.years) y.is_active = y.id === target
      return route.fulfill(
        json(
          200,
          db.years.find((y) => y.id === target),
        ),
      )
    }
    if (path === '/api/v1/classes' && method === 'GET') return route.fulfill(json(200, page1(db.classes)))
    if (path === '/api/v1/classes' && method === 'POST') {
      const b = req.postDataJSON() as { name: string; numeric_level: number }
      const c: ClassRow = { id: id(), ...b, sections: [], created_at: now, updated_at: now }
      db.classes.push(c)
      return route.fulfill(json(201, c))
    }
    if ((m = path.match(/^\/api\/v1\/classes\/([^/]+)\/sections$/)) && method === 'POST') {
      const c = db.classes.find((x) => x.id === m![1])!
      const b = req.postDataJSON() as { name: string; capacity: number | null }
      const s: SectionRow = {
        id: id(),
        class_id: c.id,
        name: b.name,
        capacity: b.capacity ?? null,
        created_at: now,
        updated_at: now,
      }
      c.sections.push(s)
      return route.fulfill(json(201, s))
    }
    if ((m = path.match(/^\/api\/v1\/classes\/([^/]+)\/subjects$/))) {
      const classId = m[1]!
      if (method === 'PUT') {
        const b = req.postDataJSON() as { subjects: { subject_id: string; is_optional?: boolean }[] }
        db.puts.push(b)
        db.classSubjects.set(
          classId,
          b.subjects.map((s) => ({ subject_id: s.subject_id, is_optional: !!s.is_optional })),
        )
      }
      const rows = (db.classSubjects.get(classId) ?? []).map((cs, i) => {
        const s = db.subjects.find((x) => x.id === cs.subject_id)!
        return { ...s, subject_id: s.id, is_optional: cs.is_optional, display_order: i }
      })
      return route.fulfill(json(200, { data: rows }))
    }
    if (path === '/api/v1/subjects' && method === 'GET') return route.fulfill(json(200, page1(db.subjects)))
    return route.fallback()
  })
  return db
}

/**
 * A small students API for the WEB 3 flow: one active year, Class 6 · A,
 * admissions, profiles and document uploads (multipart is checked as the
 * real browser sends it). Call after mockAuthApi; other paths fall through.
 */
export async function mockStudentsApi(page: Page) {
  const now = '2026-01-01T00:00:00Z'
  const year = {
    id: 'y-2026',
    name: '2026',
    start_date: '2026-01-01',
    end_date: '2026-12-31',
    is_active: true,
    created_at: now,
    updated_at: now,
  }
  const section = { id: 's-6a', class_id: 'c-6', name: 'A', capacity: null, created_at: now, updated_at: now }
  const klass = { id: 'c-6', name: 'Class 6', numeric_level: 6, sections: [section], created_at: now, updated_at: now }
  type Profile = Record<string, unknown> & { id: string; documents: Record<string, unknown>[] }
  const db = {
    profiles: [] as Profile[],
    admissions: [] as unknown[],
    uploads: [] as { body: string; contentType: string }[],
  }
  const json = (status: number, body: unknown) => ({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  })
  const page1 = <T>(data: T[]) => ({ data, meta: { page: 1, page_size: 100, total: data.length, total_pages: 1 } })

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const method = req.method()
    let m: RegExpMatchArray | null
    if (path === '/api/v1/academic-years') return route.fulfill(json(200, page1([year])))
    if (path === '/api/v1/classes') return route.fulfill(json(200, page1([klass])))
    if (path === '/api/v1/students' && method === 'GET') {
      const rows = db.profiles.map((p) => ({ ...p, enrollment: (p.enrollments as unknown[])[0] }))
      return route.fulfill(json(200, page1(rows)))
    }
    if (path === '/api/v1/students/admissions' && method === 'POST') {
      const b = req.postDataJSON() as {
        student: Record<string, unknown>
        guardians: { guardian?: Record<string, unknown>; relation: string; is_primary?: boolean }[]
        enrollment: { roll: number }
      }
      db.admissions.push(b)
      const id = `st-${db.profiles.length + 1}`
      const p: Profile = {
        id,
        student_code: `2026000${db.profiles.length + 1}`,
        full_name_bn: '',
        date_of_birth: null,
        blood_group: '',
        religion: '',
        birth_registration_no: '',
        phone: '',
        email: null,
        present_address: '',
        permanent_address: '',
        admission_date: '2026-01-10',
        status: 'active',
        has_login: false,
        has_photo: false,
        created_at: now,
        updated_at: now,
        ...b.student,
        guardians: b.guardians.map((g, i) => ({
          id: `g-${i}`,
          full_name_bn: '',
          email: null,
          occupation: '',
          nid: '',
          address: '',
          has_login: false,
          created_at: now,
          updated_at: now,
          ...g.guardian,
          relation: g.relation,
          is_primary: !!g.is_primary,
        })),
        enrollments: [
          {
            id: `e-${id}`,
            student_id: id,
            academic_year_id: year.id,
            academic_year_name: '2026',
            class_id: klass.id,
            class_name: 'Class 6',
            section_id: section.id,
            section_name: 'A',
            roll: b.enrollment.roll,
            status: 'active',
            promoted_from_id: null,
          },
        ],
        documents: [],
      }
      db.profiles.push(p)
      return route.fulfill(json(201, p))
    }
    if ((m = path.match(/^\/api\/v1\/students\/([^/]+)\/documents$/)) && method === 'POST') {
      const p = db.profiles.find((x) => x.id === m![1])!
      const body = req.postDataBuffer()?.toString('latin1') ?? ''
      db.uploads.push({ body, contentType: req.headers()['content-type'] ?? '' })
      const name = /filename="([^"]+)"/.exec(body)?.[1] ?? 'unknown'
      const doc = {
        id: `d-${p.documents.length + 1}`,
        kind: /name="kind"\r\n\r\n([a-z_]+)/.exec(body)?.[1] ?? 'other',
        file_name: name,
        content_type: 'application/pdf',
        size_bytes: 1200,
        created_at: now,
      }
      p.documents.push(doc)
      return route.fulfill(json(201, doc))
    }
    if ((m = path.match(/^\/api\/v1\/students\/([^/]+)$/)) && method === 'GET') {
      const p = db.profiles.find((x) => x.id === m![1])
      return route.fulfill(
        p ? json(200, p) : json(404, { error: { code: 'student_not_found', message: 'x', details: {} } }),
      )
    }
    return route.fallback()
  })
  return db
}

/**
 * A small staff API for the WEB 4 flow: one active year, Class 6 (A, B) with
 * Bangla and Mathematics, staff records and the per-section assignment PUT.
 * Call after mockAuthApi; other paths fall through.
 */
export async function mockStaffApi(page: Page) {
  const now = '2026-01-01T00:00:00Z'
  const year = {
    id: 'y-2026',
    name: '2026',
    start_date: '2026-01-01',
    end_date: '2026-12-31',
    is_active: true,
    created_at: now,
    updated_at: now,
  }
  const sections = ['A', 'B'].map((name) => ({
    id: `s-6${name.toLowerCase()}`,
    class_id: 'c-6',
    name,
    capacity: null,
    created_at: now,
    updated_at: now,
  }))
  const klass = { id: 'c-6', name: 'Class 6', numeric_level: 6, sections, created_at: now, updated_at: now }
  const subjects = [
    { id: 'sub-101', code: '101', name: 'Bangla' },
    { id: 'sub-109', code: '109', name: 'Mathematics' },
  ]
  const classSubjects = subjects.map((s, i) => ({
    subject_id: s.id,
    code: s.code,
    name: s.name,
    name_bn: '',
    is_optional: false,
    display_order: i,
    cq_full_marks: 100,
    cq_pass_marks: 33,
    mcq_full_marks: 0,
    mcq_pass_marks: 0,
    practical_full_marks: 0,
    practical_pass_marks: 0,
    total_full_marks: 100,
  }))
  type Row = Record<string, unknown> & { id: string; full_name: string }
  type Assignment = { id: string; staff_id: string; section_id: string; subject_id: string } & Record<string, unknown>
  const db = { staff: [] as Row[], assignments: [] as Assignment[], puts: [] as unknown[] }
  const json = (status: number, body: unknown) => ({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  })
  const page1 = <T>(data: T[]) => ({ data, meta: { page: 1, page_size: 100, total: data.length, total_pages: 1 } })

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname
    const method = req.method()
    let m: RegExpMatchArray | null
    if (path === '/api/v1/academic-years') return route.fulfill(json(200, page1([year])))
    if (path === '/api/v1/classes') return route.fulfill(json(200, page1([klass])))
    if (path === '/api/v1/classes/c-6/subjects') return route.fulfill(json(200, { data: classSubjects }))
    if (path === '/api/v1/class-teachers') return route.fulfill(json(200, { data: [] }))
    if (path === '/api/v1/staff' && method === 'GET') return route.fulfill(json(200, page1(db.staff)))
    if (path === '/api/v1/staff' && method === 'POST') {
      const b = req.postDataJSON() as Record<string, unknown>
      const s: Row = {
        id: `st-${db.staff.length + 1}`,
        user_id: null,
        has_login: false,
        full_name: '',
        full_name_bn: '',
        designation: '',
        phone: '',
        email: null,
        date_of_birth: null,
        joining_date: null,
        nid: '',
        qualification: '',
        address: '',
        created_at: now,
        updated_at: now,
        ...b,
        status: 'active',
      }
      db.staff.push(s)
      return route.fulfill(json(201, s))
    }
    if (path === '/api/v1/teacher-assignments') return route.fulfill(json(200, { data: db.assignments }))
    if ((m = path.match(/^\/api\/v1\/teacher-assignments\/sections\/([^/]+)$/)) && method === 'PUT') {
      const sectionId = m[1]!
      const b = req.postDataJSON() as { items: { subject_id: string; staff_id: string | null }[] }
      db.puts.push({ sectionId, ...b })
      db.assignments = db.assignments.filter((a) => a.section_id !== sectionId)
      for (const it of b.items) {
        if (!it.staff_id) continue
        const sub = subjects.find((s) => s.id === it.subject_id)!
        db.assignments.push({
          id: `a-${sectionId}-${sub.id}`,
          staff_id: it.staff_id,
          staff_name: db.staff.find((s) => s.id === it.staff_id)!.full_name,
          academic_year_id: year.id,
          class_id: klass.id,
          class_name: klass.name,
          section_id: sectionId,
          section_name: sections.find((s) => s.id === sectionId)!.name,
          subject_id: sub.id,
          subject_code: sub.code,
          subject_name: sub.name,
        })
      }
      return route.fulfill(json(200, { data: db.assignments.filter((a) => a.section_id === sectionId) }))
    }
    if ((m = path.match(/^\/api\/v1\/staff\/([^/]+)$/)) && method === 'GET') {
      const s = db.staff.find((x) => x.id === m![1])
      if (!s) return route.fulfill(json(404, { error: { code: 'staff_not_found', message: 'x', details: {} } }))
      return route.fulfill(
        json(200, { ...s, assignments: db.assignments.filter((a) => a.staff_id === s.id), class_teacher_of: [] }),
      )
    }
    return route.fallback()
  })
  return db
}

/**
 * A small attendance API for the WEB 5 flow: Class 6 · A with three students,
 * a register per day (PUT saves it) and the daily report. "Today" is
 * 10 Mar 2026; call page.clock.setFixedTime to match. Call after mockAuthApi.
 */
export async function mockAttendanceApi(page: Page) {
  const now = '2026-01-01T00:00:00Z'
  const today = '2026-03-10'
  const year = {
    id: 'y-2026',
    name: '2026',
    start_date: '2026-01-01',
    end_date: '2026-12-31',
    is_active: true,
    created_at: now,
    updated_at: now,
  }
  const section = { id: 's-6a', class_id: 'c-6', name: 'A', capacity: null, created_at: now, updated_at: now }
  const klass = { id: 'c-6', name: 'Class 6', numeric_level: 6, sections: [section], created_at: now, updated_at: now }
  const students = ['Rafiq Islam', 'Ayesha Siddika', 'Tanvir Ahmed'].map((name, i) => ({
    enrollment_id: `e-${i + 1}`,
    student_id: `st-${i + 1}`,
    student_code: `2026000${i + 1}`,
    full_name: name,
    full_name_bn: '',
    roll: i + 1,
  }))
  type Rec = { status: string; remarks: string }
  const db = { days: new Map<string, Map<string, Rec>>(), puts: [] as unknown[] }
  const json = (status: number, body: unknown) => ({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  })
  const page1 = <T>(data: T[]) => ({ data, meta: { page: 1, page_size: 100, total: data.length, total_pages: 1 } })
  const counts = (statuses: string[]) => {
    const c = { present: 0, absent: 0, late: 0, leave: 0, marked: statuses.length, percentage: null as number | null }
    for (const s of statuses) c[s as 'present']++
    const base = c.marked - c.leave
    c.percentage = base > 0 ? Math.round(((c.present + c.late) / base) * 10000) / 100 : null
    return c
  }
  const register = (date: string) => {
    const day = db.days.get(date) ?? new Map<string, Rec>()
    const entries = students.map((s) => ({
      ...s,
      status: day.get(s.enrollment_id)?.status ?? null,
      remarks: day.get(s.enrollment_id)?.remarks ?? '',
    }))
    const marked = entries.flatMap((e) => (e.status ? [e.status] : []))
    return {
      date,
      academic_year_id: year.id,
      class_id: klass.id,
      class_name: klass.name,
      section_id: section.id,
      section_name: section.name,
      editable: true,
      summary: counts(marked),
      unmarked: entries.length - marked.length,
      entries,
    }
  }

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname
    const method = req.method()
    if (path === '/api/v1/academic-years') return route.fulfill(json(200, page1([year])))
    if (path === '/api/v1/classes') return route.fulfill(json(200, page1([klass])))
    if (path === '/api/v1/attendance/sections/s-6a' && method === 'GET')
      return route.fulfill(json(200, register(url.searchParams.get('date') ?? today)))
    if (path === '/api/v1/attendance/sections/s-6a' && method === 'PUT') {
      const b = req.postDataJSON() as {
        date: string
        records: { enrollment_id: string; status: string; remarks?: string }[]
      }
      db.puts.push(b)
      db.days.set(
        b.date,
        new Map(b.records.map((r) => [r.enrollment_id, { status: r.status, remarks: r.remarks ?? '' }])),
      )
      return route.fulfill(json(200, register(b.date)))
    }
    if (path === '/api/v1/attendance/reports/daily') {
      const r = register(url.searchParams.get('date') ?? today)
      const marked = r.entries.flatMap((e) => (e.status ? [e.status] : []))
      const row = {
        class_id: klass.id,
        class_name: klass.name,
        section_id: section.id,
        section_name: section.name,
        enrolled: 3,
        unmarked: r.unmarked,
        ...counts(marked),
      }
      return route.fulfill(json(200, { date: r.date, data: [row], total: counts(marked) }))
    }
    return route.fallback()
  })
  return db
}

/**
 * Exams for the marks-entry flow: one draft exam of Class 6 with Bangla
 * (CQ 70 / MCQ 30) and English (CQ 100), two students in section A. Marks
 * PUTs are recorded; publishing answers with fixed results (the real GPA
 * engine is in the Go API, never here).
 */
export async function mockExamsApi(page: Page) {
  const now = '2026-01-01T00:00:00Z'
  const year = {
    id: 'y-2026',
    name: '2026',
    start_date: '2026-01-01',
    end_date: '2026-12-31',
    is_active: true,
    created_at: now,
    updated_at: now,
  }
  const section = { id: 's-6a', class_id: 'c-6', name: 'A', capacity: null, created_at: now, updated_at: now }
  const klass = { id: 'c-6', name: 'Class 6', numeric_level: 6, sections: [section], created_at: now, updated_at: now }
  const scheme = (cq: [number, number], mcq: [number, number]) => ({
    cq_full_marks: cq[0],
    cq_pass_marks: cq[1],
    mcq_full_marks: mcq[0],
    mcq_pass_marks: mcq[1],
    practical_full_marks: 0,
    practical_pass_marks: 0,
    total_full_marks: cq[0] + mcq[0],
  })
  const subjects = [
    {
      id: '00000000-0000-4000-8000-000000000101',
      subject_id: 'sub-101',
      code: '101',
      name: 'Bangla 1st Paper',
      name_bn: '',
      exam_date: null,
      is_optional: false,
      ...scheme([70, 23], [30, 10]),
    },
    {
      id: '00000000-0000-4000-8000-000000000107',
      subject_id: 'sub-107',
      code: '107',
      name: 'English 1st Paper',
      name_bn: '',
      exam_date: null,
      is_optional: false,
      ...scheme([100, 33], [0, 0]),
    },
  ]
  const exam = {
    id: 'ex-1',
    academic_year_id: year.id,
    class_id: klass.id,
    class_name: klass.name,
    name: 'Half Yearly',
    start_date: '2026-06-01',
    end_date: '2026-06-15',
    status: 'draft' as 'draft' | 'published',
    published_at: null as string | null,
    subjects,
    created_at: now,
    updated_at: now,
  }
  const students = ['Rafiq Islam', 'Ayesha Siddika'].map((name, i) => ({
    enrollment_id: `e-${i + 1}`,
    student_code: `2026000${i + 1}`,
    full_name: name,
    full_name_bn: '',
    roll: i + 1,
  }))
  type Row = {
    enrollment_id: string
    cq: number | null
    mcq: number | null
    practical: number | null
    is_absent: boolean
  }
  const db = { marks: new Map<string, Row>(), puts: [] as { subject: string; rows: Row[] }[] }
  const json = (status: number, body: unknown) => ({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  })
  const page1 = <T>(data: T[]) => ({ data, meta: { page: 1, page_size: 100, total: data.length, total_pages: 1 } })
  const grid = (subjectId: string) => ({
    exam_id: exam.id,
    exam_status: exam.status,
    subject: subjects.find((s) => s.id === subjectId),
    section_id: section.id,
    section_name: section.name,
    editable: exam.status === 'draft',
    rows: students.map((st) => {
      const m = db.marks.get(`${subjectId}:${st.enrollment_id}`)
      return {
        ...st,
        cq: m?.cq ?? null,
        mcq: m?.mcq ?? null,
        practical: null,
        is_absent: m?.is_absent ?? false,
        entered: !!m,
      }
    }),
  })

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname
    const method = req.method()
    if (path === '/api/v1/academic-years') return route.fulfill(json(200, page1([year])))
    if (path === '/api/v1/classes') return route.fulfill(json(200, page1([klass])))
    if (path === '/api/v1/exams/ex-1' && method === 'GET') return route.fulfill(json(200, exam))
    if (path === '/api/v1/exams/ex-1/marks' && method === 'GET')
      return route.fulfill(json(200, grid(url.searchParams.get('exam_subject_id')!)))
    if (path === '/api/v1/exams/ex-1/marks' && method === 'PUT') {
      const b = req.postDataJSON() as { exam_subject_id: string; rows: Row[] }
      db.puts.push({ subject: b.exam_subject_id, rows: b.rows })
      for (const r of b.rows) db.marks.set(`${b.exam_subject_id}:${r.enrollment_id}`, r)
      return route.fulfill(json(200, grid(b.exam_subject_id)))
    }
    if (path === '/api/v1/exams/ex-1/publish') {
      exam.status = 'published'
      exam.published_at = '2026-06-20T10:00:00Z'
      return route.fulfill(json(200, { exam, students: 2, passed: 1, failed: 1 }))
    }
    if (path === '/api/v1/exams/ex-1/results') {
      const row = (i: number, total: number, gpa: string, letter: string, passed: boolean, pos: number) => ({
        ...students[i]!,
        total_marks: total,
        full_marks: 200,
        gpa,
        letter_grade: letter,
        passed,
        failed_subjects: passed ? 0 : 1,
        merit_position: pos,
      })
      return route.fulfill(
        json(200, {
          exam_id: exam.id,
          exam_name: exam.name,
          section_id: section.id,
          section_name: section.name,
          passed: 1,
          failed: 1,
          golden_a_plus: 0,
          data: [row(0, 165, '4.25', 'A', true, 1), row(1, 68, '0.00', 'F', false, 2)],
        }),
      )
    }
    return route.fallback()
  })
  return db
}

/**
 * Fees at the counter: one student (Ayesha, Class 6 A) with a partly paid
 * February invoice and an unpaid March one. Payments are recorded and issue
 * receipts; the receipt PDF is a stub with the API's filename.
 */
export async function mockFeesApi(page: Page) {
  const enrollmentId = '00000000-0000-4000-8000-00000000e002'
  const student = {
    enrollment_id: enrollmentId,
    student_code: '20260002',
    full_name: 'Ayesha Siddika',
    full_name_bn: '',
    class_name: 'Class 6',
    section_name: 'A',
    roll: 2,
  }
  const invoice = (n: number, month: string, total: number, paid: number) => ({
    id: `00000000-0000-4000-8000-00000000f00${n}`,
    invoice_no: `INV-${month.replace('-', '')}-000${n}`,
    student,
    class_id: 'c-6',
    section_id: 's-6a',
    month,
    issue_date: `${month}-01`,
    due_date: `${month}-10`,
    total_poisha: total,
    discount_poisha: 0,
    paid_poisha: paid,
    due_poisha: total - paid,
    status: paid === 0 ? 'unpaid' : paid === total ? 'paid' : 'partial',
    items: [{ fee_head_id: 'h-1', description: `Tuition Fee (${month})`, amount_poisha: total }],
    payments: [] as unknown[],
    created_at: '2026-02-01T04:00:00Z',
  })
  const invoices = [invoice(1, '2026-02', 420000, 210000), invoice(2, '2026-03', 120000, 0)]
  const db = { payments: [] as Record<string, unknown>[], posts: [] as unknown[] }
  const json = (status: number, body: unknown) => ({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  })
  const recount = (inv: (typeof invoices)[number]) => {
    inv.due_poisha = inv.total_poisha - inv.paid_poisha
    inv.status = inv.due_poisha === 0 ? 'paid' : inv.paid_poisha > 0 ? 'partial' : 'unpaid'
  }
  const sum = (k: 'total_poisha' | 'paid_poisha' | 'due_poisha') => invoices.reduce((s, i) => s + i[k], 0)

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const method = req.method()
    if (path === '/api/v1/students' && method === 'GET') {
      const row = {
        id: 'st-2',
        student_code: student.student_code,
        full_name: student.full_name,
        full_name_bn: '',
        status: 'active',
        enrollment: { id: enrollmentId, class_name: 'Class 6', section_name: 'A', roll: 2 },
      }
      return route.fulfill(json(200, { data: [row], meta: { page: 1, page_size: 10, total: 1, total_pages: 1 } }))
    }
    if (path === `/api/v1/fees/statements/${enrollmentId}`)
      return route.fulfill(
        json(200, {
          student,
          billed_poisha: sum('total_poisha'),
          discount_poisha: 0,
          paid_poisha: sum('paid_poisha'),
          due_poisha: sum('due_poisha'),
          invoices: invoices.map((i) => ({ ...i, items: [], payments: [] })),
        }),
      )
    const inv = invoices.find((i) => path === `/api/v1/invoices/${i.id}`)
    if (inv) return route.fulfill(json(200, inv))
    if (path === '/api/v1/payments' && method === 'POST') {
      const b = req.postDataJSON() as { invoice_id: string; amount_poisha: number; method: string }
      db.posts.push(b)
      const target = invoices.find((i) => i.id === b.invoice_id)!
      const p = {
        id: `00000000-0000-4000-8000-0000000000${String(db.payments.length + 1).padStart(2, '0')}`,
        receipt_no: `RCP-2026-00000${db.payments.length + 2}`,
        invoice_id: target.id,
        invoice_no: target.invoice_no,
        student,
        amount_poisha: b.amount_poisha,
        method: b.method,
        reference: '',
        notes: '',
        paid_at: '2026-03-10T05:00:00Z',
        received_by: null,
      }
      db.payments.push(p)
      target.paid_poisha += b.amount_poisha
      target.payments.push(p)
      recount(target)
      return route.fulfill(json(201, p))
    }
    const pay = db.payments.find((p) => path.startsWith(`/api/v1/payments/${String(p.id)}`))
    if (pay && path.endsWith('/receipt.pdf'))
      return route.fulfill({
        status: 200,
        contentType: 'application/pdf',
        headers: { 'Content-Disposition': `attachment; filename=receipt-${String(pay.receipt_no)}.pdf` },
        body: '%PDF-1.4',
      })
    if (pay) return route.fulfill(json(200, pay))
    return route.fallback()
  })
  return db
}

/**
 * The admin dashboard and the notice board / notice CRUD for the MVP walk.
 * Numbers are fixed (the API computes them); notices are kept in memory.
 */
export async function mockDashboardAndNoticesApi(page: Page) {
  const json = (status: number, body: unknown) => ({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  })
  const db = { notices: [] as Record<string, unknown>[], posts: [] as unknown[] }
  const zero = { invoices: 0, total_poisha: 0, discount_poisha: 0, paid_poisha: 0, due_poisha: 0 }
  const dashboard = () => ({
    date: '2026-03-10',
    active_students: 3,
    active_staff: 6,
    teachers: 3,
    other_staff: 3,
    classes: 1,
    sections: 1,
    subjects: 2,
    attendance_today: {
      sections: 1,
      sections_marked: 0,
      enrolled: 3,
      counts: { present: 0, absent: 0, late: 0, leave: 0 },
      unmarked: 3,
      percentage: null,
    },
    fees: {
      month: '2026-03',
      this_month: zero,
      outstanding: { ...zero, invoices: 2, total_poisha: 540000, paid_poisha: 210000, due_poisha: 330000 },
      collected_today: { count: 0, amount_poisha: 0, by_method: {} },
      collected_month: { count: 0, amount_poisha: 0, by_method: {} },
      recent_payments: [],
    },
    fees_period: { from: '2026-03-01', to: '2026-03-10', count: 0, amount_poisha: 0, by_method: {} },
    exams: { draft: 1, published: 0 },
    notices: db.notices.slice(0, 5),
    upcoming_events: [],
    recent_activity: [],
  })
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const method = req.method()
    if (path === '/api/v1/dashboard/admin') return route.fulfill(json(200, dashboard()))
    if (path === '/api/v1/notices' && method === 'GET')
      return route.fulfill(
        json(200, { data: db.notices, meta: { page: 1, page_size: 20, total: db.notices.length, total_pages: 1 } }),
      )
    if (path === '/api/v1/notices' && method === 'POST') {
      const b = req.postDataJSON() as { title: string; body: string; audience_roles: string[]; is_pinned: boolean }
      db.posts.push(b)
      const n = {
        id: `00000000-0000-4000-8000-0000000a000${db.notices.length + 1}`,
        title: b.title,
        body: b.body,
        audience_roles: b.audience_roles,
        class_id: null,
        class_name: '',
        section_id: null,
        section_name: '',
        publish_at: '2026-03-10T06:00:00Z',
        expires_at: null,
        is_pinned: b.is_pinned,
        state: 'active',
        created_by: null,
        attachments: [],
        created_at: '2026-03-10T06:00:00Z',
        updated_at: '2026-03-10T06:00:00Z',
      }
      db.notices.unshift(n)
      return route.fulfill(json(201, n))
    }
    const n = db.notices.find((x) => path === `/api/v1/notices/${String(x.id)}`)
    if (n) return route.fulfill(json(200, n))
    return route.fallback()
  })
  return db
}

/**
 * A section routine to drag classes around in: Class 6 A and B, two periods
 * and a tiffin, Karim teaching Mathematics in 6A (Sunday 1st) and 6B (Sunday
 * 2nd). Moves are checked for teacher / section clashes like the API does.
 */
export async function mockTimetableApi(page: Page) {
  const now = '2026-01-01T00:00:00Z'
  const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
  const secA = { id: u(1), class_id: 'c-6', name: 'A', capacity: null, created_at: now, updated_at: now }
  const secB = { id: u(2), class_id: 'c-6', name: 'B', capacity: null, created_at: now, updated_at: now }
  const klass = {
    id: 'c-6',
    name: 'Class 6',
    numeric_level: 6,
    sections: [secA, secB],
    created_at: now,
    updated_at: now,
  }
  const year = {
    id: 'y-2026',
    name: '2026',
    start_date: '2026-01-01',
    end_date: '2026-12-31',
    is_active: true,
    created_at: now,
    updated_at: now,
  }
  const periods = [
    {
      id: u(11),
      name: '1st period',
      start_time: '08:00',
      end_time: '08:45',
      is_break: false,
      created_at: now,
      updated_at: now,
    },
    {
      id: u(12),
      name: '2nd period',
      start_time: '08:45',
      end_time: '09:30',
      is_break: false,
      created_at: now,
      updated_at: now,
    },
    {
      id: u(13),
      name: 'Tiffin',
      start_time: '09:30',
      end_time: '10:00',
      is_break: true,
      created_at: now,
      updated_at: now,
    },
  ]
  const entry = (id: number, day: string, p: (typeof periods)[number], sec: typeof secA) => ({
    id: u(id),
    academic_year_id: year.id,
    day,
    period_id: p.id,
    period_name: p.name,
    start_time: p.start_time,
    end_time: p.end_time,
    class_id: klass.id,
    class_name: klass.name,
    section_id: sec.id,
    section_name: sec.name,
    subject_id: 'sub-109',
    subject_code: '109',
    subject_name: 'Mathematics',
    staff_id: 'st-karim',
    staff_name: 'Karim Hossain',
    room_id: null as string | null,
    room_name: '',
  })
  const db = {
    entries: [entry(21, 'sun', periods[0]!, secA), entry(22, 'sun', periods[1]!, secB)],
    puts: [] as unknown[],
  }
  const json = (status: number, body: unknown) => ({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  })
  const page1 = <T>(data: T[]) => ({ data, meta: { page: 1, page_size: 100, total: data.length, total_pages: 1 } })
  const dayName: Record<string, string> = {
    sat: 'Saturday',
    sun: 'Sunday',
    mon: 'Monday',
    tue: 'Tuesday',
    wed: 'Wednesday',
    thu: 'Thursday',
  }

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname
    const method = req.method()
    if (path === '/api/v1/academic-years') return route.fulfill(json(200, page1([year])))
    if (path === '/api/v1/classes') return route.fulfill(json(200, page1([klass])))
    if (path === '/api/v1/staff/me')
      return route.fulfill(json(404, { error: { code: 'not_staff', message: 'not staff', details: {} } }))
    if (path === '/api/v1/staff') return route.fulfill(json(200, page1([])))
    if (path === '/api/v1/rooms') return route.fulfill(json(200, { data: [] }))
    if (path === '/api/v1/timetable') {
      const sec = [secA, secB].find((x) => x.id === url.searchParams.get('section_id')) ?? secA
      return route.fulfill(
        json(200, {
          academic_year_id: year.id,
          kind: 'section',
          id: sec.id,
          name: `Class 6 · ${sec.name}`,
          days: ['sat', 'sun', 'mon', 'tue', 'wed', 'thu'],
          periods,
          entries: db.entries.filter((e) => e.section_id === sec.id),
        }),
      )
    }
    const target = db.entries.find((e) => path === `/api/v1/timetable/entries/${e.id}`)
    if (target && method === 'PUT') {
      const b = req.postDataJSON() as { day: string; period_id: string }
      db.puts.push(b)
      const busy = db.entries.find(
        (e) => e.id !== target.id && e.day === b.day && e.period_id === b.period_id && e.staff_id === target.staff_id,
      )
      if (busy) {
        const message = `Karim Hossain already teaches Class 6 · ${busy.section_name} (Mathematics) on ${dayName[busy.day]}, ${busy.period_name}`
        return route.fulfill(
          json(409, {
            error: {
              code: 'timetable_clash',
              message,
              details: { conflicts: [{ kind: 'teacher', message, entry: busy }] },
            },
          }),
        )
      }
      const p = periods.find((x) => x.id === b.period_id)!
      Object.assign(target, {
        day: b.day,
        period_id: p.id,
        period_name: p.name,
        start_time: p.start_time,
        end_time: p.end_time,
      })
      return route.fulfill(json(200, target))
    }
    return route.fallback()
  })
  return { db, secA }
}

type EventRow = {
  id: string
  title: string
  description: string
  category: string
  start_date: string
  end_date: string
  all_day: boolean
  start_time: string | null
  end_time: string | null
  location: string
  audience_roles: string[]
  created_by: string | null
  created_at: string
  updated_at: string
}

/**
 * An in-memory events API for the Admin A1 calendar flow: list by range,
 * create and delete. Call after mockAuthApi; other paths fall through.
 */
export async function mockEventsApi(page: Page) {
  let n = 0
  const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
  const now = '2026-03-01T04:00:00Z'
  const json = (status: number, body: unknown) => ({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  })
  const row = (b: Partial<EventRow> & { title: string; start_date: string }): EventRow => ({
    id: id(),
    description: '',
    category: 'other',
    end_date: b.start_date,
    all_day: true,
    start_time: null,
    end_time: null,
    location: '',
    audience_roles: [],
    created_by: null,
    created_at: now,
    updated_at: now,
    ...b,
  })
  const db = {
    events: [row({ title: 'Independence Day', category: 'holiday', start_date: '2026-03-26' })],
    posts: [] as unknown[],
  }

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname
    const method = req.method()
    if (path === '/api/v1/events' && method === 'GET') {
      const from = url.searchParams.get('from') ?? ''
      const to = url.searchParams.get('to') ?? ''
      const data = db.events
        .filter((e) => e.start_date <= to && e.end_date >= from)
        .sort((a, b) => a.start_date.localeCompare(b.start_date))
      return route.fulfill(json(200, { data }))
    }
    if (path === '/api/v1/events' && method === 'POST') {
      const b = req.postDataJSON() as Record<string, string | string[] | null>
      db.posts.push(b)
      const timed = !!b.start_time && !!b.end_time
      const e = row({
        title: b.title as string,
        description: b.description as string,
        category: b.category as string,
        start_date: b.start_date as string,
        end_date: (b.end_date as string | null) || (b.start_date as string),
        all_day: !timed,
        start_time: timed ? (b.start_time as string) : null,
        end_time: timed ? (b.end_time as string) : null,
        location: b.location as string,
        audience_roles: b.audience_roles as string[],
      })
      db.events.push(e)
      return route.fulfill(json(201, e))
    }
    const target = db.events.find((e) => path === `/api/v1/events/${e.id}`)
    if (target && method === 'DELETE') {
      db.events.splice(db.events.indexOf(target), 1)
      return route.fulfill({ status: 204 })
    }
    return route.fallback()
  })
  return { db }
}

/**
 * The Teacher panel T1 API for one teacher: the teacher dashboard and the
 * self-service profile (GET/PUT /staff/me, PUT/DELETE /staff/me/photo,
 * GET /staff/{id}/photo). Call it after mockAuthApi.
 */
export async function mockTeacherApi(page: Page) {
  const json = (status: number, body: unknown) => ({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  })
  const now = '2026-01-01T00:00:00Z'
  const year = '00000000-0000-4000-8000-0000000000a1'
  const sec = { a: '00000000-0000-4000-8000-0000000000c1', b: '00000000-0000-4000-8000-0000000000c2' }
  const klass = '00000000-0000-4000-8000-0000000000b6'
  const math = '00000000-0000-4000-8000-0000000000d9'
  const staff = {
    id: '00000000-0000-4000-8000-0000000000e1',
    user_id: 'u1',
    has_login: true,
    employee_code: 'T-001',
    full_name: 'Karim Hossain',
    full_name_bn: 'করিম হোসেন',
    staff_type: 'teacher',
    designation: 'Assistant Teacher',
    gender: 'male',
    phone: '01711000000',
    email: 'karim@dms.edu.bd',
    date_of_birth: null,
    joining_date: '2020-01-01',
    nid: '',
    qualification: 'B.Sc.',
    address: '',
    status: 'active',
    has_photo: false,
    created_at: now,
    updated_at: now,
  }
  const assignment = {
    id: 'as1',
    staff_id: staff.id,
    staff_name: staff.full_name,
    academic_year_id: year,
    class_id: klass,
    class_name: 'Class 6',
    section_id: sec.a,
    section_name: 'A',
    subject_id: math,
    subject_code: '109',
    subject_name: 'Mathematics',
  }
  const classTeacher = {
    id: 'ct1',
    staff_id: staff.id,
    staff_name: staff.full_name,
    academic_year_id: year,
    class_id: klass,
    class_name: 'Class 6',
    section_id: sec.b,
    section_name: 'B',
  }
  const entry = (id: string, start: string, end: string) => ({
    id,
    academic_year_id: year,
    day: 'tue',
    period_id: `p-${id}`,
    period_name: start,
    start_time: start,
    end_time: end,
    class_id: klass,
    class_name: 'Class 6',
    section_id: sec.a,
    section_name: 'A',
    subject_id: math,
    subject_code: '109',
    subject_name: 'Mathematics',
    staff_id: staff.id,
    staff_name: staff.full_name,
    room_id: null,
    room_name: 'Room 101',
  })
  const first = entry('t1', '08:00', '08:45')
  const second = entry('t2', '13:00', '13:45')
  const counts = { present: 0, absent: 0, late: 0, leave: 0 }
  const db = { staff, puts: [] as unknown[], photo: null as Buffer | null }
  const profile = () => ({ ...db.staff, assignments: [assignment], class_teacher_of: [classTeacher] })
  const dashboard = () => ({
    date: '2026-03-10',
    staff: {
      id: staff.id,
      employee_code: staff.employee_code,
      full_name: staff.full_name,
      designation: staff.designation,
      has_photo: db.staff.has_photo,
    },
    sections: [
      {
        class_id: klass,
        class_name: 'Class 6',
        section_id: sec.a,
        section_name: 'A',
        class_teacher: false,
        enrolled: 32,
        attendance_marked: false,
        counts,
      },
      {
        class_id: klass,
        class_name: 'Class 6',
        section_id: sec.b,
        section_name: 'B',
        class_teacher: true,
        enrolled: 28,
        attendance_marked: false,
        counts,
      },
    ],
    subjects: [assignment],
    draft_exams: [],
    notices: [],
    upcoming_events: [],
    today_classes: [first, second],
    next_class: { date: '2026-03-10', entry: second },
    upcoming_exams: [],
    pending_marks: [],
    attendance_month: [],
  })

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const method = req.method()
    if (path === '/api/v1/dashboard/teacher') return route.fulfill(json(200, dashboard()))
    if (path === '/api/v1/staff/me' && method === 'GET') return route.fulfill(json(200, profile()))
    if (path === '/api/v1/staff/me' && method === 'PUT') {
      const b = req.postDataJSON() as Record<string, string>
      db.puts.push(b)
      Object.assign(db.staff, b)
      return route.fulfill(json(200, profile()))
    }
    if (path === '/api/v1/staff/me/photo' && method === 'PUT') {
      db.photo = req.postDataBuffer()
      db.staff.has_photo = true
      return route.fulfill(json(200, db.staff))
    }
    if (path === '/api/v1/staff/me/photo' && method === 'DELETE') {
      db.photo = null
      db.staff.has_photo = false
      return route.fulfill(json(200, db.staff))
    }
    if (path === `/api/v1/staff/${staff.id}/photo`)
      return db.photo
        ? route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1PX })
        : route.fulfill(json(404, { error: { code: 'photo_not_found', message: 'no photo', details: {} } }))
    return route.fallback()
  })
  return { db, sec }
}

/** A valid 1×1 PNG (so the browser can draw an uploaded "photo"). */
export const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

/**
 * Every test fails if the page logs an uncaught error or a console.error
 * (e.g. a React warning). Chrome's own "Failed to load resource" lines for
 * expected 401/422 answers are not app errors and are ignored.
 */
export const test = base.extend<{ noConsoleErrors: void }>({
  noConsoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('console', (m) => {
        if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text())
      })
      await use()
      expect(errors).toEqual([])
    },
    { auto: true },
  ],
})

export { expect }

/**
 * Parents panel API for e2e: guardian Jamal with Rafiq (6-A, has a photo)
 * and Sumaiya (9-A). Any other child id gets 404 like the real API.
 */
export async function mockParentApi(page: Page) {
  const json = (status: number, body: unknown) => ({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  })
  const year = '00000000-0000-4000-8000-0000000000a1'
  const ids = { rafiq: '00000000-0000-4000-8000-0000000000f1', sumaiya: '00000000-0000-4000-8000-0000000000f2' }
  const enrollment = (n: number, cls: string, roll: number) => ({
    id: `00000000-0000-4000-8000-00000000010${n}`,
    academic_year_id: year,
    academic_year_name: '2026',
    class_id: `00000000-0000-4000-8000-00000000020${n}`,
    class_name: cls,
    section_id: `00000000-0000-4000-8000-00000000030${n}`,
    section_name: 'A',
    roll,
  })
  const e = { [ids.rafiq]: enrollment(1, 'Class 6', 1), [ids.sumaiya]: enrollment(2, 'Class 9', 3) }
  const kid = (id: string, code: string, name: string, photo: boolean) => ({
    id,
    student_code: code,
    full_name: name,
    full_name_bn: '',
    has_photo: photo,
    status: 'active',
    relation: 'father',
    is_primary: true,
    enrollment: e[id],
  })
  const children = [
    kid(ids.rafiq, '20260001', 'Rafiq Islam', true),
    kid(ids.sumaiya, '20260006', 'Sumaiya Islam', false),
  ]
  const guardian = {
    id: '00000000-0000-4000-8000-0000000000e9',
    full_name: 'Jamal Islam',
    full_name_bn: '',
    phone: '01711000101',
    email: 'parent@dms.edu.bd',
    occupation: 'Businessman',
    address: 'Mirpur 10, Dhaka',
  }
  const period = {
    id: '00000000-0000-4000-8000-000000000401',
    name: '3rd period',
    start_time: '11:30',
    end_time: '12:15',
    is_break: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }
  const entry = (id: string, subject: string) => ({
    id: `00000000-0000-4000-8000-0000000005${id === ids.rafiq ? '01' : '02'}`,
    academic_year_id: year,
    day: 'sun',
    period_id: period.id,
    period_name: period.name,
    start_time: period.start_time,
    end_time: period.end_time,
    class_id: e[id]!.class_id,
    class_name: e[id]!.class_name,
    section_id: e[id]!.section_id,
    section_name: 'A',
    subject_id: '00000000-0000-4000-8000-000000000601',
    subject_code: '109',
    subject_name: subject,
    staff_id: '00000000-0000-4000-8000-0000000000e1',
    staff_name: 'Karim Hossain',
    room_id: null,
    room_name: '',
  })
  const subjectOf = (id: string) => (id === ids.rafiq ? 'Mathematics' : 'Physics')
  const counts = (present: number, absent: number, pct: number) => ({
    present,
    absent,
    late: 0,
    leave: 0,
    marked: present + absent,
    percentage: pct,
  })
  const dashboard = (id: string) => {
    const c = children.find((k) => k.id === id)!
    return {
      date: '2026-03-15',
      student: { id, student_code: c.student_code, full_name: c.full_name, full_name_bn: '', has_photo: c.has_photo },
      enrollment: e[id],
      today_status: id === ids.rafiq ? 'present' : 'absent',
      attendance_month: {
        from: '2026-03-01',
        to: '2026-03-15',
        counts: id === ids.rafiq ? counts(11, 1, 91.67) : counts(9, 3, 75),
      },
      attendance_year: { from: '2026-01-01', to: '2026-03-15', counts: counts(50, 4, 92.59) },
      today_classes: [entry(id, subjectOf(id))],
      next_class: { date: '2026-03-15', entry: entry(id, subjectOf(id)) },
      notices: [],
      upcoming_events: [],
    }
  }
  const attendance = (id: string, month: string) => ({
    month,
    enrollment: e[id],
    days:
      month === '2026-03'
        ? [
            { date: '2026-03-01', status: 'present', remarks: '' },
            { date: '2026-03-02', status: 'absent', remarks: 'Fever' },
          ]
        : [],
    summary:
      month === '2026-03'
        ? { from: '2026-03-01', to: '2026-03-15', counts: counts(1, 1, 50) }
        : { from: null, to: null, counts: { ...counts(0, 0, 0), percentage: null } },
    year: { from: '2026-01-01', to: '2026-03-15', counts: counts(50, 4, 92.59) },
    academic_year_name: '2026',
  })
  const notFound = json(404, { error: { code: 'student_not_found', message: 'student not found', details: {} } })
  const mine = (id: string) => children.some((c) => c.id === id)

  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    const path = url.pathname
    if (path === '/api/v1/parent/me') return route.fulfill(json(200, { ...guardian, children }))
    if (path === '/api/v1/parent/dashboard') {
      const id = url.searchParams.get('student_id') ?? ids.rafiq
      if (!mine(id)) return route.fulfill(notFound)
      return route.fulfill(json(200, { date: '2026-03-15', guardian, children, student_id: id, child: dashboard(id) }))
    }
    let m = /^\/api\/v1\/parent\/children\/([^/]+)\/attendance$/.exec(path)
    if (m)
      return route.fulfill(
        mine(m[1]!) ? json(200, attendance(m[1]!, url.searchParams.get('month') ?? '2026-03')) : notFound,
      )
    m = /^\/api\/v1\/parent\/children\/([^/]+)\/routine$/.exec(path)
    if (m) {
      const id = m[1]!
      if (!mine(id)) return route.fulfill(notFound)
      return route.fulfill(
        json(200, {
          date: '2026-03-15',
          today: 'sun',
          name: `${e[id]!.class_name} · A`,
          enrollment: e[id],
          days: ['sat', 'sun', 'mon', 'tue', 'wed', 'thu'],
          periods: [period],
          entries: [entry(id, subjectOf(id))],
          today_classes: [entry(id, subjectOf(id))],
          next_class: { date: '2026-03-15', entry: entry(id, subjectOf(id)) },
        }),
      )
    }
    m = /^\/api\/v1\/students\/([^/]+)\/photo$/.exec(path)
    if (m)
      return route.fulfill(m[1] === ids.rafiq ? { status: 200, contentType: 'image/png', body: PNG_1PX } : notFound)
    return route.fallback()
  })
  return { ids }
}

/**
 * Emergency contacts API: the three national numbers and the school's own
 * list (starting with the office), with add / delete / reorder.
 */
export async function mockEmergencyApi(page: Page) {
  let n = 0
  const id = () => `00000000-0000-4000-8000-0000000e${String(++n).padStart(4, '0')}`
  const json = (status: number, body: unknown) => ({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  })
  const national = [
    {
      name: 'National Emergency Service (police, fire, ambulance)',
      name_bn: 'জাতীয় জরুরি সেবা (পুলিশ, ফায়ার সার্ভিস, অ্যাম্বুলেন্স)',
      phone: '999',
      category: 'emergency',
      notes: 'Free, 24 hours',
    },
    {
      name: 'Child Helpline',
      name_bn: 'চাইল্ড হেল্পলাইন',
      phone: '1098',
      category: 'helpline',
      notes: 'Free, 24 hours',
    },
    {
      name: 'Helpline for violence against women and children',
      name_bn: 'নারী ও শিশু নির্যাতন প্রতিরোধ হেল্পলাইন',
      phone: '109',
      category: 'helpline',
      notes: 'Free, 24 hours',
    },
  ]
  type Contact = {
    id: string
    name: string
    name_bn: string
    phone: string
    category: string
    notes: string
    sort_order: number
  }
  const row = (b: Partial<Contact> & { name: string; phone: string }, order: number) => ({
    id: id(),
    name_bn: '',
    category: 'other',
    notes: '',
    ...b,
    sort_order: order,
    created_at: '2026-03-01T04:00:00Z',
    updated_at: '2026-03-01T04:00:00Z',
  })
  const db = {
    school: [row({ name: 'School office', name_bn: 'স্কুল অফিস', phone: '+8801700000001', category: 'school' }, 0)],
    posts: [] as unknown[],
  }
  const renumber = () => db.school.forEach((c, i) => (c.sort_order = i))

  await page.route('**/api/v1/emergency-contacts**', async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const method = req.method()
    if (path === '/api/v1/emergency-contacts' && method === 'GET')
      return route.fulfill(json(200, { national, school: db.school }))
    if (path === '/api/v1/emergency-contacts' && method === 'POST') {
      const b = req.postDataJSON() as Contact
      db.posts.push(b)
      const c = row(b, db.school.length)
      db.school.push(c)
      return route.fulfill(json(201, c))
    }
    if (path === '/api/v1/emergency-contacts/order' && method === 'PUT') {
      const { ids } = req.postDataJSON() as { ids: string[] }
      db.school = ids.map((i) => db.school.find((c) => c.id === i)!)
      renumber()
      return route.fulfill(json(200, { data: db.school }))
    }
    const target = db.school.find((c) => path === `/api/v1/emergency-contacts/${c.id}`)
    if (target && method === 'DELETE') {
      db.school.splice(db.school.indexOf(target), 1)
      renumber()
      return route.fulfill({ status: 204 })
    }
    return route.fallback()
  })
  return { db }
}
