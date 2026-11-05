import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { EXAMS_ADMIN, EXAMS_TEACHER, fakeExamsApi } from '@/test/exams-fake'
import { apiError, meBody, renderApp, sessionHandlers } from '@/test/render-app'

function setup({ role = 'admin' as 'admin' | 'teacher', published = false } = {}) {
  sessionHandlers({ signedIn: true, me: meBody({ permissions: role === 'admin' ? EXAMS_ADMIN : EXAMS_TEACHER }) })
  const fake = fakeExamsApi({ role })
  const [a, b] = fake.six.sections
  fake.admit('Rafiq Islam', a!.id, 1)
  fake.admit('Ayesha Siddika', a!.id, 2)
  fake.admit('Tanvir Ahmed', a!.id, 3)
  fake.admit('Mim Akter', b!.id, 1)
  const exam = fake.addExam(fake.six.id, 'Half Yearly', published ? { status: 'published' } : {})
  return { fake, exam, a: a!, b: b! }
}

const cell = (part: 'CQ' | 'MCQ', name: string, full: number) =>
  screen.getByRole('textbox', { name: `${part} of ${full}, ${name}` })
const puts = (fake: ReturnType<typeof setup>['fake']) =>
  fake.exams.calls.filter((c) => c.startsWith('PUT marks')).map((c) => JSON.parse(c.split(' ').slice(3).join(' ')))
const rowOf = (name: string) => screen.getByRole('rowheader', { name: new RegExp(name) }).closest('tr')!

describe('marks grid', () => {
  it('Enter moves down, arrows move across, and each row saves alone when it is left', async () => {
    const { fake, exam, a } = setup()
    renderApp(`/exams/${exam.id}/marks`)
    expect(await screen.findByRole('heading', { name: '101 · Bangla 1st Paper — Class 6 · A' })).toBeInTheDocument()
    expect(screen.getByLabelText('Section')).toHaveValue(a.id)
    expect(screen.getByText(/0 of 3 entered/)).toBeInTheDocument()

    await userEvent.click(cell('CQ', 'Rafiq Islam', 70))
    await userEvent.keyboard('55{ArrowRight}24{Enter}')
    // Enter went down in the same column: Ayesha's MCQ.
    expect(cell('MCQ', 'Ayesha Siddika', 30)).toHaveFocus()
    // Rafiq's row was left, so it saved with only his marks.
    await waitFor(() =>
      expect(puts(fake)).toEqual([
        [{ enrollment_id: expect.any(String), cq: 55, mcq: 24, practical: null, is_absent: false }],
      ]),
    )
    expect(await within(rowOf('Rafiq Islam')).findByText('Saved')).toBeInTheDocument()
    expect(screen.getByText('Rafiq Islam: saved', { selector: '[aria-live]' })).toBeInTheDocument()

    await userEvent.keyboard('{Shift>}{Enter}{/Shift}')
    expect(cell('MCQ', 'Rafiq Islam', 30)).toHaveFocus()
    await userEvent.keyboard('{ArrowLeft}')
    expect(cell('CQ', 'Rafiq Islam', 70)).toHaveFocus()
  })

  it('checks full marks inline, marks below-pass cells red, and never saves an invalid row', async () => {
    const { fake, exam } = setup()
    renderApp(`/exams/${exam.id}/marks`)
    await userEvent.type(await screen.findByRole('textbox', { name: 'CQ of 70, Ayesha Siddika' }), '80')
    expect(within(rowOf('Ayesha Siddika')).getByText('Max 70')).toBeInTheDocument()
    expect(cell('CQ', 'Ayesha Siddika', 70)).toHaveAttribute('aria-invalid', 'true')

    await userEvent.click(cell('CQ', 'Tanvir Ahmed', 70)) // leaves Ayesha's row
    expect(await within(rowOf('Ayesha Siddika')).findByText('Fix the red marks first')).toBeInTheDocument()
    expect(puts(fake)).toEqual([])

    await userEvent.type(cell('CQ', 'Tanvir Ahmed', 70), '20')
    expect(cell('CQ', 'Tanvir Ahmed', 70)).toHaveAttribute('data-below-pass', 'true')
    expect(cell('CQ', 'Tanvir Ahmed', 70)).toHaveAccessibleDescription('Below the pass marks (23)')

    // Esc undoes a cell's edit.
    await userEvent.click(cell('CQ', 'Ayesha Siddika', 70))
    await userEvent.keyboard('{Escape}')
    expect(cell('CQ', 'Ayesha Siddika', 70)).toHaveValue('')
  })

  it('absent sends no marks; a rejected save keeps the edits with the server message', async () => {
    const { fake, exam } = setup()
    renderApp(`/exams/${exam.id}/marks`)
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Absent: Tanvir Ahmed' }))
    expect(cell('CQ', 'Tanvir Ahmed', 70)).toHaveAttribute('readonly')
    await userEvent.click(document.body)
    await waitFor(() =>
      expect(puts(fake).at(-1)).toEqual([
        { enrollment_id: expect.any(String), cq: null, mcq: null, practical: null, is_absent: true },
      ]),
    )

    fake.exams.failNextPut = () => apiError(422, 'validation_failed', { 'rows[0].cq': 'must be between 0 and 60' })
    await userEvent.type(cell('CQ', 'Rafiq Islam', 70), '65')
    await userEvent.click(document.body)
    const rafiq = rowOf('Rafiq Islam')
    expect(await within(rafiq).findByText('must be between 0 and 60')).toBeInTheDocument()
    expect(within(rafiq).getByText('Fix the red marks first')).toBeInTheDocument()
    expect(cell('CQ', 'Rafiq Islam', 70)).toHaveValue('65')

    // Retry sends it again (the fake accepts it this time).
    await userEvent.click(within(rafiq).getByRole('button', { name: 'Try again' }))
    expect(await within(rafiq).findByText('Saved')).toBeInTheDocument()
  })

  it('asks before leaving with a row that is not saved', async () => {
    const { exam } = setup()
    const { router } = renderApp(`/exams/${exam.id}/marks`)
    await userEvent.type(await screen.findByRole('textbox', { name: 'CQ of 70, Rafiq Islam' }), '99')
    await userEvent.click(screen.getByRole('link', { name: 'Half Yearly' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'You have unsaved changes.' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(router.state.location.pathname).toBe(`/exams/${exam.id}/marks`)
  })

  it("a teacher gets their own subject first and only sees other subjects' marks", async () => {
    const { fake, exam, a } = setup({ role: 'teacher' })
    fake.exams.teaches = [[a.id, fake.subjects.math.id]]
    renderApp(`/exams/${exam.id}/marks`)
    expect(await screen.findByRole('heading', { name: '109 · Mathematics — Class 6 · A' })).toBeInTheDocument()
    expect(
      within(screen.getByLabelText('Subject'))
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['109 · Mathematics', '101 · Bangla 1st Paper (view only)', '107 · English 1st Paper (view only)'])
    expect(
      within(screen.getByLabelText('Section'))
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Class 6 · A'])
    expect(cell('CQ', 'Rafiq Islam', 70)).toBeInTheDocument()

    await userEvent.selectOptions(screen.getByLabelText('Subject'), '101 · Bangla 1st Paper (view only)')
    expect(await screen.findByText(/only the teacher of this subject can enter them/)).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

  it('is read-only once published, also when it gets published while typing', async () => {
    const { fake, exam } = setup()
    renderApp(`/exams/${exam.id}/marks`)
    await userEvent.type(await screen.findByRole('textbox', { name: 'CQ of 70, Rafiq Islam' }), '50')
    exam.status = 'published' // someone publishes meanwhile
    await userEvent.click(document.body)
    expect(await screen.findByText(/marks are locked/)).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(fake.exams.calls.filter((c) => c.startsWith('PUT marks'))).toHaveLength(1)
  })
})
