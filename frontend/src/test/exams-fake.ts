import { http, HttpResponse } from 'msw'

import type { components } from '@/lib/api/schema'

import { apiUrl, server } from './msw'
import { apiError } from './render-app'
import { fakeStudentsApi } from './students-fake'

type Exam = components['schemas']['Exam']
type ExamSubject = components['schemas']['ExamSubject']
type Part = 'cq' | 'mcq' | 'practical'
type Mark = { cq: number | null; mcq: number | null; practical: number | null; is_absent: boolean }
type Result = {
  enrollment_id: string
  section_id: string
  total_marks: number
  full_marks: number
  gpa: string
  letter_grade: string
  passed: boolean
  failed_subjects: number
  merit_position: number | null
  subjects: components['schemas']['Marksheet']['subjects']
}

const PARTS: Part[] = ['cq', 'mcq', 'practical']
let seq = 5000
const id = () => `01927d00-0000-7000-8000-${String(++seq).padStart(12, '0')}`
const now = '2026-05-20T04:00:00Z'

/**
 * In-memory exams API on top of the students fake (same JSON shapes and
 * error codes as openapi.yaml). Its "GPA" is a simple stand-in so tests can
 * check the UI shows the API's numbers; it is NOT the real grading rule.
 *
 * `role`: an admin (sections:all) can enter any subject; a teacher only the
 * [sectionId, subjectId] pairs in `db.teaches`.
 */
export function fakeExamsApi({ role = 'admin' }: { role?: 'admin' | 'teacher' } = {}) {
  const students = fakeStudentsApi()
  const { academics, six, year, db: sdb } = students
  const bangla = academics.addSubject('101', 'Bangla 1st Paper', {
    cq_full_marks: 70,
    cq_pass_marks: 23,
    mcq_full_marks: 30,
    mcq_pass_marks: 10,
  })
  const english = academics.addSubject('107', 'English 1st Paper')
  const math = academics.addSubject('109', 'Mathematics', {
    cq_full_marks: 70,
    cq_pass_marks: 23,
    mcq_full_marks: 30,
    mcq_pass_marks: 10,
  })
  academics.db.classSubjects.set(six.id, [
    { subject_id: bangla.id, is_optional: false },
    { subject_id: english.id, is_optional: false },
    { subject_id: math.id, is_optional: false },
  ])

  const db = {
    exams: [] as Exam[],
    /** `${examSubjectId}:${enrollmentId}` -> marks */
    marks: new Map<string, Mark>(),
    results: new Map<string, Result[]>(),
    calls: [] as string[],
    /** Teacher's [sectionId, subjectId] pairs (role teacher). */
    teaches: [] as [string, string][],
    /** Answer the next marks PUT with this instead. */
    failNextPut: null as null | (() => Response),
    pdfUnavailable: false,
  }
  const allowed = (sectionId: string) => (role === 'admin' ? true : db.teaches.some(([s]) => s === sectionId))
  const canTeach = (sectionId: string, subjectId: string) =>
    role === 'admin' || db.teaches.some(([s, sub]) => s === sectionId && sub === subjectId)
  const find = (examId: unknown) => db.exams.find((e) => e.id === examId)
  const roster = (sectionId: string) =>
    sdb.enrollments
      .filter((e) => e.section_id === sectionId && e.academic_year_id === year.id && e.status === 'active')
      .sort((a, b) => a.roll - b.roll)
  const student = (studentId: string) => sdb.students.find((s) => s.id === studentId)!
  const full = (s: ExamSubject, p: Part) => s[`${p}_full_marks`]
  const totalOf = (s: Omit<ExamSubject, 'total_full_marks'>) =>
    s.cq_full_marks + s.mcq_full_marks + s.practical_full_marks

  function addExam(classId: string, name: string, over: Partial<Exam> = {}) {
    const klass = academics.db.classes.find((c) => c.id === classId)!
    const subjects: ExamSubject[] = (academics.db.classSubjects.get(classId) ?? []).map((cs) => {
      const s = academics.db.subjects.find((x) => x.id === cs.subject_id)!
      return {
        id: id(),
        subject_id: s.id,
        code: s.code,
        name: s.name,
        name_bn: s.name_bn,
        exam_date: null,
        is_optional: cs.is_optional,
        cq_full_marks: s.cq_full_marks,
        cq_pass_marks: s.cq_pass_marks,
        mcq_full_marks: s.mcq_full_marks,
        mcq_pass_marks: s.mcq_pass_marks,
        practical_full_marks: s.practical_full_marks,
        practical_pass_marks: s.practical_pass_marks,
        total_full_marks: s.total_full_marks,
      }
    })
    const e: Exam = {
      id: id(),
      academic_year_id: year.id,
      class_id: classId,
      class_name: klass.name,
      name,
      start_date: null,
      end_date: null,
      status: 'draft',
      published_at: null,
      subjects,
      created_at: now,
      updated_at: now,
      ...over,
    }
    db.exams.push(e)
    return e
  }

  /** Test setup: marks of one subject, by roll. `'AB'` = absent. */
  function enter(exam: Exam, code: string, sectionId: string, byRoll: Record<number, [number?, number?] | 'AB'>) {
    const s = exam.subjects.find((x) => x.code === code)!
    for (const e of roster(sectionId)) {
      const v = byRoll[e.roll]
      if (v === undefined) continue
      db.marks.set(
        `${s.id}:${e.id}`,
        v === 'AB'
          ? { cq: null, mcq: null, practical: null, is_absent: true }
          : { cq: v[0] ?? null, mcq: s.mcq_full_marks > 0 ? (v[1] ?? null) : null, practical: null, is_absent: false },
      )
    }
  }

  function grid(exam: Exam, s: ExamSubject, sectionId: string) {
    const sec = six.sections.find((x) => x.id === sectionId) ?? { name: '?' }
    return {
      exam_id: exam.id,
      exam_status: exam.status,
      subject: s,
      section_id: sectionId,
      section_name: sec.name,
      editable: exam.status === 'draft' && canTeach(sectionId, s.subject_id),
      rows: roster(sectionId).map((e) => {
        const st = student(e.student_id)
        const m = db.marks.get(`${s.id}:${e.id}`)
        return {
          enrollment_id: e.id,
          student_code: st.student_code,
          full_name: st.full_name,
          full_name_bn: st.full_name_bn,
          roll: e.roll,
          cq: m?.cq ?? null,
          mcq: m?.mcq ?? null,
          practical: m?.practical ?? null,
          is_absent: m?.is_absent ?? false,
          entered: !!m,
        }
      }),
    }
  }

  /** The stand-in grading: pass every part's pass marks; GPA = 5 × total / full. */
  function publish(exam: Exam, allowMissing: boolean) {
    const missing: Record<string, number> = {}
    const all: Result[] = []
    for (const sec of academics.db.classes.find((c) => c.id === exam.class_id)!.sections) {
      for (const e of roster(sec.id)) {
        let total = 0
        let fullMarks = 0
        let failed = 0
        const subjects: Result['subjects'] = []
        for (const s of exam.subjects) {
          const m = db.marks.get(`${s.id}:${e.id}`)
          const complete = m && (m.is_absent || PARTS.every((p) => full(s, p) === 0 || m[p] !== null))
          if (!complete) missing[s.code] = (missing[s.code] ?? 0) + 1
          const absent = !complete || m.is_absent
          const failedParts = PARTS.filter((p) => full(s, p) > 0 && (absent || (m?.[p] ?? 0) < s[`${p}_pass_marks`]))
          const obtained = absent ? 0 : PARTS.reduce((sum, p) => sum + (m?.[p] ?? 0), 0)
          total += obtained
          fullMarks += s.total_full_marks
          if (failedParts.length > 0) failed++
          subjects.push({
            subject_id: s.subject_id,
            code: s.code,
            name: s.name,
            name_bn: s.name_bn,
            optional: s.is_optional,
            absent,
            cq: m?.cq ?? null,
            mcq: m?.mcq ?? null,
            practical: m?.practical ?? null,
            cq_full: s.cq_full_marks,
            mcq_full: s.mcq_full_marks,
            practical_full: s.practical_full_marks,
            obtained,
            full: s.total_full_marks,
            grade_point: failedParts.length ? '0.00' : '5.00',
            letter_grade: failedParts.length ? 'F' : 'A+',
            failed: failedParts.length > 0,
            failed_parts: failedParts,
          })
        }
        const passed = failed === 0
        all.push({
          enrollment_id: e.id,
          section_id: sec.id,
          total_marks: total,
          full_marks: fullMarks,
          gpa: passed ? ((5 * total) / fullMarks).toFixed(2) : '0.00',
          letter_grade: passed ? 'A' : 'F',
          passed,
          failed_subjects: failed,
          merit_position: null,
          subjects,
        })
      }
    }
    const missingTotal = Object.values(missing).reduce((a, b) => a + b, 0)
    if (missingTotal > 0 && !allowMissing)
      return apiError(409, 'marks_missing', { missing_total: missingTotal, missing_by_subject: missing })
    for (const sec of new Set(all.map((r) => r.section_id))) {
      const rows = all
        .filter((r) => r.section_id === sec)
        .sort(
          (a, b) =>
            Number(b.passed) - Number(a.passed) || Number(b.gpa) - Number(a.gpa) || b.total_marks - a.total_marks,
        )
      rows.forEach((r, i) => (r.merit_position = i + 1))
    }
    db.results.set(exam.id, all)
    exam.status = 'published'
    exam.published_at = '2026-06-20T10:00:00Z'
    const passed = all.filter((r) => r.passed).length
    return HttpResponse.json({ exam, students: all.length, passed, failed: all.length - passed })
  }

  function marksheet(exam: Exam, r: Result) {
    const e = sdb.enrollments.find((x) => x.id === r.enrollment_id)!
    const st = student(e.student_id)
    const { section_id: _s, ...rest } = r
    return {
      ...rest,
      exam_id: exam.id,
      exam_name: exam.name,
      student_code: st.student_code,
      full_name: st.full_name,
      full_name_bn: st.full_name_bn,
      roll: e.roll,
      class_name: e.class_name,
      section_name: e.section_name,
      section_size: db.results.get(exam.id)!.filter((x) => x.section_id === r.section_id).length,
    }
  }

  server.use(
    http.get(apiUrl('/api/v1/staff/me'), () => {
      if (role === 'admin') return apiError(404, 'not_staff')
      const place = (sectionId: string) => {
        const c = academics.db.classes.find((x) => x.sections.some((s) => s.id === sectionId))!
        return {
          class_id: c.id,
          class_name: c.name,
          section_id: sectionId,
          section_name: c.sections.find((s) => s.id === sectionId)!.name,
        }
      }
      return HttpResponse.json({
        id: 'me',
        full_name: 'Karim Hossain',
        assignments: db.teaches.map(([sec, sub]) => {
          const s = academics.db.subjects.find((x) => x.id === sub)!
          return {
            id: `a-${sec}-${sub}`,
            staff_id: 'me',
            staff_name: 'Karim Hossain',
            academic_year_id: year.id,
            ...place(sec),
            subject_id: s.id,
            subject_code: s.code,
            subject_name: s.name,
          }
        }),
        class_teacher_of: [],
      })
    }),

    http.get(apiUrl('/api/v1/exams'), ({ request }) => {
      const u = new URL(request.url)
      const classId = u.searchParams.get('class_id')
      const yearId = u.searchParams.get('academic_year_id') ?? year.id
      const data = db.exams
        .filter((e) => e.academic_year_id === yearId && (!classId || e.class_id === classId))
        .map((e) => ({ ...e, subjects: [] }))
      return HttpResponse.json({ data })
    }),
    http.post(apiUrl('/api/v1/exams'), async ({ request }) => {
      const b = (await request.json()) as {
        class_id: string
        name: string
        start_date?: string | null
        end_date?: string | null
      }
      db.calls.push(`POST exam ${JSON.stringify(b)}`)
      if (db.exams.some((e) => e.class_id === b.class_id && e.name === b.name))
        return apiError(409, 'duplicate', { name: 'is already used' })
      const e = addExam(b.class_id, b.name, { start_date: b.start_date ?? null, end_date: b.end_date ?? null })
      return HttpResponse.json(e, { status: 201 })
    }),
    http.get(apiUrl('/api/v1/exams/:id'), ({ params }) => {
      const e = find(params.id)
      return e ? HttpResponse.json(e) : apiError(404, 'exam_not_found')
    }),
    http.put(apiUrl('/api/v1/exams/:id'), async ({ request, params }) => {
      const e = find(params.id)
      if (!e) return apiError(404, 'exam_not_found')
      if (e.status !== 'draft') return apiError(409, 'exam_locked')
      const b = (await request.json()) as { name: string; start_date: string | null; end_date: string | null }
      db.calls.push(`PUT exam ${JSON.stringify(b)}`)
      Object.assign(e, b)
      return HttpResponse.json(e)
    }),
    http.delete(apiUrl('/api/v1/exams/:id'), ({ params }) => {
      const e = find(params.id)
      if (!e) return apiError(404, 'exam_not_found')
      if (e.subjects.some((s) => [...db.marks.keys()].some((k) => k.startsWith(`${s.id}:`))))
        return apiError(409, 'exam_has_marks')
      db.exams = db.exams.filter((x) => x !== e)
      db.calls.push('DELETE exam')
      return new HttpResponse(null, { status: 204 })
    }),
    http.put(apiUrl('/api/v1/exams/:id/subjects/:sid'), async ({ request, params }) => {
      const e = find(params.id)
      const s = e?.subjects.find((x) => x.id === params.sid)
      if (!e || !s) return apiError(404, 'exam_subject_not_found')
      if (e.status !== 'draft') return apiError(409, 'exam_locked')
      const b = (await request.json()) as Omit<
        ExamSubject,
        'id' | 'subject_id' | 'code' | 'name' | 'name_bn' | 'is_optional' | 'total_full_marks'
      >
      db.calls.push(`PUT subject ${s.code} ${JSON.stringify(b)}`)
      const schemeChanged = PARTS.some(
        (p) => b[`${p}_full_marks`] !== s[`${p}_full_marks`] || b[`${p}_pass_marks`] !== s[`${p}_pass_marks`],
      )
      if (schemeChanged && [...db.marks.keys()].some((k) => k.startsWith(`${s.id}:`)))
        return apiError(409, 'exam_has_marks')
      Object.assign(s, b)
      s.total_full_marks = totalOf(s)
      return HttpResponse.json(s)
    }),

    http.get(apiUrl('/api/v1/exams/:id/marks'), ({ request, params }) => {
      const e = find(params.id)
      const u = new URL(request.url)
      const s = e?.subjects.find((x) => x.id === u.searchParams.get('exam_subject_id'))
      const sectionId = u.searchParams.get('section_id')!
      if (!e || !s) return apiError(404, 'exam_subject_not_found')
      db.calls.push(`GET marks ${s.code}`)
      if (!allowed(sectionId)) return apiError(403, 'section_not_assigned')
      return HttpResponse.json(grid(e, s, sectionId))
    }),
    http.put(apiUrl('/api/v1/exams/:id/marks'), async ({ request, params }) => {
      const e = find(params.id)
      const b = (await request.json()) as {
        exam_subject_id: string
        section_id: string
        rows: ({ enrollment_id: string; is_absent?: boolean } & Partial<Record<Part, number | null>>)[]
      }
      const s = e?.subjects.find((x) => x.id === b.exam_subject_id)
      if (!e || !s) return apiError(404, 'exam_subject_not_found')
      db.calls.push(`PUT marks ${s.code} ${JSON.stringify(b.rows)}`)
      if (db.failNextPut) {
        const res = db.failNextPut()
        db.failNextPut = null
        return res
      }
      if (e.status !== 'draft') return apiError(409, 'exam_locked')
      if (!canTeach(b.section_id, s.subject_id)) return apiError(403, 'subject_not_assigned')
      for (const [i, r] of b.rows.entries())
        for (const p of PARTS) {
          const v = r[p]
          if (v === null || v === undefined) continue
          if (full(s, p) === 0)
            return apiError(422, 'validation_failed', { [`rows[${i}].${p}`]: `this subject has no ${p} part` })
          if (v < 0 || v > full(s, p))
            return apiError(422, 'validation_failed', { [`rows[${i}].${p}`]: `must be between 0 and ${full(s, p)}` })
        }
      for (const r of b.rows)
        db.marks.set(`${s.id}:${r.enrollment_id}`, {
          cq: r.cq ?? null,
          mcq: r.mcq ?? null,
          practical: r.practical ?? null,
          is_absent: r.is_absent ?? false,
        })
      return HttpResponse.json(grid(e, s, b.section_id))
    }),

    http.post(apiUrl('/api/v1/exams/:id/publish'), async ({ request, params }) => {
      const e = find(params.id)
      if (!e) return apiError(404, 'exam_not_found')
      if (e.status === 'published') return apiError(409, 'exam_already_published')
      const b = (await request.json().catch(() => ({}))) as { allow_missing?: boolean }
      db.calls.push(`POST publish ${JSON.stringify(b)}`)
      return publish(e, !!b.allow_missing)
    }),
    http.post(apiUrl('/api/v1/exams/:id/unlock'), async ({ request, params }) => {
      const e = find(params.id)
      if (!e) return apiError(404, 'exam_not_found')
      const b = (await request.json()) as { reason: string }
      db.calls.push(`POST unlock ${b.reason}`)
      if (e.status !== 'published') return apiError(409, 'exam_not_published')
      if (b.reason.trim().length < 5)
        return apiError(422, 'validation_failed', { reason: 'must be at least 5 characters' })
      e.status = 'draft'
      e.published_at = null
      db.results.delete(e.id)
      return HttpResponse.json(e)
    }),
    http.get(apiUrl('/api/v1/exams/:id/results'), ({ request, params }) => {
      const e = find(params.id)
      if (!e) return apiError(404, 'exam_not_found')
      if (e.status !== 'published') return apiError(409, 'exam_not_published')
      const sectionId = new URL(request.url).searchParams.get('section_id')!
      if (!allowed(sectionId)) return apiError(403, 'section_not_assigned')
      const rows = db.results
        .get(e.id)!
        .filter((r) => r.section_id === sectionId)
        .sort((a, b) => (a.merit_position ?? 0) - (b.merit_position ?? 0))
      const data = rows.map((r) => {
        const {
          subjects: _s,
          exam_name: _n,
          class_name: _c,
          section_name: _sn,
          section_size: _z,
          exam_id: _e,
          ...row
        } = marksheet(e, r)
        return row
      })
      const passed = rows.filter((r) => r.passed).length
      return HttpResponse.json({
        exam_id: e.id,
        exam_name: e.name,
        section_id: sectionId,
        section_name: six.sections.find((s) => s.id === sectionId)?.name ?? '?',
        passed,
        failed: rows.length - passed,
        golden_a_plus: rows.filter((r) => r.gpa === '5.00').length,
        data,
      })
    }),
    http.get(apiUrl('/api/v1/exams/:id/results/:enrollmentId'), ({ params }) => {
      const e = find(params.id)
      const r = db.results.get(String(params.id))?.find((x) => x.enrollment_id === params.enrollmentId)
      return e && r ? HttpResponse.json(marksheet(e, r)) : apiError(404, 'result_not_found')
    }),
    http.get(apiUrl('/api/v1/exams/:id/results/:enrollmentId/marksheet.pdf'), ({ params }) => {
      db.calls.push(`GET pdf ${String(params.enrollmentId)}`)
      if (db.pdfUnavailable) return apiError(503, 'pdf_unavailable')
      const e = find(params.id)!
      const r = db.results.get(e.id)?.find((x) => x.enrollment_id === params.enrollmentId)
      if (!r) return apiError(404, 'result_not_found')
      const code = marksheet(e, r).student_code
      return new HttpResponse('%PDF-1.4', {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename=marksheet-${e.name.toLowerCase().replace(/ /g, '-')}-${code}.pdf`,
        },
      })
    }),
    http.get(apiUrl('/api/v1/student-results/:enrollmentId'), ({ params }) => {
      const data = db.exams
        .filter((e) => e.status === 'published')
        .flatMap((e) => {
          const r = db.results.get(e.id)?.find((x) => x.enrollment_id === params.enrollmentId)
          return r
            ? [
                {
                  exam_id: e.id,
                  exam_name: e.name,
                  published_at: e.published_at,
                  total_marks: r.total_marks,
                  full_marks: r.full_marks,
                  gpa: r.gpa,
                  letter_grade: r.letter_grade,
                  passed: r.passed,
                  merit_position: r.merit_position,
                },
              ]
            : []
        })
      return HttpResponse.json({ data })
    }),
  )

  return { ...students, exams: db, addExam, enter, subjects: { bangla, english, math } }
}

export const EXAMS_ADMIN = [
  'exams:read',
  'exams:write',
  'marks:write',
  'exams:publish',
  'students:read',
  'academics:read',
  'sections:all',
]
export const EXAMS_TEACHER = ['exams:read', 'marks:write', 'students:read', 'academics:read']
