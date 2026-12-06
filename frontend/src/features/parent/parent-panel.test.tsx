import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { meBody, renderApp, sessionHandlers } from '@/test/render-app'
import { fakeParentApi, GUARDIAN, RAFIQ, STRANGER, SUMAIYA } from '@/test/parent-fake'

// "Today" is Sunday 15 March 2026 in Dhaka (the fake API's date too).
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-03-15T05:00:00Z'))
})
afterEach(() => vi.useRealTimers())

function setup() {
  sessionHandlers({ signedIn: true, me: meBody({ roles: ['guardian'], permissions: GUARDIAN, name: 'Jamal Islam' }) })
  return fakeParentApi()
}

describe('Parents panel menu', () => {
  it('shows the parent menu in the sidebar and the main pages in the bottom bar', async () => {
    setup()
    renderApp('/portal')
    const nav = await screen.findByRole('navigation', { name: 'Main navigation' })
    const labels = within(nav)
      .getAllByRole('link')
      .map((l) => l.textContent)
    expect(labels).toEqual(['Dashboard', 'My children', 'Attendance', 'Class routine', 'My profile', 'Settings'])
    expect(within(nav).getByRole('link', { name: 'Dashboard' })).toHaveAttribute('aria-current', 'page')

    const bottom = screen.getByRole('navigation', { name: 'Portal navigation' })
    expect(
      within(bottom)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['Dashboard', 'My children', 'Attendance', 'Class routine'])
  })

  it('the account menu has the parent profile, change password (in the portal) and sign out', async () => {
    setup()
    renderApp('/portal')
    await userEvent.click(await screen.findByRole('button', { name: 'Account menu' }))
    expect(await screen.findByRole('menuitem', { name: /My profile/ })).toHaveAttribute('href', '/portal/profile')
    expect(screen.getByRole('menuitem', { name: /Change password/ })).toHaveAttribute('href', '/portal/password')
    expect(screen.getByRole('menuitem', { name: /Sign out/ })).toBeInTheDocument()
  })
})

describe('Parents panel dashboard', () => {
  it('shows the guardian, the first child and their day', async () => {
    setup()
    renderApp('/portal')
    expect(await screen.findByRole('heading', { name: 'Welcome, Jamal Islam' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Rafiq Islam' })).toBeInTheDocument()
    expect(screen.getByText('20260001')).toBeInTheDocument()
    expect(screen.getByText('Today: Late')).toBeInTheDocument()
    // In the stat tile and the month summary.
    expect(screen.getAllByText('91.67%').length).toBe(2)

    const today = screen.getByRole('region', { name: "Today's classes" })
    expect(within(today).getByText('Bangla')).toBeInTheDocument()
    const next = within(today).getByText('Mathematics').closest('li')!
    expect(next).toHaveAttribute('aria-current', 'time')

    expect(screen.getByText('Parents meeting on Thursday')).toBeInTheDocument()
    expect(screen.getByText('Sports Day')).toBeInTheDocument()
  })

  it('switches to another child through the URL', async () => {
    setup()
    const { router } = renderApp('/portal')
    const switcher = await screen.findByRole('group', { name: 'Choose a child' })
    expect(within(switcher).getByRole('button', { name: /Rafiq Islam/ })).toHaveAttribute('aria-pressed', 'true')

    await userEvent.click(within(switcher).getByRole('button', { name: /Sumaiya Islam/ }))
    await waitFor(() => expect(router.state.location.search).toEqual({ student: SUMAIYA }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Sumaiya Islam' })).toBeInTheDocument()
    expect(screen.getByText('Today: not marked yet')).toBeInTheDocument()
    expect(screen.getByText(/Next class: Monday, 16 Mar, 08:00 · Physics/)).toBeInTheDocument()
  })

  it('a guardian without linked children is told to contact the office', async () => {
    const { db } = setup()
    db.me.children = []
    renderApp('/portal')
    expect(await screen.findByText('No children linked yet')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Choose a child' })).not.toBeInTheDocument()
  })

  it('a child not enrolled this year shows no attendance or classes, only notices and events', async () => {
    const { db } = setup()
    db.notEnrolled.add(RAFIQ)
    renderApp('/portal')
    expect(await screen.findByRole('heading', { level: 2, name: 'Rafiq Islam' })).toBeInTheDocument()
    expect(screen.getAllByText('Not enrolled this year').length).toBeGreaterThan(0)
    expect(screen.queryByText('Attendance this month')).not.toBeInTheDocument()
    expect(screen.getByText('Sports Day')).toBeInTheDocument()
  })
})

describe('My children and a child profile', () => {
  it('lists the children and opens a profile, read-only with the correction hint', async () => {
    setup()
    const { router } = renderApp('/portal/children')
    expect(await screen.findByRole('heading', { level: 1, name: 'My children' })).toBeInTheDocument()
    const cards = screen.getAllByRole('listitem').filter((li) => within(li).queryByRole('heading', { level: 2 }))
    expect(cards.map((c) => within(c).getByRole('heading', { level: 2 }).textContent)).toEqual([
      'Rafiq Islam',
      'Sumaiya Islam',
    ])
    expect(within(cards[1]!).getByText('Class 9 · A')).toBeInTheDocument()

    await userEvent.click(within(cards[0]!).getByRole('link', { name: 'Profile' }))
    await waitFor(() => expect(router.state.location.pathname).toBe(`/portal/children/${RAFIQ}`))
    expect(await screen.findByRole('heading', { level: 1, name: 'Rafiq Islam' })).toBeInTheDocument()
    expect(screen.getByText('Something wrong? Please contact the school office to correct it.')).toBeInTheDocument()
    expect(screen.getByText('B+')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Edit/ })).not.toBeInTheDocument()
  })

  it("someone else's child is simply not found", async () => {
    setup()
    renderApp(`/portal/children/${STRANGER}`)
    expect(await screen.findByText('Child not found')).toBeInTheDocument()
  })
})

describe('Attendance', () => {
  it("shows the month's days and counts, and moves between months in the URL", async () => {
    const { db } = setup()
    const { router } = renderApp('/portal/attendance')
    expect(await screen.findByText('Fever')).toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'Month calendar' })).toBeInTheDocument()
    expect(screen.getByLabelText('2 Mar 2026: Absent')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next month' })).toBeDisabled()

    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }))
    await waitFor(() => expect(router.state.location.search).toEqual({ month: '2026-02' }))
    expect(await screen.findByLabelText('10 Feb 2026: Present')).toBeInTheDocument()
    expect(db.attendanceRequests.at(-1)).toEqual({ id: RAFIQ, month: '2026-02' })
  })

  it('says so when the chosen child is not enrolled this year', async () => {
    const { db } = setup()
    db.notEnrolled.add(SUMAIYA)
    renderApp(`/portal/attendance?student=${SUMAIYA}`)
    expect(await screen.findByText('Sumaiya Islam is not enrolled this year')).toBeInTheDocument()
  })
})

describe('Class routine', () => {
  it('shows the next class and the week, read-only', async () => {
    setup()
    renderApp(`/portal/routine?student=${RAFIQ}`)
    expect(await screen.findByText('Next class: today at 11:30 · Mathematics (Karim Hossain)')).toBeInTheDocument()
    expect(screen.getAllByText('English').length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: /Add/ })).not.toBeInTheDocument()
  })
})

describe('My profile', () => {
  it("shows the guardian's details, the correction hint and their children", async () => {
    setup()
    renderApp('/portal/profile')
    expect(await screen.findByRole('heading', { level: 2, name: 'Jamal Islam' })).toBeInTheDocument()
    expect(screen.getByText('01711000101')).toBeInTheDocument()
    expect(screen.getByText('Businessman')).toBeInTheDocument()
    expect(screen.getByText('To change your details, please contact the school office.')).toBeInTheDocument()
    const kids = screen.getByRole('region', { name: 'My children' })
    expect(within(kids).getByRole('link', { name: /Sumaiya Islam/ })).toHaveAttribute(
      'href',
      `/portal/children/${SUMAIYA}`,
    )
  })
})
