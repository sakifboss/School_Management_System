import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ATTENDANCE_ADMIN, fakeAttendanceApi } from '@/test/attendance-fake'
import { meBody, renderApp, sessionHandlers } from '@/test/render-app'
import { STUDENTS_ADMIN } from '@/test/students-fake'

const TODAY = '2026-03-10'

function setup(permissions = ATTENDANCE_ADMIN) {
  sessionHandlers({ signedIn: true, me: meBody({ permissions }) })
  const fake = fakeAttendanceApi({ today: TODAY })
  const [a, b] = fake.six.sections
  const rafiq = fake.admit('Rafiq Islam', a!.id, 1)
  fake.admit('Ayesha Siddika', a!.id, 2)
  fake.admit('Tanvir Ahmed', a!.id, 3)
  fake.admit('Mim Akter', b!.id, 1)
  fake.mark(a!.id, TODAY, { 2: 'absent', 3: 'late' })
  fake.mark(a!.id, '2026-03-09', { 1: 'leave' }, { 1: 'family wedding' })
  fake.mark(a!.id, '2026-02-15', { 1: 'absent' })
  return { fake, a: a!, b: b!, rafiq }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-03-10T06:00:00Z'))
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('daily report', () => {
  it('shows every section with counts, not-marked students and the API percentage', async () => {
    const { a } = setup()
    renderApp('/attendance/daily')
    const table = await screen.findByRole('table', { name: 'Attendance on 10 Mar 2026' })
    const row6a = within(table).getByRole('link', { name: 'Class 6 · A' }).closest('tr')!
    expect(
      within(row6a)
        .getAllByRole('cell')
        .map((c) => c.textContent),
    ).toEqual(['Class 6 · A', '3', '1', '1', '1', '0', '0', '66.67%'])
    const row6b = within(table).getByRole('link', { name: 'Class 6 · B' }).closest('tr')!
    expect(within(row6b).getAllByRole('cell').at(-2)).toHaveTextContent('1') // Mim not marked
    expect(within(row6b).getAllByRole('cell').at(-1)).toHaveTextContent('—')
    expect(within(row6a).getByRole('link')).toHaveAttribute('href', `/attendance?section_id=${a.id}&date=${TODAY}`)
  })

  it('filters by class and date through the URL', async () => {
    const { fake } = setup()
    const { router } = renderApp('/attendance/daily')
    await screen.findByRole('table', { name: 'Attendance on 10 Mar 2026' })
    await userEvent.selectOptions(screen.getByLabelText('Class'), 'Class 7')
    await waitFor(() => expect(router.state.location.search).toMatchObject({ class_id: fake.seven.id }))
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Class 6 · A' })).toBeNull())
    await userEvent.click(screen.getByRole('button', { name: 'Previous day' }))
    expect(await screen.findByRole('table', { name: 'Attendance on 9 Mar 2026' })).toBeInTheDocument()
  })
})

describe('monthly report', () => {
  it('lists per-student totals for the month and downloads the API CSV', async () => {
    const saved: string[] = []
    URL.createObjectURL = vi.fn(() => 'blob:fake')
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push(this.download)
    })
    const { fake } = setup()
    renderApp('/attendance/monthly')
    const table = await screen.findByRole('table', { name: 'Monthly attendance, Class 6 · A · March 2026' })
    const rafiq = within(table).getByText('Rafiq Islam').closest('tr')!
    // 2 days: present (10th) + leave (9th) -> 1 / (2 - 1) = 100%
    expect(
      within(rafiq)
        .getAllByRole('cell')
        .map((c) => c.textContent),
    ).toEqual(['1', 'Rafiq Islam', '1', '0', '0', '1', '2', '100%'])
    expect(
      within(screen.getByLabelText('Month'))
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['March 2026', 'February 2026', 'January 2026'])

    await userEvent.click(screen.getByRole('button', { name: 'Download CSV' }))
    await waitFor(() => expect(saved).toEqual(['attendance-Class-6-A-2026-03.csv']))
    expect(fake.attendance.calls).toContain('GET monthly csv 2026-03')
  })

  it('switches month through the URL', async () => {
    setup()
    const { router } = renderApp('/attendance/monthly')
    await screen.findByRole('table', { name: /March 2026/ })
    await userEvent.selectOptions(screen.getByLabelText('Month'), 'February 2026')
    await waitFor(() => expect(router.state.location.search).toMatchObject({ month: '2026-02' }))
    const table = await screen.findByRole('table', { name: 'Monthly attendance, Class 6 · A · February 2026' })
    const rafiq = within(table).getByText('Rafiq Islam').closest('tr')!
    expect(within(rafiq).getAllByRole('cell').at(-1)).toHaveTextContent('0%')
  })
})

describe('student profile: attendance tab', () => {
  it("shows the month's totals and each marked day", async () => {
    const { fake, rafiq } = setup([...ATTENDANCE_ADMIN, 'students:write'])
    renderApp(`/students/${rafiq.id}?tab=attendance`)
    expect(await screen.findByRole('link', { name: 'Attendance', current: 'page' })).toBeInTheDocument()
    const days = await screen.findByRole('table', { name: 'Attendance' })
    expect(
      within(days)
        .getAllByRole('row')
        .map((r) => r.textContent),
    ).toEqual(['DateStatusRemarks', '10 Mar 2026Present—', '9 Mar 2026Leavefamily wedding'])
    expect(screen.getByText('100%')).toBeInTheDocument()
    expect(fake.attendance.calls).toContain('GET student 2026-03-01..2026-03-10')

    await userEvent.selectOptions(screen.getByLabelText('Month'), 'February 2026')
    expect(await screen.findByText('0%')).toBeInTheDocument()
    expect(fake.attendance.calls).toContain('GET student 2026-02-01..2026-02-28')
  })

  it('is hidden without attendance:read (an accountant)', async () => {
    const { rafiq } = setup(STUDENTS_ADMIN)
    renderApp(`/students/${rafiq.id}?tab=attendance`)
    await screen.findByRole('heading', { level: 1, name: 'Rafiq Islam' })
    expect(screen.queryByRole('link', { name: 'Attendance' })).not.toBeInTheDocument()
    expect(screen.getByText('Gender')).toBeInTheDocument() // the overview instead
  })
})
