import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ATTENDANCE_ADMIN, ATTENDANCE_TEACHER, fakeAttendanceApi } from '@/test/attendance-fake'
import { meBody, renderApp, sessionHandlers } from '@/test/render-app'

const TODAY = '2026-03-10'

function setup({ role = 'admin' as 'admin' | 'teacher' } = {}) {
  sessionHandlers({
    signedIn: true,
    me: meBody({ permissions: role === 'admin' ? ATTENDANCE_ADMIN : ATTENDANCE_TEACHER }),
  })
  const fake = fakeAttendanceApi({ today: TODAY, role })
  const [a, b] = fake.six.sections
  fake.admit('Rafiq Islam', a!.id, 1, { name_bn: 'রফিক ইসলাম' })
  fake.admit('Ayesha Siddika', a!.id, 2)
  fake.admit('Tanvir Ahmed', a!.id, 3)
  fake.admit('Mim Akter', b!.id, 1)
  return { fake, a: a!, b: b! }
}

const status = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}: `) })
const bar = () => screen.getByRole('region', { name: 'Attendance totals' })
const lastPut = (fake: ReturnType<typeof setup>['fake']) =>
  JSON.parse(
    fake.attendance.calls
      .filter((c) => c.startsWith('PUT register'))
      .at(-1)!
      .split(' ')
      .slice(3)
      .join(' '),
  )

// The server's "today" is 10 Mar 2026 in Dhaka; only Date is faked, so
// timers, MSW and userEvent run normally.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-03-10T06:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('attendance register', () => {
  it('opens the first section today with everyone present, and saves the whole register', async () => {
    const { fake, a } = setup()
    renderApp('/attendance')
    expect(await screen.findByRole('heading', { name: 'Class 6 · A · 10 Mar 2026' })).toBeInTheDocument()
    expect(screen.getByLabelText('Section')).toHaveValue(a.id)
    expect(screen.getByLabelText('Date')).toHaveValue(TODAY)
    expect(screen.getByText(/Everyone starts as present/)).toBeInTheDocument()
    expect(status('Rafiq Islam')).toHaveTextContent('Present')
    expect(within(bar()).getByText('Present 3')).toBeInTheDocument()
    expect(within(bar()).getByText('Not saved yet')).toBeInTheDocument()

    await userEvent.click(within(bar()).getByRole('button', { name: 'Save attendance' }))
    expect(await screen.findByText('Attendance saved for Class 6 · A, 10 Mar 2026.')).toBeInTheDocument()
    expect(lastPut(fake).map((r: { status: string }) => r.status)).toEqual(['present', 'present', 'present'])
    expect(await within(bar()).findByText('All saved')).toBeInTheDocument()
    expect(screen.getByText('3 marked · 100% attendance')).toBeInTheDocument()
    expect(within(bar()).getByRole('button', { name: 'Save attendance' })).toBeDisabled()
  })

  it('tap cycles present -> absent -> late -> leave; counts and changes follow', async () => {
    setup()
    renderApp('/attendance')
    await screen.findByRole('table', { name: 'Attendance register, Class 6 · A' })
    const ayesha = () => status('Ayesha Siddika')
    await userEvent.click(ayesha())
    expect(ayesha()).toHaveTextContent('Absent')
    expect(within(bar()).getByText('Absent 1')).toBeInTheDocument()
    expect(within(bar()).getByText('1 unsaved change(s)')).toBeInTheDocument()
    await userEvent.click(ayesha())
    expect(ayesha()).toHaveTextContent('Late')
    await userEvent.click(ayesha())
    expect(ayesha()).toHaveTextContent('Leave')
    await userEvent.click(ayesha())
    expect(ayesha()).toHaveTextContent('Present')
    expect(within(bar()).getByText('Not saved yet')).toBeInTheDocument() // back to the start: no change
  })

  it('keyboard: one tab stop, arrows move, P/A/L/V set a status and go to the next student', async () => {
    const { fake } = setup()
    renderApp('/attendance')
    await screen.findByRole('table', { name: 'Attendance register, Class 6 · A' })
    expect(status('Rafiq Islam')).toHaveAttribute('tabindex', '0')
    expect(status('Ayesha Siddika')).toHaveAttribute('tabindex', '-1')

    status('Rafiq Islam').focus()
    await userEvent.keyboard('{ArrowDown}')
    expect(status('Ayesha Siddika')).toHaveFocus()
    await userEvent.keyboard('a')
    expect(status('Ayesha Siddika')).toHaveTextContent('Absent')
    expect(status('Tanvir Ahmed')).toHaveFocus()
    await userEvent.keyboard('l')
    expect(status('Tanvir Ahmed')).toHaveTextContent('Late')
    await userEvent.keyboard('{Home}v')
    expect(status('Rafiq Islam')).toHaveTextContent('Leave')
    expect(screen.getByText('Rafiq Islam: Leave', { selector: '[aria-live]' })).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText('Remarks for Ayesha Siddika'), 'fever')
    await userEvent.click(within(bar()).getByRole('button', { name: 'Save attendance' }))
    await screen.findByText(/Attendance saved/)
    expect(lastPut(fake)).toEqual([
      { enrollment_id: expect.any(String), status: 'leave' },
      { enrollment_id: expect.any(String), status: 'absent', remarks: 'fever' },
      { enrollment_id: expect.any(String), status: 'late' },
    ])
  })

  it('shows the save at once, and goes back to the changes if it fails', async () => {
    const { fake } = setup()
    fake.mark(fake.six.sections[0]!.id, TODAY, {}) // already saved: all present
    renderApp('/attendance')
    await screen.findByRole('table', { name: 'Attendance register, Class 6 · A' })

    // Optimistic: while the server is still answering, the change is shown as saved.
    let release!: () => void
    fake.attendance.hold = new Promise((r) => (release = r))
    await userEvent.click(status('Tanvir Ahmed'))
    await userEvent.click(within(bar()).getByRole('button', { name: 'Save attendance' }))
    expect(await within(bar()).findByText('All saved')).toBeInTheDocument()
    expect(status('Tanvir Ahmed')).toHaveTextContent('Absent')
    release()
    await screen.findByText(/Attendance saved/)
    fake.attendance.hold = null

    // A failed save puts the register back and keeps the change to try again.
    fake.attendance.failNextPut = () =>
      HttpResponse.json({ error: { code: 'x', message: 'x', details: {} } }, { status: 500 })
    await userEvent.click(status('Rafiq Islam'))
    await userEvent.click(within(bar()).getByRole('button', { name: 'Save attendance' }))
    expect(await screen.findByText('The server had a problem. Please try again.')).toBeInTheDocument()
    expect(status('Rafiq Islam')).toHaveTextContent('Absent')
    expect(within(bar()).getByText('1 unsaved change(s)')).toBeInTheDocument()
  })

  it('asks before leaving with unsaved changes, and when switching section', async () => {
    const { b } = setup()
    const { router } = renderApp('/attendance')
    await screen.findByRole('table', { name: 'Attendance register, Class 6 · A' })
    await userEvent.click(status('Rafiq Islam'))

    await userEvent.selectOptions(screen.getByLabelText('Section'), 'Class 6 · B')
    const confirm = await screen.findByRole('alertdialog', { name: 'You have unsaved changes.' })
    await userEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }))
    expect(status('Rafiq Islam')).toHaveTextContent('Absent')

    await userEvent.click(screen.getByRole('link', { name: 'Daily report' }))
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Discard' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/attendance/daily'))
    expect(b.name).toBe('B')
  })

  it('an admin can open and change a past day', async () => {
    const { fake, a } = setup()
    fake.mark(a.id, '2026-03-09', { 2: 'absent' }, { 2: 'fever' })
    renderApp(`/attendance?section_id=${a.id}&date=2026-03-09`)
    expect(await screen.findByRole('heading', { name: 'Class 6 · A · 9 Mar 2026' })).toBeInTheDocument()
    expect(status('Ayesha Siddika')).toHaveTextContent('Absent')
    expect(screen.getByLabelText('Remarks for Ayesha Siddika')).toHaveValue('fever')
    expect(screen.getByText('3 marked · 66.67% attendance')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next day' })).toBeEnabled()
    expect(within(bar()).getByText('All saved')).toBeInTheDocument()
  })
})

describe('attendance for a teacher', () => {
  it('lists only their sections, opens their class-teacher section, and keeps past days read-only', async () => {
    const { fake, a, b } = setup({ role: 'teacher' })
    fake.db.allowedSections = [a.id, b.id]
    fake.attendance.mySections = [
      [a.id, false],
      [b.id, true],
    ]
    const { router } = renderApp('/attendance')
    expect(await screen.findByRole('heading', { name: 'Class 6 · B · 10 Mar 2026' })).toBeInTheDocument()
    expect(
      within(screen.getByLabelText('Section'))
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Class 6 · A', 'Class 6 · B'])

    await userEvent.click(screen.getByRole('button', { name: 'Previous day' }))
    await waitFor(() => expect(router.state.location.search).toMatchObject({ date: '2026-03-09' }))
    expect(await screen.findByText('Only an admin can change attendance of a past day.')).toBeInTheDocument()
    expect(screen.getByText('Not marked')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Attendance totals' })).not.toBeInTheDocument()
  })

  it('explains a section that is not theirs', async () => {
    const { fake, a, b } = setup({ role: 'teacher' })
    fake.db.allowedSections = [a.id]
    fake.attendance.mySections = [[a.id, true]]
    renderApp(`/attendance?section_id=${b.id}`)
    expect(await screen.findByText('You are not assigned to this section.')).toBeInTheDocument()
  })

  it('a staff login with no sections is told so', async () => {
    setup({ role: 'teacher' })
    renderApp('/attendance')
    expect(
      await screen.findByText("You aren't assigned to any section this year. Ask the school admin."),
    ).toBeInTheDocument()
  })
})
