import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { ACADEMICS_ADMIN, fakeAcademicsApi } from '@/test/academics-fake'
import { meBody, renderApp, sessionHandlers } from '@/test/render-app'

function setup() {
  sessionHandlers({ signedIn: true, me: meBody({ permissions: ACADEMICS_ADMIN }) })
  const fake = fakeAcademicsApi()
  fake.addSubject('101', 'Bangla', {
    name_bn: 'বাংলা',
    cq_full_marks: 70,
    cq_pass_marks: 23,
    mcq_full_marks: 30,
    mcq_pass_marks: 10,
  })
  fake.addSubject('109', 'Mathematics', {
    cq_full_marks: 70,
    cq_pass_marks: 23,
    mcq_full_marks: 30,
    mcq_pass_marks: 10,
  })
  for (let i = 0; i < 23; i++) fake.addSubject(`2${String(i).padStart(2, '0')}`, `Elective ${i}`)
  return fake
}

const table = () => screen.getByRole('table', { name: 'Subjects' })

describe('subjects', () => {
  it('shows page 1 with marks parts; the pager moves through the URL', async () => {
    const fake = setup()
    const { router } = renderApp('/academics/subjects')
    expect(await screen.findByRole('cell', { name: 'Bangla বাংলা' })).toBeInTheDocument()
    const bangla = screen.getByRole('cell', { name: 'Bangla বাংলা' }).closest('tr')!
    expect(within(bangla).getByText('70 / 23')).toBeInTheDocument()
    expect(within(bangla).getByText('30 / 10')).toBeInTheDocument()
    expect(within(bangla).getByText('—')).toBeInTheDocument() // no practical
    expect(within(bangla).getByText('100')).toBeInTheDocument()
    expect(screen.getByText('25 total')).toBeInTheDocument()
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(router.state.location.search).toMatchObject({ page: 2 }))
    expect(await within(table()).findByRole('cell', { name: 'Elective 22' })).toBeInTheDocument()
    expect(fake.db.calls.at(-1)).toContain('page=2')
  })

  it('reads page, size and search from the URL; bad values fall back', async () => {
    setup()
    renderApp('/academics/subjects?page=abc&page_size=7&q=math')
    expect(await screen.findByRole('cell', { name: 'Mathematics' })).toBeInTheDocument()
    expect(screen.getByRole('searchbox')).toHaveValue('math')
    expect(screen.getByText('1 total')).toBeInTheDocument()
    expect(screen.getByLabelText('Rows per page')).toHaveValue('20')
  })

  it('searching puts ?q= in the URL and starts at page 1; clearing removes it', async () => {
    const fake = setup()
    const { router } = renderApp('/academics/subjects?page=2')
    await screen.findByText('Page 2 of 2')
    await userEvent.type(screen.getByRole('searchbox'), 'bang')
    await waitFor(() => expect(router.state.location.search).toMatchObject({ q: 'bang', page: 1 }))
    expect(await screen.findByText('1 total')).toBeInTheDocument()
    expect(fake.db.calls.at(-1)).toContain('q=bang')

    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    await waitFor(() => expect(router.state.location.search.q).toBeUndefined())
    expect(await screen.findByText('25 total')).toBeInTheDocument()
  })

  it('adds a subject and checks the marks like the API does', async () => {
    const fake = setup()
    renderApp('/academics/subjects')
    await userEvent.click(await screen.findByRole('button', { name: 'Add subject' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add subject' })
    const cqFull = within(dialog).getByRole('spinbutton', { name: 'CQ Full marks' })
    const cqPass = within(dialog).getByRole('spinbutton', { name: 'CQ Pass marks' })
    expect(cqFull).toHaveValue(100)
    expect(within(dialog).getByRole('status')).toHaveTextContent('100') // live total

    await userEvent.type(within(dialog).getByLabelText('Code'), '136')
    await userEvent.type(within(dialog).getByLabelText('Name (English)'), 'Physics')
    await userEvent.clear(cqPass)
    await userEvent.type(cqPass, '120')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText("CQ: Pass marks can't be more than full marks.")).toBeInTheDocument()

    await userEvent.clear(cqFull)
    await userEvent.type(cqFull, '0')
    await userEvent.clear(cqPass)
    await userEvent.type(cqPass, '0')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(
      await within(dialog).findByText('CQ: Give at least one part (CQ, MCQ or practical) full marks.'),
    ).toBeInTheDocument()

    await userEvent.clear(cqFull)
    await userEvent.type(cqFull, '50')
    await userEvent.clear(cqPass)
    await userEvent.type(cqPass, '17')
    const prFull = within(dialog).getByRole('spinbutton', { name: 'Practical Full marks' })
    await userEvent.clear(prFull)
    await userEvent.type(prFull, '25')
    expect(within(dialog).getByRole('status')).toHaveTextContent('75')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const posted = fake.db.calls.find((c) => c.startsWith('POST subject'))!
    expect(JSON.parse(posted.slice('POST subject '.length))).toMatchObject({
      code: '136',
      name: 'Physics',
      cq_full_marks: 50,
      cq_pass_marks: 17,
      practical_full_marks: 25,
      mcq_full_marks: 0,
    })
  })

  it('a used code shows on the field; a used subject cannot be deleted', async () => {
    const fake = setup()
    const math = fake.db.subjects.find((s) => s.code === '109')!
    fake.db.classSubjects.set('some-class', [{ subject_id: math.id, is_optional: false }])
    renderApp('/academics/subjects')
    await userEvent.click(await screen.findByRole('button', { name: 'Add subject' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('Code'), '109')
    await userEvent.type(within(dialog).getByLabelText('Name (English)'), 'Maths again')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText('This is already used.')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    await userEvent.click(screen.getByRole('button', { name: 'Actions: Mathematics' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    const confirm = await screen.findByRole('alertdialog', { name: 'Delete subject Mathematics?' })
    await userEvent.click(within(confirm).getByRole('button', { name: 'Delete' }))
    expect(
      await screen.findByText('This subject is used by a class. Remove it from all classes first.'),
    ).toBeInTheDocument()
  })
})
