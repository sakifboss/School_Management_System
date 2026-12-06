import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { meBody, renderApp, sessionHandlers } from '@/test/render-app'
import { fakeStudentsApi, STUDENTS_ADMIN } from '@/test/students-fake'

function setup() {
  sessionHandlers({ signedIn: true, me: meBody({ permissions: STUDENTS_ADMIN }) })
  const fake = fakeStudentsApi()
  const asif = fake.admit('Asif Rahman', fake.six.sections[0]!.id, 1, { phone: '01711000001' })
  const bina = fake.admit('Bina Akter', fake.six.sections[0]!.id, 2, { phone: '01711000002' })
  return { fake, asif, bina }
}

const card = (name: string) =>
  screen.getByRole('heading', { level: 3, name }).closest('[data-slot="card"]') as HTMLElement

describe('profile: guardians', () => {
  it('makes another guardian primary and explains the last-guardian rule', async () => {
    const { asif } = setup()
    renderApp(`/students/${asif.id}?tab=guardians`)
    expect(
      within(
        await screen.findByRole('heading', { level: 3, name: 'Asif Rahman Sr' }).then(() => card('Asif Rahman Sr')),
      ).getByText('Primary'),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Guardians' })).toHaveAttribute('aria-current', 'page')

    // Only one guardian: removing is refused by the API with a reason.
    await userEvent.click(screen.getByRole('button', { name: 'Delete: Asif Rahman Sr' }))
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('A student must keep at least one guardian.')).toBeInTheDocument()
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())

    // Add the mother as a new guardian, then make her primary.
    await userEvent.click(screen.getByRole('button', { name: 'Add guardian' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add a guardian' })
    await userEvent.type(within(dialog).getByLabelText('Guardian name (English)'), 'Rokeya Begum')
    await userEvent.type(within(dialog).getByLabelText('Mobile number'), '01811000009')
    expect(within(dialog).getByLabelText('Relation')).toHaveValue('mother')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    await userEvent.click(await screen.findByRole('button', { name: 'Make primary: Rokeya Begum' }))
    await waitFor(() => expect(within(card('Rokeya Begum')).getByText('Primary')).toBeInTheDocument())
    expect(within(card('Asif Rahman Sr')).queryByText('Primary')).not.toBeInTheDocument()
  })

  it("links an existing guardian (a sibling's parent) found by search", async () => {
    const { fake, asif } = setup()
    const binaParent = fake.db.guardians.find((g) => g.phone === '01711000002')!
    renderApp(`/students/${asif.id}?tab=guardians`)
    await userEvent.click(await screen.findByRole('button', { name: 'Add guardian' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByLabelText('Existing guardian (sibling)'))
    await userEvent.type(within(dialog).getByRole('searchbox', { name: 'Search guardians' }), '0171100000')
    await userEvent.click(await within(dialog).findByRole('button', { name: `Choose: ${binaParent.full_name}` }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('heading', { level: 3, name: binaParent.full_name })).toBeInTheDocument()
    expect(fake.db.calls.at(-1)).toBe(
      `POST link ${JSON.stringify({ guardian_id: binaParent.id, relation: 'mother', is_primary: false })}`,
    )
  })
})

describe('profile: guardian logins', () => {
  it('creates a Parents panel login for a guardian; a used email is shown on the field', async () => {
    const { asif } = setup()
    renderApp(`/students/${asif.id}?tab=guardians`)
    await screen.findByRole('heading', { level: 3, name: 'Asif Rahman Sr' })
    expect(within(card('Asif Rahman Sr')).queryByText('Has login')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Create login: Asif Rahman Sr' }))
    const dialog = await screen.findByRole('dialog', { name: 'Parents panel login for Asif Rahman Sr' })
    await userEvent.type(within(dialog).getByLabelText('Email'), 'admin@dms.edu.bd')
    await userEvent.type(within(dialog).getByLabelText('Password'), 'short')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create login' }))
    expect(await within(dialog).findByText('Use at least 8 characters.')).toBeInTheDocument()

    await userEvent.clear(within(dialog).getByLabelText('Password'))
    await userEvent.type(within(dialog).getByLabelText('Password'), 'Parent@12345')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create login' }))
    expect(await within(dialog).findByText('This email is already used by another login.')).toBeInTheDocument()

    await userEvent.clear(within(dialog).getByLabelText('Email'))
    await userEvent.type(within(dialog).getByLabelText('Email'), 'asif.sr@example.com')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create login' }))
    expect(await screen.findByText('Login created for asif.sr@example.com')).toBeInTheDocument()
    await waitFor(() => expect(within(card('Asif Rahman Sr')).getByText('Has login')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'Create login: Asif Rahman Sr' })).not.toBeInTheDocument()
  })
})

describe('profile: enrollments', () => {
  it('moves the student to another section and roll; a taken roll is shown on the field', async () => {
    const { fake, asif } = setup()
    fake.admit('Chotu Mia', fake.six.sections[1]!.id, 4)
    renderApp(`/students/${asif.id}?tab=enrollments`)
    const table = await screen.findByRole('table', { name: 'Enrollments' })
    expect(within(table).getByRole('cell', { name: 'Class 6 · A' })).toBeInTheDocument()

    // The button needs the academic years (only the active year's enrollment moves).
    await userEvent.click(await screen.findByRole('button', { name: 'Change section or roll' }))
    const dialog = await screen.findByRole('dialog', { name: 'Change section or roll' })
    await userEvent.selectOptions(within(dialog).getByLabelText('Section'), 'B')
    const roll = within(dialog).getByLabelText('Roll')
    await userEvent.clear(roll)
    await userEvent.type(roll, '4')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText('This roll number is already used in that section.')).toBeInTheDocument()

    await userEvent.clear(roll)
    await userEvent.type(roll, '5')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await within(table).findByRole('cell', { name: 'Class 6 · B' })).toBeInTheDocument()
    expect(fake.db.calls.at(-1)).toBe(
      `PUT enrollment ${JSON.stringify({ section_id: fake.six.sections[1]!.id, roll: 5 })}`,
    )
  })
})

describe('profile: documents', () => {
  const saved: { name: string }[] = []
  beforeEach(() => {
    saved.length = 0
    URL.createObjectURL = vi.fn(() => 'blob:fake')
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push({ name: this.download })
    })
  })
  afterEach(() => vi.restoreAllMocks())

  it('uploads a document; a wrong type is stopped before any request', async () => {
    const { fake, asif } = setup()
    renderApp(`/students/${asif.id}?tab=documents`)
    expect(await screen.findByText('No documents yet')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Upload document' }))
    const dialog = await screen.findByRole('dialog', { name: 'Upload a document' })
    await userEvent.upload(
      within(dialog).getByLabelText('File'),
      new File(['x'], 'notes.txt', { type: 'text/plain' }),
      {
        applyAccept: false,
      },
    )
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('PDF, JPEG or PNG, at most 5 MB.')
    expect(fake.db.calls.some((c) => c.startsWith('POST document'))).toBe(false)

    await userEvent.selectOptions(within(dialog).getByLabelText('Type'), 'Photo')
    await userEvent.upload(within(dialog).getByLabelText('File'), new File(['png'], 'photo.png', { type: 'image/png' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    // The real file reaches the server (test setup uses Node's File/FormData).
    expect(fake.db.calls).toContain('POST document photo photo.png')
    expect(await screen.findByText('photo.png')).toBeInTheDocument()
    expect(
      screen.getByText((_, el) => el?.tagName === 'P' && !!el.textContent?.startsWith('Photo · 3 B')),
    ).toBeInTheDocument()
  })

  it("downloads with the API's filename and deletes", async () => {
    const { fake, asif } = setup()
    fake.db.docs.set(asif.id, [
      {
        id: 'doc-1',
        kind: 'birth_certificate',
        file_name: 'birth-certificate.pdf',
        content_type: 'application/pdf',
        size_bytes: 1843,
        created_at: '2026-01-05T04:00:00Z',
      },
    ])
    renderApp(`/students/${asif.id}?tab=documents`)
    expect(await screen.findByText('birth-certificate.pdf')).toBeInTheDocument()
    // The date is a nested <time>, so match the paragraph's whole text.
    expect(
      screen.getByText((_, el) => el?.tagName === 'P' && el.textContent === 'Birth certificate · 1.8 KB · 5 Jan 2026'),
    ).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Download: birth-certificate.pdf' }))
    await waitFor(() => expect(saved).toEqual([{ name: 'birth-certificate.pdf' }]))

    await userEvent.click(screen.getByRole('button', { name: 'Delete: birth-certificate.pdf' }))
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('No documents yet')).toBeInTheDocument()
  })
})
