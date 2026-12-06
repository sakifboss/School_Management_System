import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { apiUrl, server } from '@/test/msw'
import { apiError, meBody, renderApp, sessionHandlers } from '@/test/render-app'
import { fakeStaffApi, STAFF_ADMIN } from '@/test/staff-fake'

/** The seeded teacher role's permissions (migrations 000005-000013). */
const TEACHER = [
  'academics:read',
  'attendance:read',
  'attendance:write',
  'events:read',
  'exams:read',
  'marks:write',
  'notices:read',
  'students:read',
  'timetable:read',
]

function setup({ linked = true, permissions = TEACHER, roles = ['teacher'] } = {}) {
  sessionHandlers({ signedIn: true, me: meBody({ roles, permissions, name: 'Karim Hossain' }) })
  const fake = fakeStaffApi()
  const karim = fake.addStaff('Karim Hossain', 'teacher', {
    employee_code: 'T-001',
    designation: 'Assistant Teacher',
    phone: '01711000000',
    email: 'karim@dms.edu.bd',
    has_login: true,
    qualification: 'B.Sc.',
  })
  if (linked) fake.db.meId = karim.id
  const [a6, b6] = fake.six.sections
  const [a7] = fake.seven.sections
  fake.assign(karim.id, a6!.id, fake.math.id)
  fake.assign(karim.id, a6!.id, fake.english.id)
  fake.assign(karim.id, a7!.id, fake.math.id)
  fake.makeClassTeacher(karim.id, b6!.id)
  // My Classes shows head counts from the teacher dashboard.
  server.use(
    http.get(apiUrl('/api/v1/dashboard/teacher'), () =>
      linked
        ? HttpResponse.json({
            sections: [
              { section_id: a6!.id, enrolled: 32, attendance_marked: true },
              { section_id: b6!.id, enrolled: 28, attendance_marked: false },
            ],
          })
        : apiError(404, 'not_staff'),
    ),
  )
  return { fake, karim }
}

describe('teacher sidebar', () => {
  it('shows the Teacher panel menu: own work only, no fees, staff or academic settings', async () => {
    setup()
    renderApp('/profile')
    const nav = await screen.findByRole('navigation', { name: 'Main navigation' })
    const labels = within(nav)
      .getAllByRole('link')
      .map((l) => l.textContent)
    expect(labels).toEqual([
      'Dashboard',
      'My profile',
      'My classes',
      'Class routine',
      'Attendance',
      'My students',
      'Exams & results',
      'Notices',
      'Calendar',
      'Settings',
    ])
    expect(within(nav).getByRole('link', { name: 'My profile' })).toHaveAttribute('aria-current', 'page')
  })

  it('a school admin keeps the full menu', async () => {
    setup({ roles: ['school_admin', 'teacher'], permissions: [...STAFF_ADMIN, 'dashboard:admin', 'fees:read'] })
    renderApp('/profile')
    const nav = await screen.findByRole('navigation', { name: 'Main navigation' })
    expect(within(nav).getByRole('link', { name: 'Fees' })).toBeInTheDocument()
    expect(within(nav).queryByRole('link', { name: 'My classes' })).not.toBeInTheDocument()
  })
})

describe('my profile', () => {
  it('shows my record, duties and read-only details', async () => {
    setup()
    renderApp('/profile')
    expect(await screen.findByRole('heading', { name: 'Karim Hossain' })).toBeInTheDocument()
    expect(screen.getByText('T-001')).toBeInTheDocument()
    expect(screen.getByText('Teacher · Assistant Teacher')).toBeInTheDocument()
    expect(screen.getAllByText('karim@dms.edu.bd').length).toBeGreaterThan(0)
    const teaching = screen.getByRole('table', { name: 'Teaches this year' })
    expect(within(teaching).getAllByRole('row')).toHaveLength(4) // header + 3 subjects
    // A teacher can't open the assignments page, so classes aren't links here.
    expect(within(teaching).queryByRole('link')).not.toBeInTheDocument()
    expect(screen.getByText('Class 6 · B')).toBeInTheDocument() // class teacher of
    expect(screen.getByLabelText('Phone')).toHaveValue('01711000000')
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled() // nothing changed yet
  })

  it('saves phone, address and qualification with PUT /staff/me', async () => {
    const { fake } = setup()
    renderApp('/profile')
    const phone = await screen.findByLabelText('Phone')
    await userEvent.clear(phone)
    await userEvent.type(phone, '01811111111')
    await userEvent.type(screen.getByLabelText('Address'), 'Mirpur 10, Dhaka')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Your profile was saved.')).toBeInTheDocument()
    expect(fake.db.calls).toContain(
      'PUT me {"phone":"01811111111","address":"Mirpur 10, Dhaka","qualification":"B.Sc."}',
    )
  })

  it('puts the API’s field errors on the form', async () => {
    setup()
    renderApp('/profile')
    const phone = await screen.findByLabelText('Phone')
    await userEvent.clear(phone)
    await userEvent.type(phone, '999')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('is not a phone number')).toBeInTheDocument()
    expect(phone).toHaveAttribute('aria-invalid', 'true')
  })

  it('uploads a photo, shows it, and removes it after confirming', async () => {
    const { fake, karim } = setup()
    renderApp('/profile')
    await screen.findByRole('heading', { name: 'Karim Hossain' })
    const png = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'me.png', { type: 'image/png' })
    await userEvent.upload(screen.getByLabelText('Choose a photo'), png)
    expect(await screen.findByText('Photo saved.')).toBeInTheDocument()
    expect(fake.db.calls).toContain('PUT photo Karim Hossain me.png')
    expect(fake.db.photos.get(karim.id)?.name).toBe('me.png')
    // The record now has a photo: the button changes and the image loads.
    expect(await screen.findByRole('button', { name: 'Change photo' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Remove photo' }))
    const dialog = await screen.findByRole('alertdialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove photo' }))
    expect(await screen.findByText('Photo removed.')).toBeInTheDocument()
    expect(fake.db.calls).toContain('DELETE photo Karim Hossain')
    expect(await screen.findByRole('button', { name: 'Add photo' })).toBeInTheDocument()
  })

  it('refuses a file that is not an image before uploading', async () => {
    const { fake } = setup()
    renderApp('/profile')
    await screen.findByRole('heading', { name: 'Karim Hossain' })
    const pdf = new File(['%PDF'], 'cv.pdf', { type: 'application/pdf' })
    // userEvent.upload honours `accept`; applyAccept: false sends the file anyway, like a drag-and-drop.
    await userEvent.setup({ applyAccept: false }).upload(screen.getByLabelText('Choose a photo'), pdf)
    expect(await screen.findByText('Choose a JPEG, PNG or WebP image.')).toBeInTheDocument()
    expect(fake.db.calls.some((c) => c.startsWith('PUT photo'))).toBe(false)
  })

  it('a login without a staff record sees an empty state', async () => {
    setup({ linked: false })
    renderApp('/profile')
    expect(await screen.findByText('No staff record')).toBeInTheDocument()
  })
})

describe('my classes', () => {
  it('lists my sections (class-teacher section first) with subjects, head counts and shortcuts', async () => {
    const { fake } = setup()
    renderApp('/my-classes')
    const list = await screen.findByRole('list', { name: 'My classes' })
    const cards = within(list)
      .getAllByRole('listitem')
      .filter((li) => li.parentElement === list)
    expect(cards.map((c) => within(c).getByText(/^Class \d · [AB]$/).textContent)).toEqual([
      'Class 6 · B',
      'Class 6 · A',
      'Class 7 · A',
    ])
    const b = cards[0]!
    expect(within(b).getByText('Class teacher')).toBeInTheDocument()
    expect(within(b).getByText('Class teacher only (no subject).')).toBeInTheDocument()
    expect(await within(b).findByText('Attendance not marked yet')).toBeInTheDocument()

    const a = cards[1]!
    expect(within(a).getByText('32 students')).toBeInTheDocument()
    expect(within(a).getByText('Attendance marked today')).toBeInTheDocument()
    expect(within(a).getByText('English')).toBeInTheDocument()
    expect(within(a).getByText('Mathematics')).toBeInTheDocument()
    const a6 = fake.six.sections[0]!.id
    expect(within(a).getByRole('link', { name: 'Attendance, Class 6 · A' })).toHaveAttribute(
      'href',
      `/attendance?section_id=${a6}`,
    )
    expect(within(a).getByRole('link', { name: 'Students, Class 6 · A' })).toHaveAttribute(
      'href',
      `/students?class_id=${fake.six.id}&section_id=${a6}`,
    )
    expect(within(a).getByRole('link', { name: 'Routine, Class 6 · A' })).toHaveAttribute(
      'href',
      `/timetable?section_id=${a6}`,
    )
  })

  it('says so when I have no classes this year', async () => {
    const { fake } = setup()
    fake.db.assignments = []
    fake.db.classTeachers = []
    renderApp('/my-classes')
    expect(await screen.findByText('No classes yet')).toBeInTheDocument()
  })

  it('opens from the dashboard shortcut', async () => {
    setup()
    const { router } = renderApp('/profile')
    await screen.findByRole('heading', { name: 'Karim Hossain' })
    const nav = screen.getByRole('navigation', { name: 'Main navigation' })
    await userEvent.click(within(nav).getByRole('link', { name: 'My classes' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/my-classes'))
  })
})

describe('admin staff profile photo', () => {
  it('an admin can set a staff member’s photo', async () => {
    sessionHandlers({ signedIn: true, me: meBody({ permissions: STAFF_ADMIN }) })
    const fake = fakeStaffApi()
    const farhana = fake.addStaff('Farhana Yasmin', 'teacher', { employee_code: 'T-002' })
    renderApp(`/staff/${farhana.id}`)
    await screen.findByRole('heading', { name: 'Farhana Yasmin' })
    const jpg = new File([new Uint8Array([0xff, 0xd8, 0xff])], 'f.jpg', { type: 'image/jpeg' })
    await userEvent.upload(screen.getByLabelText('Choose a photo'), jpg)
    expect(await screen.findByText('Photo saved.')).toBeInTheDocument()
    expect(fake.db.calls).toContain('PUT photo Farhana Yasmin f.jpg')
  })
})
