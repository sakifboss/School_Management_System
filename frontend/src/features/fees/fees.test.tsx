import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { FEES_ACCOUNTANT, FEES_ADMIN, fakeFeesApi } from '@/test/fees-fake'
import { meBody, renderApp, sessionHandlers } from '@/test/render-app'

function setup(permissions = FEES_ADMIN) {
  sessionHandlers({ signedIn: true, me: meBody({ permissions }) })
  const fake = fakeFeesApi()
  const [a] = fake.six.sections
  const tuition = fake.addHead('Tuition Fee', 'বেতন')
  const session = fake.addHead('Session Fee', 'সেশন ফি')
  fake.addStructure(fake.six.id, tuition, 120000, 'monthly')
  fake.addStructure(fake.six.id, session, 300000, 'yearly')
  const rafiq = fake.admit('Rafiq Islam', a!.id, 1)
  const ayesha = fake.admit('Ayesha Siddika', a!.id, 2, { name_bn: 'আয়েশা সিদ্দিকা' })
  const enr = (studentId: string) => fake.db.enrollments.find((e) => e.student_id === studentId)!.id
  const feb = fake.addInvoice(
    enr(ayesha.id),
    '2026-02',
    [
      ['Session Fee', 300000],
      ['Tuition Fee (February 2026)', 120000],
    ],
    210000,
  )
  const mar = fake.addInvoice(enr(ayesha.id), '2026-03', [['Tuition Fee (March 2026)', 120000]])
  const rafiqMar = fake.addInvoice(enr(rafiq.id), '2026-03', [['Tuition Fee (March 2026)', 120000]])
  return { fake, a: a!, rafiq, ayesha, feb, mar, rafiqMar, enr, tuition }
}

const stat = (label: string) => screen.getByText(label, { selector: 'dt' }).nextSibling as HTMLElement
const posts = (fake: ReturnType<typeof setup>['fake']) =>
  fake.fees.calls.filter((c) => c.startsWith('POST payment')).map((c) => JSON.parse(c.slice('POST payment '.length)))

function spyDownloads() {
  const saved: string[] = []
  URL.createObjectURL = vi.fn(() => 'blob:fake')
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push(this.download)
  })
  return saved
}

afterEach(() => vi.restoreAllMocks())

describe('collect fee: search → dues → pay → receipt', () => {
  it('takes a partial payment of the oldest due and shows the receipt with its PDF', async () => {
    const saved = spyDownloads()
    const { fake, feb } = setup()
    const { router } = renderApp('/fees')
    expect(await screen.findByText('Search a student')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Student'), 'ayesha')
    await userEvent.click(await screen.findByRole('link', { name: /Ayesha Siddika/ }))

    // The API's totals for this student.
    await waitFor(() => expect(stat('Billed')).toHaveTextContent('৳5,400.00'))
    expect(stat('Paid')).toHaveTextContent('৳2,100.00')
    expect(stat('Due')).toHaveTextContent('৳3,300.00')
    // Oldest due first, its due as the amount.
    expect(screen.getByRole('radio', { name: /February 2026/ })).toBeChecked()
    expect(screen.getByRole('heading', { name: '3. Take the payment: February 2026' })).toBeInTheDocument()
    const amount = screen.getByLabelText('Amount (৳)')
    expect(amount).toHaveValue('2100')

    await userEvent.clear(amount)
    await userEvent.type(amount, '3000')
    await userEvent.click(screen.getByRole('button', { name: 'Collect ৳3,000.00' }))
    expect(await screen.findByText('More than the due (৳2,100.00).')).toBeInTheDocument()
    expect(posts(fake)).toEqual([])

    await userEvent.clear(amount)
    await userEvent.type(amount, '১০০০') // a Bangla keyboard
    await userEvent.click(screen.getByRole('button', { name: 'Collect ৳1,000.00' }))
    const receipt = await screen.findByRole('heading', { name: 'Payment received' })
    expect(receipt).toHaveFocus()
    expect(posts(fake)).toEqual([{ invoice_id: feb.id, amount_poisha: 100000, method: 'cash' }])
    expect(screen.getByText('RCP-2026-000002')).toBeInTheDocument()
    expect(await screen.findByText('৳1,100.00', { selector: 'dd span' })).toBeInTheDocument()
    expect(router.state.location.search).toMatchObject({ payment_id: expect.any(String) })
    expect(stat('Paid')).toHaveTextContent('৳3,100.00')

    await userEvent.click(screen.getByRole('button', { name: 'Download receipt (PDF)' }))
    await waitFor(() => expect(saved).toEqual(['receipt-RCP-2026-000002.pdf']))

    await userEvent.click(screen.getByRole('button', { name: 'Collect another payment' }))
    expect(await screen.findByRole('radio', { name: /February 2026/ })).toBeChecked()
    expect(screen.getByLabelText('Amount (৳)')).toHaveValue('1100')
  })

  it('pays another invoice by bank with a reference; a settled invoice refreshes the dues', async () => {
    const { fake, ayesha, enr, mar } = setup()
    renderApp(`/fees?enrollment_id=${enr(ayesha.id)}`)
    await userEvent.click(await screen.findByRole('radio', { name: /March 2026/ }))
    expect(screen.getByLabelText('Amount (৳)')).toHaveValue('1200')
    await userEvent.selectOptions(screen.getByLabelText('Method'), 'Bank')
    await userEvent.type(screen.getByLabelText('Bank slip / transaction no.'), 'DBBL-778')

    // Someone at the other counter takes it first.
    fake.pay(mar, 120000, 'cash', '')
    await userEvent.click(screen.getByRole('button', { name: 'Collect ৳1,200.00' }))
    expect(
      await screen.findByText('This invoice is cancelled or already settled. The list is refreshed.'),
    ).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('radio', { name: /March 2026/ })).not.toBeInTheDocument())
    expect(posts(fake).at(-1)).toEqual({
      invoice_id: mar.id,
      amount_poisha: 120000,
      method: 'bank',
      reference: 'DBBL-778',
    })
  })

  it('says when nothing is due', async () => {
    const { fake, rafiq, enr, rafiqMar } = setup()
    fake.pay(rafiqMar, 120000, 'cash', '')
    renderApp(`/fees?enrollment_id=${enr(rafiq.id)}`)
    expect(await screen.findByText('No dues')).toBeInTheDocument()
  })
})

describe('discounts and cancelling (fees:waive)', () => {
  it('sets a discount within the limit and cancels an invoice without payments', async () => {
    const { fake, ayesha, enr, feb } = setup()
    renderApp(`/fees?enrollment_id=${enr(ayesha.id)}`)
    await userEvent.click(await screen.findByRole('button', { name: `Discount on ${feb.invoice_no}` }))
    let dialog = await screen.findByRole('dialog')
    const amount = within(dialog).getByLabelText('Discount (৳)')
    await userEvent.clear(amount)
    await userEvent.type(amount, '2500')
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'sibling discount')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText('At most ৳2,100.00.')).toBeInTheDocument()
    await userEvent.clear(amount)
    await userEvent.type(amount, '500')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await screen.findByText(`Discount saved on ${feb.invoice_no}.`)).toBeInTheDocument()
    expect(fake.fees.calls).toContain('POST discount 50000 sibling discount')
    await waitFor(() => expect(stat('Discount')).toHaveTextContent('৳500.00'))

    // February has payments: it can't be cancelled, March can.
    expect(screen.queryByRole('button', { name: `Cancel ${feb.invoice_no}?` })).not.toBeInTheDocument()
    const mar = fake.fees.invoices.find((i) => i.month === '2026-03' && i.student.full_name === 'Ayesha Siddika')!
    await userEvent.click(screen.getByRole('button', { name: `Cancel ${mar.invoice_no}?` }))
    dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'no')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel invoice' }))
    expect(await within(dialog).findByText('Write at least 3 characters.')).toBeInTheDocument()
    await userEvent.type(within(dialog).getByLabelText('Reason'), 't in school any more')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel invoice' }))
    expect(await screen.findByText(`${mar.invoice_no} cancelled.`)).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('radio', { name: /March 2026/ })).not.toBeInTheDocument())
  })

  it('an accountant collects but cannot discount or cancel', async () => {
    const { ayesha, enr } = setup(FEES_ACCOUNTANT)
    renderApp(`/fees?enrollment_id=${enr(ayesha.id)}`)
    expect(await screen.findByLabelText('Amount (৳)')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Discount on/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Cancel INV/ })).not.toBeInTheDocument()
  })
})

describe('due list and collections', () => {
  it('lists dues with the API totals, filters through the URL and links to the counter', async () => {
    const { fake, ayesha, enr } = setup()
    const { router } = renderApp('/fees/dues')
    const table = await screen.findByRole('table', { name: 'Due list' })
    expect(within(table).getAllByRole('row')).toHaveLength(4) // header + 3 invoices
    expect(screen.getByText('3 invoices with money owed')).toBeInTheDocument()
    expect(stat('Due')).toHaveTextContent('৳4,500.00')

    await screen.findByRole('option', { name: 'March 2026' }) // the active year's months
    await userEvent.selectOptions(screen.getByLabelText('Month'), 'March 2026')
    await waitFor(() => expect(router.state.location.search).toMatchObject({ month: '2026-03', page: 1 }))
    await waitFor(() => expect(within(table).getAllByRole('row')).toHaveLength(3))
    expect(fake.fees.calls.at(-1)).toContain('month=2026-03')
    expect(within(table).getByRole('link', { name: 'Collect from Ayesha Siddika' })).toHaveAttribute(
      'href',
      `/fees?enrollment_id=${enr(ayesha.id)}`,
    )
  })

  it("adds up a range's collections and reprints receipts", async () => {
    const saved = spyDownloads()
    const { fake, mar } = setup()
    fake.pay(mar, 120000, 'bank', 'DBBL-1', '2026-03-09T05:00:00Z')
    renderApp('/fees/collections?from=2026-03-01&to=2026-03-10')
    const payments = await screen.findByRole('table', { name: 'Payments in the range' })
    expect(within(payments).getAllByRole('row')).toHaveLength(4) // header, 2 payments, total
    expect(stat('Total collected')).toHaveTextContent('৳3,300.00')
    expect(stat('Cash')).toHaveTextContent('৳2,100.00')
    expect(stat('Bank')).toHaveTextContent('৳1,200.00')
    expect(screen.getByRole('table', { name: 'Collections per day' })).toBeInTheDocument()

    await userEvent.click(within(payments).getByRole('button', { name: 'Receipt PDF RCP-2026-000002' }))
    await waitFor(() => expect(saved).toEqual(['receipt-RCP-2026-000002.pdf']))

    // The whole range for Excel, as the API's CSV.
    await userEvent.click(screen.getByRole('button', { name: 'Download for Excel (CSV)' }))
    await waitFor(() => expect(saved.at(-1)).toBe('collections-2026-03-01-to-2026-03-10.csv'))
    expect(fake.fees.calls).toContain('GET collections csv 2026-03-01..2026-03-10')
    fake.fees.pdfUnavailable = true
    await userEvent.click(within(payments).getByRole('button', { name: 'Receipt PDF RCP-2026-000001' }))
    expect(await screen.findByText('PDF receipts are not set up on the server yet.')).toBeInTheDocument()
  })
})

describe('fee setup', () => {
  it('adds a fee head and an amount, and generates a month of invoices', async () => {
    const { fake } = setup()
    renderApp('/fees/setup')
    await userEvent.click(await screen.findByRole('button', { name: 'Add fee head' }))
    let dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('Name (English)'), 'Tuition Fee')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText('A fee head with this name already exists.')).toBeInTheDocument()
    await userEvent.clear(within(dialog).getByLabelText('Name (English)'))
    await userEvent.type(within(dialog).getByLabelText('Name (English)'), 'Exam Fee')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    const heads = screen.getByRole('table', { name: 'Fee heads' })
    expect(await within(heads).findByRole('cell', { name: 'Exam Fee' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Add amount' }))
    dialog = await screen.findByRole('dialog')
    await userEvent.selectOptions(within(dialog).getByLabelText('Class'), 'Class 7')
    await userEvent.selectOptions(within(dialog).getByLabelText('Fee head'), 'Exam Fee')
    await userEvent.type(within(dialog).getByLabelText('Amount (৳)'), '1,250.50')
    await userEvent.selectOptions(within(dialog).getByLabelText('Billed'), 'Once a year')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(fake.fees.calls).toContain(
      `POST structure ${JSON.stringify({ class_id: fake.seven.id, fee_head_id: fake.fees.heads[0]!.id, amount_poisha: 125050, frequency: 'yearly' })}`,
    )
    const row = within(screen.getByRole('table', { name: 'Fee amounts per class' }))
      .getByRole('cell', { name: 'Exam Fee' })
      .closest('tr')!
    expect(row).toHaveTextContent('Class 7Exam FeeOnce a year৳1,250.50')

    await screen.findByRole('option', { name: 'April 2026' })
    await userEvent.selectOptions(screen.getByLabelText('Month'), 'April 2026')
    await userEvent.selectOptions(screen.getAllByLabelText('Class')[0]!, 'Class 6')
    await userEvent.click(screen.getByRole('button', { name: 'Generate' }))
    expect(
      await screen.findByText('April 2026: 2 created, 0 already had one, 0 without fee amounts.'),
    ).toBeInTheDocument()
    expect(fake.fees.calls).toContain(
      `POST generate ${JSON.stringify({ month: '2026-04', due_day: 10, class_id: fake.six.id })}`,
    )
  })

  it('explains a fee head that is still used, and hides setup without fees:write', async () => {
    const { tuition } = setup()
    renderApp('/fees/setup')
    await userEvent.click(await screen.findByRole('button', { name: `Delete ${tuition.name}` }))
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
    expect(
      await screen.findByText('A class still uses this fee head. Remove it from all fee amounts first.'),
    ).toBeInTheDocument()
  })

  it('without fees:write there is no Setup tab and the page is forbidden', async () => {
    setup(['fees:read', 'students:read', 'academics:read'])
    const { router } = renderApp('/fees/dues')
    await screen.findByRole('table', { name: 'Due list' })
    expect(screen.queryByRole('link', { name: 'Setup' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Collect from Ayesha Siddika' })).not.toBeInTheDocument()
    await router.navigate({ to: '/fees/setup' })
    await waitFor(() => expect(router.state.location.pathname).toBe('/forbidden'))
  })
})

describe('student profile: fees tab', () => {
  it('shows the statement and loads an invoice’s lines and payments', async () => {
    const { ayesha, feb } = setup([...FEES_ADMIN, 'students:write'])
    renderApp(`/students/${ayesha.id}?tab=fees`)
    const table = await screen.findByRole('table', { name: 'Invoices' })
    expect(stat('Due')).toHaveTextContent('৳3,300.00')
    expect(within(table).getAllByRole('row')).toHaveLength(3)
    await userEvent.click(within(table).getByRole('button', { name: `Details of ${feb.invoice_no}` }))
    expect(await within(table).findByText('Session Fee')).toBeInTheDocument()
    expect(within(table).getByText('RCP-2026-000001')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Collect fee' })).toHaveAttribute(
      'href',
      expect.stringContaining('/fees?enrollment_id='),
    )
  })

  it('is hidden without fees:read', async () => {
    const { ayesha } = setup(['students:read', 'academics:read'])
    renderApp(`/students/${ayesha.id}?tab=fees`)
    await screen.findByRole('heading', { level: 1, name: 'Ayesha Siddika' })
    expect(screen.queryByRole('link', { name: 'Fees' })).not.toBeInTheDocument()
  })
})
