import { http, HttpResponse } from 'msw'

import type {
  ChildAttendance,
  ChildDashboard,
  ChildProfile,
  ChildRoutine,
  PanelEnrollment,
  ParentChild,
  ParentMe,
} from '@/features/parent/api'

import { apiUrl, server } from './msw'
import { apiError } from './render-app'

/** The seeded guardian role's permissions (migrations 000004, 000013, 000016). */
export const GUARDIAN = ['events:read', 'portal:guardian', 'school:read']

const YEAR = '01927a00-0000-7000-8000-000000000001'
export const RAFIQ = '01927b00-0000-7000-8000-000000000001'
export const SUMAIYA = '01927b00-0000-7000-8000-000000000006'
export const STRANGER = '01927b00-0000-7000-8000-000000000099'

const enrollment = (cls: string, section: string, roll: number, n: number): PanelEnrollment => ({
  id: `01927b00-0000-7000-8000-00000000010${n}`,
  academic_year_id: YEAR,
  academic_year_name: '2026',
  class_id: `01927a00-0000-7000-8000-00000000001${n}`,
  class_name: cls,
  section_id: `01927a00-0000-7000-8000-00000000002${n}`,
  section_name: section,
  roll,
})

const counts = (present: number, absent: number, late: number, percentage: number | null) => ({
  present,
  absent,
  late,
  leave: 0,
  marked: present + absent + late,
  percentage,
})

const period = (n: number, start: string, end: string) => ({
  id: `01928000-0000-7000-8000-00000000000${n}`,
  name: `Period ${n}`,
  start_time: start,
  end_time: end,
  is_break: false,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
})
const PERIODS = [period(1, '08:00', '08:45'), period(2, '09:00', '09:45'), period(3, '11:30', '12:15')]

let entrySeq = 0
const entry = (e: PanelEnrollment, day: 'sun' | 'mon', p: number, subject: string, teacher: string) => ({
  id: `01928100-0000-7000-8000-${String(++entrySeq).padStart(12, '0')}`,
  academic_year_id: YEAR,
  day,
  period_id: PERIODS[p - 1]!.id,
  period_name: PERIODS[p - 1]!.name,
  start_time: PERIODS[p - 1]!.start_time,
  end_time: PERIODS[p - 1]!.end_time,
  class_id: e.class_id,
  class_name: e.class_name,
  section_id: e.section_id,
  section_name: e.section_name,
  subject_id: `01927a00-0000-7000-8000-0000000001${p}0`,
  subject_code: `10${p}`,
  subject_name: subject,
  staff_id: '01927c00-0000-7000-8000-000000000001',
  staff_name: teacher,
  room_id: null,
  room_name: '',
})

/**
 * A stateful fake of the Parents panel API: guardian Jamal with Rafiq
 * (6-A) and Sumaiya (9-A). Tests can change `db` before rendering. Ids that
 * aren't Jamal's children get 404 student_not_found, like the real API.
 */
export function fakeParentApi() {
  const e6 = enrollment('Class 6', 'A', 1, 1)
  const e9 = enrollment('Class 9', 'A', 3, 2)
  const kid = (id: string, code: string, name: string, e: PanelEnrollment | null, photo = false): ParentChild => ({
    id,
    student_code: code,
    full_name: name,
    full_name_bn: '',
    has_photo: photo,
    status: 'active',
    relation: 'father',
    is_primary: true,
    enrollment: e,
  })
  const db = {
    me: {
      id: '01927b00-0000-7000-8000-000000000201',
      full_name: 'Jamal Islam',
      full_name_bn: 'জামাল ইসলাম',
      phone: '01711000101',
      email: 'parent@dms.edu.bd',
      occupation: 'Businessman',
      address: 'Mirpur 10, Dhaka',
      children: [kid(RAFIQ, '20260001', 'Rafiq Islam', e6, true), kid(SUMAIYA, '20260006', 'Sumaiya Islam', e9)],
    } as ParentMe,
    /** Children with no enrollment this year (attendance and routine say not_enrolled). */
    notEnrolled: new Set<string>(),
    attendanceRequests: [] as { id: string; month: string | null }[],
  }
  const enrollmentOf = (id: string) => db.me.children.find((c) => c.id === id)?.enrollment ?? null

  const routine = (id: string): ChildRoutine => {
    const e = enrollmentOf(id)!
    const entries =
      id === RAFIQ
        ? [
            entry(e, 'sun', 1, 'Bangla', 'Karim Hossain'),
            entry(e, 'sun', 3, 'Mathematics', 'Karim Hossain'),
            entry(e, 'mon', 2, 'English', 'Nasima Akter'),
          ]
        : [entry(e, 'mon', 1, 'Physics', 'Shafiq Rahman')]
    const today = entries.filter((x) => x.day === 'sun')
    return {
      date: '2026-03-15',
      today: 'sun',
      name: `${e.class_name} · ${e.section_name}`,
      enrollment: e,
      days: ['sat', 'sun', 'mon', 'tue', 'wed', 'thu'],
      periods: PERIODS,
      entries,
      today_classes: today,
      next_class:
        id === RAFIQ ? { date: '2026-03-15', entry: entries[1]! } : { date: '2026-03-16', entry: entries[0]! },
    }
  }

  const dashboard = (id: string): ChildDashboard => {
    const c = db.me.children.find((k) => k.id === id)!
    const enrolled = !db.notEnrolled.has(id)
    const r = enrolled ? routine(id) : null
    return {
      date: '2026-03-15',
      student: {
        id: c.id,
        student_code: c.student_code,
        full_name: c.full_name,
        full_name_bn: c.full_name_bn,
        has_photo: c.has_photo,
      },
      enrollment: enrolled ? c.enrollment : null,
      today_status: id === RAFIQ ? 'late' : null,
      attendance_month: {
        from: '2026-03-01',
        to: '2026-03-15',
        counts: id === RAFIQ ? counts(10, 1, 1, 91.67) : counts(12, 0, 0, 100),
      },
      attendance_year: { from: '2026-01-01', to: '2026-03-15', counts: counts(50, 3, 2, 92.86) },
      today_classes: r?.today_classes ?? [],
      next_class: r?.next_class ?? null,
      notices: [
        {
          id: '01929000-0000-7000-8000-000000000001',
          title: 'Parents meeting on Thursday',
          body: 'All guardians of Class 6 are invited at 10 am.',
          audience_roles: ['guardian'],
          class_id: null,
          class_name: '',
          section_id: null,
          section_name: '',
          publish_at: '2026-03-14T04:00:00Z',
          expires_at: null,
          is_pinned: false,
          state: 'active',
          created_by: null,
          attachments: [],
          created_at: '2026-03-14T04:00:00Z',
          updated_at: '2026-03-14T04:00:00Z',
        },
      ],
      upcoming_events: [
        {
          id: '01929100-0000-7000-8000-000000000001',
          title: 'Sports Day',
          description: '',
          category: 'sports',
          start_date: '2026-03-20',
          end_date: '2026-03-20',
          all_day: true,
          start_time: null,
          end_time: null,
          location: 'School field',
          audience_roles: [],
          created_by: null,
          created_at: '2026-03-01T00:00:00Z',
          updated_at: '2026-03-01T00:00:00Z',
        },
      ],
    }
  }

  const profile = (id: string): ChildProfile => {
    const c = db.me.children.find((k) => k.id === id)!
    return {
      id: c.id,
      student_code: c.student_code,
      full_name: c.full_name,
      full_name_bn: c.full_name_bn,
      has_photo: c.has_photo,
      date_of_birth: '2014-02-01',
      gender: 'male',
      blood_group: 'B+',
      religion: 'Islam',
      phone: '',
      email: null,
      present_address: 'Mirpur 10, Dhaka',
      permanent_address: '',
      admission_date: '2026-01-05',
      status: 'active',
      enrollment: c.enrollment,
      enrollments: c.enrollment ? [c.enrollment] : [],
      guardians: [
        { full_name: 'Jamal Islam', full_name_bn: '', relation: 'father', phone: '01711000101', is_primary: true },
      ],
    }
  }

  const attendance = (id: string, month: string): ChildAttendance => {
    const days =
      month === '2026-03'
        ? [
            { date: '2026-03-01', status: 'present', remarks: '' },
            { date: '2026-03-02', status: 'absent', remarks: 'Fever' },
            { date: '2026-03-15', status: 'late', remarks: '' },
          ]
        : month === '2026-02'
          ? [{ date: '2026-02-10', status: 'present', remarks: '' }]
          : []
    const c = { present: 0, absent: 0, late: 0, leave: 0 }
    for (const d of days) c[d.status as keyof typeof c] += 1
    const marked = days.length
    return {
      month,
      enrollment: enrollmentOf(id)!,
      days: days as ChildAttendance['days'],
      summary: {
        from: days.length ? `${month}-01` : null,
        to: days.length ? (month === '2026-03' ? '2026-03-15' : `${month}-28`) : null,
        counts: { ...c, marked, percentage: marked ? Math.round(((c.present + c.late) / marked) * 10000) / 100 : null },
      },
      year: { from: '2026-01-01', to: '2026-03-15', counts: counts(50, 3, 2, 92.86) },
      academic_year_name: '2026',
    }
  }

  const mine = (id: string) => db.me.children.some((c) => c.id === id)
  const notFound = () => apiError(404, 'student_not_found')
  // A real 1×1 PNG, so <img> gets a valid data URL.
  const png = Uint8Array.from(
    atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='),
    (ch) => ch.charCodeAt(0),
  )

  server.use(
    http.get(apiUrl('/api/v1/parent/me'), () => HttpResponse.json(db.me)),
    http.get(apiUrl('/api/v1/parent/dashboard'), ({ request }) => {
      const wanted = new URL(request.url).searchParams.get('student_id')
      if (wanted && !mine(wanted)) return notFound()
      const first = db.me.children[0]
      const id = wanted ?? first?.id
      return HttpResponse.json({
        date: '2026-03-15',
        guardian: {
          id: db.me.id,
          full_name: db.me.full_name,
          full_name_bn: db.me.full_name_bn,
          phone: db.me.phone,
          email: db.me.email,
          occupation: db.me.occupation,
          address: db.me.address,
        },
        children: db.me.children,
        student_id: id ?? null,
        child: id ? dashboard(id) : null,
      })
    }),
    http.get(apiUrl('/api/v1/parent/children/:id'), ({ params }) =>
      mine(String(params.id)) ? HttpResponse.json(profile(String(params.id))) : notFound(),
    ),
    http.get(apiUrl('/api/v1/parent/children/:id/attendance'), ({ params, request }) => {
      const id = String(params.id)
      if (!mine(id)) return notFound()
      if (db.notEnrolled.has(id)) return apiError(404, 'not_enrolled')
      const month = new URL(request.url).searchParams.get('month')
      db.attendanceRequests.push({ id, month })
      return HttpResponse.json(attendance(id, month ?? '2026-03'))
    }),
    http.get(apiUrl('/api/v1/parent/children/:id/routine'), ({ params }) => {
      const id = String(params.id)
      if (!mine(id)) return notFound()
      if (db.notEnrolled.has(id)) return apiError(404, 'not_enrolled')
      return HttpResponse.json(routine(id))
    }),
    http.get(apiUrl('/api/v1/students/:id/photo'), ({ params }) =>
      mine(String(params.id))
        ? new HttpResponse(png, { headers: { 'Content-Type': 'image/png' } })
        : apiError(404, 'student_not_found'),
    ),
  )
  return { db }
}
