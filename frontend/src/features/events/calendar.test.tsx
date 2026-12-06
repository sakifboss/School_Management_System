import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { EVENTS_MANAGER, EVENTS_READER, fakeEventsApi } from '@/test/events-fake'
import { meBody, renderApp, sessionHandlers } from '@/test/render-app'

// "Now" is 10 Mar 2026, 12:00 in Dhaka (06:00 UTC).
const NOW = '2026-03-10T06:00:00Z'

function setup({ manager = true } = {}) {
  sessionHandlers({ signedIn: true, me: meBody({ permissions: manager ? EVENTS_MANAGER : EVENTS_READER }) })
  const fake = fakeEventsApi()
  fake.add({ title: 'Independence Day', category: 'holiday', start_date: '2026-03-26' })
  fake.add({
    title: 'Staff meeting',
    category: 'meeting',
    start_date: '2026-03-11',
    start_time: '14:30',
    end_time: '15:30',
    location: 'Staff room',
    audience_roles: ['teacher'],
  })
  fake.add({ title: 'Science fair', category: 'academic', start_date: '2026-03-30', end_date: '2026-04-01' })
  return fake
}

const bodies = (fake: ReturnType<typeof setup>, verb: 'POST' | 'PUT') =>
  fake.db.calls.filter((c) => c.startsWith(`${verb} event`)).map((c) => JSON.parse(c.slice(`${verb} event `.length)))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(NOW))
})
afterEach(() => {
  vi.useRealTimers()
})

describe('calendar', () => {
  it('shows this month with its events, asks for the whole grid, and moves between months', async () => {
    const fake = setup({ manager: false })
    const { router } = renderApp('/calendar')
    const agenda = await screen.findByRole('region', { name: "This month's events" })
    await within(agenda).findByText('Staff meeting')
    expect(fake.db.calls).toContain('GET events 2026-02-28..2026-04-03')
    expect(within(agenda).getByText(/11 Mar 2026 · 14:30–15:30 · Staff room/)).toBeInTheDocument()
    expect(within(agenda).getByText(/26 Mar 2026 · All day/)).toBeInTheDocument()
    // the month grid shows a multi-day event on each of its days
    const grid = screen.getByRole('table', { name: 'March 2026' })
    expect(within(grid).getAllByRole('button', { name: /Science fair/ })).toHaveLength(3)
    // readers can't add
    expect(screen.queryByRole('button', { name: 'Add event' })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Next month' }))
    await waitFor(() => expect(router.state.location.search).toMatchObject({ month: '2026-04' }))
    expect(await screen.findByRole('heading', { name: 'April 2026' })).toBeInTheDocument()
    await waitFor(() => expect(within(agenda).queryByText('Staff meeting')).not.toBeInTheDocument())
    expect(within(agenda).getByText('Science fair')).toBeInTheDocument()
  })

  it('filters by category through the URL', async () => {
    setup({ manager: false })
    const { router } = renderApp('/calendar?month=2026-03')
    const agenda = await screen.findByRole('region', { name: "This month's events" })
    await within(agenda).findByText('Staff meeting')
    await userEvent.selectOptions(screen.getByLabelText('Category'), 'Holiday')
    await waitFor(() => expect(router.state.location.search).toMatchObject({ category: 'holiday' }))
    await waitFor(() => expect(within(agenda).queryByText('Staff meeting')).not.toBeInTheDocument())
    expect(within(agenda).getByText('Independence Day')).toBeInTheDocument()
  })

  it('managers add a timed event on a clicked day, with field checks first', async () => {
    const fake = setup()
    renderApp('/calendar')
    await screen.findByRole('table', { name: 'March 2026' })
    await userEvent.click(screen.getByRole('button', { name: 'Add an event on 24 Mar 2026' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add event' })
    expect(within(dialog).getByLabelText('Start date')).toHaveValue('2026-03-24')

    await userEvent.type(within(dialog).getByLabelText('Title'), 'Sports Day')
    await userEvent.selectOptions(within(dialog).getByLabelText('Category'), 'Sports')
    await userEvent.click(within(dialog).getByLabelText('All day'))
    await userEvent.type(within(dialog).getByLabelText('Start time'), '16:00')
    await userEvent.type(within(dialog).getByLabelText('End time'), '09:00')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText('The end time must be after the start time.')).toBeInTheDocument()
    expect(bodies(fake, 'POST')).toHaveLength(0)

    await userEvent.clear(within(dialog).getByLabelText('Start time'))
    await userEvent.type(within(dialog).getByLabelText('Start time'), '09:00')
    await userEvent.clear(within(dialog).getByLabelText('End time'))
    await userEvent.type(within(dialog).getByLabelText('End time'), '16:00')
    await userEvent.type(within(dialog).getByLabelText('Place'), 'School field')
    await userEvent.click(within(dialog).getByLabelText('Guardians'))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(bodies(fake, 'POST')).toEqual([
      {
        title: 'Sports Day',
        description: '',
        category: 'sports',
        start_date: '2026-03-24',
        end_date: null,
        start_time: '09:00',
        end_time: '16:00',
        location: 'School field',
        audience_roles: ['guardian'],
      },
    ])
    const agenda = screen.getByRole('region', { name: "This month's events" })
    expect(await within(agenda).findByText('Sports Day')).toBeInTheDocument()
  })

  it('managers open an event, edit it and delete it', async () => {
    const fake = setup()
    renderApp('/calendar')
    const agenda = await screen.findByRole('region', { name: "This month's events" })
    await userEvent.click(await within(agenda).findByRole('button', { name: /Staff meeting/ }))
    let details = await screen.findByRole('dialog', { name: 'Staff meeting' })
    expect(within(details).getByText('Staff room')).toBeInTheDocument()
    expect(within(details).getByText('Teachers')).toBeInTheDocument()

    await userEvent.click(within(details).getByRole('button', { name: 'Edit' }))
    const form = await screen.findByRole('dialog', { name: 'Edit event' })
    expect(within(form).getByLabelText('Start time')).toHaveValue('14:30')
    await userEvent.clear(within(form).getByLabelText('Title'))
    await userEvent.type(within(form).getByLabelText('Title'), 'Teachers meeting')
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(bodies(fake, 'PUT')[0]).toMatchObject({ title: 'Teachers meeting', start_time: '14:30', end_time: '15:30' })

    await userEvent.click(await within(agenda).findByRole('button', { name: /Teachers meeting/ }))
    details = await screen.findByRole('dialog', { name: 'Teachers meeting' })
    await userEvent.click(within(details).getByRole('button', { name: 'Delete' }))
    const confirm = await screen.findByRole('alertdialog', { name: 'Delete this event?' })
    await userEvent.click(within(confirm).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(within(agenda).queryByText('Teachers meeting')).not.toBeInTheDocument())
    expect(fake.db.calls).toContain('DELETE event Teachers meeting')
  })

  it('users without events:read are sent to the 403 page', async () => {
    sessionHandlers({ signedIn: true, me: meBody({ permissions: ['notices:read'] }) })
    const { router } = renderApp('/calendar')
    await waitFor(() => expect(router.state.location.pathname).toBe('/forbidden'))
  })
})
