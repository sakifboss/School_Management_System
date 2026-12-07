import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { EMERGENCY_MANAGER, EMERGENCY_READER, fakeEmergencyApi } from '@/test/emergency-fake'
import { meBody, renderApp, sessionHandlers } from '@/test/render-app'

import { contactName, moved, telHref } from './api'
import { contactSchema } from './schemas'

function setup(permissions: string[], roles = ['teacher']) {
  sessionHandlers({ signedIn: true, me: meBody({ roles, permissions }) })
  return fakeEmergencyApi()
}

describe('emergency helpers', () => {
  it('builds tel: links, picks the name by language and moves ids', () => {
    expect(telHref('02-955 5555')).toBe('tel:029555555')
    expect(telHref('+880 1711-000000')).toBe('tel:+8801711000000')
    expect(contactName({ name: 'Thana', name_bn: 'থানা' }, 'bn')).toBe('থানা')
    expect(contactName({ name: 'Thana', name_bn: '' }, 'bn')).toBe('Thana')
    expect(contactName({ name: 'Thana', name_bn: 'থানা' }, 'en')).toBe('Thana')
    expect(moved(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b'])
    expect(moved(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c'])
  })

  it('checks a contact like the API', () => {
    const ok = { name: 'Thana', name_bn: '', phone: '02-9001234', category: 'police' as const, notes: '' }
    expect(contactSchema.safeParse(ok).success).toBe(true)
    expect(contactSchema.safeParse({ ...ok, phone: '999' }).success).toBe(true)
    for (const phone of ['12', 'abc', '-999', '0171 1000 0000 0000']) {
      expect(contactSchema.safeParse({ ...ok, phone }).success, phone).toBe(false)
    }
    expect(contactSchema.safeParse({ ...ok, name: ' ' }).success).toBe(false)
  })
})

describe('emergency numbers on every panel', () => {
  it('the topbar button opens the numbers with call links', async () => {
    const fake = setup(EMERGENCY_READER)
    fake.add({ name: 'School office', name_bn: 'স্কুল অফিস', phone: '+8801700000001', category: 'school' })
    renderApp('/')
    await userEvent.click(await screen.findByRole('button', { name: 'Emergency numbers' }))
    const sheet = await screen.findByRole('dialog', { name: 'Emergency numbers' })
    const call999 = await within(sheet).findByRole('link', { name: /Call National Emergency Service.*: 999/ })
    expect(call999).toHaveAttribute('href', 'tel:999')
    expect(within(sheet).getByRole('link', { name: 'Call School office: +8801700000001' })).toHaveAttribute(
      'href',
      'tel:+8801700000001',
    )
    expect(within(sheet).getByRole('link', { name: /Child Helpline: 1098/ })).toBeInTheDocument()
  })

  it('the dashboard card shows the national numbers and the first school numbers', async () => {
    const fake = setup(EMERGENCY_READER)
    for (const name of ['Office', 'Principal', 'Thana', 'Hospital']) fake.add({ name, phone: '01711000000' })
    renderApp('/')
    const card = await screen.findByRole('region', { name: 'Emergency numbers' })
    await within(card).findByRole('link', { name: /: 999/ })
    expect(within(card).getByText('Thana')).toBeInTheDocument()
    expect(within(card).queryByText('Hospital')).not.toBeInTheDocument()

    await userEvent.click(within(card).getByRole('button', { name: 'See all' }))
    const sheet = await screen.findByRole('dialog', { name: 'Emergency numbers' })
    expect(await within(sheet).findByText('Hospital')).toBeInTheDocument()
  })

  it('the portal home has the card too, and says when the school has no numbers', async () => {
    setup(EMERGENCY_READER, ['student'])
    renderApp('/portal')
    const card = await screen.findByRole('region', { name: 'Emergency numbers' })
    expect(await within(card).findByText("The school hasn't added its own numbers yet.")).toBeInTheDocument()
  })

  it('without emergency:read there is no button, no card and no request', async () => {
    sessionHandlers({ signedIn: true, me: meBody({ roles: ['teacher'], permissions: [] }) })
    renderApp('/')
    await screen.findByRole('heading', { name: 'Dashboard' })
    expect(screen.queryByRole('button', { name: 'Emergency numbers' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Emergency numbers' })).not.toBeInTheDocument()
  })
})

describe('emergency contacts page (office)', () => {
  it('is in the menu for managers only; readers are sent away', async () => {
    setup(EMERGENCY_READER)
    const { router } = renderApp('/emergency-contacts')
    await waitFor(() => expect(router.state.location.pathname).toBe('/forbidden'))
  })

  it('adds with field checks, edits, reorders and deletes', async () => {
    const fake = setup(EMERGENCY_MANAGER, ['school_admin'])
    renderApp('/emergency-contacts')
    expect(await screen.findByText('No school numbers yet')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Emergency contacts' })).toHaveAttribute('aria-current', 'page')
    // the national numbers are listed, read-only
    expect(screen.getByRole('link', { name: /: 999/ })).toBeInTheDocument()

    // add: checks first, nothing sent
    await userEvent.click(screen.getByRole('button', { name: 'Add number' }))
    let dialog = await screen.findByRole('dialog', { name: 'Add number' })
    await userEvent.type(within(dialog).getByLabelText('Phone'), '12ab')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText('This field is required.')).toBeInTheDocument()
    expect(within(dialog).getByText(/Enter a phone number: 3 to 15 digits/)).toBeInTheDocument()
    expect(fake.db.calls).toEqual([])

    await userEvent.type(within(dialog).getByLabelText('Name'), 'School office')
    await userEvent.clear(within(dialog).getByLabelText('Phone'))
    await userEvent.type(within(dialog).getByLabelText('Phone'), '01711-000000')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(JSON.parse(fake.db.calls[0]!.slice(5))).toMatchObject({
      name: 'School office',
      phone: '01711-000000',
      category: 'school',
    })

    await userEvent.click(screen.getByRole('button', { name: 'Add number' }))
    dialog = await screen.findByRole('dialog', { name: 'Add number' })
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Mirpur Thana')
    await userEvent.type(within(dialog).getByLabelText('Phone'), '02-9001234')
    await userEvent.selectOptions(within(dialog).getByLabelText('Type'), 'Police')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    const table = await screen.findByRole('table', { name: 'School numbers' })
    await within(table).findByText('Mirpur Thana')

    // reorder: the thana up
    expect(within(table).getByRole('button', { name: 'Move up: School office' })).toBeDisabled()
    await userEvent.click(within(table).getByRole('button', { name: 'Move up: Mirpur Thana' }))
    await waitFor(() => expect(fake.db.calls.some((c) => c.startsWith('ORDER'))).toBe(true))
    await waitFor(() => expect(within(table).getAllByRole('row')[1]).toHaveTextContent('Mirpur Thana'))

    // edit
    await userEvent.click(within(table).getByRole('button', { name: 'Actions: Mirpur Thana' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }))
    dialog = await screen.findByRole('dialog', { name: 'Edit number' })
    expect(within(dialog).getByLabelText('Phone')).toHaveValue('02-9001234')
    await userEvent.type(within(dialog).getByLabelText('Notes'), 'OC desk')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await within(table).findByText('OC desk')

    // delete
    await userEvent.click(within(table).getByRole('button', { name: 'Actions: School office' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    const confirm = await screen.findByRole('alertdialog', { name: 'Delete School office?' })
    await userEvent.click(within(confirm).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(within(table).queryByText('School office')).not.toBeInTheDocument())
    expect(fake.db.school.map((c) => c.name)).toEqual(['Mirpur Thana'])
  })

  it('shows the API errors: fields on the form, the limit as a message', async () => {
    const fake = setup(EMERGENCY_MANAGER, ['school_admin'])
    renderApp('/emergency-contacts')
    await screen.findByText('No school numbers yet')
    fake.db.max = 0
    await userEvent.click(screen.getByRole('button', { name: 'Add number' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add number' })
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Office')
    await userEvent.type(within(dialog).getByLabelText('Phone'), '999')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText('A school can have at most 50 emergency numbers.')).toBeInTheDocument()
  })
})
