import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { meBody, renderApp, sessionHandlers } from '@/test/render-app'
import { fakeStudentsApi, STUDENTS_ADMIN, STUDENTS_TEACHER } from '@/test/students-fake'

function setup(permissions = STUDENTS_ADMIN) {
  sessionHandlers({ signedIn: true, me: meBody({ permissions }) })
  const fake = fakeStudentsApi()
  const [a, b] = fake.six.sections
  fake.admit('Asif Rahman', a!.id, 1, { name_bn: 'আসিফ রহমান' })
  fake.admit('Bina Akter', a!.id, 2)
  fake.admit('Chotu Mia', b!.id, 1)
  fake.admit('Dipu Das', fake.seven.sections[0]!.id, 1)
  return fake
}

const grid = () => screen.getByRole('table', { name: 'Students' })

describe('students list', () => {
  it('lists students with class, roll and status; names link to the profile', async () => {
    setup()
    renderApp('/students')
    const link = await within(await screen.findByRole('table', { name: 'Students' })).findByRole('link', {
      name: /Asif Rahman/,
    })
    expect(link).toHaveAttribute('href', expect.stringMatching(/^\/students\/[0-9a-f-]+$/))
    const row = link.closest('tr')!
    expect(within(row).getByText('Class 6 · A')).toBeInTheDocument()
    expect(within(row).getByText('আসিফ রহমান')).toBeInTheDocument()
    expect(within(row).getByText('Active')).toBeInTheDocument()
    expect(screen.getByText('4 total')).toBeInTheDocument()
  })

  it('filters by class and section through the URL; the section list follows the class', async () => {
    const fake = setup()
    const { router } = renderApp('/students')
    await screen.findByText('4 total')
    const section = screen.getByLabelText('Section')
    expect(section).toBeDisabled()

    await userEvent.selectOptions(screen.getByLabelText('Class'), 'Class 6')
    await waitFor(() => expect(router.state.location.search).toMatchObject({ class_id: fake.six.id, page: 1 }))
    expect(await screen.findByText('3 total')).toBeInTheDocument()
    expect(
      within(section)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['All sections', 'A', 'B'])

    await userEvent.selectOptions(section, 'B')
    await waitFor(() => expect(router.state.location.search).toMatchObject({ section_id: fake.six.sections[1]!.id }))
    expect(await within(grid()).findByRole('link', { name: /Chotu Mia/ })).toBeInTheDocument()
    expect(screen.getByText('1 total')).toBeInTheDocument()

    // Changing the class clears the section.
    await userEvent.selectOptions(screen.getByLabelText('Class'), 'Class 7')
    await waitFor(() => expect(router.state.location.search.section_id).toBeUndefined())
    expect(await within(grid()).findByRole('link', { name: /Dipu Das/ })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(await screen.findByText('4 total')).toBeInTheDocument()
  })

  it('searches by name, and restores filters from the URL', async () => {
    const fake = setup()
    renderApp(`/students?class_id=${fake.six.id}&q=bina`)
    expect(
      await within(await screen.findByRole('table')).findByRole('link', { name: /Bina Akter/ }),
    ).toBeInTheDocument()
    expect(screen.getByLabelText('Class')).toHaveValue(fake.six.id)
    expect(screen.getByRole('searchbox')).toHaveValue('bina')
    expect(screen.getByText('1 total')).toBeInTheDocument()
  })

  it("explains a teacher's forbidden section filter", async () => {
    const fake = setup(STUDENTS_TEACHER)
    fake.db.allowedSections = [fake.six.sections[0]!.id]
    renderApp(`/students?class_id=${fake.six.id}&section_id=${fake.six.sections[1]!.id}`)
    expect(await screen.findByText('You are not assigned to this section.')).toBeInTheDocument()
  })
})

describe('student profile', () => {
  it('shows the overview and edits the details', async () => {
    const fake = setup()
    const asif = fake.db.students.find((s) => s.full_name === 'Asif Rahman')!
    renderApp(`/students/${asif.id}`)
    expect(await screen.findByRole('heading', { level: 1, name: 'Asif Rahman' })).toBeInTheDocument()
    expect(screen.getByText(/Class 6 · A · Roll 1/)).toBeInTheDocument()
    expect(screen.getByText(asif.student_code)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page')

    await userEvent.click(screen.getByRole('button', { name: 'Edit details' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit student' })
    expect(within(dialog).getByLabelText('Full name (English)')).toHaveValue('Asif Rahman')
    await userEvent.type(within(dialog).getByLabelText('Birth registration no.'), '123')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText('Use exactly 17 digits.')).toBeInTheDocument()

    await userEvent.clear(within(dialog).getByLabelText('Birth registration no.'))
    await userEvent.type(within(dialog).getByLabelText('Birth registration no.'), '20141234567890123')
    await userEvent.selectOptions(within(dialog).getByLabelText('Blood group'), 'B+')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await screen.findByText('20141234567890123')).toBeInTheDocument()
    expect(screen.getByText('B+')).toBeInTheDocument()
    const put = JSON.parse(fake.db.calls.find((c) => c.startsWith('PUT student'))!.slice('PUT student '.length))
    expect(put).toMatchObject({ email: null, date_of_birth: null, blood_group: 'B+', status: 'active' })
  })

  it('deletes a student and goes back to the list', async () => {
    const fake = setup()
    const dipu = fake.db.students.find((s) => s.full_name === 'Dipu Das')!
    const { router } = renderApp(`/students/${dipu.id}`)
    await userEvent.click(await screen.findByRole('button', { name: 'Delete student' }))
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/students'))
    expect(await screen.findByText('3 total')).toBeInTheDocument()
  })

  it('shows "not found" for an unknown student', async () => {
    setup()
    renderApp('/students/01927b00-0000-7000-8000-999999999999')
    expect(await screen.findByText('Student not found')).toBeInTheDocument()
  })

  it('read-only users see no edit buttons', async () => {
    const fake = setup(['students:read', 'sections:all'])
    renderApp(`/students/${fake.db.students[0]!.id}`)
    await screen.findByRole('heading', { level: 1 })
    expect(screen.queryByRole('button', { name: 'Edit details' })).not.toBeInTheDocument()
  })
})
