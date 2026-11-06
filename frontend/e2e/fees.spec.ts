import { expect, mockAuthApi, mockFeesApi, test } from './fixtures'

// WEB 7 main flow in a real browser: the counter. Search a student, see the
// dues (oldest first), take a partial payment, land on the receipt and
// download its PDF under the API's filename.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lang', 'en'))
  await mockAuthApi(page, {
    signedIn: true,
    roles: ['accountant'],
    permissions: ['fees:read', 'fees:write', 'payments:write', 'students:read', 'academics:read'],
  })
})

test('search a student, pay part of the oldest due, get the receipt PDF', async ({ page }) => {
  const db = await mockFeesApi(page)
  await page.goto('/fees')
  await page.getByLabel('Student', { exact: true }).fill('ayesha')
  await page.getByRole('link', { name: /Ayesha Siddika/ }).click()

  await expect(page.getByRole('radio', { name: /February 2026/ })).toBeChecked()
  const amount = page.getByLabel('Amount (৳)')
  await expect(amount).toHaveValue('2100')
  await amount.fill('5000')
  await page.getByRole('button', { name: 'Collect ৳5,000.00' }).click()
  await expect(page.getByText('More than the due (৳2,100.00).')).toBeVisible()

  await amount.fill('1000')
  await page.getByRole('button', { name: 'Collect ৳1,000.00' }).click()
  await expect(page.getByRole('heading', { name: 'Payment received' })).toBeFocused()
  await expect(page.getByText('RCP-2026-000002')).toBeVisible()
  expect(db.posts).toEqual([
    { invoice_id: '00000000-0000-4000-8000-00000000f001', amount_poisha: 100000, method: 'cash' },
  ])

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download receipt (PDF)' }).click()
  expect((await download).suggestedFilename()).toBe('receipt-RCP-2026-000002.pdf')

  await page.getByRole('button', { name: 'Collect another payment' }).click()
  await expect(page.getByLabel('Amount (৳)')).toHaveValue('1100')
})
