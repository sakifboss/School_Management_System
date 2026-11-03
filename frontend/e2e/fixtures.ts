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
