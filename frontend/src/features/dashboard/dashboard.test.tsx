import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { apiUrl, server } from '@/test/msw'
import { apiError, meBody, renderApp, sessionHandlers } from '@/test/render-app'

const notice = {
  id: '01928000-0000-7000-8000-000000000001',
  title: 'Parents meeting',
  body: 'Saturday 10 am.',
  audience_roles: [],
  class_id: null,
  class_name: '',
  section_id: null,
  section_name: '',
  publish_at: '2026-03-09T04:00:00Z',
  expires_at: null,
  is_pinned: true,
  state: 'active',
  created_by: null,
  attachments: [],
  created_at: '2026-03-09T04:00:00Z',
  updated_at: '2026-03-09T04:00:00Z',
}
const fees = {
  month: '2026-03',
  this_month: {
    invoices: 412,
    total_poisha: 61800000,
    discount_poisha: 250000,
    paid_poisha: 40100000,
    due_poisha: 21450000,
  },
  outstanding: {
    invoices: 160,
    total_poisha: 24000000,
    discount_poisha: 250000,
    paid_poisha: 2300000,
    due_poisha: 21450000,
  },
  collected_today: { count: 23, amount_poisha: 3450000, by_method: { cash: 3150000, bank: 300000 } },
  collected_month: { count: 252, amount_poisha: 40100000, by_method: { cash: 38000000, bank: 2100000 } },
  recent_payments: [
    {
      id: 'p1',
      receipt_no: 'RCP-2026-000123',
      invoice_no: 'INV-202603-0001',
      student_name: 'Rafiq Islam',
      class_name: 'Class 6',
      section_name: 'A',
      roll: 1,
      amount_poisha: 150000,
      method: 'cash',
      paid_at: '2026-03-10T05:00:00Z',
    },
  ],
}

const event = {
  id: '01928000-0000-7000-8000-0000000000e1',
  title: 'Sports Day',
  description: '',
  category: 'sports',
  start_date: '2026-03-24',
  end_date: '2026-03-24',
  all_day: false,
  start_time: '09:00',
  end_time: '16:00',
  location: 'School field',
  audience_roles: [],
  created_by: null,
  created_at: '2026-03-01T04:00:00Z',
  updated_at: '2026-03-01T04:00:00Z',
}
const activity = {
  id: '01928000-0000-7000-8000-0000000000a1',
  action: 'payment.create',
  entity: 'payment',
  entity_id: '01928000-0000-7000-8000-0000000000a2',
  actor: { id: '01928000-0000-7000-8000-0000000000a3', full_name: 'Nasrin Akter' },
  details: { receipt_no: 'RCP-2026-000123', amount_poisha: 150000, method: 'cash' },
  created_at: '2026-03-10T05:00:00Z',
}

function setup(permissions: string[]) {
  sessionHandlers({ signedIn: true, me: meBody({ permissions, name: 'Karim Hossain' }) })
  const calls: string[] = []
  server.use(
    http.get(apiUrl('/api/v1/dashboard/admin'), ({ request }) => {
      const q = new URL(request.url).searchParams
      calls.push(q.has('from') ? `admin ${q.get('from')}..${q.get('to')}` : 'admin')
      return HttpResponse.json({
        date: '2026-03-10',
        active_students: 412,
        active_staff: 28,
        teachers: 22,
        other_staff: 6,
        classes: 10,
        sections: 18,
        subjects: 12,
        attendance_today: {
          sections: 10,
          sections_marked: 8,
          enrolled: 412,
          counts: { present: 301, absent: 18, late: 9, leave: 4 },
          unmarked: 80,
          percentage: 94.79,
        },
        fees,
        fees_period: q.has('from')
          ? {
              from: q.get('from'),
              to: q.get('to'),
              count: 40,
              amount_poisha: 6000000,
              by_method: { cash: 5000000, bank: 1000000 },
            }
          : { from: '2026-03-01', to: '2026-03-10', ...fees.collected_month },
        exams: { draft: 1, published: 2 },
        notices: [notice],
        upcoming_events: [event],
        recent_activity: [activity],
      })
    }),
    http.get(apiUrl('/api/v1/dashboard/accountant'), () => {
      calls.push('accountant')
      return HttpResponse.json({ date: '2026-03-10', fees, notices: [], upcoming_events: [event] })
    }),
    http.get(apiUrl('/api/v1/notices'), () =>
      HttpResponse.json({ data: [notice], meta: { page: 1, page_size: 5, total: 1, total_pages: 1 } }),
    ),
  )
  return calls
}

function teacherDashboard(body: unknown) {
  server.use(
    http.get(apiUrl('/api/v1/dashboard/teacher'), () => (body ? HttpResponse.json(body) : apiError(404, 'not_staff'))),
  )
}

const stat = (label: string) => screen.getByText(label).closest('[data-slot="card"]') as HTMLElement

describe('dashboard', () => {
  it('admin: school numbers, today’s attendance, fees, payments and notices from the API', async () => {
    const calls = setup(['dashboard:admin', 'attendance:read', 'fees:read', 'notices:read'])
    renderApp('/')
    expect(await screen.findByText('94.79%')).toBeInTheDocument()
    expect(calls).toEqual(['admin'])
    expect(stat('Active students')).toHaveTextContent('412')
    expect(stat('Exams this year')).toHaveTextContent('1 open for marks · 2 published')
    expect(screen.getByText('8 of 10 sections marked')).toBeInTheDocument()
    expect(screen.getByText('Not marked 80')).toBeInTheDocument()
    expect(stat('Collected today')).toHaveTextContent('৳34,500.00')
    expect(stat('All outstanding dues')).toHaveTextContent('৳2,14,500.00')
    expect(screen.getByText('RCP-2026-000123')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Parents meeting/ })).toHaveAttribute('href', `/notices/${notice.id}`)
    expect(screen.getByRole('link', { name: 'Daily report' })).toHaveAttribute('href', '/attendance/daily')
    // A1: teachers / other staff / classes / subjects
    expect(stat('Teachers')).toHaveTextContent('22')
    expect(stat('Other staff')).toHaveTextContent('628 staff in all')
    expect(stat('Classes')).toHaveTextContent('1018 sections')
    expect(stat('Subjects')).toHaveTextContent('12')
    // without events:read / audit:read the panels stay hidden
    expect(screen.queryByRole('region', { name: 'Upcoming events' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Recent activity' })).not.toBeInTheDocument()
  })

  it('admin: fee collection for a chosen period, upcoming events and recent activity', async () => {
    const user = userEvent.setup()
    const calls = setup(['dashboard:admin', 'fees:read', 'notices:read', 'events:read', 'audit:read'])
    renderApp('/')
    const period = await screen.findByRole('region', { name: 'Fee collection' })
    expect(within(period).getByText('৳4,01,000.00')).toBeInTheDocument()

    const events = screen.getByRole('region', { name: 'Upcoming events' })
    expect(within(events).getByRole('link', { name: /Sports Day/ })).toHaveAttribute('href', '/calendar?month=2026-03')
    expect(within(events).getByText(/09:00–16:00/)).toBeInTheDocument()

    const recent = screen.getByRole('region', { name: 'Recent activity' })
    expect(within(recent).getByText('Nasrin Akter')).toBeInTheDocument()
    expect(within(recent).getByText(/collected a payment/)).toBeInTheDocument()
    expect(within(recent).getByText('৳1,500.00')).toBeInTheDocument()
    expect(within(recent).getByRole('link', { name: 'Activity log' })).toHaveAttribute('href', '/activity')

    // an end before the start is caught here, not sent
    await user.clear(within(period).getByLabelText('From'))
    await user.type(within(period).getByLabelText('From'), '2026-02-10')
    await user.clear(within(period).getByLabelText('To'))
    await user.type(within(period).getByLabelText('To'), '2026-02-01')
    await user.click(within(period).getByRole('button', { name: 'Show' }))
    expect(await within(period).findByText("The end date can't be before the start date.")).toBeInTheDocument()

    await user.clear(within(period).getByLabelText('To'))
    await user.type(within(period).getByLabelText('To'), '2026-02-28')
    await user.click(within(period).getByRole('button', { name: 'Show' }))
    expect(await within(period).findByText('৳60,000.00')).toBeInTheDocument()
    expect(calls).toContain('admin 2026-02-10..2026-02-28')

    await user.click(within(period).getByRole('button', { name: 'This month' }))
    expect(await within(period).findByText('৳4,01,000.00')).toBeInTheDocument()
  })

  it('teacher: own sections with attendance status and a link to mark, exams open for marks', async () => {
    setup(['attendance:read', 'attendance:write', 'exams:read', 'notices:read'])
    teacherDashboard({
      date: '2026-03-10',
      staff: { id: 's1', employee_code: 'T-001', full_name: 'Karim Hossain' },
      sections: [
        {
          class_id: 'c6',
          class_name: 'Class 6',
          section_id: '01927a00-0000-7000-8000-000000000020',
          section_name: 'A',
          class_teacher: true,
          enrolled: 3,
          attendance_marked: true,
          counts: { present: 2, absent: 1, late: 0, leave: 0 },
        },
        {
          class_id: 'c6',
          class_name: 'Class 6',
          section_id: '01927a00-0000-7000-8000-000000000021',
          section_name: 'B',
          class_teacher: false,
          enrolled: 2,
          attendance_marked: false,
          counts: { present: 0, absent: 0, late: 0, leave: 0 },
        },
      ],
      subjects: [
        {
          class_id: 'c6',
          class_name: 'Class 6',
          section_id: 's',
          section_name: 'A',
          subject_id: 'm',
          subject_code: '109',
          subject_name: 'Mathematics',
        },
      ],
      draft_exams: [
        {
          id: '01927d00-0000-7000-8000-000000000001',
          name: 'Half Yearly',
          class_id: 'c6',
          class_name: 'Class 6',
          start_date: null,
        },
      ],
      notices: [notice],
    })
    renderApp('/')
    const a = (await screen.findByText('Class 6 · A')).closest('li')!
    expect(within(a).getByText('Class teacher')).toBeInTheDocument()
    expect(within(a).getByText('Absent 1')).toBeInTheDocument()
    const b = screen.getByText('Class 6 · B').closest('li')!
    expect(within(b).getByText('Attendance not marked yet')).toBeInTheDocument()
    expect(within(b).getByRole('link', { name: 'Mark attendance' })).toHaveAttribute(
      'href',
      '/attendance?section_id=01927a00-0000-7000-8000-000000000021',
    )
    expect(screen.getByText('1 to mark')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Enter marks' })).toHaveAttribute(
      'href',
      '/exams/01927d00-0000-7000-8000-000000000001/marks',
    )
    expect(screen.getByText(/Mathematics \(Class 6 · A\)/)).toBeInTheDocument()
  })

  it('accountant: the fee snapshot with shortcuts to the counter', async () => {
    const calls = setup(['fees:read', 'payments:write', 'notices:read', 'students:read'])
    renderApp('/')
    expect(await screen.findByText('৳4,01,000.00')).toBeInTheDocument() // collected this month
    expect(calls).toEqual(['accountant'])
    expect(screen.getByRole('link', { name: 'Collect fee' })).toHaveAttribute('href', '/fees')
    expect(screen.getByText('No notices')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Upcoming events' })).not.toBeInTheDocument()
  })

  it('accountant with events:read sees the upcoming events', async () => {
    setup(['fees:read', 'notices:read', 'events:read'])
    renderApp('/')
    const events = await screen.findByRole('region', { name: 'Upcoming events' })
    expect(within(events).getByText('Sports Day')).toBeInTheDocument()
  })

  it('a login without a staff record falls back to the notice board', async () => {
    setup(['attendance:read', 'notices:read'])
    teacherDashboard(null)
    renderApp('/')
    expect(await screen.findByRole('link', { name: /Parents meeting/ })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Notice board' })).toBeInTheDocument()
  })
})
