import type { Page } from '@playwright/test'

import { expect, mockAuthApi, mockTimetableApi, test } from './fixtures'

// WEB 9 main flow in a real browser: drag a class (dnd-kit, with the mouse)
// to a free slot and it moves; drag it into a slot where its teacher is busy
// and it stays put while that slot shows the API's clash.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lang', 'en'))
  await mockAuthApi(page, {
    signedIn: true,
    permissions: ['timetable:read', 'timetable:write', 'academics:read', 'sections:all'],
  })
})

/** Drags the class's handle onto a slot, with small steps so dnd-kit sees a drag. */
async function drag(page: Page, from: string, subject: string, to: string) {
  const handle = page.getByRole('cell', { name: from }).getByRole('button', { name: `Move ${subject}`, exact: true })
  const target = page.getByRole('cell', { name: to })
  const h = (await handle.boundingBox())!
  const t = (await target.boundingBox())!
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2)
  await page.mouse.down()
  await page.mouse.move(h.x + h.width / 2 + 12, h.y + h.height / 2 + 4, { steps: 4 })
  await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2, { steps: 12 })
  await page.mouse.up()
}

test('drag a class to a free slot, then into a clash', async ({ page, isMobile }) => {
  test.skip(isMobile, 'dragging is a desktop gesture; phones use the pencil (change / move) dialog')
  const { db } = await mockTimetableApi(page)
  await page.goto('/timetable')
  await expect(page.getByRole('table', { name: 'Routine of Class 6 · A' })).toBeVisible()

  await drag(page, 'Sunday, 1st period', 'Mathematics', 'Monday, 1st period')
  await expect(
    page.locator('[data-sonner-toast]', { hasText: 'Mathematics moved to Monday, 1st period.' }),
  ).toBeVisible()
  await expect(page.getByRole('cell', { name: 'Monday, 1st period' })).toContainText('Mathematics')
  expect(db.puts).toHaveLength(1)

  // Sunday 2nd: Karim teaches 6B then.
  await drag(page, 'Monday, 1st period', 'Mathematics', 'Sunday, 2nd period')
  const busy = page.getByRole('cell', { name: 'Sunday, 2nd period' })
  await expect(busy.getByRole('alert')).toHaveText(
    'Karim Hossain already teaches Class 6 · B (Mathematics) on Sunday, 2nd period.',
  )
  await expect(page.locator('[data-sonner-toast]', { hasText: 'Not moved: the slot is taken.' })).toBeVisible()
  // Screen readers hear names, not ids.
  await expect(page.getByRole('status').filter({ hasText: 'dropped on' })).toHaveText(
    'Mathematics dropped on Sunday, 2nd period.',
  )
  await expect(page.getByRole('cell', { name: 'Monday, 1st period' })).toContainText('Mathematics')
  expect(db.puts).toHaveLength(2)
})
