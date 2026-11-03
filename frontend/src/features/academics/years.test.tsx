import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { ACADEMICS_ADMIN, ACADEMICS_READER, fakeAcademicsApi } from '@/test/academics-fake'
import { meBody, renderApp, sessionHandlers } from '@/test/render-app'

function setup(permissions = ACADEMICS_ADMIN) {
  sessionHandlers({ signedIn: true, me: meBody({ permissions }) })
  const fake = fakeAcademicsApi()
  fake.addYear('2025', '2025-01-01', '2025-12-31')
  fake.addYear('2026', '2026-01-01', '2026-12-31', true)
  return fake
}

const row = (name: string) => screen.getByRole('cell', { name }).closest('tr') as HTMLElement

async function openRowMenu(name: string) {
  await userEvent.click(within(row(name)).getByRole('button', { name: `Actions: ${name}` }))
  return screen.findByRole('menu')
}

describe('academic years', () => {
  it('lists years with their status; /academics opens this tab', async () => {
    setup()
    const { router } = renderApp('/academics')
    expect(await screen.findByRole('cell', { name: '2026' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/academics/years')
    expect(within(row('2026')).getByText('Active')).toBeInTheDocument()
    expect(within(row('2025')).getByText('Inactive')).toBeInTheDocument()
    expect(within(row('2026')).getByText('1 Jan 2026')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Academic years' })).toHaveAttribute('aria-current', 'page')
  })

  it('creates a year; checks the dates first', async () => {
    const fake = setup()
    renderApp('/academics/years')
    await userEvent.click(await screen.findByRole('button', { name: 'Add academic year' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add academic year' })

    await userEvent.type(within(dialog).getByLabelText('Name'), '2027')
    await userEvent.type(within(dialog).getByLabelText('Start date'), '2027-12-31')
    await userEvent.type(within(dialog).getByLabelText('End date'), '2027-01-01')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText('The end date must be after the start date.')).toBeInTheDocument()
    expect(fake.db.calls).not.toContain('POST year')

    await userEvent.clear(within(dialog).getByLabelText('Start date'))
    await userEvent.type(within(dialog).getByLabelText('Start date'), '2027-01-01')
    await userEvent.clear(within(dialog).getByLabelText('End date'))
    await userEvent.type(within(dialog).getByLabelText('End date'), '2027-12-31')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('cell', { name: '2027' })).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByText('Saved.')).toBeInTheDocument()
  })

  it('shows a duplicate name on the field', async () => {
    setup()
    renderApp('/academics/years')
    await userEvent.click(await screen.findByRole('button', { name: 'Add academic year' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('Name'), '2026')
    await userEvent.type(within(dialog).getByLabelText('Start date'), '2026-01-01')
    await userEvent.type(within(dialog).getByLabelText('End date'), '2026-12-31')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText('This is already used.')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Name')).toHaveAttribute('aria-invalid', 'true')
  })

  it('edits a year with the form filled in', async () => {
    setup()
    renderApp('/academics/years')
    await screen.findByRole('cell', { name: '2025' })
    const menu = await openRowMenu('2025')
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Edit' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit academic year' })
    const name = within(dialog).getByLabelText('Name')
    expect(name).toHaveValue('2025')
    await userEvent.clear(name)
    await userEvent.type(name, '2025 (old)')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('cell', { name: '2025 (old)' })).toBeInTheDocument()
  })

  it('sets another year active after confirming', async () => {
    const fake = setup()
    renderApp('/academics/years')
    await screen.findByRole('cell', { name: '2025' })
    const menu = await openRowMenu('2025')
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Set as active' }))
    const confirm = await screen.findByRole('alertdialog', { name: 'Make 2025 the active year?' })
    await userEvent.click(within(confirm).getByRole('button', { name: 'Set as active' }))

    await waitFor(() => expect(within(row('2025')).getByText('Active')).toBeInTheDocument())
    expect(within(row('2026')).getByText('Inactive')).toBeInTheDocument()
    expect(fake.db.calls).toContain('activate')
    expect(screen.getByText('2025 is now the active year.')).toBeInTheDocument()
  })

  it('the active year has no delete; a year with students says why it stays', async () => {
    const fake = setup()
    fake.db.inUse.add(fake.db.years.find((y) => y.name === '2025')!.id)
    renderApp('/academics/years')
    await screen.findByRole('cell', { name: '2026' })

    let menu = await openRowMenu('2026')
    expect(within(menu).queryByRole('menuitem', { name: 'Delete' })).not.toBeInTheDocument()
    expect(within(menu).queryByRole('menuitem', { name: 'Set as active' })).not.toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    // While a menu is open Radix hides the rest of the page from assistive tech.
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())

    menu = await openRowMenu('2025')
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Delete' }))
    const confirm = await screen.findByRole('alertdialog', { name: 'Delete academic year 2025?' })
    await userEvent.click(within(confirm).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText("Students are enrolled in this year, so it can't be deleted.")).toBeInTheDocument()
    expect(screen.getByRole('alertdialog')).toBeInTheDocument() // stays open
    // A modal dialog hides the page behind it; cancel, then the year is still listed.
    await userEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByRole('cell', { name: '2025' })).toBeInTheDocument()
  })

  it('read-only users see the list but no add or row actions', async () => {
    setup(ACADEMICS_READER)
    renderApp('/academics/years')
    expect(await screen.findByRole('cell', { name: '2026' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add academic year' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Actions:/ })).not.toBeInTheDocument()
  })

  it('users without academics:read get the 403 page; the sidebar hides the link', async () => {
    setup(['dashboard:admin'])
    const { router } = renderApp('/academics/years')
    expect(await screen.findByText("You don't have access")).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/forbidden')
    expect(screen.queryByRole('link', { name: 'Academic settings' })).not.toBeInTheDocument()
  })
})
