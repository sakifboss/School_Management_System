import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { meBody, renderApp, sessionHandlers } from '@/test/render-app'
import { fakeStaffApi, STAFF_ADMIN, STAFF_READER } from '@/test/staff-fake'

function setup(permissions = STAFF_ADMIN) {
  sessionHandlers({ signedIn: true, me: meBody({ permissions }) })
  const fake = fakeStaffApi()
  const karim = fake.addStaff('Karim Hossain', 'teacher', { employee_code: 'T-001' })
  const farhana = fake.addStaff('Farhana Yasmin', 'teacher', { employee_code: 'T-002' })
  fake.addStaff('Jamal Uddin', 'accountant', { employee_code: 'A-001' }) // can't teach
  const [a, b] = fake.six.sections
  fake.assign(karim.id, a!.id, fake.math.id)
  fake.assign(farhana.id, a!.id, fake.bangla.id)
  return { fake, karim, farhana, a: a!, b: b! }
}

const cell = (subject: string, section: string) =>
  screen.getByRole('combobox', { name: `${subject} teacher, Class 6 · ${section}` })

describe('teaching assignments', () => {
  it('shows a subject × section grid for the first class, with saved teachers', async () => {
    setup()
    renderApp('/staff/assignments')
    const table = await screen.findByRole('table', { name: 'Teachers for Class 6' })
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Subject', 'Section A2 of 3 assigned', 'Section B0 of 3 assigned'])
    expect(
      within(table)
        .getAllByRole('rowheader')
        .map((h) => h.textContent),
    ).toEqual(['101Bangla', '107English', '109Mathematics'])
    expect(cell('Mathematics', 'A')).toHaveDisplayValue('Karim Hossain (T-001)')
    expect(cell('Bangla', 'A')).toHaveDisplayValue('Farhana Yasmin (T-002)')
    expect(cell('English', 'A')).toHaveDisplayValue('Not assigned')
    // Only active teachers / admins can be picked.
    expect(
      within(cell('English', 'B'))
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Not assigned', 'Farhana Yasmin (T-002)', 'Karim Hossain (T-001)'])
  })

  it('saves changed sections with their whole subject list', async () => {
    const { fake, karim, farhana } = setup()
    renderApp('/staff/assignments')
    await screen.findByRole('table', { name: 'Teachers for Class 6' })

    await userEvent.selectOptions(cell('English', 'A'), 'Karim Hossain (T-001)')
    await userEvent.selectOptions(cell('Mathematics', 'B'), 'Farhana Yasmin (T-002)')
    await userEvent.selectOptions(cell('Bangla', 'A'), 'Not assigned')
    const bar = screen.getByRole('region', { name: 'You have unsaved changes.' })
    expect(bar).toHaveTextContent('(3)')
    // Going back to the saved teacher is not a change.
    await userEvent.selectOptions(cell('Bangla', 'A'), 'Farhana Yasmin (T-002)')
    expect(bar).toHaveTextContent('(2)')

    await userEvent.click(within(bar).getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Saved teachers for 2 section(s).')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('region', { name: 'You have unsaved changes.' })).toBeNull())

    const puts = fake.db.calls.filter((c) => c.startsWith('PUT section'))
    const body = (name: string) =>
      JSON.parse(
        puts
          .find((c) => c.startsWith(`PUT section Class 6 ${name} `))!
          .split(' ')
          .slice(5)
          .join(' '),
      )
    expect(body('A').items).toEqual([
      { subject_id: fake.bangla.id, staff_id: farhana.id },
      { subject_id: fake.english.id, staff_id: karim.id },
      { subject_id: fake.math.id, staff_id: karim.id },
    ])
    expect(body('B').items).toEqual([
      { subject_id: fake.bangla.id, staff_id: null },
      { subject_id: fake.english.id, staff_id: null },
      { subject_id: fake.math.id, staff_id: farhana.id },
    ])
    expect(cell('English', 'A')).toHaveDisplayValue('Karim Hossain (T-001)')
  })

  it('switches class through the URL, and asks first when there are unsaved changes', async () => {
    const { fake } = setup()
    const { router } = renderApp('/staff/assignments')
    await screen.findByRole('table', { name: 'Teachers for Class 6' })
    await userEvent.selectOptions(cell('English', 'B'), 'Karim Hossain (T-001)')

    await userEvent.selectOptions(screen.getByLabelText('Class'), 'Class 7')
    const confirm = await screen.findByRole('alertdialog', { name: 'You have unsaved changes.' })
    await userEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }))
    expect(router.state.location.search.class_id).toBeUndefined()
    expect(cell('English', 'B')).toHaveDisplayValue('Karim Hossain (T-001)')

    await userEvent.selectOptions(screen.getByLabelText('Class'), 'Class 7')
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Discard' }))
    expect(await screen.findByRole('table', { name: 'Teachers for Class 7' })).toBeInTheDocument()
    expect(router.state.location.search).toMatchObject({ class_id: fake.seven.id })
    expect(screen.queryByRole('region', { name: 'You have unsaved changes.' })).toBeNull()
  })

  it('marks the cell the API rejects and keeps that section unsaved', async () => {
    const { fake, karim } = setup()
    renderApp('/staff/assignments')
    await screen.findByRole('table', { name: 'Teachers for Class 6' })
    await userEvent.selectOptions(cell('English', 'B'), 'Karim Hossain (T-001)')
    // Meanwhile someone puts Karim on leave.
    fake.db.staff.find((s) => s.id === karim.id)!.status = 'on_leave'
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByText("This person can't be assigned (not active, or not a teacher).")).toBeInTheDocument()
    expect(cell('English', 'B')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('region', { name: 'You have unsaved changes.' })).toHaveTextContent('(1)')
  })

  it('keeps showing a saved teacher who can no longer teach', async () => {
    const { fake, karim } = setup()
    fake.db.staff.find((s) => s.id === karim.id)!.status = 'resigned'
    renderApp('/staff/assignments')
    await screen.findByRole('table', { name: 'Teachers for Class 6' })
    expect(cell('Mathematics', 'A')).toHaveDisplayValue("Karim Hossain (can't teach now)")
    expect(within(cell('English', 'A')).queryByText('Karim Hossain (T-001)')).toBeNull()
  })

  it('asks for subjects when the class has none', async () => {
    const { fake } = setup()
    fake.academics.db.classSubjects.delete(fake.seven.id)
    renderApp(`/staff/assignments?class_id=${fake.seven.id}`)
    expect(await screen.findByText('Choose the subjects this class studies first.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Choose subjects' })).toHaveAttribute('href', '/academics/class-subjects')
  })

  it('is read-only without staff:write', async () => {
    setup(STAFF_READER)
    renderApp('/staff/assignments')
    await screen.findByRole('table', { name: 'Teachers for Class 6' })
    expect(cell('Mathematics', 'A')).toBeDisabled()
  })
})
