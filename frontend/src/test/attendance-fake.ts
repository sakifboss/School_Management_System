import { http, HttpResponse } from 'msw'

import { apiUrl, server } from './msw'
import { apiError } from './render-app'
import { fakeStudentsApi } from './students-fake'

type Status = 'present' | 'absent' | 'late' | 'leave'
type Counts = {
  present: number
  absent: number
  late: number
  leave: number
  marked: number
  percentage: number | null
}

/** (present + late) / (marked − leave) × 100, 2 decimals (test copy of the API's rule). */
function tally(statuses: Status[]): Counts {
  const c: Counts = { present: 0, absent: 0, late: 0, leave: 0, marked: statuses.length, percentage: null }
  for (const s of statuses) c[s]++
  const base = c.marked - c.leave
  c.percentage = base > 0 ? Math.round(((c.present + c.late) / base) * 10000) / 100 : null
  return c
}

/**
 * In-memory attendance API on top of the students fake (same JSON shapes and
 * error codes as openapi.yaml). `today` is the server's "today" in Dhaka;
 * `role` decides who may edit past days.
 */
export function fakeAttendanceApi({ today, role = 'admin' }: { today: string; role?: 'admin' | 'teacher' }) {
  const students = fakeStudentsApi()
  const { db: sdb, year } = students
  const db = {
    records: new Map<string, { status: Status; remarks: string }>(),
    calls: [] as string[],
    /** Answer the next PUT with this error instead (e.g. 500). */
    failNextPut: null as null | (() => Response),
    /** While set, PUTs wait for it (to look at the optimistic state). */
    hold: null as null | Promise<void>,
    /** Teacher's own sections for /staff/me: [sectionId, isClassTeacher]. */
    mySections: [] as [string, boolean][],
  }
  const allowed = (sectionId: string) => !sdb.allowedSections || sdb.allowedSections.includes(sectionId)
  const roster = (sectionId: string) =>
    sdb.enrollments
      .filter((e) => e.section_id === sectionId && e.academic_year_id === year.id && e.status === 'active')
      .sort((a, b) => a.roll - b.roll)
  const key = (enrollmentId: string, date: string) => `${enrollmentId}:${date}`
  const editable = (date: string) => date === today || role === 'admin'

  function register(sectionId: string, date: string) {
    const rows = roster(sectionId)
    const entries = rows.map((e) => {
      const st = sdb.students.find((s) => s.id === e.student_id)!
      const r = db.records.get(key(e.id, date))
      return {
        enrollment_id: e.id,
        student_id: st.id,
        student_code: st.student_code,
        full_name: st.full_name,
        full_name_bn: st.full_name_bn,
        roll: e.roll,
        status: r?.status ?? null,
        remarks: r?.remarks ?? '',
      }
    })
    const marked = entries.flatMap((e) => (e.status ? [e.status] : []))
    const first = rows[0] ?? sdb.enrollments.find((e) => e.section_id === sectionId)
    const where = students.academics.db.classes.find((c) => c.sections.some((s) => s.id === sectionId))!
    return {
      date,
      academic_year_id: year.id,
      class_id: first?.class_id ?? where.id,
      class_name: first?.class_name ?? where.name,
      section_id: sectionId,
      section_name: first?.section_name ?? where.sections.find((s) => s.id === sectionId)!.name,
      editable: editable(date),
      summary: tally(marked),
      unmarked: entries.length - marked.length,
      entries,
    }
  }

  /** Test setup: mark a whole section for a day. */
  function mark(
    sectionId: string,
    date: string,
    statuses: Record<number, Status>,
    remarks: Record<number, string> = {},
  ) {
    for (const e of roster(sectionId))
      db.records.set(key(e.id, date), { status: statuses[e.roll] ?? 'present', remarks: remarks[e.roll] ?? '' })
  }

  server.use(
    http.get(apiUrl('/api/v1/staff/me'), () => {
      if (db.mySections.length === 0) return apiError(404, 'not_staff')
      const place = (sectionId: string) => {
        const c = students.academics.db.classes.find((x) => x.sections.some((s) => s.id === sectionId))!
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
        assignments: db.mySections.map(([s]) => ({
          id: `a-${s}`,
          staff_id: 'me',
          staff_name: 'Karim Hossain',
          ...place(s),
        })),
        class_teacher_of: db.mySections
          .filter(([, ct]) => ct)
          .map(([s]) => ({ id: `ct-${s}`, staff_id: 'me', staff_name: 'Karim Hossain', ...place(s) })),
      })
    }),

    http.get(apiUrl('/api/v1/attendance/sections/:sectionId'), ({ request, params }) => {
      const date = new URL(request.url).searchParams.get('date') ?? today
      const sectionId = String(params.sectionId)
      db.calls.push(`GET register ${date}`)
      if (!allowed(sectionId)) return apiError(403, 'section_not_assigned')
      if (date > today) return apiError(422, 'validation_failed', { date: 'cannot be in the future' })
      return HttpResponse.json(register(sectionId, date))
    }),
    http.put(apiUrl('/api/v1/attendance/sections/:sectionId'), async ({ request, params }) => {
      const sectionId = String(params.sectionId)
      const b = (await request.json()) as {
        date?: string
        records: { enrollment_id: string; status: Status; remarks?: string }[]
      }
      const date = b.date ?? today
      db.calls.push(`PUT register ${date} ${JSON.stringify(b.records)}`)
      if (db.hold) await db.hold
      if (db.failNextPut) {
        const res = db.failNextPut()
        db.failNextPut = null
        return res
      }
      if (!allowed(sectionId)) return apiError(403, 'section_not_assigned')
      if (date > today) return apiError(422, 'validation_failed', { date: 'cannot be in the future' })
      if (!editable(date)) return apiError(403, 'past_edit_forbidden')
      for (const r of b.records)
        db.records.set(key(r.enrollment_id, date), { status: r.status, remarks: r.remarks ?? '' })
      return HttpResponse.json(register(sectionId, date))
    }),

    http.get(apiUrl('/api/v1/attendance/reports/daily'), ({ request }) => {
      const u = new URL(request.url)
      const date = u.searchParams.get('date') ?? today
      const classId = u.searchParams.get('class_id')
      const rows = students.academics.db.classes
        .filter((c) => !classId || c.id === classId)
        .flatMap((c) =>
          c.sections
            .filter((s) => allowed(s.id))
            .map((s) => {
              const r = register(s.id, date)
              const marked = r.entries.flatMap((e) => (e.status ? [e.status as Status] : []))
              return {
                class_id: c.id,
                class_name: c.name,
                section_id: s.id,
                section_name: s.name,
                enrolled: r.entries.length,
                unmarked: r.unmarked,
                ...tally(marked),
              }
            }),
        )
      const all = rows.flatMap((r) => [
        ...Array<Status>(r.present).fill('present'),
        ...Array<Status>(r.absent).fill('absent'),
        ...Array<Status>(r.late).fill('late'),
        ...Array<Status>(r.leave).fill('leave'),
      ])
      return HttpResponse.json({ date, data: rows, total: tally(all) })
    }),

    http.get(apiUrl('/api/v1/attendance/reports/monthly'), ({ request }) => {
      const u = new URL(request.url)
      const sectionId = u.searchParams.get('section_id')!
      const month = u.searchParams.get('month') ?? today.slice(0, 7)
      if (!allowed(sectionId)) return apiError(403, 'section_not_assigned')
      const reg = register(sectionId, `${month}-01`)
      const data = roster(sectionId).map((e) => {
        const st = sdb.students.find((s) => s.id === e.student_id)!
        const statuses = [...db.records.entries()]
          .filter(([k]) => k.startsWith(`${e.id}:${month}-`))
          .map(([, v]) => v.status)
        return {
          enrollment_id: e.id,
          student_code: st.student_code,
          full_name: st.full_name,
          full_name_bn: st.full_name_bn,
          roll: e.roll,
          ...tally(statuses),
        }
      })
      if (u.searchParams.get('format') === 'csv') {
        db.calls.push(`GET monthly csv ${month}`)
        return new HttpResponse('roll,name\n', {
          headers: {
            'Content-Type': 'text/csv',
            'Content-Disposition': `attachment; filename="attendance-${reg.class_name.replace(' ', '-')}-${reg.section_name}-${month}.csv"`,
          },
        })
      }
      return HttpResponse.json({
        month,
        class_name: reg.class_name,
        section_id: sectionId,
        section_name: reg.section_name,
        data,
      })
    }),

    http.get(apiUrl('/api/v1/attendance/enrollments/:id'), ({ request, params }) => {
      const u = new URL(request.url)
      const from = u.searchParams.get('from')!
      const to = u.searchParams.get('to')!
      db.calls.push(`GET student ${from}..${to}`)
      const days = [...db.records.entries()]
        .filter(([k]) => k.startsWith(`${String(params.id)}:`))
        .map(([k, v]) => ({ date: k.split(':')[1]!, ...v }))
        .filter((d) => d.date >= from && d.date <= to)
      return HttpResponse.json({
        enrollment_id: params.id,
        from,
        to,
        summary: tally(days.map((d) => d.status)),
        days,
      })
    }),
  )

  return { ...students, attendance: db, mark, register }
}

export const ATTENDANCE_ADMIN = [
  'attendance:read',
  'attendance:write',
  'attendance:edit_past',
  'students:read',
  'academics:read',
  'sections:all',
]
export const ATTENDANCE_TEACHER = ['attendance:read', 'attendance:write', 'students:read', 'academics:read']
