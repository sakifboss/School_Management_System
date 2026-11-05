import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw'
import { describe, expect, it } from 'vitest'

import { apiUrl, server } from '@/test/msw'
import { apiError, meBody, renderApp, sessionHandlers } from '@/test/render-app'
import { fakeStaffApi, STAFF_ADMIN } from '@/test/staff-fake'

function setup() {
  sessionHandlers({ signedIn: true, me: meBody({ permissions: STAFF_ADMIN }) })
  const fake = fakeStaffApi()
  const karim = fake.addStaff('Karim Hossain', 'teacher', { employee_code: 'T-001' })
  const farhana = fake.addStaff('Farhana Yasmin', 'teacher', { employee_code: 'T-002' })
  fake.makeClassTeacher(karim.id, fake.six.sections[0]!.id)
  return { fake, karim, farhana }
}

const select = (section: string) => screen.getByRole('combobox', { name: `Class teacher of ${section}` })

describe('class teachers', () => {
  it('lists every section with its class teacher', async () => {
    setup()
    renderApp('/staff/class-teachers')
    const table = await screen.findByRole('table', { name: 'Class teachers' })
    expect(within(table).getAllByRole('row')).toHaveLength(4) // header + 6A, 6B, 7A
    expect(select('Class 6 · A')).toHaveDisplayValue('Karim Hossain (T-001)')
    expect(select('Class 6 · B')).toHaveDisplayValue('Not assigned')
    expect(screen.getByText(/1 of 3 assigned/)).toBeInTheDocument()
  })

  it('sets, replaces and removes class teachers in one save', async () => {
    const { fake, farhana } = setup()
    renderApp('/staff/class-teachers')
    await screen.findByRole('table', { name: 'Class teachers' })
    await userEvent.selectOptions(select('Class 6 · B'), 'Farhana Yasmin (T-002)')
    await userEvent.selectOptions(select('Class 6 · A'), 'Not assigned')
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByText('Saved class teachers for 2 section(s).')).toBeInTheDocument()
    expect(fake.db.calls).toContain(`PUT class-teacher B {"staff_id":"${farhana.id}"}`)
    expect(fake.db.calls).toContain('DELETE class-teacher A')
    await waitFor(() => expect(select('Class 6 · A')).toHaveDisplayValue('Not assigned'))
    expect(select('Class 6 · B')).toHaveDisplayValue('Farhana Yasmin (T-002)')
    expect(fake.db.classTeachers.map((c) => c.staff_name)).toEqual(['Farhana Yasmin'])
  })

  it('works on another year from the URL', async () => {
    const { fake, farhana } = setup()
    renderApp(`/staff/class-teachers?academic_year_id=${fake.next.id}`)
    await screen.findByRole('table', { name: 'Class teachers' })
    expect(screen.getByLabelText('Academic year')).toHaveValue(fake.next.id)
    expect(select('Class 6 · A')).toHaveDisplayValue('Not assigned') // 2026's teacher isn't 2027's
    await userEvent.selectOptions(select('Class 7 · A'), 'Farhana Yasmin (T-002)')
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await screen.findByText('Saved class teachers for 1 section(s).')
    expect(fake.db.calls).toContain(
      `PUT class-teacher A {"staff_id":"${farhana.id}","academic_year_id":"${fake.next.id}"}`,
    )
  })

  it('explains a missing active year', async () => {
    const { fake } = setup()
    fake.academics.db.years.forEach((y) => (y.is_active = false))
    // The API answers 404 no_active_academic_year when no year is given.
    server.use(http.get(apiUrl('/api/v1/class-teachers'), () => apiError(404, 'no_active_academic_year')))
    renderApp('/staff/class-teachers')
    expect(
      await screen.findByText('No academic year is active. Activate one in Academic settings.'),
    ).toBeInTheDocument()
  })
})
