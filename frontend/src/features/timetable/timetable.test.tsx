import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { meBody, renderApp, sessionHandlers } from '@/test/render-app'
import { fakeTimetableApi, TIMETABLE_ADMIN, TIMETABLE_TEACHER } from '@/test/timetable-fake'

function setup(permissions = TIMETABLE_ADMIN) {
  sessionHandlers({ signedIn: true, me: meBody({ permissions }) })
  const fake = fakeTimetableApi()
  const [a, b] = fake.six.sections
  const karim = fake.addStaff('Karim Hossain')
  const shirin = fake.addStaff('Shirin Akter')
  fake.assign(karim.id, a!.id, fake.math.id)
  fake.assign(shirin.id, a!.id, fake.bangla.id)
  fake.assign(karim.id, b!.id, fake.math.id)
  const p1 = fake.addPeriod('1st period', '08:00', '08:45')
  const p2 = fake.addPeriod('2nd period', '08:45', '09:30')
  fake.addPeriod('Tiffin', '09:30', '10:00', true)
  const r101 = fake.addRoom('Room 101')
  fake.addRoom('Lab')
  // 6A: Bangla on Saturday 1st; 6B: Karim's Mathematics on Sunday 2nd.
  const bangla = fake.place({
    day: 'sat',
    period_id: p1.id,
    section_id: a!.id,
    subject_id: fake.bangla.id,
    staff_id: shirin.id,
    room_id: r101.id,
  })
  fake.place({
    day: 'sun',
    period_id: p2.id,
    section_id: b!.id,
    subject_id: fake.math.id,
    staff_id: karim.id,
    room_id: null,
  })
  return { fake, a: a!, b: b!, karim, shirin, p1, p2, r101, bangla }
}

const posts = (fake: ReturnType<typeof setup>['fake'], verb: 'POST' | 'PUT') =>
  fake.timetable.calls
    .filter((c) => c.startsWith(`${verb} entry`))
    .map((c) => JSON.parse(c.slice(`${verb} entry `.length)))

afterEach(() => vi.restoreAllMocks())

describe('timetable grid', () => {
  it('shows the first section as days x periods with breaks, and adds a class with its assigned teacher', async () => {
    const { fake, a, karim, p2, r101 } = setup()
    const { router } = renderApp('/timetable')
    const grid = await screen.findByRole('table', { name: 'Routine of Class 6 · A' })
    expect(screen.getByLabelText('Section', { selector: 'select' })).toHaveValue(a.id)
    expect(
      within(grid)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Day', '1st period08:00–08:45', '2nd period08:45–09:30', 'Tiffin09:30–10:00'])
    expect(
      within(grid)
        .getAllByRole('rowheader')
        .map((h) => h.textContent),
    ).toEqual(['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'])
    expect(within(screen.getByRole('cell', { name: 'Saturday, 1st period' })).getByText('Bangla')).toBeInTheDocument()
    expect(within(grid).getAllByText('Break')).toHaveLength(6)

    await userEvent.click(screen.getByRole('button', { name: 'Add a class on Monday, 2nd period' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add a class' })
    expect(within(dialog).getByLabelText('Day')).toHaveValue('mon')
    expect(within(dialog).getByLabelText('Period')).toHaveValue(p2.id)
    expect(within(dialog).queryAllByRole('option', { name: /Tiffin/ })).toHaveLength(0) // no classes in a break
    await userEvent.selectOptions(within(dialog).getByLabelText('Subject'), '109 · Mathematics')
    await waitFor(() => expect(within(dialog).getByLabelText('Teacher')).toHaveValue(karim.id)) // assigned teacher
    await userEvent.selectOptions(within(dialog).getByLabelText('Room'), 'Room 101')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Class added.')).toBeInTheDocument()
    expect(posts(fake, 'POST')).toEqual([
      {
        day: 'mon',
        period_id: p2.id,
        section_id: a.id,
        subject_id: fake.math.id,
        staff_id: karim.id,
        room_id: r101.id,
      },
    ])
    expect(
      await within(screen.getByRole('cell', { name: 'Monday, 2nd period' })).findByText('Mathematics'),
    ).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/timetable')
  })

  it('a move into a busy slot is refused: the dialog and the slot both say who is there', async () => {
    const { fake, p1, p2 } = setup()
    // Karim's 6A Mathematics on Sunday 1st, then try to move it to Sunday 2nd (he is in 6B then).
    fake.place({
      day: 'sun',
      period_id: p1.id,
      section_id: fake.six.sections[0]!.id,
      subject_id: fake.math.id,
      staff_id: fake.db.staff[0]!.id,
      room_id: null,
    })
    renderApp('/timetable')
    await userEvent.click(await screen.findByRole('button', { name: 'Change Mathematics' }))
    const dialog = await screen.findByRole('dialog', { name: 'Change or move a class' })
    await userEvent.selectOptions(within(dialog).getByLabelText('Period'), p2.id)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))

    const sentence = 'Karim Hossain already teaches Class 6 · B (Mathematics) on Sunday, 2nd period.'
    expect(await within(dialog).findByText(sentence)).toBeInTheDocument()
    expect(posts(fake, 'PUT')).toHaveLength(1)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    const cell = screen.getByRole('cell', { name: 'Sunday, 2nd period' })
    expect(cell).toHaveAttribute('data-slot-error', 'true')
    expect(within(cell).getByRole('alert')).toHaveTextContent(sentence)
    // The class is still where it was.
    expect(
      within(screen.getByRole('cell', { name: 'Sunday, 1st period' })).getByText('Mathematics'),
    ).toBeInTheDocument()
    await userEvent.click(within(cell).getByRole('button', { name: 'Dismiss' }))
    expect(cell).not.toHaveAttribute('data-slot-error')
  })

  it('removes a class', async () => {
    const { fake } = setup()
    renderApp('/timetable')
    await userEvent.click(await screen.findByRole('button', { name: 'Remove Bangla' }))
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() =>
      expect(
        within(screen.getByRole('cell', { name: 'Saturday, 1st period' })).queryByText('Bangla'),
      ).not.toBeInTheDocument(),
    )
    expect(fake.timetable.calls).toContain('DELETE entry')
  })

  it('switches to a teacher or a room routine, read-only, and downloads the PDF', async () => {
    const saved: string[] = []
    URL.createObjectURL = vi.fn(() => 'blob:fake')
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push(this.download)
    })
    const { fake, karim, r101 } = setup()
    const { router } = renderApp('/timetable')
    await screen.findByRole('table', { name: 'Routine of Class 6 · A' })
    await userEvent.click(screen.getByRole('button', { name: 'Download PDF' }))
    await waitFor(() => expect(saved).toEqual(['routine-class-6-a.pdf']))

    await userEvent.selectOptions(screen.getByLabelText('Show'), 'Teacher')
    await waitFor(() => expect(router.state.location.search).toMatchObject({ staff_id: expect.any(String) }))
    await userEvent.selectOptions(screen.getByLabelText('Teacher', { selector: 'select' }), 'Karim Hossain')
    const grid = await screen.findByRole('table', { name: 'Routine of Karim Hossain' })
    const cell = within(grid).getByRole('cell', { name: 'Sunday, 2nd period' })
    expect(cell).toHaveTextContent('MathematicsClass 6 · B') // a teacher's card names the section
    expect(within(grid).queryByRole('button', { name: /^Move / })).not.toBeInTheDocument()
    expect(screen.getByText('To change the routine, open a section.')).toBeInTheDocument()
    expect(router.state.location.search).toEqual({ staff_id: karim.id })

    await userEvent.selectOptions(screen.getByLabelText('Show'), 'Room')
    await userEvent.selectOptions(screen.getByLabelText('Room', { selector: 'select' }), 'Room 101')
    expect(await screen.findByRole('table', { name: 'Routine of Room 101' })).toBeInTheDocument()
    expect(router.state.location.search).toEqual({ room_id: r101.id })

    fake.timetable.pdfUnavailable = true
    await userEvent.click(screen.getByRole('button', { name: 'Download PDF' }))
    expect(await screen.findByText('PDF routines are not set up on the server yet.')).toBeInTheDocument()
  })

  it("a teacher opens on their own week and can't edit or reach setup", async () => {
    const { fake, karim } = setup(TIMETABLE_TEACHER)
    fake.timetable.me = karim.id
    const { router } = renderApp('/timetable')
    expect(await screen.findByRole('table', { name: 'Routine of Karim Hossain' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Add a class/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Periods & rooms' })).not.toBeInTheDocument()
    await router.navigate({ to: '/timetable/setup' })
    await waitFor(() => expect(router.state.location.pathname).toBe('/forbidden'))
  })
})

describe('timetable setup', () => {
  it('adds periods and rooms with checks, and explains a period in use', async () => {
    const { fake } = setup()
    renderApp('/timetable/setup')
    await userEvent.click(await screen.findByRole('button', { name: 'Add period' }))
    let dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('Name'), '3rd period')
    await userEvent.type(within(dialog).getByLabelText('Starts'), '10:45')
    await userEvent.type(within(dialog).getByLabelText('Ends'), '10:00')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText('Must be after the start.')).toBeInTheDocument()
    await userEvent.clear(within(dialog).getByLabelText('Ends'))
    await userEvent.type(within(dialog).getByLabelText('Ends'), '11:30')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(fake.timetable.calls).toContain(
      `POST period ${JSON.stringify({ name: '3rd period', start_time: '10:45', end_time: '11:30', is_break: false })}`,
    )
    expect(within(screen.getByRole('table', { name: 'Periods' })).getByText('10:45–11:30')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Add room' }))
    dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('Name'), 'lab')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText('A room with this name already exists.')).toBeInTheDocument()
    await userEvent.clear(within(dialog).getByLabelText('Name'))
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Room 201')
    await userEvent.type(within(dialog).getByLabelText('Seats'), '40')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(fake.timetable.calls).toContain(`POST room ${JSON.stringify({ name: 'Room 201', capacity: 40 })}`),
    )

    await userEvent.click(screen.getByRole('button', { name: 'Delete 1st period' }))
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('Classes are set in this period. Move or remove them first.')).toBeInTheDocument()
  })
})
