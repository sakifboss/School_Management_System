import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { meBody, renderApp, sessionHandlers } from '@/test/render-app'
import { fakeStudentsApi, STUDENTS_ADMIN } from '@/test/students-fake'

function setup() {
  sessionHandlers({ signedIn: true, me: meBody({ permissions: STUDENTS_ADMIN }) })
  const fake = fakeStudentsApi()
  const a = fake.six.sections[0]!.id
  fake.admit('Asif Rahman', a, 1)
  fake.admit('Bina Akter', a, 2)
  fake.admit('Chotu Mia', a, 3)
  return fake
}

const fromUrl = (fake: ReturnType<typeof setup>) =>
  `/students/promote?class_id=${fake.six.id}&section_id=${fake.six.sections[0]!.id}`

async function chooseTarget() {
  await userEvent.selectOptions(screen.getByLabelText('New academic year'), '2027')
  await userEvent.selectOptions(screen.getByLabelText('New section'), 'A')
}

describe('promotion', () => {
  it('promotes the ticked students to the next class with rolls 1, 2…', async () => {
    const fake = setup()
    const { router } = renderApp(fromUrl(fake))
    const table = await screen.findByRole('table', { name: 'Promote students' })
    expect(within(table).getAllByRole('row')).toHaveLength(4) // header + 3

    // The next class by level is suggested.
    expect(screen.getByLabelText('New class')).toHaveValue(fake.seven.id)
    await userEvent.click(within(table).getByRole('checkbox', { name: 'Select all' }))
    await userEvent.click(within(table).getByRole('checkbox', { name: 'Bina Akter' })) // keep Bina back
    expect(screen.getByText('2 selected')).toBeInTheDocument()
    await chooseTarget()
    await userEvent.click(screen.getByLabelText('Number them 1, 2, 3… in this order'))
    await userEvent.click(screen.getByRole('button', { name: 'Promote students (2)' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/students'))
    expect(router.state.location.search).toMatchObject({
      academic_year_id: fake.next.id,
      section_id: fake.seven.sections[0]!.id,
    })
    expect(await screen.findByText('Students promoted: 2.')).toBeInTheDocument()
    expect(
      await within(screen.getByRole('table', { name: 'Students' })).findByRole('link', { name: /Chotu Mia/ }),
    ).toBeInTheDocument()

    const body = JSON.parse(fake.db.calls.find((c) => c.startsWith('POST promote'))!.slice('POST promote '.length))
    const ids = fake.db.enrollments.filter((e) => e.academic_year_id === fake.year.id)
    const enr = (name: string) =>
      ids.find((e) => e.student_id === fake.db.students.find((s) => s.full_name === name)!.id)!.id
    expect(body).toEqual({
      to_academic_year_id: fake.next.id,
      to_class_id: fake.seven.id,
      to_section_id: fake.seven.sections[0]!.id,
      roll_mode: 'sequential',
      items: [{ enrollment_id: enr('Asif Rahman') }, { enrollment_id: enr('Chotu Mia') }],
    })
  })

  it('manual rolls are checked and sent per student', async () => {
    const fake = setup()
    renderApp(fromUrl(fake))
    const table = await screen.findByRole('table', { name: 'Promote students' })
    await userEvent.click(within(table).getByRole('checkbox', { name: 'Asif Rahman' }))
    await chooseTarget()
    await userEvent.click(screen.getByLabelText('Type each new roll'))
    await userEvent.click(screen.getByRole('button', { name: 'Promote students (1)' }))
    expect(await screen.findByText('Enter a roll from 1 to 9999.')).toBeInTheDocument()

    await userEvent.type(screen.getByRole('spinbutton', { name: 'New roll for Asif Rahman' }), '12')
    await userEvent.click(screen.getByRole('button', { name: 'Promote students (1)' }))
    await waitFor(() => expect(fake.db.calls.some((c) => c.startsWith('POST promote'))).toBe(true))
    const body = JSON.parse(fake.db.calls.find((c) => c.startsWith('POST promote'))!.slice('POST promote '.length))
    expect(body.roll_mode).toBe('manual')
    expect(body.items).toEqual([{ enrollment_id: expect.any(String), roll: 12 }])
  })

  it('explains a student already enrolled in the new year', async () => {
    const fake = setup()
    const asif = fake.db.students.find((s) => s.full_name === 'Asif Rahman')!
    fake.db.enrollments.push({
      ...fake.db.enrollments.find((e) => e.student_id === asif.id)!,
      id: 'x',
      academic_year_id: fake.next.id,
      academic_year_name: '2027',
    })
    renderApp(fromUrl(fake))
    const table = await screen.findByRole('table', { name: 'Promote students' })
    await userEvent.click(within(table).getByRole('checkbox', { name: 'Asif Rahman' }))
    await chooseTarget()
    await userEvent.click(screen.getByRole('button', { name: 'Promote students (1)' }))
    expect(await screen.findByText('Some students are already enrolled in the new year.')).toBeInTheDocument()
  })

  it('asks for a class to start from', async () => {
    setup()
    renderApp('/students/promote')
    expect(await screen.findByText('Choose the class and section to promote from.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Promote students (0)' })).toBeDisabled()
  })

  it('needs a target year and section', async () => {
    const fake = setup()
    renderApp(fromUrl(fake))
    const table = await screen.findByRole('table', { name: 'Promote students' })
    await userEvent.click(within(table).getByRole('checkbox', { name: 'Asif Rahman' }))
    await userEvent.click(screen.getByRole('button', { name: 'Promote students (1)' }))
    expect(await screen.findByText('Choose the new year and section.')).toBeInTheDocument()
  })
})
