import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { EXAMS_ADMIN, EXAMS_TEACHER, fakeExamsApi } from '@/test/exams-fake'
import { meBody, renderApp, sessionHandlers } from '@/test/render-app'

function setup(permissions = EXAMS_ADMIN) {
  sessionHandlers({ signedIn: true, me: meBody({ permissions }) })
  const fake = fakeExamsApi({ role: permissions.includes('sections:all') ? 'admin' : 'teacher' })
  const [a, b] = fake.six.sections
  const rafiq = fake.admit('Rafiq Islam', a!.id, 1)
  fake.admit('Ayesha Siddika', a!.id, 2)
  fake.admit('Mim Akter', b!.id, 1)
  const exam = fake.addExam(fake.six.id, 'Half Yearly')
  return { fake, exam, a: a!, b: b!, rafiq }
}

/** Every mark of the exam for section A: Rafiq strong, Ayesha fails English. */
function enterAll(fake: ReturnType<typeof setup>['fake'], exam: ReturnType<typeof setup>['exam'], sectionId: string) {
  fake.enter(exam, '101', sectionId, { 1: [60, 25], 2: [40, 20] })
  fake.enter(exam, '107', sectionId, { 1: [90], 2: [20] })
  fake.enter(exam, '109', sectionId, { 1: [65, 28], 2: [50, 22] })
}

afterEach(() => vi.restoreAllMocks())

describe('exam setup wizard', () => {
  it('creates an exam, edits a subject scheme with inline checks, and reviews it', async () => {
    const { fake } = setup()
    const { router } = renderApp('/exams')
    const list = await screen.findByRole('table', { name: 'Exams' })
    expect(within(list).getByRole('link', { name: 'Half Yearly' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('link', { name: 'New exam' }))
    expect(await screen.findByRole('heading', { name: 'New exam' })).toBeInTheDocument()
    expect(screen.getByText('Details').closest('[aria-current]')).toHaveAttribute('aria-current', 'step')
    await userEvent.selectOptions(screen.getByLabelText('Class'), 'Class 6')
    await userEvent.type(screen.getByLabelText('Exam name'), 'Half Yearly')
    await userEvent.type(screen.getByLabelText('Start date'), '2026-06-10')
    await userEvent.type(screen.getByLabelText('End date'), '2026-06-01')
    await userEvent.click(screen.getByRole('button', { name: 'Create and continue' }))
    expect(await screen.findByText('The end date can’t be before the start date.')).toBeInTheDocument()

    await userEvent.clear(screen.getByLabelText('End date'))
    await userEvent.type(screen.getByLabelText('End date'), '2026-06-20')
    await userEvent.click(screen.getByRole('button', { name: 'Create and continue' }))
    // 409 duplicate goes on the name field.
    expect(await screen.findByText('This class already has an exam with this name.')).toBeInTheDocument()
    expect(screen.getByLabelText('Exam name')).toHaveAttribute('aria-invalid', 'true')

    await userEvent.clear(screen.getByLabelText('Exam name'))
    await userEvent.type(screen.getByLabelText('Exam name'), 'Annual')
    await userEvent.click(screen.getByRole('button', { name: 'Create and continue' }))
    const table = await screen.findByRole('table', { name: 'Exam subjects' })
    expect(router.state.location.search).toEqual({ step: 'subjects' })
    expect(fake.exams.calls).toContain(
      `POST exam ${JSON.stringify({ class_id: fake.six.id, name: 'Annual', start_date: '2026-06-10', end_date: '2026-06-20' })}`,
    )
    expect(within(table).getAllByRole('row')).toHaveLength(4) // header + the class's 3 subjects

    await userEvent.click(within(table).getByRole('button', { name: 'Edit Mathematics' }))
    const dialog = await screen.findByRole('dialog', { name: '109 · Mathematics' })
    await userEvent.clear(within(dialog).getByLabelText('CQ Pass marks'))
    await userEvent.type(within(dialog).getByLabelText('CQ Pass marks'), '80')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText("CQ: Pass marks can't be more than full marks.")).toBeInTheDocument()

    await userEvent.clear(within(dialog).getByLabelText('CQ Full marks'))
    await userEvent.type(within(dialog).getByLabelText('CQ Full marks'), '60')
    await userEvent.clear(within(dialog).getByLabelText('CQ Pass marks'))
    await userEvent.type(within(dialog).getByLabelText('CQ Pass marks'), '20')
    await userEvent.type(within(dialog).getByLabelText('Exam date'), '2026-06-12')
    expect(within(dialog).getByText('Total: 90')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Mathematics saved.')).toBeInTheDocument()
    const math = within(table).getByText('Mathematics').closest('tr')!
    expect(within(math).getByLabelText('Full marks 60, pass marks 20')).toBeInTheDocument()
    expect(within(math).getAllByRole('cell').at(-2)).toHaveTextContent('90')
    expect(within(math).getByText('12 Jun 2026')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByRole('heading', { name: 'Review' })).toBeInTheDocument()
    expect(screen.getByText('3 (3 compulsory)')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Enter marks' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/exams\/.+\/marks$/),
    )
  })

  it("explains that a subject's marks can't change once marks are entered", async () => {
    const { fake, exam, a } = setup()
    fake.enter(exam, '109', a.id, { 1: [60, 25] })
    renderApp(`/exams/${exam.id}/setup`)
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Mathematics' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.clear(within(dialog).getByLabelText('MCQ Full marks'))
    await userEvent.type(within(dialog).getByLabelText('MCQ Full marks'), '40')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(
      await within(dialog).findByText('Marks are already entered, so only the date can change.'),
    ).toBeInTheDocument()
  })

  it('is admin-only: a teacher has no New exam button and is sent to the 403 page', async () => {
    const { exam } = setup(EXAMS_TEACHER)
    const { router } = renderApp(`/exams/${exam.id}`)
    expect(await screen.findByRole('heading', { level: 1, name: 'Half Yearly' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Publish results' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Edit setup' })).not.toBeInTheDocument()
    await router.navigate({ to: '/exams/new' })
    await waitFor(() => expect(router.state.location.pathname).toBe('/forbidden'))
  })
})

describe('publishing and results', () => {
  it('reports missing marks, publishes anyway, and shows the merit list from the API', async () => {
    const { fake, exam, a } = setup()
    enterAll(fake, exam, a.id)
    const { router } = renderApp(`/exams/${exam.id}`)
    await userEvent.click(await screen.findByRole('button', { name: 'Publish results' }))
    let dialog = await screen.findByRole('alertdialog', { name: 'Publish results of Half Yearly?' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Publish' }))

    // Mim (section B) has no marks: 3 subjects missing.
    dialog = await screen.findByRole('alertdialog', { name: '3 marks are not entered' })
    expect(
      within(within(dialog).getByRole('list', { name: 'Missing marks per subject' }))
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['101 Bangla 1st Paper1', '107 English 1st Paper1', '109 Mathematics1'])
    await userEvent.click(within(dialog).getByRole('button', { name: 'Publish anyway' }))
    expect(await screen.findByText('Results published: 3 students, 1 passed, 2 failed.')).toBeInTheDocument()
    expect(fake.exams.calls.filter((c) => c.startsWith('POST publish'))).toEqual([
      'POST publish {}',
      'POST publish {"allow_missing":true}',
    ])
    await waitFor(() => expect(router.state.location.pathname).toBe(`/exams/${exam.id}/results`))

    const table = await screen.findByRole('table', { name: 'Merit list, Class 6 · A' })
    expect(
      within(table)
        .getAllByRole('row')
        .slice(1)
        .map((r) =>
          within(r)
            .getAllByRole('cell')
            .slice(0, 7)
            .map((c) => c.textContent),
        ),
    ).toEqual([
      ['1', '1', 'Rafiq Islam', '268 / 300', '4.47', 'A', 'Passed'],
      ['2', '2', 'Ayesha Siddika', '152 / 300', '0.00', 'F', 'Failed in 1'],
    ])
    expect(screen.getByText('Passed', { selector: 'dt' }).nextSibling).toHaveTextContent('1')
  })

  it('opens a marksheet and downloads its PDF under the API filename', async () => {
    const saved: string[] = []
    URL.createObjectURL = vi.fn(() => 'blob:fake')
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push(this.download)
    })
    const { fake, exam, a } = setup()
    enterAll(fake, exam, a.id)
    fake.enter(exam, '101', fake.six.sections[1]!.id, { 1: 'AB' })
    fake.enter(exam, '107', fake.six.sections[1]!.id, { 1: 'AB' })
    fake.enter(exam, '109', fake.six.sections[1]!.id, { 1: 'AB' })
    renderApp(`/exams/${exam.id}`)
    await userEvent.click(await screen.findByRole('button', { name: 'Publish results' }))
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Publish' }))
    await userEvent.click(await screen.findByRole('link', { name: /Ayesha Siddika/ }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Ayesha Siddika' })).toBeInTheDocument()
    expect(screen.getByText('2 of 2')).toBeInTheDocument()
    const english = within(screen.getByRole('table', { name: 'Marks per subject' }))
      .getByText('English 1st Paper')
      .closest('tr')!
    // The failed part (from the API's failed_parts) is red and says so.
    expect(within(english).getByText('(failed this part)').parentElement).toHaveClass('text-destructive')

    await userEvent.click(screen.getByRole('button', { name: 'Download marksheet (PDF)' }))
    await waitFor(() => expect(saved).toEqual([expect.stringMatching(/^marksheet-half-yearly-2026\d{4}\.pdf$/)]))

    fake.exams.pdfUnavailable = true
    await userEvent.click(screen.getByRole('button', { name: 'Download marksheet (PDF)' }))
    expect(await screen.findByText('PDF marksheets are not set up on the server yet.')).toBeInTheDocument()
  })

  it('unlocks a published exam with a reason', async () => {
    const { fake, exam, a } = setup()
    enterAll(fake, exam, a.id)
    fake.enter(exam, '101', fake.six.sections[1]!.id, { 1: 'AB' })
    fake.enter(exam, '107', fake.six.sections[1]!.id, { 1: 'AB' })
    fake.enter(exam, '109', fake.six.sections[1]!.id, { 1: 'AB' })
    renderApp(`/exams/${exam.id}`)
    await userEvent.click(await screen.findByRole('button', { name: 'Publish results' }))
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Publish' }))
    await screen.findByRole('table', { name: /Merit list/ })
    await userEvent.click(screen.getByRole('link', { name: 'Half Yearly' }))

    await userEvent.click(await screen.findByRole('button', { name: 'Unlock' }))
    const dialog = await screen.findByRole('dialog', { name: 'Unlock Half Yearly?' })
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'typo')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Unlock' }))
    expect(await within(dialog).findByText('Write at least 5 characters.')).toBeInTheDocument()
    await userEvent.type(within(dialog).getByLabelText('Reason'), ' in English scripts')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Unlock' }))
    expect(await screen.findByText('Half Yearly unlocked for corrections.')).toBeInTheDocument()
    expect(fake.exams.calls).toContain('POST unlock typo in English scripts')
    expect(screen.getByText('Draft')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Publish results' })).toBeInTheDocument()
  })

  it('deletes a draft exam', async () => {
    const { fake, exam } = setup()
    const { router } = renderApp(`/exams/${exam.id}`)
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }))
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/exams'))
    expect(fake.exams.calls).toContain('DELETE exam')
  })
})

describe('student profile: results tab', () => {
  it('lists published results with GPA and position, and links the marksheet', async () => {
    const { fake, exam, a, rafiq } = setup([...EXAMS_ADMIN, 'students:write'])
    enterAll(fake, exam, a.id)
    fake.enter(exam, '101', fake.six.sections[1]!.id, { 1: 'AB' })
    fake.enter(exam, '107', fake.six.sections[1]!.id, { 1: 'AB' })
    fake.enter(exam, '109', fake.six.sections[1]!.id, { 1: 'AB' })
    const other = fake.addExam(fake.six.id, 'Annual') // a draft: not listed
    expect(other.status).toBe('draft')
    renderApp(`/exams/${exam.id}`)
    await userEvent.click(await screen.findByRole('button', { name: 'Publish results' }))
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Publish' }))
    await screen.findByRole('table', { name: /Merit list/ })

    renderApp(`/students/${rafiq.id}?tab=results`)
    const table = await screen.findByRole('table', { name: 'Results' })
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(1)
    expect(
      within(rows[0]!)
        .getAllByRole('cell')
        .slice(0, 7)
        .map((c) => c.textContent),
    ).toEqual(['Half Yearly', '20 Jun 2026', '268 / 300', '4.47', 'A', '1', 'Passed'])
    expect(within(rows[0]!).getByRole('link', { name: 'Half Yearly' })).toHaveAttribute(
      'href',
      `/exams/${exam.id}/results/${fake.db.enrollments[0]!.id}`,
    )
  })

  it('is hidden without exams:read', async () => {
    const { rafiq } = setup(['students:read', 'academics:read'])
    renderApp(`/students/${rafiq.id}?tab=results`)
    await screen.findByRole('heading', { level: 1, name: 'Rafiq Islam' })
    expect(screen.queryByRole('link', { name: 'Results' })).not.toBeInTheDocument()
  })
})
