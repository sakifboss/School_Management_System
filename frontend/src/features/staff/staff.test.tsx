import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { meBody, renderApp, sessionHandlers } from '@/test/render-app'
import { fakeStaffApi, STAFF_ADMIN, STAFF_READER } from '@/test/staff-fake'

function setup(permissions = STAFF_ADMIN) {
  sessionHandlers({ signedIn: true, me: meBody({ permissions }) })
  const fake = fakeStaffApi()
  const karim = fake.addStaff('Karim Hossain', 'teacher', { employee_code: 'T-001', designation: 'Senior Teacher' })
  fake.addStaff('Farhana Yasmin', 'teacher', { employee_code: 'T-002', phone: '01700000020' })
  fake.addStaff('Jamal Uddin', 'accountant', { employee_code: 'A-001' })
  fake.addStaff('Rashid Mia', 'support', { employee_code: 'S-001', status: 'on_leave' })
  return { fake, karim }
}

const grid = () => screen.getByRole('table', { name: 'Staff' })

describe('staff list', () => {
  it('lists staff with type, designation and status; names link to the profile', async () => {
    setup()
    renderApp('/staff')
    const link = await within(await screen.findByRole('table', { name: 'Staff' })).findByRole('link', {
      name: 'Karim Hossain',
    })
    expect(link).toHaveAttribute('href', expect.stringMatching(/^\/staff\/[0-9a-f-]+$/))
    const row = link.closest('tr')!
    expect(within(row).getByText('Senior Teacher')).toBeInTheDocument()
    expect(within(row).getByText('Active')).toBeInTheDocument()
    expect(screen.getByText('4 total')).toBeInTheDocument()
    // The three staff pages are tabs.
    expect(screen.getByRole('link', { name: 'Teaching assignments' })).toBeInTheDocument()
  })

  it('filters by type and status through the URL, and searches', async () => {
    setup()
    const { router } = renderApp('/staff')
    await screen.findByText('4 total')
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'Teacher')
    await waitFor(() => expect(router.state.location.search).toMatchObject({ staff_type: 'teacher', page: 1 }))
    expect(await screen.findByText('2 total')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'On leave')
    expect(await within(grid()).findByRole('link', { name: 'Rashid Mia' })).toBeInTheDocument()
    expect(screen.getByText('1 total')).toBeInTheDocument()
  })

  it('restores the search from the URL', async () => {
    setup()
    renderApp('/staff?q=0170000002')
    expect(
      await within(await screen.findByRole('table')).findByRole('link', { name: 'Farhana Yasmin' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('searchbox')).toHaveValue('0170000002')
  })

  it('adds a staff member; a used employee ID is shown on its field', async () => {
    const { fake } = setup()
    const { router } = renderApp('/staff')
    await userEvent.click(await screen.findByRole('button', { name: 'Add staff' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add a staff member' })

    // Required fields first.
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add staff' }))
    expect(await within(dialog).findAllByText('This field is required.')).toHaveLength(3)

    await userEvent.type(within(dialog).getByLabelText('Full name (English)'), 'Shirin Akter')
    await userEvent.type(within(dialog).getByLabelText('Employee ID'), 'T-001')
    await userEvent.selectOptions(within(dialog).getByLabelText('Gender'), 'Female')
    await userEvent.type(within(dialog).getByLabelText('Designation'), 'Assistant Teacher')
    await userEvent.type(within(dialog).getByLabelText('Joining date'), '2026-01-10')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add staff' }))
    expect(await within(dialog).findByText('This employee ID is already used.')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Employee ID')).toHaveFocus()

    await userEvent.clear(within(dialog).getByLabelText('Employee ID'))
    await userEvent.type(within(dialog).getByLabelText('Employee ID'), 'T-004')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add staff' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Shirin Akter' })).toBeInTheDocument()
    expect(await screen.findByText('Shirin Akter was added.')).toBeInTheDocument()
    expect(router.state.location.pathname).toMatch(/^\/staff\/[0-9a-f-]+$/)
    const body = JSON.parse(
      fake.db.calls
        .filter((c) => c.startsWith('POST staff'))
        .at(-1)!
        .slice('POST staff '.length),
    )
    expect(body).toMatchObject({
      employee_code: 'T-004',
      full_name: 'Shirin Akter',
      staff_type: 'teacher',
      gender: 'female',
      designation: 'Assistant Teacher',
      joining_date: '2026-01-10',
      date_of_birth: null,
      email: null,
    })
    expect(body).not.toHaveProperty('status')
  })

  it('an accountant can look but not add', async () => {
    setup(STAFF_READER)
    renderApp('/staff')
    await screen.findByText('4 total')
    expect(screen.queryByRole('button', { name: 'Add staff' })).not.toBeInTheDocument()
  })

  it('a teacher (no staff:read) has no Staff menu and is sent to the 403 page', async () => {
    sessionHandlers({ signedIn: true, me: meBody({ permissions: ['students:read', 'academics:read'] }) })
    fakeStaffApi()
    const { router } = renderApp('/staff')
    await waitFor(() => expect(router.state.location.pathname).toBe('/forbidden'))
    expect(screen.queryByRole('link', { name: 'Staff' })).not.toBeInTheDocument()
  })
})

describe('staff profile', () => {
  it("shows the person's details, subjects and class-teacher sections", async () => {
    const { fake, karim } = setup()
    fake.assign(karim.id, fake.six.sections[0]!.id, fake.math.id)
    fake.assign(karim.id, fake.seven.sections[0]!.id, fake.math.id)
    fake.makeClassTeacher(karim.id, fake.six.sections[0]!.id)
    renderApp(`/staff/${karim.id}`)

    expect(await screen.findByRole('heading', { level: 1, name: 'Karim Hossain' })).toBeInTheDocument()
    const teaching = screen.getByRole('table', { name: 'Teaches this year' })
    expect(
      within(teaching)
        .getAllByRole('row')
        .map((r) => r.textContent),
    ).toEqual(['Class · sectionSubject', 'Class 6 · A109Mathematics', 'Class 7 · A109Mathematics'])
    expect(within(teaching).getByRole('link', { name: 'Class 6 · A' })).toHaveAttribute(
      'href',
      `/staff/assignments?class_id=${fake.six.id}`,
    )
    expect(screen.getByText('Class teacher of').closest('[data-slot=card]')).toHaveTextContent('Class 6 · A')
  })

  it('edits details, keeping the status', async () => {
    const { fake, karim } = setup()
    renderApp(`/staff/${karim.id}`)
    await userEvent.click(await screen.findByRole('button', { name: 'Edit details' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit details' })
    expect(within(dialog).getByLabelText('Employee ID')).toHaveValue('T-001')
    await userEvent.selectOptions(within(dialog).getByLabelText('Status'), 'On leave')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await screen.findByText('On leave')).toBeInTheDocument()
    expect(fake.db.calls.find((c) => c.startsWith('PUT staff'))).toContain('"status":"on_leave"')
  })

  it("explains why a teacher with duties can't be deleted", async () => {
    const { fake, karim } = setup()
    fake.assign(karim.id, fake.six.sections[0]!.id, fake.math.id)
    renderApp(`/staff/${karim.id}`)
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }))
    const dialog = await screen.findByRole('alertdialog')
    const reason = "Remove this person's teaching assignments and class-teacher roles first."
    expect(within(dialog).getByText(reason)).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(await screen.findAllByText(reason)).toHaveLength(2) // dialog + toast
    expect(fake.db.staff.some((s) => s.id === karim.id)).toBe(true)
  })

  it('deletes someone without duties and goes back to the list', async () => {
    const { fake } = setup()
    const jamal = fake.db.staff.find((s) => s.full_name === 'Jamal Uddin')!
    const { router } = renderApp(`/staff/${jamal.id}`)
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }))
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/staff'))
    expect(await screen.findByText('3 total')).toBeInTheDocument()
  })

  it('creates a login; an email in use is shown on the email field', async () => {
    const { fake, karim } = setup()
    renderApp(`/staff/${karim.id}`)
    await userEvent.click(await screen.findByRole('button', { name: 'Create login' }))
    const dialog = await screen.findByRole('dialog', { name: 'Create a login for Karim Hossain' })
    expect(within(dialog).getByText('They sign in with this email. Their role: Teacher.')).toBeInTheDocument()

    await userEvent.type(within(dialog).getByLabelText('Email'), 'admin@dms.edu.bd')
    await userEvent.type(within(dialog).getByLabelText('Password'), 'short')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create login' }))
    expect(await within(dialog).findByText('Use at least 8 characters.')).toBeInTheDocument()

    await userEvent.clear(within(dialog).getByLabelText('Password'))
    await userEvent.type(within(dialog).getByLabelText('Password'), 'Teacher@12345')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create login' }))
    expect(await within(dialog).findByText('Another user already has this email.')).toBeInTheDocument()

    await userEvent.clear(within(dialog).getByLabelText('Email'))
    await userEvent.type(within(dialog).getByLabelText('Email'), 'karim@dms.edu.bd')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create login' }))
    expect(await screen.findByText('Login created for karim@dms.edu.bd.')).toBeInTheDocument()
    expect(await screen.findByText('Has a login')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Create login' })).not.toBeInTheDocument()
    expect(fake.db.calls).toContain('POST account karim@dms.edu.bd')
  })

  it('support staff get no "Create login" button', async () => {
    const { fake } = setup()
    const rashid = fake.db.staff.find((s) => s.staff_type === 'support')!
    renderApp(`/staff/${rashid.id}`)
    await screen.findByRole('heading', { level: 1, name: 'Rashid Mia' })
    expect(screen.getByRole('button', { name: 'Edit details' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Create login' })).not.toBeInTheDocument()
  })

  it('shows "not found" for an unknown id', async () => {
    setup()
    renderApp('/staff/01927c00-0000-7000-8000-999999999999')
    expect(await screen.findByText('Staff member not found')).toBeInTheDocument()
  })
})
