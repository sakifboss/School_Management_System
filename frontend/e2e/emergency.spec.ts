import { expect, mockAuthApi, mockEmergencyApi, test } from './fixtures'

// Emergency contacts main flow in a real browser: the office adds a number
// and moves it to the top; then the topbar button lists it with call links.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lang', 'en'))
})

test('the office adds a number, puts it first, and everyone can call it', async ({ page, isMobile }) => {
  await mockAuthApi(page, { signedIn: true, permissions: ['emergency:read', 'emergency:write'] })
  const { db } = await mockEmergencyApi(page)
  await page.goto('/emergency-contacts')
  await expect(page.getByRole('heading', { name: 'Emergency contacts' })).toBeVisible()
  const table = page.getByRole('table', { name: 'School numbers' })
  await expect(table.getByText('School office')).toBeVisible()

  await page.getByRole('button', { name: 'Add number' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add number' })
  await dialog.getByLabel('Name', { exact: true }).fill('Mirpur Model Thana')
  await dialog.getByLabel('Name in Bangla').fill('মিরপুর মডেল থানা')
  await dialog.getByLabel('Phone').fill('02-9001234')
  await dialog.getByLabel('Type').selectOption({ label: 'Police' })
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(table.getByText('Mirpur Model Thana')).toBeVisible()
  expect(db.posts).toEqual([
    expect.objectContaining({ name: 'Mirpur Model Thana', phone: '02-9001234', category: 'police' }),
  ])

  await table.getByRole('button', { name: 'Move up: Mirpur Model Thana' }).click()
  await expect(table.getByRole('row').nth(1)).toContainText('Mirpur Model Thana')

  // The topbar button (icon only on phones) opens the list in the new order.
  const button = page.getByRole('button', { name: 'Emergency numbers' })
  if (isMobile) await expect(button).not.toContainText('Emergency', { useInnerText: true })
  await button.click()
  const sheet = page.getByRole('dialog', { name: 'Emergency numbers' })
  await expect(sheet.getByRole('link', { name: /: 999$/ })).toHaveAttribute('href', 'tel:999')
  const thana = sheet.getByRole('link', { name: 'Call Mirpur Model Thana: 02-9001234' })
  await expect(thana).toHaveAttribute('href', 'tel:029001234')
})

test('parents and students see the card and the button; no horizontal scroll at 360px', async ({ page }) => {
  await mockAuthApi(page, { signedIn: true, roles: ['student'], permissions: ['emergency:read'] })
  await mockEmergencyApi(page)
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto('/portal')
  const card = page.getByRole('region', { name: 'Emergency numbers' })
  await expect(card.getByRole('link', { name: 'Call School office: +8801700000001' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Emergency numbers' })).toBeVisible()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
})
