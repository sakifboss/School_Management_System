import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeNoticesApi, NOTICES_MANAGER, NOTICES_READER } from '@/test/notices-fake'
import { meBody, renderApp, sessionHandlers } from '@/test/render-app'

// "Now" is 10 Mar 2026, 12:00 in Dhaka (06:00 UTC), in the app and the fake.
const NOW = '2026-03-10T06:00:00Z'

function setup({ manager = true } = {}) {
  sessionHandlers({ signedIn: true, me: meBody({ permissions: manager ? NOTICES_MANAGER : NOTICES_READER }) })
  const fake = fakeNoticesApi({ now: NOW, manager })
  fake.add({ title: 'Sports day', body: 'On the school field.', is_pinned: true, publish_at: '2026-03-01T04:00:00Z' })
  fake.add({ title: 'Exam routine', audience_roles: ['student', 'guardian'], publish_at: '2026-03-05T04:00:00Z' })
  fake.add({ title: 'Eid holiday', publish_at: '2026-03-25T04:00:00Z' }) // scheduled
  fake.add({ title: 'Old circular', publish_at: '2026-02-01T04:00:00Z', expires_at: '2026-02-10T04:00:00Z' })
  return fake
}

const posts = (fake: ReturnType<typeof setup>) =>
  fake.notices.calls.filter((c) => c.startsWith('POST notice')).map((c) => JSON.parse(c.slice('POST notice '.length)))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(NOW))
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('notices (managers)', () => {
  it('lists every notice with its state, pinned first, and filters by state', async () => {
    setup()
    const { router } = renderApp('/notices')
    const table = await screen.findByRole('table', { name: 'Notices' })
    await within(table).findByText('Sports day') // past the loading skeleton
    expect(
      within(table)
        .getAllByRole('row')
        .slice(1)
        .map((r) => within(r).getAllByRole('cell').at(-1)!.textContent),
    ).toEqual(['Showing', 'Scheduled', 'Showing', 'Expired'])
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent('Sports day')
    expect(within(table).getByText('Guardians, Students · Whole school')).toBeInTheDocument()

    await userEvent.selectOptions(screen.getByLabelText('State'), 'Scheduled')
    await waitFor(() => expect(router.state.location.search).toMatchObject({ state: 'scheduled' }))
    await waitFor(() => expect(within(table).getAllByRole('row')).toHaveLength(2))
    expect(within(table).getByText('Eid holiday')).toBeInTheDocument()
  })

  it('publishes a notice for some roles and one section, in Dhaka time, and opens it', async () => {
    const fake = setup()
    const { router } = renderApp('/notices')
    await userEvent.click(await screen.findByRole('button', { name: 'New notice' }))
    const dialog = await screen.findByRole('dialog', { name: 'New notice' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Publish' }))
    expect(await within(dialog).findByText('This field is required.')).toBeInTheDocument()

    await userEvent.type(within(dialog).getByLabelText('Title'), 'Parents meeting')
    await userEvent.type(within(dialog).getByLabelText('Text'), 'Saturday 10 am in the hall.')
    await userEvent.click(within(dialog).getByLabelText('Teachers'))
    await userEvent.click(within(dialog).getByLabelText('Guardians'))
    await userEvent.selectOptions(within(dialog).getByLabelText('Class'), 'Class 6')
    await userEvent.selectOptions(within(dialog).getByLabelText('Section'), 'A')
    await userEvent.type(within(dialog).getByLabelText('Show until'), '2026-03-09T10:00')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Publish' }))
    expect(await within(dialog).findByText('Must be after “Show from”.')).toBeInTheDocument()

    await userEvent.clear(within(dialog).getByLabelText('Show until'))
    await userEvent.type(within(dialog).getByLabelText('Show until'), '2026-03-28T23:59')
    await userEvent.click(within(dialog).getByLabelText('Pin to the top of the board'))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Publish' }))
    expect(await screen.findByText('Notice published.')).toBeInTheDocument()
    expect(posts(fake)).toEqual([
      {
        title: 'Parents meeting',
        body: 'Saturday 10 am in the hall.',
        audience_roles: ['teacher', 'guardian'],
        class_id: null, // the section is enough
        section_id: fake.six.sections[0]!.id,
        expires_at: '2026-03-28T23:59:00+06:00',
        is_pinned: true,
      },
    ])
    expect(await screen.findByRole('heading', { level: 1, name: /Parents meeting/ })).toBeInTheDocument()
    expect(router.state.location.pathname).toMatch(/^\/notices\/.+/)
    expect(screen.getByText('Guardians, Teachers · Class 6 · A')).toBeInTheDocument()
    expect(screen.getByText('Saturday 10 am in the hall.')).toBeInTheDocument()
  })

  it('schedules a notice for later', async () => {
    const fake = setup()
    renderApp('/notices')
    await userEvent.click(await screen.findByRole('button', { name: 'New notice' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('Title'), 'Pohela Boishakh')
    await userEvent.type(within(dialog).getByLabelText('Show from'), '2026-04-10T08:00')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Publish' }))
    expect(await screen.findByText('Notice scheduled.')).toBeInTheDocument()
    expect(posts(fake).at(-1)).toMatchObject({ publish_at: '2026-04-10T08:00:00+06:00', expires_at: null })
    expect(await screen.findByText('Scheduled')).toBeInTheDocument()
  })

  it('attaches, downloads and removes files; edits and deletes the notice', async () => {
    const saved: string[] = []
    URL.createObjectURL = vi.fn(() => 'blob:fake')
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push(this.download)
    })
    const fake = setup()
    const sports = fake.notices.notices[0]!
    const { router } = renderApp(`/notices/${sports.id}`)
    expect(await screen.findByText('No files attached.')).toBeInTheDocument()

    const file = new File(['%PDF-1.4'], 'agenda.pdf', { type: 'application/pdf' })
    await userEvent.upload(screen.getByLabelText('Choose a PDF, JPEG or PNG (max 5 MB)'), file)
    expect(await screen.findByText('agenda.pdf attached.')).toBeInTheDocument()
    await userEvent.click(await screen.findByRole('button', { name: 'Download agenda.pdf' }))
    await waitFor(() => expect(saved).toEqual(['agenda.pdf']))
    await userEvent.click(screen.getByRole('button', { name: 'Remove agenda.pdf' }))
    expect(await screen.findByText('No files attached.')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Edit' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit notice' })
    expect(within(dialog).getByLabelText('Show from')).toHaveValue('2026-03-01T10:00') // 04:00 UTC in Dhaka
    await userEvent.clear(within(dialog).getByLabelText('Title'))
    await userEvent.type(within(dialog).getByLabelText('Title'), 'Annual sports day')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('heading', { level: 1, name: /Annual sports day/ })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/notices'))
    expect(fake.notices.calls).toContain('DELETE notice')
  })
})

describe('notice board (everyone else)', () => {
  it('shows only notices on the board, without manager actions', async () => {
    setup({ manager: false })
    renderApp('/notices')
    expect(await screen.findByRole('link', { name: /Sports day/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Exam routine' })).toBeInTheDocument()
    expect(screen.queryByText('Eid holiday')).not.toBeInTheDocument()
    expect(screen.queryByText('Old circular')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New notice' })).not.toBeInTheDocument()
  })
})
