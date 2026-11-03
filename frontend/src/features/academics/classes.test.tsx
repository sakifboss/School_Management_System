import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { ACADEMICS_ADMIN, fakeAcademicsApi } from '@/test/academics-fake'
import { meBody, renderApp, sessionHandlers } from '@/test/render-app'

function setup() {
  sessionHandlers({ signedIn: true, me: meBody({ permissions: ACADEMICS_ADMIN }) })
  const fake = fakeAcademicsApi()
  const six = fake.addClass('Class 6', 6, ['A', 'B'])
  six.sections[0]!.capacity = 40
  fake.addClass('Class 5', 5)
  return { fake, six }
}

const card = (name: string) =>
  screen.getByRole('heading', { level: 2, name }).closest('[data-slot="card"]') as HTMLElement

async function waitMenuClosed() {
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
}

describe('classes and sections', () => {
  it('lists classes by level with their sections and capacity', async () => {
    setup()
    renderApp('/academics/classes')
    await screen.findByRole('heading', { level: 2, name: 'Class 6' })
    const names = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(names).toEqual(['Class 5', 'Class 6'])
    const six = card('Class 6')
    expect(within(six).getByText('Level 6')).toBeInTheDocument()
    expect(within(six).getByText('40 seats')).toBeInTheDocument()
    expect(within(six).getByText('No limit')).toBeInTheDocument()
    expect(within(card('Class 5')).getByText('No sections yet')).toBeInTheDocument()
  })

  it('adds a class; suggests the next level and checks the range', async () => {
    setup()
    renderApp('/academics/classes')
    await userEvent.click(await screen.findByRole('button', { name: 'Add class' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add class' })
    const level = within(dialog).getByLabelText('Level')
    expect(level).toHaveValue(7) // one above Class 6
    expect(level).toHaveAccessibleDescription(/Play = -2/)

    await userEvent.type(within(dialog).getByLabelText('Class name'), 'Class 7')
    await userEvent.clear(level)
    await userEvent.type(level, '25')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText('Enter a number from -5 to 20.')).toBeInTheDocument()

    await userEvent.clear(level)
    await userEvent.type(level, '7')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Class 7' })).toBeInTheDocument()
  })

  it('adds a section with no limit and edits its capacity', async () => {
    const { fake } = setup()
    renderApp('/academics/classes')
    await screen.findByRole('heading', { level: 2, name: 'Class 5' })
    await userEvent.click(within(card('Class 5')).getByRole('button', { name: 'Add section: Class 5' }))
    let dialog = await screen.findByRole('dialog', { name: 'Add section: Class 5' })
    await userEvent.type(within(dialog).getByLabelText('Section name'), 'A')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(within(card('Class 5')).getByText('A')).toBeInTheDocument())
    expect(fake.db.calls).toContain('POST section {"name":"A","capacity":null}')

    await userEvent.click(within(card('Class 5')).getByRole('button', { name: 'Actions: Class 5 A' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }))
    dialog = await screen.findByRole('dialog', { name: 'Edit section: Class 5' })
    await userEvent.type(within(dialog).getByLabelText('Capacity'), '35')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(within(card('Class 5')).getByText('35 seats')).toBeInTheDocument())
    expect(fake.db.calls).toContain('PUT section {"name":"A","capacity":35}')
  })

  it('explains why a class with sections or a used section stays', async () => {
    const { fake, six } = setup()
    fake.db.inUse.add(six.sections[0]!.id)
    renderApp('/academics/classes')
    await screen.findByRole('heading', { level: 2, name: 'Class 6' })

    await userEvent.click(within(card('Class 6')).getByRole('button', { name: 'Actions: Class 6' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    let confirm = await screen.findByRole('alertdialog', { name: 'Delete Class 6?' })
    await userEvent.click(within(confirm).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText("Delete this class's sections first.")).toBeInTheDocument()
    await userEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    await waitMenuClosed()

    await userEvent.click(within(card('Class 6')).getByRole('button', { name: 'Actions: Class 6 A' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    confirm = await screen.findByRole('alertdialog', { name: 'Delete section A?' })
    await userEvent.click(within(confirm).getByRole('button', { name: 'Delete' }))
    expect(
      await screen.findByText("Students or teachers are assigned to this section, so it can't be deleted."),
    ).toBeInTheDocument()
  })

  it('deletes an empty class', async () => {
    setup()
    renderApp('/academics/classes')
    await screen.findByRole('heading', { level: 2, name: 'Class 5' })
    await userEvent.click(within(card('Class 5')).getByRole('button', { name: 'Actions: Class 5' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    const confirm = await screen.findByRole('alertdialog', { name: 'Delete Class 5?' })
    await userEvent.click(within(confirm).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(screen.queryByRole('heading', { level: 2, name: 'Class 5' })).not.toBeInTheDocument())
    expect(screen.getByText('Deleted.')).toBeInTheDocument()
  })
})
