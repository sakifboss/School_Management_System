import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw'
import { describe, expect, it } from 'vitest'

import { ACADEMICS_ADMIN, ACADEMICS_READER, fakeAcademicsApi } from '@/test/academics-fake'
import { apiUrl, server } from '@/test/msw'
import { apiError, meBody, renderApp, sessionHandlers } from '@/test/render-app'

function setup(permissions = ACADEMICS_ADMIN) {
  sessionHandlers({ signedIn: true, me: meBody({ permissions }) })
  const fake = fakeAcademicsApi()
  const six = fake.addClass('Class 6', 6, ['A'])
  const nine = fake.addClass('Class 9', 9, ['A'])
  const bangla = fake.addSubject('101', 'Bangla')
  const math = fake.addSubject('109', 'Mathematics')
  const hmath = fake.addSubject('126', 'Higher Mathematics')
  fake.db.classSubjects.set(nine.id, [
    { subject_id: math.id, is_optional: false },
    { subject_id: hmath.id, is_optional: true },
  ])
  return { fake, six, nine, bangla, math, hmath }
}

const cell = (cls: string, subject: string) => screen.getByRole('checkbox', { name: `${cls} studies ${subject}` })
const optional = (cls: string, subject: string) =>
  screen.getByRole('button', { name: `${subject} is optional for ${cls}` })

describe('class-subject matrix', () => {
  it("shows each class's subjects and its optional subject", async () => {
    setup()
    renderApp('/academics/class-subjects')
    const grid = await screen.findByRole('table', { name: 'Class subject matrix' })
    expect(
      within(grid)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Subject', 'Class 6', 'Class 9'])
    expect(cell('Class 9', 'Mathematics')).toBeChecked()
    expect(cell('Class 9', 'Bangla')).not.toBeChecked()
    expect(cell('Class 6', 'Mathematics')).not.toBeChecked()
    expect(optional('Class 9', 'Higher Mathematics')).toHaveAttribute('aria-pressed', 'true')
    expect(optional('Class 9', 'Mathematics')).toHaveAttribute('aria-pressed', 'false')
  })

  it('collects changes and saves one PUT per changed class, keeping the order', async () => {
    const { fake, nine, bangla, math, hmath } = setup()
    renderApp('/academics/class-subjects')
    await screen.findByRole('table')
    await userEvent.click(cell('Class 9', 'Bangla'))
    await userEvent.click(cell('Class 6', 'Mathematics'))
    await userEvent.click(cell('Class 6', 'Mathematics')) // back to the saved state
    expect(screen.getByRole('region', { name: 'You have unsaved changes.' })).toHaveTextContent('(1)')

    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'You have unsaved changes.' })).not.toBeInTheDocument(),
    )
    const puts = fake.db.calls.filter((c) => c.startsWith('PUT class-subjects'))
    expect(puts).toEqual([
      `PUT class-subjects ${nine.id} ${JSON.stringify([
        { subject_id: math.id, is_optional: false },
        { subject_id: hmath.id, is_optional: true },
        { subject_id: bangla.id, is_optional: false },
      ])}`,
    ])
    expect(screen.getByText('Saved subjects for 1 class(es).')).toBeInTheDocument()
    expect(cell('Class 9', 'Bangla')).toBeChecked()
  })

  it('works with the keyboard alone: one tab stop, arrows, Space, O', async () => {
    const { fake, six, math } = setup()
    renderApp('/academics/class-subjects')
    await screen.findByRole('table')
    const boxes = screen.getAllByRole('checkbox')
    expect(boxes.filter((b) => b.tabIndex === 0)).toHaveLength(1)

    cell('Class 6', 'Bangla').focus()
    await userEvent.keyboard('{ArrowDown}')
    expect(cell('Class 6', 'Mathematics')).toHaveFocus()
    await userEvent.keyboard('{ArrowRight}')
    expect(cell('Class 9', 'Mathematics')).toHaveFocus()
    await userEvent.keyboard('{Home}')
    expect(cell('Class 6', 'Mathematics')).toHaveFocus()
    await userEvent.keyboard(' ')
    expect(cell('Class 6', 'Mathematics')).toBeChecked()
    await userEvent.keyboard('o')
    expect(optional('Class 6', 'Mathematics')).toHaveAttribute('aria-pressed', 'true')
    expect(cell('Class 6', 'Mathematics').tabIndex).toBe(0)

    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() =>
      expect(fake.db.calls).toContain(
        `PUT class-subjects ${six.id} ${JSON.stringify([{ subject_id: math.id, is_optional: true }])}`,
      ),
    )
  })

  it('discard drops the edits', async () => {
    setup()
    renderApp('/academics/class-subjects')
    await screen.findByRole('table')
    await userEvent.click(cell('Class 6', 'Bangla'))
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }))
    expect(cell('Class 6', 'Bangla')).not.toBeChecked()
    expect(screen.queryByRole('region', { name: 'You have unsaved changes.' })).not.toBeInTheDocument()
  })

  it('warns before leaving with unsaved changes', async () => {
    setup()
    const { router } = renderApp('/academics/class-subjects')
    await screen.findByRole('table')
    await userEvent.click(cell('Class 6', 'Bangla'))

    await userEvent.click(screen.getByRole('link', { name: 'Academic years' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'You have unsaved changes.' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(router.state.location.pathname).toBe('/academics/class-subjects')

    await userEvent.click(screen.getByRole('link', { name: 'Academic years' }))
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Discard' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/academics/years'))
  })

  it('keeps the edits of a class that failed to save', async () => {
    const { nine } = setup()
    renderApp('/academics/class-subjects')
    await screen.findByRole('table')
    server.use(http.put(apiUrl(`/api/v1/classes/${nine.id}/subjects`), () => apiError(500, 'internal')))
    await userEvent.click(cell('Class 6', 'Bangla'))
    await userEvent.click(cell('Class 9', 'Bangla'))
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByText('Saved subjects for 1 class(es).')).toBeInTheDocument()
    expect(screen.getByText('The server had a problem. Please try again.')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'You have unsaved changes.' })).toHaveTextContent('(1)')
    expect(cell('Class 9', 'Bangla')).toBeChecked() // still the user's edit
  })

  it('is read-only without academics:write', async () => {
    setup(ACADEMICS_READER)
    renderApp('/academics/class-subjects')
    await screen.findByRole('table')
    expect(cell('Class 9', 'Mathematics')).toBeDisabled()
  })
})
