import { expect, mockAuthApi, mockEventsApi, test } from './fixtures'

// Admin A1 main flow in a real browser: open the calendar from the sidebar,
// add a timed event, see it in the month, open it and delete it.

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-03-10T06:00:00Z'))
  await page.addInitScript(() => localStorage.setItem('lang', 'en'))
  await mockAuthApi(page, { signedIn: true, permissions: ['events:read', 'events:write'] })
})

test('add an event to the calendar, then delete it', async ({ page }) => {
  const { db } = await mockEventsApi(page)
  await page.goto('/calendar')
  await expect(page.getByRole('heading', { name: 'March 2026' })).toBeVisible()
  const agenda = page.getByRole('region', { name: "This month's events" })
  await expect(agenda.getByText('Independence Day')).toBeVisible()

  await page.getByRole('button', { name: 'Add event' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add event' })
  await dialog.getByLabel('Title').fill('Sports Day')
  await dialog.getByLabel('Category').selectOption({ label: 'Sports' })
  await dialog.getByLabel('Start date').fill('2026-03-24')
  await dialog.getByLabel('All day').uncheck()
  await dialog.getByLabel('Start time').fill('09:00')
  await dialog.getByLabel('End time').fill('16:00')
  await dialog.getByLabel('Place').fill('School field')
  await dialog.getByRole('button', { name: 'Save' }).click()

  await expect(page.locator('[data-sonner-toast]', { hasText: 'Event added.' })).toBeVisible()
  await expect(agenda.getByText('24 Mar 2026 · 09:00–16:00 · School field')).toBeVisible()
  expect(db.posts).toEqual([
    expect.objectContaining({ title: 'Sports Day', category: 'sports', start_time: '09:00', end_time: '16:00' }),
  ])

  await agenda.getByRole('button', { name: /Sports Day/ }).click()
  const details = page.getByRole('dialog', { name: 'Sports Day' })
  await details.getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
  await expect(page.locator('[data-sonner-toast]', { hasText: 'Event deleted.' })).toBeVisible()
  await expect(agenda.getByText('Sports Day')).toHaveCount(0)
})
